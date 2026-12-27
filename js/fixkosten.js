// Wiederkehrende Umsätze: Abos, Verträge, Beiträge. Der Turnus steht in Monaten in der Regel
// (turnus: 1, 2, 3, 4, 6, 12), am einzelnen Umsatz lässt er sich nicht ändern.
window.Fixkosten = {
  NAMEN: { 1: 'monatlich', 2: 'alle 2 Monate', 3: 'vierteljährlich', 4: 'alle 4 Monate', 6: 'halbjährlich', 12: 'jährlich' },

  name(turnus) { return this.NAMEN[turnus] || ''; },

  tage(von, bis) { return (Date.parse(bis) - Date.parse(von)) / 86400000; },

  // Was in den Monaten Januar bis Dezember abgebucht wird, vom Monat der letzten Abbuchung aus
  // im Rhythmus weitergezählt. 0 = in diesem Monat nichts.
  jeMonat(aktuell, turnus) {
    const monate = Array(12).fill(0);
    for (const t of aktuell) {
      for (let m = Number(t.date.slice(5, 7)) - 1, i = 0; i < 12; i += turnus) monate[(m + i) % 12] -= t.amount;
    }
    return monate.map((v) => Math.round(v * 100) / 100);
  },

  // Regeln mit Rhythmus, zu denen es noch keine Abbuchung gibt. Sie fehlen in den Summen.
  ohneAbbuchung(liste, rules) {
    const da = new Set(liste.map((f) => f.regel.id));
    const K = window.Kategorien;
    return rules.filter((r) => r.turnus && !r.bis && !da.has(r.id) && r.category !== K.UMBUCHUNG && !K.istEinnahme(r.category));
  },

  // Bis v0.39 ließ sich der Rhythmus auch am einzelnen Umsatz wählen, 0 hieß „nein, trotz Regel“.
  // Das zählt nicht mehr. Hier stehen die Ausgaben, die dadurch zwischen fix und flexibel gewechselt haben.
  frueher(umsaetze) {
    const gruppen = new Map();
    for (const t of umsaetze) {
      if (t.turnusFrueher === null || !!t.turnusFrueher === !!t.turnus || !window.Kategorien.istAusgabe(t)) continue;
      const key = [t.turnusFrueher, t.ruleId || '', window.Rules.ohneLeer(t.merchant || t.beschreibung || t.raw)].join('\n');
      if (!gruppen.has(key)) gruppen.set(key, { key, turnus: t.turnusFrueher, ruleId: t.ruleId, umsaetze: [] });
      gruppen.get(key).umsaetze.push(t);
    }
    return [...gruppen.values()];
  },

  // Ein Eintrag je Regel.
  // umsaetze: mit angewandten Regeln. Zählt nur Abbuchungen, keine Rückerstattungen.
  // Umsätze mit fixAus (von Hand ausgenommen, z. B. eine Nachzahlung) bleiben in der Liste und
  // fixe Ausgaben, zählen aber nicht für Betrag und Monate.
  liste(umsaetze, rules) {
    const stand = new Map(); // neuester Umsatz je Konto, denn die Konten sind verschieden weit importiert
    for (const t of umsaetze) if (!(stand.get(t.accountId) >= t.date)) stand.set(t.accountId, t.date);

    const gruppen = new Map();
    for (const t of umsaetze) {
      if (!t.turnus || t.amount >= 0 || !window.Kategorien.istAusgabe(t)) continue;
      if (!gruppen.has(t.ruleId)) gruppen.set(t.ruleId, { key: t.ruleId, regel: rules.find((r) => r.id === t.ruleId), turnus: t.turnus, umsaetze: [] });
      gruppen.get(t.ruleId).umsaetze.push(t);
    }

    return [...gruppen.values()].map((g) => {
      const txs = g.umsaetze.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      const [neu] = txs;
      const zaehlbar = txs.filter((t) => !t.fixAus);
      const periode = g.turnus * 30.4;
      // Eine Regel kann mehrere Verträge treffen. Deshalb zählt alles aus dem letzten Zeitraum,
      // etwas verkürzt, damit eine früh gebuchte vorige Rate nicht doppelt zählt.
      const aktuell = zaehlbar.filter((t) => this.tage(t.date, zaehlbar[0].date) <= periode * 0.8);
      const betrag = Math.round(aktuell.reduce((a, t) => a - t.amount, 0) * 100) / 100;
      return {
        ...g, neu, aktuell, betrag, anzahl: aktuell.length, ausgenommen: !zaehlbar.length, proMonat: betrag / g.turnus, jeMonat: this.jeMonat(aktuell, g.turnus),
        // Alles ausgenommen, Regel archiviert, oder die nächste Abbuchung ist überfällig, obwohl das Konto schon neuere Umsätze hat.
        beendet: !zaehlbar.length || !!g.regel.bis || this.tage(neu.date, stand.get(neu.accountId)) > periode * 1.1 + 15
      };
    }).sort((a, b) => b.proMonat - a.proMonat);
  }
};
