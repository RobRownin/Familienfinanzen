// Seite „Depot“ und das Import-Fenster für Trade Republic und Scalable Capital zu depot.js, trade-republic.js und scalable.js.
// h: Helfer aus app.js (esc, money, dialog, tun, …)
window.DepotAnsicht = function (h) {
  const { S, esc, money, money0, dateDE, dialog, tun, toast, render, stehenBleiben, editRule, editTx, kachel } = h;
  const T = window.TradeRepublic;
  const C = window.Scalable;
  const BANKEN = [
    { name: 'Trade Republic', modul: T, erkennt: T.istTradeRepublic },
    { name: 'Scalable Capital', modul: C, erkennt: C.istScalable }
  ];
  const D = window.Depot;
  const KLASSEN = { STOCK: 'Aktie', FUND: 'ETF / Fonds', CRYPTO: 'Krypto', BOND: 'Anleihe', DERIVATIVE: 'Derivat / ETC', PRIVATE_FUND: 'Private Market' };
  const Z = window.Zeitraum;
  const K = window.Kurse;
  const freibetrag = window.FreibetragAnsicht(h);
  // Jedes Depot behält seine Farbe (--dp-1 …), auch wenn andere dazukommen oder ausgeblendet sind.
  const FARBEN = ['Trade Republic', 'Scalable Capital', 'Union Investment'];
  let gewaehlt = ''; // id des Depots, leer = alle
  let monat = null; // am Regler gewählte Stelle, null = heute
  let bild = null; // was die Grafik gerade zeigt, damit der Regler nur Zeiger und Zahlen ändert
  let frei = leer(); // Eingaben im Freibetrag-Rechner, werden nie gespeichert
  function leer() { return { papier: '', betrag: '', kurs: '', gebuehr: '1', art: '' }; }
  let laeuft = false, versucht = '', meldung = ''; // Abruf der Kurse: gerade unterwegs, Tag des letzten Versuchs, was schiefging
  const offen = new Set(); // aufgeklappte Wertpapiere und Abschnitte

  const anzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  // Kurs je Stück, unter einem Euro mit mehr Stellen, z. B. bei Krypto-Token
  const kursText = (v) => (v && Math.abs(v) < 1 ? `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 6 })} €` : money(v));
  const stueckText = (p, v = p.stueck) => (p.klasse === 'BOND' ? `${money0(v)} Nennwert` : `${v.toLocaleString('de-DE', { maximumFractionDigits: 6 })} Stück`);
  const farbe = (v) => (!Math.round(v) ? '' : v > 0 ? 'pos' : 'neg');
  function depots() {
    const da = new Set(S.depot().map((b) => b.accountId));
    const liste = S.accounts().filter((a) => da.has(a.id));
    const fest = (a) => FARBEN.indexOf(a.kennung || a.name);
    const rest = liste.filter((a) => fest(a) < 0).sort((a, b) => a.name.localeCompare(b.name, 'de'));
    return liste.map((a) => ({ id: a.id, name: a.name, farbe: Math.min(8, (fest(a) < 0 ? FARBEN.length + rest.indexOf(a) : fest(a)) + 1) })).sort((a, b) => a.farbe - b.farbe);
  }
  const punkt = (d) => `<span class="dp-punkt dp-farbe-${d.farbe}"></span>`;
  const krypto = window.KryptoAnsicht({ ...h, kursText, klapp: (key) => klapp(key), neuZeichnen, kurseHolen: () => abrufen() });
  // Alles, wofür es Kurse braucht: Wertpapiere und Coins auf Börsen
  const mitKurs = () => [...D.rechnen(S.depot()).bestand, ...krypto.papiere()];
  const zeile = (name, wert, klasse = '') => `<tr><th scope="row">${name}</th><td class="${klasse}">${wert}</td></tr>`;
  const klapp = (key) => `data-dp-offen="${esc(key)}" ${offen.has(key) ? 'open' : ''}`;
  const kontoVon = (bank) => S.accounts().find((a) => a.kennung === bank.modul.KENNUNG);
  const importKnopf = (klasse = '') => `<label class="btn ${klasse}">Datei importieren<input id="depot-import" type="file" accept="${window.DATEI_ARTEN}" hidden></label>`;

  const anleitung = `<h3>Trade Republic</h3>
    <ol class="small">
      <li>In der Trade-Republic-App dein Profil öffnen, dann „Kontoauszüge“ und „Transaktionsexport“.</li>
      <li>Als Zeitraum alles seit der Eröffnung wählen, sonst fehlen alte Käufe im Einstand.</li>
      <li>Die Datei speichern und hier importieren. CSV ist am sichersten, eine Excel-Datei (.xlsx) geht auch.</li>
    </ol>
    <h3>Scalable Capital</h3>
    <ol class="small">
      <li>Im Browser bei Scalable anmelden, die Transaktionen im Broker öffnen und keinen Filter setzen.</li>
      <li>Als CSV exportieren, mit allem seit der Eröffnung, und die Datei hier unverändert importieren.</li>
    </ol>
    <p class="muted small">Später einfach wieder alles exportieren und importieren, Vorhandenes wird erkannt. Die Menünamen können je nach App-Version abweichen.</p>`;

  // ---------- Seite ----------
  function html() {
    const alle = S.depot();
    if (!alle.length) {
      return `<h1>Depot</h1>
        <p>Hier siehst du deine Wertpapiere mit Stückzahl, Einstand, Gewinnen und Dividenden. Bisher gehen Trade Republic und Scalable Capital. Das Konto dazu steht mit Käufen, Zinsen und Überweisungen unter „Umsätze“.</p>
        ${anleitung}${importKnopf('btn-primary btn-breit')}
        ${krypto.html()}`;
    }
    const konten = depots();
    if (!konten.some((k) => k.id === gewaehlt)) gewaehlt = '';
    const konto = konten.find((k) => k.id === gewaehlt);
    const buchungen = konto ? alle.filter((b) => b.accountId === gewaehlt) : alle;
    const zusatz = konto ? ` · ${esc(konto.name)}` : '';
    const d = D.rechnen(buchungen);
    const summe = (liste, k) => liste.reduce((s, x) => s + x[k], 0);
    const [gewinn, ertraege] = [summe(d.jahre, 'gewinn'), summe(d.jahre, 'ertraege')];
    const kurse = S.kurse();
    const gesamt = d.bestand.reduce((s, p) => s + betragVon(p, D.bewerten(p, kurse)), 0);
    const stand = buchungen.reduce((a, b) => (b.date > a ? b.date : a), '');
    return `<h1>Depot</h1>
      ${BANKEN.map(doppeltHinweis).join('')}
      ${heutigerWert(d, kurse, konto)}
      ${kachel('dp-verlauf', 1, 'Einstand im Verlauf', `
        ${grafik(konten, konto, konto ? D.rechnen(alle) : d)}
        <table class="zeitraum-werte"><tbody>
          ${zeile('Gewinne aus Verkäufen', money(gewinn), farbe(gewinn))}
          ${zeile('Dividenden nach Steuern', money(ertraege), farbe(ertraege))}
        </tbody></table>
        <p class="muted small">Einstand ist, was du für die Wertpapiere bezahlt hast, die du noch besitzt. Letzte Buchung: ${esc(dateDE(stand))}.</p>`, { wert: money0(summe(d.bestand, 'einstand')), klasse: 'verlauf kr-karte' })}
      ${kachel('dp-bestand', 2, `Bestand${zusatz}${d.bestand.length ? ` (${d.bestand.length})` : ''}`, `${d.bestand.length > 1 ? sortierWahl() : ''}
      ${d.bestand.length ? `<ul class="tx-list">${geordnet(d.bestand, kurse).map((p) => papier(p, gesamt, konten, kurse)).join('')}</ul>` : '<p class="muted">Zurzeit liegt nichts im Depot.</p>'}`)}
      ${krypto.html()}
      ${freibetrag.html(konten, klapp)}
      ${rechner(d.bestand, konten)}
      ${kachel('dp-jahre', 3, `Nach Jahren${zusatz}`, jahre(d.jahre))}
      ${d.frueher.length ? kachel('', 'grau', `Frühere Wertpapiere${zusatz} (${d.frueher.length})`, `<ul class="tx-list">${d.frueher.map((p) => papier(p, 0, konten, kurse)).join('')}</ul>`, { attrs: klapp('frueher') }) : ''}
      ${kachel('', 6, 'Neue Buchungen importieren', `${anleitung}${importKnopf()}`, { attrs: klapp('import') })}
      <p class="muted small">Zuerst gekaufte Stücke gelten als zuerst verkauft. Gebühren sind im Einstand und in den Gewinnen enthalten, Steuern auf Verkäufe nicht. Für die Steuererklärung gelten die Bescheinigungen der Banken.</p>
      ${BANKEN.filter((b) => kontoVon(b) && (!konto || konto.id === kontoVon(b).id)).map((b) => `<button class="btn btn-danger" type="button" data-dp="entfernen" data-id="${esc(kontoVon(b).id)}">${b.name} aus der App entfernen</button>`).join(' ')}`;
  }

  // ---------- Reihenfolge im Bestand ----------
  // Gemerkt wird sie je Gerät. Eigener Wert je Wertpapier: null steht immer am Ende.
  const SORT_KEY = 'ff.depot.sortierung';
  const REIHEN = {
    wert: ['Aktueller Wert', (p, w) => betragVon(p, w)],
    gewinn: ['Gewinn in €', (p, w) => w && w.gewinn],
    prozent: ['Gewinn in %', (p, w) => (w && w.gewinn !== null && p.einstand > 0 ? w.gewinn / p.einstand : null)],
    jahr: ['Ø pro Jahr', (p) => D.rendite([p], S.kurse()).zins],
    einstand: ['Einstand', (p) => p.einstand],
    ertraege: ['Dividenden', (p) => p.ertraege],
    buchung: ['Letzte Buchung', (p) => p.buchungen[0].date],
    name: ['Name', (p) => p.name]
  };
  function reihenfolge() {
    const [k, um] = (localStorage.getItem(SORT_KEY) || '').split('|');
    return Object.hasOwn(REIHEN, k) ? { k, um: um === 'um' } : { k: 'wert', um: false };
  }
  function geordnet(bestand, kurse) {
    const { k, um } = reihenfolge();
    const vergleich = (a, b) => (typeof a === 'number' ? b - a : k === 'name' ? a.localeCompare(b, 'de') : b.localeCompare(a));
    const liste = bestand.map((p) => [p, REIHEN[k][1](p, D.bewerten(p, kurse))]);
    return liste.sort(([p, a], [q, b]) => (a === null || b === null ? (a === null) - (b === null) : (um ? -1 : 1) * vergleich(a, b)) || p.name.localeCompare(q.name, 'de')).map(([p]) => p);
  }
  function sortierWahl() {
    const { k, um } = reihenfolge();
    const richtung = k === 'name' ? (um ? 'Z bis A' : 'A bis Z') : k === 'buchung' ? (um ? 'Älteste zuerst' : 'Neueste zuerst') : um ? 'Kleinste zuerst' : 'Größte zuerst';
    return `<div class="sortieren dp-sortieren"><select id="dp-sortierung" aria-label="Bestand sortieren nach">${Object.entries(REIHEN).map(([x, [name]]) => `<option value="${x}" ${x === k ? 'selected' : ''}>${name}</option>`).join('')}</select><button class="btn" type="button" data-dp="umdrehen" aria-label="Reihenfolge umdrehen, jetzt: ${richtung}">${richtung}</button></div>`;
  }
  function sortieren(k, um) {
    localStorage.setItem(SORT_KEY, `${k}|${um ? 'um' : ''}`);
    const y = window.scrollY;
    render();
    stehenBleiben(y);
    document.querySelector(um === null ? '#dp-sortierung' : '[data-dp=umdrehen]').focus({ preventScroll: true });
  }

  // ---------- Kurse ----------
  const prozent = (v) => `${v < 0 ? '−' : '+'}${Math.abs(v * 100).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
  const plusGeld = (v) => `${v < 0 ? '−' : '+'}${money(Math.abs(v))}`;

  // ---------- Rendite pro Jahr ----------
  const dauerText = (jahre) => { const m = Math.floor(jahre * 12); return m < 1 ? 'weniger als einen Monat' : anzahl(m, 'Monat', 'Monate'); };
  const inkl = (r, kurz) => (kurz && r.verkaeufe && r.ertraege ? 'inkl. Verk. + Div.' : `inkl. ${[r.verkaeufe && 'Verkäufen', r.ertraege && 'Dividenden'].filter(Boolean).join(' und ')}`);
  const mitAllem = (r, kurz) => (r.alles === null ? '' : `(${prozent(r.alles)} ${inkl(r, kurz)})`);
  // Zeilen in den Einzelheiten und darunter, was dazu zu wissen ist
  function jahresRendite(p, r) {
    const andere = p.gruppe.papiere.filter((x) => x !== p && x.name !== p.name);
    const warum = {
      kurz: `Ø pro Jahr steht hier, sobald dein Geld im Schnitt ein Jahr angelegt ist, bisher sind es ${dauerText(r.dauer)}. Vorher wäre die Hochrechnung irreführend.`,
      kurs: 'Ø pro Jahr fehlt, weil der Kurs fehlt.',
      kauf: 'Ø pro Jahr fehlt, weil nicht alle Käufe mit Datum bekannt sind.'
    }[r.grund];
    return {
      zeile: r.zins === null ? '' : zeile('Ø pro Jahr', prozent(r.zins), farbe(r.zins * 1000)) + (r.alles === null ? '' : zeile(`Ø pro Jahr ${inkl(r)}`, prozent(r.alles), farbe(r.alles * 1000))),
      text: warum ? `<p class="muted small">${warum}</p>` : r.alles !== null && andere.length ? `<p class="muted small">Der Wert ${inkl(r)} gilt zusammen mit ${namen(andere)}, weil Stücke von dort stammen oder dorthin gingen.</p>` : ''
    };
  }

  // Für die Übersicht: heutiger Wert je Depot, null ohne jeden Kurs. datum: der älteste Kurs darin, ohne: Wertpapiere ohne Kurs
  function werte() {
    const { bestand } = D.rechnen(S.depot());
    const kurse = S.kurse();
    return depots().map((d) => {
      const eigene = bestand.filter((p) => p.accountId === d.id);
      const mit = eigene.map((p) => D.bewerten(p, kurse)).filter(Boolean);
      return { ...d, leer: !eigene.length, wert: mit.length ? mit.reduce((s, w) => s + w.wert, 0) : null, datum: mit.map((w) => w.datum).sort()[0] || '', ohne: eigene.length - mit.length };
    }).filter((d) => !d.leer).concat(krypto.werte());
  }

  const namen = (liste) => esc([...new Set(liste.map((p) => p.name))].join(', '));

  function heutigerWert({ bestand, frueher }, kurse, konto) {
    if (!bestand.length) return '';
    const mit = bestand.map((p) => [p, D.bewerten(p, kurse)]).filter(([, w]) => w);
    const dienst = S.kursDienst();
    const knopf = `${meldung ? `<p class="hint-warn" role="status">${esc(meldung)}</p>` : ''}
        ${dienst ? `<button class="btn btn-breit" type="button" data-dp="abrufen" ${laeuft ? 'disabled' : ''}>${laeuft ? 'Kurse werden geholt…' : 'Kurse aktualisieren'}</button>` : ''}
        <div class="dp-kursknoepfe"><button class="link link-edit" type="button" data-dp="kurse">${mit.length ? 'Kurse von Hand ändern' : 'Kurse von Hand eintragen'}</button><button class="link link-edit" type="button" data-dp="dienst">${dienst ? 'Zugang zu EODHD' : 'Automatisch abrufen'}</button></div>`;
    const karte = (inhalt, wert) => kachel('dp-heute', '', `Heutiger Wert${konto ? ` · ${esc(konto.name)}` : ''}`, inhalt + knopf, { wert, klasse: 'verlauf kr-karte dp-heute' });
    if (!mit.length) return karte('<p>Trage Kurse ein, dann siehst du hier Wert und Gewinn.</p>');
    const wert = mit.reduce((s, [, w]) => s + w.wert, 0);
    const bekannt = mit.filter(([, w]) => w.gewinn !== null);
    const plus = bekannt.reduce((s, [, w]) => s + w.gewinn, 0);
    const bezahlt = bekannt.reduce((s, [p]) => s + p.einstand, 0);
    const tage = mit.map(([, w]) => w.datum).sort();
    const fehlt = bestand.length - mit.length;
    const r = D.rendite([...bestand, ...frueher], kurse);
    // Was ohne Kurs oder Einstand ist, steht schon in den Hinweisen darunter.
    const genannt = new Set(bestand.filter((p) => { const w = D.bewerten(p, kurse); return !w || w.gewinn === null; }).map((p) => p.name));
    const ohneAlles = r.ohneAlles.filter((p) => !genannt.has(p.name));
    return karte(`<p class="kr-gross">${money(wert)}</p>
        ${bekannt.length ? `<p class="dp-plus ${farbe(plus)}">${plusGeld(plus)}${bezahlt > 0 ? ` (${prozent(plus / bezahlt)})` : ''} <span class="muted small">gegenüber Einstand</span></p>` : ''}
        ${r.zins === null ? '' : `<p class="dp-plus ${farbe(r.zins * 1000)}">Ø ${prozent(r.zins)} pro Jahr <span class="muted small">${mitAllem(r)}</span></p>`}
        ${r.grund === 'kurz' ? `<p class="muted small">Ø pro Jahr steht hier, sobald dein Geld im Schnitt ein Jahr angelegt ist, bisher sind es ${dauerText(r.dauer)}.</p>` : ''}
        ${r.zins !== null && r.ohne.length ? `<p class="muted small">Ohne Kaufdatum und deshalb nicht im Ø pro Jahr: ${namen(r.ohne)}.</p>` : ''}
        ${r.alles !== null && ohneAlles.length ? `<p class="muted small">In der Klammer nicht enthalten, weil Angaben fehlen: ${namen(ohneAlles)}.</p>` : ''}
        ${fehlt ? `<p class="hint-warn">Ohne Kurs und deshalb nicht enthalten: ${namen(bestand.filter((p) => !D.bewerten(p, kurse)))}.</p>` : ''}
        ${bekannt.length < mit.length ? `<p class="hint-warn">Einstand nicht vollständig bekannt, der Gewinn fehlt hier: ${namen(mit.filter(([, w]) => w.gewinn === null).map(([p]) => p))}.</p>` : ''}
        <p class="muted small">Kurse vom ${esc(dateDE(tage[0]))}${tage[0] === tage[tage.length - 1] ? '' : ` bis ${esc(dateDE(tage[tage.length - 1]))}`}, vor Steuern und Gebühren.</p>
        ${r.zins === null ? '' : `<details class="dp-erklaerung" ${klapp('rendite')}><summary class="small">Was heißt „Ø pro Jahr“?</summary><p class="muted small">Das ist der Jahreszins mit Zinseszins, mit dem dein Geld seit dem jeweiligen Kauftag auf den heutigen Wert gewachsen ist, in Excel XINTZINSFUSS. Er zählt nur Stücke, die du noch hast, genau wie der Gewinn gegenüber dem Einstand. In Klammern zählt alles mit, auch schon verkaufte Stücke mit ihrem Erlös und die Dividenden am Tag der Zahlung. Kaufgebühren sind abgezogen, Steuern nicht. Er steht erst da, wenn das Geld im Schnitt ein Jahr angelegt ist.</p></details>`}`, money0(wert));
  }

  async function abrufen() {
    const dienst = S.kursDienst();
    if (!dienst || laeuft) return;
    const bestand = mitKurs();
    const gefragt = K.auswahl(bestand, S.kurse(), Z.heute());
    meldung = '';
    if (!gefragt.length) toast(bestand.some(K.abrufbar) ? 'Die Kurse sind schon aktuell.' : 'Für deine Wertpapiere gibt es keinen automatischen Kurs.');
    laeuft = gefragt.length > 0;
    neuZeichnen();
    if (!laeuft) return;
    try {
      const { treffer, wechsel, fehler } = await window.Supa.kurse(dienst.schluessel, gefragt.map((g) => g.frage));
      if (S.zustand !== 'offen') return;
      await S.aktualisieren(); // vielleicht hat ein anderes Gerät inzwischen Kurse geholt
      const neu = K.neue(gefragt, treffer, wechsel, S.kurse());
      const ganz = !fehler;
      if (Object.keys(neu).length || ganz) await S.kurseSpeichern(neu, ganz ? { abruf: Z.heute(), ohne: gefragt.filter((g) => !neu[g.id] && !S.kurse()[g.id]).map((g) => g.id) } : {});
      // Wer den Kurs schon von Hand pflegt, braucht den Hinweis nicht.
      const ohne = gefragt.filter((g) => !S.kurse()[g.id]).map((g) => g.name);
      meldung = { schluessel: 'EODHD hat den Zugangsschlüssel abgelehnt. Prüfe ihn unter „Zugang zu EODHD“.', limit: 'Die 20 Gratis-Abrufe für heute sind aufgebraucht. Morgen geht es weiter.', dienst: 'EODHD antwortet gerade nicht. Versuche es später noch einmal.' }[fehler]
        || (wechsel ? '' : 'Die EZB-Wechselkurse waren nicht erreichbar. Kurse in Dollar fehlen deshalb. Versuche es später noch einmal.')
        || (ohne.length ? `EODHD hat keinen brauchbaren Kurs für: ${ohne.join(', ')}. Trage ihn von Hand ein.` : '');
    } catch (e) {
      meldung = `Die Kurse ließen sich nicht holen. ${e.message}`;
    } finally {
      laeuft = false;
      if (S.zustand === 'offen') neuZeichnen();
    }
  }

  // Einmal am Tag von selbst, wenn die Seite geöffnet wird. Nach einem Fehler erst wieder auf Knopfdruck.
  // Erst die Kurse, dann die Wallets: Beides speichert und soll sich nicht in die Quere kommen.
  async function vonSelbst() {
    if (laeuft) return;
    await kurseVonSelbst();
    if (S.zustand === 'offen') await krypto.vonSelbst();
  }
  async function kurseVonSelbst() {
    const dienst = S.kursDienst();
    if (!dienst || versucht === Z.heute() || !mitKurs().length) return;
    versucht = Z.heute();
    // Heute schon geholt: nur noch einmal, wenn ein Wertpapier dazukam, nach dem noch nicht gefragt wurde.
    const kurse = S.kurse();
    if (dienst.abruf === versucht && !K.auswahl(mitKurs(), kurse, versucht).some((g) => !kurse[g.id] && !dienst.ohne.includes(g.id))) return;
    await abrufen();
  }

  // Nur wenn die Seite noch zu sehen ist und kein Fenster offen ist, in dem gerade getippt wird
  function neuZeichnen() {
    if (!document.querySelector('.dp-heute, .bestaende') || document.querySelector('dialog') || (document.activeElement && document.activeElement.matches('[data-dp-frei]'))) return;
    const y = window.scrollY;
    render();
    stehenBleiben(y);
  }

  async function dienstEinrichten() {
    const alt = S.kursDienst();
    const fd = await dialog('Kurse automatisch abrufen', `<ol class="small">
        <li>Auf eodhd.com ein kostenloses Konto anlegen.</li>
        <li>Dort im Konto den „API Token“ kopieren.</li>
        <li>Hier einfügen und speichern.</li></ol>
      <label>Zugangsschlüssel (API Token)<input name="schluessel" type="password" autocomplete="off" value="${alt ? esc(alt.schluessel) : ''}" pattern="[A-Za-z0-9_.\\-]{5,100}" title="Nur Buchstaben, Ziffern, Punkt, Binde- und Unterstrich" required></label>
      <p class="muted small">Die App holt einmal am Tag die letzten Schlusskurse, höchstens 20. EODHD erfährt dabei die ISINs und Namen von Kryptowerten, aber weder Stückzahlen noch Beträge. Der Abruf läuft über eure Supabase. Dort wird davon nichts gespeichert. Der Schlüssel liegt verschlüsselt bei euren Daten.</p>`, 'Speichern', [alt && ['weg', 'Abruf beenden', 'btn-danger']]);
    if (!fd) return;
    const y = window.scrollY;
    await tun(null, async () => { await S.kurseSpeichern({}, { schluessel: fd === 'weg' ? '' : fd.get('schluessel').trim(), abruf: '' }); meldung = ''; });
    stehenBleiben(y);
    if (fd !== 'weg') abrufen(); else toast('Kurse werden nicht mehr abgerufen.');
  }

  // Ein Feld je Wertpapier, auch wenn es in mehreren Depots liegt.
  async function kurseEintragen() {
    const kurse = S.kurse();
    const liste = [...new Map(mitKurs().map((p) => [D.kursId(p), p]))];
    const zeigen = (k) => k.kurs.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 6, useGrouping: false });
    const alt = liste.map(([id]) => (kurse[id] ? zeigen(kurse[id]) : ''));
    const antwort = dialog('Kurse eintragen', `<p class="muted small">Kurs je Stück in Euro, zum Beispiel aus der App deiner Bank. Was du nicht änderst, behält sein Datum.</p>
      ${liste.map(([id, p], i) => `<label>${esc(p.name)}${p.klasse === 'BOND' ? ' (Kurs in %)' : ''}${kurse[id] ? ` · ${esc(dateDE(kurse[id].datum))}` : ''}<input name="k${i}" inputmode="decimal" autocomplete="off" value="${alt[i]}" placeholder="z. B. 98,50"></label>`).join('')}
      <p class="neg small" id="dp-kurs-fehler" role="alert"></p>`, 'Speichern');
    const form = document.querySelector('dialog form');
    const lesen = (i) => form.elements[`k${i}`].value.trim();
    form.addEventListener('submit', (e) => {
      const falsch = liste.findIndex((_, i) => lesen(i) && lesen(i) !== alt[i] && !(zahl(lesen(i)) > 0));
      if (falsch < 0) return;
      e.preventDefault();
      form.querySelector('#dp-kurs-fehler').textContent = `Bei „${liste[falsch][1].name}“ steht keine gültige Zahl. Beispiel: 98,50.`;
      form.elements[`k${falsch}`].focus();
    });
    const fd = await antwort;
    if (!fd) return;
    const neu = {};
    liste.forEach(([id], i) => {
      const t = fd.get(`k${i}`).trim();
      if (t !== alt[i]) neu[id] = t ? { kurs: zahl(t), datum: Z.heute(), quelle: 'hand' } : null;
    });
    if (!Object.keys(neu).length) return;
    const y = window.scrollY;
    await tun(null, async () => { await S.kurseSpeichern(neu); toast('Kurse gespeichert.'); });
    stehenBleiben(y);
  }

  // Für Stücke, die ohne Kauf ins Depot kamen, z. B. Magnum aus Unilever
  async function einstandEintragen(key, zu) {
    const { bestand, frueher } = D.rechnen(S.depot());
    const p = [...bestand, ...frueher].find((x) => x.key === key);
    const o = p.ohneEinstand.find((x) => x.zu === zu);
    const alt = o.eintrag;
    // Der Einstand der Quellen vor dem Abzug, damit der ganze Betrag zur Prüfung zur Verfügung steht
    const vorher = D.rechnen(S.depot().filter((b) => !(b.typ === 'einstand' && b.zu === zu)));
    const { quellen } = [...vorher.bestand, ...vorher.frueher].find((x) => x.key === key).ohneEinstand.find((x) => x.zu === zu);
    const jeStueck = alt ? (alt.betrag / o.stueck).toLocaleString('de-DE', { maximumFractionDigits: 4, useGrouping: false }) : '';
    const antwort = dialog(alt ? 'Einstand ändern' : 'Einstand eintragen', `<p><b>${esc(p.name)}</b><br><span class="muted small">${esc(stueckText(p, o.stueck))}, eingebucht am ${esc(dateDE(o.date))}</span></p>
      <label>Einstand je Stück (€)<input name="wert" inputmode="decimal" autocomplete="off" value="${jeStueck}" placeholder="z. B. 12,50" required></label>
      <p class="muted small">Nimm den Wert, mit dem deine Bank rechnet, z. B. aus der Steuer- oder Verkaufsansicht. Nach einer Abspaltung zeigen Banken ihn manchmal zuerst falsch an.</p>
      <label>Stammt aus<select name="von" required><option value="">Bitte wählen…</option>${quellen.map((q) => `<option value="${esc(q.isin)}" ${alt && alt.vonIsin === q.isin ? 'selected' : ''}>${esc(q.name)} (Einstand ${money(q.einstand)})</option>`).join('')}<option value="-" ${alt && !alt.vonIsin ? 'selected' : ''}>Aus keinem davon</option></select></label>
      <p class="muted small">Dort wird der Betrag abgezogen, damit der Kaufpreis nicht doppelt zählt.</p>
      <p class="neg small" id="dp-einstand-fehler" role="alert"></p>`, 'Speichern', [alt && ['weg', 'Eintrag entfernen', 'btn-danger']]);
    const form = document.querySelector('dialog form');
    const gesamt = () => Math.round(zahl(form.elements.wert.value) * o.stueck * 100) / 100;
    form.addEventListener('submit', (e) => {
      const q = quellen.find((x) => x.isin === form.elements.von.value);
      const fehler = Number.isNaN(gesamt()) ? 'Bitte eine Zahl eingeben, z. B. 12,50.' : q && gesamt() > q.einstand ? `Das wären ${money(gesamt())}, mehr als der ganze Einstand von ${q.name}.` : '';
      form.querySelector('#dp-einstand-fehler').textContent = fehler;
      if (fehler) e.preventDefault();
    });
    const fd = await antwort;
    if (!fd) return;
    const y = window.scrollY;
    const werte = fd === 'weg' ? null : { accountId: p.accountId, isin: p.isin, name: p.name, klasse: p.klasse, date: o.date, zeit: o.date, betrag: Math.round(zahl(fd.get('wert')) * o.stueck * 100) / 100, vonIsin: fd.get('von') === '-' ? '' : fd.get('von') };
    await tun(null, async () => { await S.einstandSpeichern(zu, werte); toast(werte ? 'Einstand gespeichert.' : 'Eintrag entfernt.'); });
    stehenBleiben(y);
  }

  // ---------- Grafik ----------
  // Einstand am Monatsende, bei allen Depots übereinander. Darunter Regler und je Depot eine Zeile, die Legende und Auswahl zugleich ist.
  // Unter jedem Depot steht, was im gewählten Monat gekauft und verkauft wurde.
  function grafik(konten, konto, { verlauf, bestand, frueher }) {
    const heute = Z.heute();
    const gezeigt = konto ? [konto] : konten;
    const erster = gezeigt.map((k) => verlauf.get(k.id)[0].tag.slice(0, 7)).sort()[0];
    const monate = [Z.plus(erster, -1)];
    while (monate[monate.length - 1] < heute.slice(0, 7)) monate.push(Z.plus(monate[monate.length - 1], 1));
    const tage = monate.map((m) => { const ende = `${m}-${Z.tageIm(m)}`; return ende < heute ? ende : heute; });
    const n = Math.max(1, tage.length - 1);
    const werte = new Map(konten.map((k) => [k.id, tage.map((t) => D.einstandAm(verlauf.get(k.id), t))]));
    const summen = tage.map((_, i) => gezeigt.reduce((s, k) => s + werte.get(k.id)[i], 0));
    const skala = Z.skala(Math.max(1, ...summen));
    const max = skala[skala.length - 1];
    const x = (i) => ((i / n) * 100).toFixed(2);
    const y = (v) => (100 - (v / max) * 100).toFixed(2);
    // Eine Stufe je Monat mit dem Stand an seinem Ende, damit auch der laufende Monat zu sehen ist.
    const unten = tage.map(() => 0);
    const flaechen = gezeigt.map((k) => {
      const oben = unten.map((v, i) => v + werte.get(k.id)[i]);
      const hin = oben.map((v, i) => (i ? `V${y(v)}H${x(i)}` : `M0 ${y(v)}`)).join('');
      const grund = `${unten.slice(1).map((v, i) => `V${y(v)}H${x(i)}`).reverse().join('')}Z`;
      oben.forEach((v, i) => { unten[i] = v; });
      return `<path class="dp-farbe-${k.farbe}" d="${hin}${grund}"/>`;
    });
    const jahre = [];
    const schritt = [1, 2, 5, 10].find((s) => n / 12 / s <= 6) || 20;
    monate.forEach((m, i) => { if (m.endsWith('-01') && Number(m.slice(0, 4)) % schritt === 0 && i < n * 0.95) jahre.push([m.slice(0, 4), i]); });
    const handel = new Map(); // Depot und Monat -> [{ p, b }]
    for (const p of [...bestand, ...frueher]) {
      for (const b of p.buchungen) {
        if (b.typ === 'ertrag') continue;
        const key = `${p.accountId}|${b.zeit.slice(0, 7)}`;
        if (!handel.has(key)) handel.set(key, []);
        handel.get(key).push({ p, b });
      }
    }
    bild = { konten, konto, monate, tage, werte, summen, n, handel };
    const s = stelle();
    return `<p class="muted small" id="dp-titel">${s.titel}</p>
        <p class="kr-gross" id="dp-summe">${money(s.summe)}</p>
        <div class="kr-diagramm" aria-hidden="true">
          <div class="v-achse kr-hoch">${skala.map((w) => `<div class="v-linie ${w ? '' : 'v-null'}" data-stil="bottom:${((w / max) * 100).toFixed(2)}%"><span>${money0(w)}</span></div>`).join('')}</div>
          <div class="v-kurve kr-hoch"><svg class="dp-flaechen" viewBox="0 0 100 100" preserveAspectRatio="none">${flaechen.join('')}</svg><span class="kr-zeiger" data-stil="left:${x(s.i)}%"></span></div>
          <div class="kr-jahre">${jahre.map(([j, i]) => `<span data-stil="left:${x(i)}%">${j}</span>`).join('')}</div>
        </div>
        <label class="kr-regler"><span class="nur-vorlesen">Monat wählen</span><input type="range" id="dp-regler" min="0" max="${tage.length - 1}" value="${s.i}" aria-valuetext="${esc(s.lesen)}"></label>
        <p class="dp-monat" id="dp-monat">${s.monat}</p>
        ${konten.length > 1 ? `<div class="dp-depots" role="group" aria-label="Depot wählen">${konten.map((k) => `<button type="button" data-dp="waehlen" data-id="${esc(k.id)}" aria-pressed="${k.id === gewaehlt}">${punkt(k)}<span class="dp-name">${esc(k.name)}</span><span class="muted small" data-dp-anteil="${esc(k.id)}">${s.anteil(k)}</span><b data-dp-wert="${esc(k.id)}">${money0(s.wert(k))}</b></button><div data-dp-handel="${esc(k.id)}">${s.handel(k)}</div>`).join('')}</div>
        <p class="muted small">${konto ? `Nur ${esc(konto.name)}. <button class="link link-edit" type="button" data-dp="waehlen" data-id="">Alle Depots zeigen</button>` : 'Tippe ein Depot an, um nur dieses zu sehen.'}</p>` : `<div data-dp-handel="${esc(konten[0].id)}">${s.handel(konten[0])}</div>`}`;
  }

  function stelle() {
    const { konten, konto, monate, tage, werte, summen, handel } = bild;
    const i = monat === null ? tage.length - 1 : Math.min(monat, tage.length - 1);
    const alle = konten.reduce((s, k) => s + werte.get(k.id)[i], 0);
    const plus = Math.round(summen[i] - (summen[i - 1] || 0));
    const eigene = (k) => (konto && konto.id !== k.id ? [] : handel.get(`${k.id}|${monate[i]}`) || []);
    const wann = i === tage.length - 1 ? 'heute' : `am ${dateDE(tage[i])}`;
    return {
      i, summe: summen[i],
      titel: `Einstand ${wann}${konto ? ` · ${esc(konto.name)}` : konten.length > 1 ? ' · alle Depots' : ''}`,
      lesen: `${wann}: ${money0(summen[i])}`,
      monat: `<b>${esc(monatLang(monate[i]))}</b> · ${konten.some((k) => eigene(k).length) ? `Einstand ${plus ? `${plus > 0 ? '+' : '−'}${money0(Math.abs(plus))}` : 'unverändert'}` : 'nichts gekauft oder verkauft'}`,
      handel: (k) => (eigene(k).length ? `<ul class="dp-handel">${[...eigene(k)].sort((a, b) => (a.b.zeit < b.b.zeit ? 1 : -1)).map(({ p, b }) => handelZeile(p, b)).join('')}</ul>` : ''),
      wert: (k) => werte.get(k.id)[i],
      anteil: (k) => (alle ? `${Math.round((werte.get(k.id)[i] / alle) * 100)} %` : '')
    };
  }

  function eingabe(regler) {
    monat = Number(regler.value) === bild.tage.length - 1 ? null : Number(regler.value);
    const s = stelle();
    const karte = regler.closest('section');
    regler.setAttribute('aria-valuetext', s.lesen);
    karte.querySelector('#dp-titel').innerHTML = s.titel;
    karte.querySelector('#dp-summe').textContent = money(s.summe);
    karte.querySelector('#dp-monat').innerHTML = s.monat;
    karte.querySelector('.kr-zeiger').style.left = `${(s.i / bild.n) * 100}%`;
    for (const k of bild.konten) {
      karte.querySelector(`[data-dp-handel="${CSS.escape(k.id)}"]`).innerHTML = s.handel(k);
      const wert = karte.querySelector(`[data-dp-wert="${CSS.escape(k.id)}"]`);
      if (!wert) continue;
      wert.textContent = money0(s.wert(k));
      karte.querySelector(`[data-dp-anteil="${CSS.escape(k.id)}"]`).textContent = s.anteil(k);
    }
  }

  // Oft nur ein Bruchstück aus einer Abspaltung. Wer es geprüft hat, blendet den Hinweis aus.
  const offeneAusbuchung = (p) => p.ausgebucht.some((a) => !S.erledigt().includes(a.zu));
  function ausbuchung(p) {
    if (!p.ausgebucht.length) return '';
    if (!offeneAusbuchung(p)) return `<p class="muted small">Ausbuchung ohne Verkauf geprüft. <button class="link link-edit" type="button" data-dp="erledigt" data-id="${esc(p.key)}">Hinweis wieder zeigen</button></p>`;
    return `<div class="hint-warn">${p.ausgebucht.map((a) => `${esc(stueckText(p, a.stueck))} wurden am ${esc(dateDE(a.date))} ohne Verkauf ausgebucht.`).join('<br>')} Das kann ein Bruchstück oder eine Umwandlung sein. Gewinn oder Verlust daraus fehlt hier.<br><button class="link link-edit" type="button" data-dp="erledigt" data-id="${esc(p.key)}">Geprüft, Hinweis ausblenden</button></div>`;
  }
  async function erledigen(key) {
    const { bestand, frueher } = D.rechnen(S.depot());
    const p = [...bestand, ...frueher].find((x) => x.key === key);
    const ids = p.ausgebucht.map((a) => a.zu);
    const weg = offeneAusbuchung(p);
    const y = window.scrollY;
    await tun(null, async () => {
      await S.kurseSpeichern({}, { erledigt: [...S.erledigt().filter((i) => !ids.includes(i)), ...(weg ? ids : [])] });
      toast(weg ? 'Hinweis ausgeblendet.' : 'Hinweis wieder da.');
    });
    stehenBleiben(y);
  }

  // Was rechts in der Liste steht: der heutige Wert, ohne Kurs der Einstand
  const betragVon = (p, w) => (w ? w.wert : p.einstand);

  function papier(p, gesamt, konten, kurse) {
    const depot = konten.length > 1 && !gewaehlt && konten.find((k) => k.id === p.accountId);
    const da = p.stueck > 1e-9;
    const w = da ? D.bewerten(p, kurse) : null;
    const r = da ? D.rendite([p], kurse) : null;
    const jr = r && Object.keys(kurse).length ? jahresRendite(p, r) : { zeile: '', text: '' };
    const ohne = da && !w && Object.keys(kurse).length > 0; // dann steht rechts der Einstand statt des Werts
    const teil = gesamt > 0 ? betragVon(p, w) / gesamt * 100 : 0;
    const anteil = gesamt > 0 ? `${Math.round(teil)} %` : '';
    const art = KLASSEN[p.klasse] || '';
    return `<li><details class="dp-papier" ${klapp(p.key)}><summary>
        <span class="tx-main"><span class="tx-merchant">${esc(p.name)}</span><span class="tx-amount ${da ? '' : farbe(p.gewinn)}">${money(w ? w.wert : da ? p.einstand : p.gewinn)}</span></span>
        ${da && gesamt > 0 ? `<span class="dp-anteil" aria-hidden="true"><span class="dp-farbe-${konten.find((k) => k.id === p.accountId).farbe}" data-stil="width:${teil.toFixed(2)}%"></span></span>` : ''}
        ${depot || w || ohne ? `<span class="tx-sub"><span>${depot ? esc(depot.name) : w ? `Einstand ${money(p.einstand)}` : ''}</span>${w && w.gewinn !== null ? `<span class="${farbe(w.gewinn)}">${plusGeld(w.gewinn)}${p.einstand > 0 ? ` (${prozent(w.gewinn / p.einstand)})` : ''}</span>` : ''}${ohne ? '<span>Einstand, Kurs fehlt</span>' : ''}</span>` : ''}
        ${r && r.zins !== null ? `<span class="tx-sub"><span></span><span class="${farbe(r.zins * 1000)}">Ø ${prozent(r.zins)} pro Jahr${r.alles === null ? '' : ` <span class="muted">${mitAllem(r, true)}</span>`}</span></span>` : ''}
        <span class="tx-sub"><span>${da ? `${stueckText(p)}${p.schnitt && p.klasse !== 'BOND' ? ` · Einstandskurs ${kursText(p.schnitt)}` : ''}` : `zuletzt ${esc(dateDE(p.buchungen[0].date))}`}</span><span>${p.hinweise.length || offeneAusbuchung(p) ? '<span class="chip chip-warn">unvollständig</span>' : anteil}</span></span>
      </summary>
      <div class="dp-inhalt">
        ${p.hinweise.map((t) => `<p class="hint-warn">${esc(t)}</p>`).join('')}
        ${ausbuchung(p)}
        ${p.ohneEinstand.map((o) => `<button class="btn btn-breit" type="button" data-dp="einstand" data-id="${esc(p.key)}" data-zu="${esc(o.zu)}">${o.eintrag ? 'Einstand ändern' : 'Einstand eintragen'}</button>`).join('')}
        <p class="muted small">${esc([art, p.isin].filter(Boolean).join(' · '))}</p>
        <table class="zeitraum-werte"><tbody>${w ? zeile(`Kurs vom ${esc(dateDE(w.datum))}`, p.klasse === 'BOND' ? `${w.kurs.toLocaleString('de-DE')} %` : kursText(w.kurs)) : ''}${da && p.schnitt && p.klasse !== 'BOND' ? zeile('Einstandskurs je Stück', kursText(p.schnitt)) : ''}${da ? zeile('Einstand gesamt', money(p.einstand)) : ''}${da && Math.round(p.gebuehren * 100) ? `<tr class="davon"><th scope="row">davon Gebühren</th><td>${money(p.gebuehren)}</td></tr>` : ''}${zeile('Gewinne aus Verkäufen', money(p.gewinn), farbe(p.gewinn))}${zeile('Dividenden nach Steuern', money(p.ertraege), farbe(p.ertraege))}${jr.zeile}</tbody></table>
        ${jr.text}
        ${w && w.original ? `<p class="muted small">Umgerechnet aus ${w.original.kurs.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} ${esc(w.original.waehrung)} mit dem EZB-Kurs vom ${esc(dateDE(w.original.ezb))}.</p>` : ''}
        <ul class="import-list">${p.buchungen.map((b) => buchung(p, b)).join('')}</ul>
      </div></details></li>`;
  }

  const monatLang = (m) => new Date(`${m}-01T12:00:00`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  // Bei einem Verkauf sinkt die Kurve um den Einstand der verkauften Stücke, nicht um den Erlös. Deshalb steht beides da.
  function handelZeile(p, b) {
    const geld = Math.abs(b.betrag + b.gebuehr);
    const verkauf = b.ergebnis === null ? '' : `<br>Einstand ${money(geld - b.ergebnis)}, <span class="${farbe(b.ergebnis)}">${b.ergebnis < 0 ? 'Verlust' : 'Gewinn'} ${money(Math.abs(b.ergebnis))}</span>`;
    return `<li><span><span class="dp-was">${esc(p.name)}</span><br><span class="muted small">${artName(p, b)}${mengeText(p, b)}${verkauf}</span></span><span class="dp-geld">${geld ? money(geld) : ''}</span></li>`;
  }

  const artName = (p, b) => ({ kauf: 'Kauf', verkauf: 'Verkauf', ertrag: p.klasse === 'BOND' ? 'Zinsen' : 'Dividende', erloes: 'Rückzahlung', kapital: b.nach || b.von ? 'Umtausch' : /SPLIT/.test(b.vorgang) ? 'Split' : b.stueck > 0 ? 'Einbuchung' : 'Ausbuchung' })[b.typ];
  const mengeText = (p, b) => (b.stueck && b.typ !== 'ertrag' ? ` · ${b.typ === 'kapital' && b.stueck > 0 ? '+' : ''}${stueckText(p, b.typ === 'kapital' ? b.stueck : Math.abs(b.stueck))}` : '');

  function buchung(p, b) {
    const geld = b.betrag + b.gebuehr + (b.typ === 'ertrag' ? b.steuer : 0);
    return `<li><span>${esc(dateDE(b.date))} · ${artName(p, b)}${mengeText(p, b)}${b.ergebnis === null ? '' : `<br><span class="small ${farbe(b.ergebnis)}">${b.ergebnis < 0 ? 'Verlust' : 'Gewinn'} ${money(Math.abs(b.ergebnis))}</span>`}</span><span class="tx-amount">${geld ? money(geld) : ''}</span></li>`;
  }

  function jahre(liste) {
    const zelle = (v, klasse = '') => `<td class="${klasse}">${money0(v)}</td>`;
    return `<table class="kr-plan dp-jahre">
        <thead><tr><th scope="col">Jahr</th><th scope="col">Gekauft</th><th scope="col">Verkauft</th><th scope="col">Gewinn</th><th scope="col">Dividenden</th></tr></thead>
        <tbody>${liste.map((j) => `<tr><td>${j.jahr}</td>${zelle(j.gekauft)}${zelle(j.verkauft)}${zelle(j.gewinn, farbe(j.gewinn))}${zelle(j.ertraege, farbe(j.ertraege))}</tr>`).join('')}</tbody>
      </table>`;
  }

  // ---------- Freibetrag ----------
  // Teilfreistellung für Privatanleger nach § 20 InvStG
  const zahl = (t) => window.Verbrauch.zahl(t); // „98.50“ und „98,50“ sind dasselbe
  const euro = (t) => window.Verbrauch.zahl(t, true); // „1.000“ sind Euro

  function rechner(bestand, konten) {
    // Kryptowerte haben eine eigene Freigrenze, bei Anleihen steht der Kurs in Prozent.
    const liste = bestand.filter((p) => p.klasse === 'STOCK' || p.klasse === 'FUND');
    if (!liste.length) return '';
    if (!liste.some((p) => p.key === frei.papier)) frei = { ...frei, papier: '', kurs: '', art: '' };
    const p = liste.find((x) => x.key === frei.papier);
    const bank = p ? konten.find((k) => k.id === p.accountId).name : 'dieser Bank';
    const name = (x) => `${x.name}${konten.length > 1 ? ` (${konten.find((k) => k.id === x.accountId).name})` : ''}`;
    const feld = (k, text, mehr) => `<label>${text}<input id="dp-frei-${k}" data-dp-frei="${k}" inputmode="decimal" autocomplete="off" value="${esc(frei[k])}" ${mehr}></label>`;
    return kachel('', 5, 'Was kann ich steuerfrei verkaufen?', `
        <p class="muted small">Wie viel kannst du verkaufen, ohne dass Steuern anfallen? Hier wird nichts gespeichert und nichts verkauft.</p>
        <label>Wertpapier<select id="dp-frei-papier" data-dp-frei="papier"><option value="">Bitte wählen…</option>${liste.map((x) => `<option value="${esc(x.key)}" ${x === p ? 'selected' : ''}>${esc(name(x))}</option>`).join('')}</select></label>
        ${p && p.klasse === 'FUND' ? `<label>Art des Fonds<select id="dp-frei-art" data-dp-frei="art"><option value="">Bitte wählen…</option>${window.Freibetrag.FONDSARTEN.map(([w, text]) => `<option value="${w}" ${w === frei.art ? 'selected' : ''}>${text}</option>`).join('')}</select></label>` : ''}
        ${feld('betrag', `Freistellungsauftrag bei ${esc(bank)}: noch frei (€)`, 'placeholder="z. B. 300"')}
        <div class="vb-paar">${feld('kurs', 'Aktueller Kurs (€)', 'placeholder="z. B. 98,50"')}${feld('gebuehr', 'Gebühr je Verkauf (€)', '')}</div>
        <div id="dp-ergebnis" role="status">${ergebnis(p)}</div>`, { attrs: klapp('frei'), klasse: 'dp-rechner' });
  }

  function ergebnis(p) {
    if (!p) return '';
    const [betrag, kurs, gebuehr] = [euro(frei.betrag), zahl(frei.kurs), frei.gebuehr.trim() ? zahl(frei.gebuehr) : 0];
    const falsch = [[frei.betrag, betrag], [frei.kurs, kurs], [frei.gebuehr, gebuehr]].some(([t, v]) => t.trim() && Number.isNaN(v));
    if (falsch) return '<p class="hint-warn">Bitte Zahlen eingeben, z. B. 98,50.</p>';
    if (p.klasse === 'FUND' && !frei.art) return '<p class="muted small">Wähle die Art des Fonds. Sie steht im Factsheet oder beim Wertpapier in der App deiner Bank.</p>';
    if (!(betrag > 0) || !(kurs > 0)) return '<p class="muted small">Trage den freien Betrag und den Kurs ein, dann siehst du das Ergebnis.</p>';
    const angaben = { kurs, gebuehr, steuerfrei: p.klasse === 'FUND' ? Number(frei.art) : 0 };
    const e = D.fuerFreibetrag(p.posten, betrag, angaben);
    if (!e) return '<p class="hint-warn">Der Einstand der ältesten Stücke ist nicht bekannt. Dafür lässt sich nichts ausrechnen.</p>';
    if (!e.stueck) return '<p class="hint-warn">Bei diesem Kurs bringt ein Verkauf keinen Gewinn. Der Freibetrag lässt sich mit diesem Wertpapier nicht nutzen.</p>';
    const ganze = Math.floor(e.stueck + 1e-9);
    const g = ganze && e.stueck - ganze > 1e-6 && D.verkauf(p.posten, ganze, angaben);
    const n = (v) => v.toLocaleString('de-DE', { maximumFractionDigits: 4 });
    const spalten = g && g.gewinn > 0 ? [e, g] : [e];
    // Fehlt nach einer Abspaltung der Einstand der neuen Stücke, kann der des alten Wertpapiers zu hoch sein.
    const offeneAbspaltung = D.rechnen(S.depot()).bestand.find((x) => x.accountId === p.accountId && x.ohneEinstand.some((o) => !o.eintrag && o.quellen.length));
    const reihe = (name, wert, klasse = '') => `<tr class="${klasse}"><th scope="row">${name}</th>${spalten.map((x) => `<td>${wert(x)}</td>`).join('')}</tr>`;
    return `${offeneAbspaltung ? `<p class="hint-warn">Bei „${esc(offeneAbspaltung.name)}“ fehlt der Einstand. Stammen die Stücke aus „${esc(p.name)}“, ist die Stückzahl hier zu hoch. Trage ihn zuerst ein.</p>` : ''}<p class="kr-fazit"><b class="pos">Bis zu ${n(e.stueck)} Stück</b> verkaufen${e.alles ? `. Danach sind noch ${money(betrag - e.zaehlt)} frei, mehr Gewinn steckt in diesem Wertpapier nicht.` : `, dann ist der Freibetrag bei dieser Bank aufgebraucht.`}</p>
        <table class="zeitraum-werte dp-werte">${spalten.length > 1 ? '<thead><tr><td></td><th scope="col">Genau</th><th scope="col">Ganze Stück</th></tr></thead>' : ''}<tbody>
          ${reihe('Stück', (x) => n(x.stueck))}
          ${reihe('Erlös nach Gebühr', (x) => money(x.erloes))}
          ${reihe('Einstand', (x) => money(x.einstand))}
          ${reihe('Gewinn', (x) => money(x.gewinn))}
          ${reihe('Zählt für den Freibetrag', (x) => money(x.zaehlt), 'saldo')}
        </tbody></table>
        <p class="muted small">Schätzung, es gilt die Abrechnung der Bank. Lass etwas Abstand, der Kurs kann sich bis zum Verkauf ändern. Schon versteuerte Vorabpauschalen und Verluste aus früheren Verkäufen kennt die App nicht. Sie senken, was zählt.</p>`;
  }

  function freiEingabe(el) {
    const k = el.dataset.dpFrei;
    frei[k] = el.value;
    if (k === 'papier') {
      const neu = D.rechnen(S.depot()).bestand.find((x) => x.key === el.value);
      const w = neu && D.bewerten(neu, S.kurse());
      Object.assign(frei, { kurs: w ? String(w.kurs).replace('.', ',') : '', art: neu ? freibetrag.fondsart(D.kursId(neu)) : '', betrag: (neu && freibetrag.fuerKonto(neu.accountId)) || '' }); // gehören zum vorigen Wertpapier und seiner Bank
      offen.add('frei'); // 'toggle' kommt erst nach dem Aufklappen
      const y = window.scrollY;
      render();
      stehenBleiben(y);
      document.getElementById('dp-frei-papier').focus({ preventScroll: true });
      return;
    }
    const p = D.rechnen(S.depot()).bestand.find((x) => x.key === frei.papier);
    document.getElementById('dp-ergebnis').innerHTML = ergebnis(p);
  }

  // ---------- Doppelt gezählte Überweisungen ----------
  function doppeltHinweis(bank) {
    const konto = kontoVon(bank);
    const liste = konto ? D.doppelt(S.transactions(), konto.id) : [];
    if (!liste.length) return '';
    const gruppen = new Map();
    for (const t of liste) {
      const key = t.ruleId && S.rule(t.ruleId).category === t.category ? `regel:${t.ruleId}` : `umsatz:${t.id}`;
      if (!gruppen.has(key)) gruppen.set(key, []);
      gruppen.get(key).push(t);
    }
    return `<section class="hint-warn dp-doppelt"><p><b>Vermutlich doppelt gezählt:</b> ${anzahl(liste.length, 'Überweisung', 'Überweisungen')} zwischen deinen Konten und ${bank.name}. Weil jetzt jeder Kauf einzeln zählt, gehören sie in die Kategorie „${window.Kategorien.UMBUCHUNG}“.</p>
      <ul>${[...gruppen].slice(0, 5).map(([key, g]) => `<li><span><b>${esc(g[0].merchant || g[0].raw)}</b><br>${g.length > 1 ? `${g.length}×, zuletzt ` : ''}${esc(dateDE(g[0].date))}, ${money(g[0].amount)}, zählt als „${esc(g[0].category)}“</span><button class="btn" type="button" data-dp="aendern" data-ziel="${esc(key)}">${key.startsWith('regel:') ? 'Regel ändern' : 'Ändern'}</button></li>`).join('')}</ul>
      ${gruppen.size > 5 ? `<p>${gruppen.size - 5} weitere folgen, wenn diese geändert sind.</p>` : ''}</section>`;
  }

  // ---------- Import ----------
  async function importieren(text) {
    const bank = BANKEN.find((b) => b.erkennt(text));
    const datei = bank.modul.lesen(text);
    await S.aktualisieren(); // vielleicht wurde auf einem anderen Gerät schon importiert
    const konto = kontoVon(bank);
    const alteUmsaetze = konto ? S.transactions().filter((t) => t.accountId === konto.id) : [];
    const alteBuchungen = konto ? S.depot().filter((b) => b.accountId === konto.id) : [];
    const umsaetze = T.neue(datei.umsaetze, alteUmsaetze);
    let buchungen = T.neue(datei.depot, alteBuchungen);
    // Steht die Art eines Wertpapiers nicht in der Datei, gilt die schon bekannte. Neue lassen sich im Fenster ändern.
    const bekannt = new Map(datei.klasseGeraten ? S.depot().filter((b) => b.klasse).map((b) => [b.isin, b.klasse]) : []);
    buchungen = buchungen.map((b) => (bekannt.has(b.isin) ? { ...b, klasse: bekannt.get(b.isin) } : b));
    const neuePapiere = datei.klasseGeraten ? [...new Map(buchungen.filter((b) => !bekannt.has(b.isin)).map((b) => [b.isin, b])).values()].sort((a, b) => a.name.localeCompare(b.name, 'de')) : [];
    const schonDa = datei.umsaetze.length - umsaetze.length;
    const ueberweisungen = umsaetze.filter((t) => t.vorschlag === window.Kategorien.UMBUCHUNG).length;
    // Kategorien können umbenannt oder gelöscht sein, dann bleibt der Umsatz offen.
    const mitKategorie = (alsUmbuchung) => umsaetze.map(({ vorschlag, ...t }) => {
      const passt = vorschlag && S.categories().includes(vorschlag) && (alsUmbuchung || vorschlag !== window.Kategorien.UMBUCHUNG);
      return passt ? { ...t, category: vorschlag } : t;
    });
    const bestand = D.rechnen([...alteBuchungen, ...buchungen.map((b) => ({ ...b, accountId: konto && konto.id }))]).bestand;
    // In der Datei steht kein Kontostand. Reicht sie bis zur Eröffnung zurück, ist er die Summe aller Buchungen.
    const alle = [...alteUmsaetze, ...umsaetze];
    const ohneStand = alle.length > 0 && !(konto && (konto.staende || []).length);
    const stand = { datum: alle.reduce((a, t) => (t.date > a ? t.date : a), ''), betrag: Math.round(alle.reduce((s, t) => s + t.amount, 0) * 100) / 100 };

    const zeigen = (alsUmbuchung) => {
      const liste = mitKategorie(alsUmbuchung).map((t) => S.mitRegeln(t));
      const ohne = liste.filter((t) => !t.category).length;
      return `${ohne ? `<p class="small">${anzahl(ohne, 'Umsatz steht', 'Umsätze stehen')} danach unter „Prüfen“.</p>` : ''}
        <ul class="import-list">${liste.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).map((t) => `<li><span>${esc(dateDE(t.date))} · ${esc(t.merchant || t.raw)}<br><span class="muted small">${esc(t.category || window.Kategorien.OHNE)}</span></span><span class="tx-amount ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</span></li>`).join('')}</ul>`;
    };
    const antwort = dialog(`${bank.name} importieren`, `
      <p><b>${anzahl(umsaetze.length, 'Umsatz', 'Umsätze')} und ${anzahl(buchungen.length, 'Depot-Buchung', 'Depot-Buchungen')} neu</b>${schonDa ? `, ${anzahl(schonDa, 'Umsatz', 'Umsätze')} schon vorhanden` : ''}</p>
      <p class="small">Danach im Depot: ${anzahl(bestand.length, 'Wertpapier', 'Wertpapiere')}</p>
      ${datei.unlesbar.length ? `<p class="neg small">Nicht lesbar und ausgelassen: Zeile ${esc(datei.unlesbar.slice(0, 10).join(', '))}${datei.unlesbar.length > 10 ? ' …' : ''}</p>` : ''}
      ${datei.ausgelassen && datei.ausgelassen.size ? `<p class="muted small">Nicht ausgeführt und deshalb ausgelassen: ${esc([...datei.ausgelassen].map(([t, n]) => `${t} (${n})`).join(', '))}</p>` : ''}
      ${datei.umzug ? `<p class="muted small">${anzahl(datei.umzug, 'Wertpapier ist', 'Wertpapiere sind')} aus- und wieder eingebucht worden, z. B. beim Umzug des Depots. Das zählt nicht als Verkauf, der Einstand bleibt.</p>` : ''}
      ${datei.unbekannt.size ? `<p class="hint-warn">Diese Buchungsarten kennt die App noch nicht: ${esc([...datei.unbekannt].map(([t, n]) => `${t} (${n})`).join(', '))}. Geldbewegungen daraus stehen unter „Prüfen“, im Depot fehlen sie.</p>` : ''}
      ${ohneStand ? `<label class="dp-haken"><input type="checkbox" name="stand"><span>Der Kontostand am ${esc(dateDE(stand.datum))} war <b>${money(stand.betrag)}</b>. Nur anhaken, wenn das zu ${bank.name} passt.</span></label>` : ''}
      ${ueberweisungen ? `<label class="dp-haken"><input type="checkbox" name="umbuchung" checked><span>${anzahl(ueberweisungen, 'Ein- oder Auszahlung', 'Ein- und Auszahlungen')} als „${window.Kategorien.UMBUCHUNG}“ zählen, also als Überweisung zwischen eigenen Konten.</span></label>` : ''}
      ${neuePapiere.length ? `<p class="small"><b>Aktie oder ETF?</b> Das steht nicht in der Datei, die App schätzt es nach dem Namen. Bitte prüfe es, für den Freibetrag macht es einen Unterschied.</p>
        <ul class="import-list dp-arten">${neuePapiere.map((p, i) => `<li><span>${esc(p.name)}<br><span class="muted small">${esc(p.isin)}</span></span><select name="art${i}" aria-label="Art von ${esc(p.name)}">${['STOCK', 'FUND', 'BOND', 'CRYPTO', 'DERIVATIVE'].map((k) => `<option value="${k}" ${k === p.klasse ? 'selected' : ''}>${KLASSEN[k]}</option>`).join('')}</select></li>`).join('')}</ul>` : ''}
      <div id="depot-vorschau">${zeigen(true)}</div>`, 'Importieren');
    const form = document.querySelector('dialog form');
    const nichtsNeu = !umsaetze.length && !buchungen.length;
    form.addEventListener('change', (e) => {
      if (e.target.name === 'umbuchung') form.querySelector('#depot-vorschau').innerHTML = zeigen(e.target.checked);
      if (e.target.name === 'stand') form.querySelector('[value=ok]').disabled = nichtsNeu && !e.target.checked;
    });
    form.querySelector('[value=ok]').disabled = nichtsNeu;
    const fd = await antwort;
    if (!fd) return;
    const arten = new Map(neuePapiere.map((p, i) => [p.isin, fd.get(`art${i}`)]));
    buchungen = buchungen.map((b) => (arten.has(b.isin) ? { ...b, klasse: arten.get(b.isin) } : b));
    await S.importieren(konto ? { id: konto.id } : datei.konto, mitKategorie(fd.has('umbuchung')), fd.has('stand') ? [stand] : [], buchungen);
    toast(`${anzahl(umsaetze.length, 'Umsatz', 'Umsätze')} und ${anzahl(buchungen.length, 'Depot-Buchung', 'Depot-Buchungen')} importiert.`);
  }

  async function entfernen(id) {
    const bank = BANKEN.find((b) => kontoVon(b) && kontoVon(b).id === id);
    if (!bank) return;
    const konto = kontoVon(bank);
    const n = S.transactions().filter((t) => t.accountId === konto.id).length;
    const text = `<p>Das löscht das Konto „${esc(konto.name)}“ mit ${anzahl(n, 'Umsatz', 'Umsätzen')} und ${anzahl(S.depot().filter((b) => b.accountId === konto.id).length, 'Depot-Buchung', 'Depot-Buchungen')} aus dieser App, auch die von Hand geänderten Kategorien. Bei ${bank.name} ändert sich nichts.</p><p class="muted small">Es gilt für euch beide. Danach lässt sich die Datei neu importieren.</p>`;
    if (await dialog(`${bank.name} entfernen?`, text, 'Entfernen')) tun(null, async () => { await S.kontoEntfernen(konto.id); toast(`${bank.name} entfernt.`); });
  }

  async function freibetragKlick(el) {
    if (el.dataset.fb === 'pausch') { await freibetrag.pauschbetrag(); return; }
    if (!await (el.dataset.fb === 'fonds' ? freibetrag.fondsFestlegen() : freibetrag.bearbeiten(el.dataset.id || null, depots()))) return;
    // Der Rechner arbeitet mit dem neuen Rest weiter.
    const p = D.rechnen(S.depot()).bestand.find((x) => x.key === frei.papier);
    if (!p) return;
    const y = window.scrollY;
    frei.betrag = freibetrag.fuerKonto(p.accountId) || '';
    render();
    stehenBleiben(y);
  }

  function klick(el) {
    if (el.dataset.fb) freibetragKlick(el);
    if (el.dataset.dp === 'waehlen') {
      const y = window.scrollY;
      const { id } = el.dataset;
      gewaehlt = id === gewaehlt ? '' : id;
      monat = null; // jedes Depot beginnt woanders
      render();
      stehenBleiben(y);
      if (id) document.querySelector(`[data-dp=waehlen][data-id="${CSS.escape(id)}"]`).focus({ preventScroll: true });
    }
    krypto.klick(el.dataset.dp, el.dataset.id);
    if (el.dataset.dp === 'kurse') kurseEintragen();
    if (el.dataset.dp === 'abrufen') abrufen();
    if (el.dataset.dp === 'dienst') dienstEinrichten();
    if (el.dataset.dp === 'umdrehen') sortieren(reihenfolge().k, !reihenfolge().um);
    if (el.dataset.dp === 'erledigt') erledigen(el.dataset.id);
    if (el.dataset.dp === 'einstand') einstandEintragen(el.dataset.id, el.dataset.zu);
    if (el.dataset.dp === 'entfernen') entfernen(el.dataset.id);
    if (el.dataset.dp === 'aendern') {
      const [art, ...rest] = el.dataset.ziel.split(':');
      (art === 'regel' ? editRule : editTx)(rest.join(':'));
    }
  }
  function umschalten(el) { if (el.open) offen.add(el.dataset.dpOffen); else offen.delete(el.dataset.dpOffen); }

  return { html, erkennt: (text) => BANKEN.some((b) => b.erkennt(text)), werte, waehlen: (id) => { gewaehlt = id; monat = null; }, importieren, sortieren: (k) => sortieren(k, null), klick, eingabe, freiEingabe, umschalten, vonSelbst, vergessen: () => { offen.clear(); krypto.vergessen(); versucht = meldung = ''; frei = leer(); gewaehlt = ''; monat = bild = null; } };
};
