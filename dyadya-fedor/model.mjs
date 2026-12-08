import { randomUUID } from 'node:crypto';

export const now = () => new Date().toISOString();
export const id = () => randomUUID();
export const text = (value, limit = 300) => String(value ?? '').trim().slice(0, limit);
export const utmKeys = ['source', 'medium', 'campaign', 'content', 'term', 'id'];
const empty = value => value == null || value === '';

export function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}

export function required(value, label, limit) {
  const result = text(value, limit);
  if (!result) fail(label);
  return result;
}

export function byId(items, value, message = 'Запись не найдена.') {
  return items.find(item => item.id === String(value)) ?? fail(message, 404);
}

export function url(value, upload = false) {
  const result = text(value, upload ? 11_000_000 : 2000);
  if (!result) return '';
  if (upload && /^data:(image\/(?:png|jpeg|webp|gif)|application\/(?:pdf|octet-stream));base64,[A-Za-z0-9+/=]+$/i.test(result)) return result;
  try {
    const parsed = new URL(result);
    if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) return parsed.href;
  } catch {}
  return fail('Укажите корректную ссылку с http:// или https:// либо поддерживаемый файл.');
}

function instant(value) {
  if (empty(value)) return '';
  if (typeof value !== 'string') fail('Проверьте дату и время.');
  const date = new Date(value.length === 16 ? `${value}:00+03:00` : value);
  if (Number.isNaN(date.getTime())) fail('Проверьте дату и время.');
  return date.toISOString();
}

const ids = value => [...new Set((Array.isArray(value) ? value : []).map(String).filter(Boolean))];

export function messageFields(input) {
  const body = text(input.text, 4500);
  const buttonText = text(input.buttonText, 80);
  const buttonUrl = url(input.buttonUrl);
  if (Boolean(buttonText) !== Boolean(buttonUrl)) fail('Для кнопки нужны подпись и ссылка.');
  return { text: body, buttonText, buttonUrl, attachment: url(input.attachment, true), attachmentName: text(input.attachmentName, 160) };
}

export function campaignFields(input) {
  const name = required(input.name, 'Укажите название рассылки.');
  const key = required(input.key, 'Укажите технический ключ.', 100);
  if (!/^[a-zа-яё0-9_-]+$/iu.test(key)) fail('В ключе используйте буквы, цифры, дефис и подчёркивание.');
  const schedule = instant(input.schedule);
  const deadline = instant(input.deadline);
  if (schedule && deadline && schedule >= deadline) fail('Срок актуальности должен быть позже запуска.');
  const filterFields = Object.fromEntries(
    [...utmKeys.filter(key => key !== 'id'), 'dateField', 'dateGroup', 'dateFrom', 'dateTo', 'tags', 'vkIds', 'utmMode', 'previous', 'previousStatus']
      .map(key => [key, Array.isArray(input[key]) ? input[key].join(',') : text(input[key], key === 'vkIds' ? 30_000 : 300)]),
  );
  if (filterFields.dateFrom && filterFields.dateTo && filterFields.dateFrom > filterFields.dateTo) fail('Начало периода должно быть раньше его окончания.');
  return {
    name, key, ...messageFields(input), ...filterFields, include: ids(input.include), exclude: ids(input.exclude),
    all: input.all === true, track: input.track === true, schedule, deadline, mode: input.mode === 'fixed' ? 'fixed' : 'live',
  };
}

export const activeGroups = person => person.groups.filter(group => group.active);
export const topicConsent = membership => membership?.active && ['page', 'demo'].includes(membership.source);

export function personView(db, person, detailed = true, groupIndex = new Map(db.groups.map(group => [group.id, group]))) {
  const { importSources, groups, ...profile } = person;
  return {
    ...profile,
    ...(detailed ? { importSources } : {}),
    groups: groups.filter(group => group.active).map(group => {
      const definition = groupIndex.get(group.id);
      const summary = { id: group.id, name: definition?.name || '', importSource: definition?.importSource };
      return detailed ? { ...group, ...summary } : summary;
    }),
  };
}

