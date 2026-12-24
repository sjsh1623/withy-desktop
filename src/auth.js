'use strict';

const { shell } = require('electron');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const {
  GOOGLE_DESKTOP_CLIENT_ID, GOOGLE_DESKTOP_CLIENT_SECRET,
  GOOGLE_AUTH_ENDPOINT, GOOGLE_TOKEN_ENDPOINT,
} = require('./config');
const { t, lang } = require('./strings');

/** 결과를 받을 곳. `(result, focus)` — focus 가 true 면 앱을 앞으로 가져온다. */
let onResult = () => {};

/** @type {{ server: import('node:http').Server, timer: NodeJS.Timeout } | null} */
let authListener = null;

const AUTH_TIMEOUT_MS = 5 * 60 * 1000;

function endExternalAuth() {
  if (!authListener) return;
  clearTimeout(authListener.timer);
  try { authListener.server.close(); } catch { /* already closing */ }
  authListener = null;
}

function authDonePage(ok) {
  const title = t(ok ? 'authOkTitle' : 'authFailTitle');
  const body = t(ok ? 'authOkBody' : 'authFailBody');
  return `<!doctype html><html lang="${lang()}"><head><meta charset="utf-8">
<title>${t('app')}</title><style>
body{margin:0;height:100vh;display:grid;place-items:center;background:#F4F6F8;
font-family:-apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Segoe UI",system-ui,sans-serif;color:#191F28}
.c{text-align:center;max-width:22rem;padding:24px}
h1{font-size:19px;margin:0 0 8px;letter-spacing:-.02em}
p{margin:0;font-size:14px;line-height:1.6;color:#4E5968}
</style></head><body><div class="c"><h1>${title}</h1><p>${body}</p></div>
<script>
  // Close the tab we borrowed. Browsers refuse window.close() on tabs a script
  // didn't open, but a tab handed over by the OS and then only *redirected*
  // (Google's authorize hops are 302s, which replace rather than push history)
  // still qualifies — measured on Chrome, including through the redirect
  // chain. If a browser declines, the message above is the fallback, so this
  // degrades to exactly the previous behaviour.
  setTimeout(function () { try { window.close(); } catch (e) {} }, 400);
</script>
</body></html>`;
}

function b64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Swaps the authorization code for tokens. PKCE stands in for a client secret. */
function exchangeCode({ code, verifier, redirectUri }) {
  const body = new URLSearchParams({
    code,
    client_id: GOOGLE_DESKTOP_CLIENT_ID,
    client_secret: GOOGLE_DESKTOP_CLIENT_SECRET,
    code_verifier: verifier,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  }).toString();

  return new Promise((resolve, reject) => {
    const req = https.request(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(body),
      },
    }, res => {
      let raw = '';
      res.on('data', c => { raw += c; });
      res.on('end', () => {
        try {
          const json = JSON.parse(raw);
          if (json.id_token) resolve(json.id_token);
          else reject(new Error(json.error_description || json.error || 'no id_token'));
        } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.end(body);
  });
}

/**
 * Google sign-in through the system browser (RFC 8252).
 *
 * Electron cannot perform a passkey ceremony — WebAuthn's platform
 * authenticator needs Chromium wired into macOS through a browser-only
 * entitlement — so an in-app popup dead-ends at "complete sign-in using your
 * passkey". Every desktop app that supports Google sign-in solves this the
 * same way: send the user to their real browser, listen on loopback for the
 * redirect, exchange the code with PKCE.
 *
 * Loopback rather than a custom scheme because the port is held by *this*
 * process — no other local app can claim it, whereas anyone may register
 * `withy://`. `state` is checked to reject a redirect we didn't start.
 */
function beginExternalAuth(provider) {
  endExternalAuth();

  const state = b64url(crypto.randomBytes(24));
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());

  // Captured at listen time. Reading `server.address()` inside the request
  // handler crashed with "Cannot read properties of null": the browser fetches
  // /favicon.ico right after rendering the return page, by which point we have
  // already closed the listener and address() is null.
  let port = 0;
  let settled = false;

  const server = http.createServer((req, res) => {
    let u = null;
    try { u = new URL(req.url || '/', `http://127.0.0.1:${port}`); } catch { /* ignore */ }

    // Only the redirect itself carries these. Anything else — favicon, a
    // reload, a stray probe — must not be mistaken for the callback, and must
    // not run once we've already answered.
    const isCallback = !!u && (u.searchParams.has('code') || u.searchParams.has('error'));
    if (settled || !isCallback) {
      res.writeHead(204).end();
      return;
    }
    settled = true;

    let code = null;
    let failure = 'no_code';
    if (u.searchParams.get('state') !== state) failure = 'state_mismatch';
    else if (u.searchParams.get('error')) failure = u.searchParams.get('error');
    else code = u.searchParams.get('code');

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    // Deliberately does not claim success: the token exchange still has to
    // happen, and the app is the one that knows whether it worked.
    res.end(authDonePage(!!code));

    const redirectUri = `http://127.0.0.1:${port}`;
    endExternalAuth();

    const deliver = (idToken, error) => {
      onResult({ provider, idToken: idToken || null, error: error || null }, true);
    };

    if (!code) { deliver(null, failure); return; }
    exchangeCode({ code, verifier, redirectUri })
      .then(idToken => deliver(idToken, null))
      .catch(err => deliver(null, err?.message || 'exchange_failed'));
  });

  server.on('error', () => {
    endExternalAuth();
    onResult({ provider, idToken: null, error: 'listen_failed' }, false);
  });

  // Port 0 = the OS picks a free one. Google allows any port on the loopback
  // address for installed-app clients, so nothing needs pre-registering.
  server.listen(0, '127.0.0.1', () => {
    port = server.address().port;
    const url = new URL(GOOGLE_AUTH_ENDPOINT);
    url.searchParams.set('client_id', GOOGLE_DESKTOP_CLIENT_ID);
    url.searchParams.set('redirect_uri', `http://127.0.0.1:${port}`);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', challenge);
    url.searchParams.set('code_challenge_method', 'S256');
    void shell.openExternal(url.toString());
  });

  const timer = setTimeout(() => {
    endExternalAuth();
    onResult({ provider, idToken: null, error: 'timeout' }, false);
  }, AUTH_TIMEOUT_MS);

  authListener = { server, timer };
}

module.exports = {
  beginExternalAuth,
  endExternalAuth,
  onAuthResult(handler) { onResult = handler; },
};
