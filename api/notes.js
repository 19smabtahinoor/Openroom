import { summarize } from '../server/notes.js';

async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = typeof req.body === 'string' ? req.body : '';
  if (!raw) {
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 10_000) return null;
    }
  }
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

// Writes a meeting's AI summary (see server/notes.js).
export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.statusCode = 405;
    return res.end('{"error":"Use POST"}');
  }
  const [status, body] = await summarize((await readJson(req)) || {});
  res.statusCode = status;
  res.end(JSON.stringify(body));
}
