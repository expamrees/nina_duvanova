import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';

export const paymentCustomer = 'ИП Песочников Илья Витальевич';
export const paymentTemplateVersion = 6;
export const renewalTemplateVersion = 2;
export const MIN_MANUAL_WORK_DAYS = 4;
export const MAX_WORK_DAYS = 11;
export const maximumWorkDays = contract => contract?.type==='author'?12:MAX_WORK_DAYS;
export const MAX_PAYMENT_POSITIONS = 6;

export const requisitesFields = {
  fullName:'ФИО по договору', inn:'ИНН', account:'Номер счёта',
  bank:'Наименование банка', bik:'БИК', correspondent:'Корреспондентский счёт'
};

export const contractDate = value => value.split('-').reverse().join('.');
export const moscowToday = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format();
export const previousPayoutMonthDays = state => state.previousPayoutMonthDays ?? 7;
export function defaultPayoutMonth(state,today=moscowToday()) {
  const current=today.slice(0,7);
  if(Number(today.slice(8))>previousPayoutMonthDays(state)) return current;
  const start=new Date(current+'-01T00:00:00Z');
  start.setUTCMonth(start.getUTCMonth()-1);
  return start.toISOString().slice(0,7);
}
export const isAccountant = user => user.role==='admin' || Boolean(user.accountant);
export const usesServiceRates = (user, work) => Boolean(user.contracts?.length || work.some(row=>row.unit||row.flatService));
export const serviceDays = (start,end) => (Date.parse(end)-Date.parse(start))/86400000+1;
export const overlapsPaymentMonth = (period,start,end) => start.slice(0,7)<=period&&end.slice(0,7)>=period;
function recordedPeriod(entry) {
  const stage=entry.paymentTransition;
  const report=['draft','revision'].includes(entry.status)?null:entry.reports?.at(-1);
  const rows=(report?.work?.length?report.work:entry.work||[]).filter(row=>row.amount>0&&row.start&&row.end);
  return [entry.document,stage?.period,entry.workPeriod,entry.documentDraft?.document,
    entry.workSource,entry.careSource,entry.copySource,rows.length&&{
      start:rows.map(row=>row.start).sort()[0],end:rows.map(row=>row.end).sort().at(-1)
    }].find(value=>value?.start&&value.end&&Number.isFinite(serviceDays(value.start,value.end))&&value.end>=value.start);
}

export function workWindow(state,item) {
  if(!item?.owner||item.label||!item.period) return {};
  let previous,next;
  for(const entry of state?.cases||[]) {
    if(entry.owner!==item.owner||entry.label||entry===item||item.id&&item.id===entry.id||
      entry.period===item.period||entry.status==='cancelled') continue;
    const dates=recordedPeriod(entry);
    if(!dates) continue;
    if(entry.period<item.period&&(!previous||dates.end>previous.end)) previous=dates;
    if(entry.period>item.period&&(!next||dates.start<next.start)) next=dates;
  }
  const first=item.period+'-01';
  const earliest=previous?[first,shiftContractDate(previous.end,5)].sort().at(-1):first;
  return {previous,next,earliest,preferredEnd:previous&&shiftContractDate(previous.end,7),
    latest:next&&shiftContractDate(next.start,-5)};
}

export function windowIssue({previous,next,earliest,latest},start,end) {
  if(earliest&&start<earliest) return (previous?'Предыдущий период закончился '+contractDate(previous.end)+'. ':'')+
    'Начать работы можно с '+contractDate(earliest)+'. Проверьте расчётный месяц и интервал в 5 дней.';
  if(latest&&end>latest) return 'Следующий период начинается '+contractDate(next.start)+'. Завершите работы не позднее '+contractDate(latest)+'.';
  return '';
}

