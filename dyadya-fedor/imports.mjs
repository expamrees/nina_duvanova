import { createHash } from 'node:crypto';
import { parse } from 'csv-parse/sync';
import { unzipSync } from 'fflate';
import { addMembership, createPerson, fail, required, text, utmKeys } from './model.mjs';

const limit = 24 * 1024 * 1024;
const vk = 'ID пользователя ВК';
const platformId = 'Идентификатор внутри мессенджера';
const sender = 'С каким ботом было общение';
const keyed = (...parts) => JSON.stringify(parts);
const groupId = (...parts) => 'import-' + createHash('sha256').update(keyed(...parts)).digest('hex').slice(0, 32);
const digits = value => /^\d{1,19}$/.test(value ?? '') && /[1-9]/.test(value);
const yes = value => /^(1|true|да)$/i.test(String(value ?? '').trim());

function uploads(files) {
  if (!Array.isArray(files) || !files.length || files.length > 20) fail('Выберите ZIP или до 20 файлов CSV.');
  const result = [];
  let total = 0;
  const add = (name, data) => {
    total += data.length;
    if (total > limit || result.length >= 20) fail('Пакет превышает 24 МБ или содержит больше 20 CSV.');
    result.push({ name, data });
  };
  for (const file of files) {
    const name = text(file?.name, 250);
    const data = Buffer.from(String(file?.base64 ?? ''), 'base64');
    if (data.length > limit) fail('Пакет превышает 24 МБ.');
    if (data[0] === 80 && data[1] === 75) {
      try {
        let declared = total;
        let count = result.length;
        const archive = unzipSync(data, { filter(entry) {
          if (!/\.csv$/i.test(entry.name) || /(^|\/)__MACOSX\//.test(entry.name)) return false;
          declared += entry.originalSize;
          if (declared > limit || ++count > 20) fail('Архив превышает 24 МБ или содержит больше 20 CSV.');
          return true;
        } });
        for (const [entry, contents] of Object.entries(archive)) add(entry, contents);
      } catch (error) {
        if (error.status) throw error;
        fail('Архив не удалось прочитать. Загрузите распакованные CSV.');
      }
    } else add(name, data);
  }
  if (!result.length) fail('В пакете нет файлов CSV.');
  return result;
}

function typeOf(headers, name) {
  const has = (...columns) => columns.every(column => headers.includes(column));
  if (has('ID', 'Мессенджер', platformId, sender)) return 'salebot';
  if (has(vk, 'ID группы подписчиков', 'Дата подписки', 'Название')) return 'subscriptions';
  if (has(vk, 'Дата первой подписки')) return 'leads';
  if (has(vk, 'utm_source', 'date_create')) return 'utms';
  if (has(vk, 'ID', 'Название')) {
    const base = name.replaceAll('\\', '/').split('/').pop();
    return /^(bots|marks)(?:[. _-]|$)/i.test(base) ? base.match(/^(bots|marks)/i)[0].toLowerCase() : '';
  }
  return '';
}

function readTable({ name, data }) {
  let source;
  let encoding = 'utf8';
  try { source = new TextDecoder('utf-8', { fatal: true }).decode(data); }
  catch { source = new TextDecoder('windows-1251').decode(data); encoding = 'cp1251'; }
  for (const delimiter of [';', ',', '\t']) {
    let columns;
    try { [columns] = parse(source, { delimiter, to_line: 1, bom: true, skip_empty_lines: true }); }
    catch { continue; }
    const headers = columns?.map(value => value.trim()) || [];
    const type = typeOf(headers, name);
    if (!type) continue;
    if (new Set(headers).size !== headers.length) fail(`Повторяются заголовки в файле «${name}».`);
    try {
      const rows = parse(source, { delimiter, columns: () => headers, bom: true, skip_empty_lines: true, max_record_size: limit });
      return { type, encoding, rows };
    } catch (error) {
      fail(`Нарушена структура CSV в файле «${name}» около строки ${error.lines || '—'}.`);
    }
  }
  fail(`Не удалось определить формат файла «${name}». Для меток и ботов используйте имена marks.csv и bots.csv.`);
}

function dateOnly(value) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value ?? '');
  if (!match) return '';
  const iso = `${match[3]}-${match[2]}-${match[1]}`;
  const date = new Date(iso);
  return !Number.isNaN(+date) && date.toISOString().startsWith(iso) ? iso : '';
}

