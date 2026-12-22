// Schmale Anbindung an Supabase (Login und Tabellen) per fetch, ohne fremde Bibliothek.
// Sieht und verschickt nur verschlüsselte Einträge.
window.Supa = (function () {
  const SESSION_KEY = 'ff.session.v1'; // nur Login-Token, nie das Finanz-Passwort
  let url = '', key = '';
  let token = null, ablauf = 0, laufend = null;

  const gespeichert = () => JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');

  class Fehler extends Error {
    constructor(msg, code) { super(msg); this.code = code; }
  }

  // Aus der eingefügten Adresse nur https://xxxx.supabase.co übernehmen.
  function pruefeUrl(text) {
    let u;
    try { u = new URL(text.trim()); } catch (e) { throw new Fehler('Die Projekt-URL ist ungültig.'); }
    if (u.protocol !== 'https:' || !/^[a-z0-9]+\.supabase\.co$/.test(u.hostname)) {
      throw new Fehler('Die Projekt-URL muss so aussehen: https://xxxx.supabase.co');
    }
    return u.origin;
  }

  // Geheime Schlüssel umgehen den Zugriffsschutz und gehören nie in den Browser.
  function pruefeKey(text) {
    const k = text.trim();
    let rolle = '';
    try { rolle = JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch (e) { /* kein JWT */ }
    if (k.startsWith('sb_secret_') || rolle === 'service_role') {
      throw new Fehler('Das ist der geheime Schlüssel. Bitte den Publishable-Key (sb_publishable_…) verwenden.');
    }
    if (!k.startsWith('sb_publishable_') && rolle !== 'anon') throw new Fehler('Das ist kein Publishable- oder Anon-Key.');
    return k;
  }

  async function senden(pfad, opt) {
    let res;
    try {
      res = await fetch(url + pfad, { cache: 'no-store', ...opt, headers: { apikey: key, 'Content-Type': 'application/json', ...opt.headers } });
    } catch (e) {
      throw new Fehler('Keine Verbindung zu Supabase. Falls das Internet geht: Vielleicht ist das Projekt pausiert.', 'offline');
    }
    const text = await res.text();
    let body = null;
    try { body = text ? JSON.parse(text) : null; } catch (e) { /* keine JSON-Antwort */ }
    if (!res.ok) throw Object.assign(uebersetzt(res.status, body || {}), { status: res.status });
    return body;
  }

  function uebersetzt(status, b) {
    const code = b.code || b.error_code || '';
    const auth = b.error_code || b.error || '';
    if (auth === 'invalid_credentials' || auth === 'invalid_grant') return new Fehler('E-Mail oder Login-Passwort stimmt nicht.', 'login');
    if (auth === 'email_not_confirmed') return new Fehler('Das Konto ist noch nicht bestätigt. In Supabase beim Anlegen „Auto Confirm User“ wählen.', 'login');
    if (code === 'PGRST205' || code === '42P01') return new Fehler('Die Tabellen fehlen noch. Bitte zuerst das SQL-Skript 001 ausführen.', 'tabellen');
    if (code === '42501') return new Fehler('Kein Zugriff. Ist das Konto als Mitglied eingetragen?', 'zugriff');
    if (code === '23505') return new Fehler('Diesen Eintrag gibt es schon.', 'doppelt');
    if (status === 429) return new Fehler('Zu viele Versuche. Bitte kurz warten.', 'limit');
    if (status === 401) return new Fehler('Anmeldung oder Key ungültig. Bitte neu anmelden.', 'login');
    if (status === 540) return new Fehler('Das Supabase-Projekt ist pausiert. Bitte im Supabase-Dashboard wieder starten.', 'offline');
    return new Fehler(`Supabase meldet Fehler ${status}${code ? ' (' + code + ')' : ''}.`, code);
  }

  function merken(s) {
    token = s.access_token;
    ablauf = Date.now() + (s.expires_in - 60) * 1000;
    localStorage.setItem(SESSION_KEY, JSON.stringify({ refresh: s.refresh_token, email: s.user ? s.user.email : '' }));
  }
  function vergessen() {
    token = null; ablauf = 0;
    localStorage.removeItem(SESSION_KEY);
  }

  async function erneuern() {
    const s = gespeichert();
    if (!s) throw new Fehler('Bitte anmelden.', 'login');
    try {
      merken(await senden('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: JSON.stringify({ refresh_token: s.refresh }) }));
    } catch (e) {
      if (!(e.status >= 400 && e.status < 500) || e.status === 429) throw e; // nur bei echter Ablehnung abmelden
      vergessen();
      throw new Fehler('Die Anmeldung ist abgelaufen. Bitte neu anmelden.', 'login');
    }
  }

  async function rest(pfad, opt = {}) {
    if (!token || Date.now() > ablauf) await (laufend = laufend || erneuern().finally(() => { laufend = null; }));
    return senden('/rest/v1/' + pfad, { ...opt, headers: { Authorization: 'Bearer ' + token, ...opt.headers } });
  }
  const zurueck = { Prefer: 'return=representation' };

  return {
    pruefeUrl, pruefeKey,
    verbinden(u, k) { url = u; key = k; },
    get angemeldet() { return !!gespeichert(); },
    get email() { return (gespeichert() || {}).email || ''; },

    async anmelden(email, passwort) {
      merken(await senden('/auth/v1/token?grant_type=password', { method: 'POST', body: JSON.stringify({ email, password: passwort }) }));
    },
    async abmelden() {
      const t = token;
      vergessen();
      if (t) await senden('/auth/v1/logout?scope=local', { method: 'POST', headers: { Authorization: 'Bearer ' + t } }).catch(() => {});
    },
    vergessen,

    mitglieder: () => rest('mitglieder?select=user_id,name'),
    tresor: async () => (await rest('tresor?select=huellen,version'))[0] || null,
    tresorAnlegen: async (huellen) => (await rest('tresor?select=huellen,version', { method: 'POST', headers: zurueck, body: JSON.stringify({ id: 1, huellen }) }))[0],
    async tresorAendern(huellen, version) {
      const r = await rest(`tresor?id=eq.1&version=eq.${version}&select=huellen,version`, { method: 'PATCH', headers: zurueck, body: JSON.stringify({ huellen }) });
      if (!r.length) throw new Fehler('Das Passwort wurde gerade auf einem anderen Gerät geändert. Bitte neu öffnen.', 'konflikt');
      return r[0];
    },

    // Lädt in Blöcken, weil Supabase pro Anfrage höchstens 1.000 Zeilen liefert.
    async alleEintraege() {
      const alle = [];
      let letzte = '';
      for (;;) {
        const r = await rest(`eintraege?select=id,iv,daten,version&order=id&limit=1000${letzte ? '&id=gt.' + letzte : ''}`);
        if (!r.length) return alle;
        alle.push(...r);
        letzte = r[r.length - 1].id;
      }
    },
    async einfuegen(zeilen) {
      for (let i = 0; i < zeilen.length; i += 500) {
        await rest('eintraege', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(zeilen.slice(i, i + 500)) });
      }
    },
    async aendern(zeile, version) {
      const r = await rest(`eintraege?id=eq.${zeile.id}&version=eq.${version}&select=version`, { method: 'PATCH', headers: zurueck, body: JSON.stringify({ iv: zeile.iv, daten: zeile.daten }) });
      if (!r.length) throw new Fehler('Der Eintrag wurde gerade auf einem anderen Gerät geändert. Bitte aktualisieren.', 'konflikt');
      return r[0].version;
    },
    async loeschen(ids) {
      for (let i = 0; i < ids.length; i += 100) {
        await rest(`eintraege?id=in.(${ids.slice(i, i + 100).join(',')})`, { method: 'DELETE' });
      }
    }
  };
})();
