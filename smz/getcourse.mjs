import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { change, db, read } from './store.mjs';
import { canTraffic } from './panel.mjs';
import {clubAllowed,clubRows,currentClubMonth,previousClubMonth,queueClubMonth,clubDailySlot,queueClubHistory,clubHistorySlot} from './club.mjs';
import {businessScope,analyticsAllowed,businessKinds,queueBusiness,queueBusinessHistory,normalizeBusiness} from './analytics.mjs';
import {analyticsMetadata,publishAnalytics} from './analytics-data.mjs';

export const gcOffer='Здоровые стопы ЛАЙТ + 30 дней в клубе';
export const gcProducts=[
  {id:'healthy-feet',name:gcOffer,tag:'tunnel-v2_zdst'},
  {id:'healthy-legs',name:'Лёгкие ноги без боли: ТКС протокол 15 минут',tag:'[БГН] Мини-курсы'}
];
export const gcProduct=({product='healthy-feet'})=>gcProducts.find(item=>item.id===product);
const day=86400000;
const wait=90000;
const auditLimit=10000;

function config() {
  try {
    const value=JSON.parse(readFileSync(new URL('./getcourse.local.json',import.meta.url),'utf8'));
    if(/^https:\/\/[a-z0-9-]+\.getcourse\.ru$/i.test(value.base)&&typeof value.key==='string'&&value.key.length>10&&typeof value.salt==='string'&&value.salt.length>=32) return value;
  } catch {}
  return null;
}

export const gcConfigured=()=>Boolean(config());
export function gcPaused() {
  try {readFileSync(new URL('./getcourse.local.json.paused',import.meta.url));return !gcConfigured();} catch {return false;}
}
export const gcAllowed=user=>Boolean(user?.active&&user.password&&canTraffic(user)&&
  (user.role==='admin'||(user.role==='staff'&&user.advertiser&&user.getcourseExport)));
const owns=(user,job)=>gcAllowed(user)&&(user.role==='admin'||user.id===job.owner);
const jobAllowed=(user,job)=>businessScope(job)?analyticsAllowed(user):['club','club-history'].includes(job.scope)?clubAllowed(user):gcAllowed(user);
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;

export function requestGcExport(state,user,{from,to,kind,product='healthy-feet'}) {
  if(!gcAllowed(user)||!gcConfigured()) return 'Выгрузки GetCourse недоступны';
  if(!gcProduct({product})) return 'Выберите продукт из списка';
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'}).format();
  if(!['orders','paid'].includes(kind)||!validDate(from)||!validDate(to)||from>to||to>today||Date.parse(to)-Date.parse(from)>=31*day)
    return 'Выберите период до 31 дня, без будущих дат';
  const jobs=state.gcExports||=[];
  if(jobs.some(job=>job.owner===user.id&&job.from===from&&job.to===to&&job.kind===kind&&gcProduct(job)?.id===product&&['queued','polling'].includes(job.status))) return null;
  if(jobs.filter(job=>job.owner===user.id&&['queued','polling'].includes(job.status)).length>=2||
    jobs.filter(job=>['queued','polling'].includes(job.status)).length>=12) return 'Слишком много активных выгрузок. Дождитесь готовности';
  jobs.push({id:randomUUID(),owner:user.id,ownerName:user.name,from,to,kind,product,status:'queued',created:Date.now(),downloads:0});
  return null;
}

function csvCell(value) {
  const text=String(value??'');
  return '"'+(/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(text)?"'":'')+text.replaceAll('"','""')+'"';
}