export function parseWorkLinks(value) {
  const links=[...new Set(value.split(/\r?\n/).map(line=>line.trim()).filter(Boolean))];
  if(value.length>10000||links.length>20) throw new Error('Добавьте до 20 ссылок, всего до 10 000 символов.');
  for(const link of links) {
    const url=URL.canParse(link)?new URL(link):null;
    if(!url||!/^https?:\/\//i.test(link)||url.username||url.password||/[\s\\\x00-\x1f]/.test(link))
      throw new Error('Проверьте ссылку № '+(links.indexOf(link)+1)+'. Вставьте полный адрес с https:// или http://, по одному на строке.');
  }
  return links;
}

export const wholeRubleRows = rows => rows.every(row=>row.amount%100===0&&(row.price??0)%100===0&&
  (row.components||[]).every(component=>component.amount%100===0));
export const roundUnitPrice = price=>Number.isSafeInteger(price)&&price>0&&price%1000===0;
export const roundUnitRows = rows=>separateWorkRows(rows).filter(row=>row.amount>0).every(row=>roundUnitPrice(billingLine(row).price));

export function paymentContracts(user) {
  return [...(user?.contracts||[])].sort((a,b)=>b.date.localeCompare(a.date));
}

export function activePaymentContract(user) {
  const eligible=paymentContracts(user).filter(c=>!c.archivedAt&&!c.testFixture);
  // A replacement may take effect earlier than the record it replaces.
  const replaced=new Set(eligible.map(c=>c.replaces).filter(Boolean));
  return eligible.find(c=>!replaced.has(c.date))||eligible[0];
}

export function paymentContractForCase(user,item) {
  const selected=item?.document?.contract?.date||item?.documentDraft?.contractDate||
    item?.paymentTransition?.contractDate||item?.workContractDate||item?.careSource?.contractDate||
    item?.workSource?.contractDate||item?.copySource?.contractDate;
  const contracts=paymentContracts(user);
  if(selected) return contracts.find(contract=>contract.date===selected);
  const available=contracts.filter(contract=>!contract.archivedAt);
  const current=activePaymentContract(user);
  if(current?.replaces) available.sort((a,b)=>Number(b===current)-Number(a===current));
  const actual=item?.workPeriod||item?.paymentTransition?.period;
  if(actual?.start&&actual?.end) {
    const covering=available.find(contract=>periodWithinContract(contract,actual.start,actual.end));
    if(covering) return covering;
  }
  const period=item?.period;
  const matching=period?available.filter(c=>c.ends&&overlapsPaymentMonth(period,c.date,c.ends)):[];
  if(matching.length>1&&current?.replaces&&matching.includes(current)&&
    matching.some(c=>c.date===current.replaces&&c.ends>=current.date)&&current.date<=moscowToday()) return current;
  if(matching.length>1) return matching.find(c=>periodOptions(period,moscowToday(),c).length)||matching[0];
  return matching[0]||available[0];
}

export function periodWithinContract(contract,start,end) {
  if(!contract?.date||!contract.ends||!start||!end||start>end||start<contract.date||end>contract.ends) return false;
  return (contract.renewals||[]).every(({previousEnds,signedDate})=>{
    const firstUncovered=shiftContractDate(previousEnds,1);
    return signedDate<=firstUncovered||end<=previousEnds||start>=signedDate;
  });
}

const workPositionDelimiter=new RegExp([
  /\n+|;\s*/.source,
  /,\s+(?=(?:проведение|сопровождение|предоставление|подготовка|настройка|создание|публикация|размещение|редактура|проверка|рассылки|(?:клиентские\s+)?опросы|консультации)(?!\p{L}))/.source,
  /\s+и\s+(?=(?:проведение\s+(?:клиентских\s+)?опросов|сопровождение\s+вебинар|предоставление\s+консультаций|рассылки|(?:клиентские\s+)?опросы|консультации)(?!\p{L}))/.source
].join('|'),'giu');

export function workPositionTitles(title) {
  return String(title||'').split(workPositionDelimiter).map(value=>value.trim()).filter(Boolean);
}

export function separateWorkRows(rows) {
  return rows.flatMap(row=>{
    if(row.components?.length) return separateWorkRows(row.components.map(component=>({
      start:row.start,end:row.end,category:row.category,flatService:row.flatService,...component
    })));
    const titles=workPositionTitles(row.title);
    if(titles.length<=1&&!row.careDetails?.length&&!row.careMaterials?.length) return [row];
    const unrated=title=>({title,start:row.start,end:row.end,category:row.category,kind:row.kind,needsRate:true});
    return [
      ...(row.careDetails?.length?row.careDetails.flatMap(workPositionTitles):titles).map(unrated),
      ...(row.careMaterials||[]).flatMap(workPositionTitles).map(title=>({...unrated(title),kind:'work'}))
    ];
  });
}

export function paymentPositions(rows=[]) {
  return separateWorkRows(rows.filter(row=>row.amount>0));
}

export function billingUnitLabel(unit,kind) {
  const name=String(unit||'').trim().replace(/^за\s+/iu,'')||
    (kind==='work'?'произведение':'согласованный объём услуг');
  return /^\d+(?:[.,]\d+)?\s+\S/u.test(name)?name:'1 '+name;
}

export function billingLine(row) {
  const measured=row.unit&&row.price&&row.quantity;
  return {label:billingUnitLabel(measured?row.unit:undefined,row.kind),
    quantity:measured?row.quantity:'1',price:measured?row.price:row.amount};
}

const transitionContract=(item,user)=>paymentContractForCase(user,item);

export function transitionDetails(item,user,state) {
  const stage=item.paymentTransition;
  const today=moscowToday();
  const source=item.careSource||item.workSource||item.copySource;
  const dated=stage.originalWork.filter(row=>row.amount>0&&row.start&&row.end);
  const observed=dated.length?{start:dated.map(row=>row.start).sort()[0],end:dated.map(row=>row.end).sort().at(-1)}:null;
  const contract=transitionContract(item,user);
  const inferred=observed&&serviceDays(observed.start,observed.end)>=3&&serviceDays(observed.start,observed.end)<=maximumWorkDays(contract)?observed:null;
  const limits=workWindow(state,item);
  const knownPeriod=[stage.period,item.workPeriod,source?.start?{start:source.start,end:source.end}:null,inferred].find(value=>{
    if(!value||windowIssue(limits,value.start,value.end)) return false;
    const days=serviceDays(value.start,value.end);
    return days>=3&&days<=maximumWorkDays(contract)&&(user.testRun||value.end<=today)&&overlapsPaymentMonth(item.period,value.start,value.end)&&
      periodWithinContract(contract,value.start,value.end);
  });
  const contractConfirmed=Boolean(contract&&stage.confirmedContract?.date===contract.date&&
    stage.confirmedContract.ends===contract.ends);
  const suggestion=!knownPeriod&&contractConfirmed?assignedPeriod(state,item,user,today):null;
  const period=knownPeriod||suggestion;
  const candidateDates=stage.dates||item.documentDates||(source?.actDate?{orderDate:source.orderDate,actDate:source.actDate}:null);
  const dates=period&&candidateDates?.orderDate&&candidateDates.actDate&&candidateDates.orderDate<=candidateDates.actDate&&
    candidateDates.actDate>=period.end&&(user.testRun||candidateDates.actDate<=today)?candidateDates:
    period&&contractConfirmed?{orderDate:period.start,actDate:period.end}:null;
  const originalRows=separateWorkRows(stage.originalWork.filter(row=>row.amount>0));
  const rows=stage.rows?separateWorkRows(stage.rows):stage.catalogReview?[]:stage.recalculate
    ?originalRows.map(row=>({...row,amount:undefined,quantity:undefined})):originalRows;
  const detailed=rows.length>0&&rows.every(row=>row.title&&row.unit&&row.quantity&&row.price&&
    !row.components?.length&&!row.careDetails?.length&&!row.careMaterials?.length&&serviceAmount(String(row.quantity),row.price)===row.amount);
  const nextNumber=contract&&stage.actNumber?.contractDate===contract.date?stage.actNumber.last+1:null;
  return {period,knownPeriod,suggestedPeriod:Boolean(suggestion),dates,contract,contractConfirmed,nextNumber,rows,
    readyRows:detailed&&(contract?.type!=='author'||rows.every(row=>row.kind==='work'))&&
      rows.length<=MAX_PAYMENT_POSITIONS&&wholeRubleRows(rows)&&roundUnitRows(rows)&&
    rows.reduce((sum,row)=>sum+row.amount,0)===stage.amount};
}

function periodOptions(period,today,contract,minimum=3,limits={}) {
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)||period>today.slice(0,7)) return [];
  if(!contract?.date||!contract.ends) return [];
  const [year,month]=period.split('-').map(Number);
  const first=Date.UTC(year,month-1,1), last=Math.min(Date.UTC(year,month,0),Date.parse(today));
  const day=86400000;
  const format=value=>new Date(value).toISOString().slice(0,10);
  const options=[];
  for(let end=first;end<=last;end+=day) {
    for(let days=minimum;days<=maximumWorkDays(contract);days++) {
      const start=end-(days-1)*day;
      const range={start:format(start),end:format(end)};
      if(start>=first&&!windowIssue(limits,range.start,range.end)&&periodWithinContract(contract,range.start,range.end)) options.push(range);
    }
  }
  const preferred=limits.preferredEnd?options.filter(range=>range.start<=limits.preferredEnd):[];
  return preferred.length?preferred:options;
}

