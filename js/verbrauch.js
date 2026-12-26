// Verbrauch von Strom, Gas und Wasser aus Zählerständen, dazu die Kosten aus den Preisen.
// Ein Zähler: { id, name, typ, staende, preise, regelIds, abrechnung, zahlt }
//   staende: [{ datum, stand, neu }], Stand am Ende des Tages. neu: Anfangsstand des neuen Zählers, wenn an dem Tag getauscht wurde
//   preise:  [{ ab, arbeit, abwasser, grund, grundJe, brennwert, zustand }], gelten ab dem Tag, bis der nächste beginnt.
//            arbeit: Strom und Gas in ct/kWh, Wasser (Frischwasser) in €/m³. abwasser: €/m³. grund: € je 'monat' oder 'jahr'
//   zu:      nur beim Gartenzähler, id des Wasserzählers. Sein Wasser kostet kein Abwasser
//   regelIds, abrechnung, zahlt: Abschläge, siehe abgleich()
window.Verbrauch = (function () {
  const TYPEN = {
    strom: { name: 'Strom', einheit: 'kWh', stellen: 0 },
    gas: { name: 'Gas', einheit: 'm³', stellen: 0 },
    wasser: { name: 'Wasser', einheit: 'm³', stellen: 1 },
    garten: { name: 'Gartenwasser', einheit: 'm³', stellen: 1 }
  };
  // Liegen zwei Stände weiter auseinander, sind die Monatswerte nur geschätzt.
  const LANG = 45;

  const nr = (d) => Date.parse(d) / 86400000; // Datum als Tageszahl
  const datum = (n) => new Date(n * 86400000).toISOString().slice(0, 10);
  const plus = (d, n) => datum(nr(d) + n);
  const tageIm = (d) => new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).getUTCDate();

  // Zahl aus deutscher Eingabe, NaN bei Unlesbarem. tausender: „18.420“ ist achtzehntausend (Zählerstand),
  // sonst ist ein einzelner Punkt ein Komma („0.952“ bei einem Preis).
  function zahl(text, tausender) {
    let s = String(text).trim().replace(/\s/g, '');
    if (s.includes(',') || (tausender && /^\d{1,3}(\.\d{3})+$/.test(s))) s = s.replace(/\./g, '').replace(',', '.');
    return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
  }

  const sortiert = (liste, feld) => [...(liste || [])].sort((a, b) => (a[feld] < b[feld] ? -1 : 1));
  const staende = (z) => sortiert(z.staende, 'datum');
  const preise = (z) => sortiert(z.preise, 'ab');
  const danach = (s) => s.neu ?? s.stand; // damit geht es nach diesem Tag weiter

  // Warum ein Stand nicht passt, leer, wenn alles stimmt. ohne: Datum des Standes, der gerade geändert wird
  function fehler(z, neu, ohne) {
    const liste = staende(z).filter((s) => s.datum !== ohne);
    if (liste.some((s) => s.datum === neu.datum)) return 'Für diesen Tag gibt es schon einen Stand. Tippe ihn in der Liste an, um ihn zu ändern.';
    const vor = liste.filter((s) => s.datum < neu.datum).pop();
    const nach = liste.find((s) => s.datum > neu.datum);
    if (vor && neu.stand < danach(vor)) return 'Der Stand ist kleiner als der davor.';
    if (nach && danach(neu) > nach.stand) return 'Der Stand ist größer als der danach.';
    return '';
  }

  // Verbrauch und Kosten je Tag, lückenlos vom Tag nach dem ersten bis zum letzten Stand. Zwischen zwei Ständen
  // ist jeder Tag gleich. kwh und kosten sind null, solange kein Preis gilt (bei Strom gibt es kwh immer).
  function tage(z, alle) {
    const wasser = z.typ === 'garten' ? alle.find((x) => x.id === z.zu) : null;
    const listePreise = preise(wasser || z);
    const garten = new Map();
    if (z.typ === 'wasser') for (const g of alle) if (g.typ === 'garten' && g.zu === z.id) for (const t of roh(g)) garten.set(t.datum, (garten.get(t.datum) || 0) + t.menge);
    return roh(z).map((t) => {
      const p = listePreise.filter((x) => x.ab <= t.datum).pop();
      const kwh = z.typ === 'strom' ? t.menge : z.typ === 'gas' && p ? t.menge * p.brennwert * p.zustand : null;
      let kosten = null;
      if (p && z.typ === 'garten') kosten = -t.menge * p.abwasser;
      else if (p) {
        const grund = (p.grundJe === 'jahr' ? p.grund / 12 : p.grund) / tageIm(t.datum);
        kosten = grund + (z.typ === 'wasser' ? t.menge * p.arbeit + (t.menge - (garten.get(t.datum) || 0)) * p.abwasser : (kwh * p.arbeit) / 100);
      }
      return { ...t, kwh, kosten };
    });
  }
  function roh(z) {
    const s = staende(z);
    const liste = [];
    for (let i = 1; i < s.length; i++) {
      const [a, b] = [nr(s[i - 1].datum), nr(s[i].datum)];
      const menge = (s[i].stand - danach(s[i - 1])) / (b - a);
      for (let d = a + 1; d <= b; d++) liste.push({ datum: datum(d), menge, lang: b - a > LANG });
    }
    return liste;
  }

  // Summe der Tage von bis einschließlich, null ohne Daten. ohnePreis: so viele Tage fehlen in kosten.
  function summe(liste, von, bis) {
    const teil = liste.filter((t) => t.datum >= von && t.datum <= bis);
    if (!teil.length) return null;
    const r = { von: teil[0].datum, bis: teil[teil.length - 1].datum, tage: teil.length, menge: 0, kwh: 0, kosten: 0, ohnePreis: 0, geschaetzt: teil.some((t) => t.lang) };
    for (const t of teil) {
      r.menge += t.menge;
      r.kwh = t.kwh === null || r.kwh === null ? null : r.kwh + t.kwh;
      if (t.kosten === null) r.ohnePreis++; else r.kosten += t.kosten;
    }
    if (r.ohnePreis === r.tage) r.kosten = null;
    return r;
  }

  // Dieselben Tage ein Jahr früher, null, wenn sie nicht vollständig vorliegen.
  function vorjahr(liste, s) {
    const zurueck = (d) => `${Number(d.slice(0, 4)) - 1}${d.slice(4) === '-02-29' ? '-02-28' : d.slice(4)}`;
    const [von, bis] = [zurueck(s.von), zurueck(s.bis)];
    return liste.length && liste[0].datum <= von && liste[liste.length - 1].datum >= bis ? summe(liste, von, bis) : null;
  }

  // Zähler, deren Abschläge aus denselben Regeln kommen, z. B. Strom und Gas in einer Abbuchung.
  function gruppen(alle, regeln) {
    const da = new Set(regeln.map((r) => r.id));
    let liste = [];
    for (const z of alle) {
      const ids = (z.regelIds || []).filter((id) => da.has(id));
      if (!ids.length) continue;
      const dazu = liste.filter((g) => ids.some((id) => g.ids.has(id)));
      liste = [...liste.filter((g) => !dazu.includes(g)), { zaehler: [...dazu.flatMap((g) => g.zaehler), z], ids: new Set([...dazu.flatMap((g) => [...g.ids]), ...ids]) }];
    }
    return liste;
  }

  // Berechnete Kosten und Zahlungen einer Gruppe seit der letzten Abrechnung (abrechnung: letzter Tag, den sie
  // umfasst), sonst seit Jahresbeginn. Erstattungen zählen nicht, sie gehören meist zur alten Abrechnung.
  // zahlt: { Umsatz-id: true/false }, von Hand geändert. null, wenn noch Zählerstände fehlen.
  function abgleich(g, alle, umsaetze) {
    const reihen = g.zaehler.map((z) => tage(z, alle));
    if (reihen.some((r) => !r.length)) return null;
    const bis = reihen.map((r) => r[r.length - 1].datum).sort()[0];
    const von = [...reihen.map((r) => r[0].datum), ...g.zaehler.map((z) => (z.abrechnung ? plus(z.abrechnung, 1) : `${bis.slice(0, 4)}-01-01`))].sort().pop();
    if (von > bis) return null;
    const summen = reihen.map((r) => summe(r, von, bis));
    const zahlt = Object.assign({}, ...g.zaehler.map((z) => z.zahlt));
    const zahlungen = umsaetze.filter((t) => g.ids.has(t.ruleId) && t.date >= von && t.date <= bis)
      .map((t) => ({ t, zaehlt: zahlt[t.id] ?? t.amount < 0 }));
    return {
      von, bis, zahlungen,
      ohnePreis: summen.some((s) => s.ohnePreis),
      kosten: summen.reduce((a, s) => a + s.kosten, 0),
      gezahlt: zahlungen.reduce((a, x) => a - (x.zaehlt ? x.t.amount : 0), 0)
    };
  }

  return { TYPEN, zahl, plus, staende, preise, danach, fehler, tage, summe, vorjahr, gruppen, abgleich };
})();