export function gcCsv(result,job,salt) {
  const offer=gcProduct(job);
  if(!offer) throw new Error('Unknown traffic product');
  const {fields,items}=result;
  if(!Array.isArray(fields)||!Array.isArray(items)) throw new Error('Unexpected export schema');
  const index=name=>fields.indexOf(name);
  const columns=['ID заказа','ID пользователя','Состав заказа','Теги предложений','Дата создания','Дата оплаты','Статус','Оплачено','Оплачен'];
  if(columns.some(name=>index(name)<0)) throw new Error('Missing required columns');
  const tags=['utm_source','utm_medium','utm_campaign','utm_content','utm_term'];
  const tagIndexes=tags.map(name=>fields.lastIndexOf(name));
  if(tagIndexes.some(value=>value<0)) throw new Error('Missing UTM columns');
  const lines=[['Заказ','Клиент','Предложение','Дата заказа','Дата оплаты','Статус','Сумма оплаты, ₽',...tags,'Разметка']];
  const seen=new Set();
  const pseudonym=(kind,value)=>value?createHmac('sha256',salt).update(job.owner+':'+kind+':'+value).digest('hex').slice(0,24):'';
  for(const row of items) {
    const get=name=>String(row[index(name)]??'').trim();
    const id=get('ID заказа');
    if(!id||seen.has(id)||get('Состав заказа')!==offer.name||!get('Теги предложений').split(',').map(value=>value.trim()).includes(offer.tag)) continue;
    const date=get(job.kind==='paid'?'Дата оплаты':'Дата создания').slice(0,10);
    if(!validDate(date)||date<job.from||date>job.to) continue;
    if(job.kind==='paid'&&(!['да','1','true'].includes(get('Оплачен').toLowerCase())||!/^\d+(?:[.,]\d{1,2})?$/.test(get('Оплачено'))||Number(get('Оплачено').replace(',','.'))<=0)) continue;
    seen.add(id);
    const utm=tags.map((name,i)=>String(row[index('gc_system_deal_'+name)]??'').trim()||String(row[tagIndexes[i]]??'').trim());
    const amount=get('Оплачено');
    lines.push([pseudonym('order',id),pseudonym('user',get('ID пользователя')),offer.name,get('Дата создания'),get('Дата оплаты'),
      get('Статус'),/^\d+(?:[.,]\d{1,2})?$/.test(amount)?amount.replace('.',','):'',...utm,utm.some(Boolean)?'Есть метки':'Без меток']);
  }
  return {bytes:Buffer.from('\uFEFF'+lines.map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n'),rows:seen.size};
}

let running=false;
const responseLimit=8*1024*1024;
class OversizedExport extends Error {}
export async function readBoundedJson(response,limit=responseLimit) {
  if(Number(response.headers.get('content-length'))>limit) {
    await response.body?.cancel();
    throw new OversizedExport();
  }
  const chunks=[];
  let bytes=0;
  for await(const chunk of response.body) {
    bytes+=chunk.byteLength;
    if(bytes>limit)throw new OversizedExport();
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks,bytes).toString('utf8'));
}
async function api(settings,path,params={},timeout=20000) {
  const url=new URL('/pl/api/account/'+path,settings.base);
  url.search=new URLSearchParams({...params,key:settings.key}).toString();
  const res=await fetch(url,{signal:AbortSignal.timeout(timeout),redirect:'error'});
  if(!res.ok) throw new Error('GetCourse HTTP error');
  return readBoundedJson(res);
}

db.exec('CREATE TABLE IF NOT EXISTS gc_export_staging(job TEXT,id TEXT,json TEXT NOT NULL,PRIMARY KEY(job,id))');
db.exec('CREATE TABLE IF NOT EXISTS gc_worker_status(id INTEGER PRIMARY KEY,phase TEXT NOT NULL,updated INTEGER NOT NULL,job TEXT)');
const writeWorkerStatus=db.prepare('INSERT INTO gc_worker_status VALUES(1,?,?,?) ON CONFLICT(id) DO UPDATE SET phase=excluded.phase,updated=excluded.updated,job=excluded.job');
export const setGcWorkerStatus=(phase,job=null)=>writeWorkerStatus.run(phase,Date.now(),job);
export const gcWorkerStatus=()=>db.prepare('SELECT phase,updated,job FROM gc_worker_status WHERE id=1').get();
const isClub=job=>['club','club-history'].includes(job.scope);
const canSplit=job=>businessScope(job)||isClub(job);
const isBackground=job=>Boolean(job.historyMonth||job.scope==='club-history');
const queuePriority=job=>businessScope(job)&&!job.historyMonth&&!job.changes?0:
  isBackground(job)?3:job.changes?2:1;
const moscowHour=now=>Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',hour:'2-digit',hourCycle:'h23'}).format(now));
export function upgradeBusinessQueue() {
  change(state=>{
    for(const job of state.gcExports||[]) {
      if(!businessScope(job)||!job.full)continue;
      if(job.status==='queued') {
        job.status='superseded';
        db.prepare('DELETE FROM gc_export_staging WHERE job=?').run(job.id);
        delete job.ranges;
      } else if(job.status==='polling')job.superseded=true;
    }
  });
}
const dateAfter=(date,offset)=>new Date(Date.parse(date)+offset*day).toISOString().slice(0,10);
const emptyExport=data=>[data.error,data.error_message,data.message,data.info?.error,data.info?.error_message,data.info?.message].some(value=>
  typeof value==='string'&&/^файл не\s+создан,\s*попробуйте другой фильтр[.!]?$/iu.test(value.trim()));
function requeueRange(current) {
  current.status='queued';
  current.next=0;
  current.failures=0;
  delete current.exportId;
}
function splitRange(current) {
  const [from,to]=current.ranges?.[0]||[current.from,current.to];
  const distance=Math.round((Date.parse(to)-Date.parse(from))/day);
  if(!(distance>0))return false;
  const midpoint=Math.floor(distance/2);
  current.ranges=[[from,dateAfter(from,midpoint)],[dateAfter(from,midpoint+1),to],...(current.ranges?.slice(1)||[])];
  requeueRange(current);
  return true;
}
function collectRows(job,current,rows) {
  if(!current.ranges)return rows;
  const insert=db.prepare('INSERT INTO gc_export_staging VALUES(?,?,?) ON CONFLICT(job,id) DO UPDATE SET json=excluded.json');
  for(const row of rows)insert.run(job.id,row.id,JSON.stringify(row));
  current.ranges.shift();
  if(current.ranges.length){requeueRange(current);return null;}
  return (function* () {
    for(const row of db.prepare('SELECT json FROM gc_export_staging WHERE job=?').iterate(job.id))yield JSON.parse(row.json);
  })();
}

export async function tickGcExports(progress=()=>{}) {
  if(running) return;
  const now=Date.now();
  const settings=config();
  const state=read();
  const night=moscowHour(now)<8;
  if(settings&&state.users.some(user=>clubAllowed(user))&&
    clubDailySlot(now)&&state.clubDailyScheduledSlot!==clubDailySlot(now)) {
    change(state=>{
      const owner=state.users.find(user=>user.canPreview&&clubAllowed(user))||state.users.find(clubAllowed);
      const period=currentClubMonth();
      queueClubMonth(state,owner,period);
      const previous=previousClubMonth(period);
      if(!state.clubSnapshots?.[previous])queueClubMonth(state,owner,previous);
      state.clubLastScheduled=now;
      state.clubDailyScheduledSlot=clubDailySlot(now);
    });
  }
  if(settings&&night&&!state.clubHistory&&state.users.some(clubAllowed)&&state.clubHistoryScheduledSlot!==clubHistorySlot()) {
    change(state=>queueClubHistory(state,state.users.find(user=>user.canPreview&&clubAllowed(user))||state.users.find(clubAllowed)));
  }
  const meta=settings?analyticsMetadata():{};
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'}).format(now);
  const needsCurrent=businessKinds.some(kind=>!(meta[kind]?.currentThrough||'').startsWith(today.slice(0,7)));
  const needsDaily=clubDailySlot(now)&&state.businessDailySlot!==clubDailySlot(now);
  const needsBootstrap=needsCurrent&&state.businessBootstrapDay!==today&&
    !businessKinds.every(kind=>(state.gcExports||[]).some(job=>job.businessKind===kind&&!job.full&&!job.changes&&!job.historyMonth&&job.created>=now-day));
  if(settings&&state.users.some(analyticsAllowed)&&(needsBootstrap||needsDaily||
    night&&!needsCurrent&&businessKinds.some(kind=>!meta[kind]?.historyComplete)&&!(state.gcExports||[]).some(job=>job.historyMonth&&['queued','polling'].includes(job.status))))change(current=>{
    const owner=current.users.find(user=>user.canPreview&&analyticsAllowed(user))||current.users.find(analyticsAllowed);
    if(needsBootstrap||needsDaily) {
      queueBusiness(current,owner,{metadata:meta});
      if(needsBootstrap)current.businessBootstrapDay=today;
    } else queueBusinessHistory(current,owner,meta,today,now);
  });
  const jobs=read().gcExports||[];
  if(!jobs.some(job=>['queued','polling'].includes(job.status)||(job.status==='ready'&&job.expires<=now))) return;
  running=true;
  try {
    const job=change(state=>{
      const jobs=state.gcExports||=[];
      for(const entry of jobs) {
        if(entry.status==='ready'&&entry.expires<=now) {
          db.prepare('DELETE FROM files WHERE id=?').run(entry.id);
          entry.status='expired';
        } else if(['queued','polling'].includes(entry.status)&&!jobAllowed(state.users.find(user=>user.id===entry.owner),entry)) entry.status='revoked';
        else if(entry.status==='polling'&&(entry.pollStarted||entry.created)<now-day) entry.status='failed';
        if(entry.ranges&&['failed','revoked'].includes(entry.status)){
          db.prepare('DELETE FROM gc_export_staging WHERE job=?').run(entry.id);
          delete entry.ranges;
        }
      }
      if(jobs.length>auditLimit) state.gcExports=jobs.filter((entry,index)=>
        index>=jobs.length-auditLimit||['ready','queued','polling'].includes(entry.status));
      const next=jobs.find(entry=>entry.status==='polling')||jobs
        .filter(entry=>entry.status==='queued'&&!(entry.next>now)&&(!isBackground(entry)||night||entry.manual))
        .sort((a,b)=>queuePriority(a)-queuePriority(b))[0];
      if(!settings||!next||next.next>now) return null;
      const calls=(state.gcRequests||[]).filter(time=>time>now-2*3600000);
      if(calls.length>=60||next.status==='queued'&&isBackground(next)&&calls.length>=42) return null;
      state.gcRequests=[...calls,now];
      next.next=now+wait;
      return next;
    });
    if(!job) return;
    let result,exportId;
    const starting=job.status==='queued';
    const [from,to]=job.ranges?.[0]||[job.from,job.to];
    try {
      progress(starting?'requesting':'downloading',job.id);
      if(starting) {
        const field=job.changes?'status_changed_at':job.kind==='paid'?'payed_at':'created_at';
        const endpoint=businessScope(job)?({orders:'deals',payments:'payments',users:'users'})[job.businessKind]:'deals';
        const data=await api(settings,endpoint,{[field+'[from]']:from,[field+'[to]']:to,...(job.kind==='paid'?{status:'payed'}:{})});
        exportId=String(data.info?.export_id??data.export_id??'');
        if(emptyExport(data)&&canSplit(job))result={rows:[]};
        else if(!/^\d+$/.test(exportId)) throw new Error('GetCourse export not started');
      } else {
        const data=await api(settings,'exports/'+job.exportId,{},businessScope(job)?120000:20000);
        const payload=data.info??data;
        if(emptyExport(data)&&canSplit(job))result={rows:[]};
        else if(Array.isArray(payload.fields)&&Array.isArray(payload.items)) {
          if(businessScope(job)) {
            const normalized=normalizeBusiness(job.businessKind,payload);
            if(normalized.rejected)throw new Error('Analytics rows require review');
            result={rows:normalized.rows};
          } else result=isClub(job)?{rows:clubRows(payload)}:gcCsv(payload,job,settings.salt);
        }
      }
      if(result)progress('saving',job.id);
      change(state=>{
        const current=state.gcExports.find(entry=>entry.id===job.id);
        if(!current||!['queued','polling'].includes(current.status)) return;
        if(!jobAllowed(state.users.find(user=>user.id===job.owner),job)) {
          current.status='revoked';
          db.prepare('DELETE FROM gc_export_staging WHERE job=?').run(job.id);
          return;
        }
        if(exportId) Object.assign(current,{exportId,status:'polling',pollStarted:Date.now(),failures:0});
        if(result) {
          if(current.superseded) {
            current.status='superseded';
            db.prepare('DELETE FROM gc_export_staging WHERE job=?').run(job.id);
            delete current.ranges;
            return;
          }
          const rows=canSplit(job)?collectRows(job,current,result.rows):null;
          if(canSplit(job)&&!rows)return;
          if(businessScope(job)) {
            const count=publishAnalytics(job.businessKind,rows,job);
            Object.assign(current,{status:'ready',rows:count,completed:Date.now()});
          } else if(isClub(job)) {
            const club=[...rows];
            if(job.scope==='club-history') {
              state.clubHistory={rows:club,syncedAt:Date.now(),exportId:job.exportId,from:job.from,to:job.to};
            } else {
            state.clubSnapshots||={};
            state.clubSnapshots[job.period]={rows:club.filter(row=>row.date.startsWith(job.period+'-')),syncedAt:Date.now(),exportId:job.exportId};
            }
            Object.assign(current,{status:'ready',rows:club.length,completed:Date.now()});
          } else {
            db.prepare('INSERT INTO files VALUES (?,?)').run(current.id,result.bytes);
            Object.assign(current,{status:'ready',rows:result.rows,completed:Date.now(),expires:Date.now()+7*day});
          }
          if(current.ranges){db.prepare('DELETE FROM gc_export_staging WHERE job=?').run(job.id);delete current.ranges;}
        }
      });
    } catch(error) {
      change(state=>{
        const current=state.gcExports.find(entry=>entry.id===job.id);
        if(!current||!['queued','polling'].includes(current.status)) return;
        if(error instanceof OversizedExport) {
          if(current.superseded){
            current.status='superseded';
            db.prepare('DELETE FROM gc_export_staging WHERE job=?').run(job.id);
            delete current.ranges;
            return;
          }
          if(!canSplit(job)||!splitRange(current)) {
            current.status='failed';current.failure='response-too-large';
            db.prepare('DELETE FROM gc_export_staging WHERE job=?').run(job.id);
          }
          return;
        }
        current.failures=(current.failures||0)+1;
        if(current.failures>=3) {
          current.status='failed';
          current.failedAt=Date.now();
          db.prepare('DELETE FROM gc_export_staging WHERE job=?').run(job.id);
        }
      });
    }
  } finally {
    running=false;
  }
}

export function gcDownload(user,id) {
  if(!gcAllowed(user)) return null;
  return change(state=>{
    const job=(state.gcExports||[]).find(entry=>entry.id===id);
    if(!job||!gcProduct(job)||businessScope(job)||['club','club-history'].includes(job.scope)||!owns(user,job)||job.status!=='ready'||job.expires<=Date.now()||!gcAllowed(state.users.find(person=>person.id===job.owner))) return null;
    const data=db.prepare('SELECT bytes FROM files WHERE id=?').get(id);
    if(!data) return null;
    job.downloads++;
    job.lastDownload=Date.now();
    job.lastDownloader=user.name;
    return {name:gcProduct(job).id+'-'+job.kind+'-'+job.from+'_'+job.to+'.csv',bytes:Buffer.from(data.bytes)};
  });
}