function pickPeriod(options,seed,used=new Set()) {
  if(!options.length) return null;
  const index=createHash('sha256').update(seed).digest().readUInt32BE(0)%options.length;
  const ordered=[...options.slice(index),...options.slice(0,index)];
  return ordered.find(range=>!used.has(range.start+'/'+range.end))||ordered[0];
}

function assignedPeriod(state,item,user,today) {
  const users=new Map((state?.users||[]).map(person=>[person.id,person]));
  const applications=(state?.cases||[]).filter(entry=>entry.id!==item.id&&entry.period===item.period&&entry.paymentTransition);
  const choices=[item,...applications].map(entry=>{
    const person=entry.id===item.id?user:users.get(entry.owner);
    const contract=transitionContract(entry,person);
    return {entry,options:contract?periodOptions(entry.period,today,contract,3,workWindow(state,entry)):[]};
  }).sort((a,b)=>a.options.length-b.options.length||a.entry.id.localeCompare(b.entry.id));
  const used=new Set();
  for(const {entry,options} of choices) {
    const range=pickPeriod(options,entry.id,used);
    if(entry.id===item.id) return range;
    if(range) used.add(range.start+'/'+range.end);
  }
  return null;
}

export function proposedWorkPeriod(period,today=moscowToday(),contract,seed=period,minimum=3,limits={}) {
  return pickPeriod(periodOptions(period,today,contract,minimum,limits),seed);
}

