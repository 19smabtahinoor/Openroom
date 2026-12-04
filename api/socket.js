// Vercel Function: the meeting signaling socket (Socket.IO over WebSocket).
// Vercel closes a WebSocket when the function reaches its maximum duration
// (300 s on Hobby), so clients are told to move to a fresh connection a bit
// before that. Rooms live in Redis (REDIS_URL) so every instance shares them.
import http from 'node:http';
import { attachSignaling, SOCKET_PATH } from '../server/core.js';

const server = http.createServer((req, res) => {
  if (!res.headersSent) res.end('Openroom meeting server');
});

await attachSignaling(server, { rotateAfter: 240_000 });

// Accept the Socket.IO path whether or not the platform keeps the /api/socket prefix.
const fix = (req) => {
  if (req.url?.startsWith('/socket.io')) req.url = SOCKET_PATH.replace(/\/socket\.io$/, '') + req.url;
};
server.prependListener('request', fix);
server.prependListener('upgrade', fix);

export default server;
