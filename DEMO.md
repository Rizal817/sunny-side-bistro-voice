# Demo video plan + submission checklist

## The video (< 3 minutes, real live call only)

The hackathon requires a public YouTube video under 3 minutes showing a **real
live call** — no mockups, no pre-recorded audio. Record it on one phone:
screen-record the call (speaker on) and the dashboard in the same take.

### Shot list (target 2:30)

| Time | What the viewer sees/hears |
|---|---|
| 0:00–0:15 | Title card: "Sunny Side Bistro — a voice AI that takes real reservations". Dial the Twilio number on screen. |
| 0:15–1:00 | **Live call, part 1 — book.** "Hi, I'd like a table for four tomorrow at 7 PM, under the name Alex." Sunny confirms with the booking reference (e.g. "B-1001"). |
| 1:00–1:30 | **Live call, part 2 — ask + change.** "What time do you open?" → "Can I move it to half past 7?" Sunny confirms the change. |
| 1:30–2:15 | **Proof it is real.** Switch to the dashboard (`/`): the booking is there, then the time updates to 7:30 PM. One booking, two states — the server really stored it. |
| 2:15–2:45 | Sunny says goodbye. End card: repo link + phone number + "Built with Twilio Conversation Relay + Google Gemini (free tier)". |

### Recording tips

- Use the **Gather fallback number first** for rehearsal (trial account, your
  verified phone), then record the final take on the Relay number after the
  upgrade — the video must show the real submitted system.
- Keep the room quiet; use speakerphone; speak clearly and slowly.
- If a take fails (misheard name, wrong date), do another take — do NOT edit
  audio or splice a fake confirmation. A clean single take is the whole point.
- Before recording: delete test bookings from `data/bookings.json` (or deploy
  fresh) so the dashboard shows only the demo booking.
- Upload as **Unlisted** (or Public) on the Rizal Muhammad YouTube channel,
  title e.g. "Sunny Side Bistro — AI phone reservations (Twilio Voice AI
  Hackathon)".

## Submission checklist (Devpost — twilio.devpost.com)

- [ ] Repo is **public** on GitHub with an **open-source license** (MIT `LICENSE`
      is included) and a README that explains what it does.
- [ ] Project description in English: what it does, what Twilio APIs it uses
      (Conversation Relay; Programmable Voice), what LLM it uses (Gemini free
      tier), and the phone number to call.
- [ ] **Phone number** judges can dial, live and tested (call it yourself
      first; check the booking appears on the dashboard).
- [ ] Demo video link (YouTube, < 3 min, real live call).
- [ ] Track selected: **Track 1 — The Voice AI Agent**.
- [ ] Submit before **26 Jan 2027, 08:00 WIB** (25 Jan 2027, 5:00 PM PT).

## Freeze rules (after submitting)

- **Do not edit the code, redeploy, or take the server down until judging
  ends 16 Feb 2027.** The project must stay live and unedited.
- Keep UptimeRobot + the backup pinger running; check the Render dashboard
  weekly for free-hours usage (must stay under 750/month).
- If Render ever suspends the service (hours exhausted), the fix is to wait
  for the next month's reset — do not "fix" it by redeploying a different
  service during judging.

## If the promo code never arrives (contingency)

- The Gather IVR version is a complete, working voice agent — but it still
  needs an **upgraded** Twilio account before judges can call it (trial
  numbers only accept verified callers). There is no $0 path to a
  judge-callable number without the upgrade.
- Do **not** pay for the upgrade out of pocket — the standing rule is
  free-only. If the code does not arrive by ~20 Jan 2027, escalate to the
  hackathon organizers (Devpost discussion / Twilio support) and report back
  before doing anything else.
