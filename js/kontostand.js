// Verlauf des Kontostands. Ein Konto merkt sich nur bekannte Stände am Ende eines Tages
// (staende: [{ datum, betrag }], nach Datum sortiert), aus der Bankdatei oder von Hand.
// Alle anderen Tage rechnet die App aus den Umsätzen vor und zurück.
window.Kontostand = (function () {
  const cent = (v) => Math.round(v * 100);

  // Ältester und neuester Tagesstand aus einer Bankdatei. buchungen: { date, amount, saldo } in
  // der Reihenfolge der Datei. Leer, wenn die Salden nicht zu den Beträgen passen, z. B. weil
  // die Datei nach Betrag sortiert ist.
  function ausDatei(buchungen) {
    const b = buchungen.filter((x) => x.saldo !== null);
    if (!b.length) return [];
    const passt = (neu, alt) => cent(neu.saldo) - cent(neu.amount) === cent(alt.saldo);
    let ab = 0, auf = 0;
    for (let i = 1; i < b.length; i++) {
      if (passt(b[i - 1], b[i])) ab++;
      if (passt(b[i], b[i - 1])) auf++;
    }
    if (Math.max(ab, auf) < (b.length - 1) / 2) return [];
    const neuesteZuerst = auf > ab ? [...b].reverse() : b;
    const neu = neuesteZuerst[0];
    const alt = neuesteZuerst.find((x) => x.date === neuesteZuerst[b.length - 1].date);
    return (alt.date === neu.date ? [neu] : [alt, neu]).map((x) => ({ datum: x.date, betrag: x.saldo }));
  }

  // Neue Stände ersetzen alle, die in ihrem Zeitraum liegen.
  function zusammen(alt, neu) {
    if (!neu.length) return alt || [];
    const [von, bis] = [neu[0].datum, neu[neu.length - 1].datum];
    return [...(alt || []).filter((s) => s.datum < von || s.datum > bis), ...neu].sort((a, b) => (a.datum < b.datum ? -1 : 1));
  }

  // null, solange kein Stand bekannt ist. ab: So weit zurück reicht der Verlauf mindestens. Vor den
  // ersten Daten des Kontos (belegtAb) gilt der Stand vor seiner ersten Buchung.
  function verlauf(konto, umsaetze, ab) {
    const staende = konto.staende || [];
    if (!staende.length) return null;
    const jeTag = new Map();
    for (const t of umsaetze) if (t.accountId === konto.id) jeTag.set(t.date, (jeTag.get(t.date) || 0) + cent(t.amount));
    let summe = 0;
    const tage = [...jeTag.keys()].sort().map((datum) => ({ datum, summe: (summe += jeTag.get(datum)) }));
    const summeBis = (d) => {
      let [a, b] = [0, tage.length];
      while (a < b) { const m = (a + b) >> 1; if (tage[m].datum <= d) a = m + 1; else b = m; }
      return a ? tage[a - 1].summe : 0;
    };
    // Abstand zwischen bekanntem Stand und Summe der Umsätze. Fehlt nichts, ist er überall gleich.
    const anker = staende.map((s) => ({ datum: s.datum, versatz: cent(s.betrag) - summeBis(s.datum) }));
    const am = (d) => (summeBis(d) + (anker.find((x) => x.datum >= d) || anker[anker.length - 1]).versatz) / 100;
    const alle = [...tage.map((t) => t.datum), ...staende.map((s) => s.datum)].sort();
    return {
      von: ab && ab < alle[0] ? ab : alle[0],
      belegtAb: alle[0],
      bis: alle[alle.length - 1],
      am, // Stand am Ende eines Tages
      // Hier passen die Stände nicht zu den Umsätzen dazwischen
      luecken: anker.slice(1).map((x, i) => ({ von: anker[i].datum, bis: x.datum, betrag: (x.versatz - anker[i].versatz) / 100 })).filter((x) => x.betrag)
    };
  }

  // Summe mehrerer Verläufe (mit name). Sie beginnt mit dem ersten Konto. Für die anderen gilt bis zu
  // ihren ersten Daten der Stand davor und nach ihren letzten Daten der letzte bekannte weiter, denn
  // die Konten sind verschieden weit importiert.
  function gesamt(verlaeufe) {
    return {
      von: verlaeufe.map((v) => v.von).sort()[0],
      belegtAb: verlaeufe.map((v) => v.belegtAb).sort().pop(),
      teile: verlaeufe,
      bis: verlaeufe.map((v) => v.bis).sort().pop(),
      am: (d) => verlaeufe.reduce((s, v) => s + cent(v.am(d)), 0) / 100,
      luecken: verlaeufe.flatMap((v) => v.luecken.map((l) => ({ ...l, name: v.name })))
    };
  }

  return { ausDatei, zusammen, verlauf, gesamt };
})();
