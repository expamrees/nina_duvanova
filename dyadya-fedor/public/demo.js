const main = document.querySelector('#demo');
const nav = document.querySelector('#demo-nav');
const url = new URL(location.href);
const landingSlug = url.pathname.startsWith('/p/') ? url.pathname.slice(3) : '';
const screen = landingSlug ? 'landing' : url.pathname === '/inbox' ? 'inbox' : 'subscriptions';
const time = new Intl.DateTimeFormat('ru-RU', {
  timeZone: 'Europe/Moscow', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
});
let requestId = 0;

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const sameId = (a, b) => String(a) === String(b);
const fullName = person => [person?.name, person?.lastName].filter(Boolean).join(' ');
const storageKey = channelId => 'fedor-demo-person-' + channelId;

function readPerson(channelId) {
  try { return localStorage.getItem(storageKey(channelId)); } catch { return null; }
}

function savePerson(channelId, personId) {
  try { localStorage.setItem(storageKey(channelId), personId); } catch { /* private storage can be disabled */ }
}

function pathFor(path, channelId, personId) {
  const query = new URLSearchParams();
  if (channelId) query.set('channel', channelId);
  if (personId) query.set('person', personId);
  return path + (query.size ? '?' + query.toString() : '');
}

async function api(path, payload) {
  const response = await fetch(path, payload ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  } : { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok || data.error) throw new Error(data.error || 'Запрос не выполнен. Попробуйте ещё раз.');
  return data;
}

function validUrl(value, allowData = false) {
  if (!value) return '';
  if (allowData && /^data:(?:image\/(?:png|jpeg|gif|webp)|application\/(?:pdf|octet-stream));base64,[A-Za-z0-9+/=]+$/i.test(value)) return value;
  if (!/^(?:https?:\/\/|\/(?!\/))/i.test(value)) return '';
  try {
    const link = new URL(value, location.origin);
    if (link.protocol === 'http:' || link.protocol === 'https:') return link.href;
  } catch { /* invalid link */ }
  return '';
}

function linkify(value) {
  const pattern = /(https?:\/\/[^\s<>"']+|\/r\/[a-f0-9-]{36}|\/subscriptions\?[^\s<>"']+)/gi;
  return String(value ?? '').split(pattern).map((part, index) => {
    if (index % 2 === 0) return escape(part);
    const destination = part.replace(/[.,!?;:)\]]+$/, '');
    const href = validUrl(destination);
    return href ? '<a href="' + escape(href) + '" target="_blank" rel="noopener noreferrer">' +
      escape(destination) + '</a>' + escape(part.slice(destination.length)) : escape(part);
  }).join('');
}

function dateLabel(value) {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? '' : time.format(date);
}

function channelLabel(channel) {
  return '<span class="channel-label"><span class="vk-icon" aria-hidden="true">ВК</span>' + escape(channel.name) + '</span>';
}

function account(channel, people, person) {
  const picker = people.length ? `
    <label class="field">Тестовый профиль ВК
      <select id="person-choice">
        ${people.map(candidate => `<option value="${escape(candidate.id)}"${sameId(person?.id, candidate.id) ? ' selected' : ''}>${escape(fullName(candidate))} · ${escape(candidate.vkId)}</option>`).join('')}
      </select>
    </label>
  ` : '<h2>Тестовый профиль ВК</h2><p class="helper">Создайте профиль, чтобы пройти подписку и получить тестовое сообщение.</p>';
  return `<aside class="paper-card account">
    ${picker}
    ${person ? '<p class="account-blurb">Локальная симуляция входа в ВК</p>' : ''}
    <details class="identity-form"${people.length ? '' : ' open'}>
      <summary>Добавить тестовый профиль</summary>
      <form id="identity-form">
        <div class="field-row">
          <label class="field">Имя<input name="name" maxlength="80" required autocomplete="off"></label>
          <label class="field">Фамилия<input name="lastName" maxlength="80" autocomplete="off"></label>
        </div>
        <label class="field">Тестовый VK ID<input name="vkId" inputmode="numeric" pattern="[1-9][0-9]{0,17}" maxlength="18" placeholder="Например, 500123" required autocomplete="off"></label>
        <button class="button secondary" type="submit">Добавить профиль</button>
        <p class="status-line error" role="alert" data-status></p>
      </form>
    </details>
  </aside>`;
}