const entrepreneurPrefix=/^(?:ИП|И\.\s*П\.|[Ии]ндивидуальный\s+[Пп]редприниматель)(?=[\s,:—–-])[\s,:—–-]*/u;

function personalContractName(fullName,knownParts) {
  const name=fullName.trim().replace(entrepreneurPrefix,'').trim().replace(/\s+/gu,' ');
  if(knownParts?.lastName&&knownParts.firstName) {
    const {lastName,firstName,patronymic}=knownParts;
    const variants=[[lastName,firstName,patronymic],[firstName,patronymic,lastName]];
    if(variants.some(parts=>parts.filter(Boolean).join(' ').toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'))) return knownParts;
  }
  const [lastName='',firstName='',...patronymic]=name.split(' ');
  return {lastName,firstName,patronymic:patronymic.join(' ')};
}

function contractorSignature({lastName,firstName,patronymic},fullName='') {
  const initials=[firstName,patronymic].filter(Boolean).map(name=>[...name.trim()][0]?.toLocaleUpperCase('ru'))
    .filter(Boolean).map(initial=>initial+'.').join('');
  const legalStatus=entrepreneurPrefix.test(fullName.trim())?'ИП':'';
  return [legalStatus,lastName,initials].filter(Boolean).join(' ');
}

export function transitionContractName(user) {
  const official=user.requisites?.fullName?.trim();
  const profileName=(user.name||'').replace(/\([^)]*\)/gu,' ').trim().replace(/\s+/gu,' ');
  const parts=contractorName({...user,name:profileName});
  const identified=(user.firstName&&user.lastName)||(profileName.split(' ').length===3&&parts.patronymic);
  const profileFullName=identified?[parts.lastName,parts.firstName,parts.patronymic].filter(Boolean).join(' '):'';
  const nameParts=official?personalContractName(official,identified?parts:null):
    identified?parts:{firstName:user.firstName,lastName:user.lastName,patronymic:user.patronymic};
  const fullName=official||profileFullName;
  return {fullName,parts:nameParts,signatureName:contractorSignature(nameParts,fullName)};
}

export function contractorName(person={}) {
  const parts=(person.name||'').replace(/\s*\([^)]*\)\s*$/u,'').trim().split(/\s+/u);
  const isPatronymic=value=>/(?:ич|овна|евна|ична|инична)$/iu.test(value||'');
  if(person.firstName&&person.lastName) {
    const words=person.lastName.trim().split(/\s+/u);
    if(person.patronymic!==undefined||words.length!==2||!isPatronymic(words[1])) return {
      firstName:person.firstName,lastName:person.lastName,patronymic:person.patronymic||''
    };
    const formal=(person.requisites?.fullName||'').trim().replace(/\s+/gu,' ');
    return formal.toLocaleLowerCase('ru')===[person.firstName,...words].join(' ').toLocaleLowerCase('ru')
      ? {firstName:words[0],lastName:person.firstName,patronymic:words[1]}
      : {firstName:person.firstName,lastName:words[0],patronymic:words[1]};
  }
  if(parts.length===3&&isPatronymic(parts[2])) return {firstName:parts[1],lastName:parts[0],patronymic:parts[2]};
  if(parts.length===3&&isPatronymic(parts[1])) return {firstName:parts[0],lastName:parts[2],patronymic:parts[1]};
  return {firstName:person.firstName??parts[0],lastName:person.lastName??parts.slice(1).join(' '),patronymic:person.patronymic||''};
}

