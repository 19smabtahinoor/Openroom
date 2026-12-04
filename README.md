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

### Hosting the site on Vercel

Vercel serves only the static site. It can't run the Socket.IO signaling server, because that needs a long-running Node process with WebSockets. Split it in two:

1. **Signaling server:** deploy this repo to a Node host with WebSockets (Render, Railway, Fly.io, a VPS). Start command `npm start`. Set `CLERK_SECRET_KEY` (and TURN variables, if you use TURN) there. Check that `https://<server>/api/health` responds.
2. **Site on Vercel:** `vercel.json` already sets the build and sends every route (`/privacy`, `/terms`, `/sso-callback`, meeting codes) to `index.html`. In Vercel → Settings → Environment Variables add:
   - `VITE_CLERK_PUBLISHABLE_KEY` = your `pk_live_…` key
   - `VITE_SIGNAL_URL` = the server address from step 1, e.g. `https://openroom-server.onrender.com`

   Then redeploy. `VITE_` variables are built into the page, so changing them needs a new deploy.

## Sign in with Google (Clerk)

With Clerk configured, **everyone must sign in with Google before joining a meeting**. The lobby shows "Continue with Google" instead of "Join now", and the server checks each person's Clerk session before letting them in. People join with their Google name and photo, and nobody can type in someone else's name.

1. In the [Clerk Dashboard](https://dashboard.clerk.com), enable **Google** under *SSO connections*. Development instances use Clerk's shared Google credentials, so localhost works right away.
2. Create `.env` (see `.env.example`) with both keys:
   ```
   VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```
3. Restart `npm run dev`.

Without these keys, Openroom runs in guest mode, and people join with a typed-in name.

**Production (e.g. https://openroom.ancode.space):** use your Clerk *production* instance keys (`pk_live_…`, `sk_live_…`). Set `VITE_CLERK_PUBLISHABLE_KEY` before `npm run build`, because it is built into the page, and set `CLERK_SECRET_KEY` on the server. Google sign-in in production needs your own Google OAuth client:
- Authorized JavaScript origin: `https://openroom.ancode.space`
- Authorized redirect URI: `https://clerk.ancode.space/v1/oauth_callback` (confirm it in Clerk under SSO connections → Google → custom credentials)

Keep keys in git-ignored local files: the production publishable key goes in `.env.production.local` (used only by `npm run build`). On a hosting provider, set the same variables in its dashboard instead. Local `npm run dev` needs a development key (`pk_test_…`) in `.env.local`, because live keys only work on your real domain.

## Using it across devices and networks

- **Camera and mic need HTTPS** (localhost is the only exception). To test from a phone or laptop on your Wi-Fi, run `HTTPS=1 npm run dev` and open `https://<your-computer-ip>:5173`. Accept the self-signed certificate warning.
- When you deploy, put it behind HTTPS (any host that runs Node works: Render, Railway, Fly.io, a VPS with Caddy/Nginx, …). WebSockets must be allowed.
- **TURN server.** STUN alone works for most home networks. Some people sit behind strict firewalls or carrier NAT on mobile data, and they can only connect through a TURN relay. Set these environment variables on the server, for example with your own [coturn](https://github.com/coturn/coturn) or a hosted TURN service:

  ```bash
  TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
  TURN_USERNAME=user
  TURN_CREDENTIAL=secret
  ```

## Notes

- Mesh WebRTC sends your video to every participant directly. It works great up to about 6–8 people with video on. Beyond that you'd want an SFU (e.g. mediasoup or LiveKit).
- Chat history lives in server memory for as long as the room exists and is gone once the room closes.

## Project layout

```
server/index.js          signaling, rooms, chat, host controls
src/lib/mesh.js          WebRTC peer connections (one audio + one video transceiver per peer)
src/hooks/               local media, audio levels, captions, wake lock
src/pages/               Home, Lobby, Meeting, Room (flow), StatusScreen
src/components/          Stage (video layouts), ControlBar, Panels, Devices, UI bits
```
