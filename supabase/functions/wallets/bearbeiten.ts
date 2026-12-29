// Holt den Bestand öffentlicher Wallet-Adressen von Zerion für „Krypto“ auf der Seite „Depot“.
// Nutzen können sie nur eingeloggte Mitglieder. Adressen und Schlüssel werden nur durchgereicht, nicht gespeichert und nicht protokolliert.
// Anfrage: { schluessel, adressen: [...] }. Antwort: { bestaende: { Adresse: [{ id, name, symbol, netz, stueck, kurs, wert }] }, fehler }
// kurs und wert in Euro, null ohne Kurs. Nur was direkt im Wallet liegt, ohne Staking und DeFi. Spam filtert Zerion.
// fehler: null | 'schluessel' | 'limit' | 'dienst' | 'spaeter' | 'adresse'. bestaende enthält auch dann, was bis dahin geholt wurde.
const APP = 'https://robrownin.github.io';
const HOECHSTENS = 10; // Wallets je Anfrage
const ADRESSE = /^(0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44})$/; // Ethereum, Polygon usw. oder Solana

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

type Coin = { id: string; name: string; symbol: string; netz: string; stueck: number; kurs: number | null; wert: number | null };
const zahl = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

async function bestand(adresse: string, schluessel: string): Promise<Coin[] | string> {
  const url = `https://api.zerion.io/v1/wallets/${adresse}/positions/?filter[positions]=only_simple&filter[trash]=only_non_trash&currency=eur&sort=value`;
  try {
    for (let versuch = 1; ; versuch++) {
      const res = await fetch(url, { headers: { Authorization: `Basic ${btoa(`${schluessel}:`)}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
      if (res.ok) {
        const { data } = await res.json();
        if (!Array.isArray(data)) return 'dienst';
        return data
          .filter((x) => x.attributes?.flags?.displayable !== false && Number(x.attributes?.quantity?.float) > 0)
          .map(({ id, attributes: a, relationships: r }) => ({
            id: String(id), name: String(a.fungible_info?.name ?? a.name ?? ''), symbol: String(a.fungible_info?.symbol ?? ''),
            netz: String(r?.chain?.data?.id ?? ''), stueck: Number(a.quantity.float), kurs: zahl(a.price), wert: zahl(a.value)
          }));
      }
      await res.body?.cancel();
      // 503: Zerion stellt die Daten für ein neues Wallet erst zusammen und nennt die Wartezeit.
      if (res.status === 503 && versuch < 4) { await new Promise((ok) => setTimeout(ok, Math.min(5, Number(res.headers.get('Retry-After')) || 2) * 1000)); continue; }
      return ({ 400: 'adresse', 401: 'schluessel', 403: 'schluessel', 429: 'limit', 503: 'spaeter' } as Record<number, string>)[res.status] ?? 'dienst';
    }
  } catch {
    return 'dienst';
  }
}

export async function bearbeiten(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: kopf });
  if (req.method !== 'POST') return antwort(405, { error: 'Nur POST.' });
  if (!await istMitglied(req)) return antwort(403, { code: '42501' });

  const { schluessel, adressen } = (await req.json().catch(() => null)) ?? {};
  const gueltig = typeof schluessel === 'string' && /^[\w.-]{5,200}$/.test(schluessel) && Array.isArray(adressen)
    && adressen.length > 0 && adressen.length <= HOECHSTENS && adressen.every((a) => typeof a === 'string' && ADRESSE.test(a));
  if (!gueltig) return antwort(400, { code: 'anfrage' });

  // Nacheinander, im Gratis-Tarif sind nur drei Abfragen pro Sekunde erlaubt.
  const bestaende: Record<string, Coin[]> = {};
  let fehler: string | null = null;
  for (const adresse of new Set(adressen as string[])) {
    const r = await bestand(adresse, schluessel);
    if (typeof r !== 'string') { bestaende[adresse] = r; continue; }
    fehler = r;
    if (r === 'schluessel' || r === 'limit') break; // trifft auch alle weiteren
  }
  return antwort(200, { bestaende, fehler });
}
