// Liest den „Transaktionsexport“ von Trade Republic (CSV, oder vom Handy als xlsx, siehe xlsx.js).
// Eine Zeile kann zweierlei ergeben: einen Umsatz auf dem Konto und eine Buchung im Depot (siehe depot.js).
// amount ist der Betrag ohne Gebühr und Steuer, auf dem Konto bewegt sich amount + fee + tax. Vorzeichen: + kommt rein.
window.TradeRepublic = (function () {
  const KENNUNG = 'Trade Republic';
  const SPALTEN = ['date', 'category', 'type', 'asset_class', 'name', 'symbol', 'shares', 'price', 'amount', 'fee', 'tax', 'currency', 'transaction_id'];
  const INVEST = 'Investing / Crypto', EINNAHME = 'Einnahmen (flexibel)', UMBUCHUNG = 'Umbuchung';

  const istKopf = (f) => f.includes('transaction_id') && f.includes('asset_class') && f.includes('amount');
  const ersteZeile = (text) => window.BankCsv.zeilen(text.replace(/^\ufeff/, '').trimStart().split('\n', 1)[0], ',')[0];
  const istTradeRepublic = (text) => istKopf(ersteZeile(text));

  // Leer ist 0, alles außer einer Zahl mit Punkt ist unlesbar (NaN).
  const zahl = (s) => (!s ? 0 : /^[+-]?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN);
  const cent = (v) => Math.round(v * 100 + Math.sign(v) * 1e-7) / 100 + 0;
  const zahlDE = (v, stellen) => v.toLocaleString('de-DE', { minimumFractionDigits: Math.min(2, stellen), maximumFractionDigits: stellen });

  // Excel macht aus einem Datum manchmal die Zahl der Tage seit 1900.
  function datum(s) {
    if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Date.UTC(1899, 11, 30) + Math.floor(s) * 86400000).toISOString().slice(0, 10);
    const iso = s.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !isNaN(Date.parse(iso)) ? iso : null;
  }

  // Was auf dem Konto passiert ist: [Art, Kategorie]. Ohne Kategorie entscheiden die Regeln oder „Prüfen“.
  function kontoArt(typ, w) {
    if (typ === 'BUY') return [/savings plan|sparplan/i.test(w.description) ? 'Sparplan' : 'Kauf', INVEST];
    if (typ === 'SELL') return ['Verkauf', INVEST];
    if (typ === 'PRIVATE_MARKET_BUY') return ['Kauf', INVEST];
    if (typ === 'DIVIDEND' || typ === 'DISTRIBUTION') return ['Dividende', EINNAHME];
    if (typ === 'INTEREST_PAYMENT') return ['Zinsen', EINNAHME];
    if (/^BENEFITS_/.test(typ)) return ['Bonus', EINNAHME];
    if (ERLOES.test(typ) && w.symbol) return ['Rückzahlung', INVEST];
    if (/^CARD_TRANSACTION/.test(typ)) return ['Kartenzahlung', null];
    if (/DIRECT_DEBIT/.test(typ)) return ['Lastschrift', null];
    if (/^(CUSTOMER_|TRANSFER_)/.test(typ)) return ['Überweisung', UMBUCHUNG];
    if (/TAX|^EARNINGS$/.test(typ)) return ['Steuer', INVEST];
    if (/FEE/.test(typ)) return ['Gebühr', null];
    return null;
  }
  const ERLOES = /MATURITY|LIQUIDATION|REDEMPTION|PROCEEDS/;

  // Was im Depot passiert ist, null ohne Wertpapier.
  function depotArt(typ, kategorie, w, stueck) {
    if (!w.symbol) return null;
    if (kategorie === 'TRADING' && typ === 'BUY') return 'kauf';
    if (kategorie === 'TRADING' && typ === 'SELL') return 'verkauf';
    if (kategorie === 'CASH' && ['DIVIDEND', 'DISTRIBUTION', 'INTEREST_PAYMENT'].includes(typ)) return 'ertrag';
    if (kategorie === 'CASH' && ERLOES.test(typ)) return 'erloes';
    if (kategorie !== 'CASH' && stueck) return 'kapital'; // Split, Fälligkeit, Einbuchung …
    return null;
  }

  function umsatz(w, typ, date, ref, geld, z) {
    const [art, vorschlag] = kontoArt(typ, w) || [typ, null];
    const papier = !!w.symbol && vorschlag !== UMBUCHUNG;
    const wer = w.counterparty_name || w.name;
    const raw = papier ? `${art} ${w.name || w.symbol}` : wer || (['Zinsen', 'Bonus', 'Steuer', 'Überweisung', 'Kartenzahlung'].includes(art) ? `${art} Trade Republic` : w.description || art);
    const zweck = [
      papier && z.stueck && z.kurs ? `${zahlDE(Math.abs(z.stueck), 6)} Stück zu ${zahlDE(z.kurs, 4)} €` : '',
      z.gebuehr ? `Gebühr ${zahlDE(-z.gebuehr, 2)} €` : '',
      z.steuer ? `Steuer ${zahlDE(-z.steuer, 2)} €` : '',
      w.original_amount && w.original_currency && w.original_currency !== 'EUR' ? `${zahlDE(Math.abs(zahl(w.original_amount)) || 0, 2)} ${w.original_currency}` : '',
      papier ? '' : w.payment_reference
    ].filter(Boolean).join(', ');
    return { date, amount: geld, raw, partner: wer || '', buchungsart: art, zweck, ref, ...(papier ? { depot: true } : {}), vorschlag };
  }

  // Beim Umwandeln in eine Excel-Datei können Zahlen kaputtgehen („12.500000“ wird 12500000). Bei Käufen und
  // Verkäufen lässt sich das prüfen: Stück mal Kurs ergibt den Betrag, außer bei Anleihen mit Stückzinsen.
  function zahlenPruefen(depot) {
    const handel = depot.filter((b) => (b.typ === 'kauf' || b.typ === 'verkauf') && b.klasse !== 'BOND' && b.kurs && b.betrag);
    const falsch = handel.filter((b) => { const d = Math.abs(Math.abs(b.stueck * b.kurs) - Math.abs(b.betrag)); return d > 0.05 && d > Math.abs(b.betrag) * 0.03; });
    if (falsch.length > handel.length / 5) throw new Error('In der Datei passen Stückzahl, Kurs und Betrag nicht zusammen. Vermutlich hat das Speichern als Excel-Datei die Zahlen verändert. Es wurde nichts importiert.');
  }

  function lesen(text) {
    const z = window.BankCsv.zeilen(text.replace(/^\ufeff/, ''), ',');
    const kopfNr = z.findIndex(istKopf);
    const kopf = z[kopfNr];
    const fehlt = SPALTEN.filter((s) => !kopf.includes(s));
    if (fehlt.length) throw new Error(`In der Datei von Trade Republic fehlt: ${fehlt.join(', ')}. Vermutlich hat sich das Format geändert.`);

    const umsaetze = [], depot = [], unlesbar = [];
    const unbekannt = new Map(); // Buchungsart, die die App nicht kennt -> Anzahl
    const gesehen = new Map(); // Kennung -> Inhalt der Zeile
    z.slice(kopfNr + 1).forEach((f, i) => {
      if (f.every((x) => !x)) return;
      const w = Object.fromEntries(kopf.map((name, s) => [name, (f[s] || '').replace(/\s+/g, ' ')]));
      const nr = kopfNr + i + 2;
      const [typ, kategorie] = [w.type.toUpperCase(), w.category.toUpperCase()];
      const date = datum(w.date) || datum(w.datetime || '');
      const [stueck, kurs, betrag, gebuehr, steuer] = [w.shares, w.price, w.amount, w.fee, w.tax].map(zahl);
      const geld = cent(betrag + gebuehr + steuer);
      if (f.length !== kopf.length || !typ || !date || [stueck, kurs, geld].some(isNaN) || (geld && w.currency !== 'EUR')) { unlesbar.push(nr); return; }

      const inhalt = f.join('\n');
      let ref = w.transaction_id || [w.datetime, typ, w.symbol, w.amount, w.shares].join('|');
      if (gesehen.get(ref) === inhalt) return;
      if (gesehen.has(ref)) ref += `|${kategorie}|${typ}`; // zwei Buchungen zum selben Vorgang
      if (gesehen.has(ref)) { if (gesehen.get(ref) !== inhalt) unlesbar.push(nr); return; }
      gesehen.set(ref, inhalt);

      const art = depotArt(typ, kategorie, w, stueck);
      if (geld) umsaetze.push(umsatz(w, typ, date, ref, geld, { stueck, kurs, gebuehr, steuer }));
      if (art) {
        // Bei Käufen am Private Market steht der Betrag nicht dabei, bezahlt wurde schon vorher.
        const menge = art === 'kauf' ? Math.abs(stueck) : art === 'verkauf' ? -Math.abs(stueck) : stueck;
        const wert = betrag || (art === 'kauf' || art === 'verkauf' ? cent(-menge * kurs) : 0);
        depot.push({ date, zeit: w.datetime || date, ref, typ: art, vorgang: typ, isin: w.symbol, name: w.name, klasse: w.asset_class.toUpperCase(), stueck: menge, kurs, betrag: wert, gebuehr, steuer });
      }
      if ((geld && !kontoArt(typ, w)) || (!geld && !art && stueck)) unbekannt.set(typ, (unbekannt.get(typ) || 0) + 1);
    });
    if (!umsaetze.length && !depot.length) throw new Error('In der Datei stehen keine lesbaren Buchungen.');
    zahlenPruefen(depot);
    return { konto: { name: 'Trade Republic', kennung: KENNUNG }, umsaetze, depot, unlesbar, unbekannt };
  }

  // Was von den Zeilen einer Datei noch nicht gespeichert ist
  function neue(zeilen, vorhandene) {
    const da = new Set(vorhandene.map((x) => x.ref));
    return zeilen.filter((x) => !da.has(x.ref));
  }

  // Der zweite Teil ist für andere Banken, siehe scalable.js.
  return { KENNUNG, istTradeRepublic, lesen, neue, datum, zahlenPruefen, cent, zahlDE };
})();
