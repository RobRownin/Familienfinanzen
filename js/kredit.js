// Annuitätendarlehen (Hauskredit): Tilgungsplan, Restschuld an jedem Tag, Vergleich mit Sondertilgungen.
// Ein Kredit: { id, name, summe, auszahlung, ersteRate, zins, rate, bindung, frei, sonder, staende }
//   zins: Sollzins in % pro Jahr. rate: € im Monat. bindung: Ende der Zinsbindung, leer = unbekannt
//   frei: kostenlose Sondertilgung pro Jahr in % der Kreditsumme, null = unbekannt
//   sonder:  [{ datum, betrag }]
//   staende: [{ datum, rest }], Restschuld laut Bank am Ende des Tages. Ab da rechnet der Plan damit weiter
// Zinsen wie bei Banken üblich: jeder Monat zählt 30 Tage, das Jahr 360. Die Rate bleibt gleich, eine
// Sondertilgung verkürzt die Laufzeit. Zinsen bis einen Monat vor der ersten Rate gelten als extra bezahlt.
window.Kredit = (function () {
  const cent = (v) => Math.round((v + Number.EPSILON) * 100) / 100;
  const teile = (d) => d.split('-').map(Number);
  const tageIm = (j, m) => new Date(Date.UTC(j, m, 0)).getUTCDate();
  const text = (j, m, t) => `${j}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}`;
  // Zinstage seit dem Jahr 0. Der letzte Februartag zählt wie der 30.
  function zinstag(d) {
    const [j, m, t] = teile(d);
    return j * 360 + m * 30 + (m === 2 && t === tageIm(j, 2) ? 30 : Math.min(t, 30));
  }
  // Derselbe Tag n Monate später, höchstens der letzte des Monats
  function plusMonate(d, n) {
    const [j, m, t] = teile(d);
    const x = j * 12 + m - 1 + n;
    const [nj, nm] = [Math.floor(x / 12), (x % 12) + 1];
    return text(nj, nm, Math.min(t, tageIm(nj, nm)));
  }
  const monate = (von, bis) => { const [a, b] = [teile(von), teile(bis)]; return (b[0] - a[0]) * 12 + b[1] - a[1]; };

  const rateAus = (summe, zins, tilgung) => cent((summe * (zins + tilgung)) / 1200);
  const tilgungAus = (summe, zins, rate) => (rate * 1200) / summe - zins;

  const MAX_RATEN = 1200; // 100 Jahre
  // Der ganze Plan. dazu: { sonder: weitere Sondertilgungen, rate, ab }, rate gilt nach dem Tag ab.
  // zeilen: { datum, art: 'rate' | 'sonder' | 'stand', betrag, zins, tilgung, rest }
  // ende: Tag, an dem alles bezahlt ist, leer, wenn die Rate dafür nicht reicht
  function plan(k, dazu = {}) {
    const extras = [
      ...[...(k.sonder || []), ...(dazu.sonder || [])].map((s) => ({ ...s, art: 'sonder' })),
      ...(k.staende || []).map((s) => ({ ...s, art: 'stand' }))
    ].sort((a, b) => (a.datum === b.datum ? (a.art < b.art ? -1 : a.art > b.art ? 1 : 0) : a.datum < b.datum ? -1 : 1));
    const zeilen = [];
    const einenDavor = plusMonate(k.ersteRate, -1);
    let letzter = zinstag(k.auszahlung > einenDavor ? k.auszahlung : einenDavor);
    let rest = k.summe;
    let offen = 0; // Zinsen seit der letzten Rate
    const verzinsen = (tag) => { if (tag > letzter) { offen += (rest * k.zins * (tag - letzter)) / 36000; letzter = tag; } };
    const fertig = (ende) => ({ zeilen, ende });
    let e = 0;
    for (let n = 0; n < MAX_RATEN; n++) {
      const datum = plusMonate(k.ersteRate, n);
      for (; e < extras.length && extras[e].datum < datum; e++) {
        const x = extras[e];
        verzinsen(zinstag(x.datum));
        if (x.art === 'stand') {
          zeilen.push({ datum: x.datum, art: 'stand', betrag: 0, zins: 0, tilgung: 0, abweichung: cent(x.rest - rest), rest: x.rest });
          rest = x.rest;
          if (!rest) return fertig(x.datum);
          continue;
        }
        const tilgung = Math.min(cent(x.betrag), rest);
        rest = cent(rest - tilgung);
        const zins = rest ? 0 : cent(offen); // mit dem letzten Euro werden auch die Zinsen fällig
        zeilen.push({ datum: x.datum, art: 'sonder', betrag: cent(tilgung + zins), zins, tilgung, rest });
        if (!rest) return fertig(x.datum);
      }
      // Von Monat zu Monat sind es immer 30 Tage, auch von Ende Februar zum 29. März
      const [j, m] = teile(datum);
      verzinsen(j * 360 + m * 30 + Math.min(teile(k.ersteRate)[2], 30));
      const zins = cent(offen);
      offen = 0;
      const rate = dazu.rate && datum > dazu.ab ? dazu.rate : k.rate;
      const tilgung = Math.min(cent(rate - zins), rest);
      if (tilgung <= 0 && e >= extras.length && !(dazu.rate && datum <= dazu.ab)) return fertig('');
      rest = cent(rest - tilgung);
      zeilen.push({ datum, art: 'rate', betrag: cent(tilgung + zins), zins, tilgung, rest });
      if (rest <= 0) return fertig(datum);
    }
    return fertig('');
  }

  // Restschuld am Ende des Tages
  function rest(k, p, datum) {
    let wert = k.summe;
    for (const z of p.zeilen) { if (z.datum > datum) break; wert = z.rest; }
    return wert;
  }
  // nach dem Tag von bis einschließlich bis, beide dürfen leer sein
  const zwischen = (p, von, bis) => p.zeilen.filter((z) => (!von || z.datum > von) && (!bis || z.datum <= bis));
  const summe = (zeilen, feld) => cent(zeilen.reduce((a, z) => a + z[feld], 0));

  // Je Jahr eine Zeile, sonder steckt nicht in tilgung
  function jahre(p) {
    const je = new Map();
    for (const z of p.zeilen) {
      const j = z.datum.slice(0, 4);
      if (!je.has(j)) je.set(j, { jahr: j, zins: 0, tilgung: 0, sonder: 0, rest: 0, zeilen: [] });
      const x = je.get(j);
      x.zins += z.zins;
      x[z.art === 'sonder' ? 'sonder' : 'tilgung'] += z.tilgung;
      x.rest = z.rest;
      x.zeilen.push(z);
    }
    return [...je.values()];
  }

  // Jeden Jahrestag dieselbe Sondertilgung, so lange der Kredit längstens laufen kann
  const jaehrlich = (datum, betrag) => Array.from({ length: 60 }, (_, i) => ({ datum: plusMonate(datum, i * 12), betrag }));

  // Kalenderjahre, in denen mehr sondergetilgt wird, als kostenlos erlaubt ist: [{ jahr, betrag }]
  function ueberFrei(k, p) {
    if (k.frei === null || k.frei === undefined) return [];
    return jahre(p).filter((j) => cent(j.sonder) > cent((k.summe * k.frei) / 100)).map((j) => ({ jahr: j.jahr, betrag: cent(j.sonder) }));
  }

  // Erster Tag der Rente: der Monatserste, nachdem das Alter erreicht ist. Wer am Ersten geboren ist,
  // hat es schon am Tag davor erreicht. person: { geburt, jahre, monate }
  function renteAb({ geburt, jahre: j, monate: m }) {
    const d = plusMonate(geburt, j * 12 + (m || 0));
    return d.endsWith('-01') ? d : `${plusMonate(`${d.slice(0, 7)}-01`, 1)}`;
  }

  return { renteAb, plan, rest, zwischen, summe, jahre, jaehrlich, ueberFrei, rateAus, tilgungAus, plusMonate, monate, cent };
})();
