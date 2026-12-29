// Karte „Freibetrag“ auf der Seite „Depot“, gerechnet wird in freibetrag.js. h: Helfer aus app.js
window.FreibetragAnsicht = function (h) {
  const { S, esc, money, money0, dateDE, dialog, tun, toast, stehenBleiben } = h;
  const F = window.Freibetrag;
  const Z = window.Zeitraum;
  const euro = (t) => window.Verbrauch.zahl(t, true);
  const jahr = () => Z.heute().slice(0, 4);
  const zeigen = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2, useGrouping: false });

  // Was bei der Bank dieses Depots noch frei ist, null ohne Eintrag
  function fuerKonto(kontoId) {
    const b = F.uebersicht(S.freibetraege(), jahr()).banken.find((x) => x.kontoId === kontoId);
    return b ? zeigen(b.frei) : null;
  }

  function html(konten) {
    const u = F.uebersicht(S.freibetraege(), jahr());
    const kopf = `<p class="muted small">Freibetrag ${jahr()}</p>`;
    if (!u.banken.length) {
      return `<section class="verlauf kr-karte fb-karte" aria-label="Freibetrag">${kopf}
        <p>Trage deine Freistellungsaufträge ein, dann siehst du, was noch frei ist. Der Rechner unten übernimmt den Rest.</p>
        <button class="btn btn-breit" type="button" data-fb="neu">Bank eintragen</button></section>`;
    }
    const anteil = Math.min(100, (u.verbraucht / Math.max(1, u.auftrag)) * 100).toFixed(1);
    const ohneAuftrag = u.pausch - u.auftrag;
    return `<section class="verlauf kr-karte fb-karte" aria-label="Freibetrag">${kopf}
        <p class="kr-gross">${money(u.frei)} <span class="fb-frei">noch frei</span></p>
        <div class="fb-balken" aria-hidden="true"><span data-stil="width:${anteil}%"></span></div>
        <p class="muted small">${money(u.verbraucht)} von ${money(u.auftrag)} verbraucht</p>
        <ul class="fb-banken">${u.banken.map((b) => `<li><button type="button" data-fb="aendern" data-id="${esc(b.id)}" aria-label="${esc(b.bank)} ändern"><span><b>${esc(b.bank)}</b><br><span class="muted small">${b.stand ? `${money(b.verbraucht)} von ${money(b.auftrag)}, Stand ${esc(dateDE(b.stand))}` : `Auftrag ${money(b.auftrag)}, Verbrauch ${jahr()} fehlt noch`}</span></span><span class="fb-wert"><b>${money(b.frei)}</b><br><span class="muted small">frei</span></span></button></li>`).join('')}</ul>
        ${ohneAuftrag < 0 ? `<p class="hint-warn">Deine Aufträge ergeben zusammen ${money(u.auftrag)}. Erlaubt sind ${money0(u.pausch)}.</p>` : ohneAuftrag > 0 ? `<p class="muted small">Für ${money(ohneAuftrag)} vom Pauschbetrag gibt es hier keinen Auftrag.</p>` : ''}
        <button class="btn btn-breit" type="button" data-fb="neu">Weitere Bank eintragen</button>
        <div class="dp-kursknoepfe"><button class="link link-edit" type="button" data-fb="pausch">Pauschbetrag: ${money0(u.pausch)}</button></div>
      </section>`;
  }

  async function bearbeiten(id, konten) {
    const alle = S.freibetraege();
    const e = id && alle.find((x) => x.id === id);
    const j = jahr();
    const w = e ? F.imJahr(e, j) : null;
    const vergeben = new Set(alle.filter((x) => x.jahre && x !== e).map((x) => x.kontoId).filter(Boolean));
    const frei = konten.filter((k) => !vergeben.has(k.id));
    const antwort = dialog(e ? `${e.bank} ${j}` : `Freistellungsauftrag ${j}`, `
      <label>Gehört zum Depot<select name="konto">${frei.map((k) => `<option value="${esc(k.id)}" ${e && e.kontoId === k.id ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}<option value="" ${(e && !e.kontoId) || !frei.length ? 'selected' : ''}>Andere Bank ohne Depot hier</option></select></label>
      <label>Name der Bank<input name="bank" autocomplete="off" maxlength="60" value="${esc(e ? e.bank : frei.length ? frei[0].name : '')}" required></label>
      <label>Freistellungsauftrag (€)<input name="auftrag" inputmode="decimal" autocomplete="off" value="${w ? zeigen(w.auftrag) : ''}" placeholder="z. B. 500" required></label>
      <label>Davon ${j} schon verbraucht (€)<input name="verbraucht" inputmode="decimal" autocomplete="off" value="${w && w.stand ? zeigen(w.verbraucht) : ''}" placeholder="z. B. 180" required></label>
      <p class="muted small">Beide Zahlen zeigt dir die Bank beim Freistellungsauftrag. Zinsen, Dividenden und Verkäufe sind darin schon enthalten. Trage neue Zahlen ein, wenn etwas dazugekommen ist.</p>
      <p class="neg small" id="fb-fehler" role="alert"></p>`, 'Speichern', [e && ['weg', 'Bank entfernen', 'btn-danger']]);
    const form = document.querySelector('dialog form');
    form.elements.konto.addEventListener('change', () => {
      const k = frei.find((x) => x.id === form.elements.konto.value);
      const namen = frei.map((x) => x.name);
      if (k) form.elements.bank.value = k.name; else if (namen.includes(form.elements.bank.value)) form.elements.bank.value = '';
    });
    form.addEventListener('submit', (ev) => {
      const [a, v] = [euro(form.elements.auftrag.value), euro(form.elements.verbraucht.value)];
      const fehler = Number.isNaN(a) || Number.isNaN(v) ? 'Bitte Zahlen eingeben, z. B. 180,50.' : v > a ? 'Verbraucht sein kann höchstens der ganze Auftrag.' : '';
      form.querySelector('#fb-fehler').textContent = fehler;
      if (fehler) ev.preventDefault();
    });
    const fd = await antwort;
    if (!fd) return false;
    if (fd === 'weg') {
      await sichern(() => S.freibetragLoeschen(id), 'Bank entfernt.');
      return true;
    }
    const werte = { bank: fd.get('bank').trim(), kontoId: fd.get('konto'), jahre: { ...(e ? e.jahre : {}), [j]: { auftrag: euro(fd.get('auftrag')), verbraucht: euro(fd.get('verbraucht')), stand: Z.heute() } } };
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

  return { html, fuerKonto, bearbeiten, pauschbetrag };
};
