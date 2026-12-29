// Liest den Transaktionsexport von Scalable Capital (CSV mit Semikolon, Zahlen wie „1.526,72“).
// Eine Zeile kann zweierlei ergeben: einen Umsatz auf dem Konto und eine Buchung im Depot (siehe depot.js).
// Kopfzeile von Robert, Werte aus öffentlichen Beispielen (forum.portfolio-performance.info/t/30113 und /t/39184,
// github.com/dickwolff/Export-To-Ghostfolio/issues/272):
// - Kauf, Sparplan, Verkauf: amount ist Stück mal Kurs, Gebühr und Steuer kommen dazu.
// - Reine Geldbuchungen: amount ist, was auf dem Konto ankommt. Bei Ausschüttungen ist die Steuer schon abgezogen:
//   29,27 mit 6,63 Steuer sind 18,46 % von 35,90, also der Satz für Aktienfonds.
// - Eine Steuer mit Minus ist eine Erstattung.
window.Scalable = (function () {
  const KENNUNG = 'Scalable Capital';
  const T = window.TradeRepublic;
  const { cent, zahlDE } = T;
  const SPALTEN = ['date', 'time', 'status', 'reference', 'description', 'assetType', 'type', 'isin', 'shares', 'price', 'amount', 'fee', 'tax', 'currency'];
  const INVEST = 'Investing / Crypto', EINNAHME = 'Einnahmen (flexibel)', UMBUCHUNG = 'Umbuchung';

  const istKopf = (f) => ['assetType', 'reference', 'isin', 'shares'].every((s) => f.includes(s));
  // Aus einer Excel-Datei kommen die Zeilen mit Komma, siehe xlsx.js.
  function trenner(text) {
    const zeile = text.replace(/^\ufeff/, '').trimStart().split('\n', 1)[0];
    return [';', ','].find((t) => istKopf(window.BankCsv.zeilen(zeile, t)[0]));
  }
  const istScalable = (text) => !!trenner(text);

  // Leer ist 0, Unlesbares NaN. mitKomma: Punkte trennen Tausender. In einer Excel-Datei stehen Zahlen mit Punkt.
  function zahl(s, mitKomma) {
    if (!s) return 0;
    if (mitKomma || s.includes(',')) return /^[+-]?(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : NaN;
    return /^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
  }

  // Excel schreibt beim Speichern „29.12.2026“.
  function datum(s) {
    const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(s);
    return T.datum(m ? `${m[3]}-${m[2]}-${m[1]}` : s);
  }

  // type -> [Art für die App, Text am Umsatz, Kategorie]
  const ARTEN = {
    buy: ['kauf', 'Kauf', INVEST],
    'savings plan': ['kauf', 'Sparplan', INVEST],
    sell: ['verkauf', 'Verkauf', INVEST],
    distribution: ['ertrag', 'Dividende', EINNAHME],
    dividend: ['ertrag', 'Dividende', EINNAHME],
    interest: ['ertrag', 'Zinsen', EINNAHME],
    deposit: ['geld', 'Einzahlung', UMBUCHUNG],
    withdrawal: ['geld', 'Auszahlung', UMBUCHUNG],
    taxes: ['steuer', 'Steuer', INVEST],
    tax: ['steuer', 'Steuer', INVEST],
    fee: ['gebuehr', 'Gebühr', null],
    fees: ['gebuehr', 'Gebühr', null],
    'corporate action': ['kapital', 'Rückzahlung', INVEST],
    'security transfer': ['uebertrag', 'Übertrag', INVEST]
  };

  // Die Datei unterscheidet nicht zwischen Aktie und Fonds. Vorschlag nach dem Namen, im Import-Fenster änderbar.
  const FONDS = /\b(etf|ucits|fonds|funds?|sicav|ishares|xtrackers|vanguard|amundi|lyxor|spdr|vaneck|msci|ftse|stoxx|index|s&p 500|acc|dist)\b/i;
  const ETC = /\b(etc|etn|etp|physical|xetra-gold)\b/i;
  function klasse(w, b) {
    if (/crypto/i.test(w.assetType)) return 'CRYPTO';
    // Anleihen: Der Kurs steht in Prozent.
    if (b.kurs && b.betrag && Math.abs(Math.abs(b.stueck * b.kurs / 100) - Math.abs(b.betrag)) <= Math.abs(b.betrag) * 0.03) return 'BOND';
    return ETC.test(w.description) ? 'DERIVATIVE' : FONDS.test(w.description) ? 'FUND' : 'STOCK';
  }

  const tage = (a, b) => Math.abs(Date.parse(a.date) - Date.parse(b.date)) / 86400000;

  // Zieht das Depot zu einer anderen Verwahrbank um, gehen alle Stücke raus und wieder rein. Das ändert nichts.
  function ohneUmzug(depot) {
    const weg = new Set();
    for (const a of depot.filter((b) => b.uebertrag && b.stueck < 0)) {
      const rein = depot.filter((b) => b.uebertrag && !weg.has(b) && b.isin === a.isin && Math.abs(a.stueck + b.stueck) < 1e-6 && tage(a, b) <= 31).sort((x, y) => tage(a, x) - tage(a, y))[0];
      if (rein) { weg.add(a); weg.add(rein); }
    }
    return { depot: depot.filter((b) => !weg.has(b)), umzug: weg.size / 2 };
  }

  // „Corporate action“ sagt nicht, was passiert ist. Zwei Fälle sind eindeutig:
  function kapitalDeuten(depot) {
    const kapital = depot.filter((b) => b.typ === 'kapital' && !b.uebertrag);
    for (const b of kapital) {
      const gegen = kapital.some((x) => x.date === b.date && x.stueck * b.stueck < 0);
      // alte Stücke raus, neue mit derselben ISIN rein
      if (kapital.some((x) => x.isin === b.isin && x.date === b.date && x.stueck * b.stueck < 0)) b.vorgang += ' SPLIT';
      // Stücke raus, dafür kam Geld
      else if (b.stueck < 0 && !gegen && depot.some((x) => x.typ === 'erloes' && x.isin === b.isin && tage(x, b) <= 7)) b.vorgang += ' REDEMPTION';
    }
  }

  function lesen(text) {
    const t = trenner(text);
    const z = window.BankCsv.zeilen(text.replace(/^\ufeff/, ''), t);
    const kopfNr = z.findIndex(istKopf);
    const kopf = z[kopfNr];
    const fehlt = SPALTEN.filter((s) => !kopf.includes(s));
    if (fehlt.length) throw new Error(`In der Datei von Scalable Capital fehlt: ${fehlt.join(', ')}. Vermutlich hat sich das Format geändert.`);

    const umsaetze = [], unlesbar = [];
    let depot = [];
    const unbekannt = new Map(); // Buchungsart, die die App nicht kennt -> Anzahl
    const ausgelassen = new Map(); // Status, der keine Ausführung ist -> Anzahl
    const gesehen = new Map();
    const zaehlen = (map, k) => map.set(k, (map.get(k) || 0) + 1);
    z.slice(kopfNr + 1).forEach((f, i) => {
      if (f.every((x) => !x)) return;
      const w = Object.fromEntries(kopf.map((name, s) => [name, (f[s] || '').replace(/\s+/g, ' ')]));
      const nr = kopfNr + i + 2;
      if (f.length === kopf.length && w.status && w.status.toLowerCase() !== 'executed') { zaehlen(ausgelassen, w.status); return; }
      const date = datum(w.date);
      const [stueck, kurs, amount, fee, tax] = [w.shares, w.price, w.amount, w.fee, w.tax].map((s) => zahl(s, t === ';'));
      if (f.length !== kopf.length || !w.status || !w.type || !date || [stueck, kurs, amount, fee, tax].some(isNaN) || (amount && w.currency !== 'EUR')) { unlesbar.push(nr); return; }

      // Dieselbe Referenz kann mehrere Buchungen haben. Ohne Referenz zählen zwei gleiche Zeilen als zwei Buchungen.
      let ref = [w.reference || `${date} ${w.time} ${w.description}`, w.type, w.isin, stueck, amount].join('|');
      if (gesehen.has(ref) && w.reference) return;
      gesehen.set(ref, (gesehen.get(ref) || 0) + 1);
      if (gesehen.get(ref) > 1) ref += `|${gesehen.get(ref)}`;

      const [art, name, vorschlag] = ARTEN[w.type.toLowerCase()] || ['', w.type, null];
      if (!art) zaehlen(unbekannt, w.type);
      const handel = art === 'kauf' || art === 'verkauf';
      const nurGeld = /cash/i.test(w.assetType);
      const vz = art === 'kauf' ? -1 : 1;
      const menge = handel ? -vz * Math.abs(stueck) : stueck;
      const gebuehr = handel ? -Math.abs(fee) : 0;
      const steuer = handel || art === 'ertrag' ? -tax + 0 : 0;
      const betrag = handel ? vz * Math.abs(amount || stueck * kurs) : art === 'ertrag' ? amount - steuer : amount;
      // Bei einer Kapitalmaßnahme oder einem Übertrag von Stücken ist amount nur ihr Wert.
      const nurStuecke = (art === 'kapital' || art === 'uebertrag') && !nurGeld;
      const geld = cent(handel ? betrag + gebuehr + steuer : nurStuecke ? 0 : amount || (art === 'steuer' ? -tax : art === 'gebuehr' ? -Math.abs(fee) : 0));

      const isin = w.isin || (handel || nurStuecke ? w.description : '');
      const papier = !!isin && vorschlag !== UMBUCHUNG;
      if (geld) {
        umsaetze.push({
          date, amount: geld, raw: papier ? `${name} ${w.description || isin}` : name === w.type ? w.description || name : `${name} Scalable Capital`,
          partner: papier ? w.description : KENNUNG, buchungsart: name,
          zweck: [
            handel && stueck && kurs ? `${zahlDE(Math.abs(stueck), 6)} Stück zu ${zahlDE(kurs, 4)} €` : '',
            gebuehr ? `Gebühr ${zahlDE(-gebuehr, 2)} €` : '',
            steuer ? `Steuer ${zahlDE(-steuer, 2)} €` : '',
            !papier && w.description !== name ? w.description : ''
          ].filter(Boolean).join(', '),
          ref, ...(papier ? { depot: true } : {}), vorschlag
        });
      }
      const typ = !isin ? null : handel || art === 'ertrag' ? art : nurStuecke ? (stueck ? 'kapital' : null) : art === 'kapital' && geld ? 'erloes' : null;
      if (typ) {
        // Der Kurs einer Einbuchung ist nicht der Kaufpreis. Ohne ihn fragt die App nach dem Einstand.
        const b = { date, zeit: `${date}T${/^\d\d:\d\d/.test(w.time) ? w.time : '12:00:00'}`, ref, typ, vorgang: w.type.toUpperCase(), isin, name: w.description, stueck: menge, kurs: typ === 'kapital' ? 0 : kurs, betrag: typ === 'kapital' ? 0 : cent(betrag), gebuehr, steuer };
        depot.push({ ...b, klasse: klasse(w, b), ...(art === 'uebertrag' ? { uebertrag: true } : {}) });
      }
    });
    if (!umsaetze.length && !depot.length) throw new Error('In der Datei stehen keine lesbaren Buchungen.');
    T.zahlenPruefen(depot);
    kapitalDeuten(depot);
    const { depot: rest, umzug } = ohneUmzug(depot);
    // Ein Wertpapier hat überall dieselbe Klasse, am sichersten nach seinen Käufen.
    const klassen = new Map();
    for (const b of [...rest.filter((x) => x.typ === 'kauf'), ...rest]) if (!klassen.has(b.isin)) klassen.set(b.isin, b.klasse);
    depot = rest.map(({ uebertrag, ...b }) => ({ ...b, klasse: klassen.get(b.isin) }));
    return { konto: { name: 'Scalable Capital', kennung: KENNUNG }, umsaetze, depot, unlesbar, unbekannt, ausgelassen, umzug, klasseGeraten: true };
  }

  return { KENNUNG, istScalable, lesen };
})();
