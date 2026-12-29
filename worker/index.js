import { handleApi } from './api.js';
import { ASSETS, PAGE } from './assets.generated.js';
import { demoSignIn, demoSignOut } from './auth/demo.js';
import { handleIntraRoute } from './auth/intra42.js';
import { fromBase64 } from './bytes.js';
import { isDemo } from './config.js';
import { publicAppId } from './discord/config.js';
import { handleInteraction } from './discord/interactions.js';
import { deliverReminders } from './discord/reminders.js';
import { fail } from './http.js';

// Scripts and stylesheets load only from this site. Inline style attributes are
// allowed because the calendar positions its blocks with them.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const staticHeaders = type => ({
  'content-type': type,
  'x-content-type-options': 'nosniff'
});

function servePage(env) {
  const page = PAGE.replace('__DEMO_MODE__', String(isDemo(env))).replace('__DISCORD_APP__', publicAppId(env));
  return new Response(page, {
    headers: {
      ...staticHeaders('text/html; charset=utf-8'),
      'cache-control': 'no-store',
      'referrer-policy': 'same-origin',
      'cross-origin-opener-policy': 'same-origin',
      'content-security-policy': CONTENT_SECURITY_POLICY
    }
  });
}

/** Browsers keep the files but check for a new version on every load. */
function serveAsset(req, { type, body, base64, etag }) {
  const headers = { ...staticHeaders(type), 'cache-control': 'no-cache', etag };
  if (req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers });
  return new Response(body ?? fromBase64(base64), { headers });
}

function route(req, env) {
  const url = new URL(req.url);
  const path = url.pathname;

  if (path === '/' || path === '/staff') return servePage(env);
  if (Object.hasOwn(ASSETS, path)) return serveAsset(req, ASSETS[path]);
  if (path === '/discord/interactions') return handleInteraction(req, env);
  if (path === '/discord/reminders') return deliverReminders(req, env);
  if (path === '/api/demo-login') return demoSignIn(req, env, url);
  if (path === '/api/demo-logout') return demoSignOut(req, env, url);
  if (path.startsWith('/auth/42/')) return handleIntraRoute(req, env, url);
  if (path.startsWith('/api/')) return handleApi(req, env, url);
  return new Response('Not found', { status: 404 });
}

export default {
  async fetch(req, env) {
    try {
      return await route(req, env);
    } catch (error) {
      console.error('Request failed:', error.message);
      return fail('Something broke on our side. Try again.', 500);
    }
  }
};
