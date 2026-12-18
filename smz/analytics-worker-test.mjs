import assert from 'node:assert/strict';
import {mkdtempSync,copyFileSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const directory=mkdtempSync(join(tmpdir(),'business-worker-'));
for(const name of ['getcourse.mjs','store.mjs','payment-plan.mjs','payment-documents.mjs','panel.mjs','club.mjs','analytics.mjs','analytics-data.mjs'])copyFileSync(new URL(name,import.meta.url),join(directory,name));
writeFileSync(join(directory,'getcourse.local.json'),JSON.stringify({base:'https://example.getcourse.ru',key:'not-a-real-key',salt:'x'.repeat(32)}));
process.env.SMZ_DATA_DIR=join(directory,'data');
const {db,read,change}=await import(pathToFileURL(join(directory,'store.mjs')));
const {tickGcExports,gcDownload,readBoundedJson,upgradeBusinessQueue}=await import(pathToFileURL(join(directory,'getcourse.mjs')));
const {queueBusiness,queueBusinessHistory}=await import(pathToFileURL(join(directory,'analytics.mjs')));
const {analyticsDataset}=await import(pathToFileURL(join(directory,'analytics-data.mjs')));
const {clubToday,clubHistorySlot}=await import(pathToFileURL(join(directory,'club.mjs')));
const user={id:'admin',active:true,password:'hash',role:'admin'};
change(state=>{state.users=[user];state.clubDailyScheduledSlot=clubToday();state.clubHistoryScheduledSlot=clubHistorySlot();state.businessDailySlot=clubToday();queueBusiness(state,user,{full:true,manual:true});});
const payloads={
  deals:{fields:['ID заказа','Номер','ID пользователя','Дата создания','Состав заказа','Статус','Оплачено'],items:[['o1','101','u1',clubToday(),'Продукт','Завершен','100']]},
  payments:{fields:['Номер','Заказ','Дата создания','Тип','Статус','Сумма','Комиссии','Получено'],items:[['p1','101',clubToday(),'Геткурс','Получен','100 руб.','1 руб.','99 руб.']]},
  users:{fields:['id','Создан','gc_system_user_utm_source'],items:[['u1',clubToday(),'vk']]}
};
const ids={1:'deals',2:'payments',3:'users'};let calls=0;
globalThis.fetch=async url=>{calls++;const end=url.pathname.split('/').at(-1);return Response.json(end in payloads?{info:{export_id:Object.keys(ids).find(id=>ids[id]===end)}}:{info:payloads[ids[end]]});};
try {
  for(let i=0;i<6;i++){change(state=>{for(const job of state.gcExports)job.next=0;});await tickGcExports();}
  const data=analyticsDataset();assert.equal(data.orders.length,1);assert.equal(data.payments.length,1);assert.equal(data.users.length,1);assert.equal(data.meta.orders.historyComplete,true);
  assert.equal(calls,6);assert(read().gcExports.every(job=>job.status==='ready'));assert.equal(gcDownload(user,read().gcExports[0].id),null);
  change(state=>{queueBusiness(state,user,{manual:true});});assert.equal(read().gcExports.filter(job=>job.status==='queued').length,5);
  change(state=>{state.businessHistorySlot='old';queueBusiness(state,user,{full:true,manual:true});});assert.equal(read().businessHistorySlot,'old','Busy incremental export must not suppress a pending full history refresh');
  change(state=>{state.gcRequests=Array(60).fill(Date.now());});await tickGcExports();assert.equal(calls,6);
  change(state=>{state.users[0].active=false;});await tickGcExports();assert(read().gcExports.filter(job=>job.status!=='ready').every(job=>job.status==='revoked'));
  await assert.rejects(readBoundedJson(new Response('{"tooLarge":true}'), 8));
  change(state=>{
    state.users[0].active=true;
    state.gcRequests=[];
    state.businessHistorySlot=clubHistorySlot();
    state.gcExports=[{id:'split-test',owner:user.id,scope:'business-orders',businessKind:'orders',full:true,kind:'orders',
      status:'polling',created:Date.now(),exportId:'large',from:'2026-01-01',to:'2026-01-02'}];
  });
  let activeDate;
  globalThis.fetch=async url=>{
    if(url.pathname.endsWith('/large'))return new Response('',{headers:{'content-length':String(9*1024*1024)}});
    if(url.pathname.endsWith('/deals')){
      activeDate=url.searchParams.get('created_at[from]');
      assert.equal(url.searchParams.get('created_at[to]'),activeDate);
      return Response.json({info:{export_id:'42'}});
    }
    const row=[activeDate,'101','u1',activeDate,'Продукт','Завершен','100'];
    row[1]=activeDate.endsWith('01')?'101':'102';
    return Response.json({info:{fields:payloads.deals.fields,items:[row]}});
  };
  const tickImmediately=async()=>{change(state=>{state.gcExports[0].next=0;});await tickGcExports();};
  await tickImmediately();
  assert.equal(read().gcExports[0].ranges.length,2);
  await tickImmediately();await tickImmediately();
  assert.equal(analyticsDataset().orders[0].id,'o1','Previous snapshot survives partial import');
  await tickImmediately();await tickImmediately();
  assert.deepEqual(analyticsDataset().orders.map(row=>row.id).sort(),['2026-01-01','2026-01-02']);
  assert.equal(read().gcExports[0].status,'ready');
  assert.equal(db.prepare('SELECT count(*) AS total FROM gc_export_staging').get().total,0);
  const realNow=Date.now;
  Date.now=()=>Date.parse(clubToday()+'T01:00:00+03:00');
  try {
    change(state=>{
      state.gcRequests=[];
      state.gcExports=[];
      queueBusiness(state,user,{full:true,manual:true});
      const old=state.gcExports[0];old.status='polling';old.exportId='99';old.next=0;
    });
    upgradeBusinessQueue();
    assert.equal(read().gcExports[0].superseded,true);
    assert(read().gcExports.slice(1).every(job=>job.status==='superseded'));
    change(state=>{
      queueBusinessHistory(state,user,{},clubToday());
      queueBusiness(state,user,{manual:true});
    });
    const requests=[];
    globalThis.fetch=async url=>{
      requests.push(url.pathname);
      if(url.pathname.endsWith('/99'))return Response.json({info:{fields:payloads.deals.fields,items:[]}});
      return Response.json({info:{export_id:'100'}});
    };
    await tickGcExports();
    assert.equal(requests[0],'/pl/api/account/exports/99','Finish polling the in-flight export before starting another');
    assert.equal(analyticsDataset().orders.length,2,'Superseded export must not replace existing data');
    await tickGcExports();
    const jobs=read().gcExports;
    assert.equal(jobs.find(job=>job.historyMonth).status,'queued');
    assert.equal(jobs.find(job=>job.status==='polling').from,clubToday().slice(0,7)+'-01');
    assert.equal(jobs.filter(job=>job.status==='polling').length,1);
  } finally {Date.now=realNow;}
  console.log('OK: Business GetCourse export endpoints, full warehouse load, incremental status refresh, shared limits, private downloads and permission revocation');
} finally {db.close();rmSync(directory,{recursive:true,force:true});}
