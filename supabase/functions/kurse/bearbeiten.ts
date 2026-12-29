// Holt Schlusskurse von EODHD für die Seite „Depot“. EODHD erlaubt keinen Abruf direkt aus dem Browser, deshalb dieser Umweg.
// Nutzen können sie nur eingeloggte Mitglieder. ISINs und Schlüssel werden nur durchgereicht, nicht gespeichert und nicht protokolliert.
// Anfrage: { schluessel, isins: [...] }. Antwort: { treffer: { ISIN: [{ boerse, waehrung, kurs, datum }] }, wechsel, fehler }
// In isins darf auch ein Kryptowert stehen, z. B. BTC-USD. Sein Kurs kommt aus einer anderen Abfrage.
// wechsel: { datum, kurse: { USD: 1.07, … } }, Referenzkurse der EZB für einen Euro, null, wenn sie nicht zu haben sind.
// fehler: null | 'schluessel' | 'limit' | 'dienst'. treffer enthält auch dann, was bis dahin geholt wurde.
const APP = 'https://robrownin.github.io';
const HOECHSTENS = 20; // Abrufe pro Tag im Gratis-Tarif, einer je ISIN

const kopf = {
  'Access-Control-Allow-Origin': APP,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
  Vary: 'Origin'
};
const antwort = (status: number, inhalt: unknown) => new Response(JSON.stringify(inhalt), { status, headers: kopf });

// Die Datenbank entscheidet: „mitglieder“ liefert nur Mitgliedern Zeilen (Row Level Security, sql/001_grundtabellen.sql).
async function istMitglied(req: Request): Promise<boolean> {
  const [anmeldung, apikey] = [req.headers.get('Authorization'), req.headers.get('apikey')];
  if (!anmeldung || !apikey) return false;
  const res = await fetch(`${Deno.env.get('SUPABASE_URL')}/rest/v1/mitglieder?select=user_id&limit=1`, { headers: { Authorization: anmeldung, apikey } });
  if (!res.ok) { await res.body?.cancel(); return false; }
  const zeilen = await res.json();
  return Array.isArray(zeilen) && zeilen.length > 0;
}

type Treffer = { boerse: string; waehrung: string; kurs: number; datum: string };

async function suchen(isin: string, schluessel: string): Promise<Treffer[] | 'schluessel' | 'limit' | 'dienst'> {
  try {
    const res = await fetch(`https://eodhd.com/api/search/${isin}?api_token=${encodeURIComponent(schluessel)}&fmt=json&limit=50`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      await res.body?.cancel();
      return res.status === 401 || res.status === 403 ? 'schluessel' : res.status === 402 || res.status === 429 ? 'limit' : 'dienst';
    }
    const liste = await res.json();
    if (!Array.isArray(liste)) return 'dienst';
    // Bei US-Aktien ist das Feld ISIN leer, obwohl die Suche über die ISIN sie findet. Nur eine andere ISIN schließt aus.
    return liste
      .filter((x) => (x.ISIN === isin || !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(x.ISIN ?? '')) && Number(x.previousClose) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(x.previousCloseDate))
      .map((x) => ({ boerse: String(x.Exchange), waehrung: String(x.Currency), kurs: Number(x.previousClose), datum: x.previousCloseDate }));
  } catch {
    return 'dienst';
  }
}

const KRYPTO = /^[A-Z]{2,6}\d{0,5}-USD$/; // manche mit Nummer, z. B. POL28321-USD

// Krypto wird rund um die Uhr gehandelt, der heutige Tag (UTC) ist deshalb noch nicht fertig.
async function krypto(name: string, schluessel: string): Promise<Treffer[] | 'limit' | 'dienst'> {
  const tag = (vor: number) => new Date(Date.now() - vor * 86400000).toISOString().slice(0, 10);
  try {
    const res = await fetch(`https://eodhd.com/api/eod/${name}.CC?api_token=${encodeURIComponent(schluessel)}&fmt=json&from=${tag(7)}&to=${tag(1)}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) {
      await res.body?.cancel();
      return res.status === 402 || res.status === 429 ? 'limit' : res.status < 500 ? [] : 'dienst';
    }
    const liste = await res.json();
    if (!Array.isArray(liste)) return 'dienst';
    return liste.filter((x) => Number(x.close) > 0).slice(-1).map((x) => ({ boerse: 'CC', waehrung: 'USD', kurs: Number(x.close), datum: x.date }));
  } catch {
    return 'dienst';
  }
}

async function ezbKurse(): Promise<{ datum: string; kurse: Record<string, number> } | null> {
  try {
    const res = await fetch('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml', { signal: AbortSignal.timeout(10000) });
    if (!res.ok) { await res.body?.cancel(); return null; }
    const xml = await res.text();
    const datum = xml.match(/time=['"](\d{4}-\d{2}-\d{2})['"]/)?.[1];
    const kurse = Object.fromEntries([...xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)].map((m) => [m[1], Number(m[2])]));
    return datum && kurse.USD > 0 ? { datum, kurse } : null;
  } catch {
    return null;
  }
}

export async function bearbeiten(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: kopf });
  if (req.method !== 'POST') return antwort(405, { error: 'Nur POST.' });
  if (!await istMitglied(req)) return antwort(403, { code: '42501' });

  const { schluessel, isins } = (await req.json().catch(() => null)) ?? {};
  const gueltig = typeof schluessel === 'string' && /^[\w.-]{5,100}$/.test(schluessel) && Array.isArray(isins)
    && isins.length > 0 && isins.length <= HOECHSTENS && isins.every((i) => typeof i === 'string' && (/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(i) || KRYPTO.test(i)));
  if (!gueltig) return antwort(400, { code: 'anfrage' });

  const treffer: Record<string, Treffer[]> = {};
  let fehler: string | null = null;
  const offen = [...new Set(isins as string[])];
  const ezb = ezbKurse();
  await Promise.all([1, 2, 3, 4].map(async () => {
    for (let isin = offen.shift(); isin && !fehler; isin = offen.shift()) {
      const r = await (KRYPTO.test(isin) ? krypto : suchen)(isin, schluessel);
      if (typeof r === 'string') fehler = r; else treffer[isin] = r;
    }
  }));
  return antwort(200, { treffer, wechsel: await ezb, fehler });
}
