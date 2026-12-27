// Auswertung „Kredit“: Ansicht und Formulare zu kredit.js.
// h: Helfer aus app.js (esc, money, dialog, tun, …)
window.KreditAnsicht = function (h) {
  const { S, esc, money, money0, dateDE, monthLabel, dialog, tun, toast } = h;
  const R = window.Kredit;
  const Z = window.Zeitraum;
  const zahl = (t) => window.Verbrauch.zahl(t, true); // „250.000“ sind Euro, kein Komma

  let gewaehlt = ''; // id des Kredits, leer = der erste
  let tag = ''; // am Regler oder im Datumsfeld gewählter Tag, leer = heute
  let bild = null; // was das Diagramm gerade zeigt, damit der Regler nur Punkte und Zahlen verschiebt
  let probe = leer(); // „Durchspielen“, wird nie gespeichert
  let jahrOffen = ''; // im Tilgungsplan aufgeklapptes Jahr
  const offen = new Set(); // aufgeklappte Abschnitte
  function leer() { return { betrag: '', datum: Z.heute(), jedes: '', rate: '' }; }

  const kredite = () => [...S.kredite()].sort((a, b) => (a.auszahlung < b.auszahlung ? -1 : 1) || a.name.localeCompare(b.name, 'de'));
  const aktuell = () => S.kredite().find((k) => k.id === gewaehlt) || kredite()[0];
  const fuerFeld = (v) => (v === undefined || v === null || v === '' ? '' : v.toLocaleString('de-DE', { maximumFractionDigits: 3 }));
  const prozent = (v) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} %`;
  const monatName = (d) => monthLabel(d.slice(0, 7));
  function dauer(n) {
    const [j, m] = [Math.floor(n / 12), n % 12];
    return [j && `${j} ${j === 1 ? 'Jahr' : 'Jahre'}`, m && `${m} ${m === 1 ? 'Monat' : 'Monate'}`].filter(Boolean).join(', ') || 'unter 1 Monat';
  }
  // Wer wann in Rente geht, der Früheste zuerst
  const renten = () => S.personen().map((p) => ({ p, ab: R.renteAb(p) })).sort((a, b) => (a.ab < b.ab ? -1 : 1));
  const alterText = (p) => `${p.jahre}${p.monate ? ` Jahren und ${p.monate} ${p.monate === 1 ? 'Monat' : 'Monaten'}` : ''}`;
  const zeile = (name, wert, klasse = '', farbe = '') => `<tr class="${klasse}"><th scope="row">${name}</th><td class="${farbe}">${wert}</td></tr>`;

  // ---------- Ansicht ----------
  function html() {
    const alle = kredite();
    if (!alle.length) {
      return `<p>Hier siehst du, wie viel von deinem Hauskredit an jedem Tag noch offen ist, und kannst Sondertilgungen durchspielen.</p>
        <p class="muted">Du brauchst Kreditsumme, Auszahlung, Sollzins und Anfangstilgung aus dem Kreditvertrag.</p>
        <button class="btn btn-primary btn-breit" type="button" data-kr="neu">Kredit anlegen</button>`;
    }
    const k = aktuell();
    const p = R.plan(k);
    return `${alle.length > 1 ? wahl(alle, k) : ''}
      ${heuteKarte(k, p)}
      <section class="verlauf kr-karte" id="kr-verlauf" aria-label="Restschuld im Verlauf">${verlauf(k, p)}</section>
      ${probeKarte(k)}
      ${sonderKarte(k, p)}
      ${plan(p)}
      ${standKarte(k, p)}
      <button class="btn" type="button" data-kr="neu">+ Weiterer Kredit</button>
      <p class="muted small">Gerechnet mit 30 Zinstagen je Monat, wie bei Hauskrediten üblich. Kleine Abweichungen zum Kontoauszug der Bank sind möglich. Nichts davon zählt als Ausgabe, die Raten stehen schon bei den Umsätzen.</p>`;
  }

  function wahl(alle, k) {
    const heute = Z.heute();
    const reste = alle.map((x) => R.rest(x, R.plan(x), heute));
    return `<ul class="tx-list kr-karte">${alle.map((x, i) => `<li><button class="tx tx-btn vb-zeile" type="button" data-kr="waehlen" data-id="${esc(x.id)}" aria-pressed="${x === k}"><span class="tx-main"><span class="tx-merchant">${esc(x.name)}</span><span class="tx-amount">${money0(reste[i])}</span></span></button></li>`).join('')}
        <li class="tx tx-main vb-summe"><span>Zusammen offen</span><span>${money0(reste.reduce((a, b) => a + b, 0))}</span></li></ul>`;
  }

  function heuteKarte(k, p) {
    const heute = Z.heute();
    const rest = R.rest(k, p, heute);
    const bisher = R.zwischen(p, '', heute);
    const weg = Math.max(0, k.summe - rest);
    const anteil = Math.round((weg / k.summe) * 100);
    const naechste = rest > 0 && p.zeilen.find((z) => z.art === 'rate' && z.datum > heute);
    return `<section class="verlauf kr-karte">
        <div class="tx-main"><h2>${esc(k.name)}</h2><button class="link link-edit" type="button" data-kr="bearbeiten">Bearbeiten</button></div>
        <p class="muted small">Heute noch offen</p>
        <p class="kr-gross">${money(rest)}</p>
        <div class="kr-balken" role="img" aria-label="${anteil} % getilgt"><span data-stil="width:${Math.min(100, (weg / k.summe) * 100).toFixed(2)}%"></span></div>
        <p class="muted small">${money0(weg)} von ${money0(k.summe)} getilgt (${anteil} %)</p>
        <table class="zeitraum-werte"><tbody>
          ${zeile('Rate im Monat', money(k.rate))}
          ${naechste ? zeile(`davon Zinsen am ${esc(dateDE(naechste.datum))}`, money(naechste.zins), 'davon') + zeile('davon Tilgung', money(naechste.tilgung), 'davon') : ''}
          ${zeile('Zinsen bisher gezahlt', money0(R.summe(bisher, 'zins')))}
          ${k.bindung ? zeile(`Offen am Ende der Zinsbindung (${esc(monatName(k.bindung))})`, money0(R.rest(k, p, k.bindung))) : ''}
          ${zeile('Schuldenfrei', p.ende ? esc(monatName(p.ende)) : 'nie')}
        </tbody></table>
        ${p.ende ? '' : '<p class="hint-warn">Die Rate deckt nicht einmal die Zinsen. Bitte prüfe Zinssatz und Rate.</p>'}
        ${k.bindung && (!p.ende || p.ende > k.bindung) ? `<p class="muted small">Nach der Zinsbindung (${esc(monatName(k.bindung))}) ist der Zins offen. Die App rechnet mit ${prozent(k.zins)} weiter.</p>` : ''}
      </section>`;
  }

  // ---------- Verlauf mit Regler ----------
  const amMonatsende = (k, n) => { const m = R.plusMonate(`${k.auszahlung.slice(0, 7)}-01`, n).slice(0, 7); return `${m}-${Z.tageIm(m)}`; };
  function verlauf(k, p) {
    const s = probePlan(k);
    const rente = renten().filter((r) => r.ab > k.auszahlung);
    // Bis zur letzten Rente, auch wenn der Kredit früher abbezahlt ist
    const letzter = [...[p, s].filter(Boolean).map((x) => x.ende || R.plusMonate(k.auszahlung, 600)), ...rente.map((r) => r.ab)].sort().pop();
    const n = Math.max(1, R.monate(k.auszahlung, letzter));
    const reihe = (x) => Array.from({ length: n + 1 }, (_, i) => R.rest(k, x, amMonatsende(k, i)));
    const [a, b] = [reihe(p), s && reihe(s)];
    const skala = Z.skala(Math.max(...a, ...(b || [])));
    const max = skala[skala.length - 1];
    const x = (i) => ((i / n) * 100).toFixed(2);
    const y = (v) => ((v / max) * 100).toFixed(2);
    const pfad = (r) => r.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${(100 - y(v)).toFixed(2)}`).join('');
    const start = Number(k.auszahlung.slice(0, 4));
    const versatz = Number(k.auszahlung.slice(5, 7)) - 1; // Januar des Startjahrs liegt so viele Monate davor
    const jahreGesamt = n / 12;
    const schritt = [1, 2, 5, 10, 20].find((v) => jahreGesamt / v <= 6) || 20;
    const jahre = [];
    for (let j = Math.ceil((start + (versatz ? 1 : 0)) / schritt) * schritt; (j - start) * 12 - versatz <= n; j += schritt) jahre.push([j, (j - start) * 12 - versatz]);
    const bindung = k.bindung ? R.monate(k.auszahlung, k.bindung) : -1;
    // Senkrechte Linien, jede Beschriftung in einer eigenen Zeile, damit sie sich nicht überdecken
    const marken = [...(bindung > 0 && bindung <= n ? [[bindung, 'Zinsbindung endet', '']] : []), ...rente.map((r) => [R.monate(k.auszahlung, r.ab), `Rente ${r.p.name}`, 'kr-rente'])];
    bild = { k, p, s, n, max };
    const z = stelle();
    return `<div class="verlauf-titel"><h2>Restschuld im Verlauf</h2>${s ? '<div class="v-legende"><span><span class="kr-strich"></span>Plan</span><span><span class="kr-strich kr-probe"></span>Durchgespielt</span></div>' : ''}</div>
        <div class="kr-diagramm" aria-hidden="true">
          <div class="v-achse kr-hoch">${skala.map((w) => `<div class="v-linie ${w ? '' : 'v-null'}" data-stil="bottom:${y(w)}%"><span>${money0(w)}</span></div>`).join('')}</div>
          <div class="v-kurve kr-hoch">
            ${marken.map(([i, text, klasse], nr) => `<span class="kr-marke ${klasse} ${i > n / 2 ? 'kr-links' : ''}" data-stil="left:${x(i)}%"><span data-stil="top:${nr * 15 - 2}px">${esc(text)}</span></span>`).join('')}
            <span class="kr-zeiger" data-stil="left:${z.x}%"></span>
            <svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${pfad(a)}"/>${b ? `<path class="kr-probe" d="${pfad(b)}"/>` : ''}</svg>
            <span class="v-punkt" data-stil="left:${z.x}%;bottom:${z.ya}%"></span>${b ? `<span class="v-punkt kr-probe" data-stil="left:${z.x}%;bottom:${z.yb}%"></span>` : ''}
          </div>
          <div class="kr-jahre">${jahre.filter(([, i]) => i <= n * 0.97).map(([j, i]) => `<span data-stil="left:${x(i)}%">${j}</span>`).join('')}</div>
        </div>
        <label class="kr-regler"><span class="nur-vorlesen">Monat wählen</span><input type="range" id="kr-regler" min="0" max="${n}" value="${z.i}" aria-valuetext="${esc(z.lesen)}"></label>
        <div class="tx-main"><label class="kr-tag">Offen am<input type="date" id="kr-tag" value="${z.datum}" min="${k.auszahlung}" max="${amMonatsende(k, n)}"></label>
          <output class="kr-wert" id="kr-wert">${z.wert}</output></div>
        <div class="kr-fuss"><span class="muted small" id="kr-hinweis" ${tag ? 'hidden' : ''}>Ziehe den Regler oder wähle einen Tag.</span><button class="link link-edit" type="button" data-kr="heute" ${tag ? '' : 'hidden'}>Zurück zu heute</button></div>
        ${rentenTeil(k, p, s)}`;
  }
  // Was beim Renteneintritt noch offen ist, bei „Durchspielen“ beide Werte
  function rentenTeil(k, p, s) {
    const offenText = (v) => (v > 0 ? `noch ${money0(v)} offen` : 'abbezahlt');
    return `<div class="kr-renten">${renten().map(({ p: wer, ab }) => {
      const [a, b] = [p, s].map((x) => (x && ab >= k.auszahlung ? R.rest(k, x, ab) : null));
      return `<div class="tx-main"><span><b>Rente ${esc(wer.name)}</b> ab ${esc(monatName(ab))}, mit ${alterText(wer)}<br>${a === null ? '<span class="muted">vor dem Kredit</span>' : `<span class="${a > 0 ? 'neg' : 'pos'}">${offenText(a)}</span>${b === null ? '' : `<span class="small"> · durchgespielt <b>${offenText(b)}</b></span>`}`}</span><button class="link link-edit" type="button" data-kr="person" data-id="${esc(wer.id)}" aria-label="Rente ${esc(wer.name)} ändern">Ändern</button></div>`;
    }).join('')}<button class="link link-edit" type="button" data-kr="person">+ Renteneintritt${S.personen().length ? '' : ' eintragen'}</button></div>`;
  }
  // Wo Regler, Punkte und Zahlen für den gewählten Tag stehen
  function stelle() {
    const { k, p, s, n, max } = bild;
    const grenze = (d) => (d < k.auszahlung ? k.auszahlung : d);
    let datum = grenze(tag || Z.heute());
    let i = R.monate(k.auszahlung, datum);
    if (i > n) { i = n; datum = amMonatsende(k, n); }
    const [a, b] = [R.rest(k, p, datum), s && R.rest(k, s, datum)];
    const y = (v) => ((v / max) * 100).toFixed(2);
    return { i, datum, x: ((i / n) * 100).toFixed(2), ya: y(a), yb: s && y(b), wert: wertText(a, b), lesen: `${dateDE(datum)}: ${money0(a)} offen` };
  }
  const wertText = (a, b) => `<b>${money0(a)}</b>${b === null || b === undefined ? '' : `<span class="small">durchgespielt <b>${money0(b)}</b></span>`}`;

  // ---------- Durchspielen ----------
  // Lesbare Eingaben: { betrag, datum, jedes, rate }, was fehlt oder unlesbar ist, bleibt 0
  function werte() {
    const w = (v) => { const x = zahl(v); return Number.isNaN(x) ? 0 : x; };
    return { betrag: w(probe.betrag), jedes: w(probe.jedes), rate: w(probe.rate), datum: probe.datum };
  }
  function probePlan(k) {
    const w = werte();
    const neueRate = w.rate && w.rate !== k.rate ? w.rate : 0;
    const tag = w.datum && w.datum >= k.auszahlung ? w.datum : '';
    if (!neueRate && !(tag && (w.betrag || w.jedes))) return null;
    return R.plan(k, {
      sonder: tag ? [...(w.betrag ? [{ datum: tag, betrag: w.betrag }] : []), ...(w.jedes ? R.jaehrlich(tag, w.jedes) : [])] : [],
      ...(neueRate ? { rate: neueRate, ab: Z.heute() } : {})
    });
  }
  const feld = (name, text, mehr = '') => `<label>${text}<input id="kr-${name}" data-probe="${name}" inputmode="decimal" autocomplete="off" value="${esc(probe[name])}" ${mehr}></label>`;
  const probeKarte = (k) => `<section class="card vb-details" id="kr-probe"><div class="tx-main"><h2>Durchspielen</h2><button class="link link-edit" type="button" data-kr="leeren">Leeren</button></div>
        <p class="muted small">Was wäre, wenn? Hier wird nichts gespeichert.</p>
        <div class="vb-paar">${feld('betrag', 'Einmalig sondertilgen (€)', 'placeholder="z. B. 10.000"')}<label>am<input type="date" id="kr-datum" data-probe="datum" value="${esc(probe.datum)}" min="${k.auszahlung}"></label></div>
        <div class="vb-paar">${feld('jedes', 'Dazu jedes Jahr (€)', 'placeholder="z. B. 2.000"')}${feld('rate', 'Neue Monatsrate (€)', `placeholder="jetzt ${esc(fuerFeld(k.rate))}"`)}</div>
        <div id="kr-ergebnis" role="status">${ergebnis(k)}</div></section>`;

  function ergebnis(k) {
    const falsch = ['betrag', 'jedes', 'rate'].some((f) => probe[f].trim() && Number.isNaN(zahl(probe[f])));
    if (falsch) return '<p class="hint-warn">Bitte Beträge als Zahl eingeben, z. B. 5.000.</p>';
    const s = probePlan(k);
    if (!s) return werte().betrag || werte().jedes ? '<p class="hint-warn">Bitte ein Datum nach der Auszahlung wählen.</p>' : '<p class="muted small">Trage einen Betrag ein, dann siehst du sofort die Wirkung.</p>';
    const p = R.plan(k);
    if (!s.ende) return '<p class="hint-warn">Mit dieser Rate wird der Kredit nie abbezahlt, sie deckt die Zinsen nicht.</p>';
    const zinsen = (x) => R.summe(x.zeilen, 'zins');
    const spart = p.ende ? R.cent(zinsen(p) - zinsen(s)) : null;
    const frueher = p.ende ? R.monate(s.ende, p.ende) : null;
    const frei = R.ueberFrei(k, s);
    const neu = (alt, jetzt) => `<td class="vb-teilwert">${alt}</td><td>${jetzt}</td>`;
    const { betrag, datum } = werte();
    return `${spart === null ? '' : `<p class="kr-fazit"><b class="${spart < 0 ? 'neg' : 'pos'}">${money0(Math.abs(spart))} ${spart < 0 ? 'mehr' : 'weniger'} Zinsen</b>${frueher ? `, ${dauer(Math.abs(frueher))} ${frueher > 0 ? 'früher' : 'später'} schuldenfrei` : ''}</p>`}
        <table class="zeitraum-werte"><thead><tr><td></td><th scope="col">Plan</th><th scope="col">Neu</th></tr></thead><tbody>
          <tr><th scope="row">Schuldenfrei</th>${neu(p.ende ? esc(monatName(p.ende)) : 'nie', esc(monatName(s.ende)))}</tr>
          <tr><th scope="row">Zinsen gesamt</th>${neu(p.ende ? money0(zinsen(p)) : '–', money0(zinsen(s)))}</tr>
          ${k.bindung && k.bindung > Z.heute() ? `<tr><th scope="row">Offen ${esc(monatName(k.bindung))}</th>${neu(money0(R.rest(k, p, k.bindung)), money0(R.rest(k, s, k.bindung)))}</tr>` : ''}
          ${renten().filter((r) => r.ab > Z.heute()).map((r) => `<tr><th scope="row">Offen Rente ${esc(r.p.name)}</th>${neu(money0(R.rest(k, p, r.ab)), money0(R.rest(k, s, r.ab)))}</tr>`).join('')}
        </tbody></table>
        ${frei.length ? `<p class="hint-warn">${frei.length > 1 ? `In ${frei.length} Jahren, zuerst ${frei[0].jahr},` : `${frei[0].jahr}`} wären es ${money0(frei[0].betrag)} Sondertilgung. Kostenlos sind laut deiner Angabe ${money0((k.summe * k.frei) / 100)} pro Jahr.</p>` : ''}
        ${betrag && datum <= Z.heute() ? '<button class="btn" type="button" data-kr="uebernehmen">Als echte Sondertilgung eintragen</button>' : ''}`;
  }

  // ---------- Listen ----------
  function sonderKarte(k, p) {
    const liste = [...(k.sonder || [])].sort((a, b) => (a.datum < b.datum ? 1 : -1));
    // Mit Bankständen lässt sich nicht sagen, wie es ohne Sondertilgung gelaufen wäre.
    const ohne = liste.length && !(k.staende || []).length ? R.plan({ ...k, sonder: [] }) : null;
    const spart = ohne && ohne.ende && p.ende ? R.summe(ohne.zeilen, 'zins') - R.summe(p.zeilen, 'zins') : 0;
    return `<section class="card vb-details"><h2>Sondertilgungen</h2>
        ${liste.length ? `<ul class="rule-list">${liste.map((s) => `<li><span>${esc(dateDE(s.datum))} · <b>${money(s.betrag)}</b>${s.datum > Z.heute() ? ' <span class="chip">geplant</span>' : ''}</span><button class="link link-edit" type="button" data-kr="sonder" data-sid="${esc(s.id)}" aria-label="Sondertilgung vom ${esc(dateDE(s.datum))} ändern">Ändern</button></li>`).join('')}</ul>` : '<p class="muted small">Noch keine eingetragen.</p>'}
        ${spart > 0 ? `<p class="kr-fazit">Zusammen <b class="pos">${money0(spart)} weniger Zinsen</b>${R.monate(p.ende, ohne.ende) ? `, ${dauer(R.monate(p.ende, ohne.ende))} früher schuldenfrei` : ''}</p>` : ''}
        <button class="btn" type="button" data-kr="sonder">+ Sondertilgung</button></section>`;
  }

  function standKarte(k, p) {
    const liste = [...(k.staende || [])].sort((a, b) => (a.datum < b.datum ? 1 : -1));
    const abweichung = (s) => { const z = p.zeilen.find((x) => x.art === 'stand' && x.datum === s.datum); return z ? (Math.abs(z.abweichung) < 0.005 ? 'stimmt genau' : `${money(Math.abs(z.abweichung))} ${z.abweichung > 0 ? 'mehr' : 'weniger'} als gerechnet`) : ''; };
    return `<details class="filter kr-karte" data-kr-offen="stand" ${offen.has('stand') ? 'open' : ''}><summary>Mit der Bank abgleichen${liste.length ? ` (${liste.length})` : ''}</summary><div class="vb-innen">
        <p class="muted small">Trage die Restschuld vom Jahreskontoauszug ein. Ab diesem Tag rechnet die App genau damit weiter.</p>
        ${liste.length ? `<ul class="rule-list">${liste.map((s) => `<li><span>${esc(dateDE(s.datum))} · <b>${money(s.rest)}</b><br><span class="muted">${abweichung(s)}</span></span><button class="link link-edit" type="button" data-kr="stand" data-datum="${s.datum}" aria-label="Restschuld vom ${esc(dateDE(s.datum))} ändern">Ändern</button></li>`).join('')}</ul>` : ''}
        <button class="btn" type="button" data-kr="stand">+ Restschuld laut Bank</button></div></details>`;
  }

  function plan(p) {
    const heute = Z.heute().slice(0, 4);
    const spalten = (z, name, sonder) => `<th scope="row">${name}</th><td>${zahl0(z.zins)}</td><td>${zahl0(z.tilgung)}${sonder ? `<span class="kr-plus">+${zahl0(sonder)}</span>` : ''}</td><td>${zahl0(z.rest)}</td>`;
    const art = { rate: '', sonder: ' Sonder', stand: ' Bank' };
    return `<details class="filter kr-karte" data-kr-offen="plan" ${offen.has('plan') ? 'open' : ''}><summary>Tilgungsplan</summary><div class="vb-innen">
        <p class="muted small">In €, ein Jahr antippen zeigt die Monate. „+“ sind Sondertilgungen.</p>
        <table class="kr-plan"><thead><tr><th scope="col">Jahr</th><th scope="col">Zinsen</th><th scope="col">Tilgung</th><th scope="col">Offen</th></tr></thead><tbody>
        ${R.jahre(p).map((j) => `<tr class="${j.jahr === heute ? 'kr-jetzt' : ''}">${spalten(j, `<button class="link link-edit" type="button" data-kr="jahr" data-jahr="${j.jahr}" aria-expanded="${j.jahr === jahrOffen}">${j.jahr}</button>`, j.sonder)}</tr>${j.jahr === jahrOffen ? j.zeilen.map((z) => `<tr class="kr-monat">${spalten(z, `${esc(dateDE(z.datum).slice(0, 6))}${art[z.art]}`)}</tr>`).join('') : ''}`).join('')}
        </tbody></table></div></details>`;
  }
  const zahl0 = (v) => Math.round(v).toLocaleString('de-DE');

  // ---------- Formulare ----------
  const form = () => document.querySelector('dialog form');
  const zahlFeld = (name, text, wert, mehr = 'required') => `<label>${text}<input name="${name}" inputmode="decimal" autocomplete="off" value="${esc(fuerFeld(wert))}" ${mehr}></label>`;
  const datumFeld = (name, text, wert, mehr = 'required') => `<label>${text}<input name="${name}" type="date" value="${esc(wert || '')}" ${mehr}></label>`;
  // Prozente mit Punkt („3.8“) sind keine Tausender
  const lesen = (x) => (/^(zins|tilgung|frei)$/.test(x.name) ? window.Verbrauch.zahl(x.value) : zahl(x.value));
  function pruefen(mehr) {
    const f = form();
    const los = (ev) => {
      f.querySelectorAll('[inputmode=decimal]').forEach((x) => x.setCustomValidity(x.value.trim() && Number.isNaN(lesen(x)) ? 'Bitte eine Zahl eingeben, z. B. 1.234,56.' : ''));
      if (mehr) mehr(f, ev && ev.target);
    };
    f.addEventListener('input', los);
    los();
    return f;
  }

  async function bearbeiten(k) {
    const alt = k || {};
    const antwort = dialog(k ? 'Kredit bearbeiten' : 'Kredit anlegen', `<label>Name<input name="name" value="${esc(alt.name || 'Hauskredit')}" maxlength="40" required pattern=".*\\S.*" title="Bitte ausfüllen" autocomplete="off"></label>
      <div class="vb-paar">${zahlFeld('summe', 'Kreditsumme in €', alt.summe)}${datumFeld('auszahlung', 'Ausgezahlt am', alt.auszahlung)}</div>
      <div class="vb-paar">${zahlFeld('zins', 'Sollzins in % pro Jahr', alt.zins)}${zahlFeld('tilgung', 'Anfangstilgung in %', k ? Math.round(R.tilgungAus(k.summe, k.zins, k.rate) * 1000) / 1000 : undefined)}</div>
      <div class="vb-paar">${zahlFeld('rate', 'Rate im Monat in €', alt.rate)}${datumFeld('ersteRate', 'Erste Rate am', alt.ersteRate)}</div>
      <p class="muted small">Die Rate rechnet die App aus Zins und Tilgung aus. Weicht sie vom Vertrag ab, trage die echte Rate ein. Erste Rate: die erste, in der auch Tilgung steckt.</p>
      <div class="vb-paar">${datumFeld('bindung', 'Zinsbindung bis (freiwillig)', alt.bindung, '')}${zahlFeld('frei', 'Kostenlose Sondertilgung in % pro Jahr (freiwillig)', alt.frei, 'placeholder="z. B. 5"')}</div>`, 'Speichern', [k && ['loeschen', 'Kredit löschen', 'btn-danger']]);
    let ersteVonHand = !!k;
    pruefen((f, ziel) => {
      const el = f.elements;
      const w = (n) => lesen(el[n]);
      const name = ziel && ziel.name;
      if (name === 'ersteRate') ersteVonHand = true;
      if (name === 'auszahlung' && el.auszahlung.value && !ersteVonHand) el.ersteRate.value = R.plusMonate(el.auszahlung.value, 1);
      if (['summe', 'zins', 'tilgung'].includes(name)) {
        const r = R.rateAus(w('summe'), w('zins'), w('tilgung'));
        if (!Number.isNaN(r)) { el.rate.value = fuerFeld(r); el.rate.setCustomValidity(''); }
      }
      if (name === 'rate') {
        const t = R.tilgungAus(w('summe'), w('zins'), w('rate'));
        if (Number.isFinite(t) && t > 0) { el.tilgung.value = fuerFeld(Math.round(t * 1000) / 1000); el.tilgung.setCustomValidity(''); }
      }
      const melden = (n, falsch, text) => { if (el[n].value.trim() && !el[n].validationMessage && falsch) el[n].setCustomValidity(text); };
      melden('summe', w('summe') <= 0, 'Bitte die Kreditsumme eingeben.');
      melden('zins', w('zins') > 20, 'Bitte in Prozent eingeben, z. B. 3,5.');
      melden('frei', w('frei') > 100, 'Höchstens 100 %.');
      melden('rate', w('rate') <= (w('summe') * w('zins')) / 1200, 'Die Rate muss höher sein als die Zinsen im ersten Monat.');
      el.ersteRate.setCustomValidity(el.ersteRate.value && el.ersteRate.value < el.auszahlung.value ? 'Die erste Rate kommt nach der Auszahlung.' : '');
      el.bindung.setCustomValidity(el.bindung.value && el.bindung.value <= el.auszahlung.value ? 'Die Zinsbindung endet nach der Auszahlung.' : '');
      const zuFrueh = [...(alt.sonder || []), ...(alt.staende || [])].some((s) => s.datum < el.auszahlung.value);
      el.auszahlung.setCustomValidity(zuFrueh ? 'Davor gibt es schon eine Sondertilgung oder Restschuld.' : '');
    });
    const fd = await antwort;
    if (!fd) return;
    if (fd === 'loeschen') {
      if (await dialog('Kredit löschen?', `<p><b>${esc(k.name)}</b> mit allen Sondertilgungen.</p><p class="muted small">Das lässt sich nicht rückgängig machen und gilt für euch beide. Umsätze bleiben.</p>`, 'Löschen')) tun(null, async () => { await S.kreditLoeschen(k.id); wechseln(''); toast('Kredit gelöscht.'); });
      return;
    }
    const pz = (n) => window.Verbrauch.zahl(fd.get(n));
    const neu = { name: fd.get('name').trim(), summe: R.cent(zahl(fd.get('summe'))), auszahlung: fd.get('auszahlung'), ersteRate: fd.get('ersteRate'), zins: pz('zins'), rate: R.cent(zahl(fd.get('rate'))), bindung: fd.get('bindung') || null, frei: fd.get('frei').trim() ? pz('frei') : null };
    tun(null, async () => {
      if (k) await S.kreditAendern(k.id, neu);
      else wechseln((await S.kreditAnlegen({ ...neu, sonder: [], staende: [] })).id);
      toast(k ? 'Gespeichert.' : 'Kredit angelegt.');
    });
  }

  async function sonderBearbeiten(k, id, vorgabe = {}) {
    const alt = (k.sonder || []).find((s) => s.id === id);
    const s = alt || { datum: Z.heute(), ...vorgabe };
    const antwort = dialog(alt ? 'Sondertilgung ändern' : 'Sondertilgung eintragen', `<div class="vb-paar">${datumFeld('datum', 'Datum', s.datum, `min="${k.auszahlung}" required`)}${zahlFeld('betrag', 'Betrag in €', s.betrag)}</div>
      <p class="muted small">Eine in der Zukunft gilt als geplant und ist im Verlauf schon eingerechnet.</p>
      <p class="hint-warn" data-hinweis role="status" hidden></p>`, 'Speichern', [alt && ['loeschen', 'Sondertilgung löschen', 'btn-danger']]);
    const andere = (jetzt) => (jetzt.sonder || []).filter((x) => x.id !== id);
    pruefen((f) => {
      const { datum, betrag } = f.elements;
      const b = lesen(betrag);
      const da = !!datum.value && b > 0;
      if (betrag.value.trim() && !betrag.validationMessage && b <= 0) betrag.setCustomValidity('Bitte einen Betrag über 0 eingeben.');
      const rest = da ? R.rest(k, R.plan({ ...k, sonder: andere(k) }), datum.value) : 0;
      if (da && !betrag.validationMessage && b > rest) betrag.setCustomValidity(`An diesem Tag sind nur noch ${money(rest)} offen.`);
      const jahr = datum.value.slice(0, 4);
      const viel = da && R.ueberFrei(k, R.plan({ ...k, sonder: [...andere(k), { datum: datum.value, betrag: b }] })).find((x) => x.jahr === jahr);
      const verdeckt = da && (k.staende || []).some((x) => x.datum >= datum.value);
      const hinweis = f.querySelector('[data-hinweis]');
      hinweis.textContent = [
        viel && `${jahr} sind es dann ${money0(viel.betrag)}. Kostenlos sind laut deiner Angabe ${money0((k.summe * k.frei) / 100)} pro Jahr.`,
        verdeckt && 'Danach ist schon eine Restschuld laut Bank eingetragen. Dort sollte diese Sondertilgung enthalten sein.'
      ].filter(Boolean).join(' ');
      hinweis.hidden = !hinweis.textContent;
    });
    const fd = await antwort;
    if (!fd) return;
    tun(null, async () => {
      const neu = fd === 'loeschen' ? [] : [{ id: id || crypto.randomUUID(), datum: fd.get('datum'), betrag: R.cent(zahl(fd.get('betrag'))) }];
      await S.kreditAendern(k.id, (jetzt) => ({ sonder: [...andere(jetzt), ...neu] }));
      if (vorgabe.betrag) probe = leer(); // sonst würde sie doppelt gerechnet
      toast(fd === 'loeschen' ? 'Sondertilgung gelöscht.' : 'Sondertilgung gespeichert.');
    });
  }

  async function standBearbeiten(k, datum) {
    const alt = (k.staende || []).find((s) => s.datum === datum);
    const antwort = dialog(alt ? 'Restschuld ändern' : 'Restschuld laut Bank', `<div class="vb-paar">${datumFeld('datum', 'Stand am', alt ? alt.datum : '', `min="${k.auszahlung}" max="${Z.heute()}" required`)}${zahlFeld('rest', 'Restschuld in €', alt && alt.rest)}</div>
      <p class="muted small">Raten und Sondertilgungen bis zu diesem Tag müssen darin schon enthalten sein.</p>`, 'Speichern', [alt && ['loeschen', 'Eintrag löschen', 'btn-danger']]);
    pruefen((f) => {
      const { datum: d, rest } = f.elements;
      d.setCustomValidity((k.staende || []).some((s) => s !== alt && s.datum === d.value) ? 'Für diesen Tag gibt es schon einen Eintrag.' : '');
      if (rest.value.trim() && !rest.validationMessage && lesen(rest) > k.summe) rest.setCustomValidity('Das ist mehr als die Kreditsumme.');
    });
    const fd = await antwort;
    if (!fd) return;
    tun(null, async () => {
      const neu = fd === 'loeschen' ? [] : [{ datum: fd.get('datum'), rest: R.cent(zahl(fd.get('rest'))) }];
      await S.kreditAendern(k.id, (jetzt) => ({ staende: [...(jetzt.staende || []).filter((s) => s.datum !== datum), ...neu] }));
      toast(fd === 'loeschen' ? 'Eintrag gelöscht.' : 'Gespeichert.');
    });
  }

  async function personBearbeiten(id) {
    const alt = S.personen().find((x) => x.id === id);
    const p = alt || {};
    const antwort = dialog(alt ? 'Renteneintritt ändern' : 'Renteneintritt eintragen', `<label>Name<input name="name" value="${esc(p.name || '')}" maxlength="20" required pattern=".*\\S.*" title="Bitte ausfüllen" autocomplete="off"></label>
      ${datumFeld('geburt', 'Geburtsdatum', p.geburt, `min="1920-01-01" max="${Z.heute()}" required`)}
      <div class="vb-paar"><label>Rente mit (Jahre)<input name="jahre" type="number" inputmode="numeric" min="40" max="80" step="1" value="${p.jahre ?? ''}" placeholder="z. B. 67" required></label>
      <label>und Monaten<input name="monate" type="number" inputmode="numeric" min="0" max="11" step="1" value="${p.monate || ''}" placeholder="0"></label></div>
      <p class="kr-fazit" data-hinweis role="status"></p>
      <p class="muted small">Gilt für alle Kredite. Gespeichert wird verschlüsselt wie alles andere.</p>`, 'Speichern', [alt && ['loeschen', 'Eintrag löschen', 'btn-danger']]);
    const werteAus = (hol) => ({ name: hol('name').trim(), geburt: hol('geburt'), jahre: Number(hol('jahre')), monate: Number(hol('monate')) });
    pruefen((f) => {
      const { geburt, jahre, monate } = f.elements;
      const da = [geburt, jahre, monate].every((x) => x.validity.valid);
      f.querySelector('[data-hinweis]').textContent = da ? `Rente ab ${monatName(R.renteAb(werteAus((n) => f.elements[n].value)))}` : '';
    });
    const fd = await antwort;
    if (!fd) return;
    if (fd === 'loeschen') { tun(null, async () => { await S.personLoeschen(id); toast('Eintrag gelöscht.'); }); return; }
    const neu = werteAus((n) => fd.get(n));
    tun(null, async () => { if (alt) await S.personAendern(id, neu); else await S.personAnlegen(neu); toast('Gespeichert.'); });
  }

  // ---------- Klicks und Eingaben ----------
  function wechseln(id) { gewaehlt = id; tag = ''; probe = leer(); jahrOffen = ''; }
  function neuZeigen(selektor) {
    const y = window.scrollY;
    h.render();
    const el = document.querySelector(selektor);
    if (el) el.focus({ preventScroll: true });
    h.stehenBleiben(y);
  }
  // Nur das Diagramm neu, damit die Felder unter „Durchspielen“ beim Tippen stehen bleiben
  function verlaufNeu(k) {
    const el = document.getElementById('kr-verlauf');
    el.innerHTML = verlauf(k, R.plan(k));
    el.querySelectorAll('[data-stil]').forEach((x) => { x.style.cssText = x.dataset.stil; });
  }
  // Beim Ziehen bleiben alle Elemente dieselben. Würde der Regler ersetzt, bricht das Ziehen mit dem Finger ab.
  // ohne: das gerade bediente Feld, es behält seinen Wert
  function tagZeigen(ohne) {
    const z = stelle();
    const el = document.getElementById('kr-verlauf');
    el.querySelector('.kr-zeiger').style.left = `${z.x}%`;
    el.querySelectorAll('.v-punkt').forEach((x) => { x.style.left = `${z.x}%`; x.style.bottom = `${x.matches('.kr-probe') ? z.yb : z.ya}%`; });
    const [regler, feldTag] = ['kr-regler', 'kr-tag'].map((id) => document.getElementById(id));
    if (regler !== ohne) regler.value = z.i;
    if (feldTag !== ohne) feldTag.value = z.datum;
    regler.setAttribute('aria-valuetext', z.lesen);
    document.getElementById('kr-wert').innerHTML = z.wert;
    document.getElementById('kr-hinweis').hidden = !!tag;
    el.querySelector('[data-kr="heute"]').hidden = !tag;
  }
  function eingabe(el) {
    const k = aktuell();
    if (!k) return;
    if (el.id === 'kr-regler') {
      const i = Number(el.value);
      tag = i ? amMonatsende(k, i) : k.auszahlung;
      tagZeigen(el);
      return;
    }
    if (el.id === 'kr-tag') {
      if (!el.value || !el.checkValidity()) return;
      tag = el.value;
      tagZeigen(el);
      return;
    }
    if (el.dataset.probe) {
      probe[el.dataset.probe] = el.value;
      document.getElementById('kr-ergebnis').innerHTML = ergebnis(k);
      verlaufNeu(k);
    }
  }
  function klick(el) {
    const d = el.dataset;
    const k = aktuell();
    switch (d.kr) {
      case 'neu': bearbeiten(); break;
      case 'bearbeiten': bearbeiten(k); break;
      case 'waehlen': wechseln(d.id); neuZeigen(`[data-kr="waehlen"][data-id="${CSS.escape(d.id)}"]`); break;
      case 'heute': tag = ''; tagZeigen(); document.getElementById('kr-regler').focus({ preventScroll: true }); break;
      case 'leeren': probe = leer(); neuZeigen('#kr-betrag'); break;
      case 'uebernehmen': { const w = werte(); sonderBearbeiten(k, undefined, { datum: w.datum, betrag: w.betrag }); break; }
      case 'sonder': sonderBearbeiten(k, d.sid); break;
      case 'stand': standBearbeiten(k, d.datum); break;
      case 'person': personBearbeiten(d.id); break;
      case 'jahr': jahrOffen = jahrOffen === d.jahr ? '' : d.jahr; neuZeigen(`[data-kr="jahr"][data-jahr="${d.jahr}"]`); break;
    }
  }
  function umschalten(el) { if (el.open) offen.add(el.dataset.krOffen); else offen.delete(el.dataset.krOffen); }

  return { html, klick, eingabe, umschalten };
};
