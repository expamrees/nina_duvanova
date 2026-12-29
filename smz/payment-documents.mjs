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
    readyRows:detailed&&fitsContract(contract,rows)&&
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
export const expertTypes={services:'Договор возмездного оказания услуг',author:'Договор авторского заказа'};
export const contractTypes={
  services:'Оказание услуг · самозанятый', mixed:'Услуги и передача прав · смешанный договор',
  author:expertTypes.author, ip:'Оказание услуг · ИП'
};
export function permitsPosition(contract,kind) {
  if(contract?.type==='author') return kind==='work';
  if(contract?.type==='ip'||contract?.type==='services') return kind!=='work';
  return true;
}
export function fitsContract(contract,rows) {
  return rows.every(row=>permitsPosition(contract,row.kind)&&(!row.careMaterials?.length||permitsPosition(contract,'work'))&&
    (!row.components?.length||fitsContract(contract,row.components)));
}
export const positionWarning=contract=>contract?.type==='author'?'В авторский заказ можно включить только произведения':
  'В этот договор можно включить только услуги. Для передачи произведений уточните тип договора у администратора.';

export const continuationLabels={
  active:'Договор действует',soon:'Скоро истекает',replacement:'Необходим новый договор',
  renewal:'Необходима пролонгация',signature:'Ожидается подпись подрядчика',
  received:'Документ получен',missing:'Нет срока договора',future:'Договор ещё не начался'
};

