'use strict';
/**
 * server.js — Sunny Side Bistro voice hotline.
 *
 * Two transports share one brain (lib/agent.js) and one booking store:
 *
 *  1. PRIMARY — Twilio Conversation Relay (needs an UPGRADED Twilio account:
 *     the $25 hackathon promo code + Conversation Relay onboarding).
 *     POST /voice  -> TwiML <Connect><ConversationRelay url="wss://.../relay">
 *     WS   /relay  -> setup / prompt / interrupt / dtmf / error, answers with
 *                      {type:"text", token, last} messages Twilio speaks.
 *
 *  2. FALLBACK — Gather IVR (works on a TRIAL Twilio account today, verified
 *     numbers only). Turn-based: <Gather input="speech"> -> webhook -> Gemini
 *     -> <Say>. Same bookings, same agent, slower conversation.
 *     POST /voice-gather -> greeting + first <Gather>
 *     POST /gather       -> SpeechResult -> agent -> <Say> + next <Gather>
 *
 * Also: GET /health (UptimeRobot keep-alive + Render health check),
 * GET /bookings (public JSON for the dashboard), GET / (dashboard page).
 *
 * Run:  npm install && cp .env.example .env  (fill in GEMINI_API_KEY) && npm start
 * Env:  GEMINI_API_KEY (required), PUBLIC_BASE_URL (required for /voice TwiML),
 *       TWILIO_AUTH_TOKEN + RELAY_ENFORCE_SIGNATURE (optional, see lib/twilio-signature.js)
 */

const fs = require('fs');
const path = require('path');
const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');

const agent = require('./lib/agent');
const bookings = require('./lib/bookings');
const { isValidTwilioRequest } = require('./lib/twilio-signature');
const { RESTAURANT } = require('./lib/prompts');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');
const ENFORCE_SIGNATURE = process.env.RELAY_ENFORCE_SIGNATURE === 'true';
const MAX_TURNS_PER_CALL = 20;

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

function log(...args) {
  // eslint-disable-next-line no-console
  console.log(new Date().toISOString(), ...args);
}

/** Append one transcript line for a call (demo evidence + debugging). */
function logTranscript(callSid, role, text) {
  try {
    const dir = path.join(__dirname, 'data', 'transcripts');
    fs.mkdirSync(dir, { recursive: true });
    const safe = String(callSid || 'unknown').replace(/[^A-Za-z0-9_-]/g, '');
    fs.appendFileSync(
      path.join(dir, `${safe}.jsonl`),
      JSON.stringify({ t: new Date().toISOString(), role, text }) + '\n'
    );
  } catch (_) { /* transcripts are best-effort */ }
}

function xmlEscape(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------------------
// Health + dashboard data
// ---------------------------------------------------------------------------
app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'sunny-side-bistro-voice', time: new Date().toISOString() });
});

app.get('/bookings', (_req, res) => {
  // Public dashboard view: no phone numbers, only what a caller would hear.
  const list = bookings.listBookings({ onlyConfirmed: false }).map((b) => ({
    id: b.id,
    name: b.name,
    date: b.date,
    time: b.time,
    party: b.party,
    status: b.status,
  }));
  res.json({ restaurant: RESTAURANT.name, count: list.length, bookings: list });
});

// ---------------------------------------------------------------------------
// PRIMARY transport: Conversation Relay
// ---------------------------------------------------------------------------
app.post('/voice', (req, res) => {
  const wsUrl = PUBLIC_BASE_URL.replace(/^http/, 'ws') + '/relay';
  const twiml =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Response>\n' +
    '  <Connect>\n' +
    `    <ConversationRelay url="${xmlEscape(wsUrl)}" ` +
    'welcomeGreeting="Hello, thanks for calling Sunny Side Bistro. How can I help you today?" ' +
    'language="en-US" />\n' +
    '  </Connect>\n' +
    '</Response>';
  log('[voice] inbound call', req.body.CallSid || '', 'from', req.body.From || '');
  res.type('text/xml').send(twiml);
});

// ---------------------------------------------------------------------------
// FALLBACK transport: Gather IVR (trial-friendly)
// ---------------------------------------------------------------------------
const gatherSessions = new Map(); // CallSid -> { phone, history, turns }

function gatherTwiml(sayText, gather = true) {
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<Response>\n';
  if (sayText) xml += `  <Say voice="Polly.Joanna" language="en-US">${xmlEscape(sayText)}</Say>\n`;
  if (gather) {
    xml +=
      '  <Gather input="speech" language="en-US" speechTimeout="auto" action="/gather" method="POST">\n' +
      '    <Say voice="Polly.Joanna" language="en-US">I\'m listening.</Say>\n' +
      '  </Gather>\n' +
      '  <Say voice="Polly.Joanna" language="en-US">I didn\'t hear anything. Goodbye!</Say>\n' +
      '  <Hangup />\n';
  } else {
    xml += '  <Hangup />\n';
  }
  xml += '</Response>';
  return xml;
}

app.post('/voice-gather', (req, res) => {
  const callSid = req.body.CallSid || `GATHER-${Date.now()}`;
  gatherSessions.set(callSid, { phone: req.body.From || null, history: [], turns: 0 });
  log('[voice-gather] inbound call', callSid, 'from', req.body.From || '');
  res.type('text/xml').send(
    gatherTwiml('Hello, thanks for calling Sunny Side Bistro. How can I help you today?')
  );
});

