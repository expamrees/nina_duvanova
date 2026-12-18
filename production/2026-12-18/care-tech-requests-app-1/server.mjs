import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, randomUUID, createHash, createHmac, timingSafeEqual } from 'node:crypto'
import { mkdirSync, createReadStream, writeFileSync, unlinkSync, openSync, readSync, closeSync, readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { Readable } from 'node:stream'

const dir = resolve(process.env.DATA_DIR || 'data')
let panelSecret=process.env.PANEL_REQUESTS_SECRET
try {panelSecret ||= JSON.parse(readFileSync(new URL('./panel-requests.local.json',import.meta.url),'utf8')).secret} catch {}
const files = join(dir, 'files')
mkdirSync(files, { recursive: true })
const db = new DatabaseSync(join(dir, 'requests.sqlite'))
db.exec(`PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
 role TEXT NOT NULL, password TEXT, invitation TEXT UNIQUE, expires INTEGER, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user INTEGER REFERENCES users(id), expires INTEGER);
CREATE TABLE IF NOT EXISTS tickets(id INTEGER PRIMARY KEY AUTOINCREMENT, author INTEGER REFERENCES users(id),
 nonce TEXT NOT NULL, urgency INTEGER NOT NULL, email TEXT, scenario TEXT, description TEXT, link1 TEXT, link2 TEXT,
 proposal TEXT, author_name TEXT, status TEXT DEFAULT 'queued', external TEXT, error TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(author,nonce));
CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY, ticket INTEGER REFERENCES tickets(id), name TEXT, size INTEGER);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, ticket INTEGER REFERENCES tickets(id),
 message TEXT NOT NULL, created TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS file_delivery(file TEXT PRIMARY KEY REFERENCES files(id),
 state TEXT NOT NULL, remote_path TEXT);
CREATE TABLE IF NOT EXISTS attachment_retention(ticket INTEGER PRIMARY KEY REFERENCES tickets(id),
 checked_at INTEGER NOT NULL, completed_since INTEGER);`)
const ticketColumns = db.prepare('PRAGMA table_info(tickets)').all().map(column => column.name)
if (!ticketColumns.includes('scenario')) {
  db.exec('ALTER TABLE tickets ADD COLUMN scenario TEXT')
}
if (!ticketColumns.includes('author_name')) {
  db.exec('ALTER TABLE tickets ADD COLUMN author_name TEXT')
}
const get = (sql, ...values) => db.prepare(sql).get(...values)
const all = (sql, ...values) => db.prepare(sql).all(...values)
const run = (sql, ...values) => db.prepare(sql).run(...values)
function tx(fn) {
  db.exec('BEGIN IMMEDIATE')
  try { const value = fn(); db.exec('COMMIT'); return value }
  catch (error) { db.exec('ROLLBACK'); throw error }
}
const secret = () => randomBytes(32).toString('hex')
const digest = value => createHash('sha256').update(value).digest('hex')
const event = (id, message) => run('INSERT INTO events(ticket,message) VALUES(?,?)', id, message)
const key = process.env.YOUGILE_API_KEY
const column = process.env.YOUGILE_COLUMN_ID
const assigned = [
  '00000000-0000-4000-8000-000000000003',
  '00000000-0000-4000-8000-000000000007',
  '00000000-0000-4000-8000-000000000005',
  '00000000-0000-4000-8000-000000000008',
  '00000000-0000-4000-8000-000000000002'
]
const api = (process.env.YOUGILE_API_BASE || 'https://ru.yougile.com/api-v2').replace(/\/$/, '')
const basePath = '/requests'
const publicUrl = process.env.PUBLIC_URL || panelSecret
  ? new URL(basePath, process.env.PUBLIC_URL || 'https://tech.gomolodost.ru').href.replace(/\/$/, '') : ''
const taskUrl = process.env.YOUGILE_TASK_URL || 'https://ru.yougile.com/team/task/{id}'
const secure = publicUrl.startsWith('https://') ? '; Secure' : ''
const port = Number(process.env.PORT || 8787)
const host = process.env.HOST || '127.0.0.1'
const roles = { agent: 'Сотрудник заботы', lead: 'Руководитель заботы', tech: 'Техотдел', admin: 'Администратор' }
const allowedEmails = [
  'account-011@example.test', 'account-017@example.test', 'account-007@example.test',
  'account-019@example.test', 'account-004@example.test', 'account-018@example.test',
  'account-015@example.test', 'account-005@example.test', 'account-009@example.test'
]
const historyReaders = new Set(['account-017@example.test', 'account-015@example.test'])
const fullName = value => {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g,' ') : ''
  return name.length <= 200 && !name.includes('@') && name.includes(' ') ? name : ''
}
const authorName = ticket => fullName(ticket.author_name) || fullName(ticket.name)
const scenarios = ['Активировать клуб (из MAX)', 'Активировать клуб (из ВК)', 'Смена почты']
const statuses = { queued: 'В очереди', sending: 'Передаётся', sent: 'Передана', review: 'Требуется проверка', failed: 'Ошибка передачи' }
const labels = { email: 'Почта', scenario: 'Сценарий', description: 'Описание задачи', link1: 'Ссылка №1', link2: 'Ссылка №2', proposal: 'Как должно быть реализовано решение (ваше предложение – необязательно)' }
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[char])
const number = id => 'TECH-' + id
const summary = t => t.scenario || Array.from((t.description || '').replace(/\s+/g, ' ').trim()).slice(0, 110).join('')
const title = t => '[' + number(t.id) + '] [' + t.urgency + '/10] ' + summary(t)
const cardTitle = t => ['Срочность ' + t.urgency, t.email, summary(t)].filter(Boolean).join(' | ')
for (const [index,email] of allowedEmails.entries()) {
  run('INSERT OR IGNORE INTO users(name,email,role) VALUES(?,?,?)', email,email,index === 0 ? 'admin' : 'agent')
}
run("UPDATE users SET role='admin',active=1 WHERE email=? AND role<>'admin'",allowedEmails[0])
for (const { id } of all("SELECT id FROM tickets WHERE status='sending'")) {
  tx(() => {
    run("UPDATE tickets SET status='review',error='Сервис перезапущен во время отправки' WHERE id=?", id)
    event(id, 'Нужно проверить наличие карточки после перезапуска')
  })
}
async function apiRequest(path, options = {}) {
  const multipart = options.body instanceof FormData
  return fetch(api + path, { ...options, redirect:'error', signal:AbortSignal.timeout(multipart ? 120000 : 12000),
    headers:{ Authorization:'Bearer ' + key, ...(multipart ? {} : {'Content-Type':'application/json'}) } })
}
function mark(id, status, message, external = null) {
  tx(() => {
    run('UPDATE tickets SET status=?, error=?, external=? WHERE id=?', status, status === 'sent' ? null : message, external, id)
    event(id, message)
  })
}
let working = false
let retryAfter = 0
if (get('PRAGMA user_version').user_version < 3) {
  tx(() => {
    // Replace legacy chat attachments with links on their existing cards.
    db.exec(`INSERT INTO file_delivery(file,state)
      SELECT id,'pending' FROM files WHERE true
      ON CONFLICT(file) DO UPDATE SET state='pending' WHERE state<>'expired';
      PRAGMA user_version=3;`)
  })
}
function fileState(file, state, message) {
  tx(() => {
    run('UPDATE file_delivery SET state=? WHERE file=?', state, file.id)
    if (message) event(file.ticket, message + ': ' + file.name)
  })
}
async function deliverFile(file) {
  try {
    if (!publicUrl) throw Error('Не настроен публичный адрес сервиса заявок')
    const taskPath = '/tasks/' + encodeURIComponent(file.external)
    const task = await apiRequest(taskPath)
    if (task.status === 429) { retryAfter = Date.now() + 60000; return }
    if (!task.ok) throw Error('Чтение карточки YouGile: HTTP ' + task.status)
    const { description } = await task.json()
    if (typeof description !== 'string') throw Error('YouGile не вернул описание карточки')
    const url = panelSecret ? previewUrl(file.id) : attachmentUrl(file.id)
    if (!description.includes(url)) {
      const response = await apiRequest(taskPath, {
        method:'PUT', body:JSON.stringify({
          description:description.replace(attachmentLink(file), '') + attachmentPreview(file)
        })
      })
      if (response.status === 429) { retryAfter = Date.now() + 60000; return }
      if (!response.ok) throw Error('Обновление описания YouGile: HTTP ' + response.status)
    }
    fileState(file,'described','Скрин добавлен в описание YouGile')
  } catch (error) {
    const message = error instanceof TypeError || error.name === 'TimeoutError'
      ? 'Не удалось связаться с YouGile при передаче скрина'
      : error.message
    fileState(file,'failed',message)
  }
}
const attachmentUrl = id => publicUrl + '/file?id=' + encodeURIComponent(id)
const attachmentLink = file => '<p><a href="' + esc(attachmentUrl(file.id)) + '">Открыть скрин: ' + esc(file.name) + '</a></p>'
const previewSignature = id => createHmac('sha256', panelSecret).update('requests-image-v1:' + id).digest('hex')
const previewUrl = id => publicUrl + '/preview/' + id + '/' + previewSignature(id)
const attachmentPreview = file => panelSecret
  ? '<p><img src="' + esc(previewUrl(file.id)) + '" alt="' + esc(file.name) + '"></p>'
  : attachmentLink(file)
