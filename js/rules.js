// Merchant normalisation and categorisation.
// A rule matches when the transaction's raw text contains the pattern
// (case-insensitive). First matching rule wins. Manual overrides on a
// transaction (merchant/category set by hand) always win over rules.
window.Rules = {
  normalise(text) {
    return String(text || '').toUpperCase().replace(/\s+/g, ' ').trim();
  },

  match(tx, rules) {
    const raw = this.normalise(tx.raw);
    for (const r of rules) {
      if (r.pattern && raw.includes(this.normalise(r.pattern))) return r;
    }
    return null;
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
    let s = this.normalise(raw)
      .replace(/^(VISA|MASTERCARD|MC|EC|GIROCARD|SEPA|LASTSCHRIFT)\s+/, '')
      .replace(/\b(SAGT DANKE|GMBH|AG|KG|MARKT|FILIALE|STATION)\b/g, ' ')
      .replace(/\b\d+\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
    return s.split(' ').slice(0, 2).join(' ');
  }
};
