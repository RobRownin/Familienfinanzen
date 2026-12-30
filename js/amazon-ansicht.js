// Fenster „Amazon-Artikel übernehmen“ zu amazon-csv.js. Jeder Umsatz ist entweder zugeordnet oder offen,
// offene Umsätze und offene Bestellungen stehen sich gegenüber. Gespeichert wird erst zum Schluss.
// h: Helfer aus app.js (esc, money, dialog, …)
window.AmazonAnsicht = function (h) {
  const { S, esc, money, dateDE, dialog, toast, katErste } = h;
  const A = window.AmazonCsv;
  const HOECHSTENS = 100; // so viele Bestellungen auf einmal zeigen, der Rest über die Suche
  const cent = (t) => Math.round(Math.abs(t.amount) * 100);
  const euro = (c) => money(c / 100);
  const anzahl = (n, eins, viele) => `${n} ${n === 1 ? eins : viele}`;
  const umsaetzeText = (n) => anzahl(n, 'Umsatz', 'Umsätze');

  // Woran die App ein Paar erkannt hat: [im Filter, an der Zeile]
  const WEGE = {
    betrag: ['Bitte prüfen: Betrag und Datum', 'Über Betrag und Datum, bitte prüfen'],
    abweichend: ['Bestellnummer, Betrag weicht ab', 'Über Bestellnummer, Betrag weicht ab'],
    nummer: ['Bestellnummer und Betrag', 'Über Bestellnummer'],
    hand: ['Von Hand', 'Von dir zugeordnet']
  };
  const wegVon = (p) => (p.hand ? 'hand' : !p.nummer ? 'betrag' : A.summe(p.teile) === cent(p.t) ? 'nummer' : 'abweichend');

  async function importieren(text) {
    const { teile, unlesbar } = A.lesen(text);
    await S.aktualisieren(); // vielleicht wurde auf einem anderen Gerät schon importiert
    const amazon = S.transactions().filter((t) => window.Rules.istAmazon(t));
    if (!amazon.length) throw new Error('Es gibt noch keine Amazon-Umsätze. Bitte zuerst die Umsätze der Bank importieren.');
    const fehlend = amazon.filter((t) => !t.artikel);
    if (!fehlend.length) throw new Error('An allen Amazon-Umsätzen steht schon ein Artikel.');
    const gespeichert = amazon.flatMap((t) => t.amazonTeile || []);
    const ergebnis = A.zuordnen(fehlend, teile, gespeichert);

    let paare = ergebnis.sicher; // [{ t, teile, nummer, hand }]
    let offen = ergebnis.offen; // [{ t, moeglich, nummer }]
    const kategorie = new Map(fehlend.map((t) => [t.id, S.transaction(t.id).category || ''])); // von Hand gewählt, sonst leer
    let reiter = paare.length ? 'paare' : 'offen';
    let umsatz = ''; // angetippter offener Umsatz
    let artikel = new Set(); // angetippte offene Artikel
    let suche = '';
    let nurWeg = ''; // Filter der zugeordneten, siehe WEGE
    let geaendert = false;

    // Bestellungen lange vor dem ersten Umsatz in der App können zu keinem gehören.
    const erster = S.transactions().reduce((a, t) => (t.date < a ? t.date : a), '9999');
    const ab = A.plus(erster, -30);
    const zuAlt = new Set(teile.filter((x) => x.bestellt < ab).map((x) => x.nr)).size;

    const neueste = (a, b) => (a.t.date < b.t.date ? 1 : a.t.date > b.t.date ? -1 : 0);
    const gewaehlt = () => offen.find((o) => o.t.id === umsatz);
    const belegt = () => new Set([...gespeichert, ...paare.filter((p) => p.t.amount < 0).flatMap((p) => p.teile.map((x) => x.id))]);
    const moeglich = (o, weg = belegt()) => o.moeglich.filter((g) => o.t.amount > 0 || g.every((x) => !weg.has(x.id)));

    const betrag = (t) => `<span class="tx-amount ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</span>`;
    const kopf = (t) => `<span class="amz-kopf"><span>${esc(dateDE(t.date))}${t.amount > 0 ? ' · Erstattung' : ''}</span>${betrag(t)}</span>`;

    function paarZeile(p) {
      const { t, teile: g } = p;
      const weg = wegVon(p);
      const wert = kategorie.get(t.id);
      const liste = wert && !S.categories().includes(wert) ? [wert, ...S.categories()] : S.categories();
      const abweichend = A.summe(g) !== cent(t);
      return `<li class="amz-paar">
        <div>${kopf(t)}<span class="amz-artikel">${esc(A.text(g))}</span>
          <span class="amz-hinweis"><span class="amz-weg amz-weg-${weg}">${WEGE[weg][1]}</span> · bestellt ${esc(dateDE(g[0].bestellt))}</span>
          ${weg === 'betrag' ? `<span class="tx-raw">${esc(t.zweck || t.raw)}</span>` : ''}${abweichend ? `<span class="amz-hinweis">Artikel in der Datei: ${euro(A.summe(g))}, z. B. wegen Gutschein oder Teilerstattung</span>` : ''}</div>
        <div class="amz-tun"><select data-kat-fuer="${esc(t.id)}" aria-label="Kategorie für ${esc(A.text(g))}"><option value="">${esc(katErste(window.Rules.match(t, S.rules())))}</option>${liste.map((c) => `<option ${c === wert ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
        <button class="link" type="button" data-trennen="${esc(t.id)}">Trennen</button></div>
      </li>`;
    }

    function grund(o, weg) {
      const n = moeglich(o, weg).length;
      if (o.getrennt) return 'Von dir getrennt';
      if (o.nummer === 'fremd') return 'Bestellnummer nicht in der Datei';
      if (o.nummer) return n ? 'Bestellnummer gefunden, Betrag passt nicht' : 'Bestellung schon anders zugeordnet';
      if (!n) return 'Keine offene Bestellung mit diesem Betrag';
      return n > 1 ? `${n} Bestellungen mit diesem Betrag` : o.t.amount > 0 ? '1 Bestellung mit diesem Betrag' : '1 Bestellung mit diesem Betrag, passt auch zu einem anderen Umsatz';
    }
    const umsatzZeile = (o, weg) => `<li><button type="button" class="amz-wahl" data-umsatz="${esc(o.t.id)}" aria-pressed="${o.t.id === umsatz}">
      ${kopf(o.t)}<span class="tx-raw">${esc(o.t.zweck || o.t.raw)}</span><span class="amz-hinweis">${esc(grund(o, weg))}</span></button></li>`;

    // Offene Bestellungen. Zum angetippten Umsatz passende stehen oben, bei einer Erstattung auch schon zugeordnete Käufe.
    function bestellungen() {
      const weg = belegt();
      const o = gewaehlt();
      const passend = new Map(o ? moeglich(o, weg).flatMap((g) => g.map((x) => [x.id, x])) : []);
      const jeNr = new Map();
      for (const x of teile) {
        if (!passend.has(x.id) && (weg.has(x.id) || x.bestellt < ab || x.cent <= 0)) continue;
        if (!jeNr.has(x.nr)) jeNr.set(x.nr, []);
        jeNr.get(x.nr).push(x);
      }
      return [...jeNr.values()].map((g) => ({ g, passt: g.some((x) => passend.has(x.id)) }))
        .sort((a, b) => b.passt - a.passt || (a.g[0].bestellt < b.g[0].bestellt ? 1 : a.g[0].bestellt > b.g[0].bestellt ? -1 : 0));
    }
    function bestellListe(alle) {
      const s = suche.trim().toLowerCase();
      const liste = alle.filter(({ g }) => !s || g.some((x) => `${x.name} ${euro(x.cent)} ${x.nr}`.toLowerCase().includes(s)) || euro(A.summe(g)).includes(s));
      if (!liste.length) return `<p class="muted small">${alle.length ? 'Nichts gefunden.' : 'Alle Bestellungen sind zugeordnet.'}</p>`;
      const o = gewaehlt();
      return `<ul class="amz-liste">${liste.slice(0, HOECHSTENS).map(({ g, passt }) => `<li class="amz-bestellung ${passt ? 'passt' : ''}">
        <span class="amz-kopf"><span>Bestellt ${esc(dateDE(g[0].bestellt))}</span><span class="tx-amount">${euro(A.summe(g))}</span></span>
        ${passt ? `<span class="amz-passt">${o.getrennt ? 'War zugeordnet' : o.nummer ? 'Bestellnummer passt' : 'Betrag passt'}</span>` : ''}
        ${g.map((x) => `<label class="amz-teil"><input type="checkbox" data-teil="${esc(x.id)}" ${artikel.has(x.id) ? 'checked' : ''}><span>${esc(A.text([x]))}</span>${g.length > 1 ? `<span class="muted">${euro(x.cent)}</span>` : ''}</label>${x.kopieVon ? '<span class="amz-hinweis">Diese Zeile steht doppelt in der Datei.</span>' : ''}`).join('')}
      </li>`).join('')}</ul>
      ${liste.length > HOECHSTENS ? `<p class="muted small">${liste.length - HOECHSTENS} weitere, bitte die Suche nutzen.</p>` : ''}`;
    }
    function leiste() {
      const o = gewaehlt();
      const g = teile.filter((x) => artikel.has(x.id));
      if (!o && !g.length) return '<span class="muted">Einen Umsatz <span class="amz-breit">links</span><span class="amz-schmal">oben</span> und die passenden Artikel <span class="amz-breit">rechts</span><span class="amz-schmal">darunter</span> antippen.</span>';
      const diff = o && g.length ? A.summe(g) - cent(o.t) : 0;
      return `<span>${o ? `Umsatz <b>${money(o.t.amount)}</b>` : 'Noch kein Umsatz gewählt'} · ${g.length ? `${anzahl(g.length, 'Artikel', 'Artikel')} <b>${euro(A.summe(g))}</b>` : 'noch kein Artikel gewählt'}${o && g.length ? (diff ? ` · <span class="amz-diff">Unterschied ${euro(Math.abs(diff))}</span>` : ' · <span class="pos">passt genau</span>') : ''}</span>
        <button class="btn btn-primary" type="button" data-verbinden ${o && g.length ? '' : 'disabled'}>Zuordnen</button>`;
    }

    const antwort = dialog('Amazon-Artikel übernehmen', '<div id="amz"></div>', 'Übernehmen');
    const form = document.querySelector('dialog form');
    const dlg = form.closest('dialog');
    dlg.classList.add('dialog-breit');
    const ort = form.querySelector('#amz');
    const fertigKnopf = form.querySelector('[value=ok]');

    // Filter nach dem Weg, die unsicheren zuerst
    function wegWahl() {
      const n = (k) => paare.filter((p) => wegVon(p) === k).length;
      const da = Object.keys(WEGE).filter((k) => k === nurWeg || n(k));
      return da.length > 1 || nurWeg ? `<label class="amz-filter">Anzeigen<select id="amz-weg"><option value="">Alle (${paare.length})</option>${da.map((k) => `<option value="${k}" ${k === nurWeg ? 'selected' : ''}>${WEGE[k][0]} (${n(k)})</option>`).join('')}</select></label>` : '';
    }

    function zeigen() {
      const alle = bestellungen();
      const gezeigt = paare.filter((p) => !nurWeg || wegVon(p) === nurWeg);
      const knopf = (k, name) => `<button type="button" class="${k === reiter ? 'active' : ''}" data-reiter="${k}" aria-pressed="${k === reiter}">${name}</button>`;
      const weg = belegt();
      const rollen = [...ort.querySelectorAll('[data-rolle]')].map((e) => [e.dataset.rolle, e.scrollTop]);
      ort.innerHTML = `
        ${unlesbar.length ? `<p class="neg small">Nicht lesbar und ausgelassen: Zeile ${esc(unlesbar.slice(0, 10).join(', '))}${unlesbar.length > 10 ? ' …' : ''}</p>` : ''}
        <div class="seg" role="group" aria-label="Ansicht">${knopf('paare', `Zugeordnet (${paare.length})`)}${knopf('offen', `Offen (${offen.length})`)}</div>
        ${reiter === 'paare' ? `${wegWahl()}<div class="amz-rolle" data-rolle="paare">${gezeigt.length ? `<ul class="amz-liste">${gezeigt.map(paarZeile).join('')}</ul>` : `<p class="muted small">${paare.length ? 'Keine Treffer dieser Art mehr.' : 'Noch nichts zugeordnet.'}</p>`}</div>`
        : `<div class="amz-seiten">
            <section aria-label="Offene Umsätze"><h3>${umsaetzeText(offen.length)} ohne Bestellung</h3>
              <div class="amz-rolle" data-rolle="umsaetze">${offen.length ? `<ul class="amz-liste">${offen.map((o) => umsatzZeile(o, weg)).join('')}</ul><p class="muted small">Prime, digitale Käufe und Bestellungen über ein anderes Amazon-Konto stehen nicht in der Datei. Solche Umsätze einfach offen lassen.</p>` : '<p class="ok">Alle Umsätze sind zugeordnet.</p>'}</div></section>
            <section aria-label="Offene Bestellungen"><h3>${anzahl(alle.length, 'Bestellung', 'Bestellungen')} ohne Umsatz</h3>
              <input type="search" id="amz-suche" value="${esc(suche)}" placeholder="Artikel oder Betrag suchen" aria-label="Bestellungen durchsuchen" autocomplete="off">
              <div class="amz-rolle" data-rolle="bestellungen">${bestellListe(alle)}${zuAlt ? `<p class="muted small">${anzahl(zuAlt, 'ältere Bestellung', 'ältere Bestellungen')} ausgeblendet: vor deinem ersten Umsatz in der App.</p>` : ''}</div></section>
          </div>
          <div class="amz-leiste" role="status">${leiste()}</div>`}`;
      rollen.forEach(([k, y]) => { const e = ort.querySelector(`[data-rolle="${k}"]`); if (e) e.scrollTop = y; });
      fertigKnopf.textContent = `${nurWeg ? 'Alle ' : ''}${paare.length} übernehmen`;
      fertigKnopf.disabled = !paare.length;
    }

    ort.addEventListener('click', (e) => {
      const el = e.target.closest('[data-reiter], [data-trennen], [data-umsatz], [data-verbinden]');
      if (!el) return;
      const d = el.dataset;
      let fokus = '';
      if (d.reiter) { reiter = d.reiter; fokus = `[data-reiter="${d.reiter}"]`; }
      if (d.trennen) {
        const p = paare.find((x) => x.t.id === d.trennen);
        paare = paare.filter((x) => x !== p);
        offen = [...offen, { t: p.t, moeglich: [p.teile], nummer: p.nummer, getrennt: true }].sort(neueste);
        geaendert = true;
        toast('Umsatz und Bestellung stehen jetzt unter „Offen“.');
        fokus = '[data-reiter="offen"]';
      }
      if (d.umsatz) {
        umsatz = umsatz === d.umsatz ? '' : d.umsatz;
        artikel = new Set();
        suche = '';
        fokus = `[data-umsatz="${CSS.escape(d.umsatz)}"]`;
      }
      if ('verbinden' in d) {
        const o = gewaehlt();
        paare = [...paare, { t: o.t, teile: teile.filter((x) => artikel.has(x.id)), nummer: o.nummer, hand: true }].sort(neueste);
        offen = offen.filter((x) => x !== o);
        umsatz = suche = '';
        artikel = new Set();
        geaendert = true;
        toast('Zugeordnet.');
        fokus = '[data-reiter="offen"]';
      }
      zeigen();
      if (d.umsatz) ort.querySelector('[data-rolle=bestellungen]').scrollTop = 0;
      const ziel = ort.querySelector(fokus);
      if (ziel) ziel.focus({ preventScroll: true });
    });
    ort.addEventListener('change', (e) => {
      if (e.target.id === 'amz-weg') {
        nurWeg = e.target.value;
        zeigen();
        ort.querySelector('[data-rolle=paare]').scrollTop = 0;
        (ort.querySelector('#amz-weg') || dlg).focus({ preventScroll: true });
      }
      const { teil, katFuer } = e.target.dataset;
      if (katFuer) { kategorie.set(katFuer, e.target.value); geaendert = true; }
      if (teil) {
        if (e.target.checked) artikel.add(teil); else artikel.delete(teil);
        ort.querySelector('.amz-leiste').innerHTML = leiste();
      }
    });
    ort.addEventListener('input', (e) => {
      if (e.target.id !== 'amz-suche') return;
      suche = e.target.value;
      ort.querySelector('[data-rolle=bestellungen]').innerHTML = bestellListe(bestellungen());
    });
    ort.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'amz-suche') e.preventDefault(); }); // sonst schickt es das Formular ab
    // Escape soll die Handarbeit nicht wegwerfen, „Abbrechen“ geht immer.
    dlg.addEventListener('cancel', (e) => { if (geaendert) e.preventDefault(); });
    zeigen();

    if (!await antwort) return;
    const liste = paare.map(({ t, teile: g }) => ({ id: t.id, werte: {
      artikel: A.text(g),
      ...(t.amount < 0 ? { amazonTeile: g.map((x) => x.id) } : {}),
      ...(kategorie.get(t.id) !== (S.transaction(t.id).category || '') ? { category: kategorie.get(t.id) || null } : {})
    } }));
    await S.artikelSpeichern(liste, (fertig) => { if (liste.length > 20) toast(`${fertig} von ${liste.length} gespeichert …`); });
    toast(`Artikel an ${liste.length === 1 ? '1 Umsatz' : `${liste.length} Umsätzen`} gespeichert.`);
  }

  return { importieren };
};
