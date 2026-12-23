// Merchant normalisation and categorisation.
// A rule matches when the transaction's raw text contains the pattern
// (case-insensitive). First matching rule wins. Only if no rule fits the raw
// text, the bank's payment reference (zweck) is searched as well. Rules with a second
// text (pattern2) need both, each in the raw text or the reference, and go before all
// others because they are more specific. Rules with an amount (always positive, the
// sign is ignored) need that exact amount and go before all rules without one. Manual overrides on a
// transaction (merchant/category set by hand) always win over rules.
window.Rules = {
  normalise(text) {
    return String(text || '').toUpperCase().replace(/\s+/g, ' ').trim();
  },

  // Banks insert spaces mid-word ("DOMI NOS"). This drops all of them for comparing.
  ohneLeer(text) {
    return this.normalise(text).replace(/ /g, '');
  },

  // Does the text contain the pattern if misplaced spaces are ignored? The hit has to start
  // at a word, short patterns also have to end at one: "ARAL" is not in "KLARA LANG".
  enthaeltLocker(text, pattern) {
    const p = this.ohneLeer(pattern);
    if (!p) return false;
    const norm = this.normalise(text);
    const eng = norm.replace(/ /g, '');
    const grenzen = new Set([0, eng.length]); // positions in eng where a word starts or ends
    let pos = 0;
    for (const c of norm) {
      if (c === ' ') { grenzen.add(pos); continue; }
      const zeichen = !/[\p{L}\p{N}]/u.test(c);
      if (zeichen) grenzen.add(pos);
      pos += c.length;
      if (zeichen) grenzen.add(pos);
    }
    for (let i = eng.indexOf(p); i >= 0; i = eng.indexOf(p, i + 1)) {
      if (grenzen.has(i) && (p.length > 4 || grenzen.has(i + p.length))) return true;
    }
    return false;
  },

  // Several spellings of the same text that differ only in spaces: a space missing in
  // one of them was a line break, so only spaces present in all of them stay.
  ohneUmbruch(texte) {
    return texte.reduce((a, b) => {
      if (this.ohneLeer(a) !== this.ohneLeer(b)) return a;
      const luecken = (s) => {
        const set = new Set();
        let n = 0;
        for (const c of s.trim()) { if (/\s/.test(c)) set.add(n); else n++; }
        return set;
      };
      const inB = luecken(b);
      let n = 0, neu = '';
      for (const c of a.trim()) {
        if (!/\s/.test(c)) { neu += c; n++; } else if (inB.has(n) && !neu.endsWith(' ')) neu += ' ';
      }
      return neu;
    });
  },

  cent(amount) {
    return Math.round(Math.abs(amount) * 100);
  },

  // Same key = same rule texts, ignoring case, spaces and the order of the two texts,
  // and the same amount (or none).
  schluessel(rule) {
    const texte = [...new Set([rule.pattern, rule.pattern2].map((p) => this.ohneLeer(p)))].filter(Boolean).sort().join('\n');
    return texte && rule.amount ? `${texte}\n=${this.cent(rule.amount)}` : texte;
  },

  // Rules with the same texts and amount as { pattern, pattern2, amount }. exceptId: the rule being edited.
  gleiche(texte, rules, exceptId) {
    const k = this.schluessel(texte);
    return k ? rules.filter((r) => r.id !== exceptId && this.schluessel(r) === k) : [];
  },

  // References are long and often broken, so longer patterns may also start mid-word.
  imZweck(zweck, pattern) {
    const p = this.ohneLeer(pattern);
    return this.normalise(zweck).includes(this.normalise(pattern)) || (p.length > 4 && this.ohneLeer(zweck).includes(p)) || this.enthaeltLocker(zweck, pattern);
  },

  match(tx, rules) {
    return this.matchText(tx, rules.filter((r) => r.amount && this.cent(r.amount) === this.cent(tx.amount)))
      || this.matchText(tx, rules.filter((r) => !r.amount));
  },

  matchText(tx, rules) {
    const raw = this.normalise(tx.raw);
    const irgendwo = (p) => raw.includes(this.normalise(p)) || this.enthaeltLocker(raw, p) || (!!tx.zweck && this.imZweck(tx.zweck, p));
    const genau = rules.find((r) => r.pattern && r.pattern2 && irgendwo(r.pattern) && irgendwo(r.pattern2));
    if (genau) return genau;
    const aktiv = rules.filter((r) => r.pattern && !r.pattern2);
    // An exact hit beats one that ignores spaces, whatever the order of the rules.
    const treffer = aktiv.find((r) => raw.includes(this.normalise(r.pattern)))
      || aktiv.find((r) => this.enthaeltLocker(raw, r.pattern));
    if (treffer || !tx.zweck) return treffer || null;
    return aktiv.find((r) => this.imZweck(tx.zweck, r.pattern)) || null;
  },

  apply(tx, rules) {
    const r = this.match(tx, rules);
    return {
      ...tx,
      merchant: tx.merchant || (r ? r.merchant : null),
      category: tx.category || (r ? r.category : null),
      turnus: tx.turnus ?? (r && r.turnus) ?? null, // 0 am Umsatz: von Hand „nicht wiederkehrend“
      ruleId: r ? r.id : null
    };
  },

  // PayPal bookings for which the bank delivers only a reference ("123456/PP.1234.PP/.")
  // and no merchant. Nothing in such a text is useful as a pattern.
  ohneHaendler(raw) {
    return /^\d+\/PP\.\d+\.PP\/?[.,]*$/.test(this.ohneLeer(raw));
  },

  // Was it paid with PayPal? The raw text usually names the merchant, so the bank's partner counts too.
  istPaypal(tx) {
    return [tx.partner, tx.raw].some((x) => this.ohneLeer(x).includes('PAYPAL')) || this.ohneHaendler(tx.raw);
  },

  // Bought at Amazon? Card payments often say "AMZN". A merchant set by rule or by hand counts too.
  istAmazon(tx) {
    return [tx.partner, tx.raw, tx.merchant].some((x) => /AMAZON|AMZN/.test(this.ohneLeer(x)));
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
    // Two words, or more if they are only fragments ("DO MI NOS").
    let n = 2;
    while (n < woerter.length && woerter.slice(0, n).join('').length < 5) n++;
    const anfang = [n, 2].map((x) => woerter.slice(0, x).join(' ')).find((x) => text.includes(x));
    return anfang || woerter[0] || text;
  }
};
