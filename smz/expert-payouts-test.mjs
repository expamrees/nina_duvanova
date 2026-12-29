import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

test('expert profile matching, submission, review and payment',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'expert-payout-'));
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
    const plan='/finance/?period=2025-01';
    const profile={lastName:'Тестовая',firstName:'Алёна',patronymic:'Ивановна',number:'ПЭ-1',contractDate:'2025-01-01',
      ends:'2025-12-31',type:'services',nextDocumentNumber:'1',fullName:'Тестовая Алёна Ивановна',account:'00000000000000000001',
      bank:'Тестовый банк',bik:'000000001',correspondent:'00000000000000000002'};
    const secondProfile={...profile,lastName:'Примеров',firstName:'Артём',patronymic:'Олегович',number:'ДЭ-002',
      nextDocumentNumber:'7',fullName:'Примеров Артём Олегович',account:'00000000000000000003'};
    for(let i=0;i<2;i++) {
      assert.equal((await request(plan,{action:'expert-import-preview',expertRows:JSON.stringify([profile,secondProfile])},cookie)).status,303);
      const version=Object.values(read().expertImportPreviews)[0].version;
      assert.equal((await request(plan,{action:'expert-import',version},cookie)).status,303);
    }
    const [expert,secondExpert]=read().users.filter(user=>user.guest);
    assert.equal(read().users.filter(user=>user.guest).length,2);
    assert.equal(expert.requisites.account,profile.account);
    const link='/smz/expert-payout/';
    const adminPage=await request(plan,null,cookie);
    assert.match(adminPage.html,new RegExp(link));
    assert.doesNotMatch(adminPage.html,/Создать ссылку/);
    const guest=await request(link);
    assert.equal(guest.status,200);
    assert.match(guest.html,/Добавить мероприятие/);
    assert.doesNotMatch(guest.html,/name="(?:recording|vat)"|НДС/);
    assert.match(guest.html,/Есть дополнительные материалы/);
    assert.match(guest.html,/name="lastName"/);
    assert.equal(guest.headers['Referrer-Policy'],'same-origin');
    assert.doesNotMatch(guest.html,/Тестовая|00000000000000000001/);
    const fields=[['title','Методические материалы занятия по йоге'],['appearance','2025-01-15'],['rate','3001'],
      ['title','Сценарий вебинара <Дыхание и движение>'],['appearance','2025-01-20'],['rate','500'],['duration','90'],['duration','45'],
      ['format','Прямой эфир'],['format','Видеоурок'],
      ['materials',''],['materials','https://example.org/slides.pdf\nhttps://example.org/more?a=1&b=2']];
    const names=[['lastName','ТЕСТОВАЯ'],['firstName','Алена']];
    const lookup=link+'lookup/';
    assert.equal((await request(lookup,{lastName:'Тестовая'})).status,400);
    assert.ok(!JSON.parse((await request(lookup,{lastName:'Тестовая',firstName:'Ал'})).html).selection);
    const match=JSON.parse((await request(lookup,names)).html);
    assert.equal(match.label,'Тестовая Алёна Ивановна');
    const matching=[...names,['selection',match.selection]];
    assert.equal((await request(link,[...fields,...matching],'','https://other.example.test')).status,400);
    assert.equal((await request(link,[...fields.slice(0,3),['rate','0'],...matching])).status,400);
    assert.match((await request(link,[...fields,['lastName','Другая'],['firstName','Анна']])).html,/Проверьте имя и фамилию/);
    assert.equal((await request(link,[...fields,...names,['selection','bad']])).status,400);
    assert.ok(!read().expertPayouts?.length);
    const invalid=await request(link,[...fields.map(([k,v])=>[k,k==='materials'&&v?'слайды.pdf':v]),...matching]);
    assert.equal(invalid.status,400);
    assert.match(invalid.html,/Мероприятие 2.*полную ссылку/);
    const submitted=await request(link,[...fields,...matching]);
    assert.equal(submitted.status,303);
    const firstCookie=submitted.headers['Set-Cookie'].split(';')[0];
    const receipt=await request(submitted.headers.Location,undefined,firstCookie);
    assert.match(receipt.html,/Заявка сохранена/);
    assert.doesNotMatch(receipt.html,/ПЭ-1/);
    assert.equal((await request(submitted.headers.Location)).status,404);
    const duplicate=await request(link,[...fields,...matching]);
    assert.equal(duplicate.headers.Location,link+'?sent=1');
    const [application]=read().expertPayouts;
    assert.equal(read().expertPayouts.length,1);
    assert.equal(application.owner,expert.id);
    assert.equal(application.submission.amount,350100);
    const pending=await request(plan,null,cookie);
    assert.match(pending.html,/>Заявка получена</);
    assert.match(pending.html,/до подписания 3\s501,00/);
    assert.match(pending.html,/Сценарий вебинара &lt;Дыхание и движение&gt;/);
    assert.match(pending.html,new RegExp('expertProfile='+expert.id));
    const statusForm={expert:application.id,period:'2025-01'};
    assert.equal((await request(plan,{...statusForm,action:'expert-paid'},cookie)).status,400);
    assert.equal((await request(plan,{...statusForm,action:'expert-approve'},cookie)).status,400);
    const secondFields=[['title','Сценарий танцевального урока'],['appearance','2025-01-16'],['rate','2500'],
      ['title','Комплект карточек для разминки'],['appearance','2025-01-19'],['rate','3000'],['duration','90'],['duration','45'],
      ['format','Прямой эфир'],['format','Видеоурок']];
    const secondNames=[['lastName',secondProfile.lastName],['firstName',secondProfile.firstName]];
    const secondOption=JSON.parse((await request(lookup,secondNames)).html);
    const secondSubmission=await request(link,[...secondFields,...secondNames,['selection',secondOption.selection]]);
    assert.equal(secondSubmission.status,303);
    const secondCookie=secondSubmission.headers['Set-Cookie'].split(';')[0];
    // Simulate an existing, complete application during a rolling upgrade.
    const {prepareExistingActs}=await import('./server.mjs');
    change(state=>{delete state.expertPayouts.find(e=>e.owner===secondExpert.id).submission.editor});
    const before=read();
    assert.equal(prepareExistingActs().eligible,1);
    assert.deepEqual(read(),before);
    assert.equal(prepareExistingActs(false).created,1);
    assert.equal(prepareExistingActs(false).created,0);
    assert.deepEqual(read().cases,before.cases);
    const secondApplication=read().expertPayouts.find(entry=>entry.owner===secondExpert.id);
    const multipart=(fields,bytes)=>{
      const form=new FormData();
      for(const [key,value] of Object.entries(fields)) form.set(key,value);
      if(bytes) form.set('file',new Blob([bytes],{type:'application/pdf'}),'signed-sample.pdf');
      return form;
    };
    async function documentFlow(entry,positions,session,otherSession,terms,expectedNumber,paymentNumber,filename,{returnOnce=false}={}) {
      const page=link+'document/'+entry.id+'/';
      const planFields={expert:entry.id,period:'2025-01'};
      assert.equal((await request(page)).status,404);
      assert.equal((await request(page,undefined,otherSession)).status,404);
      assert.equal((await request(plan,{...planFields,action:'expert-prepare',purpose:'Образец'},cookie)).status,400);
      assert.equal(!!entry.submission.document,!returnOnce);
      assert.equal((await request(page+'draft/',undefined,session)).status,404);
      const proof={action:'confirm-contract',contractNumber:terms.number,contractDate:terms.contractDate,accountDigits:terms.account.slice(-4)};
      const gated=await request(page,undefined,session);
      assert.doesNotMatch(gated.html,new RegExp(terms.number));
      assert.equal((await request(page,{...proof,accountDigits:'9999'},session)).status,400);
      assert.equal((await request(page,proof,otherSession)).status,404);
      assert.equal((await request(page,proof,session)).status,303);
      const preview=await request(page,undefined,session);
      const contract=preview.html.match(/<select name="contract"><option value="([a-f0-9]+)"/)?.[1];
      assert.ok(contract);
      let revision=preview.html.match(/name="revision" value="([^"]+)"/)[1];
      if(returnOnce){
        const edits=positions.map(([k,v])=>[k,k==='rate'&&v==='500'?'600':v]);
        const save=await request(page,[...edits,['revision',revision],['action','save-draft'],['contract',contract]],session);
        assert.equal(save.status,200,save.html);
        assert.equal(read().expertPayouts.find(e=>e.id===entry.id).submission.amount,360100);
        assert.equal((await request(page,[...positions,['revision',revision],['action','generate'],['contract',contract]],session)).status,400);
        revision=JSON.parse(save.html).revision;
      }
      const params=[...positions,['revision',revision],['action','generate'],['contract',contract],['orderDate','2025-01-15'],['actDate','2025-01-20']];
      assert.equal((await request(page,params,session)).status,303);
      const current=()=>read().expertPayouts.find(item=>item.id===entry.id).submission;
      assert.equal(current().document.kind,'expertAct');
      assert.notEqual(current().document.actDate,'2025-01-20');
      assert.equal(current().document.actDate,current().document.createdDate);
      assert.equal(current().lines[1].duration,45);
      assert.equal(current().lines[1].recording,'Запись у заказчика');
      assert.equal(current().lines[1].materials,returnOnce?'https://example.org/slides.pdf\nhttps://example.org/more?a=1&b=2':'');
      assert.doesNotMatch(preview.html,/name="(?:recording|vat)"|НДС/);
      assert.doesNotMatch(preview.html,/Дата заказа|Сформировать заказ/);
      const fileId=current().document.file;
      assert.equal((await request(page,params,session)).status,303);
      assert.equal(current().document.file,fileId);
      assert.equal(current().document.number,expectedNumber);
      assert.equal((await request(page+'draft/',undefined,otherSession)).status,404);
      const bytes=(await request(page+'draft/',undefined,session)).bytes;
      assert.ok(Buffer.from(bytes).subarray(0,5).equals(Buffer.from('%PDF-')));
      const output=process.env.SMZ_EXPERT_OUTPUT;
      if(output) {mkdirSync(output,{recursive:true});writeFileSync(join(output,filename),bytes);}
      assert.equal((await request(page,multipart({action:'sign',confirmed:'on',version:'stale'},bytes),session)).status,400);
      assert.equal((await request(page,multipart({action:'sign',confirmed:'on',version:current().document.version},bytes),session)).status,303);
      if(returnOnce) {
        assert.equal((await request(plan,{...planFields,action:'expert-return',version:current().document.version,reason:'Уточните название произведения'},cookie)).status,303);
        assert.equal((await request(page+'signed/',undefined,session)).status,404);
        params.find(([key])=>key==='revision')[1]=current().revisionAt||current().at;
        assert.equal((await request(page,params,session)).status,303);
        assert.equal(current().document.number,expectedNumber);
        assert.equal((await request(page,multipart({action:'sign',confirmed:'on',version:current().document.version},bytes),session)).status,303);
      }
      assert.match((await request(page,undefined,session)).html,/Акт передан на оплату/);
      const {payoutRows}=await import('./payment-plan.mjs');
      const row=()=>payoutRows(read(),'2025-01',[]).find(r=>r.entry?.id===entry.id);
      const stage=op=>({action:'plan-stage',op,period:'2025-01',target:row().key,version:row().version});
      assert.equal(row().stage,'ready');
      const unpaid=await request(plan,null,cookie);
      assert.equal(unpaid.html.split('data-row="'+row().key+'"').length,2);
      assert.ok(unpaid.html.includes('data-pay-kind'));
      const prepare={...stage('prepare'),purpose:'Оплата по договору'};
      assert.equal((await request(plan,prepare,cookie)).status,400);
      assert.equal((await request(plan,{...prepare,reviewed:'on'},cookie)).status,303);
      assert.equal(row().stage,'prepared');
      assert.equal((await request(page,{action:'withdraw',version:current().document.version},session)).status,400);
      assert.equal((await request(plan,stage('undo'),cookie)).status,303);
      assert.equal(row().stage,'ready');
      assert.equal((await request(plan,{...stage('prepare'),purpose:'Оплата по договору',reviewed:'on'},cookie)).status,303);
      const paid={...stage('pay'),confirmed:'on',signed:'on',number:paymentNumber,date:'2025-01-22'};
      assert.equal((await request(plan,paid,cookie)).status,400);
      assert.equal((await request(plan,multipart(paid,bytes),cookie)).status,303);
      assert.equal(row().stage,'paid');
      assert.equal((await request(plan,multipart(paid,bytes),cookie)).status,400);
      assert.equal((await request(page,params,session)).status,400);
      assert.equal((await request(page+'final/',undefined,session)).status,200);
      assert.match((await request(page,undefined,session)).html,/Оплата отмечена/);
    }
    await documentFlow(application,fields,firstCookie,secondCookie,profile,2,'0005','Акт — тестовый эксперт 1.pdf',{returnOnce:true});
    assert.match((await request(plan,null,cookie)).html,/Оплачено<\/h2><strong>3\s501,00/);
    const history={action:'expert-history-paid',expert:expert.id,amount:'500',paymentNumber:'0006',
      paymentDate:'2025-01-23',purpose:'Подтверждённое назначение'};
    assert.equal((await request(plan,history,cookie)).status,400);
    assert.equal((await request(plan,{...history,verified:'on'},cookie)).status,303);
    assert.equal((await request(plan,{...history,verified:'on'},cookie)).status,400);
    assert.match((await request(plan+'&expertReady=ready',null,cookie)).html,/Оплачено<\/h2><strong>4\s001,00/);
    await documentFlow(secondApplication,secondFields,secondCookie,firstCookie,secondProfile,7,'0007','Акт — тестовый эксперт 2.pdf');
    assert.doesNotMatch((await request(link,undefined,firstCookie)).html,/Сценарий танцевального урока/);
    const restore={action:'restore',lastName:profile.lastName,firstName:profile.firstName,contractNumber:profile.number,contractDate:profile.contractDate,digits:profile.account.slice(-8)};
    assert.equal((await request(link,{...restore,digits:'99999999'})).status,400);
    const recovered=await request(link,restore);
    assert.equal(recovered.status,303);
    const restored=recovered.headers['Set-Cookie'].split(';')[0];
    assert.equal((await request(link+'document/'+application.id+'/final/',undefined,restored)).status,200);
    assert.equal((await request(link+'document/'+secondApplication.id+'/final/',undefined,restored)).status,404);
    const switchedFields=secondFields.map(([name,value],index)=>[name,index===0?'Ещё один сценарий танцевального урока':value]);
    const switched=await request(link,[...switchedFields,...secondNames,['selection',secondOption.selection]],firstCookie);
    const switchedCookie=switched.headers['Set-Cookie'].split(';')[0];
    assert.notEqual(switchedCookie,firstCookie);
    assert.match((await request(link,undefined,switchedCookie)).html,/Ещё один сценарий танцевального урока/);
    assert.equal((await request(link+'document/'+application.id+'/',undefined,switchedCookie)).status,404);

    const nextFields=fields.map(([name,value],index)=>[name,index===0?'Другой вебинар':value]);
    assert.equal((await request(link,[...nextFields,...matching])).status,303);
    assert.equal(read().expertPayouts.length,5);
    const existing=read().expertPayouts.filter(e=>e.submission.paid);
    assert.equal(prepareExistingActs(false).created,0);
    assert.deepEqual(read().expertPayouts.filter(e=>e.submission.paid),existing);
    assert.equal((await request(plan,{...profile,action:'member',patronymic:'Петровна',email:'duplicate@example.test',
      role:'staff',active:'on',membership:'guest'},cookie)).status,303);
    const ambiguous=JSON.parse((await request(lookup,names)).html);
    assert.equal(ambiguous.patronymic,true);
    assert.ok(!ambiguous.selection);
    const narrowed=JSON.parse((await request(lookup,[...names,['patronymic','Ивановна']])).html);
    assert.ok(narrowed.selection);
    assert.equal(narrowed.label,'Тестовая Алёна Ивановна');
    change(state=>state.expertPayouts.push({id:'demo',owner:expert.id,name:expert.name,submission:{demo:true,at:'2025-01-20',
      period:'2025-01',amount:900000,lines:[{title:'Пробный вебинар',appearance:'2025-01-20',quantity:1,rate:900000,amount:900000}]}}));
    const demoPage=await request(plan,null,cookie);
    assert.equal((await request(plan,{expert:'demo',action:'expert-demo-document'},cookie)).status,303);
    assert.match(demoPage.html,/Демонстрационный черновик/);
    assert.match(demoPage.html,/Осталось оплатить<\/h2><strong>0,00/);
    assert.equal((await request(plan,{expert:'demo',action:'expert-approve'},cookie)).status,400);
    assert.equal((await request(plan,{expert:'demo',action:'expert-paid'},cookie)).status,400);
    assert.equal((await request(plan,{expert:application.id,action:'expert-remove-demo'},cookie)).status,400);
    assert.equal((await request(plan,{expert:'demo',action:'expert-remove-demo'},cookie)).status,303);
    const fresh={...profile,number:'',contractDate:'',ends:'',lastName:'Новая',fullName:'Новая Алёна Ивановна'};
    assert.equal((await request(plan,{action:'expert-import-preview',expertRows:JSON.stringify([fresh])},cookie)).status,303);
    const version=Object.values(read().expertImportPreviews)[0].version;
    assert.equal((await request(plan,{action:'expert-import',version},cookie)).status,303);
    const person=()=>read().users.find(u=>u.expertProfile?.lastName==='Новая');
    assert.ok(!person().expertReservedNumber);
    const identity={lastName:fresh.lastName,firstName:fresh.firstName};
    const pick=JSON.parse((await request(lookup,identity)).html);
    const many=Array.from({length:9},(_,i)=>[['title','Эфир '+i],['appearance','2025-01-16'],['rate','1000'],
      ['duration','40'],['format','Прямой эфир'],['materials','']]).flat();
    const payload=[...many,...Object.entries(identity),['selection',pick.selection]];
    assert.equal((await request(link,payload.map(([k,v])=>[k,k==='duration'?'0':v]))).status,400);
    assert.ok(!person().expertReservedNumber);
    const sent=await request(link,payload);
    assert.equal(sent.status,303);
    const browser=sent.headers['Set-Cookie'].split(';')[0];
    const saved=read().expertPayouts.at(-1),count=read().expertPayouts.length;
    const received=await request(sent.headers.Location,undefined,browser);
    assert.match(received.html,/Заявка отправлена/);
    assert.doesNotMatch(received.html,/accountDigits/i);
    assert.match(received.html,/нет номера договора/);
    assert.match(received.html,/Не указана дата договора/);
    assert.match(received.html,/Организатор уточнит/);
    assert.match((await request(link,undefined,browser)).html,/Не указана дата договора/);
    const needs=await request(plan,null,cookie);
    assert.match(needs.html,/Укажите номер подписанного договора/);
    assert.match(needs.html,/Заполните дату договора в карточке/);
    assert.match((await request(plan+'&expertStatus='+encodeURIComponent('Заявка получена'),null,cookie)).html,/Эфир 8/);
    assert.match((await request('/finance/?period=2025-02',null,cookie)).html,/Полученные заявки за другие месяцы/);
    assert.equal((await request(link,payload,browser)).headers.Location,sent.headers.Location);
    assert.equal(read().expertPayouts.length,count);
    assert.deepEqual(read().expertPayouts.at(-1),saved);
    assert.equal(person().expertReservedNumber,'ПЭ-7');
    assert.equal((await request(plan,{...fresh,action:'expert-profile',expert:person().id,contractDate:'2025-01-01'},cookie)).status,303);
    assert.equal(person().expertProfile.number,'ПЭ-7');
    assert.equal(person().expertProfile.nextDocumentNumber,'1');
    assert.doesNotMatch((await request(sent.headers.Location,undefined,browser)).html,/data-expert-attention/);
    // Simulate a previously saved submission with dates outside the contract.
    change(state=>{state.users.find(u=>u.id===person().id).expertProfile.contractDate='2025-02-01';});
    const oldPage=await request(sent.headers.Location,undefined,browser);
    assert.match(oldPage.html,/Заявка отправлена/);
    assert.doesNotMatch(oldPage.html,/accountDigits|01\.02\.2025|ПЭ-7/i);
    assert.match(oldPage.html,/Даты вне срока договора — 16.01.2025/);
    assert.match(oldPage.html,/январь 2025/);
    const planIssue=(await request(plan,null,cookie)).html;
    assert.match(planIssue,/Даты вне срока договора — 16.01.2025. Сроки в карточке — 01.02.2025/);
    assert.match(planIssue,/Открыть карточку эксперта/);
    assert.equal(read().expertPayouts.at(-1).submission.period,'2025-01');
    assert.match((await request(plan+'&expertReady=missing',null,cookie)).html,/Эфир 8/);
    assert.deepEqual(read().expertPayouts.at(-1),saved);
    // Split only when every event belongs to exactly one contract.
    change(state=>{
      const profile=state.users.find(u=>u.id===person().id).expertProfile;
      profile.contractDate='2025-01-17';
      profile.history=[{number:'ПЭ-0',contractDate:'2025-01-01',ends:'2025-01-16',type:'services'}];
      state.expertPayouts.at(-1).submission.lines[0].appearance='2025-01-18';
    });
    const splitPage=await request(sent.headers.Location,undefined,browser);
    assert.match(splitPage.html,/Разделить по договорам/);
    const split={action:'split',revision:saved.submission.at};
    assert.equal((await request(sent.headers.Location,split,browser)).status,303);
    assert.equal((await request(sent.headers.Location,split,browser)).status,400);
    const parts=read().expertPayouts.filter(e=>e.owner===person().id);
    assert.equal(parts.length,2);
    assert.equal(parts.reduce((n,e)=>n+e.submission.amount,0),saved.submission.amount);
    assert.equal(new Set(parts.flatMap(e=>e.submission.lines.map(l=>l.title))).size,9);
  } finally {
    if(database)(await import('./store.mjs')).originalsDb().close();
    database?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});

