(() => {
  const script = document.currentScript || document.querySelector('script[data-csrf]');
  const form = document.querySelector('form[action="/requests/new"]');
  if (!script || !form) return;
  const key = 'requests-draft:' + script.dataset.email;
  const names = ['nonce', 'urgency', 'email', 'scenario', 'description', 'link1', 'link2', 'proposal'];
  const notice = document.createElement('p');
  notice.setAttribute('role', 'status');
  form.prepend(notice);
  function save() {
    try {
      const data = new FormData(form);
      const values = Object.fromEntries(names.map(name => [name, String(data.get(name) || '')]));
      values.hasFiles = Boolean(form.querySelector('input[type=file]')?.files.length);
      sessionStorage.setItem(key, JSON.stringify(values));
    } catch {
      notice.textContent = 'Браузер не разрешил сохранить черновик. Оставьте вкладку открытой до подтверждения отправки.';
    }
  }
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (draft) {
      for (const name of names) {
        for (const field of form.querySelectorAll('[name="' + name + '"]')) {
          if (field.type === 'radio') field.checked = field.value === draft[name];
          else if (typeof draft[name] === 'string') field.value = draft[name];
        }
      }
      notice.textContent = draft.hasFiles ? 'Черновик восстановлен. Выберите скриншоты повторно.' : 'Черновик восстановлен.';
    }
  } catch {
    notice.textContent = 'Не удалось восстановить черновик.';
  }
  form.addEventListener('input', save);
  form.addEventListener('change', save);
  let sending = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (sending) return;
    save();
    sending = true;
    const button = form.querySelector('button[type=submit], button:not([type])');
    button.disabled = true;
    notice.textContent = 'Передаём заявку…';
    try {
      const response = await fetch(form.action, {
        method: 'POST',
        body: new FormData(form),
        credentials: 'same-origin',
        headers: { 'X-Requests-CSRF': script.dataset.csrf }
      });
      const target = new URL(response.url);
      if (response.ok && target.origin === location.origin && target.pathname === '/requests/ticket' && target.searchParams.has('id')) {
        try { sessionStorage.removeItem(key); } catch {}
        location.assign(target.href);
        return;
      }
      if (response.status === 401 || target.pathname.startsWith('/login')) {
        notice.textContent = 'Вход завершился. Текст сохранён. ';
        const link = document.createElement('a');
        link.href = '/login/?returnTo=%2Frequests%2Fnew';
        link.textContent = 'Войти и вернуться к заявке';
        notice.append(link);
      } else {
        const documentResult = new DOMParser().parseFromString(await response.text(), 'text/html');
        const detail = documentResult.querySelector('[role=alert]')?.textContent;
        const reference = response.headers.get('x-request-id');
        notice.textContent = (detail || 'Не удалось подтвердить отправку. Повторите её в этой форме.') +
          (reference ? ' Номер обращения: ' + reference : '');
      }
    } catch {
      notice.textContent = 'Связь прервалась. Данные сохранены. Повторите отправку в этой форме, чтобы проверить уже созданную заявку.';
    } finally {
      sending = false;
      button.disabled = false;
    }
  });
})();
