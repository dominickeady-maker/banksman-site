// The "we've emailed you a code" step shared by every form (EmailCheck.astro and the sales chat).
// confirmEmail() emails a 6 digit code, shows a small box under the email field to type it in, and
// resolves with a proof token once the code is right. The token goes in the form's hidden
// email_token field, and netlify/functions/submission-created.mjs checks it on the server.
// A confirmed address is remembered in this tab for a day, so nobody types a code twice.
const ENDPOINT = '/.netlify/functions/email-code';
const RESEND_AFTER = 30; // seconds before "Send a new code" works

type Result = { ok: boolean; configured?: boolean; challenge?: string; token?: string; message?: string; suggestion?: string };

const remembered = (email: string): string | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(`ev:${email}`) || 'null');
    return saved && saved.until > Date.now() ? saved.token : null;
  } catch { return null; }
};
const remember = (email: string, token: string) => {
  try { sessionStorage.setItem(`ev:${email}`, JSON.stringify({ token, until: Date.now() + 23 * 3_600_000 })); } catch { /* private mode */ }
};

async function call(body: Record<string, string>): Promise<Result> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(ENDPOINT, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
    if (!res.ok) return { ok: false, message: 'Something went wrong. Please try again.' };
    return await res.json();
  } catch {
    return { ok: false, message: 'We couldn’t reach our server. Check your signal and try again.' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Resolves with a proof token, '' if verification isn't switched on yet (send the form as normal),
 * or null if the visitor changed their email or closed the box (don't send).
 * Problems sending (a throwaway inbox, a typo) come back through onProblem.
 */
export async function confirmEmail(input: HTMLInputElement, after: HTMLElement, onProblem: (message: string, suggestion?: string) => void): Promise<string | null> {
  const email = input.value.trim().toLowerCase();
  const known = remembered(email);
  if (known) return known;

  const sent = await call({ action: 'send', email });
  if (sent.ok && sent.configured === false) return '';
  if (!sent.ok || !sent.challenge) { onProblem(sent.message || 'Please check your email address.', sent.suggestion); return null; }
  let challenge = sent.challenge;

  after.parentElement?.querySelector('.ev-panel')?.remove();
  const panel = document.createElement('div');
  panel.className = 'ev-panel';
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Confirm your email address');
  panel.innerHTML = `
    <p class="ev-intro">We’ve emailed a 6 digit code to <b></b>. Type it in to send the form.</p>
    <div class="ev-row">
      <input class="ev-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" aria-label="6 digit code" placeholder="123456">
      <button type="button" class="btn btn-primary ev-go">Confirm</button>
    </div>
    <p class="ev-msg" role="alert" hidden></p>
    <p class="ev-links"><button type="button" class="ev-link ev-resend" disabled>Send a new code</button> · <button type="button" class="ev-link ev-change">Change email</button></p>
    <p class="ev-hint">Can’t see it? Check your spam or junk folder.</p>`;
  (panel.querySelector('.ev-intro b') as HTMLElement).textContent = email;
  after.insertAdjacentElement('afterend', panel);
  const codeBox = panel.querySelector<HTMLInputElement>('.ev-code')!;
  const go = panel.querySelector<HTMLButtonElement>('.ev-go')!;
  const msg = panel.querySelector<HTMLElement>('.ev-msg')!;
  const resend = panel.querySelector<HTMLButtonElement>('.ev-resend')!;
  const say = (text: string) => { msg.textContent = text; msg.hidden = !text; };
  codeBox.focus();

  let wait = 0;
  const countdown = () => {
    clearInterval(wait);
    let left = RESEND_AFTER;
    resend.disabled = true;
    resend.textContent = `Send a new code (${left}s)`;
    wait = window.setInterval(() => {
      left -= 1;
      if (left <= 0) { clearInterval(wait); resend.disabled = false; resend.textContent = 'Send a new code'; }
      else resend.textContent = `Send a new code (${left}s)`;
    }, 1000);
  };
  countdown();

  return new Promise((resolve) => {
    const finish = (value: string | null) => { clearInterval(wait); panel.remove(); input.removeEventListener('input', changed); resolve(value); };
    const changed = () => finish(null);
    input.addEventListener('input', changed);
    panel.querySelector('.ev-change')!.addEventListener('click', () => { finish(null); input.focus(); input.select(); });

    resend.addEventListener('click', async () => {
      say('');
      resend.disabled = true;
      const again = await call({ action: 'send', email });
      if (again.ok && again.challenge) { challenge = again.challenge; codeBox.value = ''; codeBox.focus(); say('New code sent. Use the latest email.'); countdown(); }
      else { say(again.message || 'We couldn’t send a new code. Please try again.'); resend.disabled = false; }
    });

    const check = async () => {
      if (go.disabled) return;
      const code = codeBox.value.replace(/\D/g, '');
      if (code.length !== 6) { say('The code is 6 numbers.'); codeBox.focus(); return; }
      go.disabled = true; go.textContent = 'Checking…'; say('');
      const result = await call({ action: 'verify', email, code, challenge });
      go.disabled = false; go.textContent = 'Confirm';
      if (result.ok && result.token) { remember(email, result.token); finish(result.token); }
      else { say(result.message || 'That code isn’t right.'); codeBox.select(); }
    };
    go.addEventListener('click', check);
    codeBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
    codeBox.addEventListener('input', () => { if (codeBox.value.replace(/\D/g, '').length === 6) check(); });
  });
}
