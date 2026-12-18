import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { fail } from './model.mjs';

const day = 24 * 60 * 60 * 1000;
const sessionLifetime = 365 * day;
const cookie = '__Host-fedor_admin';
const passwordKey = (password, salt) => scryptSync(password, salt, 64);
const loginWindow = 60 * 1000;
const emailLogin = value => String(value ?? '').trim().toLowerCase();
const validEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(value);
const tokenHash = token => createHash('sha256').update(token).digest('hex');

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
  storage.exec(`CREATE TABLE IF NOT EXISTS cabinet_session (
    token_hash TEXT PRIMARY KEY, login TEXT NOT NULL, expires_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS cabinet_session_expiry ON cabinet_session (expires_at);
  CREATE INDEX IF NOT EXISTS cabinet_session_login ON cabinet_session (login);`);
  const load = storage.prepare('SELECT salt, hash FROM admin_password WHERE id = 1');
  const save = storage.prepare('INSERT INTO admin_password VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash');
  const loadUser = storage.prepare('SELECT salt, hash FROM cabinet_user WHERE email = ?');
  const listUsers = storage.prepare('SELECT email, created_at AS createdAt FROM cabinet_user ORDER BY email');
  const addUser = storage.prepare('INSERT OR IGNORE INTO cabinet_user (email, salt, hash, created_at) VALUES (?, ?, ?, ?)');
  const updateUser = storage.prepare('UPDATE cabinet_user SET salt = ?, hash = ? WHERE email = ?');
  const loadSession = storage.prepare('SELECT login, expires_at AS expiresAt FROM cabinet_session WHERE token_hash = ? AND expires_at > ?');
  const addSession = storage.prepare('INSERT INTO cabinet_session (token_hash, login, expires_at) VALUES (?, ?, ?)');
  const extendSession = storage.prepare('UPDATE cabinet_session SET expires_at = ? WHERE token_hash = ?');
  const expiredSessions = storage.prepare('DELETE FROM cabinet_session WHERE expires_at <= ?');
  const deleteSession = storage.prepare('DELETE FROM cabinet_session WHERE token_hash = ?');
  const deleteLoginSessions = storage.prepare('DELETE FROM cabinet_session WHERE login = ?');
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

  function session(request, response) {
    const token = request.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookie + '='))?.slice(cookie.length + 1);
    if (!token || !/^[\w-]{43}$/.test(token)) return null;
    const now = Date.now();
    const hash = tokenHash(token);
    const entry = loadSession.get(hash, now);
    if (!entry) return null;
    if (response && entry.expiresAt <= now + sessionLifetime - day) {
      extendSession.run(now + sessionLifetime, hash);
      writeCookie(response, token, sessionLifetime / 1000);
    }
    return { hash, login: entry.login };
  }

  function writeCookie(response, token, seconds) {
    response.setHeader('Set-Cookie', `${cookie}=${token}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`);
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
      expiredSessions.run(now);
      const token = randomBytes(32).toString('base64url');
      addSession.run(tokenHash(token), login, now + sessionLifetime);
      writeCookie(response, token, sessionLifetime / 1000);
    },
    change(input, login, response, local) {
      authenticate(login, input.password, local);
      if (input.nextPassword === input.password) fail('Новый пароль должен отличаться от текущего.');
      const password = newPassword(input.nextPassword);
      storage.exec('BEGIN IMMEDIATE');
      try {
        if (login === 'admin') save.run(...password);
        else updateUser.run(...password, login);
        deleteLoginSessions.run(login);
        storage.exec('COMMIT');
      } catch (error) {
        storage.exec('ROLLBACK');
        throw error;
      }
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
      const current = session(request);
      if (current) deleteSession.run(current.hash);
      writeCookie(response, '', 0);
    },
  };
}
