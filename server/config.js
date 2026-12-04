// Settings shared by the local server and the Vercel functions.

export const redisUrl = () => process.env.REDIS_URL || process.env.KV_URL || '';

export const authEnabled = () => !!process.env.CLERK_SECRET_KEY;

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

  const apiKey = process.env.METERED_TURN_API_KEY;
  const domain = process.env.METERED_TURN_DOMAIN;
  if (apiKey && domain) {
    try {
      const host = domain.replace(/^https?:\/\//, '').replace(/\/$/, '');
      const response = await fetch(
        `https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(apiKey)}`,
        { signal: AbortSignal.timeout(8000) },
      );
      if (!response.ok) throw new Error(`TURN credential service returned ${response.status}`);
      const relay = await response.json();
      if (Array.isArray(relay)) list.push(...relay);
      else console.warn('[ice] TURN credential service returned an invalid response');
    } catch (e) {
      console.warn('[ice] TURN credentials unavailable:', e?.message || e);
    }
  }

  return list;
}

export function health() {
  return {
    ok: true,
    authEnabled: authEnabled(),
    guestAccess: true,
    turnConfigured: !!(process.env.TURN_URLS || (process.env.METERED_TURN_API_KEY && process.env.METERED_TURN_DOMAIN)),
    store: redisUrl() ? 'redis' : 'memory',
  };
}