app.post('/gather', async (req, res) => {
  const callSid = req.body.CallSid || '';
  const speech = req.body.SpeechResult || '';
  const session = gatherSessions.get(callSid) || { phone: req.body.From || null, history: [], turns: 0 };
  gatherSessions.set(callSid, session);
  log('[gather]', callSid, 'heard:', JSON.stringify(speech));

  if (!speech.trim()) {
    res.type('text/xml').send(gatherTwiml('Sorry, I didn\'t catch that. Could you say it again?'));
    return;
  }
  if (session.turns >= MAX_TURNS_PER_CALL) {
    gatherSessions.delete(callSid);
    res.type('text/xml').send(gatherTwiml('Thanks for calling Sunny Side Bistro. Goodbye!', false));
    return;
  }
  logTranscript(callSid, 'caller', speech);
  let reply;
  try {
    reply = await agent.handleTurn(session, speech);
  } catch (err) {
    log('[gather] agent error:', err && err.message);
    reply = 'Sorry, I had a little trouble just now. Could you say that once more?';
  }
  logTranscript(callSid, 'agent', reply);
  const done = /goodbye/i.test(reply) && session.turns >= 3;
  if (done) gatherSessions.delete(callSid);
  res.type('text/xml').send(gatherTwiml(reply, !done));
});

// ---------------------------------------------------------------------------
// Conversation Relay WebSocket
// ---------------------------------------------------------------------------
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/relay' });

wss.on('connection', (ws, req) => {
  const check = isValidTwilioRequest(req);
  if (!check.valid) {
    log('[relay] signature check:', check.reason, ENFORCE_SIGNATURE ? '(enforced, closing)' : '(not enforced, continuing)');
    if (ENFORCE_SIGNATURE) {
      ws.close(1008, 'Invalid Twilio signature');
      return;
    }
  }

  const session = { phone: null, callSid: null, history: [], turns: 0 };
  let currentAbort = null;
  let alive = true;

  log('[relay] WebSocket connected');

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch (_) {
      log('[relay] non-JSON message ignored');
      return;
    }

    if (msg.type === 'setup') {
      session.callSid = msg.callSid || null;
      session.phone = msg.from || null;
      log('[relay] setup callSid=', session.callSid, 'from=', session.phone);
      return;
    }

    if (msg.type === 'prompt') {
      const utterance = msg.voicePrompt || '';
      if (!msg.last) return; // wait for the finished utterance
      if (!utterance.trim()) return;
      log('[relay] prompt:', JSON.stringify(utterance));
      logTranscript(session.callSid, 'caller', utterance);
      if (session.turns >= MAX_TURNS_PER_CALL) {
        ws.send(JSON.stringify({ type: 'text', token: 'Thanks for calling Sunny Side Bistro. Goodbye!', last: true }));
        return;
      }
      currentAbort = new AbortController();
      try {
        const reply = await agent.handleTurn(session, utterance, currentAbort.signal);
        if (!alive) return;
        logTranscript(session.callSid, 'agent', reply);
        ws.send(JSON.stringify({ type: 'text', token: reply, last: true }));
      } catch (err) {
        if (err && err.name === 'AbortError') {
          log('[relay] LLM call aborted (caller interrupted)');
          return;
        }
        log('[relay] agent error:', err && err.message);
        if (alive) {
          ws.send(JSON.stringify({ type: 'text', token: 'Sorry, I had a little trouble just now. Could you say that once more?', last: true }));
        }
      } finally {
        currentAbort = null;
      }
      return;
    }

    if (msg.type === 'interrupt') {
      log('[relay] interrupt:', JSON.stringify(msg.utteranceUntilInterrupt || ''));
      if (currentAbort) currentAbort.abort();
      return;
    }

    if (msg.type === 'dtmf') {
      log('[relay] dtmf digit:', msg.digit);
      return;
    }

    if (msg.type === 'error') {
      log('[relay] error from Twilio:', JSON.stringify(msg));
      return;
    }

    log('[relay] unknown message type:', msg.type);
  });

  ws.on('close', () => {
    alive = false;
    if (currentAbort) currentAbort.abort();
    log('[relay] WebSocket closed callSid=', session.callSid);
  });

  ws.on('error', (err) => log('[relay] WebSocket error:', err && err.message));
});

server.listen(PORT, () => {
  log(`Sunny Side Bistro voice server listening on :${PORT}`);
  log(`  Voice (Conversation Relay): POST ${PUBLIC_BASE_URL}/voice  -> wss ${PUBLIC_BASE_URL.replace(/^http/, 'ws')}/relay`);
  log(`  Voice (Gather fallback):    POST ${PUBLIC_BASE_URL}/voice-gather`);
  log(`  Health:                     GET  ${PUBLIC_BASE_URL}/health`);
  log(`  Dashboard:                  GET  ${PUBLIC_BASE_URL}/`);
  if (!process.env.GEMINI_API_KEY) {
    log('  WARNING: GEMINI_API_KEY is not set — the agent will answer with a fallback message.');
  }
});
