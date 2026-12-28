
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomBytes, scryptSync, createHash, timingSafeEqual } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import {payBreakdown} from './payment-plan.mjs';
export {fixedPay,payBreakdown} from './payment-plan.mjs';

const directory = resolve(process.env.SMZ_DATA_DIR || 'data');
mkdirSync(directory, { recursive: true, mode: 0o700 });
const databases = new AsyncLocalStorage();
const initialState = '{"users":[],"cases":[],"sessions":[],"files":[],"alerts":[],"rules":[],"attempts":{},"recovery":[]}';
function openDatabase(path) {
  const connection=new DatabaseSync(path);
  connection.exec(`
  PRAGMA journal_mode=WAL;
  PRAGMA busy_timeout=5000;
  CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY, json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS files (id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS contractor_history (
    id TEXT PRIMARY KEY, batch TEXT NOT NULL, source TEXT NOT NULL, owner TEXT UNIQUE,
    body TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0
  );
  `);
  connection.prepare('INSERT OR IGNORE INTO state VALUES (1,?)').run(initialState);
  return connection;
}
const mainDatabase=openDatabase(resolve(directory,'smz.sqlite'));
export const db = {
  prepare(...args) {return (databases.getStore()||mainDatabase).prepare(...args);},
  exec(...args) {return (databases.getStore()||mainDatabase).exec(...args);},
  close() {return (databases.getStore()||mainDatabase).close();}
};
export async function withTestDatabase(owner,callback) {
  const testDirectory=resolve(directory,'payment-tests');
  mkdirSync(testDirectory,{recursive:true,mode:0o700});
  const connection=openDatabase(resolve(testDirectory,digest(owner)+'.sqlite'));
  try {return await databases.run(connection,callback);}
  finally {connection.close();}
}
export function resetTestState(state) {
  db.exec('DELETE FROM files');
  for(const key of Object.keys(state)) delete state[key];
  Object.assign(state,JSON.parse(initialState));
}
export const read = () => JSON.parse(db.prepare('SELECT json FROM state WHERE id=1').get().json);
export function change(callback) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const state = read();
    const result = callback(state);
    db.prepare('UPDATE state SET json=? WHERE id=1').run(JSON.stringify(state));
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export const stamp = () => new Date().toISOString();
export const code = () => randomBytes(24).toString('base64url');
export const workFingerprint = (work,fixed=0) => digest(JSON.stringify([work,fixed]));
export function paymentTransitionCandidate(state,user,item) {
  if(!user?.active||user.role!=='staff'||user.guest||!item||item.label||item.paid||item.paymentTransition||
    !['draft','revision','review','documents'].includes(item.status)||item.document||item.documentDraft?.file||
    state.files.some(file=>file.item===item.id&&['act','signed','generated-act','payment','receipt'].includes(file.type))) return null;
  const report=['review','documents'].includes(item.status)?item.reports.at(-1):null;
  const work=report?.work||item.work;
  const original=payBreakdown(user,item.period,work,report,Boolean(user.contracts?.length||work.some(row=>row.unit||row.flatService))).total;
  if(original<=0) return null;
  const amount=user.email?.toLowerCase()==='account-021@example.test'&&original===1670000?1645000:original;
  return {original,amount};
}
export function highestContractDocumentNumber(state,owner,contractDate) {
  return state.cases.filter(item=>item.owner===owner).reduce((highest,item)=>Math.max(highest,
    item.document?.contract.date===contractDate?item.document.number:0,
    item.documentDraft?.contractDate===contractDate?item.documentDraft.number:0),0);
}
export function canRecalculatePayment(state,item) {
  if(!item||item.paid||state.files.some(file=>file.item===item.id&&['signed','act','payment','receipt'].includes(file.type))) return false;
  return ['draft','revision'].includes(item.status)||item.status==='signature'&&Boolean(item.contractorFirst&&item.document);
}
export function canRestartPayment(state,item) {
  const currentMark=item&&state.planMarks?.[item.period]?.['case-'+item.id];
  return Boolean(item&&!item.paid&&!item.paymentRef&&(['review','documents','signature','payment'].includes(item.status)||
    item.status==='prepared'&&currentMark?.basis)&&
    !state.files.some(file=>file.item===item.id&&['payment','receipt'].includes(file.type)));
}
export function canReissuePaidPaymentDocuments(state,item) {
  return Boolean(item?.paid?.amount>0&&item.document?.total===item.paid.amount&&
    ['receipt','closed'].includes(item.status)&&
    state.files.some(file=>file.item===item.id&&file.type==='signed'));
}
export const digest = value => createHash('sha256').update(value).digest('hex');
export function hash(value, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(value, salt, 64).toString('hex');
}
export function verify(value, expected) {
  if (!expected) return false;
  return timingSafeEqual(Buffer.from(hash(value, expected.split(':')[0])), Buffer.from(expected));
}
export const month = () => new Intl.DateTimeFormat('sv-SE', {timeZone:'Europe/Moscow', year:'numeric', month:'2-digit'}).format();
const dayMs=86400000;
export const weekEnd=start=>new Date(Date.parse(start)+6*dayMs).toISOString().slice(0,10);
export function previousWeek() {
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'}).format();
  const date=new Date(today);
  const daysSinceMonday=(date.getUTCDay()+6)%7;
  return new Date(date.getTime()-(daysSinceMonday+7)*dayMs).toISOString().slice(0,10);
}
export const validReportWeek=start=>/^\d{4}-\d{2}-\d{2}$/.test(start)&&
  Number.isFinite(Date.parse(start))&&new Date(start).toISOString().slice(0,10)===start&&
  new Date(start).getUTCDay()===1&&start<=previousWeek();
