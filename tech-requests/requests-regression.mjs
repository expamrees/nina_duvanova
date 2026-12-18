import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdtempSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {createHmac,randomUUID} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import http from 'node:http'
import {once} from 'node:events'
const directory=mkdtempSync(join(tmpdir(),'requests-check-'))
const secret='test-secret-'.repeat(5)
const descriptions=new Map()
let allowFiles=true
let expiredTask
const mock=http.createServer(async(req,res)=>{
  const bytes=[]
  for await(const chunk of req)bytes.push(chunk)
  res.setHeader('Content-Type','application/json')
  if(req.url==='/tasks'&&req.method==='POST'){
    const data=JSON.parse(Buffer.concat(bytes))
    const id=randomUUID()
    descriptions.set(id,data.description)
    res.end(JSON.stringify({id}))
  }else if(req.url.startsWith('/tasks/')){
    const id=req.url.split('/').at(-1)
    if(!allowFiles){res.writeHead(503);res.end('{}');return}
    if(req.method==='PUT')descriptions.set(id,JSON.parse(Buffer.concat(bytes)).description)
    res.end(JSON.stringify({id,description:descriptions.get(id),completed:id===expiredTask,
      completedTimestamp:id===expiredTask?Date.now()-8*86400000:undefined}))
  }else{res.writeHead(404);res.end('{}')}
})
mock.listen(0,'127.0.0.1')
await once(mock,'listening')
const child=spawn(process.execPath,[fileURLToPath(new URL('./server.mjs',import.meta.url))],{env:{
  ...process.env,PORT:'8798',DATA_DIR:directory,PANEL_REQUESTS_SECRET:secret,
  YOUGILE_API_KEY:'mock',YOUGILE_COLUMN_ID:'mock',YOUGILE_API_BASE:'http://127.0.0.1:'+mock.address().port,
  PUBLIC_URL:'https://requests.example.test'
},stdio:['ignore','pipe','pipe']})
const childClosed=once(child,'close')
let output=''
child.stdout.on('data',b=>output+=b)
child.stderr.on('data',b=>output+=b)
const delay=()=>new Promise(r=>setTimeout(r,100))
async function until(fn){for(let i=0;i<300;i++){const value=await fn();if(value)return value;await delay()}throw Error('Timeout '+output)}
function headers(email,path,method,{role='agent',name='Дарья Условнов'}={}){
  const payload=Buffer.from(JSON.stringify({email,name,role,exp:Date.now()+30000,method,path})).toString('base64url')
  return {'x-panel-identity':payload,'x-panel-signature':createHmac('sha256',secret).update(payload).digest('hex')}
}
const request=(email,path,body,identity)=>fetch('http://127.0.0.1:8798'+path,{method:body?'POST':'GET',body,
  redirect:'manual',headers:headers(email,path,body?'POST':'GET',identity)})
