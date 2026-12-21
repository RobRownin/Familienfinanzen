(function () {
  const cfg = window.APP_CONFIG;
  const S = window.Store;
  const $view = document.getElementById('view');

  const fmt = new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cfg.currency });
  const money = (v) => fmt.format(v);
  const fmt0 = new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cfg.currency, maximumFractionDigits: 0 });
  const money0 = (v) => fmt0.format(v);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const monthKey = (d) => d.slice(0, 7);
  const monthLabel = (k) => new Date(k + '-01T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  const sum = (arr) => arr.reduce((a, t) => a + t.amount, 0);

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
    return `<li class="tx">
      <div class="tx-main">
        <span class="tx-merchant">${esc(t.merchant || t.raw)}</span>
        <span class="tx-amount ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</span>
      </div>
      <div class="tx-sub">
        <span>${esc(t.date)} · ${esc(acc ? acc.name : '')}</span>
        <span class="chip ${t.category ? '' : 'chip-warn'}">${esc(t.category || 'Uncategorised')}</span>
      </div>
      ${t.merchant ? `<div class="tx-raw">${esc(t.raw)}</div>` : ''}
    </li>`;
  }

  // ---------- Views ----------
  const views = {
    dashboard() {
      const txs = S.transactions();
      const months = [...new Set(txs.map((t) => monthKey(t.date)))].sort().reverse();
      const cur = months[0];
      if (!cur) return emptyState();
      const curTx = txs.filter((t) => monthKey(t.date) === cur);
      const income = sum(curTx.filter((t) => t.amount > 0));
      const spend = sum(curTx.filter((t) => t.amount < 0));
      const byCat = [...groupBy(curTx.filter((t) => t.amount < 0), (t) => t.category || 'Uncategorised')]
        .map(([k, v]) => [k, sum(v)]).sort((a, b) => a[1] - b[1]);
      const open = txs.filter((t) => !t.category).length;
      return `
        <h1>${esc(monthLabel(cur))}</h1>
        <div class="kpis">
          <div class="kpi"><div class="kpi-label">Income</div><div class="kpi-value pos">${money0(income)}</div></div>
          <div class="kpi"><div class="kpi-label">Spending</div><div class="kpi-value neg">${money0(spend)}</div></div>
          <div class="kpi"><div class="kpi-label">Balance</div><div class="kpi-value">${money0(income + spend)}</div></div>
        </div>
        ${open ? `<a class="notice" href="#/review">${open} transaction(s) need review &rsaquo;</a>` : ''}
        <h2>Spending by category</h2>
        <table class="table">
          <tbody>${byCat.map(([k, v]) => `<tr><td>${esc(k)}</td><td class="num">${money(v)}</td></tr>`).join('')}</tbody>
        </table>
        <h2>Latest</h2>
        <ul class="tx-list">${txs.slice(0, 5).map(txRow).join('')}</ul>`;
    },

    transactions() {
      const txs = S.transactions();
      return `
        <h1>Transactions</h1>
        <div class="toolbar">
          <input id="q" type="search" placeholder="Search merchant, text, category" autocomplete="off">
          <button class="btn" id="add-cash">+ Cash</button>
        </div>
        <ul class="tx-list" id="tx-list">${txs.map(txRow).join('')}</ul>
        <p class="muted small">CSV import comes in the next step, once the bank formats are known.</p>`;
    },

    review() {
      const all = S.transactions().filter((t) => !t.category);
      // One entry per distinct raw text, with count and total.
      const open = [...groupBy(all, (t) => t.raw)].map(([raw, v]) => ({ raw, amount: sum(v), count: v.length, date: v[0].date }));
      if (!open.length) return `<h1>Review</h1><p class="ok">All transactions are categorised.</p>`;
      const cats = S.categories();
      return `
        <h1>Review</h1>
        <p class="muted">Unknown transactions. Create a rule once and all matching transactions are updated.</p>
        <ul class="tx-list">${open.map((t) => `
          <li class="tx review-item">
            <div class="tx-main"><span class="tx-merchant">${esc(t.raw)}</span><span class="tx-amount neg">${money(t.amount)}</span></div>
            <div class="tx-sub"><span>${t.count}× · latest ${esc(t.date)}</span></div>
            <form class="rule-form" data-raw="${esc(t.raw)}">
              <label>Text contains<input name="pattern" value="${esc(window.Rules.suggestPattern(t.raw))}" required></label>
              <label>Merchant<input name="merchant" value="${esc(titleCase(window.Rules.suggestPattern(t.raw)))}" required></label>
              <label>Category<select name="category" required><option value="">Choose…</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
              <button class="btn btn-primary">Create rule</button>
            </form>
          </li>`).join('')}
        </ul>`;
    },

    reports() {
      const txs = S.transactions().filter((t) => t.amount < 0);
      const months = [...new Set(txs.map((t) => monthKey(t.date)))].sort();
      const dim = location.hash.includes('by=merchant') ? 'merchant' : 'category';
      const keyOf = (t) => (dim === 'merchant' ? t.merchant || t.raw : t.category || 'Uncategorised');
      const rows = [...groupBy(txs, keyOf)].map(([k, v]) => {
        const perMonth = months.map((m) => sum(v.filter((t) => monthKey(t.date) === m)));
        return { k, perMonth, total: sum(v) };
      }).sort((a, b) => a.total - b.total);
      return `
        <h1>Reports</h1>
        <div class="seg">
          <a href="#/reports?by=category" class="${dim === 'category' ? 'active' : ''}">By category</a>
          <a href="#/reports?by=merchant" class="${dim === 'merchant' ? 'active' : ''}">By merchant</a>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>${dim === 'merchant' ? 'Merchant' : 'Category'}</th>${months.map((m) => `<th class="num">${esc(monthLabel(m))}</th>`).join('')}<th class="num">Total</th></tr></thead>
            <tbody>${rows.map((r) => `<tr><td>${esc(r.k)}</td>${r.perMonth.map((v) => `<td class="num">${v ? money(v) : '–'}</td>`).join('')}<td class="num strong">${money(r.total)}</td></tr>`).join('')}</tbody>
          </table>
        </div>
        <button class="btn" id="export-csv">Export CSV</button>
        <p class="muted small">Charts and yearly view follow.</p>`;
    },

    settings() {
      const st = S.settings;
      return `
        <h1>Settings</h1>
        <section class="card">
          <h2>Mode</h2>
          <label class="radio"><input type="radio" name="mode" value="demo" ${st.mode === 'demo' ? 'checked' : ''}> Demo (fictional data, this browser only)</label>
          <label class="radio"><input type="radio" name="mode" value="live" ${st.mode === 'live' ? 'checked' : ''}> Live (Supabase, coming soon)</label>
        </section>
        <section class="card">
          <h2>Supabase connection</h2>
          <p class="muted small">Stored only on this device. Never put keys in the code or in chats.</p>
          <label>Project URL<input id="sb-url" type="url" placeholder="https://xxxx.supabase.co" value="${esc(st.supabaseUrl)}" autocomplete="off"></label>
          <label>Anon / publishable key<input id="sb-key" type="password" placeholder="paste key here" value="${esc(st.supabaseAnonKey)}" autocomplete="off"></label>
          <button class="btn btn-primary" id="save-sb">Save</button>
          <span class="muted small">${S.isConfigured ? 'Connection data saved.' : 'Not configured.'}</span>
        </section>
        <section class="card">
          <h2>Backup</h2>
          <button class="btn" id="backup-export">Export JSON</button>
          <label class="btn">Import JSON<input id="backup-import" type="file" accept="application/json,.json" hidden></label>
          ${S.isDemo ? '<button class="btn btn-ghost" id="reset-demo">Reset demo data</button>' : ''}
        </section>
        <section class="card">
          <h2>Rules (${S.rules().length})</h2>
          <ul class="rule-list">${S.rules().map((r) => `<li><span><b>${esc(r.pattern)}</b> → ${esc(r.merchant)} · ${esc(r.category)}</span><button class="link" data-del-rule="${esc(r.id)}">Delete</button></li>`).join('')}</ul>
        </section>
        <p class="muted small">Version ${esc(cfg.version)}</p>`;
    }
  };

  function emptyState() {
    return `<h1>Welcome</h1><p class="muted">No data yet. Switch to Demo mode in Settings to try the app.</p>`;
  }

  function titleCase(s) {
    return s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- Events ----------
  function bind(route) {
    if (route === 'transactions') {
      const q = document.getElementById('q');
      q.addEventListener('input', () => {
        const s = q.value.toLowerCase();
        const list = S.transactions().filter((t) => !s || [t.raw, t.merchant, t.category].some((x) => (x || '').toLowerCase().includes(s)));
        document.getElementById('tx-list').innerHTML = list.map(txRow).join('');
      });
      document.getElementById('add-cash').addEventListener('click', addCash);
    }
    if (route === 'review') {
      document.querySelectorAll('.rule-form').forEach((f) => f.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        S.addRule({ pattern: fd.get('pattern').trim(), merchant: fd.get('merchant').trim(), category: fd.get('category') });
        render();
      }));
    }
    if (route === 'reports') {
      document.getElementById('export-csv').addEventListener('click', () => {
        const rows = [['date', 'account', 'merchant', 'category', 'amount', 'raw']].concat(
          S.transactions().map((t) => [t.date, (S.account(t.accountId) || {}).name || '', t.merchant || '', t.category || '', t.amount.toFixed(2), t.raw]));
        const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
        download(`transactions-${S.isDemo ? 'demo-' : ''}${new Date().toISOString().slice(0, 10)}.csv`, '\ufeff' + csv, 'text/csv');
      });
    }
    if (route === 'settings') {
      document.querySelectorAll('input[name=mode]').forEach((r) => r.addEventListener('change', () => { S.setSettings({ mode: r.value }); render(); }));
      document.getElementById('save-sb').addEventListener('click', () => {
        S.setSettings({ supabaseUrl: document.getElementById('sb-url').value.trim(), supabaseAnonKey: document.getElementById('sb-key').value.trim() });
        render();
      });
      document.getElementById('backup-export').addEventListener('click', () =>
        download(`family-finances-backup-${S.isDemo ? 'demo-' : ''}${new Date().toISOString().slice(0, 10)}.json`, S.exportBackup(), 'application/json'));
      document.getElementById('backup-import').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try { S.importBackup(await file.text()); toast('Backup imported.'); render(); } catch (err) { toast(err.message); }
      });
      const reset = document.getElementById('reset-demo');
      if (reset) reset.addEventListener('click', () => { S.resetDemo(); toast('Demo data reset.'); render(); });
      document.querySelectorAll('[data-del-rule]').forEach((b) => b.addEventListener('click', () => { S.deleteRule(b.dataset.delRule); render(); }));
    }
  }

  function addCash() {
    const dlg = document.createElement('dialog');
    dlg.className = 'dialog';
    const today = new Date().toISOString().slice(0, 10);
    dlg.innerHTML = `<form method="dialog" class="stack">
      <h2>Add cash expense</h2>
      <label>Date<input name="date" type="date" value="${today}" required></label>
      <label>Description<input name="raw" required placeholder="e.g. Bakery"></label>
      <label>Amount (EUR)<input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" required></label>
      <label>Category<select name="category"><option value="">(use rules)</option>${S.categories().map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>
      <div class="row"><button class="btn" value="cancel" formnovalidate>Cancel</button><button class="btn btn-primary" value="ok">Save</button></div>
    </form>`;
    document.body.appendChild(dlg);
    dlg.addEventListener('close', () => {
      if (dlg.returnValue === 'ok') {
        const fd = new FormData(dlg.querySelector('form'));
        S.addTransaction({ date: fd.get('date'), accountId: 'acc-demo-cash', raw: fd.get('raw'), amount: -Math.abs(parseFloat(fd.get('amount'))), category: fd.get('category') || null });
        render();
      }
      dlg.remove();
    });
    dlg.showModal();
  }

  function toast(msg) {
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2500);
  }

  // ---------- Router ----------
  function render() {
    const route = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'dashboard';
    const view = views[route] || views.dashboard;
    $view.innerHTML = view();
    bind(route);
    document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
    document.getElementById('demo-banner').hidden = !S.isDemo;
    document.getElementById('mode-badge').textContent = S.isDemo ? 'DEMO' : 'LIVE';
    document.getElementById('mode-badge').className = 'badge ' + (S.isDemo ? 'badge-demo' : 'badge-live');
    const open = S.transactions().filter((t) => !t.category).length;
    const rc = document.getElementById('review-count');
    rc.hidden = !open;
    rc.textContent = open;
  }

  window.addEventListener('hashchange', () => { render(); $view.focus({ preventScroll: true }); window.scrollTo(0, 0); });
  render();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
