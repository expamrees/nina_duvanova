const launch = window.location.search;
const utm = Object.fromEntries([...new URLSearchParams(launch)]
  .filter(([key]) => key.startsWith('utm_')).map(([key, value]) => [key.slice(4), value]));
const title = document.querySelector('#title');
const description = document.querySelector('#description');
const topics = document.querySelector('#topics');
const status = document.querySelector('#status');
const form = document.querySelector('#subscription');
const consent = document.querySelector('#consent');
const submit = document.querySelector('#submit');
let current;
let sequence = 0;
const selectedSlug = () => /^#p\/([a-z0-9-]+)$/i.exec(location.hash)?.[1] || '';

async function request(action, slug) {
  const response = await fetch('/api/vk', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ launch, slug, action, consent: consent.checked, utm }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function render(result) {
  current = result;
  title.textContent = result.title || 'Подписки';
  description.textContent = result.description || '';
  topics.hidden = !result.topics?.length;
  topics.replaceChildren(...(result.topics || []).map(topic => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = '#p/' + encodeURIComponent(topic.slug);
    link.textContent = topic.title;
    item.append(link);
    return item;
  }));
  form.hidden = !result.groupId;
  document.querySelector('#agreement').hidden = Boolean(result.subscribed);
  consent.required = !result.subscribed;
  consent.checked = false;
  submit.textContent = result.subscribed ? 'Отписаться' : 'Подписаться';
  status.textContent = result.subscribed ? 'Вы подписаны.' : result.topics?.length === 0 ? 'Пока нет доступных подписок.' : '';
}

async function refresh() {
  const version = ++sequence;
  form.hidden = true;
  current = null;
  status.textContent = 'Загружаем подписки…';
  try {
    const result = await request('state', selectedSlug());
    if (version === sequence) render(result);
  } catch (error) {
    if (version === sequence) status.textContent = error.message;
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!current?.groupId) return;
  const version = sequence;
  const slug = selectedSlug();
  const wasSubscribed = current.subscribed;
  submit.disabled = true;
  try {
    if (!wasSubscribed) {
      try {
        await window.vkBridge.send('VKWebAppAllowMessagesFromGroup', { group_id: Number(current.groupId) });
      } catch {
        // The VK API also confirms permissions granted in an earlier session.
      }
      if (version !== sequence) return;
    }
    const result = await request(wasSubscribed ? 'unsubscribe' : 'subscribe', slug);
    if (version !== sequence) return;
    render(result);
    if (wasSubscribed) status.textContent = 'Вы отписались.';
  } catch (error) {
    if (version === sequence) status.textContent = error.message;
  } finally {
    submit.disabled = false;
  }
});

async function start() {
  if (!new URLSearchParams(launch).has('sign')) {
    status.textContent = 'Откройте страницу из мини-приложения ВКонтакте.';
    return;
  }
  try {
    await window.vkBridge.send('VKWebAppInit');
    window.addEventListener('hashchange', refresh);
    await refresh();
  } catch {
    status.textContent = 'Не удалось открыть приложение. Запустите его заново во ВКонтакте.';
  }
}

start();