const retentionMs = 7 * 86400000
async function checkRetention() {
  const now = Date.now()
  const t = get(`SELECT tickets.id, tickets.external, completed_since FROM tickets
    LEFT JOIN attachment_retention ON attachment_retention.ticket=tickets.id
    WHERE tickets.status='sent' AND tickets.external IS NOT NULL AND COALESCE(checked_at,0)<=?
    AND EXISTS (SELECT 1 FROM files JOIN file_delivery ON file_delivery.file=files.id
      WHERE files.ticket=tickets.id AND file_delivery.state<>'expired')
    ORDER BY COALESCE(checked_at,0), tickets.id LIMIT 1`, now - 30 * 60000)
  if (!t) return false
  run(`INSERT INTO attachment_retention(ticket,checked_at) VALUES(?,?)
    ON CONFLICT(ticket) DO UPDATE SET checked_at=excluded.checked_at`,t.id,now)
  const response = await apiRequest('/tasks/' + encodeURIComponent(t.external))
  if (response.status === 429) retryAfter = Date.now() + 60000
  if (!response.ok) return true
  const { completed, completedTimestamp, deleted } = await response.json()
  if (typeof completed !== 'boolean' || deleted) return true
  const recorded = Number.isSafeInteger(completedTimestamp) && completedTimestamp>=946684800000 && completedTimestamp<=now
    ? completedTimestamp : null
  const since = completed ? (recorded ?? t.completed_since ?? now) : null
  run('UPDATE attachment_retention SET completed_since=? WHERE ticket=?',since,t.id)
  if (since !== null && now - since >= retentionMs) {
    for (const file of all(`SELECT files.* FROM files JOIN file_delivery ON file_delivery.file=files.id
      WHERE files.ticket=? AND file_delivery.state<>'expired'`,t.id)) {
      try { unlinkSync(join(files,file.id)) }
      catch (error) { if (error.code !== 'ENOENT') { console.error('Attachment cleanup:',error.code); continue } }
      fileState(file,'expired','Скрин удалён через 7 дней после закрытия')
    }
  }
  return true
}
async function dispatch() {
  if (working || !key || !column || Date.now() < retryAfter) return
  const t = get("SELECT tickets.*,users.name,users.email AS author_email FROM tickets JOIN users ON users.id=author WHERE status='queued' ORDER BY tickets.id LIMIT 1")
  const file = get(`SELECT files.*, tickets.external, file_delivery.remote_path FROM file_delivery
    JOIN files ON files.id=file_delivery.file JOIN tickets ON tickets.id=files.ticket
    WHERE file_delivery.state='pending' AND tickets.status='sent' ORDER BY files.rowid LIMIT 1`)
  working = true
  if (!t && !file) {
    try { await checkRetention() } finally { working = false }
    return
  }
  if (!t && file) {
    try { await deliverFile(file) } finally { working = false }
    return
  }
  try {
    tx(() => {
      run("UPDATE tickets SET status='sending' WHERE id=?", t.id)
      event(t.id, 'Начата отправка в YouGile')
    })
    const description = [
      '<p>Номер заявки: ' + number(t.id) + '</p>',
      '<p>Срочность: ' + t.urgency + '/10</p>',
      '<p>Автор заявки — ' + esc(authorName(t) || 'не указан в старой заявке') + '</p>',
      ...Object.keys(labels).filter(field => t[field]).map(field => {
        const value = esc(t[field]).replace(/\r?\n/g, '<br>')
        const content = ['link1','link2'].includes(field) ? '<a href="' + esc(t[field]) + '">' + value + '</a>' : value
        return '<p><b>' + esc(labels[field]) + '</b><br>' + content + '</p>'
      }),
      publicUrl ? '<p><a href="' + esc(publicUrl + '/ticket?id=' + t.id) + '">Заявка</a></p>' : '',
      ...(publicUrl ? all('SELECT id,name FROM files WHERE ticket=? ORDER BY rowid',t.id).map(attachmentPreview) : [])
    ].join('')
    const response = await apiRequest('/tasks', { method:'POST',
      body:JSON.stringify({ title:cardTitle(t), columnId:column, description, assigned }) })
    if (response.status === 429) {
      const header = response.headers.get('retry-after')
      const delay = header && /^\d+$/.test(header) ? Number(header)*1000 : Date.parse(header) - Date.now()
      retryAfter = Date.now() + Math.max(60000, Number.isFinite(delay) ? delay : 0)
      mark(t.id, 'queued', 'Лимит YouGile. Отправка отложена')
    } else if ([400,401,403,404,422].includes(response.status)) {
      mark(t.id, 'failed', 'YouGile отклонил запрос (HTTP ' + response.status + ')')
    } else if (response.ok) {
      const result = await response.json()
      if (typeof result.id !== 'string' || !result.id) throw Error('Нет ID')
      mark(t.id, 'sent', 'Карточка создана в YouGile', result.id)
    } else {
      mark(t.id, 'review', 'Результат отправки неизвестен (HTTP ' + response.status + ')')
    }
  } catch {
    mark(t.id, 'review', 'Ответ YouGile не получен или не содержит ID. Проверьте доску')
  } finally { working = false }
}
setInterval(() => dispatch().catch(console.error), 4000).unref()

