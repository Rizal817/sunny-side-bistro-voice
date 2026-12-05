'use strict';
/**
 * simulate-call.js — test the Conversation Relay path WITHOUT a Twilio account.
 *
 *  1. Start the server:  npm start   (in another terminal)
 *  2. Run:              node scripts/simulate-call.js
 *
 * Opens a WebSocket to /relay, sends a `setup` message and a finished
 * `prompt` ("I'd like a table for four tomorrow at 7 PM, name Alex"), then
 * prints every `text` token the server sends back — exactly what Twilio
 * would speak to a caller.
 *
 * Needs GEMINI_API_KEY in the server's environment for a real reply; without
 * it the server answers with its graceful fallback message (which is itself
 * a useful check that the wiring works).
 */

const WebSocket = require('ws');

const BASE = process.env.SIMULATE_URL || 'ws://localhost:3000/relay';
const PROMPT = process.argv[2] || "Hi, I'd like a table for four tomorrow at 7 PM, under the name Alex.";

const ws = new WebSocket(BASE);

ws.on('open', () => {
  // eslint-disable-next-line no-console
  console.log('[sim] connected to', BASE);
  ws.send(JSON.stringify({
    type: 'setup',
    callSid: 'SIM-' + Date.now(),
    from: '+15551234567',
    to: '+15557654321',
  }));
  setTimeout(() => {
    // eslint-disable-next-line no-console
    console.log('[sim] caller says:', PROMPT);
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: PROMPT, lang: 'en-US', last: true }));
  }, 300);
});

ws.on('message', (raw) => {
  const msg = JSON.parse(raw.toString());
  if (msg.type === 'text') {
    // eslint-disable-next-line no-console
    console.log('[sim] agent says:', JSON.stringify(msg.token), '(last:', msg.last + ')');
    if (msg.last) {
      ws.close();
      process.exit(0);
    }
  } else {
    // eslint-disable-next-line no-console
    console.log('[sim] other message:', raw.toString());
  }
});

ws.on('error', (err) => {
  // eslint-disable-next-line no-console
  console.error('[sim] WebSocket error:', err.message, '(is the server running? npm start)');
  process.exit(1);
});

setTimeout(() => {
  // eslint-disable-next-line no-console
  console.error('[sim] timed out waiting for a reply (30s).');
  process.exit(1);
}, 30000);
