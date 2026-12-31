import { createServer } from 'node:http';
import { createHash, randomInt } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve, extname, basename } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import {
  activeGroups, addMembership, audience, byId, campaignFields, createPerson, exclusion, fail, id, messageFields,
  now, personView, required, seed, text, topicConsent, url,
} from './model.mjs';
import { importSubscribers } from './imports.mjs';
import { vkAllowsMessages, vkConfig, vkSendTest, vkUser } from './vk.mjs';
import { adminAuth } from './admin-auth.mjs';

const publicDir = fileURLToPath(new URL('./public/', import.meta.url));
const pilotConfig = vkConfig(process.env);
const dataDir = resolve(process.env.DATA_DIR || '.local-data');
mkdirSync(dataDir, { recursive: true });
const storage = new DatabaseSync(join(dataDir, 'fedor.sqlite'));
storage.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, json TEXT NOT NULL);');
const webAdmin = pilotConfig && process.env.ADMIN_WEB === '1' ? adminAuth(storage) : null;
// Optional read-only module mount. No separate HTTP listener or client-supplied identity.
const preview = !pilotConfig && process.env.NODE_ENV !== 'production'
  && process.env.HOST === '127.0.0.1' && process.env.POSTDESK_PREVIEW === '1';
const modulePath = resolve(process.env.POSTDESK_MODULE || '/opt/postdesk/server.js');
let posting;
if ((webAdmin || preview) && existsSync(modulePath)) {
  try {
    process.env.POSTDESK_DATA = join(dataDir, 'postdesk');
    const plugin = await import(pathToFileURL(modulePath).href);
    posting = plugin.mountCabinet({ preview });
  } catch {
    console.error('Модуль постинга не запустился. Проверьте подключение и доступ к хранилищу.');
  }
}
const testDelivery = webAdmin && pilotConfig.testRecipient ? (() => {
  storage.exec(`CREATE TABLE IF NOT EXISTS vk_test_delivery (
    id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, random_id INTEGER NOT NULL, message_id INTEGER
  ) STRICT`);
  return {
    reserve: storage.prepare('INSERT OR IGNORE INTO vk_test_delivery (id, fingerprint, random_id) VALUES (?, ?, ?)'),
    load: storage.prepare('SELECT fingerprint, random_id, message_id FROM vk_test_delivery WHERE id = ?'),
    complete: storage.prepare('UPDATE vk_test_delivery SET message_id = ? WHERE id = ?'),
  };
})() : null;
const load = storage.prepare('SELECT json FROM state WHERE id = 1');
const save = storage.prepare('INSERT INTO state (id, json) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json');
if (!load.get()) {
  const initial = webAdmin ? { channels: [], groups: [], people: [], campaigns: [], templates: [], messages: [], links: [] } : seed();
  save.run(JSON.stringify(initial));
}
const read = () => JSON.parse(load.get().json);
const write = db => save.run(JSON.stringify(db));

const getChannel = (db, channel) => byId(db.channels, channel || db.channels[0]?.id, 'Сообщество не найдено.');
const getPerson = (db, channel, personId) => byId(db.people.filter(person => person.channel === channel), personId, 'Аккаунт не найден в этом сообществе.');
const groupBySlug = (db, slug) => db.groups.find(group => group.slug === slug && group.published && group.visibility !== 'internal') ?? fail('Подписная страница не опубликована или не найдена.', 404);
const channelPeople = (db, channel) => db.people.filter(person => person.channel === channel);
const demoPeople = (db, channel) => channelPeople(db, channel).filter(person => !person.importOnly && !person.vkPilot);

function campaignView(db, campaign) {
  const links = db.links.filter(link => link.run === campaign.id);
  return {
    ...campaign,
    stats: {
      total: campaign.results.length,
      sent: campaign.results.filter(item => item.status === 'sent').length,
      skipped: campaign.results.filter(item => item.status === 'skipped').length,
      clicks: links.reduce((sum, link) => sum + link.clicks, 0),
      uniqueClicks: new Set(links.filter(link => link.clicks).map(link => link.person)).size,
    },
  };
}

