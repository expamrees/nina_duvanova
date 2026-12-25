import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

import {amountsMatch,fitsContract,activePaymentContract,moscowToday,shiftContractDate,continuation,needsContinuation,paymentContractForCase,workWindow,windowIssue,proposedWorkPeriod,parseWorkLinks,transitionDetails} from './payment-documents.mjs';

test('continuation follows the work period and preserves previous submissions',()=>{
  const old={date:'2023-01-01',ends:'2024-01-20',next:9,archivedAt:'archived'};
  const current={date:'2024-02-01',ends:'2024-04-01',next:2};
  const agreement={contractDate:current.date,previousEnds:current.ends,draftId:'draft'};
  const member={contracts:[old,current],contractRenewals:[agreement]};
  assert.equal(continuation(member,'2024-03-15').status,'soon');
  assert.equal(needsContinuation(member,null,'2024-03','2024-03-15'),false);
  assert.equal(continuation(member,'2024-04-02').mode,'replacement');
  assert.equal(needsContinuation(member,null,'2024-04','2024-04-02'),true);
  assert.equal(needsContinuation(member,null,'2024-03','2024-04-02'),false);
  const oldCase={document:{contract:{date:old.date}},status:'receipt'};
  assert.equal(paymentContractForCase(member,oldCase),old);
  assert.equal(needsContinuation(member,oldCase,'2024-01','2024-04-02'),false);
  agreement.submission={fileId:'sent'};
  assert.equal(continuation(member,'2024-04-02').mode,'renewal');
  assert.equal(needsContinuation(member,null,'2024-04','2024-04-02'),false);
});

const contract={date:'2024-01-01',ends:'2035-12-31',next:1};
test('calendar boundary, gap, later start, contract and reverse editing',()=>{
  const past={id:'old',owner:'p',period:'2024-12',document:{start:'2024-12-23',end:'2024-12-29'}};
  const item={id:'new',owner:'p',period:'2025-01',workPeriod:{start:'2025-01-08',end:'2025-01-14'}};
  const state={cases:[past,item,{...item,id:'another',owner:'q',period:'2024-12'}]};
  const limits=workWindow(state,item);
  assert.equal(limits.earliest,'2025-01-03');
  assert.match(windowIssue(limits,'2025-01-02','2025-01-06'),/03\.01\.2025/);
  assert.equal(windowIssue(limits,'2025-01-03','2025-01-06'),'');
  assert.equal(windowIssue(limits,'2025-01-14','2025-01-20'),'');
  assert.ok(windowIssue(workWindow(state,past),'2024-12-30','2025-01-04'));
  for(let i=0;i<30;i++) {
    const range=proposedWorkPeriod(item.period,'2025-01-31',contract,String(i),4,limits);
    assert.ok(range.start>='2025-01-03'&&range.start<='2025-01-05');
  }
  assert.equal(proposedWorkPeriod(item.period,'2025-01-05',contract,'a',4,limits),null);
  assert.equal(proposedWorkPeriod(item.period,'2025-01-31',{...contract,ends:'2025-01-05'},'a',4,limits),null);
  past.document.end='2024-12-05';
  assert.equal(workWindow(state,item).earliest,'2025-01-01');
  assert.equal(workWindow({cases:[]},item).earliest,'2025-01-01');
  assert.equal(workWindow({cases:[{...past,document:null,work:[{start:'2024-12-28',end:'2024-12-31',amount:100}]}]},item).earliest,'2025-01-05');
});

test('contract scope and line totals are checked independently',()=>{
  const service={kind:'service',unit:'сообщение',price:10000,quantity:'3',amount:30000};
  const work={...service,kind:'work'};
  assert.ok(amountsMatch([service,work],60000));
  assert.ok(!amountsMatch([service],20000));
  assert.ok(!amountsMatch([{...service,quantity:'7'}],30000));
  for(const type of ['services','ip']) {
    assert.ok(fitsContract({type},[service]));
    assert.ok(!fitsContract({type},[{...service,components:[work]}]));
  }
  assert.ok(fitsContract({type:'mixed'},[service,work]));
  assert.ok(!fitsContract({type:'author'},[service]));
  assert.ok(fitsContract({type:'author'},[work]));
});

