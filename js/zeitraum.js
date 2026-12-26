// Zeiträume der Auswertung. Monate sind Texte wie „2026-12“.
// Durchschnitte und Vergleiche zählen nur volle Monate, sonst sähe z. B. ein halb
// importierter Monat wie ein sparsamer aus.
window.Zeitraum = {
  WAHL: [3, 6, 12],

  plus(monat, n) {
    const [j, m] = monat.split('-').map(Number);
    const x = j * 12 + m - 1 + n;
    return `${Math.floor(x / 12)}-${String((x % 12) + 1).padStart(2, '0')}`;
  },

  tageIm(monat) {
    const [j, m] = monat.split('-').map(Number);
    return new Date(j, m, 0).getDate();
  },

  heute() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  },

  // Welche Monate gibt es, und welche davon sind voll?
  // Bargeld wird von Hand erfasst und sagt nichts darüber, wie weit die Bankdaten reichen.
  stand(umsaetze, konten, heute = this.heute()) {
    if (!umsaetze.length) return null;
    const bar = new Set(konten.filter((k) => k.type === 'cash').map((k) => k.id));
    const alle = umsaetze.map((t) => t.date).sort();
    const bank = umsaetze.filter((t) => !bar.has(t.accountId)).map((t) => t.date).sort();
    const tage = bank.length ? bank : alle;
    const [von, bis] = [tage[0], tage[tage.length - 1]];
    const monat = (d) => d.slice(0, 7);
    const kurz = (d) => `${d.slice(8)}.${d.slice(5, 7)}.`;
    const mitDaten = new Set(tage.map(monat));
    const mitUmsatz = new Set(alle.map(monat));
    return {
      erster: monat(alle[0]),
      letzter: monat(alle[alle.length - 1]),
      bis, // letzter Tag mit Bankdaten
      // Warum ein Monat nicht voll ist, leer bei vollen Monaten
      luecke: (m) => {
        if (!mitDaten.has(m)) return mitUmsatz.has(m) ? 'nur Bargeld' : 'keine Daten';
        // Ein paar Tage Spielraum, denn am Wochenende bucht die Bank nicht.
        const ab = m === monat(von) && Number(von.slice(8)) > 4 ? `ab ${kurz(von)}` : '';
        const ende = m === monat(bis) && (m >= monat(heute) || this.tageIm(m) - Number(bis.slice(8)) > 2) ? `bis ${kurz(bis)}` : '';
        return [ab, ende].filter(Boolean).join(' ');
      }
    };
  },

  // Dasselbe für ein einzelnes Konto, mit den Monaten aller Konten (gesamt). Monate ohne Umsatz mitten
  // in seinen Daten sind voll, denn z. B. auf einem Sparkonto passiert nicht jeden Monat etwas.
  kontoStand(gesamt, umsaetze, konto, heute = this.heute()) {
    const tage = umsaetze.map((t) => t.date).sort();
    if (!tage.length) return { ...gesamt, von: '', bis: '', luecke: () => 'keine Daten' };
    const [von, bis] = [tage[0].slice(0, 7), tage[tage.length - 1].slice(0, 7)];
    const eigen = this.stand(umsaetze, [], heute);
    return {
      ...gesamt,
      von: tage[0],
      bis: eigen.bis,
      luecke: (m) => {
        if (m < von) return 'keine Daten';
        // Bargeld wird von Hand erfasst: Nur der laufende Monat ist noch nicht fertig.
        if (konto.type === 'cash') return m >= heute.slice(0, 7) ? `bis ${heute.slice(8)}.${heute.slice(5, 7)}.` : '';
        if (m > bis) return 'keine Daten';
        return m === von || m === bis ? eigen.luecke(m) : '';
      }
    };
  },

  // Vormonat zum Vergleichen. tag: Läuft der Monat noch, zählen in beiden Monaten nur die Tage bis dahin.
  // null, wenn der Vergleich nicht fair wäre, z. B. weil der Vormonat nur teilweise importiert ist.
  vormonat(stand, monat) {
    const davor = this.plus(monat, -1);
    const luecke = stand.luecke(monat);
    if (stand.luecke(davor) || (luecke && !luecke.startsWith('bis '))) return null;
    return { monat: davor, tag: luecke ? Number(stand.bis.slice(8)) : 31, laeuft: !!luecke };
  },

  jahre(stand) {
    const [a, b] = [stand.erster, stand.letzter].map((m) => Number(m.slice(0, 4)));
    return Array.from({ length: b - a + 1 }, (_, i) => String(b - i));
  },

  // Wohin sich vom gezeigten Zeitraum aus blättern lässt, null am Rand. Monate liegen in
  // Abschnitten ohne Überschneidung hintereinander, versatz 0 ist der neueste.
  nachbarn(stand, wahl, versatz) {
    if (typeof wahl === 'string') {
      const jahre = this.jahre(stand); // neuestes zuerst
      const i = jahre.indexOf(wahl);
      return { zurueck: jahre[i + 1] || null, vor: jahre[i - 1] || null };
    }
    return { zurueck: versatz < this.letzterVersatz(stand, wahl) ? versatz + 1 : null, vor: versatz > 0 ? versatz - 1 : null };
  },

  letzterVersatz(stand, wahl) {
    const nr = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5));
    return Math.floor((nr(stand.letzter) - nr(stand.erster)) / wahl);
  },

  // wahl: Anzahl Monate bis zum neuesten Monat oder ein Jahr wie „2026“.
  // versatz: so viele Abschnitte weiter zurück, nur bei einer Anzahl Monate.
  // monate: alle gezeigten, voll: zählen für Durchschnitte (leer bei weniger als zwei),
  // vorher: gleich viele volle Monate zum Vergleich, leer, wenn sie nicht vollständig vorliegen.
  // Ein Jahr vergleicht mit denselben Monaten im Vorjahr, sonst zählt die Zeit direkt davor.
  fenster(stand, wahl, versatz = 0) {
    const jahr = typeof wahl === 'string';
    const monate = [];
    const start = jahr ? `${wahl}-01` : this.plus(stand.letzter, 1 - wahl * (versatz + 1));
    for (let i = 0, m = start; i < (jahr ? 12 : wahl); i++, m = this.plus(m, 1)) {
      if (m >= stand.erster && m <= stand.letzter) monate.push(m);
    }
    const ganz = monate.filter((m) => !stand.luecke(m));
    const voll = ganz.length > 1 ? ganz : [];
    const davor = voll.map((m, i) => (jahr ? this.plus(m, -12) : this.plus(voll[0], i - voll.length)));
    return { monate, voll, vorher: davor.every((m) => !stand.luecke(m)) ? davor : [] };
  },

  // Skalenwerte von 0 bis über den höchsten Wert, ab 3.000 € in vollen Tausendern.
  // Normal sind vier Schritte über 0. Bliebe dabei mehr als ein Fünftel frei, sind es fünf oder sechs.
  skala(wert) {
    const liste = [];
    for (let p = 1; p <= Math.max(10, wert); p *= 10) {
      for (const f of p < 1000 ? [1, 2, 3, 5] : [1, 2, 3, 4, 5]) {
        for (const n of [4, 5, 6]) if (n * f * p >= wert) liste.push({ n, schritt: f * p });
      }
    }
    const ende = (x) => x.n * x.schritt;
    const knappste = (l) => l.reduce((a, b) => (ende(b) < ende(a) || (ende(b) === ende(a) && b.n < a.n) ? b : a));
    const vier = knappste(liste.filter((x) => x.n === 4));
    const { n, schritt } = wert >= 0.8 * ende(vier) ? vier : knappste(liste);
    return Array.from({ length: n + 1 }, (_, i) => i * schritt);
  },

  // Aufgerundet auf volle Tausender, darunter auf volle Hunderter, Zehner oder Euro
  rund(wert) {
    const p = Math.min(1000, 10 ** Math.floor(Math.log10(Math.max(1, wert))));
    return Math.ceil(wert / p) * p;
  },

  // Glatter Wert für das obere Ende einer Achse
  glatt(wert) {
    if (wert <= 0) return 1;
    const p = 10 ** Math.floor(Math.log10(wert));
    return [1, 2, 3, 4, 5, 6, 8, 10].map((f) => f * p).find((v) => v >= wert - 1e-9);
  }
};