function publicState(db, channel, personId) {
  const people = demoPeople(db, channel.id);
  const person = personId ? byId(people, personId, 'Тестовый профиль не найден.') : people[0];
  const ids = new Set(person ? activeGroups(person).filter(topicConsent).map(group => group.id) : []);
  return {
    channel, people, person: person ?? null,
    subscriptions: db.groups.filter(group => group.channel === channel.id && ids.has(group.id) && group.visibility !== 'internal')
      .map(group => ({ ...group, at: person.groups.find(membership => membership.id === group.id).at })),
    messages: db.messages.filter(message => message.channel === channel.id && message.person === person?.id).reverse(),
  };
}

function readApi(db, path, query) {
  if (path.startsWith('/api/page/')) {
    const group = groupBySlug(db, path.slice(10));
    return { group, channel: getChannel(db, group.channel), people: demoPeople(db, group.channel).map(person => ({
      ...person, subscribed: activeGroups(person).some(item => item.id === group.id && topicConsent(item)),
    })) };
  }
  if (path === '/api/demo') return publicState(db, getChannel(db, query.get('channel')), query.get('person'));
  if (path.startsWith('/api/people/')) {
    const person = getPerson(db, getChannel(db, query.get('channel')).id, path.slice(12));
    const groupIndex = new Map(db.groups.map(group => [group.id, group]));
    return {
      ...personView(db, person, true, groupIndex),
      connections: db.people.filter(item => item.vkId === person.vkId).map(item => ({
        channel: item.channel, name: getChannel(db, item.channel).name, stopped: Boolean(item.stopped || item.importSuppressed),
        profile: personView(db, item, true, groupIndex),
      })),
    };
  }
  if (path === '/api/state') {
    const channels = db.channels.map(item => ({ ...item, vkConnected: Boolean(pilotConfig?.groups.has(item.vkId)) }));
    const channel = channels.find(item => item.id === query.get('channel')) || channels[0] || null;
    const web = Boolean(webAdmin);
    if (!channel) return { channels, channel, web, vkTestAvailable: false, groups: [], people: [], campaigns: [], templates: [] };
    const people = channelPeople(db, channel.id);
    const groupIndex = new Map(db.groups.map(group => [group.id, group]));
    const counts = new Map();
    for (const person of people) for (const membership of activeGroups(person)) counts.set(membership.id, (counts.get(membership.id) || 0) + 1);
    return {
      channels, channel, web, vkTestAvailable: Boolean(testDelivery && channel.vkConnected),
      groups: db.groups.filter(group => group.channel === channel.id).map(group => ({
        ...group, count: counts.get(group.id) || 0,
      })),
      people: people.map(person => personView(db, person, false, groupIndex)),
      campaigns: db.campaigns.filter(campaign => campaign.channel === channel.id).map(campaign => campaignView(db, campaign)),
      templates: db.templates.filter(template => template.channel === channel.id),
    };
  }
  fail('Неизвестный адрес.', 404);
}

async function sendVkTest(input) {
  if (!testDelivery) fail('Тестовая отправка не настроена.', 404);
  const db = read();
  const channel = getChannel(db, required(input.channel, 'Выберите сообщество.', 20));
  const recipient = pilotConfig.testRecipient;
  if (!pilotConfig.groups.has(channel.vkId)) fail('Тестовая отправка для сообщества пока недоступна.', 404);
  const person = channelPeople(db, channel.id).find(item => item.vkId === recipient);
  if (person?.stopped || person?.importSuppressed) fail('Для получателя действует ограничение отправки.', 403);
  const message = typeof input.message === 'string' ? input.message.trim() : '';
  if (!message || message.length > 3000) fail('Введите сообщение длиной от 1 до 3000 символов.');
  const requestId = input.requestId;
  if (typeof requestId !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(requestId)) fail('Обновите форму отправки.');
  const fingerprint = createHash('sha256').update(JSON.stringify([channel.vkId, recipient, message])).digest('hex');
  testDelivery.reserve.run(requestId, fingerprint, randomInt(1, 2147483648));
  const saved = testDelivery.load.get(requestId);
  if (saved.fingerprint !== fingerprint) fail('Содержимое запроса изменилось. Откройте новую форму теста.', 409);
  if (saved.message_id) return { messageId: saved.message_id };
  const messageId = await vkSendTest(pilotConfig, channel.vkId, message, saved.random_id);
  testDelivery.complete.run(messageId, requestId);
  return { messageId };
}