export function expiryMessage(contract,today=moscowToday()) {
  if(!contract?.ends) return '';
  if(today>contract.ends) return 'Срок договора истёк '+contractDate(contract.ends);
  const [year,month,day]=contract.ends.split('-').map(Number);
  const previousMonth=new Date(Date.UTC(year,month-2,1));
  const lastDay=new Date(Date.UTC(year,month-1,0)).getUTCDate();
  previousMonth.setUTCDate(Math.min(day,lastDay));
  return today>=previousMonth.toISOString().slice(0,10)
    ? 'Договор действует до '+contractDate(contract.ends) : '';
}

export const shiftContractDate=(date,days)=>new Date(Date.parse(date)+days*86400000).toISOString().slice(0,10);
export const contractTypes={services:'Договор возмездного оказания услуг',author:'Договор авторского заказа'};

export const continuationLabels={
  active:'Договор действует',soon:'Скоро истекает',replacement:'Необходим новый договор',
  renewal:'Необходима пролонгация',signature:'Ожидается подпись подрядчика',
  received:'Документ получен',missing:'Нет срока договора',future:'Договор ещё не начался'
};

export function continuation(user,today=moscowToday()) {
  const contract=activePaymentContract(user);
  if(!contract?.ends) return {contract,status:'missing'};
  const renewal=(user.contractRenewals||[]).findLast(entry=>!entry.archivedAt&&!entry.supersededAt&&entry.contractDate===contract.date&&entry.previousEnds===contract.ends);
  const choice=contract.continuation?.ends===contract.ends?contract.continuation:null;
  // Preserve submitted agreements even for accounts created before the choice was introduced.
  const mode=(renewal?.submission||choice?.mode==='renewal')?'renewal':'replacement';
  const proposal=choice?.proposal;
  const status=renewal?.submission?'received':proposal?'signature':
    today>contract.ends?mode:contract.date>today?'future':expiryMessage(contract,today)?'soon':
    contract.receivedAt?'received':'active';
  return {contract,renewal,mode,proposal,status,renewalDate:contract.ends};
}

export function needsContinuation(user,item,period,today=moscowToday()) {
  const {contract,renewal}=continuation(user,today);
  if(!contract?.ends||contract.ends>=today||renewal?.submission||item?.document||item?.paid||
    (item&&!['draft','revision'].includes(item.status))) return false;
  const dates=item?.workPeriod||item?.paymentTransition?.period||item?.documentDraft?.document;
  const applicable=paymentContractForCase(user,item||{period});
  if(dates?.start&&dates.end&&periodWithinContract(applicable,dates.start,dates.end)) return false;
  // Allow a late submission for a month with a usable window under the previous contract.
  return !periodOptions(period,today,applicable).length&&!alternativePeriods(user,item,today).length;
}

