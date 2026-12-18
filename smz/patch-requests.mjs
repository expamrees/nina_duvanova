import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const requestsSourceHash='f9cd09c26fbcd3bdd187d0421917422330e929d74802168c997212a328f0a4da';

export function patchRequests(bytes,expectedSourceHash=requestsSourceHash) {
  if(createHash('sha256').update(bytes).digest('hex')!==expectedSourceHash) {
    throw new Error('Рабочая версия заявок изменилась после проверки');
  }
  let source=bytes.toString('utf8');
  const replace=(before,after)=>{
    if(source.split(before).length!==2) throw new Error('Не найден единственный участок кода заявок для обновления');
    source=source.replace(before,after);
  };
  replace("createHash } from 'node:crypto'","createHash, createHmac, timingSafeEqual } from 'node:crypto'");
  replace("openAsBlob } from 'node:fs'","openAsBlob, readFileSync } from 'node:fs'");
  replace("const dir = resolve(process.env.DATA_DIR || 'data')",
    "const panelSecret=JSON.parse(readFileSync(new URL('./panel-requests.local.json',import.meta.url),'utf8')).secret\nconst basePath='/requests'\nconst dir = resolve(process.env.DATA_DIR || 'data')");
  const authStart=source.indexOf('function auth(req,res) {');
  const authEnd=source.indexOf('\nasync function fields(',authStart);
  if(authStart<0||authEnd<0) throw new Error('Обработчик входа заявок не найден');
  source=source.slice(0,authStart)+`
function auth(req,res) {
  try {
    const encoded=req.headers['x-panel-identity'];
    const signature=req.headers['x-panel-signature'];
    if(typeof encoded!=='string'||typeof signature!=='string'||!/^[a-f0-9]{64}$/.test(signature)) return null;
    if(!timingSafeEqual(createHmac('sha256',panelSecret).update(encoded).digest(),Buffer.from(signature,'hex'))) return null;
    const claim=JSON.parse(Buffer.from(encoded,'base64url').toString());
    if(!Number.isFinite(claim.exp)||claim.exp<Date.now()||claim.exp>Date.now()+60000||
      claim.method!==req.method||claim.path!==req.url||typeof claim.email!=='string'||
      !emailOK(claim.email)||typeof claim.name!=='string'||!['agent','lead','admin','tech'].includes(claim.role)) return null;
    run('INSERT OR IGNORE INTO users(name,email,role) VALUES(?,?,?)',claim.name,claim.email,claim.role);
    run('UPDATE users SET active=1,role=? WHERE email=? AND (active<>1 OR role<>?)',claim.role,claim.email,claim.role);
    const user=get('SELECT * FROM users WHERE email=?',claim.email);
    return user?{...user,role:claim.role,panelServices:claim.services}:null;
  } catch { return null; }
}
`+source.slice(authEnd);
  replace("  const p = url.pathname",`  if(url.pathname===basePath) {
    res.writeHead(308,{Location:basePath+'/'+url.search});
    return res.end();
  }
  if(!url.pathname.startsWith(basePath+'/')) {
    res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});
    return res.end('Страница не найдена');
  }
  const p = url.pathname.slice(basePath.length)`);
  replace('  const user = auth(req,res)',`  const user = auth(req,res);
  if(!user&&p!=='/style.css') {
    res.writeHead(401,{'Content-Type':'text/plain; charset=utf-8'});
    return res.end('Войдите через общую панель');
  }`);
  replace('Location:to','Location:basePath + to');
  replace(source.split('\n').find(line=>line.startsWith('const publicUrl =')),
    "const publicUrl = process.env.PUBLIC_URL ? new URL('/requests',process.env.PUBLIC_URL).href : ''");
  replace('async function dispatch() {',
    "async function dispatch() {\n  if(JSON.parse(readFileSync(new URL('./panel-requests.local.json',import.meta.url),'utf8')).maintenance) return;");
  replace("  res.end('<!doctype html>","  const html='<!doctype html>");
  replace(" + body + '</main></html>')",` + body + '</main></html>';
  const rendered=html.replace(/\\b(href|action)="\\/(?!\\/)/g,'$1="'+basePath+'/');
  const links=(user?.panelServices||[]).map(([label,path])=>'<a href="'+esc(path)+'">'+esc(label)+'</a>').join(' ');
  res.end(rendered.replace('<header>','<div class="panel-layout"><aside class="panel-sidebar" aria-label="Сервисы">'+links+'<a href="/account/">Мой пароль</a></aside><section class="panel-content"><header>').replace('</html>','</section></div></html>'));`);
  replace('return res.end(css)', "return res.end(css+'body{max-width:1440px;background:#fff}.panel-layout{display:grid;grid-template-columns:190px minmax(0,1fr);gap:24px}.panel-sidebar{display:flex;flex-direction:column;gap:6px;border-right:1px solid #e1e5e9;padding:12px}.panel-sidebar a{padding:10px;text-decoration:none;color:#253142}.panel-content{min-width:0}main{border-radius:8px;box-shadow:none}@media(max-width:800px){.panel-layout{grid-template-columns:1fr}.panel-sidebar{flex-direction:row;overflow:auto;border-right:0;border-bottom:1px solid #e1e5e9}.panel-sidebar a{white-space:nowrap}}')");
  replace("setInterval(() => dispatch().catch(console.error), 2500).unref()",
    "if(process.env.REQUESTS_HANDLER_ONLY!=='1') setInterval(() => dispatch().catch(console.error), 2500).unref()");
  replace("const server = http.createServer((req,res) => route(req,res).catch(error => {",
    "export const requestHandler=(req,res) => route(req,res).catch(error => {");
  replace("}))\nserver.requestTimeout", "})\nconst server=http.createServer(requestHandler)\nserver.requestTimeout");
  replace("server.listen(port,host,()=>console.log('Сервис: http://'+host+':'+port))",
    "if(process.env.REQUESTS_HANDLER_ONLY!=='1') server.listen(port,host,()=>console.log('Сервис: http://'+host+':'+port))\nexport const closeDatabase=()=>db.close();");
  return source;
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  const path=process.argv[2];
  writeFileSync(path,patchRequests(readFileSync(path)),'utf8');
}
