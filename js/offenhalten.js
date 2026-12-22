// Hält den Tresor beim Neuladen offen, solange die automatische Sperre nicht fällig ist.
// Das Finanz-Passwort wird dabei nie gespeichert. Der Datenschlüssel liegt nur verschlüsselt
// im Speicher dieses Tabs (sessionStorage, endet mit dem Tab). Der Schlüssel dazu liegt
// nicht auslesbar in der IndexedDB. Sperren und Abmelden löschen beides.
// Geht das im Browser nicht (z. B. privates Fenster), fragt die App wie früher nach dem Passwort.
window.Offenhalten = (function () {
  const MINUTEN = 15;
  const NAME = 'ff.offen.v1';
  const TAG = 86400000;
  const AES = { name: 'AES-GCM', length: 256 };

  const lesen = () => { try { return JSON.parse(sessionStorage.getItem(NAME)); } catch (e) { return null; } };
  const schreiben = (o) => sessionStorage.setItem(NAME, JSON.stringify(o));
  const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  // Führt fn mit dem Speicher aus und liefert das Ergebnis der Anfrage.
  function speicher(modus, fn) {
    return new Promise((ok, fehler) => {
      const auf = indexedDB.open('ff-offen', 1);
      auf.onupgradeneeded = () => auf.result.createObjectStore('schluessel', { keyPath: 'id' });
      auf.onerror = () => fehler(auf.error);
      auf.onsuccess = () => {
        const db = auf.result;
        const tx = db.transaction('schluessel', modus);
        const anfrage = fn(tx.objectStore('schluessel'));
        tx.oncomplete = () => { db.close(); ok(anfrage && anfrage.result); };
        tx.onabort = () => { db.close(); fehler(tx.error); };
      };
    });
  }

  // Schlüssel längst geschlossener Tabs entfernen. Ohne den Tab sind sie nutzlos.
  const aufraeumen = (s) => {
    s.openCursor().onsuccess = (e) => {
      const c = e.target.result;
      if (!c) return;
      if (Date.now() - c.value.erstellt > TAG) c.delete();
      c.continue();
    };
  };

  async function vergessen() {
    const o = lesen();
    try {
      sessionStorage.removeItem(NAME);
      if (o) await speicher('readwrite', (s) => s.delete(o.id));
    } catch (e) { /* kein Speicher, nichts zu löschen */ }
  }

  return {
    MINUTEN,
    vergessen,

    // roh: Datenschlüssel. version: Stand des Tresors, ändert sich mit dem Finanz-Passwort.
    async merken(roh, version) {
      await vergessen();
      try {
        const id = crypto.randomUUID();
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const huelle = await crypto.subtle.generateKey(AES, false, ['encrypt', 'unwrapKey']);
        const daten = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, huelle, roh);
        await speicher('readwrite', (s) => { aufraeumen(s); s.put({ id, huelle, erstellt: Date.now() }); });
        schreiben({ id, version, iv: b64(iv), daten: b64(daten), zuletzt: Date.now() });
      } catch (e) { /* dann fragt die App nach dem Neuladen wieder */ }
    },

    // Eingabe festhalten, höchstens alle 5 Sekunden.
    aktiv() {
      const o = lesen();
      if (!o || Math.abs(Date.now() - o.zuletzt) < 5000) return;
      try { schreiben({ ...o, zuletzt: Date.now() }); } catch (e) { /* Speicher voll oder gesperrt */ }
    },

    // Liefert den Datenschlüssel oder null, wenn das Passwort nötig ist.
    async holen(version) {
      const o = lesen();
      if (!o) return null;
      try {
        const alter = Date.now() - o.zuletzt;
        if (o.version === version && alter >= 0 && alter <= MINUTEN * 60000) {
          const { huelle } = await speicher('readonly', (s) => s.get(o.id));
          return await crypto.subtle.unwrapKey('raw', unb64(o.daten), huelle, { name: 'AES-GCM', iv: unb64(o.iv) }, 'AES-GCM', false, ['encrypt', 'decrypt']);
        }
      } catch (e) { /* unvollständig, also Passwort */ }
      await vergessen();
      return null;
    }
  };
})();