function newChannel(db, input) {
  const name = required(input.name, 'Укажите название сообщества.', 120);
  const vkId = required(input.vkId, 'Укажите VK ID сообщества.', 18);
  if (!/^\d{1,18}$/.test(vkId)) fail('VK ID должен содержать только цифры.');
  if (db.channels.some(channel => channel.vkId === vkId)) fail('Такой VK ID уже подключён.', 409);
  const nextId = String(Math.max(0, ...db.channels.map(item => Number(item.id))) + 1);
  const channel = { id: nextId, name, vkId };
  db.channels.push(channel);
  return channel;
}

function putGroup(db, input, groupId) {
  const existing = groupId ? byId(db.groups, groupId) : null;
  const channel = getChannel(db, existing?.channel ?? input.channel).id;
  const name = required(input.name, 'Укажите рабочее название группы.', 120);
  const visibility = ['internal', 'unlisted'].includes(input.visibility) ? input.visibility : 'public';
  const group = {
    id: existing?.id ?? id(), channel, slug: existing?.slug ?? id().slice(0, 12), name, visibility,
    title: text(input.title, 140), description: text(input.description, 3000), button: text(input.button, 90),
    banner: url(input.banner, true), published: input.published === true && visibility !== 'internal',
  };
  if (existing) Object.assign(existing, group);
  else db.groups.push(group);
  return group;
}

function deactivate(person, membership, at) {
  if (!membership?.active) return;
  membership.active = false;
  membership.leftAt = at;
}

function membershipChanges(db, group, input) {
  const people = (Array.isArray(input.personIds) ? [...new Set(input.personIds.map(String))] : [])
    .map(personId => getPerson(db, group.channel, personId));
  for (const person of people) {
    if (input.remove) deactivate(person, person.groups.find(item => item.id === group.id), now());
    else if (!person.stopped && group.visibility === 'internal') addMembership(person, group.id, 'manual');
    else if (!person.stopped && !person.groups.some(item => item.id === group.id && item.leftAt)) addMembership(person, group.id, 'manual');
  }
  return { ok: true };
}

function subscribe(db, input) {
  const group = groupBySlug(db, input.slug);
  if (input.consent !== true) fail('Подтвердите подписку.');
  const person = getPerson(db, group.channel, input.personId);
  if (!person.allowed || person.importSuppressed) fail('В тестовом профиле запрещены сообщения от этого сообщества.');
  person.stopped = false;
  if (addMembership(person, group.id, 'page', input.utm)) {
    person.groups.find(item => item.id === group.id).events.at(-1).consentVersion = 'local-demo-v1';
  }
  return { ok: true };
}

function unsubscribe(db, input) {
  const person = getPerson(db, getChannel(db, input.channel).id, input.personId);
  if (!input.groupId) person.stopped = true;
  const at = now();
  for (const membership of person.groups) {
    const group = byId(db.groups, membership.id);
    if (group.visibility !== 'internal' && (!input.groupId || membership.id === input.groupId)) deactivate(person, membership, at);
  }
  return { ok: true };
}

