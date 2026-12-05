'use strict';
/**
 * twilio-signature.js — optional validation of Twilio's X-Twilio-Signature.
 *
 * Twilio signs every request it makes to your server (webhooks and the
 * Conversation Relay WebSocket upgrade) with HMAC-SHA1 over the full URL
 * (query parameters sorted alphabetically) using your auth token:
 *   signature = base64( HMAC-SHA1( authToken, url ) )
 *
 * Validation is OFF by default (RELAY_ENFORCE_SIGNATURE=false). Turn it on
 * only after a real call has proven the handshake works — a wrong
 * implementation here would reject every legitimate call. When off, the
 * server logs a warning for requests that fail validation but still serves
 * them, so you can confirm the check passes in the logs before enforcing it.
 */

const crypto = require('crypto');

function computeSignature(authToken, url) {
  return crypto.createHmac('sha1', authToken).update(Buffer.from(url, 'utf-8')).digest('base64');
}

/** Rebuild the canonical URL Twilio signed: path + sorted query string. */
function canonicalUrl(req) {
  const proto = (req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const u = new URL(`${proto}://${host}${req.url}`);
  const params = [...u.searchParams.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const qs = params.map(([k, v]) => `${k}=${v}`).join('&');
  return u.origin + u.pathname + (qs ? `?${qs}` : '');
}

function isValidTwilioRequest(req) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  const signature = req.headers['x-twilio-signature'];
  if (!token || !signature) return { valid: false, reason: !token ? 'no_auth_token' : 'no_signature' };
  const expected = computeSignature(token, canonicalUrl(req));
  // Constant-time compare to avoid timing leaks.
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return { valid: false, reason: 'mismatch' };
  return { valid: crypto.timingSafeEqual(a, b), reason: 'mismatch' };
}

module.exports = { computeSignature, canonicalUrl, isValidTwilioRequest };
