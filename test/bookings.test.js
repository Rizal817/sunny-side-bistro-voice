'use strict';
/**
 * bookings.test.js — unit tests for the reservation rules.
 * Run: npm test   (no network, no API keys, no Twilio account needed)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const DATA_FILE = path.join(__dirname, '..', 'data', 'bookings.json');

function resetStore() {
  try { fs.unlinkSync(DATA_FILE); } catch (_) { /* no file yet */ }
  delete require.cache[require.resolve('../lib/bookings')];
  return require('../lib/bookings');
}

function reloadStore() {
  // Re-require WITHOUT deleting the file: proves the booking survived on disk.
  delete require.cache[require.resolve('../lib/bookings')];
  return require('../lib/bookings');
}

function futureDate(daysAhead, skipMonday = true) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysAhead);
  // Avoid Mondays (closed) unless the test wants one.
  if (skipMonday && d.getUTCDay() === 1) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

test('booking a valid table succeeds and persists', () => {
  const b = resetStore();
  const date = futureDate(2);
  const res = b.book({ date, time: '19:00', party: 4, name: 'Alex', phone: '+15550001111' });
  assert.equal(res.ok, true);
  assert.equal(res.booking.id, 'B-1001');
  assert.equal(res.booking.time, '19:00');
  // A fresh load sees the same booking (it is on disk, not in memory only).
  const b2 = reloadStore();
  const list = b2.listBookings({});
  assert.equal(list.length, 1);
  assert.equal(list[0].id, 'B-1001');
});

test('times round to the nearest half hour', () => {
  const b = resetStore();
  const res = b.book({ date: futureDate(2), time: '19:15', party: 2, name: 'Sam', phone: null });
  assert.equal(res.ok, true);
  assert.equal(res.booking.time, '19:30');
});

test('Mondays are closed', () => {
  const b = resetStore();
  // Find the next Monday.
  const d = new Date();
  do { d.setUTCDate(d.getUTCDate() + 1); } while (d.getUTCDay() !== 1);
  const monday = d.toISOString().slice(0, 10);
  const res = b.book({ date: monday, time: '19:00', party: 2, name: 'Sam', phone: null });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'closed_monday');
});

test('past dates and parties over 12 are rejected', () => {
  const b = resetStore();
  const past = b.book({ date: '2020-01-01', time: '19:00', party: 2, name: 'Sam', phone: null });
  assert.equal(past.ok, false);
  assert.equal(past.reason, 'past_date');
  const big = b.book({ date: futureDate(2), time: '19:00', party: 20, name: 'Sam', phone: null });
  assert.equal(big.ok, false);
  assert.equal(big.reason, 'bad_party');
});

test('a slot fills up at 10 tables', () => {
  const b = resetStore();
  const date = futureDate(3);
  for (let i = 0; i < 10; i += 1) {
    const res = b.book({ date, time: '19:00', party: 2, name: `Guest ${i}`, phone: null });
    assert.equal(res.ok, true, `booking ${i} should succeed`);
  }
  const full = b.book({ date, time: '19:00', party: 2, name: 'Late Guest', phone: null });
  assert.equal(full.ok, false);
  assert.equal(full.reason, 'slot_full');
});

test('modify and cancel work, unknown references fail cleanly', () => {
  const b = resetStore();
  const date = futureDate(2);
  const res = b.book({ date, time: '18:00', party: 2, name: 'Alex', phone: null });
  assert.equal(res.ok, true);
  const id = res.booking.id;

  const mod = b.modify(id, { new_time: '19:30' });
  assert.equal(mod.ok, true);
  assert.equal(mod.booking.time, '19:30');

  const missing = b.modify('B-9999', { new_time: '19:00' });
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'not_found');

  const cancelled = b.cancel(id);
  assert.equal(cancelled.ok, true);
  assert.equal(cancelled.booking.status, 'cancelled');

  const again = b.cancel(id);
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'not_active');
});

test('listBookings filters by phone', () => {
  const b = resetStore();
  const date = futureDate(2);
  b.book({ date, time: '18:00', party: 2, name: 'Alex', phone: '+15550001111' });
  b.book({ date, time: '19:00', party: 4, name: 'Sam', phone: '+15550002222' });
  assert.equal(b.listBookings({ phone: '+15550001111' }).length, 1);
  assert.equal(b.listBookings({}).length, 2);
});
