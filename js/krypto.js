// Krypto-Bestand: Wallets über ihre öffentliche Adresse (Abruf über supabase/functions/wallets) und Börsen von Hand.
// Eintragsart „wallet“: { typ: 'wallet', name, adresse, stand: { zeit, coins: [{ id, name, symbol, netz, stueck, kurs, wert }] } | null }
//                  oder { typ: 'boerse', name, coins: [{ name, stueck }] }, deren Kurse stehen bei denen der Wertpapiere.
window.Krypto = (function () {
  const FRISCH = 60 * 60000; // so lange gilt ein Bestand beim Öffnen als aktuell
  const EVM = /^0x[0-9a-fA-F]{40}$/;
  const SOLANA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  const NETZE = { ethereum: 'Ethereum', polygon: 'Polygon', solana: 'Solana', base: 'Base', arbitrum: 'Arbitrum', optimism: 'Optimism', avalanche: 'Avalanche', 'binance-smart-chain': 'BNB Chain', 'zksync-era': 'zkSync' };
  const netzName = (id) => NETZE[id] || id;

  // '' wenn die Adresse passt, sonst der Grund. Was geheim aussieht, darf nie gespeichert oder verschickt werden.
  function pruefen(text) {
    const t = text.trim();
    if (EVM.test(t) || SOLANA.test(t)) return '';
    if (t.split(/\s+/).length >= 12 || /^(0x)?[0-9a-fA-F]{64}$/.test(t) || /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(t) || /^\[[\d,\s]+\]$/.test(t)) {
      return 'Das sieht nach einer Seed-Phrase oder einem privaten Schlüssel aus. Beides gehört nie in eine App. Bitte nur die öffentliche Adresse eintragen.';
    }
    return 'Das ist keine gültige Adresse. Bei Ethereum und Polygon beginnt sie mit 0x und hat 42 Zeichen, bei Solana hat sie 32 bis 44 Zeichen.';
  }
  // Bei Ethereum & Co. ist Groß- und Kleinschreibung egal, bei Solana nicht.
  const gleich = (a, b) => (EVM.test(a) ? a.toLowerCase() === b.toLowerCase() : a === b);
  const kurz = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

  // Coins einer Börse in der Form, die Depot.bewerten() und Kurse.auswahl() erwarten
  const papier = (c) => ({ isin: '', name: c.name, klasse: 'CRYPTO', stueck: c.stueck, einstand: 0, posten: [], buchungen: [] });

  // Einheitlich für beide Arten: { id, typ, name, wert, ohne, datum, coins }. wert null: noch nichts bekannt.
  // ohne: Coins ohne Kurs. Bei Wallets zählen sie nicht als Lücke, das sind fast immer wertlose Token.
  function auswerten(e, kurse) {
    const boerse = e.typ === 'boerse';
    const coins = boerse
      ? e.coins.map((c) => { const w = window.Depot.bewerten(papier(c), kurse); return { ...c, kurs: w && w.kurs, wert: w && w.wert, datum: w ? w.datum : '' }; })
      : (e.stand ? e.stand.coins : []).map((c) => ({ ...c, datum: '' }));
    const mit = coins.filter((c) => c.wert !== null);
    const bekannt = boerse ? mit.length > 0 : !!e.stand;
    return {
      id: e.id, typ: e.typ, name: e.name, wert: bekannt ? mit.reduce((s, c) => s + c.wert, 0) : null, ohne: boerse ? coins.length - mit.length : 0,
      datum: boerse ? mit.map((c) => c.datum).sort()[0] || '' : e.stand ? tag(e.stand.zeit) : '',
      coins: coins.sort((a, b) => (b.wert === null ? -1 : b.wert) - (a.wert === null ? -1 : a.wert) || a.name.localeCompare(b.name, 'de'))
    };
  }
  // Tag in Ortszeit
  function tag(zeit) {
    const d = new Date(zeit);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const veraltet = (e, jetzt) => e.typ === 'wallet' && (!e.stand || jetzt - Date.parse(e.stand.zeit) > FRISCH);

  return { pruefen, gleich, kurz, netzName, papier, auswerten, veraltet, FRISCH };
})();
