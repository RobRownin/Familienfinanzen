// Auswertung „Verbrauch“: Ansicht und Formulare zu verbrauch.js.
// h: Helfer aus app.js (esc, money, dialog, tun, …)
window.VerbrauchAnsicht = function (h) {
  const { S, esc, money, money0, dateDE, monatKurz, dialog, tun, toast, pfeil } = h;
  const V = window.Verbrauch;
  const Z = window.Zeitraum;

  let jahr = ''; // leer = das neueste
  let gewaehlt = ''; // id des angetippten Zählers, leer = keiner: Gesamtkosten und Abschläge von allen, Stände vom ersten
  let inEuro = false; // Diagramm in € statt Verbrauch
  let monatWahl = ''; // im Diagramm angetippter Monat ('01' bis '12'), leer = keiner
  let standWahl = ''; // in der Grafik der Ablesungen angetippter Tag, leer = keiner
  const offen = new Set(); // aufgeklappte Abschnitte, bleibt beim Bearbeiten und Seitenwechsel stehen

  const zahlen = (v, stellen) => v.toLocaleString('de-DE', { maximumFractionDigits: stellen });
  const fuerFeld = (v) => (v === undefined || v === null ? '' : v.toLocaleString('de-DE', { maximumFractionDigits: 6, useGrouping: false }));
  const REIHE = Object.keys(V.TYPEN);
  // Gartenzähler stehen direkt unter ihrem Wasserzähler, ohne einen solchen am Ende.
  const gehoertZu = (z, alle) => (z.typ === 'garten' && alle.find((x) => x.typ === 'wasser' && x.id === z.zu)) || null;
  const alleZaehler = () => {
    const alle = [...S.zaehler()].sort((a, b) => REIHE.indexOf(a.typ) - REIHE.indexOf(b.typ) || a.name.localeCompare(b.name, 'de'));
    return alle.filter((z) => !gehoertZu(z, alle)).flatMap((z) => [z, ...alle.filter((x) => gehoertZu(x, alle) === z)]);
  };
  const zaehler = (id) => S.zaehler().find((z) => z.id === id);

  // Gas in kWh, sobald ein Preis mit Brennwert da ist, sonst in m³
  const inKwh = (z, s) => z.typ === 'strom' || (z.typ === 'gas' && s.kwh !== null);
  const wert = (z, s) => (inKwh(z, s) ? s.kwh : s.menge);
  const menge = (z, s) => (inKwh(z, s) ? `${zahlen(s.kwh, 0)} kWh` : `${zahlen(s.menge, V.TYPEN[z.typ].stellen)} m³`);
  const kosten = (z, s) => (s.kosten === null ? '–' : z.typ === 'garten' ? `spart ${money0(-s.kosten)}` : money0(s.kosten));
  // Kosten geteilt in [Grundgebühr, Verbrauch]. stellen: so gerundet wie angezeigt, damit beide zusammen die Summe ergeben
  const geteilt = (s, stellen = 0) => {
    const rund = (v) => Math.round(v * 10 ** stellen) / 10 ** stellen;
    return [rund(s.grund), rund(rund(s.kosten) - rund(s.grund))];
  };
  const teileText = (s) => {
    const [grund, rest] = geteilt(s);
    return `<span class="tx-sub"><span>Grundgebühr ${money0(grund)}</span><span>Verbrauch ${money0(rest)}</span></span>`;
  };

  // ---------- Ansicht ----------
  function html() {
    const alle = alleZaehler();
    if (!alle.length) {
      return `<p>Hier siehst du Verbrauch und Kosten von Strom, Gas und Wasser.</p>
        <p class="muted">Lege für jeden Zähler einmal den Stand und die Preise von der letzten Rechnung an. Danach reicht etwa einmal im Monat der neue Zählerstand.</p>${neuKnoepfe(alle)}`;
    }
    const reihen = new Map(alle.map((z) => [z.id, V.tage(z, alle)]));
    const jahre = [...new Set([...reihen.values()].flat().map((t) => t.datum.slice(0, 4)))].sort();
    if (!jahre.includes(jahr)) jahr = '';
    const j = jahr || jahre[jahre.length - 1];
    const wahlZ = alle.find((x) => x.id === gewaehlt);
    if (!wahlZ) gewaehlt = '';
    const z = wahlZ || alle[0];
    // Ohne Auswahl die Kosten aller Zähler zusammen. Die Ersparnis der Gartenzähler steckt schon im Wasser.
    const haupt = alle.filter((x) => x.typ !== 'garten').map((x) => ({ z: x, reihe: reihen.get(x.id) }));
    const zusammen = !wahlZ && haupt.length > 1 && haupt.some(({ reihe }) => reihe.some((t) => t.kosten !== null));
    return `<button class="btn btn-primary vb-neu" type="button" data-vb="stand">+ Zählerstand erfassen</button>
      ${j ? uebersicht(alle, reihen, jahre, j) : `<p class="notice">Ab dem zweiten Zählerstand siehst du hier Verbrauch und Kosten.</p>${wahl(alle)}`}
      ${!j ? '' : zusammen ? gesamtkosten(haupt, j) : diagramm(z, reihen.get(z.id), j)}
      ${abschlaege(alle, wahlZ)}
      ${details(z, j, jahre)}
      <details class="filter" data-vb-offen="neu" ${offen.has('neu') ? 'open' : ''}><summary>Weiteren Zähler anlegen</summary><div class="vb-innen">${neuKnoepfe(alle)}</div></details>
      <p class="muted small">Die Kosten sind aus Zählerstand und Preis berechnet. Sie zählen nicht als Ausgabe, denn die Abschläge stehen schon bei den Umsätzen.</p>`;
  }

  // Ein Gartenzähler braucht einen Wasserzähler, von dessen Abwasser er abgezogen wird.
  const neuKnoepfe = (alle) => REIHE.filter((typ) => typ !== 'garten' || alle.some((z) => z.typ === 'wasser'))
    .map((typ) => `<button class="btn" type="button" data-vb="neu" data-typ="${typ}">+ ${V.TYPEN[typ].name}</button>`).join('');

  // Solange es noch keinen Verbrauch gibt, ersetzt das die Liste mit den Summen.
  const wahl = (alle) => (alle.length < 2 ? '' : `<div class="seg vb-wahl">${alle.map((x) => `<button type="button" class="${x.id === gewaehlt ? 'active' : ''}" data-vb="waehlen" data-id="${esc(x.id)}" aria-pressed="${x.id === gewaehlt}">${esc(x.name)}</button>`).join('')}</div>`);

  function uebersicht(alle, reihen, jahre, j) {
    const summen = alle.map((z) => ({ z, s: V.summe(reihen.get(z.id), `${j}-01-01`, `${j}-12-31`) }));
    const zeile = ({ z, s }) => {
      const an = z.id === gewaehlt;
      const v = s && V.vorjahr(reihen.get(z.id), s);
      // Nur vergleichen, was in derselben Einheit vorliegt
      const vor = v && inKwh(z, v) === inKwh(z, s) && wert(z, v) > 0 ? Math.round((wert(z, s) / wert(z, v) - 1) * 100) : null;
      return `<li class="${gehoertZu(z, alle) ? 'vb-unter' : ''}"><button class="tx tx-btn vb-zeile" type="button" data-vb="waehlen" data-id="${esc(z.id)}" aria-pressed="${an}">
          <span class="tx-main"><span class="tx-merchant">${esc(z.name)}</span><span class="tx-amount">${s ? kosten(z, s) : '–'}</span></span>
          <span class="tx-sub"><span>${s ? `${menge(z, s)}${z.typ === 'gas' && inKwh(z, s) ? ` (${zahlen(s.menge, 0)} m³)` : ''}` : 'keine Daten'}</span>${vor === null ? '' : `<span class="${vor > 0 ? 'neg' : vor < 0 ? 'pos' : ''}">${vor > 0 ? '+' : vor < 0 ? '−' : '±'}${Math.abs(vor)} % zum Vorjahr</span>`}</span>
          ${s && s.kosten !== null && z.typ !== 'garten' ? teileText(s) : ''}
          ${s ? `<span class="tx-sub"><span>${esc(dateDE(s.von).slice(0, 6))} bis ${esc(dateDE(s.bis))}</span>${s.ohnePreis ? `<span class="chip chip-warn">Preis fehlt für ${s.ohnePreis} ${s.ohnePreis === 1 ? 'Tag' : 'Tage'}</span>` : ''}</span>` : ''}
        </button></li>`;
    };
    // Die Ersparnis des Gartenzählers steckt schon in den Kosten des Wassers.
    const zusammen = summen.filter(({ z, s }) => s && z.typ !== 'garten' && s.kosten !== null);
    // Aus den gerundeten Zeilen, sonst weicht die Summe um einen Euro ab
    const gesamt = zusammen.reduce((a, { s }) => { const [g, r] = geteilt(s); return { grund: a.grund + g, kosten: a.kosten + g + r }; }, { grund: 0, kosten: 0 });
    return `<div class="ausw-leiste"><div class="ausw-zeit vb-jahr">${jahrPfeil('zurueck', jahre, j)}<h2 aria-live="polite">${j}</h2>${jahrPfeil('vor', jahre, j)}</div></div>
      <div class="wisch-feld"><ul class="tx-list" data-karte="vb-summen">${summen.map(zeile).join('')}${zusammen.length && summen.filter(({ z }) => z.typ !== 'garten').length > 1 ? `<li><button class="tx tx-btn vb-zeile vb-alle" type="button" data-vb="alle" aria-pressed="${!gewaehlt}"><span class="tx-main vb-summe"><span>Zusammen</span><span>${money0(gesamt.kosten)}</span></span>${teileText(gesamt)}</button></li>` : ''}</ul></div>`;
  }

  function jahrPfeil(richtung, jahre, j) {
    const ziel = jahre[jahre.indexOf(j) + (richtung === 'vor' ? 1 : -1)];
    return pfeil(richtung, `data-blaettern="${richtung}" ${ziel ? `data-jahr="${ziel}"` : 'disabled'}`, ziel ? `Jahr ${ziel}` : 'Kein weiteres Jahr');
  }
  const imMonat = (jj, i) => `${jj}-${String(i + 1).padStart(2, '0')}`;
  // Ein Monat im Diagramm. a, b: Vorjahr und dieses Jahr als { v, text, innen, klasse }, v null ohne Wert. a fehlt, wenn es kein Vorjahr gibt
  function saeule(m, lesen, a, b, max, klasse = '') {
    const nr = m.slice(5);
    const hoehe = (v) => ((v / max) * 100).toFixed(2);
    const balken = (x, art) => `<span class="${art} ${x.klasse || ''}" data-stil="height:${hoehe(x.v || 0)}%">${x.innen}</span>`;
    return `<li class="${klasse}"><button type="button" data-vb="monat" data-monat="${nr}" aria-pressed="${nr === monatWahl}" title="${esc(lesen)}"><span class="nur-vorlesen">${esc(lesen)}</span>
          <span class="vb-saeulen" aria-hidden="true">${b.v === null ? '' : `<span class="vb-wert" data-stil="bottom:${hoehe(Math.max((a && a.v) || 0, b.v))}%">${b.text}</span>`}${a ? balken(a, 'vb-vorjahr') : ''}${balken(b, 'vb-jetzt')}</span>
          <span class="vb-name" aria-hidden="true">${esc(monatKurz(m))}</span></button></li>`;
  }
  // Anteil der Grundgebühr in einem Kostenbalken. seite: height oder width
  const grundTeil = (s, seite) => (s && s.kosten ? `<span class="vb-grund" data-stil="${seite}:${((s.grund / s.kosten) * 100).toFixed(2)}%"></span>` : '');

  // Kosten aller Zähler je Monat neben dem Vorjahr. Fehlen irgendwo Preise oder Stände, ist die Summe zu klein:
  // Solche Balken sind gestreift, und den Jahresvergleich gibt es nur für Zähler, deren Kosten in beiden Jahren vollständig sind.
  function gesamtkosten(haupt, j) {
    const davor = String(Number(j) - 1);
    const titel = `<div class="verlauf-titel"><h2>Gesamtkosten ${j}</h2></div>`;
    const letzter = haupt.map(({ reihe }) => (reihe.length ? reihe[reihe.length - 1].datum : '')).sort().pop();
    const holen = (m) => V.gesamt(haupt, `${m}-01`, `${m}-${Z.tageIm(m)}`);
    const daten = Array.from({ length: 12 }, (_, i) => ({ m: imMonat(j, i), s: holen(imMonat(j, i)), v: holen(imMonat(davor, i)) }));
    const mitWert = daten.filter((d) => d.s.kosten !== null);
    if (!mitWert.length) return `<div class="wisch-feld"><section class="verlauf vb-karte" data-karte="vb-monate">${titel}<p class="muted">Für ${j} gibt es noch keine Kosten, weil Preise fehlen.</p></section></div>`;
    const vorjahr = daten.some((d) => d.v.kosten !== null);
    const max = Math.max(...daten.flatMap((d) => [d.s.kosten || 0, d.v.kosten || 0])) || 1;
    const lueckig = (s) => s.kosten !== null && s.fehlt.length > 0;
    const balken = (d) => {
      const seite = (s) => ({ v: s.kosten, text: s.kosten === null ? '' : zahlen(s.kosten, 0), innen: grundTeil(s, 'height'), klasse: lueckig(s) ? 'vb-lueckig' : '' });
      const lesen = `${monatKurz(d.m)}: ${d.s.kosten === null ? '–' : `${money0(d.s.kosten)} (Grundgebühr ${money0(geteilt(d.s)[0])}, Verbrauch ${money0(geteilt(d.s)[1])})`}${lueckig(d.s) ? ', unvollständig' : ''}${d.v.kosten === null ? '' : `, Vorjahr ${money0(d.v.kosten)}${lueckig(d.v) ? ', unvollständig' : ''}`}`;
      return saeule(d.m, lesen, vorjahr ? seite(d.v) : null, seite(d.s), max);
    };
    const ende = (jj) => (letzter < `${jj}-12-31` ? letzter : `${jj}-12-31`);
    const hinweise = [
      ...[j, ...(vorjahr ? [davor] : [])].map((jj) => [jj, fehltText(V.gesamt(haupt, `${jj}-01-01`, ende(jj)))]).filter(([, t]) => t).map(([jj, t]) => `${jj} unvollständig: ${t}.`),
      letzter.startsWith(j) && Number(letzter.slice(8)) < Z.tageIm(letzter.slice(0, 7)) ? `${monatKurz(letzter.slice(0, 7))} reicht nur bis zum ${Number(letzter.slice(8))}.` : '',
      mitWert.some((d) => d.s.geschaetzt) ? 'Manche Monate sind geschätzt, weil die Zählerstände weit auseinander liegen.' : ''
    ].filter(Boolean);
    const betrag = (s) => (s.kosten === null ? '–' : `${money0(s.kosten)}${lueckig(s) ? ' *' : ''}`);
    const unterschied = (d) => {
      if (d.s.kosten === null || d.v.kosten === null || lueckig(d.s) || lueckig(d.v)) return '<td>–</td>';
      const u = Math.round(d.s.kosten) - Math.round(d.v.kosten);
      return `<td class="${u > 0 ? 'neg' : u < 0 ? 'pos' : ''}">${mitZeichen(u)}</td>`;
    };
    const gestreift = daten.some((d) => lueckig(d.s) || lueckig(d.v));
    return `<div class="wisch-feld"><section class="verlauf vb-karte" data-karte="vb-monate" aria-label="Gesamtkosten je Monat">
        ${titel}
        ${jahrGegenVorjahr(haupt, j, davor, V.gesamt(haupt, `${j}-01-01`, ende(j)).fehlt.length > 0)}
        <div class="v-legende"><span><span class="teil-punkt vb-jetzt"></span>Verbrauch</span><span><span class="teil-punkt vb-grund"></span>Grundgebühr</span>${vorjahr ? `<span>blass: ${davor}</span>` : ''}${gestreift ? '<span>gestreift: unvollständig</span>' : ''}</div>
        <ul class="vb-diagramm">${daten.map(balken).join('')}</ul>
        ${gesamtMonat(haupt, j)}
        ${hinweise.map((t) => `<p class="muted small">${esc(t)}</p>`).join('')}
        <details data-vb-offen="tabelle" ${offen.has('tabelle') ? 'open' : ''}><summary>Tabelle nach Monaten</summary>
          <table class="zeitraum-werte"><thead><tr><td></td><th scope="col">${j}</th><th scope="col">${davor}</th><th scope="col">Unterschied</th></tr></thead>
          <tbody>${mitWert.map((d) => `<tr><th scope="row">${esc(monatKurz(d.m))}</th><td>${betrag(d.s)}</td><td class="vb-teilwert">${betrag(d.v)}</td>${unterschied(d)}</tr>`).join('')}</tbody></table>
          ${mitWert.some((d) => lueckig(d.s) || lueckig(d.v)) ? '<p class="muted small">* unvollständig</p>' : ''}</details>
      </section></div>`;
  }
  const mitZeichen = (v) => `${v > 0 ? '+' : v < 0 ? '−' : '±'}${money0(Math.abs(v))}`;
  const namen = (liste) => liste.map((z) => z.name).join(', ').replace(/, ([^,]*)$/, ' und $1');
  const tageText = (n) => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
  const fehltText = (s) => s.fehlt.map((f) => `${f.z.name} (${[f.ohnePreis && `Preis fehlt für ${tageText(f.ohnePreis)}`, f.ohneStand && `Zählerstand fehlt für ${tageText(f.ohneStand)}`].filter(Boolean).join(', ')})`).join(', ');

  // Jahressumme gegen dieselben Tage im Vorjahr, je Zähler gerundet wie in der Liste darüber
  function jahrGegenVorjahr(haupt, j, davor, unvollstaendig) {
    const teile = haupt.map(({ z, reihe }) => {
      const s = V.summe(reihe, `${j}-01-01`, `${j}-12-31`);
      const v = s && V.vorjahr(reihe, s);
      return { z, s, v, geht: !!v && !s.ohnePreis && !v.ohnePreis };
    });
    const summe = (liste, feld) => liste.reduce((a, x) => a + Math.round((x[feld] && x[feld].kosten) || 0), 0);
    const geht = teile.filter((x) => x.geht);
    const ohne = teile.filter((x) => !x.geht).map((x) => x.z);
    const [jetzt, frueher] = [summe(geht, 's'), summe(geht, 'v')];
    const u = jetzt - frueher;
    const zeile = (name, wert, klasse = '', farbe = '') => `<tr class="${klasse}"><th scope="row">${name}</th><td class="${farbe}">${wert}</td></tr>`;
    return `<table class="zeitraum-werte vb-vergleich"><tbody>
          ${zeile(`${j}${unvollstaendig ? ' (unvollständig)' : ''}`, money0(summe(teile, 's')))}
          ${!geht.length ? '' : `${ohne.length ? zeile(`davon ${esc(namen(geht.map((x) => x.z)))}`, money0(jetzt), 'davon') : ''}
          ${zeile(`${davor}, gleicher Zeitraum`, money0(frueher), ohne.length ? 'davon' : '')}
          ${zeile(u > 0 ? 'Mehr als im Vorjahr' : u < 0 ? 'Weniger als im Vorjahr' : 'Wie im Vorjahr', `${mitZeichen(u)}${frueher > 0 ? ` (${u > 0 ? '+' : u < 0 ? '−' : '±'}${Math.abs(Math.round((u / frueher) * 100))} %)` : ''}`, 'saldo', u > 0 ? 'neg' : u < 0 ? 'pos' : '')}`}
        </tbody></table>
        ${!ohne.length ? '' : teile.every((x) => !x.v) ? `<p class="muted small">Kein Vergleich, für ${davor} gibt es nicht genug Zählerstände.</p>`
    : `<p class="hint-warn">${geht.length ? `Vergleich ohne ${esc(namen(ohne))}` : `Kein Vergleich mit ${davor}`}, weil Preise oder Zählerstände fehlen.</p>`}`;
  }

  // Der angetippte Monat in allen Jahren, Kosten aller Zähler
  function gesamtMonat(haupt, j) {
    const jahre = [...new Set(haupt.flatMap(({ reihe }) => reihe.map((t) => t.datum.slice(0, 4))))].sort().reverse();
    if (!monatWahl) return jahre.length > 1 ? '<p class="muted small">Tippe einen Monat an, um ihn mit den anderen Jahren zu vergleichen.</p>' : '';
    const liste = jahre.map((jj) => ({ jj, s: V.gesamt(haupt, `${jj}-${monatWahl}-01`, `${jj}-${monatWahl}-${Z.tageIm(`${jj}-${monatWahl}`)}`) })).filter((x) => x.s.kosten !== null);
    if (!liste.length) return `<div class="vb-jahre">${monatKopf()}<p class="muted small">Für diesen Monat gibt es noch keine Kosten.</p></div>`;
    const max = Math.max(...liste.map((x) => x.s.kosten)) || 1;
    const luecken = liste.filter((x) => x.s.fehlt.length);
    return `<div class="vb-jahre">${monatKopf()}
        <table><thead class="nur-vorlesen"><tr><th scope="col">Jahr</th><td></td><th scope="col">Kosten</th></tr></thead><tbody>${liste.map(({ jj, s }) => `<tr class="${jj === j ? 'vb-dieses' : ''}"><th scope="row">${jj}${s.fehlt.length ? ' *' : ''}</th>
          <td class="vb-strecke" aria-hidden="true"><span class="vb-jetzt ${s.fehlt.length ? 'vb-lueckig' : ''}" data-stil="width:${((s.kosten / max) * 100).toFixed(2)}%">${grundTeil(s, 'width')}</span></td>
          <td>${money0(s.kosten)}</td></tr>`).join('')}</tbody></table>
        ${luecken.length ? `<p class="muted small">* Unvollständig bei ${esc(namen(haupt.map((x) => x.z).filter((z) => luecken.some(({ s }) => s.fehlt.some((f) => f.z === z)))))}, hier fehlen Preise oder Zählerstände.</p>` : ''}</div>`;
  }
  const monatKopf = () => `<div class="tx-main"><h3>${new Date(Date.UTC(2000, Number(monatWahl) - 1, 1)).toLocaleDateString('de-DE', { month: 'long', timeZone: 'UTC' })} im Vergleich</h3><button class="link link-edit" type="button" data-vb="monat" data-monat="${monatWahl}">Schließen</button></div>`;

  // Balken je Monat, blass daneben das Vorjahr. Größen stehen in data-stil, siehe render() in app.js.
  function diagramm(z, reihe, j) {
    const daten = Array.from({ length: 12 }, (_, i) => {
      const holen = (m) => V.summe(reihe, `${m}-01`, `${m}-${Z.tageIm(m)}`);
      const [m, davor] = [imMonat(j, i), imMonat(Number(j) - 1, i)];
      const [s, v] = [holen(m), holen(davor)];
      return { m, s, v: v && v.tage === Z.tageIm(davor) ? v : null, teil: !!s && s.tage < Z.tageIm(m) };
    });
    const mitWert = daten.filter((d) => d.s);
    if (!mitWert.length) return `<div class="wisch-feld"><section class="verlauf vb-karte" data-karte="vb-monate"><div class="verlauf-titel"><h2>${esc(z.name)} ${j}</h2></div><p class="muted">Für ${j} gibt es hier noch keinen Verbrauch.</p></section></div>`;
    // Fehlt in einem Monat der Brennwert, gilt für das ganze Diagramm m³.
    const alleS = daten.flatMap((d) => [d.s, d.v]).filter(Boolean);
    const kwh = z.typ === 'strom' || (z.typ === 'gas' && alleS.every((s) => s.kwh !== null));
    const einheit = kwh ? 'kWh' : 'm³';
    const stellen = kwh ? 0 : V.TYPEN[z.typ].stellen;
    const euro = (s) => (s.kosten === null ? null : Math.abs(s.kosten));
    const zeigen = (s) => (!s ? null : inEuro ? euro(s) : kwh ? s.kwh : s.menge);
    const max = Math.max(...alleS.map((s) => zeigen(s) || 0)) || 1;
    const text = (v) => (v === null ? '–' : zahlen(v, inEuro ? 0 : stellen));
    // In € steht unten im Balken die Grundgebühr, darüber der Verbrauch
    const teilen = inEuro && z.typ !== 'garten';
    const grund = (s) => (teilen ? grundTeil(s, 'height') : '');
    const vorjahr = daten.some((d) => zeigen(d.v) !== null);
    const balken = (d) => {
      const [a, b] = [zeigen(d.v), zeigen(d.s)];
      const lesen = `${monatKurz(d.m)}: ${text(b)} ${inEuro ? '€' : einheit}${teilen && b !== null ? ` (Grundgebühr ${money0(geteilt(d.s)[0])}, Verbrauch ${money0(geteilt(d.s)[1])})` : ''}${d.teil ? ', Monat nicht vollständig' : ''}${a === null ? '' : `, Vorjahr ${text(a)}`}`;
      return saeule(d.m, lesen, vorjahr ? { v: a, innen: grund(d.v) } : null, { v: b, text: text(b), innen: grund(d.s) }, max, d.teil ? 'vb-teil' : '');
    };
    const teile = mitWert.filter((d) => d.teil).map((d) => `${monatKurz(d.m)} (${Number(d.s.von.slice(8))}. bis ${Number(d.s.bis.slice(8))}.)`);
    const hinweis = [
      teile.length ? `Nicht vollständig und blasser: ${teile.join(', ')}.` : '',
      mitWert.some((d) => d.s.geschaetzt) ? 'Manche Zählerstände liegen weit auseinander. Der Verbrauch ist dort gleichmäßig auf die Tage verteilt, die Monate sind also geschätzt.' : ''
    ].filter(Boolean).join(' ');
    const knopf = (an, name) => `<button type="button" class="${an === inEuro ? 'active' : ''}" data-vb="einheit" data-euro="${an ? 1 : ''}" aria-pressed="${an === inEuro}">${name}</button>`;
    const feld = (s, f) => (s ? f(s) : '–');
    const mengeText = (s) => zahlen(kwh ? s.kwh : s.menge, stellen);
    const tabelleEuro = `<table class="zeitraum-werte"><thead><tr><td></td><th scope="col">Grund&shy;gebühr</th><th scope="col">Verbrauch</th><th scope="col">Kosten</th></tr></thead>
          <tbody>${mitWert.map((d) => `<tr><th scope="row">${esc(monatKurz(d.m))}${d.teil ? ' *' : ''}</th>${d.s.kosten === null ? '<td>–</td><td>–</td><td>–</td>' : `${geteilt(d.s, 2).map((v) => `<td class="vb-teilwert">${money(v)}</td>`).join('')}<td>${money(d.s.kosten)}</td>`}</tr>`).join('')}</tbody></table>`;
    return `<div class="wisch-feld"><section class="verlauf vb-karte" data-karte="vb-monate" aria-label="${esc(z.name)} je Monat">
        <div class="verlauf-titel"><h2>${esc(z.name)} ${j}</h2><div class="seg" role="group" aria-label="Einheit">${knopf(false, einheit)}${knopf(true, z.typ === 'garten' ? '€ gespart' : '€')}</div></div>
        ${teilen ? `<div class="v-legende"><span><span class="teil-punkt vb-jetzt"></span>Verbrauch</span><span><span class="teil-punkt vb-grund"></span>Grundgebühr</span>${vorjahr ? `<span>blass: ${Number(j) - 1}</span>` : ''}</div>`
    : vorjahr ? `<div class="v-legende"><span><span class="teil-punkt vb-vorjahr"></span>${Number(j) - 1}</span><span><span class="teil-punkt vb-jetzt"></span>${j}</span></div>` : ''}
        <ul class="vb-diagramm">${daten.map(balken).join('')}</ul>
        ${jahresVergleich(z, reihe, j)}
        ${hinweis ? `<p class="muted small">${esc(hinweis)}</p>` : ''}
        <details data-vb-offen="tabelle" ${offen.has('tabelle') ? 'open' : ''}><summary>Tabelle nach Monaten</summary>
          ${teilen ? tabelleEuro : `<table class="zeitraum-werte"><thead><tr><td></td><th scope="col">${einheit}</th><th scope="col">Vorjahr</th><th scope="col">${z.typ === 'garten' ? 'gespart' : 'Kosten'}</th></tr></thead>
          <tbody>${mitWert.map((d) => `<tr><th scope="row">${esc(monatKurz(d.m))}${d.teil ? ' *' : ''}</th><td>${mengeText(d.s)}</td><td>${feld(d.v, mengeText)}</td><td>${euro(d.s) === null ? '–' : money(euro(d.s))}</td></tr>`).join('')}</tbody></table>`}
          ${teile.length ? '<p class="muted small">* nicht vollständig</p>' : ''}</details>
      </section></div>`;
  }

  // Der angetippte Monat in allen Jahren, das neueste oben. Der Balken folgt dem Umschalter kWh/€.
  function jahresVergleich(z, reihe, j) {
    const jahre = [...new Set(reihe.map((t) => t.datum.slice(0, 4)))].reverse();
    if (!monatWahl) return jahre.length > 1 ? '<p class="muted small">Tippe einen Monat an, um ihn mit den anderen Jahren zu vergleichen.</p>' : '';
    const liste = jahre.map((jj) => {
      const m = `${jj}-${monatWahl}`;
      const s = V.summe(reihe, `${m}-01`, `${m}-${Z.tageIm(m)}`);
      return { jj, s, teil: !!s && s.tage < Z.tageIm(m) };
    }).filter((x) => x.s);
    const kopf = monatKopf();
    if (!liste.length) return `<div class="vb-jahre">${kopf}<p class="muted small">Für diesen Monat gibt es noch keinen Verbrauch.</p></div>`;
    // Fehlt in einem Jahr der Brennwert, stehen alle Jahre in m³, sonst sind sie nicht vergleichbar.
    const kwh = liste.every((x) => inKwh(z, x.s));
    const ohneBrennwert = !kwh && liste.some((x) => inKwh(z, x.s));
    const mengeVon = (s) => (kwh ? s.kwh : s.menge);
    const euro = (s) => (s.kosten === null ? null : Math.abs(s.kosten));
    const balkenWert = (s) => (inEuro ? euro(s) : mengeVon(s)) || 0;
    const max = Math.max(...liste.map((x) => balkenWert(x.s))) || 1;
    const zeile = ({ jj, s, teil }) => {
      const grund = inEuro && z.typ !== 'garten' ? grundTeil(s, 'width') : '';
      return `<tr class="${jj === j ? 'vb-dieses' : ''} ${teil ? 'vb-teil' : ''}"><th scope="row">${jj}${teil ? ' *' : ''}</th>
          <td class="vb-strecke" aria-hidden="true"><span class="vb-jetzt" data-stil="width:${((balkenWert(s) / max) * 100).toFixed(2)}%">${grund}</span></td>
          <td>${zahlen(mengeVon(s), kwh ? 0 : V.TYPEN[z.typ].stellen)} ${kwh ? 'kWh' : 'm³'}</td><td>${euro(s) === null ? '–' : money0(euro(s))}${s.kosten !== null && s.ohnePreis ? ' **' : ''}</td></tr>`;
    };
    const teile = liste.filter((x) => x.teil).map(({ jj, s }) => `${jj} nur ${Number(s.von.slice(8))}. bis ${Number(s.bis.slice(8))}.`);
    const hinweise = [
      teile.length ? `* Nicht vollständig: ${teile.join(', ')}` : '',
      liste.some((x) => x.s.kosten !== null && x.s.ohnePreis) ? '** Für einen Teil des Monats fehlt der Preis.' : '',
      liste.some((x) => x.s.geschaetzt && x.jj !== j) ? 'Manche Jahre sind geschätzt, weil die Zählerstände weit auseinander liegen.' : '',
      ohneBrennwert ? 'In m³, weil für manche Jahre der Brennwert fehlt.' : ''
    ].filter(Boolean);
    return `<div class="vb-jahre">${kopf}
        <table><thead class="nur-vorlesen"><tr><th scope="col">Jahr</th><td></td><th scope="col">Verbrauch</th><th scope="col">${z.typ === 'garten' ? 'Gespart' : 'Kosten'}</th></tr></thead><tbody>${liste.map(zeile).join('')}</tbody></table>
        ${hinweise.map((t) => `<p class="muted small">${esc(t)}</p>`).join('')}</div>`;
  }

  // Mit gewähltem Zähler nur dessen Vergleich. Teilen sich Zähler eine Abbuchung, bleiben sie zusammen,
  // ein Gartenzähler zeigt den seines Wasserzählers.
  function abschlaege(alle, wahlZ) {
    const haupt = alle.filter((z) => z.typ !== 'garten');
    if (!haupt.length) return '';
    const alleGruppen = V.gruppen(haupt, S.rules());
    const ziel = wahlZ && (wahlZ.typ === 'garten' ? gehoertZu(wahlZ, alle) : wahlZ);
    const gruppen = alleGruppen.filter((g) => !wahlZ || g.zaehler.includes(ziel));
    const ohne = haupt.filter((z) => (!wahlZ || z === ziel) && !alleGruppen.some((g) => g.zaehler.includes(z)));
    if (!gruppen.length && !ohne.length) return '';
    const karte = (g) => {
      const key = `zahlungen-${g.zaehler[0].id}`;
      const knoepfe = g.zaehler.map((z) => `<button class="link link-edit" type="button" data-vb="abschlag" data-id="${esc(z.id)}">${g.zaehler.length > 1 ? `${esc(z.name)} ändern` : 'Ändern'}</button>`).join('');
      const kopf = `<div class="tx-main"><b>${esc(g.zaehler.map((z) => z.name).join(' + '))}</b><span>${knoepfe}</span></div>`;
      const a = V.abgleich(g, alle, S.transactions());
      if (!a) return `<li class="tx">${kopf}<p class="muted small">Seit der letzten Abrechnung fehlt noch ein Zählerstand.</p></li>`;
      const d = Math.round(a.gezahlt - a.kosten);
      return `<li class="tx">${kopf}
          <div class="tx-sub"><span>${esc(dateDE(a.von))} bis ${esc(dateDE(a.bis))}</span></div>
          <table class="zeitraum-werte"><tbody>
            <tr><th scope="row">Kosten nach Zähler</th><td>${a.ohnePreis ? '–' : money0(a.kosten)}</td></tr>
            ${a.ohnePreis ? '' : ['Grundgebühr', 'Verbrauch'].map((name, i) => `<tr class="davon"><th scope="row">${name}</th><td>${money0(geteilt(a)[i])}</td></tr>`).join('')}
            <tr><th scope="row">Abschläge gezahlt</th><td>${money0(a.gezahlt)}</td></tr>
            ${a.ohnePreis ? '' : `<tr class="saldo"><th scope="row">${d < 0 ? 'Bisher zu wenig gezahlt' : d > 0 ? 'Bisher zu viel gezahlt' : 'Passt genau'}</th><td class="${d < 0 ? 'neg' : 'pos'}">${money0(Math.abs(d))}</td></tr>`}
          </tbody></table>
          ${a.ohnePreis ? '<p class="hint-warn">Für einen Teil der Zeit fehlt ein Preis, deshalb gibt es keinen Vergleich.</p>' : ''}
          <details data-vb-offen="${esc(key)}" ${offen.has(key) ? 'open' : ''}><summary>Zahlungen (${a.zahlungen.length})</summary>
            <p class="muted small">Eine Nachzahlung oder Erstattung für die Zeit davor sollte nicht zählen.</p>
            <ul class="rule-list">${a.zahlungen.map(({ t, zaehlt }) => `<li><span class="${zaehlt ? '' : 'muted'}">${esc(dateDE(t.date))} · ${money(-t.amount)}${zaehlt ? '' : '<br>zählt nicht'}</span><button class="link link-edit" type="button" data-vb="zahlt" data-id="${esc(g.zaehler[0].id)}" data-tx-id="${esc(t.id)}" data-wert="${zaehlt ? '' : 1}">${zaehlt ? 'Nicht zählen' : 'Mitzählen'}</button></li>`).join('')}</ul></details>
        </li>`;
    };
    return `<div class="tx-main vb-kopf"><h2>Reichen die Abschläge?</h2>${wahlZ && haupt.length > 1 ? '<button class="link link-edit" type="button" data-vb="alle">Alle Zähler</button>' : ''}</div>
      <ul class="tx-list">${gruppen.map(karte).join('')}${ohne.map((z) => `<li class="tx tx-main"><span>${esc(z.name)}</span><button class="link link-edit" type="button" data-vb="abschlag" data-id="${esc(z.id)}">Abschlag zuordnen</button></li>`).join('')}</ul>
      ${gruppen.some((g) => g.zaehler.some((z) => z.typ === 'gas')) ? '<p class="muted small">Mit Gas geheizt wird vor allem im Winter. Ein Guthaben im Herbst schrumpft deshalb meist noch.</p>' : ''}`;
  }

  // Wann im Jahr welcher Stand abgelesen wurde: ein Punkt je Ablesung, Lücken gestrichelt und hinterlegt
  function ablesungen(z, j, jahre) {
    if (!j || V.staende(z).length < 2) return '';
    const { einheit } = V.TYPEN[z.typ];
    const { punkte, stuecke, luecken } = V.ablesungen(z, j, Z.heute());
    const kopf = `<div class="vb-ablese-kopf">${jahrPfeil('zurueck', jahre, j)}<h3>Ablesungen ${j}</h3>${jahrPfeil('vor', jahre, j)}</div>`;
    const huelle = (innen) => `<div class="wisch-feld"><div class="vb-ablesungen" data-karte="vb-ablesungen">${kopf}${innen}</div></div>`;
    const werte = [...punkte.flatMap((p) => [p.stand, V.danach(p)]), ...stuecke.flatMap((s) => [s.w1, s.w2])];
    if (!werte.length) return huelle(`<p class="muted small">Für ${j} gibt es hier keine Ablesungen.</p>`);
    const hoch = Math.max(...werte);
    let tief = Math.min(...werte);
    if (tief < hoch * 0.4) tief = 0;
    const schritt = Z.glatt(Math.max(1, (hoch - tief) / 3));
    const unten = Math.floor(tief / schritt) * schritt;
    const oben = Math.max(unten + schritt, Math.ceil(hoch / schritt) * schritt);
    const proz = (v) => (v * 100).toFixed(2);
    const y = (w) => (w - unten) / (oben - unten);
    const linien = Array.from({ length: Math.round((oben - unten) / schritt) + 1 }, (_, i) => unten + i * schritt);
    const pfad = (lang) => stuecke.filter((s) => s.lang === lang).map((s) => `M${proz(s.x1)} ${proz(1 - y(s.w1))}L${proz(s.x2)} ${proz(1 - y(s.w2))}`).join('');
    // Abstand zur Ablesung davor, auch wenn sie im Vorjahr liegt
    const alle = V.staende(z);
    const abstand = (p) => { const davor = alle[alle.findIndex((s) => s.datum === p.datum) - 1]; return davor ? Math.round((Date.parse(p.datum) - Date.parse(davor.datum)) / 86400000) : 0; };
    const stand = (v) => `${zahlen(v, 3)} ${einheit}`;
    const text = (p) => [`${dateDE(p.datum)}: ${stand(p.stand)}`, p.neu !== undefined && `neuer Zähler ab ${stand(p.neu)}`, abstand(p) && `${tageText(abstand(p))} nach der Ablesung davor`].filter(Boolean).join(', ');
    const gewaehlterStand = punkte.find((p) => p.datum === standWahl);
    // Antippen trifft den nächsten Punkt: jedes Feld reicht bis zur Mitte zwischen zwei Ablesungen
    const feld = (p, i) => {
      const von = i ? (punkte[i - 1].x + p.x) / 2 : 0;
      const bis = i < punkte.length - 1 ? (p.x + punkte[i + 1].x) / 2 : 1;
      return `<button type="button" data-vb="ablesung" data-datum="${p.datum}" aria-pressed="${p === gewaehlterStand}" title="${esc(text(p))}" aria-label="${esc(text(p))}" data-stil="left:${proz(von)}%;width:${proz(bis - von)}%"></button>`;
    };
    const punkt = (p, w) => `<span class="v-punkt ${p === gewaehlterStand ? 'vb-an' : ''}" data-stil="left:${proz(p.x)}%;bottom:${proz(y(w))}%"></span>`;
    const groesste = [...luecken].sort((a, b) => b.tage - a.tage)[0];
    const lueckeText = !groesste ? `Keine Lücke über ${V.LANG} Tage.`
      : groesste.bis ? `${luecken.length > 1 ? `${luecken.length} Lücken, größte` : 'Lücke'}: ${tageText(groesste.tage)} (${dateDE(groesste.von)} bis ${dateDE(groesste.bis)}).`
        : `${luecken.length > 1 ? `${luecken.length} Lücken, größte: seit` : 'Seit'} dem ${dateDE(groesste.von)} nicht abgelesen (${tageText(groesste.tage)}).`;
    return huelle(`
          <div class="v-diagramm vb-ablese-bild">
            <div class="v-achse v-haupt" aria-hidden="true">${linien.map((w) => `<div class="v-linie" data-stil="bottom:${proz(y(w))}%"><span>${zahlen(w, 0)}</span></div>`).join('')}</div>
            <div class="vb-ablese-feld v-haupt">
              ${luecken.map((l) => `<span class="vb-luecke" aria-hidden="true" data-stil="left:${proz(l.x1)}%;width:${proz(l.x2 - l.x1)}%">${l.x2 - l.x1 > 0.1 ? `<span>${tageText(l.tage)}</span>` : ''}</span>`).join('')}
              <div class="v-kurve" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d="${pfad(false)}"/><path class="v-angenommen" d="${pfad(true)}"/></svg>${punkte.map((p) => punkt(p, p.stand) + (p.neu === undefined ? '' : punkt(p, p.neu))).join('')}</div>
              ${punkte.map(feld).join('')}
            </div>
            <div class="vb-ablese-monate" aria-hidden="true">${Array.from({ length: 12 }, (_, i) => `<span class="vb-name">${esc(monatKurz(imMonat(j, i)))}</span>`).join('')}</div>
          </div>
          <p class="small" aria-live="polite">${gewaehlterStand ? `<b>${esc(text(gewaehlterStand))}</b>` : punkte.length ? '<span class="muted">Tippe einen Punkt an, um Datum und Stand zu sehen.</span>' : ''}</p>
          <p class="small">${punkte.length === 1 ? '1 Ablesung' : `${punkte.length || 'Keine'} Ablesungen`}. ${esc(lueckeText)}</p>`);
  }

  // Stände und Preise des gewählten Zählers, je eine Kachel. Ein Gartenzähler hat keine Preise.
  function details(z, j, jahre) {
    const t = V.TYPEN[z.typ];
    const staende = V.staende(z).reverse();
    const kurz = 6;
    const alle = offen.has('staende') || staende.length <= kurz + 1;
    const preise = V.preise(z).reverse();
    const preisText = (p) => [
      z.typ === 'wasser' ? `Frischwasser ${fuerFeld(p.arbeit)} €/m³, Schmutzwasser ${fuerFeld(p.abwasser)} €/m³` : `${fuerFeld(p.arbeit)} ct/kWh`,
      grundText(p),
      z.typ === 'gas' && `Brennwert ${fuerFeld(p.brennwert)}, Zustandszahl ${fuerFeld(p.zustand)}`
    ].filter(Boolean).join(' · ');
    const zeile = (s, stand, neu, text) => `<li${neu ? ' class="vb-tausch"' : ''}><span>${esc(dateDE(s.datum))} · <b>${zahlen(stand, 3)} ${t.einheit}</b>${text ? `<br><span class="${neu ? 'vb-tausch-text' : 'muted'}">${text}</span>` : ''}</span><button class="link link-edit" type="button" data-vb="stand-aendern" data-id="${esc(z.id)}" data-datum="${s.datum}" ${neu ? 'data-neu="1"' : ''} aria-label="${neu ? 'Anfangsstand des neuen Zählers' : 'Stand'} vom ${esc(dateDE(s.datum))} ändern">Ändern</button></li>`;
    // Ein Zählertausch ist ein Stand mit zwei Werten, in der Liste stehen sie als zwei Einträge (neueste oben)
    const zeilen = (s) => (s.neu === undefined ? zeile(s, s.stand) : zeile(s, s.neu, true, 'Neuer Zähler, Anfangsstand') + zeile(s, s.stand, false, 'Alter Zähler, Endstand'));
    return `<section class="card vb-details"><div class="tx-main"><h2>${esc(z.name)}: Zählerstände</h2><button class="link link-edit" type="button" data-vb="zaehler" data-id="${esc(z.id)}">Zähler bearbeiten</button></div>
        ${ablesungen(z, j, jahre)}
        <ul class="rule-list">${(alle ? staende : staende.slice(0, kurz)).map(zeilen).join('')}</ul>
        ${alle ? '' : `<button class="link link-edit" type="button" data-vb="alle-staende">Alle ${staende.length + staende.filter((s) => s.neu !== undefined).length} zeigen</button>`}
        <div class="vb-knoepfe"><button class="btn" type="button" data-vb="stand" data-id="${esc(z.id)}">+ Stand erfassen</button><button class="btn" type="button" data-vb="liste" data-id="${esc(z.id)}">Mehrere Stände einfügen</button></div>
        ${z.typ !== 'garten' ? '' : `<p class="muted small">Sein Wasser zählt beim Schmutzwasser von „${esc((zaehler(z.zu) || { name: 'gelöschter Zähler' }).name)}“ nicht mit.</p>`}
      </section>
      ${z.typ === 'garten' ? '' : `<section class="card vb-details"><h2>${esc(z.name)}: Preise</h2>
        ${preise.length ? `<ul class="rule-list">${preise.map((p) => `<li><span>ab ${esc(dateDE(p.ab))}<br><span class="muted">${esc(preisText(p))}</span></span><button class="link link-edit" type="button" data-vb="preis" data-id="${esc(z.id)}" data-ab="${p.ab}" aria-label="Preis ab ${esc(dateDE(p.ab))} ändern">Ändern</button></li>`).join('')}</ul>` : '<p class="muted small">Noch kein Preis. Ohne ihn gibt es keine Kosten.</p>'}
        <button class="btn" type="button" data-vb="preis" data-id="${esc(z.id)}">+ ${preise.length ? 'Neuer Preis' : 'Preis'}</button>
      </section>`}`;
  }

  // ---------- Formulare ----------
  const form = () => document.querySelector('dialog form');
  const zahlFeld = (name, text, wert, mehr = '') => `<label>${text}<input name="${name}" inputmode="decimal" autocomplete="off" value="${esc(fuerFeld(wert))}" ${mehr}></label>`;
  // Zeitraum, für den ein Grundpreis gilt: [Auswahl, im Satz]
  const GRUND_JE = { tag: ['Tag', 'am Tag'], monat: ['Monat', 'im Monat'], jahr: ['Jahr', 'im Jahr'] };
  const grundJeFeld = (text, wert = 'monat') => `<label>${text}<select name="grundJe">${Object.entries(GRUND_JE).map(([k, [name]]) => `<option value="${k}" ${k === wert ? 'selected' : ''}>${name}</option>`).join('')}</select></label>`;
  // Tagespreise haben oft mehr als zwei Nachkommastellen
  const euroGenau = (v) => `${v.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 6 })}\u00a0€`;
  const grundText = (p) => `${p.abwasserGrund === undefined ? `Grundpreis ${euroGenau(p.grund)}` : `Grundpreis Frischwasser ${euroGenau(p.grund)}, Schmutzwasser ${euroGenau(p.abwasserGrund)}`} ${GRUND_JE[p.grundJe][1]}`;
  const datumFeld = (name, text, wert, mehr = 'required') => `<label>${text}<input name="${name}" type="date" value="${esc(wert || '')}" ${mehr}></label>`;
  const bisHeute = () => `max="${Z.heute()}" required`;
  const istStand = (feld) => /^(stand|neu)/.test(feld.name);
  const lesen = (feld) => V.zahl(feld.value, istStand(feld));
  // Meldet unlesbare Zahlen am Feld selbst. mehr() prüft danach, was sonst noch passen muss.
  function pruefen(mehr) {
    const f = form();
    const los = () => {
      f.querySelectorAll('[inputmode=decimal]').forEach((x) => x.setCustomValidity(x.value.trim() && Number.isNaN(lesen(x)) ? 'Bitte eine Zahl eingeben, z. B. 12,34.' : ''));
      if (mehr) mehr(f);
    };
    f.addEventListener('input', los);
    los();
  }

  // Rechenhilfe für Strom und Gas: Viele Rechnungen nennen Preise ohne Umsatzsteuer und in Teilen.
  // Was hier steht, wird nicht gespeichert, es füllt nur Arbeits- und Grundpreis darunter.
  const nettoHtml = (typ) => (typ !== 'strom' && typ !== 'gas' ? '' : `<details class="filter vb-netto"><summary>Aus Netto-Preisen berechnen</summary><div class="vb-innen">
        <p class="muted small">Trage die Netto-Preise von der Rechnung ein. Was dort nicht steht, bleibt leer.</p>
        <div class="vb-paar">${zahlFeld('n-arbeit', 'Verbrauchspreis in Cent je kWh')}${zahlFeld('n-steuer', `${typ === 'gas' ? 'Energiesteuer' : 'Stromsteuer'} in Cent je kWh`)}</div>
        <div class="vb-paar">${zahlFeld('n-umlage', 'Umlagen in Cent je kWh')}${zahlFeld('n-rest', 'Weiteres in Cent je kWh')}</div>
        <div class="vb-paar">${zahlFeld('n-grund', 'Grundpreis in €')}${grundJeFeld('gilt je').replace('name="grundJe"', 'name="n-je"')}</div>
        ${zahlFeld('n-ust', 'Umsatzsteuer in %', 19)}
        ${typ === 'gas' ? '<p class="muted small">Für Gas galten von Oktober 2022 bis März 2024 nur 7 %.</p>' : ''}
        <p class="vb-ergebnis" role="status"></p></div></details>`);
  // Vor pruefen() aufrufen, damit dort schon die berechneten Preise geprüft werden.
  function nettoAnbinden() {
    const f = form();
    const box = f.querySelector('.vb-netto');
    if (!box) return;
    const feld = (name) => f.elements[name];
    const vorher = { arbeit: feld('arbeit').value, grund: feld('grund').value }; // kommt zurück, wenn die Netto-Preise wieder leer sind
    const berechnet = {};
    function setzen(name, felder, stellen) {
      const werte = felder.map(feld).filter((x) => x.value.trim()).map(lesen);
      const v = werte.length ? V.brutto(werte, lesen(feld('n-ust')), stellen) : NaN;
      if (!Number.isNaN(v)) feld(name).value = fuerFeld(v);
      else if (berechnet[name] !== undefined) feld(name).value = vorher[name];
      berechnet[name] = Number.isNaN(v) ? undefined : v;
    }
    const arbeit = () => setzen('arbeit', ['n-arbeit', 'n-steuer', 'n-umlage', 'n-rest'], 4);
    const grund = () => setzen('grund', ['n-grund'], feld('grundJe').value === 'tag' ? 6 : 2);
    feld('n-je').value = feld('grundJe').value;
    // Zugeklappt sind die Felder aus, sonst könnte eine unlesbare Zahl das Speichern unsichtbar blockieren
    const auf = () => box.querySelectorAll('input, select').forEach((x) => { x.disabled = !box.open; });
    box.addEventListener('toggle', auf);
    auf();
    f.addEventListener('input', (ev) => {
      const { name } = ev.target;
      if (name === 'n-je') feld('grundJe').value = ev.target.value;
      if (name === 'grundJe') feld('n-je').value = ev.target.value;
      if (name === 'n-je' || name === 'grundJe') { if (berechnet.grund !== undefined) grund(); }
      else if (name === 'n-grund') grund();
      else if (name === 'n-ust') { arbeit(); grund(); }
      else if (name.startsWith('n-')) arbeit();
      else {
        // Von Hand geändert: Das gilt ab jetzt und bleibt stehen
        if (name in vorher) { vorher[name] = ev.target.value; berechnet[name] = undefined; }
        else return;
      }
      box.querySelector('.vb-ergebnis').innerHTML = [
        berechnet.arbeit !== undefined && `Arbeitspreis <b>${fuerFeld(berechnet.arbeit)} Cent je kWh</b>`,
        berechnet.grund !== undefined && `Grundpreis <b>${euroGenau(berechnet.grund)} ${GRUND_JE[feld('grundJe').value][1]}</b>`
      ].filter(Boolean).map((x, i) => (i ? x : `Mit Umsatzsteuer: ${x}`)).join(', ');
    });
  }

  // Preisfelder. zustand 0,9 und Brennwert 11 stehen nur als Beispiel im leeren Feld.
  const preisFelder = (typ, p = {}) => `${nettoHtml(typ)}
      ${typ === 'wasser' ? zahlFeld('arbeit', 'Frischwasser in € je m³', p.arbeit, 'data-preis') + zahlFeld('abwasser', 'Schmutzwasser in € je m³ (0, wenn getrennt abgerechnet)', p.abwasser, 'data-preis') : zahlFeld('arbeit', 'Arbeitspreis in Cent je kWh', p.arbeit, 'data-preis')}
      ${typ === 'wasser' ? `${grundJeFeld('Grundpreise gelten je', p.grundJe)}
      <div class="vb-paar">${zahlFeld('grund', 'Grundpreis Frischwasser in €', p.grund, 'data-preis')}${zahlFeld('abwasserGrund', 'Grundpreis Schmutzwasser in €', p.ab ? p.abwasserGrund ?? 0 : undefined, 'data-preis')}</div>` : `<div class="vb-paar">${zahlFeld('grund', 'Grundpreis in €', p.grund, 'data-preis')}${grundJeFeld('gilt je', p.grundJe)}</div>`}
      ${typ === 'gas' ? `<div class="vb-paar">${zahlFeld('brennwert', 'Brennwert', p.brennwert, 'data-preis placeholder="z. B. 11,2"')}${zahlFeld('zustand', 'Zustandszahl', p.zustand, 'data-preis placeholder="z. B. 0,95"')}</div>` : ''}
      <p class="muted small">${typ === 'wasser' ? 'Preise mit Steuern, wie auf der Rechnung.' : 'Preise mit Umsatzsteuer (brutto).'}${typ === 'gas' ? ' Brennwert und Zustandszahl stehen auch auf der Rechnung.' : ''}${typ === 'wasser' ? ' Feste Gebühren, z. B. für Niederschlagswasser, kannst du zu einem Grundpreis rechnen. Gibt es nur einen Grundpreis, trage beim anderen 0 ein.' : ''}</p>`;
  // null, wenn die Felder leer sind
  function preisWerte(fd, typ, ab) {
    const w = (k) => V.zahl(fd.get(k) || '');
    if (Number.isNaN(w('arbeit'))) return null;
    return { ab, arbeit: w('arbeit'), grund: w('grund'), grundJe: fd.get('grundJe'), ...(typ === 'wasser' ? { abwasser: w('abwasser'), abwasserGrund: w('abwasserGrund') } : {}), ...(typ === 'gas' ? { brennwert: w('brennwert'), zustand: w('zustand') } : {}) };
  }
  // Typische Verwechslungen, z. B. Euro statt Cent. Speichern geht trotzdem nur bei Brennwert und Zustandszahl nicht.
  function preisPruefen(f) {
    const grenze = (name, min, max, text) => {
      const x = f.elements[name];
      if (!x || !x.value.trim() || x.validationMessage) return;
      const v = lesen(x);
      if (v < min || v > max) x.setCustomValidity(text);
    };
    grenze('brennwert', 7, 14, 'Der Brennwert liegt etwa zwischen 8 und 13 kWh/m³.');
    grenze('zustand', 0.7, 1.1, 'Die Zustandszahl liegt knapp unter 1, z. B. 0,95.');
    if (f.elements.brennwert || !f.elements.abwasser) grenze('arbeit', 1, 500, 'Bitte in Cent eingeben, z. B. 32,5 für 0,325 €.');
  }

  const wasserWahl = (z) => {
    const liste = alleZaehler().filter((x) => x.typ === 'wasser');
    return `<label>Gehört zum Wasserzähler<select name="zu" required>${liste.map((x) => `<option value="${esc(x.id)}" ${x.id === z.zu ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>`;
  };
  const nameFeld = (wert) => `<label>Name<input name="name" value="${esc(wert)}" maxlength="40" required pattern=".*\\S.*" title="Bitte ausfüllen" autocomplete="off"></label>`;

  async function neuerZaehler(typ) {
    const t = V.TYPEN[typ];
    const n = S.zaehler().filter((z) => z.typ === typ).length;
    const antwort = dialog(`Zähler anlegen: ${t.name}`, `${nameFeld(n ? `${t.name} ${n + 1}` : t.name)}${typ === 'garten' ? wasserWahl({}) : ''}
      <div class="vb-paar">${datumFeld('datum', 'Erster Stand am', Z.heute(), bisHeute())}${zahlFeld('stand', `Zählerstand in ${t.einheit}`, null, 'required')}</div>
      <p class="muted small">Am besten der Stand aus der letzten Abrechnung, dann hast du gleich einen Vergleich. Hast du eine ganze Liste, z. B. in Excel? Trage hier nur den ältesten Stand ein, den Rest fügst du danach mit „Mehrere Stände einfügen“ ein.</p>
      ${typ === 'garten' ? '' : `<h2>Preis (geht auch später)</h2>${preisFelder(typ)}<p class="muted small">Gilt ab dem ersten Stand. Spätere Preise ergänzt du beim Zähler.</p>`}`, 'Speichern');
    nettoAnbinden();
    pruefen((f) => {
      const felder = [...f.querySelectorAll('[data-preis]')];
      const einer = felder.some((x) => x.value.trim());
      felder.forEach((x) => { x.required = einer; });
      preisPruefen(f);
    });
    const fd = await antwort;
    if (!fd) return;
    const preis = typ === 'garten' ? null : preisWerte(fd, typ, fd.get('datum'));
    const neu = { typ, name: fd.get('name').trim(), staende: [{ datum: fd.get('datum'), stand: V.zahl(fd.get('stand'), true) }], preise: preis ? [preis] : [], ...(typ === 'garten' ? { zu: fd.get('zu') } : {}) };
    tun(null, async () => { gewaehlt = (await S.zaehlerAnlegen(neu)).id; offen.delete('neu'); toast('Zähler angelegt.'); });
  }

  async function zaehlerBearbeiten(z) {
    const fd = await dialog('Zähler bearbeiten', `${nameFeld(z.name)}${z.typ === 'garten' ? wasserWahl(z) : ''}`, 'Speichern', [['loeschen', 'Zähler löschen', 'btn-danger']]);
    if (!fd) return;
    if (fd !== 'loeschen') {
      tun(null, async () => { await S.zaehlerAendern(z.id, { name: fd.get('name').trim(), ...(z.typ === 'garten' ? { zu: fd.get('zu') } : {}) }); toast('Gespeichert.'); });
      return;
    }
    if (await dialog('Zähler löschen?', `<p><b>${esc(z.name)}</b> mit ${(z.staende || []).length} Zählerständen und allen Preisen.</p><p class="muted small">Das lässt sich nicht rückgängig machen und gilt für euch beide. Umsätze bleiben. Bei einem Zählertausch musst du nicht löschen, tippe dafür den letzten Stand an.</p>`, 'Löschen')) tun(null, async () => { await S.zaehlerLoeschen(z.id); toast('Zähler gelöscht.'); });
  }

  // Haken und Felder für einen Zählertausch, zu listePruefen() in verbrauch.js. el: umschließendes Element,
  // r: Zeile mit r.tausch, paar: Stand davor und danach, zwischen denen getauscht wurde
  const teil = (el, name) => el.querySelector(`[data-teil="${name}"]`);
  const feldVon = (el, name) => el.querySelector(`[data-feld="${name}"]`);
  const tauschHtml = `<label class="vb-haken" data-teil="tausch" hidden><input type="checkbox" data-tun="tausch"><span>Zähler wurde getauscht</span></label>
        <div data-teil="tauschfelder" hidden>
          <label>Getauscht am<input type="date" data-feld="t-datum"></label>
          <div class="vb-paar"><label>Endstand alter Zähler<input inputmode="decimal" autocomplete="off" data-feld="t-ende"></label><label>Anfang neuer Zähler<input inputmode="decimal" autocomplete="off" data-feld="t-neu"></label></div>
          <p class="muted small">Vorgegeben sind der letzte Stand davor und 0. Das ist eine Annahme: Was der alte Zähler danach noch gezählt hat, fehlt dann. Genauer wird es mit den Werten vom Tauschbeleg.</p>
        </div>`;
  // Zwei Stände vom selben Tag: Ende des alten und Anfang des neuen Zählers, ein Haken genügt
  const amTagHtml = '<label class="vb-haken" data-teil="amtag" hidden><input type="checkbox" data-tun="amtag"><span></span></label>';
  function amTagZeigen(el, e) {
    teil(el, 'amtag').hidden = !e.amTag;
    if (e.amTag) teil(el, 'amtag').querySelector('span').textContent = `Zähler getauscht: Der alte endet bei ${zahlen(e.amTag[0], 3)}, der neue beginnt bei ${zahlen(e.amTag[1], 3)}`;
  }
  function tauschSetzen(el, r, paar, an) {
    if (!an) { delete r.tausch; return; }
    const [a] = paar;
    r.tausch = { datum: a.neu === undefined ? a.datum : V.plus(a.datum, 1), ende: V.danach(a), neu: 0 };
    feldVon(el, 't-datum').value = r.tausch.datum;
    feldVon(el, 't-ende').value = fuerFeld(r.tausch.ende);
    feldVon(el, 't-neu').value = feldVon(el, 't-neu').dataset.wert = '0';
  }
  function tauschLesen(feld, r) {
    r.tausch[{ 't-datum': 'datum', 't-ende': 'ende', 't-neu': 'neu' }[feld.dataset.feld]] = feld.type === 'date' ? feld.value : V.zahl(feld.value, true);
    feld.dataset.wert = feld.value;
  }
  function tauschZeigen(el, r, paar) {
    const auf = !!paar && !!r.tausch;
    teil(el, 'tausch').hidden = !paar;
    teil(el, 'tauschfelder').hidden = !auf;
    // Verborgene Felder sind aus, sonst könnten sie das Speichern unsichtbar blockieren
    for (const name of ['t-datum', 't-ende', 't-neu']) feldVon(el, name).disabled = !auf;
    if (!auf) return;
    // Am Tag der Ablesung getauscht: dann ist der abgelesene Stand der Anfang des neuen
    const amEnde = r.tausch.datum === paar[1].datum;
    feldVon(el, 't-neu').disabled = amEnde;
    feldVon(el, 't-neu').value = amEnde ? fuerFeld(paar[1].stand) : feldVon(el, 't-neu').dataset.wert;
  }

  // Was der Stand vom Tag datum bedeutet, sofort beim Tippen. staende: alle, wie sie danach gespeichert wären,
  // vor: letzte Ablesung davor
  function folge(z, staende, datum, vor) {
    if (!vor) return '';
    const mit = { ...z, staende };
    const andere = S.zaehler().map((x) => (x.id === z.id ? mit : x));
    const reihe = V.tage(mit, andere);
    const s = V.summe(reihe, V.plus(vor.datum, 1), datum);
    // Zum Vergleich der Schnitt aller Tage davor
    const alt = V.summe(reihe, '', vor.datum);
    const viel = alt && alt.tage > 25 && s.menge / s.tage > 4 * (alt.menge / alt.tage) && s.menge > 5;
    return `<b>${menge(z, s)}</b> in ${s.tage} ${s.tage === 1 ? 'Tag' : 'Tagen'}${s.kosten === null || s.ohnePreis ? '' : z.typ === 'garten' ? `, spart ${money(-s.kosten)}` : `, ${money(s.kosten)} mit Grundpreis`}${viel ? '<br><span class="neg">Viel mehr als sonst. Stimmt der Stand?</span>' : ''}`;
  }

  // nur: ein einzelner Zähler, sonst alle Zähler in einem Rutsch, leere Felder bleiben aus. Geprüft wird jeder Zähler für sich wie eine Liste mit einer Zeile.
  async function standErfassen(nur) {
    const alle = nur ? [nur] : alleZaehler();
    const antwort = dialog(nur ? `${nur.name}: Zählerstand erfassen` : 'Zählerstand erfassen', `${datumFeld('datum', 'Abgelesen am', Z.heute(), bisHeute())}
      ${alle.map((z, i) => `<div data-i="${i}">${zahlFeld(`stand${i}`, `${nur ? 'Stand' : esc(z.name)} in ${V.TYPEN[z.typ].einheit}`, null)}<p class="small muted vb-folge" role="status"></p>
        ${amTagHtml}
        <label class="vb-haken" data-teil="ersetzen" hidden><input type="checkbox" data-tun="ersetzen"><span>Durch diesen Stand ersetzen</span></label>
        ${tauschHtml}</div>`).join('')}
      ${alle.length > 1 ? '<p class="muted small">Was du nicht abgelesen hast, bleibt leer.</p>' : ''}`, 'Speichern');
    const f = form();
    const zeilen = alle.map(() => ({ roh: '' }));
    let neu = []; // was gespeichert wird: [{ z, r }]
    // Läuft vor pruefen(), damit dort schon der neue Stand gilt
    f.addEventListener('input', (ev) => {
      const el = ev.target.closest('[data-i]');
      if (!el) return;
      const r = zeilen[el.dataset.i];
      if (ev.target.dataset.tun === 'ersetzen') r.ersetzen = ev.target.checked;
      else if (ev.target.dataset.tun === 'amtag') r.amTag = ev.target.checked;
      else if (ev.target.dataset.tun === 'tausch') tauschSetzen(el, r, r.paar, ev.target.checked);
      else if (ev.target.dataset.feld) tauschLesen(ev.target, r);
    }, true);
    pruefen(() => {
      const datum = f.elements.datum.value;
      let falsch = false;
      neu = [];
      alle.forEach((z, i) => {
        const el = f.querySelector(`[data-i="${i}"]`);
        const feld = f.elements[`stand${i}`];
        const zeile = el.querySelector('.vb-folge');
        const r = Object.assign(zeilen[i], { datum, stand: lesen(feld) });
        const vor = V.staende(z).filter((s) => s.datum < datum).pop();
        const teile = vor ? [`Letzter Stand: ${zahlen(V.danach(vor), 3)} am ${dateDE(vor.datum)}`] : [];
        const p = feld.value.trim() && datum && datum <= Z.heute() && !feld.validationMessage ? V.listePruefen(z, [r], Z.heute(), standText) : null;
        const e = p ? p.zeilen[0] : {};
        if (feld.value.trim() && !p) falsch = true; // unlesbar oder das Datum passt nicht, die Meldung kommt beim Speichern
        r.paar = e.paar;
        teil(el, 'ersetzen').hidden = !e.alt;
        amTagZeigen(el, e);
        tauschZeigen(el, r, e.paar);
        if (feld.validationMessage) teile.push(`<span class="neg">${esc(feld.validationMessage)}</span>`);
        else if (e.da) teile.push('Für diesen Tag schon gespeichert.');
        // Kein Fehler: Ohne Haken bleibt dieser Zähler, wie er ist, und die anderen lassen sich speichern
        else if (e.alt && !r.ersetzen) teile.push(`${esc(e.fehler)} Das bleibt so, wenn du keinen Haken setzt.`);
        else if (e.fehler) {
          falsch = true;
          feld.setCustomValidity(e.fehler);
          teile.push(`<span class="neg">${esc(e.fehler)}${e.paar && !r.tausch ? ' Wurde der Zähler getauscht? Dann setze hier den Haken.' : ''}</span>`);
        } else if (p) {
          neu.push({ z, r });
          if (e.anfang) teile.push('Anfangsstand des neuen Zählers.');
          teile.push(folge(z, p.staende, datum, vor));
        }
        zeile.innerHTML = teile.filter(Boolean).join('<br>');
      });
      f.querySelector('[value=ok]').disabled = !neu.length && !falsch;
    });
    // Der Grund steht schon in Rot am Zähler. Die Meldung des Browsers würde ihn und den Haken verdecken.
    let gezeigt = false;
    f.addEventListener('invalid', (ev) => {
      const el = ev.target.closest('[data-i]');
      if (!el) return;
      ev.preventDefault();
      if (gezeigt) return;
      gezeigt = true;
      setTimeout(() => { gezeigt = false; });
      const haken = teil(el, 'tausch');
      (haken.hidden ? ev.target : haken.querySelector('input')).focus({ preventScroll: true });
      el.querySelector('.vb-folge').scrollIntoView({ block: 'center' });
    }, true);
    const erstes = f.elements[`stand${Math.max(0, alle.findIndex((z) => z.id === gewaehlt))}`];
    if (erstes) erstes.focus();
    if (!await antwort) return;
    tun(null, async () => {
      try {
        // Noch einmal gegen den jetzigen Stand rechnen, er kann sich inzwischen geändert haben
        for (const { z, r } of neu) {
          await S.zaehlerAendern(z.id, (jetzt) => {
            const p = V.listePruefen(jetzt, [r], Z.heute(), standText);
            if (p.fehler) throw new Error(`${z.name}: Die Zählerstände haben sich inzwischen geändert. Bitte trage den Stand noch einmal ein.`);
            return { staende: p.staende };
          });
        }
      } catch (e) { h.render(); throw e; } // ein Teil kann schon gespeichert sein
      jahr = '';
      toast(neu.length === 1 ? 'Zählerstand gespeichert.' : `${neu.length} Zählerstände gespeichert.`);
    });
  }

  // amNeuen: gleich ins Feld für den Anfangsstand des neuen Zählers
  async function standAendern(z, datum, amNeuen) {
    const alt = z.staende.find((s) => s.datum === datum);
    if (!alt) return;
    const antwort = dialog(`${z.name}: Zählerstand ändern`, `<div class="vb-paar">${datumFeld('datum', 'Abgelesen am', alt.datum, bisHeute())}${zahlFeld('stand', `Stand in ${V.TYPEN[z.typ].einheit}`, alt.stand, 'required')}</div>
      <p class="small muted vb-folge" id="vb-folge-0" role="status"></p>
      ${zahlFeld('neu', 'Zähler an diesem Tag getauscht? Anfangsstand des neuen (sonst leer lassen)', alt.neu)}`, 'Speichern', [z.staende.length > 1 && ['loeschen', 'Zählerstand löschen', 'btn-danger']]);
    const werte = (hol) => { const neu = V.zahl(hol('neu'), true); return { datum: hol('datum'), stand: V.zahl(hol('stand'), true), ...(Number.isNaN(neu) ? {} : { neu }) }; };
    pruefen((f) => {
      const neu = werte((k) => f.elements[k].value);
      const { stand } = f.elements;
      const zeile = document.getElementById('vb-folge-0');
      zeile.textContent = '';
      if (!neu.datum || Number.isNaN(neu.stand) || f.elements.neu.validationMessage) return;
      const fehler = V.fehler(z, neu, datum);
      stand.setCustomValidity(fehler);
      const andere = V.staende(z).filter((s) => s.datum !== datum);
      zeile.innerHTML = fehler ? `<span class="neg">${esc(fehler)}</span>` : folge(z, [...andere, neu], neu.datum, andere.filter((s) => s.datum < neu.datum).pop());
    });
    if (amNeuen) form().elements.neu.focus();
    const fd = await antwort;
    if (!fd) return;
    const ohne = (jetzt) => jetzt.staende.filter((s) => s.datum !== datum);
    if (fd === 'loeschen') {
      if (await dialog('Zählerstand löschen?', `<p>${esc(z.name)}: ${zahlen(alt.stand, 3)} am ${esc(dateDE(datum))}</p>${alt.neu === undefined ? '' : `<p>Damit verschwinden beide Einträge vom Zählertausch, auch der Anfangsstand ${zahlen(alt.neu, 3)} des neuen Zählers.</p>`}`, 'Löschen')) tun(null, async () => { await S.zaehlerAendern(z.id, (jetzt) => ({ staende: ohne(jetzt) })); toast('Zählerstand gelöscht.'); });
      return;
    }
    tun(null, async () => { await S.zaehlerAendern(z.id, (jetzt) => ({ staende: [...ohne(jetzt), werte((k) => fd.get(k))] })); toast('Gespeichert.'); });
  }

  // Viele Stände auf einmal, z. B. aus Excel: erst Text einfügen, dann in der Vorschau prüfen
  async function listeEinfuegen(z) {
    let text = '';
    for (;;) {
      const antwort = dialog(`${z.name}: Mehrere Stände einfügen`, `<label>Je Zeile Datum und Zählerstand in ${V.TYPEN[z.typ].einheit}<textarea name="liste" rows="9" required spellcheck="false" autocomplete="off" placeholder="31.01.2024  1234,5&#10;29.02.2024  1301,2">${esc(text)}</textarea></label>
        <p class="muted small">Aus Excel: die Spalten mit Datum und Stand markieren, kopieren und hier einfügen. Stehen rechts davon weitere Spalten, stört das nicht. Zählertausch: beide Stände mit demselben Datum eingeben. Gespeichert wird erst nach der Vorschau.</p>`, 'Vorschau');
      const feld = form().elements.liste;
      const leer = () => feld.setCustomValidity(V.listeLesen(feld.value).length ? '' : 'Hier steht noch kein Datum mit Zählerstand.');
      feld.addEventListener('input', leer);
      leer();
      feld.focus();
      const fd = await antwort;
      if (!fd) return;
      text = fd.get('liste');
      const zeilen = V.listeLesen(text);
      const weiter = await listeVorschau(z, zeilen);
      if (!weiter) return;
      if (weiter === 'zurueck') continue;
      tun(null, async () => {
        let neu = 0;
        // Noch einmal gegen den jetzigen Stand rechnen, er kann sich inzwischen geändert haben
        await S.zaehlerAendern(z.id, (jetzt) => {
          const p = V.listePruefen(jetzt, zeilen, Z.heute(), standText);
          if (p.fehler) throw new Error('Die Zählerstände haben sich inzwischen geändert. Bitte füge die Liste noch einmal ein.');
          neu = p.neu;
          return { staende: p.staende };
        });
        jahr = '';
        toast(neu === 1 ? '1 Zählerstand gespeichert.' : `${neu} Zählerstände gespeichert.`);
      });
      return;
    }
  }
  const standText = (s, nurDatum) => (nurDatum ? dateDE(s.datum) : zahlen(s.stand, 3));

  // Zeilen, die passen, stehen als Text da, die übrigen gleich mit Feldern. Ändert zeilen direkt.
  function listeVorschau(z, zeilen) {
    const einheit = V.TYPEN[z.typ].einheit;
    const antwort = dialog(`${z.name}: Vorschau`, `<div class="vb-pruefen"><p role="status"></p><button class="link link-edit" type="button" data-naechste>Nächste zeigen</button></div>
      <ul class="import-list vb-liste">${zeilen.map((r, i) => `<li data-i="${i}">
        <div class="vb-kurz"><span></span><button class="link link-edit" type="button" data-tun="auf" aria-label="Zeile ${i + 1} ändern">Ändern</button></div>
        <div class="vb-paar" hidden><label>Datum<input type="date" data-feld="datum" value="${r.datum}"></label><label>Stand<input inputmode="decimal" autocomplete="off" data-feld="stand" value="${esc(Number.isNaN(r.stand) ? '' : fuerFeld(r.stand))}"></label></div>
        <p class="small vb-meldung" role="status"></p>
        ${amTagHtml}
        <button class="btn" type="button" data-tun="vorschlag" hidden></button>
        <label class="vb-haken" data-teil="ersetzen" hidden><input type="checkbox" data-tun="ersetzen"><span>Durch den Stand aus der Liste ersetzen</span></label>
        ${tauschHtml}
        <button class="link link-edit" type="button" data-tun="weg" hidden></button>
      </li>`).join('')}</ul>`, 'Speichern', [['zurueck', 'Zurück zur Liste']]);
    const f = form();
    const li = [...f.querySelectorAll('.vb-liste > li')];
    const knopf = (el, name) => el.querySelector(`[data-tun="${name}"]`);

    function zeigen() {
      const p = V.listePruefen(z, zeilen, Z.heute(), standText);
      zeilen.forEach((r, i) => {
        const [el, e] = [li[i], p.zeilen[i]];
        if ((e.fehler || e.hinweis) && !r.weg) r.offen = true; // bleibt offen, damit beim Tippen nichts verschwindet
        const auf = r.offen && !r.weg;
        el.classList.toggle('vb-weg', !!r.weg);
        el.classList.toggle('vb-falsch', !!e.fehler);
        el.toggleAttribute('data-offen', !!(e.fehler || e.hinweis));
        el.querySelector('.vb-kurz').hidden = auf;
        el.querySelector('.vb-kurz span').innerHTML = `${esc(r.datum ? dateDE(r.datum) : r.roh)}${Number.isNaN(r.stand) ? '' : ` · <b>${zahlen(r.stand, 3)}</b>`}`;
        knopf(el, 'auf').hidden = !!r.weg;
        el.querySelector('.vb-paar').hidden = !auf;
        const verbrauch = e.menge === undefined ? '' : `${zahlen(e.menge, 3)} ${einheit} in ${e.tage} ${e.tage === 1 ? 'Tag' : 'Tagen'}`;
        const meldung = el.querySelector('.vb-meldung');
        meldung.className = `small vb-meldung ${e.fehler || e.hinweis ? 'neg' : 'muted'}`;
        meldung.textContent = r.weg ? 'Wird nicht übernommen.' : (e.fehler && e.amTag ? `${e.fehler} Wurde der Zähler getauscht? Dann setze hier den Haken.` : e.fehler) || e.da || (e.anfang && 'Anfangsstand des neuen Zählers') || [verbrauch, e.hinweis].filter(Boolean).join('. ') || 'Erster Stand';
        const vorschlag = knopf(el, 'vorschlag');
        vorschlag.hidden = !e.vorschlag;
        vorschlag.dataset.datum = e.vorschlag || '';
        vorschlag.textContent = e.vorschlag ? `${dateDE(e.vorschlag)} übernehmen` : '';
        teil(el, 'ersetzen').hidden = !e.alt;
        amTagZeigen(el, e);
        tauschZeigen(el, r, e.paar);
        const weg = knopf(el, 'weg');
        weg.hidden = !auf && !r.weg;
        weg.textContent = r.weg ? 'Doch übernehmen' : 'Zeile weglassen';
        r.paar = e.paar;
      });
      const pruefen = li.filter((el) => el.hasAttribute('data-offen')).length;
      const da = p.zeilen.filter((e) => e.da).length;
      f.querySelector('.vb-pruefen p').innerHTML = `<b>${p.neu} ${p.neu === 1 ? 'neuer Stand' : 'neue Stände'}</b>${da ? `, ${da} schon vorhanden` : ''}${pruefen ? `<br><span class="neg">${pruefen === 1 ? '1 Zeile' : `${pruefen} Zeilen`} bitte prüfen</span>` : ''}`;
      f.querySelector('[data-naechste]').hidden = !pruefen;
      f.querySelector('[value=ok]').disabled = !!p.fehler || !p.neu;
    }

    f.addEventListener('input', (ev) => {
      const el = ev.target.closest('li');
      const name = ev.target.dataset.feld;
      if (!el || !name) return;
      const r = zeilen[el.dataset.i];
      const wert = ev.target.type === 'date' ? ev.target.value : V.zahl(ev.target.value, true);
      if (name === 'datum') { r.datum = wert; r.roh = ''; }
      else if (name === 'stand') r.stand = wert;
      else tauschLesen(ev.target, r);
      zeigen();
    });
    let zuletzt = -1;
    f.addEventListener('click', (ev) => {
      if (ev.target.closest('[data-naechste]')) {
        const offene = li.filter((el) => el.hasAttribute('data-offen'));
        const ziel = offene.find((el) => Number(el.dataset.i) > zuletzt) || offene[0];
        zuletzt = Number(ziel.dataset.i);
        ziel.parentElement.scrollTop = ziel.offsetTop - ziel.parentElement.offsetTop;
        feldVon(ziel, 'datum').focus({ preventScroll: true });
        return;
      }
      const b = ev.target.closest('[data-tun]');
      if (!b) return;
      const el = b.closest('li');
      const r = zeilen[el.dataset.i];
      switch (b.dataset.tun) {
        case 'auf': r.offen = true; break;
        case 'weg': r.weg = !r.weg; break;
        case 'ersetzen': r.ersetzen = b.checked; break;
        case 'vorschlag': r.datum = b.dataset.datum; feldVon(el, 'datum').value = r.datum; break;
        case 'amtag': r.amTag = b.checked; break;
        case 'tausch': tauschSetzen(el, r, r.paar, b.checked); break;
      }
      zeigen();
      if (b.dataset.tun === 'auf') feldVon(el, 'datum').focus({ preventScroll: true });
    });
    zeigen();
    return antwort;
  }

  // ab: Beginn des Preises, der geändert wird, sonst ein neuer
  async function preisBearbeiten(z, ab) {
    const alt = ab && z.preise.find((p) => p.ab === ab);
    const letzter = V.preise(z).pop();
    const erster = V.staende(z)[0];
    // Beim neuen Preis steht der bisherige schon da, meist ändert sich nur ein Teil.
    const antwort = dialog(`${z.name}: ${alt ? 'Preis ändern' : 'Neuer Preis'}`, `${datumFeld('ab', 'Gilt ab', alt ? alt.ab : letzter ? '' : erster.datum)}${preisFelder(z.typ, alt || letzter)}`, 'Speichern', [alt && ['loeschen', 'Preis löschen', 'btn-danger']]);
    nettoAnbinden();
    pruefen((f) => {
      f.querySelectorAll('[data-preis]').forEach((x) => { x.required = true; });
      preisPruefen(f);
      f.elements.ab.setCustomValidity(z.preise.some((p) => p.ab === f.elements.ab.value && p !== alt) ? 'Ab diesem Tag gibt es schon einen Preis.' : '');
    });
    const fd = await antwort;
    if (!fd) return;
    const ohne = (jetzt) => jetzt.preise.filter((p) => p.ab !== ab);
    if (fd === 'loeschen') {
      if (await dialog('Preis löschen?', `<p>${esc(z.name)}: Preis ab ${esc(dateDE(ab))}</p><p class="muted small">Für diese Zeit gilt dann der Preis davor. Gibt es keinen, fehlen die Kosten.</p>`, 'Löschen')) tun(null, async () => { await S.zaehlerAendern(z.id, (jetzt) => ({ preise: ohne(jetzt) })); toast('Preis gelöscht.'); });
      return;
    }
    tun(null, async () => { await S.zaehlerAendern(z.id, (jetzt) => ({ preise: [...ohne(jetzt), preisWerte(fd, z.typ, fd.get('ab'))] })); toast('Preis gespeichert.'); });
  }

  // Welche Regeln den Abschlag erkennen. Zuerst die gewählten, dann die mit Rhythmus.
  async function abschlagZuordnen(z) {
    const an = new Set(z.regelIds || []);
    const rang = (r) => (an.has(r.id) ? 0 : r.turnus ? 1 : 2);
    const regeln = S.rules().filter((r) => r.category !== window.Kategorien.UMBUCHUNG && !window.Kategorien.istEinnahme(r.category))
      .sort((a, b) => rang(a) - rang(b) || a.merchant.localeCompare(b.merchant, 'de'));
    if (!regeln.length) { toast('Lege zuerst unter „Prüfen“ eine Regel für den Abschlag an.'); return; }
    const fd = await dialog(`${z.name}: Abschlag zuordnen`, `<p class="muted small">Welche Regel erkennt die Abbuchung? Gilt eine Abbuchung für mehrere Zähler, wähle sie bei jedem. Sie werden dann zusammen verglichen.</p>
      <div class="import-list vb-regeln">${regeln.map((r) => `<label><input type="checkbox" name="regel" value="${esc(r.id)}" ${an.has(r.id) ? 'checked' : ''}><span>${esc(r.merchant)}<span class="muted small"> · ${esc([r.pattern, r.pattern2, r.amount && money(r.amount), r.bis && 'Archiv'].filter(Boolean).join(' · '))}</span></span></label>`).join('')}</div>
      ${datumFeld('abrechnung', 'Letzte Abrechnung ging bis (sonst zählt es ab Januar)', z.abrechnung, `max="${Z.heute()}"`)}`, 'Speichern');
    if (fd) tun(null, async () => { await S.zaehlerAendern(z.id, { regelIds: fd.getAll('regel'), abrechnung: fd.get('abrechnung') || null }); toast('Gespeichert.'); });
  }

  // ---------- Klicks ----------
  function neuZeigen(selektor) {
    const y = window.scrollY;
    h.render();
    const el = document.querySelector(selektor);
    if (el) el.focus({ preventScroll: true });
    h.stehenBleiben(y);
  }
  function klick(el) {
    const d = el.dataset;
    const z = d.id && zaehler(d.id);
    switch (d.vb) {
      case 'neu': neuerZaehler(d.typ); break;
      case 'stand': standErfassen(z); break;
      case 'waehlen': gewaehlt = gewaehlt === d.id ? '' : d.id; offen.delete('staende'); neuZeigen(`[data-vb="waehlen"][data-id="${CSS.escape(d.id)}"]`); break;
      case 'alle': gewaehlt = ''; offen.delete('staende'); neuZeigen(el.matches('.vb-alle') ? '.vb-alle' : '[data-vb="waehlen"]'); break;
      case 'einheit': inEuro = !!d.euro; neuZeigen(`[data-vb="einheit"][data-euro="${d.euro}"]`); break;
      case 'monat': { const m = d.monat; monatWahl = monatWahl === m ? '' : m; neuZeigen(`.vb-diagramm [data-monat="${m}"]`); break; }
      case 'ablesung': standWahl = standWahl === d.datum ? '' : d.datum; neuZeigen(`[data-vb="ablesung"][data-datum="${d.datum}"]`); break;
      case 'alle-staende': offen.add('staende'); neuZeigen('.vb-details [data-vb="stand-aendern"]'); break;
      case 'liste': if (z) listeEinfuegen(z); break;
      case 'stand-aendern': if (z) standAendern(z, d.datum, !!d.neu); break;
      case 'preis': if (z) preisBearbeiten(z, d.ab); break;
      case 'zaehler': if (z) zaehlerBearbeiten(z); break;
      case 'abschlag': if (z) abschlagZuordnen(z); break;
      case 'zahlt': if (z) tun(el, () => S.zaehlerAendern(z.id, (jetzt) => ({ zahlt: { ...jetzt.zahlt, [d.txId]: !!d.wert } }))); break;
    }
  }
  function umschalten(el) { if (el.open) offen.add(el.dataset.vbOffen); else offen.delete(el.dataset.vbOffen); }

  return { html, klick, umschalten, jahrZeigen: (j) => { jahr = j; } };
};