const agent='account-007@example.test',other='account-018@example.test'
function form(nonce){
  const f=new FormData()
  f.set('nonce',nonce);f.set('urgency','3');f.set('description','Regression request');f.set('email','client@example.test')
  f.set('author_name','Forged Name')
  f.append('screens',new Blob([Buffer.from('89504e470d0a1a0a00000000','hex')],{type:'image/png'}),'test.png')
  return f
}
try{
  await until(()=>output.includes('Сервис:'))
  const db=new DatabaseSync(join(directory,'requests.sqlite'))
  const nonce=randomUUID()
  const responses=await Promise.all([
    request(agent,'/requests/new',form(nonce)),
    request(agent,'/requests/new',form(nonce)),
    request(other,'/requests/new',form(randomUUID()))
  ])
  responses.forEach(r=>assert.equal(r.status,303))
  assert.equal(responses[0].headers.get('location'),responses[1].headers.get('location'))
  assert.equal(db.prepare('SELECT count(*) AS count FROM tickets').get().count,2)
  assert.equal(db.prepare('SELECT count(*) AS count FROM files').get().count,2)
  await until(()=>db.prepare("SELECT count(*) AS count FROM file_delivery WHERE state='described'").get().count===2)
  const file=db.prepare('SELECT files.*, tickets.author FROM files JOIN tickets ON tickets.id=files.ticket ORDER BY files.ticket LIMIT 1').get()
  const path='/requests/ticket?id='+file.ticket
  const filePath='/requests/file?id='+file.id
  const image=await request(agent,filePath)
  assert.equal(image.headers.get('content-type'),'image/png')
  assert.match(image.headers.get('content-disposition'),/^inline/)
  assert.equal((await image.arrayBuffer()).byteLength,12)
  assert.equal((await request(other,filePath)).status,404)
  assert.match(await (await request(agent,path)).text(),/<img class="screenshot"/)
  const external=db.prepare('SELECT external FROM tickets WHERE id=?').get(file.ticket).external
  assert.match(descriptions.get(external),/Автор заявки — Дарья Условнов/)
  assert.match(descriptions.get(external),/client@example\.test/)
  assert.doesNotMatch(descriptions.get(external),/darya_exampleAccount|Forged Name/)
  const legacy=db.prepare("INSERT INTO tickets(author,nonce,urgency,description,status) VALUES(?,?,3,'Старая заявка','failed')")
    .run(file.author,randomUUID()).lastInsertRowid
  for(const [email,role] of [['account-017@example.test','agent'],['account-015@example.test','agent'],['account-011@example.test','admin'],['account-009@example.test','tech']]){
    const list=await request(email,'/requests/',null,{role})
    assert.match(await list.text(),/Старая заявка/)
    assert.equal((await request(email,'/requests/ticket?id='+legacy,null,{role})).status,200)
    assert.equal((await request(email,filePath,null,{role})).status,200)
  }
  assert.doesNotMatch(await (await request(other,'/requests/')).text(),/Старая заявка/)
  assert.equal((await request(other,'/requests/ticket?id='+legacy)).status,404)
  assert.equal((await request(other,'/requests/new',form(randomUUID()),{name:other})).status,400)
  const preview=descriptions.get(external).match(/<img src="https:\/\/requests\.example\.test(\/requests\/preview\/[^"]+)"/)[1]
  const fetchPreview=path=>fetch('http://127.0.0.1:8798'+path)
  const embedded=await fetchPreview(preview)
  assert.equal(embedded.headers.get('content-type'),'image/png')
  assert.equal((await embedded.arrayBuffer()).byteLength,12)
  const altered=preview.slice(0,-1)+(preview.endsWith('0')?'1':'0')
  assert.equal((await fetchPreview(altered)).status,404)
  descriptions.set(external,'<p>Existing description</p>')
  allowFiles=false
  db.prepare("UPDATE file_delivery SET state='pending' WHERE file=?").run(file.id)
  await until(()=>db.prepare('SELECT state FROM file_delivery WHERE file=?').get(file.id).state==='failed')
  const detail=await (await request(agent,path)).text()
  assert.match(detail,/Ошибка передачи/)
  assert.match(detail,/retry-file/)
  assert.equal((await request(other,'/requests/retry-file',new URLSearchParams({file:file.id}))).status,404)
  assert.equal((await request('account-017@example.test','/requests/retry-file',new URLSearchParams({file:file.id}))).status,404)
  allowFiles=true
  assert.equal((await request(agent,'/requests/retry-file',new URLSearchParams({file:file.id}))).status,303)
  await until(()=>db.prepare('SELECT state FROM file_delivery WHERE file=?').get(file.id).state==='described')
  assert.match(descriptions.get(external),/^<p>Existing description<\/p>/)
  assert.ok(descriptions.get(external).includes(preview))
  assert.doesNotMatch(descriptions.get(external),/Открыть скрин/)
  const original=descriptions.get(external)
  db.prepare("UPDATE file_delivery SET state='pending' WHERE file=?").run(file.id)
  await until(()=>db.prepare('SELECT state FROM file_delivery WHERE file=?').get(file.id).state==='described')
  assert.equal(descriptions.get(external),original)
  expiredTask=external
  db.prepare('DELETE FROM attachment_retention WHERE ticket=?').run(file.ticket)
  await until(()=>db.prepare('SELECT state FROM file_delivery WHERE file=?').get(file.id).state==='expired')
  assert.equal((await request(agent,filePath)).status,410)
  assert.equal((await fetchPreview(preview)).status,410)
  db.close()
  console.log('PASS inline image, access control, description links, idempotent retry, deletion after completion')
}finally{
  child.kill()
  const mockClosed=new Promise((resolve,reject)=>mock.close(error=>error?reject(error):resolve()))
  mock.closeAllConnections()
  await Promise.all([childClosed,mockClosed])
}