function putCampaign(db, input, campaignId) {
  const existing = campaignId ? byId(db.campaigns, campaignId) : null;
  if (existing && !['draft', 'scheduled'].includes(existing.status)) fail('Эту рассылку можно только скопировать.', 409);
  const channel = getChannel(db, existing?.channel ?? input.channel).id;
  const fields = campaignFields(input);
  if (db.campaigns.some(campaign => campaign.channel === channel && campaign.key.toLowerCase() === fields.key.toLowerCase() && campaign.id !== campaignId)) {
    fail('Такой технический ключ уже есть в сообществе.', 409);
  }
  for (const group of [...fields.include, ...fields.exclude, fields.dateGroup].filter(Boolean)) {
    byId(db.groups.filter(item => item.channel === channel), group, 'Проверьте группы выбранного сообщества.');
  }
  const campaign = { id: existing?.id ?? id(), channel, createdAt: existing?.createdAt ?? now(), status: 'draft', results: [], ...fields };
  if (existing) Object.assign(existing, campaign);
  else db.campaigns.unshift(campaign);
  return campaignView(db, campaign);
}

function personalize(template, person, channel) {
  const values = {
    name: person.name, first_name: person.name, last_name: person.lastName,
    fullname: [person.name, person.lastName].filter(Boolean).join(' '),
    vk_id: person.vkId, vkId: person.vkId, id: person.vkId, community: channel.name,
    profile: 'https://vk.com/id' + person.vkId, profile_url: 'https://vk.com/id' + person.vkId,
    unsubscribe: '/subscriptions?channel=' + channel.id + '&person=' + person.id,
  };
  return template.replace(/\{\{\s*([\w]+)(?:\s*\|\s*([^}]*))?\s*\}\}/g, (_, key, fallback) => values[key] || fallback?.trim() || '');
}

function linkFor(db, destination, campaign, person) {
  const token = id();
  db.links.push({ id: token, destination, run: campaign.id, person: person.id, clicks: 0 });
  return '/r/' + token;
}

function deliver(db, campaign, person, test = false) {
  const channel = getChannel(db, campaign.channel);
  let body = personalize(campaign.text, person, channel);
  let buttonUrl = campaign.buttonUrl;
  if (campaign.track && !test) {
    body = body.replace(/https?:\/\/[^\s<>]+/g, raw => {
      const target = raw.replace(/[.,!?;:)\]]+$/, '');
      return target ? linkFor(db, target, campaign, person) + raw.slice(target.length) : raw;
    });
    if (buttonUrl) buttonUrl = linkFor(db, buttonUrl, campaign, person);
  }
  const at = now();
  const message = {
    id: id(), channel: channel.id, person: person.id, campaignName: campaign.name, text: body,
    buttonText: campaign.buttonText, buttonUrl, attachment: campaign.attachment, attachmentName: campaign.attachmentName, at, test,
  };
  db.messages.push(message);
  if (!test) {
    person.firstSent ||= at;
    person.lastSent = at;
  }
  return message;
}

function collect(db, campaign) {
  return audience(db, campaign.channel, campaign).people
    .filter(person => person.included)
    .map(({ id, name, vkId }) => ({ id, name, vkId, status: 'pending', reason: '' }));
}

function launch(db, campaign) {
  if (campaign.status !== 'draft') fail('Рассылка уже запущена или запланирована.', 409);
  if (!campaign.text && !campaign.attachment) fail('Добавьте текст сообщения или вложение.');
  const at = now();
  if (campaign.deadline && campaign.deadline <= at) fail('Срок актуальности рассылки уже истёк.');
  if (campaign.schedule && campaign.schedule > at) {
    if (campaign.mode === 'fixed') {
      campaign.results = collect(db, campaign);
      if (!campaign.results.length) fail('Фиксированный список получателей пуст.');
    }
    campaign.status = 'scheduled';
  } else {
    campaign.results = collect(db, campaign);
    if (!campaign.results.length) fail('По этим условиям нет доступных получателей.');
    campaign.status = 'running';
    campaign.startedAt = at;
  }
  return campaignView(db, campaign);
}

function stop(db, campaign) {
  if (!['scheduled', 'running'].includes(campaign.status)) fail('Рассылка уже завершена или ещё не запущена.', 409);
  for (const result of campaign.results.filter(item => item.status === 'pending')) Object.assign(result, { status: 'skipped', reason: 'Рассылка остановлена' });
  campaign.status = 'stopped';
  return campaignView(db, campaign);
}