test('expert attention explains December dates, joint issues and signature stages',async()=>{
  const {expertAttention}=await import('./payment-documents.mjs');
  const owner={expertProfile:{contractDate:'2026-12-01',ends:'2026-12-12',number:'Д-1'},requisites:{fullName:'Тест'}};
  const line={title:'Эфир',format:'Встреча',quantity:1,rate:100,amount:100,duration:40};
  const s={selfService:true,period:'2026-12',lines:['2026-12-01','2026-12-12'].map(appearance=>({...line,appearance}))};
  assert.deepEqual(expertAttention(owner,s),[]);
  s.lines.push({...line,appearance:'2026-12-13'});
  assert.match(expertAttention(owner,s)[0],/13.12.2026/);
  assert.doesNotMatch(expertAttention(owner,s)[0],/12.12.2026/);
  assert.match(expertAttention(owner,s,{admin:true})[0],/12.12.2026/);
  s.issue='Тестовая ошибка';
  delete owner.requisites.fullName;
  assert.equal(expertAttention(owner,s).length,3);
  assert.doesNotMatch(expertAttention(owner,s).join(' '),/Тестовая ошибка/);
  assert.match(expertAttention(owner,s,{verified:true}).join(' '),/Тестовая ошибка/);
  s.expertSignature={version:'x'};
  assert.match(expertAttention(owner,s)[0],/БИК/);
  s.paid={};
  assert.deepEqual(expertAttention(owner,s),[]);
  assert.equal(s.period,'2026-12');
});
