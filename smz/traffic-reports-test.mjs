import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {fileURLToPath} from 'node:url';
import test from 'node:test';

test('traffic reports by funnel, access, revisions and settlements',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'traffic-reports-'));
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
    const {trafficCommissionPlan}=await import('./store.mjs');
    const {payoutRows,batchKey}=await import('./payment-plan.mjs');
    const period='2025-03',week='2025-03-03',month='/traffic/monthly/?period='+period;
    const weekUrl='/traffic/weekly/?period='+week;
    const plan='/finance/?period='+period;
    change(state=>{
      for(const id of ['one','two']){
        state.users.push({...state.users[0],id,name:id,role:'staff',advertiser:true,trafficAccess:true,
          getcourseExport:false,canPreview:false,email:id+'@example.test'});
      }
    });
    async function signIn(id){
      const res=await request('/',{action:'login',email:id+'@example.test',password:env.SMZ_ADMIN_PASSWORD});
      return res.headers['Set-Cookie'].split(';')[0];
    }
    const a=await signIn('one'),b=await signIn('two');
    const entry={action:'ad-report',period,revision:'new',reportFormat:'2',feeMode:'split',description:'First team',
      'healthy-feet.activity':'on','healthy-feet.net':'30 000,00','healthy-feet.payments':'30','healthy-feet.revenue':'60000','healthy-feet.commission':'3000',
      'healthy-legs.activity':'on','healthy-legs.net':'20000','healthy-legs.payments':'10','healthy-legs.revenue':'30000','healthy-legs.commission':'2000'};
    const weekly={...entry,action:'ad-weekly-report',period:week,'healthy-feet.commission':'0'};
    const submit=async(url,input,who,expected=303)=>{
      const r=await request(url,input,who);
      assert.equal(r.status,expected,r.html.match(/role="status">([^<]+)/)?.[1]||r.html.slice(-250));
      return r;
    };
    const get=async(url,who)=>(await request(url,null,who)).html;
    const commission=()=>trafficCommissionPlan(read(),period).find(t=>t.owner==='one');
    const due=()=>payoutRows(read(),period,trafficCommissionPlan(read(),period)).find(r=>r.key==='ad-one');
    const mark=()=>({action:'ad-paid',period,owner:'one',version:commission().version});
    assert.match(await get(weekUrl,a),/healthy-legs.activity/);
    assert.match(await get(month,a),/service-components.js/);
    await submit(weekUrl,{...weekly,period:'2025-03-04'},a,400);
    await submit(weekUrl,{...weekly,user:'two'},a,400);
    await submit(weekUrl,weekly,a);
    assert.equal(commission().remaining,200000);
    await submit(month,mark(),a,400);
    await submit(month,mark(),cookie);
    assert.equal(commission().remaining,0);
    for(const invalid of [{'healthy-legs.net':'-1'},{'healthy-legs.payments':'0'},{'healthy-legs.activity':'off'},{'other.net':'1'},{'healthy-legs.activity':''},{period:'2099-12'},{feeMode:'shared',sharedFee:'200'}]){
      await submit(month,{...entry,...invalid},a,400);
    }
    assert.equal(read().adReports?.length||0,0);
    await submit(month,entry,a);
    await submit(month,entry,a,400);
    assert.deepEqual([commission().commission,commission().paid,commission().remaining],[500000,200000,300000]);
    assert.equal(due().amount,300000);
    assert.match(await get(month,a),/63,6/);
    assert.doesNotMatch(await get(month,b),/First team/);
    const oldPayment=mark();
    await submit(plan,{action:'plan-stage',op:'prepare',period,target:due().key,version:due().version},cookie);
    const oldBatch=batchKey([due()]);
    assert.equal(due().stage,'prepared');
    const original=commission().report;
    await submit(month,{...entry,revision:'1',user:'one',description:'Revised','healthy-legs.net':'20000,45'},cookie);
    assert.equal(due().stage,'ready');
    assert.equal(commission().report.id,original.id);
    assert.equal(commission().report.net,5000045);
    assert.deepEqual(commission().report.history[0],original);
    await submit(month,oldPayment,cookie,400);
    await submit(plan,{action:'plan-stage',op:'bulk',period,version:oldBatch,date:'2025-03-31',confirmed:'on'},cookie,400);
    await submit(month,{...entry,revision:'1'},a,400);
    await submit(month,{...entry,description:'Old form',reportFormat:''},a,400);
    assert.equal(commission().report.description,'Revised');
    const shared={...entry,feeMode:'shared',sharedFee:'5000',description:'Second team'};
    delete shared['healthy-feet.commission'];delete shared['healthy-legs.commission'];
    await submit(month,shared,b);
    assert.equal(read().adReports[1].funnels[0].commission,null);
    assert.equal(read().adReports[1].commission,500000);
    const filtered=await get(month+'&funnel=healthy-legs',cookie);
    assert.match(filtered,/без распределения/);
    assert.doesNotMatch(filtered,/Отметить оплату/);
    assert.match(await get(month,cookie),/Внесено администратором/);
    await submit(month,mark(),cookie);
    assert.equal(commission().paid,500000);
    assert.equal(commission().remaining,0);
    await submit(month,{...entry,revision:'2'},a,400);
    const zero={...entry,revision:'1','healthy-feet.activity':'off','healthy-legs.activity':'off'};
    for(const k of Object.keys(zero))if(k.includes('.')&&!k.endsWith('activity'))delete zero[k];
    await submit(month,zero,b);
    assert.equal(read().adReports[1].commission,0);
    const legacy={owner:'two',id:'legacy',period:'2025-02',net:1000,gross:1200,description:'Past'};
    change(s=>s.adReports.push(legacy));
    const previous='/traffic/monthly/?period=2025-02';
    assert.match(await get(previous+'&funnel=legacy',cookie),/Past/);
    assert.deepEqual(read().adReports.at(-1),legacy);
    const convert={...entry,period:'2025-02',revision:'legacy'};
    await submit(previous,convert,b,400);
    await submit(previous,{...convert,convert:'on'},b);
    assert.equal(read().adReports.at(-1).id,'legacy');
    assert.deepEqual(read().adReports.at(-1).history,[legacy]);
    change(s=>s.adCommissionPayments.push({period,owner:'two',amount:50000}));
    assert.match(await get(month,cookie),/Требует сверки/);
    await submit(weekUrl,{...weekly,user:'two',period:'2024-12-30'},cookie);
    assert.equal(trafficCommissionPlan(read(),'2024-12')[0].commission,200000);
    assert.equal(trafficCommissionPlan(read(),'2025-01').length,0);
  } finally {
    if(database)(await import('./store.mjs')).originalsDb().close();
    database?.close();
    rmSync(directory,{recursive:true,force:true});
  }
});
