// Datenschicht. Die Ansichten sprechen nur mit dem Store, nie direkt mit Supabase.
// Einträge liegen verschlüsselt in Supabase. Entschlüsselt sind sie nur im
// Arbeitsspeicher, nie in localStorage oder im Offline-Cache. Den Schlüssel für
// ein Neuladen der Seite verwahrt offenhalten.js.
window.Store = (function () {
  const BACKUP_KEY = 'ff.backup.v1';
  const BACKUP_TAGE = 30;
  const ARTEN = { konto: 'accounts', kategorie: 'categories', regel: 'rules', umsatz: 'transactions', zaehler: 'zaehler', kredit: 'kredite', person: 'personen', depot: 'depot', kurse: 'kurse', freibetrag: 'freibetraege', wallet: 'wallets' };

  const leer = () => ({ accounts: [], categories: [], rules: [], transactions: [], zaehler: [], kredite: [], personen: [], depot: [], kurse: [], freibetraege: [], wallets: [] });
  let data = leer();

  let key = null;        // Datenschlüssel, nicht auslesbar
  let tresor = null;     // Hüllen und Version aus der Datenbank
  let zustand = 'start'; // start | login | gesperrt-konto | einrichten | passwort | offen
  let unlesbar = 0;
  let versionen = new Map(); // id -> Version in der Datenbank
  let katIds = new Map();    // Kategorie -> ids in der Datenbank (doppelt, wenn zwei Geräte sie anlegen)

  // Umsätze mit angewandten Regeln. Bleibt stehen, bis sich etwas ändert, denn jede Ansicht
  // braucht sie mehrmals. Geänderte Umsätze und Regeln sind immer neue Objekte.
  let angewandt = null;         // fertige Liste
  let jeUmsatz = new WeakMap(); // Umsatz -> derselbe mit Regeln
  let regeln = [];              // Regeln, für die beides gilt
  let bereit = null;            // dieselben, vorbereitet zum Vergleichen
  function geaendert() {
    angewandt = null;
    if (bereit && regeln.length === data.rules.length && regeln.every((r, i) => r === data.rules[i])) return;
    regeln = [...data.rules];
    bereit = window.Rules.vorbereiten(regeln);
    jeUmsatz = new WeakMap();
  }
  function mitRegeln(t) {
    if (!jeUmsatz.has(t)) jeUmsatz.set(t, window.Rules.apply(t, regeln, bereit));
    return jeUmsatz.get(t);
  }

  const sortieren = () => {
    data.transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    data.rules.sort((a, b) => (b.erstellt || 0) - (a.erstellt || 0)); // neueste Regel zuerst
    data.categories.sort((a, b) => a.localeCompare(b, 'de'));
    geaendert();
  };

  function load() {
    key = null; tresor = null; unlesbar = 0; versionen = new Map(); katIds = new Map();
    zustand = 'start';
    data = leer();
    window.Rules.vergessen();
    geaendert();
    window.Supa.verbinden(window.APP_CONFIG.supabaseUrl, window.APP_CONFIG.supabaseKey);
  }

  function uebernehmen(objekte) {
    data = leer();
    window.Rules.vergessen();
    katIds = new Map();
    for (const o of objekte) {
      const { art, ...rest } = o;
      if (art === 'kategorie') {
        if (!katIds.has(rest.name)) { katIds.set(rest.name, []); data.categories.push(rest.name); }
        katIds.get(rest.name).push(rest.id);
      }
      else if (art === 'stand') data.kategorienStand = rest.kategorien;
      else if (ARTEN[art]) data[ARTEN[art]].push(rest);
    }
    sortieren();
  }

  async function laden() {
    const k = key;
    let zeilen = await window.Supa.alleEintraege();
    if (!zeilen.length) { // frisch eingerichtet
      zeilen = await verschluesseln(startObjekte(), k);
      await window.Supa.einfuegen(zeilen);
    }
    let fehler = 0;
    const objekte = await Promise.all(zeilen.map((z) => window.Tresor.entschluesseln(k, z).catch(() => { fehler++; return null; })));
    if (key !== k) return; // inzwischen gesperrt
    unlesbar = fehler;
    versionen = new Map(zeilen.map((z) => [z.id, z.version || 1]));
    uebernehmen(objekte.filter(Boolean));
  }

  // Beim ersten Einrichten: ein Bargeld-Konto und die Kategorien.
  const startObjekte = () => [
    { art: 'konto', id: crypto.randomUUID(), name: 'Bargeld', type: 'cash' },
    ...kategorieObjekte(window.Kategorien.LISTE),
    standObjekt()
  ];
  // Merkt sich, dass die Kategorien schon umgestellt sind. Danach sind alle Namen frei wählbar.
  const standObjekt = () => ({ art: 'stand', id: crypto.randomUUID(), kategorien: window.Kategorien.STAND });
  const kategorieObjekte = (namen) => namen.map((name) => ({ art: 'kategorie', id: crypto.randomUUID(), name }));
  const verschluesseln = (objekte, k = key) => Promise.all(objekte.map((o) => window.Tresor.verschluesseln(k, o.id, o)));

  async function anlegen(art, obj) {
    obj.id = crypto.randomUUID();
    await window.Supa.einfuegen(await verschluesseln([{ art, ...obj }]));
    versionen.set(obj.id, 1);
    data[ARTEN[art]].unshift(obj);
    sortieren();
    return obj;
  }

  // Hat ein anderes Gerät den Eintrag inzwischen geändert, wird nichts überschrieben,
  // sondern der neue Stand geladen.
  async function mitKonflikt(fn) {
    try { return await fn(); } catch (e) {
      if (e.code !== 'konflikt') throw e;
      await laden();
      e.message = 'Der Eintrag wurde inzwischen auf einem anderen Gerät geändert oder gelöscht. Hier ist der aktuelle Stand.';
      throw e;
    }
  }

  async function aendern(art, id, werte) {
    const liste = ARTEN[art];
    const neu = { ...data[liste].find((o) => o.id === id), ...werte };
    const k = key;
    const [zeile] = await verschluesseln([{ art, ...neu }]);
    const version = await mitKonflikt(() => window.Supa.aendern(zeile, versionen.get(id)));
    if (key !== k) return; // inzwischen gesperrt
    versionen.set(id, version);
    data[liste] = data[liste].map((o) => (o.id === id ? neu : o));
    sortieren();
  }

  // Legt neue Kategorien an, stellt Regeln und Umsätze um und löscht zuletzt die alten:
  // Bricht es ab, fehlt nichts, und ein zweiter Versuch führt es zu Ende.
  // planen() läuft nach dem Laden, vielleicht hat ein anderes Gerät schon etwas geändert.
  async function kategorienWechsel(planen, stand) {
    const k = key;
    const offen = () => { if (key !== k) throw new Error('Die App wurde gesperrt. Bitte öffnen und nochmal versuchen.'); };
    await laden();
    offen();
    const { neu, weg, neuerName } = planen();
    if (neu.length) await window.Supa.einfuegen(await verschluesseln(kategorieObjekte(neu), k));
    for (const [art, liste] of [['regel', data.rules], ['umsatz', data.transactions]]) {
      for (const o of liste.filter((x) => x.category && neuerName(x.category) !== x.category)) {
        offen();
        await aendern(art, o.id, { category: neuerName(o.category) });
      }
    }
    offen();
    await window.Supa.loeschen(weg.flatMap((c) => katIds.get(c) || []));
    if (stand) await window.Supa.einfuegen(await verschluesseln([standObjekt()], k));
    offen();
    await laden();
  }

  const kategorienPlan = () => (data.kategorienStand ? null : window.Kategorien.plan(data));
  async function kategorienUmstellen() {
    await kategorienWechsel(() => {
      const p = kategorienPlan();
      return p ? { ...p, neuerName: (c) => window.Kategorien.neuerName(c) } : { neu: [], weg: [], neuerName: (c) => c };
    }, window.Kategorien.STAND);
  }

  // Prüft einen neuen Namen. alt: bisheriger Name beim Umbenennen.
  function pruefeKategorie(name, alt) {
    const gleich = (a) => a.toLowerCase() === name.toLowerCase();
    if (!name) throw new Error('Bitte einen Namen eingeben.');
    if (gleich(window.Kategorien.OHNE)) throw new Error('Dieser Name ist schon vergeben.');
    if (data.categories.some((c) => c !== alt && gleich(c))) throw new Error('Diese Kategorie gibt es schon.');
  }
  function pruefeVorhanden(name) {
    if (name === window.Kategorien.UMBUCHUNG) throw new Error('„Umbuchung“ ist fest eingebaut.');
    if (!data.categories.includes(name)) throw new Error('Diese Kategorie gibt es nicht mehr. Hier ist der aktuelle Stand.');
  }

  // Reste des früheren Demo-Modus auf diesem Gerät entfernen.
  Object.keys(localStorage).filter((n) => /^ff\.(demo|settings)\./.test(n)).forEach((n) => localStorage.removeItem(n));

  load();

  return {
    get zustand() { return zustand; },
    get unlesbar() { return unlesbar; },
    get email() { return window.Supa.email; },

    accounts: () => data.accounts,
    categories: () => data.categories,
    kategorienPlan,
    kategorienUmstellen,
    kategorieAnlegen: (name) => kategorienWechsel(() => {
      pruefeKategorie(name);
      return { neu: [name], weg: [], neuerName: (c) => c };
    }),
    kategorieUmbenennen: (alt, name) => kategorienWechsel(() => {
      pruefeVorhanden(alt);
      pruefeKategorie(name, alt);
      return alt === name ? { neu: [], weg: [], neuerName: (c) => c } : { neu: [name], weg: [alt], neuerName: (c) => (c === alt ? name : c) };
    }),
    // ersatz: Kategorie für Regeln und Umsätze, die bisher die gelöschte nutzen.
    // Mit OHNE bleiben die Regeln für den Händlernamen, ihre Umsätze stehen unter „Prüfen“.
    kategorieLoeschen: (alt, ersatz) => kategorienWechsel(() => {
      pruefeVorhanden(alt);
      const ohne = ersatz === window.Kategorien.OHNE;
      const benutzt = [...data.rules, ...data.transactions].some((x) => x.category === alt);
      if (benutzt && !ohne && (ersatz === alt || !data.categories.includes(ersatz))) throw new Error('Die Kategorie wird noch benutzt. Bitte eine andere als Ersatz wählen.');
      return { neu: [], weg: [alt], neuerName: (c) => (c === alt ? (ohne ? null : ersatz) : c) };
    }),
    rules: () => data.rules,
    rule: (id) => data.rules.find((r) => r.id === id),
    account: (id) => data.accounts.find((a) => a.id === id),
    cashAccount: () => data.accounts.find((a) => a.type === 'cash'),

    // Umsätze mit angewandten Regeln. Liste und Einträge nicht verändern, sie werden wiederverwendet.
    transactions: () => (angewandt = angewandt || data.transactions.map(mitRegeln)),
    mitRegeln, // dasselbe für einen noch nicht gespeicherten Umsatz

    // Ohne Regeln, also nur das, was wirklich gespeichert ist.
    transaction: (id) => data.transactions.find((t) => t.id === id),

    addRule: (rule) => anlegen('regel', { ...rule, erstellt: Date.now() }),
    addTransaction: (tx) => anlegen('umsatz', { ...tx }),

    // Bankumsätze in einem Rutsch anlegen. konto: { id } oder ein neues { name, kennung }.
    // staende: Kontostände aus der Datei, siehe kontostand.js. depot: Buchungen im Depot, siehe depot.js
    async importieren(konto, umsaetze, staende = [], depot = []) {
      const importAm = Date.now(); // steht in der Übersicht als „Letzter Import“
      const neuesKonto = konto.id ? null : { id: crypto.randomUUID(), name: konto.name, type: 'bank', kennung: konto.kennung, staende, importAm };
      const accountId = konto.id || neuesKonto.id;
      const txs = umsaetze.map((t) => ({ ...t, id: crypto.randomUUID(), accountId }));
      const buchungen = depot.map((b) => ({ ...b, id: crypto.randomUUID(), accountId }));
      const k = key;
      const zeilen = await verschluesseln([...(neuesKonto ? [{ art: 'konto', ...neuesKonto }] : []), ...txs.map((t) => ({ art: 'umsatz', ...t })), ...buchungen.map((b) => ({ art: 'depot', ...b }))]);
      try { await window.Supa.einfuegen(zeilen); } catch (e) {
        if (key === k) await laden().catch(() => {}); // ein Teil kann schon gespeichert sein
        e.message += ' Bitte die Datei nochmal importieren, schon gespeicherte Umsätze werden erkannt.';
        throw e;
      }
      if (key !== k) return; // inzwischen gesperrt
      zeilen.forEach((z) => versionen.set(z.id, 1));
      if (neuesKonto) data.accounts.push(neuesKonto);
      data.transactions = [...txs, ...data.transactions];
      data.depot = [...data.depot, ...buchungen];
      sortieren();
      if (!konto.id) return;
      const neue = this.neueStaende(konto.id, staende);
      // Die Umsätze sind schon gespeichert. Fehlt nur der Zeitpunkt, ist der Import trotzdem gelungen.
      await aendern('konto', konto.id, { importAm, ...(neue && { staende: neue }) }).catch((e) => { if (neue) throw e; });
    },
    // Die Stände des Kontos samt denen aus einer Datei. null, wenn sich nichts ändert.
    neueStaende(id, staende) {
      const alt = this.account(id).staende || [];
      const neu = window.Kontostand.zusammen(alt, staende);
      return JSON.stringify(neu) === JSON.stringify(alt) ? null : neu;
    },
    // Von Hand eingetragen: gilt dann allein, bis eine Datei neue Stände liefert.
    kontostandSetzen: (id, datum, betrag) => aendern('konto', id, { staende: [{ datum, betrag }] }),

    // Käufe, Verkäufe und Dividenden der Wertpapiere, siehe depot.js
    depot: () => data.depot,

    // Einstand von Hand für Stücke ohne Kauf (typ 'einstand', siehe depot.js). werte null: Eintrag entfernen
    async einstandSpeichern(zu, werte) {
      const alt = data.depot.find((b) => b.typ === 'einstand' && b.zu === zu);
      if (alt && werte) return aendern('depot', alt.id, werte);
      if (werte) return anlegen('depot', { typ: 'einstand', zu, ref: `einstand|${zu}`, stueck: 0, ...werte });
      if (!alt) return;
      await mitKonflikt(() => window.Supa.loeschenGeprueft(alt.id, versionen.get(alt.id)));
      data.depot = data.depot.filter((b) => b.id !== alt.id);
    },

    // Letzter bekannter Kurs je Wertpapier, ein Eintrag für alle: { [ISIN]: { kurs, datum, quelle } }.
    // Haben zwei Geräte gleichzeitig den ersten angelegt, gilt je Wertpapier der neuere Kurs.
    kurse() {
      const alle = {};
      for (const e of data.kurse) for (const [isin, k] of Object.entries(e.werte)) if (!alle[isin] || k.datum > alle[isin].datum) alle[isin] = k;
      return alle;
    },
    // Zugang zu EODHD, Tag des letzten Abrufs und wofür es dabei keinen Kurs gab, steht im selben Eintrag
    kursDienst() {
      const e = data.kurse.find((x) => x.schluessel);
      return e ? { schluessel: e.schluessel, abruf: e.abruf || '', ohne: e.ohne || [] } : null;
    },
    // Ausbuchungen, deren Hinweis bestätigt wurde, siehe p.ausgebucht in depot.js. Steht auch in diesem Eintrag.
    erledigt: () => [...new Set(data.kurse.flatMap((e) => e.erledigt || []))],
    // null als Wert entfernt den Kurs. mehr: { schluessel, abruf, ohne, erledigt, zerion }
    async kurseSpeichern(neu, mehr = {}) {
      if (!data.kurse.length) { await anlegen('kurse', { werte: Object.fromEntries(Object.entries(neu).filter(([, k]) => k)), ...mehr }); return; }
      for (const e of [...data.kurse]) {
        const werte = { ...e.werte };
        for (const [isin, k] of Object.entries(neu)) if (k) werte[isin] = k; else delete werte[isin];
        await aendern('kurse', e.id, { werte, ...mehr });
      }
    },
    // Löscht ein Konto mit allen Umsätzen und Depot-Buchungen. Das Konto zuletzt: Bricht es ab, geht es beim zweiten Versuch weiter.
    async kontoEntfernen(id) {
      const k = key;
      await laden(); // auch was ein anderes Gerät inzwischen importiert hat
      if (key !== k) throw new Error('Die App wurde gesperrt. Bitte öffnen und nochmal versuchen.');
      const weg = [...data.transactions, ...data.depot].filter((x) => x.accountId === id).map((x) => x.id);
      try { await window.Supa.loeschen([...weg, id]); } finally { if (key === k) await laden(); }
    },

    // Zähler für Strom, Gas und Wasser samt Ständen und Preisen, siehe verbrauch.js.
    // werte: Objekt oder Funktion, die es aus dem jetzigen Zähler bildet
    zaehler: () => data.zaehler,
    zaehlerAnlegen: (z) => anlegen('zaehler', z),
    zaehlerAendern: (id, werte) => {
      const z = data.zaehler.find((x) => x.id === id);
      if (!z) throw new Error('Diesen Zähler gibt es nicht mehr.');
      return aendern('zaehler', id, typeof werte === 'function' ? werte(z) : werte);
    },
    async zaehlerLoeschen(id) {
      await mitKonflikt(() => window.Supa.loeschenGeprueft(id, versionen.get(id)));
      data.zaehler = data.zaehler.filter((z) => z.id !== id);
    },

    // Kredite samt Sondertilgungen, siehe kredit.js. werte wie bei zaehlerAendern()
    kredite: () => data.kredite,
    kreditAnlegen: (k) => anlegen('kredit', k),
    kreditAendern: (id, werte) => {
      const k = data.kredite.find((x) => x.id === id);
      if (!k) throw new Error('Diesen Kredit gibt es nicht mehr.');
      return aendern('kredit', id, typeof werte === 'function' ? werte(k) : werte);
    },
    async kreditLoeschen(id) {
      await mitKonflikt(() => window.Supa.loeschenGeprueft(id, versionen.get(id)));
      data.kredite = data.kredite.filter((k) => k.id !== id);
    },

    // Renteneintritt je Person: { id, name, rente }, rente: Beginn der Regelaltersrente laut Rentenbescheid
    personen: () => data.personen,
    personAnlegen: (p) => anlegen('person', p),
    personAendern: (id, werte) => aendern('person', id, werte),
    async personLoeschen(id) {
      await mitKonflikt(() => window.Supa.loeschenGeprueft(id, versionen.get(id)));
      data.personen = data.personen.filter((p) => p.id !== id);
    },

    // Freistellungsaufträge je Bank und der Pauschbetrag, siehe freibetrag.js. Ohne id wird ein Eintrag angelegt.
    freibetraege: () => data.freibetraege,
    freibetragSpeichern: (id, werte) => (id ? aendern('freibetrag', id, werte) : anlegen('freibetrag', werte)),
    async freibetragLoeschen(id) {
      await mitKonflikt(() => window.Supa.loeschenGeprueft(id, versionen.get(id)));
      data.freibetraege = data.freibetraege.filter((f) => f.id !== id);
    },

    // Krypto-Wallets und Börsenbestände, siehe krypto.js. Der Schlüssel für Zerion steht im Eintrag mit den Kursen.
    wallets: () => data.wallets,
    walletDienst: () => (data.kurse.find((e) => e.zerion) || { zerion: '' }).zerion,
    walletAnlegen: (w) => anlegen('wallet', w),
    walletAendern: (id, werte) => {
      if (!data.wallets.some((w) => w.id === id)) throw new Error('Diesen Eintrag gibt es nicht mehr.');
      return aendern('wallet', id, werte);
    },
    async walletLoeschen(id) {
      await mitKonflikt(() => window.Supa.loeschenGeprueft(id, versionen.get(id)));
      data.wallets = data.wallets.filter((w) => w.id !== id);
    },

    updateRule: (id, werte) => aendern('regel', id, werte),
    updateTransaction: (id, werte) => aendern('umsatz', id, werte),
    // Artikel an vielen Umsätzen auf einmal speichern: [{ id, werte }]. fortschritt(n) nach jedem Schub.
    async artikelSpeichern(liste, fortschritt) {
      const k = key;
      let n = 0;
      try {
        while (n < liste.length) {
          if (key !== k) throw new Error('Die App wurde gesperrt.');
          const schub = liste.slice(n, n + 6);
          const fehler = (await Promise.allSettled(schub.map(({ id, werte }) => aendern('umsatz', id, werte)))).find((r) => r.status === 'rejected');
          if (fehler) throw fehler.reason;
          n += schub.length;
          fortschritt(n);
        }
      } catch (e) {
        if (n || liste.length > 1) e.message += ' Ein Teil der Artikel kann schon gespeichert sein. Bitte die Datei nochmal wählen, dann geht es mit dem Rest weiter.';
        throw e;
      }
    },
    async deleteTransaction(id) {
      await mitKonflikt(() => window.Supa.loeschenGeprueft(id, versionen.get(id)));
      data.transactions = data.transactions.filter((t) => t.id !== id);
      geaendert();
    },

    // bis: letzter Tag, für den die Regel noch gilt. Ihre Umsätze bis dahin bleiben, wie sie sind.
    archiviereRegel: (id, bis) => {
      const { archiviertAm } = data.rules.find((r) => r.id === id);
      return aendern('regel', id, { bis, archiviertAm: archiviertAm || Date.now() });
    },
    regelZurueckholen: (id) => aendern('regel', id, { bis: null, archiviertAm: null }),

    async deleteRule(id) {
      await window.Supa.loeschen([id]);
      data.rules = data.rules.filter((r) => r.id !== id);
      geaendert();
    },

    // ---------- Anmelden, Einrichten, Öffnen ----------
    async pruefen() {
      if (!window.Supa.angemeldet) { zustand = 'login'; return; }
      try {
        if (!(await window.Supa.mitglieder()).length) { zustand = 'gesperrt-konto'; return; }
        tresor = await window.Supa.tresor();
        zustand = tresor ? 'passwort' : 'einrichten';
      } catch (e) {
        if (e.code === 'login') zustand = 'login';
        throw e;
      }
    },
    async anmelden(email, passwort) {
      await window.Offenhalten.vergessen();
      await window.Supa.anmelden(email, passwort);
      await this.pruefen();
    },
    async abmelden() {
      load();
      await window.Offenhalten.vergessen();
      await window.Supa.abmelden();
      zustand = 'login';
    },
    sperren() {
      if (!key) return;
      const t = tresor;
      load();
      tresor = t;
      zustand = 'passwort';
      return window.Offenhalten.vergessen();
    },
    async einrichten(passwort, code) {
      const neu = await window.Tresor.anlegen(passwort, code);
      try {
        tresor = await window.Supa.tresorAnlegen(neu.huellen);
      } catch (e) {
        if (e.code !== 'doppelt') throw e;
        await this.pruefen();
        throw new Error('Der Tresor wurde gerade schon auf einem anderen Gerät eingerichtet. Dieser Notfall-Code gilt nicht. Bitte das dort gewählte Finanz-Passwort eingeben.');
      }
      key = neu.key;
      try { await laden(); } catch (e) { key = null; zustand = 'passwort'; throw e; }
      await window.Offenhalten.merken(neu.roh, tresor.version);
      zustand = 'offen';
    },
    async oeffnen(passwort) {
      tresor = await window.Supa.tresor(); // falls das Passwort woanders geändert wurde
      const auf = await window.Tresor.oeffnen(tresor.huellen, 'passwort', passwort);
      key = auf.key;
      try { await laden(); } catch (e) { key = null; throw e; }
      await window.Offenhalten.merken(auf.roh, tresor.version);
      zustand = 'offen';
    },
    // Nach dem Neuladen der Seite, ohne Passwort, solange die Sperre nicht fällig war.
    async wiederOeffnen() {
      if (zustand !== 'passwort') return;
      key = await window.Offenhalten.holen(tresor.version);
      if (!key) return;
      try { await laden(); } catch (e) { key = null; throw e; }
      zustand = 'offen';
    },
    // Neues Passwort (mit altem Passwort oder Notfall-Code) oder neuer Notfall-Code.
    async neuVerpacken(artAlt, textAlt, artNeu, textNeu) {
      const akt = await window.Supa.tresor();
      const neu = await window.Tresor.neuVerpacken(akt.huellen, artAlt, textAlt, artNeu, textNeu);
      tresor = await window.Supa.tresorAendern(neu.huellen, akt.version);
      if (zustand === 'offen') {
        await window.Offenhalten.merken(neu.roh, tresor.version);
        if (zustand !== 'offen') await window.Offenhalten.vergessen(); // inzwischen gesperrt
        return;
      }
      key = neu.key;
      try { await laden(); } catch (e) { key = null; throw e; }
      await window.Offenhalten.merken(neu.roh, tresor.version);
      zustand = 'offen';
    },
    aktualisieren: laden,

    // ---------- Backup ----------
    get backupFaellig() {
      if (!data.transactions.length) return false;
      const t = Number(localStorage.getItem(BACKUP_KEY) || 0);
      return Date.now() - t > BACKUP_TAGE * 86400000;
    },
    async exportBackup() {
      const kopf = { app: 'family-finances', exportedAt: new Date().toISOString() };
      const [t, zeilen] = [await window.Supa.tresor(), await window.Supa.alleEintraege()];
      return JSON.stringify({ ...kopf, format: 2, huellen: t.huellen, eintraege: zeilen.map(({ id, iv, daten }) => ({ id, iv, daten })) });
    },
    backupErledigt() { localStorage.setItem(BACKUP_KEY, String(Date.now())); },

    // Prüft eine Backup-Datei, ändert noch nichts. Danach einspielen() mit dem Ergebnis.
    // geheim(art) fragt nach dem Passwort des Backups, falls der Schlüssel ein anderer ist.
    async pruefeBackup(json, geheim) {
      let b;
      try { b = JSON.parse(json); } catch (e) { b = null; }
      if (!b || b.app !== 'family-finances') throw new Error('Das ist keine Backup-Datei der Familienfinanzen-App.');
      if (b.format !== 2 || !b.huellen || !Array.isArray(b.eintraege) || !b.eintraege.length) throw new Error('Die Backup-Datei ist unvollständig oder leer.');
      let k = key;
      try { await window.Tresor.entschluesseln(k, b.eintraege[0]); } catch (e) {
        const passwort = await geheim();
        if (!passwort) return null;
        k = (await window.Tresor.oeffnen(b.huellen, 'passwort', passwort)).key;
      }
      let objekte;
      try { objekte = await Promise.all(b.eintraege.map((z) => window.Tresor.entschluesseln(k, z))); } catch (e) {
        throw new Error('Die Backup-Datei ist beschädigt. Es wurde nichts geändert.');
      }
      return { objekte, anzahl: objekte.filter((o) => o.art === 'umsatz').length, vom: b.exportedAt };
    },
    // Stellt genau den Stand des Backups her. Erst schreiben, dann Überzähliges löschen:
    // Bricht es ab, fehlt nichts, und ein zweiter Versuch führt es zu Ende.
    async einspielen(p) {
      const da = new Map((await window.Supa.alleEintraege()).map((z) => [z.id, z]));
      await window.Supa.einfuegen(await verschluesseln(p.objekte.filter((o) => !da.has(o.id))));
      for (const o of p.objekte.filter((x) => da.has(x.id))) {
        const alt = da.get(o.id);
        const jetzt = await window.Tresor.entschluesseln(key, alt).catch(() => null);
        if (JSON.stringify(jetzt) !== JSON.stringify(o)) await window.Supa.aendern((await verschluesseln([o]))[0], alt.version);
      }
      const behalten = new Set(p.objekte.map((o) => o.id));
      await window.Supa.loeschen([...da.keys()].filter((id) => !behalten.has(id)));
      await laden();
    }
  };
})();