function page(res, heading, body, user, status = 200) {
  const header = '<header><a class="brand" href="/"><span class="brand-mark" aria-hidden="true">↗</span>Техподдержка</a>' +
    (!user && heading !== 'Вход' ? '<a href="/login">Вход для сотрудников</a>' : '') + '</header>'
  const nav = user ? '<nav aria-label="Навигация"><a href="/">Заявки</a>' +
    (['agent','lead','admin'].includes(user.role) ? '<a href="/new">Новая заявка</a>' : '') +
    (user.role === 'admin' ? '<a href="/users">Сотрудники</a>' : '') +
    '<span>'+esc(user.name) + '</span><form method="post" action="/logout" class="inline"><button>Выйти</button></form></nav>' : ''
  const compact = ['Новая заявка','Вход'].includes(heading) ? ' class="compact"' : ''
  res.writeHead(status, { 'Content-Type':'text/html; charset=utf-8' })
  const html = '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
    esc(heading) + '</title><link rel="stylesheet" href="/style.css">' + header + nav + '<main'+compact+'><h1>' + esc(heading) + '</h1>' + body + '</main></html>'
  res.end(html.replace(/\b(href|action)="\/(?!\/)/g, '$1="' + basePath + '/'))
}
const redirect = (res, to) => { res.writeHead(303, { Location:basePath + to }); res.end() }
const field = (name, caption, type = 'text', extra = '') =>
  '<label>' + esc(caption) + '<input name="' + name + '" type="' + type + '" ' + extra + '></label>'
const post = (action, body, button) => '<form method="post" action="' + action + '">' + body + '<button>' + button + '</button></form>'
const fail = (status, message) => Object.assign(Error(message), { status })
const emailOK = value => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
const sessionAge = 365 * 86400
const sessionCookie = (token, age) => 'session=' + token + '; Path=' + basePath + '/; HttpOnly; SameSite=Strict; Max-Age=' + age + secure
function auth(req,res) {
  if(panelSecret) {
    try {
      const encoded=req.headers['x-panel-identity']
      const signature=req.headers['x-panel-signature']
      if(typeof encoded!=='string'||typeof signature!=='string'||!/^[a-f0-9]{64}$/.test(signature)) return null
      const expected=createHmac('sha256',panelSecret).update(encoded).digest()
      if(!timingSafeEqual(expected,Buffer.from(signature,'hex'))) return null
      const claim=JSON.parse(Buffer.from(encoded,'base64url').toString())
      if(claim.exp<Date.now()||claim.exp>Date.now()+60000||claim.method!==req.method||claim.path!==req.url) return null
      const user=get('SELECT * FROM users WHERE email=? AND active=1',claim.email)
      if(!user||!allowedEmails.includes(user.email)||!['agent','lead','admin','tech'].includes(claim.role)) return null
      return {...user,name:fullName(claim.name),role:claim.role}
    } catch { return null }
  }
  const token = /(?:^|;\s*)session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1]
  const now = Date.now()
  const user = token ? get('SELECT users.*, sessions.token AS session, sessions.expires AS session_expires FROM sessions JOIN users ON users.id=sessions.user WHERE sessions.token=? AND sessions.expires>? AND users.active=1', digest(token), now) : null
  if (!allowedEmails.includes(user?.email)) return null
  if (user.session_expires < now + (sessionAge - 86400) * 1000) {
    run('UPDATE sessions SET expires=? WHERE token=?',now + sessionAge * 1000,user.session)
    res.setHeader('Set-Cookie',sessionCookie(token,sessionAge))
  }
  return user
}
async function fields(req, multipart = false) {
  const max = multipart ? 505 * 1024 * 1024 : 32 * 1024
  const type = req.headers['content-type'] || ''
  if (!type.startsWith(multipart ? 'multipart/form-data;' : 'application/x-www-form-urlencoded')) throw fail(415,'Неподдерживаемый формат запроса')
  if (Number(req.headers['content-length']) > max) throw fail(413,'Превышен размер запроса')
  let count = 0
  async function* limited() {
    for await (const chunk of req.iterator({ destroyOnReturn:false })) {
      count += chunk.length
      if (count > max) throw fail(413,'Превышен размер запроса')
      yield chunk
    }
  }
  try {
    return await new Response(Readable.toWeb(Readable.from(limited())), { headers:{ 'Content-Type':type } }).formData()
  } catch (error) {
    if (count > max) throw fail(413,'Превышен размер запроса')
    throw fail(400,'Не удалось прочитать форму')
  }
}
function text(form, field, max) {
  const value = form.get(field)
  if (value == null) return ''
  if (typeof value !== 'string' || value.trim().length > max) throw fail(400,'Слишком длинное или неверное значение поля')
  return value.trim()
}
const canCreate = user => ['agent','lead','admin'].includes(user.role)
const seesFullHistory = user => ['admin','tech'].includes(user.role) || historyReaders.has(user.email)
const seesCareTeam = (user, t) => user.role === 'lead' && ['agent','lead'].includes(t.author_role)
const canSee = (user, t) => t && (seesFullHistory(user) || user.id === t.author || seesCareTeam(user,t))
const canRetryFile = (user, t) => user.role === 'admin' || (user.role !== 'tech' && (user.id === t.author || seesCareTeam(user,t)))
const ticket = id => get('SELECT tickets.*,users.name,users.role AS author_role,users.email AS author_email FROM tickets JOIN users ON users.id=author WHERE tickets.id=?', id)
const hidden = (name, value) => '<input type="hidden" name="' + name + '" value="' + esc(value) + '">'
function newForm(res, user, values = {}, error = '', status = 200) {
  const value = name => esc(values[name])
  page(res, 'Новая заявка', (error ? '<p role="alert">' + esc(error) + '</p>' : '') +
    '<form method="post" action="/new" enctype="multipart/form-data">' + hidden('nonce', values.nonce || randomUUID()) +
    '<fieldset><legend>Срочность *</legend><div class="scale">' + Array.from({ length:10 }, (_, i) =>
      '<label><input type="radio" name="urgency" required value="' + (i+1) + '"' +
      (String(values.urgency) === String(i+1) ? ' checked' : '') + '><span>' + (i+1) + '</span></label>').join('') + '</div></fieldset>' +
    field('email', labels.email, 'email', 'maxlength="254" value="' + value('email') + '"') +
    '<p class="task-hint" id="task-hint">Выберите сценарий или опишите задачу. Можно заполнить оба поля.</p>' +
    '<fieldset aria-describedby="task-hint"><legend>Сценарий</legend><div class="scale scenarios">' + [...scenarios, ''].map(scenario =>
      '<label><input type="radio" name="scenario" value="' + esc(scenario) + '"' +
      ((values.scenario || '') === scenario ? ' checked' : '') + '><span>' + esc(scenario || 'Без сценария') + '</span></label>').join('') + '</div></fieldset>' +
    '<label>' + esc(labels.description) + '<textarea name="description" aria-describedby="task-hint" maxlength="12000" rows="4">' + value('description') + '</textarea></label>' +
    '<div class="link-fields">' + field('link1', labels.link1, 'url', 'maxlength="2048" value="' + value('link1') + '"') +
    field('link2', labels.link2, 'url', 'maxlength="2048" value="' + value('link2') + '"') + '</div>' +
    '<label>' + esc(labels.proposal) + '<textarea name="proposal" maxlength="8000" rows="3">' + value('proposal') + '</textarea></label>' +
    '<label class="upload">Скрин<input name="screens" type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" aria-describedby="upload-help"></label>' +
    '<small id="upload-help">До 5 файлов PNG, JPEG, WebP или GIF. До 100 МБ на файл.</small><p class="actions"><button class="primary">Передать в техотдел</button></p></form>', user, status)
}
function imageType(bytes) {
  if (bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png'
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'
  if (['GIF87a','GIF89a'].includes(bytes.toString('ascii',0,6))) return 'image/gif'
  if (bytes.toString('ascii',0,4) === 'RIFF' && bytes.toString('ascii',8,12) === 'WEBP') return 'image/webp'
  return null
}
const css = `:root {
  color-scheme: light;
  font: 16px/1.55 Inter, "Segoe UI", system-ui, sans-serif;
  color: #172323;
  background: #f3f6f5;
  --accent: #176054;
  --muted: #526562;
  --line: #d6e0dd;
  --control-height: 44px;
  --control-font: 600 .9375rem/1.25 Inter, "Segoe UI", system-ui, sans-serif;
}
* { box-sizing: border-box; }
body { max-width: 900px; margin: 0 auto; padding: 24px 18px 64px; }
header { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 28px; }
.brand { display: inline-flex; align-items: center; gap: 10px; color: #172323; font-weight: 750; text-decoration: none; }
.brand-mark { display: grid; place-items: center; width: 33px; height: 33px; border-radius: 10px; background: #d9ebe5; color: #124d43; }
header > a:last-child:not(.brand) { font-size: .875rem; }
nav { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 18px; margin: -12px 0 18px; font-size: .875rem; color: var(--muted); }
main { background: #fff; border: 1px solid var(--line); border-radius: 22px; padding: clamp(20px, 5vw, 42px); box-shadow: 0 12px 36px #183e3410; }
main.compact { max-width: 700px; margin-inline: auto; }
h1 { margin: 0 0 24px; font-size: clamp(1.65rem, 4vw, 2.25rem); line-height: 1.15; letter-spacing: -.035em; overflow-wrap: anywhere; }
h2 { margin: 26px 0 8px; font-size: 1.05rem; }
a { color: var(--accent); text-underline-offset: 3px; overflow-wrap: anywhere; }
label { display: block; margin: 0 0 18px; font-weight: 600; }
input:not([type=radio]):not([type=checkbox]), textarea, select {
  display: block; width: 100%; margin-top: 6px; padding: 10px 12px; min-height: var(--control-height);
  border: 1px solid var(--line); border-radius: 10px; background: #fbfdfc; color: inherit; font: inherit; font-weight: 400;
}
textarea { resize: vertical; }
:focus-visible { outline: 3px solid #358679; outline-offset: 2px; }
fieldset { border: 0; margin: 0 0 20px; padding: 0; min-width: 0; }
legend { padding: 0; margin-bottom: 8px; font-weight: 650; }
.scale { display: grid; grid-template-columns: repeat(10, minmax(0, 1fr)); gap: 6px; }
.scale label { display: grid; place-items: center; position: relative; margin: 0; min-width: 0; cursor: pointer; }
.scale input { position: absolute; opacity: 0; inset: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
.scale span { display: grid; place-items: center; width: 100%; min-height: var(--control-height); height: 100%; border: 1px solid var(--line); border-radius: 10px; background: #fbfdfc; font: var(--control-font); font-variant-numeric: tabular-nums; }
.scale label:hover span { border-color: #69968c; }
.scale input:checked + span { background: var(--accent); color: white; border-color: var(--accent); }
.scale input:focus-visible + span { outline: 3px solid #358679; outline-offset: 2px; }
.scale.scenarios { grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: 1fr; }
.scenarios span { min-height: 58px; padding: 8px; text-align: center; overflow-wrap: anywhere; }
.task-hint { color: var(--muted); font-size: .9375rem; margin: 0 0 12px; }
.screenshot { max-width: min(100%, 360px); max-height: 240px; object-fit: contain; }
.link-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
input[type=file] { padding: 4px 8px 4px 4px; }
input[type=file]::file-selector-button { min-height: 34px; margin-right: 10px; padding: 5px 9px; border: 0; border-radius: 6px; color: #124d43; background: #e2efeb; font: var(--control-font); cursor: pointer; }
.upload { margin-bottom: 6px; }
small { display: block; color: var(--muted); }
button { min-height: var(--control-height); padding: 8px 15px; border: 1px solid var(--line); border-radius: 10px; background: #f5f8f7; color: #214641; font: var(--control-font); cursor: pointer; }
button:hover { background: #e7f0ed; }
.primary { background: var(--accent); color: white; border-color: var(--accent); }
.primary:hover { background: #104e43; }
.actions { margin: 22px 0 0; }
.inline { display: inline; }
.table-wrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: .9rem; }
td, th { text-align: left; border-bottom: 1px solid var(--line); padding: 10px 8px; vertical-align: top; }
th { color: var(--muted); }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; margin: 0; }
[role=alert] { color: #862b25; background: #fff0ed; border-radius: 10px; padding: 10px 12px; }
@media (max-width: 510px) {
  body { padding-inline: 12px; }
  header { margin-bottom: 16px; }
  .scale { grid-template-columns: repeat(5, minmax(0, 1fr)); }
  .scale.scenarios { grid-template-columns: 1fr; }
  .scenarios span { min-height: var(--control-height); }
  .link-fields { grid-template-columns: 1fr; gap: 0; }
  .primary { width: 100%; }
}
`
const findImage = id => get('SELECT files.*,file_delivery.state FROM files LEFT JOIN file_delivery ON file_delivery.file=files.id WHERE files.id=?',id)
function serveImage(res,file) {
    if (!file) throw fail(404,'Файл не найден')
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    if (file.state==='expired') throw fail(410,'Срок хранения скриншота истёк')
    let fd
    try { fd = openSync(join(files,file.id),'r') }
    catch (error) { if (error.code==='ENOENT') throw fail(404,'Файл не найден'); throw error }
    let type
    try {
      const signature = Buffer.alloc(12)
      type = imageType(signature.subarray(0,readSync(fd,signature,0,12,0)))
    } catch (error) { closeSync(fd); throw error }
    if (!type) { closeSync(fd); throw fail(415,'Формат скриншота не поддерживается') }
    const stream = createReadStream(join(files,file.id),{fd,start:0})
    stream.on('error', () => res.destroy())
    res.writeHead(200,{ 'Content-Type':type,'Content-Length':file.size,
      'Content-Disposition':"inline; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16)) })
    res.on('close',()=>stream.destroy())
    return stream.pipe(res)
  }

async function route(req, res) {
  const url = new URL(req.url, 'http://local')
  if (url.pathname === basePath) {
    res.writeHead(308, { Location:basePath + '/' + url.search })
    return res.end()
  }
  if (!url.pathname.startsWith(basePath + '/')) {
    res.writeHead(404, { 'Content-Type':'text/plain; charset=utf-8' })
    return res.end('Страница не найдена')
  }
  const p = url.pathname.slice(basePath.length)
  const method = req.method
  if (method === 'GET' && p.startsWith('/preview/')) {
    const match = /^\/preview\/([a-f0-9-]{36})\/([a-f0-9]{64})$/.exec(p)
    if (!panelSecret || !match ||
      !timingSafeEqual(Buffer.from(match[2],'hex'),Buffer.from(previewSignature(match[1]),'hex'))) {
      throw fail(404,'Файл не найден')
    }
    return serveImage(res,findImage(match[1]))
  }
  const user = auth(req,res)
  if(panelSecret&&!user&&p!=='/style.css') {
    res.writeHead(401,{'Content-Type':'text/plain; charset=utf-8'})
    return res.end('Войдите через общую панель')
  }
  res.setHeader('Cache-Control','no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','same-origin')
  res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
  if (method === 'POST' && req.headers['sec-fetch-site'] === 'cross-site') throw fail(403,'Запрос отклонён')
  if (method === 'GET' && p === '/style.css') {
    res.writeHead(200, { 'Content-Type':'text/css; charset=utf-8' }); return res.end(css)
  }
  if (p === '/login' && method === 'GET' && user) return redirect(res,canCreate(user) ? '/new' : '/')
  if (p === '/login' && method === 'GET') return page(res,'Вход',post('/login',
    field('email','Рабочая почта','email','required maxlength="254" autocomplete="email"'), 'Войти'))
  if (p === '/login' && method === 'POST') {
    const form = await fields(req)
    const email = text(form,'email',254).toLowerCase()
    const account = allowedEmails.includes(email) ? get('SELECT * FROM users WHERE email=? AND active=1',email) : null
    if (!account) return page(res,'Вход','<p role="alert">Для этой почты вход недоступен.</p>' + post('/login',
      field('email','Рабочая почта','email','required maxlength="254" autocomplete="email" value="'+esc(email)+'"'), 'Войти'),null,401)
    const token = secret()
    run('DELETE FROM sessions WHERE expires<=?', Date.now())
    run('INSERT INTO sessions VALUES(?,?,?)', digest(token), account.id, Date.now()+sessionAge*1000)
    res.setHeader('Set-Cookie',sessionCookie(token,sessionAge))
    return redirect(res,canCreate(account) ? '/new' : '/')
  }
  if (p === '/activate') return redirect(res,'/login')
  if (!user) return redirect(res,'/login')
  if (p === '/logout' && method === 'POST') {
    run('DELETE FROM sessions WHERE token=?',user.session)
    res.setHeader('Set-Cookie',sessionCookie('',0))
    return redirect(res,'/login')
  }
  if (p === '/' && method === 'GET') {
    const q = (url.searchParams.get('q') || '').toLowerCase().trim().slice(0,200)
    const author = url.searchParams.get('author') || ''
    const tickets = all('SELECT tickets.*,users.name,users.role AS author_role,users.email AS author_email FROM tickets JOIN users ON users.id=author ORDER BY tickets.id DESC')
      .filter(t => canSee(user,t))
    const authors = new Map()
    for (const t of tickets) if (!authors.has(t.author)) authors.set(t.author,authorName(t) || t.author_email)
    const authorFilter = seesFullHistory(user) || user.role === 'lead' ?
      '<label>Автор<select name="author"><option value="">Все</option>' + Array.from(authors, ([id,name]) =>
        '<option value="'+id+'"'+(String(id)===author?' selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label>' : ''
    const list = tickets.filter(t => (!authorFilter || !author || String(t.author)===author) && title(t).toLowerCase().includes(q))
    const search = '<form><label>Поиск по номеру или теме<input name="q" value="' + esc(q) + '"></label>'+authorFilter+'<button>Найти</button></form>'
    const notice = user.role === 'admin' && (!key || !column) ? '<p>YouGile ещё не подключён. Заявки сохраняются в очереди.</p>' : ''
    const rows = list.map(t => '<tr><td><a href="/ticket?id=' + t.id + '">' + esc(title(t)) + '</a></td><td>' + esc(authorName(t) || t.author_email) +
      '</td><td>' + esc(t.created) + ' UTC</td><td>' + statuses[t.status] + '</td></tr>').join('')
    return page(res,user.role === 'agent' && !seesFullHistory(user) ? 'Мои заявки' : 'Заявки',notice+search+
      (rows ? '<div class="table-wrap"><table><thead><tr><th>Заявка</th><th>Автор</th><th>Создана</th><th>Передача</th></tr></thead><tbody>'+rows+'</tbody></table></div>' : '<p>Заявок пока нет.</p>'),user)
  }
  if (p === '/new' && method === 'GET' && canCreate(user)) return newForm(res,user)
  if (p === '/new' && method === 'POST' && canCreate(user)) {
    const receipt = id => redirect(res,'/ticket?id='+id)
    const saved = []
    const values = {}
    try {
      const form = await fields(req,true)
      for (const [name,max] of Object.entries({nonce:36,urgency:2,email:254,scenario:100,description:12000,link1:2048,link2:2048,proposal:8000})) {
        values[name] = text(form,name,max)
      }
      if (!/^[a-f0-9-]{36}$/.test(values.nonce)) throw fail(400,'Обновите форму и повторите отправку')
      const existing = get('SELECT id FROM tickets WHERE author=? AND nonce=?',user.id,values.nonce)
      if (existing) return receipt(existing.id)
      const name = fullName(user.name)
      if (!name) throw fail(400,'В вашей учётной записи нет имени и фамилии. Попросите администратора заполнить профиль и повторите отправку.')
      if (!/^(?:[1-9]|10)$/.test(values.urgency)) throw fail(400,'Укажите срочность')
      if (values.scenario && !scenarios.includes(values.scenario)) throw fail(400,'Выберите сценарий из списка')
      if (!values.scenario && !values.description) throw fail(400,'Выберите сценарий или заполните описание задачи')
      if (values.email && !emailOK(values.email)) throw fail(400,'Проверьте адрес почты')
      for (const field of ['link1','link2']) {
        if (!values[field]) continue
        let link
        try { link = new URL(values[field]) } catch {}
        if (!link || !['https:','http:'].includes(link.protocol)) throw fail(400,'Проверьте поле «'+labels[field]+'»')
      }
      const uploads = form.getAll('screens').filter(file => typeof file !== 'string' && file.name)
      if (uploads.length > 5) throw fail(400,'Можно загрузить до 5 скриншотов')
      for (const file of uploads) {
        if (!file.size || file.size > 100*1024*1024) throw fail(400,'Недопустимый размер файла «'+file.name+'»')
        if (!imageType(Buffer.from(await file.slice(0,12).arrayBuffer()))) throw fail(400,'Недопустимый формат файла «'+file.name+'»')
        const id = randomUUID()
        saved.push({ id,name:file.name.slice(0,250),size:file.size })
        writeFileSync(join(files,id), Buffer.from(await file.arrayBuffer()), { flag:'wx' })
      }
      let duplicate = false
      const id = tx(() => {
        const existing = get('SELECT id FROM tickets WHERE author=? AND nonce=?',user.id,values.nonce)
        if (existing) {
          duplicate = true
          return existing.id
        }
        const id = run('INSERT INTO tickets(author,author_name,nonce,urgency,email,scenario,description,link1,link2,proposal) VALUES(?,?,?,?,?,?,?,?,?,?)',
          user.id,name,values.nonce,Number(values.urgency),values.email,values.scenario,values.description,values.link1,values.link2,values.proposal).lastInsertRowid
        for (const file of saved) {
          run('INSERT INTO files VALUES(?,?,?,?)',file.id,id,file.name,file.size)
          run("INSERT INTO file_delivery(file,state) VALUES(?,'pending')",file.id)
        }
        event(id,'Заявка создана и поставлена в очередь. Автор — ' + name)
        return id
      })
      if (duplicate) {
        for (const file of saved) { try { unlinkSync(join(files,file.id)) } catch {} }
      }
      return receipt(id)
    } catch (error) {
      for (const file of saved) { try { unlinkSync(join(files,file.id)) } catch {} }
      if (error.status) return newForm(res,user,values,error.message + ' При необходимости выберите файлы снова.',error.status)
      throw error
    }
  }
  if (p === '/ticket' && method === 'GET') {
    const t = ticket(url.searchParams.get('id'))
    if (!canSee(user,t)) throw fail(404,'Заявка не найдена')
    const data = Object.keys(labels).filter(f => t[f]).map(f => '<h2>'+esc(labels[f])+'</h2><pre>'+esc(t[f])+'</pre>').join('')
    const fileList = all(`SELECT files.*,file_delivery.state FROM files LEFT JOIN file_delivery ON file_delivery.file=files.id WHERE ticket=?`,t.id)
      .map(f => f.state==='expired' ? '<li>'+esc(f.name)+' · Срок хранения истёк</li>' :
        '<li><a href="/file?id='+f.id+'"><img class="screenshot" loading="lazy" src="/file?id='+f.id+'" alt="'+esc(f.name)+'"><br>'+esc(f.name)+'</a> · '+
        esc(({pending:'Ожидает отправки',described:'Добавлен в YouGile',sent:'Передан в YouGile',failed:'Ошибка передачи',review:'Требуется проверка',posting:'Передаётся'})[f.state]||'Статус неизвестен')+
        (['failed','review'].includes(f.state)&&canRetryFile(user,t)
          ? post('/retry-file',hidden('file',f.id),'Повторить передачу скрина') : '')+'</li>').join('')
    const events = all('SELECT * FROM events WHERE ticket=? ORDER BY id',t.id).map(e => '<li>'+esc(e.created)+' UTC · '+esc(e.message)+'</li>').join('')
    const card = t.external ? '<p>ID задачи YouGile: '+esc(t.external)+' · <a href="'+esc(taskUrl.replace('{id}',encodeURIComponent(t.external)))+'">Открыть в YouGile</a></p>' : ''
    const manage = user.role === 'admin' && ['review','failed'].includes(t.status) ?
      '<p>'+esc(t.error)+'</p>'+post('/retry',hidden('id',t.id)+
        (t.status==='review' ? '<label><input type="checkbox" required name="checked" value="yes"> Проверил доску: карточки с этим номером нет</label>' : ''),
      'Повторить отправку') +
      (t.status==='review' ? post('/attach',hidden('id',t.id)+field('external','ID существующей карточки','text','required maxlength="100"'),'Проверить и привязать') : '') : ''
    return page(res,title(t),'<p>'+statuses[t.status]+' · '+esc(authorName(t) || t.author_email)+' · '+esc(t.created)+' UTC</p>'+card+data+
      (fileList ? '<h2>Скрины</h2><ul>'+fileList+'</ul>' : '')+manage+'<h2>История</h2><ul>'+events+'</ul>',user)
  }
  if (p === '/file' && method === 'GET') {
    const file = findImage(url.searchParams.get('id'))
    if (!file || !canSee(user,ticket(file.ticket))) throw fail(404,'Файл не найден')
    return serveImage(res,file)
  }
  if (['/retry','/attach','/users'].includes(p) && user.role !== 'admin') throw fail(403,'Доступ закрыт')
  if (p === '/retry-file' && method === 'POST') {
    const form = await fields(req)
    const file = get('SELECT files.*,file_delivery.state FROM files JOIN file_delivery ON file_delivery.file=files.id WHERE files.id=?',text(form,'file',36))
    const t = file && ticket(file.ticket)
    if (!t || !canRetryFile(user,t)) throw fail(404,'Файл не найден')
    if (t.status!=='sent'||!['failed','review'].includes(file.state)) throw fail(409,'Повтор вложения сейчас недоступен')
    tx(() => {
      run("UPDATE file_delivery SET state='pending' WHERE file=?",file.id)
      event(t.id,'Повтор вложения запрошен сотрудником '+user.email)
    })
    return redirect(res,'/ticket?id='+t.id)
  }
  if (p === '/retry' && method === 'POST') {
    const form = await fields(req)
    const t = ticket(text(form,'id',20))
    if (!t || !(t.status==='failed' || (t.status==='review' && form.get('checked')==='yes'))) throw fail(409,'Сейчас повторная отправка недоступна')
    mark(t.id,'queued','Повторная отправка поставлена в очередь')
    return redirect(res,'/ticket?id='+t.id)
  }
  if (p === '/attach' && method === 'POST') {
    const form = await fields(req)
    const t = ticket(text(form,'id',20))
    const external = text(form,'external',100)
    if (!t || t.status!=='review' || !key || !external) throw fail(409,'Привязка сейчас недоступна')
    let card
    try {
      const response = await apiRequest('/tasks/'+encodeURIComponent(external))
      if (response.ok) card = await response.json()
    } catch {}
    const matches = String(card?.title).startsWith('['+number(t.id)+']') ||
      new RegExp('Номер заявки:\\s*'+number(t.id)+'(?![0-9])').test(String(card?.description))
    if (!card || !matches || typeof card.id !== 'string' || !card.id) throw fail(400,'Не удалось подтвердить карточку с таким номером')
    if (ticket(t.id).status!=='review') throw fail(409,'Состояние заявки изменилось')
    mark(t.id,'sent','Администратор привязал существующую карточку',card.id)
    return redirect(res,'/ticket?id='+t.id)
  }
  if (p === '/users' && method === 'GET') {
    const options = selected => Object.entries(roles).map(([id,label])=>'<option value="'+id+'"'+
      (id===selected?' selected':'')+'>'+label+'</option>').join('')
    const list = all('SELECT * FROM users ORDER BY id').filter(u => allowedEmails.includes(u.email)).map(u => '<li>'+esc(u.email)+' · '+roles[u.role]+
      (u.active ? ' · Активен' : ' · Заблокирован') +
      (u.active && u.id !== user.id ? post('/users',hidden('id',u.id)+hidden('action','role')+
        '<label>Роль<select name="role">'+options(u.role)+'</select></label>','Сохранить роль')+
        post('/users',hidden('id',u.id)+hidden('action','block'),'Заблокировать') : '')+'</li>').join('')
    return page(res,'Сотрудники','<ul>'+list+'</ul>',user)
  }
  if (p === '/users' && method === 'POST') {
    const form = await fields(req)
    const action = form.get('action')
      const target = get('SELECT * FROM users WHERE id=? AND active=1',text(form,'id',20))
      if (!allowedEmails.includes(target?.email) || target.id===user.id || target.email===allowedEmails[0] || !['block','role'].includes(action)) throw fail(400,'Действие недоступно')
      const id = target.id
      if (action==='role') {
        const role = text(form,'role',10)
        if (!Object.hasOwn(roles,role)) throw fail(400,'Укажите роль')
        run('UPDATE users SET role=? WHERE id=?',role,id)
        return redirect(res,'/users')
      }
      if (action==='block') {
        tx(() => {
          run('UPDATE users SET active=0, invitation=NULL WHERE id=?',id)
          run('DELETE FROM sessions WHERE user=?',id)
        })
        return redirect(res,'/users')
      }
  }
  throw fail(404,'Страница не найдена')
}
const server = http.createServer((req,res) => route(req,res).catch(error => {
  if (!error.status) console.error(error)
  if (res.headersSent) return res.destroy()
  page(res,error.status ? error.message : 'Ошибка сервиса','<p><a href="/">К заявкам</a></p>',null,error.status || 500)
}))
server.requestTimeout = 15 * 60 * 1000
server.listen(port,host,()=>console.log('Сервис: http://'+host+':'+port))



