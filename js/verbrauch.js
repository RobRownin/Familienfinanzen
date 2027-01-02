// Verbrauch von Strom, Gas und Wasser aus Zählerständen, dazu die Kosten aus den Preisen.
// Ein Zähler: { id, name, typ, staende, preise, regelIds, abrechnung, zahlt }
//   staende: [{ datum, stand, neu }], Stand am Ende des Tages. neu: Anfangsstand des neuen Zählers, wenn an dem Tag getauscht wurde
//   preise:  [{ ab, arbeit, abwasser, grund, abwasserGrund, grundJe, brennwert, zustand }], gelten ab dem Tag, bis der nächste beginnt.
//            arbeit: Strom und Gas in ct/kWh, Wasser (Frischwasser) in €/m³. abwasser: €/m³. grund: € je 'tag', 'monat' oder 'jahr'
//            abwasserGrund: nur Wasser, zweiter Grundpreis für Schmutzwasser. Fehlt bei Preisen von vor v0.55.0, dann steckt alles in grund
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

  // ---------- Liste mit Ständen einfügen ----------
  const MONATE = ['jan', 'feb', 'mär', 'apr', 'mai', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dez'];
  // „30.09.2023“, „30. Sep. 23“, „30. September 2023“ oder „2023-09-30“ am Anfang der Zeile: [Datum, Rest]. Datum leer, wenn unlesbar
  function datumLesen(text) {
    const s = text.trim();
    const iso = s.match(/^(\d{4})-(\d\d)-(\d\d)(?!\d)/);
    const m = iso || s.match(/^(\d{1,2})\.\s*(\d{1,2}|[a-zä]{3,9})\.?\s*((?:19|20)\d\d|\d\d)(?![\d.,])/i);
    if (!m) return ['', s];
    const kurz = m[2].toLowerCase().slice(0, 3).replace(/^(mrz|mar)$/, 'mär');
    const monat = /^\d/.test(m[2]) ? Number(m[2]) : MONATE.indexOf(kurz) + 1;
    const d = iso ? m[0] : `${m[3].length === 2 ? '20' : ''}${m[3]}-${String(monat).padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    return [gibtEs(d) ? d : '', s.slice(m[0].length)];
  }
  const gibtEs = (d) => !Number.isNaN(nr(d)) && datum(nr(d)) === d; // kein 31. Juni
  // Erste Zahl, danach dürfen Einheit oder weitere Spalten folgen
  function standLesen(text) {
    const s = text.trim().replace(/^[;:=|]\s*/, '');
    const m = s.match(/^\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:,\d+)?(?![\d.,])/) || s.match(/^\d[\d.,]*/);
    return m ? zahl(m[0], true) : NaN;
  }
  // Je Zeile Datum und Stand, auch aus Excel kopiert (Spalten mit Tab, weitere Spalten zählen nicht).
  // Zeilen ohne Datum und Stand fallen weg, z. B. die Überschrift. Neueste zuerst wird umgedreht.
  function listeLesen(text) {
    const zeilen = [];
    for (const roh of text.split(/\r?\n/)) {
      const spalten = roh.split('\t');
      const tab = spalten.length > 1;
      if (!/\d/.test(tab ? spalten[0] + spalten[1] : roh)) continue;
      const [d, rest] = datumLesen(tab ? spalten[0] : roh);
      zeilen.push({ roh: (tab ? spalten.slice(0, 2).join(' ') : roh).trim(), datum: d, stand: tab || d ? standLesen(tab ? spalten[1] : rest) : NaN });
    }
    const daten = zeilen.map((z) => z.datum).filter(Boolean);
    const faellt = daten.filter((d, i) => i && d < daten[i - 1]).length;
    return faellt > (daten.length - 1) / 2 ? zeilen.reverse() : zeilen;
  }

  // Die längste Reihe von Zeilen, deren Datum steigt. Was nicht dazugehört, hat vermutlich ein falsches Datum.
  function inReihe(zeilen) {
    const beste = [];
    zeilen.forEach((z, i) => {
      const vor = beste.filter((b, k) => zeilen[k].datum < z.datum).reduce((a, b) => (b.length > a.length ? b : a), []);
      beste[i] = [...vor, z];
    });
    return new Set(beste.reduce((a, b) => (b.length > a.length ? b : a), []));
  }

  // Was beim Einfügen herauskommt. zeilen: [{ roh, datum, stand, weg, ersetzen, amTag, tausch: { datum, ende, neu } }]
  // amTag: zwei Stände vom selben Tag sind Ende des alten und Anfang des neuen Zählers, der größere ist das Ende
  // Ergebnis: { staende, neu, fehler, zeilen }, zeilen in derselben Reihenfolge mit
  //   fehler (so nicht speicherbar), hinweis (nur ansehen), da (schon gespeichert), menge und tage seit dem Stand davor,
  //   vorschlag (Datum), alt (gespeicherter Stand desselben Tages), paar: [davor, danach], wenn der Stand fällt,
  //   amTag: [Ende, Anfang], wenn ein Tausch an diesem Tag möglich ist, anfang (ist der Anfangsstand des neuen Zählers)
  function listePruefen(z, zeilen, heute, zeigen) {
    const erg = new Map(zeilen.map((r) => [r, {}]));
    const e = (r) => erg.get(r);
    const lesbar = zeilen.filter((r) => {
      if (r.weg) return false;
      if (!r.datum) e(r).fehler = r.roh ? `Datum nicht lesbar: „${r.roh}“` : 'Datum fehlt.';
      else if (Number.isNaN(r.stand)) e(r).fehler = 'Stand fehlt oder ist nicht lesbar.';
      else if (r.datum > heute) e(r).fehler = 'Das Datum liegt in der Zukunft.';
      return !e(r).fehler;
    });

    // Falsches oder doppeltes Datum innerhalb der Liste
    const reihe = inReihe(lesbar);
    const gut = [...reihe];
    const gespeichert = new Map(staende(z).map((s) => [s.datum, s]));
    const getauscht = new Map(); // Datum → { ende, anfang }, beides Zeilen der Liste
    for (const r of lesbar.filter((x) => !reihe.has(x))) {
      const gleich = gut.find((x) => x.datum === r.datum);
      if (gleich && gleich.stand === r.stand) { e(r).da = 'Steht doppelt in der Liste.'; continue; }
      if (gleich && !getauscht.has(r.datum)) {
        const [ende, anfang] = gleich.stand > r.stand ? [gleich, r] : [r, gleich];
        const alt = gespeichert.get(r.datum);
        if (alt && alt.stand === ende.stand && alt.neu === anfang.stand) { e(r).da = 'Schon gespeichert.'; continue; }
        e(r).amTag = [ende.stand, anfang.stand];
        if (r.amTag) { getauscht.set(r.datum, { ende, anfang }); continue; }
      }
      const i = lesbar.indexOf(r);
      const vor = lesbar.slice(0, i).reverse().find((x) => reihe.has(x));
      const nach = lesbar.slice(i).find((x) => reihe.has(x));
      // Ein Jahr daneben ist der häufigste Tippfehler
      e(r).vorschlag = [-1, 1].map((n) => `${Number(r.datum.slice(0, 4)) + n}${r.datum.slice(4)}`)
        .find((d) => gibtEs(d) && d <= heute && (!vor || d > vor.datum) && (!nach || d < nach.datum) && (vor || nach));
      if (!gleich && !fehler({ staende: gut }, r)) { // vielleicht nur anders sortiert
        gut.push(r);
        if (e(r).vorschlag) e(r).hinweis = 'Das Datum fällt aus der Reihe. Stimmt das Jahr?';
        continue;
      }
      e(r).fehler = gleich ? `Das Datum gibt es in der Liste schon, mit dem Stand ${zeigen(gleich)}.` : 'Das Datum passt nicht zu den Zeilen davor und danach.';
    }

    // Mit den gespeicherten Ständen zusammenführen
    const alle = new Map([...gespeichert].map(([d, s]) => [d, { ...s }]));
    const von = new Map(); // Datum → Zeile
    let dazu = 0; // Anfangsstände, die zusammen mit dem Endstand neu sind
    for (const r of gut) {
      const alt = alle.get(r.datum);
      const t = getauscht.get(r.datum);
      if (t) e(t.anfang).anfang = true;
      if (alt && !t && (alt.stand === r.stand || alt.neu === r.stand)) { e(r).da = 'Schon gespeichert.'; continue; }
      // Der Endstand ist schon gespeichert, es fehlt nur der Anfang des neuen Zählers
      if (alt && alt.neu === undefined && (t ? alt.stand === t.ende.stand : r.stand < alt.stand)) {
        if (t) e(t.ende).da = 'Schon gespeichert.';
        else e(r).amTag = [alt.stand, r.stand];
        if (t || r.amTag) {
          const anfang = t ? t.anfang : r;
          e(anfang).anfang = true;
          alle.set(r.datum, { ...alt, neu: anfang.stand });
          von.set(r.datum, anfang);
          continue;
        }
      }
      if (alt) {
        e(r).alt = alt;
        if (!r.ersetzen) { e(r).fehler = `Für diesen Tag ist schon ${zeigen(alt)} gespeichert.`; continue; }
      }
      alle.set(r.datum, { ...alt, datum: r.datum, stand: r.stand, ...(t && { stand: t.ende.stand, neu: t.anfang.stand }) });
      von.set(r.datum, t ? t.ende : r);
      if (t) dazu++;
    }
    const liste = sortiert([...alle.values()], 'datum');
    const ergebnis = new Map(liste.map((s) => [s.datum, s]));
    const abschnitte = [];
    for (let i = 1; i < liste.length; i++) {
      const [a, b] = [liste[i - 1], liste[i]];
      const r = von.get(b.datum) || von.get(a.datum);
      let menge = b.stand - danach(a);
      if (menge < 0 && r) {
        e(r).paar = [a, b];
        const t = r.tausch;
        if (!t) e(r).fehler = r.datum === b.datum ? `Kleiner als der Stand davor (${zeigen({ stand: danach(a) })} am ${zeigen(a, true)}).` : `Größer als der gespeicherte Stand danach (${zeigen(b)} am ${zeigen(b, true)}).`;
        else {
          const amEnde = t.datum === b.datum; // dann ist der abgelesene Stand schon der Anfang des neuen
          const start = amEnde ? b.stand : t.neu;
          if (!t.datum || t.datum < a.datum || t.datum > b.datum || (t.datum === a.datum && a.neu !== undefined) || (amEnde && b.neu !== undefined)) e(r).fehler = `Der Tausch muss zwischen dem ${zeigen(a, true)} und dem ${zeigen(b, true)} liegen.`;
          else if (Number.isNaN(t.ende) || t.ende < danach(a)) e(r).fehler = `Der Endstand des alten Zählers muss mindestens ${zeigen({ stand: danach(a) })} sein.`;
          else if (Number.isNaN(start) || start > b.stand) e(r).fehler = `Der Anfangsstand des neuen Zählers darf höchstens ${zeigen(b)} sein.`;
          else {
            menge = t.ende - danach(a) + b.stand - start;
            // Aus ergebnis nehmen: am selben Tag kann schon der Tausch davor eingetragen sein
            ergebnis.set(t.datum, { ...ergebnis.get(t.datum), datum: t.datum, stand: t.ende, neu: start });
          }
        }
      }
      abschnitte.push({ r: von.get(b.datum), menge, tage: nr(b.datum) - nr(a.datum) });
    }
    // Viel mehr je Tag als davor, danach und im Mittel: meist ein falsches Datum oder ein Tippfehler
    const jeTag = abschnitte.map((x) => x.menge / x.tage);
    const mitte = [...jeTag].sort((a, b) => a - b)[Math.floor((jeTag.length - 1) / 2)];
    abschnitte.forEach(({ r, menge, tage: n }, i) => {
      if (!r || e(r).fehler || e(r).anfang || menge < 0) return;
      Object.assign(e(r), { menge, tage: n });
      const rundum = [mitte, jeTag[i - 1], jeTag[i + 1]].filter((v) => v !== undefined);
      if (jeTag.length > 2 && menge > 5 && rundum.every((v) => jeTag[i] > 4 * v)) e(r).hinweis ||= 'Viel mehr je Tag als sonst. Stimmen Datum und Stand?';
    });
    const ergebnisse = zeilen.map(e);
    return { staende: sortiert([...ergebnis.values()], 'datum'), neu: von.size + dazu, fehler: ergebnisse.filter((x) => x.fehler).length, zeilen: ergebnisse };
  }

  // Brutto aus mehreren Netto-Preisen, gerundet auf stellen. NaN, wenn einer unlesbar ist
  function brutto(netto, steuer, stellen) {
    const v = netto.reduce((a, b) => a + b, 0) * (1 + steuer / 100);
    return Math.round(Number((v * 10 ** stellen).toFixed(6))) / 10 ** stellen; // toFixed: sonst wird aus 1,005 manchmal 1,00
  }

  // Grundpreis (beim Wasser beide zusammen) für einen Tag
  function grundAmTag(p, d) {
    const summe = p.grund + (p.abwasserGrund || 0);
    return p.grundJe === 'tag' ? summe : (p.grundJe === 'jahr' ? summe / 12 : summe) / tageIm(d);
  }

  // Verbrauch und Kosten je Tag, lückenlos vom Tag nach dem ersten bis zum letzten Stand. Zwischen zwei Ständen
  // ist jeder Tag gleich. kwh und kosten sind null, solange kein Preis gilt (bei Strom gibt es kwh immer).
  // grund: der Teil der Kosten, der auch ohne Verbrauch anfällt
  function tage(z, alle) {
    const wasser = z.typ === 'garten' ? alle.find((x) => x.id === z.zu) : null;
    const listePreise = preise(wasser || z);
    const garten = new Map();
    if (z.typ === 'wasser') for (const g of alle) if (g.typ === 'garten' && g.zu === z.id) for (const t of roh(g)) garten.set(t.datum, (garten.get(t.datum) || 0) + t.menge);
    return roh(z).map((t) => {
      const p = listePreise.filter((x) => x.ab <= t.datum).pop();
      const kwh = z.typ === 'strom' ? t.menge : z.typ === 'gas' && p ? t.menge * p.brennwert * p.zustand : null;
      let kosten = null;
      const grund = p && z.typ !== 'garten' ? grundAmTag(p, t.datum) : 0;
      if (p && z.typ === 'garten') kosten = -t.menge * p.abwasser;
      else if (p) {
        kosten = grund + (z.typ === 'wasser' ? t.menge * p.arbeit + (t.menge - (garten.get(t.datum) || 0)) * p.abwasser : (kwh * p.arbeit) / 100);
      }
      return { ...t, kwh, kosten, grund };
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
    const r = { von: teil[0].datum, bis: teil[teil.length - 1].datum, tage: teil.length, menge: 0, kwh: 0, kosten: 0, grund: 0, ohnePreis: 0, geschaetzt: teil.some((t) => t.lang) };
    for (const t of teil) {
      r.menge += t.menge;
      r.kwh = t.kwh === null || r.kwh === null ? null : r.kwh + t.kwh;
      if (t.kosten === null) r.ohnePreis++; else r.kosten += t.kosten;
      r.grund += t.grund;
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

  // Kosten mehrerer Zähler zusammen. liste: [{ z, reihe }], reihe aus tage(). kosten ist null, wenn es gar keine gibt.
  // fehlt: [{ z, ohneStand, ohnePreis }], Zähler, die nicht für alle Tage von bis Kosten haben, mit der Zahl dieser Tage
  function gesamt(liste, von, bis) {
    const soll = nr(bis) - nr(von) + 1;
    const teile = liste.map(({ z, reihe }) => ({ z, s: summe(reihe, von, bis) }));
    const mit = teile.filter(({ s }) => s && s.kosten !== null).map(({ s }) => s);
    return {
      kosten: mit.length ? mit.reduce((a, s) => a + s.kosten, 0) : null,
      grund: mit.reduce((a, s) => a + s.grund, 0),
      geschaetzt: mit.some((s) => s.geschaetzt),
      fehlt: teile.map(({ z, s }) => ({ z, ohneStand: soll - (s ? s.tage : 0), ohnePreis: s ? s.ohnePreis : 0 })).filter((f) => f.ohneStand || f.ohnePreis)
    };
  }

  // Wann im Jahr abgelesen wurde, für die Grafik. x: Lage im Jahr von 0 bis 1, jeder Monat gleich breit
  //   punkte: Stände aus dem Jahr. stuecke: Verbindungen [{ x1, w1, x2, w2, lang }], am Jahreswechsel abgeschnitten
  //   luecken: mehr als LANG Tage ohne Ablesung [{ x1, x2, von, bis, tage }], bis leer: seitdem nicht mehr abgelesen
  function ablesungen(z, jahr, heute) {
    const [anfang, ende] = [`${jahr}-01-01`, `${jahr}-12-31`];
    const lage = (d) => (d < anfang ? 0 : d > ende ? 1 : (Number(d.slice(5, 7)) - 1 + (Number(d.slice(8)) - 0.5) / tageIm(d)) / 12);
    const liste = staende(z);
    const stuecke = [], luecken = [];
    const luecke = (von, bis) => {
      const tage = nr(bis || heute) - nr(von);
      if (tage > LANG) luecken.push({ x1: lage(von), x2: lage(bis || heute), von, bis, tage });
    };
    liste.slice(1).forEach((b, i) => {
      const a = liste[i];
      if (b.datum < anfang || a.datum > ende) return;
      const tage = nr(b.datum) - nr(a.datum);
      const am = (d) => danach(a) + ((b.stand - danach(a)) * (nr(d) - nr(a.datum))) / tage;
      stuecke.push({ x1: lage(a.datum), w1: a.datum < anfang ? am(anfang) : danach(a), x2: lage(b.datum), w2: b.datum > ende ? am(ende) : b.stand, lang: tage > LANG });
      luecke(a.datum, b.datum);
    });
    const letzter = liste[liste.length - 1];
    if (letzter && letzter.datum <= ende && heute >= anfang) luecke(letzter.datum, '');
    return { punkte: liste.filter((s) => s.datum >= anfang && s.datum <= ende).map((s) => ({ ...s, x: lage(s.datum) })), stuecke, luecken };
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
      grund: summen.reduce((a, s) => a + s.grund, 0),
      gezahlt: zahlungen.reduce((a, x) => a - (x.zaehlt ? x.t.amount : 0), 0)
    };
  }

  return { TYPEN, LANG, ablesungen, zahl, brutto, plus, staende, preise, danach, fehler, listeLesen, listePruefen, tage, summe, vorjahr, gesamt, gruppen, abgleich };
})();
