# Openroom

Video meetings in the browser with no time limit. A room stays open for as long as anyone is in it, whether that's ten minutes or all day.

**Live:** [openroom.ancode.space](https://openroom.ancode.space) · An [AnCode](https://www.ancode.space) product

Audio and video go straight between participants over WebRTC. The server only introduces people to each other, so it has no media to meter, record or cut off.

## Features

**Joining**
- Start an instant meeting, create a link for later, or schedule one on the home page calendar (saved in your browser)
- A lobby with camera preview, mic level, device pickers and who's already in the call
- Sign in with Google (through Clerk), or join as a guest with just a name
- No mic or camera? You can still join, see and hear everyone

**In the call**
- Auto, tiled, spotlight and sidebar layouts; pin anyone; active-speaker highlight
- Screen sharing, with tab audio
- Chat, reactions, raised hands and live captions (Chrome and Edge)
- A mini window that stays on top while you work in other apps (Chrome and Edge). Chrome can open it on its own when you switch tabs
- Recording to a file on your own computer. Nothing is uploaded. Chrome and Edge write the file as you record; other browsers download it when you stop. Everyone in the call sees a recording badge

**Clear audio**
- Three noise cancellation levels: Off, Standard (the browser's own) and Strong. Strong runs an AI speech model (GTCRN, with RNNoise as a fallback) on your device, then a gate that silences the leftover noise between words
- Voice gets network priority over video, so speech stays clear when bandwidth is tight
- If the AI filter fails, or the browser hasn't allowed audio processing yet, your plain mic is sent instead, so you're never silent
- A warning when your mic picks up no sound at all, the usual sign of a muted mic or the wrong input device

**Whiteboard and AI notes** (free for now; see [Openroom Pro](#openroom-pro))
- A shared whiteboard: pen, highlighter, lines, arrows, shapes, text and an eraser, with undo and redo. Everyone sees strokes as they're drawn, people who join later see the whole board, and it downloads as a PNG
- AI meeting notes: once turned on (everyone is told), each browser transcribes its own speaker, and Google Gemini turns the transcript into a summary with key points, decisions, action items and open questions. Copy it or download it as Markdown

**Host controls**
- Turn quick access on or off (people knock, and the host admits or denies them)
- Choose whether everyone can share their screen, chat, react, unmute, turn on video, draw on the whiteboard and turn AI notes on or off
- Mute or remove someone, make someone else host, lower all hands, end the meeting for everyone

**Built for long calls**
- Screen wake lock, automatic reconnection after network drops, and connection handover every 4 minutes on Vercel that nobody in the call notices
- Video bitrate that drops as more people join

**Keyboard shortcuts** (use `Cmd` instead of `Ctrl` on a Mac)

| Keys | Action |
| --- | --- |
| `Ctrl+D` | Mic on/off |
| `Ctrl+E` | Camera on/off |
| `Ctrl+Alt+H` | Raise or lower your hand |
| `Ctrl+Alt+C` | Chat |
| `Ctrl+Alt+P` | People |
| `Ctrl+Alt+N` | AI notes |
| `P` `H` `L` `A` `R` `O` `T` `E` | Whiteboard tools: pen, highlighter, line, arrow, rectangle, ellipse, text, eraser |
| `Ctrl+Z`, `Ctrl+Shift+Z` | Undo and redo on the whiteboard |
| Hold `Space` | Talk while muted |

## Quick start

Needs Node.js 20.19 or newer.

```bash
npm install
npm run dev
```

Open http://localhost:5173, start a meeting, then open the same link in another tab or browser to join as a second person.

No configuration is needed to try it: rooms are kept in memory and everyone joins as a guest. To test from a phone on your Wi-Fi, see [Testing on other devices](#testing-on-other-devices).

## How it works

```
 Browser A  ◀──── audio / video (WebRTC, peer to peer) ────▶  Browser B
     │                                                           │
     └────── signaling (Socket.IO): who's here, offers, chat ────┘
                               │
                        Openroom server ── Redis (rooms, presence, chat)
                               │
                        TURN relay, only when a direct path is blocked
```

- **Signaling** ([server/core.js](server/core.js)) keeps track of who's in each room and passes connection offers, chat and host actions between people. Every participant gets a stable id, so a dropped connection resumes as the same person instead of rejoining.
- **Room state** ([server/store.js](server/store.js)) is kept in memory, or in Redis when `REDIS_URL` is set. Redis is required when the server runs on more than one instance, as it does on Vercel.
- **Media** ([src/lib/mesh.js](src/lib/mesh.js)) is a full mesh: each person sends their audio and video to each other person directly.
- **Usage totals** for the home page (meetings held, meeting time, time spent in calls, who's in a call right now) are plain sums with no names or meeting codes. See `/api/stats`.

## Deploying to Vercel

Everything runs on Vercel: the site, the meeting server (`api/socket.js`, Socket.IO over Vercel's WebSocket support) and a few small JSON endpoints. [vercel.json](vercel.json) sets the build, gives the socket function its full 300 seconds, and routes every page to `index.html`.

1. Import the repository into Vercel. The framework preset is Vite; the defaults are correct.
2. Add Redis: **Storage → Create Database → Upstash for Redis** (the free plan is enough), then connect it to the project. Vercel adds `REDIS_URL` for you.
3. Add a TURN relay so people on different networks can connect. See [Calls across networks](#calls-across-networks).
4. Optional: add the Clerk keys for Google sign-in. See [Sign in with Google](#sign-in-with-google-clerk).
5. Redeploy, then open `https://<your-domain>/api/health`. You should see `"store":"redis"` and `"turnConfigured":true`.

Fluid compute must be on (Settings → Functions). It is the default for projects created since April 2025.

Vercel closes a WebSocket after the function's time limit (5 minutes on the Hobby plan). The app opens a fresh connection every 4 minutes, moves the participant onto it and closes the old one, so calls are not interrupted.

## Configuration

Copy [.env.example](.env.example) to `.env.local` for local development; it is git-ignored. On Vercel, set the same variables under Settings → Environment Variables and redeploy.

| Variable | Where it's used | What it's for |
| --- | --- | --- |
| `REDIS_URL` | server | Room state shared between server instances. Required on Vercel; leave empty locally to keep rooms in memory. `KV_URL` also works |
| `CLOUDFLARE_TURN_KEY_ID`, `CLOUDFLARE_TURN_KEY_SECRET` | server | TURN relay from Cloudflare (recommended) |
| `METERED_TURN_DOMAIN`, `METERED_TURN_API_KEY` | server | TURN relay from Metered, as an alternative |
| `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` | server | Your own TURN server, such as coturn. `TURN_URLS` is comma-separated |
| `STUN_URLS` | server | Comma-separated STUN servers. Defaults to Google's |
| `VITE_CLERK_PUBLISHABLE_KEY` | build | Clerk browser key (`pk_test_…` or `pk_live_…`). Built into the page, so set it before building |
| `CLERK_SECRET_KEY` | server | Clerk secret key (`sk_…`). Never put it in client code |
| `VITE_SIGNAL_URL` | build | Only if the site and the meeting server are hosted separately: the meeting server's HTTPS address |
| `GEMINI_API_KEY` | server | AI meeting summaries, from [Google AI Studio](https://aistudio.google.com/apikey). Without it, notes still record the transcript but can't summarize it |
| `GEMINI_MODEL` | server | Gemini model for summaries. Defaults to `gemini-3.5-flash` |
| `PRO_PAYWALL` | server | Set to `true` to make the whiteboard and AI notes Pro-only. Off by default: they're free for everyone |
| `VITE_PRO_PAYWALL` | build | Set to `true` together with `PRO_PAYWALL` to show Pro and pricing on the website |
| `PORT` | server | Port for `npm start`. Defaults to 3001 |
| `ROTATE_MS` | server | Self-hosting only: hand each connection over to a fresh one after this many milliseconds. Off by default; Vercel uses 240000 |

Server-side secrets are never sent to the browser. TURN credentials are requested by the server and handed out short-lived.

## Openroom Pro

**The paywall is off for now:** everyone can open the whiteboard, turn on AI notes and write summaries, and the website doesn't mention Pro or pricing. To start charging, set `PRO_PAYWALL=true` and `VITE_PRO_PAYWALL=true` in Vercel and redeploy. Then only Pro members can open the board, turn on notes or write summaries (one Pro member in a meeting is enough for everyone in it), and the home page shows the Pricing section.

Pro is sold through [SupportKori](https://www.supportkori.com/smabtahinoor/extras/openroom-1-month-pro-oudp), outside the app, so you switch it on by hand after each payment:

1. Find the buyer's account in the Clerk dashboard (Users, search by the email they gave with the payment).
2. Under **Metadata → Public**, set `{ "proUntil": "2027-01-31" }`: Pro through that date. Use `{ "pro": true }` for an account that never expires.
3. The buyer rejoins their meeting. The server reads the date when someone joins, so it can't be changed from the browser.

Each summary is one Gemini API call. An hour of conversation is roughly 10,000–15,000 words (about 20,000 tokens); see [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing) for what that costs on your model. On Gemini's free tier, Google may use prompts to improve its products, so turn on billing for the key before launch: meeting transcripts are private conversations.

## Calls across networks

On the same Wi-Fi, browsers can almost always reach each other directly. Across different networks (mobile data, office firewalls, some home routers), a direct connection is often blocked, and the call needs a **TURN relay** to pass the media through. Without one, people get stuck on "Connecting…", can't hear each other, or can't see a shared screen.

The relay is only used when a direct connection fails. Pick one option:

- **Cloudflare (recommended).** In the Cloudflare dashboard, open **Realtime → TURN Server → Create a TURN key**. Set the key's ID as `CLOUDFLARE_TURN_KEY_ID` and its API token as `CLOUDFLARE_TURN_KEY_SECRET`. Openroom requests short-lived credentials and caches them for a few hours. Cloudflare bills relayed traffic per GB; see [Cloudflare TURN](https://developers.cloudflare.com/realtime/turn/). Use a key from **TURN Server**, not from Serverless SFU: an SFU app's ID won't work.
- **Metered.** Create an account at [Metered](https://www.metered.ca/tools/openrelay/) and set `METERED_TURN_DOMAIN` and `METERED_TURN_API_KEY`.
- **Your own server.** Run [coturn](https://github.com/coturn/coturn) and set `TURN_URLS`, `TURN_USERNAME` and `TURN_CREDENTIAL`:

  ```bash
  TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349
  TURN_USERNAME=user
  TURN_CREDENTIAL=secret
  ```

Check `/api/health` for `"turnConfigured":true`, and `/api/ice` for `turn:` addresses.

## Sign in with Google (Clerk)

Without Clerk keys, everyone joins as a guest with a name they type. With them, people can also sign in with Google and appear with their Google name and photo. Guests can still join either way.

1. In the [Clerk Dashboard](https://dashboard.clerk.com), enable **Google** under SSO connections. Development instances use Clerk's shared Google credentials, so localhost works right away.
2. Put the development keys in `.env.local`:
   ```
   VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
   CLERK_SECRET_KEY=sk_test_...
   ```
3. Restart `npm run dev`.

**In production,** use your Clerk production instance keys (`pk_live_…`, `sk_live_…`). Live keys only work on your real domain, so keep using the test key locally. Production Google sign-in needs your own Google OAuth client, with:
- Authorized JavaScript origin: `https://openroom.ancode.space`
- Authorized redirect URI: `https://clerk.ancode.space/v1/oauth_callback` (confirm it in Clerk under SSO connections → Google → custom credentials)

Paste the client ID and client secret into their own fields in Clerk. If Google shows **Error 401: invalid_client**, one of them was pasted wrong. A common cause is the secret (`GOCSPX-…`) ending up in the client ID field.

## Self-hosting

```bash
npm run build
npm start   # the site and the meeting server on http://localhost:3001
```

Rooms are kept in memory, or in Redis when `REDIS_URL` is set. Run it behind HTTPS (for example behind Caddy or nginx), because browsers only allow the camera and mic on secure pages.

## Testing on other devices

Browsers only allow the camera and mic over HTTPS, with localhost as the one exception. To test from a phone or another laptop on your Wi-Fi:

```bash
HTTPS=1 npm run dev
```

Then open `https://<your-computer's-ip>:5173` on the other device and accept the self-signed certificate warning.

## Troubleshooting

| What you see | What to check |
| --- | --- |
| Stuck on "Connecting…" in the lobby | Open `/api/health`. If it doesn't load, the meeting server isn't running. On Vercel, the Firewall's bot protection can block the WebSocket with a challenge: add a Firewall rule that bypasses `/api/socket`, or set bot protection to Log |
| People in the same meeting don't see each other (Vercel) | `/api/health` should say `"store":"redis"`. If it says `"memory"`, `REDIS_URL` is missing |
| Works on the same Wi-Fi, fails across networks | No TURN relay. `/api/health` should say `"turnConfigured":true`. See [Calls across networks](#calls-across-networks) |
| Others can't hear you | The app warns if your mic sends complete silence. Check that the mic isn't muted in your system settings, and pick the right microphone in Settings → Audio |
| Google sign-in shows Error 401: invalid_client | The Google client ID or secret in Clerk is wrong. See [Sign in with Google](#sign-in-with-google-clerk) |
| Mini window or recording option missing | The mini window needs Chrome or Edge. Recording needs a browser that can capture the screen, which most desktop browsers can and mobile browsers can't |

## Limits

- A full mesh sends your video to every other person, so it works best up to about 6–8 people with cameras on. Larger meetings would need a media server (an SFU such as LiveKit or mediasoup).
- Chat is kept only while the meeting runs, and is deleted a few minutes after the last person leaves.
- Live captions and the AI-notes transcript use the browser's speech recognition, which only Chrome and Edge provide. People on other browsers can read the notes, but their own speech isn't transcribed.

## Project layout

```
api/                      Vercel Functions
  socket.js                 meeting server (Socket.IO)
  ice.js                    STUN / TURN servers for the browser
  health.js                 setup check
  stats.js                  usage totals for the home page
  notes.js                  AI meeting summaries
server/
  core.js                   rooms, signaling, chat, host controls, whiteboard, notes, usage totals
  board.js                  whiteboard shape checks
  notes.js                  writes the summary with Gemini
  pro.js                    who has Openroom Pro
  store.js                  room state, in memory or in Redis
  config.js                 settings and TURN credentials
  index.js                  local and self-hosted server (npm start)
src/
  pages/                    Home, Room (join flow), Lobby, Meeting, Legal, StatusScreen
  components/               Stage (video layouts), ControlBar, Panels, Whiteboard, NotesPanel, Pro, Devices, MiniWindow, UI parts
  hooks/                    camera and mic, audio levels, captions, wake lock
  lib/
    signal.js               connection to the meeting server: reconnects, resume, handover
    mesh.js                 WebRTC connections between participants
    noise.js                AI noise removal chain
    voiceGateWorklet.js     gate that silences leftover noise between words
    recorder.js             local recording
brand/                    logos
```

## Support

Openroom is made by [AnCode](https://www.ancode.space). If it's useful to you, you can [buy me a coffee](https://www.supportkori.com/smabtahinoor).
