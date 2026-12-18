import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { fail } from './model.mjs';

const sessionLifetime = 12 * 60 * 60 * 1000;
const cookie = '__Host-fedor_admin';
const passwordKey = (password, salt) => scryptSync(password, salt, 64);
const loginWindow = 60 * 1000;

export function adminAuth(storage) {
  storage.exec('CREATE TABLE IF NOT EXISTS admin_password (id INTEGER PRIMARY KEY CHECK(id = 1), salt TEXT NOT NULL, hash TEXT NOT NULL)');
  const load = storage.prepare('SELECT salt, hash FROM admin_password WHERE id = 1');
  const save = storage.prepare('INSERT INTO admin_password VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET salt = excluded.salt, hash = excluded.hash');
  const sessions = new Map();
  let attempts = 0;
  let windowEnd = 0;

  function verify(password, local) {
    if (typeof password !== 'string' || Buffer.byteLength(password) > 1024) return false;
    const record = load.get();
    if (!record) return local && password === 'admin';
    return timingSafeEqual(passwordKey(password, record.salt), Buffer.from(record.hash, 'hex'));
  }

  function session(request) {
    const token = request.headers.cookie?.split(';').map(part => part.trim())
      .find(part => part.startsWith(cookie + '='))?.slice(cookie.length + 1);
    return token && (sessions.get(token) || 0) > Date.now() ? token : null;
  }

  function writeCookie(response, token, seconds) {
    response.setHeader('Set-Cookie', `${cookie}=${token}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`);
  }

  function authenticate(input, local) {
    if (Date.now() >= windowEnd) {
      attempts = 0;
      windowEnd = Date.now() + loginWindow;
    }
    if (!local && attempts >= 8) fail('Слишком много попыток. Попробуйте через минуту.', 429);
    if (!local) attempts++;
    if (input.login !== 'admin' || !verify(input.password, local)) fail('Проверьте логин и пароль.', 401);
    attempts = 0;
  }

  return {
    session,
    configured: () => Boolean(load.get()),
    login(input, response) {
      if (!load.get()) fail('Сначала задайте пароль в локальном кабинете.', 403);
      authenticate(input, false);
      const now = Date.now();
      for (const [token, expiry] of sessions) if (expiry <= now) sessions.delete(token);
      const token = randomBytes(32).toString('base64url');
      sessions.set(token, now + sessionLifetime);
      writeCookie(response, token, sessionLifetime / 1000);
    },
    change(input, request, response, local) {
      if (!local && !session(request)) fail('Войдите в кабинет.', 401);
      authenticate(input, local);
      const password = input.nextPassword;
      if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password) > 1024
          || password.trim().toLowerCase() === 'admin' || password === input.password) {
        fail('Новый пароль должен отличаться от текущего и содержать не менее 12 символов.');
      }
      const salt = randomBytes(16).toString('hex');
      save.run(salt, passwordKey(password, salt).toString('hex'));
      sessions.clear();
      if (!local) writeCookie(response, '', 0);
    },
    logout(request, response) {
      sessions.delete(session(request));
      writeCookie(response, '', 0);
    },
  };
}
