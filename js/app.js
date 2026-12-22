(function () {
  const cfg = window.APP_CONFIG;
  const S = window.Store;
  const K = window.Kategorien;
  const SPERRE_MIN = 15;
  const $view = document.getElementById('view');

  const fmt = new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cfg.currency });
  const money = (v) => fmt.format(v);
  const fmt0 = new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cfg.currency, maximumFractionDigits: 0 });
  const money0 = (v) => fmt0.format(v);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const monthKey = (d) => d.slice(0, 7);
  const monthLabel = (k) => new Date(k + '-01T12:00:00').toLocaleDateString('de-DE', { month: 'short', year: 'numeric' });
  const dateDE = (d) => d.split('-').reverse().join('.');
  // Auf Cent gerundet, ohne „-0“, wenn sich Kauf und Rückerstattung aufheben.
  const sum = (arr) => Math.round(arr.reduce((a, t) => a + t.amount, 0) * 100) / 100 + 0;

  function groupBy(arr, keyFn) {
    const m = new Map();
    for (const x of arr) {
      const k = keyFn(x);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(x);
    }
    return m;
  }

  function txRow(t) {
    const acc = S.account(t.accountId);
    return `<li><button class="tx tx-btn" type="button" data-tx="${esc(t.id)}">
      <span class="tx-main">
        <span class="tx-merchant">${esc(t.merchant || t.raw)}</span>
        <span class="tx-amount ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</span>
      </span>
      <span class="tx-sub">
        <span>${esc(dateDE(t.date))} · ${esc(acc ? acc.name : '')}</span>
        <span class="chip ${t.category ? '' : 'chip-warn'}">${esc(t.category || K.OHNE)}</span>
      </span>
      ${t.merchant ? `<span class="tx-raw">${esc(t.raw)}</span>` : ''}
    </button></li>`;
  }

  let suche = ''; // bleibt beim Bearbeiten stehen, beim Seitenwechsel weg
  function gefunden() {
    const s = suche.toLowerCase();
    return S.transactions().filter((t) => !s || [t.raw, t.merchant, t.category, t.zweck].some((x) => (x || '').toLowerCase().includes(s)));
  }

  // ---------- Views ----------
  const views = {
    dashboard() {
      const txs = S.transactions();
      const months = [...new Set(txs.map((t) => monthKey(t.date)))].sort().reverse();
      const cur = months[0];
      if (!cur) return emptyState();
      const curTx = txs.filter((t) => monthKey(t.date) === cur && K.zaehlt(t));
      const ausgaben = curTx.filter((t) => K.istAusgabe(t));
      const income = sum(curTx.filter((t) => !K.istAusgabe(t)));
      const spend = sum(ausgaben);
      const byCat = [...groupBy(ausgaben, (t) => t.category || K.OHNE)]
        .map(([k, v]) => [k, sum(v)]).sort((a, b) => a[1] - b[1]);
      const open = txs.filter((t) => !t.category).length;
      return `
        <h1>${esc(monthLabel(cur))}</h1>
        <div class="kpis">
          <div class="kpi"><div class="kpi-label">Einnahmen</div><div class="kpi-value pos">${money0(income)}</div></div>
          <div class="kpi"><div class="kpi-label">Ausgaben</div><div class="kpi-value neg">${money0(spend)}</div></div>
          <div class="kpi"><div class="kpi-label">Saldo</div><div class="kpi-value">${money0(income + spend)}</div></div>
        </div>
        ${umstellHinweis()}
        ${S.backupFaellig ? '<a class="notice" href="#/settings">Zeit für ein Backup &rsaquo;</a>' : ''}
        ${open ? `<a class="notice" href="#/review">${open} ${open === 1 ? 'Umsatz' : 'Umsätze'} prüfen &rsaquo;</a>` : ''}
        <h2>Ausgaben nach Kategorie</h2>
        <table class="table">
          <tbody>${byCat.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${money(v)}</td></tr>`).join('')}</tbody>
        </table>
        <h2>Neueste Umsätze</h2>
        <ul class="tx-list">${txs.slice(0, 5).map(txRow).join('')}</ul>`;
    },

    transactions() {
      return `
        <h1>Umsätze</h1>
        <div class="toolbar">
          <input id="q" type="search" value="${esc(suche)}" placeholder="Händler, Text oder Kategorie suchen" autocomplete="off">
          <button class="btn" id="add-cash">+ Bargeld</button>
          <label class="btn">CSV importieren<input id="csv-import" type="file" accept=".csv,text/csv,text/plain" hidden></label>
        </div>
        ${S.isDemo ? '<p class="muted small">Import testen: <button class="link link-edit" type="button" id="csv-demo">Erfundene ING-Datei laden</button></p>' : ''}
        <p class="muted small">Zum Bearbeiten oder Löschen einen Umsatz antippen.</p>
        <ul class="tx-list" id="tx-list">${gefunden().map(txRow).join('')}</ul>
        <p class="muted small">Der CSV-Import liest bisher das Girokonto der ING.</p>`;
    },

    review() {
      const all = S.transactions().filter((t) => !t.category);
      // One entry per distinct raw text, with count and total.
      const open = [...groupBy(all, (t) => `${t.raw}\n${t.ruleId || ''}`)].map(([, v]) => ({ raw: v[0].raw, regel: S.rule(v[0].ruleId), umsaetze: v, amount: sum(v), count: v.length, date: v[0].date, id: v[0].id, zweck: v[0].zweck }));
      if (!open.length) return `<h1>Prüfen</h1><p class="ok">Alle Umsätze haben eine Kategorie.</p>`;
      const cats = S.categories();
      return `
        <h1>Prüfen</h1>
        <p class="muted">Unbekannte Umsätze. Lege einmal eine Regel an, dann werden alle passenden Umsätze zugeordnet.</p>
        <ul class="tx-list">${open.map((t) => {
          const muster = t.regel ? t.regel.pattern : window.Rules.suggestPattern(t.raw);
          return `
          <li class="tx review-item">
            <div class="tx-main"><span class="tx-merchant">${esc(t.raw)}</span><span class="tx-amount ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</span></div>
            ${t.zweck ? `<span class="tx-raw">${esc(t.zweck)}</span>` : ''}
            <div class="tx-sub"><span>${t.count}× · zuletzt ${esc(dateDE(t.date))}</span>${t.count === 1 ? `<button class="link link-edit" type="button" data-tx="${esc(t.id)}">Bearbeiten</button>` : ''}</div>
            ${t.count > 1 ? `<details><summary>Einzeln zuordnen</summary><ul class="tx-list">${t.umsaetze.map(txRow).join('')}</ul></details>` : ''}
            <form class="rule-form" data-raw="${esc(t.raw)}" data-rule="${esc(t.regel ? t.regel.id : '')}">
              <label>Text enthält<input name="pattern" value="${esc(muster)}" required></label>
              <label>Händler / Auftraggeber<input name="merchant" value="${esc(t.regel ? t.regel.merchant : titleCase(muster))}" required></label>
              <label>Kategorie<select name="category" required><option value="">Bitte wählen…</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
              <button class="btn btn-primary">${t.regel ? 'Regel speichern' : 'Regel anlegen'}</button>
            </form>
          </li>`;
        }).join('')}
        </ul>`;
    },

    reports() {
      const txs = S.transactions().filter((t) => K.istAusgabe(t));
      const months = [...new Set(txs.map((t) => monthKey(t.date)))].sort();
      const dim = location.hash.includes('by=merchant') ? 'merchant' : 'category';
      const keyOf = (t) => (dim === 'merchant' ? t.merchant || t.raw : t.category || K.OHNE);
      const rows = [...groupBy(txs, keyOf)].map(([k, v]) => {
        const perMonth = months.map((m) => sum(v.filter((t) => monthKey(t.date) === m)));
        return { k, perMonth, total: sum(v) };
      }).sort((a, b) => a.total - b.total);
      return `
        <h1>Auswertung</h1>
        <div class="seg">
          <a href="#/reports?by=category" class="${dim === 'category' ? 'active' : ''}">Nach Kategorie</a>
          <a href="#/reports?by=merchant" class="${dim === 'merchant' ? 'active' : ''}">Nach Händler</a>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>${dim === 'merchant' ? 'Händler' : 'Kategorie'}</th>${months.map((m) => `<th class="num">${esc(monthLabel(m))}</th>`).join('')}<th class="num">Summe</th></tr></thead>
            <tbody>${rows.map((r) => `<tr><td>${esc(r.k)}</td>${r.perMonth.map((v) => `<td class="num">${v ? money(v) : '–'}</td>`).join('')}<td class="num strong">${money(r.total)}</td></tr>`).join('')}</tbody>
          </table>
        </div>
        <button class="btn" id="export-csv">CSV exportieren</button>
        <p class="muted small">Umbuchungen zählen nicht mit. Rückerstattungen sind abgezogen. Diagramme und Jahresansicht folgen.</p>`;
    },

    settings() {
      const st = S.settings;
      const offen = S.zustand === 'offen';
      return `
        <h1>Einstellungen</h1>
        <section class="card">
          <h2>Modus</h2>
          <label class="radio"><input type="radio" name="mode" value="demo" ${st.mode === 'demo' ? 'checked' : ''}> Demo (erfundene Daten, nur dieser Browser)</label>
          <label class="radio"><input type="radio" name="mode" value="live" ${st.mode === 'live' ? 'checked' : ''}> Echt (verschlüsselt in Supabase)</label>
        </section>
        ${!S.isDemo && offen ? `<section class="card">
          <h2>Sicherheit</h2>
          <p class="muted small">Angemeldet als ${esc(S.email)}. Die App sperrt sich nach ${SPERRE_MIN} Minuten ohne Eingabe.</p>
          <button class="btn" id="lock">Jetzt sperren</button>
          <button class="btn" id="reload">Daten aktualisieren</button>
          <button class="btn" id="change-pw">Finanz-Passwort ändern</button>
          <button class="btn" id="new-code">Neuer Notfall-Code</button>
          <button class="btn btn-ghost" id="logout">Abmelden</button>
        </section>` : ''}
        ${offen ? `<section class="card">
          <h2>Backup</h2>
          ${S.isDemo ? '' : '<p class="muted small">Die Datei ist verschlüsselt. Zum Einspielen braucht ihr das Finanz-Passwort, das beim Export galt.</p>'}
          <button class="btn" id="backup-export">JSON exportieren</button>
          <label class="btn">JSON importieren<input id="backup-import" type="file" accept="application/json,.json" hidden></label>
          ${S.isDemo ? '<button class="btn btn-ghost" id="reset-demo">Demo-Daten zurücksetzen</button>' : ''}
        </section>
        <section class="card">
          <h2>Kategorien (${S.categories().length})</h2>
          ${S.kategorienPlan() ? umstellHinweis() : `<ul class="rule-list">${S.categories().map((c) => `<li><span><b>${esc(c)}</b>${K.istEinnahme(c) ? ' <span class="muted small">Einnahme</span>' : ''}</span>${c === K.UMBUCHUNG ? '<span class="muted small">fest, zählt nicht mit</span>' : `<span class="rule-actions"><button class="link link-edit" type="button" data-edit-cat="${esc(c)}">Umbenennen</button><button class="link" type="button" data-del-cat="${esc(c)}">Löschen</button></span>`}</li>`).join('')}</ul>
          <p class="muted small">Beginnt der Name mit „Einnahme“, zählen Geldeingänge als Einnahme. Bei allen anderen mindern sie die Ausgaben, z. B. Rückerstattungen.</p>
          <button class="btn" id="add-cat">+ Kategorie</button>`}
        </section>
        <section class="card">
          <h2>Regeln (${S.rules().length})</h2>
          <ul class="rule-list">${S.rules().map((r) => `<li><span><b>${esc(r.pattern)}</b> → ${esc(r.merchant)} · ${esc(r.category || K.OHNE)}</span><span class="rule-actions"><button class="link link-edit" type="button" data-edit-rule="${esc(r.id)}">Bearbeiten</button><button class="link" type="button" data-del-rule="${esc(r.id)}">Löschen</button></span></li>`).join('')}</ul>
        </section>` : ''}
        <p class="muted small">Version ${esc(cfg.version)}</p>`;
    }
  };

  const umstellHinweis = () => (S.kategorienPlan() ? '<button class="notice notice-btn" type="button" data-umstellen>Neue Kategorien übernehmen &rsaquo;</button>' : '');

  function emptyState() {
    return `<h1>Willkommen</h1>${umstellHinweis()}<p class="muted">Noch keine Daten. ${S.isDemo ? '' : 'Unter „Umsätze“ kannst du eine Bank-CSV importieren oder Bargeld erfassen.'}</p>`;
  }

  function titleCase(s) {
    return s.toLowerCase().replace(/(?<![\p{L}\p{N}])\p{L}/gu, (c) => c.toUpperCase());
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Events ----------
  $view.addEventListener('click', (e) => {
    const el = e.target.closest('[data-tx]');
    if (el) editTx(el.dataset.tx);
    if (e.target.closest('[data-umstellen]')) umstellen();
  });

  function bind(route) {
    if (route === 'transactions') {
      const q = document.getElementById('q');
      q.addEventListener('input', () => {
        suche = q.value;
        document.getElementById('tx-list').innerHTML = gefunden().map(txRow).join('');
      });
      document.getElementById('add-cash').addEventListener('click', addCash);
      document.getElementById('csv-import').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) tun(null, async () => importCsv(window.BankCsv.dekodieren(await file.arrayBuffer())));
        e.target.value = ''; // dieselbe Datei lässt sich danach nochmal wählen
      });
      const probe = document.getElementById('csv-demo');
      if (probe) probe.addEventListener('click', () => tun(probe, () => importCsv(window.DEMO_ING_CSV())));
    }
    if (route === 'review') {
      document.querySelectorAll('.rule-form').forEach((f) => f.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        const werte = { pattern: fd.get('pattern').trim(), merchant: fd.get('merchant').trim(), category: fd.get('category') };
        tun(f, () => (f.dataset.rule ? S.updateRule(f.dataset.rule, werte) : S.addRule(werte)));
      }));
    }
    if (route === 'reports') {
      document.getElementById('export-csv').addEventListener('click', () => {
        const rows = [['Datum', 'Konto', 'Händler / Auftraggeber', 'Kategorie', 'Betrag', 'Buchungstext', 'Verwendungszweck']].concat(
          S.transactions().map((t) => [t.date, (S.account(t.accountId) || {}).name || '', t.merchant || '', t.category || '', t.amount.toFixed(2).replace('.', ','), t.raw, t.zweck || '']));
        const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
        download(`umsaetze-${S.isDemo ? 'demo-' : ''}${new Date().toISOString().slice(0, 10)}.csv`, '\ufeff' + csv, 'text/csv');
      });
    }
    if (route === 'settings') {
      document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', () => { S.setMode(r.value); start(); }));
      if (S.zustand !== 'offen') return;
      if (!S.isDemo) bindSicherheit();
      document.getElementById('backup-export').addEventListener('click', (e) => tun(e.target, async () => {
        download(`familienfinanzen-backup-${S.isDemo ? 'demo-' : ''}${new Date().toISOString().slice(0, 10)}.json`, await S.exportBackup(), 'application/json');
        S.backupErledigt();
      }));
      document.getElementById('backup-import').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        await tun(null, async () => {
          const p = await S.pruefeBackup(await file.text(), async () => {
            const r = await dialog('Passwort des Backups', '<p class="muted small">Dieses Backup stammt aus einem anderen Tresor.</p><label>Finanz-Passwort beim Export<input name="pw" type="password" autocomplete="off" required></label>', 'Weiter');
            return r && r.get('pw');
          });
          if (!p) return;
          const vom = p.vom ? new Date(p.vom).toLocaleDateString('de-DE') : 'unbekannt';
          if (!await dialog('Backup einspielen?', `<p>Backup vom ${esc(vom)} mit ${p.anzahl} Umsätzen. Es ersetzt den aktuellen Stand${S.isDemo ? '' : ' für euch beide'}. Neuere Einträge gehen verloren.</p>`, 'Ersetzen')) return;
          await S.einspielen(p);
          toast('Backup eingespielt.');
        });
      });
      const reset = document.getElementById('reset-demo');
      if (reset) reset.addEventListener('click', () => { S.resetDemo(); toast('Demo-Daten zurückgesetzt.'); render(); });
      const neueKat = document.getElementById('add-cat');
      if (neueKat) neueKat.addEventListener('click', addCategory);
      document.querySelectorAll('[data-edit-cat]').forEach((b) => b.addEventListener('click', () => renameCategory(b.dataset.editCat)));
      document.querySelectorAll('[data-del-cat]').forEach((b) => b.addEventListener('click', () => deleteCategory(b.dataset.delCat)));
      document.querySelectorAll('[data-edit-rule]').forEach((b) => b.addEventListener('click', () => editRule(b.dataset.editRule)));
      document.querySelectorAll('[data-del-rule]').forEach((b) => b.addEventListener('click', () => tun(b, () => S.deleteRule(b.dataset.delRule))));
    }
  }

  // Formular für neue und vorhandene Umsätze. Bei Bank- und Kartenumsätzen bleiben
  // Datum, Betrag und Buchungstext so, wie die Bank sie geliefert hat.
  function txFelder(t) {
    const konto = S.account(t.accountId);
    const fest = konto && konto.type !== 'cash';
    const regel = window.Rules.match(t, S.rules());
    const cats = S.categories();
    const liste = t.category && !cats.includes(t.category) ? [t.category, ...cats] : cats;
    return `${fest ? `<p>${esc(dateDE(t.date))} · ${esc(konto.name)} · <b>${money(t.amount)}</b></p>
      <p class="tx-raw">${esc([...new Set([t.raw, t.partner, t.buchungsart, t.zweck])].filter(Boolean).join(' · '))}</p>
      <label>Händler / Auftraggeber<input name="merchant" value="${esc(t.merchant)}" placeholder="${esc(regel ? `${regel.merchant} (per Regel)` : '')}" autocomplete="off"></label>`
    : `<label>Datum<input name="date" type="date" value="${esc(t.date)}" required></label>
      <label>Beschreibung<input name="raw" value="${esc(t.raw)}" required placeholder="z. B. Bäckerei"></label>
      <label>Betrag (EUR)<input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" value="${t.amount ? Math.abs(t.amount).toFixed(2) : ''}" required></label>`}
      <label>Kategorie<select name="category"><option value="">${esc(regel ? `${regel.category || K.OHNE} (per Regel)` : '(per Regel)')}</option>${liste.map((c) => `<option ${c === t.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
  }
  function txWerte(fd, vorzeichen) {
    const w = { category: fd.get('category') || null };
    if (fd.has('merchant')) w.merchant = fd.get('merchant').trim() || null;
    if (fd.has('raw')) Object.assign(w, { date: fd.get('date'), raw: fd.get('raw').trim(), amount: vorzeichen * Math.abs(parseFloat(fd.get('amount'))) });
    return w;
  }

  async function addCash() {
    const konto = S.cashAccount();
    const neu = { date: new Date().toISOString().slice(0, 10), accountId: konto ? konto.id : null, raw: '' };
    const fd = await dialog('Barausgabe erfassen', txFelder(neu), 'Speichern');
    if (fd) tun(null, () => S.addTransaction({ ...neu, ...txWerte(fd, -1) }));
  }

  // Zeigt erst, was in der Datei neu ist, und speichert nach Bestätigung.
  async function importCsv(text) {
    const { konto, umsaetze, unlesbar } = window.BankCsv.lesen(text);
    if (!S.isDemo) await S.aktualisieren(); // vielleicht wurde auf einem anderen Gerät schon importiert
    const konten = S.accounts().filter((a) => a.type === 'bank');
    const bekannt = konten.find((a) => a.kennung === konto.kennung);
    const anzahl = (n) => `${n} ${n === 1 ? 'Umsatz' : 'Umsätze'}`;
    const neueFuer = (id) => window.BankCsv.neue(umsaetze, id ? S.transactions().filter((t) => t.accountId === id) : []);
    const vorschau = (id) => {
      const neu = neueFuer(id).map((t) => window.Rules.apply(t, S.rules()));
      const offen = neu.filter((t) => !t.category).length;
      return `<p><b>${anzahl(neu.length)} neu</b>${umsaetze.length > neu.length ? `, ${umsaetze.length - neu.length} schon vorhanden` : ''}${offen ? `, ${offen} ohne Kategorie` : ''}</p>
        ${unlesbar.length ? `<p class="neg small">Nicht lesbar und ausgelassen: Zeile ${esc(unlesbar.slice(0, 10).join(', '))}${unlesbar.length > 10 ? ' …' : ''}</p>` : ''}
        <ul class="import-list">${neu.map((t) => `<li><span>${esc(dateDE(t.date))} · ${esc(t.merchant || t.raw)}</span><span class="tx-amount ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</span></li>`).join('')}</ul>`;
    };
    const wahl = dialog('CSV importieren', `
      <label>Konto<select name="konto">${konten.map((a) => `<option value="${esc(a.id)}" ${a === bekannt ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}${bekannt ? '' : `<option value="" selected>Neu anlegen: ${esc(konto.name)}</option>`}</select></label>
      <div id="import-vorschau">${vorschau(bekannt && bekannt.id)}</div>`, 'Importieren');
    const auswahl = document.querySelector('dialog select[name=konto]');
    const zeigen = () => {
      document.getElementById('import-vorschau').innerHTML = vorschau(auswahl.value);
      auswahl.form.querySelector('[value=ok]').disabled = !neueFuer(auswahl.value).length;
    };
    auswahl.addEventListener('change', zeigen);
    zeigen();
    const fd = await wahl;
    if (!fd) return;
    const id = fd.get('konto');
    const neu = neueFuer(id);
    await S.importieren(id ? { id } : konto, neu);
    toast(`${anzahl(neu.length)} importiert.`);
  }

  async function editTx(id) {
    const t = S.transaction(id);
    if (!t) return;
    const antwort = await dialog('Eintrag bearbeiten', txFelder(t), 'Speichern', 'Eintrag löschen');
    if (!antwort) return;
    if (antwort !== 'extra') {
      tun(null, async () => { await S.updateTransaction(id, txWerte(antwort, t.amount > 0 ? 1 : -1)); toast('Eintrag geändert.'); });
      return;
    }
    const text = `<p><b>${esc(t.merchant || t.raw)}</b><br>${esc(dateDE(t.date))} · ${money(t.amount)}</p><p class="muted small">Das lässt sich nicht rückgängig machen${S.isDemo ? '' : ' und gilt für euch beide'}.</p>`;
    if (await dialog('Eintrag löschen?', text, 'Löschen')) tun(null, async () => { await S.deleteTransaction(id); toast('Eintrag gelöscht.'); });
  }

  // Zeigt, was sich ändert, und stellt erst nach Bestätigung um.
  async function umstellen() {
    const p = S.kategorienPlan();
    if (!p) return;
    const paare = Object.entries(K.UMBENANNT).filter(([a]) => p.weg.includes(a) || [...p.regeln, ...p.umsaetze].some((x) => x.category === a));
    const n = (anzahl, eins, viele) => `${anzahl} ${anzahl === 1 ? eins : viele}`;
    const ok = await dialog('Neue Kategorien übernehmen?', `
      <ul class="import-list">${paare.map(([a, b]) => `<li><span>${esc(a)} → <b>${esc(b)}</b></span></li>`).join('')}</ul>
      <p>Angepasst werden ${n(p.regeln.length, 'Regel', 'Regeln')} und ${n(p.umsaetze.length, 'Umsatz', 'Umsätze')} mit fester Kategorie. Es geht kein Eintrag verloren.</p>
      ${p.bleibt.length ? `<p class="muted small">Noch in Benutzung und deshalb weiter da: ${esc(p.bleibt.join(', '))}.</p>` : ''}
      ${S.isDemo ? '' : '<p class="muted small">Gilt für euch beide. Am besten vorher unter Einstellungen ein Backup exportieren.</p>'}`, 'Übernehmen');
    if (ok) tun(null, async () => { await S.kategorienUmstellen(); toast('Neue Kategorien übernommen.'); });
  }

  const katFeld = (wert) => `<label>Name<input name="name" value="${esc(wert)}" maxlength="40" required pattern=".*\\S.*" title="Bitte ausfüllen" autocomplete="off"></label>`;
  // Regeln und Umsätze (auch per Regel zugeordnete) mit dieser Kategorie
  function nutzung(c) {
    const r = S.rules().filter((x) => x.category === c).length;
    const t = S.transactions().filter((x) => x.category === c).length;
    // Von Hand zugeordnete, für die sonst eine Regel mit anderer Kategorie gilt
    const andere = S.transactions().filter((x) => x.category === c && (S.rule(x.ruleId) || {}).category && S.rule(x.ruleId).category !== c).length;
    return { andere, benutzt: r + t > 0, text: `${r} ${r === 1 ? 'Regel' : 'Regeln'} und ${t} ${t === 1 ? 'Umsatz' : 'Umsätze'}` };
  }

  async function addCategory() {
    const fd = await dialog('Neue Kategorie', katFeld(''), 'Anlegen');
    if (fd) tun(null, async () => { await S.kategorieAnlegen(fd.get('name').trim()); toast('Kategorie angelegt.'); });
  }

  async function renameCategory(c) {
    const n = nutzung(c);
    const fd = await dialog('Kategorie umbenennen', `${katFeld(c)}${n.benutzt ? `<p class="muted small">Gilt auch für ${n.text}.</p>` : ''}${K.istEinnahme(c) ? '<p class="muted small">Der Name muss mit „Einnahme“ beginnen, sonst zählen die Geldeingänge als Rückerstattung.</p>' : ''}`, 'Speichern');
    if (fd) tun(null, async () => { await S.kategorieUmbenennen(c, fd.get('name').trim()); toast('Kategorie umbenannt.'); });
  }

  async function deleteCategory(c) {
    const n = nutzung(c);
    const fd = await dialog(`„${c}“ löschen?`, n.benutzt
      ? `<p>Sie wird noch benutzt: ${n.text}.</p><label>Stattdessen zuordnen zu<select name="ersatz" required><option value="${K.OHNE}">${K.OHNE} (einzeln neu zuordnen)</option>${S.categories().filter((x) => x !== c).map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>
        <p class="muted small">Bei „${K.OHNE}“ stehen die Umsätze danach unter „Prüfen“.${n.andere ? ` Ausnahme: Für ${n.andere} von Hand zugeordnete gilt dann die Kategorie ihrer Regel.` : ''}</p>`
      : '<p>Sie wird nirgends benutzt.</p>', 'Löschen');
    if (fd) tun(null, async () => { await S.kategorieLoeschen(c, fd.get('ersatz')); toast('Kategorie gelöscht.'); });
  }

  async function editRule(id) {
    const r = S.rule(id);
    if (!r) return;
    const cats = S.categories();
    const liste = !r.category || cats.includes(r.category) ? cats : [r.category, ...cats];
    const pflicht = 'required pattern=".*\\S.*" title="Bitte ausfüllen" autocomplete="off"';
    const fd = await dialog('Regel bearbeiten', `
      <label>Text enthält<input name="pattern" value="${esc(r.pattern)}" ${pflicht}></label>
      <label>Händler / Auftraggeber<input name="merchant" value="${esc(r.merchant)}" ${pflicht}></label>
      <label>Kategorie<select name="category" required>${r.category ? '' : '<option value="">Bitte wählen…</option>'}${liste.map((c) => `<option ${c === r.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      <p class="muted small">Gilt auch für vorhandene Umsätze. Von Hand geänderte Händler und Kategorien bleiben.</p>`, 'Speichern');
    if (!fd) return;
    tun(null, async () => {
      await S.updateRule(id, { pattern: fd.get('pattern').trim(), merchant: fd.get('merchant').trim(), category: fd.get('category') });
      const n = S.transactions().filter((t) => t.ruleId === id).length;
      toast(`Regel geändert. Sie passt auf ${n} ${n === 1 ? 'Umsatz' : 'Umsätze'}.`);
    });
  }

  function toast(msg) {
    document.querySelectorAll('.toast').forEach((x) => x.remove());
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), Math.max(2500, msg.length * 70));
  }

  // Führt eine Aktion aus, sperrt solange den Knopf und zeigt Fehler verständlich an.
  async function tun(el, fn) {
    const knopf = el && (el.matches('form') ? el.querySelector('button:not([type=button])') : el);
    if (knopf && knopf.disabled) return;
    if (knopf) knopf.disabled = true;
    try { await fn(); render(); } catch (err) {
      if (err.code === 'login' && S.zustand === 'offen' && !S.isDemo) { await S.abmelden(); render(); }
      if (err.code === 'konflikt' && S.zustand === 'offen') render(); // neuer Stand ist schon geladen
      if (knopf) knopf.disabled = false;
      toast(err.message);
    }
  }

  // Dialog mit Formularfeldern. Liefert FormData, null bei Abbruch
  // oder 'extra', wenn der zusätzliche Knopf gedrückt wurde.
  function dialog(titel, inhalt, ok, extra) {
    return new Promise((fertig) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'dialog';
      dlg.innerHTML = `<form method="dialog" class="stack"><h2>${esc(titel)}</h2>${inhalt}
        <div class="row"><button class="btn" type="button" data-cancel>Abbrechen</button><button class="btn btn-primary" value="ok">${esc(ok)}</button></div>
        ${extra ? `<button class="btn btn-danger" type="button" data-extra>${esc(extra)}</button>` : ''}</form>`;
      document.body.appendChild(dlg);
      dlg.querySelector('[data-cancel]').addEventListener('click', () => dlg.close(''));
      if (extra) dlg.querySelector('[data-extra]').addEventListener('click', () => dlg.close('extra'));
      dlg.addEventListener('close', () => {
        const fd = dlg.returnValue === 'ok' ? new FormData(dlg.querySelector('form')) : dlg.returnValue === 'extra' ? 'extra' : null;
        dlg.remove();
        fertig(fd);
      });
      dlg.showModal();
    });
  }

  // ---------- Zugang im Modus "Echt" ----------
  let startFehler = '';
  let codeNeu = '';        // nur im Speicher, bis der Tresor angelegt ist
  let mitCode = false;     // Öffnen mit Notfall-Code statt Passwort

  const pwFelder = `
    <label>Neues Finanz-Passwort (mindestens ${window.Tresor.MIN_PASSWORT} Zeichen)<input name="pw1" type="password" minlength="${window.Tresor.MIN_PASSWORT}" autocomplete="off" required></label>
    <label>Finanz-Passwort wiederholen<input name="pw2" type="password" autocomplete="off" required></label>`;
  function neuesPasswort(fd) {
    if (fd.get('pw1').length < window.Tresor.MIN_PASSWORT) throw new Error(`Das Finanz-Passwort braucht mindestens ${window.Tresor.MIN_PASSWORT} Zeichen.`);
    if (fd.get('pw1') !== fd.get('pw2')) throw new Error('Die beiden Passwörter sind verschieden.');
    return fd.get('pw1');
  }
  const codeKasten = (code) => `<div class="code" id="code">${esc(code)}</div>
    <p class="muted small">Ausdrucken oder abschreiben und sicher weglegen, nicht als Foto oder in der Cloud. Er wird nur jetzt angezeigt.</p>
    <button class="btn" type="button" id="print-code">Drucken</button>
    <label>Zur Kontrolle: den ganzen Code vom Papier eintippen<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>`;

  const zugang = {
    start: () => startFehler
      ? `<h1>Keine Verbindung</h1><p>${esc(startFehler)}</p><button class="btn btn-primary" id="retry">Nochmal versuchen</button><button class="btn btn-ghost" id="logout">Abmelden</button>`
      : '<p class="muted">Verbinde…</p>',
    login: () => `<h1>Anmelden</h1><form class="card" id="gate">
      <label>E-Mail<input name="email" type="email" autocomplete="username" required></label>
      <label>Login-Passwort<input name="pw" type="password" autocomplete="current-password" required></label>
      <button class="btn btn-primary">Anmelden</button><button class="btn btn-ghost" type="button" id="to-demo">Demo ansehen</button></form>`,
    'gesperrt-konto': () => `<h1>Noch nicht freigeschaltet</h1><p>${esc(S.email)} steht nicht in der Mitgliederliste. Bitte in Supabase das Skript „mitglieder_eintragen“ ausführen.</p>
      <button class="btn btn-primary" id="retry">Nochmal prüfen</button><button class="btn btn-ghost" id="logout">Abmelden</button>`,
    einrichten: () => (codeNeu
      ? `<h1>Notfall-Code sichern</h1><form class="card" id="gate"><p>Ohne Finanz-Passwort und ohne diesen Code sind die Daten verloren. Niemand kann sie wiederherstellen.</p>${codeKasten(codeNeu)}
        <button class="btn btn-primary">Fertig einrichten</button><button class="btn btn-ghost" type="button" id="back">Zurück</button></form>`
      : `<h1>Finanz-Passwort festlegen</h1><form class="card" id="gate"><p>Einmalig für euch beide. Am besten vier oder mehr zufällige Wörter und nicht eines der Login-Passwörter.</p>${pwFelder}
        <button class="btn btn-primary">Weiter</button><button class="btn btn-ghost" type="button" id="logout">Abmelden</button></form>`),
    passwort: () => (mitCode
      ? `<h1>Mit Notfall-Code öffnen</h1><form class="card" id="gate"><label>Notfall-Code<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>${pwFelder}
        <button class="btn btn-primary">Öffnen und Passwort ändern</button><button class="btn btn-ghost" type="button" id="toggle-code">Zurück</button></form>`
      : `<h1>Tresor öffnen</h1><form class="card" id="gate"><label>Finanz-Passwort<input name="pw" type="password" autocomplete="off" required></label>
        <button class="btn btn-primary">Öffnen</button><button class="btn btn-ghost" type="button" id="toggle-code">Passwort vergessen</button><button class="btn btn-ghost" type="button" id="logout">Abmelden</button></form>`)
  };

  let pwNeu = '';
  function bindZugang() {
    const klick = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', () => fn(el)); };
    klick('retry', start);
    klick('to-demo', () => { S.setMode('demo'); start(); });
    klick('logout', (el) => tun(el, abmelden));
    klick('back', () => { codeNeu = pwNeu = ''; render(); });
    klick('toggle-code', () => { mitCode = !mitCode; render(); });
    klick('print-code', () => window.print());
    const f = document.getElementById('gate');
    if (!f) return;
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      tun(f, async () => {
        if (S.zustand === 'login') return S.anmelden(fd.get('email').trim(), fd.get('pw'));
        if (S.zustand === 'einrichten') {
          if (!codeNeu) { pwNeu = neuesPasswort(fd); codeNeu = window.Tresor.neuerCode(); return; }
          if (!window.Tresor.gleicherCode(fd.get('code'), codeNeu)) throw new Error('Der eingetippte Code stimmt nicht überein.');
          try { await S.einrichten(pwNeu, codeNeu); } finally { if (S.zustand !== 'einrichten') { codeNeu = pwNeu = ''; render(); } }
          return;
        }
        if (mitCode) { await S.neuVerpacken('notfall', fd.get('code'), 'passwort', neuesPasswort(fd)); mitCode = false; } else await S.oeffnen(fd.get('pw'));
        if (S.unlesbar) toast(`${S.unlesbar} Einträge ließen sich nicht entschlüsseln.`);
      });
    });
    const erstes = f.querySelector('input');
    if (erstes) erstes.focus({ preventScroll: true });
  }

  async function abmelden() {
    codeNeu = pwNeu = startFehler = ''; mitCode = false;
    await S.abmelden();
  }

  function bindSicherheit() {
    const klick = (id, fn) => document.getElementById(id).addEventListener('click', (e) => tun(e.target, fn));
    klick('lock', () => S.sperren());
    klick('logout', abmelden);
    klick('reload', async () => { await S.aktualisieren(); toast('Daten aktualisiert.'); });
    klick('change-pw', async () => {
      const fd = await dialog('Finanz-Passwort ändern', `<label>Bisheriges Finanz-Passwort<input name="alt" type="password" autocomplete="off" required></label>${pwFelder}`, 'Ändern');
      if (!fd) return;
      await S.neuVerpacken('passwort', fd.get('alt'), 'passwort', neuesPasswort(fd));
      toast('Finanz-Passwort geändert. Es gilt ab sofort für euch beide.');
    });
    klick('new-code', async () => {
      const code = window.Tresor.neuerCode();
      const antwort = dialog('Neuer Notfall-Code', `${codeKasten(code)}<label>Finanz-Passwort<input name="pw" type="password" autocomplete="off" required></label>`, 'Übernehmen');
      document.getElementById('print-code').addEventListener('click', () => window.print());
      const fd = await antwort;
      if (!fd) return;
      if (!window.Tresor.gleicherCode(fd.get('code'), code)) throw new Error('Der eingetippte Code stimmt nicht überein. Der alte Code gilt weiter.');
      await S.neuVerpacken('passwort', fd.get('pw'), 'notfall', code);
      toast('Neuer Notfall-Code gilt. Den alten bitte vernichten.');
    });
  }

  // Beim Öffnen der App und nach einem Moduswechsel.
  async function start() {
    startFehler = ''; codeNeu = pwNeu = ''; mitCode = false;
    render();
    if (S.isDemo) return;
    try { await S.pruefen(); } catch (err) { if (S.zustand === 'start') startFehler = err.message; else toast(err.message); }
    render();
  }

  document.getElementById('to-login').addEventListener('click', () => { S.setMode('live'); location.hash = '#/dashboard'; start(); });

  // Automatische Sperre
  let zuletzt = Date.now();
  ['pointerdown', 'keydown', 'scroll'].forEach((ev) => window.addEventListener(ev, () => { if (!abgelaufen()) zuletzt = Date.now(); }, { passive: true, capture: true }));
  const abgelaufen = () => Date.now() - zuletzt > SPERRE_MIN * 60000;
  function sperrePruefen() {
    if (!abgelaufen()) return;
    zuletzt = Date.now();
    if (S.isDemo || S.zustand !== 'offen') return;
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    S.sperren();
    render();
  }
  setInterval(sperrePruefen, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sperrePruefen(); });

  // ---------- Router ----------
  function render() {
    const route = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'dashboard';
    const zu = S.zustand !== 'offen' && route !== 'settings';
    if (zu) suche = '';
    $view.innerHTML = zu ? zugang[S.zustand]() : (views[route] || views.dashboard)();
    if (zu) bindZugang(); else bind(route);
    document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
    document.getElementById('demo-banner').hidden = !S.isDemo;
    document.getElementById('mode-badge').textContent = S.isDemo ? 'DEMO' : 'ECHT';
    document.getElementById('mode-badge').className = 'badge ' + (S.isDemo ? 'badge-demo' : 'badge-live');
    const open = S.transactions().filter((t) => !t.category).length;
    const rc = document.getElementById('review-count');
    rc.hidden = !open;
    rc.textContent = open;
  }

  window.addEventListener('hashchange', () => { suche = ''; render(); $view.focus({ preventScroll: true }); window.scrollTo(0, 0); });
  start();

  if (cfg.dashboardUrl) {
    const zurueck = document.getElementById('to-dashboard');
    zurueck.href = cfg.dashboardUrl;
    zurueck.hidden = false;
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
