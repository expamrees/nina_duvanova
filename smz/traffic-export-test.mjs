import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,copyFileSync,readdirSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const root=mkdtempSync(join(tmpdir(),'traffic-export-'));
const source=new URL('./',import.meta.url);
for(const file of readdirSync(source).filter(f=>f.endsWith('.mjs')))
  copyFileSync(new URL(file,source),join(root,file));
process.env.SMZ_DATA_DIR=root;
writeFileSync(join(root,'getcourse.local.json'),JSON.stringify({
  base:'https://example.getcourse.ru',key:'test'.repeat(4),salt:'test'.repeat(9)
}));
const load=file=>import(pathToFileURL(join(root,file)).href);
const {db,change}=await load('store.mjs');
after(()=>{db.close();rmSync(root,{recursive:true,force:true})});
const {gcCsv,gcDownload,requestGcExport}=await load('getcourse.mjs');
const {render}=await load('view.mjs');
const user={id:'a',name:'Test',active:true,password:true,role:'staff',advertiser:true,getcourseExport:true};
const period={from:'2025-01-01',to:'2025-01-02',kind:'orders'};
const legs='Лёгкие ноги без боли: ТКС протокол 15 минут';
const feet='Здоровые стопы ЛАЙТ + 30 дней в клубе';
const tag='[БГН] Мини-курсы';
test('exact offers, dates, duplicates, paid flag, old jobs and privacy',()=>{
  const fields=['ID заказа','ID пользователя','Состав заказа','Теги предложений','Дата создания','Дата оплаты','Статус','Оплачено','Оплачен','Email','utm_source','utm_medium','utm_campaign','utm_content','utm_term'];
  const row=(id,name,t,paid='Да')=>[id,'123',name,t,period.from,period.to,'','1990',paid,'hidden@example.test','','','','',''];
  const items=[row(1,feet,'tunnel-v2_zdst,'+tag),row(2,legs,tag),row(2,legs,tag),row(3,legs,'other'),row(4,legs+' + клуб',tag),row(5,legs,tag,'Нет')];
  const csv=params=>gcCsv({fields,items},{owner:user.id,...period,...params},'test');
  assert.equal(csv({}).rows,1);
  assert.ok(!csv({}).bytes.toString().includes(legs));
  const result=csv({product:'healthy-legs'});
  assert.equal(result.rows,2);
  assert.ok(result.bytes.toString().includes(legs));
  assert.doesNotMatch(result.bytes.toString(),/hidden@|Здоровые стопы/);
  assert.equal(csv({product:'healthy-legs',kind:'paid',from:period.to}).rows,1);
  assert.equal(csv({product:'healthy-legs',kind:'paid',to:period.from}).rows,0);
  assert.throws(()=>csv({product:'other'}));
});
test('queue, interface, downloads and access',()=>{
  const state={users:[user],cases:[],alerts:[]};
  const request=(product,person=user)=>requestGcExport(state,person,{...period,product});
  assert.ok(request('other'));
  assert.ok(request('healthy-legs',{...user,getcourseExport:false}));
  assert.equal(request(),null);
  delete state.gcExports[0].product;
  assert.equal(request('healthy-feet'),null);
  assert.equal(request('healthy-legs'),null);
  assert.equal(request('healthy-legs'),null);
  assert.equal(state.gcExports.length,2);
  const html=render(state,user,new URLSearchParams('tab=gc'),'');
  assert.match(html,/value="healthy-legs"/);
  assert.ok(html.split(legs).length>=3);
  const job=state.gcExports[1];
  Object.assign(job,{status:'ready',expires:Date.now()+60000});
  change(s=>Object.assign(s,state));
  db.prepare('INSERT INTO files VALUES (?,?)').run(job.id,Buffer.from('test'));
  assert.equal(gcDownload({...user,id:'b'},job.id),null);
  assert.equal(gcDownload(user,job.id).name,'healthy-legs-orders-2025-01-01_2025-01-02.csv');
});
