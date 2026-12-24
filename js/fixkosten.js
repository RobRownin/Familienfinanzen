// Wiederkehrende Umsätze: Abos, Verträge, Beiträge. Der Turnus steht in Monaten in der Regel
// (turnus: 1, 2, 3, 4, 6, 12) oder von Hand am Umsatz, dort auch 0 für „nein, trotz Regel“.
window.Fixkosten = {
  NAMEN: { 1: 'monatlich', 2: 'alle 2 Monate', 3: 'vierteljährlich', 4: 'alle 4 Monate', 6: 'halbjährlich', 12: 'jährlich' },

  name(turnus) { return this.NAMEN[turnus] || ''; },

  tage(von, bis) { return (Date.parse(bis) - Date.parse(von)) / 86400000; },

  // Ein Eintrag je Regel. Von Hand markierte Umsätze ohne solche Regel gehören über den Händler,
  // sonst die Beschreibung oder den Buchungstext zusammen.
  // umsaetze: mit angewandten Regeln. Zählt nur Abbuchungen, keine Rückerstattungen.
  liste(umsaetze, rules) {
    const stand = new Map(); // neuester Umsatz je Konto, denn die Konten sind verschieden weit importiert
    for (const t of umsaetze) if (!(stand.get(t.accountId) >= t.date)) stand.set(t.accountId, t.date);

    const gruppen = new Map();
    for (const t of umsaetze) {
      if (!t.turnus || t.amount >= 0 || !window.Kategorien.istAusgabe(t)) continue;
      const r = rules.find((x) => x.id === t.ruleId && x.turnus === t.turnus) || null;
      const key = r ? r.id : `${t.turnus}\n${window.Rules.ohneLeer(t.merchant || t.beschreibung || t.raw)}`;
      if (!gruppen.has(key)) gruppen.set(key, { key, regel: r, turnus: t.turnus, umsaetze: [] });
      gruppen.get(key).umsaetze.push(t);
    }

    return [...gruppen.values()].map((g) => {
      const txs = g.umsaetze.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      const [neu] = txs;
      const periode = g.turnus * 30.4;
      // Eine Regel kann mehrere Verträge treffen. Deshalb zählt alles aus dem letzten Zeitraum,
      // etwas verkürzt, damit eine früh gebuchte vorige Rate nicht doppelt zählt.
      const aktuell = txs.filter((t) => this.tage(t.date, neu.date) <= periode * 0.8);
      const betrag = Math.round(aktuell.reduce((a, t) => a - t.amount, 0) * 100) / 100;
      return {
        ...g, neu, betrag, anzahl: aktuell.length, proMonat: betrag / g.turnus,
        // Die nächste Abbuchung ist überfällig, obwohl das Konto schon neuere Umsätze hat.
        beendet: this.tage(neu.date, stand.get(neu.accountId)) > periode * 1.1 + 15
      };
    }).sort((a, b) => b.proMonat - a.proMonat);
  }
};
