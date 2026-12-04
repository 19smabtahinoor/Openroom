// Openroom Pro: bought outside the app, switched on by the owner in Clerk
// (see server/pro.js). The server makes the real check; this is for display.
// The paywall is off for now, so the whiteboard and AI notes are free and the
// site doesn't show Pro or pricing. Set VITE_PRO_PAYWALL=true (and
// PRO_PAYWALL=true on the server) to bring it back.
export const PAYWALL = import.meta.env.VITE_PRO_PAYWALL === 'true';

export const PRO_URL = 'https://www.supportkori.com/smabtahinoor/extras/openroom-1-month-pro-oudp';
export const PRO_PRICE = '৳249';
export const PRO_PERIOD = 'month';

/** When Pro ends (ms), Infinity, or 0, from a Clerk user's public metadata. */
export function proUntil(meta) {
  if (meta?.pro === true) return Infinity;
  const raw = `${meta?.proUntil ?? ''}`.trim();
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return 0;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? t + 86_400_000 : t;
}