test('optional links reject unsafe values',()=>{
  assert.deepEqual(parseWorkLinks(''),[]);
  assert.deepEqual(parseWorkLinks('https://example.test/a\r\nhttps://example.test/a'),['https://example.test/a']);
  for(const value of ['javascript:alert(1)','https://user:pass@example.test','data:text/plain,x','https://a.test/ a'])
    assert.throws(()=>parseWorkLinks(value));
});

test('contractor and administrator access through payment routes',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'work-window-'));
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
    {
      const archiveDb=(await import('./store.mjs')).db;
      const snapshot=()=>JSON.stringify([read().cases,read().users.map(u=>u.contracts)]);
      const before=snapshot();
      archiveDb.prepare('INSERT INTO contractor_history VALUES(?,?,?,?,?,0)').run('hist','unit','test',null,JSON.stringify({
        name:'ArchiveExample',log:[],rows:[{id:'one',source:10,kind:'contract',original:{date:'2023-01-01',form:'Test'},notes:['<script>unsafe</script>'],status:'review'}]}));
      const binding={action:'archive-bind',target:'worker',archive:'hist',revision:'0',reason:'test',verified:'on'};
      const path='/finance/contractors/';
      assert.ok((await request(path,null,cookie)).html.includes('ArchiveExample'));
      for(const token of [staff,accounting,other]){
        assert.ok(!(await request(path,null,token)).html.includes('ArchiveExample'));
        assert.notEqual((await request(path,binding,token)).status,303);
      }
      const result=await request(path,binding,cookie);
      assert.equal(result.status,303,result.html.slice(-450));
      const page=await request(path+'worker/?archive=1',null,cookie);
      assert.ok(page.html.includes('ArchiveExample')&&page.html.includes('&lt;script&gt;unsafe'),page.html.slice(-400));
      const review={user:'worker',archive:'hist',action:'archive-review',revision:'1',row:'one',decision:'confirmed',reason:'test',ends:'2024-01-01'};
      assert.equal((await request(path,review,cookie)).status,303);
      assert.equal((await request(path,review,cookie)).status,400);
      assert.equal(JSON.parse(archiveDb.prepare('SELECT body FROM contractor_history').get().body).rows[0].status,'confirmed');
      assert.equal(snapshot(),before);
    }
    {
      const archivePath='/finance/documents/';
      const {originalsDb}=await import('./store.mjs');
      const snapshot=JSON.stringify(read().cases);
      const screen=await request(archivePath,null,cookie);
      assert.equal(screen.status,200,screen.html.slice(-300));
      assert.ok(screen.html.includes('Комплектность за месяц'),screen.html.slice(-500));
      const uploadOriginal=()=>{
        const form=new FormData();
        for(const [key,val] of Object.entries({action:'vault-upload',owner:'worker',decision:'review',reason:'test',kind:'contract',contract:'2024-01-01'}))form.set(key,val);
        form.set('file',new Blob(['%PDF-1.6 test %%EOF']),'demo.pdf');
        return form;
      };
      for(const token of [staff,other,accounting]){
        assert.notEqual((await request(archivePath,uploadOriginal(),token)).status,303);
        for(const url of ['/smz/original?id=test','/smz/originals.xlsx','/smz/originals.zip'])
          assert.equal((await request(url,null,token)).status,403);
      }
      const result=await request(archivePath,uploadOriginal(),cookie);
      assert.equal(result.status,303,result.html.slice(-400));
      const file=new URL(result.headers.Location,origin).searchParams.get('file');
      assert.ok(file);
      assert.ok((await request(result.headers.Location,null,cookie)).html.includes('demo.pdf'));
      assert.equal((await request('/smz/original?id='+file,null,cookie)).html,'%PDF-1.6 test %%EOF');
      assert.equal((await request('/smz/original?id='+file,null,staff)).status,403);
      assert.equal((await request(archivePath,uploadOriginal(),cookie)).status,400);
      const fields={action:'vault-review',owner:'worker',entry:file,revision:'0',kind:'contract',contract:'2024-01-01',decision:'verified',reason:'verified'};
      assert.equal((await request(archivePath,fields,cookie)).status,303);
      assert.equal((await request(archivePath,fields,cookie)).status,400);
      for(const path of ['/smz/originals.xlsx','/smz/originals.zip?vault=people']){
        const r=await request(path,null,cookie);assert.equal(r.status,200,r.html.slice(-300));
        assert.equal(r.bytes.subarray(0,2).toString(),'PK');
      }
      assert.equal(JSON.stringify(read().cases),snapshot);
      const sample=Buffer.from('UEsDBBQAAAAIAO51mV3y8EunFQAAABMAAAARAAAAZm9sZGVyL3NhbXBsZS5wZGZTDXBx0zXUM1MoSS0uUVBVdfV3AwBQSwECFAAUAAAACADudZld8vBLpxUAAAATAAAAEQAAAAAAAAAAAAAAgAEAAAAAZm9sZGVyL3NhbXBsZS5wZGZQSwUGAAAAAAEAAQA/AAAARAAAAAAA','base64');
      const batch=async(confirmHash='')=>{
        const data=new FormData();
        data.set('action','vault-batch');data.set('confirmHash',confirmHash);
        data.set('file',new Blob([sample]),'docs.zip');
        return JSON.parse((await request('/smz/?tab=files',data,cookie)).html);
      };
      const checked=await batch();
      assert.equal(checked.preview.length,1);
      assert.equal((await batch('wrong')).added,undefined);
      assert.equal((await batch(checked.hash)).added,1);
      assert.equal((await batch(checked.hash)).added,0);

    }
    const link='https://example.test/private-work';
    const start=await request('/smz/',{action:'start-payment-breakdown',period:'2025-01',total:'5000',workLinks:link},staff);
    assert.equal(start.status,303,start.html.slice(-450));
    const item=read().cases.at(-1),url=start.headers.Location;
    assert.equal(JSON.stringify(item).includes(link),false);
    const screen=await request(url,null,staff);
    assert.ok(screen.html.includes('Начать можно с 04.01.2025'),screen.html.slice(-450));
    assert.ok(screen.html.includes('name="workLinks"'));
    const auto=transitionDetails(item,read().users.find(u=>u.id==='worker'),read()).period;
    assert.ok(auto.start>='2025-01-04'&&auto.start<='2025-01-06');
    for(const [role,allowed] of [[cookie,true],[accounting,false],[other,false]]) {
      const view=await request(url,null,role);
      assert.equal(view.status,200);
      assert.equal(view.html.includes(link),allowed);
    }
    const period={case:item.id,action:'save-transition-period',end:'2025-01-08'};
    for(const day of ['2024-12-31','2025-01-03']) {
      const fail=await request(url,{...period,start:day},staff);
      assert.equal(fail.status,400);
      assert.ok(fail.html.includes('04.01.2025'));
      assert.equal(read().cases.at(-1).paymentTransition.period,undefined);
    }
    assert.equal((await request(url,{...period,start:'2025-01-04'},staff)).status,303);
    const rows={case:item.id,action:'save-transition-rows',lineTitle:'Проверка текста',lineUnit:'текст',
      lineQuantity:'5',lineRate:'1000',lineKind:'service',verified:'on',workLinks:link};
    assert.equal((await request(url,rows,staff)).status,303);
    assert.equal(JSON.stringify(read().cases).includes(link),false);
    const update={case:item.id,action:'save-work-links',workLinks:''};
    assert.equal((await request(url,update,other)).status,400);
    assert.equal((await request(url,update,accounting)).status,400);
    assert.equal((await request(url,{...update,workLinks:'javascript:bad'},staff)).status,400);
    assert.deepEqual(read().payoutWorkLinks[item.id],[link]);
    assert.equal((await request(url,update,staff)).status,303);
    assert.equal(read().payoutWorkLinks[item.id],undefined);

    const archived={date:'2021-01-01',ends:'2025-01-01',archivedAt:'archived',next:14};
    const previous={date:'2023-01-01',ends:'2024-01-01',next:9};
    change(state=>{
      state.users.find(u=>u.id==='other').contracts=[previous];
      state.cases.push({...makeCase('other','2024-02'),workContractDate:previous.date});
    });
    const owner=()=>read().users.find(u=>u.id==='other');
    change(state=>{
      const u=state.users.find(u=>u.id==='other');
      u.contracts.push(archived);
      u.contractRenewals=[{contractDate:previous.date,previousEnds:previous.ends,draftId:'old-draft'}];
    });
    const archivePage=await request('/finance/contract-profile/?contract='+archived.date,null,other);
    assert.ok(archivePage.html.includes('Архивный договор')&&!archivePage.html.includes('contract-renewal-prepare'));
    const unblocked=await request('/finance/payments/?period=2023-12',null,other);
    assert.ok(unblocked.html.includes('payout-steps')||unblocked.html.includes('Детализировать услуги'),unblocked.html.slice(-450));
    const waiting=await request('/finance/payments/?period=2024-02',null,other);
    assert.ok(waiting.html.includes('Ожидается новый договор')&&!waiting.html.includes('contract-renewal-prepare'));
    const base={previousDate:previous.date,previousEnd:previous.ends};
    const choose={...base,action:'contract-choice',mode:'renewal',user:'other'};
    const offer=(action,fields={})=>{
      const data=new FormData();
      for(const [k,v] of Object.entries({action,user:'other',...base,contractType:'author',
        contractDate:'2024-02-01',ends:'2025-02-01',...fields})) data.set(k,v);
      data.set('file',new Blob(['%PDF-1.7 fixture']),'test.pdf');
      return data;
    };
    const post=(fields,as=cookie)=>request('/smz/',fields,as);
    const profile=async()=> (await request('/finance/contract-profile/',null,other)).html;
    assert.equal((await post(choose,other)).status,400);
    assert.equal((await post({...choose,action:'contract-renewal-prepare'},other)).status,400);
    assert.equal((await post({...choose,action:'contract-details',previousDate:'',contractDate:'2024-02-01',ends:'2035-01-01'},other)).status,400);
    assert.equal((await post(choose)).status,303);
    assert.equal(continuation(owner()).mode,'renewal');
    assert.equal((await post(offer('contract-offer'))).status,400);
    assert.equal((await post({...choose,mode:'replacement'})).status,303);
    const adminPage=await request('/finance/contractors/other/',null,cookie);
    assert.ok(adminPage.html.includes('Передать на подпись'));
    assert.doesNotMatch(adminPage.html,/<input [^>]*name="contractDate"[^>]* min=/);
    for(const invalid of [previous.date,'2024-02-31','']) {
      assert.equal((await post(offer('contract-offer',{contractDate:invalid}))).status,400);
    }
    const generate={...base,action:'contract-offer',generate:'1',user:'other',contractDate:'2024-02-29',
      customerName:'ИП Пример Иван Тестович',customerDetails:'ИП office@example.test',
      personalDetails:'Адрес и почта user@example.test',civilStatus:'Гражданка',contractType:'services'};
    assert.equal((await post(generate,other)).status,400);
    assert.equal((await post(generate,accounting)).status,400);
    assert.equal((await post(generate)).status,400);
    change(state=>{
      state.users.find(u=>u.id==='other').requisites={fullName:'Пример Анна Тестовна',
        inn:'123',bank:'Пример',bik:'123',correspondent:'123',account:'123'};
    });
    assert.equal((await post({...generate,ends:'2025-03-01'})).status,400);
    assert.equal((await post(offer('contract-offer',{ends:'2025-02-02'}))).status,400);
    for(const contractType of ['services','mixed','author','ip']){
      assert.equal((await post({...generate,preview:'1',contractType,ends:'2024-08-12'})).status,200);
    }
    const preview=await post({...generate,preview:'1'});
    assert.equal(preview.status,200);
    assert.equal(preview.bytes.subarray(0,5).toString(),'%PDF-');
    assert.equal(continuation(owner()).proposal,undefined);
    assert.equal(read().contractCustomer,undefined);
    for(const contractType of ['services','mixed','author','ip']) {
      const result=await post({...generate,contractType});
      assert.equal(result.status,303,result.html.slice(-440));
      const proposed=continuation(owner()).proposal;
      assert.equal(proposed.ends,'2025-02-28');
      assert.equal(proposed.type,contractType);
      const bytes=db.prepare('SELECT bytes FROM files WHERE id=?').get(proposed.file).bytes;
      assert.equal(Buffer.from(bytes).subarray(0,5).toString(),'%PDF-');
      assert.ok((await profile()).includes(proposed.file));
      assert.equal((await post({...base,user:'other',action:'contract-cancel-offer',offer:proposed.file})).status,303);
    }
    const sameEnd=await post(offer('contract-offer',{contractDate:previous.ends}));
    assert.equal(sameEnd.status,400);
    assert.ok(adminPage.html.includes('data-contract-boundary')&&adminPage.html.includes('02.01.2024'));
    assert.equal((await post({...generate,contractDate:previous.ends,preview:'1'})).status,400);
    assert.equal(continuation(owner()).proposal,undefined);
    assert.equal((await post(offer('contract-offer'),other)).status,400);
    const sent=await post(offer('contract-offer'));
    assert.equal(sent.status,303,sent.html.slice(-450));
    const file=continuation(owner()).proposal.file;
    const registry=await request('/finance/contractors/?continuation=signature',null,cookie);
    assert.ok(registry.html.includes('/contractors/other/'),registry.html.slice(-400));
    assert.ok(!registry.html.includes('/contractors/worker/'));
    const page=await profile();
    assert.ok(page.includes('Скачать новый договор')&&!page.includes('contract-choice'),page.slice(-400));
    assert.equal((await request('/smz/file/'+file,null,staff)).status,404);
    assert.equal((await request('/smz/file/'+file,null,other)).status,200);
    assert.equal((await post(choose)).status,400);
    const sign=()=>offer('contract-sign',{offer:file,signedContract:'on',contractDate:'2024-01-01',contractType:'services'});
    assert.equal((await post(sign(),staff)).status,400);
    const signed=await post(sign(),other);
    assert.equal(signed.status,303,signed.html.slice(-450));
    assert.equal((await post(sign(),other)).status,400);
    assert.equal(owner().contracts.length,3);
    assert.deepEqual(owner().contracts[1],archived);
    assert.equal(owner().contracts[0].next,9);
    assert.equal(owner().contracts[2].next,1);
    assert.equal(owner().contracts[2].type,'author');
    assert.equal(owner().contracts[2].date,'2024-02-01');
    assert.equal(read().cases.at(-1).workContractDate,'2024-02-01');
    assert.equal(continuation(owner()).mode,'replacement');
    // Simulate an existing agreement that the contractor submitted before the change.
    change(state=>{
      const u=state.users.find(u=>u.id==='other');
      u.contracts[2].ends='2024-02-14';
      u.contractRenewals=[{contractDate:'2024-02-01',previousEnds:'2024-02-14',draftId:'existing',submission:{fileId:'signed'}}];
    });
    const feb={previousDate:'2024-02-01',previousEnd:'2024-02-14',user:'other'};
    assert.equal((await post({...feb,action:'contract-choice',mode:'replacement'})).status,400);
    assert.equal((await post({...feb,action:'contract-renewal-return',draftId:'existing'})).status,303);
    assert.equal(continuation(owner()).mode,'renewal');
    assert.equal((await post({...feb,action:'contract-choice',mode:'replacement'})).status,303);
    const later={...feb,contractDate:'2024-02-21',ends:'2025-02-21'};
    assert.equal((await post(offer('contract-offer',later))).status,303);
    const revoked=continuation(owner()).proposal.file;
    assert.equal((await post({...feb,action:'contract-cancel-offer',offer:revoked})).status,303);
    assert.equal((await post(offer('contract-sign',{...feb,offer:revoked,signedContract:'on'}),other)).status,400);
    assert.equal((await post(offer('contract-replace',{...later,signedContract:'on'}))).status,303);
    assert.equal(owner().contracts.length,4);
    const draft=read().cases.at(-1);
    const estimate=await post({case:draft.id,action:'start-payment-breakdown',period:draft.period,total:'5000'},other);
    assert.equal(estimate.status,303,estimate.html.slice(-350));
    const periodChange={case:draft.id,action:'save-transition-period',periodContract:later.contractDate,start:'2024-02-17',end:'2024-02-26'};
    assert.equal((await post(periodChange,other)).status,400);
    assert.equal((await post({...periodChange,start:'2024-02-21'},other)).status,303);
    assert.equal(read().cases.at(-1).paymentTransition.contractDate,later.contractDate);
    assert.equal(read().cases.at(-1).paymentTransition.actNumber.last,0);

    const yesterday=shiftContractDate(later.ends,-1);
    const newDates={previousDate:later.contractDate,previousEnd:later.ends,contractDate:yesterday,
      ends:shiftContractDate(yesterday,365),signedContract:'on'};
    assert.equal((await post(offer('contract-replace',newDates))).status,400);
    change(state=>{state.users.find(u=>u.id==='other').contracts.at(-1).ends=shiftContractDate(yesterday,-1);});
    newDates.previousEnd=shiftContractDate(yesterday,-1);
    assert.equal((await post(offer('contract-replace',newDates))).status,303);
    assert.equal(activePaymentContract(owner()).date,yesterday);
    assert.equal(paymentContractForCase(owner(),{period:yesterday.slice(0,7),workPeriod:{start:yesterday,end:later.ends}}).date,yesterday);
    assert.equal(paymentContractForCase(owner(),read().cases.at(-1)).date,later.contractDate);
    const correction={user:'other',action:'contract-details',previousDate:yesterday,contractDate:'2024-02-10',ends:'2025-02-10'};
    assert.equal((await post(correction,other)).status,400);
    assert.equal((await post(correction)).status,303);
    assert.equal(activePaymentContract(owner()).date,correction.contractDate);
    assert.equal(paymentContractForCase(owner(),{period:'2024-02'}).date,correction.contractDate);
    assert.equal(paymentContractForCase(owner(),{document:{contract:{date:later.contractDate}}}).date,later.contractDate);
    assert.equal(activePaymentContract(owner()).next,1);
    const setType={action:'contract-set-type',user:'other',contractDate:correction.contractDate,contractType:'mixed'};
    assert.equal((await post(setType,other)).status,400);
    assert.equal((await post(setType,accounting)).status,400);
    assert.equal((await post(setType)).status,303);
    assert.equal(activePaymentContract(owner()).type,'mixed');
    assert.equal((await post({...setType,contractType:'invalid'})).status,400);
    change(state=>{state.users.find(u=>u.id==='other').contracts=[];});
    const first={...generate,previousDate:'',previousEnd:'',contractType:'ip'};
    assert.equal((await post(first)).status,303);
    const firstFile=owner().firstOffer.file;
    assert.ok((await profile()).includes(firstFile));
    assert.ok((await request('/finance/payments/',null,other)).html.includes(firstFile));
    assert.equal((await post(offer('contract-sign',{previousDate:'',previousEnd:'',offer:firstFile,signedContract:'on'}),other)).status,303);
    assert.equal(activePaymentContract(owner()).type,'ip');
    assert.equal(activePaymentContract(owner()).customer,generate.customerName);
    assert.equal(owner().firstOffer,undefined);
    const finalCopy=()=>offer('contract-upload',{contractDate:first.contractDate,bothSigned:'on'});
    assert.equal((await post(finalCopy(),other)).status,400);
    assert.equal((await post(finalCopy())).status,303);
    assert.ok(read().files.some(f=>f.type==='contract'&&f.owner==='other'&&f.contractDate===first.contractDate&&f.signatureVerified));
    {
    const old='2026-01-03',start='2026-01-10';
    change(state=>{
      const u=state.users.find(u=>u.id==='other');
      u.contracts=[{date:old,ends:'2027-01-03',type:'services',next:2}];
      state.cases=state.cases.filter(c=>c.owner!==u.id);
      const t=makeCase(u.id,'2026-01');
      Object.assign(t,{status:'signature',paymentTransition:{amount:10000,contractDate:old},contractorFirst:true,document:{number:1,contract:{date:old,type:'services',customer:generate.customerName},
        orderDate:start,createdDate:'2026-01-18',start,end:'2026-01-16',actDate:'2026-01-18',flatServices:true,
        requisites:u.requisites,services:[{start,end:'2026-01-16',title:'Проверка',name:'Проверка',quantity:1,price:10000,unit:'текст',amount:10000}],total:10000}});
      state.cases.push(t);
      state.files.push({id:'firstdoc',type:'generated-act',owner:u.id,item:t.id,name:'old.pdf'});
    });
    const data={...generate,previousDate:old,previousEnd:'2027-01-03',contractDate:start,correctFile:'firstdoc',correctDate:'on'};
    const card=()=>request('/finance/contractors/other/',null,cookie);
    assert.ok((await card()).html.includes('correct-agreement'));
    assert.equal((await post({...data,contractDate:'2026-01-11'})).status,400);
    const proposed=await post(data);
    assert.equal(proposed.status,303,proposed.html.slice(-450));
    const project=continuation(owner()).proposal;
    const target=()=>read().cases.find(c=>c.owner==='other');
    assert.equal(target().document.contract.date,old);
    const accept=()=>post(offer('contract-sign',{previousDate:old,previousEnd:data.previousEnd,offer:project.file,signedContract:'on'}),other);
    change(state=>state.cases.find(c=>c.owner==='other').paid={amount:10000});
    assert.equal((await accept()).status,400);
    change(state=>delete state.cases.find(c=>c.owner==='other').paid);
    const accepted=await accept();
    assert.equal(accepted.status,303,accepted.html.slice(-400));
    assert.equal(target().document.contract.date,start);
    assert.equal(target().document.total,10000);
    assert.equal(target().paymentRevisions[0].document.contract.date,old);
    assert.equal(activePaymentContract(owner()).next,2);
    assert.equal(target().status,'signature');
    const latest=read().files.find(f=>f.type==='contract'&&f.contractDate===start);
    const plan=await request('/finance/?period=2026-01',null,cookie);
    assert.ok(plan.html.includes('live-'+latest.id));
    assert.ok(!(await request('/finance/?period=2026-01',null,staff)).html.includes('live-'+latest.id));
    assert.equal((await request('/smz/original?open=1&id=live-'+latest.id,null,cookie)).status,200);
    const contract=activePaymentContract(owner());
    const {digest}=await import('./store.mjs');
    change(state=>{
      const u=state.users.find(x=>x.id==='other');
      const current=activePaymentContract(u);
      current.continuation={mode:'replacement',ends:current.ends,proposal:{...project,applied:true,snapshot:digest(JSON.stringify(target().document))}};
      delete current.receivedAt;
      state.files=state.files.filter(f=>f.id!==latest.id);
    });
    const applied=()=>post(offer('contract-sign',{previousDate:start,previousEnd:contract.ends,offer:project.file,signedContract:'on'}),other);
    assert.equal((await applied()).status,303);
    assert.equal((await applied()).status,400);
    assert.equal(owner().contracts.filter(c=>!c.archivedAt).length,1);
    assert.equal(activePaymentContract(owner()).next,2);
    assert.equal(continuation(owner()).proposal,undefined);
    }
  } finally {
    if(database)(await import('./store.mjs')).originalsDb().close();
    database?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});

