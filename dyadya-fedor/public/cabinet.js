const workspace = document.querySelector('#workspace');
const channelPicker = document.querySelector('#channel');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#toast');
let state;
let view = 'campaigns';
let query = '';
let statusFilter = '';
let groupFilter = '';
let sourceFilter = '';
let toastTimer;
let loadSequence = 0;
const pendingVkTests = new Map();

const sections = new Set(['campaigns', 'groups', 'people', 'channels']);
const campaignStatuses = {
  draft: 'Черновик', scheduled: 'Запланирована', running: 'Отправляется',
  completed: 'Завершена', sent: 'Завершена', stopped: 'Остановлена', failed: 'Ошибка',
};
const deliveryStatuses = {
  sent: 'Отправлено', pending: 'В очереди', queued: 'В очереди',
  skipped: 'Пропущено', failed: 'Ошибка', stopped: 'Остановлено',
};
const visibilityNames = { public: 'В каталоге', unlisted: 'Только по ссылке', internal: 'Внутренняя' };
const sourceNames = { senler: 'Senler', salebot: 'SaleBot', local: 'Дядя Федор' };
const fmtNumber = new Intl.NumberFormat('ru-RU');
const fmtDate = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', dateStyle: 'medium', timeStyle: 'short',
});

function h(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function formatDate(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '—';
  return fmtDate.format(new Date(value));
}

function displayLabel(value = '') {
  const entities = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
  return String(value).replace(/&(amp|quot|apos|lt|gt|nbsp|#\d+|#x[\da-f]+);/gi, (match, entity) => {
    if (entity[0] !== '#') return entities[entity.toLowerCase()] ?? match;
    const hex = entity[1].toLowerCase() === 'x';
    const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

function moscowTime(value) {
  if (!value || !Number.isFinite(Date.parse(value))) return '';
  return new Date(Date.parse(value) + 3 * 60 * 60 * 1000).toISOString().slice(0, 16);
}

function notify(message) {
  clearTimeout(toastTimer);
  notice.textContent = message;
  notice.hidden = false;
  toastTimer = setTimeout(() => { notice.hidden = true; }, 4500);
}

async function api(path, body) {
  const response = await fetch(path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  if (response.status === 401) location.assign('/login');
  const content = await response.json();
  if (!response.ok) throw new Error(content.error || 'Запрос не выполнен');
  return content;
}

function activeChannel() {
  const id = typeof state?.channel === 'object' ? state.channel?.id : state?.channel;
  return state?.channels.find(item => item.id === String(id)) || state?.channels[0];
}

async function refresh(id, redraw = true) {
  const sequence = ++loadSequence;
  const current = id || activeChannel()?.id || sessionStorage.getItem('fedor-channel') || '';
  const updated = await api(`/api/state?channel=${encodeURIComponent(current)}`);
  if (sequence !== loadSequence) return;
  state = updated;
  const channelId = activeChannel()?.id;
  if (channelId) sessionStorage.setItem('fedor-channel', channelId);
  channelPicker.innerHTML = state.channels.map(item => option(item.id, item.name, channelId)).join('');
  const inbox = document.querySelector('#inbox-link');
  inbox.href = inboxUrl();
  inbox.hidden = state.web;
  if (redraw) render();
}

function inboxUrl(personId = '') {
  const params = new URLSearchParams({ channel: activeChannel()?.id || '1' });
  if (personId) params.set('person', personId);
  return `/inbox?${params}`;
}

function groupUrl(group) {
  return `/p/${encodeURIComponent(group.slug || group.id)}`;
}

function badge(label, status) {
  return `<span class="badge" data-status="${h(status)}">${h(label)}</span>`;
}

function button(action, label, className = 'secondary', id = '') {
  return `<button type="button" class="btn ${className}" data-action="${h(action)}" data-id="${h(id)}">${h(label)}</button>`;
}

function option(value, label, selected) {
  return `<option value="${h(value)}"${String(value) === String(selected) ? ' selected' : ''}>${h(label)}</option>`;
}

function heading(title, description, action = '') {
  return `<header class="page-heading"><div><h1>${h(title)}</h1><p class="muted">${h(description)}</p></div>
    <div class="page-actions">${action}</div></header>`;
}

function summary(icon, value, label, detail) {
  return `<article class="summary-card">
    <span class="summary-icon" aria-hidden="true">${icon}</span>
    <div><div class="summary-value">${fmtNumber.format(value)}</div>
    <div class="summary-label">${label}</div><div class="summary-detail">${detail}</div></div>
  </article>`;
}

function table(columns, rows, emptyText, colClass = '') {
  if (!rows.length) return `<div class="empty"><p>${h(emptyText)}</p></div>`;
  return `<div class="table-wrap"><table class="data-table ${colClass}">
    <thead><tr>${columns.map(column => `<th scope="col">${h(column)}</th>`).join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table></div>`;
}

function matches(...values) {
  const term = query.trim().toLocaleLowerCase('ru-RU');
  return !term || values.some(value => String(value ?? '').toLocaleLowerCase('ru-RU').includes(term));
}

function searchBox(placeholder) {
  return `<label class="search"><span aria-hidden="true">⌕</span>
    <input type="search" data-search value="${h(query)}" placeholder="${h(placeholder)}" aria-label="${h(placeholder)}">
  </label>`;
}

function renderCampaigns() {
  const campaigns = state.campaigns;
  const visible = campaigns.filter(item => matches(item.name, item.key) && (
    !statusFilter || (statusFilter === 'completed' ? ['completed', 'sent'].includes(item.status) : item.status === statusFilter)
  ));
  const rows = visible.map(item => `<tr>
    <td><button class="text-button" type="button" data-action="open-campaign" data-id="${h(item.id)}">${h(item.name)}</button>
      <div class="muted">${h(item.key)}</div></td>
    <td>${badge(campaignStatuses[item.status] || item.status, item.status)}</td>
    <td>${formatDate(item.schedule || item.startedAt)}</td>
    <td>${['draft', 'scheduled'].includes(item.status) ? '—' : fmtNumber.format(item.stats?.sent || 0)}</td>
    <td><div class="row-actions">${button('open-campaign', ['draft', 'scheduled'].includes(item.status) ? 'Открыть' : 'Отчёт', 'ghost', item.id)}</div></td>
  </tr>`);
  const vkTest = state.vkTestAvailable ? button('vk-test', 'Тест в VK', 'secondary') : '';
  return `${heading('Рассылки', 'Сообщения, аудитории и расписание выбранного сообщества.', vkTest + button('new-campaign', '+ Новая рассылка', 'primary'))}
    <section class="summary-grid" aria-label="Сводка">
      ${summary('✉', campaigns.length, 'Рассылки', 'Все кампании сообщества')}
      ${summary('◷', campaigns.filter(item => ['scheduled', 'running'].includes(item.status)).length, 'В плане', 'Запланированы и отправляются')}
      ${summary('✓', campaigns.reduce((count, item) => count + (item.stats?.sent || 0), 0), 'Отправлено', 'В тестовые диалоги')}
    </section>
    <section class="panel">
      <div class="panel-head"><h2>Кампании</h2>${button('templates', 'Шаблоны', 'secondary')}</div>
      <div class="toolbar">${searchBox('Название или ключ')}
        <label class="segmented"><span class="sr-only">Статус</span><select data-status-filter>
          ${option('', 'Все статусы', statusFilter)}${Object.entries(campaignStatuses).filter(([key]) => key !== 'sent').map(([key, value]) => option(key, value, statusFilter)).join('')}
        </select></label></div>
      <div id="listing">${table(['Кампания', 'Статус', 'Запуск · МСК', 'Отправлено', ''], rows, 'Рассылок по выбранным условиям нет.')}</div>
    </section>
    ${state.web ? '' : '<p class="notice">Демо-отправки можно посмотреть в разделе «Тестовые диалоги».</p>'}`;
}

function renderGroups() {
  const rows = state.groups.filter(item => (!sourceFilter || (item.importSource || 'local') === sourceFilter)
    && matches(displayLabel(item.name), item.title)).map(item => `<tr>
    <td><button class="text-button" type="button" data-action="open-group" data-id="${h(item.id)}">${h(displayLabel(item.name))}</button><div class="muted">${h(item.title)}</div></td>
    <td>${sourcePill(item.importSource || 'local')}</td>
    <td>${badge(item.visibility === 'internal' ? 'Внутренняя' : item.published ? 'Опубликована' : 'Черновик',
      item.visibility === 'internal' ? 'draft' : item.published ? 'published' : 'draft')}</td>
    <td>${fmtNumber.format(item.count || 0)}</td>
    <td><div class="row-actions">${button('group-members', 'Участники', 'ghost', item.id)}
      ${item.published && item.visibility !== 'internal' ? `<a class="btn secondary" href="${groupUrl(item)}" target="_blank" rel="noopener">Страница ↗</a>` : ''}</div></td>
  </tr>`);
  return `${heading('Группы подписчиков', 'Списки для рассылок, исключений и подписных страниц.', button('new-group', '+ Новая группа', 'primary'))}
    <section class="panel">
      <div class="toolbar">${searchBox('Название группы')}
        <label class="field"><span class="sr-only">Источник группы</span><select data-group-source>
          ${option('', 'Все источники', sourceFilter)}${Object.entries(sourceNames).map(([id, label]) => option(id, label, sourceFilter)).join('')}
        </select></label>
      </div>
      <div id="listing">${table(['Группа', 'Источник', 'Доступ', 'Участники', ''], rows, 'Группы по выбранным условиям отсутствуют.')}</div>
    </section>`;
}

function personLabel(item) {
  return [item.name, item.lastName].filter(Boolean).join(' ') || `VK ID ${item.vkId}`;
}

function personBadge(item) {
  if (item.importSuppressed) return badge('Отказ из импорта', 'stopped');
  if (item.stopped) return badge('Общий отказ', 'stopped');
  if (!item.allowed) return badge(item.importOnly ? 'Разрешение не проверено' : 'Сообщения запрещены', 'draft');
  if (!item.groups.some(group => group.active !== false)) return badge('Без подписок', 'draft');
  return badge('Активен', 'active');
}

function sourcePill(source) {
  return `<span class="source-pill" data-source="${h(source)}">${h(sourceNames[source])}</span>`;
}

function groupChip(group, channel = activeChannel().id) {
  const source = group.importSource || 'local';
  const label = displayLabel(group.name);
  return `<button type="button" class="tag-chip" data-source="${h(source)}" data-action="filter-group" data-id="${h(channel + ':' + group.id)}"
    title="${h(sourceNames[source] + ' · ' + label)}">${h(label)}</button>`;
}

function groupChips(groups) {
  if (!groups.length) return '—';
  const shown = groups.slice(0, 3);
  return `<div class="chip-list">${shown.map(group => groupChip(group)).join('')}</div>${groups.length > shown.length
    ? `<details class="more-chips"><summary>Ещё ${groups.length - shown.length}</summary><div class="chip-list">${groups.slice(shown.length).map(group => groupChip(group)).join('')}</div></details>` : ''}`;
}

function tagChips(tags) {
  if (!tags?.length) return '—';
  return `<div class="chip-list">${tags.map(label => `<span class="tag-chip">${h(displayLabel(label))}</span>`).join('')}</div>`;
}

function renderPeople() {
  const currentGroup = state.groups.find(group => group.id === groupFilter);
  const rows = state.people.filter(item => (!currentGroup || item.groups.some(group => group.id === currentGroup.id))
    && matches(personLabel(item), item.vkId, ...(item.tags || []).map(displayLabel))).map(item => `<tr>
    <td><button class="text-button" type="button" data-action="open-person" data-id="${h(item.id)}">${h(personLabel(item))}</button>
      <div class="muted">VK ID ${h(item.vkId)}</div></td>
    <td>${personBadge(item)}</td>
    <td>${groupChips(item.groups)}</td>
    <td>${tagChips(item.tags)}</td>
    <td>${item.importOnly ? '' : `<a class="btn ghost" href="${h(inboxUrl(item.id))}" target="_blank" rel="noopener">Диалог ↗</a>`}</td>
  </tr>`);
  return `${heading('Подписчики', 'Подписки, метки и история взаимодействий в выбранном сообществе.', button('open-import', 'Импорт подписчиков', 'primary'))}
    <section class="panel">
      <div class="toolbar">${searchBox('Имя, VK ID или метка')}
        ${currentGroup ? `<div class="group-filter">${sourcePill(currentGroup.importSource || 'local')} <strong>${h(displayLabel(currentGroup.name))}</strong>
          ${button('clear-group-filter', 'Сбросить', 'ghost')}</div>` : ''}
      </div>
      <div id="listing">${table(['Подписчик', 'Статус', 'Группы', 'Метки', ''], rows, 'Подписчики по выбранным условиям отсутствуют.')}</div>
    </section>`;
}

function renderChannels() {
  const rows = state.channels.map(item => `<tr>
    <td><strong>${h(item.name)}</strong><div class="muted">ВКонтакте</div></td>
    <td>${h(item.vkId)}</td>
    <td>${item.vkConnected ? badge('Подключено', 'active') : badge(state.web ? 'Не подключено' : 'Демо', 'draft')}</td>
    <td>${button('select-channel', 'Открыть', 'ghost', item.id)}</td>
  </tr>`);
  return `${heading('Каналы', 'Каждое сообщество имеет свою базу подписчиков и историю отправок.', button('new-channel', '+ Добавить сообщество', 'primary'))}
    <section class="panel">${table(['Сообщество', 'VK ID', 'Статус', ''], rows, 'Добавьте первое сообщество.')}</section>`;
}

const renderers = { campaigns: renderCampaigns, groups: renderGroups, people: renderPeople, channels: renderChannels };

function render() {
  for (const link of document.querySelectorAll('.nav-link')) {
    if (link.hash === `#${view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (state) workspace.innerHTML = renderers[activeChannel() ? view : 'channels']();
}

function showDialog(title, content, footer = '', form = '') {
  const header = `<header class="modal-head"><h2 id="dialog-title">${h(title)}</h2>${button('close', '×', 'ghost')}</header>`;
  const body = `<div class="modal-body">${content}<p class="form-error" role="alert" hidden></p></div>`;
  const foot = footer ? `<footer class="modal-foot">${footer}</footer>` : '';
  dialog.setAttribute('aria-labelledby', 'dialog-title');
  dialog.classList.toggle('composer', form === 'campaign');
  dialog.innerHTML = form ? `<form data-form="${form}">${header}${body}${foot}</form>` : `${header}${body}${foot}`;
  if (!dialog.open) dialog.showModal();
}

function field(label, control, hint = '') {
  return `<label class="field"><span>${h(label)}</span>${control}${hint ? `<small class="help">${h(hint)}</small>` : ''}</label>`;
}

function input(name, value = '', extra = '') {
  return `<input name="${name}" value="${h(value)}" ${extra}>`;
}

function textarea(name, value = '', extra = '') {
  return `<textarea name="${name}" ${extra}>${h(value)}</textarea>`;
}

function check(name, label, selected = false) {
  return `<label class="check-row"><input type="checkbox" name="${name}"${selected ? ' checked' : ''}><span>${h(label)}</span></label>`;
}

function select(name, options, selected) {
  return `<select name="${name}">${options.map(([value, label]) => option(value, label, selected)).join('')}</select>`;
}

function fieldsGrid(...items) {
  return `<div class="form-grid">${items.join('')}</div>`;
}

function fileField(name, label, value = '') {
  const stored = String(value);
  return `${field(label, input(name, stored.startsWith('data:') ? '' : stored, 'placeholder="https://…"'))}
    <div>${field('Или загрузите файл', `<input type="file" name="${name}File" ${name === 'banner' ? 'accept="image/*"' : ''}>`,
      stored.startsWith('data:') ? 'Файл сохранён. Новая загрузка заменит его.' : 'До 2 МБ в локальном прототипе.')}
      ${stored.startsWith('data:') ? check(`${name}Remove`, 'Удалить сохранённый файл') : ''}</div>`;
}

async function fileValue(form, name, existing = '') {
  const file = form.get(`${name}File`);
  if (file?.size) {
    if (file.size > 2 * 1024 * 1024) throw new Error('Размер файла должен быть не больше 2 МБ.');
    const result = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Файл не удалось прочитать.'));
      reader.onload = () => resolve(reader.result);
      reader.readAsDataURL(file);
    });
    return result;
  }
  return String(form.get(name) || '').trim()
    || (!form.has(`${name}Remove`) && String(existing).startsWith('data:') ? existing : '');
}

function findItem(collection, id) {
  return state[collection].find(item => item.id === id);
}

function showGroup(item = {}) {
  const published = item.published && item.visibility !== 'internal';
  const content = `${input('id', item.id, 'type="hidden"')}
    ${fieldsGrid(field('Название для команды', input('name', item.name, 'required maxlength="120"')),
      field('Видимость', select('visibility', Object.entries(visibilityNames), item.visibility || 'unlisted')))}
    ${field('Заголовок страницы', input('title', item.title, 'maxlength="120" placeholder="Например, Эфиры клуба"'))}
    ${field('Описание', textarea('description', item.description, 'rows="4" maxlength="3000"'))}
    ${field('Кнопка подписки', input('button', item.button || 'Подписаться', 'maxlength="60"'))}
    ${fileField('banner', 'Ссылка на изображение', item.banner || '')}
    ${check('published', 'Опубликовать подписную страницу', item.published)}
    ${published ? `<div class="row-actions">
      <a class="btn secondary" href="${groupUrl(item)}" target="_blank" rel="noopener">Открыть страницу ↗</a>
      ${button('copy-group', 'Скопировать ссылку', 'ghost', item.id)}
    </div>` : ''}`;
  showDialog(item.id ? 'Настройки группы' : 'Новая группа', content,
    `${button('close', 'Отмена', 'ghost')}<button class="btn primary" type="submit">Сохранить группу</button>`, 'group');
}

function showMembers(group) {
  const members = state.people.filter(person => person.groups.some(item => item.id === group.id && item.active !== false));
  const rows = members.map(item => `<tr><td>${h(personLabel(item))}</td><td>${h(item.vkId)}</td><td>${personBadge(item)}</td></tr>`);
  const selectable = state.people.map(item => option(item.id, `${personLabel(item)} · ${item.vkId}`, '')).join('');
  showDialog(`Участники · ${displayLabel(group.name)}`, `${table(['Подписчик', 'VK ID', 'Статус'], rows, 'В группе пока никого нет.')}
    ${input('id', group.id, 'type="hidden"')}
    ${selectable ? fieldsGrid(field('Выберите подписчиков', `<select name="personIds" multiple size="4" required>${selectable}</select>`),
      field('Действие', select('operation', [['add', 'Добавить в группу'], ['remove', 'Исключить из группы']], 'add'))) : ''}`,
    `${button('close', 'Закрыть', 'ghost')}${selectable ? '<button class="btn primary" type="submit">Применить</button>' : ''}`, 'members');
}

function historyDate(value) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return value.split('-').reverse().join('.');
  return formatDate(value);
}

function profileFields(entries) {
  const populated = entries.filter(([, value]) => value !== undefined && value !== null && value !== '');
  return populated.length ? `<dl class="profile-fields">${populated.map(([label, value]) => `<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>` : '';
}

function importedHistory(source) {
  const profile = source.profile || {};
  const extra = [['День рождения', profile.birthday], ['Страна', profile.country], ['Город', profile.city],
    ['Семейное положение', profile.maritalStatus], ...Object.entries(source.fields || {}), ...Object.entries(profile.variables || {})]
    .filter(([, value]) => value)
    .filter(([name]) => name !== 'Тег' && name !== 'tag [client]');
  const fields = profileFields([
    ['ID записи', source.externalId], ['Проект', source.project],
    ['Первая подписка', profile.firstSubscription && historyDate(profile.firstSubscription)],
    ['Первый контакт', profile.firstContact && historyDate(profile.firstContact)],
    ['Последний контакт', profile.lastContact && historyDate(profile.lastContact)],
    ['Отписка', source.stopped ? 'Отказ от сообщений' : ''],
    ['Имя в выгрузке', [profile.name, profile.lastName].filter(Boolean).join(' ')],
  ]);
  const sourceTags = [...(source.marks || []).map(mark => mark.name),
    ...[source.fields?.['Тег'], source.fields?.['tag [client]']].filter(Boolean)];
  return `<div class="profile-record">
    ${fields}
    ${sourceTags.length ? `<div class="profile-line"><strong>${source.source === 'salebot' ? 'Теги' : 'Метки'}</strong>${tagChips([...new Set(sourceTags)])}</div>` : ''}
    ${source.bots?.length ? `<div class="profile-line"><strong>Боты</strong>${tagChips(source.bots.map(bot => bot.name))}</div>` : ''}
    ${source.utms?.length ? `<details class="profile-details"><summary>UTM · ${source.utms.length}</summary>
      ${source.utms.map(event => profileFields([
        ['Дата', event.at && historyDate(event.at)], ['Область', event.scope], ...['source', 'medium', 'campaign', 'content', 'term', 'id'].map(key => ['utm_' + key, event[key]]),
      ])).join('')}</details>` : ''}
    ${extra.length ? `<details class="profile-details"><summary>Другие поля · ${extra.length}</summary>${profileFields(extra)}</details>` : ''}
  </div>`;
}

function personSection(source, connections) {
  const records = connections.map(connection => {
    const profile = connection.profile;
    const imported = Object.values(profile.importSources || {});
    const groups = profile.groups.filter(group => (group.importSource || 'local') === source);
    const localFields = [['Первое входящее', profile.firstMessage], ['Последнее входящее', profile.lastMessage],
      ['Первая отправка', profile.firstSent], ['Последняя отправка', profile.lastSent]].filter(([, date]) => date);
    const localTags = (profile.tags || []).filter(tag => !imported.some(record => record.marks?.some(mark => mark.name === tag)));
    const matching = imported.filter(record => record.source === source);
    if (!groups.length && !matching.length && !(source === 'local' && (!profile.importOnly || localFields.length || localTags.length))) return '';
    const aggregated = groups.map(group => `<li>${groupChip(group, connection.channel)}
      ${group.at || group.importOrigin ? `<small class="muted">${h([group.at && historyDate(group.at), group.importOrigin].filter(Boolean).join(' · '))}</small>` : ''}</li>`);
    return `<div class="profile-channel">
      <div class="profile-channel-title"><strong>${h(connection.name)}</strong>${personBadge(profile)}</div>
      ${matching.map(importedHistory).join('')}
      ${source === 'local' ? profileFields(localFields.map(([label, value]) => [label, historyDate(value)])) : ''}
      ${source === 'local' && localTags.length ? `<div class="profile-line"><strong>Метки</strong>${tagChips(localTags)}</div>` : ''}
      ${groups.length ? `<details class="profile-details" ${groups.length <= 12 ? 'open' : ''}>
        <summary>${source === 'salebot' ? 'Списки' : 'Группы'} · ${groups.length}</summary>
        <ul class="profile-groups">${aggregated.join('')}</ul></details>` : ''}
    </div>`;
  }).join('');
  return records ? `<section class="profile-source" data-source="${source}">
    <h3>${sourceNames[source]}</h3>${records}</section>` : '';
}

function showPerson(person) {
  showDialog(personLabel(person), `<p>VK ID ${h(person.vkId)} · ${personBadge(person)}</p>
    <div class="profile-sources">${['senler', 'salebot', 'local'].map(source => personSection(source, person.connections)).join('')}</div>`,
    `${person.importOnly ? '' : `<a class="btn secondary" href="${h(inboxUrl(person.id))}" target="_blank" rel="noopener">Тестовый диалог ↗</a>`}${button('close', 'Закрыть', 'ghost')}`);
}

function showImport() {
  showDialog('Импорт подписчиков', `
    ${field('Файлы экспорта', '<input type="file" name="imports" accept=".csv,.zip" multiple required>', 'Senler — ZIP или CSV из одного пакета. SaleBot — один или несколько CSV одного проекта. До 24 МБ.')}
    ${field('Сообщество для Senler', `<select name="channel">${state.channels.map(item => option(item.id, item.name, activeChannel().id)).join('')}</select>`)}
    ${field('ID или название проекта SaleBot', input('project', '', 'maxlength="100"'), 'Для SaleBot используйте одно и то же значение при повторной загрузке. Сообщества определятся по файлу.')}
    <div data-import-report aria-live="polite"></div>`,
    `${button('close', 'Закрыть', 'ghost')}<button class="btn primary" type="submit">Проверить файлы</button>`, 'import');
}

async function importPayload(form) {
  const files = [...form.elements.imports.files];
  if (files.reduce((total, file) => total + file.size, 0) > 24 * 1024 * 1024) throw new Error('Пакет превышает 24 МБ.');
  const encoded = await Promise.all(files.map(file => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Файл не удалось прочитать.'));
    reader.onload = () => resolve({ name: file.name, base64: String(reader.result).split(',', 2)[1] });
    reader.readAsDataURL(file);
  })));
  return { files: encoded, channel: form.elements.channel.value, project: form.elements.project.value };
}

function importReport(result) {
  const values = [
    ['Строк во входных файлах', result.rows], ['Новых VK-карточек', result.newVkCards],
    ['Новых профилей в сообществах', result.newChannelProfiles], ['Новых сообществ', result.newChannels],
    ['Известных записей из этого источника', result.existingSourceRecords], ['Новых групп и списков ВК', result.newGroups],
    ['Новых участников групп и списков ВК', result.newMemberships], ['Явных отказов и блокировок ВК', result.explicitStops],
    ['Профилей других платформ', result.otherPlatformRows], ['Пропущено строк', result.rejectedRows],
    ['Конфликтов ID SaleBot', result.conflicts], ['Нераспознанных списков', result.invalidLists],
  ];
  return `<h3>${result.source === 'senler' ? 'Senler' : 'SaleBot'}</h3><dl class="form-grid">${values.map(([label, number]) => `<div><dt class="muted">${label}</dt><dd>${fmtNumber.format(number)}</dd></div>`).join('')}</dl>`;
}

function showChannel() {
  showDialog('Новое сообщество', `${field('Название', input('name', '', 'required maxlength="120" placeholder="Например, Клуб ВКонтакте"'))}
    ${field('Числовой ID сообщества ВК', input('vkId', '', 'required inputmode="numeric" pattern="[0-9]+" placeholder="123456789"'))}
    <p class="notice">Сообщество добавится в локальном режиме. Для тестовых отправок ключ не нужен.</p>`,
  `${button('close', 'Отмена', 'ghost')}<button class="btn primary" type="submit">Добавить сообщество</button>`, 'channel');
}

function showVkTest() {
  const channel = activeChannel();
  const pending = pendingVkTests.get(channel.id);
  showDialog('Тест в VK',
    `<p>Отправитель: <strong>${h(channel.name)}</strong></p><p class="muted">Одно сообщение в личный диалог настроенного тестового профиля.</p>
    <input type="hidden" name="channel" value="${h(channel.id)}">
    ${field('Сообщение', textarea('message', pending?.message, 'required maxlength="3000" rows="5" autofocus'))}`,
    `${button('close', 'Отмена', 'ghost')}<button type="submit" class="btn primary">Отправить в VK</button>`, 'vk-test');
}

const variables = [
  ['{{name}}', 'Имя'], ['{{last_name}}', 'Фамилия'], ['{{fullname}}', 'Имя и фамилия'],
  ['{{vkId}}', 'VK ID'], ['{{community}}', 'Сообщество'], ['{{unsubscribe}}', 'Ссылка для отписки'],
];
const dateFields = [
  ['', 'Без ограничения'], ['firstSubscription', 'Первая подписка'],
  ['groupSubscription', 'Подписка на выбранную группу'],
  ['firstMessage', 'Первое входящее'], ['lastMessage', 'Последнее входящее'],
  ['firstSent', 'Первая отправка'], ['lastSent', 'Последняя отправка'],
  ['lastClick', 'Последний переход'],
];

function showCampaign(item = {}) {
  if (item.id && item.status !== 'draft') return showReport(item);
  const groupOptions = state.groups.map(group => [group.id, group.importSource
    ? sourceNames[group.importSource] + ' · ' + displayLabel(group.name) : displayLabel(group.name)]);
  const templateOptions = state.templates.map(template => [template.id, template.name]);
  const previousCampaigns = state.campaigns.filter(campaign => campaign.id !== item.id && !['draft', 'scheduled'].includes(campaign.status))
    .map(campaign => [campaign.id, campaign.name]);
  const testPeople = state.people.filter(person => person.allowed && !person.stopped).map(person => [person.id, personLabel(person)]);
  const content = `${input('id', item.id, 'type="hidden"')}
  <nav class="step-list" aria-label="Редактор рассылки">
    ${button('change-step', 'Сообщение', 'primary', 'message')}
    ${button('change-step', 'Аудитория', 'ghost', 'audience')}
    ${button('change-step', 'Отправка', 'ghost', 'send')}
  </nav>
  <section data-step="message" class="composer-layout">
    <div class="stack">
      ${fieldsGrid(field('Название рассылки', input('name', item.name, 'required maxlength="120" placeholder="Напоминание об эфире"')),
        field('Технический ключ', input('key', item.key, 'required maxlength="80" placeholder="live-reminder"')))}
      ${templateOptions.length ? field('Начать с шаблона', select('template', [['', 'Выберите шаблон'], ...templateOptions], '')) : ''}
      ${field('Текст сообщения', textarea('text', item.text, 'rows="7" maxlength="4000" placeholder="Привет! Напоминаем, что…"'),
        'Запасное значение можно указать после черты, например {{name|друг}}.')}
      <div class="row-actions">${variables.map(([token, label]) => button('insert-variable', `+ ${label}`, 'secondary', token)).join('')}</div>
      ${fieldsGrid(field('Текст кнопки', input('buttonText', item.buttonText, 'maxlength="60"')),
        field('Ссылка кнопки', input('buttonUrl', item.buttonUrl, 'placeholder="https://…"')))}
      ${fieldsGrid(fileField('attachment', 'Ссылка на вложение', item.attachment || ''))}
    </div>
    <aside class="preview-pane"><h3>Предпросмотр</h3>
      ${field('Подстановка данных', select('previewPerson', [['', 'Пример пользователя'], ...testPeople], ''))}
      <div class="message-preview" data-message-preview></div>
    </aside>
  </section>
  <section data-step="audience" hidden class="stack">
    ${fieldsGrid(groupList('include', 'Кому отправить', groupOptions, item.include),
      groupList('exclude', 'Кого исключить', groupOptions, item.exclude))}
    ${check('all', 'Вся доступная аудитория сообщества', item.all)}
    ${fieldsGrid(field('Метки', input('tags', item.tags, 'placeholder="эфир, покупатели"'), 'Укажите метки через запятую.'),
      field('VK ID получателей', input('vkIds', item.vkIds, 'placeholder="1001, 1002"')),
      field('Список VK ID из файла', '<input type="file" name="recipientFile" accept=".csv,.txt">', 'В первой колонке должен быть VK ID.'))}
    <details${item.source || item.medium || item.campaign || item.content || item.term ? ' open' : ''}><summary>Источник и UTM</summary>
      ${fieldsGrid(field('Событие подписки', select('utmMode', [['any','Любая подписка'],['first','Первая'],['last','Последняя']], item.utmMode || 'any')),
      field('utm_source', input('source', item.source)), field('utm_medium', input('medium', item.medium)),
      field('utm_campaign', input('campaign', item.campaign)), field('utm_content', input('content', item.content)),
      field('utm_term', input('term', item.term)))}
    </details>
    <details${item.dateField ? ' open' : ''}><summary>Даты</summary>
      ${fieldsGrid(field('Событие', select('dateField', dateFields, item.dateField || '')),
        field('Группа для даты подписки', select('dateGroup', [['', 'Все группы'], ...groupOptions], item.dateGroup || '')),
        field('С', input('dateFrom', item.dateFrom?.slice(0, 10), 'type="date"')), field('По', input('dateTo', item.dateTo?.slice(0, 10), 'type="date"')))}
    </details>
    ${previousCampaigns.length ? `<details${item.previous ? ' open' : ''}><summary>Прошлая рассылка</summary>
      ${fieldsGrid(field('Кампания', select('previous', [['', 'Любая'], ...previousCampaigns], item.previous || '')),
        field('Результат', select('previousStatus', [['sent','Отправлено'],['click','Есть переход'],['no_click','Переходов нет'],['failed','Ошибка'],['skipped','Пропущено']], item.previousStatus || 'sent')))}
    </details>` : ''}
    <div class="row-actions">${button('preview-audience', 'Проверить аудиторию')}</div>
    <div data-audience-preview></div>
  </section>
  <section data-step="send" hidden class="stack">
    <h3>Тестовая отправка</h3>
    ${field('Тестовый подписчик', select('testPerson', [['', 'Выберите получателя'], ...testPeople], ''))}
    <div class="row-actions">${button('test-campaign', 'Отправить тест')}
      <a class="btn ghost" data-test-inbox href="${h(inboxUrl())}" target="_blank" rel="noopener">Открыть тестовый диалог ↗</a></div>
    <p class="notice" data-test-status role="status" hidden></p>
    <h3>Запуск кампании</h3>
    ${fieldsGrid(field('Дата и время · МСК', input('schedule', moscowTime(item.schedule), 'type="datetime-local"'), 'Без даты отправка начнётся сразу.'),
      field('Крайний срок · МСК', input('deadline', moscowTime(item.deadline), 'type="datetime-local"'), 'После срока ожидающие сообщения будут пропущены.'),
      field('Состав аудитории', select('mode', [['live','Пересчитать при старте'],['fixed','Зафиксировать сейчас']], item.mode || 'live')))}
    ${check('track', 'Считать переходы по ссылкам', item.track)}
    <div data-launch-check hidden></div>
    <div class="row-actions">${button('prepare-launch', 'Проверить и запустить', 'primary')}</div>
  </section>`;
  showDialog(item.id ? item.name : 'Новая рассылка', content,
    `${button('close', 'Закрыть', 'ghost')}<button type="submit" class="btn secondary">Сохранить черновик</button>${button('next-step', 'К аудитории →', 'primary')}`,
    'campaign');
  const form = dialog.querySelector('form');
  form.dataset.originalAttachment = item.attachment || '';
  form.dataset.originalAttachmentName = item.attachmentName || '';
  changeStep('message');
  updatePreview(form);
}

function groupList(name, label, items, chosen = []) {
  if (!items.length) return `<div class="field"><span>${h(label)}</span><p class="muted">Сначала создайте группу подписчиков.</p></div>`;
  return `<fieldset class="field check-group"><legend>${h(label)}</legend>${items.map(([value, title]) =>
    `<label class="check-row"><input type="checkbox" name="${name}" value="${h(value)}" ${chosen?.includes(value) ? 'checked' : ''}><span>${h(title)}</span></label>`).join('')}</fieldset>`;
}

function updatePreview(form) {
  const data = new FormData(form);
  const person = findItem('people', data.get('previewPerson')) || { name: 'Анна', lastName: 'Иванова', vkId: '1001' };
  const values = { name: person.name, first_name: person.name, last_name: person.lastName,
    fullname: [person.name, person.lastName].filter(Boolean).join(' '), vk_id: person.vkId,
    vkId: person.vkId, id: person.vkId, community: activeChannel()?.name || '',
    profile: `https://vk.com/id${person.vkId}`, profile_url: `https://vk.com/id${person.vkId}`,
    unsubscribe: `/subscriptions?channel=${activeChannel()?.id || '1'}&person=${person.id || 'anna'}` };
  const text = String(data.get('text')).replace(/\{\{\s*(\w+)(?:\s*\|\s*([^}]*))?\s*\}\}/g,
    (_, key, fallback) => values[key] || fallback?.trim() || '');
  const buttonText = data.get('buttonText');
  const attachment = data.get('attachmentFile')?.name || data.get('attachment') || (!data.has('attachmentRemove') && form.dataset.originalAttachment);
  form.querySelector('[data-message-preview]').innerHTML = `<small>${h(activeChannel()?.name)}</small><p>${h(text || 'Текст появится здесь')}</p>
    ${attachment ? `<span class="badge" data-status="draft">Вложение</span>` : ''}
    ${buttonText ? `<div class="btn secondary">${h(buttonText)}</div>` : ''}`;
}

function changeStep(target) {
  for (const step of dialog.querySelectorAll('[data-step]')) step.hidden = step.dataset.step !== target;
  for (const tab of dialog.querySelectorAll('[data-action="change-step"]')) {
    tab.classList.toggle('primary', tab.dataset.id === target);
    tab.classList.toggle('ghost', tab.dataset.id !== target);
    tab.setAttribute('aria-pressed', String(tab.dataset.id === target));
  }
  const next = dialog.querySelector('[data-action="next-step"]');
  next.hidden = target === 'send';
  next.textContent = target === 'message' ? 'К аудитории →' : 'К отправке →';
}

function effectiveFieldValue(data, name) {
  return String(data.get(name) || '').trim();
}

function audienceFields(data) {
  const fields = ['tags', 'vkIds', 'source', 'medium', 'campaign', 'content', 'term', 'utmMode',
    'dateField', 'dateGroup', 'dateFrom', 'dateTo', 'previous', 'previousStatus'];
  return { channel: activeChannel()?.id, include: data.getAll('include'), exclude: data.getAll('exclude'),
    all: data.has('all'), ...Object.fromEntries(fields.map(key => [key, effectiveFieldValue(data, key)])) };
}

function renderAudience(result) {
  const rows = (result.people || []).map(person => `<tr>
    <td>${h(person.name)}</td><td>${h(person.vkId)}</td>
    <td>${badge(person.included ? 'В аудитории' : 'Исключён', person.included ? 'active' : 'stopped')}</td>
    <td>${h(person.reason || '—')}</td></tr>`);
  return `<section class="panel result-panel">
    <div class="panel-head"><h3>Готово к отправке · ${fmtNumber.format(result.total)}</h3>
      <span class="muted">Кандидатов ${fmtNumber.format(result.candidates)} · Исключено ${fmtNumber.format(result.excluded)}</span></div>
    ${table(['Подписчик', 'VK ID', 'Статус', 'Причина'], rows, 'Выборка пуста. Измените условия или подпишите тестового пользователя.')}
  </section>`;
}

function showReport(campaign) {
  const stats = campaign.stats || {};
  const rows = (campaign.results || []).map(result => `<tr><td>${h(result.name)}</td><td>${h(result.vkId)}</td>
    <td>${badge(deliveryStatuses[result.status] || result.status, result.status)}</td><td>${h(result.reason || '—')}</td></tr>`);
  showDialog(campaign.name, `<div class="row-actions">${badge(campaignStatuses[campaign.status] || campaign.status, campaign.status)}
    <span class="muted">${h(campaign.key)} · ${formatDate(campaign.schedule || campaign.startedAt)}</span></div>
    <section class="summary-grid" aria-label="Итоги кампании">
      ${summary('✓', stats.sent || 0, 'Отправлено', `Из ${fmtNumber.format(stats.total || 0)} получателей`)}
      ${summary('–', stats.skipped || 0, 'Пропущено', 'В том числе отписки')}
      ${summary('↗', stats.clicks || 0, 'Переходы', campaign.track ? 'По ссылкам рассылки' : 'Счётчик выключен')}
    </section>${table(['Получатель', 'VK ID', 'Статус', 'Причина'], rows, 'Записей об отправке пока нет.')}`,
    `${button('close', 'Закрыть', 'ghost')}${button('refresh-report', 'Обновить', 'secondary', campaign.id)}
      ${campaign.status === 'running' ? button('stop-campaign', 'Остановить', 'danger', campaign.id) : ''}
      ${campaign.status === 'scheduled' ? button('stop-campaign', 'Отменить запуск', 'danger', campaign.id) : ''}
      ${button('clone-campaign', 'Копировать', 'secondary', campaign.id)}`);
}

function showTemplates() {
  const items = state.templates.map(template => `<li><button type="button" class="text-button" data-action="use-template" data-id="${h(template.id)}">${h(template.name)}</button></li>`);
  showDialog('Шаблоны сообщений', `<ul>${items.join('') || '<li class="muted">Шаблонов пока нет.</li>'}</ul>
    ${field('Название шаблона', input('name', '', 'required maxlength="120"'))}
    ${field('Текст сообщения', textarea('text', '', 'rows="4" required maxlength="4000"'))}
    ${fieldsGrid(field('Текст кнопки', input('buttonText')), field('Ссылка кнопки', input('buttonUrl', '', 'placeholder="https://…"')))}
    ${fieldsGrid(fileField('attachment', 'Ссылка на вложение'))}`,
    `${button('close', 'Закрыть', 'ghost')}<button type="submit" class="btn primary">Сохранить шаблон</button>`, 'template');
}

function showError(error) {
  const node = dialog.open && dialog.querySelector('.form-error');
  if (node) {
    node.textContent = error.message;
    node.hidden = false;
    node.scrollIntoView({ block: 'nearest' });
  } else {
    notify(error.message);
  }
}

function clearError() {
  const node = dialog.querySelector('.form-error');
  if (node) node.hidden = true;
}

function validateCampaign(form) {
  const invalid = form.querySelector(':invalid');
  if (!invalid) return;
  changeStep(invalid.closest('[data-step]')?.dataset.step || 'message');
  invalid.reportValidity();
  throw new Error('Заполните отмеченные поля.');
}

function validateMessage(form) {
  const data = new FormData(form);
  if (effectiveFieldValue(data, 'text') || effectiveFieldValue(data, 'attachment') || data.get('attachmentFile')?.size
    || (form.dataset.originalAttachment && !data.has('attachmentRemove'))) return;
  changeStep('message');
  throw new Error('Добавьте текст сообщения или вложение.');
}

async function saveCampaign(form, { validating = true } = {}) {
  if (validating) validateCampaign(form);
  const data = new FormData(form);
  const id = data.get('id');
  const schedule = effectiveFieldValue(data, 'schedule');
  const deadline = effectiveFieldValue(data, 'deadline');
  const payload = {
    ...audienceFields(data), name: effectiveFieldValue(data, 'name'),
    key: effectiveFieldValue(data, 'key'), text: effectiveFieldValue(data, 'text'),
    buttonText: effectiveFieldValue(data, 'buttonText'), buttonUrl: effectiveFieldValue(data, 'buttonUrl'),
    attachment: await fileValue(data, 'attachment', form.dataset.originalAttachment),
    attachmentName: data.get('attachmentFile')?.name || (data.has('attachmentRemove') ? '' : form.dataset.originalAttachmentName),
    mode: effectiveFieldValue(data, 'mode'), track: data.has('track'),
    schedule: schedule ? `${schedule}:00+03:00` : '',
    deadline: deadline ? `${deadline}:00+03:00` : '',
  };
  const saved = await api(id ? `/api/campaigns/${id}` : '/api/campaigns', payload);
  form.elements.id.value = saved.id || id;
  return saved;
}

const submitters = {
  async 'vk-test'(form) {
    const channel = form.elements.channel.value;
    const message = form.elements.message.value.trim();
    if (!message) throw new Error('Введите текст сообщения.');
    const existing = pendingVkTests.get(channel);
    const requestId = existing?.message === message ? existing.requestId : crypto.randomUUID();
    const pending = { channel, message, requestId };
    pendingVkTests.set(channel, pending);
    const { messageId } = await api('/api/vk/test-send', pending);
    if (pendingVkTests.get(channel) === pending) pendingVkTests.delete(channel);
    if (form.isConnected) dialog.close();
    notify(`ВКонтакте принял тестовое сообщение. ID ${messageId}.`);
  },
  import: async form => {
    const report = form.querySelector('[data-import-report]');
    report.replaceChildren();
    const payload = await importPayload(form);
    const preview = await api('/api/import/preview', payload);
    if (!form.isConnected) return;
    report.innerHTML = importReport(preview);
    const confirm = document.createElement('button');
    confirm.type = 'button';
    confirm.className = 'btn primary';
    confirm.textContent = 'Применить импорт';
    report.append(confirm);
    form.addEventListener('input', () => report.replaceChildren(), { once: true });
    confirm.addEventListener('click', async () => {
      confirm.disabled = true;
      clearError();
      try {
        const result = await api('/api/import/apply', payload);
        report.innerHTML = '<p class="notice">Импорт завершён.</p>' + importReport(result);
        await refresh();
      } catch (error) {
        showError(error);
        confirm.disabled = false;
      }
    });
  },
  async campaign(form) {
    await saveCampaign(form);
    await refresh();
    dialog.close();
    notify('Рассылка сохранена.');
  },
  async group(form) {
    const data = new FormData(form);
    const id = data.get('id');
    const payload = Object.fromEntries(['name', 'title', 'description', 'button', 'visibility'].map(name => [name, effectiveFieldValue(data, name)]));
    Object.assign(payload, { channel: activeChannel().id, published: data.has('published') && payload.visibility !== 'internal',
      banner: await fileValue(data, 'banner', findItem('groups', id)?.banner) });
    const saved = await api(id ? `/api/groups/${id}` : '/api/groups', payload);
    await refresh();
    const updated = findItem('groups', saved.id || id);
    if (updated?.published) showGroup(updated);
    else dialog.close();
    notify(updated?.published ? 'Страница опубликована.' : 'Группа сохранена.');
  },
  async members(form) {
    const data = new FormData(form);
    const id = data.get('id');
    await api(`/api/groups/${id}/members`, { personIds: data.getAll('personIds'), remove: data.get('operation') === 'remove' });
    await refresh();
    showMembers(findItem('groups', id));
    notify('Список участников обновлён.');
  },
  async channel(form) {
    const data = new FormData(form);
    const saved = await api('/api/channels', { name: effectiveFieldValue(data, 'name'), vkId: effectiveFieldValue(data, 'vkId') });
    await refresh(saved.id);
    dialog.close();
    notify('Тестовое сообщество добавлено.');
  },
  async template(form) {
    const data = new FormData(form);
    await api('/api/templates', { channel: activeChannel().id, name: effectiveFieldValue(data, 'name'),
      text: effectiveFieldValue(data, 'text'), buttonText: effectiveFieldValue(data, 'buttonText'),
      buttonUrl: effectiveFieldValue(data, 'buttonUrl'), attachment: await fileValue(data, 'attachment') });
    await refresh();
    showTemplates();
    notify('Шаблон сохранён.');
  },
};

const actions = {
  'vk-test': () => showVkTest(),
  close: () => dialog.close(),
  'new-campaign': () => showCampaign(),
  'open-campaign': id => showCampaign(findItem('campaigns', id)),
  'clone-campaign': id => {
    const item = findItem('campaigns', id);
    showCampaign({ ...item, id: '', key: `${item.key.slice(0, 60)}-${Date.now().toString(36)}`,
      name: `${item.name.slice(0, 111)} (копия)`, status: 'draft', schedule: '', deadline: '' });
  },
  'new-group': () => showGroup(),
  'open-group': id => showGroup(findItem('groups', id)),
  'group-members': id => showMembers(findItem('groups', id)),
  'open-import': () => showImport(),
  'open-person': async id => showPerson(await api(`/api/people/${encodeURIComponent(id)}?channel=${encodeURIComponent(activeChannel().id)}`)),
  'filter-group': async value => {
    const [channel, id] = value.split(':');
    if (channel !== activeChannel().id) await refresh(channel, false);
    if (dialog.open) dialog.close();
    query = '';
    groupFilter = id;
    render();
  },
  'clear-group-filter': () => { groupFilter = ''; render(); },
  'copy-group': async id => {
    const url = new URL(groupUrl(findItem('groups', id)), location.origin);
    await navigator.clipboard.writeText(url.href);
    notify('Ссылка скопирована.');
  },
  'new-channel': () => showChannel(),
  'select-channel': id => refresh(id),
  'change-step': id => changeStep(id),
  'next-step': () => changeStep(dialog.querySelector('[data-step="message"]').hidden ? 'send' : 'audience'),
  'insert-variable': (id, form) => {
    const target = form.elements.text;
    target.setRangeText(id, target.selectionStart, target.selectionEnd, 'end');
    target.focus();
    updatePreview(form);
  },
  'preview-audience': async (_id, form) => {
    const result = await api('/api/audience', audienceFields(new FormData(form)));
    form.querySelector('[data-audience-preview]').innerHTML = renderAudience(result);
  },
  'prepare-launch': async (_id, form) => {
    validateCampaign(form);
    validateMessage(form);
    const result = await api('/api/audience', audienceFields(new FormData(form)));
    const preview = form.querySelector('[data-launch-check]');
    preview.hidden = false;
    preview.innerHTML = `${renderAudience(result)}<p class="help">Отправитель: ${h(activeChannel().name)}. Сообщения появятся в тестовых диалогах.</p>
      ${result.total ? button('launch-campaign', form.elements.schedule.value ? 'Подтвердить расписание' : 'Подтвердить отправку', 'primary') : ''}`;
    preview.scrollIntoView({ block: 'nearest' });
  },
  'test-campaign': async (_id, form) => {
    const personId = form.elements.testPerson.value;
    if (!personId) throw new Error('Выберите получателя тестового сообщения.');
    validateMessage(form);
    const saved = await saveCampaign(form);
    const id = saved.id || form.elements.id.value;
    await api(`/api/campaigns/${id}/test`, { personId });
    form.querySelector('[data-test-inbox]').href = inboxUrl(personId);
    const status = form.querySelector('[data-test-status]');
    status.textContent = 'Тестовое сообщение появилось в диалоге.';
    status.hidden = false;
    await refresh();
  },
  'launch-campaign': async (_id, form) => {
    const saved = await saveCampaign(form);
    const id = saved.id || form.elements.id.value;
    await api(`/api/campaigns/${id}/launch`, {});
    await refresh();
    dialog.close();
    notify(Date.parse(`${form.elements.schedule.value}:00+03:00`) > Date.now() ? 'Рассылка запланирована.' : 'Рассылка передана в очередь.');
  },
  'stop-campaign': async id => {
    await api(`/api/campaigns/${id}/stop`, {});
    await refresh();
    dialog.close();
    notify('Рассылка остановлена.');
  },
  'refresh-report': async id => {
    await refresh();
    showReport(findItem('campaigns', id));
  },
  templates: () => showTemplates(),
  'use-template': id => {
    const template = findItem('templates', id);
    showCampaign({ ...template, id: '', name: '', key: '' });
  },
};

dialog.addEventListener('close', () => dialog.classList.remove('composer'));
document.addEventListener('click', async event => {
  const control = event.target.closest('[data-action]');
  if (!control || !actions[control.dataset.action]) return;
  const action = actions[control.dataset.action];
  clearError();
  control.disabled = true;
  try {
    await action(control.dataset.id, control.closest('form'));
  } catch (error) {
    showError(error);
  } finally {
    control.disabled = false;
  }
});

dialog.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const handler = submitters[form.dataset.form];
  if (!handler) return;
  clearError();
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  try {
    await handler(form);
  } catch (error) {
    showError(error);
  } finally {
    if (submit) submit.disabled = false;
  }
});

document.addEventListener('input', event => {
  const target = event.target;
  if (target.matches('[data-search]')) {
    query = target.value;
    const source = document.createElement('template');
    source.innerHTML = renderers[view]();
    document.querySelector('#listing').replaceChildren(...source.content.querySelector('#listing').children);
  }
  const form = target.closest('[data-form="campaign"]');
  if (form) {
    updatePreview(form);
    const checkPanel = form.querySelector('[data-launch-check]');
    checkPanel.hidden = true;
    checkPanel.replaceChildren();
    form.querySelector('[data-audience-preview]').replaceChildren();
  }
});

document.addEventListener('change', async event => {
  const target = event.target;
  if (target.matches('[data-group-source]')) {
    sourceFilter = target.value;
    render();
  }
  if (target.matches('[data-status-filter]')) {
    statusFilter = target.value;
    render();
  }
  const form = target.closest('[data-form="campaign"]');
  if (!form) return;
  if (target.name === 'template' && target.value) {
    const template = findItem('templates', target.value);
    for (const field of ['text', 'buttonText', 'buttonUrl', 'attachment']) {
      form.elements[field].value = String(template[field] || '').startsWith('data:') ? '' : template[field] || '';
    }
    form.elements.attachmentFile.value = '';
    form.dataset.originalAttachment = template.attachment || '';
    form.dataset.originalAttachmentName = template.attachmentName || '';
    updatePreview(form);
  } else if (target.name === 'recipientFile' && target.files[0]) {
    try {
      const contents = await target.files[0].text();
      const ids = contents.split(/\r?\n/).map(line => line.split(/[;,\t]/, 1)[0].trim().replace(/^"|"$/g, ''))
        .filter(id => /^\d+$/.test(id));
      if (!ids.length) throw new Error('В первой колонке файла нет числовых VK ID.');
      form.elements.vkIds.value = [...new Set(ids)].join(', ');
      notify(`Загружено VK ID: ${new Set(ids).size}.`);
    } catch (error) {
      showError(error);
    }
  } else if (target.name === 'testPerson') {
    form.querySelector('[data-test-inbox]').href = inboxUrl(target.value);
  }
});

channelPicker.addEventListener('change', () => {
  groupFilter = '';
  refresh(channelPicker.value).catch(showError);
});
function applyLocation() {
  view = location.hash.slice(1);
  if (!sections.has(view)) view = 'campaigns';
  query = '';
  statusFilter = '';
  groupFilter = '';
  sourceFilter = '';
  render();
}

window.addEventListener('hashchange', applyLocation);
applyLocation();
refresh().catch(error => {
  workspace.textContent = `Кабинет не загрузился: ${error.message}.`;
});

setInterval(() => {
  if (!dialog.open && view === 'campaigns' && state?.campaigns.some(item => ['scheduled', 'running'].includes(item.status))) {
    refresh(undefined, false).then(() => {
      if (!dialog.open && !workspace.contains(document.activeElement)) render();
    }).catch(() => {});
  }
}, 5000);