function contactDate(value) {
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-]\d{2})(\d{2})$/.exec(value ?? '');
  if (!match) return '';
  const date = new Date(`${match[1]}T${match[2]}${match[3]}:${match[4]}`);
  return Number.isNaN(+date) ? '' : date.toISOString();
}

const attribution = (row, key) => Object.fromEntries(utmKeys.map(name => [name, text(row[key(name)], 250)]));
const unique = (items, key) => [...new Map(items.map(value => [key(value), value])).values()];
const preferred = (old, next) => old?.encoding === 'utf8' && next.encoding === 'cp1251' ? { ...next, ...old } : { ...old, ...next };

function variables(value) {
  return Object.fromEntries(String(value ?? '').split('&').flatMap(pair => {
    const split = pair.indexOf('=');
    const key = pair.slice(0, split);
    return split > 0 && !/token|secret|password|парол/i.test(key) ? [[key, pair.slice(split + 1)]] : [];
  }));
}

function senlerRecords(tables, channel, summary) {
  if (!channel) fail('Выберите сообщество для пакета Senler.');
  const records = new Map();
  for (const { type, rows, encoding } of tables) for (const row of rows) {
    const vkId = row[vk]?.trim();
    if (!digits(vkId)) { summary.rejectedRows++; continue; }
    if (!records.has(vkId)) records.set(vkId, { vkId, platform: 'vk', sender: channel.vkId, source: 'senler', externalId: vkId, groups: [], marks: [], bots: [], utms: [] });
    const data = records.get(vkId);
    if (type === 'leads') {
      const profile = {
        name: row['Имя'], lastName: row['Фамилия'], firstSubscription: dateOnly(row['Дата первой подписки']),
        birthday: row['День рождения'], country: row['Страна'], city: row['Город'],
        maritalStatus: row['Семейное положение'], variables: variables(row['Пользовательские переменные']), encoding,
      };
      data.profile = preferred(data.profile, profile);
    }
    if (type === 'subscriptions' && digits(row['ID группы подписчиков'])) data.groups.push({
      externalId: row['ID группы подписчиков'], name: row['Название'], at: dateOnly(row['Дата подписки']), origin: row['Источник'], encoding,
    });
    if (type === 'marks' && digits(row.ID)) data.marks.push({ externalId: row.ID, name: row['Название'], encoding });
    if (type === 'bots' && digits(row.ID)) data.bots.push({ externalId: row.ID, name: row['Название'], encoding });
    if (type === 'utms') {
      const date = row.date_create?.replace(/^(\d\d)\.(\d\d)\.(\d{4}) (.*)$/, '$3-$2-$1 $4 +0300');
      data.utms.push({ at: contactDate(date), ...attribution(row, key => 'utm_' + key) });
    }
    if ((['marks', 'bots'].includes(type) && !digits(row.ID))
      || (type === 'subscriptions' && !digits(row['ID группы подписчиков']))) summary.rejectedRows++;
  }
  return [...records.values()];
}

