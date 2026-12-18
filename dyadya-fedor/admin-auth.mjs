import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { fail } from './model.mjs';

const sessionLifetime = 12 * 60 * 60 * 1000;
const cookie = '__Host-fedor_admin';
const passwordKey = (password, salt) => scryptSync(password, salt, 64);
const loginWindow = 60 * 1000;
const emailLogin = value => String(value ?? '').trim().toLowerCase();
const validEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value);

function newPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 1024
      || password.trim().toLowerCase() === 'admin') fail('Пароль должен содержать не менее 12 символов.');
  const salt = randomBytes(16).toString('hex');
  return [salt, passwordKey(password, salt).toString('hex')];
}

export function adminAuth(storage) {
  storage.exec('CREATE TABLE IF NOT EXISTS admin_password (id INTEGER PRIMARY KEY CHECK(id = 1), salt TEXT NOT NULL, hash TEXT NOT NULL)');
  storage.exec(`CREATE TABLE IF NOT EXISTS cabinet_user (
    email TEXT PRIMARY KEY, salt TEXT NOT NULL, hash TEXT NOT NULL, created_at TEXT NOT NULL
  ) STRICT`);
  const load = storage.prepare('SELECT salt, hash FROM admin_password WHERE id = 1');
  const save = storage.prepare('INSERT INTO admin_password VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash');
  const loadUser = storage.prepare('SELECT salt, hash FROM cabinet_user WHERE email = ?');
  const listUsers = storage.prepare('SELECT email, created_at AS createdAt FROM cabinet_user ORDER BY email');
  const addUser = storage.prepare('INSERT OR IGNORE INTO cabinet_user (email, salt, hash, created_at) VALUES (?, ?, ?, ?)');
  const updateUser = storage.prepare('UPDATE cabinet_user SET salt = ?, hash = ? WHERE email = ?');
  const sessions = new Map();
  let attempts = 0;
  let windowEnd = 0;

  function verify(login, password, local) {
    if (typeof password !== 'string' || Buffer.byteLength(password) > 1024) return false;
    const admin = load.get();
    if (!admin) return local && login === 'admin' && password === 'admin';
    const record = login === 'admin' ? admin : loadUser.get(login);
    const { salt, hash } = record || admin;
    return timingSafeEqual(passwordKey(password, salt), Buffer.from(hash, 'hex')) && Boolean(record);
  }

  function session(request) {
    const token = request.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookie + '='))?.slice(cookie.length + 1);
    const entry = sessions.get(token);
    return entry?.expiry > Date.now() ? { token, login: entry.login } : null;
  }

  function writeCookie(response, token, seconds) {
    response.setHeader('Set-Cookie', `${cookie}=${token}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`);
  }

  function authenticate(login, password, local) {
    if (Date.now() >= windowEnd) {
      attempts = 0;
      windowEnd = Date.now() + loginWindow;
    }
    if (!local && attempts >= 8) fail('Слишком много попыток. Попробуйте через минуту.', 429);
    if (!local) attempts++;
    if (!verify(login, password, local)) fail('Проверьте логин и пароль.', 401);
    attempts = 0;
  }

  return {
    session,
    configured: () => Boolean(load.get()),
    login(input, response) {
      if (!load.get()) fail('Сначала задайте пароль в локальном кабинете.', 403);
      const login = emailLogin(input.login);
      authenticate(login, input.password, false);
      const now = Date.now();
      for (const [token, entry] of sessions) if (entry.expiry <= now) sessions.delete(token);
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, { login, expiry: now + sessionLifetime });
      writeCookie(response, token, sessionLifetime / 1000);
    },
    change(input, login, response, local) {
      authenticate(login, input.password, local);
      if (input.nextPassword === input.password) fail('Новый пароль должен отличаться от текущего.');
      const password = newPassword(input.nextPassword);
      if (login === 'admin') save.run(...password);
      else updateUser.run(...password, login);
      for (const [token, entry] of sessions) if (entry.login === login) sessions.delete(token);
      if (!local) writeCookie(response, '', 0);
    },
    users: () => listUsers.all(),
    createUser(input) {
      const email = emailLogin(input.email);
      if (!validEmail(email)) fail('Укажите действительный email пользователя.');
      if (loadUser.get(email)) fail('Пользователь с таким email уже существует.', 409);
      const createdAt = new Date().toISOString();
      if (!addUser.run(email, ...newPassword(input.password), createdAt).changes) fail('Пользователь с таким email уже существует.', 409);
      return { email, createdAt };
    },
    logout(request, response) {
      sessions.delete(session(request)?.token);
      writeCookie(response, '', 0);
    },
  };
}
