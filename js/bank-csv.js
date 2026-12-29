// Liest Umsatz-CSVs der Bank. Läuft nur im Browser, die Datei wird nirgends hingeschickt.
// Bisher: ING Girokonto ("Umsatzanzeige").
// Was die Import-Knöpfe annehmen. Manche Handys speichern eine CSV-Datei nur als xlsx, siehe xlsx.js.
window.DATEI_ARTEN = '.csv,text/csv,text/plain,.xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
window.BankCsv = (function () {
  // Ältere Exporte der Bank sind nicht UTF-8, sondern Windows-1252.
  function dekodieren(bytes) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
  }

  function zeilen(text, trenner = ';') {
    const alle = [];
    let zeile = [], feld = '', inQuotes = false;
    const feldEnde = () => { zeile.push(feld.trim()); feld = ''; };
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c !== '"') feld += c;
        else if (text[i + 1] === '"') { feld += '"'; i++; } else inQuotes = false;
      } else if (c === '"' && !feld) inQuotes = true;
      else if (c === trenner) feldEnde();
      else if (c === '\n') { feldEnde(); alle.push(zeile); zeile = []; }
      else feld += c;
    }
    feldEnde();
    alle.push(zeile);
    return alle;
  }

  function datum(s) {
    const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/.exec(s);
    if (!m) return null;
    const iso = `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    const d = new Date(iso + 'T00:00:00Z');
    return !isNaN(d) && d.toISOString().slice(0, 10) === iso ? iso : null;
  }

  function betrag(s) {
    return /^[+-]?(\d+|\d{1,3}(\.\d{3})+)(,\d{1,2})?$/.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : null;
  }

  const ohneLeer = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');

  // Bei PayPal steht der Händler im Verwendungszweck: ". Händler, Ihr Einkauf bei Händler/ABBUCHUNG …".
  // Die Bank fügt dort beim Umbruch Leerzeichen mitten im Wort ein ("Einkau f").
  const locker = (s) => [...s.replace(/ /g, '')].join('\\s*');
  const PAYPAL = new RegExp(`^(.*?),?\\s*${locker('Ihr Einkauf bei')}\\s*(.*?)\\s*(?:/?\\s*${locker('ABBUCHUNG VOM PAYPAL')}.*)?$`, 'i');
  function paypalHaendler(zweck) {
    const m = PAYPAL.exec(zweck);
    if (!m) return null;
    const vorn = m[1].replace(/^(?:.*\s)?\.\s+/, '').trim();
    const hinten = m[2];
    if (!hinten) return vorn || null;
    // Der Name steht zweimal da. Leerzeichen, die nur in einer Fassung stehen, sind Umbrüche.
    if (ohneLeer(vorn) === ohneLeer(hinten)) return window.Rules.ohneUmbruch([vorn, hinten]);
    // Vorn stehen sonst noch Nummern, oder hinten ist der Name abgeschnitten.
    return m[1] !== vorn && ohneLeer(vorn).startsWith(ohneLeer(hinten)) ? vorn : hinten;
  }

  function lesen(text) {
    const z = zeilen(text.replace(/^\ufeff/, ''));
    const kopfNr = z.findIndex((f) => f[0] === 'Buchung' && f.includes('Verwendungszweck') && f.includes('Betrag'));
    if (kopfNr < 0) throw new Error('Dieses Format kenne ich noch nicht. Bisher gehen der CSV-Export „Umsatzanzeige“ vom ING-Girokonto, die Transaktionsexporte von Trade Republic und Scalable Capital und die Amazon-Bestellungen („Order History.csv“).');
    const kopf = z[kopfNr];
    const angabe = (name) => (z.slice(0, kopfNr).find((f) => f[0] === name) || [])[1] || '';
    const spalte = (name) => kopf.indexOf(name);
    const sp = { partner: spalte('Auftraggeber/Empfänger'), art: spalte('Buchungstext'), zweck: spalte('Verwendungszweck'), ref: spalte('Referenz'), betrag: spalte('Betrag'), saldo: spalte('Saldo') };
    if (sp.partner < 0) throw new Error('In der Datei fehlt die Spalte „Auftraggeber/Empfänger“.');

    const umsaetze = [];
    const unlesbar = []; // Zeilennummern
    const salden = []; // Kontostand nach jeder Buchung
    z.slice(kopfNr + 1).forEach((f, i) => {
      if (f.every((x) => !x)) return;
      const wert = (s) => (s < 0 ? '' : (f[s] || '').replace(/\s+/g, ' '));
      const date = datum(f[0]);
      const amount = betrag(wert(sp.betrag));
      // "Währung" gibt es zweimal, die zum Betrag steht direkt dahinter.
      const waehrung = kopf[sp.betrag + 1] === 'Währung' ? wert(sp.betrag + 1) : 'EUR';
      if (!date || amount === null || waehrung !== 'EUR') { unlesbar.push(kopfNr + i + 2); return; }
      salden.push({ date, amount, saldo: betrag(wert(sp.saldo)) });
      const partner = wert(sp.partner);
      const zweck = wert(sp.zweck);
      const haendler = /paypal/i.test(partner) ? paypalHaendler(zweck) : null;
      umsaetze.push({ date, amount, raw: haendler || partner || wert(sp.art) || 'Ohne Text', partner, buchungsart: wert(sp.art), zweck, ref: wert(sp.ref) });
    });
    if (!umsaetze.length) throw new Error('In der Datei stehen keine lesbaren Umsätze.');

    const bank = angabe('Bank') || 'ING';
    const name = angabe('Kontoname') || 'Girokonto';
    // Daran erkennt die App das Konto beim nächsten Import wieder.
    const kennung = [bank, name, ohneLeer(angabe('IBAN')).slice(-4)].join('|');
    return { konto: { name: `${bank} ${name}`, kennung }, umsaetze, unlesbar, staende: window.Kontostand.ausDatei(salden) };
  }

  const schluessel = (t) => [t.date, Math.round(t.amount * 100), ohneLeer(t.partner), ohneLeer(t.zweck), ohneLeer(t.ref)].join('|');

  // Nur was noch fehlt. Zwei echte gleiche Buchungen am selben Tag bleiben zwei.
  function neue(umsaetze, vorhandene) {
    const da = new Map();
    for (const t of vorhandene) da.set(schluessel(t), (da.get(schluessel(t)) || 0) + 1);
    return umsaetze.filter((t) => {
      const k = schluessel(t), n = da.get(k) || 0;
      if (n) da.set(k, n - 1);
      return !n;
    });
  }

  return { dekodieren, zeilen, lesen, neue };
})();
