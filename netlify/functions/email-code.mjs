// Email verification codes for the website's forms (see netlify/lib/email-code.mjs).
// POST /.netlify/functions/email-code
//   {"action":"send","email":"..."}                           → {"ok":true,"configured":true,"challenge":"..."}
//   {"action":"verify","email":"...","code":"123456","challenge":"..."} → {"ok":true,"token":"..."}
// When verification isn't set up yet it answers {"ok":true,"configured":false} and the forms
// send as they always have.
import { getStore } from '@netlify/blobs';
import { checkEmail } from '../lib/email-check.mjs';
import { isConfigured, normalise, newChallenge, sendCodeEmail, unsign, codeMatches, newProof, MAX_TRIES, MAX_SENDS_PER_HOUR } from '../lib/email-code.mjs';

const json = (status, body) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

// Short lived counters in Netlify Blobs. If Blobs isn't available the limits are skipped,
// never the verification itself.
async function counter(key, windowMs) {
  try {
    const store = getStore('email-codes');
    const now = Date.now();
    const saved = (await store.get(key, { type: 'json' })) ?? { n: 0, since: now };
    const fresh = now - saved.since > windowMs ? { n: 0, since: now } : saved;
    fresh.n += 1;
    await store.setJSON(key, fresh);
    return fresh.n;
  } catch (err) {
    console.warn('email-code: counter unavailable', err.message);
    return 0;
  }
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { ok: false });
  let body;
  try {
    body = await req.json();
  } catch {
    return json(400, { ok: false, message: 'Bad request.' });
  }
  const email = normalise(body.email);
  if (!email || email.length > 254) return json(400, { ok: false, message: 'Please add your email address.' });
  if (!isConfigured()) return json(200, { ok: true, configured: false });

  if (body.action === 'send') {
    const check = await checkEmail(email);
    if (!check.ok) return json(200, check);
    const sends = await counter(`send:${email}`, 3_600_000);
    if (sends > MAX_SENDS_PER_HOUR) {
      return json(200, { ok: false, reason: 'too-many', message: 'We’ve sent a few codes to that address already. Check your inbox and spam folder, or try again in an hour.' });
    }
    const { code, challenge } = newChallenge(email);
    try {
      await sendCodeEmail(email, code);
    } catch (err) {
      console.error('email-code: sending failed', err.message);
      return json(200, { ok: false, reason: 'send-failed', message: 'We couldn’t send the code just now. Please try again in a minute.' });
    }
    return json(200, { ok: true, configured: true, challenge });
  }

  if (body.action === 'verify') {
    const data = unsign(body.challenge, 'c');
    if (!data) return json(200, { ok: false, reason: 'expired', message: 'That code has run out. Send a new one and try again.' });
    const tries = await counter(`try:${data.id}`, 3_600_000);
    if (tries > MAX_TRIES) return json(200, { ok: false, reason: 'too-many', message: 'Too many wrong codes. Send a new one and try again.' });
    if (!codeMatches(data, email, body.code)) return json(200, { ok: false, reason: 'wrong', message: 'That code isn’t right. Check the email and try again.' });
    return json(200, { ok: true, token: newProof(email) });
  }

  return json(400, { ok: false, message: 'Bad request.' });
};
