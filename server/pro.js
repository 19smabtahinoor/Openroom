/*
 * Openroom Pro (249 BDT a month, bought through the link on the home page).
 *
 * Payment happens outside Openroom, so the owner turns Pro on by hand: in the
 * Clerk dashboard, open the buyer's user and set Public metadata to
 *   { "proUntil": "2027-01-31" }   Pro through that day
 *   { "pro": true }                Pro with no end date
 * The server reads it when someone joins a meeting, so it can't be faked.
 *
 * The paywall is off for now: everyone gets the whiteboard and AI notes. Set
 * PRO_PAYWALL=true (and VITE_PRO_PAYWALL=true for the website) to require Pro.
 */
export const paywall = () => process.env.PRO_PAYWALL === 'true';

/** When Pro ends for a Clerk user's public metadata: ms, 'forever', or 0. */
export function proUntil(meta) {
  if (meta?.pro === true) return 'forever';
  const raw = `${meta?.proUntil ?? ''}`.trim();
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return 0;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? t + 86_400_000 : t; // a plain date means through that day
}

export const isPro = (p) =>
  !!p && (!paywall() || p.proUntil === 'forever' || Number(p.proUntil) > Date.now());