function changeApi(db, path, input) {
  if (path === '/api/import/preview' || path === '/api/import/apply') return importSubscribers(db, input);
  if (path === '/api/channels') return newChannel(db, input);
  if (path === '/api/demo/people') {
    const person = createPerson(db, getChannel(db, input.channel).id, input);
    if (person.importOnly || person.vkPilot) fail('Для демо используйте отдельный тестовый VK ID.', 409);
    return person;
  }
  if (path === '/api/subscribe') return subscribe(db, input);
  if (path === '/api/unsubscribe') return unsubscribe(db, input);
  if (path === '/api/audience') return audience(db, getChannel(db, input.channel).id, input);
  if (path === '/api/groups') return putGroup(db, input);
  if (path === '/api/campaigns') return putCampaign(db, input);
  if (path === '/api/templates') {
    const template = { id: id(), channel: getChannel(db, input.channel).id, name: required(input.name, 'Укажите название шаблона.'), ...messageFields(input) };
    db.templates.unshift(template);
    return template;
  }
  const [, , section, entityId, action] = path.split('/');
  if (section === 'groups' && entityId) {
    if (action === 'members') return membershipChanges(db, byId(db.groups, entityId), input);
    if (!action) return putGroup(db, input, entityId);
  }
  if (section === 'campaigns' && entityId) {
    const campaign = byId(db.campaigns, entityId);
    if (!action) return putCampaign(db, input, entityId);
    if (action === 'launch') return launch(db, campaign);
    if (action === 'stop') return stop(db, campaign);
    if (action === 'test') {
      const person = getPerson(db, campaign.channel, input.personId);
      if (!person.allowed || person.importSuppressed) fail('Для этого профиля отправка недоступна.');
      if (!campaign.text && !campaign.attachment) fail('Добавьте текст сообщения или вложение.');
      return { ok: true, message: deliver(db, campaign, person, true) };
    }
  }
  fail('Неизвестный адрес.', 404);
}

function queueTick() {
  const db = read();
  const at = now();
  let changed = false;
  for (const channel of db.channels) {
    const queue = db.campaigns.filter(campaign => campaign.channel === channel.id);
    let campaign = queue.filter(item => item.status === 'running').sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0];
    campaign ??= queue.filter(item => item.status === 'scheduled' && item.schedule <= at).sort((a, b) => a.schedule.localeCompare(b.schedule))[0];
    if (!campaign) continue;
    changed = true;
    if (campaign.status === 'scheduled') {
      if (campaign.mode !== 'fixed') campaign.results = collect(db, campaign);
      campaign.status = 'running';
      campaign.startedAt = at;
    }
    const expired = campaign.deadline && campaign.deadline <= at;
    const pending = campaign.results.filter(item => item.status === 'pending');
    for (const result of expired ? pending : pending.slice(0, 8)) {
      const person = getPerson(db, campaign.channel, result.id);
      const reason = expired ? 'Истёк срок актуальности' : exclusion(db, person, campaign);
      if (reason) Object.assign(result, { status: 'skipped', reason });
      else Object.assign(result, { status: 'sent', reason: 'Доставлено в локальный диалог', sentAt: deliver(db, campaign, person).at });
    }
    if (campaign.results.every(item => item.status !== 'pending')) {
      campaign.status = 'completed';
      campaign.finishedAt = at;
    }
  }
  if (changed) write(db);
}

function responseJson(response, value, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

async function jsonBody(request, limit = 12 * 1024 * 1024) {
  if (!String(request.headers['content-type']).startsWith('application/json')) fail('Ожидается JSON.', 415);
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) fail('Файл слишком большой.', 413);
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch {}
  fail('Некорректные данные запроса.');
}

const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png' };

