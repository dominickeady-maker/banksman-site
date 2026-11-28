# Email verification on the website forms

The demo form, Request a call, Support and the sales chat's "Pass your details on" form ask for a
6 digit code before they send. We email the code; the visitor types it in under the email field.
Only addresses that can really receive email get through.

Until the two settings below are added in Netlify, this is **switched off** and the forms work as
they did before (the fake email checks still run). Turning it on needs no code change.

## 1. Set up Resend (sends the code emails)

1. Sign up at resend.com.
2. **Domains → Add domain → banksman.app.** Resend shows some DNS records (SPF, DKIM, and so on).
   Add them where banksman.app's DNS is managed, then click **Verify** in Resend.
3. **API Keys → Create API key** (permission: sending access). Copy it. Don't paste it in chat or email.

## 2. Add the settings in Netlify

Site configuration → Environment variables → Add a variable (scope: Functions):

| Key | Value |
|---|---|
| `RESEND_API_KEY` | the key from Resend |
| `EMAIL_CODE_SECRET` | any long random string, 40+ characters (a password generator is fine) |
| `EMAIL_FROM` | optional. Defaults to `Banksman <hello@banksman.app>` |

Then **Deploys → Trigger deploy** so the functions pick them up.

## 3. Test it

Fill in the Request a call form with your own email. You should get "Your Banksman code: 123456"
within a few seconds, and the form sends once you type it in.

## How it works (for whoever maintains it)

- `netlify/functions/email-code.mjs` sends and checks codes. Codes last 10 minutes, 5 wrong tries
  per code, and at most 5 codes per address per hour (counters in Netlify Blobs).
- Nothing about the visitor is stored. The code's details travel inside a signed "challenge", and a
  confirmed address gets a signed proof (hidden field `email_token`), valid for 24 hours.
- `netlify/functions/submission-created.mjs` bins any submission to those forms that arrives without
  a valid proof, so bots that skip the page don't get through either.
- The browser side is `src/scripts/email-verify.ts`.
