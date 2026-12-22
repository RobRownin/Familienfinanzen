// Verschlüsselung im Browser (Web Crypto, keine fremden Bibliotheken).
// Ein zufälliger Datenschlüssel (AES-256-GCM) verschlüsselt alle Einträge. Er selbst
// liegt zweimal verpackt in der Datenbank ("Hüllen"): einmal mit dem Finanz-Passwort,
// einmal mit dem Notfall-Code. Passwort und Code verlassen den Browser nie.
window.Tresor = (function () {
  const RUNDEN = 600000; // PBKDF2-HMAC-SHA256, OWASP Password Storage Cheat Sheet
  const MIN_PASSWORT = 12;
  const ALPHABET = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789'; // 32 Zeichen, ohne I, L, O, U
  const enc = new TextEncoder();
  const dec = new TextDecoder();

  const zufall = (n) => crypto.getRandomValues(new Uint8Array(n));
  function b64(bytes) {
    let s = '';
    for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
    return btoa(s);
  }
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  const aes = (iv, zweck) => ({ name: 'AES-GCM', iv, additionalData: enc.encode('familienfinanzen:' + zweck) });

  // Tippfehler-tolerant: Kleinbuchstaben, Leerzeichen und verwechselbare Zeichen.
  const codeNormal = (c) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1').replace(/U/g, 'V');
  const geheimnis = (art, text) => (art === 'notfall' ? codeNormal(text) : text.normalize('NFKC'));

  async function huellenSchluessel(art, text, salz, runden) {
    const basis = await crypto.subtle.importKey('raw', enc.encode(geheimnis(art, text)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: salz, iterations: runden }, basis,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function verpacken(art, text, roh) {
    const salz = zufall(16), iv = zufall(12);
    const k = await huellenSchluessel(art, text, salz, RUNDEN);
    return { v: 1, runden: RUNDEN, salz: b64(salz), iv: b64(iv), daten: b64(await crypto.subtle.encrypt(aes(iv, 'huelle:' + art), k, roh)) };
  }

  async function auspacken(art, text, huelle) {
    const k = await huellenSchluessel(art, text, unb64(huelle.salz), huelle.runden);
    try {
      return new Uint8Array(await crypto.subtle.decrypt(aes(unb64(huelle.iv), 'huelle:' + art), k, unb64(huelle.daten)));
    } catch (e) {
      throw new Error(art === 'notfall' ? 'Der Notfall-Code stimmt nicht.' : 'Das Finanz-Passwort stimmt nicht.');
    }
  }

  const schluessel = (roh) => crypto.subtle.importKey('raw', roh, 'AES-GCM', false, ['encrypt', 'decrypt']);

  return {
    MIN_PASSWORT,

    neuerCode() {
      const z = [...zufall(32)].map((b) => ALPHABET[b & 31]).join(''); // 160 Bit
      return z.match(/.{4}/g).join('-');
    },
    gleicherCode: (a, b) => codeNormal(a) === codeNormal(b),

    // Neuer Tresor: liefert die Hüllen für die Datenbank und den Schlüssel zum Arbeiten.
    // roh ist derselbe Schlüssel als Bytes, nur für Offenhalten.merken().
    async anlegen(passwort, code) {
      const roh = zufall(32);
      const huellen = { passwort: await verpacken('passwort', passwort, roh), notfall: await verpacken('notfall', code, roh) };
      return { huellen, key: await schluessel(roh), roh };
    },

    async oeffnen(huellen, art, text) {
      const roh = await auspacken(art, text, huellen[art]);
      return { key: await schluessel(roh), roh };
    },

    // Neues Passwort oder neuer Code. Die Einträge bleiben dabei unverändert.
    async neuVerpacken(huellen, artAlt, textAlt, artNeu, textNeu) {
      const roh = await auspacken(artAlt, textAlt, huellen[artAlt]);
      return { huellen: { ...huellen, [artNeu]: await verpacken(artNeu, textNeu, roh) }, key: await schluessel(roh), roh };
    },

    // Die id ist mitgesichert: Ein vertauschter Eintrag lässt sich nicht entschlüsseln.
    async verschluesseln(key, id, obj) {
      const iv = zufall(12);
      return { id, iv: b64(iv), daten: b64(await crypto.subtle.encrypt(aes(iv, 'eintrag:' + id), key, enc.encode(JSON.stringify(obj)))) };
    },
    async entschluesseln(key, zeile) {
      return JSON.parse(dec.decode(await crypto.subtle.decrypt(aes(unb64(zeile.iv), 'eintrag:' + zeile.id), key, unb64(zeile.daten))));
    }
  };
})();
