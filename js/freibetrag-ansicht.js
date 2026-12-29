// Karte „Freibetrag“ auf der Seite „Depot“, gerechnet wird in freibetrag.js. h: Helfer aus app.js
window.FreibetragAnsicht = function (h) {
  const { S, esc, money, money0, dateDE, dialog, tun, toast, stehenBleiben } = h;
  const F = window.Freibetrag;
  const Z = window.Zeitraum;
  const euro = (t) => window.Verbrauch.zahl(t, true);
  const jahr = () => Z.heute().slice(0, 4);
  const zeigen = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2, useGrouping: false });

  const ereignisse = () => [...window.Depot.rechnen(S.depot()).fuerSteuer, ...F.zinsen(S.transactions())];
  const uebersicht = () => F.uebersicht(S.freibetraege(), jahr(), ereignisse());
  const fondsart = (id) => uebersicht().fondsart[id] || '';

  // Was bei der Bank dieses Depots noch frei ist, null ohne Eintrag
  function fuerKonto(kontoId) {
    const b = uebersicht().banken.find((x) => x.kontoId === kontoId);
    return b ? zeigen(b.frei) : null;
  }

  // Bis wann Buchungen dieses Kontos in der App sind
  const letzte = (id) => [...S.depot(), ...S.transactions()].reduce((d, x) => (x.accountId === id && x.date > d ? x.date : d), '');
  function zeileText(b) {
    const bis = b.kontoId && letzte(b.kontoId);
    const von = `${money(b.verbraucht)} von ${money(b.auftrag)}`;
    if (bis && bis > b.stand) return `${von}, Buchungen bis ${esc(dateDE(bis))}`;
    return b.stand ? `${von}, Stand ${esc(dateDE(b.stand))}` : `Auftrag ${money(b.auftrag)}, Verbrauch ${jahr()} fehlt noch`;
  }

  // Woraus der Verbrauch besteht. Minus heißt, dass Verluste ihn senken.
  function rechnung(b, klapp) {
    if (!b.kontoId || !letzte(b.kontoId)) return '';
    const zeile = (name, v) => `<tr><th scope="row">${name}</th><td>${money(v)}</td></tr>`;
    const a = b.alles;
    return `<details class="hilfe" ${klapp(`fb-${b.id}`)}><summary>Berechnung ${esc(b.bank)}</summary>
        <table class="zeitraum-werte"><tbody>
          ${zeile('Gewinne mit Aktien', a.aktien)}${zeile('Gewinne mit Fonds und anderem', a.andere)}${zeile('Dividenden', a.dividenden)}${zeile('Zinsen', a.zinsen)}
          ${zeile(`<b>${jahr()} selbst gerechnet</b>`, a.zaehlt)}
          ${b.stand ? `${zeile(`Laut Bank am ${esc(dateDE(b.stand))}`, b.laut)}${zeile('Danach dazugekommen', b.danach)}` : ''}
        </tbody></table>
        ${a.aktien < 0 ? '<p class="muted small">Verluste mit Aktien zählen nur gegen Gewinne mit Aktien, deshalb senken sie den Rest nicht.</p>' : ''}
        ${b.stand && Math.abs(b.laut - b.bisStand) >= 1 ? `<p class="muted small">Bis zum ${esc(dateDE(b.stand))} kommt die App selbst auf ${money(b.bisStand)}, die Bank auf ${money(b.laut)}. Es gilt die Zahl der Bank.</p>` : ''}
        ${a.unbekannt.size ? `<p class="hint-warn">Nicht enthalten, weil der Einstand fehlt: ${esc([...a.unbekannt].join(', '))}.</p>` : ''}
        <p class="muted small">Alle Beträge vor Steuern, bei Fonds nur der steuerpflichtige Teil. Krypto zählt nicht dazu. Verluste aus früheren Jahren und die Vorabpauschale für Fonds kennt die App nicht. Maßgeblich ist die Zahl der Bank.</p></details>`;
  }

  function html(konten, klapp) {
    const u = uebersicht();
    const kopf = `<p class="muted small">Freibetrag ${jahr()}</p>`;
    if (!u.banken.length) {
      return `<section class="verlauf kr-karte fb-karte" aria-label="Freibetrag">${kopf}
        <p>Trage deine Freistellungsaufträge ein, dann siehst du, was noch frei ist. Der Rechner unten übernimmt den Rest.</p>
        <button class="btn btn-breit" type="button" data-fb="neu">Bank eintragen</button></section>`;
    }
    const anteil = Math.min(100, (u.verbraucht / Math.max(1, u.auftrag)) * 100).toFixed(1);
    const ohneAuftrag = u.pausch - u.auftrag;
    const ohneArt = [...new Set(u.banken.flatMap((b) => [...b.alles.ohneArt.values()]))];
    return `<section class="verlauf kr-karte fb-karte" aria-label="Freibetrag">${kopf}
        <p class="kr-gross">${money(u.frei)} <span class="fb-frei">noch frei</span></p>
        <div class="fb-balken" aria-hidden="true"><span data-stil="width:${anteil}%"></span></div>
        <p class="muted small">${money(u.verbraucht)} von ${money(u.auftrag)} verbraucht</p>
        <ul class="fb-banken">${u.banken.map((b) => `<li><button type="button" data-fb="aendern" data-id="${esc(b.id)}" aria-label="${esc(b.bank)} ändern"><span><b>${esc(b.bank)}</b><br><span class="muted small">${zeileText(b)}</span></span><span class="fb-wert"><b>${money(b.frei)}</b><br><span class="muted small">frei</span></span></button></li>`).join('')}</ul>
        ${u.banken.filter((b) => b.drueber > 0).map((b) => `<p class="hint-warn">Bei ${esc(b.bank)} liegen die Erträge ${money(b.drueber)} über dem Auftrag. Darauf behält die Bank Steuern ein.</p>`).join('')}
        ${ohneArt.length ? `<p class="hint-warn">Art des Fonds fehlt: ${esc(ohneArt.join(', '))}. Bis dahin zählen Erträge daraus voll, oft ist ein Teil steuerfrei.</p><button class="btn btn-breit" type="button" data-fb="fonds">Art des Fonds festlegen</button>` : ''}
        ${u.banken.map((b) => rechnung(b, klapp)).join('')}
        ${ohneAuftrag < 0 ? `<p class="hint-warn">Deine Aufträge ergeben zusammen ${money(u.auftrag)}. Erlaubt sind ${money0(u.pausch)}.</p>` : ohneAuftrag > 0 ? `<p class="muted small">Für ${money(ohneAuftrag)} vom Pauschbetrag gibt es hier keinen Auftrag.</p>` : ''}
        <button class="btn btn-breit" type="button" data-fb="neu">Weitere Bank eintragen</button>
        <div class="dp-kursknoepfe"><button class="link link-edit" type="button" data-fb="pausch">Pauschbetrag: ${money0(u.pausch)}</button>${fonds().length && !ohneArt.length ? '<button class="link link-edit" type="button" data-fb="fonds">Art der Fonds</button>' : ''}</div>
      </section>`;
  }

  // Fonds im Bestand und solche mit Erträgen in diesem Jahr: [id, Name]
  function fonds() {
    const d = window.Depot.rechnen(S.depot());
    return [...new Map([...d.bestand.map((p) => ({ id: window.Depot.kursId(p), name: p.name, klasse: p.klasse })), ...d.fuerSteuer.filter((x) => x.date.startsWith(jahr()))].filter(F.istFonds).map((x) => [x.id, x.name]))];
  }
  async function fondsFestlegen() {
    const eintrag = S.freibetraege().find((x) => x.fondsart);
    const alt = eintrag ? eintrag.fondsart : {};
    const liste = fonds();
    const neuDabei = new Map(liste.filter(([id]) => !alt[id]).map(([id, name]) => [id, F.vorschlag(name)]).filter(([, w]) => w));
    const fd = await dialog('Art der Fonds', `<p class="muted small">Davon hängt ab, welcher Teil der Erträge steuerfrei ist (§ 20 Investmentsteuergesetz). Die Art steht im Factsheet oder beim Wertpapier in der App deiner Bank.</p>
      ${neuDabei.size ? '<p class="hint-warn">Wo „Vorschlag“ steht, hat die App die Art nur nach dem Namen geschätzt. Bitte prüfe sie, mit „Speichern“ gilt sie.</p>' : ''}
      ${liste.map(([id, name], i) => `<label>${esc(name)}${neuDabei.has(id) ? ' · Vorschlag' : ''}<select name="f${i}"><option value="">Weiß ich nicht</option>${F.FONDSARTEN.map(([w, text]) => `<option value="${w}" ${(alt[id] || neuDabei.get(id)) === w ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`).join('')}`, 'Speichern');
    if (!fd) return false;
    const neu = { ...alt };
    liste.forEach(([id], i) => { const w = fd.get(`f${i}`); if (w) neu[id] = w; else delete neu[id]; });
    await sichern(() => S.freibetragSpeichern(eintrag ? eintrag.id : null, { fondsart: neu }), 'Art der Fonds gespeichert.');
    return true;
  }

  async function bearbeiten(id, konten) {
    const alle = S.freibetraege();
    const e = id && alle.find((x) => x.id === id);
    const j = jahr();
    const w = e ? F.imJahr(e, j) : null; // ohne Ereignisse: nur, was eingetragen ist
    const vergeben = new Set(alle.filter((x) => x.jahre && x !== e).map((x) => x.kontoId).filter(Boolean));
    const da = new Set(konten.map((k) => k.id));
    const frei = [...konten, ...S.accounts().filter((a) => a.type !== 'cash' && !da.has(a.id))].filter((k) => !vergeben.has(k.id));
    const antwort = dialog(e ? `${e.bank} ${j}` : `Freistellungsauftrag ${j}`, `
      <label>Gehört zum Konto oder Depot<select name="konto">${frei.map((k) => `<option value="${esc(k.id)}" ${e && e.kontoId === k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}<option value="" ${(e && !e.kontoId) || !frei.length ? 'selected' : ''}>Bank ohne Konto in dieser App</option></select></label>
      <label>Name der Bank<input name="bank" autocomplete="off" maxlength="60" value="${esc(e ? e.bank : frei.length ? frei[0].name : '')}" required></label>
      <label>Freistellungsauftrag (€)<input name="auftrag" inputmode="decimal" autocomplete="off" value="${w ? zeigen(w.auftrag) : ''}" placeholder="z. B. 500" required></label>
      <div class="vb-paar"><label>Verbraucht (€)<input name="verbraucht" inputmode="decimal" autocomplete="off" value="${w && w.stand ? zeigen(w.laut) : ''}" placeholder="z. B. 180"></label>
      <label>Stand<input name="stand" type="date" min="${j}-01-01" max="${Z.heute()}" value="${w && w.stand ? w.stand : Z.heute()}"></label></div>
      <p class="muted small">Beide Beträge zeigt dir die Bank beim Freistellungsauftrag. Zinsen, Dividenden und Verkäufe nach dem Stand rechnet die App aus deinen importierten Buchungen dazu. Lässt du „Verbraucht“ leer, rechnet sie das ganze Jahr selbst.</p>
      <p class="neg small" id="fb-fehler" role="alert"></p>`, 'Speichern', [e && ['weg', 'Bank entfernen', 'btn-danger']]);
    const form = document.querySelector('dialog form');
    form.elements.konto.addEventListener('change', () => {
      const k = frei.find((x) => x.id === form.elements.konto.value);
      const namen = frei.map((x) => x.name);
      if (k) form.elements.bank.value = k.name; else if (namen.includes(form.elements.bank.value)) form.elements.bank.value = '';
    });
    // Eine neue Zahl der Bank ist von heute.
    form.elements.verbraucht.addEventListener('input', () => { form.elements.stand.value = Z.heute(); });
    form.addEventListener('submit', (ev) => {
      const [a, v] = [euro(form.elements.auftrag.value), form.elements.verbraucht.value.trim() ? euro(form.elements.verbraucht.value) : 0];
      const fehler = Number.isNaN(a) || Number.isNaN(v) ? 'Bitte Zahlen eingeben, z. B. 180,50.' : v > a ? 'Verbraucht sein kann höchstens der ganze Auftrag.' : !form.elements.stand.value ? 'Bitte ein Datum für den Stand wählen.' : '';
      form.querySelector('#fb-fehler').textContent = fehler;
      if (fehler) ev.preventDefault();
    });
    const fd = await antwort;
    if (!fd) return false;
    if (fd === 'weg') {
      await sichern(() => S.freibetragLoeschen(id), 'Bank entfernt.');
      return true;
    }
    const laut = fd.get('verbraucht').trim();
    const werte = { bank: fd.get('bank').trim(), kontoId: fd.get('konto'), jahre: { ...(e ? e.jahre : {}), [j]: { auftrag: euro(fd.get('auftrag')), verbraucht: laut ? euro(laut) : 0, stand: laut ? fd.get('stand') : '' } } };
    await sichern(() => S.freibetragSpeichern(id, werte), 'Freibetrag gespeichert.');
    return true;
  }

  async function pauschbetrag() {
    const alt = S.freibetraege().find((x) => x.pausch);
    const jetzt = alt ? alt.pausch : 1000;
    const fd = await dialog('Sparer-Pauschbetrag', `<label>Es gilt<select name="pausch"><option value="1000" ${jetzt === 1000 ? 'selected' : ''}>1.000 € für eine Person</option><option value="2000" ${jetzt === 2000 ? 'selected' : ''}>2.000 € bei gemeinsamer Steuererklärung</option></select></label>
      <p class="muted small">Quelle: § 20 Abs. 9 Einkommensteuergesetz. Alle Aufträge zusammen dürfen nicht höher sein.</p>`, 'Speichern');
    if (fd) await sichern(() => S.freibetragSpeichern(alt ? alt.id : null, { pausch: Number(fd.get('pausch')) }), 'Gespeichert.');
  }

  async function sichern(fn, text) {
    const y = window.scrollY;
    await tun(null, async () => { await fn(); toast(text); });
    stehenBleiben(y);
  }

  return { html, fuerKonto, fondsart, fondsFestlegen, bearbeiten, pauschbetrag };
};