// A month may contain two signed contracts. Change the binding only on a fresh estimate.
export function alternativePeriods(user,item,today=moscowToday()) {
  if(item?.status!=='draft'||!item.paymentTransition?.regular||item.paymentTransition.reissue||
    item.document||item.documentDraft||item.reports?.length||item.paid) return [];
  const selected=paymentContractForCase(user,item);
  return paymentContracts(user).filter(c=>!c.archivedAt&&!c.testFixture&&c.date!==selected?.date&&
    periodOptions(item.period,today,c,MIN_MANUAL_WORK_DAYS).length);

}

export function renewalContext(user,today=moscowToday()) {
  const context=continuation(user,today);
  return context.contract?.ends&&(context.renewal?.submission||context.proposal||expiryMessage(context.contract,today))?context:null;
}

export function renewalEnd(signingDate) {
  const [year,month,day]=signingDate.split('-').map(Number);
  const last=new Date(Date.UTC(year+1,month,0)).getUTCDate();
  return new Date(Date.UTC(year+1,month-1,Math.min(day,last))).toISOString().slice(0,10);
}

export function serviceAmount(quantity, price) {
  const normalized=quantity.replace(',','.');
  if(!/^\d{1,7}(\.\d{1,3})?$/.test(normalized) || Number(normalized)<=0 || price<=0) return 0;
  const thousandths=BigInt(Math.round(Number(normalized)*1000));
  const amount=(thousandths*BigInt(price)+500n)/1000n;
  return amount<=1000000000000n ? Number(amount) : 0;
}

export function paymentPurpose(document) {
  const date=contractDate(document.contract.date);
  if(document.contract.type==='author') return `Оплата по договору авторского заказа от ${date} г. Без НДС`;
  return `Оплата по Договору возмездного оказания услуг от ${date} г. НДС не облагается`;
}
export function paymentDocumentName(document, suffix='') {
  const name=document.contractorName||personalContractName(document.requisites.fullName);
  const surname=name.lastName.replace(/[^\p{L}\p{M}\s’'-]/gu,'').trim()||'Исполнитель';
  return `${document.kind==='expertAct'?'Акт оказанных услуг':'Заказ и акт'} №${document.number} — ${surname} — ${contractDate(document.createdDate)}${suffix}.pdf`;
}
export function renderPaymentPdf(document) {
  const renderer=fileURLToPath(new URL('./payment-pdf.py',import.meta.url));
  const bundled=resolve(dirname(process.execPath),'../../python/python.exe');
  const python=process.env.SMZ_PDF_PYTHON || (existsSync(bundled)?bundled:process.platform==='win32'?'python':'python3');
  const fullName=document.fullName||document.requisites.fullName;
  const name=document.contractorName||personalContractName(fullName);
  const prepared={...document,performerSignature:contractorSignature(name,fullName)};
  if(document.kind==='renewal') {
    const personalName=fullName.trim().replace(entrepreneurPrefix,'');
    prepared.performerCaption=personalName===fullName.trim()?fullName:'Индивидуальный предприниматель\n'+personalName;
  }
  const pdfDocument=document.kind==='renewal'?prepared:{...prepared,services:document.services.map(row=>({
    ...row,billing:billingLine(row),
    components:row.components?.map(component=>({...component,billing:billingLine(component)}))
  }))};
  const result=spawnSync(python,
    [renderer],{input:JSON.stringify(pdfDocument),timeout:10000,maxBuffer:8*1024*1024,windowsHide:true});
  if(result.status!==0 || !result.stdout?.subarray(0,5).equals(Buffer.from('%PDF-'))) {
    throw new Error('Payment PDF renderer failed',{cause:result.error});
  }
  return result.stdout;
}

export function expertDocumentContracts(owner,lines) {
  const clean=date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
  const profile=owner?.expertProfile;
  if(!profile) return [];
  return [profile,...(profile.history||[])].filter(contract=>contract.number&&clean(contract.contractDate||'')&&
    (!contract.type||Object.hasOwn(contractTypes,contract.type))&&lines.every(row=>row.appearance>=contract.contractDate&&(!contract.ends||row.appearance<=contract.ends)));
}
export const expertContractKey=contract=>createHash('sha256')
  .update(JSON.stringify([contract.number,contract.contractDate,contract.type])).digest('hex');