export function addMembership(person, groupId, source, utm = {}, at = now()) {
  let membership = person.groups.find(group => group.id === groupId);
  if (membership?.active && (source !== 'page' || topicConsent(membership))) return false;
  const event = {
    at, source, utm: Object.fromEntries(utmKeys.map(key => [key, text(utm?.[key], 250)])),
  };
  if (!membership) {
    membership = { id: groupId, firstAt: at, events: [] };
    person.groups.push(membership);
  }
  Object.assign(membership, event, { active: true });
  membership.events.push(event);
  person.firstSubscription ||= at;
  return true;
}

function matchingAttribution(person, rule) {
  const entries = utmKeys.filter(key => key !== 'id' && text(rule[key]));
  if (!entries.length) return true;
  const groups = activeGroups(person).filter(membership => !rule.include?.length || rule.include.includes(membership.id));
  let events = [...groups.flatMap(group => group.events),
    ...Object.values(person.importSources || {}).flatMap(source => (source.utms || []).map(event => ({ at: event.at, utm: event })))];
  if (['first', 'last'].includes(rule.utmMode)) events = events.filter(event => event.at).sort((a, b) => a.at.localeCompare(b.at));
  const selection = rule.utmMode === 'first' ? events.slice(0, 1) : rule.utmMode === 'last' ? events.slice(-1) : events;
  return selection.some(event => entries.every(key => event.utm[key].toLowerCase() === text(rule[key]).toLowerCase()));
}

function matchingDate(person, rule) {
  if (!rule.dateField || (!rule.dateFrom && !rule.dateTo)) return true;
  const localDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Moscow' });
  const values = rule.dateField === 'groupSubscription'
    ? activeGroups(person).filter(group => !rule.dateGroup || group.id === rule.dateGroup).map(group => group.at)
    : [person[rule.dateField]];
  return values.filter(Boolean).some(value => {
    const date = localDate.format(new Date(value));
    return (!rule.dateFrom || date >= rule.dateFrom) && (!rule.dateTo || date <= rule.dateTo);
  });
}

function matchingPrevious(db, person, rule) {
  if (!rule.previous || !rule.previousStatus) return true;
  const previous = db.campaigns.find(item => item.id === rule.previous && item.channel === person.channel);
  const result = previous?.results.find(item => item.id === person.id);
  if (!result) return false;
  const clicked = db.links.some(link => link.run === previous.id && link.person === person.id && link.clicks);
  if (rule.previousStatus === 'click') return result.status === 'sent' && clicked;
  if (rule.previousStatus === 'no_click') return result.status === 'sent' && previous.track && !clicked;
  return result.status === rule.previousStatus;
}

const terms = value => text(value, 30_000).toLowerCase().split(/[\s,;]+/u).filter(Boolean);

function matches(db, person, rule) {
  const groups = activeGroups(person);
  const idFilters = terms(rule.vkIds);
  const tagFilters = terms(rule.tags);
  const isSelected = rule.all || rule.include?.length || idFilters.length || tagFilters.length
    || utmKeys.some(key => key !== 'id' && text(rule[key])) || rule.dateFrom || rule.dateTo || rule.previous;
  return Boolean(isSelected)
    && (!rule.include?.length || groups.some(group => rule.include.includes(group.id)))
    && (!idFilters.length || idFilters.includes(String(person.vkId)))
    && tagFilters.every(tag => person.tags.some(value => value.toLowerCase() === tag))
    && matchingAttribution(person, rule)
    && matchingDate(person, rule)
    && matchingPrevious(db, person, rule);
}

export function exclusion(db, person, rule) {
  const groups = activeGroups(person);
  const activeTopic = groups.some(membership => {
    const group = db.groups.find(item => item.id === membership.id);
    return topicConsent(membership) && group?.visibility !== 'internal' && (!rule.include?.length || rule.include.includes(membership.id));
  });
  if (person.importSuppressed) return 'Отказ от сообщений или блокировка из импорта';
  if (person.stopped) return 'Отказ от всех рассылок';
  if (!person.allowed) return person.importOnly ? 'Разрешение ВК не подтверждено' : 'Сообщения от сообщества запрещены';
  if (groups.some(group => rule.exclude?.includes(group.id))) return 'Входит в исключённую группу';
  const topicRule = rule.include?.some(id => db.groups.some(group => group.id === id && group.visibility !== 'internal'));
  if (!(topicRule ? activeTopic : groups.some(membership => topicConsent(membership) && db.groups.some(group => group.id === membership.id && group.visibility !== 'internal')))) {
    return 'Нет активной подписки на нужную тему';
  }
  return '';
}

