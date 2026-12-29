// Automatische Kurse: welche Wertpapiere abgefragt werden und welcher Kurs aus der Antwort gilt.
// Der Abruf selbst läuft über supabase/functions/kurse, gerechnet wird in depot.js.
window.Kurse = (function () {
  const JE_ABRUF = 20; // Gratis-Tarif von EODHD: 20 Abrufe pro Tag, einer je ISIN
  const BOERSEN = ['XETRA', 'F', 'STU', 'MU', 'DU', 'BE', 'HM', 'HA', 'EUFUND'];
  const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

  // Krypto kennt EODHD nicht unter diesen Kennungen, bei Anleihen ist unklar, ob der Kurs in Prozent kommt.
  const abrufbar = (p) => ISIN.test(p.isin) && !['CRYPTO', 'BOND'].includes(p.klasse);

  // Ohne oder mit dem ältesten Kurs zuerst, damit bei mehr als 20 Wertpapieren jedes einmal drankommt
  function auswahl(bestand, kurse) {
    const tag = (isin) => (kurse[isin] ? kurse[isin].datum : '');
    return [...new Set(bestand.filter(abrufbar).map((p) => p.isin))].sort((a, b) => (tag(a) < tag(b) ? -1 : tag(a) > tag(b) ? 1 : 0)).slice(0, JE_ABRUF);
  }

  // Nur Kurse in Euro. Vom neuesten Tag, bei mehreren Börsen die weiter vorn in der Liste.
  function besterKurs(treffer) {
    const rang = (t) => { const i = BOERSEN.indexOf(t.boerse); return i < 0 ? BOERSEN.length : i; };
    const [t] = treffer.filter((x) => x.waehrung === 'EUR').sort((a, b) => (a.datum !== b.datum ? (a.datum < b.datum ? 1 : -1) : rang(a) - rang(b)));
    return t ? { kurs: t.kurs, datum: t.datum, quelle: 'eodhd' } : null;
  }

  // Was sich gegenüber den gespeicherten Kursen ändert. Ein neuerer Kurs von Hand bleibt stehen.
  function neue(treffer, kurse) {
    const ergebnis = {};
    for (const [isin, liste] of Object.entries(treffer)) {
      const k = besterKurs(liste);
      const alt = kurse[isin];
      if (k && (!alt || k.datum > alt.datum || (k.datum === alt.datum && alt.quelle === 'eodhd' && k.kurs !== alt.kurs))) ergebnis[isin] = k;
    }
    return ergebnis;
  }

  return { abrufbar, auswahl, besterKurs, neue };
})();
