const form = document.querySelector('#credentials');
const status = document.querySelector('#status');
const submit = document.querySelector('#submit');
const logout = document.querySelector('#logout');

async function api(path, body) {
  const response = await fetch(`/api/auth/${path}`, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Запрос не выполнен.');
  return data;
}

async function start() {
  const state = await api('status');
  const change = state.local || location.pathname === '/account';
  if (!state.local && !state.configured) {
    status.textContent = 'Для первого входа задайте пароль в локальном кабинете.';
    return;
  }
  if (change) {
    document.querySelector('#title').textContent = state.configured ? 'Смена пароля' : 'Первый вход';
    document.querySelector('#password-label').textContent = 'Текущий пароль';
    document.querySelector('#next-password').hidden = false;
    form.elements.nextPassword.disabled = false;
    form.elements.nextPassword.required = true;
    submit.textContent = 'Сохранить пароль';
    logout.hidden = state.local;
  }
  form.hidden = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    submit.disabled = true;
    status.textContent = '';
    try {
      await api(change ? 'password' : 'login', Object.fromEntries(new FormData(form)));
      form.reset();
      if (state.local) {
        status.textContent = 'Пароль сохранён. Теперь можно войти в кабинет по публичному адресу.';
      } else {
        location.assign(change ? '/login' : '/');
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  logout.addEventListener('click', async () => {
    try {
      await api('logout', {});
      location.assign('/login');
    } catch (error) {
      status.textContent = error.message;
    }
  });
}

start().catch(error => { status.textContent = error.message; });
