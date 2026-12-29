// Serves the test site on a public host, behind one shared password. The test accounts
// need no password of their own, so nothing is served without this one.

import { createHmac, timingSafeEqual } from 'node:crypto';
import { readCookie } from '../../worker/http.js';
import { isRateLimited } from '../../worker/rate-limit.js';
import { createServer, forward, readBody } from './review-server.mjs';

export const HEALTH_PATH = '/healthz';
const PASSWORD_PATH = '/password';
const COOKIE = '__Host-site-access';
const COOKIE_SECONDS = 30 * 24 * 60 * 60;
/** For everyone together: addresses can be changed or shared, so they are not a safe key. */
const MAX_ATTEMPTS_PER_MINUTE = 20;
const PAGES = ['/', '/staff'];

const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'referrer-policy': 'same-origin',
  'x-content-type-options': 'nosniff'
};

const keyed = (password, text) => createHmac('sha256', password).update(text).digest();

/** `host` is the site's public name, such as 'rooms.example.com'. */
export function createHostedServer(settings, { host, password }) {
  const origin = `https://${host}`;
  // Follows from the password, so changing the password signs everyone out.
  const pass = keyed(password, 'site access').toString('hex');
  const isEqual = (a, b) => timingSafeEqual(keyed(password, a), keyed(password, b));

  return createServer(async (incoming, outgoing) => {
    const url = URL.parse(incoming.url, origin);
    if (url?.pathname === HEALTH_PATH) return outgoing.writeHead(200).end('ok');
    if (incoming.headers.host !== host || url?.origin !== origin) return outgoing.writeHead(403).end('Unknown address.');
    outgoing.setHeader('strict-transport-security', 'max-age=31536000');
    outgoing.setHeader('x-robots-tag', 'noindex, nofollow');

    if (url.pathname === PASSWORD_PATH && incoming.method === 'POST') {
      const next = PAGES.includes(url.searchParams.get('next')) ? url.searchParams.get('next') : '/';
      const body = await readBody(incoming);
      if (isRateLimited('site-password', MAX_ATTEMPTS_PER_MINUTE)) {
        return askPassword(outgoing, 429, next, 'Too many attempts. Wait a minute and try again.');
      }
      if (!isEqual(new URLSearchParams(String(body ?? '')).get('password') ?? '', password)) {
        return askPassword(outgoing, 401, next, 'That password is not correct.');
      }
      return outgoing.writeHead(303, {
        location: next,
        'cache-control': 'no-store',
        'set-cookie': `${COOKIE}=${pass}; Path=/; Max-Age=${COOKIE_SECONDS}; Secure; HttpOnly; SameSite=Lax`
      }).end();
    }

    const cookies = new Headers({ cookie: incoming.headers.cookie ?? '' });
    if (isEqual(readCookie({ headers: cookies }, COOKIE), pass)) return forward(settings, incoming, outgoing, origin);
    if (PAGES.includes(url.pathname) || url.pathname === PASSWORD_PATH) {
      return askPassword(outgoing, 401, PAGES.includes(url.pathname) ? url.pathname : '/');
    }
    return outgoing.writeHead(401, { 'cache-control': 'no-store' }).end('Password required.');
  });
}

function askPassword(outgoing, status, next, problem = '') {
  outgoing.writeHead(status, PAGE_HEADERS).end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>1337 Interview Rooms</title>
  <style>
    body { display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 16px; box-sizing: border-box;
      background: #292d39; color: #292d39; font: 14px Futura, "Century Gothic", system-ui, sans-serif; }
    form { width: min(100%, 330px); padding: 34px 32px 28px; box-sizing: border-box; border-radius: 4px; background: #fff; text-align: center; }
    b { font-size: 34px; }
    h1 { margin: 14px 0 2px; font-size: 18px; font-weight: 500; }
    p { margin: 0; color: #666b78; }
    [role=alert] { margin-top: 16px; color: #b3363e; }
    label { display: block; margin: 22px 0 6px; text-align: left; }
    input, button { width: 100%; height: 40px; box-sizing: border-box; border: 1px solid #c9ccd3; border-radius: 0; font: inherit; }
    input { padding: 0 10px; font-size: 16px; }
    button { margin-top: 12px; border: 0; background: #1f7f82; color: #fff; text-transform: uppercase; cursor: pointer; }
  </style>
</head>
<body>
  <form method="post" action="${PASSWORD_PATH}?next=${encodeURIComponent(next)}">
    <b>1337</b>
    <h1>Interview room</h1>
    <p>Test version</p>
    ${problem && `<p role="alert">${problem}</p>`}
    <label for="password">Password</label>
    <input type="password" id="password" name="password" autocomplete="current-password" required autofocus>
    <button>Continue</button>
  </form>
</body>
</html>`);
}
