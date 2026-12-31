import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const origin = 'https://cabinet.example.test';
const local = 'http://127.0.0.1:3296';
const startWithMockVk = `
const tokens = JSON.parse(process.env.VK_GROUP_TOKENS);
const sent = new Set();
globalThis.fetch = async (url, { body }) => {
  const group = Object.keys(tokens).find(id => tokens[id] === body.get('access_token'));
  if (!group || !url.startsWith('https://api.vk.com/method/')) throw Error('Unexpected VK token');
  if (url.endsWith('messages.isMessagesFromGroupAllowed')) {
    if (body.get('group_id') !== group || body.get('user_id') !== '700') throw Error('Invalid permission check');
    return Response.json({ response: { is_allowed: group === '500' ? 0 : 1 } });
  }
  if (!url.endsWith('messages.send') || body.get('peer_id') !== '700' || group === '500'
    || body.get('message') !== 'Test ' + group || !Number(body.get('random_id')) || sent.has(group)) {
    throw Error('Invalid or duplicate send');
  }
  sent.add(group);
  return Response.json({ response: Number(group) + 1 });
};
await import('./server.mjs');
`;

function http(path, { internal = false, body, cookie, requestOrigin, serviceKey, operation } = {}) {
  const headers = internal ? {} : { Host: new URL(origin).host };
  if (body) {
    headers['Content-Type'] = 'application/json';
    headers.Origin = requestOrigin || (internal ? local : origin);
  }
  if (serviceKey) {
    headers.Authorization = 'Bearer ' + serviceKey;
    delete headers.Origin;
  }
  if (operation) headers['Idempotency-Key'] = operation;
  if (cookie) headers.Cookie = cookie;
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: internal ? 3296 : 3297, path,
      headers, method: body ? 'POST' : 'GET' }, async res => {
      try {
        res.setEncoding('utf8');
        let data = '';
        for await (const chunk of res) data += chunk;
        resolve({ status: res.statusCode, headers: res.headers, data });
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

async function startCabinet(data, plugin = join(data, 'absent.mjs')) {
  const app = spawn(process.execPath, ['--input-type=module', '-e', startWithMockVk], {
    env: { ...process.env, POSTDESK_MODULE: plugin, HOST: '127.0.0.1', PORT: '3296', VK_PUBLIC_PORT: '3297', DATA_DIR: data,
      ADMIN_WEB: '1', VK_PUBLIC_ORIGIN: origin, VK_APP_ID: '100', VK_APP_SECRET: 'mock-key',
      VK_GROUP_TOKENS: '{"200":"fixture-a","300":"fixture-b","400":"fixture-c","500":"fixture-denied"}',
      VK_API_VERSION: '5.199', VK_TEST_RECIPIENT_ID: '700' }, stdio: 'inherit',
  });
  const stopped = new Promise(resolve => { app.once('exit', resolve); app.once('error', resolve); });
  const stop = async () => { app.kill(); await stopped; };
  try {
    let status;
    for (let attempt = 0; attempt < 40 && status !== 200; attempt++) {
      status = (await http('/health', { internal: true }).catch(() => null))?.status;
      if (status !== 200) await sleep(100);
    }
    assert.equal(status, 200);
    return stop;
  } catch (error) {
    await stop();
    throw error;
  }
}

test('public cabinet keeps admin and staff sessions across restarts without exposing VK or user data', async () => {
  const data = mkdtempSync(join(tmpdir(), 'fedor-admin-'));
  let stop;
  try {
    stop = await startCabinet(data);
    const credentials = { login: 'admin', password: 'admin', nextPassword: 'local-example-password-1' };
    assert.equal((await http('/')).headers.location, '/login');
    assert.match((await http('/login')).data, /Вход в кабинет/);
    assert.match((await http('/?vk_app_id=100')).data, /Подписки/);
    assert.match((await http('/vk')).data, /Подписки/);
    assert.equal((await http('/api/state')).status, 401);
    assert.equal((await http('/api/auth/login', { body: credentials })).status, 403);
    assert.equal((await http('/api/auth/password', { body: credentials })).status, 401);
    assert.equal((await http('/api/auth/password', { internal: true, body: credentials, requestOrigin: 'https://other.example.test' })).status, 403);
    assert.equal((await http('/api/auth/password', { internal: true, body: credentials })).status, 200);
    assert.equal((await http('/api/auth/login', { body: credentials })).status, 401);
    const signedIn = await http('/api/auth/login', { body: { login: 'admin', password: credentials.nextPassword } });
    assert.equal(signedIn.status, 200);
    const [setCookie] = signedIn.headers['set-cookie'];
    assert.match(setCookie, /Max-Age=31536000; Secure; HttpOnly; SameSite=Lax/);
    const cookie = setCookie.split(';')[0];
    assert.doesNotMatch((await http('/', { cookie })).data, /href="\/postdesk\/"/);
    assert.equal((await http('/postdesk/', { cookie })).status, 404);
    const empty = await http('/api/state', { cookie });
    assert.equal(empty.status, 200);
    assert.deepEqual(JSON.parse(empty.data).channels, []);
    const member = { email: 'Operator@Example.TEST', password: 'operator-example-password' };
    assert.equal((await http('/api/auth/users', { body: member })).status, 401);
    const createdUser = await http('/api/auth/users', { cookie, body: member });
    assert.equal(createdUser.status, 201);
    assert.equal(JSON.parse(createdUser.data).email, 'operator@example.test');
    assert.equal((await http('/api/auth/users', { cookie, body: { ...member, email: 'operator@example.test' } })).status, 409);
    const operator = await http('/api/auth/login', { body: { login: member.email, password: member.password } });
    assert.equal(operator.status, 200);
    const operatorCookie = operator.headers['set-cookie'][0].split(';')[0];
    assert.equal((await http('/api/state', { cookie: operatorCookie })).status, 200);
    await stop();
    stop = await startCabinet(data);
    assert.equal((await http('/api/state', { cookie })).status, 200);
    assert.equal((await http('/api/state', { cookie: operatorCookie })).status, 200);
    const token = cookie.slice(cookie.indexOf('=') + 1);
    const hash = createHash('sha256').update(token).digest('hex');
    const database = new DatabaseSync(join(data, 'fedor.sqlite'));
    try {
      assert.equal(database.prepare('SELECT login FROM cabinet_session WHERE token_hash = ?').get(hash).login, 'admin');
      assert.equal(database.prepare('SELECT login FROM cabinet_session WHERE token_hash = ?').get(token), undefined);
      database.prepare('UPDATE cabinet_session SET expires_at = ? WHERE token_hash = ?').run(Date.now() + 24 * 60 * 60 * 1000, hash);
    } finally { database.close(); }
    const renewed = await http('/api/auth/status', { cookie });
    assert.equal(renewed.status, 200);
    assert.match(renewed.headers['set-cookie'][0], /Max-Age=31536000/);
    assert.equal((await http('/api/auth/users', { cookie: operatorCookie })).status, 403);
    assert.equal((await http('/api/auth/users', { cookie: operatorCookie, body: member })).status, 403);
    assert.equal((await http('/api/auth/password', { cookie: operatorCookie, body: {
      login: 'admin', password: member.password, nextPassword: 'new-operator-password',
    } })).status, 200);
    assert.equal((await http('/api/state', { cookie: operatorCookie })).status, 401);
    assert.equal((await http('/api/channels', { cookie, body: {}, requestOrigin: 'https://other.example.test' })).status, 403);
    for (const vkId of ['200', '300', '400', '500']) {
      const created = await http('/api/channels', { cookie, body: { vkId, name: `Group ${vkId}` } });
      assert.equal(created.status, 200);
      const { id: channel } = JSON.parse(created.data);
      const state = await http(`/api/state?channel=${channel}`, { cookie });
      assert.equal(JSON.parse(state.data).vkTestAvailable, true);
      assert.equal(JSON.parse(state.data).channel.vkConnected, true);
      assert.equal((await http('/api/state?channel=removed-channel', { cookie })).status, 200);
      const body = { channel, message: `Test ${vkId}`, requestId: randomUUID(), recipient: '999' };
      assert.equal((await http('/api/vk/test-send', { body })).status, 401);
      const sent = await http('/api/vk/test-send', { cookie, body });
      assert.equal(sent.status, vkId === '500' ? 403 : 200);
      if (vkId === '500') continue;
      assert.deepEqual(JSON.parse(sent.data), { messageId: Number(vkId) + 1 });
      assert.deepEqual(await http('/api/vk/test-send', { cookie, body }).then(r => JSON.parse(r.data)), JSON.parse(sent.data));
      assert.equal((await http('/api/vk/test-send', { cookie, body: { ...body, message: 'Different message' } })).status, 409);
    }
    const updated = await http('/api/auth/login', { body: { login: member.email, password: 'new-operator-password' } });
    const updatedCookie = updated.headers['set-cookie'][0].split(';')[0];
    assert.equal((await http('/api/auth/password', { cookie, body: {
      login: 'admin', password: credentials.nextPassword, nextPassword: 'local-example-password-2',
    } })).status, 200);
    assert.equal((await http('/api/state', { cookie })).status, 401);
    assert.equal((await http('/api/state', { cookie: updatedCookie })).status, 200);
    assert.equal((await http('/api/auth/logout', { cookie: updatedCookie, body: {} })).status, 200);
    assert.equal((await http('/api/state', { cookie: updatedCookie })).status, 401);
  } finally {
    if (stop) await stop();
    rmSync(data, { force: true, recursive: true });
  }
});

test('posting module receives only cabinet identities and requires a current session', async () => {
  const data = mkdtempSync(join(tmpdir(), 'cabinet-module-'));
  const moduleFile = join(data, 'fixture.mjs');
  writeFileSync(moduleFile, `export function mountCabinet() {
    return (req, res, identity) => res.end(JSON.stringify(identity));
  }`);
  const actual = process.env.TEST_POSTDESK_MODULE;
  let stop;
  try {
    stop = await startCabinet(data, actual || moduleFile);
    assert.equal((await http('/postdesk/')).headers.location, '/login');
    assert.equal((await http('/postdesk/media/file')).status, 401);
    assert.equal((await http('/postdesk/', { internal: true })).status, 404);
    const body = { action: 'state', login: 'admin' };
    const route = '/postdesk/api';
    assert.equal((await http(route, { body })).status, 401);
    const password = randomUUID();
    await http('/api/auth/password', { internal: true, body: { login: 'admin', password: 'admin', nextPassword: password } });
    const signIn = async login => (await http('/api/auth/login', { body: { login, password } })).headers['set-cookie'][0].split(';')[0];
    const cookie = await signIn('admin');
    assert.match((await http('/', { cookie })).data, /href="\/postdesk\/"/);
    assert.equal((await http('/postdesk', { cookie })).headers.location, '/postdesk/');
    assert.equal((await http(route, { cookie, body, requestOrigin: 'https://other.example.test' })).status, 403);
    const email = 'staff@example.test';
    await http('/api/auth/users', { cookie, body: { email, password } });
    const staff = await signIn(email);
    const state = async session => JSON.parse((await http(route, { cookie: session, body })).data);
    const api = '/postdesk/factory/v1';
    const target = randomUUID();
    assert.equal((await http('/postdesk/?post=' + target)).headers.location, '/login?post=' + target);
    assert.equal((await http(api + '/admin', { cookie })).status, 404);
    assert.equal((await http(api + '/connection', { cookie })).status, actual ? 401 : 404);
    if (actual) {
      assert.equal((await state(cookie)).role, 'owner');
      assert.equal((await state(cookie)).maxEvents, true);
      assert.equal((await http('/postdesk/max-events/' + randomUUID(), { body: {} })).status, 403);
      assert.equal((await http('/postdesk/api', { body })).status, 401);
      assert.equal((await state(staff)).denied, true);
      assert.equal((await http(route, { cookie, body: { action: 'member', login: email, role: 'viewer' } })).status, 200);
      assert.equal((await state(staff)).role, 'viewer');
      assert.equal((await http(route, { cookie: staff, body: { action: 'draft' } })).status, 403);
      assert.equal((await http(route, { cookie: staff, body: { action: 'setup' } })).status, 403);
      assert.equal((await http(route, { cookie, body: { action: 'draft', text: 'Example' } })).status, 200);
      assert.equal((await state(staff)).posts.length, 1);
      assert.equal((await http('/postdesk/app.js', { cookie })).status, 200);
      const issued = await http(route, { cookie, body: { action: 'factorySave', name: 'Test', channels: [] } });
      assert.equal(issued.status, 200);
      const serviceKey = JSON.parse(issued.data).key;
      assert.equal((await http(api + '/connection', { serviceKey })).status, 200);
      const draft = { external_id: 'sample', source_revision: '1', text: 'Example' };
      const received = await http(api + '/drafts', { serviceKey, body: draft, operation: 'one' });
      assert.equal(received.status, 201);
      const id = JSON.parse(received.data).id;
      assert.equal((await http(api + '/posts/' + id, { serviceKey })).status, 200);
      assert.equal((await http(api + '/posts?external_id=sample', { serviceKey })).status, 200);
      assert.equal((await http(api + '/schedules', { serviceKey, body: draft, operation: 'two' })).status, 409);
      assert.equal((await http(route, { serviceKey, body })).status, 403);
      assert.equal((await http('/postdesk/v1/drafts', { cookie, body: draft })).status, 403);
    } else {
      assert.deepEqual(await state(cookie), { login: 'admin', origin, employees: [email] });
      assert.deepEqual(await state(staff), { login: email, origin, employees: [] });
    }
    await http('/api/auth/logout', { cookie: staff, body: {} });
    assert.equal((await http(route, { cookie: staff, body })).status, 401);
  } finally {
    if (stop) await stop();
    rmSync(data, { force: true, recursive: true });
  }
});
