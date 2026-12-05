# Sunny Side Bistro — Voice AI Reservation Hotline

**Track 1 — "The Voice AI Agent"** · Twilio Voice AI Hackathon (twilio.devpost.com)
· Deadline: **26 Jan 2027, 08:00 WIB** · Judging: 4–16 Feb 2027 · Winners: 19 Feb 2027

A caller dials a Twilio phone number and talks to **Sunny**, an AI host who takes
real table reservations for a small neighborhood restaurant — book, change, or
cancel a table, ask opening hours — and every booking lands in a live dashboard
in real time. No mock data: reservations are stored on disk and survive restarts.

## Concept (why this one)

- **Simple to demo in under 3 minutes:** one call books a table, asks the hours,
  and moves the booking — three real actions, one visible result.
- **Real work, not a script:** bookings are validated (open days, hours, party
  size, 10 tables per slot), conflicts are refused honestly, references are
  issued by the server — never invented by the LLM.
- **Judge-friendly:** the judge just calls the number and talks. English,
  natural pace, no codes or menus to learn.

## Architecture

```
Caller ──phone──▶ Twilio number ──TwiML──▶ this server ──REST──▶ Google Gemini (free tier)
                       │                        │  ▲
                       │   Conversation Relay   │  │ tool calls
                       │   (STT/TTS + WS text)  │  ▼
                       │                        ▼
                       │                   bookings.json (disk)
                       │                   + live dashboard (GET /)
                       │
                       └─ Fallback: Gather IVR (<Gather speech> → webhook → <Say>)
```

Two transports share one brain (`lib/agent.js`) and one booking store:

| Transport | Endpoint | Needs | Status |
|---|---|---|---|
| **Conversation Relay (primary)** | `POST /voice` → `wss://…/relay` | Upgraded Twilio account + Relay onboarding + $25 promo code | Ready to wire once the account is upgraded |
| **Gather IVR (fallback)** | `POST /voice-gather`, `POST /gather` | Trial Twilio account (verified numbers only) | Works today — use it to test end to end before the promo code lands |

The LLM only extracts intent into a **tool call** (`book_table`, `modify_booking`,
`cancel_booking`, `get_info`, `list_my_bookings`). The server runs the tool
against the real store and speaks a **templated confirmation** built from the
real result — so a booking reference or a "fully booked" answer can never be
hallucinated. Pure conversation (hours, address, small talk) goes through as
the LLM's own text, trimmed for phone delivery.

## Cost table — $0 out of pocket

| Item | Cost | Source / note |
|---|---|---|
| Twilio trial (30 days) | $0 | 75 voice minutes, no card. Trial created 2 Dec 2026. |
| Twilio upgrade via hackathon $25 promo code | $0 | Promo credit covers it. **Auto Recharge must stay OFF** so nothing is ever charged. |
| Twilio post-upgrade free units | $0 | Conversation Relay 30 units, Voice calls 75 min, US number first month free. Expected use (demo + judging): ~15–25 Relay minutes — inside the free units. |
| Conversation Relay overage (if ever hit) | $0.07/min, paid from the $25 promo credit | Twilio pricing |
| Google Gemini API (free tier) | $0 | `gemini-3.5-flash-lite` primary, `gemini-3.8-flash` fallback. Key from AI Studio, Google account only, no card. |
| Render free web service | $0 | 512 MB / 0.1 CPU, 750 instance-hours/month, **no credit card required**. |
| UptimeRobot free (keep-alive pinger) | $0 | 50 monitors, 5-min checks, no card. Pings `/health` so the service never sleeps. |
| GitHub public repo | $0 | Required by the hackathon anyway. |
| YouTube demo video | $0 | Unlisted upload. |
| **Total** | **$0** | |

### The one hard requirement: the upgrade needs a payment method on file

