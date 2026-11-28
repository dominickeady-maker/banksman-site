// Email verification for the website's forms: we email a 6 digit code, the visitor types it in,
// and only then can the form send. Used by netlify/functions/email-code.mjs (sending and checking
// codes) and netlify/functions/submission-created.mjs (refusing submissions without a valid proof).
//
// Nothing is stored about the visitor. The code's details travel back and forth inside a signed
// "challenge", and a confirmed email gets a signed "proof" token that the form sends along with it
// (hidden field email_token). Both are signed with EMAIL_CODE_SECRET, so they can't be forged.
// Netlify Blobs only keeps short lived counters, to stop people guessing codes or spamming inboxes.
//
// Environment variables in Netlify (Site configuration → Environment variables, scope: Functions):
//   RESEND_API_KEY     API key from resend.com (the service that sends the code emails)
//   EMAIL_CODE_SECRET  any long random string (40+ characters). Changing it logs everyone out.
//   EMAIL_FROM         optional, defaults to "Banksman <hello@banksman.app>" (domain must be verified in Resend)
// Until RESEND_API_KEY and EMAIL_CODE_SECRET are both set, verification is switched off and the
// forms work exactly as before. See EMAIL_VERIFICATION_SETUP.md.
import { createHmac, createHash, randomInt, randomBytes, timingSafeEqual } from 'node:crypto';

export const CODE_MINUTES = 10; // how long a code works
export const PROOF_HOURS = 24; // how long a confirmed email stays confirmed
export const MAX_TRIES = 5; // wrong codes allowed per code
export const MAX_SENDS_PER_HOUR = 5; // codes per email address per hour

// The forms that need a confirmed email before they send.
export const VERIFIED_FORMS = new Set(['demo-access', 'contact-request', 'support', 'chat-lead']);

export const isConfigured = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_CODE_SECRET);

const b64 = (s) => Buffer.from(s).toString('base64url');
const unb64 = (s) => Buffer.from(s, 'base64url').toString('utf8');
const sig = (body) => createHmac('sha256', process.env.EMAIL_CODE_SECRET).update(body).digest('base64url');
const sameText = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

export const normalise = (email) => String(email ?? '').trim().toLowerCase();
const hashCode = (code, email) => createHash('sha256').update(`${code}:${normalise(email)}:${process.env.EMAIL_CODE_SECRET}`).digest('base64url');

export function sign(data) {
  const body = b64(JSON.stringify(data));
  return `${body}.${sig(body)}`;
}

/** Returns the signed data, or null if the token is forged, broken or out of date. */
export function unsign(token, type) {
  if (typeof token !== 'string' || token.length > 2000 || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  if (!sameText(mac, sig(body))) return null;
  try {
    const data = JSON.parse(unb64(body));
    if (data.t !== type || typeof data.x !== 'number' || data.x < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

/** A fresh code and the challenge that goes back to the browser with it. */
export function newChallenge(email) {
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const id = randomBytes(9).toString('base64url');
  const challenge = sign({ t: 'c', id, e: normalise(email), h: hashCode(code, email), x: Date.now() + CODE_MINUTES * 60_000 });
  return { code, id, challenge };
}

/** True when this code matches this challenge for this email. */
export function codeMatches(challengeData, email, code) {
  return challengeData.e === normalise(email) && sameText(challengeData.h, hashCode(String(code ?? '').trim(), email));
}

export const newProof = (email) => sign({ t: 'v', e: normalise(email), x: Date.now() + PROOF_HOURS * 3_600_000 });

/** True when the form's email_token proves this email was confirmed. */
export function proofMatches(token, email) {
  const data = unsign(token, 'v');
  return Boolean(data && data.e === normalise(email));
}

export function codeEmail(code) {
  const text = [
    `Your Banksman code is ${code}`,
    '',
    `Type it into the form on banksman.app to confirm your email address. It works for ${CODE_MINUTES} minutes.`,
    '',
    "If you didn't ask for this, you can ignore this email. Nobody can use your address without the code.",
    '',
    'Dom and Matt, Banksman',
    'https://banksman.app',
  ].join('\n');
  const html = `<!doctype html><html><body style="margin:0;background:#0d1120;font-family:Arial,Helvetica,sans-serif;color:#f5f3ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0d1120;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#171c30;border:1px solid #2c3452;border-top:3px solid #ff7a2e;border-radius:10px">
<tr><td style="padding:28px 28px 8px"><img src="https://banksman.app/assets/banksman-logo.png" alt="Banksman.app" width="173" height="28" style="display:block"></td></tr>
<tr><td style="padding:12px 28px 0;font-size:16px;line-height:1.5;color:#c3c9de">Here's your code to confirm your email address:</td></tr>
<tr><td style="padding:16px 28px"><div style="font-family:'Courier New',monospace;font-size:36px;font-weight:700;letter-spacing:8px;color:#ff7a2e;background:#0d1120;border-radius:8px;padding:16px 0;text-align:center">${code}</div></td></tr>
<tr><td style="padding:0 28px 24px;font-size:14px;line-height:1.5;color:#8890a8">Type it into the form on banksman.app. It works for ${CODE_MINUTES} minutes. If you didn't ask for this, you can ignore this email.<br><br>Dom and Matt, Banksman</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: `Your Banksman code: ${code}`, text, html };
}

export async function sendCodeEmail(to, code) {
  const { subject, text, html } = codeEmail(code);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: process.env.EMAIL_FROM || 'Banksman <hello@banksman.app>', to: [to], subject, text, html }),
  });
  if (!res.ok) throw new Error(`Resend returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
}
