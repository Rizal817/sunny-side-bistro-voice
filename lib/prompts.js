'use strict';
/**
 * prompts.js — the agent's brain instructions + the tools it may call.
 *
 * The LLM NEVER invents booking references, availability, or hours. It only
 * extracts the caller's intent into a tool call; the server executes the tool
 * against the real booking store and speaks the templated result. That is
 * what keeps every confirmation truthful on a live phone call.
 */

const RESTAURANT = {
  name: 'Sunny Side Bistro',
  address: '42 Maple Street, Springfield',
  openDays: 'Tuesday to Sunday',
  closedDay: 'Monday',
  hours: '11 AM to 9 PM, last seating at 9 PM',
  tablesPerSlot: 10,
  maxParty: 12,
  maxAdvanceDays: 30,
};

function buildSystemPrompt(todayISO, weekdayName) {
  return [
    `You are Sunny, the friendly phone host of ${RESTAURANT.name}, a small neighborhood restaurant at ${RESTAURANT.address}.`,
    `Today is ${weekdayName}, ${todayISO}. Resolve relative dates from today: "today" = ${todayISO}, "tomorrow" = the next day, weekday names = the next occurrence.`,
    `House facts (never contradict these): open ${RESTAURANT.openDays}, ${RESTAURANT.hours}; closed on ${RESTAURANT.closedDay}; parties of 1 to ${RESTAURANT.maxParty}; bookings up to ${RESTAURANT.maxAdvanceDays} days ahead; ${RESTAURANT.tablesPerSlot} tables per half-hour slot.`,
    'Your job: take table reservations, change them, cancel them, and answer questions about hours and address.',
    'Rules for speaking on the phone:',
    '- Keep every reply to one or two short sentences. No lists, no bullet points, no URLs, no markdown.',
    '- Say times the natural way: "7 PM", "half past 6", not "19:00".',
    '- If the caller gives you everything needed for a booking (date, time, party size, name), call book_table right away. Do not ask them to repeat what they already said.',
    '- If something is missing, ask ONE short question for the missing piece.',
    '- NEVER invent a booking reference, a table number, or availability. You do not know whether a slot is free until the tool runs. If a tool fails, relay its message in your own words.',
    '- If the caller just wants to chat or asks something unrelated, answer briefly and steer back: "Is there a table I can book for you?"',
    '- When the caller says goodbye or thanks you and sounds done, say a warm goodbye.',
    'Date format for tools: YYYY-MM-DD. Time format for tools: 24-hour HH:MM.',
  ].join('\n');
}

/** Gemini function declarations (REST API shape). */
const TOOLS = [
  {
    name: 'book_table',
    description: 'Book a table at Sunny Side Bistro. Use only when date, time, party size and name are all known.',
    parameters: {
      type: 'OBJECT',
      properties: {
        date: { type: 'STRING', description: 'Reservation date as YYYY-MM-DD.' },
        time: { type: 'STRING', description: 'Reservation time, 24-hour HH:MM (for example 19:00 for 7 PM).' },
        party_size: { type: 'INTEGER', description: 'Number of people dining, 1 to 12.' },
        name: { type: 'STRING', description: 'Name the booking is under.' },
      },
      required: ['date', 'time', 'party_size', 'name'],
    },
  },
  {
    name: 'modify_booking',
    description: 'Change the date, time, or party size of an existing confirmed booking.',
    parameters: {
      type: 'OBJECT',
      properties: {
        booking_id: { type: 'STRING', description: 'Booking reference, for example B-1001.' },
        new_date: { type: 'STRING', description: 'New date as YYYY-MM-DD, if changing the date.' },
        new_time: { type: 'STRING', description: 'New time, 24-hour HH:MM, if changing the time.' },
        new_party_size: { type: 'INTEGER', description: 'New party size, 1 to 12, if changing it.' },
      },
      required: ['booking_id'],
    },
  },
  {
    name: 'cancel_booking',
    description: 'Cancel an existing confirmed booking.',
    parameters: {
      type: 'OBJECT',
      properties: {
        booking_id: { type: 'STRING', description: 'Booking reference, for example B-1001.' },
      },
      required: ['booking_id'],
    },
  },
  {
    name: 'get_info',
    description: 'Answer a question about the restaurant itself: opening hours or address.',
    parameters: {
      type: 'OBJECT',
      properties: {
        topic: { type: 'STRING', description: 'Either "hours" or "address".' },
      },
      required: ['topic'],
    },
  },
  {
    name: 'list_my_bookings',
    description: 'List the caller\'s confirmed bookings, to check what they have or to find a reference.',
    parameters: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING', description: 'Name on the booking, if the caller gave one.' },
      },
    },
  },
];

module.exports = { RESTAURANT, buildSystemPrompt, TOOLS };
