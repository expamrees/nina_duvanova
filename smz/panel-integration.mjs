import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync,mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
import {Readable} from 'node:stream';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHmac} from 'node:crypto';
import {patchRequests} from './patch-requests.mjs';

const directory=mkdtempSync(join(tmpdir(),'panel-integration-'));
const requestDir=join(directory,'requests');
mkdirSync(requestDir);
const source=process.argv[2]||new URL('../tech-requests/fixtures/legacy-server.mjs',import.meta.url);
const publicFixtureHash='a9e838a09d8d17f383fe581ebd07e6203f238b43a11acd696ceab664bf32c0af';
writeFileSync(join(requestDir,'server.mjs'),patchRequests(readFileSync(source),process.argv[2]?undefined:publicFixtureHash));
const secret='fixture-secret-for-panel-requests-integration-test';
writeFileSync(join(requestDir,'panel-requests.local.json'),JSON.stringify({secret}));
const env={...process.env,SMZ_DATA_DIR:join(directory,'panel-data'),SMZ_HANDLER_ONLY:'1',SMZ_LOCAL:'1',
  SMZ_ORIGIN:'http://panel.test',PANEL_REQUESTS_SECRET:secret,PANEL_REQUESTS_URL:'http://requests.test',
  SMZ_ADMIN_EMAIL:'account-011@example.test',SMZ_ADMIN_PASSWORD:'panel-fixture-password',
  DATA_DIR:join(directory,'requests-data'),REQUESTS_HANDLER_ONLY:'1'};
const bootstrap=spawnSync(process.execPath,['server.mjs','--bootstrap'],{env,encoding:'utf8'});
assert.equal(bootstrap.status,0,bootstrap.stderr);
Object.assign(process.env,env);
const requests=await import(pathToFileURL(join(requestDir,'server.mjs')));
const {handleRequest}=await import('./server.mjs');
const {db,read,change}=await import('./store.mjs');
const requestsDb=new DatabaseSync(join(env.DATA_DIR,'requests.sqlite'));
change(state=>{
  const user=state.users.find(user=>user.role==='admin');
  Object.assign(user,{requestsRole:'admin',requestsId:1,name:'Отображаемое имя',firstName:'Илья',lastName:'Песочников'});
});
requestsDb.prepare('INSERT INTO tickets(id,author,nonce,urgency,description,status) VALUES(25,1,?,?,?,?)')
  .run(randomUUID(),5,'Существующая заявка','review');

async function invoke(handler,address,options={}) {
  const request=new Request(address,options);
  const bytes=Buffer.from(await request.arrayBuffer());
  const req=Object.assign(Readable.from(bytes.length?[bytes]:[]),{
    url:new URL(address).pathname+new URL(address).search,method:request.method,
    headers:Object.fromEntries(request.headers),socket:{remoteAddress:'127.0.0.1'}
  });
  const chunks=[];
  const headers={};
  let status=200;
  await handler(req,{
    headersSent:false,
    setHeader(name,value){headers[name.toLowerCase()]=value;},
    writeHead(code,values){status=code;for(const [name,value] of Object.entries(values||{}))headers[name.toLowerCase()]=value;},
    write(value){chunks.push(Buffer.from(value));},
    end(value){if(value)chunks.push(Buffer.from(value));},
    destroy(){throw new Error('Response destroyed');}
  });
  return new Response(Buffer.concat(chunks),{status,headers});
}

const originalFetch=globalThis.fetch;
globalThis.fetch=(address,options)=>{
  assert.equal(new URL(address).origin,'http://requests.test');
  if(options.method==='POST'&&new URL(address).pathname==='/requests/new'){
    const identity=JSON.parse(Buffer.from(options.headers['x-panel-identity'],'base64url'));
    assert.equal(identity.name,'Илья Песочников');
  }
  return invoke(requests.requestHandler,address,options);
};
let cookie='';
const call=(path,options={})=>invoke(handleRequest,'http://panel.test'+path,{
  ...options,headers:{Origin:'http://panel.test',Cookie:cookie,...options.headers}
});
try {
  assert.equal((await invoke(requests.requestHandler,'http://requests.test/requests/')).status,401);
  const forgedPayload=Buffer.from(JSON.stringify({email:env.SMZ_ADMIN_EMAIL,role:'admin',exp:Date.now()+10000,method:'GET',path:'/requests/'})).toString('base64url');
  assert.equal((await invoke(requests.requestHandler,'http://requests.test/requests/',{
    headers:{'x-panel-identity':forgedPayload,'x-panel-signature':'a'.repeat(64)}
  })).status,401);
  const wrongPath={email:env.SMZ_ADMIN_EMAIL,name:'Илья',role:'admin',exp:Date.now()+10000,method:'GET',path:'/requests/new'};
  const encoded=Buffer.from(JSON.stringify(wrongPath)).toString('base64url');
  assert.equal((await invoke(requests.requestHandler,'http://requests.test/requests/',{
    headers:{'x-panel-identity':encoded,'x-panel-signature':createHmac('sha256',secret).update(encoded).digest('hex')}
  })).status,401);
  const signIn=await call('/login/',{method:'POST',body:new URLSearchParams({
    action:'login',email:env.SMZ_ADMIN_EMAIL,password:env.SMZ_ADMIN_PASSWORD,returnTo:'/requests/ticket?id=25'
  })});
  assert.equal(signIn.status,303);
  assert.equal(signIn.headers.get('location'),'/requests/ticket?id=25');
  cookie=signIn.headers.get('set-cookie').split(';')[0];
  assert.match(await (await call('/')).text(),/Рабочая панель/);
  const list=await call('/requests/');
  assert.equal(list.status,200);
  const html=await list.text();
  assert.match(html,/href="\/requests\/new"/);
  assert.match(html,/href="\/finance\/"/);
  assert.match(html,/Существующая заявка/);
  assert.equal((await call('/ticket?id=25')).headers.get('location'),'/requests/ticket?id=25');
  assert.equal((await call('/requests/ticket?id=25')).status,200);
  assert.equal((await call('/requests/new/')).status,200);
  const nonce=randomUUID();
  for(let attempt=0;attempt<2;attempt++) {
    const form=new FormData();
    for(const [key,value] of Object.entries({nonce,urgency:'5',description:'Тестовая заявка через панель',email:'client@example.test'})) form.set(key,value);
    const sent=await call('/requests/new',{method:'POST',body:form});
    assert.equal(sent.status,303);
    assert.equal(sent.headers.get('location'),'/requests/ticket?id=26');
  }
  assert.equal(requestsDb.prepare('SELECT count(*) AS count FROM tickets').get().count,2);
  const snapshot=join(directory,'requests-snapshot.sqlite');
  requestsDb.exec("VACUUM INTO '"+snapshot.replaceAll("'","''")+"'");
  const restored=new DatabaseSync(snapshot,{readOnly:true});
  assert.equal(restored.prepare('SELECT count(*) AS count FROM tickets').get().count,2);
  assert.equal(restored.prepare('SELECT description FROM tickets WHERE id=25').get().description,'Существующая заявка');
  restored.close();
  change(state=>{state.users.find(user=>user.role==='admin').requestsRole='';});
  assert.equal((await call('/requests/')).status,400);
  assert.equal(requestsDb.prepare('SELECT status FROM tickets WHERE id=25').get().status,'review');
  console.log('OK: unified sign-in, signed identity, requests pages, preserved tickets, form submission, duplicate prevention, access revocation');
} finally {
  globalThis.fetch=originalFetch;
  requestsDb.close();
  requests.closeDatabase();
  db.close();
  rmSync(directory,{recursive:true,force:true});
}
