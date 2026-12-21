import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

test('expert profile matching, submission, review and payment',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'expert-payout-'));
  const origin='http://127.0.0.1:3193';
  const env={...process.env,SMZ_DATA_DIR:directory,SMZ_ORIGIN:origin,SMZ_LOCAL:'1',SMZ_HANDLER_ONLY:'1',
    SMZ_ADMIN_EMAIL:'admin@example.test',SMZ_ADMIN_PASSWORD:'local-admin-password'};
  let database;
  try {
    const boot=spawnSync(process.execPath,['server.mjs','--bootstrap'],{cwd:fileURLToPath(new URL('.',import.meta.url)),env,encoding:'utf8'});
    assert.equal(boot.status,0,boot.stderr);
    Object.assign(process.env,env);
    const {handleRequest}=await import('./server.mjs');
    const {db,read}=await import('./store.mjs');
    database=db;
    async function request(url,fields,cookie='',requestOrigin=origin) {
      const body=fields?new URLSearchParams(fields).toString():'';
      const req=Object.assign(Readable.from(body?[Buffer.from(body)]:[]),{url,method:fields?'POST':'GET',
        headers:{cookie,origin:requestOrigin,'content-type':'application/x-www-form-urlencoded'},socket:{remoteAddress:'127.0.0.1'}});
      let status,headers,html;
      await handleRequest(req,{writeHead(code,values){status=code;headers=values;},end(value){html=value;}});
      return {status,headers,html:String(html??'')};
    }
    const login=await request('/',{action:'login',email:env.SMZ_ADMIN_EMAIL,password:env.SMZ_ADMIN_PASSWORD});
    assert.equal(login.status,303);
    const cookie=login.headers['Set-Cookie'].split(';')[0];
    const plan='/finance/?period=2025-01';
    const profile={action:'member',lastName:'Тестовая',firstName:'Алёна',patronymic:'Ивановна',
      email:'expert@example.test',role:'staff',active:'on',membership:'guest'};
    assert.equal((await request(plan,profile,cookie)).status,303);
    const expert=read().users.find(user=>user.email===profile.email);
    const link='/smz/expert-payout/';
    const adminPage=await request(plan,null,cookie);
    assert.match(adminPage.html,new RegExp(link));
    assert.doesNotMatch(adminPage.html,/Создать ссылку/);
    const guest=await request(link);
    assert.equal(guest.status,200);
    assert.match(guest.html,/Добавить выступление/);
    assert.match(guest.html,/Фамилия, имя и отчество/);
    assert.doesNotMatch(guest.html,/Тестовая|expert@example.test/);
    const fields=[['title','Вебинар'],['appearance','2025-01-15'],['quantity','2'],['rate','1500,50'],
      ['title','Семинар <итоги>'],['appearance','2025-01-20'],['quantity','1'],['rate','500']];
    const matching=['fullName','ТЕСТОВАЯ   Алена Ивановна'];
    assert.equal((await request(link,[...fields,matching],'','https://other.example.test')).status,400);
    assert.equal((await request(link,[...fields.slice(0,3),['rate','0'],matching])).status,400);
    assert.match((await request(link,[...fields,['fullName','Другая Анна Ивановна']])).html,/Не удалось однозначно найти профиль/);
    assert.ok(!read().expertPayouts?.length);
    const submitted=await request(link,[...fields,matching]);
    assert.equal(submitted.status,303);
    assert.match((await request(submitted.headers.Location)).html,/Заявка отправлена/);
    assert.equal((await request(link,[...fields,matching])).status,303);
    const [application]=read().expertPayouts;
    assert.equal(read().expertPayouts.length,1);
    assert.equal(application.owner,expert.id);
    assert.equal(application.submission.amount,350100);
    const pending=await request(plan,null,cookie);
    assert.match(pending.html,/На проверке/);
    assert.match(pending.html,/Семинар &lt;итоги&gt;/);
    assert.match(pending.html,new RegExp('/finance/contractors/'+expert.id+'/'));
    const statusForm={expert:application.id,period:'2025-01'};
    assert.equal((await request(plan,{...statusForm,action:'expert-paid'},cookie)).status,400);
    assert.equal((await request(plan,{...statusForm,action:'expert-approve'},cookie)).status,303);
    assert.equal((await request(plan,{...statusForm,action:'expert-paid'},cookie)).status,303);
    assert.equal((await request(plan,{...statusForm,action:'expert-paid'},cookie)).status,400);
    assert.match((await request(plan,null,cookie)).html,/Оплачено<\/h2><strong>3\s501,00/);

    const nextFields=fields.map(([name,value],index)=>[name,index===0?'Другой вебинар':value]);
    assert.equal((await request(link,[...nextFields,matching])).status,303);
    assert.equal(read().expertPayouts.length,2);
    assert.equal((await request(plan,{...profile,email:'duplicate@example.test'},cookie)).status,303);
    const ambiguous=await request(link,[...nextFields,matching]);
    assert.equal(ambiguous.status,400);
    assert.match(ambiguous.html,/Не удалось однозначно найти профиль/);
    assert.doesNotMatch(ambiguous.html,/duplicate@example.test/);
  } finally {
    database?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
