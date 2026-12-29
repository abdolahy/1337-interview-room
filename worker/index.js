import { handleApi } from './api.js';
import { ASSETS, PAGE } from './assets.generated.js';
import { demoSignIn, demoSignOut } from './auth/demo.js';
import { handleIntraRoute } from './auth/intra42.js';
import { isDemo } from './config.js';
import { handleInteraction } from './discord/interactions.js';
import { deliverReminders } from './discord/reminders.js';

// Scripts and stylesheets load only from this site. Inline style attributes are
// allowed because the calendar positions its blocks with them.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "style-src-attr 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'self' https://chatgpt.com"
].join('; ');

const staticHeaders = type => ({
  'content-type': `${type}; charset=utf-8`,
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff'
});

function servePage(env) {
  return new Response(PAGE.replace('__DEMO_MODE__', String(isDemo(env))), {
    headers: {
      ...staticHeaders('text/html'),
      'referrer-policy': 'same-origin',
      'content-security-policy': CONTENT_SECURITY_POLICY
    }
  });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const path = url.pathname;

    if (path === '/' || path === '/staff') return servePage(env);
    if (Object.hasOwn(ASSETS, path)) {
      return new Response(ASSETS[path].body, { headers: staticHeaders(ASSETS[path].type) });
    }
    if (path === '/discord/interactions') return handleInteraction(req, env);
    if (path === '/discord/reminders') return deliverReminders(req, env);
    if (path === '/api/demo-login') return demoSignIn(req, env, url);
    if (path === '/api/demo-logout') return demoSignOut(req, env, url);
    if (path.startsWith('/auth/42/')) return handleIntraRoute(req, env, url);
    if (path.startsWith('/api/')) return handleApi(req, env, url);
    return new Response('Not found', { status: 404 });
  }
};
