import {randomUUID} from 'node:crypto';
import {canAnalytics} from './panel.mjs';

const knownCodes=['V1','V4','V5','V5A','V5R','V6','V7','V8'];
export const clubSyncInterval=24*60*60*1000;
export function clubDailySlot(now=Date.now()) {
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'}).format(new Date(now));
  return now>=Date.parse(date+'T12:00:00+03:00')?date:null;
}
export function nextClubDailySync(now=Date.now(),lastSlot) {
  const date=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'}).format(new Date(now));
  const noon=Date.parse(date+'T12:00:00+03:00');
  return now<noon||lastSlot!==date?noon:noon+clubSyncInterval;
}
export const clubToday=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'}).format();
export function clubHistorySlot(date=clubToday()) {
  const day=Number(date.slice(8));
  return date.slice(0,7)+'-'+String([1,8,15,22].filter(value=>value<=day).at(-1)).padStart(2,'0');
}
export function nextClubHistorySlot(date=clubToday()) {
  const next=[1,8,15,22].find(day=>day>Number(date.slice(8)));
  if(next)return date.slice(0,7)+'-'+String(next).padStart(2,'0');
  return new Date(Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7)),1)).toISOString().slice(0,10);
}
export function queueClubHistory(state,user,{manual=false}={}) {
  if(!clubAllowed(user))return 'Доступ к аналитике закрыт';
  const jobs=state.gcExports||=[];
  if(jobs.some(job=>job.scope==='club-history'&&['queued','polling'].includes(job.status)))return null;
  jobs.push({id:randomUUID(),scope:'club-history',owner:user.id,ownerName:user.name,kind:'paid',from:'2000-01-01',to:clubToday(),status:'queued',created:Date.now(),downloads:0,manual});
  state.clubHistoryScheduledSlot=clubHistorySlot();
  return null;
}
export const clubAllowed=user=>Boolean(user?.active&&user.password&&canAnalytics(user));
export const currentClubMonth=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).format();
export const validClubMonth=value=>/^\d{4}-(0[1-9]|1[0-2])$/.test(value)&&value<=currentClubMonth()&&value>='2000-01';
export function clubMonthRange(period) {
  const [year,month]=period.split('-').map(Number);
  return {from:period+'-01',to:period+'-'+new Date(Date.UTC(year,month,0)).getUTCDate()};
}
export function previousClubMonth(period) {
  const [year,month]=period.split('-').map(Number);
  return new Date(Date.UTC(year,month-2,1)).toISOString().slice(0,7);
}
export function queueClubMonth(state,user,period) {
  if(!clubAllowed(user)||!validClubMonth(period)) return 'Выберите текущий или прошедший месяц';
  const jobs=state.gcExports||=[];
  if(jobs.some(job=>job.scope==='club'&&job.period===period&&['queued','polling'].includes(job.status))) return null;
  jobs.push({id:randomUUID(),scope:'club',owner:user.id,ownerName:user.name,period,kind:'paid',
    ...clubMonthRange(period),status:'queued',created:Date.now(),downloads:0});
  return null;
}
export function clubRows(payload) {
  const {fields,items}=payload;
  if(!Array.isArray(fields)||!Array.isArray(items)) throw new Error('Unknown club export schema');
  const columns=['ID заказа','ID пользователя','Состав заказа','Дата оплаты','Оплачено','Оплачен'];
  if(columns.some(field=>!fields.includes(field))) throw new Error('Required club columns are missing');
  const index=name=>fields.indexOf(name);
  const rows=[],seen=new Set();
  for(const values of items) {
    const get=name=>String(values[index(name)]??'').trim();
    const offer=get('Состав заказа');
    const code=offer.match(/Клуб\s*«Женщина[-‑–]ДЗЕН»\.\s*Подписка[^,]*?\((V\d+[A-Z]*)\)/iu)?.[1]?.toUpperCase();
    if(!code) continue;
    const id=get('ID заказа'),userId=get('ID пользователя'),paidAt=get('Дата оплаты');
    const amount=get('Оплачено').replace(',','.');
    if(!id||!userId||seen.has(id)||!/^\d+(?:\.\d{1,2})?$/.test(amount)||
      !['да','1','true'].includes(get('Оплачен').toLowerCase())||Number(amount)<=0||
      !/^\d{4}-\d{2}-\d{2}(?:\s|T|$)/.test(paidAt)) continue;
    const date=paidAt.slice(0,10);
    if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date) continue;
    seen.add(id);
    rows.push({id,userId,name:get('Пользователь')||userId,offer,code,date,amount:Math.round(Number(amount)*100),
      mixed:offer.includes(',')});
  }
  return rows;
}
export function clubDuration(offer) {
  const segment=offer.match(/Клуб\s*«Женщина[-‑–]ДЗЕН»\.\s*Подписка[^,]*/iu)?.[0]||'';
  const days=[...segment.matchAll(/(?:^|\s)(\d+)\s*(?:дней|дня|день)(?=\s|$|[.)])/giu)].map(match=>Number(match[1]));
  return days.length===1&&days[0]>0&&days[0]<=3660?days[0]:null;
}
export function clubAccessEstimate(state,today=clubToday()) {
  const approved=new Set([...knownCodes,...(state.clubApprovedCodes||[])]);
  const merged=new Map((state.clubHistory?.rows||[]).map(row=>[row.id,row]));
  for(const [month,snapshot] of Object.entries(state.clubSnapshots||{})) {
    if(snapshot.syncedAt<(state.clubHistory?.syncedAt||0))continue;
    for(const [id,row] of merged)if(row.date.startsWith(month+'-'))merged.delete(id);
    for(const row of snapshot.rows)merged.set(row.id,row);
  }
  const people=new Map(),unknown=[];
  for(const row of [...merged.values()].filter(row=>approved.has(row.code)&&row.date<=today).sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id))) {
    const duration=clubDuration(row.offer);
    const person=people.get(row.userId)||{id:row.userId,name:row.name,orders:0,first:row.date,last:row.date,end:null,uncertain:false,codes:new Set()};
    person.orders++;person.last=row.date;person.codes.add(row.code);
    if(!duration){person.uncertain=true;unknown.push(row);}
    else {
      const end=new Date(Date.parse(row.date+'T00:00:00Z')+duration*86400000).toISOString().slice(0,10);
      if(!person.end||end>person.end)person.end=end;
    }
    people.set(row.userId,person);
  }
  const all=[...people.values()];
  return {people:all,unknown,active:all.filter(person=>person.end>today&&!person.uncertain),
    expired:all.filter(person=>person.end&&person.end<=today&&!person.uncertain),
    soon:all.filter(person=>!person.uncertain&&person.end>today&&person.end<=new Date(Date.parse(today+'T00:00:00Z')+7*86400000).toISOString().slice(0,10)),
    complete:Boolean(state.clubHistory),syncedAt:state.clubHistory?.syncedAt};
}
export function clubSummary(state,period) {
  const snapshot=state.clubSnapshots?.[period];
  const approved=new Set([...knownCodes,...(state.clubApprovedCodes||[])]);
  const candidates=(snapshot?.rows||[]).filter(row=>row.date.startsWith(period+'-'));
  const rows=candidates.filter(row=>approved.has(row.code));
  const pending=[...new Set(candidates.filter(row=>!approved.has(row.code)).map(row=>row.code))];
  const people=new Set(rows.map(row=>row.userId));
  const existing=new Set(Object.entries(state.clubSnapshots||{}).filter(([key])=>key<period)
    .flatMap(([,value])=>value.rows.filter(row=>approved.has(row.code)).map(row=>row.userId)));
  const days=new Date(Number(period.slice(0,4)),Number(period.slice(5)),0).getDate();
  const daily=Array.from({length:days},(_,index)=>{
    const date=period+'-'+String(index+1).padStart(2,'0');
    const orders=rows.filter(row=>row.date===date);
    return {date,people:new Set(orders.map(row=>row.userId)).size,orders:orders.length,
      amount:orders.reduce((sum,row)=>sum+(row.mixed?0:row.amount),0)};
  });
  return {snapshot,rows,pending,people:people.size,orders:rows.length,
    amount:rows.reduce((sum,row)=>sum+(row.mixed?0:row.amount),0),
    mixed:rows.filter(row=>row.mixed).length,
    mixedAmount:rows.reduce((sum,row)=>sum+(row.mixed?row.amount:0),0),
    seenBefore:[...people].filter(id=>existing.has(id)).length,daily};
}