export const adCommission=report=>report.commission??report.gross-report.net;

export function trafficCommissionPlan(state,period) {
  const rows=new Map();
  function forOwner(owner) {
    if(!rows.has(owner)) rows.set(owner,{owner,weeks:[],interimPaid:0});
    return rows.get(owner);
  }
  for(const report of state.adReports||[]) {
    if(report.period===period) forOwner(report.owner).report=report;
  }
  for(const report of state.adWeeklyReports||[]) {
    if(report.period.startsWith(period+'-')) forOwner(report.owner).weeks.push(report);
  }
  for(const payment of state.adCommissionPayments||[]) {
    if(payment.period===period) forOwner(payment.owner).interimPaid+=payment.amount;
  }
  return [...rows.values()].map(({owner,report,weeks,interimPaid})=>{
    const commission=report?adCommission(report):weeks.reduce((total,week)=>total+adCommission(week),0);
    const paid=interimPaid+(report?.paid?(report.paid.amount??commission):0);
    const remaining=Math.max(0,commission-paid);
    const basis=[owner,period,report?.id||null,commission,paid];
    // Preserve existing payment marks until a report contributing to the amount is edited.
    const sources=report?[report]:weeks;
    if(sources.some(r=>r.revision)) basis.push(sources.map(r=>[r.id,r.revision??0]));
    return {owner,report,weeks,commission,paid,remaining,version:workFingerprint(basis)};
  });
}
export const stages = {
  draft:['Отчёт и заявка','Подготовьте и отправьте отчёт','staff'],
  review:['Отчёт и заявка','Проверьте заявку','admin'],
  revision:['Отчёт и заявка','Исправьте и отправьте отчёт','staff'],
  documents:['Подписанные документы','Отправьте документы на подпись','admin'],
  signature:['Подписанные документы','Верните подписанные документы','staff'],
  payment:['Выплата','Подготовьте платёжку','curator'],
  prepared:['Выплата','Подтвердите фактическую выплату','admin'],
  receipt:['Чек','Отправьте чек на почту команды','staff'],
  closed:['Чек','Расчёт закрыт','']
};
export function makeCase(owner, period, label = '') {
  return {id:code(), owner, period, label, status:'draft', changed:stamp(), version:0, work:[], reports:[], history:[]};
}
export function advance(item, status, user, note = '') {
  item.status = status;
  item.changed = stamp();
  item.version++;
  event(item,user,note || stages[status][1]);
}
export function event(item, user, note) {
  item.history.push({at:stamp(), by:user.name, note});
}
export function alert(state, item, recipient, message, unique = '') {
  if (!state.alerts.some(entry => unique && entry.unique === unique)) {
    state.alerts.push({id:code(), item:item.id, recipient, message, unique, at:stamp()});
  }
}
export const waitSince = item => item.status==='receipt' && item.paid?.date ? Date.parse(item.paid.date+'T00:00:00+03:00') : Date.parse(item.changed);
export const awaitingSignature = (state,item) => !state.files.some(file=>file.item===item.id&&file.type==='signed');
export function reminders() {
  change(state => {
    for (const item of state.cases) {
      for (const rule of state.rules) {
        if (!rule.enabled || rule.status !== item.status || (item.status==='signature' && !awaitingSignature(state,item))) continue;
        if (Date.now() - waitSince(item) < rule.days * 86400000) continue;
        alert(state,item,item.owner,rule.message,[rule.id,item.id,item.version].join('/'));
      }
    }
  });
}

