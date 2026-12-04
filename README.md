# Openroom

Video meetings in the browser, with **no time limits**. A room stays open as long as anyone is in it, whether that's one person, two, or a group, all day.

Built with React + Vite on the front end and a small Node.js / Socket.IO signaling server. Audio and video go **peer-to-peer over WebRTC**, so the server never handles your media and has nothing to meter or cut off.

## Features

- **Home**: join with a code or link, start an instant meeting, create a link for later, schedule meetings on a week calendar (saved in your browser), recent meetings
- **Accounts**: optional Google sign-in through Clerk, with your name and photo shown in meetings
- **Noise cancellation**: Off / Standard / Strong (an extra filter chain plus an adaptive noise gate), with echo cancellation and automatic volume toggles
- **Lobby ("Ready to join?")**: camera preview, mic/camera toggles, mic level, device pickers (mic, speaker, camera), "who's in the call", "Join now", "Ask to join", "Present"
- **Missing devices handled**: no mic or camera, or a blocked one, shows a warning tooltip and you can still join, see and hear everyone
- **In the call**:
  - Auto / Tiled / Spotlight / Sidebar layouts, pin anyone, picture-in-picture self view in 1-on-1 calls
  - Active-speaker highlight, mute indicators, connection status per person
  - Screen sharing (Present now)
  - In-call chat with unread badge and message toasts
  - Reactions, raise hand
  - Live captions (Chrome/Edge speech recognition)
  - Device switching mid-call, settings dialog with mic meter and speaker test
  - Full screen, copy link, meeting details
- **Host controls**: Quick access on/off (knock-to-join with Admit / Deny), let everyone share screen / chat / react / unmute / use video, mute someone, remove someone, make someone host, lower all hands, end the meeting for everyone
- **Built for long calls**: screen wake lock, automatic ICE restart when the network blips, automatic rejoin when the server connection drops, a generous heartbeat so background tabs stay connected, and bitrate that adapts as more people join
- **Keyboard shortcuts**: `Ctrl+D` mic, `Ctrl+E` camera, `Ctrl+Alt+H` hand, `Ctrl+Alt+C` chat, `Ctrl+Alt+P` people, hold `Space` to talk while muted

## Run it locally

```bash
npm install
npm run dev
```

Open http://localhost:5173. Create a meeting, then open the same link in another tab or browser to join it as a second person.

## Production

```bash
npm run build
npm start          # serves the app + signaling on http://localhost:3001 (PORT to change)
```

### Deploying to Vercel

