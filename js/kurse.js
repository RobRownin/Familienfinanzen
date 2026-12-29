// Automatische Kurse: welche Wertpapiere abgefragt werden und welcher Kurs aus der Antwort gilt.
// Der Abruf selbst läuft über supabase/functions/kurse, gerechnet wird in depot.js.
window.Kurse = (function () {
  const JE_ABRUF = 20; // Gratis-Tarif von EODHD: 20 Abrufe pro Tag, einer je Wertpapier
  const BOERSEN = ['XETRA', 'F', 'STU', 'MU', 'DU', 'BE', 'HM', 'HA', 'EUFUND'];
  const ISIN = /^[A-Z]{2}[A-Z0-9]{9}\d$/;

  // Kryptowerte heißen bei EODHD anders als bei der Bank und haben nur Kurse in Dollar.
  const KRYPTO = { Bitcoin: 'BTC', Ethereum: 'ETH', Solana: 'SOL', XRP: 'XRP', Cardano: 'ADA', Litecoin: 'LTC', 'Bitcoin Cash': 'BCH', Dogecoin: 'DOGE', Chainlink: 'LINK', Avalanche: 'AVAX', Stellar: 'XLM', Aave: 'AAVE',
    Tron: 'TRX', BNB: 'BNB', Polkadot: 'DOT', Cosmos: 'ATOM', Near: 'NEAR', Algorand: 'ALGO', VeChain: 'VET', Hedera: 'HBAR', 'Internet Computer': 'ICP', Filecoin: 'FIL', Tezos: 'XTZ', 'Ethereum Classic': 'ETC', Monero: 'XMR', Zcash: 'ZEC', 'Shiba Inu': 'SHIB', Pepe: 'PEPE',
    Polygon: 'POL', Jupiter: 'JUP', Uniswap: 'UNI', Arbitrum: 'ARB', Optimism: 'OP', Toncoin: 'TON', Sui: 'SUI', Aptos: 'APT', Hyperliquid: 'HYPE', Bittensor: 'TAO', Render: 'RENDER', Ondo: 'ONDO', Injective: 'INJ', Ethena: 'ENA', Cronos: 'CRO', Kaspa: 'KAS', Quant: 'QNT', Radix: 'XRD',
    'USD Coin': 'USDC', Tether: 'USDT', Dai: 'DAI' };
  // Bei EODHD tragen manche eine Nummer, ohne sie gibt es keinen Kurs oder den eines anderen Coins (JUP, ARB).
  // Alle ab Tron am 2026-12-29 auf eodhd.com/financial-summary/…-USD.CC geprüft.
  const NUMMER = { PEPE: 24478, POL: 28321, JUP: 29210, UNI: 7083, ARB: 11841, TON: 11419, SUI: 20947, APT: 21794, HYPE: 32196, TAO: 22974 };

  // Kürzel eines Kryptowerts, sonst null. Bei Trade Republic steckt es in der Kennung, z. B. XF000BTC0017.
  function muenze(p) {
    if (['STOCK', 'FUND', 'BOND', 'DERIVATIVE', 'PRIVATE_FUND'].includes(p.klasse)) return null;
    const paar = Object.entries(KRYPTO).find(([name, k]) => p.isin === k || new RegExp(`^XF000${k}\\d`).test(p.isin) || [name, p.klasse === 'CRYPTO' && k].some((n) => n && n.toLowerCase() === p.name.trim().toLowerCase()));
    return paar ? paar[1] : null;
  }

  // Einheitlicher Name für einen von Hand eingetragenen Coin, „btc“ und „bitcoin“ werden „Bitcoin“. Andere bleiben, wie sie sind.
  function muenzName(text) {
    const t = text.trim();
    const paar = Object.entries(KRYPTO).find(([name, k]) => [name.toLowerCase(), k.toLowerCase()].includes(t.toLowerCase()));
    return paar ? paar[0] : t;
  }

  // Womit EODHD gefragt wird, null ohne automatischen Kurs. Bei Anleihen ist unklar, ob er in Prozent kommt.
  function frage(p) {
    const k = muenze(p);
    if (k) return `${k}${NUMMER[k] || ''}-USD`;
    return !['BOND', 'CRYPTO'].includes(p.klasse) && ISIN.test(p.isin) ? p.isin : null;
  }
  const abrufbar = (p) => frage(p) !== null;

  // Neuer als vom Vortag kann ein Schlusskurs nicht sein, an der Börse nicht neuer als vom letzten Werktag.
  function letzterSchluss(heute, krypto) {
    const d = new Date(`${heute}T12:00:00Z`);
    do d.setUTCDate(d.getUTCDate() - 1); while (!krypto && d.getUTCDay() % 6 === 0);
    return d.toISOString().slice(0, 10);
  }

  // Nur was nicht schon aktuell ist, das spart Abrufe. Ohne oder mit dem ältesten Kurs zuerst, damit bei mehr als 20
  // Wertpapieren jedes einmal drankommt. Ergebnis: [{ id, name, frage }], id wie Depot.kursId
  function auswahl(bestand, kurse, heute) {
    const liste = new Map();
    for (const p of bestand.filter(abrufbar)) {
      const id = window.Depot.kursId(p);
      const tag = kurse[id] ? kurse[id].datum : '';
      if (tag < letzterSchluss(heute, muenze(p) !== null)) liste.set(id, { id, name: p.name, frage: frage(p), tag });
    }
    return [...liste.values()].sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0)).slice(0, JE_ABRUF);
  }

  // Börsen, deren Kurse sich umrechnen lassen, weil dort dieselbe Aktie im Verhältnis 1:1 gehandelt wird
  const AUSLAND = ['US', 'LSE', 'SW', 'ST', 'OL', 'CO', 'TO', 'V', 'HK', 'AU', 'CC']; // CC: Krypto
  const PENCE = ['GBX', 'GBp']; // London: 100 Pence sind ein Pfund

  // Vom neuesten Tag, bei mehreren Börsen die weiter vorn in der Liste
  function neuester(treffer, reihe) {
    const rang = (t) => { const i = reihe.indexOf(t.boerse); return i < 0 ? reihe.length : i; };
    return [...treffer].sort((a, b) => (a.datum !== b.datum ? (a.datum < b.datum ? 1 : -1) : rang(a) - rang(b)))[0];
  }

  function inEuro(t, wechsel) {
    const pence = PENCE.includes(t.waehrung);
    const kurs = wechsel && wechsel.kurse[pence ? 'GBP' : t.waehrung];
    if (!kurs || !AUSLAND.includes(t.boerse)) return null;
    const wert = Number((t.kurs / (pence ? 100 : 1) / kurs).toPrecision(8));
    return { kurs: wert, datum: t.datum, quelle: 'eodhd', original: { kurs: t.kurs, waehrung: t.waehrung, ezb: wechsel.datum } };
  }

  // Ein Kurs in Euro geht vor, außer er ist über eine Woche älter als der ausländische. Der wird mit dem EZB-Kurs umgerechnet.
  function besterKurs(treffer, wechsel) {
    const e = neuester(treffer.filter((t) => t.waehrung === 'EUR'), BOERSEN);
    const euro = e ? { kurs: e.kurs, datum: e.datum, quelle: 'eodhd' } : null;
    const a = neuester(treffer.filter((t) => t.waehrung !== 'EUR' && inEuro(t, wechsel)), AUSLAND);
    const alt = euro && a && Date.parse(a.datum) - Date.parse(euro.datum) > 7 * 86400000;
    return a && (!euro || alt) ? inEuro(a, wechsel) : euro;
  }

  // Was sich gegenüber den gespeicherten Kursen ändert. Ein neuerer Kurs von Hand bleibt stehen.
  // gefragt: aus auswahl(), treffer: Antwort je frage
  function neue(gefragt, treffer, wechsel, kurse) {
    const ergebnis = {};
    for (const { id, frage: f } of gefragt) {
      const k = besterKurs(treffer[f] || [], wechsel);
      const alt = kurse[id];
      if (k && (!alt || k.datum > alt.datum || (k.datum === alt.datum && alt.quelle === 'eodhd' && k.kurs !== alt.kurs))) ergebnis[id] = k;
    }
    return ergebnis;
  }

  return { MUENZEN: Object.keys(KRYPTO).sort((a, b) => a.localeCompare(b, 'de')), muenzName, abrufbar, auswahl, besterKurs, neue };
})();