test('replacement uses real work dates and respects archive decisions without changing payments',async()=>{
  const {replacementTimeline}=await import('./payment-documents.mjs');
  const user={id:'a',contracts:[{date:'2025-11-11',ends:'2027-11-11',archivedAt:'old'},
    {date:'2026-11-19',ends:'2026-12-24',replaces:'2025-11-11'}]};
  const doc={contract:{date:'2026-11-19'},number:1,actDate:'2026-12-18',start:'2026-12-10',end:'2026-12-18',total:3405000};
  const state={cases:[{owner:'a',status:'payment',document:doc},
    {owner:'a',document:{...doc,number:13,actDate:'2026-11-11',end:'2026-11-11',start:'2026-11-03',contract:{date:'2025-11-11'}}},
    {owner:'a',status:'cancelled',document:{...doc,end:'2027-01-15'}},{owner:'other',document:{...doc,end:'2028-01-01'}}]};
  const rows=[{kind:'contract',status:'confirmed',original:{date:'2025-11-11',ends:'2027-11-11'}}];
  const info=()=>replacementTimeline(state,user,{prepare:()=>({get:()=>({body:JSON.stringify({rows})})})});
  const before=JSON.stringify({state,user});
  assert.equal(info().earliest,'2026-12-25');
  assert.equal(info().last.number,1);
  assert.equal(info().last.paid,false);
  assert.equal(JSON.stringify({state,user}),before);
  rows.push({kind:'act',status:'review',original:{contract:doc.contract.date,act:'2',actualStart:doc.start,actualEnd:'2026-12-31',accepted:'2027-01-01'}});
  assert.equal(info().earliest,'2026-12-25');
  assert.ok(info().warnings.length);
  rows.at(-1).status='confirmed';
  assert.equal(info().earliest,'2027-01-01');
  assert.ok(info().warnings.length);
  rows.at(-1).status='excluded';
  rows.push({kind:'event',status:'confirmed',original:{title:'Расторжение',contract:doc.contract.date,effective:'2026-12-20'}});
  assert.equal(info().earliest,'2026-12-21');
});
