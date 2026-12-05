'use strict';
/**
 * agent.js — the transport-agnostic brain of Sunny Side Bistro.
 *
 * Both transports (Conversation Relay WebSocket and the Gather IVR webhook)
 * call handleTurn(session, utterance) and speak whatever string it returns.
 *
 * Design rule that keeps the agent honest on a live call: the LLM only
 * extracts intent into a tool call. The server runs the tool against the real
 * booking store and speaks a TEMPLATED confirmation built from the tool's
 * real result — so a booking reference or a "fully booked" answer can never
 * be hallucinated. Pure conversation (hours, address, small talk) goes
 * through as the LLM's own text, trimmed for phone delivery.
 */

const bookings = require('./bookings');
const gemini = require('./gemini');
const { buildSystemPrompt, TOOLS, RESTAURANT } = require('./prompts');

const MAX_HISTORY_TURNS = 10; // keep the prompt small: 1 request = 1 turn, cheap on free tier

function todayParts() {
  const iso = bookings.todayString();
  const weekday = new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', {
    weekday: 'long',
    timeZone: 'UTC',
  });
  return { iso, weekday };
}

function prettyTime(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  if (m === 0) return `${hour12} ${ampm}`;
  if (m === 30) return `half past ${hour12}`;
  return `${hour12}:${String(m).padStart(2, '0')} ${ampm}`;
}

function prettyDate(iso) {
  const d = new Date(iso + 'T12:00:00Z');
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
}

/** Turn a tool result into the exact words the caller hears. */
function speakToolResult(call, result, phone) {
  if (call.name === 'book_table') {
    if (!result.ok) return result.message;
    const b = result.booking;
    return `You're all set! Table for ${b.party} on ${prettyDate(b.date)} at ${prettyTime(b.time)}, under the name ${b.name}. Your booking reference is ${b.id.replace('-', ' ').split('').join(' ')}. We look forward to seeing you!`;
  }
  if (call.name === 'modify_booking') {
    if (!result.ok) return result.message;
    const b = result.booking;
    return `Done! Your booking ${b.id.replace('-', ' ').split('').join(' ')} is now for ${b.party} on ${prettyDate(b.date)} at ${prettyTime(b.time)}.`;
  }
  if (call.name === 'cancel_booking') {
    if (!result.ok) return result.message;
    return `Your booking ${result.booking.id.replace('-', ' ').split('').join(' ')} is cancelled. Hope to see you another time!`;
  }
  if (call.name === 'get_info') {
    const info = bookings.hoursInfo();
    if (call.args.topic === 'address') return `You'll find us at ${RESTAURANT.address}.`;
    return `We're open ${info.openDays}, from ${info.openHour} to ${info.lastSeating}. We're closed on Mondays.`;
  }
  if (call.name === 'list_my_bookings') {
    const list = bookings.listBookings({ phone, name: call.args.name });
    if (!list.length) return 'I don\'t see any confirmed bookings under that name. Would you like to make one?';
    const lines = list.slice(0, 3).map(
      (b) => `${b.id.replace('-', ' ').split('').join(' ')}: table for ${b.party} on ${prettyDate(b.date)} at ${prettyTime(b.time)}`
    );
    return `Here's what I found: ${lines.join('; ')}.`;
  }
  return 'Sorry, I could not do that. Could you say it another way?';
}

function executeTool(call, phone) {
  const args = call.args || {};
  switch (call.name) {
    case 'book_table':
      return bookings.book({
        date: args.date,
        time: args.time,
        party: args.party_size,
        name: args.name,
        phone,
      });
    case 'modify_booking':
      return bookings.modify(args.booking_id, {
        new_date: args.new_date,
        new_time: args.new_time,
        new_party_size: args.new_party_size,
      });
    case 'cancel_booking':
      return bookings.cancel(args.booking_id);
    case 'get_info':
      return { ok: true };
    case 'list_my_bookings':
      return { ok: true };
    default:
      return { ok: false, message: 'Sorry, I cannot do that.' };
  }
}

function cleanForSpeech(text) {
  if (!text) return '';
  let t = text.replace(/[*_#`>|]/g, '').replace(/\s+/g, ' ').trim();
  // Keep replies short on the phone: max ~60 words.
  const words = t.split(' ');
  if (words.length > 60) t = words.slice(0, 60).join(' ') + '.';
  return t;
}

/**
 * One caller turn -> the exact sentence the caller hears.
 * @param {Object} session - { phone, history: [{role, text}], turns }
 * @param {string} utterance - ASR transcript of what the caller just said
 * @param {AbortSignal} [signal] - aborts the in-flight LLM call on interrupt
 */
async function handleTurn(session, utterance, signal) {
  const spoken = (utterance || '').trim();
  if (!spoken) return 'Sorry, I didn\'t catch that. Could you say it again?';

  session.history.push({ role: 'user', text: spoken });
  if (session.history.length > MAX_HISTORY_TURNS * 2) {
    session.history.splice(0, session.history.length - MAX_HISTORY_TURNS * 2);
  }
  session.turns = (session.turns || 0) + 1;

  const { iso, weekday } = todayParts();
  const systemPrompt = buildSystemPrompt(iso, weekday);

  let reply;
  try {
    const { text, functionCall } = await gemini.chat(systemPrompt, session.history, TOOLS, signal);
    if (functionCall) {
      const result = executeTool(functionCall, session.phone);
      reply = speakToolResult(functionCall, result, session.phone);
      // Ground the NEXT turn: record what actually happened, in plain words.
      session.history.push({
        role: 'model',
        text: `[Tool ${functionCall.name} ran. Result: ${result.ok ? 'success' : 'failed: ' + (result.message || result.reason)}. I told the caller: ${reply}]`,
      });
    } else if (text) {
      reply = cleanForSpeech(text);
      session.history.push({ role: 'model', text: reply });
    } else {
      reply = 'Sorry, I didn\'t catch that. Could you say it again?';
    }
  } catch (err) {
    if (err && err.name === 'AbortError') throw err; // caller interrupted; transport handles it
    // eslint-disable-next-line no-console
    console.error('[agent] LLM failure:', err && err.message ? err.message : err);
    if (err && err.code === 'no_api_key') {
      reply = 'Sorry, our reservation system is not connected right now. Please call back later.';
    } else {
      reply = 'Sorry, I had a little trouble just now. Could you say that once more?';
    }
  }
  return reply;
}

module.exports = { handleTurn, prettyTime, prettyDate, MAX_HISTORY_TURNS };
