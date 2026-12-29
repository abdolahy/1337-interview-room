// Serves the Worker over plain HTTP on this computer. It simulates the hosting
// platform's sign-in, so it must never be reachable from the network.

import http from 'node:http';
import worker from '../../worker/index.js';

export const REVIEWER_EMAIL = 'reviewer@example.invalid';

const MAX_BODY_BYTES = 1024 * 1024;

export function createReviewServer(settings) {
  // respond() replaces the platform headers itself, so the demo can trust them. With 42
  // sign-in they stay untrusted, because the reviewer is not a real account.
  const env = { ...settings, TRUST_PLATFORM_SIGN_IN: settings.DEMO_MODE };
  return http.createServer(async (incoming, outgoing) => {
    try {
      await respond(env, incoming, outgoing);
    } catch (error) {
      console.error(error.message);
      if (!outgoing.headersSent) outgoing.writeHead(500);
      outgoing.end('Local review error');
    }
  });
}

async function respond(env, incoming, outgoing) {
  // Another website can point its own domain at 127.0.0.1; the Host header reveals that.
  const { host } = incoming.headers;
  const port = incoming.socket.localPort;
  if (host !== `localhost:${port}` && host !== `127.0.0.1:${port}`) {
    return outgoing.writeHead(403).end('Local review only.');
  }
  if (!incoming.url.startsWith('/')) return outgoing.writeHead(400).end('Invalid address.');

  const body = await readBody(incoming);
  if (!body) return outgoing.writeHead(413).end('Request too large');

  const hasBody = !['GET', 'HEAD'].includes(incoming.method);
  const response = await worker.fetch(new Request(`http://${host}${incoming.url}`, {
    method: incoming.method,
    headers: toWorkerHeaders(incoming.headers),
    body: hasBody ? body : undefined
  }), env);
  await send(outgoing, response);
}

/** The body, or null when it is too large. The rest is still read, so the reply arrives. */
async function readBody(incoming) {
  const chunks = [];
  let size = 0;
  for await (const chunk of incoming) {
    size += chunk.length;
    if (size <= MAX_BODY_BYTES) chunks.push(chunk);
  }
  return size <= MAX_BODY_BYTES ? Buffer.concat(chunks) : null;
}

function toWorkerHeaders(incoming) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(incoming)) {
    // Only the hosting platform may set these, never the browser.
    if (name.startsWith('oai-authenticated-')) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  headers.set('oai-authenticated-user-id', 'local-reviewer');
  headers.set('oai-authenticated-user-email', REVIEWER_EMAIL);
  if (headers.has('cookie')) {
    headers.set('cookie', headers.get('cookie').replace(/\blocal-reservation/g, '__Host-reservation'));
  }
  return headers;
}

async function send(outgoing, response) {
  outgoing.statusCode = response.status;
  for (const [name, value] of response.headers) {
    if (name !== 'set-cookie') outgoing.setHeader(name, value);
  }
  // Browsers accept __Host- and Secure cookies only over HTTPS.
  const cookies = response.headers.getSetCookie().map(cookie => cookie
    .replace(/^__Host-reservation/, 'local-reservation')
    .replace(/; Secure(?=;|$)/, ''));
  if (cookies.length) outgoing.setHeader('Set-Cookie', cookies);
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}
