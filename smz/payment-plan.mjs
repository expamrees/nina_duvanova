import {createHash} from 'node:crypto';
import {usesServiceRates} from './payment-documents.mjs';

export function canManageTaxPlan(state,user) {
  if(user?.role!=='admin') return false;
  if(state.taxPlannerId) return user.id===state.taxPlannerId;
  const planners=state.users.filter(person=>person.role==='admin'&&person.name==='Нина Дуванова');
  return planners.length===1&&planners[0].id===user.id;
}

export const refundableExpenses=entries=>entries.filter(entry=>!entry.excludedFromReimbursement&&!entry.reimbursedAt)
  .sort((a,b)=>a.id.localeCompare(b.id));

export function reimbursementTotals(entries) {
  return entries.reduce((totals,entry)=>{
    if(!entry.excludedFromReimbursement) totals[entry.reimbursedAt?'paid':'remaining']+=entry.amount;
    return totals;
  },{paid:0,remaining:0});
}

export function fixedPay(user,period) {
  if(!user||user.guest) return 0;
  return (user.fixedRates||[]).filter(rate=>rate.period<=period).sort((a,b)=>b.period.localeCompare(a.period))[0]?.amount||0;
}

export function payBreakdown(user,period,work,report,servicesOnly=false) {
  const fixed=report?(report.fixed||0):servicesOnly?0:fixedPay(user,period);
  const extra=work.reduce((sum,row)=>sum+(row.category==='extra'?row.amount:0),0);
  const total=report?report.amount:fixed?fixed+extra:work.reduce((sum,row)=>sum+row.amount,0);
  return {fixed,extra,total};
}

export function adminRows(state,period) {
  return state.users.filter(user=>user.role==='staff'&&(!user.requestsOnly||user.financeAccess||
    state.cases.some(item=>item.owner===user.id))).sort((a,b)=>a.name.localeCompare(b.name,'ru')).flatMap(user=>{
    const cases=state.cases.filter(item=>item.owner===user.id&&item.period===period);
    return cases.length?cases.map(item=>({user,item})):user.advertiser?[]:[{user,item:null}];
  });
}

export function paymentPlanAmount(user,item,period) {
  const report=item&&!['draft','revision'].includes(item.status)?item.reports.at(-1):null;
  const work=report?.work||item?.work||[];
  const {fixed,extra,total}=payBreakdown(user,period,work,report,usesServiceRates(user,work));
  return {fixed,extra,amount:item?.paid?.amount??item?.paymentTransition?.amount??total};
}

const signedStages=new Set(['signature','payment','prepared','receipt','closed']);
const settledStages=new Set(['payment','prepared','receipt','closed']);

export function signedDocumentExport(state,period) {
  const filesByCase=new Map();
  for(const file of state.files) {
    if(!file.item||!['signed','act'].includes(file.type)) continue;
    if(!filesByCase.has(file.item)) filesByCase.set(file.item,{});
    filesByCase.get(file.item)[file.type]=file;
  }
  const people=new Map();
  for(const {user,item} of adminRows(state,period)) {
    const {amount}=paymentPlanAmount(user,item,period);
    if(!(amount>0&&(user.active||item))&&!signedStages.has(item?.status)) continue;
    if(!people.has(user.id)) people.set(user.id,{user,files:[],missing:[]});
    const entry=people.get(user.id);
    const current=filesByCase.get(item?.id);
    const signed=item&&signedStages.has(item.status)&&current?.signed;
    const final=signed&&item.contractorFirst&&settledStages.has(item.status)&&current.act;
    const legacy=item&&!item.contractorFirst&&!item.reports.at(-1)?.ordered&&
      settledStages.has(item.status)&&current?.act;
    const file=final||signed||legacy;
    if(file&&file.owner===user.id) entry.files.push(file);
    else entry.missing.push(item||null);
  }
  return [...people.values()];
}

export const signedRegistryTypes={
  payment:'Подписанный заказ и акт', contract:'Договор', renewal:'Соглашение о пролонгации'
};
const signedRegistryTypeAliases=new Map([
  ['order','payment'],['act','payment'],['signed','payment'],['contract-renewal-signed','renewal']
]);

export function signedRegistryFilters(query,defaultPeriod) {
  const period=query.get('period')??defaultPeriod;
  const selected=query.getAll('type').filter(Boolean).map(type=>signedRegistryTypeAliases.get(type)||type);
  if((period&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))||
    selected.some(type=>!Object.hasOwn(signedRegistryTypes,type))) return null;
  const types=new Set(selected.length||query.has('typesSelected')?selected:['payment']);
  return {period,types,person:query.get('person')||'',sort:query.get('sort')==='desc'?'desc':'asc'};
}

