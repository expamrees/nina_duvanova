
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {Readable} from 'node:stream';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const directory=mkdtempSync(join(tmpdir(),'smz-smoke-'));
const env={...process.env,SMZ_DATA_DIR:directory,SMZ_PORT:'3193',SMZ_LOCAL:'1',SMZ_ADMIN_EMAIL:'admin@example.test',SMZ_ADMIN_PASSWORD:'local-admin-password',SMZ_RECEIPT_EMAIL:'receipts@example.test',SMZ_YOUGILE_TOKEN:''};
const base='http://127.0.0.1:3193', url=base+'/smz/';
const users={};
const created=spawnSync(process.execPath,['server.mjs','--bootstrap'],{env,encoding:'utf8'});
assert.equal(created.status,0,created.stderr);
const second=spawnSync(process.execPath,['server.mjs','--add-admin'],{env:{...env,SMZ_ADMIN_NAME:'Нина Дуванова',SMZ_ADMIN_EMAIL:'nina@example.test'},encoding:'utf8'});
assert.equal(second.status,0,second.stderr);
Object.assign(process.env,env,{SMZ_HANDLER_ONLY:'1'});
const {handleRequest}=await import('./server.mjs');
async function fetch(address,options={}) {
  const request=new Request(address,options);
  const bytes=Buffer.from(await request.arrayBuffer());
  const req=Object.assign(Readable.from(bytes.length?[bytes]:[]),{
    url:new URL(address).pathname+new URL(address).search,method:request.method,
    headers:Object.fromEntries(request.headers),socket:{remoteAddress:'127.0.0.1'}
  });
  let status,headers,result;
  await handleRequest(req,{
    writeHead(code,values){status=code;headers=values},
    end(body){result=new Response(body,{status,headers})}
  });
  return result;
}
async function post(as,action,fields={},query='') {
  const body=fields instanceof FormData?fields:new URLSearchParams(fields);
  body.set('action',action);
  const result=await fetch(url+query,{method:'POST',headers:{Origin:base,Cookie:users[as]||''},body,redirect:'manual'});
  const cookie=result.headers.get('set-cookie');
  if(cookie) users[as]=cookie.split(';')[0];
  return {status:result.status,location:result.headers.get('location'),html:await result.text()};
}
const success=out=>assert.equal(out.status,303,out.html.match(/<p class="notice"[^>]*>(.*?)<\/p>/)?.[1]||out.html.slice(0,200));
const locate=(out,key)=>new URL(base+out.location).searchParams.get(key);
const get=(as,q)=>fetch(url+q,{headers:{Cookie:users[as]||''}}).then(r=>r.text());
const passwords={password:'long-user-password',confirm:'long-user-password',phrase:'long unique recovery phrase'};
async function invite(as,role,guest=false) {
  const account=await post('admin','member',{firstName:as,lastName:'Тестовый',email:as+'@example.test',role,active:'on',membership:guest?'guest':'team'});
  success(account);
  const user=locate(account,'person');
  const outcome=await post('admin','invite',{user});
  const code=outcome.html.match(/24 часа: ([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(code);
  success(await post(as,'activate',{email:as+'@example.test',code,temporaryPassword:as+'@example.test',...passwords}));
  return user;
}
async function upload(item,type,name,as='admin') {
  const form=new FormData();
  form.set('case',item); form.set('type',type);
  form.set('file',new Blob(['%PDF-1.7 fake fixture']),'smoke-'+name+'.pdf');
  success(await post(as,'file',form,'?case='+item));
}
try {
  for(let i=0;i<30;i++) {
    if(await fetch(url+'health').then(r=>r.ok).catch(()=>false)) break;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  assert.match(await get('',''),/Вход в кабинет/);
  success(await post('admin','login',{email:env.SMZ_ADMIN_EMAIL,password:env.SMZ_ADMIN_PASSWORD}));
  assert.equal((await post('admin','member',{firstName:'Без фамилии',email:'missing@example.test',role:'staff',active:'on'})).status,400);
  const staff=await invite('staff','staff');
  await invite('curator','curator');
  const guest=await invite('guest','staff',true);
  const {month}=await import('./store.mjs');
  const period=month();
  success(await post('nina','login',{email:'nina@example.test',password:env.SMZ_ADMIN_PASSWORD}));
  const expenseDate=period+'-01';
  success(await post('nina','expense',{date:expenseDate,description:'Оплата студии',amount:'2400,50'}));
  success(await post('admin','expense',{date:expenseDate,description:'Оплата поездки',amount:'300'}));
  const ninaExpenses=await get('nina','?tab=expenses&period='+period);
  assert.match(ninaExpenses,/<strong class="plan-amount">2\s?400,50/);
  assert.doesNotMatch(ninaExpenses,/Оплата поездки/);
  const expenseId=ninaExpenses.match(/expense=([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(expenseId);
  assert.equal((await post('admin','expense',{expense:expenseId,date:expenseDate,description:'Чужая запись',amount:'1'})).status,400);
  assert.equal((await post('staff','expense',{date:expenseDate,description:'Нет доступа',amount:'1'})).status,400);
  assert.doesNotMatch(await get('admin','?period='+period),/Оплата студии|Оплата поездки/);
  assert.equal((await post('nina','start-preview',{user:staff})).status,400);
  success(await post('admin','start-preview',{user:staff}));
  const preview=await get('admin','');
  assert.match(preview,/Вернуться в свой профиль/);
  assert.match(preview,/<h1>Мои работы<\/h1>/);
  assert.equal((await post('admin','my-month')).status,400);
  success(await post('admin','stop-preview'));
  assert.match(await get('admin',''),/<h1>Самозанятые<\/h1>/);
  const firstPage=await get('staff','');
  assert.match(firstPage,/<h1>Мои работы<\/h1>/);
  assert.match(await get('staff','?period='+period+'&add=1'),/Добавить сумму к выплате/);
  success(await post('staff','work',{period,back:'work',title:'Задача для отчёта',start:period+'-01',paymentMode:'report-only'}));
  assert.match(await get('staff','?period='+period),/Задача для отчёта/);
  assert.match(await get('staff','?period='+period),/Только для отчёта/);
  const summary=await get('admin','?period='+period);
  assert.match(summary,/<h1>Самозанятые<\/h1>/);
  assert.match(summary,/Допработы/);
  assert.match(summary,/Добавить самозанятого/);
  const template=new FormData();
  template.set('type','template');
  template.set('title','Шаблон договора для гостя');
  template.set('file',new Blob(['%PDF-1.7 fixture']),'example-contract.pdf');
  success(await post('admin','file',template,'?tab=files'));
  const documents=await get('admin','?tab=files');
  assert.match(documents,/Шаблон договора для гостя/);
  const templateUrl=documents.match(/href="(\/smz\/file\/[^"]+)"/)?.[1];
  assert.ok(templateUrl);
  assert.equal((await fetch(base+templateUrl,{headers:{Cookie:users.staff}})).status,404);
  const open=await post('staff','my-month');
  success(open);
  const item=locate(open,'case');
  const fields={case:item};
  assert.match(await get('guest','?case='+item),/Расчёт недоступен/);
  success(await post('staff','work',{...fields,title:'Подготовка',start:period+'-01',category:'extra',paymentMode:'billable',amount:'1300,50'}));
  assert.match(await get('staff','?period='+period),/1\s?300,50/);
  const plan=await get('admin','?tab=plan&period='+period);
  assert.match(plan,/<strong class="plan-amount">4\s?001,00/);
  assert.match(plan,/Осталось запланировать к переводу 4\s?001,00/);
  assert.equal((await post('staff','work',{...fields,title:'Другой месяц',start:period==='2000-01'?'2000-02-01':'2000-01-01',paymentMode:'report-only'})).status,400);
  assert.equal((await post('staff','report',{...fields,report:'Отчёт',amount:'1400'})).status,400);
  success(await post('staff','report',{...fields,report:'Отчёт',amount:'1300.50'}));
  success(await post('admin','return',{...fields,comment:'Поясните детали'}));
  assert.match(await get('staff','?case='+item),/Поясните детали/);
  const paymentPage=await get('staff','?tab=calculations&period='+period);
  assert.match(paymentPage,/Заказать выплату/);
  const fingerprint=paymentPage.match(/name="version" value="([^"]+)"/)?.[1];
  assert.ok(fingerprint);
  assert.equal((await post('staff','order-payment',{...fields,confirmed:'on',version:'stale'})).status,400);
  success(await post('staff','order-payment',{...fields,confirmed:'on',version:fingerprint}));
  const orderedSummary=await get('admin','?period='+period);
  assert.match(orderedSummary,/Заказал выплату/);
  assert.match(orderedSummary,/Гость клуба/);
  assert.doesNotMatch(orderedSummary,/<th>Период<\/th>/);
  success(await post('admin','accept',fields));
  assert.equal((await post('admin','send',fields)).status,400);
  await upload(item,'act','act');
  success(await post('admin','send',fields));
  assert.equal((await post('admin','signed',fields)).status,400);
  const staffHtml=await get('staff','?case='+item);
  const file=staffHtml.match(/href="(\/smz\/file\/[^"]+)"/)?.[1];
  assert.ok(file);
  const download=as=>fetch(base+file,{headers:{Cookie:users[as]||''}});
  assert.equal((await download('guest')).status,404);
  assert.equal(await (await download('staff')).text(),'%PDF-1.7 fake fixture');
  assert.match(staffHtml,/Отправить подписанные документы/);
  await upload(item,'signed','signed','staff');
  assert.match(await get('staff','?case='+item),/Подписи проверяет команда/);
  const statuses=await get('admin','?tab=alerts&period='+period);
  assert.match(statuses,/<h1>Статусы самозанятых<\/h1>/);
  assert.match(statuses,/Подписанные документы получены/);
  success(await post('admin','signed',fields));
  success(await post('curator','prepared',{...fields,reference:'239'}));
  assert.equal((await post('curator','paid',{...fields,date:'2026-11-05'})).status,400);
  const paymentDate=new Date(Date.now()-7*86400000).toISOString().slice(0,10);
  success(await post('admin','paid',{...fields,date:paymentDate}));
  assert.match(await get('admin','?tab=plan&period='+period),/Выплачено по подрядчикам и рекламе 1\s?300,50[^<]+Осталось запланировать к переводу 2\s?700,50/);
  const tick=()=>spawnSync(process.execPath,['--input-type=module','-e',"import {reminders} from './store.mjs'; reminders();"],{env,encoding:'utf8'});
  assert.equal(tick().status,0);
  assert.equal(tick().status,0);
  const notices=await get('staff','?tab=alerts');
  assert.equal((notices.match(/Отправьте чек на почту команды/g)||[]).length,1);
  await upload(item,'receipt','receipt');
  success(await post('admin','received',fields));
  assert.match(await get('staff','?case='+item),/Выплата завершена/);
  const appearance=await post('admin','case',{user:guest,period:'2026-11',label:'Выступление',appearance:paymentDate});
  success(appearance);
  success(await post('guest','report',{case:locate(appearance,'case'),report:'Выступление прошло',amount:'0'}));
  const fixedUser=await invite('fixed','staff');
  assert.equal((await post('fixed','fixed-pay',{user:fixedUser,period,amount:'5000'})).status,400);
  success(await post('admin','fixed-pay',{user:fixedUser,period,amount:'5000'}));
  assert.match(await get('fixed',''),/Фиксированная оплата 5\s?000,00/);
  const fixedOnly=await get('fixed','?tab=calculations&period='+period);
  assert.match(fixedOnly,/Заказать выплату/);
  for(const [category,amount] of [['main','1200'],['extra','600']]) {
    success(await post('fixed','work',{period,back:'work',title:category,start:period+'-01',category,paymentMode:'billable',amount}));
  }
  const fixedPayment=await get('fixed','?tab=calculations&period='+period);
  assert.match(fixedPayment,/<strong>5\s?600,00/);
  const fixedFields=Object.fromEntries([...fixedPayment.matchAll(/name="(case|version)" value="([^"]+)"/g)].map(match=>[match[1],match[2]]));
  success(await post('fixed','order-payment',{...fixedFields,confirmed:'on'}));
  success(await post('admin','fixed-pay',{user:fixedUser,period,amount:'9000'}));
  assert.match(await get('fixed','?case='+fixedFields.case),/<strong>5\s?600,00/);
  const recovery=await post('','recover',{email:'staff@example.test',phrase:passwords.phrase});
  assert.match(recovery.html,/администратор сможет выдать код/);
  const reset=await post('admin','reset-code',{user:staff});
  const code=reset.html.match(/на 1 час: ([A-Za-z0-9_-]+)/)?.[1];
  assert.ok(code);
  const old=users.staff;
  success(await post('staff','reset',{email:'staff@example.test',code,password:'another-password',confirm:'another-password'}));
  assert.match(await fetch(url,{headers:{Cookie:old}}).then(r=>r.text()),/Вход в кабинет/);
  assert.match(await get('admin','?tab=password'),/Сменить пароль/);
  assert.equal((await post('staff','change-password',{current:'another-password',password:'new-admin-password',confirm:'new-admin-password'})).status,400);
  success(await post('admin','change-password',{current:env.SMZ_ADMIN_PASSWORD,password:'new-admin-password',confirm:'new-admin-password'}));
  assert.equal((await post('admin','login',{email:env.SMZ_ADMIN_EMAIL,password:env.SMZ_ADMIN_PASSWORD})).status,400);
  success(await post('admin','login',{email:env.SMZ_ADMIN_EMAIL,password:'new-admin-password'}));
  const targetPeriod=period;
  assert.match(await get('admin','?tab=ads'),/Добавить подрядчика/);
  assert.match(await get('admin','?tab=people&from=target'),/name="advertiser" checked/);
  for(const login of ['ads-one','ads-two']) {
    const account=await invite(login,'staff');
    success(await post('admin','member',{user:account,firstName:login,lastName:'Тестовый',email:login+'@example.test',role:'staff',advertiser:'on',active:'on'}));
  }
  const ad={period:targetPeriod,description:'Отчёт первой команды',net:'10000',gross:'11500'};
  assert.equal((await post('ads-one','ad-report',{...ad,gross:'9000'})).status,400);
  success(await post('ads-one','ad-report',ad));
  assert.match(await get('ads-one','?tab=ads&period='+targetPeriod),/Отчёт первой команды/);
  assert.doesNotMatch(await get('ads-two','?tab=ads&period='+targetPeriod),/Отчёт первой команды/);
  assert.match(await get('admin','?tab=ads&period='+targetPeriod),/Ожидает выплаты/);
  const planWithAds=await get('admin','?tab=plan&period='+targetPeriod);
  assert.match(planWithAds,/Реклама с комиссией 11\s?500,00/);
  const reportId=planWithAds.match(/name="report" value="([^"]+)"/)?.[1];
  success(await post('admin','ad-paid',{period:targetPeriod,report:reportId}));
  assert.match(await get('ads-one','?tab=ads&period='+targetPeriod),/Выплачено 11\s?500,00/);
  assert.equal((await post('ads-one','ad-report',ad)).status,400);
  console.log('OK: invitations, RBAC, monthly and guest workflow, file ACL, reminders, password reset');
} finally {
  const {db}=await import('./store.mjs');
  db.close();
  rmSync(directory,{recursive:true,force:true});
}



