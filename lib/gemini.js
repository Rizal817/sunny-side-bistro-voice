'use strict';
/**
 * gemini.js — Google Gemini API client (REST, no SDK) for the voice agent.
 *
 * Free tier, no credit card: an API key from Google AI Studio
 * (https://aistudio.google.com/apikey) is enough. Tokens are free of charge on
 * the models below; what is capped is the RATE (requests per minute / day).
 * Google does not publish per-model free-tier RPM/RPD numbers; AI Studio shows
 * your project's own limits. Third-party checks (Sep-Oct 2026) reported
 * roughly 5 RPM / 20 RPD for Flash and 15 RPM / 500 RPD for Flash-Lite, which
 * is why Flash-Lite is the primary model here: one caller turn costs one
 * request, so 500/day is ~40 demo calls a day, while 20/day would be ~2.
 *
 * Strategy: primary gemini-3.5-flash-lite, fallback gemini-3.8-flash.
 * On 429/503: wait 2s, retry once on the same model, then try the next model.
 * On total failure the caller gets a polite spoken fallback, never silence.
 */

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

// Free-tier models, cheapest-first. Overridable with GEMINI_MODEL (primary only).
const DEFAULT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash'];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function modelsInOrder() {
  const primary = (process.env.GEMINI_MODEL || '').trim();
  if (primary) return [primary, ...DEFAULT_MODELS.filter((m) => m !== primary)];
  return [...DEFAULT_MODELS];
}

/**
 * One generateContent call.
 * @param {string} model
 * @param {string} systemPrompt
 * @param {Array<{role:'user'|'model', text:string}>} history
 * @param {Array} tools - Gemini function declarations
 * @param {AbortSignal} [signal]
 * @returns {Promise<{text: string|null, functionCall: {name:string,args:Object}|null}>}
 */
async function generateOnce(model, systemPrompt, history, tools, signal) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const err = new Error('GEMINI_API_KEY is not set');
    err.code = 'no_api_key';
    throw err;
  }
  const url = `${GEMINI_API_BASE}/${model}:generateContent`;
  const contents = history.map((m) => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: m.text }],
  }));
  const body = {
    system_instruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: { temperature: 0.7, maxOutputTokens: 400 },
  };
  if (tools && tools.length) body.tools = [{ functionDeclarations: tools }];

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });

  if (res.status === 429 || res.status === 503) {
    const err = new Error(`Gemini rate limited (${res.status}) on ${model}`);
    err.code = 'rate_limited';
    err.status = res.status;
    throw err;
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    const err = new Error(`Gemini API error ${res.status} on ${model}: ${detail.slice(0, 300)}`);
    err.code = 'api_error';
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  let text = null;
  let functionCall = null;
  for (const part of parts) {
    if (part.functionCall) functionCall = { name: part.functionCall.name, args: part.functionCall.args || {} };
    if (typeof part.text === 'string') text = (text || '') + part.text;
  }
  return { text: text ? text.trim() : null, functionCall };
}

/**
 * Chat with fallback across models. Returns the model's text and/or function call.
 * Throws on total failure (caller turns it into a spoken apology).
 */
async function chat(systemPrompt, history, tools, signal) {
  let lastError = null;
  for (const model of modelsInOrder()) {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await generateOnce(model, systemPrompt, history, tools, signal);
      } catch (err) {
        lastError = err;
        if (err.code === 'no_api_key' || err.code === 'api_error') throw err;
        if (err.name === 'AbortError') throw err;
        // rate_limited: wait 2s, retry once on the same model, then next model.
        if (attempt === 0) await sleep(2000);
      }
    }
  }
  throw lastError || new Error('Gemini request failed');
}

module.exports = { chat, modelsInOrder, GEMINI_API_BASE };
