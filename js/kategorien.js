// Start-Kategorien der App (in den Einstellungen änderbar) und die Umstellung der früheren Start-Kategorien.
// Einträge und Regeln merken sich ihre Kategorie per Name.
window.Kategorien = {
  // Zählt weder als Einnahme noch als Ausgabe, z. B. Überträge zwischen eigenen Konten.
  UMBUCHUNG: 'Umbuchung',
  // Anzeige für Umsätze ohne Kategorie, sie stehen unter „Prüfen“. Selbst keine Kategorie.
  OHNE: 'Ohne Kategorie',

  STAND: 2, // Version der Startliste, siehe Store.kategorienPlan

  LISTE: [
    'Abos / Medien', 'Auto / Mobilität', 'Baumarkt / Mobiliar', 'Drogerie / Haushalt', 'Einnahmen (fix)',
    'Einnahmen (flexibel)', 'Essen / Trinken auswärts', 'Gesundheit', 'Investing / Crypto', 'Kinder', 'Kleidung',
    'Nebenkosten', 'Raten', 'Rücklage / AV', 'Sonstiges', 'Spenden', 'Sport / Hobby', 'Supermarkt', 'Umbuchung',
    'Urlaub / Ausflüge', 'Versicherung'
  ],

  // Früherer Name -> neuer Name
  UMBENANNT: {
    'Lebensmittel': 'Supermarkt',
    'Drogerie': 'Drogerie / Haushalt',
    'Tanken': 'Auto / Mobilität',
    'Mobilität': 'Auto / Mobilität',
    'Restaurant': 'Essen / Trinken auswärts',
    'Versicherungen': 'Versicherung',
    'Einnahmen': 'Einnahmen (fix)'
  },
  // Ohne eindeutigen Nachfolger: bleiben, solange ein Eintrag oder eine Regel sie nutzt.
  UNKLAR: ['Wohnen', 'Online-Shopping', 'Freizeit'],

  neuerName(name) {
    return Object.hasOwn(this.UMBENANNT, name) ? this.UMBENANNT[name] : name;
  },

  // Was die Umstellung ändern würde.
  plan({ categories, rules, transactions }) {
    const alt = (name) => !!name && this.neuerName(name) !== name;
    const regeln = rules.filter((r) => alt(r.category));
    const umsaetze = transactions.filter((t) => alt(t.category));
    const benutzt = new Set([...rules, ...transactions].map((x) => x.category));
    return {
      regeln, umsaetze,
      neu: this.LISTE.filter((c) => !categories.includes(c)),
      weg: categories.filter((c) => alt(c) || (this.UNKLAR.includes(c) && !benutzt.has(c))),
      bleibt: categories.filter((c) => this.UNKLAR.includes(c) && benutzt.has(c))
    };
  },

  zaehlt(t) { return t.category !== this.UMBUCHUNG; },

  // Einnahme-Kategorien erkennt die App am Namen, z. B. „Einnahmen (fix)“.
  istEinnahme(name) { return /^einnahme/i.test(name || ''); },

  // Fix oder flexibel entscheidet bei Einnahmen der Name der Kategorie, bei Ausgaben dagegen die Regel (turnus).
  // Alles ohne „fix“ im Namen ist flexibel, auch Geldeingänge ohne Kategorie.
  istFixeEinnahme(name) { return this.istEinnahme(name) && /fix/i.test(name); },

  // Gehört der Umsatz zu den Ausgaben? Die Kategorie entscheidet, nicht das Vorzeichen: Geldeingänge in einer
  // Ausgaben-Kategorie sind Rückerstattungen und mindern die Ausgaben, Abgänge in einer Einnahmen-Kategorie sind
  // Rückbuchungen (z. B. eine korrigierte Dividende) und mindern die Einnahmen. Ohne Kategorie zählt das Vorzeichen.
  istAusgabe(t) {
    return this.zaehlt(t) && (t.category ? !this.istEinnahme(t.category) : t.amount < 0);
  }
};