Everything runs on Vercel: the site, the small JSON API (`api/ice.js`, `api/health.js`) and the meeting server (`api/socket.js`, Socket.IO over Vercel's WebSocket support). `vercel.json` sets the build, gives the socket function its full 300-second duration, and sends every page route to `index.html`.

Two things make this work on Vercel:

- **Redis for room state.** People in the same meeting can be connected to different function instances, so rooms, presence and chat live in Redis. In your Vercel project open **Storage → Create Database → Upstash for Redis** (free plan), connect it to the project, and Vercel adds `REDIS_URL` (or `KV_URL`) for you. Without it, people may not see each other.
- **Seamless reconnects.** Vercel closes a WebSocket when the function hits its time limit (5 minutes on Hobby). Every 4 minutes the app opens a fresh connection, resumes the same participant on it and closes the old one, so calls carry on with no interruption. After a network drop it resumes the same way.

Environment variables in Vercel → Settings → Environment Variables:

| Variable | Value |
| --- | --- |
| `VITE_CLERK_PUBLISHABLE_KEY` | your `pk_live_…` key |
| `CLERK_SECRET_KEY` | your `sk_live_…` key (server only) |
| `REDIS_URL` | added by the Upstash integration |
| `CLOUDFLARE_TURN_KEY_ID` / `CLOUDFLARE_TURN_KEY_SECRET` | TURN relay from Cloudflare (needed for calls between different networks) |
| `METERED_TURN_DOMAIN` / `METERED_TURN_API_KEY` | or TURN credentials from a Metered account |

Redeploy after changing them. Check `https://<your-domain>/api/health`: it should say `"store":"redis"`, `"guestAccess":true` and `"turnConfigured":true`. The project needs Fluid compute, which is on by default for projects created since April 2025 (Settings → Functions).

Media never touches Vercel: audio and video go directly between browsers. You can also self-host with `npm run build && npm start`, which keeps rooms in memory, or uses Redis when `REDIS_URL` is set.

## Sign in with Google (Clerk)

With Clerk configured, people can sign in with Google or continue as a guest by entering a name. Signed-in participants use their Google name and photo; guests can choose a display name. The server verifies Clerk sessions when a token is provided.

1. In the [Clerk Dashboard](https://dashboard.clerk.com), enable **Google** under *SSO connections*. Development instances use Clerk's shared Google credentials, so localhost works right away.
2. Create `.env` (see `.env.example`) with both keys:
   ```
   VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```
3. Restart `npm run dev`.

Without these keys, Openroom runs in guest mode, and people join with a typed-in name. Adding Clerk enables Google sign-in without removing guest access.

**Production (e.g. https://openroom.ancode.space):** use your Clerk *production* instance keys (`pk_live_…`, `sk_live_…`). Set `VITE_CLERK_PUBLISHABLE_KEY` before `npm run build`, because it is built into the page, and set `CLERK_SECRET_KEY` on the server. Google sign-in in production needs your own Google OAuth client:
- Authorized JavaScript origin: `https://openroom.ancode.space`
- Authorized redirect URI: `https://clerk.ancode.space/v1/oauth_callback` (confirm it in Clerk under SSO connections → Google → custom credentials)

Keep keys in git-ignored local files: the production publishable key goes in `.env.production.local` (used only by `npm run build`). On Vercel, set the same variables in the project's dashboard instead. Local `npm run dev` needs a development key (`pk_test_…`) in `.env.local`, because live keys only work on your real domain.

## Using it across devices and networks

- **Camera and mic need HTTPS** (localhost is the only exception). To test from a phone or laptop on your Wi-Fi, run `HTTPS=1 npm run dev` and open `https://<your-computer-ip>:5173`. Accept the self-signed certificate warning.
- **TURN server.** STUN alone works for most home networks. Some people sit behind strict firewalls or carrier NAT on mobile data, and they can only connect through a TURN relay. Set these environment variables on the server, for example with your own [coturn](https://github.com/coturn/coturn) or a hosted TURN service:

  ```bash
  TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
  TURN_USERNAME=user
  TURN_CREDENTIAL=secret
  ```

  The easiest hosted option is [Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/): in the Cloudflare dashboard open **Realtime → TURN Server → Create a TURN key**, then set `CLOUDFLARE_TURN_KEY_ID` and `CLOUDFLARE_TURN_KEY_SECRET` on the server. Openroom asks Cloudflare for short-lived credentials and caches them for a few hours. The relay is only used when a direct connection fails, and Cloudflare bills it per GB relayed.

  You can also create a free [Metered Open Relay](https://www.metered.ca/tools/openrelay/) account and set `METERED_TURN_DOMAIN` and `METERED_TURN_API_KEY` on the server. Openroom fetches the ICE credentials server-side so the API key is never sent to participants. The `/api/health` response reports whether TURN is configured.

## Notes

- Mesh WebRTC sends your video to every participant directly. It works great up to about 6–8 people with video on. Beyond that you'd want an SFU (e.g. mediasoup or LiveKit).
- Chat history lives in server memory for as long as the room exists and is gone once the room closes.

## Project layout

```
server/core.js           signaling, rooms, chat, host controls (shared by both entry points)
server/store.js          room state: in memory, or Redis when REDIS_URL is set
server/index.js          local / self-hosted server (npm start)
api/                     Vercel Functions: socket.js (signaling), ice.js, health.js
src/lib/signal.js        client connection: seamless reconnects, resume, de-duplication
src/lib/mesh.js          WebRTC peer connections (one audio + one video transceiver per peer)
src/hooks/               local media, audio levels, captions, wake lock
src/pages/               Home, Lobby, Meeting, Room (flow), StatusScreen
src/components/          Stage (video layouts), ControlBar, Panels, Devices, UI bits
```