function salebotRecords(tables, project, summary) {
  if (!project) fail('Укажите постоянное название или ID проекта SaleBot.');
  const records = new Map();
  const extra = ['Тег', 'ID текущего блока', 'message_id', 'Заполненная заявка', 'Успех', 'Состояние воронки',
    'Фото профиля', 'Email', 'Phone', 'email [client]', 'phone [client]', 'bdate [client]', 'tg_birthdate [client]',
    'tag [client]', 'client_id_vk_nd [client]', 'getcourse_user_id [client]', 'getcourse_deal_id [order]', 'getcourse_deal_number [order]',
    'ref [client]', 'ref_source [client]', 'is_currently_subscribed [client]'];
  for (const { rows, encoding } of tables) for (const row of rows) {
    const platform = { 'вконтакте': 'vk', telegram: 'telegram' }[row['Мессенджер']?.toLowerCase().trim()];
    const vkId = row[platformId]?.trim();
    const senderId = row[sender]?.trim();
    const externalId = row.ID?.trim();
    if (!platform || !digits(vkId) || !digits(externalId) || !(platform === 'vk' ? digits(senderId) : /^[\w]{1,80}$/.test(senderId))) {
      summary.rejectedRows++; continue;
    }
    let lists = [];
    try {
      lists = row['Списки'] ? JSON.parse(row['Списки']) : [];
      if (!Array.isArray(lists) || lists.some(item => !digits(String(item?.ID ?? '')) || typeof item.list_name !== 'string')) throw new Error();
    } catch {
      summary.invalidLists++;
      lists = [];
    }
    const data = {
      vkId, platform, sender: senderId, source: 'salebot', externalId, project, encoding,
      profile: { name: row['Имя'], firstContact: contactDate(row['Дата первого контакта']), lastContact: contactDate(row['Дата последнего контакта']) },
      fields: Object.fromEntries(extra.filter(key => row[key]).map(key => [key, text(row[key], 250)])),
      groups: lists.map(item => ({ externalId: String(item.ID), name: item.list_name, at: '', origin: 'Список SaleBot', encoding })),
      marks: [], bots: [],
      utms: ['client', 'order'].map(scope => ({ at: '', scope, ...attribution(row, key => `utm_${key} [${scope}]`) }))
        .filter(event => utmKeys.some(key => event[key])),
      stopped: yes(row.notSubscribed) || yes(row.clientBlocked),
    };
    const key = keyed(externalId, platform, senderId, vkId);
    const old = records.get(key);
    if (old) {
      data.groups = unique([...old.groups, ...data.groups], item => item.externalId);
      data.stopped ||= old.stopped;
    }
    records.set(key, data);
  }
  return [...records.values()];
}

