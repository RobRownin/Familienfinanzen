(function () {
  const cfg = window.APP_CONFIG;
  const S = window.Store;
  const K = window.Kategorien;
  const F = window.Fixkosten;
  const Z = window.Zeitraum;
  const SPERRE_MIN = window.Offenhalten.MINUTEN;
  const $view = document.getElementById('view');

  const fmt = new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cfg.currency });
  const money = (v) => fmt.format(v);
  const fmt0 = new Intl.NumberFormat(cfg.locale, { style: 'currency', currency: cfg.currency, maximumFractionDigits: 0 });
  const money0 = (v) => fmt0.format(v);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const monthKey = (d) => d.slice(0, 7);
  const monthLabel = (k) => new Date(k + '-01T12:00:00').toLocaleDateString('de-DE', { month: 'short', year: 'numeric' });
  const dateDE = (d) => d.split('-').reverse().join('.');
  // Auf Cent gerundet, ohne „-0“, wenn sich Kauf und Rückerstattung aufheben.
  const sum = (arr) => Math.round(arr.reduce((a, t) => a + t.amount, 0) * 100) / 100 + 0;

  function groupBy(arr, keyFn) {
    const m = new Map();
    for (const x of arr) {
      const k = keyFn(x);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(x);
    }
    return m;
  }

  // Was als Name eines Umsatzes ohne Händler dasteht. Der Buchungstext selbst bleibt unverändert.
  const titel = (raw) => (window.Rules.ohneHaendler(raw) ? 'PayPal (Händler unbekannt)' : raw);

  // Dasselbe neben dem PayPal-Zeichen, dort muss „PayPal“ nicht noch einmal stehen.
  const titelKurz = (raw) => (window.Rules.ohneHaendler(raw) ? 'Händler unbekannt' : raw);

  // Kleine Zeichen vor dem Namen: blaues „PP“ für PayPal, braunes „A“ für Amazon
  const markenJe = new WeakMap(); // Umsatz -> Zeichen, die Listen fragen sie sehr oft ab
  function marken(t) {
    if (!markenJe.has(t)) markenJe.set(t, [window.Rules.istPaypal(t) && 'PayPal', window.Rules.istAmazon(t) && 'Amazon'].filter(Boolean));
    return markenJe.get(t);
  }
  const markenZeichen = (t) => marken(t).map((m) => `<span class="marke marke-${m.toLowerCase()}" role="img" aria-label="${m}" title="${m}">${m === 'PayPal' ? 'PP' : 'A'}</span>`).join('');

  const NAMENSFELD = 'Händler / Auftraggeber / Beschreibung';
  // Überschrift eines Umsatzes: der eigene Text, sonst der gekaufte Artikel, der Händler oder der Text der Bank.
  // In der Auswertung zählt der Artikel nicht, dort bleibt es beim Händler.
  const ueberschrift = (t) => t.beschreibung || t.artikel || t.merchant || titelKurz(t.raw);
  const artikelFeld = (t) => `<label>Artikel (freiwillig)<textarea name="artikel" rows="2" placeholder="Was wurde gekauft?" autocomplete="off">${esc(t.artikel)}</textarea></label>`;

  // Kleines Symbol für wiederkehrende Umsätze
  const fixSymbol = (turnus) => (turnus ? `<svg class="fix-symbol" viewBox="0 0 24 24" role="img" aria-label="Regelmäßig wiederkehrend: ${F.name(turnus)}"><title>Regelmäßig wiederkehrend: ${F.name(turnus)}</title><path d="M20 11a8 8 0 0 0-14.3-4L3 9.5M3 4v5.5h5.5M4 13a8 8 0 0 0 14.3 4l2.7-2.5M21 20v-5.5h-5.5"/></svg>` : '');

  const txRow = (t) => `<li>${txKnopf(t)}</li>`;
  function txKnopf(t) {
    const acc = S.account(t.accountId);
    return `<button class="tx tx-btn" type="button" data-tx="${esc(t.id)}">
      <span class="tx-main">
        <span class="tx-merchant${t.artikel && !t.beschreibung ? ' zweizeilig' : ''}">${markenZeichen(t)}${esc(ueberschrift(t))}</span>
        <span class="tx-amount ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</span>
      </span>
      <span class="tx-sub">
        <span>${fixSymbol(t.turnus)}${esc(dateDE(t.date))} · ${esc(acc ? acc.name : '')}</span>
        <span class="chip ${t.category ? '' : 'chip-warn'}">${esc(t.category || K.OHNE)}</span>
      </span>
      ${t.beschreibung && t.artikel ? `<span class="tx-artikel">${esc(t.artikel)}</span>` : ''}
      ${t.merchant || t.beschreibung || t.artikel ? `<span class="tx-raw">${esc([t.merchant !== ueberschrift(t) && t.merchant, t.raw].filter(Boolean).join(' · '))}</span>` : ''}
    </button>`;
  }

  let monat = ''; // in der Übersicht gewählter Monat, leer = der neueste, beim Seitenwechsel weg
  let artFilter = ''; // in der Übersicht angetippte Kachel: ein Schlüssel aus ARTEN wie 'einnahmen' oder 'fix', beim Seitenwechsel weg
  let katFilter = ''; // in der Übersicht angetippte Kategorie, beim Seitenwechsel weg
  let suche = ''; // bleibt beim Bearbeiten stehen, beim Seitenwechsel weg
  let pruefOffen = null; // unter „Prüfen“ aufgeklappt: { key, art: 'einzeln' oder 'regel' }, beim Seitenwechsel weg
  // Zuletzt unter „Prüfen“ gespeichert: { art: 'einzeln' oder 'regel', id, vorher, key, ids, marke }. Bleibt dort
  // zum Korrigieren stehen, bis das nächste gespeichert wird, auch beim Seitenwechsel. vorher: Stand davor, null bei neuer Regel.
  let erledigt = null;
  let nurMarke = ''; // Filter unter „Prüfen“ und „Umsätze“: '' (alle), 'PayPal' oder 'Amazon', bleibt beim Bearbeiten stehen, beim Seitenwechsel weg
  let nachBetrag = false; // Umsatzlisten in „Übersicht“ und „Umsätze“: größter Betrag statt neuestes Datum zuerst, bleibt beim Seitenwechsel stehen
  let fixOffen = ''; // unter „Fixkosten“ aufgeklappter Eintrag, beim Seitenwechsel weg
  let fixMonat = null; // unter „Fixkosten“ angetippter Monat (0 bis 11), beim Seitenwechsel weg
  const fixZu = new Set(); // zugeklappte Kategorien der Fixkosten, bleibt beim Seitenwechsel stehen
  let fixArchivOffen = false; // dasselbe für das Archiv der Fixkosten
  let fixFrueherOffen = false; // „Früher einzeln markiert“ aufgeklappt, beim Seitenwechsel weg
  let fixOhneOffen = false; // „Noch ohne Abbuchung“ aufgeklappt, beim Seitenwechsel weg
  let zeitraum = 6; // Auswertung: Anzahl Monate oder ein Jahr als Text, bleibt beim Seitenwechsel stehen
  let versatz = 0; // Auswertung: so viele Abschnitte (z. B. je 3 Monate) vor dem neuesten, bleibt beim Seitenwechsel stehen
  let auswKonto = ''; // Auswertung: gewähltes Konto, leer = alle zusammen, bleibt beim Seitenwechsel stehen
  let nachHaendler = false; // Auswertung: Liste nach Händler statt Kategorie, bleibt beim Seitenwechsel stehen
  let verlaufMonat = ''; // im Diagramm angetippter Monat, bleibt beim Seitenwechsel stehen, damit man nach dem Nachsehen weitermachen kann
  let zeileOffen = null; // in der Auswertung aufgeklappte Kategorie oder Händler (Schlüssel), beim Seitenwechsel weg
  // Beim Wechsel zu „Umsätze“ aufgeklappte Zeile oder „Tabelle nach Monaten“: { k, oben: Abstand zum Bildschirmrand,
  // alle: ganze Liste gezeigt, tabelle: Tabelle offen, links: wie weit sie seitwärts gescrollt war }.
  // Bei der Rückkehr steht alles wieder offen an derselben Stelle, für den nächsten Monat.
  let rueckZeile = null;
  let alleZeilen = false; // lange Händlerliste ganz zeigen
  let tabelleOffen = false; // „Tabelle nach Monaten“ aufgeklappt
  const KEIN_FILTER = { zeit: '', von: '', bis: '', konto: '', kategorie: '', herkunft: '', artikel: '', haendler: '', art: '', min: '', max: '' };
  let filter = { ...KEIN_FILTER }; // unter „Umsätze“, zeit: Monat, Jahr oder 'eigen' (dann gelten von und bis), beim Seitenwechsel weg
  let filterOffen = false; // Filtersektion aufgeklappt, beim Seitenwechsel wieder zu, sonst verdeckt sie am Handy die Liste
  let regelSuche = ''; // dasselbe für die Regeln in den Einstellungen
  let regelArt = ''; // Filter der Regeln, siehe REGEL_ARTEN, bleibt beim Bearbeiten stehen, beim Seitenwechsel weg
  let regelAnsicht = 'kategorie'; // Regeln geordnet nach, siehe REGEL_ANSICHTEN, bleibt beim Seitenwechsel stehen
  const regelAuf = new Map(); // von Hand auf- oder zugeklappte Regelgruppen, beim Seitenwechsel weg
  const einstOffen = new Set(); // aufgeklappte Kacheln der Einstellungen, beim Seitenwechsel wieder zu
  const kachelZu = new Set(); // zugeklappte Kacheln von Auswertung und Depot (dort anfangs offen), bis zum nächsten Start
  const kachelOffen = new Set(); // aufgeklappte Kacheln der Übersicht (bilanz, konten, depots), bis zum nächsten Start
  function zuruecksetzen() {
    suche = regelSuche = regelArt = artFilter = katFilter = fixOffen = monat = nurMarke = '';
    pruefOffen = zeileOffen = fixMonat = null;
    fixOhneOffen = fixArchivOffen = fixFrueherOffen = false;
    regelAuf.clear();
    einstOffen.clear();
    filter = { ...KEIN_FILTER };
    filterOffen = false;
    alleZeilen = tabelleOffen = false;
    gezeigt = STUECK;
  }
  function passt(text, felder) {
    const s = text.toLowerCase();
    return !s || felder.some((x) => (x || '').toLowerCase().includes(s) || window.Rules.enthaeltLocker(x, s));
  }
  // Umschalter „Alle“/„PayPal“/„Amazon“. Zeigt nur Zeichen, die in alle vorkommen, die Zahlen zählen in txs.
  const mitMarke = (txs, m = nurMarke) => (m ? txs.filter((t) => marken(t).includes(m)) : txs);
  function markenWahl(alle, txs = alle) {
    const da = ['PayPal', 'Amazon'].filter((m) => m === nurMarke || mitMarke(alle, m).length);
    if (!da.length) return '';
    return `<div class="seg seg-marken" role="group" aria-label="Umsätze filtern">${['', ...da].map((m) => `<button type="button" class="${m === nurMarke ? 'active' : ''}" data-marke="${m}" aria-pressed="${m === nurMarke}">${m || 'Alle'} (${mitMarke(txs, m).length})</button>`).join('')}</div>`;
  }

  // Größter Betrag zuerst, Vorzeichen egal. Bei gleichem Betrag bleibt der neueste oben, denn txs kommt nach Datum sortiert.
  const sortiert = (txs) => (nachBetrag ? [...txs].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)) : txs);
  const sortierWahl = () => `<div class="sortieren" role="group" aria-label="Umsätze sortieren"><span class="muted small">Sortieren:</span><div class="seg">${[['datum', 'Datum'], ['betrag', 'Betrag']].map(([k, name]) => {
    const an = nachBetrag === (k === 'betrag');
    return `<button type="button" class="${an ? 'active' : ''}" data-sortieren="${k}" aria-pressed="${an}">${name}</button>`;
  }).join('')}</div></div>`;

  // Lange Listen („Umsätze“, „Prüfen“) kommen in Stücken, der Rest beim Scrollen. Alles auf
  // einmal dauert am Handy bei einem ganzen Jahr spürbar lang.
  const STUECK = 60;
  let gezeigt = STUECK; // Anzahl Einträge, bleibt beim Bearbeiten stehen, sonst springt die Seite
  let langeListe = null; // { eintraege, zeile } der gerade gezeigten Liste
  const mehrKnopf = () => (langeListe.eintraege.length > gezeigt ? `<button class="btn" type="button" data-mehr>Weitere anzeigen (${langeListe.eintraege.length - gezeigt})</button>` : '');
  function inStuecken(eintraege, zeile) {
    langeListe = { eintraege, zeile };
    return `<ul class="tx-list" data-stuecke>${eintraege.slice(0, gezeigt).map(zeile).join('')}</ul>${mehrKnopf()}`;
  }
  function mehrZeigen() {
    const ul = $view.querySelector('[data-stuecke]');
    const { eintraege, zeile } = langeListe;
    ul.insertAdjacentHTML('beforeend', eintraege.slice(gezeigt, gezeigt + STUECK).map(zeile).join(''));
    gezeigt += STUECK;
    $view.querySelector('[data-mehr]').outerHTML = mehrKnopf();
    nachladen();
  }
  // Lädt nach, lange bevor das Ende der Liste zu sehen ist. Der Knopf ist nur der Ersatz dafür.
  const amEnde = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting && x.target.isConnected)) mehrZeigen(); }, { rootMargin: '0px 0px 2000px' });
  function nachladen() {
    amEnde.disconnect();
    const knopf = $view.querySelector('[data-mehr]');
    if (knopf) amEnde.observe(knopf);
  }

  // Filter unter „Umsätze“. Die Einträge in FILTER stehen in der Reihenfolge, in der sie als Knöpfe erscheinen.
  const ARTEN = {
    einnahmen: ['Einnahmen', (t) => K.zaehlt(t) && !K.istAusgabe(t)],
    einfix: ['Fixe Einnahmen', (t) => K.istFixeEinnahme(t.category)],
    einflexibel: ['Flexible Einnahmen', (t) => K.zaehlt(t) && !K.istAusgabe(t) && !K.istFixeEinnahme(t.category)],
    ausgaben: ['Ausgaben', (t) => K.istAusgabe(t)],
    fix: ['Fixe Ausgaben', (t) => K.istAusgabe(t) && !!t.turnus],
    flexibel: ['Flexible Ausgaben', (t) => K.istAusgabe(t) && !t.turnus],
    saldo: ['Ohne Umbuchungen', (t) => K.zaehlt(t)], // Einnahmen und Ausgaben, ergeben zusammen den Saldo
    umbuchung: ['Umbuchungen', (t) => !K.zaehlt(t)]
  };
  const zeitText = (z) => (z.length === 4 ? z : monthLabel(z));
  const kontoName = (id) => (S.account(id) || {}).name || '';
  // Händler in der Auswertung: der erkannte Händler, sonst der Text der Bank ohne Leerzeichen. Der Name dazu ist lesbar.
  const haendlerVon = (t) => t.merchant || window.Rules.ohneLeer(titel(t.raw));
  const haendlerName = (k, txs) => (!txs.length || txs.some((t) => t.merchant) ? k : window.Rules.ohneUmbruch(txs.map((t) => titel(t.raw))));
  // Umsätze, an denen derselbe Artikel derselben Amazon-Bestellung hängt wie an einem anderen
  let mehrfachStand = {};
  function mehrfachVerknuepft() {
    const txs = S.transactions();
    if (mehrfachStand.txs !== txs) mehrfachStand = { txs, ids: window.AmazonCsv.mehrfach(txs) };
    return mehrfachStand.ids;
  }
  // Name: [passt der Umsatz?, Text auf dem Knopf]. Beträge ohne Vorzeichen.
  const FILTER = {
    zeit: [(t, v) => v === 'eigen' || t.date.startsWith(v), (v) => (v === 'eigen' ? '' : zeitText(v))],
    von: [(t, v) => t.date >= v, (v) => `ab ${dateDE(v)}`],
    bis: [(t, v) => t.date <= v, (v) => `bis ${dateDE(v)}`],
    konto: [(t, v) => t.accountId === v, kontoName],
    kategorie: [(t, v) => (t.category || K.OHNE) === v, (v) => v],
    herkunft: [(t, v) => !!t.category && t.katVonHand === (v === 'hand'), (v) => `Kategorie ${v === 'hand' ? 'von Hand' : 'per Regel'}`],
    artikel: [(t, v) => (v === 'mehrfach' ? mehrfachVerknuepft().has(t.id) : !!t.artikel === (v === 'mit')), (v) => ({ mit: 'Mit Artikel', ohne: 'Ohne Artikel', mehrfach: 'Gleiche Amazon-Bestellung' })[v]],
    haendler: [(t, v) => haendlerVon(t) === v, (v) => haendlerName(v, S.transactions().filter((t) => haendlerVon(t) === v))],
    art: [(t, v) => ARTEN[v][1](t), (v) => ARTEN[v][0]],
    min: [(t, v) => Math.abs(t.amount) >= Number(v), (v) => `ab ${money(Number(v))}`],
    max: [(t, v) => Math.abs(t.amount) <= Number(v), (v) => `höchstens ${money(Number(v))}`]
  };
  const gesetzt = () => Object.keys(FILTER).filter((k) => filter[k] && FILTER[k][1](filter[k]));
  const imFilter = () => { const an = gesetzt(); return S.transactions().filter((t) => an.every((k) => FILTER[k][0](t, filter[k]))); };
  // Umsätze eines Monats oder mehrerer (bis = letzter Monat), auf Wunsch nur von einem Konto, einer Art (siehe ARTEN), Kategorie oder einem Händler (siehe haendlerVon)
  const umsatzLink = (m, konto, art, kategorie, haendler, bis) => `#/transactions?m=${m}${Object.entries({ bis, konto: konto && konto.id, art, kategorie, haendler }).map(([k, v]) => (v ? `&amp;${k}=${encodeURIComponent(v)}` : '')).join('')}`;

  function filterFelder() {
    const monate = [...new Set(S.transactions().map((t) => monthKey(t.date)))].sort().reverse();
    if (filter.zeit.length === 7 && !monate.includes(filter.zeit)) monate.unshift(filter.zeit);
    const jahre = [...new Set(monate.map((m) => m.slice(0, 4)))];
    const option = (k, v, text) => `<option value="${esc(v)}" ${v === filter[k] ? 'selected' : ''}>${esc(text)}</option>`;
    const feld = (k, text, optionen) => `<label>${text}<select data-filter="${k}">${optionen}</select></label>`;
    const eingabe = (k, text, attribute) => `<label>${text}<input data-filter="${k}" value="${esc(filter[k])}" ${attribute} autocomplete="off"></label>`;
    const kategorien = [...new Set([...S.categories(), K.OHNE, filter.kategorie].filter(Boolean))];
    return `<div class="filter-felder">
            ${feld('zeit', 'Zeitraum', `${option('zeit', '', 'Alle')}${option('zeit', 'eigen', 'Von … bis …')}<optgroup label="Jahr">${jahre.map((j) => option('zeit', j, j)).join('')}</optgroup><optgroup label="Monat">${monate.map((m) => option('zeit', m, monthLabel(m))).join('')}</optgroup>`)}
            <div class="filter-paar" id="filter-tage" ${filter.zeit === 'eigen' ? '' : 'hidden'}>${eingabe('von', 'Von', 'type="date"')}${eingabe('bis', 'Bis', 'type="date"')}</div>
            ${S.accounts().length > 1 ? feld('konto', 'Konto', option('konto', '', 'Alle') + S.accounts().map((k) => option('konto', k.id, k.name)).join('')) : ''}
            ${feld('kategorie', 'Kategorie', option('kategorie', '', 'Alle') + kategorien.map((k) => option('kategorie', k, k)).join(''))}
            ${feld('herkunft', 'Kategorie festgelegt', option('herkunft', '', 'Alle') + option('herkunft', 'regel', 'Per Regel') + option('herkunft', 'hand', 'Von Hand'))}
            ${feld('artikel', 'Artikel', option('artikel', '', 'Alle') + option('artikel', 'mit', 'Mit Artikel') + option('artikel', 'ohne', 'Ohne Artikel') + (filter.artikel === 'mehrfach' || mehrfachVerknuepft().size ? option('artikel', 'mehrfach', 'Gleiche Amazon-Bestellung mehrfach') : ''))}
            ${feld('art', 'Art', option('art', '', 'Alle') + Object.entries(ARTEN).map(([k, [text]]) => option('art', k, text)).join(''))}
            <div class="filter-paar">${eingabe('min', 'Betrag von', 'type="number" min="0" step="0.01" inputmode="decimal" placeholder="EUR"')}${eingabe('max', 'Betrag bis', 'type="number" min="0" step="0.01" inputmode="decimal" placeholder="EUR"')}</div>
          </div>`;
  }

  function umsatzListe() {
    const treffer = gefunden();
    const liste = sortiert(mitMarke(treffer));
    const an = gesetzt();
    return `${an.length ? `<div class="filter-chips">${an.map((k) => `<button class="filter-chip" type="button" data-filter-loeschen="${k}" aria-label="Filter ${esc(FILTER[k][1](filter[k]))} entfernen">${esc(FILTER[k][1](filter[k]))}<span aria-hidden="true">✕</span></button>`).join('')}${an.length > 1 ? '<button class="link link-edit" type="button" data-filter-loeschen="alle">Alle entfernen</button>' : ''}</div>` : ''}
        ${liste.length && (an.length || suche || nurMarke) ? summen(liste) : ''}
        <div class="listen-wahl">${markenWahl(imFilter(), treffer)}${liste.length > 1 ? sortierWahl() : ''}</div>
        ${liste.length ? inStuecken(liste, txRow) : '<p class="muted" role="status">Keine Umsätze gefunden.</p>'}`;
  }

  // Summen der gefundenen Umsätze, wie in Übersicht und Auswertung ohne Umbuchungen. Bei einem einzelnen
  // Konto zählt alles, denn auch Umbuchungen verändern den Kontostand.
  function summen(txs) {
    const alles = filter.konto || filter.art === 'umbuchung';
    const zaehlt = txs.filter((t) => K.zaehlt(t));
    const um = txs.length - zaehlt.length;
    const zelle = (name, liste) => `<div><dt>${name}</dt><dd>${money(sum(liste))}</dd></div>`;
    return `<section class="verlauf summen" aria-label="Summen">
          <div class="verlauf-titel"><b>${txs.length} ${txs.length === 1 ? 'Umsatz' : 'Umsätze'}</b></div>
          <dl class="verlauf-zahlen">${alles
            ? zelle('Eingänge', txs.filter((t) => t.amount > 0)) + zelle('Abgänge', txs.filter((t) => t.amount < 0)) + zelle('Summe', txs)
            : zelle('Einnahmen', zaehlt.filter((t) => !K.istAusgabe(t))) + zelle('Ausgaben', zaehlt.filter((t) => K.istAusgabe(t))) + zelle('Saldo', zaehlt)}</dl>
          ${um && !alles ? `<p class="muted small">${um} ${um === 1 ? 'Umbuchung steht' : 'Umbuchungen stehen'} in der Liste, ${um === 1 ? 'zählt' : 'zählen'} aber nicht mit.</p>` : ''}
        </section>`;
  }

  const gefunden = () => imFilter().filter((t) => passt(suche, [t.raw, titel(t.raw), ...marken(t), t.merchant, t.beschreibung, t.artikel, t.category, t.zweck, F.name(t.turnus)]));

  const aktiveRegeln = () => S.rules().filter((r) => !r.bis); // ohne die archivierten

  // Nur für die Anzeige alphabetisch. Die Reihenfolge in S.rules() entscheidet, welche Regel gewinnt.
  // Doppelte Regeln stehen oben und direkt untereinander.
  const nachText = new Intl.Collator('de', { numeric: true });
  function regelnSortiert() {
    const abc = (a, b) => nachText.compare(`${a.pattern} ${a.pattern2 || ''}`, `${b.pattern} ${b.pattern2 || ''}`) || (a.amount || 0) - (b.amount || 0);
    const gruppen = [...groupBy(aktiveRegeln().sort(abc), (r) => window.Rules.schluessel(r) || r.id).values()];
    const doppelt = gruppen.filter((g) => g.length > 1).flat();
    return { doppelt, regeln: [...doppelt, ...gruppen.filter((g) => g.length === 1).flat()] };
  }

  // Filter nach Rhythmus: alle, alle regelmäßigen, ein einzelner Rhythmus (Schlüssel = Monate) oder der Rest
  const gross = (text) => text.charAt(0).toUpperCase() + text.slice(1);
  const REGEL_ARTEN = [['', 'Alle Regeln'], ['fix', 'Regelmäßig wiederkehrend'], ...Object.entries(F.NAMEN).map(([m, name]) => [m, gross(name)]), ['sonstige', 'Sonstige']];
  const regelnDerArt = (art, regeln) => regeln.filter((r) => !art || (art === 'fix' ? !!r.turnus : art === 'sonstige' ? !r.turnus : String(r.turnus) === art));
  const REGEL_ANSICHTEN = { kategorie: 'Kategorie', rhythmus: 'Rhythmus', abc: 'A–Z' };

  function regelWahl() {
    const optionen = (arten) => arten.map(([art, text]) => `<option value="${art}" ${art === regelArt ? 'selected' : ''}>${text} (${regelnDerArt(art, aktiveRegeln()).length})</option>`).join('');
    return `<label>Rhythmus<select id="rule-art">${optionen(REGEL_ARTEN.slice(0, 2))}<optgroup label="Einzelner Rhythmus">${optionen(REGEL_ARTEN.slice(2, -1))}</optgroup>${optionen(REGEL_ARTEN.slice(-1))}</select></label>
      <div class="sortieren regel-ansicht" role="group" aria-label="Regeln ordnen"><span class="muted small">Ordnen:</span><div class="seg">${Object.entries(REGEL_ANSICHTEN).map(([k, text]) => `<button type="button" class="${k === regelAnsicht ? 'active' : ''}" data-regel-ansicht="${k}" aria-pressed="${k === regelAnsicht}">${text}</button>`).join('')}</div></div>`;
  }

  // Eine Zeile je Regel, Antippen öffnet sie. Der Händler steht vorn, danach sucht man.
  function regelZeile(r, doppelt) {
    const texte = [r.pattern, r.pattern2].filter(Boolean).map((x) => `„${esc(x)}“`).join(' und ');
    const kategorie = regelAnsicht !== 'kategorie' || doppelt || r.bis; // sonst steht sie schon über der Gruppe
    return `<li><button class="tx tx-btn" type="button" data-edit-rule="${esc(r.id)}">
      <span class="tx-main"><span class="tx-merchant">${esc(r.merchant)}</span>${doppelt ? '<span class="chip chip-warn">doppelt</span>' : ''}${r.turnus ? `<span class="regel-turnus">${F.name(r.turnus)}${fixSymbol(r.turnus)}</span>` : ''}</span>
      <span class="tx-sub"><span class="regel-texte">${texte}${r.amount ? ` · nur ${money(r.amount)}` : ''}${r.bis ? ` · gilt bis ${esc(dateDE(r.bis))}` : ''}</span>${kategorie ? `<span class="chip ${r.category ? '' : 'chip-warn'}">${esc(r.category || K.OHNE)}</span>` : ''}</span>
    </button></li>`;
  }

  // [Schlüssel, Überschrift, Regeln]. Doppelte stehen immer zuerst, archivierte zuletzt.
  function regelGruppen(regeln, doppelt, archiv) {
    const rest = regeln.filter((r) => !doppelt.includes(r));
    const abc = [...rest].sort((a, b) => nachText.compare(a.merchant, b.merchant)); // sonst bleibt die Ordnung nach Text
    const gruppen = regelAnsicht === 'abc' ? [['abc', 'Alle von A bis Z', abc]]
      : regelAnsicht === 'rhythmus' ? REGEL_ARTEN.filter(([art]) => art && art !== 'fix').map(([art, text]) => [art, text, regelnDerArt(art, abc)])
      : [...groupBy(abc, (r) => r.category || '')].sort((a, b) => nachText.compare(a[0], b[0])).map(([k, liste]) => [`k ${k}`, k || K.OHNE, liste]);
    return [['doppelt', 'Doppelte Regeln', regeln.filter((r) => doppelt.includes(r))], ...gruppen, ['archiv', 'Archiv', archiv]].filter(([, , liste]) => liste.length);
  }

  // Gruppen sind anfangs zu, beim Suchen und Filtern offen. Was man selbst auf- oder zuklappt, gilt je Fall getrennt.
  const regelnEng = () => !!(regelSuche.trim() || regelArt);
  const gruppeId = (key) => `${regelnEng()} ${regelAnsicht} ${key}`;
  const gruppeOffen = (key) => regelAuf.get(gruppeId(key)) ?? (regelnEng() || key === 'doppelt' || key === 'abc');
  function regelnGezeigt() {
    const { doppelt, regeln: alle } = regelnSortiert();
    const s = regelSuche.trim();
    const gesucht = (liste) => regelnDerArt(regelArt, liste).filter((r) => passt(s, [r.pattern, r.pattern2, r.amount && money(r.amount), r.merchant, r.category || K.OHNE, F.name(r.turnus)]));
    const regeln = gesucht(alle);
    const archiv = gesucht(S.rules().filter((r) => r.bis)).sort((a, b) => nachText.compare(a.merchant, b.merchant));
    return { alle, regeln, doppelt, gruppen: regelGruppen(regeln, doppelt, archiv) };
  }

  function regelListe() {
    const { alle, regeln, doppelt, gruppen } = regelnGezeigt();
    if (!S.rules().length) return '';
    if (!gruppen.length) return `<p class="muted small" role="status">Keine Regel gefunden.${regelArt && !regelSuche.trim() ? ' Den Rhythmus wählst du in einer Regel unter „Regelmäßig wiederkehrend“.' : ''}</p>`;
    const alleOffen = gruppen.every(([key]) => gruppeOffen(key));
    return `<div class="regel-kopf"><span class="muted small" role="status">${regelnEng() ? `${regeln.length} von ${alle.length} Regeln` : 'Antippen zum Bearbeiten'}</span>${gruppen.length > 1 ? `<button class="link link-edit" type="button" data-regel-alle="${alleOffen ? 'zu' : 'auf'}">${alleOffen ? 'Alle zuklappen' : 'Alle aufklappen'}</button>` : ''}</div>
      ${gruppen.map(([key, name, liste]) => `<details class="regel-gruppe" data-regel-gruppe="${esc(key)}" ${gruppeOffen(key) ? 'open' : ''}>
        <summary><span>${esc(name)}</span><span class="muted">${liste.length}</span></summary>
        <ul class="tx-list">${liste.map((r) => regelZeile(r, doppelt.includes(r))).join('')}</ul>
      </details>`).join('')}`;
  }

  function regelnZeigen() {
    const y = window.scrollY;
    document.getElementById('rule-list').innerHTML = regelListe();
    stehenBleiben(y);
  }

  // Gleicher Buchungstext (Leerzeichen egal) = ein Eintrag unter „Prüfen“. PayPal und Amazon getrennt, damit die Zeichen stimmen.
  const pruefKey = (t) => `${window.Rules.ohneLeer(t.raw)}\n${t.ruleId || ''}\n${marken(t).join()}`;
  const pruefGruppe = (key) => ({ key, ids: S.transactions().filter((t) => !t.category && pruefKey(t) === key).map((t) => t.id) });
  function erledigtMerken(art, id, vorher, { key, ids }) {
    erledigt = { art, id, vorher, key, ids, marke: nurMarke };
    pruefOffen = null;
  }
  // Umsätze des zuletzt gespeicherten Eintrags, die jetzt eine Kategorie haben
  function erledigteUmsaetze() {
    if (!erledigt || (erledigt.art === 'regel' && !S.rule(erledigt.id))) return [];
    const txs = S.transactions().filter((t) => t.category && erledigt.ids.includes(t.id));
    return erledigt.marke === nurMarke ? txs : mitMarke(txs);
  }
  // Was gespeichert wurde, mit Knöpfen zum Korrigieren. passt: false, wenn die Regel den Eintrag gar nicht trifft.
  function erledigtTeil(t, passt) {
    const regel = erledigt.art === 'regel' && S.rule(erledigt.id);
    const text = regel ? `${passt ? '✓ Regel gespeichert' : 'Die gespeicherte Regel passt hier nicht'}: ${regelText(regel)}. ${passtAuf(regel.id)}`
      : `✓ Zugeordnet: <b>${esc(t.category)}</b>${[...new Set([t.merchant, t.beschreibung, F.name(t.turnus)])].filter(Boolean).map((x) => ` · ${esc(x)}`).join('')}`;
    return `<p class="${passt ? 'erledigt-text' : 'hint-warn'}" role="status">${text}</p>
      <div class="pruef-wahl"><button class="btn" type="button" data-korrektur="aendern">${regel ? 'Regel ändern' : 'Ändern'}</button><button class="btn" type="button" data-korrektur="zurueck">Rückgängig</button></div>`;
  }

  // Die beiden Unterdialoge unter „Prüfen“. g: Umsätze mit gleichem Buchungstext.
  const katWahl = () => `<label>Kategorie<select name="category" required><option value="">Bitte wählen…</option>${S.categories().map((c) => `<option>${esc(c)}</option>`).join('')}</select></label>`;

  // Ein Feld für den eigenen Text am Bankumsatz, gespeichert als beschreibung. Bis v0.40 gab es daneben den Händler
  // (merchant). Er bleibt gespeichert und zählt weiter, bis jemand den Text ändert. t: ohne angewandte Regeln.
  function eigenerText({ merchant, beschreibung }) {
    if (!merchant || !beschreibung) return merchant || beschreibung || '';
    const [m, b] = [merchant, beschreibung].map((x) => x.toUpperCase());
    return b.includes(m) ? beschreibung : m.includes(b) ? merchant : `${merchant} – ${beschreibung}`;
  }
  function textWerte(text, t) {
    return text === eigenerText(t).trim() ? {} : { beschreibung: text || null, merchant: null };
  }
  function textFeld(t, regel) {
    const hinweis = !regel ? '' : t.merchant && t.merchant !== regel.merchant
      ? `In der Auswertung zählt der Umsatz zu „${t.merchant}“. Änderst du den Text, zählt er zu „${regel.merchant}“ (per Regel).`
      : `In der Auswertung zählt der Umsatz zu „${regel.merchant}“ (per Regel).`;
    return `<label>${NAMENSFELD} (freiwillig)<input name="text" value="${esc(eigenerText(t))}" placeholder="${esc(regel ? `${regel.merchant} (per Regel)` : 'Von wem oder wofür?')}" autocomplete="off"></label>
      ${hinweis ? `<p class="muted small regel-hilfe">${esc(hinweis)}</p>` : ''}`;
  }

  function einzelnTeil(g) {
    if (g.count > 1) return `<p class="muted small">Umsatz antippen und Kategorie wählen.</p><ul class="tx-list">${g.umsaetze.map(txRow).join('')}</ul>`;
    const t = S.transaction(g.umsaetze[0].id);
    const bar = (S.account(t.accountId) || {}).type === 'cash'; // Bei Bargeld steht der eigene Text schon in raw
    return `<form class="rule-form" data-einzeln="${esc(t.id)}">
      ${bar ? '' : textFeld(t, g.regel)}
      ${katWahl()}
      <button class="btn btn-primary">Zuordnen</button>
    </form>`;
  }

  // Freiwilliger zweiter Text einer Regel, z. B. für mehrere Verträge beim selben Anbieter.
  const zweiterText = (r) => `<label>Und enthält auch (freiwillig)<input name="pattern2" value="${esc(r && r.pattern2)}" placeholder="z. B. Kennzeichen, Vertragsnummer" autocomplete="off"></label>
      <p class="muted small regel-hilfe">Mit zweitem Text gilt die Regel nur, wenn beide vorkommen, egal ob im Titel oder im Verwendungszweck.</p>`;
  // Freiwilliger Betrag, z. B. für ein Abo, das die Bank nicht von anderen Käufen unterscheidet.
  // umsaetze: ihre Beträge stehen zum Antippen daneben, die häufigsten zuerst.
  function betragFeld(r, umsaetze) {
    const betraege = [...groupBy(umsaetze, (t) => window.Rules.cent(t.amount))].filter(([c]) => c).sort((a, b) => b[1].length - a[1].length).slice(0, 4).map(([c]) => c / 100);
    return `<label>Nur bei Betrag in EUR (freiwillig)<input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" value="${r && r.amount ? r.amount.toFixed(2) : ''}" placeholder="z. B. Abo-Preis" autocomplete="off"></label>
      <div class="betrag-wahl">${betraege.map((b) => `<button class="btn" type="button" data-betrag="${b.toFixed(2)}" aria-label="Betrag ${money(b)} übernehmen">${money(b)}</button>`).join('')}</div>
      <p class="muted small regel-hilfe">Mit Betrag gilt die Regel nur für genau diesen Betrag und hat Vorrang vor Regeln ohne Betrag.</p>`;
  }
  // Regelmäßige Zahlung? Gibt es nur in Regeln, damit alle Umsätze einer Regel gleich zählen.
  function turnusFeld(wert) {
    const option = (v, text) => `<option value="${v}" ${v === (wert ?? '') ? 'selected' : ''}>${text}</option>`;
    return `<label>Regelmäßig wiederkehrend<select name="turnus">${option('', 'nein')}${Object.entries(F.NAMEN).map(([m, text]) => option(Number(m), text)).join('')}</select></label>`;
  }
  const turnusWert = (fd) => (fd.get('turnus') ? Number(fd.get('turnus')) : null);

  const regelWerte = (fd) => ({ pattern: fd.get('pattern').trim(), pattern2: fd.get('pattern2').trim() || null, amount: parseFloat(fd.get('amount')) || null, merchant: fd.get('merchant').trim(), category: fd.get('category'), turnus: turnusWert(fd) });
  function passtAuf(id) {
    const n = S.transactions().filter((t) => t.ruleId === id).length;
    return `Sie passt auf ${n} ${n === 1 ? 'Umsatz' : 'Umsätze'}.`;
  }

  function regelTeil(g) {
    const unbekannt = !g.regel && window.Rules.ohneHaendler(g.raw);
    const muster = g.regel ? g.regel.pattern : unbekannt ? '' : window.Rules.suggestPattern(g.raw);
    return `${unbekannt ? '<p class="hint-warn">Die Bank nennt hier keinen Händler. Eine Regel passt deshalb kaum, besser einzeln zuordnen. Für ein Abo geht es mit dem Text „PP.“ und dem genauen Betrag.</p>' : ''}
    <form class="rule-form" data-rule="${esc(g.regel ? g.regel.id : '')}">
      <label>Text enthält<input name="pattern" value="${esc(muster)}" required></label>
      ${zweiterText(g.regel)}
      ${betragFeld(g.regel, g.umsaetze)}
      <p class="hint-warn" data-doppelt role="status" hidden></p>
      <label>${NAMENSFELD}<input name="merchant" value="${esc(g.regel ? g.regel.merchant : titleCase(muster))}" required></label>
      ${katWahl()}
      ${turnusFeld(g.regel && g.regel.turnus)}
      <button class="btn btn-primary">Regel speichern</button>
    </form>`;
  }

  // ---------- Views ----------
  const views = {
    dashboard() {
      const txs = S.transactions();
      const months = [...new Set(txs.map((t) => monthKey(t.date)))].sort().reverse();
      if (!months.length) return emptyState();
      const cur = months.includes(monat) ? monat : months[0];
      const stelle = months.indexOf(cur);
      const imMonat = txs.filter((t) => monthKey(t.date) === cur);
      const curTx = imMonat.filter((t) => K.zaehlt(t));
      const ausgaben = curTx.filter((t) => K.istAusgabe(t));
      const einnahmen = curTx.filter((t) => !K.istAusgabe(t));
      const income = sum(einnahmen);
      const spend = sum(ausgaben);
      const fix = ausgaben.filter((t) => t.turnus);
      const flexibel = ausgaben.filter((t) => !t.turnus);
      const einFix = einnahmen.filter((t) => K.istFixeEinnahme(t.category));
      const einFlexibel = einnahmen.filter((t) => !K.istFixeEinnahme(t.category));
      const zeigtEinnahmen = artFilter.startsWith('ein');
      const [art, keine, auswahl] = {
        einnahmen: ['Einnahmen', 'Einnahmen', einnahmen],
        einfix: ['Fixe Einnahmen', 'fixen Einnahmen', einFix],
        einflexibel: ['Flexible Einnahmen', 'flexiblen Einnahmen', einFlexibel],
        fix: ['Fixe Ausgaben', 'fixen Ausgaben', fix],
        flexibel: ['Flexible Ausgaben', 'flexiblen Ausgaben', flexibel]
      }[artFilter] || ['Ausgaben', 'Ausgaben', ausgaben];
      const byCat = [...groupBy(auswahl, (t) => t.category || K.OHNE)]
        .map(([k, v]) => [k, sum(v)]).sort((a, b) => (zeigtEinnahmen ? b[1] - a[1] : a[1] - b[1]));
      const open = txs.filter((t) => !t.category).length;
      if (!byCat.some(([k]) => k === katFilter)) katFilter = ''; // z. B. nach dem Umbuchen des letzten Eintrags
      // Dieselben Umsätze, aus denen die Summe der Kategorie oder Kachel besteht
      const liste = katFilter ? auswahl.filter((t) => (t.category || K.OHNE) === katFilter) : artFilter ? auswahl : imMonat;
      const gefiltert = katFilter || (artFilter && art);
      const gezeigte = gefiltert ? sortiert(liste) : sortiert(liste).slice(0, 5);
      const vor = Z.vormonat(Z.stand(txs, S.accounts()), cur);
      // Mehr Einnahmen sind grün, mehr Ausgaben rot. Beträge ohne Vorzeichen, „+“ heißt immer „mehr“.
      const vergleich = (istAusgabe) => {
        if (!vor) return '';
        const bisTag = (m) => Math.abs(sum(txs.filter((t) => monthKey(t.date) === m && Number(t.date.slice(8)) <= vor.tag && K.zaehlt(t) && K.istAusgabe(t) === istAusgabe)));
        const d = Math.round(bisTag(cur) - bisTag(vor.monat));
        const text = d ? `${d > 0 ? '+' : '−'}${money0(Math.abs(d))}` : 'wie';
        return `<span class="bilanz-vergleich"><span class="${!d ? '' : (d > 0) === istAusgabe ? 'neg' : 'pos'}">${text}</span> ${d ? 'ggü. ' : ''}${vor.laeuft ? `1.–${vor.tag}. ${esc(monatKurz(vor.monat))}` : esc(monthLabel(vor.monat))}</span>`;
      };
      const zeile = (name, wert, farbe) => {
        const an = artFilter === name.toLowerCase();
        return `<button class="bilanz-zeile ${an ? 'active' : ''}" type="button" data-art="${name.toLowerCase()}" aria-pressed="${an}"><span>${name}${vergleich(name === 'Ausgaben')}</span><span class="bilanz-wert ${farbe}">${money0(wert)}</span></button>`;
      };
      const teil = (name, art, wert, prozent) => {
        const an = artFilter === art;
        return `<button class="teil ${an ? 'active' : ''}" type="button" data-art="${art}" aria-pressed="${an}"><span class="teil-name"><span class="teil-punkt anteil-${name.toLowerCase()}"></span>${name}${prozent === null ? '' : `<span class="teil-prozent">${prozent} %</span>`}</span><span class="teil-wert">${money0(wert)}</span></button>`;
      };
      // Balken und Beträge unter Einnahmen und Ausgaben. Anteile in ganzen Prozent, ohne sie, wenn es nichts
      // zu teilen gibt, z. B. weil Rückerstattungen oder Rückbuchungen überwiegen.
      const teile = (fixArt, fixWert, flexArt, flexWert, vorzeichen) => {
        const teilbar = (fixWert + flexWert) * vorzeichen > 0 && fixWert * vorzeichen >= 0 && flexWert * vorzeichen >= 0;
        const p = teilbar ? Math.round((fixWert / (fixWert + flexWert)) * 100) : null;
        return `<div class="anteil" aria-hidden="true">${p === null ? '' : `<span class="anteil-fix" data-anteil="${p}"></span><span class="anteil-flexibel" data-anteil="${100 - p}"></span>`}</div>
            <div class="teile">${teil('Fix', fixArt, fixWert, p)}${teil('Flexibel', flexArt, flexWert, p === null ? null : 100 - p)}</div>`;
      };
      const pfeil = (richtung, ziel, text) => blaetterKnopf(richtung, ziel && `data-monat="${ziel}"`, `${text}${ziel ? `: ${monthLabel(ziel)}` : ''}`);
      return `
        <div class="monat-kopf">
          ${pfeil('zurueck', months[stelle + 1], 'Voriger Monat')}
          <h1 aria-live="polite">${esc(monthLabel(cur))}</h1>
          ${pfeil('vor', months[stelle - 1], 'Nächster Monat')}
          ${stelle ? '<button class="link link-edit" type="button" data-blaettern="neu" data-monat="">Neuester</button>' : ''}
        </div>
        <div class="wisch-feld"><details class="bilanz kachel klapp-kachel" data-kachel="bilanz" data-aktiv="${artFilter}" ${kachelOffen.has('bilanz') ? 'open' : ''}>
          <summary class="kachel-kopf"><h2>Monatsbilanz${letzterImport(txs)}</h2><span class="nur-zu"><span class="saldo-wort">Saldo</span> ${money0(income + spend)}</span></summary>
          <div class="bilanz-einnahmen" role="group" aria-label="Einnahmen">
            ${zeile('Einnahmen', income, 'pos')}
            ${teile('einfix', sum(einFix), 'einflexibel', sum(einFlexibel), 1)}
          </div>
          <div class="bilanz-ausgaben" role="group" aria-label="Ausgaben">
            ${zeile('Ausgaben', spend, 'neg')}
            ${teile('fix', sum(fix), 'flexibel', sum(flexibel), -1)}
          </div>
          <div class="bilanz-zeile bilanz-saldo"><span>Saldo</span><span class="bilanz-wert">${money0(income + spend)}</span></div>
        </details>
        ${stelle ? '' : kontenUndDepots(txs)}</div>
        <a class="fix-link" href="#/reports?by=fix">Alle Fixkosten und Abos &rsaquo;</a>
        ${umstellHinweis()}
        ${S.backupFaellig ? '<a class="notice" href="#/settings?ziel=backup">Zeit für ein Backup &rsaquo;</a>' : ''}
        ${open ? `<a class="notice" href="#/review">${open} ${open === 1 ? 'Umsatz' : 'Umsätze'} prüfen &rsaquo;</a>` : ''}
        <h2 id="kat-kopf">${art} nach Kategorie</h2>
        <p class="muted small">${byCat.length ? 'Oben oder hier antippen, um nur die passenden Umsätze zu sehen.' : `Keine ${keine} in diesem Monat.`}</p>
        <table class="table" ${byCat.length ? '' : 'hidden'}>
          <tbody>${byCat.map(([k, v]) => `<tr class="kat-zeile ${k === katFilter ? 'active' : ''}" data-kat="${esc(k)}"><td><button class="kat-knopf" type="button" aria-pressed="${k === katFilter}">${esc(k)}</button></td><td class="num">${money(v)}</td></tr>`).join('')}</tbody>
        </table>
        <div class="liste-kopf" id="liste-kopf">
          <h2>${gefiltert ? `${esc(gefiltert)} · ${esc(monthLabel(cur))} (${liste.length})` : `${nachBetrag ? 'Größte' : 'Neueste'} Umsätze · ${esc(monthLabel(cur))}`}</h2>
          ${gefiltert ? '<button class="link link-edit" type="button" data-filter-weg>Filter aufheben</button>' : ''}
        </div>
        ${liste.length > 1 ? sortierWahl() : ''}
        ${gezeigte.length ? `<ul class="tx-list">${gezeigte.map(txRow).join('')}</ul>` : ''}
        ${!gefiltert && imMonat.length > gezeigte.length ? `<a class="fix-link" href="${umsatzLink(cur)}">Alle ${imMonat.length} Umsätze · ${esc(monthLabel(cur))} &rsaquo;</a>` : ''}`;
    },

    transactions() {
      return `
        <h1>Umsätze</h1>
        <div class="toolbar">
          <input id="q" type="search" value="${esc(suche)}" placeholder="Beschreibung, Artikel, Händler oder Kategorie suchen" autocomplete="off">
          <button class="btn" id="add-cash">+ Bargeld</button>
          <label class="btn">CSV importieren<input id="csv-import" type="file" accept="${window.DATEI_ARTEN}" hidden></label>
        </div>
        <details class="filter" id="filter" ${filterOffen ? 'open' : ''}><summary>Filter</summary>${filterFelder()}</details>
        <p class="muted small">Zum Bearbeiten oder Löschen einen Umsatz antippen.</p>
        <div id="umsatz-liste">${umsatzListe()}</div>
        <p class="muted small">Der CSV-Import liest das Girokonto der ING, die Transaktionen von Trade Republic und Scalable Capital (siehe <a href="#/depot">Depot</a>) und die Bestellungen von Amazon.</p>
        <details class="hilfe"><summary>Amazon-Artikel übernehmen</summary>
          <ol class="small">
            <li>Bei Amazon <a href="https://www.amazon.de/hz/privacy-central/data-requests/preview.html" target="_blank" rel="noopener noreferrer">die eigenen Daten anfordern</a>, „Ihre Bestellungen“ genügt.</li>
            <li>Den Link in der E-Mail von Amazon bestätigen und auf die zweite E-Mail mit dem Download warten.</li>
            <li>Die ZIP-Datei entpacken. Gebraucht wird „Order History.csv“. Bitte nicht in Excel öffnen und speichern, das kann Beträge verändern.</li>
            <li>Zuerst die Umsätze der Bank importieren, dann oben mit „CSV importieren“ die Amazon-Datei wählen.</li>
          </ol>
          <p class="muted small">Gespeichert werden nur Artikel und Bestellnummer, verschlüsselt. Adressen und alles andere bleiben in der Datei.</p>
        </details>`;
    },

    review() {
      const offen = S.transactions().filter((t) => !t.category);
      const fertig = new Set(erledigteUmsaetze().map((t) => t.id));
      const all = S.transactions().filter((t) => fertig.has(t.id) || (!t.category && mitMarke([t]).length));
      // One entry per distinct raw text (ignoring spaces), with count and total. The last one saved stays as its own entry.
      const open = [...groupBy(all, (t) => (fertig.has(t.id) ? 'erledigt' : pruefKey(t)))].map(([key, v]) => ({ key, fertig: key === 'erledigt', raw: window.Rules.ohneUmbruch(v.map((t) => t.raw)), regel: S.rule(v[0].ruleId), umsaetze: v, amount: sum(v), count: v.length, date: v[0].date, zweck: v[0].zweck }));
      if (!open.length && !offen.length) return `<h1>Prüfen</h1><p class="ok">Alle Umsätze haben eine Kategorie.</p>`;
      const rest = erledigt && open.find((g) => !g.fertig && (g.key === erledigt.key || g.umsaetze.some((t) => erledigt.ids.includes(t.id))));
      if (rest && fertig.size) { // direkt über den übrigen mit gleichem Text
        const [f] = open.splice(open.findIndex((g) => g.fertig), 1);
        open.splice(open.indexOf(rest), 0, f);
      }
      const daneben = rest && !fertig.size && erledigt.art === 'regel' && S.rule(erledigt.id) ? rest : null; // Regel trifft den Eintrag nicht
      const nurFertig = open.length > 0 && open.every((g) => g.fertig);
      return `
        <h1>Prüfen</h1>
        ${nurFertig ? `<p class="ok">Alle ${offen.length ? `${nurMarke}-` : ''}Umsätze haben eine Kategorie.</p>` : '<p class="muted">Umsätze ohne Kategorie. Ordne sie einzeln zu oder lege eine Regel an, die auch für künftige Umsätze gilt.</p>'}
        ${markenWahl(offen)}
        ${open.length ? '' : `<p class="ok">Alle ${nurMarke}-Umsätze haben eine Kategorie.</p>`}
        ${open.length ? inStuecken(open, (g) => {
          const art = pruefOffen && pruefOffen.key === g.key ? pruefOffen.art : '';
          const knopf = (a, text) => `<button class="btn" type="button" data-pruef="${a}" aria-expanded="${art === a}">${text}</button>`;
          return `
          <li class="tx review-item ${g.fertig ? 'erledigt' : ''}" data-key="${esc(g.key)}">
            <div class="tx-main"><span class="tx-merchant">${markenZeichen(g.umsaetze[0])}${esc(titelKurz(g.raw))}</span><span class="tx-amount ${g.amount < 0 ? 'neg' : 'pos'}">${money(g.amount)}</span></div>
            ${g.count === 1 && g.umsaetze[0].artikel ? `<span class="tx-artikel">${esc(g.umsaetze[0].artikel)}</span>` : ''}
            ${g.zweck ? `<span class="tx-raw">${esc(g.zweck)}</span>` : ''}
            <div class="tx-sub"><span>${g.count === 1 ? esc(dateDE(g.date)) : `${g.count}× · zuletzt ${esc(dateDE(g.date))}`}</span></div>
            ${g.fertig || g === daneben ? erledigtTeil(g.umsaetze[0], g.fertig) : ''}
            ${g.fertig ? '' : `<div class="pruef-wahl">${knopf('einzeln', 'Einzeln zuordnen')}${knopf('regel', g.regel ? 'Regel ergänzen' : 'Regel anlegen')}</div>`}
            ${art === 'einzeln' ? einzelnTeil(g) : art === 'regel' ? regelTeil(g) : ''}
          </li>`;
        }) : ''}`;
    },

    reports() {
      const by = (location.hash.match(/by=(fix|verbrauch|kredit)/) || [])[1] || '';
      return `
        <div class="ausw-kopf"><h1>Auswertung</h1><div class="seg">${[['', 'Entwicklung'], ['fix', 'Fixkosten'], ['verbrauch', 'Verbrauch'], ['kredit', 'Kredit']].map(([k, text]) => `<a href="#/reports${k && `?by=${k}`}" class="${k === by ? 'active' : ''}" ${k === by ? 'aria-current="page"' : ''}>${text}</a>`).join('')}</div></div>
        ${by === 'fix' ? fixkosten() : by === 'kredit' ? kredit.html() : by ? verbrauch.html() : entwicklung()}`;
    },

    depot: () => depot.html(),

    settings() {
      const { doppelt } = regelnSortiert();
      const warnung = (text) => `<span class="chip chip-warn">${text}</span>`;
      return `
        <h1>Einstellungen</h1>
        ${einstKachel('sicherheit', 'Sicherheit', 'Sperren, Passwort, Abmelden', '', `
          <p class="muted small">Angemeldet als ${esc(S.email)}. Die App sperrt sich nach ${SPERRE_MIN} Minuten ohne Eingabe und beim Schließen des Tabs. Neuladen geht ohne Passwort.</p>
          <button class="btn" id="lock">Jetzt sperren</button>
          <button class="btn" id="reload">Daten aktualisieren</button>
          <button class="btn" id="change-pw">Finanz-Passwort ändern (Tresor)</button>
          <button class="btn" id="new-code">Neuer Notfall-Code</button>
          <button class="btn btn-ghost" id="logout">Abmelden</button>
        `)}
        ${einstKachel('regeln', 'Regeln', 'Umsätze zuordnen', `${doppelt.length ? warnung(`${doppelt.length} doppelt`) : ''}${aktiveRegeln().length}`, `
          ${doppelt.length ? `<p class="hint-warn">${doppelt.length} Regeln sind gleich wie eine andere. Sie stehen oben in der Liste. Öffne die überzähligen und lösche oder archiviere sie.</p>` : ''}
          <button class="btn" id="add-rule" type="button">+ Neue Regel</button>
          ${S.rules().length ? `<input id="rule-q" type="search" value="${esc(regelSuche)}" placeholder="Text, Händler oder Kategorie suchen" aria-label="Regeln durchsuchen" autocomplete="off">${regelWahl()}` : ''}
          <div id="rule-list">${regelListe()}</div>
        `)}
        ${einstKachel('kategorien', 'Kategorien', 'Anlegen, umbenennen, löschen', S.kategorienPlan() ? warnung('prüfen') : S.categories().length, `
          ${S.kategorienPlan() ? umstellHinweis() : `<ul class="rule-list">${S.categories().map((c) => `<li><span><b>${esc(c)}</b>${K.istEinnahme(c) ? ` <span class="muted small">Einnahme, ${K.istFixeEinnahme(c) ? 'fix' : 'flexibel'}</span>` : ''}</span>${c === K.UMBUCHUNG ? '<span class="muted small">fest, zählt nicht mit</span>' : `<span class="rule-actions"><button class="link link-edit" type="button" data-edit-cat="${esc(c)}">Umbenennen</button><button class="link" type="button" data-del-cat="${esc(c)}">Löschen</button></span>`}</li>`).join('')}</ul>
          <p class="muted small">Beginnt der Name mit „Einnahme“, zählen Geldeingänge als Einnahme, mit „fix“ im Namen als fixe, sonst als flexible. Bei allen anderen mindern sie die Ausgaben, z. B. Rückerstattungen.</p>
          <button class="btn" id="add-cat">+ Kategorie</button>`}
        `)}
        ${kontenKarte()}
        ${einstKachel('backup', 'Backup', 'Daten sichern und einspielen', S.backupFaellig ? warnung('fällig') : '', `
          <p class="muted small">Die Datei ist verschlüsselt. Zum Einspielen braucht ihr das Finanz-Passwort, das beim Export galt.</p>
          <button class="btn" id="backup-export">JSON exportieren</button>
          <label class="btn">JSON importieren<input id="backup-import" type="file" accept="application/json,.json" hidden></label>
        `)}
        <p class="muted small">Version ${esc(cfg.version)}</p>`;
    }
  };

  // ---------- Auswertung ----------
  // Ausgaben stehen hier als positive Zahlen, damit „+“ bei der Veränderung „mehr ausgegeben“ heißt.
  const ausgabenSumme = (arr) => -sum(arr) + 0;
  const monatKurz = (k) => new Date(k + '-01T12:00:00').toLocaleDateString('de-DE', { month: 'short' }).replace('.', '');
  // Pfeil zum Blättern. ziel: Attribut mit dem Ziel für blaettern(), leer am Rand.
  function blaetterKnopf(richtung, ziel, text) {
    return pfeil(richtung, `data-blaettern="${richtung}" ${ziel || 'disabled'}`, text);
  }
  function pfeil(richtung, angaben, text) {
    return `<button class="blaettern" type="button" ${angaben} data-richtung="${richtung}" aria-label="${esc(text)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${richtung === 'vor' ? 'M9 5l7 7-7 7' : 'M15 5l-7 7 7 7'}"/></svg></button>`;
  }

  // „Okt–Nov 2026“, über den Jahreswechsel „Nov 2025–Jan 2026“
  function spanne(monate) {
    const [a, b] = [monate[0], monate[monate.length - 1]];
    if (a === b) return monthLabel(a);
    return `${a.slice(0, 4) === b.slice(0, 4) ? monatKurz(a) : monthLabel(a)}–${monthLabel(b)}`;
  }

  // Konten, zu denen es etwas zu zeigen gibt
  function kontenMitDaten() {
    const da = new Set(S.transactions().map((t) => t.accountId));
    return S.accounts().filter((k) => da.has(k.id) || (k.staende || []).length);
  }

  // Zeitraum samt den Umsätzen je Monat, für alle Konten zusammen oder nur für eines.
  // Der Zeitraum ist immer derselbe, damit sich die Konten vergleichen lassen.
  // null, wenn es noch keine Umsätze gibt.
  function auswertung(kontoId = auswKonto) {
    const alle = S.transactions();
    const konten = kontenMitDaten();
    const konto = (konten.length > 1 && konten.find((k) => k.id === kontoId)) || null; // es kann inzwischen gelöscht sein
    const gesamt = Z.stand(alle, S.accounts());
    if (!gesamt) return null;
    const eigene = konto ? alle.filter((t) => t.accountId === konto.id) : alle;
    const stand = konto ? Z.kontoStand(gesamt, eigene, konto) : gesamt;
    // Das gewählte Jahr kann wegfallen, z. B. nach dem Löschen oder einem Backup.
    if (typeof zeitraum === 'string' && !Z.jahre(stand).includes(zeitraum)) zeitraum = 6;
    versatz = typeof zeitraum === 'string' ? 0 : Math.min(versatz, Z.letzterVersatz(stand, zeitraum));
    const fenster = Z.fenster(stand, zeitraum, versatz);
    const jeMonat = groupBy(eigene.filter((t) => K.zaehlt(t)), (t) => monthKey(t.date));
    const umbuchungen = groupBy(eigene.filter((t) => !K.zaehlt(t)), (t) => monthKey(t.date));
    const werte = (m) => {
      const txs = jeMonat.get(m) || [];
      const aus = txs.filter((t) => K.istAusgabe(t));
      const ein = txs.filter((t) => !K.istAusgabe(t));
      const einFix = ein.filter((t) => K.istFixeEinnahme(t.category));
      const einFlexibel = ein.filter((t) => !K.istFixeEinnahme(t.category));
      return { ein: sum(ein), einFix: sum(einFix), einFlexibel: sum(einFlexibel), aus: ausgabenSumme(aus), fix: ausgabenSumme(aus.filter((t) => t.turnus)), flexibel: ausgabenSumme(aus.filter((t) => !t.turnus)), saldo: sum(txs), um: sum(umbuchungen.get(m) || []) };
    };
    return { alle, konten, konto, stand, ...fenster, jeMonat, werte };
  }

  // Kachel in Auswertung und Depot: jedes Thema mit eigener Farbe, einklappbar. farbe: Nummer der Palette (--dp-…), 'grau' oder '' für Grün.
  // wert steht nur zugeklappt im Kopf. klasse und innen gelten für den Inhalt. attrs: eigenes Merken, ob sie offen ist, statt über key.
  function auswKachel(key, farbe, titel, inhalt, { wert = '', karte = '', klasse = '', innen = '', attrs = `data-ausw-kachel="${key}" ${kachelZu.has(key) ? '' : 'open'}` } = {}) {
    return `<details class="kachel klapp-kachel ausw-kachel ${farbe ? `dp-farbe-${farbe}` : ''}" ${karte ? `data-karte="${esc(karte)}"` : ''} ${attrs}>
        <summary class="kachel-kopf"><h2>${titel}</h2>${wert ? `<span class="nur-zu">${wert}</span>` : ''}</summary>
        <div class="ausw-innen ${klasse}" ${innen}>${inhalt}</div>
      </details>`;
  }

  function entwicklung() {
    const a = auswertung();
    if (!a) return emptyState();
    if (!a.monate.includes(verlaufMonat)) verlaufMonat = ''; // z. B. nach dem Löschen oder einem neuen Import
    const jahr = typeof zeitraum === 'string';
    const option = (wert, text, an) => `<option value="${esc(wert)}" ${an ? 'selected' : ''}>${esc(text)}</option>`;
    const wahl = `${kontoWahl(a, option)}
        <select id="ausw-zeitraum" aria-label="Zeitraum">${Z.WAHL.map((n) => option(n, `${n} Monate`, n === zeitraum)).join('')}<optgroup label="Ganzes Jahr">${Z.jahre(a.stand).map((j) => option(j, `Jahr ${j}`, j === zeitraum)).join('')}</optgroup></select>`;
    const ziele = Z.nachbarn(a.stand, zeitraum, versatz);
    const pfeil = (richtung, text) => {
      const ziel = ziele[richtung];
      const monate = ziel === null ? [] : (jahr ? Z.fenster(a.stand, ziel) : Z.fenster(a.stand, zeitraum, ziel)).monate;
      return blaetterKnopf(richtung, monate.length && `data-abschnitt="${ziel}"`, `${text}${monate.length ? `: ${spanne(monate)}` : ''}`);
    };
    const mitPfeilen = (titel) => `${pfeil('zurueck', 'Früherer Zeitraum')}${titel}${pfeil('vor', 'Späterer Zeitraum')}`;
    // Eine Leiste für alles, was die Seite steuert: Konto, Länge des Zeitraums und Blättern
    const leiste = `<div class="ausw-leiste" role="group" aria-label="Auswahl für die Auswertung">
        <div class="ausw-felder">${wahl}</div>
        <div class="ausw-zeit">${pfeil('zurueck', 'Früherer Zeitraum')}<h2 aria-live="polite">${esc(spanne(a.monate))}</h2>${versatz ? '<button class="link link-edit" type="button" data-blaettern="neu" data-abschnitt="0">Neueste</button>' : ''}${pfeil('vor', 'Späterer Zeitraum')}</div>
      </div>`;
    return `${leiste}${verlauf(a)}${kontostaende(a)}${einzelneKonten(a)}${rangliste(a, mitPfeilen)}`;
  }

  // Auswahl ganz oben. Alles darunter gilt für dieses Konto.
  function kontoWahl(a, option) {
    if (a.konten.length < 2) return '';
    return `<select id="ausw-konto" aria-label="Konto">${option('', 'Alle Konten', !a.konto)}${a.konten.map((k) => option(k.id, k.name, a.konto && k.id === a.konto.id)).join('')}</select>`;
  }

  // Farben wie im Diagramm: Einnahmen grün, Ausgaben rot, Saldo nach Vorzeichen, 0 € bleibt neutral
  function wertFarbe(k, wert) {
    if (!Math.round(wert) || k === 'um') return '';
    return k.startsWith('ein') || (k === 'saldo' && wert > 0) ? 'pos' : 'neg';
  }

  // Unter den Gesamtzahlen: dieselben Werte je Konto. Antippen zeigt das Konto mit seinen Diagrammen.
  function einzelneKonten(a) {
    if (a.konto || a.konten.length < 2) return '';
    const staende = new Map(mitStand(a.alle).map(({ konto, v }) => [konto.id, v]));
    const zeile = (k) => {
      const b = auswertung(k.id);
      const summe = (name) => a.monate.reduce((s, m) => s + b.werte(m)[name], 0);
      const v = staende.get(k.id);
      const tag = v && frueher(monatsende(a.monate[a.monate.length - 1]), v.bis);
      // Die Spaltennamen stehen sichtbar nur einmal im Kopf, für Screenreader hier in jeder Zeile.
      const zelle = (name, k, wert = summe(k)) => `<b class="${wertFarbe(k, wert)}"><span class="nur-vorlesen">${name} </span>${money0(wert)}</b>`;
      const stand = k.type === 'cash' ? '' : v && tag >= v.von ? [`Stand ${dateDE(tag).slice(0, 6)}`, money0(v.am(tag))] : ['Kontostand', '–'];
      return `<li><button class="tx tx-btn konto-zeile" type="button" data-konto-wahl="${esc(k.id)}">
          <span class="konto-name">${esc(k.name)} <span class="konto-mehr" aria-hidden="true">›</span><span class="nur-vorlesen">, Diagramme zeigen</span></span>
          ${zelle('Einnahmen', 'ein')}${zelle('Ausgaben', 'aus')}${zelle('Saldo', 'saldo')}${stand ? `<span class="konto-tag">${stand[0]}</span><b class="konto-stand">${stand[1]}</b>` : ''}
        </button></li>`;
    };
    return auswKachel('einzelne', 7, 'Einzelne Konten', `<div class="tx-list konto-liste"><div class="konto-zeile konto-kopf" aria-hidden="true"><span>Einnahmen</span><span>Ausgaben</span><span>Saldo</span></div>
      <ul>${a.konten.map(zeile).join('')}</ul></div>`);
  }

  // Werte unter dem Diagramm: der angetippte Monat, sonst Durchschnitt und Summe des Zeitraums.
  // Immer gleich viele Zeilen, damit beim Antippen darunter nichts springt.
  function verlaufWerte(a, m) {
    const gesamt = !m && a.monate.length > 1;
    const monatNr = m || a.monate[a.monate.length - 1];
    const summe = (monate, k) => monate.reduce((s, x) => s + a.werte(x)[k], 0);
    const spalten = gesamt
      ? [
        { titel: 'Ø pro Monat', zeit: a.voll.length ? spanne(a.voll) : 'zu wenig Monate', wert: (k) => (a.voll.length ? summe(a.voll, k) / a.voll.length : null) },
        { titel: 'Gesamt', zeit: spanne(a.monate), wert: (k) => summe(a.monate, k) }
      ]
      : [{ titel: monthLabel(monatNr), zeit: a.stand.luecke(monatNr) || 'ganzer Monat', wert: (k) => a.werte(monatNr)[k] }];
    // Die Zahlen eines Monats führen zu den Umsätzen, aus denen sie bestehen.
    const arten = { ein: 'einnahmen', einFix: 'einfix', einFlexibel: 'einflexibel', aus: 'ausgaben', fix: 'fix', flexibel: 'flexibel', um: 'umbuchung' };
    const zelle = (k, text) => {
      // Der Saldo eines Kontos hat keine eigene Liste: Die Umsätze des Kontos enthalten auch Umbuchungen.
      if (gesamt || (a.konto && k === 'saldo')) return text;
      const ziel = a.konto ? umsatzLink(monatNr, a.konto, arten[k]) : k === 'saldo' ? umsatzLink(monatNr) : `#/dashboard?m=${monatNr}&amp;a=${arten[k]}`;
      return `<a class="zahl-link" href="${ziel}" aria-label="${k === 'saldo' ? 'Saldo' : ARTEN[arten[k]][0]} ${text}, Umsätze zeigen">${text}</a>`;
    };
    const feld = (k, wert) => `<td class="${wertFarbe(k, wert)}">${zelle(k, wert === null ? '–' : money0(wert))}</td>`;
    const zeile = (name, k, klasse = '') => `<tr class="${klasse}"><th scope="row">${name}</th>${spalten.map((x) => feld(k, x.wert(k))).join('')}</tr>`;
    return `<div id="verlauf-werte" data-monat="${m || ''}">
        <table class="zeitraum-werte">
          <thead><tr><td></td>${spalten.map((x) => `<th scope="col">${esc(x.titel)}<span>${esc(x.zeit)}</span></th>`).join('')}</tr></thead>
          <tbody>${zeile('Einnahmen', 'ein')}${zeile('Fix', 'einFix', 'davon')}${zeile('Flexibel', 'einFlexibel', 'davon')}${zeile('Ausgaben', 'aus')}${zeile('Fix', 'fix', 'davon')}${zeile('Flexibel', 'flexibel', 'davon')}${zeile('Saldo', 'saldo', 'saldo')}${a.konto ? zeile('Umbuchungen', 'um', 'umbuchungen') : ''}</tbody>
        </table>
        <div class="verlauf-fuss">${gesamt ? '<span class="muted small">Monat antippen, um seine Werte zu sehen.</span>' : a.konto ? `<a class="fix-link" href="${umsatzLink(monatNr, a.konto)}">Umsätze dieses Kontos &rsaquo;</a>` : `<a class="fix-link" href="#/dashboard?m=${monatNr}">Zur Übersicht &rsaquo;</a><a class="fix-link" href="${umsatzLink(monatNr)}">Alle Umsätze &rsaquo;</a>`}</div>
      </div>`;
  }

  // Oben Einnahmen neben Ausgaben (beide fix und flexibel gestapelt), darunter der Saldo mit dem Betrag an jedem Balken.
  // Größen stehen in data-stil, render() setzt sie, denn style="…" verbietet die CSP.
  function verlauf(a) {
    const daten = a.monate.map((m) => ({ m, ...a.werte(m), luecke: a.stand.luecke(m) }));
    // Der höchste Balken im gezeigten Zeitraum bestimmt die Skala
    const skala = Z.skala(Math.max(...daten.map((d) => Math.max(Math.max(0, d.einFix) + Math.max(0, d.einFlexibel), Math.max(0, d.fix) + Math.max(0, d.flexibel)))));
    const max = skala[skala.length - 1];
    const hoch = Math.max(0, ...daten.map((d) => d.saldo));
    const tief = Math.min(0, ...daten.map((d) => d.saldo));
    const spann = hoch - tief || 1;
    const null0 = (-tief / spann) * 100;
    const hoehe = (v, von) => `height:${((Math.max(0, v) / von) * 100).toFixed(2)}%`;
    // Flexibel steht über Fix. Ohne Betrag fehlt das Stück ganz, sonst bliebe oben eine Lücke.
    const saeule = (...stuecke) => `<span class="v-saeule">${stuecke.map(([klasse, v]) => (v > 0 ? `<span class="${klasse}" data-stil="${hoehe(v, max)}"></span>` : '')).join('')}</span>`;
    const legende = (name, fix, flexibel) => `<span>${name}<span class="teil-punkt ${fix}"></span>Fix<span class="teil-punkt ${flexibel}"></span>Flexibel</span>`;
    const linie = (prozent, wert, text = money0(wert)) => `<div class="v-linie ${wert ? '' : 'v-null'}" data-stil="bottom:${prozent.toFixed(2)}%"><span>${text}</span></div>`;
    // Betrag mit Vorzeichen, ohne €, damit er auf dem Handy über den Balken passt
    const saldoText = (v) => { const n = Math.round(v); return `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toLocaleString('de-DE')}`; };
    // Auf dem Handy stehen die Beträge hochkant, wenn sie nebeneinander nicht passen: ab 7 Monaten oder ab 10.000 €
    const eng = daten.length > 6 || (daten.length > 3 && Math.max(hoch, -tief) >= 9999.5);
    const saldo = (d) => {
      const minus = d.saldo < 0;
      const lage = minus ? `top:${(100 - null0).toFixed(2)}%` : `bottom:${null0.toFixed(2)}%`;
      return `<span class="v-saldo ${minus ? 'v-minus' : ''}" data-stil="${lage};${hoehe(Math.abs(d.saldo), spann)}">${d.luecke === 'keine Daten' ? '' : `<span class="v-wert">${saldoText(d.saldo)}</span>`}</span>`;
    };
    const beschreibung = (d) => `${monthLabel(d.m)}${d.luecke ? `, ${d.luecke}` : ''}: Einnahmen ${money0(d.ein)}, Ausgaben ${money0(d.aus)}, Saldo ${money0(d.saldo)}`;
    const ohneDaten = a.konto && a.stand.bis && daten.some((d) => d.luecke === 'keine Daten');
    const teilweise = daten.filter((d) => d.luecke && !(ohneDaten && d.luecke === 'keine Daten'));
    const hinweis = [
      teilweise.length ? `${teilweise.map((d) => `${monthLabel(d.m)} (${d.luecke})`).join(', ')}: blasser, ${teilweise.length > 1 ? 'zählen' : 'zählt'} nicht in Ø und Vergleich${a.monate.length > 1 ? ', aber in „Gesamt“' : ''}.` : '',
      ohneDaten ? `Umsätze auf diesem Konto gibt es vom ${dateDE(a.stand.von)} bis ${dateDE(a.stand.bis)}.` : '',
      a.voll.length ? '' : 'Durchschnitte gibt es ab zwei vollen Monaten.',
      a.monate.length < (typeof zeitraum === 'string' ? 0 : zeitraum) ? `Umsätze gibt es erst ab ${monthLabel(a.stand.erster)}.` : ''
    ].filter(Boolean).join(' ');
    return `
      <div class="wisch-feld">${auswKachel('verlauf', '', 'Einnahmen und Ausgaben', `<div class="v-legende">${legende('Einnahmen', 'v-ein', 'v-ein-flexibel')}${legende('Ausgaben', 'v-fix', 'v-flexibel')}</div>
        <div class="v-diagramm">
          <div class="v-achse v-haupt" aria-hidden="true">${skala.map((w) => linie((w / max) * 100, w)).join('')}</div>
          <div class="v-achse v-unten" aria-hidden="true">${linie(null0, 0, '<b>Saldo</b> €')}</div>
          <div class="v-monate">${daten.map((d) => `<button type="button" class="v-monat ${d.luecke ? 'v-teil' : ''}" data-verlauf="${d.m}" aria-pressed="${d.m === verlaufMonat}" aria-label="${esc(beschreibung(d))}">
            <span class="v-haupt">${saeule(['v-ein-flexibel', d.einFlexibel], ['v-ein', d.einFix])}${saeule(['v-flexibel', d.flexibel], ['v-fix', d.fix])}</span>
            <span class="v-unten">${saldo(d)}</span>
            <span class="v-name">${esc(monatKurz(d.m))}</span></button>`).join('')}</div>
        </div>
        ${verlaufWerte(a, verlaufMonat)}
        ${hinweis ? `<p class="muted small">${esc(hinweis)}</p>` : ''}`, { karte: 'verlauf', klasse: `verlauf ${daten.length > 6 ? 'viele' : ''} ${eng ? 'v-eng' : ''}`, wert: `<span class="saldo-wort">Saldo</span> ${money0(daten.reduce((s, d) => s + d.saldo, 0))}` })}</div>`;
  }

  // ---------- Kontostand ----------
  const bankkonten = () => S.accounts().filter((k) => k.type !== 'cash' && k.type !== 'depot');
  // Alle Verläufe reichen bis zum ersten Umsatz oder Stand irgendeines Bankkontos zurück.
  function mitStand(txs) {
    const konten = bankkonten();
    const ids = new Set(konten.map((k) => k.id));
    let ab = '';
    const pruefen = (d) => { if (!ab || d < ab) ab = d; };
    for (const t of txs) if (ids.has(t.accountId)) pruefen(t.date);
    for (const k of konten) for (const s of k.staende || []) pruefen(s.datum);
    return konten.map((konto) => ({ konto, v: window.Kontostand.verlauf(konto, txs, ab) })).filter((x) => x.v);
  }
  const vortag = (d) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); };
  const monatsende = (m) => `${m}-${Z.tageIm(m)}`;
  const frueher = (a, b) => (a < b ? a : b);

  // Verläufe für die Auswertung: das gewählte Konto oder alle Konten mit bekanntem Stand als Summe
  function gezeigteStaende(a) {
    const liste = mitStand(a.alle);
    if (a.konto) return liste.filter(({ konto }) => konto.id === a.konto.id);
    return liste.length > 1 ? [{ konto: { id: '', name: 'alle Konten' }, v: window.Kontostand.gesamt(liste.map(({ konto, v }) => ({ ...v, name: konto.name }))) }] : liste;
  }

  // Zeile unter „Monatsbilanz“. Importe vor v0.83.0 haben keinen Zeitpunkt, bis zum nächsten steht dort der neueste Bankumsatz.
  function letzterImport(txs) {
    const am = S.accounts().map((k) => k.importAm || 0).reduce((a, b) => Math.max(a, b), 0);
    const banken = new Set(bankkonten().map((k) => k.id));
    const bis = am ? '' : txs.reduce((a, t) => (banken.has(t.accountId) && t.date > a ? t.date : a), '');
    const text = am ? `Letzter Import ${new Date(am).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}` : bis ? `Bankumsätze bis ${esc(dateDE(bis))}` : '';
    return text && `<span class="bilanz-vergleich">${text}</span>`;
  }

  // Übersicht, nur im neuesten Monat: jedes Konto mit dem letzten bekannten Stand, auch wenn der älter ist, und die Depots.
  // Beide alphabetisch. Frühere Kontostände stehen in der Auswertung, frühere Kurse kennt die App nicht.
  function kontenUndDepots(txs) {
    const zeile = (name, ziel, text, wert) => `<a class="bilanz-zeile bilanz-stand" href="${ziel}"><span>${esc(name)} &rsaquo;<span class="bilanz-vergleich">${text}</span></span><span class="bilanz-wert">${wert === null ? '–' : money0(wert)}</span></a>`;
    const konten = mitStand(txs).sort((a, b) => nachText.compare(a.konto.name, b.konto.name)).map(({ konto, v }) => {
      return { wert: v.am(v.bis), html: zeile(konto.name, `#/reports?ziel=kontostand&amp;konto=${encodeURIComponent(konto.id)}`, `Stand ${esc(dateDE(v.bis))}`, v.am(v.bis)) };
    });
    const depots = depot.werte().sort((a, b) => nachText.compare(a.name, b.name)).map((d) => {
      const text = d.wert === null ? (d.id === 'krypto' ? 'Bestand fehlt' : 'Kurse fehlen') : `${d.id === 'krypto' ? 'Stand' : 'Kurse vom'} ${esc(dateDE(d.datum))}${d.ohne ? `, ${d.ohne} ohne Kurs` : ''}`;
      return { wert: d.wert, fehlt: d.wert === null || (d.id !== 'krypto' && d.ohne > 0), html: zeile(d.name, `#/depot?konto=${encodeURIComponent(d.id)}`, text, d.wert) };
    });
    const summe = (liste) => money0(liste.reduce((s, x) => s + (x.wert || 0), 0));
    // Anfangs zu. Die Summe und ein Hinweis auf fehlende Kurse stehen deshalb im Kopf.
    const kachel = (titel, liste) => {
      if (!liste.length) return '';
      const key = titel.toLowerCase();
      const bekannt = liste.some((x) => x.wert !== null);
      return `<details class="bilanz kachel klapp-kachel kachel-${key}" data-kachel="${key}" ${kachelOffen.has(key) ? 'open' : ''}>
          <summary class="kachel-kopf"><h2>${titel}${liste.some((x) => x.fehlt) ? '<span class="bilanz-vergleich">unvollständig</span>' : ''}</h2><span>${bekannt ? summe(liste) : '–'}</span></summary>
          ${liste.map((x) => x.html).join('')}</details>`;
    };
    if (!konten.length && !depots.length) return '';
    return `<div class="bestaende">${kachel('Konten', konten)}${kachel('Depots', depots)}</div>
        ${konten.length && depots.some((x) => x.wert !== null) ? `<div class="bilanz bestand-summe"><div class="bilanz-zeile"><b>Konten und Depots zusammen</b><span class="bilanz-wert">${summe([...konten, ...depots])}</span></div></div>` : ''}`;
  }

  // Stände von Tag zu Tag in diesen Monaten. Der erste Wert ist der Stand davor.
  function tagesstaende(v, monate) {
    const punkte = [];
    monate.forEach((m, i) => {
      const tage = Z.tageIm(m);
      for (let t = 1; t <= tage; t++) {
        const datum = `${m}-${String(t).padStart(2, '0')}`;
        if (datum < v.von || datum > v.bis) continue;
        if (!punkte.length) punkte.push({ x: i + (t - 1) / tage, wert: v.am(vortag(datum)) });
        punkte.push({ x: i + t / tage, datum, wert: v.am(datum) });
      }
    });
    return punkte;
  }

  function kontostandWerte(a, konto, v, m) {
    const p = tagesstaende(v, m ? [m] : a.monate);
    const werte = p.map((x) => x.wert);
    const zelle = (name, wert) => `<div><dt>${name}</dt><dd>${p.length ? money0(wert) : '–'}</dd></div>`;
    return `<div class="karten-werte" data-werte="stand-${esc(konto.id)}" data-monat="${m || ''}">
        <div class="verlauf-titel stand-titel"><span><b>${esc(m ? monthLabel(m) : spanne(a.monate))}</b> <span class="muted small">${p.length ? `bis ${esc(dateDE(p[p.length - 1].datum))}` : 'keine Daten'}</span></span>${m ? `<a class="fix-link" href="${umsatzLink(m, konto)}">Umsätze &rsaquo;</a>` : ''}</div>
        <dl class="verlauf-zahlen stand-zahlen">${zelle('Anfang', werte[0])}${zelle('Ende', werte[werte.length - 1])}${zelle('Tiefster', Math.min(...werte))}${zelle('Höchster', Math.max(...werte))}</dl>
      </div>`;
  }

  function kontostaende(a) {
    const konten = gezeigteStaende(a);
    if (!konten.length) {
      return (a.konto ? a.konto.type !== 'cash' : bankkonten().length) ? `<div id="kontostand">${auswKachel('kontostand', 1, 'Kontostand', `<p>Noch kein Kontostand bekannt.</p>
        <p class="muted small">Importiere deine Bank-CSV unter <a href="#/transactions">Umsätze</a> einfach noch einmal. Vorhandene Umsätze werden nicht doppelt angelegt, die App übernimmt nur die Spalte „Saldo“. Oder trage einen Stand in den <a href="#/settings?ziel=kontostand">Einstellungen</a> ein.</p>`)}</div>` : '';
    }
    return `<div id="kontostand">${konten.map(({ konto, v }) => kontostandKarte(a, konto, v, a.konto ? '' : ohneStand(a))).join('')}</div>`;
  }

  // Was im Gesamtstand fehlt
  function ohneStand(a) {
    const bekannt = new Set(mitStand(a.alle).map(({ konto }) => konto.id));
    const fehlt = a.konten.filter((k) => !bekannt.has(k.id));
    if (!fehlt.length) return '';
    return `<p class="muted small">Nicht im Kontostand enthalten: ${esc(fehlt.map((k) => k.name).join(', '))}.${fehlt.some((k) => k.type !== 'cash') ? ' Den Stand eines Bankkontos kannst du in den <a href="#/settings?ziel=kontostand">Einstellungen</a> eintragen.' : ''}</p>`;
  }

  // Stufenlinie, denn zwischen zwei Buchungen ändert sich der Stand nicht.
  function kontostandKarte(a, konto, v, fuss) {
    const karte = (inhalt, mehr) => `<div class="wisch-feld">${auswKachel('kontostand', 1, `Kontostand · ${esc(konto.name)}`, inhalt + fuss, { karte: `stand-${konto.id}`, ...mehr })}</div>`;
    const punkte = tagesstaende(v, a.monate);
    const teile = (v.teile || [v]).filter((t) => t.von < t.belegtAb && t.belegtAb > `${a.monate[0]}-01`);
    const angenommen = teile.map((t) => `<p class="muted small">Gestrichelt: ${t.name ? `Von ${esc(t.name)}` : 'Von diesem Konto'} gibt es vor dem ${esc(dateDE(t.belegtAb))} keine Umsätze. Bis dahin nimmt die App den Stand vor der ersten Buchung an (${money0(t.am(vortag(t.belegtAb)))}).</p>`).join('');
    if (!punkte.length) return karte('<p class="muted small">Keine Daten in diesem Zeitraum.</p>', { klasse: 'verlauf' });
    const werte = punkte.map((p) => p.wert);
    const hoch = Math.max(...werte);
    let tief = Math.min(...werte);
    if (tief > 0 && tief < hoch * 0.4) tief = 0;
    const schritt = Z.glatt(Math.max(1, (hoch - tief) / 3));
    const unten = Math.floor(tief / schritt) * schritt;
    const oben = Math.max(unten + schritt, Math.ceil(hoch / schritt) * schritt);
    const y = (w) => ((w - unten) / (oben - unten)) * 100;
    const x = (p) => (p.x / a.monate.length) * 100;
    const linien = Array.from({ length: Math.round((oben - unten) / schritt) + 1 }, (_, i) => unten + i * schritt);
    const pfad = (liste) => liste.map((p, i) => (i ? `H${x(p).toFixed(2)}V${(100 - y(p.wert)).toFixed(2)}` : `M${x(p).toFixed(2)} ${(100 - y(p.wert)).toFixed(2)}`)).join('');
    // Gestrichelt, solange der Stand mindestens eines Kontos nur angenommen ist
    const grenze = punkte.filter((p) => (p.datum || a.monate[0]) < v.belegtAb).length;
    const ohneDaten = punkte.slice(0, grenze), mitDaten = punkte.slice(Math.max(0, grenze - 1));
    const letzter = punkte[punkte.length - 1];
    const beschreibung = (m) => {
      const p = tagesstaende(v, [m]);
      return `${monthLabel(m)}: ${p.length ? `Kontostand am ${dateDE(p[p.length - 1].datum)} ${money0(p[p.length - 1].wert)}` : 'keine Daten'}`;
    };
    return karte(`
        <div class="v-diagramm">
          <div class="v-achse v-haupt" aria-hidden="true">${linien.map((w) => `<div class="v-linie ${w ? '' : 'v-null'}" data-stil="bottom:${y(w).toFixed(2)}%"><span>${money0(w)}</span></div>`).join('')}</div>
          <div class="v-kurve v-haupt" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none">${ohneDaten.length > 1 ? `<path class="v-angenommen" d="${pfad(ohneDaten)}"/>` : ''}${mitDaten.length > 1 ? `<path d="${pfad(mitDaten)}"/>` : ''}</svg><span class="v-punkt" data-stil="left:${x(letzter).toFixed(2)}%;bottom:${y(letzter.wert).toFixed(2)}%"></span></div>
          <div class="v-monate">${a.monate.map((m) => `<button type="button" class="v-monat" data-verlauf="${m}" aria-pressed="${m === verlaufMonat}" aria-label="${esc(beschreibung(m))}"><span class="v-haupt"></span><span class="v-name">${esc(monatKurz(m))}</span></button>`).join('')}</div>
        </div>
        ${kontostandWerte(a, konto, v, verlaufMonat)}
        ${angenommen}
        ${v.luecken.map((l) => `<p class="hint-warn">Zwischen ${esc(dateDE(l.von))} und ${esc(dateDE(l.bis))} passen Kontostand und Umsätze${l.name ? ` bei ${esc(l.name)}` : ''} nicht zusammen (Differenz ${money(Math.abs(l.betrag))}). Vermutlich fehlen Umsätze aus dieser Zeit.</p>`).join('')}`, { klasse: `verlauf ${a.monate.length > 6 ? 'viele' : ''}`, wert: money0(letzter.wert) });
  }

  async function kontostandEintragen(id) {
    const konto = S.account(id);
    const v = window.Kontostand.verlauf(konto, S.transactions());
    const letzter = S.transactions().find((t) => t.accountId === id); // neueste zuerst
    const datum = v ? v.bis : letzter ? letzter.date : Z.heute();
    const fd = await dialog(`Kontostand · ${konto.name}`, `
      <label>Datum<input name="datum" type="date" value="${esc(datum)}" required></label>
      <label>Stand am Ende dieses Tages in EUR<input name="betrag" type="number" step="0.01" value="${v ? v.am(datum).toFixed(2) : ''}" required></label>
      <p class="muted small">Daraus und aus den Umsätzen berechnet die App alle anderen Tage. Am genauesten ist ein Tag, bis zu dem alle Umsätze importiert sind. Der Wert ersetzt den bisherigen.</p>`, 'Speichern');
    if (fd) tun(null, async () => { await S.kontostandSetzen(id, fd.get('datum'), parseFloat(fd.get('betrag'))); toast('Kontostand gespeichert.'); });
  }

  const EINST_SYMBOLE = {
    sicherheit: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
    backup: '<path d="M12 4v10M8 10.5l4 4 4-4M5 19.5h14"/>',
    kontostand: '<rect x="3.5" y="6" width="17" height="12.5" rx="2"/><path d="M3.5 10.5h17M7 15h3"/>',
    kategorien: '<path d="M4 4.5h7l9 9-6.5 6.5-9-9z"/><path d="M8.2 8.6h.01"/>',
    regeln: '<path d="M10 6.5h10M10 12h10M10 17.5h10M4 6.5l1.2 1.2L7.5 5.4M4 12l1.2 1.2 2.3-2.3M4 17.5l1.2 1.2 2.3-2.3"/>'
  };
  // Kachel der Einstellungen, anfangs zu. rechts: Anzahl oder Warnung, auch im zugeklappten Zustand sichtbar.
  function einstKachel(key, titel, text, rechts, inhalt) {
    return `<details class="card kachel einst einst-${key}" id="einst-${key}" data-einst="${key}" ${einstOffen.has(key) ? 'open' : ''}>
          <summary><span class="einst-symbol"><svg viewBox="0 0 24 24" aria-hidden="true">${EINST_SYMBOLE[key]}</svg></span><span class="einst-titel"><h2>${titel}</h2><span class="muted small">${text}</span></span><span class="einst-rechts">${rechts}</span></summary>
          <div class="einst-inhalt">${inhalt}</div>
        </details>`;
  }

  function kontenKarte() {
    if (!bankkonten().length) return '';
    const txs = S.transactions();
    return einstKachel('kontostand', 'Kontostand', 'Stand je Bankkonto', bankkonten().length, `
          <p class="muted small">Kommt beim CSV-Import aus der Spalte „Saldo“. Fehlt sie, kannst du einen Stand von Hand eintragen.</p>
          <ul class="rule-list">${bankkonten().map((k) => {
            const v = window.Kontostand.verlauf(k, txs);
            return `<li><span><b>${esc(k.name)}</b><br><span class="muted">${v ? `${money(v.am(v.bis))} am ${esc(dateDE(v.bis))}` : 'noch kein Stand'}</span></span><span class="rule-actions"><button class="link link-edit" type="button" data-kontostand="${esc(k.id)}">${v ? 'Ändern' : 'Eintragen'}</button></span></li>`;
          }).join('')}</ul>`);
  }

  // Veränderung des Monatsdurchschnitts gegenüber dem Vergleichszeitraum
  function veraenderung(jetzt, vorher) {
    const d = Math.round(jetzt - vorher);
    if (!d) return '<span>unverändert</span>';
    const zeichen = d > 0 ? '+' : '−';
    const prozent = vorher > 0 ? Math.round((Math.abs(jetzt - vorher) / vorher) * 100) : null;
    // Bei winzigem Ausgangswert sagt die Prozentzahl nichts.
    return `<span class="${d > 0 ? 'neg' : 'pos'}">${zeichen}${money0(Math.abs(d))}${prozent && prozent < 1000 ? ` (${zeichen}${prozent} %)` : ''}</span>`;
  }

  // Ausgaben nach Kategorie oder Händler, die größten zuerst
  // mitPfeilen: setzt die Pfeile zum Blättern um eine Überschrift
  function rangliste(a, mitPfeilen) {
    const schluessel = (t) => (nachHaendler ? haendlerVon(t) : t.category || K.OHNE);
    const name = (k, v) => (nachHaendler ? haendlerName(k, v) : k);
    const ausgaben = (monate) => monate.flatMap((m) => a.jeMonat.get(m) || []).filter((t) => K.istAusgabe(t));
    const schnitt = (txs, monate) => ausgabenSumme(txs.filter((t) => monate.includes(monthKey(t.date)))) / monate.length;
    const davor = groupBy(ausgaben(a.vorher), schluessel);
    const zeilen = [...groupBy(ausgaben(a.monate), schluessel)].map(([k, v]) => ({
      k, name: name(k, v), txs: v, summe: ausgabenSumme(v),
      jeMonat: a.monate.map((m) => ausgabenSumme(v.filter((t) => monthKey(t.date) === m))),
      schnitt: a.voll.length ? schnitt(v, a.voll) : null,
      vorher: a.vorher.length ? schnitt(davor.get(k) || [], a.vorher) : null
    })).sort((x, y) => y.summe - x.summe);
    const groesste = Math.max(1, ...zeilen.map((z) => z.summe));
    const GRENZE = 15;
    // Eine aufgeklappte Zeile bleibt sichtbar, auch wenn sie im neuen Zeitraum weiter unten steht.
    const sichtbar = alleZeilen || zeilen.length <= GRENZE + 3 ? zeilen : zeilen.filter((z, i) => i < GRENZE || z.k === zeileOffen);
    const dim = (wert, text) => `<button type="button" class="${wert === nachHaendler ? 'active' : ''}" data-dim="${wert ? 'merchant' : 'category'}" aria-pressed="${wert === nachHaendler}">${text}</button>`;
    const zeile = (z) => {
      const offen = z.k === zeileOffen;
      return `<li><button class="tx tx-btn rang" type="button" data-zeile="${esc(z.k)}" aria-expanded="${offen}">
          <span class="tx-main"><span class="tx-merchant">${esc(z.name)}</span><span class="tx-amount">${money0(z.summe)}</span></span>
          <span class="rang-balken" aria-hidden="true"><span data-stil="width:${((Math.max(0, z.summe) / groesste) * 100).toFixed(2)}%"></span></span>
          ${z.schnitt === null ? '' : `<span class="tx-sub"><span>Ø ${money0(z.schnitt)} / Monat</span>${z.vorher === null ? '' : veraenderung(z.schnitt, z.vorher)}</span>`}
        </button>${offen ? details(z) : ''}</li>`;
    };
    // Umsätze einer Zeile in einem Monat oder von m bis zu einem späteren
    const zeilenLink = (k, m, bis) => umsatzLink(m, a.konto, 'ausgaben', ...(nachHaendler ? ['', k] : [k, '']), bis);
    // Ein Monat mit Umsätzen führt zu genau diesen unter „Umsätze“.
    const monatZeile = (z, m, betrag, max) => {
      const luecke = a.stand.luecke(m);
      const inhalt = `<span>${esc(monthLabel(m))}</span><span class="rang-balken"><span data-stil="width:${((Math.max(0, betrag) / max) * 100).toFixed(2)}%"></span></span><span class="num">${luecke === 'keine Daten' ? '–' : money0(betrag)}</span>`;
      const ziel = z.txs.some((t) => monthKey(t.date) === m) && zeilenLink(z.k, m);
      return `<li class="${luecke ? 'v-teil' : ''}">${ziel ? `<a href="${ziel}">${inhalt}<span class="rang-pfeil" aria-hidden="true">›</span></a>` : `<div>${inhalt}</div>`}</li>`;
    };
    // Darüber: alle Umsätze des gezeigten Zeitraums auf einmal
    const gesamtZeile = (z) => `<li class="rang-gesamt"><a href="${zeilenLink(z.k, a.monate[0], a.monate[a.monate.length - 1])}"><span>Gesamt</span><span>${z.txs.length} ${z.txs.length === 1 ? 'Umsatz' : 'Umsätze'}</span><span class="num">${money0(z.summe)}</span><span class="rang-pfeil" aria-hidden="true">›</span></a></li>`;
    const details = (z) => {
      const max = Math.max(1, ...z.jeMonat);
      return `<div class="rang-details">
          <p class="muted small">Antippen zeigt die Umsätze.</p>
          <ul class="rang-monate">${a.monate.length > 1 ? gesamtZeile(z) : ''}${a.monate.map((m, i) => monatZeile(z, m, z.jeMonat[i], max)).join('')}</ul>
        </div>`;
    };
    // Die Tabelle steht außerhalb vom .wisch-feld, sie scrollt selbst seitwärts.
    return `
      <div class="wisch-feld">${auswKachel('ausgaben', 8, `Ausgaben nach ${nachHaendler ? 'Händler' : 'Kategorie'}`, `
      <div class="monat-kopf zeit-kopf ausgaben-kopf">${mitPfeilen(`<h3>${esc(spanne(a.monate))}</h3>`)}</div>
      <div class="seg" role="group" aria-label="Ausgaben gruppieren">${dim(false, 'Kategorien')}${dim(true, 'Händler / Beschreibung')}</div>
      <p class="muted small">${a.vorher.length ? `Veränderung: Ø ${esc(spanne(a.voll))} gegenüber ${esc(spanne(a.vorher))}.` : a.voll.length ? 'Für einen Vergleich fehlen volle Monate aus der Zeit davor.' : 'Antippen zeigt die einzelnen Monate.'}</p>
      ${zeilen.length ? `<ul class="tx-list">${sichtbar.map(zeile).join('')}</ul>` : '<p>Keine Ausgaben in diesem Zeitraum.</p>'}
      ${sichtbar.length < zeilen.length ? `<button class="btn" type="button" data-alle="zeilen">Alle ${zeilen.length} anzeigen</button>` : ''}`, { karte: 'ausgaben', klasse: 'ausw-ausgaben', wert: money0(zeilen.reduce((s, z) => s + z.summe, 0)) })}</div>
      ${auswKachel('tabelle', 4, 'Tabelle nach Monaten', tabelleOffen ? tabelle(a, zeilen, zeilenLink) : '', { attrs: `id="tabelle" ${tabelleOffen ? 'open' : ''}` })}
      ${a.konto ? '' : '<button class="btn" id="export-csv">Alle Umsätze als CSV</button>'}
      <p class="muted small">Umbuchungen zwischen den Konten zählen nicht mit. Rückerstattungen sind abgezogen.</p>`;
  }

  // Entsteht erst beim Aufklappen (siehe 'toggle'), bei hunderten Händlern dauert sie sonst jedes Mal mit.
  // Ganze Euro ohne €, damit sechs Monate auf das Handy passen. Der genaue Betrag steht im title.
  // Die Balken einer Zeile messen sich am höchsten Monat derselben Zeile, sonst sähe man bei kleinen Posten nichts.
  // Jede Zahl führt zu den Umsätzen, aus denen sie besteht.
  function tabelle(a, zeilen, zeilenLink) {
    const werte = a.monate.map((m) => a.werte(m));
    const luecken = a.monate.map((m) => a.stand.luecke(m));
    const monate = a.monate.map(monthLabel);
    const text = (v) => (Math.round(v) ? zahl0.format(Math.round(v)).replace('-', '−') : v ? '0' : '–');
    const reihe = (name, zahlen, link, { klasse = '', farbe = () => '', balken = false, lang = name } = {}) => {
      const gesamt = Math.round(zahlen.reduce((x, y) => x + y, 0) * 100) / 100;
      const max = Math.max(1, ...zahlen);
      const ziel = (v, zeit, inhalt, m, bis) => (v ? `<a href="${link(m, bis)}" aria-label="${esc(`${lang}, ${zeit}: ${money(v)}, Umsätze zeigen`)}">${inhalt}</a>` : inhalt);
      const summe = (inhalt) => ziel(gesamt, spanne(a.monate), inhalt, a.monate[0], a.monate[a.monate.length - 1]);
      const zelle = (v, i) => `<td class="${farbe(v)} ${luecken[i] ? 'v-teil' : ''}"${v ? ` title="${esc(`${lang}, ${monate[i]}: ${money(v)}`)}"` : ''}>${ziel(v, monate[i], text(v), a.monate[i])}${balken ? `<span class="mt-balken" aria-hidden="true">${v > 0 ? `<span data-stil="height:${((v / max) * 100).toFixed(1)}%"></span>` : ''}</span>` : ''}</td>`;
      return `<tr class="${klasse}"><th scope="row">${esc(name)}<span class="mt-schmal ${farbe(gesamt)}">${summe(money0(gesamt))}</span></th>${zahlen.map(zelle).join('')}<td class="mt-breit ${farbe(gesamt)}" title="${money(gesamt)}">${summe(text(gesamt))}</td></tr>`;
    };
    // Die Jahreszahl steht nur, wo ein Jahr anfängt.
    const kopf = (m, i) => `<th scope="col">${esc(monatKurz(m))}<span>${!i || m.endsWith('-01') ? m.slice(0, 4) : ''}</span>${luecken[i] ? `<span>${esc(luecken[i])}</span>` : ''}</th>`;
    const summen = [['Einnahmen', 'ein', 'einnahmen'], ['davon fix', 'einFix', 'einfix'], ['davon flexibel', 'einFlexibel', 'einflexibel'], ['Ausgaben', 'aus', 'ausgaben'], ['davon fix', 'fix', 'fix'], ['davon flexibel', 'flexibel', 'flexibel'], ['Saldo', 'saldo', 'saldo'], ...(a.konto ? [['Umbuchungen', 'um', 'umbuchung']] : [])];
    return `<p class="muted small">Zahl antippen zeigt die Umsätze.</p>
      <div class="table-wrap">
        <table class="monats-tabelle">
          <thead><tr><th scope="col">in €<span class="mt-schmal">mit Summe</span></th>${a.monate.map(kopf).join('')}<th scope="col" class="mt-breit">Summe</th></tr></thead>
          <tbody class="mt-summen">${summen.map(([name, k, art]) => reihe(name, werte.map((w) => w[k]), (m, bis) => umsatzLink(m, a.konto, art, '', '', bis), { klasse: name.startsWith('davon') ? 'mt-davon' : `mt-${k}`, farbe: (v) => (name.startsWith('davon') ? '' : wertFarbe(k, v)), lang: k === 'saldo' ? name : ARTEN[art][0] })).join('')}</tbody>
          ${zeilen.length ? `<tbody><tr class="mt-titel"><th scope="rowgroup" colspan="${a.monate.length + 2}"><span>Ausgaben nach ${nachHaendler ? 'Händler / Beschreibung' : 'Kategorie'}</span></th></tr>
          ${zeilen.map((z) => reihe(z.name, z.jeMonat, (m, bis) => zeilenLink(z.k, m, bis), { balken: true })).join('')}</tbody>` : ''}
        </table>
      </div>
      ${zeilen.length ? '<p class="muted small">Die Balken vergleichen die Monate innerhalb einer Zeile, der höchste Monat ist voll.</p>' : ''}`;
  }

  const MONATE = Array.from({ length: 12 }, (_, i) => new Date(2026, i, 1).toLocaleDateString('de-DE', { month: 'long' }));
  const zahl0 = new Intl.NumberFormat(cfg.locale, { maximumFractionDigits: 0 });
  const summe = (arr, wert) => Math.round(arr.reduce((a, x) => a + wert(x), 0) * 100) / 100;

  // Umsätze, an denen der Rhythmus noch von Hand gewählt war, mit dem Weg zu einer passenden Regel
  function frueherListe() {
    const gruppen = F.frueher(S.transactions());
    if (!gruppen.length) return '';
    const karte = (g) => {
      const [t] = g.umsaetze;
      const n = g.umsaetze.length;
      return `<li class="fix-frueher" data-frueher="${esc(g.key)}">
        <p><b>${markenZeichen(t)}${esc(ueberschrift(t))}</b> · ${money(t.amount)}<br>
          <span class="muted small">${n === 1 ? esc(dateDE(t.date)) : `${n} Umsätze, zuletzt ${esc(dateDE(t.date))}`}. ${g.turnus ? `Markiert als ${F.name(g.turnus)}, zählt jetzt als flexibel.` : 'Ausgenommen trotz Regel, zählt jetzt als fix.'}</span></p>
        <div class="betrag-wahl">
          ${g.turnus ? '<button class="btn" type="button" data-frueher-tun="neu">Regel anlegen</button>' : ''}
          ${g.ruleId ? `<button class="btn" type="button" data-fix-regel="${esc(g.ruleId)}">Regel bearbeiten</button>` : ''}
          <button class="btn" type="button" data-frueher-tun="weg">Erledigt</button>
        </div></li>`;
    };
    return auswKachel('frueher', 4, `Früher einzeln markiert (${gruppen.length})`, `<p class="muted small">Ob etwas regelmäßig wiederkehrt, steht jetzt nur noch in der Regel. Diese Umsätze waren einzeln anders markiert. Mit einer passenden Regel verschwinden sie hier, „Erledigt“ entfernt nur die alte Markierung.</p>
        <ul class="tx-list">${gruppen.map(karte).join('')}</ul>`, { attrs: `id="fix-frueher" ${fixFrueherOffen ? 'open' : ''}` });
  }
  async function frueherTun(knopf) {
    const g = F.frueher(S.transactions()).find((x) => x.key === knopf.closest('[data-frueher]').dataset.frueher);
    if (!g) return;
    if (knopf.dataset.frueherTun === 'neu') { neueRegel(g); return; }
    tun(knopf, async () => {
      for (const t of g.umsaetze) await S.updateTransaction(t.id, { turnus: null });
      toast('Alte Markierung entfernt.');
    });
  }

  // Tabelle wie früher in Excel: je Kategorie die Verträge mit Rhythmus, Betrag, Ø pro Monat, pro Jahr und
  // einem x in jedem Monat mit Abbuchung. Am Handy stehen Rhythmus und Betrag unter dem Namen.
  function fixkosten() {
    const vertraege = F.liste(S.transactions(), S.rules());
    const archiv = vertraege.filter((f) => f.regel.bis).sort((a, b) => (a.neu.date < b.neu.date ? 1 : -1));
    const alle = vertraege.filter((f) => !archiv.includes(f));
    const ohne = F.ohneAbbuchung(alle, S.rules()).sort((a, b) => nachText.compare(a.merchant, b.merchant));
    const ohneListe = ohne.length ? auswKachel('ohne', 7, `Noch ohne Abbuchung (${ohne.length})`, `<p class="muted small">Regeln mit Rhythmus, zu denen noch kein Umsatz da ist. Sie fehlen in den Summen.</p>
        <ul class="tx-list">${ohne.map((r) => `<li><button class="tx tx-btn" type="button" data-fix-regel="${esc(r.id)}"><span class="tx-main"><span class="tx-merchant">${esc(r.merchant)}</span><span class="regel-turnus">${F.name(r.turnus)}</span></span></button></li>`).join('')}</ul>`, { attrs: `id="fix-ohne" ${fixOhneOffen ? 'open' : ''}` }) : '';
    const archivListe = archiv.length ? auswKachel('archiv', 'grau', `Archiv (${archiv.length})`, `<p class="muted small">Beendete Verträge, deren Regel archiviert ist. Sie zählen in den Summen oben nicht mit. Antippen zeigt die Regel, dort lässt sie sich zurückholen.</p>
        <ul class="tx-list">${archiv.map((f) => `<li><button class="tx tx-btn" type="button" data-fix-regel="${esc(f.regel.id)}"><span class="tx-main"><span class="tx-merchant">${esc(f.regel.merchant)}</span><span class="tx-amount">${money(f.betrag)}</span></span><span class="tx-sub"><span>zuletzt ${esc(dateDE(f.neu.date))}</span><span>${F.name(f.turnus)}</span></span></button></li>`).join('')}</ul>`, { attrs: `id="fix-archiv" ${fixArchivOffen ? 'open' : ''}` }) : '';
    const frueher = frueherListe();
    if (!alle.length && archiv.length) return `<p>Keine laufenden Fixkosten.</p>${frueher}${ohneListe}${archivListe}`;
    if (!alle.length) return `<p>Noch keine Fixkosten markiert.</p><p class="muted">Wähle in einer Regel unter „Regelmäßig wiederkehrend“ den Rhythmus, z. B. monatlich. Alle passenden Umsätze gelten dann als fix, auch die alten. Regeln bearbeitest du unter <a href="#/settings">Einstellungen</a>.</p>${frueher}${ohneListe}`;

    const aktiv = alle.filter((f) => !f.beendet);
    const proMonat = summe(aktiv, (f) => f.proMonat);
    const proJahr = summe(aktiv, (f) => f.proMonat * 12);
    const jetzt = Number(Z.heute().slice(5, 7)) - 1;
    const gezeigte = fixMonat === null ? alle : aktiv.filter((f) => f.jeMonat[fixMonat]);
    const gruppen = [...groupBy(gezeigte, (f) => f.neu.category || K.OHNE)]
      .map(([name, liste]) => ({ name, liste: [...liste].sort((a, b) => a.beendet - b.beendet), aktiv: liste.filter((f) => !f.beendet) }))
      .sort((a, b) => summe(b.aktiv, (f) => f.proMonat) - summe(a.aktiv, (f) => f.proMonat));

    const alleZu = gruppen.every((g) => fixZu.has(g.name));
    const spalte = (i) => `fix-monat ${i === fixMonat ? 'active' : ''}`;
    const summen = (liste) => `<td class="fix-breit"></td><td class="fix-breit"></td>
      <td class="num">${money(summe(liste, (f) => f.proMonat))}</td><td class="num">${money(summe(liste, (f) => f.proMonat * 12))}</td>
      ${MONATE.map((_, i) => { const v = summe(liste, (f) => f.jeMonat[i]); return `<td class="${spalte(i)}">${v ? zahl0.format(v) : ''}</td>`; }).join('')}`;
    const zeile = (f) => {
      const an = f.key === fixOffen;
      const rhythmus = f.ausgenommen ? '<span class="fix-ende">zählt nicht mit</span>' : f.beendet ? '<span class="fix-ende">vermutlich beendet</span>' : F.name(f.turnus);
      const mal = f.anzahl > 1 ? ` (${f.anzahl} Abbuchungen)` : '';
      // Alle Zahlungen, die für den Betrag zählen oder ausgenommen sind, dazu die neuesten zum Vergleich
      const zahlungen = f.umsaetze.filter((t, i) => i < 12 || t.fixAus || f.aktuell.includes(t));
      const zahlung = (t) => {
        const zaehlt = f.aktuell.includes(t);
        return zaehlt || t.fixAus ? `<li class="fix-zahlung ${zaehlt ? '' : 'fix-aus'}">${txKnopf(t)}<div><span class="muted small">${zaehlt ? 'Zählt für den Betrag' : 'Zählt nicht für den Betrag'}</span><button class="link link-edit" type="button" data-fix-zahlung="${esc(t.id)}">${zaehlt ? 'Nicht zählen' : 'Mitzählen'}</button></div></li>` : txRow(t);
      };
      return `<tr class="fix-zeile ${an ? 'active' : ''} ${f.beendet ? 'fix-beendet' : ''}" data-fix="${esc(f.key)}">
        <td><button class="kat-knopf" type="button" aria-expanded="${an}"><span class="fix-name">${markenZeichen(f.neu)}${esc(f.regel.merchant)}</span><span class="fix-schmal">${rhythmus}<br>${money(f.betrag)}${mal}</span></button></td>
        <td class="fix-breit">${rhythmus}</td><td class="num fix-breit">${money(f.betrag)}</td>
        <td class="num">${f.beendet ? '–' : money(f.proMonat)}</td><td class="num">${f.beendet ? '–' : money(f.proMonat * 12)}</td>
        ${MONATE.map((name, i) => `<td class="${spalte(i)}">${!f.beendet && f.jeMonat[i] ? `<span title="${name}: ${money(f.jeMonat[i])}">x</span>` : ''}</td>`).join('')}
      </tr>${an ? `<tr class="fix-details"><td colspan="17"><div>
        <p class="muted small">Regel: ${esc([f.regel.pattern, f.regel.pattern2].filter(Boolean).join(' + '))} · zuletzt ${esc(dateDE(f.neu.date))}${mal}${f.ausgenommen ? '. Keine Zahlung zählt, der Eintrag fehlt deshalb in den Summen.' : f.beendet ? '. Die nächste Abbuchung ist ausgeblieben, der Eintrag zählt deshalb nicht mit. Ist der Vertrag zu Ende, archiviere die Regel.' : ''}</p>
        <button class="link link-edit fix-regel" type="button" data-fix-regel="${esc(f.regel.id)}">Regel bearbeiten</button>
        <ul class="tx-list">${zahlungen.map(zahlung).join('')}</ul>
        ${f.umsaetze.length > zahlungen.length ? `<p class="muted small">${zahlungen.length} von ${f.umsaetze.length} Umsätzen.</p>` : ''}
      </div></td></tr>` : ''}`;
    };
    return `
      ${auswKachel('fix-summe', 8, 'Fixkosten zusammen', `<div class="kpis">
        <div class="kpi"><div class="kpi-label">Ø pro Monat</div><div class="kpi-value">${money(proMonat)}</div></div>
        <div class="kpi"><div class="kpi-label">Pro Jahr</div><div class="kpi-value">${money(proJahr)}</div></div>
      </div>`, { wert: `${money0(proMonat)} / Monat` })}
      ${auswKachel('fix-liste', '', `Abos und Verträge (${aktiv.length})`, `
      ${fixMonat === null ? '' : `<div class="liste-kopf"><h3>Abbuchungen im ${MONATE[fixMonat]}: ${money(summe(aktiv, (f) => f.jeMonat[fixMonat]))} (${gezeigte.length})</h3>
        <button class="link link-edit" type="button" data-fix-monat="${fixMonat}">Alle zeigen</button></div>`}
      <div class="regel-kopf"><span class="muted small">Name antippen zeigt die Umsätze, Monat antippen nur dessen Abbuchungen.</span>
        ${gruppen.length > 1 ? `<button class="link link-edit fix-alle" type="button" data-fix-alle="${alleZu ? 'auf' : 'zu'}">${alleZu ? 'Alle aufklappen' : 'Alle zuklappen'}</button>` : ''}</div>
      <div class="table-wrap fix-tabelle" id="fix-tabelle"><table class="table">
        <thead><tr><th>Fixkosten</th><th class="fix-breit">Rhythmus</th><th class="num fix-breit">Betrag</th><th class="num">Ø pro Monat</th><th class="num">pro Jahr</th>
          ${MONATE.map((name, i) => `<th class="${spalte(i)} ${i === jetzt ? 'fix-jetzt' : ''}"><button type="button" data-fix-monat="${i}" aria-pressed="${i === fixMonat}" aria-label="${name}">${name.slice(0, 3)}</button></th>`).join('')}</tr></thead>
        <tbody><tr class="fix-summe"><td>Summe</td>${summen(gezeigte.filter((f) => !f.beendet))}</tr></tbody>
        ${gruppen.map((g) => `<tbody><tr class="fix-gruppe" data-fix-gruppe="${esc(g.name)}"><th scope="rowgroup"><button class="kat-knopf" type="button" aria-expanded="${!fixZu.has(g.name)}">${esc(g.name)}</button></th>${summen(g.aktiv)}</tr>${fixZu.has(g.name) ? '' : g.liste.map(zeile).join('')}</tbody>`).join('')}
      </table></div>`)}
      ${frueher}
      ${ohneListe}
      ${archivListe}
      <p class="muted small">Es zählt der Betrag der letzten Abbuchung. Passt eine Zahlung nicht dazu, z. B. eine Nachzahlung, tippe den Namen und dann „Nicht zählen“ an. Die Monate sind daraus im Rhythmus weitergerechnet. Umbuchungen, Einnahmen und Rückerstattungen zählen nicht mit.</p>`;
  }

  // Neu zeichnen, ohne dass Seite oder Tabelle verspringen
  function fixZeigen(fokus) {
    const y = window.scrollY;
    const x = document.getElementById('fix-tabelle').scrollLeft;
    render();
    document.getElementById('fix-tabelle').scrollLeft = x;
    const el = $view.querySelector(fokus);
    if (el) el.focus({ preventScroll: true });
    stehenBleiben(y);
  }

  // Eine Zahlung für den Betrag der Fixkosten ausnehmen oder wieder mitzählen. Der Vertrag kann dadurch
  // an eine andere Stelle rutschen, die Zahlung bleibt trotzdem dort stehen, wo sie angetippt wurde.
  async function fixZahlung(knopf) {
    const id = knopf.dataset.fixZahlung;
    const aus = !(S.transaction(id) || {}).fixAus;
    const oben = knopf.getBoundingClientRect().top;
    const x = document.getElementById('fix-tabelle').scrollLeft;
    await tun(knopf, async () => {
      await S.updateTransaction(id, { fixAus: aus });
      toast(aus ? 'Zahlung zählt nicht mehr für die Fixkosten.' : 'Zahlung zählt wieder mit.');
    });
    const tabelle = document.getElementById('fix-tabelle');
    if (tabelle) tabelle.scrollLeft = x;
    const neu = $view.querySelector(`[data-fix-zahlung="${CSS.escape(id)}"]`);
    if (!neu) return;
    neu.focus({ preventScroll: true });
    stehenBleiben(window.scrollY + neu.getBoundingClientRect().top - oben);
  }

  const umstellHinweis = () => (S.kategorienPlan() ? '<button class="notice notice-btn" type="button" data-umstellen>Neue Kategorien übernehmen &rsaquo;</button>' : '');

  function emptyState() {
    return `<h1>Willkommen</h1>${umstellHinweis()}<p class="muted">Noch keine Daten. Unter „Umsätze“ kannst du eine Bank-CSV importieren oder Bargeld erfassen.</p>`;
  }

  const regelText = (r) => `<b>${esc(r.pattern)}</b>${r.pattern2 ? ` und <b>${esc(r.pattern2)}</b>` : ''}${r.amount ? ` nur bei <b>${money(r.amount)}</b>` : ''} → ${esc(r.merchant)} · ${esc(r.category || K.OHNE)}${r.turnus ? ` · ${F.name(r.turnus)}${fixSymbol(r.turnus)}` : ''}`;

  // Zeigt beim Tippen, ob es schon eine Regel mit diesem Text und Betrag gibt, und verhindert dann das Speichern.
  // eigene: id der Regel, die das Formular ändert. Bleiben Text und Betrag gleich, geht Speichern immer.
  function doppelteMelden(form, eigene, mitBearbeiten) {
    const feld = form.elements.pattern;
    const feld2 = form.elements.pattern2;
    const betrag = form.elements.amount;
    const hinweis = form.querySelector('[data-doppelt]');
    const pruefen = () => {
      const texte = { pattern: feld.value, pattern2: feld2.value, amount: parseFloat(betrag.value) || null };
      const [r] = window.Rules.gleiche(texte, aktiveRegeln(), eigene);
      const alt = S.rule(eigene);
      const unveraendert = alt && window.Rules.schluessel(alt) === window.Rules.schluessel(texte);
      feld.setCustomValidity(r && !unveraendert ? 'Diese Regel existiert schon.' : '');
      hinweis.hidden = !r;
      hinweis.innerHTML = r ? `Diese Regel existiert schon: ${regelText(r)}${mitBearbeiten ? ` <button class="link link-edit" type="button" data-vorhandene="${esc(r.id)}">Vorhandene bearbeiten</button>` : ''}` : '';
    };
    for (const f of [feld, feld2, betrag]) f.addEventListener('input', pruefen);
    form.addEventListener('click', (e) => {
      const b = e.target.closest('[data-betrag]');
      if (b) { betrag.value = b.dataset.betrag; pruefen(); }
    });
    hinweis.addEventListener('click', (e) => {
      const b = e.target.closest('[data-vorhandene]');
      if (b) editRule(b.dataset.vorhandene, pruefGruppe(form.closest('[data-key]').dataset.key));
    });
    pruefen();
  }

  function titleCase(s) {
    return s.toLowerCase().replace(/(?<![\p{L}\p{N}])\p{L}/gu, (c) => c.toUpperCase());
  }

  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  const verbrauch = window.VerbrauchAnsicht({ S, esc, money, money0, dateDE, monatKurz, pfeil, kachel: auswKachel, dialog, tun, toast, render, stehenBleiben });

  const kredit = window.KreditAnsicht({ S, esc, money, money0, dateDE, monthLabel, kachel: auswKachel, dialog, tun, toast, render, stehenBleiben });

  const amazon = window.AmazonAnsicht({ S, esc, money, dateDE, dialog, toast, katErste: (regel) => katErste(regel) });

  const depot = window.DepotAnsicht({ S, esc, money, money0, dateDE, kachel: auswKachel, dialog, tun, toast, render, stehenBleiben, editRule: (id) => editRule(id), editTx: (id) => editTx(id) });

  // Erkennt selbst, von wem die Datei ist.
  function dateiImport(file) {
    tun(null, async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const text = window.Xlsx.istXlsx(bytes) ? await window.Xlsx.alsCsv(bytes) : window.BankCsv.dekodieren(bytes);
      return depot.erkennt(text) ? depot.importieren(text) : window.AmazonCsv.istAmazon(text) ? amazon.importieren(text) : importCsv(text);
    });
  }

  // ---------- Events ----------
  $view.addEventListener('click', (e) => {
    const el = e.target.closest('[data-tx]');
    if (el) editTx(el.dataset.tx);
    if (e.target.closest('[data-umstellen]')) umstellen();
    if (e.target.closest('[data-mehr]')) mehrZeigen();
    const kat = e.target.closest('[data-kat]');
    if (kat) filtern(artFilter, kat.dataset.kat === katFilter ? '' : kat.dataset.kat, `[data-kat="${CSS.escape(kat.dataset.kat)}"] button`);
    const kachel = e.target.closest('[data-art]');
    if (kachel) filtern(kachel.dataset.art === artFilter ? '' : kachel.dataset.art, '', `[data-art="${kachel.dataset.art}"]`);
    if (e.target.closest('[data-filter-weg]')) filtern('', '', artFilter ? `[data-art="${artFilter}"]` : `[data-kat="${CSS.escape(katFilter)}"] button`);
    const seite = e.target.closest('[data-blaettern]');
    if (seite) blaettern(seite);
    const ausw = e.target.closest('[data-konto-wahl], [data-dim], [data-verlauf], [data-zeile], [data-alle]');
    if (ausw) auswertungWaehlen(ausw);
    const wahl = e.target.closest('[data-pruef]');
    if (wahl) pruefWaehlen(wahl);
    const korrektur = e.target.closest('[data-korrektur]');
    if (korrektur) korrigieren(korrektur);
    const fixRegel = e.target.closest('[data-fix-regel]');
    if (fixRegel) editRule(fixRegel.dataset.fixRegel);
    const frueher = e.target.closest('[data-frueher-tun]');
    if (frueher) frueherTun(frueher);
    const zahlung = e.target.closest('[data-fix-zahlung]');
    if (zahlung) fixZahlung(zahlung);
    const fixKopf = e.target.closest('[data-fix-monat]');
    if (fixKopf) {
      const m = Number(fixKopf.dataset.fixMonat);
      fixMonat = fixMonat === m ? null : m;
      fixZeigen(`th [data-fix-monat="${m}"]`);
    }
    const fixGruppe = e.target.closest('[data-fix-gruppe]');
    if (fixGruppe) {
      const name = fixGruppe.dataset.fixGruppe;
      if (!fixZu.delete(name)) fixZu.add(name);
      fixZeigen(`[data-fix-gruppe="${CSS.escape(name)}"] button`);
    }
    const fixAlle = e.target.closest('[data-fix-alle]');
    if (fixAlle) {
      const namen = [...$view.querySelectorAll('[data-fix-gruppe]')].map((x) => x.dataset.fixGruppe);
      for (const name of namen) { if (fixAlle.dataset.fixAlle === 'zu') fixZu.add(name); else fixZu.delete(name); }
      fixZeigen('[data-fix-alle]');
    }
    const fixZeile = e.target.closest('tr[data-fix]');
    if (fixZeile) {
      const { fix } = fixZeile.dataset;
      fixOffen = fixOffen === fix ? '' : fix;
      fixZeigen(`tr[data-fix="${CSS.escape(fix)}"] button`);
    }
    const vb = e.target.closest('[data-vb]');
    if (vb) verbrauch.klick(vb);
    const kr = e.target.closest('[data-kr]');
    if (kr) kredit.klick(kr);
    const dp = e.target.closest('[data-dp], [data-fb]');
    if (dp) depot.klick(dp);
    const stand = e.target.closest('[data-kontostand]');
    if (stand) kontostandEintragen(stand.dataset.kontostand);
    const weg = e.target.closest('[data-filter-loeschen]');
    if (weg) {
      const y = window.scrollY;
      const k = weg.dataset.filterLoeschen;
      if (k === 'alle') filter = { ...KEIN_FILTER }; else filter[k] = '';
      gezeigt = STUECK;
      render();
      $view.querySelector('#filter > summary').focus({ preventScroll: true });
      stehenBleiben(y);
    }
    const sortieren = e.target.closest('[data-sortieren]');
    if (sortieren) {
      const y = window.scrollY;
      nachBetrag = sortieren.dataset.sortieren === 'betrag';
      gezeigt = STUECK;
      render();
      stehenBleiben(y);
      $view.querySelector(`[data-sortieren="${sortieren.dataset.sortieren}"]`).focus({ preventScroll: true });
    }
    const mk = e.target.closest('[data-marke]');
    if (mk) {
      nurMarke = mk.dataset.marke;
      gezeigt = STUECK;
      pruefOffen = null;
      render();
      // Ohne passende Umsätze verschwinden die Knöpfe beim Zurückschalten.
      ($view.querySelector(`[data-marke="${nurMarke}"]`) || $view).focus({ preventScroll: true });
    }
  });

  // Merken, was aufgeklappt ist, damit es beim Bearbeiten offen bleibt.
  $view.addEventListener('toggle', (e) => {
    const kachel = e.target.isConnected && e.target.dataset.kachel;
    if (kachel) kachelOffen[e.target.open ? 'add' : 'delete'](kachel);
    const ausw = e.target.isConnected && e.target.dataset.auswKachel;
    if (ausw) kachelZu[e.target.open ? 'delete' : 'add'](ausw);
    if (e.target.id === 'filter' && e.target.isConnected) filterOffen = e.target.open;
    if (e.target.id === 'tabelle' && e.target.isConnected) {
      tabelleOffen = e.target.open;
      if (tabelleOffen && !e.target.querySelector('table')) {
        const y = window.scrollY;
        render();
        stehenBleiben(y);
        $view.querySelector('#tabelle > summary').focus({ preventScroll: true });
      }
    }
    if (e.target.dataset.vbOffen && e.target.isConnected) verbrauch.umschalten(e.target);
    if (e.target.dataset.krOffen && e.target.isConnected) kredit.umschalten(e.target);
    if (e.target.dataset.dpOffen && e.target.isConnected) depot.umschalten(e.target);
    if (e.target.id === 'fix-ohne' && e.target.isConnected) fixOhneOffen = e.target.open;
    if (e.target.id === 'fix-frueher' && e.target.isConnected) fixFrueherOffen = e.target.open;
    if (e.target.id === 'fix-archiv' && e.target.isConnected) fixArchivOffen = e.target.open;
  }, true);

  $view.addEventListener('change', (e) => {
    if (e.target.id === 'ausw-konto' || e.target.id === 'ausw-zeitraum') auswertungWaehlen(e.target);
  });

  $view.addEventListener('input', (e) => {
    if (e.target.matches('#kr-regler, #kr-tag, [data-probe]')) kredit.eingabe(e.target);
    if (e.target.id === 'dp-regler') depot.eingabe(e.target);
    if (e.target.id === 'dp-sortierung') depot.sortieren(e.target.value);
    if (e.target.dataset.dpFrei) depot.freiEingabe(e.target);
  });

  // Mit der Maus reicht es, über einen Monat im Diagramm zu fahren.
  $view.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const el = document.getElementById('verlauf-werte');
    if (!el) return;
    const m = (e.target.closest('[data-verlauf]') || { dataset: {} }).dataset.verlauf || verlaufMonat;
    if (el.dataset.monat === m) return;
    const a = auswertung();
    el.outerHTML = verlaufWerte(a, m);
    for (const { konto, v } of gezeigteStaende(a)) {
      const werte = $view.querySelector(`[data-werte="${CSS.escape(`stand-${konto.id}`)}"]`);
      if (werte) werte.outerHTML = kontostandWerte(a, konto, v, m);
    }
  });

  // Anderer Monat in der Übersicht, anderer Zeitraum in der Auswertung oder anderes Jahr beim Verbrauch. Filter und aufgeklappte
  // Kategorie bleiben, damit sie sich vergleichen lassen.
  function blaettern(knopf, fokus = true) {
    const y = window.scrollY;
    const oben = knopf.getBoundingClientRect().top;
    const { blaettern: richtung, monat: ziel, abschnitt, jahr } = knopf.dataset;
    const kopf = ['.ausgaben-kopf', '.vb-ablese-kopf'].filter((k) => knopf.closest(k)).map((k) => `${k} `).join(''); // die Pfeile gibt es in Auswertung und Verbrauch zweimal
    if (jahr) verbrauch.jahrZeigen(jahr);
    else if (abschnitt === undefined) monat = ziel;
    else {
      if (typeof zeitraum === 'string') zeitraum = abschnitt; else versatz = Number(abschnitt);
      verlaufMonat = '';
    }
    render();
    const neu = fokus && ($view.querySelector(`${kopf}[data-blaettern="${richtung}"]:not(:disabled)`) || $view.querySelector(`${kopf}[data-blaettern]:not(:disabled)`));
    if (neu) neu.focus({ preventScroll: true });
    // Die unteren Pfeile bleiben unter dem Finger, auch wenn die Diagramme darüber jetzt höher oder niedriger sind.
    stehenBleiben(neu && kopf ? Math.max(0, window.scrollY + neu.getBoundingClientRect().top - oben) : y);
  }

  // Wischen über einer Karte im .wisch-feld (Saldo in der Übersicht, Diagramme und Ausgaben in der Auswertung, Verbrauch)
  // blättert wie die Pfeile: nach links zum nächsten Monat oder Zeitraum, nach rechts zum vorigen. Senkrecht scrollt der Browser weiter selbst (touch-action in app.css).
  let wisch = null; // laufende Geste
  let gewischt = false; // nach dem Wischen soll der Finger nichts antippen
  const ruhig = matchMedia('(prefers-reduced-motion: reduce)');
  const wischKnopf = (dx) => $view.querySelector(`[data-blaettern="${dx < 0 ? 'vor' : 'zurueck'}"]:not(:disabled)`);
  function gleiten(karte, von) {
    if (!ruhig.matches && karte.animate) karte.animate([{ transform: `translateX(${von}px)` }, { transform: 'none' }], { duration: 200, easing: 'ease-out' });
  }
  function wischEnde(e, abbruch) {
    if (!wisch || e.pointerId !== wisch.id) return;
    const { karte, x, zeit, zieht, weg, offeneZeile } = wisch;
    wisch = null;
    if (!zieht) return;
    karte.style.transform = '';
    const dx = e.clientX - x;
    // Weit genug gezogen oder kurz und schnell gewischt
    const reicht = Math.abs(dx) > karte.offsetWidth / 4 || (Math.abs(dx) > 30 && e.timeStamp - zeit < 300);
    const knopf = !abbruch && reicht && wischKnopf(dx);
    if (!knopf) { gleiten(karte, weg); return; }
    const breite = karte.offsetWidth; // nach dem Blättern ist die alte Karte weg
    const lage = (el) => el.getBoundingClientRect().top;
    const oben = lage(karte);
    const unten = karte.getBoundingClientRect().bottom;
    const zeileOben = offeneZeile && lage(offeneZeile);
    const { karte: name } = karte.dataset;
    blaettern(knopf, false);
    const neu = $view.querySelector(name ? `.wisch-feld > [data-karte="${CSS.escape(name)}"]` : '.wisch-feld > *');
    if (!neu) return;
    // Die Karte bleibt unter dem Finger, auch wenn eine darüber jetzt höher oder niedriger ist.
    // Beim Wischen über einer aufgeklappten Kategorie bleibt diese stehen, auch wenn sie den Platz wechselt.
    const zeile = offeneZeile && neu.querySelector('[data-zeile][aria-expanded=true]');
    let versetzt = zeile ? lage(zeile) - zeileOben : lage(neu) - oben;
    // Eine kürzere Liste soll nicht ganz nach oben aus dem Bild rutschen.
    const mindestens = Math.min(200, unten);
    const ende = neu.getBoundingClientRect().bottom - versetzt;
    if (ende < mindestens) versetzt -= mindestens - ende;
    if (Math.abs(versetzt) >= 1) stehenBleiben(Math.max(0, window.scrollY + versetzt));
    // Weit unten in der Liste ist die Überschrift mit dem Zeitraum nicht zu sehen.
    if (name === 'ausgaben' && lage(neu) < 56) toast(`Ausgaben · ${neu.querySelector('.ausgaben-kopf h3').textContent}`);
    gleiten(neu, -Math.sign(dx) * breite);
  }
  $view.addEventListener('pointerdown', (e) => {
    if (e.isPrimary) gewischt = false;
    else if (wisch) { wischEnde({ pointerId: wisch.id, clientX: wisch.x }, true); return; } // zweiter Finger: Zoomen
    // Das Feld steht still, auch wenn die Karte noch hereingleitet. So klappt schnelles Wischen hintereinander.
    const feld = e.isPrimary && e.pointerType !== 'mouse' && e.target.closest('.wisch-feld');
    const karte = feld && feld.firstElementChild;
    const offen = feld && e.target.closest('.rang-details, [data-zeile][aria-expanded=true]');
    wisch = karte ? { id: e.pointerId, karte, x: e.clientX, y: e.clientY, zeit: e.timeStamp, zieht: false, weg: 0, offeneZeile: offen && offen.parentElement.querySelector('[data-zeile]') } : null;
  });
  $view.addEventListener('pointermove', (e) => {
    if (!wisch || e.pointerId !== wisch.id) return;
    const dx = e.clientX - wisch.x;
    if (!wisch.zieht) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(e.clientY - wisch.y)) return;
      wisch.zieht = gewischt = true;
    }
    wisch.weg = wischKnopf(dx) ? dx : dx / 5; // am Anfang und Ende nur ein kleiner Widerstand
    if (!ruhig.matches) wisch.karte.style.transform = `translateX(${wisch.weg}px)`;
  });
  // Sonst verschluckt Chrome nach dem Wischen kurz jedes Antippen, z. B. auf die Pfeile.
  $view.addEventListener('touchmove', (e) => { if (wisch && wisch.zieht && e.cancelable) e.preventDefault(); }, { passive: false });
  $view.addEventListener('pointerup', (e) => wischEnde(e, false));
  $view.addEventListener('pointercancel', (e) => wischEnde(e, true));
  $view.addEventListener('click', (e) => {
    if (gewischt && e.target.closest('.wisch-feld') && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); }
    gewischt = false;
  }, true);

  // Alles Antippbare in der Auswertung. Das angetippte Element bleibt an seiner Stelle.
  function auswertungWaehlen(el) {
    const d = el.dataset;
    const oben = el.getBoundingClientRect().top;
    let selektor;
    if (el.id === 'ausw-konto' || d.kontoWahl !== undefined) {
      auswKonto = el.id ? el.value : d.kontoWahl;
      zeileOffen = null;
      alleZeilen = false;
      selektor = '#ausw-konto';
      if (!el.id) { // aus der Liste der Konten: von oben anfangen
        render();
        $view.querySelector(selektor).focus({ preventScroll: true });
        window.scrollTo(0, 0);
        return;
      }
    } else if (el.id === 'ausw-zeitraum') {
      zeitraum = Z.WAHL.includes(Number(el.value)) ? Number(el.value) : el.value;
      versatz = 0;
      verlaufMonat = '';
      selektor = '#ausw-zeitraum';
    } else if (d.dim) {
      nachHaendler = d.dim === 'merchant';
      zeileOffen = null;
      alleZeilen = false;
      selektor = `[data-dim="${d.dim}"]`;
    } else if (d.verlauf) {
      verlaufMonat = verlaufMonat === d.verlauf ? '' : d.verlauf;
      selektor = `[data-karte="${CSS.escape(el.closest('[data-karte]').dataset.karte)}"] [data-verlauf="${d.verlauf}"]`;
    } else if (d.alle) {
      alleZeilen = true;
    } else {
      zeileOffen = zeileOffen === d.zeile ? null : d.zeile;
      selektor = `[data-zeile="${CSS.escape(d.zeile)}"]`;
    }
    const y = window.scrollY;
    render();
    const neu = selektor && $view.querySelector(selektor);
    if (!neu) return stehenBleiben(y);
    neu.focus({ preventScroll: true });
    stehenBleiben(Math.max(0, y + neu.getBoundingClientRect().top + window.scrollY - y - oben));
  }

  // Unterdialog auf- oder zuklappen. Es ist immer höchstens einer offen, und der
  // angetippte Knopf bleibt an seiner Stelle, auch wenn sich darüber einer schließt.
  function pruefWaehlen(knopf) {
    const { key } = knopf.closest('[data-key]').dataset;
    const art = knopf.dataset.pruef;
    const oben = knopf.getBoundingClientRect().top;
    pruefOffen = knopf.getAttribute('aria-expanded') === 'true' ? null : { key, art };
    render();
    const neu = $view.querySelector(`[data-key="${CSS.escape(key)}"] [data-pruef="${art}"]`);
    if (!neu) return;
    neu.focus({ preventScroll: true });
    window.scrollBy(0, neu.getBoundingClientRect().top - oben);
  }

  // Wie tun(), für alles, was unter „Prüfen“ speichert. Danach steht der gespeicherte Eintrag (oder key)
  // dort, wo zeile war, auch wenn darüber etwas wegfällt. Ohne zeile (andere Seite) genau wie tun().
  async function pruefTun(el, zeile, fn, key) {
    const oben = zeile && zeile.getBoundingClientRect().top;
    let fertig = false;
    await tun(el, async () => { await fn(); fertig = true; });
    if (!zeile || !fertig) return;
    const knopf = $view.querySelector(key ? `[data-key="${CSS.escape(key)}"] [data-pruef]` : '[data-korrektur]');
    if (!knopf) return;
    knopf.focus({ preventScroll: true });
    const jetzt = knopf.closest('.review-item').getBoundingClientRect().top;
    stehenBleiben(Math.max(0, window.scrollY + jetzt - Math.max(oben, 72))); // 72: unter der festen Kopfleiste
  }

  // „Ändern“ oder „Rückgängig“ am zuletzt gespeicherten Eintrag
  function korrigieren(knopf) {
    const { art, id, vorher, key } = erledigt;
    if (knopf.dataset.korrektur === 'aendern') { if (art === 'regel') editRule(id); else editTx(id); return; }
    pruefTun(knopf, knopf.closest('.review-item'), async () => {
      // Felder, die es vorher nicht gab, wieder leeren
      const zurueck = (jetzt) => ({ ...Object.fromEntries(Object.keys(jetzt).map((k) => [k, undefined])), ...vorher });
      if (art === 'einzeln') await S.updateTransaction(id, zurueck(S.transaction(id)));
      else if (vorher) await S.updateRule(id, zurueck(S.rule(id)));
      else await S.deleteRule(id);
      erledigt = null;
      toast(art === 'einzeln' ? 'Zuordnung zurückgenommen.' : vorher ? 'Regel wieder wie vorher.' : 'Regel wieder gelöscht.');
    }, key);
  }

  // Filter der Übersicht setzen. Nochmal antippen hebt ihn auf. fokus: Selektor des angetippten Knopfs.
  function filtern(art, kat, fokus) {
    const y = window.scrollY;
    artFilter = art;
    katFilter = kat;
    render();
    const knopf = $view.querySelector(fokus);
    if (knopf) knopf.focus({ preventScroll: true });
    stehenBleiben(y);
  }

  // Die Seite bleibt stehen, auch wenn die neue Liste kürzer ist als die alte.
  function stehenBleiben(y) {
    $view.style.minHeight = y > 0 ? `${Math.ceil(y + window.innerHeight - $view.offsetTop - parseFloat(getComputedStyle(document.body).paddingBottom))}px` : '';
    window.scrollTo(0, y);
  }

  function bind(route) {
    if (route === 'transactions') {
      const q = document.getElementById('q');
      const neueListe = () => {
        gezeigt = STUECK;
        document.getElementById('umsatz-liste').innerHTML = umsatzListe();
        nachladen();
      };
      q.addEventListener('input', () => { suche = q.value; neueListe(); });
      document.getElementById('filter').addEventListener('input', (e) => {
        const k = e.target.dataset.filter;
        filter[k] = e.target.value;
        if (k === 'zeit') {
          const tage = document.getElementById('filter-tage');
          tage.hidden = filter.zeit !== 'eigen';
          if (tage.hidden) { filter.von = filter.bis = ''; tage.querySelectorAll('input').forEach((i) => { i.value = ''; }); }
        }
        neueListe();
      });
      document.getElementById('add-cash').addEventListener('click', addCash);
      document.getElementById('csv-import').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) dateiImport(file);
        e.target.value = ''; // dieselbe Datei lässt sich danach nochmal wählen
      });
    }
    if (route === 'depot') {
      document.getElementById('depot-import').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (file) dateiImport(file);
        e.target.value = '';
      });
    }
    if (route === 'review') {
      const f = document.querySelector('.rule-form');
      if (!f) return;
      const { einzeln, rule } = f.dataset;
      if (!einzeln) doppelteMelden(f, rule, true);
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const fd = new FormData(f);
        const zeile = f.closest('[data-key]');
        const gruppe = pruefGruppe(zeile.dataset.key);
        pruefTun(f, zeile, async () => {
          const vorher = einzeln ? S.transaction(einzeln) : S.rule(rule) || null;
          let id = einzeln || rule;
          if (einzeln) await S.updateTransaction(einzeln, txWerte(fd, vorher));
          else if (rule) await S.updateRule(rule, regelWerte(fd));
          else id = (await S.addRule(regelWerte(fd))).id;
          erledigtMerken(einzeln ? 'einzeln' : 'regel', id, vorher, gruppe);
        });
      });
    }
    if (route === 'reports' && document.getElementById('export-csv')) {
      document.getElementById('export-csv').addEventListener('click', () => {
        const rows = [['Datum', 'Konto', NAMENSFELD, 'Händler in der Auswertung', 'Kategorie', 'Regelmäßig wiederkehrend', 'Betrag', 'Buchungstext', 'Verwendungszweck', 'Artikel']].concat(
          S.transactions().map((t) => [t.date, (S.account(t.accountId) || {}).name || '', eigenerText(S.transaction(t.id)) || t.merchant || '', t.merchant || '', t.category || '', F.name(t.turnus), t.amount.toFixed(2).replace('.', ','), t.raw, t.zweck || '', t.artikel || '']));
        const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
        download(`umsaetze-${new Date().toISOString().slice(0, 10)}.csv`, '\ufeff' + csv, 'text/csv');
      });
    }
    if (route === 'settings') {
      bindSicherheit();
      document.querySelectorAll('[data-einst]').forEach((d) => d.addEventListener('toggle', () => { if (d.open) einstOffen.add(d.dataset.einst); else einstOffen.delete(d.dataset.einst); }));
      document.getElementById('backup-export').addEventListener('click', (e) => tun(e.target, async () => {
        download(`familienfinanzen-backup-${new Date().toISOString().slice(0, 10)}.json`, await S.exportBackup(), 'application/json');
        S.backupErledigt();
      }));
      document.getElementById('backup-import').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        await tun(null, async () => {
          const p = await S.pruefeBackup(await file.text(), async () => {
            const r = await dialog('Passwort des Backups', '<p class="muted small">Dieses Backup stammt aus einem anderen Tresor.</p><label>Finanz-Passwort beim Export<input name="pw" type="password" autocomplete="off" required></label>', 'Weiter');
            return r && r.get('pw');
          });
          if (!p) return;
          const vom = p.vom ? new Date(p.vom).toLocaleDateString('de-DE') : 'unbekannt';
          if (!await dialog('Backup einspielen?', `<p>Backup vom ${esc(vom)} mit ${p.anzahl} Umsätzen. Es ersetzt den aktuellen Stand für euch beide. Neuere Einträge gehen verloren.</p>`, 'Ersetzen')) return;
          await S.einspielen(p);
          toast('Backup eingespielt.');
        });
      });
      const neueKat = document.getElementById('add-cat');
      if (neueKat) neueKat.addEventListener('click', addCategory);
      document.querySelectorAll('[data-edit-cat]').forEach((b) => b.addEventListener('click', () => renameCategory(b.dataset.editCat)));
      document.querySelectorAll('[data-del-cat]').forEach((b) => b.addEventListener('click', () => deleteCategory(b.dataset.delCat)));
      document.getElementById('add-rule').addEventListener('click', () => regelAnlegen({}));
      const regelFeld = document.getElementById('rule-q');
      if (regelFeld) {
        regelFeld.addEventListener('input', () => { regelSuche = regelFeld.value; regelnZeigen(); });
        const artFeld = document.getElementById('rule-art');
        artFeld.addEventListener('change', () => { regelArt = artFeld.value; regelnZeigen(); });
        document.querySelectorAll('[data-regel-ansicht]').forEach((b) => b.addEventListener('click', () => {
          regelAnsicht = b.dataset.regelAnsicht;
          document.querySelectorAll('[data-regel-ansicht]').forEach((x) => { x.classList.toggle('active', x === b); x.setAttribute('aria-pressed', x === b); });
          regelnZeigen();
        }));
      }
      document.getElementById('rule-list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-edit-rule]');
        if (b) editRule(b.dataset.editRule, null, true);
        const alle = e.target.closest('[data-regel-alle]');
        if (alle) {
          regelnGezeigt().gruppen.forEach(([key]) => regelAuf.set(gruppeId(key), alle.dataset.regelAlle === 'auf'));
          regelnZeigen();
          document.querySelector('[data-regel-alle]').focus({ preventScroll: true });
        }
        const kopf = e.target.closest('summary'); // der Klick kommt vor dem Umschalten
        if (kopf) regelAuf.set(gruppeId(kopf.parentElement.dataset.regelGruppe), !kopf.parentElement.open);
      });
    }
  }

  // Erste Auswahl im Feld Kategorie: was per Regel gilt, sonst die Bitte, selbst zu wählen.
  const katErste = (regel) => (regel ? `${regel.category || K.OHNE} (per Regel)` : 'Bitte wählen…');

  // Formular für neue und vorhandene Umsätze. Bei Bank- und Kartenumsätzen bleiben
  // Datum, Betrag und Buchungstext so, wie die Bank sie geliefert hat.
  function txFelder(t) {
    const konto = S.account(t.accountId);
    const fest = konto && konto.type !== 'cash';
    const regel = window.Rules.match(t, S.rules());
    const cats = S.categories();
    const liste = t.category && !cats.includes(t.category) ? [t.category, ...cats] : cats;
    return `${fest ? `<p>${esc(dateDE(t.date))} · ${esc(konto.name)} · <b>${money(t.amount)}</b></p>
      <p class="tx-raw">${esc([...new Set([t.raw, t.partner, t.buchungsart, t.zweck])].filter(Boolean).join(' · '))}</p>
      ${textFeld(t, regel)}`
    : `<label>Datum<input name="date" type="date" value="${esc(t.date)}" required></label>
      <label>${NAMENSFELD}<input name="raw" value="${esc(t.raw)}" required placeholder="z. B. Bäckerei"></label>
      <label>Betrag (EUR)<input name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" value="${t.amount ? Math.abs(t.amount).toFixed(2) : ''}" required></label>`}
      ${artikelFeld(t)}
      ${window.AmazonCsv.bestellnummern(t).map((nr) => `<p class="muted small">Amazon-Bestellung <a href="https://www.amazon.de/gp/your-account/order-details?orderID=${encodeURIComponent(nr)}" target="_blank" rel="noopener noreferrer">${esc(nr)}</a></p>`).join('')}
      <label>Kategorie<select name="category"><option value="">${esc(katErste(regel))}</option>${liste.map((c) => `<option ${c === t.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      ${fest && regel && regel.turnus ? `<p class="muted small">${fixSymbol(regel.turnus)}Regelmäßig wiederkehrend: ${F.name(regel.turnus)}. Das legt die Regel fest. Passt es für diesen Umsatz nicht, grenze die Regel genauer ab, z. B. mit einem zweiten Text oder Betrag. Soll er nur beim Betrag der Fixkosten fehlen, tippe dort bei der Zahlung „Nicht zählen“ an.</p>` : ''}`;
  }
  // Bei Bargeld hängt es von Beschreibung und Betrag ab, ob eine Regel passt: beim Tippen nachführen.
  function katMitfuehren(t) {
    const form = document.querySelector('dialog form');
    const { date, raw, amount, category } = form.elements;
    if (!raw) return;
    form.addEventListener('input', () => {
      category.options[0].textContent = katErste(window.Rules.match({ ...t, date: date.value, raw: raw.value.trim(), amount: -amount.value }, S.rules()));
    });
  }
  // t: der Umsatz vor dem Bearbeiten, ohne angewandte Regeln
  function txWerte(fd, t, vorzeichen) {
    const w = { category: fd.get('category') || null };
    if (fd.has('text')) Object.assign(w, textWerte(fd.get('text').trim(), t));
    // Ohne Artikel findet ihn der nächste Amazon-Import wieder.
    const artikel = (fd.get('artikel') || '').replace(/\s+/g, ' ').trim();
    if (artikel) w.artikel = artikel; else if (fd.has('artikel') && t.artikel) Object.assign(w, { artikel: null, amazonTeile: null });
    if (fd.has('raw')) Object.assign(w, { date: fd.get('date'), raw: fd.get('raw').trim(), amount: vorzeichen * Math.abs(parseFloat(fd.get('amount'))) });
    return w;
  }

  async function addCash() {
    const konto = S.cashAccount();
    const neu = { date: new Date().toISOString().slice(0, 10), accountId: konto ? konto.id : null, raw: '' };
    const eingabe = dialog('Barausgabe erfassen', txFelder(neu), 'Speichern');
    katMitfuehren(neu);
    const fd = await eingabe;
    if (fd) tun(null, () => S.addTransaction({ ...neu, ...txWerte(fd, neu, -1) }));
  }

  // Zeigt erst, was in der Datei neu ist, und speichert nach Bestätigung.
  async function importCsv(text) {
    const { konto, umsaetze, unlesbar, staende } = window.BankCsv.lesen(text);
    await S.aktualisieren(); // vielleicht wurde auf einem anderen Gerät schon importiert
    const konten = S.accounts().filter((a) => a.type === 'bank');
    const bekannt = konten.find((a) => a.kennung === konto.kennung);
    const anzahl = (n) => `${n} ${n === 1 ? 'Umsatz' : 'Umsätze'}`;
    const neueFuer = (id) => window.BankCsv.neue(umsaetze, id ? S.transactions().filter((t) => t.accountId === id) : []);
    const neuerStand = (id) => staende.length > 0 && (!id || !!S.neueStaende(id, staende));
    const letzter = staende[staende.length - 1];
    const vorschau = (id) => {
      const neu = neueFuer(id).map((t) => S.mitRegeln(t));
      const offen = neu.filter((t) => !t.category).length;
      return `<p><b>${anzahl(neu.length)} neu</b>${umsaetze.length > neu.length ? `, ${umsaetze.length - neu.length} schon vorhanden` : ''}${offen ? `, ${offen} ohne Kategorie` : ''}</p>
        <p class="small">${letzter ? `Kontostand am ${esc(dateDE(letzter.datum))}: <b>${money(letzter.betrag)}</b>${neuerStand(id) ? ', wird übernommen' : ', schon bekannt'}` : 'Ohne Kontostand: In der Datei steht kein passender Saldo.'}</p>
        ${unlesbar.length ? `<p class="neg small">Nicht lesbar und ausgelassen: Zeile ${esc(unlesbar.slice(0, 10).join(', '))}${unlesbar.length > 10 ? ' …' : ''}</p>` : ''}
        <ul class="import-list">${neu.map((t) => `<li><span>${esc(dateDE(t.date))} · ${markenZeichen(t)}${esc(t.merchant || titelKurz(t.raw))}</span><span class="tx-amount ${t.amount < 0 ? 'neg' : 'pos'}">${money(t.amount)}</span></li>`).join('')}</ul>`;
    };
    const wahl = dialog('CSV importieren', `
      <label>Konto<select name="konto">${konten.map((a) => `<option value="${esc(a.id)}" ${a === bekannt ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}${bekannt ? '' : `<option value="" selected>Neu anlegen: ${esc(konto.name)}</option>`}</select></label>
      <div id="import-vorschau">${vorschau(bekannt && bekannt.id)}</div>`, 'Importieren');
    const auswahl = document.querySelector('dialog select[name=konto]');
    const zeigen = () => {
      document.getElementById('import-vorschau').innerHTML = vorschau(auswahl.value);
      auswahl.form.querySelector('[value=ok]').disabled = !neueFuer(auswahl.value).length && !neuerStand(auswahl.value);
    };
    auswahl.addEventListener('change', zeigen);
    zeigen();
    const fd = await wahl;
    if (!fd) return;
    const id = fd.get('konto');
    const neu = neueFuer(id);
    const mitKontostand = neuerStand(id);
    await S.importieren(id ? { id } : konto, neu, staende);
    toast([neu.length || !mitKontostand ? `${anzahl(neu.length)} importiert.` : '', mitKontostand ? 'Kontostand übernommen.' : ''].filter(Boolean).join(' '));
  }

  async function editTx(id) {
    const t = S.transaction(id);
    if (!t) return;
    const inPruefen = $view.querySelector('.review-item');
    const offen = inPruefen && S.transactions().find((x) => x.id === id && !x.category);
    const eingabe = dialog('Eintrag bearbeiten', txFelder(t), 'Speichern', [['loeschen', 'Eintrag löschen', 'btn-danger']]);
    katMitfuehren(t);
    const antwort = await eingabe;
    if (!antwort) return;
    if (antwort !== 'loeschen') {
      const knopf = inPruefen && ($view.querySelector(`[data-tx="${CSS.escape(id)}"]`) || $view.querySelector('[data-korrektur]'));
      pruefTun(null, knopf && knopf.closest('.review-item'), async () => {
        await S.updateTransaction(id, txWerte(antwort, t, t.amount > 0 ? 1 : -1));
        // Einer von mehreren mit gleichem Text: Die übrigen bleiben aufgeklappt.
        if (offen && antwort.get('category')) { const auf = pruefOffen; erledigtMerken('einzeln', id, t, { key: pruefKey(offen), ids: [id] }); pruefOffen = auf; }
        toast('Eintrag geändert.');
      });
      return;
    }
    const text = `<p>${markenZeichen(t)}<b>${esc(ueberschrift(t))}</b><br>${esc(dateDE(t.date))} · ${money(t.amount)}</p><p class="muted small">Das lässt sich nicht rückgängig machen und gilt für euch beide.</p>`;
    if (await dialog('Eintrag löschen?', text, 'Löschen')) tun(null, async () => { await S.deleteTransaction(id); toast('Eintrag gelöscht.'); });
  }

  // Zeigt, was sich ändert, und stellt erst nach Bestätigung um.
  async function umstellen() {
    const p = S.kategorienPlan();
    if (!p) return;
    const paare = Object.entries(K.UMBENANNT).filter(([a]) => p.weg.includes(a) || [...p.regeln, ...p.umsaetze].some((x) => x.category === a));
    const n = (anzahl, eins, viele) => `${anzahl} ${anzahl === 1 ? eins : viele}`;
    const ok = await dialog('Neue Kategorien übernehmen?', `
      <ul class="import-list">${paare.map(([a, b]) => `<li><span>${esc(a)} → <b>${esc(b)}</b></span></li>`).join('')}</ul>
      <p>Angepasst werden ${n(p.regeln.length, 'Regel', 'Regeln')} und ${n(p.umsaetze.length, 'Umsatz', 'Umsätze')} mit fester Kategorie. Es geht kein Eintrag verloren.</p>
      ${p.bleibt.length ? `<p class="muted small">Noch in Benutzung und deshalb weiter da: ${esc(p.bleibt.join(', '))}.</p>` : ''}
      <p class="muted small">Gilt für euch beide. Am besten vorher unter Einstellungen ein Backup exportieren.</p>`, 'Übernehmen');
    if (ok) tun(null, async () => { await S.kategorienUmstellen(); toast('Neue Kategorien übernommen.'); });
  }

  const katFeld = (wert) => `<label>Name<input name="name" value="${esc(wert)}" maxlength="40" required pattern=".*\\S.*" title="Bitte ausfüllen" autocomplete="off"></label>`;
  // Regeln und Umsätze (auch per Regel zugeordnete) mit dieser Kategorie
  function nutzung(c) {
    const r = S.rules().filter((x) => x.category === c).length;
    const t = S.transactions().filter((x) => x.category === c).length;
    // Von Hand zugeordnete, für die sonst eine Regel mit anderer Kategorie gilt
    const andere = S.transactions().filter((x) => x.category === c && (S.rule(x.ruleId) || {}).category && S.rule(x.ruleId).category !== c).length;
    return { andere, benutzt: r + t > 0, text: `${r} ${r === 1 ? 'Regel' : 'Regeln'} und ${t} ${t === 1 ? 'Umsatz' : 'Umsätze'}` };
  }

  async function addCategory() {
    const fd = await dialog('Neue Kategorie', katFeld(''), 'Anlegen');
    if (fd) tun(null, async () => { await S.kategorieAnlegen(fd.get('name').trim()); toast('Kategorie angelegt.'); });
  }

  async function renameCategory(c) {
    const n = nutzung(c);
    const fd = await dialog('Kategorie umbenennen', `${katFeld(c)}${n.benutzt ? `<p class="muted small">Gilt auch für ${n.text}.</p>` : ''}${K.istEinnahme(c) ? '<p class="muted small">Der Name muss mit „Einnahme“ beginnen, sonst zählen die Geldeingänge als Rückerstattung. Mit „fix“ im Namen sind es fixe Einnahmen, sonst flexible.</p>' : ''}`, 'Speichern');
    if (fd) tun(null, async () => { await S.kategorieUmbenennen(c, fd.get('name').trim()); toast('Kategorie umbenannt.'); });
  }

  async function deleteCategory(c) {
    const n = nutzung(c);
    const fd = await dialog(`„${c}“ löschen?`, n.benutzt
      ? `<p>Sie wird noch benutzt: ${n.text}.</p><label>Stattdessen zuordnen zu<select name="ersatz" required><option value="${K.OHNE}">${K.OHNE} (einzeln neu zuordnen)</option>${S.categories().filter((x) => x !== c).map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>
        <p class="muted small">Bei „${K.OHNE}“ stehen die Umsätze danach unter „Prüfen“.${n.andere ? ` Ausnahme: Für ${n.andere} von Hand zugeordnete gilt dann die Kategorie ihrer Regel.` : ''}</p>`
      : '<p>Sie wird nirgends benutzt.</p>', 'Löschen');
    if (fd) tun(null, async () => { await S.kategorieLoeschen(c, fd.get('ersatz')); toast('Kategorie gelöscht.'); });
  }

  // Felder im Dialog einer Regel. umsaetze: für die Beträge zum Antippen
  function regelFelder(r, umsaetze) {
    const cats = S.categories();
    const liste = !r.category || cats.includes(r.category) ? cats : [r.category, ...cats];
    const pflicht = 'required pattern=".*\\S.*" title="Bitte ausfüllen" autocomplete="off"';
    return `<label>Text enthält<input name="pattern" value="${esc(r.pattern)}" ${pflicht}></label>
      ${zweiterText(r)}
      ${betragFeld(r, umsaetze)}
      <p class="hint-warn" data-doppelt role="status" hidden></p>
      <label>${NAMENSFELD}<input name="merchant" value="${esc(r.merchant)}" ${pflicht}></label>
      <label>Kategorie<select name="category" required>${r.category ? '' : '<option value="">Bitte wählen…</option>'}${liste.map((c) => `<option ${c === r.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
      ${turnusFeld(r.turnus)}`;
  }

  // gruppe: Eintrag unter „Prüfen“, von dem aus eine schon vorhandene Regel geändert wird
  // mitLoeschen: aus der Regelliste. Archivieren geht überall außer unter „Prüfen“.
  async function editRule(id, gruppe, mitLoeschen) {
    const r = S.rule(id);
    if (!r) return;
    if (r.bis) { archivRegel(r); return; }
    const antwort = dialog('Regel bearbeiten', `${regelFelder(r, S.transactions().filter((t) => t.ruleId === id))}
      <p class="muted small">Gilt auch für vorhandene Umsätze. Was am Umsatz von Hand geändert ist, bleibt.</p>`, 'Speichern', [!gruppe && ['archiv', 'Archivieren', 'btn-breit'], mitLoeschen && ['loeschen', 'Regel löschen', 'btn-danger']]);
    doppelteMelden(document.querySelector('dialog form'), id);
    const fd = await antwort;
    if (!fd) return;
    if (fd === 'archiv') { regelArchivieren(r); return; }
    if (fd === 'loeschen') { regelLoeschen(r); return; }
    const knopf = $view.querySelector(gruppe ? `[data-key="${CSS.escape(gruppe.key)}"] [data-pruef]` : '[data-korrektur]');
    pruefTun(null, knopf && knopf.closest('.review-item'), async () => {
      await S.updateRule(id, regelWerte(fd));
      if (gruppe) erledigtMerken('regel', id, r, gruppe);
      toast(`Regel geändert. ${passtAuf(id)}`);
    });
  }

  // Neue Regel aus einem früher einzeln markierten Umsatz. Gibt es schon eine Regel dafür,
  // ist der Betrag vorbelegt, damit die neue nur diesen Teil übernimmt.
  function neueRegel(g) {
    const [t] = g.umsaetze;
    const alt = S.rule(g.ruleId);
    const unbekannt = !alt && window.Rules.ohneHaendler(t.raw);
    const pattern = alt ? alt.pattern : unbekannt ? '' : window.Rules.suggestPattern(t.raw);
    const vorlage = { pattern, pattern2: alt && alt.pattern2, amount: alt ? Math.abs(t.amount) : null, merchant: t.merchant || titleCase(pattern), category: t.category, turnus: g.turnus };
    regelAnlegen(vorlage, g.umsaetze, unbekannt ? '<p class="hint-warn">Die Bank nennt hier keinen Händler. Eine Regel passt deshalb kaum. Für ein Abo geht es mit dem Text „PP.“ und dem genauen Betrag.</p>' : '');
  }

  // vorlage: vorbelegte Felder, leer beim Knopf „Neue Regel“ in den Einstellungen
  async function regelAnlegen(vorlage, umsaetze = [], hinweis = '') {
    const antwort = dialog('Regel anlegen', `${hinweis}${regelFelder(vorlage, umsaetze)}
      <p class="muted small">Gilt auch für vorhandene Umsätze. Passen mehrere Regeln gleich gut, gilt die neueste.</p>`, 'Speichern');
    doppelteMelden(document.querySelector('dialog form'), '');
    const fd = await antwort;
    if (fd) tun(null, async () => { const { id } = await S.addRule(regelWerte(fd)); toast(`Regel gespeichert. ${passtAuf(id)}`); });
  }

  async function regelLoeschen(r) {
    if (await dialog('Regel löschen?', `<p>${regelText(r)}</p><p class="muted small">${passtAuf(r.id)} Was dann zu keiner anderen Regel passt, steht wieder unter „Prüfen“. Was von Hand zugeordnet ist, bleibt.</p>${r.bis ? '' : '<p class="muted small">Sollen die alten Zuordnungen bleiben, archiviere die Regel stattdessen.</p>'}`, 'Löschen')) tun(null, async () => { await S.deleteRule(r.id); toast('Regel gelöscht.'); });
  }

  // Letzter Tag einer archivierten Regel, darunter steht, was mit ihren Umsätzen geschieht
  const bisFeld = (r) => `<label>Gilt für Umsätze bis<input name="bis" type="date" value="${esc(r.bis || Z.heute())}" max="${Z.heute()}" required></label>
      <p class="small" id="bis-folge" role="status"></p>`;
  function bisMitfuehren(r) {
    const feld = document.querySelector('dialog [name=bis]');
    const txs = S.transactions().filter((t) => t.ruleId === r.id);
    const zeigen = () => {
      const danach = txs.filter((t) => t.date > feld.value).length;
      const n = txs.length - danach;
      document.getElementById('bis-folge').textContent = !feld.value ? ''
        : `${n} ${n === 1 ? 'Umsatz behält seine' : 'Umsätze behalten ihre'} Zuordnung.${danach ? ` ${danach} ${danach === 1 ? 'späterer verliert' : 'spätere verlieren'} sie und ${danach === 1 ? 'steht' : 'stehen'} unter „Prüfen“, wenn keine andere Regel passt.` : ''}`;
    };
    feld.addEventListener('input', zeigen);
    zeigen();
  }

  async function regelArchivieren(r) {
    const antwort = dialog('Regel archivieren?', `<p>${regelText(r)}</p>${bisFeld(r)}
      <p class="muted small">Für neuere Umsätze gilt sie nicht mehr. Du findest sie in den Einstellungen unter „Archiv“ und kannst sie dort zurückholen.</p>`, 'Archivieren');
    bisMitfuehren(r);
    const fd = await antwort;
    if (fd) tun(null, async () => { await S.archiviereRegel(r.id, fd.get('bis')); toast('Regel archiviert.'); });
  }

  // Eine archivierte Regel: Datum ändern, zurückholen oder löschen
  async function archivRegel(r) {
    const [neue] = window.Rules.gleiche(r, aktiveRegeln());
    const antwort = dialog('Archivierte Regel', `<p>${regelText(r)}</p>${bisFeld(r)}
      <p class="muted small">${neue ? `Zurückholen geht nicht, denn es gibt schon eine neuere Regel mit gleichem Text: ${regelText(neue)}` : 'Zurückgeholt gilt sie wieder für alle Umsätze, auch für neue.'}</p>`,
    'Speichern', [!neue && ['zurueck', 'Zurückholen', 'btn-breit'], ['loeschen', 'Regel löschen', 'btn-danger']]);
    bisMitfuehren(r);
    const fd = await antwort;
    if (!fd) return;
    if (fd === 'loeschen') { regelLoeschen(r); return; }
    if (fd === 'zurueck') tun(null, async () => { await S.regelZurueckholen(r.id); toast('Regel gilt wieder.'); });
    else tun(null, async () => { await S.archiviereRegel(r.id, fd.get('bis')); toast('Gespeichert.'); });
  }

  function toast(msg) {
    document.querySelectorAll('.toast').forEach((x) => x.remove());
    const t = document.createElement('div');
    t.className = 'toast';
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), Math.max(2500, msg.length * 70));
  }

  // Führt eine Aktion aus, sperrt solange den Knopf und zeigt Fehler verständlich an.
  async function tun(el, fn) {
    const knopf = el && (el.matches('form') ? el.querySelector('button:not([type=button])') : el);
    if (knopf && knopf.disabled) return;
    if (knopf) knopf.disabled = true;
    try { await fn(); render(); } catch (err) {
      if (err.code === 'login' && S.zustand === 'offen') { await S.abmelden(); render(); }
      if (err.code === 'konflikt' && S.zustand === 'offen') render(); // neuer Stand ist schon geladen
      if (knopf) knopf.disabled = false;
      toast(err.message);
    }
  }

  // Dialog mit Formularfeldern. Liefert FormData, null bei Abbruch
  // oder den Wert des zusätzlichen Knopfs. extra: [[Wert, Text, Klasse]], falsche Einträge fallen weg.
  function dialog(titel, inhalt, ok, extra = []) {
    return new Promise((fertig) => {
      const dlg = document.createElement('dialog');
      dlg.className = 'dialog';
      dlg.innerHTML = `<form method="dialog" class="stack"><h2>${esc(titel)}</h2>${inhalt}
        <div class="row"><button class="btn" type="button" data-cancel>Abbrechen</button><button class="btn btn-primary" value="ok">${esc(ok)}</button></div>
        ${extra.filter(Boolean).map(([wert, text, klasse = '']) => `<button class="btn ${klasse}" type="button" data-extra="${wert}">${esc(text)}</button>`).join('')}</form>`;
      document.body.appendChild(dlg);
      dlg.querySelector('[data-cancel]').addEventListener('click', () => dlg.close(''));
      dlg.querySelectorAll('[data-extra]').forEach((b) => b.addEventListener('click', () => dlg.close(b.dataset.extra)));
      dlg.addEventListener('close', () => {
        const fd = dlg.returnValue === 'ok' ? new FormData(dlg.querySelector('form')) : dlg.returnValue || null;
        dlg.remove();
        fertig(fd);
      });
      dlg.showModal();
    });
  }

  // ---------- Zugang ----------
  let startFehler = '';
  let codeNeu = '';        // nur im Speicher, bis der Tresor angelegt ist
  let mitCode = false;     // Öffnen mit Notfall-Code statt Passwort

  const pwFelder = `
    <label>Neues Finanz-Passwort (mindestens ${window.Tresor.MIN_PASSWORT} Zeichen)<input name="pw1" type="password" minlength="${window.Tresor.MIN_PASSWORT}" autocomplete="off" required></label>
    <label>Finanz-Passwort wiederholen<input name="pw2" type="password" autocomplete="off" required></label>`;
  function neuesPasswort(fd) {
    if (fd.get('pw1').length < window.Tresor.MIN_PASSWORT) throw new Error(`Das Finanz-Passwort braucht mindestens ${window.Tresor.MIN_PASSWORT} Zeichen.`);
    if (fd.get('pw1') !== fd.get('pw2')) throw new Error('Die beiden Passwörter sind verschieden.');
    return fd.get('pw1');
  }
  const codeKasten = (code) => `<div class="code" id="code">${esc(code)}</div>
    <p class="muted small">Ausdrucken oder abschreiben und sicher weglegen, nicht als Foto oder in der Cloud. Er wird nur jetzt angezeigt.</p>
    <button class="btn" type="button" id="print-code">Drucken</button>
    <label>Zur Kontrolle: den ganzen Code vom Papier eintippen<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>`;

  const zugang = {
    start: () => startFehler
      ? `<h1>Keine Verbindung</h1><p>${esc(startFehler)}</p><button class="btn btn-primary" id="retry">Nochmal versuchen</button><button class="btn btn-ghost" id="logout">Abmelden</button>`
      : '<p class="muted">Verbinde…</p>',
    login: () => `<h1>Anmelden</h1><form class="card" id="gate">
      <label>E-Mail<input name="email" type="email" autocomplete="username" required></label>
      <label>Login-Passwort<input name="pw" type="password" autocomplete="current-password" required></label>
      <button class="btn btn-primary">Anmelden</button></form>`,
    'gesperrt-konto': () => `<h1>Noch nicht freigeschaltet</h1><p>${esc(S.email)} steht nicht in der Mitgliederliste. Bitte in Supabase das Skript „mitglieder_eintragen“ ausführen.</p>
      <button class="btn btn-primary" id="retry">Nochmal prüfen</button><button class="btn btn-ghost" id="logout">Abmelden</button>`,
    einrichten: () => (codeNeu
      ? `<h1>Notfall-Code sichern</h1><form class="card" id="gate"><p>Ohne Finanz-Passwort und ohne diesen Code sind die Daten verloren. Niemand kann sie wiederherstellen.</p>${codeKasten(codeNeu)}
        <button class="btn btn-primary">Fertig einrichten</button><button class="btn btn-ghost" type="button" id="back">Zurück</button></form>`
      : `<h1>Finanz-Passwort festlegen</h1><form class="card" id="gate"><p>Einmalig für euch beide. Am besten vier oder mehr zufällige Wörter und nicht eines der Login-Passwörter.</p>${pwFelder}
        <button class="btn btn-primary">Weiter</button><button class="btn btn-ghost" type="button" id="logout">Abmelden</button></form>`),
    passwort: () => (mitCode
      ? `<h1>Mit Notfall-Code öffnen</h1><form class="card" id="gate"><label>Notfall-Code<input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>${pwFelder}
        <button class="btn btn-primary">Öffnen und Passwort ändern</button><button class="btn btn-ghost" type="button" id="toggle-code">Zurück</button></form>`
      : `<h1>Tresor öffnen</h1><form class="card" id="gate"><label>Finanz-Passwort<input name="pw" type="password" autocomplete="off" required></label>
        <button class="btn btn-primary">Öffnen</button><button class="btn btn-ghost" type="button" id="toggle-code">Passwort vergessen</button><button class="btn btn-ghost" type="button" id="logout">Abmelden</button></form>`)
  };

  let pwNeu = '';
  function bindZugang() {
    const klick = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', () => fn(el)); };
    klick('retry', start);
    klick('logout', (el) => tun(el, abmelden));
    klick('back', () => { codeNeu = pwNeu = ''; render(); });
    klick('toggle-code', () => { mitCode = !mitCode; render(); });
    klick('print-code', () => window.print());
    const f = document.getElementById('gate');
    if (!f) return;
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(f);
      tun(f, async () => {
        if (S.zustand === 'login') return S.anmelden(fd.get('email').trim(), fd.get('pw'));
        if (S.zustand === 'einrichten') {
          if (!codeNeu) { pwNeu = neuesPasswort(fd); codeNeu = window.Tresor.neuerCode(); return; }
          if (!window.Tresor.gleicherCode(fd.get('code'), codeNeu)) throw new Error('Der eingetippte Code stimmt nicht überein.');
          try { await S.einrichten(pwNeu, codeNeu); } finally { if (S.zustand !== 'einrichten') { codeNeu = pwNeu = ''; render(); } }
          return;
        }
        if (mitCode) { await S.neuVerpacken('notfall', fd.get('code'), 'passwort', neuesPasswort(fd)); mitCode = false; } else await S.oeffnen(fd.get('pw'));
        if (S.unlesbar) toast(`${S.unlesbar} Einträge ließen sich nicht entschlüsseln.`);
      });
    });
    const erstes = f.querySelector('input');
    if (erstes) erstes.focus({ preventScroll: true });
  }

  async function abmelden() {
    codeNeu = pwNeu = startFehler = ''; mitCode = false;
    await S.abmelden();
  }

  function bindSicherheit() {
    const klick = (id, fn) => document.getElementById(id).addEventListener('click', (e) => tun(e.target, fn));
    klick('lock', () => S.sperren());
    klick('logout', abmelden);
    klick('reload', async () => { await S.aktualisieren(); toast('Daten aktualisiert.'); });
    klick('change-pw', async () => {
      const fd = await dialog('Finanz-Passwort ändern', `<label>Bisheriges Finanz-Passwort<input name="alt" type="password" autocomplete="off" required></label>${pwFelder}`, 'Ändern');
      if (!fd) return;
      await S.neuVerpacken('passwort', fd.get('alt'), 'passwort', neuesPasswort(fd));
      toast('Finanz-Passwort geändert. Es gilt ab sofort für euch beide.');
    });
    klick('new-code', async () => {
      const code = window.Tresor.neuerCode();
      const antwort = dialog('Neuer Notfall-Code', `${codeKasten(code)}<label>Finanz-Passwort<input name="pw" type="password" autocomplete="off" required></label>`, 'Übernehmen');
      document.getElementById('print-code').addEventListener('click', () => window.print());
      const fd = await antwort;
      if (!fd) return;
      if (!window.Tresor.gleicherCode(fd.get('code'), code)) throw new Error('Der eingetippte Code stimmt nicht überein. Der alte Code gilt weiter.');
      await S.neuVerpacken('passwort', fd.get('pw'), 'notfall', code);
      toast('Neuer Notfall-Code gilt. Den alten bitte vernichten.');
    });
  }

  // Beim Öffnen der App.
  async function start() {
    startFehler = ''; codeNeu = pwNeu = ''; mitCode = false;
    render();
    try { await S.pruefen(); await S.wiederOeffnen(); } catch (err) { if (S.zustand === 'start') startFehler = err.message; else toast(err.message); }
    render();
  }

  // Automatische Sperre
  let zuletzt = Date.now();
  ['pointerdown', 'keydown', 'scroll'].forEach((ev) => window.addEventListener(ev, () => {
    if (abgelaufen()) return;
    zuletzt = Date.now();
    if (S.zustand === 'offen') window.Offenhalten.aktiv();
  }, { passive: true, capture: true }));
  const abgelaufen = () => Date.now() - zuletzt > SPERRE_MIN * 60000;
  function sperrePruefen() {
    if (!abgelaufen()) return;
    zuletzt = Date.now();
    if (S.zustand !== 'offen') return;
    document.querySelectorAll('dialog').forEach((d) => d.remove());
    S.sperren();
    render();
  }
  setInterval(sperrePruefen, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sperrePruefen(); });

  // ---------- Router ----------
  function render() {
    const route = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'dashboard';
    const zu = S.zustand !== 'offen';
    if (zu) { zuruecksetzen(); erledigt = rueckZeile = null; fixZu.clear(); depot.vergessen(); }
    $view.innerHTML = zu ? zugang[S.zustand]() : (views[route] || views.dashboard)();
    // Die CSP in index.html verbietet style="…" im HTML, per JavaScript gesetzt ist es erlaubt.
    $view.querySelectorAll('[data-anteil]').forEach((el) => { el.style.flexGrow = el.dataset.anteil; });
    $view.querySelectorAll('[data-stil]').forEach((el) => { el.style.cssText = el.dataset.stil; });
    if (zu) { langeListe = null; bindZugang(); } else bind(route);
    nachladen();
    if (!zu && (route === 'depot' || route === 'dashboard')) depot.vonSelbst();
    document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.route === route));
    const open = S.transactions().filter((t) => !t.category).length;
    const rc = document.getElementById('review-count');
    rc.hidden = !open;
    rc.textContent = open;
  }

  window.addEventListener('hashchange', () => {
    const reihe = () => (tabelleOffen ? $view.querySelector('#tabelle') : zeileOffen === null ? null : $view.querySelector(`[data-zeile="${CSS.escape(zeileOffen)}"]`));
    const seitwaerts = () => $view.querySelector('#tabelle .table-wrap') || {};
    const vorher = reihe();
    const zeile = vorher && { k: zeileOffen, oben: vorher.getBoundingClientRect().top, alle: alleZeilen, tabelle: tabelleOffen, links: seitwaerts().scrollLeft };
    zuruecksetzen();
    // Links aus der Auswertung: #/dashboard?m=2026-11, mit &a=… samt Kachel
    const [, m, art] = location.hash.match(/dashboard\?m=(\d{4}-\d{2})(?:&a=(einnahmen|einfix|einflexibel|ausgaben|fix|flexibel))?$/) || [];
    monat = m || '';
    artFilter = art || '';
    // Umsätze eines Monats: #/transactions?m=2026-11, auch mit &konto=…, &art=…, &kategorie=…, &haendler=…. Füllt den Filter vor.
    // Mit &bis=2026-12 sind es alle Monate von m bis dahin.
    // Kontostand eines Kontos: #/reports?ziel=kontostand&konto=…
    const [seite, angaben] = location.hash.split('?');
    const wert = (k) => new URLSearchParams(angaben).get(k) || '';
    const konto = (S.accounts().find((x) => x.id === wert('konto')) || { id: '' }).id;
    const istMonat = (x) => /^\d{4}-\d{2}$/.test(x);
    const zeit = istMonat(wert('bis')) ? { zeit: 'eigen', von: `${wert('m')}-01`, bis: monatsende(wert('bis')) } : { zeit: wert('m') };
    if (seite === '#/transactions' && istMonat(wert('m'))) filter = { ...KEIN_FILTER, ...zeit, konto, art: Object.hasOwn(ARTEN, wert('art')) ? wert('art') : '', kategorie: wert('kategorie'), haendler: wert('haendler') };
    // Kachel der Einstellungen gleich offen: #/settings?ziel=backup
    if (seite === '#/settings' && Object.hasOwn(EINST_SYMBOLE, wert('ziel'))) einstOffen.add(wert('ziel'));
    if (seite === '#/reports' && konto) auswKonto = konto;
    if (seite === '#/reports' && wert('ziel') === 'kontostand') kachelZu.delete('kontostand');
    if (seite === '#/depot' && konto) depot.waehlen(konto);
    if (seite === '#/depot' && wert('konto')) kachelZu.delete(konto ? 'dp-heute' : 'dp-krypto');
    if (seite === '#/transactions') rueckZeile = zeile || rueckZeile;
    const rueck = seite === '#/reports' && !angaben && rueckZeile;
    if (rueck) { zeileOffen = rueck.k; alleZeilen = rueck.alle; tabelleOffen = rueck.tabelle; }
    if (seite !== '#/transactions') rueckZeile = null;
    $view.style.minHeight = '';
    render();
    $view.focus({ preventScroll: true });
    window.scrollTo(0, 0);
    // Mit Kachel geht es direkt zur Aufteilung nach Kategorien (darunter die Umsätze). Oben bleibt Platz für die feste Leiste.
    const kopf = artFilter && document.getElementById('kat-kopf');
    const ziel = kopf || (seite === '#/settings' && document.getElementById(`einst-${wert('ziel')}`)) || (/ziel=kontostand/.test(location.hash) && document.getElementById('kontostand')) || (seite === '#/depot' && wert('konto') === 'krypto' && document.getElementById('krypto'));
    if (ziel) window.scrollTo(0, ziel.getBoundingClientRect().top - 80);
    const nachher = rueck && reihe();
    if (nachher) window.scrollTo(0, nachher.getBoundingClientRect().top - rueck.oben);
    if (nachher && rueck.tabelle) seitwaerts().scrollLeft = rueck.links;
    history.scrollRestoration = 'auto'; // gilt je Eintrag im Verlauf, der neue übernimmt sonst 'manual'
  });
  // Mit der Zurück-Taste stellt der Browser die Seite selbst ein, rechnet dabei aber mit der Höhe der Umsatzliste und
  // landet zu weit oben. Bei aufgeklappter Zeile oder Tabelle macht das deshalb die App (siehe rueckZeile).
  document.addEventListener('click', (e) => {
    if ((zeileOffen !== null || tabelleOffen) && e.target.closest('a[href^="#/transactions"]')) history.scrollRestoration = 'manual';
  });
  start();

  if (cfg.dashboardUrl) {
    const zurueck = document.getElementById('to-dashboard');
    zurueck.href = cfg.dashboardUrl;
    zurueck.hidden = false;
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
