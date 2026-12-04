// Where the Openroom signaling server lives. Leave empty when the same server
// serves the site (npm start). Set it when the site is hosted separately,
// e.g. on Vercel: VITE_SIGNAL_URL=https://openroom-server.onrender.com
export const SIGNAL_URL = (import.meta.env.VITE_SIGNAL_URL || '').replace(/\/+$/, '');