function updateNav(channel, person) {
  nav.innerHTML = `
    ${screen !== 'inbox' ? `<a class="quiet-link aux-link" href="${escape(pathFor('/inbox', channel.id, person?.id))}">Демо-диалог</a>` : ''}
    ${screen !== 'subscriptions' ? `<a class="quiet-link aux-link" href="${escape(pathFor('/subscriptions', channel.id, person?.id))}">Мои подписки</a>` : ''}
    <a class="quiet-link" href="/">В кабинет <span aria-hidden="true">↗</span></a>`;
}

function renderLanding({ group, channel, people }, person, justSubscribed) {
  document.title = (group.title || group.name) + ' · Дядя Федор';
  const banner = validUrl(group.banner, true);
  main.className = 'main is-landing';
  main.innerHTML = `
    <article class="paper-card">
      <div class="hero${banner ? ' has-banner' : ''}">
        ${banner ? `<img class="hero-banner" src="${escape(banner)}" alt="">` : ''}
        <div class="hero-title">
          ${channelLabel(channel)}
          <h1>${escape(group.title || group.name)}</h1>
        </div>
        ${banner ? '' : '<img class="hero-avatar" src="/assets/avatar.png" alt="" width="156" height="156">'}
      </div>
      ${group.description ? `<div class="hero-details"><p class="description">${escape(group.description)}</p></div>` : ''}
    </article>
    <div class="page-contents">
      <section class="paper-card" aria-labelledby="subscription-heading">
        <h2 id="subscription-heading">${person?.subscribed ? 'Вы подписаны' : 'Подписка ВКонтакте'}</h2>
        ${person?.subscribed ? `
          <p class="${justSubscribed ? 'success' : 'helper'}" role="status">${justSubscribed ? 'Готово! Подписка сохранена.' : 'Эта тема уже есть в ваших подписках.'}</p>
          <div class="actions">
            <a class="button" href="${escape(pathFor('/inbox', channel.id, person.id))}">Перейти в демо-диалог</a>
            <a class="quiet-link" href="${escape(pathFor('/subscriptions', channel.id, person.id))}">Мои подписки</a>
          </div>
        ` : person && person.allowed ? `
          <p class="helper">${person.stopped ? 'Новая подписка включит сообщения только для этой темы.' : 'Профиль разрешил сообщения от сообщества.'}</p>
          <form class="action-form" id="subscribe-form">
            <label class="check-label"><input type="checkbox" name="consent" required> <span>Согласен получать сообщения по этой теме</span></label>
            <button class="button" type="submit">${escape(group.button || 'Подписаться')}</button>
            <p class="status-line error" role="alert" data-status></p>
          </form>
        ` : person ? '<p class="helper">В этом профиле запрещены сообщения от сообщества. Для проверки подписки выберите другой тестовый профиль.</p>' :
          '<p class="helper">Для подписки нужен тестовый профиль из панели рядом.</p>'}
      </section>
      ${account(channel, people, person)}
    </div>`;
  updateNav(channel, person);
  wireProfile(channel);
  main.querySelector('#subscribe-form')?.addEventListener('submit', event => {
    const form = event.currentTarget;
    event.preventDefault();
    const utm = {};
    for (const field of ['source', 'medium', 'campaign', 'content', 'term', 'id']) {
      const value = url.searchParams.get('utm_' + field);
      if (value) utm[field] = value;
    }
    submit(form, async () => {
      await api('/api/subscribe', { slug: group.slug, personId: person.id, consent: true, utm });
      await load({ personId: person.id, justSubscribed: true });
    });
  });
}

