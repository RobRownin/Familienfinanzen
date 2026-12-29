// Sparer-Pauschbetrag und Freistellungsaufträge, gerechnet wird nur mit Zahlen, die man selbst einträgt.
// Eintrag: { id, bank, kontoId, jahre: { 2026: { auftrag, verbraucht, stand } } }, dazu einer mit { pausch } für 1.000 oder 2.000 €.
// § 20 Abs. 9 EStG: 1.000 € je Person, 2.000 € bei Zusammenveranlagung (https://www.gesetze-im-internet.de/estg/__20.html)
window.Freibetrag = (function () {
  // Der Auftrag gilt weiter, bis man ihn ändert. Der Verbrauch beginnt jedes Jahr bei null (stand leer: noch nicht eingetragen).
  function imJahr(e, jahr) {
    const da = e.jahre[jahr];
    const letztes = Object.keys(e.jahre).filter((j) => j < jahr).sort().pop();
    const { auftrag, verbraucht, stand } = da || { auftrag: letztes ? e.jahre[letztes].auftrag : 0, verbraucht: 0, stand: '' };
    return { auftrag, verbraucht, stand, frei: Math.max(0, Math.round((auftrag - verbraucht) * 100) / 100) };
  }

  function uebersicht(eintraege, jahr) {
    const banken = eintraege.filter((e) => e.jahre).map((e) => ({ ...e, ...imJahr(e, jahr) })).sort((a, b) => a.bank.localeCompare(b.bank, 'de'));
    const summe = (k) => banken.reduce((s, b) => s + b[k], 0);
    const pausch = (eintraege.find((e) => e.pausch) || { pausch: 1000 }).pausch;
    return { banken, pausch, auftrag: summe('auftrag'), verbraucht: summe('verbraucht'), frei: summe('frei') };
  }

  return { imJahr, uebersicht };
})();
