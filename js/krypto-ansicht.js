// Abschnitt „Krypto“ auf der Seite „Depot“ zu krypto.js. h: Helfer aus app.js und depot-ansicht.js
window.KryptoAnsicht = function (h) {
  const { S, esc, money, dateDE, dialog, tun, toast, render, stehenBleiben, money0, kachel, kursText, klapp, neuZeichnen, kurseHolen } = h;
  const Y = window.Krypto;
  const BOERSEN = ['Binance', 'Bitpanda', 'eToro'];
  const KLEIN = 1; // Euro, darunter steht ein Coin zugeklappt
  let laeuft = false, versucht = 0, meldung = '';

  const eintraege = () => [...S.wallets()].sort((a, b) => (a.typ === b.typ ? a.name.localeCompare(b.name, 'de') : a.typ === 'wallet' ? -1 : 1));
  const wallets = () => S.wallets().filter((w) => w.typ === 'wallet');
  // Coins auf Börsen, damit ihre Kurse mit denen der Wertpapiere geholt und eingetragen werden
  const papiere = () => S.wallets().filter((w) => w.typ === 'boerse').flatMap((w) => w.coins.map(Y.papier));
  const summe = (liste) => liste.reduce((s, x) => s + (x.wert || 0), 0);

  function html() {
    const kurse = S.kurse();
    const liste = eintraege().map((e) => ({ e, a: Y.auswerten(e, kurse) }));
    const bekannt = liste.filter(({ a }) => a.wert !== null);
    const schluessel = S.walletDienst();
    const hatWallets = wallets().length > 0;
    return `<div id="krypto">${kachel('dp-krypto', 7, 'Krypto', `
      ${liste.length ? `<p class="muted small">Wallets und Börsen</p>
        <p class="kr-gross">${bekannt.length ? money(summe(bekannt.map(({ a }) => a))) : '–'}</p>
        ${meldung ? `<p class="hint-warn" role="status">${esc(meldung)}</p>` : ''}
        ${hatWallets && !schluessel ? '<p class="hint-warn">Für den Abruf der Wallets fehlt noch der Zugang zu Zerion.</p>' : ''}
        ${hatWallets ? (schluessel ? `<button class="btn btn-breit" type="button" data-dp="krypto-abrufen" ${laeuft ? 'disabled' : ''}>${laeuft ? 'Bestand wird geholt…' : 'Bestand aktualisieren'}</button>` : '<button class="btn btn-primary btn-breit" type="button" data-dp="krypto-dienst">Zugang einrichten</button>') : ''}
        ${schluessel ? '<div class="dp-kursknoepfe"><button class="link link-edit" type="button" data-dp="krypto-dienst">Zugang zu Zerion</button></div>' : ''}
      <ul class="tx-list">${liste.map(zeile).join('')}</ul>` : '<p>Trage öffentliche Adressen deiner Wallets ein (Solana, Ethereum, Polygon), dann zeigt die App den Bestand mit Wert in Euro. Coins auf Börsen trägst du von Hand ein.</p>'}
      <div class="ky-neu"><button class="btn" type="button" data-dp="wallet">Wallet hinzufügen</button><button class="btn" type="button" data-dp="boerse">Börse hinzufügen</button></div>
      ${liste.length ? '<p class="muted small">Zählt in der Übersicht bei „Depots“ mit. Gestaktes, Verliehenes und offene Orders fehlen bei Wallets.</p>' : ''}`, { wert: bekannt.length ? money0(summe(bekannt.map(({ a }) => a))) : '', klasse: 'verlauf kr-karte dp-heute' })}</div>`;
  }

  const stueck = (v) => v.toLocaleString('de-DE', v >= 1 ? { maximumFractionDigits: 4 } : { maximumSignificantDigits: 4 });
  function coin(c) {
    const info = [`${stueck(c.stueck)} ${c.symbol || 'Stück'}`, c.netz && Y.netzName(c.netz), c.kurs !== null && `Kurs ${kursText(c.kurs)}`].filter(Boolean).join(' · ');
    return `<li><span>${esc(c.name)}<br><span class="muted small">${esc(info)}</span></span><span class="tx-amount">${c.wert === null ? '<span class="muted small">kein Kurs</span>' : money(c.wert)}</span></li>`;
  }

  function zeile({ e, a }) {
    const boerse = e.typ === 'boerse';
    const gross = boerse ? a.coins : a.coins.filter((c) => c.wert !== null && c.wert >= KLEIN);
    const klein = a.coins.filter((c) => !gross.includes(c));
    const zeit = !boerse && e.stand ? new Date(e.stand.zeit).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
    const stand = boerse ? (a.datum ? `Kurse vom ${dateDE(a.datum)}` : 'Kurse fehlen') : e.stand ? `Stand ${dateDE(a.datum)}, ${zeit}` : 'noch nicht abgerufen';
    return `<li><details class="dp-papier${boerse ? ' ky-boerse' : ''}" ${klapp(`krypto|${e.id}`)}><summary>
        <span class="tx-main"><span class="tx-merchant">${esc(e.name)}</span><span class="tx-amount">${a.wert === null ? '–' : money(a.wert)}</span></span>
        <span class="tx-sub"><span>${boerse ? '<b class="ky-art">Börse</b>' : esc(Y.kurz(e.adresse))} · ${esc(stand)}</span>${a.ohne ? `<span class="chip chip-warn">${a.ohne} ohne Kurs</span>` : ''}</span>
      </summary>
      <div class="dp-inhalt">
        ${gross.length ? `<ul class="import-list">${gross.map(coin).join('')}</ul>` : `<p class="muted small">${!boerse && !e.stand ? 'Der Bestand ist noch nicht abgerufen.' : klein.length ? `Kein Coin ist mindestens ${KLEIN} € wert.` : 'Dieses Wallet ist leer.'}</p>`}
        ${klein.length ? `<details class="hilfe" ${klapp(`krypto-klein|${e.id}`)}><summary>Unter ${KLEIN} € oder ohne Kurs (${klein.length})</summary><ul class="import-list">${klein.map(coin).join('')}</ul></details>` : ''}
        ${a.ohne ? '<button class="link link-edit" type="button" data-dp="kurse">Kurse von Hand eintragen</button>' : ''}
        <button class="btn btn-breit" type="button" data-dp="${boerse ? 'boerse' : 'wallet'}" data-id="${esc(e.id)}">${boerse ? 'Bestand ändern' : 'Wallet ändern'}</button>
      </div></details></li>`;
  }

  // Eine Zeile in der Übersicht für alles zusammen
  function werte() {
    const liste = S.wallets().map((e) => Y.auswerten(e, S.kurse()));
    if (!liste.length) return [];
    const mit = liste.filter((a) => a.wert !== null);
    return [{ id: 'krypto', name: 'Krypto', wert: mit.length ? summe(mit) : null, datum: mit.map((a) => a.datum).filter(Boolean).sort()[0] || '', ohne: liste.reduce((s, a) => s + a.ohne, 0) }];
  }

  // ---------- Abruf ----------
  const FEHLER = {
    schluessel: 'Zerion hat den Zugangsschlüssel abgelehnt. Prüfe ihn unter „Zugang zu Zerion“.',
    limit: 'Zerion nimmt gerade keine weiteren Abfragen an, das Gratis-Kontingent ist wohl aufgebraucht. Versuche es später noch einmal.',
    spaeter: 'Zerion stellt den Bestand noch zusammen, das ist bei neuen Wallets normal. Versuche es in ein paar Minuten noch einmal.',
    adresse: 'Zerion kennt mindestens eine Adresse nicht. Prüfe die Wallets ohne aktuellen Stand.',
    dienst: 'Zerion antwortet gerade nicht. Versuche es später noch einmal.'
  };
  async function abrufen() {
    const schluessel = S.walletDienst();
    if (!schluessel || laeuft || !wallets().length) return;
    laeuft = true;
    versucht = Date.now();
    meldung = '';
    neuZeichnen();
    try {
      const alle = [...new Set(wallets().map((w) => w.adresse))];
      let fehler = null;
      for (let i = 0; i < alle.length && !['schluessel', 'limit'].includes(fehler); i += 10) {
        const r = await window.Supa.wallets(schluessel, alle.slice(i, i + 10));
        if (S.zustand !== 'offen') return;
        fehler = r.fehler || fehler;
        await S.aktualisieren(); // vielleicht hat ein anderes Gerät inzwischen etwas geändert
        const zeit = new Date().toISOString();
        for (const w of wallets().filter((x) => Object.hasOwn(r.bestaende, x.adresse))) {
          if (S.zustand !== 'offen') return;
          await S.walletAendern(w.id, { stand: { zeit, coins: r.bestaende[w.adresse] } });
        }
      }
      meldung = fehler ? FEHLER[fehler] || FEHLER.dienst : '';
    } catch (e) {
      meldung = `Der Bestand ließ sich nicht holen. ${e.message}`;
    } finally {
      laeuft = false;
      if (S.zustand === 'offen') neuZeichnen();
    }
  }
  // Beim Öffnen, höchstens einmal in der Stunde. Nach einem Fehler früher nur auf Knopfdruck.
  async function vonSelbst() {
    const jetzt = Date.now();
    if (jetzt - versucht < Y.FRISCH || !S.wallets().some((w) => Y.veraltet(w, jetzt))) return;
    await abrufen();
  }

  // ---------- Formulare ----------
  async function speichern(fn, text) {
    const y = window.scrollY;
    await tun(null, async () => { await fn(); toast(text); });
    stehenBleiben(y);
  }
  async function loeschen(e) {
    if (await dialog(`„${e.name}“ entfernen?`, '<p>Das entfernt den Eintrag nur aus dieser App. An deinen Coins ändert sich nichts.</p>', 'Entfernen')) await speichern(() => S.walletLoeschen(e.id), 'Entfernt.');
  }

  async function walletBearbeiten(id) {
    const alt = S.wallets().find((w) => w.id === id);
    const antwort = dialog(alt ? 'Wallet ändern' : 'Wallet hinzufügen', `
      <label>Name<input name="name" autocomplete="off" maxlength="40" value="${alt ? esc(alt.name) : ''}" placeholder="z. B. Phantom" required></label>
      <label>Öffentliche Adresse<input name="adresse" autocomplete="off" autocapitalize="off" spellcheck="false" value="${alt ? esc(alt.adresse) : ''}" placeholder="0x… oder Solana-Adresse" required></label>
      <p class="muted small">Nur die Adresse, die du auch zum Empfangen weitergibst. Seed-Phrase und private Schlüssel gehören nie hierher.</p>
      <p class="muted small">Eine 0x-Adresse gilt für Ethereum und Polygon zugleich. Sie liegt verschlüsselt bei euren Daten. Beim Abruf geht sie über eure Supabase an Zerion, dort lassen sich alle deine Adressen deinem Konto zuordnen.</p>
      <p class="neg small" id="ky-fehler" role="alert"></p>`, 'Speichern', [alt && ['weg', 'Wallet entfernen', 'btn-danger']]);
    const form = document.querySelector('dialog form');
    form.addEventListener('submit', (e) => {
      const adresse = form.elements.adresse.value.trim();
      const doppelt = wallets().find((w) => w !== alt && Y.gleich(w.adresse, adresse));
      const fehler = Y.pruefen(adresse) || (doppelt ? `Diese Adresse gibt es schon: „${doppelt.name}“.` : '');
      form.querySelector('#ky-fehler').textContent = fehler;
      if (fehler) { e.preventDefault(); form.elements.adresse.focus(); }
    });
    const fd = await antwort;
    if (!fd) return;
    if (fd === 'weg') { await loeschen(alt); return; }
    const [name, adresse] = [fd.get('name').trim(), fd.get('adresse').trim()];
    const neu = !alt || alt.adresse !== adresse;
    await speichern(() => (alt ? S.walletAendern(alt.id, { name, adresse, ...(neu ? { stand: null } : {}) }) : S.walletAnlegen({ typ: 'wallet', name, adresse, stand: null })), 'Wallet gespeichert.');
    if (!neu) return;
    if (S.walletDienst()) abrufen(); else dienstEinrichten();
  }

  async function boerseBearbeiten(id) {
    const alt = S.wallets().find((w) => w.id === id);
    const zahl = (t) => window.Verbrauch.zahl(t);
    const zeigen = (v) => v.toLocaleString('de-DE', { maximumFractionDigits: 12, useGrouping: false });
    const reihe = (c) => `<div class="ky-reihe"><input name="coin" list="ky-coins" autocomplete="off" aria-label="Coin" placeholder="Coin" value="${c ? esc(c.name) : ''}"><input name="stueck" inputmode="decimal" autocomplete="off" aria-label="Stückzahl" placeholder="Stückzahl" value="${c ? zeigen(c.stueck) : ''}"></div>`;
    const antwort = dialog(alt ? 'Börse ändern' : 'Börse hinzufügen', `
      <label>Börse<input name="name" list="ky-boersen" autocomplete="off" maxlength="40" value="${alt ? esc(alt.name) : ''}" placeholder="z. B. Bitpanda" required></label>
      <datalist id="ky-boersen">${BOERSEN.map((b) => `<option value="${b}">`).join('')}</datalist>
      <datalist id="ky-coins">${window.Kurse.MUENZEN.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
      <p class="small ky-kopf"><b>Coins und Stückzahl</b></p>
      <div id="ky-reihen">${(alt ? alt.coins : []).map(reihe).join('')}${reihe()}</div>
      <button class="link link-edit" type="button" id="ky-mehr">Weiterer Coin</button>
      <p class="muted small">Zum Entfernen eine Zeile leeren. Für Coins aus der Vorschlagsliste holt die App den Kurs über EODHD, wenn der Abruf eingerichtet ist. Für andere trägst du ihn von Hand ein.</p>
      <p class="neg small" id="ky-fehler" role="alert"></p>`, 'Speichern', [alt && ['weg', 'Börse entfernen', 'btn-danger']]);
    const form = document.querySelector('dialog form');
    const reihen = form.querySelector('#ky-reihen');
    form.querySelector('#ky-mehr').addEventListener('click', () => { reihen.insertAdjacentHTML('beforeend', reihe()); reihen.lastElementChild.querySelector('input').focus(); });
    const lesen = () => [...reihen.children].map((r) => [...r.querySelectorAll('input')].map((i) => i.value.trim())).filter(([c, n]) => c || n);
    form.addEventListener('submit', (e) => {
      const falsch = lesen().find(([c, n]) => !c || !(zahl(n) > 0));
      const namen = lesen().map(([c]) => window.Kurse.muenzName(c));
      const doppelt = namen.find((n, i) => namen.indexOf(n) !== i);
      const fehler = falsch ? (falsch[0] ? `Bei „${falsch[0]}“ fehlt eine gültige Stückzahl, z. B. 0,25.` : 'Bei einer Stückzahl fehlt der Coin.') : doppelt ? `„${doppelt}“ steht zweimal da.` : lesen().length ? '' : 'Bitte mindestens einen Coin eintragen.';
      form.querySelector('#ky-fehler').textContent = fehler;
      if (fehler) e.preventDefault();
    });
    const eingaben = antwort.then((fd) => [fd, fd && fd !== 'weg' ? [fd.getAll('coin'), fd.getAll('stueck')] : null]);
    const [fd, felder] = await eingaben;
    if (!fd) return;
    if (fd === 'weg') { await loeschen(alt); return; }
    const coins = felder[0].map((c, i) => ({ name: window.Kurse.muenzName(c), stueck: zahl(felder[1][i].trim()) })).filter((c) => c.name);
    const name = fd.get('name').trim();
    await speichern(() => (alt ? S.walletAendern(alt.id, { name, coins }) : S.walletAnlegen({ typ: 'boerse', name, coins })), 'Börse gespeichert.');
    const kurse = S.kurse();
    if (S.kursDienst() && coins.some((c) => window.Kurse.abrufbar(Y.papier(c)) && !kurse[c.name])) kurseHolen();
  }

  async function dienstEinrichten() {
    const alt = S.walletDienst();
    const fd = await dialog('Wallets automatisch abrufen', `<ol class="small">
        <li>Auf zerion.io/api ein kostenloses Konto anlegen („Developer“, 0 $).</li>
        <li>Dort im Dashboard den API-Key kopieren.</li>
        <li>Hier einfügen und speichern.</li></ol>
      <label>Zugangsschlüssel (API-Key)<input name="schluessel" type="password" autocomplete="off" value="${esc(alt)}" pattern="[A-Za-z0-9_.\\-]{5,200}" title="Nur Buchstaben, Ziffern, Punkt, Binde- und Unterstrich" required></label>
      <p class="muted small">Die App fragt beim Öffnen höchstens einmal in der Stunde nach. Der Abruf läuft über eure Supabase, dort wird davon nichts gespeichert. Der Schlüssel liegt verschlüsselt bei euren Daten.</p>`, 'Speichern', [alt && ['weg', 'Abruf beenden', 'btn-danger']]);
    if (!fd) return;
    await speichern(async () => { await S.kurseSpeichern({}, { zerion: fd === 'weg' ? '' : fd.get('schluessel').trim() }); meldung = ''; }, fd === 'weg' ? 'Wallets werden nicht mehr abgerufen.' : 'Zugang gespeichert.');
    if (fd !== 'weg') abrufen();
  }

  function klick(was, id) {
    if (was === 'wallet') walletBearbeiten(id);
    if (was === 'boerse') boerseBearbeiten(id);
    if (was === 'krypto-dienst') dienstEinrichten();
    if (was === 'krypto-abrufen') abrufen();
  }

  return { html, papiere, werte, vonSelbst, klick, vergessen: () => { versucht = 0; meldung = ''; } };
};