function renderSubscriptions({ channel, people, person, subscriptions }) {
  document.title = 'Мои подписки · Дядя Федор';
  main.innerHTML = `
    <div class="screen-header"><div>${channelLabel(channel)}<h1>Мои подписки</h1>
      <p class="helper">${person ? 'Профиль ' + escape(fullName(person)) : 'Выберите тестовый профиль'}</p>
    </div></div>
    <div class="page-contents">
      <section class="paper-card" aria-labelledby="topics-heading">
        <h2 id="topics-heading">Темы рассылок</h2>
        ${person?.stopped ? '<p class="success" role="status">Все рассылки сообщества отключены.</p>' : ''}
        ${subscriptions.length ? `<ul class="subscription-list">
          ${subscriptions.map(group => `<li>
            <div><strong class="group-title">${escape(group.title || group.name)}</strong>${group.at ? `<p class="helper">Подписка от ${escape(dateLabel(group.at))} (МСК)</p>` : ''}</div>
            <button class="button secondary" type="button" data-unsubscribe="${escape(group.id)}">Отписаться</button>
          </li>`).join('')}
        </ul>` : '<p class="helper">Активных подписок пока нет.</p>'}
        ${person && !person.stopped ? `
          <div class="subscriptions-footer">
            <button class="button danger" type="button" id="show-stop">Отписаться от всех</button>
            <form class="confirm-box" id="stop-form" hidden>
              <p class="helper">Отключить все рассылки этого сообщества?</p>
              <div class="actions"><button class="button danger" type="submit">Отключить</button>
              <button class="button secondary" type="button" id="cancel-stop">Отмена</button></div>
            </form>
          </div>` : ''}
        <p class="status-line error" role="alert" data-status id="subscriptions-error"></p>
        ${person ? `<div class="actions"><a class="quiet-link" href="${escape(pathFor('/inbox', channel.id, person.id))}">Открыть демо-диалог ↗</a></div>` : ''}
      </section>
      ${account(channel, people, person)}
    </div>`;
  updateNav(channel, person);
  wireProfile(channel);
  if (!person) return;
  const stopForm = main.querySelector('#stop-form');
  main.querySelector('#show-stop')?.addEventListener('click', () => {
    stopForm.hidden = false;
    stopForm.querySelector('[type="submit"]').focus();
  });
  main.querySelector('#cancel-stop')?.addEventListener('click', () => {
    stopForm.hidden = true;
    main.querySelector('#show-stop').focus();
  });
  async function unsubscribe(button, groupId) {
    const status = main.querySelector('#subscriptions-error');
    await action(button, status, async () => {
      await api('/api/unsubscribe', { channel: channel.id, personId: person.id, groupId });
      await load({ personId: person.id });
    });
  }
  stopForm?.addEventListener('submit', event => {
    event.preventDefault();
    unsubscribe(stopForm.querySelector('[type="submit"]'), '');
  });
  for (const button of main.querySelectorAll('[data-unsubscribe]')) {
    button.addEventListener('click', () => unsubscribe(button, button.dataset.unsubscribe));
  }
}

function renderMessage(message) {
  const button = validUrl(message.buttonUrl);
  const attachment = validUrl(message.attachment, true);
  const isImage = /^data:image\//i.test(attachment) || /\.(png|jpe?g|gif|webp|avif)(?:[?#]|$)/i.test(attachment);
  return `<article class="message-entry">
    <div class="bubble">
      ${message.text ? `<p class="description">${linkify(message.text)}</p>` : ''}
      ${attachment ? (isImage ? `<img src="${escape(attachment)}" alt="${escape(message.attachmentName || 'Вложение')}">` :
        `<a class="message-attachment" href="${escape(attachment)}"${attachment.startsWith('data:') ? ` download="${escape(message.attachmentName || 'attachment')}"` : ' target="_blank" rel="noopener noreferrer"'}>${escape(message.attachmentName || 'Открыть вложение')}</a>`) : ''}
      ${button && message.buttonText ? `<a class="button" href="${escape(button)}" target="_blank" rel="noopener noreferrer">${escape(message.buttonText)} ↗</a>` : ''}
    </div>
    <div class="message-meta">${[message.test ? 'Тест' : '', message.campaignName || '', dateLabel(message.at)].filter(Boolean).map(escape).join(' · ')}</div>
  </article>`;
}

