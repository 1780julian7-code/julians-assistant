# Julian's Personal Assistant — website version

Bills, reminders, to-dos, notes, lists, spending, weather, Gmail, Google Calendar,
SmartThings and an AI assistant with voice. Installable on iPhone, iPad and Android.

## How it runs
- `public/` — the app page, `web.js` (website adapter), install manifest, icons, offline support.
- `netlify/functions/` — the private server:
  - `/api/status` — what's connected; turns on notifications for a device
  - `/api/doc/:key` — saved app data (syncs between devices; daily backup copy)
  - `/api/mcp` — Gmail, Google Calendar, SmartThings and phone notifications
  - `/api/ai` — the assistant (Netlify AI Gateway, no API key needed)
  - `/api/oauth/:provider/:step` — Sign in with Google / SmartThings
  - `reminders` — runs every 5 minutes and sends due reminders to your phone
- Everything needs the passcode (`APP_CODE`).

## Settings (Netlify → Project configuration → Environment variables)
| Name | What |
|---|---|
| `APP_CODE` | Your passcode (already set) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_CONTACT` | Phone notifications (already set) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | From Google Cloud → Credentials (Gmail + Calendar) |
| `ST_CLIENT_ID`, `ST_CLIENT_SECRET` | From SmartThings Developer Workspace (lights/TVs) |
| `SMARTTHINGS_TOKEN` | Optional instead of the two above: a SmartThings personal access token |

Google redirect URI: `https://julians-assistant.netlify.app/api/oauth/google/callback`
SmartThings redirect URI: `https://julians-assistant.netlify.app/api/oauth/smartthings/callback`

## Deploys
Every push to `main` deploys automatically once this repo is linked to the Netlify project `julians-assistant`.