export function audience(db, channel, rule) {
  const people = db.people.filter(person => person.channel === channel && matches(db, person, rule)).map(person => {
    const reason = exclusion(db, person, rule);
    return { id: person.id, name: person.name, vkId: person.vkId, included: !reason, reason: reason || 'Подходит по условиям' };
  });
  const total = people.filter(person => person.included).length;
  return { candidates: people.length, excluded: people.length - total, total, people };
}

export function createPerson(db, channel, profile, { checkExisting = true } = {}) {
  const vkId = String(profile.vkId ?? '').trim() || String(800000 + db.people.length);
  if (!/^\d{1,19}$/.test(vkId)) fail('VK ID должен содержать только цифры.');
  const existing = checkExisting && db.people.find(person => person.channel === channel && person.vkId === vkId);
  if (existing) return existing;
  const person = {
    id: id(), channel, vkId, name: required(profile.name, 'Укажите имя.', 80), lastName: text(profile.lastName, 80),
    allowed: true, stopped: false, tags: [], groups: [], firstSubscription: '', firstMessage: '', lastMessage: '',
    firstSent: '', lastSent: '', lastClick: '',
  };
  db.people.push(person);
  return person;
}

export function seed() {
  const db = {
    channels: [{ id: '1', name: 'Дядя Федор · тестовое сообщество', vkId: '230041601' }, { id: '2', name: 'Клуб читателей · тестовое сообщество', vkId: '230041602' }],
    groups: [
      { id: 'events', channel: '1', name: 'Эфиры клуба', title: 'Анонсы и напоминания об эфирах', slug: 'efiry', description: 'Свежие анонсы и напоминания о встречах. Самое важное — в сообщениях ВКонтакте.', button: 'Подписаться на эфиры', banner: '', visibility: 'public', published: true },
      { id: 'news', channel: '1', name: 'Новости и выпуски', title: 'Свежий выпуск', slug: 'vypusk', description: 'Новости проекта и подборки полезных материалов.', button: 'Получать выпуски', banner: '', visibility: 'public', published: true },
      { id: 'registered', channel: '1', name: 'Уже зарегистрировались', title: '', slug: 'registered', description: '', button: '', banner: '', visibility: 'internal', published: false },
      { id: 'club', channel: '2', name: 'Новости клуба', title: 'Новости клуба читателей', slug: 'club', description: 'Анонсы встреч и новые подборки.', button: 'Получать новости', banner: '', visibility: 'public', published: true },
    ],
    people: [], campaigns: [], templates: [], messages: [], links: [],
  };
  const people = [
    ['anna', '1', 'Анна', 'Соколова', '101001', ['events', 'news']],
    ['maria', '1', 'Мария', 'Волкова', '101002', ['events', 'registered']],
    ['ivan', '1', 'Иван', 'Лебедев', '101003', ['news']],
    ['elena', '1', 'Елена', 'Орлова', '101004', []],
    ['anna-club', '2', 'Анна', 'Соколова', '101001', ['club']],
  ];
  for (const [key, channel, name, lastName, vkId, groups] of people) {
    const person = createPerson(db, channel, { name, lastName, vkId });
    person.id = key;
    person.tags = groups.length ? ['демо'] : [];
    person.firstMessage = person.lastMessage = new Date(Date.now() - 86_400_000 * 3).toISOString();
    for (const group of groups) addMembership(person, group, 'demo', { source: group === 'events' ? 'vk' : 'club', medium: 'post' }, person.firstMessage);
  }
  const message = { text: 'Привет, {{name}}! Напоминаем о встрече клуба. Будем рады тебя видеть.', buttonText: 'Открыть анонс', buttonUrl: 'https://example.com/', attachment: '' };
  db.templates.push({ id: 'reminder-template', channel: '1', name: 'Напоминание об эфире', ...message });
  db.campaigns.push({
    id: 'demo-reminder', channel: '1', createdAt: now(), status: 'draft', results: [],
    ...campaignFields({ name: 'Напоминание об эфире', key: 'live-reminder', ...message, include: ['events'], exclude: ['registered'], track: true }),
  });
  return db;
}