function renderInbox({ channel, people, person, messages }) {
  document.title = 'Демо-диалог · Дядя Федор';
  const timeline = [...messages].sort((a, b) => new Date(a.at) - new Date(b.at));
  main.innerHTML = `
    <div class="screen-header"><div>${channelLabel(channel)}<h1>Демо-диалог</h1>
      <p class="helper">${person ? 'Входящие для ' + escape(fullName(person)) : 'Выберите тестовый профиль'}</p>
    </div><button class="button secondary refresh" type="button" id="refresh">Обновить</button></div>
    <div class="page-contents">
      <section class="paper-card dialog" aria-label="Входящие сообщения">
        <header class="dialog-head"><img src="/assets/avatar.png" alt="" width="38" height="38"><div><strong>${escape(channel.name)}</strong><small>Тестовый диалог ВКонтакте</small></div></header>
        <div class="dialog-body${timeline.length ? '' : ' is-empty'}" aria-live="polite">
          ${timeline.length ? timeline.map(renderMessage).join('') : '<p class="helper">Пока пусто. Отправьте тест из редактора рассылки на выбранный профиль и обновите диалог.</p><a class="button secondary" href="/">Перейти к рассылкам</a>'}
        </div>
        ${person ? `<div class="dialog-footer"><a class="quiet-link" href="${escape(pathFor('/subscriptions', channel.id, person.id))}">Мои подписки</a></div>` : ''}
      </section>
      ${account(channel, people, person)}
    </div>`;
  updateNav(channel, person);
  wireProfile(channel);
  main.querySelector('#refresh').addEventListener('click', () => load({ personId: person?.id }));
  const body = main.querySelector('.dialog-body');
  body.scrollTop = body.scrollHeight;
}

async function action(button, status, operation) {
  button.disabled = true;
  if (status) status.textContent = '';
  try { await operation(); }
  catch (error) { if (status) status.textContent = error.message; }
  finally { button.disabled = false; }
}

function submit(form, operation) {
  return action(form.querySelector('[type="submit"]'), form.querySelector('[data-status]'), operation);
}

function wireProfile(channel) {
  main.querySelector('#person-choice')?.addEventListener('change', event => {
    load({ personId: event.currentTarget.value });
  });
  main.querySelector('#identity-form').addEventListener('submit', event => {
    const form = event.currentTarget;
    event.preventDefault();
    const profile = Object.fromEntries(new FormData(form));
    submit(form, async () => {
      const person = await api('/api/demo/people', { channel: channel.id, ...profile });
      await load({ personId: person.id });
    });
  });
}

function chooseLandingPerson(people, preferred) {
  return people.find(candidate => sameId(candidate.id, preferred)) ||
    people.find(candidate => candidate.allowed && !candidate.subscribed && !candidate.stopped) ||
    people[0] || null;
}

function rememberSelection(channelId, personId) {
  if (personId == null) return;
  savePerson(channelId, personId);
  url.searchParams.set('person', personId);
  history.replaceState({}, '', url);
}

async function load({ personId = url.searchParams.get('person'), justSubscribed = false } = {}) {
  const request = ++requestId;
  main.setAttribute('aria-busy', 'true');
  try {
    if (screen === 'landing') {
      const data = await api('/api/page/' + landingSlug);
      if (request !== requestId) return;
      const person = chooseLandingPerson(data.people, personId || readPerson(data.channel.id));
      rememberSelection(data.channel.id, person?.id);
      renderLanding(data, person, justSubscribed);
    } else {
      const channelId = url.searchParams.get('channel') || '1';
      let data;
      const preferred = personId || readPerson(channelId);
      try { data = await api(pathFor('/api/demo', channelId, preferred)); }
      catch (error) {
        if (!preferred) throw error;
        data = await api(pathFor('/api/demo', channelId));
      }
      if (request !== requestId) return;
      rememberSelection(data.channel.id, data.person?.id);
      (screen === 'inbox' ? renderInbox : renderSubscriptions)(data);
    }
  } catch (error) {
    if (request !== requestId) return;
    main.innerHTML = '<div class="notice" role="alert"><h2>Не удалось открыть страницу</h2><p class="error">' +
      escape(error.message) + '</p><div class="actions"><button type="button" class="button secondary" id="retry">Повторить</button>' +
      '<a href="/" class="quiet-link">В кабинет</a></div></div>';
    main.querySelector('#retry').addEventListener('click', () => load({ personId }));
  } finally {
    if (request === requestId) main.setAttribute('aria-busy', 'false');
  }
}

load();
