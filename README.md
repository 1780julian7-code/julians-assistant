# Julian's Personal Assistant — website version

Bills, reminders, to-dos, notes, lists, spending, weather, Gmail, Google Calendar
and an AI assistant with voice. Installable on iPhone, iPad and Android.

## How it runs
- Runs on **Cloudflare** (Worker `julians-assistant`, data in the D1 database `julians-assistant`; see `wrangler.toml`).
  Every push to `main` builds and deploys through Cloudflare Workers Builds.
- `julians-assistant.netlify.app` is only the address: Netlify passes every request straight through to Cloudflare
  (`netlify.toml`, `netlify-proxy/`). Only changes to those two need a Netlify deploy.
- `public/` — the app page, `web.js` (website adapter), install manifest, icons, offline support.
- `netlify/functions/` — the private server code (the same handlers run on the Cloudflare Worker, see `cloudflare/worker.mjs`):
  - `/api/status` — what's connected; turns on notifications for a device
  - `/api/doc/:key` — saved app data (syncs between devices; daily backup copy)
  - `/api/mcp` — Gmail, Google Calendar and phone notifications
  - `/api/ai` — the assistant (Julian's own Anthropic key)
  - `/api/bills/*`, `/api/mail/*` — bills from email and photos, inbox summary
  - `/api/oauth/google/:step` — Sign in with Google
  - `reminders` — runs every 5 minutes: due reminders, the morning briefing (weather, bills, calendar, to-dos, tonight's dinner), the bill alert the evening before a bill is due (7 PM by default), the birthday & date heads-up (9 AM, 3 days before by default) and the evening habit nudge (8 PM by default, only if a habit isn't done). All set in Setup
  - `/api/alert/paid` — the **Paid** button on a bill alert (Android). Each alert carries a one-time key for that one bill and due date (3 days), so it works without the passcode and can't pay any other bill or next month's bill
- Everything needs the passcode (`APP_CODE`).

## If Gmail and Calendar go blank
The app shows a red "Gmail and Calendar are disconnected" bar and sends a phone alert.
Tap **Reconnect Google**. If it keeps happening about once a week, the Google Cloud sign-in app
is still in "Testing": in Google Cloud → Google Auth Platform → Audience, choose **Publish app**
(In production). Google then stops expiring the sign-in every 7 days.

## Settings (Cloudflare → Worker `julians-assistant` → Settings → Variables and secrets)
| Name | What |
|---|---|
| `APP_CODE` | Your passcode |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_CONTACT` | Phone notifications |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From Google Cloud → Credentials (Gmail + Calendar) |
| `ANTHROPIC_API_KEY` | Your Anthropic key for the assistant |

Google redirect URI: `https://julians-assistant.netlify.app/api/oauth/google/callback`
