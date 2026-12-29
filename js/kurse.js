// Automatische Kurse: welche Wertpapiere abgefragt werden und welcher Kurs aus der Antwort gilt.
// Der Abruf selbst läuft über supabase/functions/kurse, gerechnet wird in depot.js.
window.Kurse = (function () {
  const JE_ABRUF = 20; // Gratis-Tarif von EODHD: 20 Abrufe pro Tag, einer je ISIN
  const BOERSEN = ['XETRA', 'F', 'STU', 'MU', 'DU', 'BE', 'HM', 'HA', 'EUFUND'];
  const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

  // Krypto kennt EODHD nicht unter diesen Kennungen, bei Anleihen ist unklar, ob der Kurs in Prozent kommt.
  const abrufbar = (p) => ISIN.test(p.isin) && !['CRYPTO', 'BOND'].includes(p.klasse);

  // Neuer als der letzte Werktag vor heute kann ein Schlusskurs nicht sein.
  function letzterSchluss(heute) {
    const d = new Date(`${heute}T12:00:00Z`);
    do d.setUTCDate(d.getUTCDate() - 1); while (d.getUTCDay() % 6 === 0);
    return d.toISOString().slice(0, 10);
  }

  // Nur was nicht schon aktuell ist, das spart Abrufe. Ohne oder mit dem ältesten Kurs zuerst, damit bei mehr als 20
  // Wertpapieren jedes einmal drankommt.
  function auswahl(bestand, kurse, heute) {
    const tag = (isin) => (kurse[isin] ? kurse[isin].datum : '');
    const bis = letzterSchluss(heute);
    return [...new Set(bestand.filter(abrufbar).map((p) => p.isin))].filter((i) => tag(i) < bis).sort((a, b) => (tag(a) < tag(b) ? -1 : tag(a) > tag(b) ? 1 : 0)).slice(0, JE_ABRUF);
  }

  // Börsen, deren Kurse sich umrechnen lassen, weil dort dieselbe Aktie im Verhältnis 1:1 gehandelt wird
  const AUSLAND = ['US', 'LSE', 'SW', 'ST', 'OL', 'CO', 'TO', 'V', 'HK', 'AU'];
  const PENCE = ['GBX', 'GBp']; // London: 100 Pence sind ein Pfund

  // Vom neuesten Tag, bei mehreren Börsen die weiter vorn in der Liste
  function neuester(treffer, reihe) {
    const rang = (t) => { const i = reihe.indexOf(t.boerse); return i < 0 ? reihe.length : i; };
    return [...treffer].sort((a, b) => (a.datum !== b.datum ? (a.datum < b.datum ? 1 : -1) : rang(a) - rang(b)))[0];
  }

  function inEuro(t, wechsel) {
    const pence = PENCE.includes(t.waehrung);
    const kurs = wechsel && wechsel.kurse[pence ? 'GBP' : t.waehrung];
    if (!kurs || !AUSLAND.includes(t.boerse)) return null;
    const wert = Math.round(t.kurs / (pence ? 100 : 1) / kurs * 10000) / 10000;
    return { kurs: wert, datum: t.datum, quelle: 'eodhd', original: { kurs: t.kurs, waehrung: t.waehrung, ezb: wechsel.datum } };
  }

  // Ein Kurs in Euro geht vor, außer er ist über eine Woche älter als der ausländische. Der wird mit dem EZB-Kurs umgerechnet.
  function besterKurs(treffer, wechsel) {
    const e = neuester(treffer.filter((t) => t.waehrung === 'EUR'), BOERSEN);
    const euro = e ? { kurs: e.kurs, datum: e.datum, quelle: 'eodhd' } : null;
    const a = neuester(treffer.filter((t) => t.waehrung !== 'EUR' && inEuro(t, wechsel)), AUSLAND);
    const alt = euro && a && Date.parse(a.datum) - Date.parse(euro.datum) > 7 * 86400000;
    return a && (!euro || alt) ? inEuro(a, wechsel) : euro;
  }

  // Was sich gegenüber den gespeicherten Kursen ändert. Ein neuerer Kurs von Hand bleibt stehen.
  function neue(treffer, wechsel, kurse) {
    const ergebnis = {};
    for (const [isin, liste] of Object.entries(treffer)) {
      const k = besterKurs(liste, wechsel);
      const alt = kurse[isin];
      if (k && (!alt || k.datum > alt.datum || (k.datum === alt.datum && alt.quelle === 'eodhd' && k.kurs !== alt.kurs))) ergebnis[isin] = k;
    }
    return ergebnis;
  }

  return { abrufbar, auswahl, besterKurs, neue };
})();
