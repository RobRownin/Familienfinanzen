// Demo data: ENTIRELY FICTIONAL. No real transactions, accounts or persons.
// Generated deterministically so the demo looks the same on every device.
(function () {
  const accounts = [
    { id: 'acc-demo-giro', name: 'Demo-Girokonto', type: 'bank' },
    { id: 'acc-demo-card', name: 'Demo-Kreditkarte', type: 'card' },
    { id: 'acc-demo-cash', name: 'Bargeld', type: 'cash' }
  ];

  const categories = [...window.Kategorien.LISTE];

  // Rules: if the raw text contains `pattern`, set merchant and category.
  const rules = [
    { id: 'r1', pattern: 'REWE', merchant: 'Rewe', category: 'Supermarkt' },
    { id: 'r2', pattern: 'EDEKA', merchant: 'Edeka', category: 'Supermarkt' },
    { id: 'r3', pattern: 'DM DROGERIE', merchant: 'dm', category: 'Drogerie / Haushalt' },
    { id: 'r4', pattern: 'ARAL', merchant: 'Aral', category: 'Auto / Mobilität' },
    { id: 'r5', pattern: 'DEMO STADTWERKE', merchant: 'Demo-Stadtwerke', category: 'Nebenkosten' },
    { id: 'r6', pattern: 'DEMO WOHNBAU', merchant: 'Demo-Vermieter', category: 'Nebenkosten' },
    { id: 'r7', pattern: 'DEMO ARBEITGEBER', merchant: 'Demo-Arbeitgeber', category: 'Einnahmen (fix)' },
    { id: 'r8', pattern: 'PIZZERIA DEMO', merchant: 'Pizzeria Demo', category: 'Essen / Trinken auswärts' },
    { id: 'r9', pattern: 'STREAMING DEMO', merchant: 'Streaming Demo', category: 'Abos / Medien' },
    { id: 'r10', pattern: 'GELDAUTOMAT', merchant: 'Geldautomat', category: 'Umbuchung' }
  ];

  // Raw texts as they might appear in bank / card CSVs (fictional).
  const templates = [
    { raw: 'REWE SAGT DANKE 4711', acc: 'acc-demo-giro', min: 18, max: 95, perMonth: 4 },
    { raw: 'VISA REWE MARKT', acc: 'acc-demo-card', min: 12, max: 60, perMonth: 2 },
    { raw: 'EDEKA DEMO FILIALE', acc: 'acc-demo-giro', min: 8, max: 45, perMonth: 2 },
    { raw: 'DM DROGERIE MARKT SAGT DANKE', acc: 'acc-demo-giro', min: 6, max: 38, perMonth: 2 },
    { raw: 'ARAL STATION 0815', acc: 'acc-demo-card', min: 45, max: 85, perMonth: 2 },
    { raw: 'PIZZERIA DEMO', acc: 'acc-demo-card', min: 25, max: 70, perMonth: 1 },
    { raw: 'ONLINESHOP DEMO GMBH', acc: 'acc-demo-card', min: 15, max: 120, perMonth: 1 },
    { raw: 'BAECKEREI MUSTERMANN', acc: 'acc-demo-cash', min: 3, max: 12, perMonth: 3 },
    { raw: 'KINDERTURNEN DEMOVEREIN', acc: 'acc-demo-giro', min: 15, max: 15, perMonth: 1 }
  ];
  const fixed = [
    { raw: 'DEMO WOHNBAU MIETE', acc: 'acc-demo-giro', amount: -1150, day: 1 },
    { raw: 'DEMO STADTWERKE ABSCHLAG', acc: 'acc-demo-giro', amount: -142, day: 5 },
    { raw: 'STREAMING DEMO ABO', acc: 'acc-demo-card', amount: -12.99, day: 3 },
    { raw: 'DM DROGERIE RETOURE DEMO', acc: 'acc-demo-giro', amount: 12.5, day: 4 },
    { raw: 'GELDAUTOMAT DEMO', acc: 'acc-demo-giro', amount: -100, day: 2 },
    { raw: 'DEMO ARBEITGEBER GEHALT', acc: 'acc-demo-giro', amount: 3900, day: 28 }
  ];

  // Tiny deterministic PRNG so demo data is stable.
  let seed = 20261221;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

  const pad = (n) => String(n).padStart(2, '0');
  const transactions = [];
  let n = 0;
  const today = new Date();
  for (let m = 5; m >= 0; m--) {
    const d = new Date(today.getFullYear(), today.getMonth() - m, 1);
    const y = d.getFullYear(), mo = d.getMonth() + 1;
    const lastDay = new Date(y, mo, 0).getDate();
    const maxDay = m === 0 ? Math.min(today.getDate(), lastDay) : lastDay;
    for (const f of fixed) {
      if (f.day > maxDay) continue;
      transactions.push({ id: 'demo-' + (++n), date: `${y}-${pad(mo)}-${pad(f.day)}`, accountId: f.acc, raw: f.raw, amount: f.amount });
    }
    for (const t of templates) {
      for (let i = 0; i < t.perMonth; i++) {
        const day = 1 + Math.floor(rand() * maxDay);
        const amount = -Math.round((t.min + rand() * (t.max - t.min)) * 100) / 100;
        transactions.push({ id: 'demo-' + (++n), date: `${y}-${pad(mo)}-${pad(day)}`, accountId: t.acc, raw: t.raw, amount });
      }
    }
  }
  transactions.sort((a, b) => (a.date < b.date ? 1 : -1));

  // Erfundene Bankdatei im Format der ING, zum Ausprobieren des Imports.
  window.DEMO_ING_CSV = () => {
    const tag = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };
    const buchungen = [
      [1, 'PayPal Europe S.a.r.l. et Cie S.C.A', 'Lastschrift', '. Spielzeug Demo GmbH, Ihr Einkauf b ei Spielzeug Demo GmbH/ABBUCHUNG VO M PAYPAL-KONTO', 'DEMO0001', '-24,99'],
      [2, 'VISA REWE DEMOSTADT', 'Lastschrift', 'KARTENZAHLUNG DEMO', 'DEMO0002', '-48,37'],
      [3, 'Bäckerei Übung', 'Lastschrift', 'KARTENZAHLUNG DEMO', 'DEMO0003', '-6,40'],
      [3, 'Bäckerei Übung', 'Lastschrift', 'KARTENZAHLUNG DEMO', 'DEMO0004', '-3,20'],
      [5, 'Demo Arbeitgeber AG', 'Gehalt/Rente', 'GEHALT DEMO', 'DEMO0005', '1.234,56'],
      [6, 'PayPal Europe S.a.r.l. et Cie S.C.A', 'Gutschrift', '. Spielzeug Demo GmbH, Ihr Einkauf b ei Spielzeug Demo GmbH/ABBUCHUNG VO M PAYPAL-KONTO', 'DEMO0006', '9,99']
    ];
    return [
      'Umsatzanzeige;Datei erstellt am: ' + tag(0), '', 'IBAN;', 'Kontoname;Demo-Konto', 'Bank;ING', 'Kunde;Erika Mustermann', '',
      'Buchung;Wertstellungsdatum;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Referenz;Saldo;Währung;Betrag;Währung',
      ...buchungen.map(([n, wer, art, zweck, ref, betrag]) => [tag(n), tag(n), wer, art, zweck, ref, '1.000,00', 'EUR', betrag, 'EUR'].join(';')),
      ';;;;;;;;;'
    ].join('\r\n');
  };

  window.DEMO_DATA = { kategorienStand: window.Kategorien.STAND, accounts, categories, rules, transactions };
})();
