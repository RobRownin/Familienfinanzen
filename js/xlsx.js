// Liest das erste Tabellenblatt einer Excel-Datei (.xlsx) als CSV-Text mit Komma. Läuft nur im Browser.
// Gebraucht wird es, weil manche Handys eine CSV-Datei nur als Excel-Datei speichern.
window.Xlsx = (function () {
  const FEHLER = 'Die Excel-Datei ist nicht lesbar. Bitte noch einmal speichern oder die CSV-Datei nehmen.';
  const istXlsx = (bytes) => bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4;

  // Eine xlsx-Datei ist ein ZIP-Archiv mit XML-Dateien. Liefert Name -> Funktion, die den Text entpackt.
  function archiv(bytes) {
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let ende = bytes.length - 22;
    while (ende >= 0 && v.getUint32(ende, true) !== 0x06054b50) ende--;
    if (ende < 0) throw new Error(FEHLER);
    const dateien = new Map();
    for (let i = 0, p = v.getUint32(ende + 16, true); i < v.getUint16(ende + 10, true); i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error(FEHLER);
      const [art, groesse, name, extra, kommentar, ort] = [v.getUint16(p + 10, true), v.getUint32(p + 20, true), v.getUint16(p + 28, true), v.getUint16(p + 30, true), v.getUint16(p + 32, true), v.getUint32(p + 42, true)];
      dateien.set(new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + name)), async () => {
        const start = ort + 30 + v.getUint16(ort + 26, true) + v.getUint16(ort + 28, true);
        const roh = new Blob([bytes.subarray(start, start + groesse)]);
        return new Response(art === 8 ? roh.stream().pipeThrough(new DecompressionStream('deflate-raw')) : roh).text();
      });
      p += 46 + name + extra + kommentar;
    }
    return dateien;
  }

  const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
  const alle = (el, name) => [...el.getElementsByTagNameNS('*', name)];
  // Text einer Zelle, ohne Aussprachehilfen (rPh)
  const text = (el) => alle(el, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');
  // „C7“ -> 2
  const spalte = (ort) => [...ort.replace(/\d/g, '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

  async function zeilen(bytes) {
    const dateien = archiv(bytes);
    const blatt = [...dateien.keys()].filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))[0];
    if (!blatt) throw new Error(FEHLER);
    const texte = dateien.has('xl/sharedStrings.xml') ? alle(xml(await dateien.get('xl/sharedStrings.xml')()), 'si').map(text) : [];
    return alle(xml(await dateien.get(blatt)()), 'row').map((row) => {
      const zeile = [];
      alle(row, 'c').forEach((c, i) => {
        const wert = (alle(c, 'v')[0] || { textContent: '' }).textContent;
        const art = c.getAttribute('t');
        zeile[c.hasAttribute('r') ? spalte(c.getAttribute('r')) : i] = art === 's' ? texte[Number(wert)] || '' : art === 'inlineStr' ? text(c) : wert;
      });
      return Array.from(zeile, (x) => x ?? '');
    });
  }

  // Steht die ganze CSV-Zeile in der ersten Spalte, kommt sie unverändert zurück. Hat das Handy dabei an
  // Semikolons in einem Text getrennt, werden sie wieder eingesetzt.
  async function alsCsv(bytes) {
    let z;
    try { z = await zeilen(bytes); } catch (e) { throw new Error(FEHLER); }
    const kopf = z.find((f) => f.some(Boolean)) || [];
    if (/;/.test(kopf[0] || '')) return z.map((f) => f.join(',')).join('\n'); // CSV mit Semikolon, getrennt am Dezimalkomma
    if (/,/.test(kopf[0] || '')) return z.map((f) => f.join(';')).join('\n');
    return z.map((f) => f.map((x) => `"${x.replace(/"/g, '""')}"`).join(',')).join('\n');
  }

  return { istXlsx, alsCsv };
})();
