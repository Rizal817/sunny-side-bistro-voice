# Sunny Side Bistro — deploy status (5 Dec 2026, ~08:10 WIB)

Account: Twilio **Active** (upgraded), balance **$25.00** promo credit,
auto-recharge OFF, no bills yet. Account SID redacted here (GitHub secret
scanning flags the full value — it is recorded in the operator's notes).
Deadline: 26 Jan 2027 08:00 WIB. Repo: local git, commit `d7cb18a`, not yet pushed.

## Verified working locally (5 Dec 2026, live)

- `npm test` — 7/7 booking-rule tests pass.
- `GET /health` → `{"ok":true}`; `GET /` dashboard → HTTP 200.
- `POST /voice` → TwiML `<ConversationRelay url="ws://…/relay">` (primary).
- `POST /voice-gather` + `POST /gather` with a real spoken booking request →
  Sunny confirmed "Table for 4 on Saturday, December 5 at 7 PM, under the name
  Alex. Your booking reference is B-1003" and the booking persisted
  (`GET /bookings`). Test bookings cleaned afterwards.
- `node scripts/simulate-call.js` (Relay WebSocket `/relay`) with real Gemini →
  booking B-1004 confirmed. Both transports share one brain and one store.
- Gemini API key verified live (models list HTTP 200, flash-lite available).
  Key lives at `~/workspace/frantic/gemini_api_key.txt` (mode 600) — that file
  is the ONLY copy; never print it, never commit it. Local `.env` (gitignored)
  already holds it for local runs.
- Date quirk checked, not a bug: dates resolve in the restaurant timezone
  (America/New_York), so "tomorrow" from a WIB evening is correct NY time.

## Gotcha: server.js does NOT read .env

No `dotenv` dependency. Locally start with env exported:
`set -a; . ./.env; set +a; node server.js`.
On Render this does not matter — set env vars in the Render dashboard
(`GEMINI_API_KEY`, `PUBLIC_BASE_URL=https://<service>.onrender.com`).

## Blockers (nothing below can be done from this VM without them)

1. **GitHub not connected.** `gh` is not logged in, the GitHub connector
   reports `not_connected`, no PAT on disk. Render deploys from a GitHub repo,
   so the repo cannot be pushed or deployed yet. Needed: connect GitHub
   (account Rizal817) in Muse, or supply a PAT. Then:
   `git remote add origin https://github.com/Rizal817/sunny-side-bistro-voice.git`
   `git push -u origin main` (repo must be public — hackathon requires it),
   then Render → New → Blueprint → pick the repo (`render.yaml` is included),
   set `GEMINI_API_KEY` + `PUBLIC_BASE_URL`, confirm `GET /health`.
2. **Twilio Auth Token is not stored anywhere on this VM.** It is required
   for the REST API: buy a US number and set its voice webhook. Needed:
   Rizal copies it from the Twilio Console dashboard on his phone
   (Account SID page → Auth Token → Show) into the Secure Vault — never paste
   it in chat. Then: buy a US Local number (first month free after upgrade),
   set its voice webhook to `POST https://<service>.onrender.com/voice-gather`
   for the first live test (see 3), later swap to `/voice`.
3. **Conversation Relay onboarding + AI/ML addendum** need the Console
   (cloud-browser login is blocked by Cloudflare Turnstile — do not retry).
   Rizal from his phone: Console → Voice → ConversationRelay → complete
   onboarding + accept the Predictive and Generative AI/ML Features Addendum.
   Without it, Relay calls fail (error 95250). Until it is done, the Gather
   fallback (`/voice-gather`) is the test transport — it needs no onboarding
   and works on the upgraded account for any caller.
4. **UptimeRobot** (keep-alive pinger, free): no account yet. Set up after the
   deploy — free account, monitor `https://<service>.onrender.com/health`
   every 5 min. Needs an email signup; do not create accounts for Rizal
   without his OK.

## Update 5 Des 2026, ~08:12 WIB — repo creation BLOCKED (GitHub App cannot create repos)

- GitHub connector now CONNECTED as Rizal817 (OAuth ok, App installed), but
  `create_repository` failed: `403 Resource not accessible by integration`
  (POST https://api.github.com/user/repos). GitHub App tokens cannot create
  user repositories — this is a platform limitation, not a transient error.
  Verified: repo still does not exist (search total_count 0); nothing was
  left behind.
- NEEDED FROM RIZAL (1 menit dari HP, github.com/new): create the EMPTY
  public repo `Rizal817/sunny-side-bistro-voice` himself — Public, do NOT
  tick "Add a README" / .gitignore / license (must stay empty). Then make
  sure the Muse GitHub App can reach it: GitHub → Settings → Applications →
  Meta Muse AI → Repository access (automatic if he chose "All repositories"
  at install; otherwise add the new repo there).
- READY TO GO once the repo exists: snapshot manifest prepared at
  `~/workspace/twilio-voice-ai-manifest.txt` (18 files, NUL-delimited,
  verified — `.env`, `node_modules/`, `data/` excluded). Next: confirm the
  repo is empty via live read tools, then
  `github push-files --owner Rizal817 --repo sunny-side-bistro-voice
  --branch main --message "Sunny Side Bistro — Twilio Voice AI Hackathon entry"
  --source-dir ~/workspace/twilio-voice-ai
  --paths-file ~/workspace/twilio-voice-ai-manifest.txt`,
  record the sync SHA in `~/workspace/twilio-voice-ai.muse-github-snapshot-sync.json`,
  then deploy to Render (Blueprint `render.yaml`) and verify `GET /health`.

## Test plan once deployed + number bought

Call the Twilio number from Rizal's phone, say: "I'd like a table for four
tomorrow at 7 PM, under the name Alex." Expected: Sunny confirms with a
booking reference (e.g. B-1001), and the booking appears on the dashboard
(`https://<service>.onrender.com/`). Then: "What time do you open?" and
"Can I move it to half past 7?" — Sunny confirms the change, dashboard updates.
