// Datenschicht. Die Ansichten sprechen nur mit dem Store, nie direkt mit Supabase.
//   Demo: erfundene Daten, nur in diesem Browser.
//   Echt: Einträge liegen verschlüsselt in Supabase. Entschlüsselt sind sie nur im
//         Arbeitsspeicher, nie in localStorage oder im Offline-Cache.
window.Store = (function () {
  const DEMO_KEY = 'ff.demo.v4'; // v4: Kategorien aus js/kategorien.js
  const SETTINGS_KEY = 'ff.settings.v1';
  const BACKUP_KEY = 'ff.backup.v1';
  const BACKUP_TAGE = 30;
  const ARTEN = { konto: 'accounts', kategorie: 'categories', regel: 'rules', umsatz: 'transactions' };

  const settings = { mode: JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}').mode || 'live' };

  const leer = () => ({ accounts: [], categories: [], rules: [], transactions: [] });
  let data = leer();

  // Nur im Modus "Echt":
  let key = null;        // Datenschlüssel, nicht auslesbar
  let tresor = null;     // Hüllen und Version aus der Datenbank
  let zustand = 'start'; // start | login | gesperrt-konto | einrichten | passwort | offen
  let unlesbar = 0;
  let versionen = new Map(); // id -> Version in der Datenbank
  let katIds = new Map();    // Kategorie -> ids in der Datenbank (doppelt, wenn zwei Geräte sie anlegen)

  const freshDemo = () => JSON.parse(JSON.stringify(window.DEMO_DATA));
  const saveDemo = () => localStorage.setItem(DEMO_KEY, JSON.stringify(data));
  const istDemo = () => settings.mode === 'demo';
  const sortieren = () => {
    data.transactions.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    data.rules.sort((a, b) => (b.erstellt || 0) - (a.erstellt || 0)); // neueste Regel zuerst
    data.categories.sort((a, b) => a.localeCompare(b, 'de'));
  };

  function load() {
    key = null; tresor = null; unlesbar = 0; versionen = new Map(); katIds = new Map();
    zustand = 'start';
    data = leer();
    if (istDemo()) {
      const saved = localStorage.getItem(DEMO_KEY);
      data = saved ? JSON.parse(saved) : freshDemo();
    } else {
      window.Supa.verbinden(window.APP_CONFIG.supabaseUrl, window.APP_CONFIG.supabaseKey);
    }
  }

  function uebernehmen(objekte) {
    data = leer();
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

  async function anlegen(art, obj, vorsatz) {
    if (istDemo()) {
      obj.id = vorsatz + Date.now();
    } else {
      obj.id = crypto.randomUUID();
      await window.Supa.einfuegen(await verschluesseln([{ art, ...obj }]));
      versionen.set(obj.id, 1);
    }
    data[ARTEN[art]].unshift(obj);
    sortieren();
    if (istDemo()) saveDemo();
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
    if (!istDemo()) {
      const k = key;
      const [zeile] = await verschluesseln([{ art, ...neu }]);
      const version = await mitKonflikt(() => window.Supa.aendern(zeile, versionen.get(id)));
      if (key !== k) return; // inzwischen gesperrt
      versionen.set(id, version);
    }
    data[liste] = data[liste].map((o) => (o.id === id ? neu : o));
    sortieren();
    if (istDemo()) saveDemo();
  }

  // Legt neue Kategorien an, stellt Regeln und Umsätze um und löscht zuletzt die alten:
  // Bricht es ab, fehlt nichts, und ein zweiter Versuch führt es zu Ende.
  // planen() läuft nach dem Laden, vielleicht hat ein anderes Gerät schon etwas geändert.
  async function kategorienWechsel(planen, stand) {
    const k = key;
    const offen = () => { if (key !== k) throw new Error('Die App wurde gesperrt. Bitte öffnen und nochmal versuchen.'); };
    if (!istDemo()) await laden();
    offen();
    const { neu, weg, neuerName } = planen();
    if (!istDemo() && neu.length) await window.Supa.einfuegen(await verschluesseln(kategorieObjekte(neu), k));
    for (const [art, liste] of [['regel', data.rules], ['umsatz', data.transactions]]) {
      for (const o of liste.filter((x) => x.category && neuerName(x.category) !== x.category)) {
        offen();
        await aendern(art, o.id, { category: neuerName(o.category) });
      }
    }
    offen();
    if (istDemo()) {
      data.categories = [...data.categories.filter((c) => !weg.includes(c)), ...neu];
      if (stand) data.kategorienStand = stand;
      sortieren();
      saveDemo();
    } else {
      await window.Supa.loeschen(weg.flatMap((c) => katIds.get(c) || []));
      if (stand) await window.Supa.einfuegen(await verschluesseln([standObjekt()], k));
      offen();
      await laden();
    }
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

  load();

  return {
    settings,
    get isDemo() { return istDemo(); },
    get zustand() { return istDemo() ? 'offen' : zustand; },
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

    // Transactions with rules applied.
    transactions() {
      return data.transactions.map((t) => window.Rules.apply(t, data.rules));
    },

    // Ohne Regeln, also nur das, was wirklich gespeichert ist.
    transaction: (id) => data.transactions.find((t) => t.id === id),

    addRule: (rule) => anlegen('regel', { ...rule, erstellt: Date.now() }, 'r'),
    addTransaction: (tx) => anlegen('umsatz', { ...tx }, 'tx'),

    // Bankumsätze in einem Rutsch anlegen. konto: { id } oder ein neues { name, kennung }.
    async importieren(konto, umsaetze) {
      const neuId = (i) => (istDemo() ? `imp${Date.now()}-${i}` : crypto.randomUUID());
      const neuesKonto = konto.id ? null : { id: neuId('k'), name: konto.name, type: 'bank', kennung: konto.kennung };
      const accountId = konto.id || neuesKonto.id;
      const txs = umsaetze.map((t, i) => ({ ...t, id: neuId(i), accountId }));
      if (!istDemo()) {
        const k = key;
        const zeilen = await verschluesseln([...(neuesKonto ? [{ art: 'konto', ...neuesKonto }] : []), ...txs.map((t) => ({ art: 'umsatz', ...t }))]);
        try { await window.Supa.einfuegen(zeilen); } catch (e) {
          if (key === k) await laden().catch(() => {}); // ein Teil kann schon gespeichert sein
          e.message += ' Bitte die Datei nochmal importieren, schon gespeicherte Umsätze werden erkannt.';
          throw e;
        }
        if (key !== k) return; // inzwischen gesperrt
        zeilen.forEach((z) => versionen.set(z.id, 1));
      }
      if (neuesKonto) data.accounts.push(neuesKonto);
      data.transactions.unshift(...txs);
      sortieren();
      if (istDemo()) saveDemo();
    },

    updateRule: (id, werte) => aendern('regel', id, werte),
    updateTransaction: (id, werte) => aendern('umsatz', id, werte),
    async deleteTransaction(id) {
      if (!istDemo()) await mitKonflikt(() => window.Supa.loeschenGeprueft(id, versionen.get(id)));
      data.transactions = data.transactions.filter((t) => t.id !== id);
      if (istDemo()) saveDemo();
    },

    async deleteRule(id) {
      if (!istDemo()) await window.Supa.loeschen([id]);
      data.rules = data.rules.filter((r) => r.id !== id);
      if (istDemo()) saveDemo();
    },

    setMode(mode) {
      settings.mode = mode;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      load();
    },
    resetDemo() {
      localStorage.removeItem(DEMO_KEY);
      load();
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
      await window.Supa.anmelden(email, passwort);
      await this.pruefen();
    },
    async abmelden() {
      load();
      await window.Supa.abmelden();
      zustand = 'login';
    },
    sperren() {
      if (istDemo() || !key) return;
      const t = tresor;
      load();
      tresor = t;
      zustand = 'passwort';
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
      zustand = 'offen';
    },
    async oeffnen(passwort) {
      tresor = await window.Supa.tresor(); // falls das Passwort woanders geändert wurde
      key = await window.Tresor.oeffnen(tresor.huellen, 'passwort', passwort);
      try { await laden(); } catch (e) { key = null; throw e; }
      zustand = 'offen';
    },
    // Neues Passwort (mit altem Passwort oder Notfall-Code) oder neuer Notfall-Code.
    async neuVerpacken(artAlt, textAlt, artNeu, textNeu) {
      const akt = await window.Supa.tresor();
      const neu = await window.Tresor.neuVerpacken(akt.huellen, artAlt, textAlt, artNeu, textNeu);
      tresor = await window.Supa.tresorAendern(neu.huellen, akt.version);
      if (zustand === 'offen') return;
      key = neu.key;
      try { await laden(); } catch (e) { key = null; throw e; }
      zustand = 'offen';
    },
    aktualisieren: laden,

    // ---------- Backup ----------
    get backupFaellig() {
      if (istDemo() || !data.transactions.length) return false;
      const t = Number(localStorage.getItem(BACKUP_KEY) || 0);
      return Date.now() - t > BACKUP_TAGE * 86400000;
    },
    async exportBackup() {
      const kopf = { app: 'family-finances', exportedAt: new Date().toISOString(), mode: settings.mode };
      if (istDemo()) return JSON.stringify({ ...kopf, format: 1, data }, null, 2);
      const [t, zeilen] = [await window.Supa.tresor(), await window.Supa.alleEintraege()];
      return JSON.stringify({ ...kopf, format: 2, huellen: t.huellen, eintraege: zeilen.map(({ id, iv, daten }) => ({ id, iv, daten })) });
    },
    backupErledigt() { if (!istDemo()) localStorage.setItem(BACKUP_KEY, String(Date.now())); },

    // Prüft eine Backup-Datei, ändert noch nichts. Danach einspielen() mit dem Ergebnis.
    // geheim(art) fragt nach dem Passwort des Backups, falls der Schlüssel ein anderer ist.
    async pruefeBackup(json, geheim) {
      let b;
      try { b = JSON.parse(json); } catch (e) { b = null; }
      if (!b || b.app !== 'family-finances') throw new Error('Das ist keine Backup-Datei der Familienfinanzen-App.');
      if ((b.mode === 'demo') !== istDemo()) {
        throw new Error(istDemo() ? 'Das ist ein Backup mit echten Daten. Bitte zuerst in den Modus „Echt“ wechseln.' : 'Das ist ein Demo-Backup. Es passt nicht zu den echten Daten.');
      }
      if (istDemo()) {
        if (!b.data || !Array.isArray(b.data.transactions)) throw new Error('Die Backup-Datei ist unvollständig.');
        return { data: b.data, anzahl: b.data.transactions.length, vom: b.exportedAt };
      }
      if (b.format !== 2 || !b.huellen || !Array.isArray(b.eintraege) || !b.eintraege.length) throw new Error('Die Backup-Datei ist unvollständig oder leer.');
      let k = key;
      try { await window.Tresor.entschluesseln(k, b.eintraege[0]); } catch (e) {
        const passwort = await geheim();
        if (!passwort) return null;
        k = await window.Tresor.oeffnen(b.huellen, 'passwort', passwort);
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
      if (istDemo()) { data = p.data; saveDemo(); return; }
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
