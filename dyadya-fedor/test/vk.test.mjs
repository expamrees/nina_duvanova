import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import test from 'node:test';

const origin = 'https://vk-pilot.example';
const secret = 'fixture-vk-secret';
const groups = { '200': 'fixture-a', '300': 'fixture-b' };
const serverScript = `
const tokens = JSON.parse(process.env.VK_GROUP_TOKENS);
globalThis.fetch = async (url, options) => {
  const form = options.body;
  if (url !== 'https://api.vk.com/method/messages.isMessagesFromGroupAllowed'
      || form.get('access_token') !== tokens[form.get('group_id')]) {
    throw new Error('Unexpected VK API request');
  }
  return Response.json({ response: { is_allowed: form.get('user_id') === '302' ? 0 : 1 } });
};
await import('./server.mjs');
`;

function http(path, body, publicPort = false) {
  const headers = publicPort ? { Host: new URL(origin).host, Origin: origin } : {};
  if (body) headers['Content-Type'] = 'application/json';
  return new Promise((resolve, reject) => {
    const req = request({ hostname: '127.0.0.1', port: publicPort ? 3197 : 3196, path, headers,
      method: body ? 'POST' : 'GET' }, async res => {
      try {
        res.setEncoding('utf8');
        let contents = '';
        for await (const chunk of res) contents += chunk;
        const data = res.headers['content-type']?.includes('application/json') ? JSON.parse(contents) : contents;
        resolve({ status: res.statusCode, data });
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}

function launch(fields = {}) {
  const params = new URLSearchParams({
    vk_app_id: '100', vk_user_id: '301', vk_group_id: '200', vk_ts: String(Math.floor(Date.now() / 1000)), ...fields,
  });
  params.sort();
  params.set('sign', createHmac('sha256', secret).update(params.toString()).digest('base64url'));
  return params.toString();
}

test('VK pilot exposes subscriptions across configured communities and isolates the cabinet', async t => {
  const app = spawn(process.execPath, ['--input-type=module', '-e', serverScript], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '3196', VK_PUBLIC_PORT: '3197',
      DATA_DIR: mkdtempSync(join(tmpdir(), 'fedor-vk-')), VK_PUBLIC_ORIGIN: origin, VK_APP_ID: '100',
      VK_APP_SECRET: secret, VK_GROUP_TOKENS: JSON.stringify(groups), VK_API_VERSION: '5.199' },
    stdio: 'inherit',
  });
  t.after(() => app.kill());
  for (let attempt = 0; attempt < 40; attempt++) {
    if ((await http('/health').catch(() => null))?.status === 200) break;
    await sleep(100);
  }
  const pageA = await createPage('200');
  const pageB = await createPage('300');
  const act = (action, params, slug = pageA.slug) => http('/api/vk', { action, launch: params, slug, consent: true }, true);
  const secondGroup = launch({ vk_group_id: '300' });

  assert.match((await http('/', undefined, true)).data, /Подписки/);
  assert.equal((await http('/api/state', undefined, true)).status, 404);
  assert.equal((await act('state', launch().replace('301', '302'))).status, 401);
  assert.equal((await act('state', launch({ vk_ts: '1000000000' }))).status, 401);
  assert.equal((await act('state', launch(), pageB.slug)).status, 404);
  assert.equal((await act('state', launch(), '')).data.topics.length, 1);
  assert.equal((await act('subscribe', launch({ vk_user_id: '302' }))).status, 403);
  assert.equal((await act('subscribe', launch())).data.subscribed, true);
  assert.equal((await act('subscribe', launch())).data.subscribed, true);
  assert.equal((await act('subscribe', secondGroup, pageB.slug)).data.subscribed, true);
  const { data: cabinet } = await http('/api/state?channel=' + pageA.channel);
  const { data: card } = await http('/api/people/' + cabinet.people[0].id + '?channel=' + pageA.channel);
  assert.equal(card.groups[0].events.length, 1);
  assert.equal(card.connections.length, 2);
  assert.equal((await act('unsubscribe', launch())).data.subscribed, false);
  assert.equal((await act('state', secondGroup, pageB.slug)).data.subscribed, true);
});

async function createPage(vkId) {
  const { data: channel } = await http('/api/channels', { vkId, name: 'Group ' + vkId });
  const { data: page } = await http('/api/groups', { channel: channel.id, name: 'Topic ' + vkId, published: true, visibility: 'public' });
  return page;
}
