import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { ORIGIN, createSite } from './helpers.js';

const PNG_SIGNATURE = '89504e470d0a1a0a';

const getManifest = async site => (await site.get('/manifest.webmanifest')).json();

/** Runs the served service worker and returns its event listeners. */
async function loadServiceWorker(site, fetch) {
  const listeners = {};
  const self = { addEventListener: (type, listener) => { listeners[type] = listener; } };
  // There is no `caches` here, so any use of the cache fails.
  vm.runInNewContext(await (await site.get('/service-worker.js')).text(), { self, fetch, Response, URL });
  return listeners;
}

/** What the service worker answers, or undefined when it leaves the request to the browser. */
function answer(listeners, path, mode = 'navigate') {
  let response;
  listeners.fetch({
    request: { url: ORIGIN + path, mode },
    respondWith: value => { response = value; }
  });
  return response;
}

test('the manifest describes an installable app', async t => {
  const site = createSite(t);
  const response = await site.get('/manifest.webmanifest');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^application\/manifest\+json/);

  const manifest = await response.json();
  assert.equal(manifest.name, '1337 Interview Rooms');
  assert.equal(manifest.short_name, '1337 Rooms');
  assert.equal(manifest.display, 'standalone');
  for (const field of ['id', 'start_url', 'scope']) assert.equal(manifest[field], '/');
  assert.deepEqual(
    manifest.icons.map(icon => [icon.sizes, icon.purpose ?? 'any']),
    [['192x192', 'any'], ['512x512', 'any'], ['512x512', 'maskable']]
  );
  for (const { url } of manifest.shortcuts) assert.equal((await site.get(url)).status, 200);
});

test('every icon is a PNG of the declared size', async t => {
  const site = createSite(t);
  const { icons } = await getManifest(site);
  const touchIcon = { src: '/assets/icons/apple-touch-icon.png', sizes: '180x180' };
  for (const { src, sizes } of [...icons, touchIcon]) {
    const response = await site.get(src);
    assert.equal(response.headers.get('content-type'), 'image/png', src);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0, 8).toString('hex'), PNG_SIGNATURE, src);
    assert.equal(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`, sizes, src);
  }
});

test('the page links to the manifest and the touch icon', async t => {
  const page = await (await createSite(t).get('/')).text();
  assert.match(page, /<link rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(page, /<link rel="apple-touch-icon" href="\/assets\/icons\/apple-touch-icon\.png"/);
});

test('the service worker is served from the root', async t => {
  const response = await createSite(t).get('/service-worker.js');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type'), /^text\/javascript/);
  assert.equal(response.headers.get('cache-control'), 'no-cache');
});

test('pages come from the network, with an offline page only when that fails', async t => {
  const site = createSite(t);
  const page = new Response('page');
  const online = await loadServiceWorker(site, async () => page);
  assert.equal(await answer(online, '/'), page);

  const offline = await loadServiceWorker(site, async () => { throw new TypeError('Failed to fetch'); });
  for (const path of ['/', '/staff', '/?auth_error=login_failed']) {
    const response = await answer(offline, path);
    assert.equal(response.status, 503);
    assert.match(await response.text(), /You are offline/);
  }
});

test('the service worker leaves data, sign-in and assets to the browser', async t => {
  const listeners = await loadServiceWorker(createSite(t), () => assert.fail('must not fetch'));
  for (const path of ['/auth/42/start', '/auth/42/callback?code=x', '/api/session', '/discord/interactions']) {
    assert.equal(answer(listeners, path), undefined, path);
  }
  for (const path of ['/', '/api/session', '/assets/app.js']) {
    assert.equal(answer(listeners, path, 'cors'), undefined, path);
  }
});
