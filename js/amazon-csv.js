// Liest die Bestellungen aus der Datenauskunft von Amazon („Retail.OrderHistory….csv“, neuer „Order History.csv“)
// und sucht zu Amazon-Umsätzen die gekauften Artikel. Läuft nur im Browser. Adressen, Zahlungsart
// und alles andere aus der Datei bleiben ungenutzt.
window.AmazonCsv = (function () {
  // Amazon hat Spalten schon umbenannt und umsortiert, deshalb zählt nur der Name.
  const SPALTEN = {
    nr: ['Order ID'], bestellt: ['Order Date'], betrag: ['Total Owed', 'Total Amount'], artikel: ['Product Name'],
    waehrung: ['Currency'], asin: ['ASIN'], menge: ['Quantity', 'Original Quantity'], status: ['Order Status'],
    versandt: ['Ship Date'], sendung: ['Carrier Name & Tracking Number']
  };
  const PFLICHT = ['nr', 'bestellt', 'betrag', 'artikel'];
  const TAG = 86400000;
  const MAX_NAME = 100; // Produktnamen bei Amazon sind oft ganze Absätze

  const ersteZeile = (text) => text.replace(/^\ufeff/, '').split('\n', 1)[0];
  const istAmazon = (text) => /(^|[,;"\t])Order ID("|[,;\t])/.test(ersteZeile(text));

  const fehlt = (s) => !s || /^not (available|applicable)$/i.test(s);

  // Tag in deutscher Zeit, die Datei nennt Weltzeit
  function tag(s) {
    const d = /^\d{4}-\d{2}-\d{2}/.test(s || '') ? new Date(s.split(' and ')[0]) : NaN;
    return isNaN(d) ? null : new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  }

  // „1,234.56“, „12,99“ und „'8.89'“ in Cent
  function cent(s) {
    let z = String(s || '').replace(/['\s€]|EUR/g, '');
    if (z.lastIndexOf(',') > z.lastIndexOf('.')) z = z.replace(/\./g, '').replace(',', '.');
    z = z.replace(/,/g, '');
    return /^-?\d+(\.\d+)?$/.test(z) ? Math.round(Number(z) * 100) : null;
  }

  function kurz(name) {
    const s = name.replace(/\s+/g, ' ').trim();
    if (s.length <= MAX_NAME) return s;
    return `${s.slice(0, MAX_NAME).replace(/\s+\S*$/, '').replace(/[\s,;:|(–-]+$/, '')} …`;
  }

  // Liefert { teile, unlesbar }. Ein Teil ist eine Zeile der Datei: ein Artikel einer Bestellung.
  function lesen(text) {
    const kopfText = ersteZeile(text);
    const trenner = [',', ';', '\t'].sort((a, b) => kopfText.split(b).length - kopfText.split(a).length)[0];
    const [kopf, ...z] = window.BankCsv.zeilen(text.replace(/^\ufeff/, ''), trenner);
    const sp = Object.fromEntries(Object.entries(SPALTEN).map(([k, namen]) => [k, kopf.findIndex((x) => namen.includes(x))]));
    const ohne = PFLICHT.filter((k) => sp[k] < 0);
    if (ohne.length) throw new Error(`Das ist nicht die richtige Amazon-Datei, es fehlt „${ohne.map((k) => SPALTEN[k][0]).join('“, „')}“. Gebraucht wird „Order History.csv“.`);

    const teile = [];
    const unlesbar = []; // Zeilennummern
    const anzahl = new Map();
    const erste = new Map(); // Inhalt der Zeile -> Kennung der ersten Zeile, die so aussieht
    z.forEach((f, i) => {
      if (f.every((x) => !x)) return;
      const wert = (k) => (sp[k] < 0 || fehlt(f[sp[k]]) ? '' : f[sp[k]]);
      if (/^cancell?ed$/i.test(wert('status'))) return;
      const t = { nr: wert('nr'), bestellt: tag(wert('bestellt')), versandt: tag(wert('versandt')), cent: cent(wert('betrag')), name: kurz(wert('artikel')), menge: Number(wert('menge')) || 1 };
      if (!t.nr || !t.bestellt || t.cent === null || !t.name || (wert('waehrung') && wert('waehrung') !== 'EUR')) { unlesbar.push(i + 2); return; }
      t.sendung = wert('sendung') || wert('versandt');
      // Kennung, an der die App den Artikel beim nächsten Import wiedererkennt
      const id = `${t.nr}|${wert('asin') || t.name}`;
      anzahl.set(id, (anzahl.get(id) || 0) + 1);
      t.id = `${id}|${anzahl.get(id)}`;
      const inhalt = f.join('\n');
      if (erste.has(inhalt)) t.kopieVon = erste.get(inhalt); else erste.set(inhalt, t.id);
      teile.push(t);
    });
    if (!teile.length) throw new Error('In der Amazon-Datei stehen keine lesbaren Bestellungen. Bitte die Originaldatei nehmen, ohne sie vorher in Excel zu speichern.');
    return { teile, unlesbar };
  }

  const summe = (teile) => teile.reduce((a, t) => a + t.cent, 0);
  const schluessel = (teile) => teile.map((t) => t.id).sort().join('\n');
  const text = (teile) => teile.map((t) => (t.menge > 1 ? `${t.menge}× ${t.name}` : t.name)).join(' + ');

  function gruppiert(teile, k) {
    const m = new Map();
    for (const t of teile) { if (!m.has(k(t))) m.set(k(t), []); m.get(k(t)).push(t); }
    return [...m.values()];
  }

  // Was Amazon zusammen abbucht: ganze Bestellung, eine Sendung oder ein einzelner Artikel
  function gruppen(teile) {
    const alle = new Map();
    for (const b of gruppiert(teile, (t) => t.nr)) {
      for (const g of [b, ...gruppiert(b, (t) => t.sendung), ...b.map((t) => [t])]) alle.set(schluessel(g), g);
    }
    return [...alle.values()].filter((g) => summe(g) > 0);
  }

  // Beliebige Teile einer Bestellung mit genau dieser Summe, nur wenn die Bestellnummer bekannt ist
  function auswahlen(teile, c) {
    const treffer = [];
    if (teile.length > 12) return treffer;
    for (let n = 1; n < 1 << teile.length && treffer.length < 5; n++) {
      const g = teile.filter((_, i) => n & (1 << i));
      if (summe(g) === c) treffer.push(g);
    }
    return treffer;
  }

  // Bestellnummern im Buchungstext. Die Bank fügt manchmal Leerzeichen mitten hinein.
  function nummern(t) {
    return [...new Set([t.raw, t.zweck].flatMap((x) => String(x || '').replace(/\s/g, '').match(/(?:\d{3}|D\d{2})-\d{7}-\d{7}/g) || []))];
  }

  const plus = (datum, tage) => new Date(Date.parse(datum) + tage * TAG).toISOString().slice(0, 10);
  // Abgebucht wird ab der Bestellung, meist beim Versand, und kommt ein paar Tage später bei der Bank an.
  // Eine Erstattung kann Monate dauern.
  function imZeitraum(g, t) {
    const ab = g.map((x) => x.bestellt).sort()[0];
    const versandt = g.map((x) => x.versandt).filter(Boolean).sort().pop();
    return t.date >= ab && t.date <= (t.amount > 0 ? plus(ab, 180) : versandt ? plus(versandt, 14) : plus(ab, 30));
  }

  // Sucht zu den Umsätzen die Artikel. vergeben: Kennungen, die schon an einem Umsatz stehen.
  // sicher: [{ t, teile, nummer }], offen: [{ t, moeglich: [teile, …], nummer }].
  // nummer: 'da' oder 'fremd', wenn im Buchungstext eine Bestellnummer steht, die in der Datei ist oder fehlt
  function zuordnen(umsaetze, teile, vergeben = []) {
    const weg = new Set(vergeben);
    const sicher = [], offen = [];
    const frei = (g) => g.every((x) => !weg.has(x.id));
    const nehmen = (t, g, nummer) => { sicher.push({ t, teile: g, nummer }); if (t.amount < 0) g.forEach((x) => weg.add(x.id)); };
    const verschieden = (liste) => [...new Map(liste.map((g) => [text(g), g]).reverse()).values()].reverse(); // gleicher Text = egal, welche
    const jeNr = new Map(gruppiert(teile, (t) => t.nr).map((g) => [g[0].nr, g]));
    const jeBetrag = new Map();
    // Steht eine Zeile doppelt in der Datei, ist die zweite wohl keine zweite Zahlung. Über den Betrag allein zählt sie nur zusammen
    // mit der ersten, sonst bekämen zwei Umsätze dieselbe Bestellung.
    const alleingelassen = (g) => g.some((x) => x.kopieVon && !g.some((y) => y.id === x.kopieVon));
    for (const g of gruppen(teile).filter((x) => !alleingelassen(x))) { const c = summe(g); if (!jeBetrag.has(c)) jeBetrag.set(c, []); jeBetrag.get(c).push(g); }

    // 1. Mit Bestellnummer im Buchungstext
    const rest = [], abweichend = [];
    for (const t of [...umsaetze].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
      const alle = nummern(t);
      const nrn = alle.filter((nr) => jeNr.has(nr));
      // Eine Nummer, die nicht in der Datei steht, gehört z. B. zum anderen Amazon-Konto: nicht über den Betrag raten.
      if (!nrn.length) { if (alle.length) offen.push({ t, moeglich: [], nummer: 'fremd' }); else rest.push(t); continue; }
      const c = Math.round(Math.abs(t.amount) * 100);
      const da = () => nrn.flatMap((nr) => jeNr.get(nr)).filter((x) => t.amount > 0 || !weg.has(x.id));
      const passend = [da(), ...gruppen(da())].filter((g) => g.length && summe(g) === c);
      const treffer = verschieden(passend.length ? passend : auswahlen(da(), c));
      if (treffer.length === 1) nehmen(t, treffer[0], 'da'); else abweichend.push({ t, nrn, da, treffer });
    }
    // Die Nummer stimmt, nur der Betrag nicht (Gutschein, Teilerstattung): zuordnen, wenn nichts anderes gemeint sein kann.
    for (const x of abweichend) {
      const uebrig = x.da();
      const allein = x.t.amount > 0 ? uebrig.length === 1 : abweichend.every((y) => y === x || y.t.amount > 0 || !y.nrn.some((nr) => x.nrn.includes(nr)));
      if (uebrig.length && allein && !x.treffer.length) nehmen(x.t, uebrig, 'da');
      else offen.push({ t: x.t, moeglich: x.treffer.length ? x.treffer : uebrig.length ? [uebrig] : [], nummer: 'da' });
    }

    // 2. Über Betrag und Datum. Sicher nur, wenn kein anderer Umsatz dieselben Artikel meinen könnte.
    const suchen = rest.map((t) => ({ t, moeglich: (jeBetrag.get(Math.round(Math.abs(t.amount) * 100)) || []).filter((g) => (t.amount > 0 || frei(g)) && imZeitraum(g, t)) }));
    const kaeufe = suchen.filter((s) => s.t.amount < 0 && s.moeglich.length);
    const jeTeil = new Map();
    for (const s of kaeufe) for (const id of new Set(s.moeglich.flat().map((x) => x.id))) { if (!jeTeil.has(id)) jeTeil.set(id, []); jeTeil.get(id).push(s); }
    const eindeutig = kaeufe.filter((s) => {
      const texte = (x) => new Set(x.moeglich.map(text));
      const [name] = texte(s);
      const andere = [...new Set(s.moeglich.flat().flatMap((x) => jeTeil.get(x.id)))];
      // Mehrmals dasselbe gekauft: Welche Bestellung es war, ist dann egal, solange es für alle reicht.
      return andere.every((x) => texte(x).size === 1 && texte(x).has(name)) && andere.length <= new Set(andere.flatMap((x) => x.moeglich.map(schluessel))).size;
    });
    for (const s of eindeutig) {
      const g = s.moeglich.filter(frei).sort((a, b) => (a[0].bestellt < b[0].bestellt ? -1 : 1))[0];
      if (g) nehmen(s.t, g);
    }
    const fertig = new Set(sicher.map((s) => s.t));
    for (const s of suchen) if (!fertig.has(s.t)) offen.push({ t: s.t, moeglich: s.moeglich });
    const neueste = (a, b) => (a.t.date < b.t.date ? 1 : a.t.date > b.t.date ? -1 : 0);
    return { sicher: sicher.sort(neueste), offen: offen.sort(neueste) };
  }

  // Umsätze, an denen derselbe Artikel aus derselben Bestellung hängt wie an einem anderen
  const ohneNummer = (id) => id.slice(0, id.lastIndexOf('|'));
  function mehrfach(umsaetze) {
    const je = new Map();
    for (const t of umsaetze) for (const k of new Set((t.amazonTeile || []).map(ohneNummer))) { if (!je.has(k)) je.set(k, []); je.get(k).push(t); }
    return new Set([...je.values()].filter((l) => l.length > 1).flat().map((t) => t.id));
  }
  const bestellnummern = (t) => [...new Set((t.amazonTeile || []).map((id) => id.split('|')[0]))];

  return { mehrfach, bestellnummern, istAmazon, lesen, zuordnen, text, summe, plus };
})();
