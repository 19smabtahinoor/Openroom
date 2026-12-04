// Openroom server for local development and self-hosting (`npm start`):
// serves the built site, the small JSON API and the signaling socket.
// On Vercel the same pieces run as functions in /api instead.
import express from 'express';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

// Load .env.local / .env if present (never overrides real environment variables).
for (const f of ['.env.local', '.env']) {
  try {
    process.loadEnvFile?.(f);
  } catch {
    /* file not present */
  }
}

const { attachSignaling } = await import('./core.js');
const { health, iceServers } = await import('./config.js');
const { readStats } = await import('./store.js');
const { summarize } = await import('./notes.js');

const PORT = Number(process.env.PORT) || 3001;
const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

const app = express();
app.use('/api', (_req, res, next) => {
  res.set('Access-Control-Allow-Origin', '*');
  next();
});
app.get('/api/health', (_req, res) => res.json(health()));
app.get('/api/ice', async (_req, res) => res.json({ iceServers: await iceServers() }));
app.get('/api/stats', async (_req, res) => {
  const stats = await readStats();
  if (!stats) return res.status(503).json({ error: 'unavailable' });
  res.set('Cache-Control', 'public, max-age=20').json(stats);
});

app.post('/api/notes', express.json({ limit: '10kb' }), async (req, res) => {
  const [status, body] = await summarize(req.body || {});
  res.status(status).set('Cache-Control', 'no-store').json(body);
});

if (fs.existsSync(DIST)) {
  app.use(express.static(DIST));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api')) return next();
    res.sendFile(path.join(DIST, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => res.type('text').send('Openroom meeting server is running.'));
}

const server = createServer(app);
await attachSignaling(server, { rotateAfter: Number(process.env.ROTATE_MS) || 0 });

server.listen(PORT, () => {
  const h = health();
  console.log(`Openroom server listening on http://localhost:${PORT}`);
  console.log(h.authEnabled ? 'Google sign-in is available; guests can also join' : 'Guests can join (configure Clerk to enable Google sign-in)');
  console.log(`Rooms are kept in ${h.store}`);
  console.log(h.turnConfigured ? 'TURN relay is configured for restricted networks' : 'STUN only: configure TURN for restricted networks');
});