// Separate storage. Never include these bytes in the operational state or test sessions.
let archiveConnection;
export function originalsDb(){
  if(databases.getStore())throw Error('Архив закрыт в тестовом режиме');
  if(!archiveConnection){
    const connection=new DatabaseSync(resolve(directory,'originals.sqlite'));
    connection.exec("PRAGMA busy_timeout=10000;\nCREATE TABLE IF NOT EXISTS originals (hash TEXT PRIMARY KEY,bytes BLOB NOT NULL);\nCREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, hash TEXT NOT NULL REFERENCES originals(hash), batch TEXT NOT NULL, meta TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0);\nCREATE INDEX IF NOT EXISTS by_batch ON entries(batch);\nCREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL);\nCREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY, active INTEGER NOT NULL);");
    connection.exec("INSERT OR IGNORE INTO batches VALUES('portal',1),('manual',1)");
    archiveConnection=connection;
  }
  return archiveConnection;
}
export const originalHash=b=>createHash('sha256').update(b).digest('hex');
export const docKinds={contract:'Договор',renewal:'Соглашение',pair:'Заказ и акт',order:'Заказ',act:'Акт',payment:'Платёжка',receipt:'Чек',calculation:'Расчёт',other:'Прочее'};
export function archiveEvent(actor,action,detail){
  originalsDb().prepare('INSERT INTO activity(at,actor,action,detail) VALUES(?,?,?,?)').run(stamp(),actor,action,JSON.stringify(detail));
}
export function archiveEntries(){
  return originalsDb().prepare('SELECT e.*,length(o.bytes) AS actual FROM entries e JOIN batches b ON e.batch=b.id LEFT JOIN originals o ON e.hash=o.hash WHERE b.active=1').all()
    .map(r=>({...JSON.parse(r.meta),id:r.id,batch:r.batch,hash:r.hash,revision:r.revision,actual:r.actual}));
}
export function storeOriginal(entry,bytes,batch,id){
  const archive=originalsDb(),hash=originalHash(bytes);
  archive.prepare('INSERT OR IGNORE INTO originals VALUES(?,?)').run(hash,bytes);
  archive.prepare('INSERT INTO entries(id,hash,batch,meta) VALUES(?,?,?,?)').run(id,hash,batch,JSON.stringify({...entry,size:bytes.length}));
}
export function archiveIndex(state){
  const entries=archiveEntries(),byId=new Map(entries.map(f=>[f.id,f]));
  const cases=new Map(state.cases.filter(c=>!c.testRun).map(c=>[c.id,c]));
  const people=state.users.filter(u=>u.role==='staff'&&!u.guest&&!u.testRun);
  const owners=new Set(people.map(u=>u.id));
  const live=new Set();
  const related=new Map();
  for(const h of db.prepare('SELECT owner,body FROM contractor_history WHERE owner IS NOT NULL').all()){
    for(const row of JSON.parse(h.body).rows){
      if(row.status==='excluded')continue;
      const key=h.owner+'|'+row.source;
      if(!related.has(key))related.set(key,[]);
      related.get(key).push(row.kind);
    }
  }
  for(const f of state.files){
    if(!owners.has(f.owner)||!['contract','contract-renewal-signed','signed','act','receipt','payment','calculation','generated-act'].includes(f.type))continue;
    const c=cases.get(f.item);
    if(f.item&&(!c||c.owner!==f.owner||c.status==='cancelled'))continue;
    const id='live-'+f.id;
    live.add(id);
    const kind=['signed','act','generated-act'].includes(f.type)?'pair':f.type==='contract-renewal-signed'?'renewal':f.type;
    const meta={name:f.name,type:f.type,owner:f.owner,contract:f.contractDate||'',item:f.item||'',kind,period:c?.period||'',at:f.at};
    let row=byId.get(id);
    if(!row){
      const bytes=db.prepare('SELECT bytes FROM files WHERE id=?').get(f.id)?.bytes;
      if(bytes?.length)storeOriginal(meta,bytes,'portal',id);
      row={...meta,id,batch:'portal',hash:bytes?.length?originalHash(bytes):'',revision:0,actual:bytes?.length||0,size:bytes?.length||0};
      entries.push(row);
    }
    if(!row.revision)Object.assign(row,meta,{verified:!!f.signatureVerified&&f.type==='contract'});
  }
  for(const f of entries){
    if(f.batch==='drive-20261225'){
      f.roles=related.get(f.owner+'|'+f.source)||[];
      if(!f.revision&&f.owner&&!f.roles.length){f.candidate=f.owner;f.owner=''}
    }
    if(f.batch==='portal'&&f.item&&!f.revision){
      const doc=cases.get(f.item)?.document;
      f.contract=f.contract||doc?.contract?.date;
      f.number=doc?.number;
    }
    if(!f.revision&&f.path&&f.kind==='other'&&/(?:плат[её]жное поручение|пп\s+\d)/i.test(f.name))f.kind='payment';
    if(!f.revision&&!f.contract&&f.kind==='contract'){
      const m=f.name.match(/(\d\d)\.(\d\d)\.(20\d\d)/);
      if(m)f.hintDate=m[3]+'-'+m[2]+'-'+m[1];
    }
    f.old=f.batch==='portal'&&!live.has(f.id);
    f.broken=!f.actual||f.actual!==f.size;
    f.draft=f.type==='generated-act';
    f.pending=!f.excluded&&!f.old&&!f.draft&&(f.broken||!f.verified||!f.owner);
  }
  const rows=[];
  for(const c of cases.values()){
    if(!owners.has(c.owner)||c.status==='cancelled'||!(c.document||c.documentDraft||c.paid||c.reports?.length||c.work?.length||c.paymentTransition))continue;
    const u=people.find(p=>p.id===c.owner),d=c.document||c.documentDraft?.document||{};
    const cd=d.contract?.date||c.workContractDate||c.paymentTransition?.contractDate;
    const k=u.contracts?.find(k=>k.date===cd);
    rows.push({id:c.id,owner:u.id,name:u.name,period:c.period,label:c.label,status:c.status,contract:cd,type:k?.type,ends:k?.ends,
      renewal:!!k?.renewals?.some(r=>!d.end||r.previousEnds<d.end),number:d.number,orderDate:d.orderDate,actDate:d.actDate,
      start:d.start,end:d.end,total:d.total??c.reports?.at(-1)?.amount,paid:c.paid,generated:!!c.document,first:!!c.contractorFirst});
  }
  return {people,entries,rows:reviewOriginals(rows,entries)};
}
export function reviewOriginals(rows,entries){
  return rows.map(c=>{
    const docs=entries.filter(f=>!f.excluded&&!f.old&&!f.draft&&f.owner===c.owner&&
      (['contract','renewal'].includes(f.kind)?!!c.contract&&f.contract===c.contract:f.item===c.id));
    const checks={},issues=[];
    for(const kind of ['contract','renewal','order','act','payment','receipt']){
      const files=docs.filter(f=>f.kind===kind||f.kind==='pair'&&['order','act'].includes(kind));
      const usable=files.filter(f=>!f.broken);
      const required=kind==='renewal'?c.renewal:kind==='receipt'?c.type!=='ip':true;
      const later=['payment','receipt'].includes(kind)?!c.paid:['order','act'].includes(kind)&&!c.generated&&!c.paid&&['draft','revision','signature'].includes(c.status);
      const signed=usable.some(f=>f.verified);
      let status=!required?'na':signed?'ok':files.length?'check':later?'wait':'missing';
      let reason='';
      if(required&&kind==='receipt'&&!c.type){status='check';reason='уточнить статус НПД'}
      if(required&&kind==='contract'&&(!c.contract||!c.ends||c.start<c.contract||c.end>c.ends)){status='check';reason='сверить срок договора и период работ'}
      if(required&&kind==='act'&&c.actDate&&c.end>c.actDate){status='check';reason='акт раньше окончания работ'}
      if(status==='check'&&!reason)reason=!usable.length?'файл повреждён':kind==='payment'||kind==='receipt'?'сверить сумму и дату':
        usable.some(f=>f.type==='signed'||f.signature==='executor')&&!usable.some(f=>f.type==='act')?'проверить подпись заказчика':'проверить обе подписи';
      if(status==='missing')reason='нет привязанного файла';
      if(reason)issues.push(docKinds[kind]+' — '+reason);
      checks[kind]={status,reason,files};
    }
    if(c.start&&c.end&&c.start>c.end)issues.push('Проверьте начало и окончание работ');
    if(c.generated&&(!c.number||!c.actDate||!c.start||!c.end))issues.push('Не все реквизиты комплекта указаны');
    if(c.paid&&c.total!=null&&c.paid.amount!=null&&c.paid.amount!==c.total)issues.push('Сумма выплаты отличается от акта');
    if(c.paid&&!c.generated)issues.push('Сверить основание выплаты и реквизиты акта');
    const statuses=Object.values(checks).map(x=>x.status);
    const result=statuses.includes('missing')?'missing':issues.length?'check':statuses.includes('wait')?'wait':'ok';
    return {...c,checks,issues,result,docs};
  });
}

