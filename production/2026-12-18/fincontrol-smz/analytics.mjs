import {randomUUID} from 'node:crypto';
import {canAnalytics} from './panel.mjs';
import {clubToday,clubDailySlot,clubHistorySlot,clubMonthRange,previousClubMonth} from './club.mjs';

export const businessKinds=['orders','payments','users'];
export const businessScope=job=>/^business-(orders|payments|users)$/.test(job?.scope||'');
export const analyticsAllowed=user=>Boolean(user?.active&&user.password&&canAnalytics(user));
export const isoDate=value=>{
  const date=String(value??'').slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date?date:'';
};
export function cents(value) {
  const text=String(value??'').trim().replace(/[\s\u00a0\u202f]/g,'').replace(/(?:руб\.?|₽|RUB)$/iu,'').replace(',','.');
  if(!/^-?\d+(?:\.\d{1,2})?$/.test(text))return null;
  const result=Math.round(Number(text)*100);
  return Number.isSafeInteger(result)?result:null;
}
const utmNames=['source','medium','campaign','content','term'];
function schema(payload,required) {
  if(!Array.isArray(payload.fields)||!Array.isArray(payload.items)||required.some(key=>!payload.fields.includes(key)))throw new Error('Analytics export schema mismatch');
  return values=>(key,last=false)=>{
    const i=last?payload.fields.lastIndexOf(key):payload.fields.indexOf(key);
    return i<0?'':String(values[i]??'').trim();
  };
}
const utm=(get,prefix='',last=false)=>Object.fromEntries(utmNames.map(key=>[key,get(prefix+'utm_'+key,last).slice(0,250)]));
export function normalizeBusiness(kind,payload) {
  let read;
  if(kind==='orders')read=schema(payload,['ID заказа','Номер','ID пользователя','Дата создания','Состав заказа','Статус','Оплачено']);
  else if(kind==='payments')read=schema(payload,['Номер','Заказ','Дата создания','Тип','Статус','Сумма']);
  else if(kind==='users') {
    schema(payload,[]);
    const idKey=['ID пользователя','ID','id'].find(key=>payload.fields.includes(key));
    const dateKey=['Дата регистрации','Дата создания','Создан','Created at','created_at'].find(key=>payload.fields.includes(key));
    if(!idKey||!dateKey)throw new Error('User registration schema mismatch');
    const lookup=schema(payload,[]);read=values=>{const get=lookup(values);return key=>get(key==='__id'?idKey:key==='__date'?dateKey:key);};
  } else throw new Error('Unknown analytics kind');
  const rows=new Map();let rejected=0;
  for(const values of payload.items) {
    const get=read(values);
    let row;
    if(kind==='orders') {
      const id=get('ID заказа'),created=isoDate(get('Дата создания')),amount=cents(get('Оплачено'));
      if(!id||!created||amount===null||!get('ID пользователя')||(get('Валюта')&&!['RUB','RUR','руб.'].includes(get('Валюта')))){rejected++;continue;}
      const system=utm(get,'gc_system_deal_'),custom=utm(get,'',true);
      row={id,number:get('Номер'),userId:get('ID пользователя'),created,paid:isoDate(get('Дата оплаты')),registered:isoDate(get('Клиент: дата регистрации')),
        offer:get('Состав заказа').slice(0,2000),status:get('Статус'),paidAmount:amount,price:cents(get('Стоимость, RUB')),
        channel:system.source?system:custom,userUtm:utm(get,'user_'),free:['да','1','true'].includes(get('Бесплатный').toLowerCase())};
    } else if(kind==='payments') {
      const id=get('Номер'),created=isoDate(get('Дата создания')),amount=cents(get('Сумма'));
      if(!id||!created||amount===null||amount<0){rejected++;continue;}
      row={id,orderNumber:get('Заказ'),created,status:get('Статус'),type:get('Тип'),amount,fees:cents(get('Комиссии')),received:cents(get('Получено'))};
    } else {
      const id=get('__id'),registered=isoDate(get('__date'));
      if(!id||!registered){rejected++;continue;}
      const first=utm(get,'gc_system_user_'),saved=utm(get,'user_');
      row={id,registered,utm:first.source?first:saved.source?saved:utm(get,'',true)};
    }
    if(rows.has(row.id)&&JSON.stringify(rows.get(row.id))!==JSON.stringify(row))throw new Error('Conflicting duplicate analytics ID');
    rows.set(row.id,row);
  }
  if(payload.items.length&&rejected===payload.items.length)throw new Error('No valid analytics rows');
  return {rows:[...rows.values()],rejected};
}
export function queueBusiness(state,user,{full=false,manual=false,metadata={}}={}) {
  if(!analyticsAllowed(user))return 'Доступ к аналитике закрыт';
  const jobs=state.gcExports||=[];
  let blocked=false;
  for(const kind of businessKinds) {
    const pending=jobs.find(job=>job.scope==='business-'+kind&&!job.historyMonth&&!job.superseded&&['queued','polling'].includes(job.status));
    if(pending){if(full&&!pending.full)blocked=true;continue;}
    const monthStart=clubToday().slice(0,7)+'-01';
    const lastCurrent=metadata[kind]?.currentThrough;
    const from=full?'2000-01-01':lastCurrent&&lastCurrent<monthStart?lastCurrent:monthStart;
    jobs.push({id:randomUUID(),scope:'business-'+kind,businessKind:kind,owner:user.id,ownerName:user.name,kind:'orders',from,to:clubToday(),full,status:'queued',created:Date.now(),downloads:0});
    if(!full&&kind!=='users') {
      const fallback=new Date(Date.parse(clubToday())-7*86400000).toISOString().slice(0,10);
      const changedFrom=metadata[kind]?.changesThrough;
      jobs.push({id:randomUUID(),scope:'business-'+kind,businessKind:kind,owner:user.id,ownerName:user.name,kind:'orders',from:changedFrom&&changedFrom<fallback?changedFrom:fallback,to:clubToday(),full:false,changes:true,status:'queued',created:Date.now(),downloads:0});
    }
  }
  if(full&&!blocked)state.businessHistorySlot=clubHistorySlot();
  if(!manual&&clubDailySlot())state.businessDailySlot=clubDailySlot();
  return null;
}
export const businessHistoryStart='2000-01';
export function queueBusinessHistory(state,user,metadata,today=clubToday(),now=Date.now()) {
  if(!analyticsAllowed(user))return;
  const jobs=state.gcExports||=[];
  if(jobs.some(job=>job.historyMonth&&['queued','polling'].includes(job.status)))return;
  for(let month=previousClubMonth(today.slice(0,7));month>=businessHistoryStart;month=previousClubMonth(month)) {
    for(const kind of businessKinds) {
      if(metadata[kind]?.historyComplete||metadata[kind]?.historyMonths?.includes(month))continue;
      const last=jobs.findLast(job=>job.historyMonth===month&&job.businessKind===kind);
      if(last?.status==='failed'&&now-(last.failedAt||last.created)<24*3600000)continue;
      jobs.push({id:randomUUID(),scope:'business-'+kind,businessKind:kind,owner:user.id,ownerName:user.name,kind:'orders',
        ...clubMonthRange(month),historyMonth:month,full:false,status:'queued',created:now,downloads:0});
      return;
    }
  }
}
const sum=(rows,fn)=>rows.reduce((total,row)=>total+fn(row),0);
export const divide=(a,b)=>b>0?a/b:null;
const days=(a,b)=>Math.round((Date.parse(a)-Date.parse(b))/86400000);
const paidState=value=>value.toLowerCase().replaceAll('ё','е');
const internalType=value=>/bonus|internal|бонус|внутренн|баланс|депозит/i.test(value);
const noSource='Не определён';
const commission=report=>Number.isSafeInteger(report.commission)?report.commission:Math.max(0,(report.gross||0)-(report.net||0));
export function costRows(state,period) {
  const entries=(state.analyticsCosts||[]).filter(row=>row.period===period);
  const reports=(state.adReports||[]).filter(row=>row.period===period);
  const costs=entries.filter(row=>!row.reportId&&!(row.owner&&reports.some(report=>report.owner===row.owner))).map(row=>({...row,origin:row.owner?'Предварительный отчёт':'Дополнительный расход'}));
  const issues=[];
  for(const report of reports) {
    const budget=report.net||0,fee=commission(report);
    let allocations=entries.filter(row=>row.reportId===report.id||(!row.reportId&&row.owner===report.owner));
    if(sum(allocations,row=>row.budget)>budget||sum(allocations,row=>row.commission)>fee){issues.push('Распределение отчёта '+report.id+' превышает его сумму. Учтён исходный отчёт.');allocations=[];}
    costs.push(...allocations.map(row=>({...row,origin:'Месячный отчёт'})));
    const unallocatedBudget=budget-sum(allocations,row=>row.budget),unallocatedFee=fee-sum(allocations,row=>row.commission);
    if(unallocatedBudget||unallocatedFee)costs.push({id:'report-'+report.id,source:'Не распределено',campaign:'',offer:'',budget:unallocatedBudget,commission:unallocatedFee,origin:'Месячный отчёт',reportId:report.id});
  }
  const reported=new Set((state.adReports||[]).filter(row=>row.period===period).map(row=>row.owner));
  return {rows:costs,issues,missingReports:state.users.filter(user=>user.active&&user.advertiser&&!reported.has(user.id)).length};
}
export function saveAnalyticsCost(state,user,input) {
  if(!analyticsAllowed(user)||!(user.canPreview||user.role==='admin'))throw new Error('Расходы меняет администратор');
  const budget=cents(input.budget),fee=cents(input.commission),source=String(input.source||'').trim().toLowerCase();
  if(!/^[\w-]{8,80}$/.test(input.id||'')||!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.period||'')||input.period>clubToday().slice(0,7)||!source||source.length>250||budget===null||fee===null||budget<0||fee<0)throw new Error('Проверьте месяц, источник и суммы расходов');
  const row={id:input.id,period:input.period,source,campaign:String(input.campaign||'').trim().slice(0,250),offer:String(input.offer||'').trim().slice(0,2000),budget,commission:fee,reportId:input.reportId||'',owner:input.owner||'',changed:Date.now(),by:user.id};
  if(row.owner&&!state.users.some(person=>person.id===row.owner&&person.advertiser))throw new Error('Подрядчик не найден');
  const other=(state.analyticsCosts||[]).filter(entry=>entry.id!==row.id);
  if(row.reportId||row.owner&&(state.adReports||[]).some(entry=>entry.owner===row.owner&&entry.period===row.period)) {
    const report=(state.adReports||[]).find(entry=>entry.period===row.period&&(row.reportId?entry.id===row.reportId:entry.owner===row.owner));
    if(!report)throw new Error('Месячный отчёт не найден');
    const allocations=other.filter(entry=>entry.reportId===report.id||!entry.reportId&&entry.owner===report.owner&&entry.period===row.period);
    if(sum(allocations,entry=>entry.budget)+budget>report.net||sum(allocations,entry=>entry.commission)+fee>commission(report))throw new Error('Распределение превышает бюджет или комиссию месячного отчёта');
  }
  state.analyticsCosts=[...other,row];
}
export function businessMetrics(state,dataset,{period=clubToday().slice(0,7),source='',campaign='',offer='',horizonDays=90}={}) {
  if(!Number.isInteger(horizonDays)||horizonDays<1||horizonDays>3650)horizonDays=90;
  const orders=dataset.orders||[],profiles=dataset.users||[],payments=dataset.payments||[];
  const people=new Map(),byNumber=new Map();
  const customer=id=>{if(!people.has(id))people.set(id,{id,registered:'',utm:{},sources:new Set(),orders:[],payments:[],registrationObserved:false});return people.get(id);};
  for(const profile of profiles) {const person=customer(profile.id);person.registered=profile.registered;person.registrationObserved=true;person.utm=profile.utm||{};if(person.utm.source)person.sources.add(person.utm.source.toLowerCase());}
  for(const order of orders) {
    if(order.number){if(byNumber.has(order.number)&&byNumber.get(order.number).id!==order.id)throw new Error('Duplicate order number');byNumber.set(order.number,order);}
    const person=customer(order.userId);person.orders.push(order);
    if(order.registered&&(!person.registered||order.registered<person.registered))person.registered=order.registered;
    if(order.userUtm?.source){person.sources.add(order.userUtm.source.toLowerCase());if(!person.utm.source)person.utm=order.userUtm;}
  }
  for(const person of people.values()) {
    person.source=person.sources.size===1?[...person.sources][0]:noSource;
    person.campaign=person.utm.campaign||'';
    person.reason=person.sources.size>1?'Конфликт сохранённых источников':person.source===noSource?'Источник пользователя не сохранён':!person.utm.medium?'Нет utm_medium':!person.campaign?'Нет utm_campaign':'Полная разметка';
    person.orders.sort((a,b)=>a.created.localeCompare(b.created)||a.id.localeCompare(b.id));
  }
  const transactions=[];let internal=0,unknownStatus=0,unmatched=0;
  for(const payment of payments) {
    if(internalType(payment.type)||/баланс|депозит/i.test(payment.status)){internal++;continue;}
    const status=paidState(payment.status);
    if(!['получен','возвращен'].includes(status)){if(!['ожидается','отменен','не оплачен'].includes(status))unknownStatus++;continue;}
    const order=byNumber.get(payment.orderNumber),person=order?people.get(order.userId):null;
    if(!order)unmatched++;
    const row={...payment,order,person,returned:status==='возвращен',net:status==='получен'?payment.amount:0,
      source:person?.source||noSource,campaign:person?.campaign||'',offer:order?.offer||'Заказ не сопоставлен'};
    transactions.push(row);if(person)person.payments.push(row);
  }
  const match=row=>(!source||row.source===source)&&(!campaign||row.campaign===campaign)&&(!offer||row.offer===offer);
  const selected=transactions.filter(row=>row.created.startsWith(period+'-')&&match(row));
  const cost=costRows(state,period),costs=cost.rows.filter(match);
  const spend=sum(costs,row=>row.budget+row.commission);
  const received=sum(selected,row=>row.net),refunds=sum(selected,row=>row.returned?row.amount:0),fees=sum(selected,row=>row.returned?0:row.fees||0);
  const ordersMatch=order=>{const person=people.get(order.userId);return match({source:person.source,campaign:person.campaign,offer:order.offer});};
  const selectedOrders=orders.filter(order=>order.created.startsWith(period+'-')&&ordersMatch(order)&&!/ложн/i.test(order.status));
  const paidOrderIds=new Set(transactions.filter(row=>row.net>0&&row.order).map(row=>row.order.id));
  const selectedPeople=[...people.values()].filter(person=>person.registered?.startsWith(period+'-')&&(!source||person.source===source)&&(!campaign||person.campaign===campaign));
  const registrations=selectedPeople.filter(person=>person.registrationObserved);
  const cohort=selectedPeople;
  const today=clubToday();
  const horizon=(members,length)=>{
    const mature=members.filter(person=>days(today,person.registered)>=length);
    const events=mature.flatMap(person=>person.payments.filter(row=>days(row.created,person.registered)>=0&&days(row.created,person.registered)<Math.max(1,length)&&(!offer||row.offer===offer)));
    return {days:length,mature:mature.length,total:members.length,amount:sum(events,row=>row.net),ltv:divide(sum(events,row=>row.net),mature.length),allMature:mature.length===members.length&&members.length>0};
  };
  const firstPayments=person=>person.payments.filter(row=>!row.returned&&row.net>0&&(!offer||row.offer===offer)).sort((a,b)=>a.created.localeCompare(b.created)||a.id.localeCompare(b.id));
  const sourceNames=[...new Set([...cohort.map(person=>person.source),...costs.map(row=>row.source)])].sort();
  const channels=sourceNames.map(name=>{
    const members=cohort.filter(person=>person.source===name),allocated=costs.filter(row=>row.source===name);
    const amount=sum(members.flatMap(person=>person.payments.filter(row=>days(row.created,person.registered)>=0&&(!offer||row.offer===offer))),row=>row.net);
    const budget=sum(allocated,row=>row.budget+row.commission);
    const buyers=members.filter(person=>person.payments.some(row=>row.net>0&&(!offer||row.offer===offer))).length;
    return {source:name,people:members.length,buyers,amount,spend:budget,hasCost:allocated.length>0,cac:divide(budget,buyers),roas:allocated.length&&members.length?divide(amount,budget):null,windows:[...new Set([0,7,30,60,90,horizonDays])].sort((a,b)=>a-b).map(length=>horizon(members,length))};
  });
  const products=new Map();
  for(const row of selected) {
    const group=products.get(row.offer)||{offer:row.offer,amount:0,refunds:0,payments:0,people:new Set(),orders:new Set()};
    group.amount+=row.net;group.refunds+=row.returned?row.amount:0;if(!row.returned){group.payments++;if(row.person)group.people.add(row.person.id);if(row.order)group.orders.add(row.order.id);}products.set(row.offer,group);
  }
  const paths=new Map(),repeat=[];
  for(const person of cohort) {
    const paid=firstPayments(person),unique=[...new Map(paid.filter(row=>row.order).map(row=>[row.order.id,row])).values()];
    if(unique.length>=2){repeat.push(days(unique[1].created,unique[0].created));const key=unique[0].offer+' → '+unique[1].offer;paths.set(key,(paths.get(key)||0)+1);}
  }
  const quality=new Map();
  for(const person of selectedPeople){const row=quality.get(person.reason)||{reason:person.reason,people:0,amount:0};row.people++;row.amount+=sum(person.payments,row=>row.net);quality.set(row.reason,row);}
  const daily=new Map();for(const row of selected){const value=daily.get(row.created)||{date:row.created,amount:0,refunds:0};value.amount+=row.net;value.refunds+=row.returned?row.amount:0;daily.set(row.created,value);}
  const known=selectedPeople.filter(person=>person.source!==noSource).length;
  const knownRevenue=sum(selected.filter(row=>row.source!==noSource),row=>row.net);
  const cohortProducts=new Map();
  for(const person of cohort.filter(person=>days(today,person.registered)>=horizonDays))for(const row of person.payments.filter(row=>days(row.created,person.registered)>=0&&days(row.created,person.registered)<horizonDays&&(!offer||row.offer===offer))) {
    const product=cohortProducts.get(row.offer)||{offer:row.offer,amount:0,people:new Set()};
    product.amount+=row.net;if(row.net>0)product.people.add(person.id);cohortProducts.set(row.offer,product);
  }
  const costUnknown=cost.rows.filter(row=>row.source==='Не распределено');
  const monthReady=kind=>{
    const meta=dataset.meta?.[kind];
    return Boolean(meta&&(meta.historyMonths?.includes(period)||meta.currentThrough?.startsWith(period+'-')||
      meta.historyComplete&&(!meta.to||period<=meta.to.slice(0,7))));
  };
  const usersReady=monthReady('users'),ordersReady=monthReady('orders'),paymentsReady=monthReady('payments');
  const fullHistory=Boolean(dataset.meta?.orders?.historyComplete&&dataset.meta?.payments?.historyComplete&&dataset.meta?.users?.historyComplete);
  return {period,selected,transactions,people,cohort,channels,products:[...products.values()].sort((a,b)=>b.amount-a.amount),paths:[...paths].sort((a,b)=>b[1]-a[1]),daily:[...daily.values()].sort((a,b)=>a.date.localeCompare(b.date)),
    received,refunds,fees,spend,budget:sum(costs,row=>row.budget),commission:sum(costs,row=>row.commission),balance:received-fees-spend,
    hasCost:costs.length>0,cost,unallocated:sum(costUnknown,row=>row.budget+row.commission),costs,
    buyers:new Set(selected.filter(row=>row.net>0&&row.person).map(row=>row.person.id)).size,
    registrations:registrations.length,usersReady,ordersReady,paymentsReady,fullHistory,
    orderUsers:new Set(selectedOrders.map(row=>row.userId)).size,orderBuyers:new Set(selectedOrders.filter(order=>paidOrderIds.has(order.id)).map(row=>row.userId)).size,
    registrationOrders:registrations.filter(person=>person.orders.some(order=>order.created>=person.registered&&(!offer||order.offer===offer))).length,
    registrationBuyers:registrations.filter(person=>person.payments.some(row=>row.net>0&&row.created>=person.registered&&(!offer||row.offer===offer))).length,
    windows:[...new Set([0,7,30,60,90,180,365,horizonDays])].sort((a,b)=>a-b).map(length=>horizon(cohort,length)),horizonDays,cohortProducts:[...cohortProducts.values()].sort((a,b)=>b.amount-a.amount),cohortBuyers:cohort.filter(person=>firstPayments(person).length>0).length,repeatBuyers:repeat.length,medianSecond:repeat.length?repeat.sort((a,b)=>a-b)[Math.floor(repeat.length/2)]:null,
    quality:[...quality.values()],known,unknown:selectedPeople.length-known,knownRevenue,sourceCoverage:divide(known,selectedPeople.length),revenueCoverage:divide(knownRevenue,received),
    internal,unknownStatus,unmatched,sourceOptions:[...new Set([...people.values()].map(person=>person.source).concat(cost.rows.map(row=>row.source)))].sort(),campaignOptions:[...new Set([...people.values()].map(person=>person.campaign).concat(cost.rows.map(row=>row.campaign)).filter(Boolean))].sort(),offerOptions:[...new Set(orders.map(order=>order.offer))].sort()};
}
