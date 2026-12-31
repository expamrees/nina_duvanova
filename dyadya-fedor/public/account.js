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

async function showUsers() {
  const section = document.querySelector('#accounts');
  const list = document.querySelector('#user-list');
  const feedback = document.querySelector('#user-status');
  const addUser = document.querySelector('#add-user');
  function append(user) {
    const item = document.createElement('li');
    item.textContent = user.email;
    list.append(item);
    list.hidden = false;
  }
  section.hidden = false;
  try {
    const users = await api('users');
    users.forEach(append);
  } catch (error) {
    feedback.textContent = error.message;
  }
  addUser.addEventListener('submit', async event => {
    event.preventDefault();
    const button = addUser.querySelector('button');
    button.disabled = true;
    feedback.textContent = '';
    try {
      const user = await api('users', Object.fromEntries(new FormData(addUser)));
      append(user);
      addUser.reset();
      feedback.textContent = 'Пользователь добавлен. Он может войти по email и заданному паролю.';
    } catch (error) {
      feedback.textContent = error.message;
    } finally {
      button.disabled = false;
    }
  });
}

async function start() {
  const state = await api('status');
  const post = new URLSearchParams(location.search).get('post');
  const destination = post && /^[a-f0-9-]{36}$/.test(post) ? '/postdesk/?post=' + post : '/';
  if (state.authenticated && !state.local && location.pathname === '/login') {
    location.replace(destination);
    return;
  }
  const change = state.local || location.pathname === '/account';
  if (!state.local && !state.configured) {
    status.textContent = 'Для первого входа задайте пароль в локальном кабинете.';
    return;
  }
  if (change) {
    form.elements.login.value = state.login;
    form.elements.login.readOnly = true;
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
        location.assign(change ? '/login' : destination);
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
  if (change && state.login === 'admin' && state.configured) await showUsers();
}

start().catch(error => { status.textContent = error.message; });