function servePage(path, response, showPosting = false) {
  let file;
  if (path === '/') file = 'index.html';
  else if (['/login', '/account'].includes(path) && webAdmin) file = 'account.html';
  else if (/^\/p\/[^/]+$/.test(path) || ['/subscriptions', '/inbox'].includes(path)) file = 'demo.html';
  else if (path === '/assets/avatar.png') file = 'assets/avatar.png';
  else if (/^\/[a-z][\w-]*\.(js|css)$/.test(path)) file = basename(path);
  if (!file) fail('Страница не найдена.', 404);
  let body;
  try { body = readFileSync(join(publicDir, file)); }
  catch { fail('Страница пока недоступна.', 404); }
  if (file === 'index.html' && showPosting) {
    body = body.toString().replace('<!-- account-link -->',
      '<a class="nav-link" href="/postdesk/"><span class="nav-icon" aria-hidden="true">▦</span>Постинг</a><!-- account-link -->');
  }
  if (file === 'index.html' && webAdmin) body = body.toString().replace('<!-- account-link -->', '<a class="nav-link" href="/account">Настройки входа</a>');
  response.writeHead(200, { 'Content-Type': mime[extname(file)], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(body);
}

function vkTopic(db, viewer, slug) {
  const group = groupBySlug(db, slug);
  const channel = getChannel(db, group.channel);
  if (!pilotConfig.groups.has(channel.vkId) || (viewer.groupId && viewer.groupId !== channel.vkId)) {
    fail('Страница для этого сообщества не найдена.', 404);
  }
  return { group, channel };
}

function vkPageState(db, viewer, slug) {
  if (!slug) {
    const channelIds = new Set(db.channels.filter(channel => pilotConfig.groups.has(channel.vkId)
      && (!viewer.groupId || viewer.groupId === channel.vkId)).map(channel => channel.id));
    return { topics: db.groups.filter(group => group.published && group.visibility === 'public' && channelIds.has(group.channel))
      .map(group => ({ title: group.title || group.name, slug: group.slug })) };
  }
  const { group, channel } = vkTopic(db, viewer, slug);
  const person = channelPeople(db, channel.id).find(item => item.vkId === viewer.id);
  return {
    groupId: channel.vkId, title: group.title || group.name, description: group.description,
    subscribed: Boolean(!person?.stopped && !person?.importSuppressed
      && person?.groups.some(membership => membership.id === group.id && topicConsent(membership))),
  };
}

async function vkAction(input) {
  const viewer = vkUser(input.launch, pilotConfig);
  const slug = text(input.slug, 120);
  if (input.action === 'state') return vkPageState(read(), viewer, slug);
  if (!slug || !['subscribe', 'unsubscribe'].includes(input.action)) fail('Выберите подписку.', 400);
  if (input.action === 'subscribe') {
    if (input.consent !== true) fail('Подтвердите подписку.');
    const { channel } = vkTopic(read(), viewer, slug);
    if (!await vkAllowsMessages(pilotConfig, channel.vkId, viewer.id)) fail('Разрешите сообщения от сообщества ВКонтакте.', 403);
  }
  const db = read();
  const { group, channel } = vkTopic(db, viewer, slug);
  let person = channelPeople(db, channel.id).find(item => item.vkId === viewer.id);
  if (input.action === 'subscribe') {
    if (person?.importSuppressed) fail('Для профиля действует ограничение отправки. Обратитесь к администратору сообщества.', 403);
    person ||= createPerson(db, channel.id, { vkId: viewer.id, name: 'VK ' + viewer.id });
    person.vkPilot = true;
    person.allowed = true;
    person.stopped = false;
    if (addMembership(person, group.id, 'page', input.utm)) {
      person.groups.find(membership => membership.id === group.id).events.at(-1).consentVersion = 'vk-pilot-v1';
    }
  } else if (person) {
    deactivate(person, person.groups.find(membership => membership.id === group.id), now());
  }
  write(db);
  return vkPageState(db, viewer, slug);
}

const vkAssets = new Map([
  ['/', 'vk.html'], ['/vk.js', 'vk.js'], ['/demo.css', 'demo.css'], ['/assets/avatar.png', 'assets/avatar.png'],
]);

const vkServer = pilotConfig && createServer(async (request, response) => {
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    if (request.headers.host !== pilotConfig.host) fail('Страница не найдена.', 404);
    const address = new URL(request.url, pilotConfig.origin);
    const { pathname: path, searchParams } = address;
    if (path.startsWith('/postdesk/factory/v1/')) {
      const route = path.slice('/postdesk/factory/v1'.length);
      const allowed = (request.method === 'GET' && /^\/(connection|posts(?:\/[a-f0-9-]{36})?)$/.test(route))
        || (request.method === 'POST' && ['/assets', '/drafts', '/schedules'].includes(route));
      if (!allowed || !webAdmin || !posting?.factoryApi) fail('Страница не найдена.', 404);
      return await posting.factoryApi(request, response, pilotConfig.origin);
    }
    const event = /^\/postdesk\/max-events\/([a-f0-9-]{36})$/.exec(path);
    if (event && request.method === 'POST' && webAdmin && posting?.maxEvent) {
      return await posting.maxEvent(request, response, event[1]);
    }
    if (request.method === 'POST' && path === '/api/vk') {
      if (request.headers.origin !== pilotConfig.origin) fail('Не удалось подтвердить адрес приложения.', 403);
      return responseJson(response, await vkAction(await jsonBody(request, 16384)));
    }
    const vkEntry = path === '/vk' || (path === '/' && (!webAdmin || searchParams.has('vk_app_id') || searchParams.has('sign')));
    const asset = request.method === 'GET' && (vkEntry ? 'vk.html' : path !== '/' && vkAssets.get(path));
    if (!asset && webAdmin) return await cabinet(request, response, address, false);
    if (!asset) fail('Страница не найдена.', 404);
    const body = readFileSync(join(publicDir, asset));
    response.writeHead(200, {
      'Content-Type': mime[extname(asset)], 'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'self'; script-src 'self' https://unpkg.com; object-src 'none'; base-uri 'none'",
    });
    response.end(body);
  } catch (error) {
    responseJson(response, { error: error.status ? error.message : 'Ошибка сервера.' }, error.status || 500);
  }
});

async function cabinet(request, response, address, local) {
  const path = address.pathname;
  const postingRoute = path === '/postdesk' || path.startsWith('/postdesk/');
  const enabled = Boolean(posting && (local ? preview : webAdmin));
  let cabinetLogin;
  const origin = local ? `http://${request.headers.host}` : pilotConfig.origin;
  if (request.headers.origin && request.headers.origin !== origin) fail('Запрос должен быть отправлен из кабинета.', 403);
  if (webAdmin) {
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader('Referrer-Policy', 'no-referrer');
    const login = local ? 'admin' : webAdmin.session(request, response)?.login;
    cabinetLogin = login;
    if (path === '/api/auth/status' && request.method === 'GET') {
      return responseJson(response, { configured: webAdmin.configured(), local, authenticated: Boolean(login), login: login || '' });
    }
    if (request.method === 'POST' && (!local || path.startsWith('/api/auth/')) && request.headers.origin !== origin) {
      fail('Не удалось подтвердить адрес кабинета.', 403);
    }
    if (path === '/api/auth/login' && request.method === 'POST' && !local) {
      webAdmin.login(await jsonBody(request, 4096), response);
      return responseJson(response, { ok: true });
    }
    if (!login) {
      if (request.method === 'GET' && ['/login', '/styles.css', '/account.css', '/account.js'].includes(path)) return servePage(path, response);
      if (request.method === 'GET' && !path.startsWith('/api/') && (!postingRoute || ['/postdesk', '/postdesk/'].includes(path))) {
        const post = postingRoute && address.searchParams.get('post');
        const loginUrl = post && /^[a-f0-9-]{36}$/.test(post) ? '/login?post=' + post : '/login';
        response.writeHead(303, { Location: loginUrl, 'Cache-Control': 'no-store' });
        return response.end();
      }
      fail('Войдите в кабинет.', 401);
    }
    if (path === '/api/auth/users') {
      if (login !== 'admin') fail('Пользователей добавляет администратор.', 403);
      if (request.method === 'GET') return responseJson(response, webAdmin.users());
      if (request.method === 'POST') return responseJson(response, webAdmin.createUser(await jsonBody(request, 4096)), 201);
      fail('Метод запроса не поддерживается.', 405);
    }
    if (path === '/api/auth/password' && request.method === 'POST') {
      webAdmin.change(await jsonBody(request, 4096), login, response, local);
      return responseJson(response, { ok: true });
    }
    if (path === '/api/auth/logout' && request.method === 'POST' && !local) {
      webAdmin.logout(request, response);
      return responseJson(response, { ok: true });
    }
  }
  if (postingRoute) {
    if (!enabled) fail('Раздел недоступен.', 404);
    if (request.method === 'POST' && request.headers.origin !== origin) fail('Неверный источник.', 403);
    if (path === '/postdesk') {
      response.writeHead(308, { Location: '/postdesk/', 'Cache-Control': 'no-store' });
      return response.end();
    }
    return await posting(request, response, {
      login: preview ? 'admin' : cabinetLogin, origin,
      ...(!local && typeof posting.factoryApi === 'function' ? { factoryApi: true } : {}),
      ...(!local && typeof posting.maxEvent === 'function' ? { maxEvents: true } : {}),
      employees: cabinetLogin === 'admin' ? webAdmin.users().map(user => user.email) : [],
    });
  }
  if (request.method === 'GET' && path.startsWith('/api/')) return responseJson(response, readApi(read(), path, address.searchParams));
  if (request.method === 'POST' && path === '/api/vk/test-send') return responseJson(response, await sendVkTest(await jsonBody(request, 16384)));
  if (request.method === 'POST' && path.startsWith('/api/')) {
    const body = await jsonBody(request, path.startsWith('/api/import/') ? 34 * 1024 * 1024 : undefined);
    const db = read();
    const result = changeApi(db, path, body);
    if (path !== '/api/audience' && path !== '/api/import/preview') write(db);
    return responseJson(response, result);
  }
  if (request.method === 'GET' && path.startsWith('/r/')) {
    const db = read();
    const link = byId(db.links, path.slice(3), 'Ссылка не найдена.');
    link.clicks++;
    const person = byId(db.people, link.person);
    person.lastClick = now();
    const destination = url(link.destination);
    write(db);
    response.writeHead(302, { Location: destination, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
    return response.end();
  }
  if (request.method === 'GET') return servePage(path, response, enabled);
  fail('Метод запроса не поддерживается.', 405);
}

const server = createServer(async (request, response) => {
  try {
    const host = request.headers.host || '';
    if (!/^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(host)) fail('Откройте приложение через локальный адрес.', 403);
    const address = new URL(request.url, `http://${host}`);
    if (request.method === 'GET' && address.pathname === '/health') return responseJson(response, { ok: true, mode: webAdmin ? 'web-cabinet' : 'local-demo' });
    return await cabinet(request, response, address, true);
  } catch (error) {
    if (!error.status) console.error(error);
    if (!response.headersSent) responseJson(response, { error: error.status ? error.message : 'Ошибка локального сервера.' }, error.status || 500);
  }
});

const timer = setInterval(() => {
  try { queueTick(); }
  catch (error) { console.error('Очередь рассылок:', error); }
}, 500);
timer.unref();
if (vkServer) vkServer.listen(pilotConfig.port, process.env.HOST || '127.0.0.1');
server.listen(Number(process.env.PORT || 3196), process.env.HOST || '127.0.0.1', () => {
  console.log('Дядя Федор: http://127.0.0.1:' + server.address().port);
});
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  clearInterval(timer);
  if (vkServer) vkServer.close(() => server.close(() => storage.close()));
  else server.close(() => storage.close());
});