function applyRecords(db, records, summary) {
  const channels = new Map(db.channels.map(channel => [channel.vkId, channel]));
  const senderIds = new Map(db.channels.map(channel => [channel.id, channel.vkId]));
  const people = new Map(db.people.map(person => [keyed(person.channel, person.vkId), person]));
  const identities = new Set(db.people.map(person => person.vkId));
  const groups = new Map(db.groups.map(item => [item.id, item]));
  const otherPlatforms = new Map((db.importedOtherPlatforms || []).map(record => [keyed(record.project, record.externalId), record]));
  const salebotKeys = new Map();
  for (const person of db.people) for (const source of Object.values(person.importSources || {})) {
    if (source.source === 'salebot') salebotKeys.set(keyed(source.project, source.externalId), keyed('vk', senderIds.get(person.channel), person.vkId));
  }
  for (const [key, row] of otherPlatforms) salebotKeys.set(key, keyed(row.platform, row.sender, row.vkId));
  let nextChannel = Math.max(0, ...db.channels.map(channel => Number(channel.id)));
  for (const data of records) {
    if (data.source === 'salebot') {
      const key = keyed(data.project, data.externalId);
      const target = keyed(data.platform, data.sender, data.vkId);
      if (salebotKeys.has(key) && salebotKeys.get(key) !== target) {
        summary.conflicts++;
        continue;
      }
      salebotKeys.set(key, target);
    }
    if (data.platform !== 'vk') {
      const key = keyed(data.project, data.externalId);
      const previous = otherPlatforms.get(key);
      otherPlatforms.set(key, { ...data, stopped: Boolean(previous?.stopped || data.stopped) });
      summary.otherPlatformRows++;
      continue;
    }
    let channel = channels.get(data.sender);
    if (!channel) {
      channel = { id: String(++nextChannel), vkId: data.sender, name: 'ВКонтакте · ' + data.sender };
      channels.set(data.sender, channel);
      db.channels.push(channel);
      summary.newChannels++;
    }
    const key = keyed(channel.id, data.vkId);
    let person = people.get(key);
    const profile = data.profile || {};
    if (!person) {
      person = createPerson(db, channel.id, { vkId: data.vkId, name: profile.name || 'VK ' + data.vkId, lastName: profile.lastName }, { checkExisting: false });
      person.allowed = false;
      person.importOnly = true;
      people.set(key, person);
      summary.newChannelProfiles++;
      if (!identities.has(data.vkId)) summary.newVkCards++;
      identities.add(data.vkId);
    }
    if (profile.name && person.name === 'VK ' + person.vkId) person.name = text(profile.name, 80);
    if (profile.lastName && !person.lastName) person.lastName = text(profile.lastName, 80);
    if (profile.firstSubscription && (!person.firstSubscription || person.firstSubscription > profile.firstSubscription)) person.firstSubscription = profile.firstSubscription;
    if (data.stopped) {
      person.importSuppressed = true;
      summary.explicitStops++;
    }
    person.importSources ||= {};
    const sourceKey = keyed(data.source, data.project || channel.vkId, data.externalId);
    if (person.importSources[sourceKey]) summary.existingSourceRecords++;
    const previous = person.importSources[sourceKey] || {};
    person.importSources[sourceKey] = {
      source: data.source, project: data.project, externalId: data.externalId,
      profile: preferred(previous.profile, profile), fields: { ...previous.fields, ...data.fields },
      stopped: Boolean(previous.stopped || data.stopped),
      bots: mergeLabels(previous.bots, data.bots),
      marks: mergeLabels(previous.marks, data.marks),
      utms: unique([...(previous.utms || []), ...data.utms], item => JSON.stringify(item)),
    };
    person.tags = [...new Set([...person.tags, ...data.marks.map(mark => text(mark.name)).filter(Boolean)])];
    for (const membership of unique(data.groups, item => item.externalId)) {
      const id = groupId(channel.id, data.source, data.project || channel.vkId, membership.externalId);
      let group = groups.get(id);
      if (!group) {
        group = { id, channel: channel.id, slug: id, name: text(membership.name) || membership.externalId,
          visibility: 'internal', published: false, importSource: data.source, externalId: membership.externalId, importEncoding: membership.encoding };
        groups.set(id, group);
        db.groups.push(group);
        summary.newGroups++;
      } else if (group.importEncoding !== 'utf8' && membership.encoding === 'utf8') {
        group.name = text(membership.name) || group.name;
        group.importEncoding = 'utf8';
      }
      const previousMembership = person.groups.find(item => item.id === id);
      if (previousMembership) continue;
      addMembership(person, id, data.source, {}, membership.at);
      person.groups.at(-1).importOrigin = text(membership.origin);
      summary.newMemberships++;
    }
  }
  db.importedOtherPlatforms = [...otherPlatforms.values()];
}

function mergeLabels(old = [], next) {
  const items = new Map(old.map(value => [value.externalId, value]));
  for (const value of next) items.set(value.externalId, preferred(items.get(value.externalId), value));
  return [...items.values()];
}

export function importSubscribers(db, input) {
  const tables = uploads(input.files).map(readTable);
  const isSale = tables[0].type === 'salebot';
  if (tables.some(table => (table.type === 'salebot') !== isSale)) fail('Загрузите Senler и SaleBot двумя пакетами, чтобы указать их источники.');
  const summary = {
    source: isSale ? 'salebot' : 'senler', rows: tables.reduce((sum, table) => sum + table.rows.length, 0),
    newVkCards: 0, newChannelProfiles: 0, existingSourceRecords: 0, newChannels: 0, newGroups: 0,
    newMemberships: 0, explicitStops: 0, otherPlatformRows: 0, rejectedRows: 0, invalidLists: 0, conflicts: 0,
  };
  const project = isSale ? required(input.project, 'Укажите постоянное название или ID проекта SaleBot.', 100) : '';
  const records = isSale ? salebotRecords(tables, project, summary)
    : senlerRecords(tables, db.channels.find(channel => channel.id === String(input.channel)), summary);
  summary.sourceProfiles = records.length;
  summary.sourceMemberships = records.reduce((sum, record) => sum + new Set(record.groups.map(group => group.externalId)).size, 0);
  applyRecords(db, records, summary);
  return summary;
}
