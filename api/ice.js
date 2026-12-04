import { iceServers } from '../server/config.js';

export default async function handler(_req, res) {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify({ iceServers: await iceServers() }));
}
