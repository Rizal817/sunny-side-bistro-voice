'use strict';
/**
 * bookings.js — real, persistent table reservations for Sunny Side Bistro.
 *
 * Storage: a single JSON file (data/bookings.json). No database, no mock data.
 * Every booking a caller makes is written to disk immediately, survives a
 * server restart, and shows up on the public dashboard (GET /bookings).
 *
 * House rules (also stated in the agent's system prompt):
 * - Open Tue-Sun, 11:00-21:00 (last seating 9 PM). Closed Mondays.
 * - 10 tables per 30-minute slot. Party size 1-12.
 * - Bookings up to 30 days ahead. Times are rounded to the nearest :00/:30.
 * - All dates/times are in the restaurant timezone: America/New_York.
 */

const fs = require('fs');
const path = require('path');

const RESTAURANT_TZ = 'America/New_York';
const OPEN_HOUR = 11; // 11:00 AM
const LAST_SEATING_HOUR = 21; // 9:00 PM
const TABLES_PER_SLOT = 10;
const MAX_PARTY = 12;
const MAX_ADVANCE_DAYS = 30;

const DATA_FILE = path.join(__dirname, '..', 'data', 'bookings.json');

function todayString(tz = RESTAURANT_TZ) {
  // en-CA locale yields YYYY-MM-DD.
  return new Date().toLocaleDateString('en-CA', { timeZone: tz });
}

function weekdayOf(dateStr) {
  // Noon UTC avoids any DST edge; 0=Sun ... 1=Mon.
  return new Date(dateStr + 'T12:00:00Z').getUTCDay();
}

function isValidDateFormat(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T12:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isValidTimeFormat(s) {
  if (typeof s !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return false;
  return true;
}

/** Round "19:15" to the nearest half hour: "19:00" or "19:30". */
function roundToSlot(timeStr) {
  const [h, m] = timeStr.split(':').map(Number);
  let hour = h;
  let min = 0;
  if (m >= 45) { hour += 1; min = 0; }
  else if (m >= 15) { min = 30; }
  return String(hour).padStart(2, '0') + ':' + String(min).padStart(2, '0');
}

function loadStore() {
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.bookings) && Number.isInteger(parsed.nextRef)) {
      return parsed;
    }
  } catch (_) {
    // Missing or corrupt file: start fresh (a corrupt file is backed up, not deleted).
    try {
      if (fs.existsSync(DATA_FILE)) {
        fs.copyFileSync(DATA_FILE, DATA_FILE + '.corrupt-' + Date.now());
      }
    } catch (_) { /* ignore backup failure */ }
  }
  return { nextRef: 1001, bookings: [] };
}

function saveStore(store) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmp, DATA_FILE); // atomic replace
}

function slotCount(store, date, time) {
  return store.bookings.filter(
    (b) => b.date === date && b.time === time && b.status === 'confirmed'
  ).length;
}

function validateBookingInput({ date, time, party, name }) {
  if (!name || typeof name !== 'string' || !name.trim()) {
    return { ok: false, reason: 'missing_name', message: 'May I have the name for the booking?' };
  }
  if (!isValidDateFormat(date)) {
    return { ok: false, reason: 'bad_date', message: 'What date would you like? For example, tomorrow, or Friday.' };
  }
  const today = todayString();
  if (date < today) {
    return { ok: false, reason: 'past_date', message: 'That date is in the past. What date would you like instead?' };
  }
  const maxDate = new Date(today + 'T12:00:00Z');
  maxDate.setUTCDate(maxDate.getUTCDate() + MAX_ADVANCE_DAYS);
  if (date > maxDate.toISOString().slice(0, 10)) {
    return { ok: false, reason: 'too_far', message: `I can only book up to ${MAX_ADVANCE_DAYS} days ahead. What date works for you?` };
  }
  if (weekdayOf(date) === 1) {
    return { ok: false, reason: 'closed_monday', message: 'We are closed on Mondays. Would another day work for you?' };
  }
  if (!isValidTimeFormat(time)) {
    return { ok: false, reason: 'bad_time', message: 'What time would you like? We seat guests from 11 AM to 9 PM.' };
  }
  const slot = roundToSlot(time);
  const [sh] = slot.split(':').map(Number);
  if (sh < OPEN_HOUR || sh > LAST_SEATING_HOUR || (sh === LAST_SEATING_HOUR && slot !== '21:00')) {
    return { ok: false, reason: 'outside_hours', message: 'We seat guests from 11 AM to 9 PM. What time works for you?' };
  }
  const partySize = Number(party);
  if (!Number.isInteger(partySize) || partySize < 1 || partySize > MAX_PARTY) {
    return { ok: false, reason: 'bad_party', message: `How many people will be dining? We can seat parties of 1 to ${MAX_PARTY}.` };
  }
  return { ok: true, slot };
}

