import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

const origin = 'https://cabinet.example.test';
const local = 'http://127.0.0.1:3296';

function http(path, { internal = false, body, cookie, requestOrigin } = {}) {
  const headers = internal ? {} : { Host: new URL(origin).host };
  if (body) {
    headers['Content-Type'] = 'application/json';
    headers.Origin = requestOrigin || (internal ? local : origin);
  }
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

test('public cabinet requires setup, authenticates the admin and keeps VK entry public', async () => {
  const data = mkdtempSync(join(tmpdir(), 'fedor-admin-'));
  const app = spawn(process.execPath, ['server.mjs'], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '3296', VK_PUBLIC_PORT: '3297', DATA_DIR: data,
      ADMIN_WEB: '1', VK_PUBLIC_ORIGIN: origin, VK_APP_ID: '100', VK_APP_SECRET: 'mock-key',
      VK_GROUP_TOKENS: '{"200":"mock-token"}', VK_API_VERSION: '5.199' }, stdio: 'inherit',
  });
  const stopped = new Promise((resolve, reject) => { app.once('exit', resolve); app.once('error', reject); });
  try {
    let status;
    for (let attempt = 0; attempt < 40 && status !== 200; attempt++) {
      status = (await http('/health', { internal: true }).catch(() => null))?.status;
      if (status !== 200) await sleep(100);
    }
    assert.equal(status, 200);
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
    assert.match(setCookie, /Secure; HttpOnly; SameSite=Strict/);
    const cookie = setCookie.split(';')[0];
    assert.equal((await http('/api/state', { cookie })).status, 200);
    assert.equal((await http('/api/channels', { cookie, body: {}, requestOrigin: 'https://other.example.test' })).status, 403);
    assert.equal((await http('/api/auth/password', { cookie, body: {
      login: 'admin', password: credentials.nextPassword, nextPassword: 'local-example-password-2',
    } })).status, 200);
    assert.equal((await http('/api/state', { cookie })).status, 401);
  } finally {
    app.kill();
    await stopped;
    rmSync(data, { force: true, recursive: true });
  }
});