Twilio's own promo-code guide says payment details are **required even when
using a promo code** ("We will require these payment details, even if you are
using a promo code"). The upgrade flow also asks for legal name, address, and
sometimes a government ID upload. With Auto Recharge OFF and the $25 credit +
free units, no money is spent — but a **card or PayPal must be on file** to
complete the upgrade. If no card is available, PayPal is the fallback
(Twilio accepts PayPal as a payment method). **This is the single biggest
project risk: without completing the upgrade, judges cannot call the number
at all** — trial accounts only accept calls from verified numbers.

## What is verified (2 Dec 2026, live sources)

- **Conversation Relay:** needs Console → Voice → ConversationRelay onboarding
  + accepting the Predictive and Generative AI/ML Features Addendum (else calls
  fail with error 95250). WebSocket must be `wss://`. Incoming messages:
  `setup`, `prompt` (`voicePrompt`, `last`), `interrupt`, `dtmf`, `error`.
  Outgoing: `{type:"text", token, last}`. Sources: Twilio docs
  (`/docs/voice/twiml/connect/conversationrelay`,
  `/docs/voice/conversationrelay/websocket-messages`) + Twilio Node.js tutorial.
- **Trial accounts CANNOT run Relay OR Media Streams.** Both
  `<ConversationRelay>` and `<Stream>` are on the trial blocked-verbs list
  (Twilio docs, "Custom TwiML during trial"). The trial fallback that DOES
  work is `<Say>` + `<Gather input="speech">` — that is why this repo ships
  both transports. Trial limits: 75 voice minutes, 10 min/call, 5 concurrent
  calls, calls only to/from verified numbers (max 5), trial numbers are shared
  and cannot be kept after upgrade, 30-day expiry.
- **Gemini free tier:** `gemini-3.5-flash-lite` and `gemini-3.8-flash` are
  "Free of charge" for input+output (Gemini Developer API pricing page,
  checked Oct–Nov 2026). No card needed. Google does NOT publish per-model
  free-tier RPM/RPD; AI Studio shows your project's own limits. Third-party
  checks (Sep–Oct 2026) reported ~15 RPM / ~500 RPD for Flash-Lite and ~5 RPM
  / ~20 RPD for Flash — hence Flash-Lite first. One caller turn = one request.
  Free-tier prompts may be used to improve Google's products; free tier cannot
  serve EU/EEA/UK/CH users (judges are US-based, fine).
- **Render free:** spins down after 15 min without inbound traffic, ~1 min
  cold start; 750 free instance-hours/month per workspace. A month is 720–744
  hours, so **one** pinged service fits — but only if it is the ONLY free
  service in the workspace. No card required. Sources: Render docs
  (`render.com/docs/free`) + Render's own free-tier article.
- **UptimeRobot free:** 50 monitors, 5-min checks, no card (vendor pricing
  page, Nov 2026). A 5-min ping beats the 15-min idle window.
- **Alternatives considered and rejected:** Railway free ($1/mo credit, sleeps
  after 5–10 min — not free long-term); Fly.io ($5/mo credit covers the
  $2.19/mo machine, but needs a card on file); Koyeb free (sleeps after 1 h);
  Oracle Always Free (true always-on VM, but needs a card at signup); Google
  Cloud Run (scales to zero + needs a card); Heroku (no free tier).

## Run it locally

```bash
npm install
cp .env.example .env        # fill in GEMINI_API_KEY (https://aistudio.google.com/apikey)
npm start                   # listens on :3000
npm test                    # booking-rule unit tests (no network, no keys)
```

Test the Relay path without any Twilio account:

```bash
node scripts/simulate-call.js "I'd like a table for four tomorrow at 7 PM, under the name Alex."
```

## Deploy (free) — do this once the Gemini key exists

1. **Push this repo to GitHub** (public) as e.g. `sunny-side-bistro-voice`.
2. **Render:** render.com → New → Web Service → connect the repo → Free plan.
   Or use the included `render.yaml` blueprint. Set env vars:
   `GEMINI_API_KEY`, `PUBLIC_BASE_URL=https://<your-service>.onrender.com`.
   Confirm `GET /health` returns `{"ok":true}`.
3. **Keep-alive:** UptimeRobot free account → monitor `https://<your-service>.onrender.com/health`,
   5-min interval. Add a second free monitor (e.g. Freshping, 1-min checks) as
   backup. Watch the Render dashboard: free hours must stay under 750/month —
   keep this the only free service in the workspace.
4. **Twilio (after upgrade + promo code):**
   - Console → Voice → ConversationRelay → complete onboarding + accept the
     AI/ML Features Addendum.
   - Buy a US Local number (first month free after upgrade).
   - Set the number's voice webhook to `POST https://<your-service>.onrender.com/voice`.
   - Call it from your own phone and book a table. Check the dashboard: the
     booking must appear.
5. **Before the promo code arrives:** point the number's webhook at
   `POST …/voice-gather` instead and test the full booking flow from your
   (verified) phone. Swap to `/voice` the day the upgrade lands.

## Demo video + submission

See [DEMO.md](DEMO.md) — shot-by-shot plan for the <3-minute video
(a real live call, no mockups) and the submission checklist.

## Project state / blockers (2 Dec 2026)

- [x] Devpost registration confirmed (MUHAMMAD USEP, solo, Track 1).
- [x] Twilio trial account created (2 Dec ~14:43 WIB).
- [ ] **Promo code $25** — requested via the Devpost form; allow up to
      3 business days; first-come first-served, not guaranteed; no fulfilment
      23 Dec–4 Jan. **Without it there is no $0 upgrade path.**
- [ ] **Twilio upgrade** — needs a payment method on file (card or PayPal)
      even with the promo code; Auto Recharge OFF. May ask for a government
      ID upload (KTP works).
- [ ] Conversation Relay onboarding (after upgrade).
- [ ] Gemini API key (AI Studio, free, no card) — create when deploying.
- [ ] Render + UptimeRobot deploy (free, no card).
- [ ] Live test call + demo video + Devpost submission (by 26 Jan 2027).
- [ ] **Freeze:** after submitting, do not change the code or take the server
      down until judging ends 16 Feb 2027.

## Files

| File | What it is |
|---|---|
| `server.js` | HTTP + WebSocket server: both voice transports, health, dashboard API |
| `lib/agent.js` | The brain: one turn in, one spoken sentence out; tool execution + templated confirmations |
| `lib/gemini.js` | Gemini REST client, model fallback, 429 retry |
| `lib/prompts.js` | System prompt + tool declarations + restaurant facts |
| `lib/bookings.js` | Real booking store (JSON file): validation, capacity, modify/cancel |
| `lib/twilio-signature.js` | Optional X-Twilio-Signature validation (off by default) |
| `public/index.html` | Live reservations dashboard (auto-refresh, no phone numbers shown) |
| `scripts/simulate-call.js` | Local Relay simulator — test without a Twilio account |
| `test/bookings.test.js` | Unit tests for the booking rules (`npm test`, 7 tests) |
| `render.yaml` | Render free-tier blueprint |
| `.env.example` | Every setting, no secrets |
| `DEMO.md` | Video plan + submission checklist |
