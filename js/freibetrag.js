// Sparer-Pauschbetrag und Freistellungsaufträge: Startpunkt ist der Wert der Bank, danach zählt die App mit.
// Eintrag: { id, bank, kontoId, jahre: { 2026: { auftrag, verbraucht, stand } } }, dazu einer mit { pausch } für 1.000 oder 2.000 €
// und einer mit { fondsart: { ISIN: '30' } }, siehe FONDSARTEN.
// § 20 EStG (https://www.gesetze-im-internet.de/estg/__20.html): Abs. 9 1.000 € je Person, 2.000 € bei Zusammenveranlagung,
// Abs. 6 Satz 4 Aktienverluste mindern nur Aktiengewinne. Die Bank gleicht innerhalb des Jahres aus, ein verbrauchter Auftrag kann
// durch spätere Verluste wieder frei werden (https://haufe.de/id/beitrag/kapitalertragsteuer-341-laufendes-kalenderjahr-HI7360567.html).
window.Freibetrag = (function () {
  // Teilfreistellung in Prozent, § 20 InvStG (https://www.gesetze-im-internet.de/invstg_2018/__20.html)
  const FONDSARTEN = [['30', 'Aktienfonds / Aktien-ETF (30 % steuerfrei)'], ['15', 'Mischfonds (15 % steuerfrei)'], ['60', 'Immobilienfonds (60 % steuerfrei)'], ['80', 'Immobilienfonds Ausland (80 % steuerfrei)'], ['0', 'Anderer Fonds, z. B. Anleihen (nichts steuerfrei)']];
  // Vorschlag für die Art eines Fonds nach dem Namen, '' wenn der Name es nicht eindeutig sagt. Gilt erst, wenn er bestätigt ist.
  // Bei Immobilien, Mischfonds und gehebelten Fonds kommt es auf den einzelnen Fonds an, dort gibt es keinen.
  const UNKLAR = /immobilien|real estate|property|\breits?\b|multi.?asset|life ?strategy|portfolio|balanced|misch|\bmix\b|strategie|short|inverse|leverage|\b[23]x\b|bitcoin|crypto|krypto|miner|mining|producer/i;
  const OHNE_AKTIEN = /bond|anleihe|renten|treasur|\bgilts?\b|\bgov(t|ies?|ernment)?\b|staatsanl|\bcorp(orate)?\b|aggregate|fixed income|high yield|fallen angel|overnight|money market|geldmarkt|\bestr\b|€str|\bgold\b|commodit|rohstoff/i;
  const AKTIEN = /aktie|equit|\bstocks?\b|\bmsci\b|\bftse\b|s&p ?500|stoxx|\b(tec|[mst])?dax\b|nasdaq|dow jones|nikkei|russell|dividend|infrastructure|\b(world|welt)\b|small.?cap|mid.?cap|large.?cap/i;
  function vorschlag(name) {
    if (UNKLAR.test(name)) return '';
    return OHNE_AKTIEN.test(name) ? '0' : AKTIEN.test(name) ? '30' : '';
  }
  const istFonds = (x) => x.klasse === 'FUND' || x.klasse === 'PRIVATE_FUND';
  const cent = (v) => Math.round(v * 100) / 100 + 0;

  // Zinsen aufs Konto. Bei Trade Republic und Scalable Capital steht die einbehaltene Steuer im Zweck, bei anderen Banken ist nur der Betrag bekannt.
  function zinsen(umsaetze) {
    return umsaetze.filter((t) => !t.depot && (t.buchungsart === 'Zinsen' || (t.amount > 0 && /(^|[^a-zäöüß])(haben|guthaben)?zins(en|ertrag|gutschrift)?([^a-zäöüß]|$)/i.test(`${t.buchungsart || ''} ${t.raw || ''}`))))
      .map((t) => {
        const steuer = t.buchungsart === 'Zinsen' && /Steuer (-?[\d.]+,\d\d) €/.exec(t.zweck || '');
        return { accountId: t.accountId, name: 'Zinsen', klasse: 'ZINSEN', date: t.date, art: 'zinsen', betrag: t.amount + (steuer ? Number(steuer[1].replace(/\./g, '').replace(',', '.')) : 0) };
      });
  }

  // Was die Ereignisse zusammen vom Freibetrag verbrauchen. Krypto zählt nicht dazu (§ 23 EStG).
  // ohneArt: Fonds, deren Art fehlt, sie zählen voll. unbekannt: Verkäufe ohne bekannten Einstand, sie fehlen.
  function rechne(ereignisse, fondsart) {
    const e = { aktien: 0, andere: 0, dividenden: 0, zinsen: 0, ohneArt: new Map(), unbekannt: new Set() };
    for (const x of ereignisse) {
      if (x.klasse === 'CRYPTO') continue;
      if (x.betrag === null) { e.unbekannt.add(x.name); continue; }
      let betrag = x.betrag;
      if (istFonds(x)) {
        if (x.id in fondsart) betrag *= 1 - Number(fondsart[x.id]) / 100; else e.ohneArt.set(x.id, x.name);
      }
      e[x.art === 'zinsen' ? 'zinsen' : x.art === 'ertrag' ? 'dividenden' : x.klasse === 'STOCK' ? 'aktien' : 'andere'] += betrag;
    }
    e.zaehlt = Math.max(0, Math.max(0, e.aktien) + e.andere + e.dividenden + e.zinsen);
    return e;
  }

  // Der Auftrag gilt weiter, bis man ihn ändert. Der Verbrauch beginnt jedes Jahr bei null (stand leer: kein Wert der Bank).
  // Was am Tag des Stands gebucht ist, steckt schon im Wert der Bank.
  function imJahr(e, jahr, ereignisse = [], fondsart = {}) {
    const da = e.jahre[jahr];
    const letztes = Object.keys(e.jahre).filter((j) => j < jahr).sort().pop();
    const { auftrag, verbraucht: laut, stand } = da || { auftrag: letztes ? e.jahre[letztes].auftrag : 0, verbraucht: 0, stand: '' };
    const eigene = e.kontoId ? ereignisse.filter((x) => x.accountId === e.kontoId && x.date.startsWith(jahr)) : [];
    const alles = rechne(eigene, fondsart);
    const bisStand = stand ? rechne(eigene.filter((x) => x.date <= stand), fondsart).zaehlt : 0;
    const roh = Math.max(0, cent((stand ? laut : 0) + alles.zaehlt - bisStand));
    const verbraucht = Math.min(auftrag, roh);
    return { auftrag, verbraucht, stand, laut, danach: cent(alles.zaehlt - bisStand), bisStand: cent(bisStand), drueber: cent(roh - verbraucht), alles, frei: Math.max(0, cent(auftrag - verbraucht)) };
  }

  function uebersicht(eintraege, jahr, ereignisse) {
    const { fondsart } = eintraege.find((e) => e.fondsart) || { fondsart: {} };
    const banken = eintraege.filter((e) => e.jahre).map((e) => ({ ...e, ...imJahr(e, jahr, ereignisse, fondsart) })).sort((a, b) => a.bank.localeCompare(b.bank, 'de'));
    const summe = (k) => cent(banken.reduce((s, b) => s + b[k], 0));
    const pausch = (eintraege.find((e) => e.pausch) || { pausch: 1000 }).pausch;
    return { banken, pausch, fondsart, auftrag: summe('auftrag'), verbraucht: summe('verbraucht'), frei: summe('frei') };
  }

  return { FONDSARTEN, vorschlag, istFonds, zinsen, rechne, imJahr, uebersicht };
})();
