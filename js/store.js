// Data layer. For now only demo mode is implemented.
// Live mode (Supabase + client-side encryption) will plug in here later,
// so the views never talk to Supabase directly.
window.Store = (function () {
  const DEMO_KEY = 'ff.demo.v2'; // v2: deutsche Kategorien
  const SETTINGS_KEY = 'ff.settings.v1';

  const settings = Object.assign(
    { mode: 'demo', supabaseUrl: '', supabaseAnonKey: '' },
    JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')
  );

  let data = null;

  function freshDemo() {
    return JSON.parse(JSON.stringify(window.DEMO_DATA));
  }

  function load() {
    if (settings.mode === 'demo') {
      const saved = localStorage.getItem(DEMO_KEY);
      data = saved ? JSON.parse(saved) : freshDemo();
    } else {
      // Live mode not implemented yet: start empty, nothing is sent anywhere.
      data = { accounts: [], categories: [], rules: [], transactions: [] };
    }
  }

  function save() {
    if (settings.mode === 'demo') localStorage.setItem(DEMO_KEY, JSON.stringify(data));
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }

  load();

  return {
    settings,
    get isDemo() { return settings.mode === 'demo'; },
    get isConfigured() {
      return /^https:\/\/.+/.test(settings.supabaseUrl) && settings.supabaseAnonKey.length > 20;
    },

    accounts: () => data.accounts,
    categories: () => data.categories,
    rules: () => data.rules,
    account: (id) => data.accounts.find((a) => a.id === id),

    // Transactions with rules applied.
    transactions() {
      return data.transactions.map((t) => window.Rules.apply(t, data.rules));
    },

    addRule(rule) {
      rule.id = 'r' + Date.now();
      data.rules.unshift(rule);
      save();
      return rule;
    },

    deleteRule(id) {
      data.rules = data.rules.filter((r) => r.id !== id);
      save();
    },

    addTransaction(tx) {
      tx.id = 'tx' + Date.now();
      data.transactions.unshift(tx);
      data.transactions.sort((a, b) => (a.date < b.date ? 1 : -1));
      save();
    },

    setSettings(patch) {
      Object.assign(settings, patch);
      saveSettings();
      load();
    },

    resetDemo() {
      localStorage.removeItem(DEMO_KEY);
      load();
    },

    exportBackup() {
      return JSON.stringify({ app: 'family-finances', format: 1, exportedAt: new Date().toISOString(), mode: settings.mode, data }, null, 2);
    },

    importBackup(json) {
      const b = JSON.parse(json);
      if (b.app !== 'family-finances' || !b.data || !Array.isArray(b.data.transactions)) {
        throw new Error('Das ist keine Backup-Datei der Familienfinanzen-App.');
      }
      data = b.data;
      save();
    }
  };
})();
