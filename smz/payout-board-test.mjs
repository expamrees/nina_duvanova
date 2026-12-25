import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

const contract={date:'2025-01-01',ends:'2025-12-31',next:1};
test('payout board preparation, authorization, batch rollback and receipts',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'payout-board-'));
  const origin='http://127.0.0.1:3193';
  const env={...process.env,SMZ_DATA_DIR:directory,SMZ_ORIGIN:origin,SMZ_LOCAL:'1',SMZ_HANDLER_ONLY:'1',SMZ_EXPERT_PDF_TEST:'1',
    SMZ_ADMIN_EMAIL:'admin@example.test',SMZ_ADMIN_PASSWORD:'local-admin-password'};
  let database;
  try {
    const boot=spawnSync(process.execPath,['server.mjs','--bootstrap'],{cwd:fileURLToPath(new URL('.',import.meta.url)),env,encoding:'utf8'});
    assert.equal(boot.status,0,boot.stderr);
    Object.assign(process.env,env);
    const {handleRequest}=await import('./server.mjs');
    const {db,read,change}=await import('./store.mjs');
    database=db;
    async function request(url,fields,cookie='',requestOrigin=origin) {
      const input=new Request(origin+url,{method:fields?'POST':'GET',body:fields?
        (fields instanceof FormData?fields:new URLSearchParams(fields)):undefined});
      const body=Buffer.from(await input.arrayBuffer());
      const req=Object.assign(Readable.from(body.length?[body]:[]),{url,method:input.method,
        headers:{cookie,origin:requestOrigin,'content-type':input.headers.get('content-type')},socket:{remoteAddress:'127.0.0.1'}});
      let status,headers,html;
      await handleRequest(req,{writeHead(code,values){status=code;headers=values;},end(value){html=value;}});
      return {status,headers,html:String(html??''),bytes:html};
    }
    const login=await request('/',{action:'login',email:env.SMZ_ADMIN_EMAIL,password:env.SMZ_ADMIN_PASSWORD});
    assert.equal(login.status,303);
    const cookie=login.headers['Set-Cookie'].split(';')[0];
    const {makeCase}=await import('./store.mjs');
    change(state=>{
      for(const id of ['worker','other','accounting']) state.users.push({...state.users[0],id,role:'staff',
        accountant:id==='accounting',email:id+'@example.test',contracts:[contract],name:'Пример Тест Тестович'});
      state.cases.push({...makeCase('worker','2024-12'),workPeriod:{start:'2024-12-24',end:'2024-12-30'}});
    });
    async function signIn(id) {
      const result=await request('/',{action:'login',email:id+'@example.test',password:env.SMZ_ADMIN_PASSWORD});
      return result.headers['Set-Cookie'].split(';')[0];
    }
    const staff=await signIn('worker'),other=await signIn('other'),accounting=await signIn('accounting');
    const {trafficCommissionPlan}=await import('./store.mjs');
    const {batchKey,payoutRows}=await import('./payment-plan.mjs');
    const period='2025-03',url='/finance/?period='+period;
    const seed=state=>{
      const t=makeCase('worker',period);
      state.cases.push({...t,status:'payment',reports:[{amount:123000,work:[]}],contractorFirst:true});
      state.files.push({id:'signed1',item:t.id,type:'signed',owner:'worker',name:'test.pdf'});
      state.adWeeklyReports=[{owner:'other',period:'2025-03-03',commission:11000,net:990000}];
      state.adCommissionPayments=[{period,owner:'other',amount:1000}];
      const guest=state.users.find(u=>u.id==='accounting');
      guest.requisites={fullName:'Test Example',bank:'Bank',account:'123',bik:'123',correspondent:'123'};
      state.expertPayouts=[{id:'sample',name:'Test',owner:guest.id,submission:{
        at:'2025-03-05',period,amount:21000,approved:{at:'2025-03-05'},selfService:true,
        expertSignature:{version:'v',file:'signed',at:'2025-03-05'},document:{version:'v',file:'doc',number:1,kind:'expertAct',
          contract:{number:'test',date:'2025-01-01',type:'services',customer:'Test'},requisites:guest.requisites,createdDate:'2025-03-05'},
        lines:[{title:'Test',appearance:'2025-03-05',amount:21000}]}}];
    };
    change(seed);
    const rows=()=>payoutRows(read(),period,trafficCommissionPlan(read(),period));
    const find=kind=>rows().find(r=>r.kind===kind);
    const prepare=kind=>({action:'plan-stage',op:'prepare',period,target:find(kind).key,version:find(kind).version,purpose:'Test'});
    const post=(data,actor=cookie)=>request(url,data,actor);
    const entry=prepare('case');
    assert.equal(find('ad').amount,10000);
    assert.equal((await post(entry,staff)).status,400);
    assert.equal((await post(entry,accounting)).status,400);
    assert.equal((await post(entry)).status,303);
    assert.equal((await post(entry)).status,400);
    assert.equal(find('case').stage,'prepared');
    assert.ok(!find('case').item.paid);
    assert.equal((await post({...prepare('case'),op:'undo'})).status,303);
    assert.equal(find('case').stage,'ready');
    for(const kind of ['case','ad','expert'])assert.equal((await post(prepare(kind))).status,303,kind);
    const params=()=>({action:'plan-stage',op:'bulk',date:'2025-03-10',period,confirmed:'on',
      version:batchKey(rows().filter(r=>r.stage==='prepared'))});
    const old=params();
    assert.equal(rows().filter(r=>r.stage==='prepared').length,3);
    const page=await request(url,null,cookie);
    assert.equal(page.status,200);
    assert.ok(page.html.includes(old.version));
    assert.equal((await post(old)).status,400);
    assert.equal(rows().filter(r=>r.stage==='prepared').length,3);
    change(s=>s.adWeeklyReports[0].commission+=100);
    assert.equal((await post(old)).status,400);
    assert.equal(find('ad').stage,'ready');
    assert.ok(find('ad').warning);
    assert.equal((await post(prepare('ad'))).status,303);
    const full=new FormData();
    for(const [k,v] of Object.entries(params()))full.set(k,v);
    full.set('numberexpert-sample','001');
    full.set('signedexpert-sample','on');
    full.set('proofexpert-sample',new Blob(['%PDF-1.6 test %%EOF']),'signed.pdf');
    assert.equal((await post(full)).status,303);
    assert.equal((await post(full)).status,400);
    assert.equal(find('case').item.status,'receipt');
    assert.equal(find('case').item.paid.amount,123000);
    assert.equal(find('commissionPaid').amount,11100);
    assert.equal(find('expert').entry.submission.paid.number,'001');
    assert.equal(rows().filter(r=>r.stage!=='paid').length,0);
    const settled=JSON.stringify(read().cases.filter(t=>t.paid));
    change(state=>{
      const t=makeCase('worker',period,'Сверка');
      state.cases.push({...t,status:'payment',reports:[{amount:25000,work:[]}]});
    });
    const extra=rows().find(r=>r.stage==='ready');
    assert.equal((await post({...entry,target:extra.key,version:extra.version})).status,303);
    const next=rows().find(r=>r.stage==='prepared');
    assert.equal((await post({case:next.id,action:'restart-submitted-payment',caseVersion:next.item.version,confirmed:'on'},staff)).status,303);
    const reset=rows().find(r=>r.id===next.id);
    assert.ok(reset.warning);
    assert.equal(reset.stage,'waiting');
    assert.equal((await post({...entry,op:'pay',target:next.key,version:next.version,confirmed:'on',date:'2025-03-10'})).status,400);
    assert.equal(JSON.stringify(read().cases.filter(t=>t.paid)),settled);
  } finally {
    if(database)(await import('./store.mjs')).originalsDb().close();
    database?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