function book({ date, time, party, name, phone }) {
  const store = loadStore();
  const check = validateBookingInput({ date, time, party, name });
  if (!check.ok) return { ok: false, ...check };
  const slot = check.slot;
  if (slotCount(store, date, slot) >= TABLES_PER_SLOT) {
    return {
      ok: false,
      reason: 'slot_full',
      message: `Sorry, we are fully booked on ${date} at ${slot}. Would another time that day work for you?`,
    };
  }
  const id = 'B-' + store.nextRef;
  store.nextRef += 1;
  const booking = {
    id,
    name: name.trim(),
    date,
    time: slot,
    party: Number(party),
    phone: phone || null,
    status: 'confirmed',
    createdAt: new Date().toISOString(),
  };
  store.bookings.push(booking);
  saveStore(store);
  return { ok: true, booking };
}

function findBooking(store, id) {
  if (typeof id !== 'string') return null;
  const norm = id.trim().toUpperCase();
  return store.bookings.find((b) => b.id.toUpperCase() === norm) || null;
}

function modify(id, changes) {
  const store = loadStore();
  const booking = findBooking(store, id);
  if (!booking) {
    return { ok: false, reason: 'not_found', message: `I could not find booking ${id}. Could you check the reference? It starts with the letter B.` };
  }
  if (booking.status !== 'confirmed') {
    return { ok: false, reason: 'not_active', message: `Booking ${id} is ${booking.status}, so it cannot be changed.` };
  }
  const next = {
    date: changes.new_date || booking.date,
    time: changes.new_time || booking.time,
    party: changes.new_party_size || booking.party,
    name: booking.name,
  };
  const check = validateBookingInput(next);
  if (!check.ok) return { ok: false, ...check };
  const slot = check.slot;
  if ((slot !== booking.time || next.date !== booking.date) &&
      slotCount(store, next.date, slot) >= TABLES_PER_SLOT) {
    return {
      ok: false,
      reason: 'slot_full',
      message: `Sorry, we are fully booked on ${next.date} at ${slot}. Would another time work for you?`,
    };
  }
  booking.date = next.date;
  booking.time = slot;
  booking.party = Number(next.party);
  saveStore(store);
  return { ok: true, booking };
}

function cancel(id) {
  const store = loadStore();
  const booking = findBooking(store, id);
  if (!booking) {
    return { ok: false, reason: 'not_found', message: `I could not find booking ${id}. Could you check the reference? It starts with the letter B.` };
  }
  if (booking.status !== 'confirmed') {
    return { ok: false, reason: 'not_active', message: `Booking ${id} is already ${booking.status}.` };
  }
  booking.status = 'cancelled';
  saveStore(store);
  return { ok: true, booking };
}

function listBookings({ phone, name, onlyConfirmed = true } = {}) {
  const store = loadStore();
  let list = store.bookings;
  if (onlyConfirmed) list = list.filter((b) => b.status === 'confirmed');
  if (phone) list = list.filter((b) => b.phone === phone);
  if (name) {
    const n = name.trim().toLowerCase();
    list = list.filter((b) => b.name.toLowerCase().includes(n));
  }
  return list.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
}

function hoursInfo() {
  return {
    openDays: 'Tuesday to Sunday',
    closedDay: 'Monday',
    openHour: '11:00 AM',
    lastSeating: '9:00 PM',
    address: '42 Maple Street, Springfield',
    phone: 'the number you just dialed',
  };
}

module.exports = {
  RESTAURANT_TZ,
  TABLES_PER_SLOT,
  MAX_PARTY,
  MAX_ADVANCE_DAYS,
  todayString,
  weekdayOf,
  roundToSlot,
  validateBookingInput,
  book,
  modify,
  cancel,
  findBooking,
  listBookings,
  hoursInfo,
};