export function signedRegistry(state,{period,types,person,sort}) {
  const groups=new Map(state.users.filter(user=>user.role==='staff'&&(!person||user.id===person))
    .map(user=>[user.id,{user,files:[]}]));
  const cases=new Map(state.cases.map(item=>[item.id,item]));
  if(types.has('payment')) {
    const periods=period?[period]:[...new Set(state.cases.map(item=>item.period))];
    for(const month of periods) {
      for(const {user,files} of signedDocumentExport(state,month)) {
        groups.get(user.id)?.files.push(...files.map(file=>({file,kind:'Заказ и акт',period:month,item:cases.get(file.item)})));
      }
    }
  }
  if(types.has('contract')||types.has('renewal')) {
    const renewals=new Map();
    if(types.has('renewal')) {
      for(const {user} of groups.values()) {
        for(const agreement of user.contractRenewals||[]) {
          const id=agreement.fileId||agreement.submission?.fileId;
          if(id) renewals.set(id,{owner:user.id,date:agreement.signedDate||agreement.submission?.at});
        }
        for(const contract of user.contracts||[]) {
          for(const agreement of contract.renewals||[]) {
            if(agreement.fileId) renewals.set(agreement.fileId,{owner:user.id,date:agreement.signedDate});
          }
        }
      }
    }
    for(const file of state.files) {
      const group=groups.get(file.owner);
      if(!group) continue;
      const renewal=renewals.get(file.id);
      const contract=types.has('contract')&&file.type==='contract'&&file.signatureVerified;
      if(!contract&&!(file.type==='contract-renewal-signed'&&renewal?.owner===file.owner)) continue;
      const month=(contract?file.contractDate||file.at:renewal.date||file.at)?.slice(0,7)||'';
      if(period&&month!==period) continue;
      group.files.push({file,kind:contract?signedRegistryTypes.contract:signedRegistryTypes.renewal,period:month});
    }
  }
  return [...groups.values()].filter(group=>group.files.length).map(group=>{
    group.files.sort((a,b)=>b.period.localeCompare(a.period)||String(b.file.at||'').localeCompare(String(a.file.at||'')));
    return group;
  }).sort((a,b)=>a.user.name.localeCompare(b.user.name,'ru')*(sort==='desc'?-1:1));
}

// A payment instruction is a reservation, never a bank transfer.
const signature=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const batchKey=rows=>signature(rows.map(r=>r.version).sort());
export function payoutRows(state,period,commissions) {
  const result=[];
  const names=new Map(state.users.map(u=>[u.id,u]));
  const add=(kind,id,owner,amount,stage,reason,basis,extra={})=>{
    if(!Number.isSafeInteger(amount)||amount<=0)return;
    const key=kind+'-'+id;
    const mark=state.planMarks?.[period]?.[key];
    const fingerprint=signature([key,period,amount,basis]);
    const stale=mark?.basis&&mark.basis!==fingerprint;
    if(kind==='ad'&&stage==='ready'&&mark?.basis&&!stale)stage='prepared';
    if(stale&&stage==='prepared')stage='ready';
    const warning=stage!=='paid'&&(stale||mark?.warning);
    const version=signature([fingerprint,stage,mark?.at,extra.revision]);
    result.push({key,kind,id,owner,name:names.get(owner)?.name||extra.name||'Нет имени',amount,stage,reason,
      fingerprint,version,warning,...extra});
  };
  for(const {user,item:t} of adminRows(state,period)){
    const {amount}=paymentPlanAmount(user,t,period);
    const files=t?state.files.filter(f=>f.item===t.id&&['act','signed','generated-act'].includes(f.type)).map(f=>f.id):[];
    const report=t?.reports.at(-1);
    const eligible=t&&['payment','prepared'].includes(t.status)&&report?.amount===amount&&
      (!t.document||t.document.total===amount)&&(!t.contractorFirst||state.files.some(f=>f.item===t.id&&['signed','act'].includes(f.type)));
    const stage=t?.paid?'paid':eligible?t.status==='prepared'?'prepared':'ready':'waiting';
    const reason=t?.paid?(t.status==='closed'?'Выплата закрыта':t.status==='receipt'?
      state.files.some(f=>f.item===t.id&&f.type==='receipt')?'Чек на проверке':'Ожидается чек':'Оплачено'):
      ({draft:'Заявка не отправлена',revision:'Возвращено на исправление',review:'Заявка подана · проверить',documents:'Подготовить документы',
        signature:'Ожидается подпись',payment:'Сверить сумму и документы',prepared:'Сверить сумму и документы'})[t?.status]||'Ожидается заявка';
    add('case',t?.id||'pending-'+user.id,user.id,amount,stage,reason,[t?.document,report,files,t?.work,user.requisites],
      {item:t,user,revision:t?.version});
  }
  for(const row of commissions){
    if(row.paid)add('commissionPaid',row.owner,row.owner,row.paid,'paid','Комиссия оплачена',row.paid,{row});
    add('ad',row.owner,row.owner,row.remaining,'ready',row.paid?'Доплата комиссии':'Комиссия',row.version,{row});
  }
  for(const entry of state.expertPayouts||[]){
    const s=entry.submission;
    if(!s||s.period!==period||s.demo)continue;
    const person=names.get(entry.owner);
    const pending=s.selfService&&(!s.document||!s.expertSignature||s.expertSignature.version!==s.document.version);
    const stage=s.paid?'paid':pending||!s.approved?'waiting':s.prepared?'prepared':'ready';
    const reason=s.paid?'Оплачено':s.returned?'Возвращено эксперту':pending?
      s.document?'Ожидается подпись эксперта':'Заявка подана · подготовить акт':'Заявка подана · согласовать';
    add('expert',entry.id,entry.owner,s.amount,stage,reason,[s.lines,s.document,s.expertSignature,s.approved,person?.requisites,person?.expertProfile],
      {entry,user:person,name:entry.name,revision:s.prepared?.at});
  }
  return result.sort((a,b)=>a.name.localeCompare(b.name,'ru'));
}