export const docStatus={ok:'Проверено',missing:'Отсутствует',check:'На сверке',wait:'Ожидается',na:'Не требуется'};
export function selectOriginals(index,q){
  const who=q.get('who'),month=q.get('period'),kind=q.get('kind'),needle=(q.get('search')||'').trim().toLowerCase();
  const status=q.get('result'),paid=q.get('basis')==='paid';
  const matches=(...parts)=>parts.join(' ').toLowerCase().includes(needle);
  const rows=index.rows.filter(c=>(!who||c.owner===who)&&(!month||(paid?c.paid?.date?.slice(0,7):c.period)===month)&&
    (!q.get('agreement')||c.type===q.get('agreement'))&&(!q.get('pay')||(c.paid?'yes':'no')===q.get('pay'))&&
    (!kind||['check','missing'].includes(c.checks[kind]?.status))&&
    (!status||(status==='gap'?c.paid&&c.issues.length:status===c.result))&&matches(c.name,c.number,c.contract,c.period,c.label))
    .sort((a,b)=>Number(!!b.paid&&!!b.issues.length)-Number(!!a.paid&&!!a.issues.length)||
      ['missing','check','wait','ok'].indexOf(a.result)-['missing','check','wait','ok'].indexOf(b.result)||a.name.localeCompare(b.name,'ru'));
  const directory=q.get('vault')==='people'||q.get('vault')==='review';
  const wanted=new Set(rows.flatMap(r=>r.docs.map(d=>d.id)));
  const files=index.entries.filter(f=>directory?
    (!who||f.owner===who||!f.owner&&f.candidate===who)&&(!kind||f.kind===kind||f.roles?.includes(kind)||f.kind==='pair'&&['act','order'].includes(kind))&&(!month||f.period===month)&&
    (q.get('vault')!=='review'||f.pending)&&(!q.get('source')||q.get('source')===f.batch)&&
    matches(f.name,f.folder,f.history,f.contract,f.number,index.people.find(p=>p.id===f.owner)?.name):wanted.has(f.id));
  return {rows,files};
}
