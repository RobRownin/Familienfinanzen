// Bestand, Einstand und Gewinne aus den Buchungen im Depot. Nichts davon ist gespeichert, es wird immer neu gerechnet.
// Buchung: { accountId, date, zeit, ref, typ, vorgang, isin, name, klasse, stueck, kurs, betrag, gebuehr, steuer }
// typ: kauf | verkauf | ertrag (Dividende, Kupon) | erloes (Rückzahlung in Geld) | kapital (Stücke ohne Kauf, z. B. Split)
// typ einstand: von Hand eingetragener Einstand für Stücke ohne Kauf, { zu, betrag, vonIsin }, siehe abspalten()
// Zuerst gekaufte Stücke gelten als zuerst verkauft (FIFO). Gebühren zählen zum Einstand oder mindern den Erlös.
window.Depot = (function () {
  const NICHTS = 1e-9; // Rest durch Rundung
  const cent = (v) => Math.round(v * 100);
  const REIHE = ['kauf', 'kapital', 'verkauf', 'ertrag', 'erloes']; // bei gleicher Uhrzeit

  // Neue ISIN ohne eigene Ausbuchung der alten: hier nur, was belegt ist.
  // Unilever, Zusammenlegung 9 zu 8 im Dezember 2025: eurex.com, „Unilever Plc: Consolidation / ISIN change“
  const NACHFOLGER = { GB00BVZK7T90: 'GB00B10RZP78' };
  const ENDE = /MATURITY|LIQUIDATION|REDEMPTION/; // Rückzahlung in Geld
  const wort = (b) => (b.name || '').toLowerCase().split(/[^a-z0-9äöüß]+/).filter(Boolean)[0] || '';
  const tageZwischen = (a, b) => Math.abs(Date.parse(a.date) - Date.parse(b.date)) / 86400000;

  // Bekommt ein Wertpapier eine neue ISIN, geht das alte raus und das neue rein. Beide werden verbunden (nach, von),
  // damit der Einstand mitwandert. Nur wenn eindeutig ist, was zusammengehört, sonst bleibt es beim Hinweis.
  function umtausch(liste) {
    const offen = (vorzeichen) => liste.filter((b) => b.typ === 'kapital' && b.stueck * vorzeichen > NICHTS && !b.nach && !b.von && !ENDE.test(b.vorgang));
    const verbinden = (passt) => {
      const [raus, rein] = [offen(-1), offen(1)];
      for (const a of raus) {
        const neu = rein.filter((b) => passt(a, b));
        if (neu.length !== 1 || raus.filter((x) => passt(x, neu[0])).length !== 1) continue;
        const [b] = neu;
        a.nach = b.isin;
        b.von = a;
        a.zeit = b.zeit = a.zeit > b.zeit ? a.zeit : b.zeit;
      }
    };
    const anders = (a, b) => a.accountId === b.accountId && a.isin !== b.isin;
    verbinden((a, b) => anders(a, b) && NACHFOLGER[b.isin] === a.isin);
    verbinden((a, b) => anders(a, b) && a.date === b.date && a.vorgang === b.vorgang);
    verbinden((a, b) => anders(a, b) && tageZwischen(a, b) <= 7 && wort(a) && wort(a) === wort(b));
    for (const b of offen(1)) {
      const alt = NACHFOLGER[b.isin];
      if (!alt) continue;
      const stueck = liste.reduce((s, x) => s + (x.accountId === b.accountId && x.isin === alt && x.zeit <= b.zeit && ['kauf', 'verkauf', 'kapital'].includes(x.typ) ? x.stueck : 0), 0);
      if (stueck <= NICHTS) continue;
      const a = { ...b, ref: `${b.ref}|alt`, isin: alt, name: '', stueck: -stueck, nach: b.isin };
      b.von = a;
      liste.push(a);
    }
  }

  const kapitalId = (b) => [b.accountId, b.isin, b.date, b.vorgang].join('|');

  // Gehen bei einem Split alte Stücke raus und neue rein, zählt nur der Unterschied.
  function zusammengefasst(buchungen) {
    const kapital = new Map();
    const liste = [];
    for (const b of buchungen) {
      if (b.typ === 'einstand') continue;
      if (b.typ !== 'kapital') { liste.push(b); continue; }
      const key = kapitalId(b);
      if (kapital.has(key)) { kapital.get(key).stueck += b.stueck; continue; }
      kapital.set(key, { ...b });
      liste.push(kapital.get(key));
    }
    umtausch(liste);
    return liste.sort((a, b) => (a.zeit < b.zeit ? -1 : a.zeit > b.zeit ? 1 : REIHE.indexOf(a.typ) - REIHE.indexOf(b.typ) || (a.nach ? -1 : 0) - (b.nach ? -1 : 0)));
  }

  // Posten: { stueck, kosten, gebuehr, tag }. tag: Kaufdatum, fehlt, wenn es nicht bekannt ist. gebuehr ist der Teil der Kosten, der auf Kaufgebühren entfällt, und fehlt, wenn es keine gab.
  const teilen = (x, teil) => ({ stueck: x.stueck * teil, kosten: x.kosten === null ? null : x.kosten * teil, gebuehr: (x.gebuehr || 0) * teil, tag: x.tag });

  // Nimmt Stücke heraus, die ältesten zuerst. Liefert ihre Kosten, null, wenn sie nicht vollständig bekannt sind.
  // raus: sammelt auf Wunsch die entnommenen Posten.
  function entnehmen(p, stueck, raus = []) {
    let offen = stueck, kosten = 0, bekannt = true;
    while (offen > NICHTS && p.posten.length) {
      const [x] = p.posten;
      const teil = Math.min(1, offen / x.stueck);
      if (x.kosten === null) bekannt = false; else kosten += x.kosten * teil;
      raus.push(teilen(x, teil));
      offen -= x.stueck * teil;
      if (x.stueck * (1 - teil) < NICHTS) p.posten.shift();
      else p.posten[0] = teilen(x, 1 - teil);
    }
    if (offen > NICHTS * 10) { p.hinweise.add('Für einen Teil der verkauften Stücke fehlt der Kauf. Vermutlich reicht die Datei nicht bis zur Eröffnung des Depots zurück.'); return null; }
    return bekannt ? kosten : null;
  }

  // Neue Stücke aus einer Abspaltung: Der eingetragene Einstand geht beim alten Wertpapier (quelle) ab. Jeder Kauf dort
  // gibt denselben Anteil ab, so bleibt die Reihenfolge für FIFO erhalten. Ohne Quelle ist es einfach der Einstand.
  function abspalten(p, quelle, stueck, betrag) {
    const vorhanden = quelle ? quelle.posten.reduce((s, x) => s + (x.kosten || 0), 0) : 0;
    if (!quelle || quelle.posten.some((x) => x.kosten === null) || betrag > vorhanden) { p.posten.push({ stueck, kosten: betrag }); return !quelle; }
    const alle = quelle.posten.reduce((s, x) => s + x.stueck, 0);
    const teil = betrag / vorhanden;
    p.posten.push(...quelle.posten.map((x) => ({ stueck: stueck * x.stueck / alle, kosten: x.kosten * teil, gebuehr: (x.gebuehr || 0) * teil, tag: x.tag })));
    quelle.posten = quelle.posten.map((x) => ({ ...x, kosten: x.kosten * (1 - teil), gebuehr: (x.gebuehr || 0) * (1 - teil) }));
    return true;
  }

  // Für die Rendite pro Jahr: Wertpapiere, zwischen denen Stücke ohne Geld gewandert sind (neue ISIN, Abspaltung), gehören
  // zusammen, einzeln ließe sie sich mit Verkäufen nicht rechnen. stroeme: Geld rein (−) und raus (+), vor Steuern.
  // luecke: Käufe fehlen oder ihr Datum ist unbekannt. verloren: Einstand ohne Verkauf ausgebuchter Stücke
  const neueGruppe = () => ({ stroeme: [], gekauft: 0, luecke: false, verloren: 0, papiere: [] });
  function zusammenlegen(papiere, p, q) {
    const [a, b] = [p.gruppe, q.gruppe];
    if (a === b) return;
    a.stroeme.push(...b.stroeme);
    a.gekauft += b.gekauft;
    a.luecke = a.luecke || b.luecke;
    a.verloren += b.verloren;
    for (const x of papiere.values()) if (x.gruppe === b) x.gruppe = a;
  }

  function rechnen(buchungen) {
    const vonHand = new Map(buchungen.filter((b) => b.typ === 'einstand').map((b) => [b.zu, b]));
    const papiere = new Map();
    const verlauf = new Map(); // Depot -> [{ tag, einstand }], Einstand nach jeder Buchung
    const jahre = new Map();
    const jahr = (b) => {
      const j = b.date.slice(0, 4);
      if (!jahre.has(j)) jahre.set(j, { jahr: j, gekauft: 0, verkauft: 0, gewinn: 0, ertraege: 0 });
      return jahre.get(j);
    };
    const fuerSteuer = []; // Gewinne, Verluste und Erträge vor Steuern, betrag null: unbekannt. Siehe freibetrag.js
    for (const b of zusammengefasst(buchungen)) {
      const key = `${b.accountId}|${b.isin}`;
      if (!papiere.has(key)) papiere.set(key, { key, accountId: b.accountId, isin: b.isin, name: b.isin, klasse: b.klasse, posten: [], gewinn: 0, ertraege: 0, hinweise: new Set(), buchungen: [], ohneEinstand: [], ausgebucht: [], gruppe: neueGruppe() });
      const p = papiere.get(key);
      if (b.name) p.name = b.name;
      if (b.klasse) p.klasse = b.klasse;
      const steuerlich = (art, betrag) => fuerSteuer.push({ accountId: b.accountId, id: b.isin || p.name, name: p.name, klasse: p.klasse, date: b.date, art, betrag });
      const gewinn = (v) => { p.gewinn += v; jahr(b).gewinn += v; steuerlich('verkauf', v); };
      const ohneGewinn = () => { steuerlich('verkauf', null); p.hinweise.add('Ein Verkauf zählt nicht im Gewinn, weil sein Einstand nicht bekannt ist.'); };
      const bestand = p.posten.reduce((s, x) => s + x.stueck, 0);
      const kostenJetzt = () => [...papiere.values()].reduce((s, q) => s + (q.accountId === b.accountId ? q.posten.reduce((t, x) => t + (x.kosten || 0), 0) : 0), 0);
      const vorher = kostenJetzt();
      const strom = (betrag) => p.gruppe.stroeme.push({ tag: b.date, betrag, art: b.typ });
      let ergebnis = null; // Gewinn oder Verlust dieser Buchung, falls bekannt
      if (b.typ === 'kauf') {
        const kosten = -(b.betrag + b.gebuehr);
        p.posten.push({ stueck: b.stueck, kosten, gebuehr: -b.gebuehr, tag: b.date });
        jahr(b).gekauft += kosten;
        strom(-kosten);
        p.gruppe.gekauft += kosten;
      } else if (b.typ === 'verkauf') {
        const erloes = b.betrag + b.gebuehr;
        const kosten = entnehmen(p, -b.stueck);
        jahr(b).verkauft += erloes;
        strom(erloes);
        if (kosten === null) p.gruppe.luecke = true;
        if (kosten === null) ohneGewinn(); else { ergebnis = erloes - kosten; gewinn(ergebnis); }
      } else if (b.typ === 'ertrag') {
        const netto = b.betrag + b.gebuehr + b.steuer;
        p.ertraege += netto;
        strom(b.betrag + b.gebuehr);
        steuerlich('ertrag', b.betrag);
        jahr(b).ertraege += netto;
      } else if (b.typ === 'erloes') {
        jahr(b).verkauft += b.betrag + b.gebuehr;
        gewinn(b.betrag + b.gebuehr);
        strom(b.betrag + b.gebuehr);
      } else if (b.nach) {
        b.posten = [];
        entnehmen(p, -b.stueck, b.posten);
        const da = b.posten.reduce((s, x) => s + x.stueck, 0);
        if (-b.stueck - da > NICHTS * 10) b.posten.push({ stueck: -b.stueck - da, kosten: null });
      } else if (b.von) {
        const faktor = b.stueck / -b.von.stueck;
        zusammenlegen(papiere, p, papiere.get(`${b.accountId}|${b.von.isin}`));
        p.posten.push(...b.von.posten.map((x) => ({ ...x, stueck: x.stueck * faktor })));
        if (b.von.posten.some((x) => x.kosten === null)) p.gruppe.luecke = true;
        if (b.von.posten.some((x) => x.kosten === null)) p.hinweise.add('Für einen Teil der umgetauschten Stücke fehlt der Kauf. Ihr Einstand fehlt hier.');
      } else if (/SPLIT/.test(b.vorgang) && bestand > NICHTS && bestand + b.stueck > NICHTS) {
        const faktor = (bestand + b.stueck) / bestand;
        p.posten = p.posten.map((x) => ({ ...x, stueck: x.stueck * faktor }));
      } else if (b.stueck > 0) {
        const e = vonHand.get(kapitalId(b));
        if (!b.kurs) {
          // Woher die Stücke stammen können: was in diesem Moment im selben Depot liegt
          const quellen = [...papiere.values()].filter((q) => q !== p && q.accountId === b.accountId && q.posten.length && q.posten.every((x) => x.kosten !== null));
          p.ohneEinstand.push({ zu: kapitalId(b), date: b.date, stueck: b.stueck, quellen: quellen.map((q) => ({ isin: q.isin, name: q.name, einstand: q.posten.reduce((s, x) => s + x.kosten, 0) })), eintrag: e || null });
        }
        const quelle = e && e.vonIsin && papiere.get(`${b.accountId}|${e.vonIsin}`);
        if (!b.kurs && quelle) zusammenlegen(papiere, p, quelle);
        else p.gruppe.luecke = true; // wann und für wie viel gekauft wurde, ist nicht bekannt
        if (b.kurs) p.posten.push({ stueck: b.stueck, kosten: b.stueck * b.kurs });
        else if (e) {
          if (!abspalten(p, quelle, b.stueck, e.betrag)) p.hinweise.add('Der eingetragene Einstand ließ sich beim alten Wertpapier nicht abziehen. Bitte prüfe ihn unter „Einstand ändern“.');
        } else {
          p.posten.push({ stueck: b.stueck, kosten: null });
          p.hinweise.add('Stücke wurden ohne Kauf eingebucht, z. B. durch eine Abspaltung. Ihr Einstand steht nicht in der Datei. Solange er fehlt, ist der Einstand des Wertpapiers, aus dem sie stammen, zu hoch.');
        }
      } else if (b.stueck < 0) {
        const kosten = entnehmen(p, -b.stueck);
        if (kosten === null) p.gruppe.luecke = true;
        // Der Erlös steht in einer eigenen Buchung.
        if (/MATURITY|LIQUIDATION|REDEMPTION/.test(b.vorgang)) { if (kosten === null) ohneGewinn(); else gewinn(-kosten); }
        else { p.gruppe.verloren += kosten || 0; p.ausgebucht.push({ zu: `${kapitalId(b)}|${b.stueck}`, date: b.date, stueck: -b.stueck }); }
      }
      p.buchungen.push({ ...b, ergebnis });
      if (!verlauf.has(b.accountId)) verlauf.set(b.accountId, []);
      const schritte = verlauf.get(b.accountId);
      schritte.push({ tag: b.zeit.slice(0, 10), einstand: (schritte.length ? schritte[schritte.length - 1].einstand : 0) + kostenJetzt() - vorher });
    }
    const alle = [...papiere.values()].map((p) => {
      const stueck = p.posten.reduce((s, x) => s + x.stueck, 0);
      const mitKosten = p.posten.filter((x) => x.kosten !== null);
      const einstand = mitKosten.reduce((s, x) => s + x.kosten, 0);
      const bezahlt = mitKosten.reduce((s, x) => s + x.stueck, 0);
      return { ...p, stueck, einstand, gebuehren: mitKosten.reduce((s, x) => s + (x.gebuehr || 0), 0), schnitt: bezahlt > NICHTS ? einstand / bezahlt : null, hinweise: [...p.hinweise], buchungen: p.buchungen.reverse() };
    });
    for (const p of alle) p.gruppe.papiere.push(p);
    return {
      verlauf,
      fuerSteuer,
      bestand: alle.filter((p) => p.stueck > NICHTS).sort((a, b) => b.einstand - a.einstand || a.name.localeCompare(b.name, 'de')),
      frueher: alle.filter((p) => p.stueck <= NICHTS).sort((a, b) => (a.buchungen[0].date < b.buchungen[0].date ? 1 : -1)),
      jahre: [...jahre.values()].sort((a, b) => (a.jahr < b.jahr ? 1 : -1))
    };
  }

  // Einstand eines Depots am Ende eines Tages. schritte: aus rechnen().verlauf
  function einstandAm(schritte, tag) {
    let wert = 0;
    for (const s of schritte || []) { if (s.tag > tag) break; wert = s.einstand; }
    return Math.max(0, cent(wert) / 100);
  }

  // Ergebnis, wenn so viele Stücke verkauft werden, die ältesten zuerst. steuerfrei: Teilfreistellung in Prozent.
  // null, wenn der Einstand dieser Stücke nicht vollständig bekannt ist.
  function verkauf(posten, stueck, { kurs, gebuehr, steuerfrei }) {
    let offen = stueck, einstand = 0;
    for (const x of posten) {
      if (offen <= NICHTS) break;
      if (x.kosten === null) return null;
      const teil = Math.min(1, offen / x.stueck);
      einstand += x.kosten * teil;
      offen -= x.stueck * teil;
    }
    const gewinn = stueck * kurs - gebuehr - einstand;
    return { stueck, erloes: stueck * kurs - gebuehr, einstand, gewinn, zaehlt: gewinn * (1 - steuerfrei / 100) };
  }

  // Wie viele Stücke sich verkaufen lassen, bis der steuerpflichtige Gewinn den Betrag „frei“ erreicht. Reicht der Bestand
  // dafür nicht, sind es die mit dem höchsten Gewinn (alles: true). null bei unbekanntem Einstand, stueck 0 ohne Gewinn.
  function fuerFreibetrag(posten, frei, angaben) {
    const ziel = frei / (1 - angaben.steuerfrei / 100);
    let gewinn = -angaben.gebuehr, stueck = 0;
    let beste = { stueck: 0, gewinn: 0 };
    for (const x of posten) {
      if (x.kosten === null) return null;
      const jeStueck = angaben.kurs - x.kosten / x.stueck;
      if (jeStueck > 0 && gewinn + jeStueck * x.stueck >= ziel) {
        const genau = stueck + (ziel - gewinn) / jeStueck;
        return { ...verkauf(posten, Math.floor(genau * 10000 + 1e-6) / 10000, angaben), alles: false };
      }
      gewinn += jeStueck * x.stueck;
      stueck += x.stueck;
      if (gewinn > beste.gewinn) beste = { stueck, gewinn };
    }
    return { ...verkauf(posten, beste.stueck, angaben), alles: true };
  }

  // Unter diesem Namen steht der Kurs eines Wertpapiers. In zwei Depots ist es derselbe.
  const kursId = (p) => p.isin || p.name;

  // Heutiger Wert zum letzten bekannten Kurs. gewinn: gegenüber dem Einstand, null, wenn der nicht vollständig bekannt ist.
  // null ohne Kurs und wenn sich die Stückzahl danach ohne Handel geändert hat, z. B. durch einen Split.
  function bewerten(p, kurse) {
    const k = kurse[kursId(p)];
    if (!k || p.buchungen.some((b) => b.typ === 'kapital' && b.date > k.datum)) return null;
    const wert = p.stueck * k.kurs / (p.klasse === 'BOND' ? 100 : 1);
    return { ...k, wert, gewinn: p.posten.some((x) => x.kosten === null) ? null : wert - p.einstand };
  }

  const JAHR = 365; // wie XINTZINSFUSS in Excel
  const jahreBis = (tag, ende) => (Date.parse(ende) - Date.parse(tag)) / 86400000 / JAHR;

  // Interner Zinsfuß: der Jahreszins, mit dem alle Zahlungen zusammen null ergeben. Gibt es mehrere, der nächste an 0 %.
  function zinsfuss(stroeme) {
    const ende = stroeme.reduce((a, s) => (s.tag > a ? s.tag : a), '');
    const liste = stroeme.map((s) => [s.betrag, jahreBis(s.tag, ende)]);
    const summe = (l) => liste.reduce((x, [betrag, t]) => x + betrag * Math.exp(l * t), 0); // l: Logarithmus von 1 + Zins
    const SCHRITT = 0.05;
    for (let i = 0; i < 100; i++) {
      for (const von of [i * SCHRITT, -(i + 1) * SCHRITT]) {
        let [a, b] = [von, von + SCHRITT];
        const unten = summe(a);
        if (unten * summe(b) > 0) continue;
        for (let n = 0; n < 40; n++) { const m = (a + b) / 2; if (unten * summe(m) > 0) a = m; else b = m; }
        return Math.exp((a + b) / 2) - 1;
      }
    }
    return null;
  }

  // Rendite pro Jahr, zwei Werte:
  // zins: nur die Stücke, die noch da sind, mit Einstand und Kaufdatum, also dieselbe Grundlage wie der Gewinn gegenüber dem
  // Einstand. alles: dazu frühere Käufe, Verkäufe und Dividenden, null, wenn es keine gab oder etwas fehlt.
  // dauer: wie viele Jahre ein Euro, der noch angelegt ist, im Schnitt schon drin ist. Unter einem Jahr gibt es keinen Zins,
  // hochgerechnet wäre er irreführend. grund, falls zins null: kurs | kauf (Kauf oder Kaufdatum fehlt) | kurz
  // ohne: was im zins fehlt, obwohl sein Gewinn bekannt ist. ohneAlles: was in alles fehlt
  function rendite(papiere, kurse) {
    const stroeme = [], ohne = [], gruende = [];
    let angelegt = 0, mal = 0;
    for (const p of papiere.filter((x) => x.stueck > NICHTS)) {
      const w = bewerten(p, kurse);
      const grund = p.posten.some((x) => x.kosten === null || !x.tag) || p.einstand <= 0 ? 'kauf' : !w ? 'kurs' : '';
      if (grund) { gruende.push(grund); if (w && w.gewinn !== null) ohne.push(p); continue; }
      // Gekauft nach dem letzten Kurs: Der Wert gilt dann ab dem Kauf.
      const ende = p.posten.reduce((a, x) => (x.tag > a ? x.tag : a), w.datum);
      stroeme.push(...p.posten.map((x) => ({ tag: x.tag, betrag: -x.kosten })), { tag: ende, betrag: w.wert });
      angelegt += p.einstand;
      mal += p.posten.reduce((s, x) => s + x.kosten * jahreBis(x.tag, ende), 0);
    }
    const dauer = angelegt ? mal / angelegt : 0;
    const zins = angelegt && dauer >= 1 ? zinsfuss(stroeme) : null;
    const grund = zins !== null ? '' : !angelegt ? gruende[0] || 'kauf' : dauer < 1 ? 'kurz' : 'kauf';
    return { zins, grund, dauer, ohne, ...(zins === null ? { alles: null, ohneAlles: [] } : mitAllem(papiere, kurse)) };
  }

  function mitAllem(papiere, kurse) {
    const stroeme = [], ohneAlles = [];
    for (const g of new Set(papiere.map((p) => p.gruppe))) {
      const da = g.papiere.filter((p) => p.stueck > NICHTS).map((p) => bewerten(p, kurse));
      if (g.luecke || !g.gekauft || g.verloren > g.gekauft * 0.01 || da.some((w) => !w)) { ohneAlles.push(...g.papiere); continue; }
      const letzter = g.stroeme.reduce((a, s) => (s.tag > a ? s.tag : a), '');
      stroeme.push(...g.stroeme, ...da.map((w) => ({ tag: w.datum > letzter ? w.datum : letzter, betrag: w.wert })));
    }
    const gab = (art) => stroeme.some((s) => s.art === art);
    const [verkaeufe, ertraege] = [gab('verkauf') || gab('erloes'), gab('ertrag')];
    return { alles: verkaeufe || ertraege ? zinsfuss(stroeme) : null, verkaeufe, ertraege, ohneAlles };
  }

  // Überweisungen zum oder vom Depotkonto, die auf dem anderen Konto als Ausgabe oder Einnahme zählen. Weil die
  // Käufe einzeln dastehen, zählt dieses Geld sonst doppelt. Zusammen gehören gleicher Betrag und fast gleicher Tag.
  function doppelt(umsaetze, kontoId) {
    const { UMBUCHUNG } = window.Kategorien;
    const tage = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
    const offen = umsaetze.filter((t) => t.accountId === kontoId && t.category === UMBUCHUNG);
    const jeBetrag = new Map();
    for (const t of umsaetze) {
      if (t.accountId === kontoId) continue;
      const c = cent(t.amount);
      if (!jeBetrag.has(c)) jeBetrag.set(c, []);
      jeBetrag.get(c).push(t);
    }
    const benutzt = new Set();
    const treffer = [];
    for (const t of offen) {
      const naechste = (jeBetrag.get(-cent(t.amount)) || []).filter((x) => !benutzt.has(x.id) && Math.abs(tage(x.date, t.date)) <= 5)
        // Eine Umbuchung in der Nähe ist wahrscheinlicher das Gegenstück als ein zufällig gleich hoher Einkauf.
        .sort((a, b) => (b.category === UMBUCHUNG) - (a.category === UMBUCHUNG) || Math.abs(tage(a.date, t.date)) - Math.abs(tage(b.date, t.date)))[0];
      if (!naechste) continue;
      benutzt.add(naechste.id);
      if (naechste.category && naechste.category !== UMBUCHUNG) treffer.push(naechste);
    }
    return treffer;
  }

  return { rechnen, einstandAm, verkauf, fuerFreibetrag, kursId, bewerten, rendite, doppelt };
})();
