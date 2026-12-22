// Merchant normalisation and categorisation.
// A rule matches when the transaction's raw text contains the pattern
// (case-insensitive). First matching rule wins. Only if no rule fits the raw
// text, the bank's payment reference (zweck) is searched as well. Manual overrides on a
// transaction (merchant/category set by hand) always win over rules.
window.Rules = {
  normalise(text) {
    return String(text || '').toUpperCase().replace(/\s+/g, ' ').trim();
  },

  match(tx, rules) {
    const raw = this.normalise(tx.raw);
    const aktiv = rules.filter((r) => r.pattern);
    const treffer = aktiv.find((r) => raw.includes(this.normalise(r.pattern)));
    if (treffer || !tx.zweck) return treffer || null;
    // Banks break long references mid-word ("Einkau f"), so longer patterns ignore spaces.
    const zweck = this.normalise(tx.zweck);
    const eng = zweck.replace(/ /g, '');
    return aktiv.find((r) => {
      const p = this.normalise(r.pattern);
      const pEng = p.replace(/ /g, '');
      return zweck.includes(p) || (pEng.length > 4 && eng.includes(pEng));
    }) || null;
  },

  apply(tx, rules) {
    const r = this.match(tx, rules);
    return {
      ...tx,
      merchant: tx.merchant || (r ? r.merchant : null),
      category: tx.category || (r ? r.category : null),
      ruleId: r ? r.id : null
    };
  },

  // Suggest a pattern from a raw text: drop card prefixes and trailing numbers.
  suggestPattern(raw) {
    const text = this.normalise(raw);
    const woerter = text
      .replace(/^(VISA|MASTERCARD|MC|EC|GIROCARD|SEPA|LASTSCHRIFT)\s+/, '')
      .replace(/\b(SAGT DANKE|GMBH|AG|KG|MARKT|FILIALE|STATION)\b/g, ' ')
      .replace(/\b\d+\b/g, ' ')
      .replace(/\s+/g, ' ').trim().split(' ');
    // Dropping a word in the middle can leave a pattern that no longer matches.
    const zwei = woerter.slice(0, 2).join(' ');
    return (text.includes(zwei) ? zwei : woerter[0]) || text;
  }
};
