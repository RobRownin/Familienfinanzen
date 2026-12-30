// Merchant normalisation and categorisation.
// A rule matches when the transaction's raw text contains the pattern
// (case-insensitive). First matching rule wins. Only if no rule fits the raw
// text, the bank's payment reference (zweck) is searched as well. Rules with a second
// text (pattern2) need both, each in the raw text or the reference, and go before all
// others because they are more specific. Rules with an amount (always positive, the
// sign is ignored) need that exact amount and go before all rules without one. Manual overrides on a
// transaction (merchant/category set by hand) always win over rules.
// Archived rules (bis: last day, archiviertAm: time of archiving) only match transactions up to
// that day. Those keep the rule even if a newer rule would fit as well.
window.Rules = {
  // Prepared texts, because every rule is compared with every transaction. Holds plain
  // text, so the Store empties it when locking.
  texte: new Map(),
  vergessen() { this.texte.clear(); },

  // norm: upper case, single spaces. eng: without any spaces.
  aufbereitet(text) {
    const s = String(text || '');
    let a = this.texte.get(s);
    if (!a) {
      const norm = s.toUpperCase().replace(/\s+/g, ' ').trim();
      a = { norm, eng: norm.replace(/ /g, ''), grenzen: null };
      this.texte.set(s, a);
    }
    return a;
  },

  normalise(text) {
    return this.aufbereitet(text).norm;
  },

  // Banks insert spaces mid-word ("DOMI NOS"). This drops all of them for comparing.
  ohneLeer(text) {
    return this.aufbereitet(text).eng;
  },

  // Does the text contain the pattern if misplaced spaces are ignored? The hit has to start
  // at a word, short patterns also have to end at one: "ARAL" is not in "KLARA LANG".
  enthaeltLocker(text, pattern) {
    return this.locker(this.aufbereitet(text), this.aufbereitet(pattern));
  },

  // The same for prepared texts.
  locker(t, { eng: p }) {
    if (!p || !t.eng.includes(p)) return false;
    const grenzen = t.grenzen || (t.grenzen = this.wortgrenzen(t));
    for (let i = t.eng.indexOf(p); i >= 0; i = t.eng.indexOf(p, i + 1)) {
      if (grenzen.has(i) && (p.length > 4 || grenzen.has(i + p.length))) return true;
    }
    return false;
  },

  // Positions in eng where a word starts or ends
  wortgrenzen({ norm, eng }) {
    const grenzen = new Set([0, eng.length]);
    let pos = 0;
    for (const c of norm) {
      if (c === ' ') { grenzen.add(pos); continue; }
      const zeichen = !/[\p{L}\p{N}]/u.test(c);
      if (zeichen) grenzen.add(pos);
      pos += c.length;
      if (zeichen) grenzen.add(pos);
    }
    return grenzen;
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
  imZweck(z, p) {
    return z.norm.includes(p.norm) || (p.eng.length > 4 && z.eng.includes(p.eng)) || this.locker(z, p);
  },

  gilt(rule, tx) { return !rule.bis || tx.date <= rule.bis; },

  // Rules prepared for matching many transactions. archiv: archived rules that newer rules could
  // take transactions from, earliest first, each alone (nur) and with all rules from the time it was archived (damals).
  vorbereiten(rules) {
    const neueste = Math.max(0, ...rules.map((r) => r.erstellt || 0));
    const archiv = rules.filter((r) => r.bis && r.category && r.archiviertAm < neueste).sort((a, b) => a.archiviertAm - b.archiviertAm);
    return {
      ...this.gruppiert(rules),
      archiv: archiv.map((r) => ({ r, nur: this.gruppiert([r]), damals: this.gruppiert(rules.filter((x) => (x.erstellt || 0) <= r.archiviertAm)) }))
    };
  },

  // By amount, with one or two texts.
  gruppiert(rules) {
    const gruppe = (liste) => ({
      zwei: liste.filter((r) => r.pattern && r.pattern2).map((r) => ({ r, p: this.aufbereitet(r.pattern), p2: this.aufbereitet(r.pattern2) })),
      eins: liste.filter((r) => r.pattern && !r.pattern2).map((r) => ({ r, p: this.aufbereitet(r.pattern) }))
    });
    const jeBetrag = new Map();
    for (const r of rules) {
      if (!r.amount) continue;
      const c = this.cent(r.amount);
      if (!jeBetrag.has(c)) jeBetrag.set(c, []);
      jeBetrag.get(c).push(r);
    }
    return { mitBetrag: new Map([...jeBetrag].map(([c, liste]) => [c, gruppe(liste)])), ohneBetrag: gruppe(rules.filter((r) => !r.amount)) };
  },

  // bereit: from vorbereiten(). For many transactions prepare the rules only once.
  // Purchases and dividends of securities get their category on import: a rule for the shop "Apple" must not take the share.
  match(tx, rules, bereit = this.vorbereiten(rules)) {
    if (tx.depot && tx.category) return null;
    const r = this.erste(tx, bereit);
    // Does a newer rule take a transaction that belonged to a rule when that was archived?
    const alt = r && bereit.archiv.find((a) => r.erstellt > a.r.archiviertAm && this.erste(tx, a.nur) && this.erste(tx, a.damals) === a.r);
    return alt ? alt.r : r;
  },

  erste(tx, bereit) {
    const genau = bereit.mitBetrag.get(this.cent(tx.amount));
    return (genau && this.matchText(tx, genau)) || this.matchText(tx, bereit.ohneBetrag);
  },

  matchText(tx, { zwei, eins }) {
    const raw = this.aufbereitet(tx.raw);
    const zweck = tx.zweck ? this.aufbereitet(tx.zweck) : null;
    const irgendwo = (p) => raw.norm.includes(p.norm) || this.locker(raw, p) || (!!zweck && this.imZweck(zweck, p));
    const treffer = zwei.find((x) => this.gilt(x.r, tx) && irgendwo(x.p) && irgendwo(x.p2))
      // An exact hit beats one that ignores spaces, whatever the order of the rules.
      || eins.find((x) => this.gilt(x.r, tx) && raw.norm.includes(x.p.norm))
      || eins.find((x) => this.gilt(x.r, tx) && this.locker(raw, x.p))
      || (zweck && eins.find((x) => this.gilt(x.r, tx) && this.imZweck(zweck, x.p)));
    return treffer ? treffer.r : null;
  },

  apply(tx, rules, bereit) {
    const r = this.match(tx, rules, bereit);
    return {
      ...tx,
      merchant: tx.merchant || (r && r.merchant) || tx.beschreibung || null, // eigener Text zählt als Händler, wenn keine Regel passt
      category: tx.category || (r ? r.category : null),
      katVonHand: !!tx.category, // am Umsatz selbst gewählt, sonst kommt die Kategorie aus der Regel
      turnus: (r && r.turnus) || null, // nur die Regel entscheidet
      turnusFrueher: tx.turnus ?? null, // bis v0.39 von Hand am Umsatz gewählt, siehe Fixkosten.frueher()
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
    return [tx.partner, tx.raw, tx.merchant, tx.beschreibung].some((x) => /AMAZON|AMZN/.test(this.ohneLeer(x)));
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