export function continuation(user,today=moscowToday()) {
  const contract=activePaymentContract(user);
  if(!contract?.ends) return {contract,status:user.firstOffer?'signature':'missing',mode:'replacement',proposal:user.firstOffer};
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
  if(user.firstOffer&&!item?.paid&&!item?.document) return true;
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
  if(!context.contract&&context.proposal) return context;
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

export function amountsMatch(rows,total) {
  return rows.length>0&&rows.reduce((sum,row)=>sum+row.amount,0)===total&&rows.every(row=>{
    if(row.components?.length) return amountsMatch(row.components,row.amount);
    if(!row.unit&&!row.price&&!row.quantity) return true;
    return Boolean(row.unit&&Number.isSafeInteger(row.price)&&row.quantity&&
      serviceAmount(String(row.quantity),row.price)===row.amount);
  });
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
  const rawName=document.fullName||document.requisites.fullName;
  const ip=(document.contractType||document.contract?.type)==='ip';
  const fullName=ip?'ИП '+rawName.replace(entrepreneurPrefix,''):rawName;
  const name=document.contractorName||personalContractName(fullName);
  const prepared={...document,performerSignature:contractorSignature(name,fullName)};
  if(ip&&document.requisites) prepared.requisites={...document.requisites,fullName:'Индивидуальный предприниматель '+rawName.replace(entrepreneurPrefix,'')};
  if(document.kind==='renewal'||document.kind==='contract') {
    const personalName=fullName.trim().replace(entrepreneurPrefix,'');
    prepared.performerCaption=personalName===fullName.trim()?fullName:'Индивидуальный предприниматель\n'+personalName;
  }
  const pdfDocument=['renewal','contract'].includes(document.kind)?prepared:{...prepared,services:document.services.map(row=>({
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

const validExpertDate=date=>/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
export function expertDocumentContracts(owner,lines) {
  const profile=owner?.expertProfile;
  if(!profile) return [];
  return [profile,...(profile.history||[])].filter(contract=>contract.number&&validExpertDate(contract.contractDate||'')&&
    (!contract.type||Object.hasOwn(expertTypes,contract.type))&&lines.every(row=>row.appearance>=contract.contractDate&&(!contract.ends||row.appearance<=contract.ends)));
}
// Display only. These messages never modify payment eligibility or the reporting month.
export function expertAttention(owner,s,{admin=false,verified=false}={}){
  if(!s?.selfService||s.paid||s.prepared||s.demo)return [];
  const reasons=[];
  const organize=(problem,action)=>reasons.push(admin?problem+' '+action:problem+' Организатор уточнит данные.');
  if(s.expertSignature){
    const missing=['fullName','account','bank','bik','correspondent'].filter(k=>!owner?.requisites?.[k]);
    if(missing.length)organize('Для платёжки не заполнены поля «'+missing.map(k=>requisitesFields[k]).join('», «')+'».','Заполните их в карточке эксперта.');
    return reasons;
  }
  if(s.issue)organize((admin||verified)?'Сообщение об ошибке — «'+s.issue+'».':'Ожидается проверка реквизитов.','Проверьте и сохраните карточку эксперта.');
  if(!owner?.requisites?.fullName)organize('В карточке отсутствует ФИО по договору.','Заполните поле «ФИО по договору».');
  const lines=s.lines||[];
  if(!lines.length){organize('В заявке нет мероприятий.','Уточните состав заявки у эксперта.');return reasons}
  const dates=[];
  for(const [i,row] of lines.entries()){
    const fields=[];
    if(!row.title)fields.push('тему');
    if(!row.format)fields.push('формат');
    if(!row.duration)fields.push('длительность');
    if(!validExpertDate(row.appearance))fields.push('дату');
    else dates.push(row.appearance);
    if(!(row.amount>0)||row.rate!==row.amount||row.quantity!==1)fields.push('стоимость');
    if(fields.length)reasons.push('Мероприятие № '+(i+1)+' — '+(admin?'эксперту нужно уточнить ':'уточните ')+fields.join(', ')+' в заявке.');
  }
  const matches=expertDocumentContracts(owner,lines);
  if(matches.length){
    if(s.document?.contractKey&&!matches.some(c=>expertContractKey(c)===s.document.contractKey))
      organize('Договор в акте отличается от данных карточки.','Сверьте договор с выпущенным актом.');
    else if(!s.document&&matches.length>1&&!matches.some(c=>expertContractKey(c)===s.draftContract))
      reasons.push('Подходят несколько договоров. '+(admin?'Эксперту нужно выбрать договор при оформлении акта.':'Выберите договор для акта.'));
    return reasons;
  }
  if(dates.length!==lines.length)return reasons;
  const contracts=expertDocumentContracts(owner,[]);
  if(!contracts.length){
    const c=owner?.expertProfile;
    if(!c?.number)organize('В карточке нет номера договора.','Укажите номер подписанного договора.');
    if(!c?.contractDate)organize('Не указана дата договора.','Заполните дату договора в карточке.');
    else if(!validExpertDate(c.contractDate))organize('Дата договора указана неверно.','Исправьте дату договора.');
    if(c?.type&&!Object.hasOwn(expertTypes,c.type))organize('Неизвестный тип договора.','Выберите тип договора в карточке.');
    return reasons;
  }
  const uncovered=[...new Set(dates)].sort().filter(d=>!expertDocumentContracts(owner,[{appearance:d}]).length);
  if(!uncovered.length){
    const split=lines.every(l=>expertDocumentContracts(owner,[l]).length===1)&&!s.document&&!s.documentHistory?.length;
    reasons.push('Мероприятия относятся к разным договорам. '+(split?
      (admin?'Эксперту нужно разделить заявку по договорам.':'Нажмите «Разделить по договорам».'):
      'Организатору нужно сверить договоры для каждого мероприятия.'));
  }else{
    const periods=(admin||verified)?' Сроки в карточке — '+contracts.map(c=>
      contractDate(c.contractDate)+' — '+(c.ends?contractDate(c.ends):'без указанной даты окончания')).join(', ')+'.':'';
    organize('Даты вне срока договора — '+uncovered.map(contractDate).join(', ')+'.'+periods,
      'Сверьте даты выступлений и укажите соответствующий договор.');
  }
  return reasons;
}
export const expertContractKey=contract=>createHash('sha256')
  .update(JSON.stringify([contract.number,contract.contractDate,contract.type])).digest('hex');

// Only clause text and outline levels. Party details are supplied at rendering time.
export const contractForms = {
  services: [
    [0, "ПРЕДМЕТ ДОГОВОРА"],
    [1, "Исполнитель обязуется оказать Заказчику услуги в соответствии с условиями Договора и Заказами Заказчика, а Заказчик обязуется оплатить оказанные услуги."],
    [1, "Наименование и сроки оказания услуг определяются в Заказах Заказчика."],
    [1, "Исполнитель вправе оказывать услуги как лично, так и с привлечением третьих лиц, неся при этом полную ответственность за их действия."],
    [1, "По завершении услуг Исполнитель направляет Акт приема-передачи. Заказчик обязан подписать его или предоставить возражения в течение 10 рабочих дней."],
    [0, "СТОИМОСТЬ И ОПЛАТА"],
    [1, "Стоимость услуг определяется в каждом конкретном заказе."],
    [1, "Оплата производится путем перечисления денежных средств на счет Исполнителя."],
    [1, "Обязательства Заказчика по оплате считаются выполненными с момента списания денежных средств с расчетного счета Заказчика."],
    [0, "ОТВЕТСТВЕННОСТЬ СТОРОН"],
    [1, "Ответственность за качество оказываемых услуг несет Исполнитель. В случае привлечения Заказчика к ответственности третьими лицами в связи с некачественными услугами (низкий уровень компетентности и профессионализма Исполнителя, ложная информация, двусмысленная информация и т.п.), Исполнитель возмещает Заказчику все понесенные в этой связи расходы, в том числе штрафные санкции, взысканные с Заказчика или выплаченные им третьим лицам в досудебном и судебном порядке, расходы на оплату услуг представителей в рамках судебного производства и т.д."],
    [1, "В случае если по вине Исполнителя услуги оказываются с нарушением срока и это приводит к реальному ущербу для Заказчика, Исполнитель обязуется компенсировать реальный ущерб, понесенный Заказчиком."],
    [1, "Указанные в п. 3.1. — 3.2 Договора суммы Заказчик вправе удержать из вознаграждения Исполнителя в порядке, предусмотренном ст. 328 ГК РФ, известив об этом Исполнителя электронным способом (Раздел 5 Договора)."],
    [1, "Все споры и разногласия между сторонами разрешаются путем переговоров. При этом претензионный порядок разрешения споров является обязательным. Получатель претензии в течение 10 календарных дней со дня получения претензии, письменно уведомляет заявителя претензии о результатах рассмотрения претензии. При недостижении соглашения в установленный настоящем пункте срок спор передается на рассмотрение в суд в соответствии с действующим законодательством Российской Федерации по месту нахождения Заказчика."],
    [1, "Претензии могут быть направлены способом, предусмотренным Разделом 5 Договора."],
    [0, "КОНФИДЕНЦИАЛЬНОСТЬ"],
    [1, "Стороны обязуются сохранять конфиденциальность полученной информации."],
    [1, "К конфиденциальной информации относятся, среди прочего, сведения, знания или данные (в письменной, устной, электронной, графической или иной форме), такие как:"],
    [2, "информация, полученная Исполнителем при взаимодействии с Заказчиком в рамках исполнения условий Договора;"],
    [2, "любая информация технического, коммерческого, финансового характера, прямо или косвенно относящаяся к деятельности Заказчика или его партнеров (как юридических, так и физических лиц);"],
    [2, "творческие и коммерческие планы Заказчика;"],
    [2, "информация о гражданско-правовых взаимоотношениях Заказчика и Исполнителя;"],
    [2, "информация о взаимоотношениях Заказчика с контрагентами;"],
    [2, "контактные данные и иные сведения о контрагентах Заказчика (в том числе о исполнителях Заказчика);"],
    [2, "сведения о фактах заключения, а также содержании договоров, заключенных Заказчиком с его контрагентами, а также сведения о содержании, объеме и условиях их сотрудничества;"],
    [2, "сведения о фактах проведения переговоров Заказчиком с потенциальными контрагентами и о содержании таких переговоров;"],
    [2, "сведения, содержащиеся в базах данных и информационных системах, используемых Заказчиком и его контрагентами;"],
    [2, "сведения о методах ведения бизнеса и управления проектами, внутренних стандартах, реализуемых Заказчиком в повседневной деловой практике, его маркетинговой стратегии и предполагаемых направлениях развития деятельности, о содержании локальных нормативных актов, принятых Заказчиком;"],
    [2, "финансовая информация, включая сведения о материальных и нематериальных активах, принадлежащих Заказчику, его прибылях и убытках, ходе и содержании переговоров по вопросам приобретения и отчуждения имущества, иные финансовые данные;"],
    [2, "переписка Заказчика с контрагентами, клиентами и государственными органами, списки клиентов, порядок формирования цен, данные исследований, имена, номера телефонов, адреса, места нахождения, обязанности и данные о вознаграждении других исполнителей, работников и представителей Заказчика;"],
    [2, "техническая информация, любые пароли и логины для доступа к информационным системам  Заказчика и контрагентов Заказчика, методы организации работы, анализа, кодирования, тестирования и дизайна, алгоритмы, исходные и компилированные коды, исполняемые программы, сценарии, модели, схемы, базы данных и описания их структур, ноу-хау, изобретения, патенты и любые рабочие документы, связанные с выполняемыми проектами, включая информацию об архитектуре, функциональности и использовании разрабатываемых и тестируемых систем, методологии и программном обеспечении, используемых для разработки;"],
    [2, "персональные данные физических лиц, обработку которых осуществляет Заказчик, в том числе персональные данные, доступ к которым был предоставлен Исполнителю в рамках сотрудничества с Заказчиком;"],
    [2, "данные о клиентах и контрагентах Заказчика, в том числе контактные данные, данные об аккаунтах в мессенджерах и социальных сетях, в том числе полученные из воронок и CRM;"],
    [2, "любая информация третьих лиц, представленная Заказчику на условиях конфиденциальности, включая любые сведения о хозяйственной деятельности, технологиях, алгоритмах, программном обеспечении, и иные не находящиеся в открытом доступе данные контрагентов Заказчика;"],
    [2, "иная информация (документы, носители данных), помеченная «Конфиденциально», «Коммерческая тайна», «Конфиденциальная информация» и т. п., и любые сведения, которые можно на разумных основаниях считать конфиденциальными. Во избежание сомнений, любая информация Заказчика, доступ к которой был получен Исполнителем в рамках сотрудничества с Заказчиком, является Конфиденциальной информацией."],
    [1, "Срок действия режима конфиденциальности — 5 лет после прекращения Договора."],
    [1, "В случае раскрытия или неправомерного использования конфиденциальной информации Исполнитель обязуется: компенсировать Заказчику все возникшие в связи с этим убытки, уплатить штраф в размере 500 000,00 (пятьсот тысяч) рублей — независимо от того, был ли умысел на распространение информации. Штраф подлежит уплате в досудебном порядке в течение трёх дней с даты получения Исполнителем уведомления от Заказчика."],
    [0, "ЭЛЕКТРОННОЕ ВЗАИМОДЕЙСТВИЕ"],
    [1, "Договор, приложения и дополнительные соглашения к нему могут быть оформлены двумя способами:"],
    [-1, "путём подписания бумажных экземпляров собственноручной подписью;"],
    [-1, "в электронной форме с использованием простой электронной подписи (ПЭП)."],
    [1, "Документ, подписанный ПЭП, имеет юридическую силу, равнозначную бумажному документу с собственноручной подписью."],
    [1, "Стороны подтверждают своё участие в электронном взаимодействии в рамках действующего законодательства и признают, что электронные документы, подписанные ПЭП, равнозначны бумажным документам с собственноручной подписью."],
    [1, "При подписании документа ПЭП идентификация сторон осуществляется через:"],
    [-1, "адрес электронной почты (открытая часть ключа ПЭП);"],
    [-1, "пароль от почтового ящика (закрытая часть ключа ПЭП)."],
    [1, "Для электронного взаимодействия применяются почтовые ящики, указанные в Разделе 7 Договора."],
    [1, "Каждая из сторон подтверждает:"],
    [-1, "указанные в Разделе 7 Договора электронные адреса принадлежат ей либо используются исключительно ею;"],
    [-1, "пароли от почтовых ящиков неизвестны третьим лицам;"],
    [-1, "исключена возможность подписания документов (в т. ч. ПЭП) неуполномоченными лицами."],
    [1, "Порядок направления сканированных документов:"],
    [2, "Заинтересованная сторона оформляет документ на бумаге, подписывает его собственноручно и сканирует в формате PDF, JPEG или JPG."],
    [2, "Сканированная копия прикрепляется к электронному письму и отправляется с официального почтового ящика отправителя на адрес получателя."],
    [2, "Документ считается полученным в дату его отправки, независимо от фактической даты получения письма."],
    [1, "Электронные документы, подписанные сторонами (в т. ч. с использованием ПЭП), имеют силу собственноручно подписанных документов."],
    [1, "Стороны обязуются регулярно проверять свои почтовые ящики на наличие писем от контрагента."],
    [1, "Стороны осознают и принимают все последствия, связанные с непроверкой электронной почты."],
    [1, "При смене электронного адреса, указанного в Разделе 7 Договора, сторона обязана: незамедлительно уведомить контрагента в течении одного рабочего дня и предоставить новые контактные данные (электронные адреса и номера телефонов)."],
    [0, "ЗАКЛЮЧИТЕЛЬНЫЕ ПОЛОЖЕНИЯ"],
    [1, "Договор вступает в силу с даты его подписания сторонами и действует в течение 1 (одного) года."],
    [1, "Вопросы, не урегулированные положениями Договора, разрешаются в соответствии с действующим законодательством Российской Федерации."],
    [1, "Исполнитель вправе отказаться от исполнения договорных обязательств при условии полного возмещения Заказчику всех причинённых убытков, предварительно уведомив Заказчика не менее чем за 30 (тридцать) календарных дней до предполагаемой даты прекращения обязательств. Исполнитель направляет уведомление способом, предусмотренным разделом 5 Договора."],
    [1, "Заказчик вправе в одностороннем порядке расторгнуть Договор, направив Исполнителю соответствующее уведомление способом, установленным разделом 5 Договора. Договор считается расторгнутым с момента направления указанного уведомления Исполнителю."],
    [1, "Исполнитель дает согласие Заказчику на обработку персональных данных: Фамилии, имени, отчества, паспортных данных, номера телефона, адреса электронной почты, платежных реквизитов, учетный номер налогоплательщика, адреса проживания с целью заключения и исполнения Договора. Обработка персональных данных осуществляется Заказчиком, а также иными лицами, которые привлекаются к обработке или получают персональные данные в указанных целях, к которым, в частности, могут относиться: компании группы (при наличии таковых), контрагенты, в том числе предоставляющие услуги поддержки информационных систем, транспортные, консультационные, юридические и аудиторские услуги, бухгалтерские и налоговые услуги, государственные/муниципальные органы. Заказчик вправе привлекать третьих лиц в указанных целях без дополнительного согласия Исполнителя при обеспечении конфиденциальности и безопасности персональных данных. Заказчик обрабатывает персональные данные любыми допустимыми способами в течение срока действия Договора и связанных правоотношений, а также сроков, установленных законодательством Российской Федерации (в частности, 5 лет для бухгалтерского и налогового учета)."],
    [0, "РЕКВИЗИТЫ И ПОДПИСИ СТОРОН"],
  ],
  mixed: [
    [0, "ПРЕДМЕТ ДОГОВОРА"],
    [1, "Основные обязательства Исполнителя:"],
    [2, "Создание Произведения в соответствии с условиями Договора и техническим заданием Заказчика;"],
    [2, "Передача исключительных прав на Произведение Заказчику;"],
    [2, "Оказание согласованных услуг в установленные сроки."],
    [1, "Исполнитель обеспечивает наличие необходимого оборудования, современное программное обеспечение, стабильное интернет-соединение."],
    [0, "ПОРЯДОК ОПЛАТЫ ВОЗНАГРАЖДЕНИЯ ИСПОЛНИТЕЛЮ"],
    [1, "Размер вознаграждения Исполнителя и условия его выплаты определяются в Заказе Заказчика"],
    [1, "Вознаграждение выплачивается Заказчиком в  безналичной форме по банковским реквизитам Исполнителя, указанным в реквизитах Договора."],
    [1, "Оплата считается осуществленной с момента списания денежных средств с расчётного счёта Заказчика."],
    [1, "Получение Исполнителем вознаграждения по Договору является исчерпывающей реализацией им своего права на получение каких-либо выплат за использование Заказчиком Произведения, в том числе за использование производных результатов интеллектуальной деятельности, потенциально охраноспособных решений и любых других отдельных элементов и частей Произведения."],
    [0, "ПЕРЕДАЧА ПРАВ И ИСПОЛЬЗОВАНИЕ"],
    [1, "По окончанию оказания услуг и готовности Произведения к передаче Исполнитель направляет Заказчику Акт приема-передачи оказанных услуг и Произведения (далее Акт) (способ передачи Произведения указывается Заказчиком в Заказе к Договору). Заказчик рассматривает представленный Исполнителем Акт и Произведение и либо подписывает Акт, либо извещает Исполнителя о необходимости внесения поправок и доработок, с указанием требуемых исправлений и сроков исполнения. При получении указаний Заказчика о внесении поправок и доработок. Исполнитель обязуется в срок, не более 2 (двух) дней (если Сторонами не согласовано иное) внести требуемые исправления."],
    [1, "Исключительное право на Произведение отчуждается в полном объеме и переходит от Исполнителя к Заказчику в момент создания Произведения Исполнителем. При этом Заказчику будет принадлежать исключительное право использовать Произведение в соответствии со ст. 1229 Гражданского кодекса Российской Федерации в любой форме и любым не противоречащим закону способом, в том числе способами, указанными в п. 2 ст. 1270 Гражданского кодекса Российской Федерации."],
    [1, "Исполнитель предоставляет Заказчику право осуществлять редактирование, оформление Произведения любым способом по усмотрению Заказчика, в том числе на внесение изменений, сокращений и дополнений, снабжение Произведения при его использовании иллюстрациями, предисловиями, послесловиями, комментариями или какими бы то ни было пояснениями."],
    [1, "Исполнитель предоставляет Заказчику право изменить наименование Произведения по своему усмотрению."],
    [1, "Исполнитель разрешает заказчику и иным лицам, которые будут использовать Произведение с согласия Заказчика, осуществлять использование Произведения без указания имени Исполнителя, то есть анонимно."],
    [1, "За Исполнителем сохраняются личные неимущественные права."],
    [1, "Заказчик обязуется соблюдать личные неимущественные права Исполнителя в пределах, установленных законодательством Российской Федерации и настоящим Договором."],
    [1, "Все расходы на создание Произведения Исполнитель несет за свой счет."],
    [1, "Услуги по Договору считаются оказанными Исполнителем надлежащим образом и в полном объеме в случае подписания Сторонами Акта согласно условиям настоящего раздела Договора."],
    [0, "ГАРАНТИИ ПО ДОГОВОРУ"],
    [1, "Исполнитель гарантирует, что он будет являться единственным автором, обладающим правами на Произведение в объеме, необходимом для исполнения Договора, а также, что на момент вступления в силу Договора Исполнителю ничего не известно о правах третьих лиц, которые могут быть нарушены созданием Произведения и отчуждением исключительного права на него по Договору;"],
    [1, "Исполнитель гарантирует, что на момент перехода прав на Произведение к Заказчику созданное Произведение не нарушает никаких прав третьих лиц, в том числе не порочит честь, достоинство и деловую репутацию, и не нарушает действующее законодательство Российской Федерации, а также, что на момент перехода прав на Произведение к Заказчику Исполнитель не будет связан какими-либо обязательствами с третьими лицами, способными тем или иным образом помешать полному или частичному осуществлению всех положений договора."],
    [0, "ОТВЕТСТВЕННОСТЬ СТОРОН"],
    [1, "За неисполнение, либо ненадлежащее исполнение своих обязательств, предусмотренных Договором, Стороны несут ответственность в соответствии с действующим законодательством Российской Федерации."],
    [1, "В случае если Заказчик понес убытки в результате несоблюдения Исполнителем гарантий, предусмотренных в Разделе 4 Договора (в том числе в результате претензий со стороны третьих лиц) Договора, Исполнитель обязан возместить Заказчику все убытки, в том числе судебные расходы и расходы на оплату услуг представителей."],
    [1, "В случае неисполнения или ненадлежащего исполнения Договора Исполнитель обязан возвратить Заказчику аванс, а также уплатить ему неустойку в размере 0,5 % от общей суммы вознаграждения. При этом общий размер указанных выплат ограничен суммой реального ущерба, причиненного Заказчику."],
    [1, "В случае предъявления Заказчиком требования об уплате штрафа в соответствии с п. 5.2, 5.3. Договора, Исполнитель выплачивает штраф в досудебном порядке не позднее 10 (десяти) дней с момента заявления соответствующего требования Заказчиком, направленного способом, предусмотренным Разделом 7 Договора, путем перечисления денежных средств на расчетный счет Заказчика."],
    [0, "ФОРС-МАЖОР"],
    [1, "Стороны освобождаются от ответственности за частичное или полное неисполнение обязательств по Договору, если это неисполнение явилось следствием обстоятельств непреодолимой силы, которые возникли после его заключения, либо если неисполнение обязательств Сторонами по Договору явилось следствием событий чрезвычайного характера, которые Стороны не могли ни предвидеть, ни предотвратить разумными мерами."],
    [1, "К обстоятельствам непреодолимой силы относятся события, на которые Сторона не может оказывать влияния и за возникновение которых она не несет ответственности, как то: война, восстание, землетрясение, наводнение, пожар или подобные явления, забастовка, правительственные постановления, распоряжения (указы) государственных органов (Президента РФ), законы и иные документы компетентных органов, принятые после подписания Договора и делающие невозможным исполнение обязательств, установленных настоящим Договором, а также действия государственных или муниципальных органов и их представителей, препятствующих выполнению условий Договора, и другие непредвиденные обстоятельства, в том числе неполадки городской электросети, а также отсутствия интернет соединения по вине органов государственной власти."],
    [1, "Сторона, ссылающаяся на обстоятельства непреодолимой силы, обязана информировать другую Сторону о наступлении подобных обстоятельств в письменной форме с приложением копий соответствующих документов. Информация должна содержать данные о характере обстоятельств, а также оценку их влияния на исполнение Стороной своих обязательств по Договору и на срок исполнения обязательств."],
    [1, "В случае возникновения обстоятельств непреодолимой силы срок выполнения обязательств по Договору отодвигается соразмерно времени, в течение которого действуют такие обстоятельства и их последствия."],
    [1, "В случае если обстоятельства непреодолимой силы действуют более 3 (трех) месяцев, Договор считается расторгнутым без каких-либо взаимных обязательств."],
    [0, "ЭЛЕКТРОННОЕ ВЗАИМОДЕЙСТВИЕ"],
    [1, "Договор, приложения и дополнительные соглашения к нему могут быть оформлены двумя способами:"],
    [-1, "путём подписания бумажных экземпляров собственноручной подписью;"],
    [-1, "в электронной форме с использованием простой электронной подписи (ПЭП)."],
    [1, "Документ, подписанный ПЭП, имеет юридическую силу, равнозначную бумажному документу с собственноручной подписью."],
    [1, "Стороны подтверждают своё участие в электронном взаимодействии в рамках действующего законодательства и признают, что электронные документы, подписанные ПЭП, равнозначны бумажным документам с собственноручной подписью."],
    [1, "При подписании документа ПЭП идентификация сторон осуществляется через:"],
    [-1, "адрес электронной почты (открытая часть ключа ПЭП);"],
    [-1, "пароль от почтового ящика (закрытая часть ключа ПЭП)."],
    [1, "Для электронного взаимодействия применяются почтовые ящики, указанные в Разделе 13 Договора."],
    [1, "Каждая из сторон подтверждает:"],
    [-1, "указанные в Разделе 13 Договора электронные адреса принадлежат ей либо используются исключительно ею;"],
    [-1, "пароли от почтовых ящиков неизвестны третьим лицам;"],
    [-1, "исключена возможность подписания документов (в т. ч. ПЭП) неуполномоченными лицами."],
    [1, "Порядок направления сканированных документов:"],
    [2, "Заинтересованная сторона оформляет документ на бумаге, подписывает его собственноручно и сканирует в формате PDF, JPEG или JPG."],
    [2, "Сканированная копия прикрепляется к электронному письму и отправляется с официального почтового ящика отправителя на адрес получателя."],
    [2, "Документ считается полученным в дату его отправки, независимо от фактической даты получения письма."],
    [1, "Электронные документы, подписанные сторонами (в т. ч. с использованием ПЭП), имеют силу собственноручно подписанных документов."],
    [1, "Стороны обязуются регулярно проверять свои почтовые ящики на наличие писем от контрагента."],
    [1, "Стороны осознают и принимают все последствия, связанные с непроверкой электронной почты."],
    [1, "При смене электронного адреса, указанного в Разделе 13 Договора, сторона обязана: незамедлительно уведомить контрагента в течении одного рабочего дня и предоставить новые контактные данные (электронные адреса и номера телефонов)."],
    [0, "РАЗРЕШЕНИЕ СПОРОВ"],
    [1, "Все споры и разногласия, которые могут возникнуть из Договора или в связи с ним, Стороны будут пытаться разрешать путем переговоров. Если Стороны не придут к соглашению по спорному вопросу, они обращаются в суд по месту нахождения Заказчика после соблюдения претензионного порядка."],
    [1, "Сторона, получившая претензию обязана дать на нее ответ в течение десяти рабочих дней со дня получения."],
    [1, "Претензии могут быть направлены способом, предусмотренным Разделом 7 Договора."],
    [0, "КОНФИДЕНЦИАЛЬНОСТЬ"],
    [1, "Под конфиденциальной информацией понимается любая информация, в отношении которой Заказчик ограничил доступ и предпринял меры по обеспечению конфиденциальности, к которой у неограниченного круга третьих лиц нет свободного доступа на законном основании, и которая имеет действительную или потенциальную ценность для Заказчика или третьих лиц, в том числе информация, в отношении которой Заказчиком введен режим коммерческой тайны."],
    [1, "К конфиденциальной информации относятся, среди прочего, сведения, знания или данные (в письменной, устной, электронной, графической или иной форме), такие как:"],
    [2, "любая информация технического, коммерческого, финансового характера, прямо или косвенно относящаяся к деятельности Заказчика или его партнеров (как юридических, так и физических лиц);"],
    [2, "творческие и коммерческие планы Заказчика;"],
    [2, "информация о гражданско-правовых взаимоотношениях Заказчика и Исполнителя;"],
    [2, "информация о взаимоотношениях внутри коллектива Заказчика;"],
    [2, "контактные данные и иные сведения о контрагентах Заказчика (в том числе о исполнителях и сотрудниках Заказчика);"],
    [2, "сведения о фактах заключения, а также содержании договоров, заключенных Заказчиком с его контрагентами, а также сведения о содержании, объеме и условиях их сотрудничества;"],
    [2, "сведения о фактах проведения переговоров Заказчиком с потенциальными контрагентами и о содержании таких переговоров;"],
    [2, "сведения, содержащиеся в базах данных и информационных системах, используемых Заказчиком и его контрагентами;"],
    [2, "сведения о методах ведения бизнеса и управления проектами, внутренних стандартах, реализуемых Заказчиком в повседневной деловой практике, его маркетинговой стратегии и предполагаемых направлениях развития деятельности, о содержании локальных нормативных актов, принятых Заказчиком;"],
    [2, "финансовая информация, включая сведения о материальных и нематериальных активах, принадлежащих Заказчику, его прибылях и убытках, ходе и содержании переговоров по вопросам приобретения и отчуждения имущества, иные финансовые данные;"],
    [2, "переписка Заказчика с контрагентами, клиентами и государственными органами, списки клиентов, порядок формирования цен, данные исследований, имена, номера телефонов, адреса, места нахождения, обязанности и данные о вознаграждении других исполнителей, работников и представителей Заказчика;"],
    [2, "техническая информация, любые пароли и логины для доступа к информационным системам  Заказчика и контрагентов Заказчика, методы организации работы, анализа, кодирования, тестирования и дизайна, алгоритмы, исходные и компилированные коды, исполняемые программы, сценарии, модели, схемы, базы данных и описания их структур, ноу-хау, изобретения, патенты и любые рабочие документы, связанные с выполняемыми проектами, включая информацию об архитектуре, функциональности и использовании разрабатываемых и тестируемых систем, методологии и программном обеспечении, используемых для разработки;"],
    [2, "персональные данные, доступ к которым был предоставлен Исполнителю в рамках сотрудничества с Заказчиком;"],
    [2, "любая информация третьих лиц, представленная Заказчику на условиях конфиденциальности, включая любые сведения о хозяйственной деятельности, технологиях, алгоритмах, программном обеспечении, и иные не находящиеся в открытом доступе данные контрагентов Заказчика;"],
    [2, "иная информация (документы, носители данных), помеченная «Конфиденциально», «Коммерческая тайна», «Конфиденциальная информация» и т. п., и любые сведения, которые можно на разумных основаниях считать конфиденциальными. Во избежание сомнений, любая информация Заказчика, доступ к которой был получен Исполнителем в рамках сотрудничества с Заказчиком, является Конфиденциальной информацией."],
    [1, "Обязательства по сохранению конфиденциальности сохраняют свою силу и после прекращения срока действия настоящего Договора течение последующих пяти лет."],
    [1, "В случае разглашения конфиденциальной информации, Исполнитель обязан возместить Заказчику понесенные в связи с этим убытки."],
    [1, "В случае разглашения (распространения) или использования конфиденциальной информации, Исполнитель обязан возместить Заказчику понесенные в связи с этим убытки, а также выплатить штраф в размере 500 000 (пятьсот тысяч) рублей, вне зависимости от наличия умысла к распространению конфиденциальной информации. Штраф выплачивается в досудебном порядке Исполнителем Заказчику в течение трех дней с момента получения уведомления последнего."],
    [0, "СРОК И ТЕРРИТОРИЯ ДЕЙСТВИЯ ДОГОВОРА"],
    [1, "Договор вступает в силу с даты его подписания сторонами и действует в течение 1 (одного) года."],
    [1, "Прекращение действия Договора не освобождает Стороны от ответственности за его нарушение."],
    [1, "Договор действует на территории всех стран мира, и в интерактивной информационной сети Интернет."],
    [0, "ИЗМЕНЕНИЕ И ДОСРОЧНОЕ РАСТОРЖЕНИЕ ДОГОВОРА"],
    [1, "Договор может быть изменен и досрочно расторгнут на основании Соглашения Сторон, которое может быть заключено, в том числе, способом, предусмотренным Разделом 7 Договора."],
    [1, "По требованию одной из Сторон Договор может быть изменен или расторгнут по решению суда при существенном нарушении Договора другой Стороной, а также в иных случаях, предусмотренных законодательством РФ."],
    [1, "Исполнитель имеет право в одностороннем внесудебном порядке отказаться от исполнения Договора с последствиями в виде его расторжения в случае существенного (сроком более 10 дней) нарушения Заказчиком срока выплаты вознаграждения."],
    [1, "Заказчик также вправе отказаться от Договора и/или Заказа непосредственно по окончании срока, установленного для исполнения Заказа, если Заказ к этому времени не исполнен, а из его условий явно вытекает, что при нарушении срока исполнения Заказа Заказчик утрачивает интерес к Договору или Заказу."],
    [0, "ЗАКЛЮЧИТЕЛЬНЫЕ ПОЛОЖЕНИЯ"],
    [1, "По всем вопросам, не урегулированным Договором, Стороны будут руководствоваться действующим законодательством Российской Федерации."],
    [1, "Договор составлен в электронной форме и подписан Сторонами в порядке, предусмотренном Разделом 7 Договора."],
    [1, "При возникновении ситуации, когда третье лицо оспаривает права Заказчика на Произведение после передачи исключительных прав, Стороны обязуются незамедлительно уведомить друг друга о возникшей ситуации, организовать и провести мероприятия по защите интересов Заказчика, обеспечить выполнение всех обязательств по Договору в полном объеме."],
    [2, "Исполнитель гарантирует активное участие в разрешении спорных ситуаций, предоставление необходимой документации, оказание консультационной поддержки."],
    [2, "Заказчик вправе требовать полного соблюдения условий Договора, ожидать своевременной реакции от Исполнителя, получать информацию о ходе урегулирования спора. Обеспечение постоянного взаимодействия между Сторонами осуществляется до полного разрешения ситуации"],
    [1, "В случае если Заказчику будут предъявлены претензии или иски по поводу нарушения прав третьих лиц в связи с использованием авторских прав по Договору, Заказчик извещает об этом Исполнителя. Заказчик обязуется урегулировать такие претензии или обеспечить судебную защиту способами, предусмотренными ст. ст. 1250, 1252, 1253 Гражданского кодекса Российской Федерации. Понесенные Заказчиком расходы и убытки в результате урегулирования указанных претензий или судебных процессов возлагаются на Исполнителя."],
    [1, "Исполнитель дает согласие Заказчику на обработку персональных данных: Фамилии, имени, отчества, паспортных данных, номера телефона, адреса электронной почты, платежных реквизитов, учетный номер налогоплательщика, адреса проживания с целью заключения и исполнения Договора. Обработка персональных данных осуществляется Заказчиком, а также иными лицами, которые привлекаются к обработке или получают персональные данные в указанных целях, к которым, в частности, могут относиться: компании группы (при наличии таковых), контрагенты, в том числе предоставляющие услуги поддержки информационных систем, транспортные, консультационные, юридические и аудиторские услуги, бухгалтерские и налоговые услуги, государственные/муниципальные органы. Заказчик вправе привлекать третьих лиц в указанных целях без дополнительного согласия Исполнителя при обеспечении конфиденциальности и безопасности персональных данных. Заказчик обрабатывает персональные данные любыми допустимыми способами в течение срока действия Договора и связанных правоотношений, а также сроков, установленных законодательством Российской Федерации (в частности, 5 лет для бухгалтерского и налогового учета)."],
    [0, "РЕКВИЗИТЫ И ПОДПИСИ СТОРОН"],
  ],
  author: [
    [0, "Предмет порядок исполнения Договора"],
    [1, "Автор обязуется за вознаграждение лично создать Произведение, в соответствии с условиями Договора и заказами Заказчика, являющимися Приложениями к Договору и его неотъемлемой частью, (далее – Произведение), передать Произведение и исключительные права на него Заказчику на условиях Договора."],
    [1, "Срок создания, объём, характеристики Произведения указываются в Заказе Заказчика. Все расходы на создание Произведения Автор несет за свой счет."],
    [1, "Исключительное право на Произведение отчуждается в полном объеме и переходит от Автора к Заказчику с момента полной оплаты вознаграждения за соответствующее Произведение. При этом Заказчику будет принадлежать исключительное право использовать Произведение в соответствии со ст. 1229 Гражданского кодекса Российской Федерации в любой форме и любым не противоречащим закону способом, в том числе способами, указанными в п. 2 ст. 1270 Гражданского кодекса Российской Федерации. Право на использование (публикацию) переходит к Заказчику с момента публикации  или подписания акта приема-передачи, в зависимости от того, какое событие наступит раньше."],
    [1, "За Автором сохраняются личные неимущественные права на Произведение."],
    [-2, "Приемка созданных Произведений"],
    [1, "По готовности Произведения Автор передает Произведение Заказчику по акту приема-передачи Произведения. Заказчик рассматривает представленное Произведение в течение 2 (двух) дней и либо подписывает акт приема-передачи Произведения, либо извещает Автора о необходимости внесения поправок и доработок, с указанием требуемых исправлений и сроков исполнения. При получении указаний Заказчика о внесении поправок и доработок Автор обязуется в срок, не более 2 (двух) дней (если Сторонами не согласовано иное) внести требуемые исправления и повторно представить Произведение. В случае, если Заказчик в течение 2 (двух) дней не подписал акт и не направил замечания, Произведение считается принятым без правок. Публикация Произведения Заказчиком на площадках,определяемых Заказчиком, произведенная в течение 10 (десяти) рабочих дней с момента направления Произведения Автором, означает приемку Произведения в редакции, представленной Автором."],
    [-2, "Соглашение об электронном взаимодействии"],
    [1, "Заключение Договора, а также обмен юридически значимыми сообщениями может осуществляется Сторонами как оригиналами на бумажных носителях, подписанными собственноручной подписью, так и электронным способом посредством подписания документов простой электронной подписью (ПЭП)."],
    [1, "Стороны признают себя участниками электронного взаимодействия в соответствии с действующим законодательством и соглашаются, что все документы в электронной форме, подписанные простой электронной подписью, признаются электронными документами, равнозначными документам на бумажных носителях, подписанным собственноручной подписью."],
    [1, "Электронный документооборот производится Сторонами по адресам электронной почты, указанных в Договоре. При подписании документа ПЭП идентификация личностей Сторон производится через адреса их электронных почтовых ящиков и пароли к ним. При этом, адрес электронного почтового ящика будет являться открытой частью ключа ПЭП, а пароль к нему – закрытой частью ключа ПЭП. Стороны гарантируют, что третьим лицам не известны пароли от электронных почтовых ящиков Сторон. Каждая из Сторон исключила возможность подписания документов (в том числе ПЭП) неуполномоченными лицами."],
    [1, "В целях оперативного решения вопросов, возникающих в ходе исполнения Договора, Стороны вправе обмениваться сообщениями в согласованных мессенджерах по номерам телефонов, указанным в реквизитах Договора."],
    [0, "Вознаграждение Автора. Порядок расчетов"],
    [1, "Размер и порядок выплаты вознаграждения Автора за создание Произведения согласовывается Сторонами в Заказе Заказчика."],
    [1, "Вознаграждение выплачивается Заказчиком Автору в безналичной форме по реквизитам Автора, указанным в Договоре в течение 5 (пяти) дней с момента подписания Акта приема-передачи."],
    [1, "Моментом оплаты вознаграждения Автору считается момент списания денежных средств с расчетного счета Заказчика."],
    [1, "В случае изменения реквизитов Автора, указанных в Договоре, он обязуется незамедлительно сообщить Заказчику измененные реквизиты в порядке, предусмотренным условиями взаимодействия по Договору. В противном случае все негативные последствия, связанные с неисполнением данного условия, ложатся на Автора."],
    [1, "Получение Автором вознаграждения по Договору является исчерпывающей реализацией им своего права на получение каких-либо выплат за использование Заказчиком Произведения, в том числе за использование производных результатов интеллектуальной деятельности, потенциально охраноспособных решений и любых других отдельных элементов и частей Произведения."],
    [1, "После получения вознаграждения, Автор обязуется сформировать чек на сумму полученного вознаграждения и обеспечить его передачу Заказчику в соответствии с правилами статьи 14 Федерального закона от 27 ноября 2018 г. № 422-ФЗ."],
    [0, "Гарантии по Договору"],
    [1, "Автор гарантирует, что:"],
    [2, "он будет являться единственным автором, обладающим правами на Произведение в объеме, необходимом для исполнения Договора;"],
    [2, "на момент вступления в силу Договора Автору ничего не известно о правах третьих лиц, которые могут быть нарушены созданием Произведения и отчуждением исключительного права на него по Договору;"],
    [2, "на момент заключения Договора Автор дееспособен, действует в своих интересах без принуждения;"],
    [2, "на момент перехода прав на Произведение к Заказчику передача Заказчику исключительного права произойдет на законных основаниях, без какого бы то ни было нарушения прав и/или законных интересов третьих лиц;"],
    [2, "на момент перехода прав на Произведение к Заказчику созданное Произведение не нарушает никаких прав третьих лиц, в том числе не порочит честь, достоинство и деловую репутацию, и не нарушает действующее законодательство Российской Федерации;"],
    [2, "на момент перехода прав на Произведение к Заказчику Автор не будет связан какими-либо обязательствами с третьими лицами, способными тем или иным образом помешать полному или частичному осуществлению всех положений Договора."],
    [1, "Заказчик гарантирует, что предоставленные Автору материалы, сведения и творческие задания не нарушают прав третьих лиц, включая права интеллектуальной собственности, и не содержат информации, распространение которой запрещено законом."],
    [0, "Ответственность Сторон"],
    [1, "В случае если Заказчик понес убытки в результате несоблюдения Автором гарантий, предусмотренных Договором (в том числе в результате претензий со стороны третьих лиц) Договора, Автор обязан возместить Заказчику все убытки, в том числе судебные расходы и расходы на оплату услуг представителей. Общий размер ответственности Автора по настоящему Договору ограничен суммой реального ущерба, причиненного Заказчику, в соответствии с п. 1 ст. 1290 ГК РФ."],
    [1, "В случае просрочки передачи Произведения Заказчик вправе потребовать от Автора уплаты штрафа в размере 0,1% от размера вознаграждения по настоящему Договору за каждый день просрочки, но не более 10% от общей суммы вознаграждения.."],
    [1, "В случае предъявления Заказчиком требования об уплате штрафа, убытков, понесенных расходов на защиту своих прав, Автор вправе представить письменные возражения в течение 5 (пяти) рабочих дней. При отсутствии возражений или при признании требований обоснованными Автор выплачивает указанные суммы в досудебном порядке не позднее 10 (десяти) дней с момента истечения срока для возражений путем перечисления денежных средств на расчетный счет Заказчика."],
    [1, "В случае просрочки оплаты вознаграждения, предусмотренного настоящим Договором, Заказчик обязан уплатить Автору пени в размере 0,1% от суммы задолженности за каждый день просрочки, но не более 10% от общей суммы вознаграждения."],
    [0, "Форс-мажор"],
    [1, "Стороны освобождаются от ответственности за частичное или полное неисполнение обязательств по Договору, если это неисполнение явилось следствием обстоятельств непреодолимой силы, которые возникли после его заключения, либо если неисполнение обязательств Сторонами по Договору явилось следствием событий чрезвычайного характера, которые Стороны не могли ни предвидеть, ни предотвратить разумными мерами."],
    [1, "К обстоятельствам непреодолимой силы относятся события, на которые Сторона не может оказывать влияния и за возникновение которых она не несет ответственности, как то: война, восстание, землетрясение, наводнение, пожар или подобные явления, забастовка, правительственные постановления, распоряжения (указы) государственных органов (Президента РФ), законы и иные документы компетентных органов, принятые после подписания Договора и делающие невозможным исполнение обязательств, установленных настоящим Договором, а также действия государственных или муниципальных органов и их представителей, препятствующих выполнению условий Договора, и другие непредвиденные обстоятельства, в том числе неполадки городской электросети."],
    [1, "Сторона, ссылающаяся на обстоятельства непреодолимой силы, обязана информировать другую Сторону о наступлении подобных обстоятельств в письменной форме с приложением копий соответствующих документов. Информация должна содержать данные о характере обстоятельств, а также оценку их влияния на исполнение Стороной своих обязательств по Договору и на срок исполнения обязательств."],
    [1, "В случае возникновения обстоятельств непреодолимой силы срок выполнения обязательств по Договору отодвигается соразмерно времени, в течение которого действуют такие обстоятельства и их последствия."],
    [1, "В случае если обстоятельства непреодолимой силы действуют более 3 (трех) месяцев, Договор считается расторгнутым без каких-либо взаимных обязательств."],
    [0, "Конфиденциальность"],
    [1, "Под конфиденциальной информацией понимается любая информация, в отношении которой Заказчик ограничил доступ и предпринял меры по обеспечению конфиденциальности, к которой у неограниченного круга третьих лиц нет свободного доступа на законном основании, и которая имеет действительную или потенциальную ценность для Заказчика или третьих лиц, в том числе информация, в отношении которой Заказчиком введен режим коммерческой тайны."],
    [1, "К конфиденциальной информации относятся, среди прочего, сведения, знания или данные (в письменной, устной, электронной, графической или иной форме), такие как:"],
    [2, "информация, полученная Автором при взаимодействии с Заказчиком в рамках исполнения условий настоящего Договора;"],
    [2, "любая информация технического, коммерческого, финансового характера, прямо или косвенно относящаяся к деятельности Заказчика или его партнеров (как юридических, так и физических лиц);"],
    [2, "творческие и коммерческие планы Заказчика;"],
    [2, "информация о гражданско-правовых взаимоотношениях Заказчика и Автора, за исключением случаев раскрытия такой информации профессиональным юридическим консультантам (адвокатам, юристам), связанным обязанностью сохранения конфиденциальности в силу закона или договора, для целей получения юридической помощи и защиты своих прав;"],
    [2, "информация о взаимоотношениях внутри коллектива Заказчика;"],
    [2, "контактные данные и иные сведения о контрагентах Заказчика (в том числе о исполнителях и сотрудниках Заказчика);"],
    [2, "сведения о фактах заключения, а также содержании договоров, заключенных Заказчиком с его контрагентами, а также сведения о содержании, объеме и условиях их сотрудничества;"],
    [2, "сведения о фактах проведения переговоров Заказчиком с потенциальными контрагентами и о содержании таких переговоров;"],
    [2, "сведения, содержащиеся в базах данных и информационных системах, используемых Заказчиком и его контрагентами;"],
    [2, "сведения о методах ведения бизнеса и управления проектами, внутренних стандартах, реализуемых Заказчиком в повседневной деловой практике, его маркетинговой стратегии и предполагаемых направлениях развития деятельности, о содержании локальных нормативных актов, принятых Заказчиком;"],
    [2, "финансовая информация, включая сведения о материальных и нематериальных активах, принадлежащих Заказчику, его прибылях и убытках, ходе и содержании переговоров по вопросам приобретения и отчуждения имущества, иные финансовые данные;"],
    [2, "переписка Заказчика с контрагентами, клиентами и государственными органами, списки клиентов, порядок формирования цен, данные исследований, имена, номера телефонов, адреса, места нахождения, обязанности и данные о вознаграждении других исполнителей, работников и представителей Заказчика;"],
    [2, "техническая информация, любые пароли и логины для доступа к информационным системам  Заказчика и контрагентов Заказчика, методы организации работы, анализа, кодирования, тестирования и дизайна, алгоритмы, исходные и компилированные коды, исполняемые программы, сценарии, модели, схемы, базы данных и описания их структур, ноу-хау, изобретения, патенты и любые рабочие документы, связанные с выполняемыми проектами, включая информацию об архитектуре, функциональности и использовании разрабатываемых и тестируемых систем, методологии и программном обеспечении, используемых для разработки;"],
    [2, "персональные данные, доступ к которым был предоставлен Автору в рамках сотрудничества с Заказчиком;"],
    [2, "любая информация третьих лиц, представленная Заказчику на условиях конфиденциальности, включая любые сведения о хозяйственной деятельности, технологиях, алгоритмах, программном обеспечении, и иные не находящиеся в открытом доступе данные контрагентов Заказчика;"],
    [2, "иная информация (документы, носители данных), помеченная «Конфиденциально», «Коммерческая тайна», «Конфиденциальная информация» и т. п., и любые сведения, которые можно на разумных основаниях считать конфиденциальными. Информация считается конфиденциальной, если она прямо помечена соответствующим грифом либо передана Автору с письменным уведомлением о конфиденциальности. Во избежание сомнений, информация, полученная Автором из открытых источников, а также сведения, ставшие общедоступными не по вине Автора, конфиденциальной не является."],
    [1, "Обязательства по сохранению конфиденциальности сохраняют свою силу и после прекращения срока действия настоящего Договора течение последующих пяти лет."],
    [1, "В случае виновного разглашения конфиденциальной информации, Автор обязан возместить Заказчику документально подтвержденные в связи с этим убытки."],
    [1, "В случае виновного разглашения (распространения) или использования конфиденциальной информации Автор обязан возместить Заказчику документально подтвержденные в связи с этим убытки, а также выплатить штраф в размере 100 000 (сто тысяч) рублей. Штраф выплачивается только при доказанном умысле, в досудебном порядке Автором Заказчику в течение тридцати дней с момента получения Автором уведомления последнего."],
    [0, "Срок и территория действия договора"],
    [1, "Договор вступает в силу с момента его подписания и действует в течение 1  (одного) года."],
    [1, "Договор считается продленным на тот же срок и на тех же условиях, если  в течение действия настоящего Договора ни одна из Сторон не заявит второй Стороне о своем намерении его расторгнуть."],
    [1, "Прекращение действия Договора не освобождает Стороны от ответственности за его нарушение."],
    [1, "Настоящий Договор действует на территории всех стран мира, и в интерактивной информационной сети Интернет."],
    [0, "Изменение и досрочное расторжение Договора"],
    [1, "Договор может быть изменен и досрочно расторгнут на основании Соглашения Сторон."],
    [1, "По требованию одной из Сторон Договор может быть изменен или расторгнут по решению суда при существенном нарушении Договора другой Стороной, а также в иных случаях, предусмотренных законодательством РФ."],
    [1, "Автор имеет право в одностороннем внесудебном порядке отказаться от исполнения Договора с последствиями в виде его расторжения в случае: существенного (сроком более 10 дней) нарушения Заказчиком срока выплаты вознаграждения: систематического (два и более раза) нарушения заказчиком сроков рассмотрения произведения; немотивированного отказа заказчика от приёмки произведения при отсутствии существенных недостатков; существенного изменения заказчиком творческого задания, влекущего увеличение объема работы более чем на 30% без соразмерного увеличения вознаграждения."],
    [1, "Заказчик также вправе отказаться от Договора и/или Заказа непосредственно по окончании срока, установленного для исполнения Заказа, если Заказ к этому времени не исполнен, так как  при нарушении срока исполнения Заказа Заказчик утрачивает интерес к Договору или Заказу."],
    [0, "Заключительные положения"],
    [1, "Претензионный порядок разрешения споров между Сторонами является обязательным. Срок рассмотрения претензии – 10 рабочих дней. Споры Сторон рассматриваются в суде по месту нахождения Истца."],
    [1, "По всем вопросам, не урегулированным Договором, Стороны будут руководствоваться действующим законодательством Российской Федерации."],
    [1, "Если после отчуждения исключительного права какое-либо третье лицо оспорит права Заказчика на Произведение, то Стороны незамедлительно, после того как им станет об этом известно, предпримут совместные действия по защите прав Заказчика, а также осуществят другие мероприятия, связанные с выполнением Договора."],
    [1, "В случае если Заказчику будут предъявлены претензии или иски по поводу нарушения прав третьих лиц в связи с использованием авторских прав по Договору, Заказчик извещает об этом Автора. Заказчик обязуется урегулировать такие претензии или обеспечить судебную защиту способами, предусмотренными ст. ст. 1250, 1252, 1253 Гражданского кодекса Российской Федерации. Понесенные Заказчиком расходы и убытки в результате урегулирования указанных претензий или судебных процессов возлагаются на Автора, при наличии доказанной вины Автора ."],
    [0, "РЕКВИЗИТЫ И ПОДПИСИ СТОРОН"],
  ],
};
contractForms.ip=contractForms.services;

// Replacement dates are inclusive. This read-only summary never reassigns payments.
// Correct a placeholder only if it has exactly one unsigned first set.
export function unsignedFirstSet(state,user,entries){
  const c=activePaymentContract(user);
  if(!c||c.receivedAt||c.next!==2||user.testRun||!c.ends||
    user.contractRenewals?.some(r=>r.contractDate===c.date&&(r.submission||r.approvedAt))||
    state.files.some(f=>f.owner===user.id&&f.type==='contract'&&(!f.contractDate||f.contractDate===c.date)))return;
  const cases=state.cases.filter(t=>t.owner===user.id&&t.status!=='cancelled'&&paymentContractForCase(user,t)?.date===c.date);
  const t=cases[0],d=t?.document;
  if(cases.length!==1||t.status!=='signature'||t.paid||!t.contractorFirst||d?.number!==1||
    d.contract?.date!==c.date||!d.orderDate||!d.start||!d.end||!d.services?.length||!amountsMatch(d.services,d.total)||
    t.paymentRevisions?.some(r=>r.files?.some(f=>['signed','act','payment','receipt'].includes(f.type))))return;
  const files=state.files.filter(f=>f.item===t.id&&f.type!=='calculation');
  if(files.length!==1||files[0].type!=='generated-act'||files[0].owner!==user.id)return;
  try{
    if(entries().some(f=>!f.excluded&&f.owner===user.id&&
      (f.kind==='contract'&&(!f.contract||f.contract===c.date)||f.item===t.id&&f.type!=='generated-act'&&f.kind!=='calculation')))return;
  }catch{return}
  return {item:t,file:files[0]};
}

export function replacementTimeline(state,user,db){
  const valid=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d;
  const previous=activePaymentContract(user);
  const known=(user.contracts||[]).filter(c=>!c.testFixture);
  const contracts=new Map(known.filter(c=>!c.archivedAt).map(c=>[c.date,{...c}]));
  const archive=user.testRun?null:db.prepare('SELECT body FROM contractor_history WHERE owner=?').get(user.id);
  const rows=archive?JSON.parse(archive.body).rows.filter(r=>r.status!=='excluded'):[];
  const warnings=new Set();
  const confirmed=kind=>rows.filter(r=>r.status==='confirmed'&&r.kind===kind).map(r=>r.values||r.original);
  if(rows.some(r=>r.status!=='confirmed'))warnings.add('В истории есть непроверенные записи. Сверьте даты перед отправкой.');
  for(const c of confirmed('contract')){
    if(!known.some(k=>k.date===c.date)) contracts.set(c.date,{...c});
    else if(c.ends&&contracts.has(c.date)&&contracts.get(c.date).ends!==c.ends)
      warnings.add('Срок договора от '+contractDate(c.date)+' в архиве отличается от срока в карточке.');
  }
  for(const event of confirmed('event')){
    const c=contracts.get(event.contract);
    if(!c)continue;
    if(event.title==='Расторжение'&&valid(event.effective)&&event.effective>=c.date&&(!c.ends||event.effective<=c.ends))c.ends=event.effective;
    else if(event.title==='Расторжение'||event.title==='Пролонгация')warnings.add('Сверьте срок по соглашению от '+contractDate(event.date)+'.');
  }
  let contractEnd='',workEnd='';
  for(const c of contracts.values()){
    const successor=known.filter(k=>k.replaces===c.date&&valid(k.date)).sort((a,b)=>a.date.localeCompare(b.date))[0];
    if(successor){
      if(successor.date<=c.date)continue;
      const limit=shiftContractDate(successor.date,-1);
      if(!valid(c.ends)||c.ends>limit)c.ends=limit;
    }
    if(!valid(c.ends)||!valid(c.date)||c.ends<c.date)warnings.add('Уточните даты предыдущего договора.');
    else if(c.ends>contractEnd)contractEnd=c.ends;
  }
  const acts=[];
  for(const c of state.cases||[]){
    if(c.owner!==user.id||c.testRun||c.label||c.status==='cancelled'||!c.document)continue;
    const d=c.document;
    acts.push({contract:d.contract?.date,number:d.number,orderDate:d.orderDate,actDate:d.actDate,
      start:d.start,end:d.end,total:d.total,paid:!!c.paid,status:c.status});
  }
  for(const a of confirmed('act')){
    const match=acts.find(d=>d.contract===a.contract&&Number(d.number)===Number(a.act));
    if(match){
      if(match.actDate!==a.accepted||match.start!==a.actualStart||match.end!==a.actualEnd||match.total!==a.amount)
        warnings.add('Данные акта № '+a.act+' отличаются в архиве и выплате. Сверьте обе версии.');
      else continue;
    }
    acts.push({contract:a.contract,number:a.act,orderDate:a.date,actDate:a.accepted,start:a.actualStart,end:a.actualEnd,total:a.amount,archive:true});
  }
  for(const d of acts){
    if(!valid(d.actDate)||!valid(d.start)||!valid(d.end)||d.start>d.end||d.actDate<d.end||!valid(d.contract))
      warnings.add('Проверьте даты акта № '+(d.number||'—')+' и период работ.');
    if(valid(d.end)&&d.end>workEnd)workEnd=d.end;
    const c=contracts.get(d.contract);
    if(c&&valid(c.ends)&&(d.actDate>c.ends||d.end>c.ends))
      warnings.add('Акт № '+d.number+' или работы датированы позже окончания договора '+contractDate(c.ends)+'.');
    if(!c&&!known.some(k=>k.date===d.contract))warnings.add('Уточните договор по акту № '+(d.number||'—')+'.');
  }
  acts.sort((a,b)=>String(b.actDate||'').localeCompare(String(a.actDate||''))||String(b.end||'').localeCompare(String(a.end||'')));
  const last=acts[0],boundary=contractEnd>workEnd?contractEnd:workEnd;
  let earliest=boundary&&boundary<'9999-12-31'?shiftContractDate(boundary,1):'';
  while(earliest&&known.some(c=>c.date===earliest))earliest=earliest<'9999-12-31'?shiftContractDate(earliest,1):'';
  const ends=contracts.get(previous?.date)?.ends||previous?.ends;
  return {last,ends,contractEnd,workEnd,earliest,warnings:[...warnings],hasArchive:!!archive,
    duplicateDates:known.map(c=>c.date).filter(valid)};
}
