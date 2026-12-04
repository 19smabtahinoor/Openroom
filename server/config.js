// Settings shared by the local server and the Vercel functions.

export const redisUrl = () => process.env.REDIS_URL || process.env.KV_URL || '';

export const authEnabled = () => !!process.env.CLERK_SECRET_KEY;

// TURN credentials from a provider's API are cached for a while, so joining a
// meeting doesn't wait on (or pay for) an API call every time.
const cache = new Map(); // provider -> { until, servers }
async function cached(name, maxAgeMs, load) {
  const hit = cache.get(name);
  if (hit && hit.until > Date.now()) return hit.servers;
  try {
    const servers = await load();
    cache.set(name, { until: Date.now() + maxAgeMs, servers });
    return servers;
  } catch (e) {
    console.warn(`[ice] ${name} TURN credentials unavailable:`, e?.message || e);
    return hit?.servers || []; // an older answer beats none
  }
}

// Cloudflare Realtime TURN. Credentials live 24 h; we hand out ones that are at
// most 4 h old, so they stay valid for at least 20 h of calling.
function cloudflareTurn() {
  const id = process.env.CLOUDFLARE_TURN_KEY_ID;
  const secret = process.env.CLOUDFLARE_TURN_KEY_SECRET || process.env.CLOUDFLARE_TURN_KEY_API_TOKEN;
  if (!id || !secret) return [];
  return cached('cloudflare', 4 * 3600_000, async () => {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(id)}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: 86400 }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Cloudflare returned ${r.status}`);
    const { iceServers } = await r.json();
    // Browsers can't use port 53, and waiting for it only slows connecting down.
    return [].concat(iceServers || []).map((x) => ({ ...x, urls: [].concat(x.urls).filter((u) => !/:53(\?|$)/.test(u)) }));
  });
}

function meteredTurn() {
  const apiKey = process.env.METERED_TURN_API_KEY;
  const domain = process.env.METERED_TURN_DOMAIN;
  if (!apiKey || !domain) return [];
  return cached('metered', 3600_000, async () => {
    const host = domain.replace(/^https?:\/\//, '').replace(/\/$/, '');
    const r = await fetch(`https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Metered returned ${r.status}`);
    const relay = await r.json();
    if (!Array.isArray(relay)) throw new Error('unexpected response');
    return relay;
  });
}

export const turnConfigured = () =>
  !!(
    process.env.TURN_URLS ||
    (process.env.CLOUDFLARE_TURN_KEY_ID && (process.env.CLOUDFLARE_TURN_KEY_SECRET || process.env.CLOUDFLARE_TURN_KEY_API_TOKEN)) ||
    (process.env.METERED_TURN_API_KEY && process.env.METERED_TURN_DOMAIN)
  );

export async function iceServers() {
  const stun = (process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const list = [{ urls: stun }];
  if (process.env.TURN_URLS) {
    list.push({
      urls: process.env.TURN_URLS.split(',').map((s) => s.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME || '',
      credential: process.env.TURN_CREDENTIAL || '',
    });
  }
  const [cf, metered] = await Promise.all([cloudflareTurn(), meteredTurn()]);
  list.push(...cf, ...metered);
  return list;
}

export function health() {
  return {
    ok: true,
    authEnabled: authEnabled(),
    guestAccess: true,
    turnConfigured: turnConfigured(),
    store: redisUrl() ? 'redis' : 'memory',
    aiNotes: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
  };
}
