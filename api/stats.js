import { readStats } from '../server/store.js';

// Anonymous usage totals for the home page. Cached briefly at the edge, so a
// busy home page reads Redis a few times a minute at most.
export default async function handler(_req, res) {
  res.setHeader('Content-Type', 'application/json');
  const stats = await readStats();
  if (!stats) {
    res.statusCode = 503;
    res.setHeader('Cache-Control', 'no-store');
    return res.end('{"error":"unavailable"}');
  }
  res.setHeader('Cache-Control', 'public, s-maxage=20, stale-while-revalidate=120');
  res.end(JSON.stringify(stats));
}
