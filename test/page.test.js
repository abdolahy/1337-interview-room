import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ASSETS } from '../worker/assets.generated.js';
import { DEMO_ENV, ORIGIN, createSite } from './helpers.js';

const SCRIPTS = Object.entries(ASSETS).filter(([path]) => path.endsWith('.js'));

test('students and staff get the same page, with scripts limited to this site', async t => {
  const site = createSite(t);
  for (const path of ['/', '/staff']) {
    const response = await site.get(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/html/);
    const policy = response.headers.get('content-security-policy');
    assert.match(policy, /default-src 'self'/);
    assert.doesNotMatch(policy, /script-src|unsafe-eval/);
  }
});

test('the page has no inline scripts or event handlers', async t => {
  const page = await (await createSite(t).get('/')).text();
  assert.doesNotMatch(page, /<script(?![^>]*\ssrc=)/i);
  assert.doesNotMatch(page, /<[^>]+\son[a-z]+\s*=/i);
});

test('scripts never write inline event handlers, which the page policy would block', () => {
  for (const [path, { body }] of SCRIPTS) {
    assert.doesNotMatch(body, /\son[a-z]+=["']/, path);
  }
});

test('the page knows whether it is the demo', async t => {
  const demo = await (await createSite(t, DEMO_ENV).get('/')).text();
  const live = await (await createSite(t).get('/')).text();
  assert.match(demo, /data-demo="true"/);
  assert.match(live, /data-demo="false"/);
});

test('every file that the page loads is served with its type', async t => {
  const site = createSite(t);
  const page = await (await site.get('/')).text();
  const paths = [...page.matchAll(/(?:src|href)="(\/[^"]+\.(?:js|css))"/g)].map(match => match[1]);
  assert.ok(paths.some(path => path.endsWith('.js')));
  assert.ok(paths.some(path => path.endsWith('.css')));
  for (const path of paths) {
    const response = await site.get(path);
    assert.equal(response.status, 200, path);
    const type = path.endsWith('.js') ? /^text\/javascript/ : /^text\/css/;
    assert.match(response.headers.get('content-type'), type);
  }
});

test('every module import points to a served file', () => {
  for (const [path, { body }] of SCRIPTS) {
    for (const [, target] of body.matchAll(/(?:from|import)\s+'([^']+)'/g)) {
      const { pathname } = new URL(target, ORIGIN + path);
      assert.ok(Object.hasOwn(ASSETS, pathname), `${path} imports ${target}`);
    }
  }
});

test('every browser script is valid JavaScript', () => {
  const folder = fileURLToPath(new URL('../web/', import.meta.url));
  for (const name of readdirSync(folder).filter(file => file.endsWith('.js'))) {
    const { status, stderr } = spawnSync(process.execPath, ['--check', folder + name], { encoding: 'utf8' });
    assert.equal(status, 0, stderr);
  }
});

test('a file that the browser already has is not sent again', async t => {
  const site = createSite(t);
  const etag = (await site.get('/assets/app.js')).headers.get('etag');
  assert.equal((await site.get('/assets/app.js', { 'if-none-match': etag })).status, 304);
  assert.equal((await site.get('/assets/app.js', { 'if-none-match': '"old"' })).status, 200);
});

test('the page offers the Discord app only while the bot is on, without its token', async t => {
  const appId = '123456789012345678';
  const token = `${btoa(appId)}.secret.part`;
  const pageWith = async settings => (await createSite(t, { ...DEMO_ENV, ...settings }).get('/')).text();
  const page = await pageWith({ DISCORD_BOT_TOKEN: token, DISCORD_DATA_KEY: 'a'.repeat(64) });
  assert.match(page, new RegExp(`data-discord-app="${appId}"`));
  assert.doesNotMatch(page, /secret/);
  assert.match(await pageWith({}), /data-discord-app=""/);
  assert.match(await pageWith({ DISCORD_BOT_TOKEN: 'not a token', DISCORD_DATA_KEY: 'a'.repeat(64) }), /data-discord-app=""/);
});

test('unknown addresses are not found', async t => {
  const site = createSite(t);
  for (const path of ['/unknown', '/assets/unknown.js', '/assets/constructor']) {
    assert.equal((await site.get(path)).status, 404, path);
  }
});
