// Settings shared by the local server and the Vercel functions.

export const redisUrl = () => process.env.REDIS_URL || process.env.KV_URL || '';

export const authEnabled = () => !!process.env.CLERK_SECRET_KEY;

export function iceServers() {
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
  return list;
}

export function health() {
  return { ok: true, authEnabled: authEnabled(), guestAccess: true, store: redisUrl() ? 'redis' : 'memory' };
}
