import {archiveIndex,archiveEntries,archiveEvent,docKinds,docStatus,originalHash,originalsDb,selectOriginals,storeOriginal} from './store.mjs';
import {unsignedFirstSet,replacementTimeline,parseWorkLinks,workWindow,windowIssue} from './payment-documents.mjs';

import {createServer} from 'node:http';
import {execFileSync} from 'node:child_process';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {crc32,inflateRawSync} from 'node:zlib';
import {db,read,change,stamp,code,digest,hash,verify,month,stages,makeCase,advance,event,alert,reminders,awaitingSignature,withTestDatabase,resetTestState} from './store.mjs';
import {workFingerprint,payBreakdown,paymentTransitionCandidate,highestContractDocumentNumber,canRecalculatePayment,canRestartPayment,canReissuePaidPaymentDocuments} from './store.mjs';
import {adCommission,validReportWeek,trafficCommissionPlan} from './store.mjs';
import {payoutRows,batchKey,paymentPlanAmount,signedRegistryFilters,signedRegistry,canManageTaxPlan,refundableExpenses} from './payment-plan.mjs';
import {render,renderExpertPayout,renderExpertDocuments,renderTestRun} from './view.mjs';
import {sync,queueEnabled} from './yougile.mjs';
import {gcDownload,requestGcExport,gcConfigured,gcProducts} from './getcourse.mjs';
import {allowedTab,canFinance,canTraffic,canAnalytics,canTranscribe,canonical,launchPath,panelLinks,panelPath,panelQuery,safeReturnTo,services} from './panel.mjs';
import {audienceManager,canViewLaunch,launchById,launchData,LaunchError,launchMember,launchOwner,updateLaunch,updateLaunchCatalog} from './launches.mjs';
import {catalogMarkup,launchLocation,launchMarkup,warningMarkup} from './launches-view.mjs';
import {tickTranscriber} from './transcriber.mjs';
import {serveTranscriber} from './transcriber-http.mjs';
import {queueClubMonth,clubSummary,validClubMonth,currentClubMonth,queueClubHistory} from './club.mjs';
import {queueBusiness,saveAnalyticsCost} from './analytics.mjs';
import {analyticsMetadata} from './analytics-data.mjs';
import {createHmac} from 'node:crypto';
import {billingUnitLabel,contractDate,contractorName,isAccountant,MAX_WORK_DAYS,MIN_MANUAL_WORK_DAYS,overlapsPaymentMonth,paymentContractForCase,paymentContracts,paymentCustomer,paymentDocumentName,paymentTemplateVersion,periodWithinContract,proposedWorkPeriod,requisitesFields,roundUnitPrice,roundUnitRows,separateWorkRows,serviceAmount,serviceDays,moscowToday,renderPaymentPdf,renewalContext,renewalEnd,renewalTemplateVersion,transitionContractName,transitionDetails,usesServiceRates,wholeRubleRows,workPositionTitles} from './payment-documents.mjs';
import {applyConfirmedRosterGroups,completeVerifiedPatronymic,confirmedPosition,contractorCatalogs,contractorGroups,generatedCatalog,isCareContractor,reportCatalogsFor,restoreConfirmedFinanceAccess,workSourceFor} from './contractor-catalogs.mjs';
import {CARE_MAX_POSITIONS,CARE_MIN_POSITIONS,CARE_TOLERANCE,carePositionById,careRatesFor,sampleCareRows} from './care-services.mjs';
import {MAX_PAYMENT_POSITIONS,paymentPositions} from './payment-documents.mjs';
import {defaultPayoutMonth} from './payment-documents.mjs';
import {amountsMatch,contractForms} from './payment-documents.mjs';
import {expertAttention,expertTypes,positionWarning,fitsContract,permitsPosition,expertDocumentContracts,expertContractKey,activePaymentContract,alternativePeriods,continuation,needsContinuation,contractTypes,maximumWorkDays} from './payment-documents.mjs';

const prefix = '/smz';
function requestsSettings() {
  try {return JSON.parse(readFileSync(new URL('./panel-requests.local.json',import.meta.url),'utf8'));}
  catch {return {};}
}
const secure = process.env.SMZ_LOCAL !== '1';
const limit = 9 * 1024 * 1024;
let yougileUsers={};
if(process.env.SMZ_DEMO!=='1' || process.env.SMZ_ROSTER_PREVIEW==='1') {
  try {
    yougileUsers=JSON.parse(readFileSync(new URL('./yougile-users.json',import.meta.url),'utf8'));
  } catch(error) {
    if(error.code!=='ENOENT') throw error;
  }
}
const yougileId = address => yougileUsers[address] || '';
const css = readFileSync(new URL('./style.css',import.meta.url));
const transitions = {
  accept:['admin','review','documents','Заявка принята'],
  return:['admin','review','revision','Заявка возвращена'],
  send:['admin','documents','signature','Документы отправлены на подпись'],
  signed:['admin','signature','payment','Подтверждены обе подписи'],
  prepared:['curator','payment','prepared','Платёжка подготовлена'],
  paid:['admin','prepared','receipt','Выплата подтверждена'],
  received:['admin','receipt','closed','Чек получен']
};
class Rejection extends Error {}
function signedDocumentsZip(files,lookup) {
  const body=[], directory=[];
  let offset=0, directorySize=0;
  for(const [index,{file,folder,internal}] of files.entries()) {
    const stored=lookup.get(file.id);
    if(!stored) throw new Error('Signed document missing from storage');
    const bytes=Buffer.from(stored.bytes);
    const safeName=value=>String(value).replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_').replace(/[ .]+$/,'');
    const name=Buffer.from(internal||safeName(folder)+'/'+(index+1)+' — '+(safeName(file.name||'')||'Документ'));
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20,4);
    header.writeUInt16LE(0x0800,6);
    header.writeUInt16LE(0x21,12);
    header.writeUInt32LE(crc32(bytes),14);
    header.writeUInt32LE(bytes.length,18);
    header.writeUInt32LE(bytes.length,22);
    header.writeUInt16LE(name.length,26);
    const entry=Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50);
    entry.writeUInt16LE(20,4);
    header.copy(entry,6,4,30);
    entry.writeUInt32LE(offset,42);
    directory.push(entry,name);
    directorySize+=entry.length+name.length;
    body.push(header,name,bytes);
    offset+=header.length+name.length+bytes.length;
  }
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(files.length,8);
  end.writeUInt16LE(files.length,10);
  end.writeUInt32LE(directorySize,12);
  end.writeUInt32LE(offset,16);
  return Buffer.concat([...body,...directory,end]);
}
const need = (condition,message) => {if (!condition) throw new Rejection(message)};
function checkPaymentPositionLimit(count) {
  need(count<=MAX_PAYMENT_POSITIONS,'В одном комплекте и чеке максимум '+MAX_PAYMENT_POSITIONS+
    ' позиций. Сейчас '+count+'. Сократите перечень.');
}
const text = (data,key,max = 500) => String(data.get(key) || '').trim().slice(0,max);
const email = value => value.toLowerCase().trim();
const id = () => code().slice(0,24);
const clean = date => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date;
const expertNameKey=value=>value.normalize('NFC').trim().toLocaleLowerCase('ru').replaceAll('ё','е').replace(/\s+/gu,' ');
const expertFields=['lastName','firstName','patronymic','direction','number','contractDate','ends','type','nextDocumentNumber','purposeTemplate','readiness','amountHint','bankReference','bankInn',...Object.keys(requisitesFields)];
const expertBankFields=['fullName','account','bank','bik','correspondent'];
const expertIdentity=user=>user.expertProfile||contractorName(user);
const canApplyAsExpert=user=>user.role==='staff'&&(user.guest||user.expertProfile)&&user.active&&canFinance(user);
const expertSelection=(key,owner,expires)=>createHmac('sha256',key).update(owner+'|'+expires).digest('base64url');

function prepareExpertImport(state,rows) {
  need(Array.isArray(rows)&&rows.length>0&&rows.length<=50,'Загрузите от 1 до 50 записей экспертов');
  const seen=new Set();
  return rows.map((row,index)=>{
    need(row&&typeof row==='object'&&!Array.isArray(row),'Строка '+(index+1)+'. Проверьте формат записи');
    const data=Object.fromEntries(expertFields.map(key=>[key,typeof row[key]==='string'?row[key].trim().slice(0,250):'']));
    need(data.lastName&&data.firstName,'Строка '+(index+1)+'. Укажите имя и фамилию');
    validateExpertData(data);
    const keys=[data.lastName,data.firstName].map(expertNameKey);
    const key=keys.join('|');
    need(!seen.has(key),'В загрузке повторяются имя и фамилия. Сверьте строки');
    seen.add(key);
    const matches=state.users.filter(user=>user.role==='staff'&&
      ((data.inn&&data.inn===user.requisites?.inn)||[expertIdentity(user).lastName||'',expertIdentity(user).firstName||''].map(expertNameKey).join('|')===key));
    const [owner]=matches;
    const current={...owner?.expertProfile,...owner?.requisites};
    const conflicts=expertFields.filter(field=>data[field]&&current[field]&&data[field]!==current[field]&&
      !(['lastName','firstName','patronymic','fullName'].includes(field)&&expertNameKey(data[field])===expertNameKey(current[field])));
    return {data,owner:matches.length===1?owner.id:null,ambiguous:matches.length>1,conflicts};
  });
}
function validateExpertData(data) {
  need(!data.contractDate||clean(data.contractDate),'Проверьте дату договора');
  need(!data.ends||(clean(data.ends)&&(!data.contractDate||data.ends>=data.contractDate)),'Проверьте дату окончания договора');
  need(!data.type||Object.hasOwn(expertTypes,data.type),'Проверьте тип договора');
  need(!data.nextDocumentNumber||/^[1-9]\d{0,7}$/.test(data.nextDocumentNumber),'Укажите корректный следующий номер акта');
  for(const [field,label,pattern] of [['account','счёт',/^\d{20}$/],['bik','БИК',/^\d{9}$/],
    ['correspondent','корреспондентский счёт',/^\d{20}$/],['inn','ИНН эксперта',/^\d{10}(?:\d{2})?$/],['bankInn','ИНН банка',/^\d{10}$/]]) {
    need(!data[field]||pattern.test(data[field]),'Проверьте поле «'+label+'»');
  }
}
function saveExpertData(owner,data,{merge=false}={}) {
  const requisites=owner.requisites||={};
  const profile=owner.expertProfile||={};
  if(!merge&&profile.number&&data.number&&(profile.number!==data.number||profile.contractDate!==data.contractDate)) {
    (profile.history||=[]).push(Object.fromEntries(['number','contractDate','ends','type','nextDocumentNumber','fileId'].map(key=>[key,profile[key]||''])));
    delete profile.fileId;
  }
  for(const key of expertFields) {
    const target=Object.hasOwn(requisitesFields,key)?requisites:profile;
    if(!merge||(!target[key]&&data[key])) target[key]=data[key];
  }
}
function saveExpertPdf(file,type,name) {
  const fileId=id();
  const bytes=Buffer.isBuffer(file)?file:file?.bytes;
  need(bytes?.subarray(0,5).toString()==='%PDF-','Прикрепите подписанный комплект в PDF');
  db.prepare('INSERT INTO files VALUES (?,?)').run(fileId,bytes);
  return {id:fileId,type,name,at:stamp()};
}
function parseExpertLines(rows) {
  const today=moscowToday();
  let total=0;
  return rows.map(([title,appearance,rate,duration,format,materials],index)=>{
    const label='Мероприятие '+(index+1)+'. ';
    need(title&&title.length<=240,label+'Укажите тему (до 240 символов)');
    need(clean(appearance)&&appearance<=today,label+'Укажите фактическую дату');
    need(/^[1-9]\d{0,3}$/.test(duration)&&Number(duration)<=1440,label+'Укажите длительность от 1 до 1440 минут');
    need(['Прямой эфир','Видеоурок','Встреча'].includes(format),label+'Выберите формат');
    need(materials.length<=2000,label+'Сократите ссылки до 2000 символов или укажите ссылку на папку');
    const links=materials.split(/\r?\n/).map(value=>value.trim()).filter(Boolean);
    for(const link of links) {
      const target=URL.canParse(link)?new URL(link):null;
      need(/^https?:\/\/[^\s<>]+$/iu.test(link)&&target?.hostname&&!target.username&&!target.password,
        label+'Укажите полную ссылку на дополнительный материал с https:// или http://. Каждую ссылку начните с новой строки');
    }
    const amount=trafficMoney(rate,label+'Стоимость');
    total+=amount;
    need(amount>0&&amount<=1000000000000&&Number.isSafeInteger(total),label+'Проверьте стоимость');
    return {title,appearance,quantity:1,rate:amount,amount,duration:Number(duration),format,recording:'Запись у заказчика',materials:links.join('\n')};
  });
}
function expertRowsFromForm(data) {
  const fields=['title','appearance','rate','duration','format','materials'].map(field=>data.getAll(field));
  const count=fields[0].length;
  if(!fields.at(-1).length) fields[fields.length-1]=Array(count).fill('');
  need(count>0&&fields.every(values=>values.length===count),'Заполните все поля мероприятия. Если форма устарела, обновите страницу');
  return fields[0].map((_,index)=>fields.map(values=>values[index].trim()));
}
function nextExpertNumber(state) {
  const used=state.users.flatMap(user=>[user.expertProfile,{number:user.expertReservedNumber},...(user.expertProfile?.history||[])])
    .map(c=>Number(c?.number?.trim().match(/^ПЭ\s*[-–—]\s*(\d+)$/iu)?.[1])||0);
  return 'ПЭ-'+(Math.max(6,...used)+1);
}
// Only applications saved before self-editing was enabled are issued on upgrade.
function pendingInitialAct(entry) {
  const s=entry.submission;
  return s?.selfService&&!s.editor&&!s.demo&&!s.document&&!s.documentHistory?.length&&!s.returned&&
    !s.approved&&!s.expertSignature&&!s.finalSignature&&!s.prepared&&!s.paid&&!s.historical;
}
function expertIssue(state,entry,owner){
  const s=entry.submission;
  if(!owner||!canApplyAsExpert(owner)||!owner.requisites?.fullName)return 'Проверьте профиль и ФИО';
  if(!s.lines?.length||s.lines.some(l=>!l.duration||!l.format||!l.title||!clean(l.appearance)||l.appearance>moscowToday()||l.quantity!==1||l.amount!==l.rate||!(l.amount>0))||
    s.lines.reduce((a,l)=>a+l.amount,0)!==s.amount)return 'Уточните данные мероприятий';
  if(state.expertPayouts.some(e=>e.id!==entry.id&&e.owner===entry.owner&&!e.submission.demo&&
    e.submission.lines?.some(l=>s.lines.some(x=>x.title===l.title&&x.appearance===l.appearance))))return 'Проверьте повтор мероприятия';
  const contracts=expertDocumentContracts(owner,s.lines);
  if(contracts.length!==1)return contracts.length?'Выберите договор':'Уточните договор и даты';
  return '';
}
function splitGroups(owner,lines){
  const groups=new Map();
  for(const row of lines){
    const choices=expertDocumentContracts(owner,[row]);
    if(choices.length!==1)return [];
    const key=expertContractKey(choices[0]);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  return [...groups.values()];
}
function checkExpertUpload(upload,doc){
  const bytes=upload?.bytes;
  need(bytes?.subarray(0,5).toString()==='%PDF-'&&bytes.includes(Buffer.from('%%EOF'))&&bytes.includes(Buffer.from('/Page')),
    'Прикрепите полный PDF с подписанным актом');
  // Image-only scans and systems without a text extractor require visual verification.
  let raw;
  try{raw=execFileSync('pdftotext',['-layout','-','-'],{input:bytes,encoding:'utf8',timeout:3000,maxBuffer:500000,windowsHide:true,stdio:['pipe','pipe','ignore']})}
  catch{return}
  const text=raw.replace(/\s+/gu,' ');
  const number=text.match(/Акт оказанных услуг №\s*(\d+)/iu)?.[1];
  const contract=text.match(/к договору №\s*(\S+)/iu)?.[1];
  const total=text.match(/общая стоимость принятых услуг составляет ([\d ]+[,.]\d{2})/iu)?.[1];
  const date=text.match(/Санкт-Петербург\s+«(\d{1,2})» (\p{L}+) (\d{4})/iu);
  const months='января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
  need((!number||Number(number)===doc.number)&&(!contract||doc.contract.number.split(' ')[0]===contract)&&
    (!total||Math.round(Number(total.replaceAll(' ','').replace(',','.'))*100)===doc.total)&&
    (!date||doc.actDate===[date[3],String(months.indexOf(date[2])+1).padStart(2,'0'),date[1].padStart(2,'0')].join('-')),
    'Номер, договор, дата или сумма не совпадают. Скачайте актуальный акт и загрузите его после подписания');
}
export function prepareExistingActs(dry=true) {
  const initial=read();
  const result={created:0,review:0,eligible:0,errors:0};
  for(const entry of initial.expertPayouts||[]){
    if(!pendingInitialAct(entry))continue;
    if(expertIssue(initial,entry,initial.users.find(u=>u.id===entry.owner))){result.review++;continue}
    result.eligible++;
    if(dry)continue;
    try{
      const created=change(state=>{
        const current=state.expertPayouts.find(e=>e.id===entry.id);
        if(!current||!pendingInitialAct(current))return false;
        const owner=state.users.find(u=>u.id===current.owner);
        if(expertIssue(state,current,owner))return false;
        const key=expertContractKey(expertDocumentContracts(owner,current.submission.lines)[0]);
        db.exec('CREATE TABLE IF NOT EXISTS expert_act_backup(id TEXT PRIMARY KEY, body TEXT NOT NULL)');
        db.prepare('INSERT OR IGNORE INTO expert_act_backup VALUES (?,?)').run(current.id,JSON.stringify({entry:current,profile:owner.expertProfile}));
        makeExpertDocument(state,current,owner,key);
        current.submission.autoIssuedAt=stamp();
        return true;
      });
      if(created)result.created++;
    }catch{result.errors++}
  }
  return result;
}
function makeExpertDocument(state,request,owner,contractKey,{demo=false}={}) {
  const submission=request.submission;
  const lines=submission.lines;
  const dates=lines.map(row=>row.appearance).sort();
  const start=dates[0], end=dates.at(-1), today=moscowToday();
  const last=submission.document||submission.documentHistory?.at(-1);
  const actDate=last?.contractKey===contractKey&&last.actDate||today;
  const contract=demo?{number:'ДЕМО',contractDate:start,type:'services'}:
    expertDocumentContracts(owner,lines).find(entry=>expertContractKey(entry)===contractKey);
  need(contract,'Выберите договор, который покрывает все даты, или разделите заявку');
  const floor=/^ПЭ-[1-6]$/iu.test(contract.number.trim())?2:1;
  const identity=expertIdentity(owner);
  const legalName=demo?[identity.lastName,identity.firstName,identity.patronymic].filter(Boolean).join(' '):(owner.requisites?.fullName||'');
  need(legalName,'Попросите организатора заполнить ФИО по договору');
  const previous=submission.document;
  const numbered=previous||submission.documentHistory?.at(-1);
  const sameContract=numbered?.contractKey===expertContractKey(contract);
  const expertNumbers=(state.expertPayouts||[]).filter(entry=>entry.owner===owner.id&&!entry.submission.demo)
    .flatMap(entry=>[entry.submission.document,...(entry.submission.documentHistory||[])])
    .filter(doc=>doc?.contract?.number===contract.number&&doc.contract.date===contract.contractDate).map(doc=>doc.number);
  const number=demo?1:(sameContract&&numbered.number>=floor?numbered.number:Math.max(floor,
    Number(contract.nextDocumentNumber)||0,1+Math.max(0,...expertNumbers)));
  const version=workFingerprint(lines,['expertAct-v3',expertContractKey(contract),actDate,legalName,paymentTemplateVersion,
    paymentCustomer,contract.ends,number,submission.amount,submission.returned?.at||submission.revisionAt||null]);
  if(previous?.version===version)return;
  const document={kind:'expertAct',version,contractKey:expertContractKey(contract),number,start,end,actDate,createdDate:today,
    testRun:demo||process.env.SMZ_EXPERT_PDF_TEST==='1'&&!secure,datedEntries:true,flatServices:true,sharedPeriod:true,
    contract:{number:contract.number,date:contract.contractDate,ends:contract.ends,type:'services',customer:paymentCustomer},
    requisites:{fullName:legalName},contractorName:transitionContractName({...owner,requisites:{fullName:legalName}}).parts,total:submission.amount,
    services:lines.map(row=>({...row,kind:'service',price:row.rate,quantity:String(row.quantity),
      unit:'мероприятие',start:row.appearance,end:row.appearance}))};
  const fileName=paymentDocumentName(document);
  const file=saveExpertPdf(renderPaymentPdf({...document,fileName}),'expert-order-act',fileName);
  state.files.push(file);
  if(previous) (submission.documentHistory||=[]).push(previous);
  const {services,...snapshot}=document;
  submission.document={...snapshot,file:file.id};
  if(!demo) contract.nextDocumentNumber=String(Math.max(Number(contract.nextDocumentNumber)||0,number+1));
}
function applyExpertImport(state,plan,actor) {
  const result={created:0,updated:0,ambiguous:0,conflicts:0};
  for(const entry of plan) {
    if(entry.ambiguous) {result.ambiguous++;continue;}
    let owner=state.users.find(user=>user.id===entry.owner);
    if(!owner) {
      const {lastName,firstName,patronymic}=entry.data;
      owner={id:id(),role:'staff',guest:true,active:true,email:null,lastName,firstName,patronymic,
        name:[lastName,firstName,patronymic].filter(Boolean).join(' ')};
      state.users.push(owner);
      result.created++;
    } else result.updated++;
    if(entry.conflicts.length) result.conflicts++;
    const data={...entry.data};
    for(const group of [[...Object.keys(requisitesFields),'bankInn','bankReference'],['number','contractDate','ends','type','purposeTemplate']]) {
      if(entry.conflicts.some(field=>group.includes(field))) for(const field of group) data[field]='';
    }
    saveExpertData(owner,data,{merge:true});
  }
  (state.audit||=[]).push({at:stamp(),by:actor,action:'Импорт экспертов',...result});
  return result;
}
const money = value => {
  const normalized = value.replace(',','.');
  need(/^\d{1,10}(\.\d{1,2})?$/.test(normalized),'Укажите корректную сумму');
  return Math.round(Number(normalized)*100);
};
// One report per owner/period. Product totals are computed here, never trusted from the form.
function trafficFields(data,description) {
  const keys=['activity','net','payments','revenue','commission','comment'];
  const names=new Set(gcProducts.flatMap(p=>keys.map(k=>p.id+'.'+k)));
  for(const name of data.keys()) {
    if(name.includes('.')) need(names.has(name),'Неизвестная воронка или поле отчёта');
    need(data.getAll(name).length===1,'Повтор поля в отчёте. Обновите страницу');
  }
  const value=name=>String(data.get(name)??'').trim();
  const mode=value('feeMode');
  need(['split','shared'].includes(mode),'Выберите способ расчёта комиссии');
  const funnels=gcProducts.map(({id,name})=>{
    const field=k=>value(id+'.'+k);
    const label=name+' — ';
    const activity=field('activity');
    need(['on','off'].includes(activity),label+'отметьте, была ли активность');
    if(activity==='off'){
      need(keys.slice(1).every(k=>!field(k)),label+'очистите поля или укажите активность');
      return {id,active:false,net:0,commission:0,payments:0,revenue:0,comment:''};
    }
    const net=trafficMoney(field('net'),label+'бюджет');
    need(/^\d{1,9}$/.test(field('payments')),label+'укажите целое количество оплат от 0 до 999 999 999');
    const payments=Number(field('payments')),revenue=trafficMoney(field('revenue'),label+'выручка');
    need(payments>0||revenue===0,label+'при нуле оплат укажите нулевую выручку');
    need(mode==='split'||!field('commission'),label+'уберите отдельную комиссию');
    const commission=mode==='split'?trafficMoney(field('commission'),label+'комиссия'):null;
    need(field('comment').length<=1000,label+'сократите комментарий до 1 000 знаков');
    return {id,active:true,net,payments,revenue,commission,comment:field('comment')};
  });
  const active=funnels.filter(f=>f.active);
  const sum=k=>funnels.reduce((s,f)=>s+f[k],0);
  const shared=mode==='shared'&&active.length>0;
  need(shared||!value('sharedFee'),'Уберите общую комиссию за период');
  const commission=shared?trafficMoney(value('sharedFee'),'Общая комиссия'):sum('commission');
  if(shared&&active.length===1) active[0].commission=commission;
  const net=sum('net'),payments=sum('payments'),revenue=sum('revenue');
  need(Math.max(net,commission,revenue)<=999999999999&&payments<=999999999,'Проверьте суммы и количество оплат в итогах');
  return {format:2,description,net,payments,revenue,commission,feeMode:mode,funnels};
}

function trafficMoney(value,label) {
  const amount=value.replace(/[ \u00a0\u202f]?₽$/,'');
  const normalized=amount.replace(/[ \u00a0\u202f]/g,'');
  need(/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(amount)
    && /^\d{1,10}(?:[,.]\d{1,2})?$/.test(normalized),
    'Проверьте поле «'+label+'». Укажите сумму от 0 ₽, например 12 500,50');
  return money(normalized);
}
const findCase = (state, key) => state.cases.find(item => item.id === key);
function checkWorkWindow(state,item,start,end) {
  const problem=windowIssue(workWindow(state,item),start,end);
  need(!problem,problem);
}

function saveWorkLinks(state,item,user,data) {
  if(!data.has('workLinks')) return;
  need(user.role==='staff'&&item.owner===user.id&&['draft','revision'].includes(item.status),'Ссылки может изменить только исполнитель до отправки заявки.');
  let links;
  try { links=parseWorkLinks(String(data.get('workLinks'))); }
  catch(error) { throw new Rejection(error.message); }
  const records=state.payoutWorkLinks??={};
  if(links.length) records[item.id]=links;
  else delete records[item.id];
}

function checkContractPeriod(contract,start,end) {
  need(contract?.date&&contract.ends,'Сначала укажите даты начала и окончания договора');
  need(start>=contract.date,'Начало работ не может быть раньше '+contractDate(contract.date)+' — даты начала договора. Исправьте начало периода');
  need(end<=contract.ends,'Окончание работ не может быть позже '+contractDate(contract.ends)+' — даты окончания договора. Исправьте окончание периода');
  need(periodWithinContract(contract,start,end),'Период работ захватывает перерыв между договором и его продлением. Укажите период по одну сторону перерыва');
}
function checkManualWorkPeriod(start,end,contract) {
  need(clean(start),'Укажите корректную дату начала работ');
  need(clean(end),'Укажите корректную дату окончания работ');
  need(end>=start,'Дата окончания раньше начала работ. Исправьте одну из дат');
  const days=serviceDays(start,end);
  need(days>=MIN_MANUAL_WORK_DAYS,'Период работ — '+days+' дн. При ручном вводе нужно минимум '+MIN_MANUAL_WORK_DAYS+' календарных дня, включая обе даты. Измените начало или окончание');
  const maximum=maximumWorkDays(contract);
  need(days<=maximum,'Период работ — '+days+' дн. Максимум — '+maximum+' календарных дней. Сократите период');
}
function discardDocumentPreview(state,item,keepBytes=false) {
  const draft=item.documentDraft;
  if(!draft?.file) return;
  if(!keepBytes) db.prepare('DELETE FROM files WHERE id=?').run(draft.file);
  state.files=state.files.filter(file=>file.id!==draft.file);
  delete draft.file;
  delete draft.document;
}
function updateDraftContract(state,item,contract,sameContract) {
  const draft=item.documentDraft;
  if(draft) {
    discardDocumentPreview(state,item);
    if(sameContract) draft.contractDate=contract.date;
    else delete item.documentDraft;
  }
  item.workContractDate=contract.date;
  for(const source of [item.careSource,item.workSource,item.copySource]) {
    if(source) source.contractDate=contract.date;
  }
  const stage=item.paymentTransition;
  if(stage) {
    stage.contractDate=contract.date;
    stage.confirmedContract={date:contract.date,ends:contract.ends};
    if(sameContract&&stage.actNumber) stage.actNumber.contractDate=contract.date;
    else delete stage.actNumber;
    delete stage.applied;
  }
}
function startPaymentEstimate(state,item,user,amount) {
  const stage={regular:true,original:amount,amount,originalWork:structuredClone(item.work)};
  const contract=paymentContractForCase(user,item);
  if(contract?.ends) {
    stage.contractDate=contract.date;
    stage.confirmedContract={date:contract.date,ends:contract.ends};
    const reserved=item.document?.number||item.documentDraft?.number;
    const last=reserved?reserved-1:Math.max((contract.next||1)-1,highestContractDocumentNumber(state,user.id,contract.date));
    stage.actNumber={contractDate:contract.date,last};
  }
  item.paymentTransition=stage;
  return stage;
}
export function reopenPaymentDocuments(state,item,owner,actor,reissue=false) {
  const amount=paymentPlanAmount(owner,item,item.period).amount;
  need(amount>0,'Не найдена сумма заявки');
  const document=item.document;
  const status=item.status;
  const files=state.files.filter(file=>file.item===item.id&&['generated-act','signed','act'].includes(file.type));
  if(reissue) {
    need(item.paid?canReissuePaidPaymentDocuments(state,item):
      document&&files.some(file=>file.type==='signed')&&status==='payment'&&!item.paymentRef,
      'Комплект должен быть подписан, а выплата не должна находиться в процессе перевода');
    const contract=paymentContractForCase(owner,item);
    need(contract?.date===document.contract.date,'Проверьте договор исходного комплекта');
    checkContractPeriod(contract,document.start,document.end);
  }
  (item.paymentRevisions??=[]).push({at:stamp(),document,draft:item.documentDraft,
    transition:item.paymentTransition,files,amount});
  state.files=state.files.filter(file=>!files.includes(file));
  const stage=startPaymentEstimate(state,item,owner,amount);
  if(reissue) {
    stage.reissue=true;
    stage.rows=structuredClone(document.services);
    stage.period={start:document.start,end:document.end};
    stage.dates={orderDate:document.orderDate||document.start,actDate:document.actDate||document.end};
    if(item.paid) stage.returnAfterSignature=status;
    if(item.sync?.pending) item.sync.pending=false;
  } else {
    stage.restarted=true;
    stage.catalogReview=true;
    stage.originalWork=[];
  }
  const number=document?.number||item.documentDraft?.number;
  const contractDate=document?.contract.date||item.documentDraft?.contractDate;
  if(number&&contractDate) item.documentDraft={number,contractDate};
  else delete item.documentDraft;
  for(const field of ['document','contractorFirst','careSource','workSource','copySource','careSourceApplied',
    'workSourceApplied','copySourceApplied','careRequestedAmount','workPeriod','documentDates']) delete item[field];
  item.work=[];
  item.comment=reissue?'Пересоберите заказ и акт: в комплекте должно быть не больше 6 позиций, итоговая сумма сохраняется.':
    'Заявка возвращена для пересборки. Предыдущий комплект отменён.';
  advance(item,'revision',actor,reissue?'Комплект возвращён на пересборку и повторную подпись':
    'Подрядчик отозвал заявку и открыл пересборку заказа и акта');
  if(reissue) alert(state,item,owner.id,item.comment,'payment-reissue-'+item.id+'-'+item.version);
}
function recalculatePayment(state,item,user,amount,actor=user,keepPreview=false) {
  const previousAmount=item.document?.total??payBreakdown(user,item.period,item.work,null,usesServiceRates(user,item.work)).total;
  const stage=item.paymentTransition||startPaymentEstimate(state,item,user,previousAmount);
  if(item.status==='signature') {
    const document=item.document;
    const file=state.files.findLast(entry=>entry.item===item.id&&entry.type==='generated-act');
    item.documentDraft={number:document.number,contractDate:document.contract.date,file:file?.id};
    delete item.document;
    delete item.contractorFirst;
    advance(item,'revision',actor,'Открыт пересчёт выплаты до подписания');
  }
  discardDocumentPreview(state,item,keepPreview);
  stage.amount=amount;
  stage.recalculate=true;
  delete stage.rows;
  delete stage.applied;
  delete stage.completedAt;
  item.work=[];
}
function resetPaymentPreviews(state,period,apply) {
  const actor={name:'Финконтроль'};
  const users=new Map(state.users.map(user=>[user.id,user]));
  const result={reopened:[],skipped:[]};
  for(const item of state.cases) {
    if(item.period!==period||item.label) continue;
    const user=users.get(item.owner);
    if(!user?.active||user.role!=='staff'||user.guest||!canFinance(user)) continue;
    const {amount}=paymentPlanAmount(user,item,period);
    if(amount<=0) continue;
    if(email(user.email||'')==='account-007@example.test'||!canRecalculatePayment(state,item)||item.previewReset) {
      result.skipped.push(user.name);
      continue;
    }
    result.reopened.push(user.name);
    if(!apply) continue;
    item.previewReset=structuredClone({at:stamp(),status:item.status,work:item.work,transition:item.paymentTransition,
      document:item.document,draft:item.documentDraft,contractorFirst:item.contractorFirst,
      files:state.files.filter(file=>file.item===item.id&&file.type==='generated-act')});
    recalculatePayment(state,item,user,amount,actor,true);
    const archivedFiles=new Set(item.previewReset.files.map(file=>file.id));
    state.files=state.files.filter(file=>!archivedFiles.has(file.id));
    item.paymentTransition.catalogReview=true;
    event(item,actor,'Открыт предварительный расчёт для повторной сверки работ');
    alert(state,item,user.id,'Проверьте предварительный расчёт выплаты','preview-reset-'+item.id);
  }
  return result;
}
function resetExampleAccountPayment(state,period) {
  if(state.exampleAccountPaymentAmountReset) return 'Сумма Условнов уже была сброшена.';
  const owner=state.users.find(user=>user.role==='staff'&&String(user.email||'').toLowerCase()==='account-007@example.test');
  const candidates=state.cases.filter(item=>item.owner===owner?.id&&item.period===period&&!item.label&&
    item.paymentTransition?.original===1495000&&canRecalculatePayment(state,item));
  if(candidates.length!==1) return 'Сброс Условнов: не найден единственный расчёт до подписания.';
  const item=candidates[0];
  recalculatePayment(state,item,owner,0,{name:'Финконтроль'});
  event(item,{name:'Финконтроль'},'Сумма сброшена для повторного ввода');
  state.exampleAccountPaymentAmountReset=true;
  alert(state,item,owner.id,'Введите сумму выплаты заново','exampleAccount-payment-amount-reset-'+item.id);
  return 'Сумма Условнов сброшена. Доступен повторный ввод.';
}
function parseCareReport(report) {
  need(report.length<=12000,'Отчёт слишком длинный');
  const rows=new Map();
  const available=[...carePositionById.values()];
  for(const line of report.split(/\r?\n/).filter(value=>value.trim())) {
    const columns=line.split('\t').map(value=>value.trim());
    const [name,unit,quantity,price,platforms='']=columns;
    const position=carePositionById.get(name)||available.find(entry=>entry.title===name);
    need([3,4,5].includes(columns.length)&&position&&!rows.has(position.id)&&platforms.length<=250,
      'Укажите уникальные позиции из каталога: название, единица, количество, цена и площадки');
    const selectedUnit=!unit||billingUnitLabel(unit)===billingUnitLabel(position.unit)?position.unit:unit;
    rows.set(position.id,{unit:selectedUnit,quantity,price,platforms});
  }
  return rows;
}
function parseWorkSource(report,groups) {
  const available=groups.flatMap(group=>contractorCatalogs[group].catalog.flatMap(section=>
    section.items.map(position=>({...position,group}))));
  const positions=new Map(available.map(position=>[position.id,position]));
  const keys=new Set();
  const rows=report.split(/\r?\n/).filter(line=>line.trim()).map(line=>{
    const columns=line.split('\t').map(value=>value.trim());
    const [name,quantity,enteredPrice='',customUnit='']=columns;
    const exact=available.filter(entry=>entry.title===name);
    const position=positions.get(name)||(exact.length===1?exact[0]:null);
    need(columns.length>=2&&columns.length<=4&&position,'Укажите позицию из каталога, количество и при необходимости свою расценку и единицу');
    const unit=position.unit||customUnit||position.suggestedUnit||(position.kind==='work'?'произведение':'услугу');
    const priceText=enteredPrice||String(position.defaultRate);
    need(unit&&unit.length<=80&&(!position.unit||!customUnit||billingUnitLabel(customUnit)===billingUnitLabel(position.unit))&&
      /^[1-9]\d{0,6}$/.test(quantity)&&/^[1-9]\d{0,9}$/.test(priceText),
      'Проверьте единицу, количество и цену в целых рублях: '+position.title);
    const price=money(priceText);
    need(roundUnitPrice(price),'Укажите расценку, кратную 10 ₽: '+position.title);
    const amount=serviceAmount(quantity,price);
    const key=JSON.stringify([position.id,billingUnitLabel(unit),price]);
    need(amount>0&&!keys.has(key),'Проверьте сумму или объедините повторяющиеся строки: '+position.title);
    keys.add(key);
    return {title:position.title,kind:position.kind,unit,quantity,price,amount,
      sourcePosition:position.id,generatedCatalog:position.group};
  });
  need(rows.length,'Укажите хотя бы одну строку отчёта');
  checkPaymentPositionLimit(rows.length);
  return rows;
}
function assertWorkSource(item) {
  const rows=item.work.filter(row=>confirmedPosition(row)||['copy','club'].includes(generatedCatalog(row)));
  if(!rows.length) return;
  const source=workSourceFor(item);
  need(source&&(item.workSourceApplied||item.copySourceApplied)===digest(JSON.stringify(source))&&
    rows.every(row=>confirmedPosition(row)&&row.start===source.start&&row.end===source.end),
    'Подготовьте детализацию заново по подтверждённому отчёту');
}
function assertCurrentCareRates(state,item,user) {
  const rates=careRatesFor(state,item.period,user.testRun);
  const careRows=item.work.filter(entry=>generatedCatalog(entry)==='care');
  for(const row of careRows) {
    const key=row.careIds?.[0], position=carePositionById.get(key);
    need(row.careLine&&position&&rates[key]&&row.price===rates[key]*100&&row.unit===position.unit,
      'Расценки или единицы в черновике устарели. Заново сформируйте детализацию по отчёту');
  }
  if(careRows.length&&item.careRequestedAmount) {
    const calculated=item.work.reduce((sum,row)=>sum+row.amount,0);
    need(Math.abs(calculated-item.careRequestedAmount)<=CARE_TOLERANCE*100,
      'Итог отличается от указанной суммы больше чем на '+CARE_TOLERANCE+' ₽. Проверьте детализацию');
  }
}
function transitionReportRows(state,item,owner) {
  if(item.careSource) {
    const rates=careRatesFor(state,item.period,owner.testRun);
    return [...parseCareReport(item.careSource.report)].map(([id,line])=>{
      const position=carePositionById.get(id);
      const price=(line.price?money(line.price):(rates[id]||0)*100);
      return {title:position.title,kind:position.kind,unit:line.unit,quantity:line.quantity,price,
        amount:serviceAmount(line.quantity,price)};
    });
  }
  const source=workSourceFor(item);
  return source?parseWorkSource(source.report,reportCatalogsFor(owner)):[];
}
function confirmedTransitionRows(report) {
  const lines=report.split(/\r?\n/).filter(line=>line.trim());
  need(lines.length,'Укажите хотя бы одну фактическую позицию');
  checkPaymentPositionLimit(lines.length);
  return lines.map((line,index)=>{
    const columns=line.split('\t').map(value=>value.trim());
    const [title,unit,quantity,rate,kind='service']=columns;
    const prefix='Строка '+(index+1)+'. ';
    need(columns.length>=4&&columns.length<=5,prefix+'Заполните наименование, единицу, количество и цену');
    need(title&&title.length<=500,prefix+'Укажите наименование до 500 символов');
    need(unit&&unit.length<=80,prefix+'Укажите единицу расчёта до 80 символов');
    need(/^[1-9]\d{0,6}$/.test(quantity),prefix+'Введите количество целым числом от 1 до 9 999 999');
    need(/^[1-9]\d{0,9}$/.test(rate),prefix+'Введите цену за единицу в целых рублях, больше нуля');
    need(['service','work'].includes(kind),prefix+'Выберите услугу или произведение');
    need(workPositionTitles(title).length===1,prefix+'Разнесите разные услуги по отдельным строкам');
    const price=money(rate),amount=serviceAmount(quantity,price);
    need(roundUnitPrice(price),prefix+'Укажите цену за единицу, кратную 10 ₽, например 550 ₽');
    need(amount,prefix+'Стоимость позиции превышает предел. Проверьте количество и цену');
    return {title,unit,quantity,price,kind,amount};
  });
}
const transitionBatch=[
  ['account-002@example.test','Примеров',1250000],
  ['account-009@example.test','Учебнов',1285000],
  ['account-004@example.test','Тестов',1320000],
  ['account-020@example.test','Демонов',1355000],
  ['account-016@example.test','Образцов',1390000],
  ['account-013@example.test','Макетов',1425000],
  ['account-010@example.test','Эталонов',1460000],
  ['account-007@example.test','Условнов',1495000],
  ['account-017@example.test','Пробнов',1530000],
  ['account-005@example.test','Модельнов',1565000],
  ['account-006@example.test','Имитацев',1600000],
  ['account-008@example.test','Сценариев',1635000],
  ['account-021@example.test','Синтетиков',1670000]
];
function activatePaymentTransition(state,target,owner,candidate) {
  const report=['review','documents'].includes(target.status)?target.reports.at(-1):null;
  target.paymentTransition={original:candidate.original,amount:candidate.amount,
    originalWork:structuredClone(report?.work||target.work)};
  delete target.documentDraft;
  if(!transitionDetails(target,owner,state).readyRows) {
    try {
      const rows=transitionReportRows(state,target,owner);
      if(rows.length&&rows.every(row=>row.amount>0&&row.price%100===0&&row.amount%100===0)&&
        rows.reduce((sum,row)=>sum+row.amount,0)===candidate.amount) target.paymentTransition.rows=rows;
    } catch(error) {
      if(!(error instanceof Rejection)) throw error;
    }
  }
  advance(target,'revision',{name:'Финконтроль'},'Открыт одноразовый этап подготовки заказа и акта');
  alert(state,target,owner.id,'Заполните даты договора и номер последнего акта','payment-transition-'+target.id);
}
function applyPaymentTransitionBatch(state) {
  const currentPeriod=month();
  const accounts=transitionBatch.map(([address,name,amount])=>{
    const owner=state.users.find(person=>email(person.email||'')===address&&person.role==='staff');
    const available=Boolean(owner?.active&&canFinance(owner));
    const matches=available?state.cases.filter(item=>item.owner===owner.id&&item.period<=currentPeriod&&!item.label)
      .map(item=>({item,candidate:paymentTransitionCandidate(state,owner,item)}))
      .filter(({item,candidate})=>!item.paymentTransition?.regular&&(item.paymentTransition?.original??candidate?.original)===amount):[];
    return {name,owner,available,matches};
  });
  let period=state.paymentTransitionBatchPeriod;
  if(!period) {
    const scores=new Map();
    for(const {matches} of accounts) {
      const counts=new Map();
      for(const {item} of matches) counts.set(item.period,(counts.get(item.period)||0)+1);
      for(const [candidate,count] of counts) if(count===1) scores.set(candidate,(scores.get(candidate)||0)+1);
    }
    const ranked=[...scores].sort((a,b)=>b[1]-a[1]);
    need(ranked.length,'Не найдено ни одной подходящей выплаты из списка');
    const competing=ranked.filter(([,score])=>score===ranked[0][1]);
    need(competing.length===1,'Совпадения за несколько месяцев: '+competing.map(([key,score])=>key+' ('+score+')').join(', '));
    period=competing[0][0];
  }
  const result={enabled:[],already:[],review:[]};
  for(const {name,owner,available,matches:accountMatches} of accounts) {
    if(!available) {
      result.review.push(name+' — кабинет недоступен');
      continue;
    }
    const matches=accountMatches.filter(({item})=>item.period===period);
    if(matches.length!==1) {
      result.review.push(name+' — '+(matches.length?'несколько совпадающих выплат':'нет подходящей выплаты без документов с исходной суммой'));
      continue;
    }
    const [{item,candidate}]=matches;
    if(item.paymentTransition) result.already.push(name);
    else {
      activatePaymentTransition(state,item,owner,candidate);
      result.enabled.push(name);
    }
  }
  need(result.enabled.length||result.already.length,'За '+period+' не найдено ни одной подходящей выплаты из списка');
  state.paymentTransitionBatchPeriod=period;
  return {period,...result,resetMessage:resetExampleAccountPayment(state,period)};
}
function releaseSignedPayments(state) {
  for(const item of state.cases) {
    if(!item.contractorFirst||item.status!=='signature'||awaitingSignature(state,item)) continue;
    const owner=state.users.find(user=>user.id===item.owner);
    advance(item,'payment',{name:'Финконтроль'},'Подписанный комплект получен. Выплата передана к оплате');
    if(queueEnabled&&!owner?.testRun) item.sync={...item.sync,pending:true,next:0,generation:(item.sync?.generation||0)+1};
  }
}
const newSession = (state,user) => {
  const token = code();
  state.sessions.push({key:digest(token), user:user.id, expires:Date.now()+365*86400000});
  return token;
};
const sessionCookie = (token,age = 31536000) => 'panel_session='+token+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+age+(secure?'; Secure':'');
const tokenFor = req => req.headers.cookie?.match(/(?:^|;\s*)panel_session=([A-Za-z0-9_-]+)/)?.[1] ||
  req.headers.cookie?.match(/(?:^|;\s*)smz_session=([A-Za-z0-9_-]+)/)?.[1] || '';
const expertCookie=req=>req.headers.cookie?.match(/(?:^|;\s*)expert_documents=([A-Za-z0-9_-]+)/)?.[1]||'';
const expertBrowser=req=>req.headers.cookie?.match(/(?:^|;\s*)expert_case=([A-Za-z0-9_-]{32})(?:;|$)/)?.[1]||'';
const expertBrowserOwns=(entry,req)=>Boolean(entry.browserExpires>Date.now()&&expertBrowser(req)&&entry.browserKey===digest(expertBrowser(req)));
function verifiedExpert(state,req) {
  const cookie=expertCookie(req);
  const binding=cookie&&(state.expertDocumentSessions||[]).find(entry=>entry.key===digest(cookie)&&entry.expires>Date.now());
  const signedIn=userFor(state,tokenFor(req));
  const expert=state.users.find(user=>user.id===binding?.owner)||(signedIn?.password?signedIn:null);
  return expert&&canApplyAsExpert(expert)?expert:null;
}
const sessionFor = (state,token) => state.sessions.find(item => item.key===digest(token) && item.expires>Date.now());
const userFor = (state,token) => {
  const session = sessionFor(state,token);
  return session && state.users.find(user=>user.id===session.user && user.active);
};
const previewFor = (state,token,actor) => actor?.role==='admin' && actor.canPreview ? state.users.find(user=>user.id===sessionFor(state,token)?.preview && user.role==='staff') : undefined;
const authorized = (item,user) => item && (isAccountant(user) || (user.role==='curator' ? ['payment','prepared','receipt','closed'].includes(item.status) : item.owner===user.id));
function withThrottle(req,action,address) {
  const key = digest(action+'|'+address);
  const ip = digest(action+'|'+(req.headers['x-smz-client'] || req.socket.remoteAddress));
  const allowed = change(state => {
    const now = Date.now();
    for (const [name,value] of Object.entries(state.attempts)) if(value.until<now) delete state.attempts[name];
    state.sessions = state.sessions.filter(session=>session.expires>now);
    const counter = state.attempts[key] ||= {count:0,until:now+900000};
    const network = state.attempts[ip] ||= {count:0,until:now+900000};
    if(counter.count>=8 || network.count>=45) return false;
    counter.count++;
    network.count++;
    return true;
  });
  need(allowed,'Слишком много попыток. Попробуйте через 15 минут');
}

function handleAuth(req,data) {
  const address = email(text(data,'email',254));
  withThrottle(req,'login',address);
  return change(state => {
    const user = address&&state.users.find(entry=>entry.email===address && entry.active);
    const password = text(data,'password');
    need(user && matchesPassword(user,password),'Проверьте почту и пароль');
    const token=newSession(state,user);
    sessionFor(state,token).returnTo=safeReturnTo(text(data,'returnTo',2000));
    return {token,firstLogin:!user.password,returnTo:sessionFor(state,token).returnTo};
  });
}
const matchesPassword = (user,password) => user.password
  ? verify(password,user.password)
  : user.role!=='admin' && email(password)===user.email;
function applyNewSet(state,owner,user,oldDate,contract,proposal,fix){
  const {date,type,ends,customer}=contract;
  const t=fix.item;
  const document={...t.document,contract:{...t.document.contract,date,type,customer,generatedType:type}};
  document.fileName=paymentDocumentName(document);
  const nextId=proposal.preparedId;
  need(db.prepare('SELECT length(bytes) AS size FROM files WHERE id=?').get(nextId)?.size,'Подготовленный комплект недоступен. Отзовите проект');
  (t.paymentRevisions??=[]).push({at:stamp(),document:t.document,files:[fix.file],amount:t.document.total,
    transition:structuredClone(t.paymentTransition)});
  state.files=state.files.filter(f=>f!==fix.file);
  state.files.push({...fix.file,id:nextId,name:document.fileName,at:stamp()});
  t.document=document;
  t.workContractDate=date;
  if(t.paymentTransition){
    t.paymentTransition.contractDate=date;
    t.paymentTransition.confirmedContract={date,ends};
  }
  t.version=(t.version||0)+1;

  for(const field of ['careSource','workSource','copySource']){
    if(t[field]?.contractDate===oldDate)t[field].contractDate=date;
  }
  if(t.paymentTransition?.actNumber?.contractDate===oldDate)t.paymentTransition.actNumber.contractDate=date;
  contract.next=2;
  event(t,user,'После исправления даты договора комплект №1 переоформлен без изменения суммы');
}

function checkTerm(date,ends){
  need(clean(date)&&clean(ends)&&ends>=date&&ends<=renewalEnd(date),
    'Срок договора не может превышать один год. Проверьте дату окончания'+(clean(date)?' — не позднее '+contractDate(renewalEnd(date)):''));
}
function clausesForTerm(type,date,ends){
  if(ends===renewalEnd(date))return contractForms[type];
  let changed=0;
  const clauses=contractForms[type].map(([level,line])=>[level,line.replace(/действует в течение 1\s+\(одного\) года\.$/,()=>{
    changed++;
    return 'действует по '+contractDate(ends)+' включительно.';
  })]);
  need(changed===1,'Проверьте пункт о сроке договора');
  return clauses;
}

const monthRows=(state,period)=>payoutRows(state,period,trafficCommissionPlan(state,period));
function recordPlan(state,user,period,r,action){
  const at=stamp();
  const marks=((state.planMarks??={})[period]??={});
  marks[r.key]={at,by:user.id,basis:action==='prepare'?r.fingerprint:null,warning:action==='reset'};
  (state.audit??=[]).push({at,by:user.id,action:'plan-'+action,period,target:r.key,amount:r.amount});
  if(r.item&&queueEnabled&&!user.testRun)r.item.sync={...r.item.sync,pending:true,next:0,generation:(r.item.sync?.generation||0)+1};
}
function undoPlan(state,user,period,r,reason){
  if(r.item&&r.item.status==='prepared'&&!r.item.paid){
    if(r.item.paymentRef)(r.item.paymentRefHistory??=[]).push({at:stamp(),by:user.id,reference:r.item.paymentRef});
    delete r.item.paymentRef;
    advance(r.item,'payment',user,reason==='reset'?'Данные изменились. Проверьте платёжку заново':'Подготовка платёжки отменена');
  }
  if(r.entry&&!r.entry.submission.paid){
    const s=r.entry.submission;
    if(s.prepared)(s.preparedHistory??=[]).push(s.prepared);
    delete s.prepared;
  }
  recordPlan(state,user,period,r,reason);
}
function planAction(state,user,data,upload){
  const period=data.get('period'),op=data.get('op');
  need(user.role==='admin'&&canFinance(user)&&!user.testRun&&!state.testRun,'Действие доступно администратору');
  need(/^\d{4}-(0[1-9]|1[0-2])$/.test(period)&&period<=month(),'Проверьте месяц выплаты');
  const rows=monthRows(state,period);
  const bulk=op==='bulk',pay=op==='pay'||bulk;
  const targets=bulk?rows.filter(r=>r.stage==='prepared'):rows.filter(r=>r.key===data.get('target'));
  need(targets.length&&(bulk?batchKey(targets):targets[0].version)===data.get('version'),
    'Список или сумма изменились. Обновите план и проверьте выплаты заново');
  const date=data.get('date');
  if(pay)need(data.get('confirmed')==='on'&&clean(date)&&date<=moscowToday(),'Подтвердите перевод и укажите фактическую дату не позднее сегодняшней');
  for(const r of targets){
    need(op==='prepare'?r.stage==='ready':(op==='undo'||pay)&&r.stage==='prepared','Проверьте текущий этап');
    if(op==='undo'){undoPlan(state,user,period,r,'undo');continue}
    const invoke=(action,fields,file)=>handleCore(state,user,new URLSearchParams({action,period,...fields}),action,file);
    if(r.kind==='case'){
      need(!r.item.paid&&r.item.reports.at(-1)?.amount===r.amount,'Сверьте сумму заявки');
      invoke(pay?'paid':'prepared',{case:r.id,caseVersion:String(r.item.version),date:date||'',reference:r.item.paymentRef||''});
    }else if(r.kind==='ad'){
      if(pay){
        invoke('ad-paid',{owner:r.owner,version:r.row.version});
        const payment=r.row.report?.paid||state.adCommissionPayments.at(-1);
        payment.date=date;
      }
    }else{
      const k=bulk?r.key:'';
      if(pay)invoke('expert-paid',{expert:r.id,paymentDate:date,paymentNumber:data.get('number'+k)||'',bothSigned:data.get('signed'+k)||''},
        bulk?upload?.get(r.key):upload);
      else invoke('expert-prepare',{expert:r.id,reviewed:data.get('reviewed')||'',purpose:data.get('purpose')||''});
    }
    recordPlan(state,user,period,r,pay?'paid':'prepare');
  }
  return {location:'?tab=plan&period='+period};
}

// Older forms share the same transitions. Invalidate the affected instruction
// on edits, while retaining historical payments and receipt status.
function handle(state,user,data,action,upload,verifiedCare=false) {
  if(action==='plan-stage')return planAction(state,user,data,upload);
  const tracked=new Set(Object.entries(state.planMarks||{}).filter(([,marks])=>Object.values(marks).some(m=>m.basis)).map(([p])=>p));
  const result=handleCore(state,user,data,action,upload,verifiedCare);
  if(action==='prepared'||action==='expert-prepare'){
    const period=action==='prepared'?findCase(state,text(data,'case'))?.period:
      state.expertPayouts?.find(e=>e.id===text(data,'expert'))?.submission?.period;
    if(period){
      const key=action==='prepared'?'case-'+text(data,'case'):'expert-'+text(data,'expert');
      const row=monthRows(state,period).find(r=>r.key===key);
      if(row)recordPlan(state,user,period,row,'prepare');
    }
  }
  for(const period of tracked){
    const marks=state.planMarks[period];
    for(const r of monthRows(state,period)){
      const mark=marks[r.key];
      if(!mark?.basis)continue;
      if(r.stage==='paid')delete marks[r.key];
      else if(mark.basis!==r.fingerprint||r.stage!=='prepared')undoPlan(state,user,period,r,'reset');
    }
    const due=new Set(trafficCommissionPlan(state,period).filter(row=>row.remaining).map(row=>'ad-'+row.owner));
    for(const key of Object.keys(marks)){
      if(marks[key].basis&&key.startsWith('ad-')&&!due.has(key))delete marks[key];
    }
  }
  return result;
}
function handleCore(state,user,data,action,upload,verifiedCare=false) {
  const get = (key,max) => text(data,key,max);
  const admin = user.role==='admin';
  const member = state.users.find(entry=>entry.id===get('user'));
  let item = findCase(state,get('case'));
  if(item&&['file','retry','refresh-document'].includes(action)){
    const person=state.users.find(u=>u.id===item.owner);
    need(!person||continuation(person).proposal?.correctItem!==item.id,'Сначала подпишите исправленный договор или попросите администратора отозвать проект');
  }
  if(['gc-access','gc-export','ad-report','ad-weekly-report'].includes(action)) need(canTraffic(user),'Доступ к трафику закрыт');
  if(!canFinance(user)&&
    !['analytics-sync','analytics-cost','club-history-sync','club-sync','club-approve','change-password','panel-access','panel-member','gc-access','gc-export','ad-report','ad-weekly-report'].includes(action)) {
    need(false,'Доступ к финансовым операциям закрыт');
  }
  const accountant=isAccountant(user);
  if(action==='archive-review'||action==='archive-bind') {
    need(admin&&!user.testRun,'История доступна только администратору');
    const stored=db.prepare('SELECT * FROM contractor_history WHERE id=?').get(get('archive'));
    need(stored&&String(stored.revision)===get('revision'),'История обновилась. Откройте её заново.');
    const body=JSON.parse(stored.body);
    const reason=get('reason',400);
    need(reason,'Напишите основание решения');
    let owner=stored.owner;
    const change={by:user.id,at:stamp(),reason,action};
    if(action==='archive-bind'){
      const target=get('target');
      need((!target&&owner&&member?.id===owner)||(target&&!owner),'Выберите свободный профиль');
      need(!target||state.users.some(u=>u.id===target&&u.role==='staff'&&!u.guest&&!u.testRun),'Проверьте профиль');
      need(!target||!db.prepare('SELECT id FROM contractor_history WHERE owner=?').get(target),'У профиля уже есть архив');
      need(get('verified')==='on','Подтвердите сверку личности');
      change.from=owner;
      owner=target||null;
      change.to=owner;
    } else {
      need(owner&&member?.id===owner,'Сначала свяжите архив с профилем');
      const row=body.rows.find(r=>r.id===get('row'));
      const status=get('decision');
      need(row&&['review','confirmed','excluded'].includes(status),'Проверьте решение');
      change.row=row.id;
      change.before={status:row.status,values:row.values};
      const values={...row.original,...row.values};
      if(status==='confirmed'){
        for(const field of ['date','contract','start','end','accepted','actualStart','actualEnd','refDate','ends','effective']){
          if(!data.has(field)||!(field in values||field==='effective'&&values.title==='Расторжение'||field==='ends'&&row.kind==='contract')) continue;
          const value=get(field);
          need(!value||clean(value),'Проверьте даты');
          values[field]=value;
        }
        need(values.date,'Заполните дату документа');
        if(values.title==='Расторжение')need(values.effective&&values.effective>=values.contract,'Укажите дату прекращения договора');
        if(row.kind==='contract') need(!values.ends||values.ends>=values.date,'Проверьте окончание договора');
        if(row.kind==='act'){
          for(const field of ['number','act','ref']){
            values[field]=get(field,16);
            need(/^\d{1,12}$/.test(values[field])&&Number(values[field])>0,'Проверьте номера заказа и акта');
          }
          need(values.contract&&values.accepted&&values.start&&values.end>=values.start&&
            values.actualStart&&values.actualEnd>=values.actualStart&&values.accepted>=values.actualEnd,
            'Сверьте даты договора, акта и оба периода');
          need(values.ref===values.number&&values.refDate===values.date,'Ссылка в акте должна совпасть с заказом');
          need(/^\d{1,10}([.,]\d{1,2})?$/.test(get('amount')),'Укажите сумму акта в рублях');
          values.amount=Math.round(Number(get('amount').replace(',','.'))*100);
          need(values.amount>0,'Сумма должна быть положительной');
          need(!body.rows.some(other=>{
            if(other===row||other.kind!=='act'||!['archive','confirmed'].includes(other.status))return false;
            const o=other.values||other.original;
            return (o.variant&&o.variant===values.variant)||(o.contract===values.contract&&Number(o.act)===Number(values.act));
          }),'Другой акт с этим номером уже учтён. Сначала сверьте обе версии.');
        }
        row.values=values;
      }
      row.status=status;
      change.to=status;
    }
    body.log.push(change);
    db.prepare('UPDATE contractor_history SET owner=?,body=?,revision=revision+1 WHERE id=?').run(owner,JSON.stringify(body),stored.id);
    return {location:owner?'?tab=people&person='+encodeURIComponent(owner)+'&archive=1':'?tab=contractors&archive=1'};
  }

  if(['expert-create-act','expert-import-preview','expert-import','expert-profile','expert-approve','expert-return','expert-prepare','expert-paid','expert-history-paid','expert-remove-demo','expert-demo-document'].includes(action)) {
    need(admin,'Выплаты гостям-экспертам ведёт администратор');
    const period=get('period',7);
    const planLocation='?tab=plan'+(/^\d{4}-(0[1-9]|1[0-2])$/.test(period)?'&period='+period:'');
    if(action==='expert-import-preview'||action==='expert-import') {
      // Import previews are tied to the administrator and expire before they can be applied.
      const previews=state.expertImportPreviews||={};
      if(action==='expert-import-preview') {
        let rows;
        try { rows=JSON.parse(get('expertRows',45000)); } catch { need(false,'Вставьте корректный JSON со строками реестра'); }
        const plan=prepareExpertImport(state,rows);
        previews[user.id]={rows,plan,version:workFingerprint(plan),expires:Date.now()+15*60000};
      } else {
        const preview=previews[user.id];
        need(preview?.expires>Date.now()&&preview.version===get('version'),'Предпросмотр устарел. Загрузите данные снова');
        const plan=prepareExpertImport(state,preview.rows);
        need(workFingerprint(plan)===preview.version,'Карточки изменились. Проверьте обновлённый импорт');
        applyExpertImport(state,plan,user.id);
        delete previews[user.id];
      }
      return {location:planLocation};
    }
    if(action==='expert-profile') {
      const owner=state.users.find(entry=>entry.id===get('expert')&&entry.role==='staff'&&(entry.guest||entry.expertProfile));
      need(owner,'Профиль эксперта не найден');
      const data=Object.fromEntries(expertFields.map(key=>[key,get(key,250)]));
      need(data.lastName&&data.firstName,'Укажите имя и фамилию');
      validateExpertData(data);
      if(!owner.expertProfile?.number&&data.contractDate&&(!data.number||data.number===owner.expertReservedNumber)) {
        data.number=owner.expertReservedNumber||nextExpertNumber(state);
        data.type='services';
        data.nextDocumentNumber='1';
      }
      if(/^ПЭ-\d+$/iu.test(data.number)&&data.number!==owner.expertProfile?.number) {
        need(!state.users.some(u=>u.id!==owner.id&&[u.expertProfile,{number:u.expertReservedNumber},...(u.expertProfile?.history||[])]
          .some(c=>c?.number?.toUpperCase()===data.number.toUpperCase())),'Этот номер договора уже занят');
      }
      if(data.number) delete owner.expertReservedNumber;
      saveExpertData(owner,data);
      if(upload) {
        need(/\.pdf$/i.test(upload.name),'Прикрепите договор в PDF');
        const fileId=id();
        db.prepare('INSERT INTO files VALUES (?,?)').run(fileId,upload.bytes);
        state.files.push({id:fileId,name:upload.name,type:'expert-contract',at:stamp()});
        owner.expertProfile.fileId=fileId;
      }
      (state.audit||=[]).push({at:stamp(),by:user.id,target:owner.id,action:'Изменена карточка эксперта'});
      for(const entry of state.expertPayouts||[]){
        if(entry.owner!==owner.id||!entry.submission.issue||entry.submission.expertSignature)continue;
        const s=entry.submission;
        delete s.issue;
        if(s.document){
          (s.documentHistory||=[]).push(s.document);
          delete s.document;
          s.revisionAt=stamp();
          delete entry.confirmedContract;
        }
      }
      return {location:planLocation+'&expertProfile='+owner.id};
    }
    if(action==='expert-history-paid') {
      const owner=state.users.find(entry=>entry.id===get('expert')&&entry.role==='staff'&&(entry.guest||entry.expertProfile));
      const contract=owner?.expertProfile;
      const purpose=get('purpose',300), reference=get('paymentNumber',80), date=get('paymentDate',10);
      const amount=trafficMoney(get('amount',24),'Сумма перевода');
      need(owner&&contract?.number&&contract.contractDate&&contract.type,'Проверьте договор в карточке эксперта');
      need(purpose&&reference&&amount>0&&clean(date)&&date<=moscowToday(),'Укажите подтверждённые сумму, дату, номер и назначение платежа');
      need(get('verified')==='on','Подтвердите сверку банковской операции');
      const requests=state.expertPayouts||=[];
      need(!requests.some(entry=>entry.submission?.paid?.number===reference&&entry.submission.paid.date===date),
        'Платёжное поручение с этим номером и датой уже зарегистрировано');
      const at=stamp(), by=user.id;
      requests.push({id:id(),owner:owner.id,name:owner.name,submission:{at,period:date.slice(0,7),lines:[],amount,
        prepared:{at,by,purpose,amount,contract:{number:contract.number,date:contract.contractDate,type:contract.type}},
        paid:{at,by,number:reference,date},historical:true}});
      return {location:'?tab=plan&period='+date.slice(0,7)};
    }
    const request=(state.expertPayouts||[]).find(entry=>entry.id===get('expert'));
    const submission=request?.submission;
    need(submission,'Заявка гостя-эксперта не найдена');
    if(action==='expert-create-act') {
      need(submission.selfService&&!submission.demo&&!submission.document&&!submission.expertSignature&&!submission.paid&&!submission.prepared,
        'Заявка уже изменилась. Обновите план выплат');
      const owner=state.users.find(user=>user.id===request.owner);
      const contract=expertDocumentContracts(owner,submission.lines).find(entry=>expertContractKey(entry)===get('contract'));
      need(contract,'Сверьте договор с датами выступлений в карточке эксперта');
      if(request.confirmedContract!==expertContractKey(contract)) delete request.confirmedContract;
      makeExpertDocument(state,request,owner,expertContractKey(contract));
      delete submission.returned;
      return {location:'?tab=plan&period='+submission.period+'#expert-registry'};
    }
    if(action==='expert-demo-document') {
      need(submission.demo,'Действие доступно для демонстрационного черновика');
      const owner=state.users.find(entry=>entry.id===request.owner);
      need(owner,'Профиль эксперта не найден');
      makeExpertDocument(state,request,owner,'',{demo:true});
      return {location:'?tab=plan&period='+submission.period};
    }
    if(action==='expert-remove-demo') {
      need(submission.demo,'Удалять можно только демонстрационные черновики');
      state.expertPayouts=state.expertPayouts.filter(entry=>entry.id!==request.id);
      return {location:'?tab=plan&period='+submission.period};
    }
    need(!submission.demo,'Демонстрационный черновик нельзя согласовать или оплатить');
    if(action==='expert-approve') {
      need(!submission.selfService,'Эксперт самостоятельно отправляет подписанный акт');
      need(!submission.approved,'Заявка уже согласована');
      submission.approved={at:stamp(),by:user.id};
    } else if(action==='expert-return') {
      need(!submission.paid,'Заявка уже оплачена');
      need(!submission.prepared,'Сначала отмените подготовку платёжки');
      if(submission.selfService)need(submission.expertSignature&&get('version')===submission.document?.version,'Акт изменился. Обновите список');
      delete submission.approved;
      if(submission.selfService) {
        const reason=get('reason',500);
        need(reason,'Укажите, что эксперту нужно исправить');
        if(submission.expertSignature) (submission.signatureHistory||=[]).push(submission.expertSignature);
        delete submission.expertSignature;
        if(submission.document) (submission.documentHistory||=[]).push(submission.document);
        delete submission.document;
        submission.returned={at:stamp(),by:user.id,reason};
      } else submission.returned={at:stamp(),by:user.id};
    } else if(action==='expert-prepare') {
      need(submission.approved&&!submission.paid,'Сначала согласуйте заявку');
      const owner=state.users.find(entry=>entry.id===request.owner);
      const signed=submission.document;
      need(!submission.prepared,'Платёжка уже подготовлена');
      if(submission.expertSignature?.review)need(get('reviewed')==='on','Сверьте подписанный акт с заявкой');
      if(submission.selfService) need(submission.expertSignature?.version===signed?.version&&Boolean(signed),'Эксперт ещё не передал подписанный акт');
      const contract=submission.selfService?{...signed.contract,contractDate:signed.contract.date,bankInn:owner?.expertProfile?.bankInn}:owner?.expertProfile;
      const requisites=owner?.requisites;
      need(contract?.number&&contract.contractDate&&contract.type,'Укажите номер, дату и тип договора в карточке эксперта');
      need(!contract.ends||submission.lines.every(row=>row.appearance<=contract.ends),'Период выступлений выходит за срок договора');
      need(submission.lines.every(row=>row.appearance>=contract.contractDate),'Даты выступлений предшествуют договору');
      const missing=expertBankFields.filter(key=>!requisites?.[key]);
      need(!missing.length,'Заполните реквизиты эксперта — '+missing.map(key=>requisitesFields[key]).join(', '));
      const purpose=get('purpose',300);
      need(purpose,'Укажите назначение платежа');
      submission.prepared={at:stamp(),by:user.id,purpose,amount:submission.amount,
        requisites:{...requisites,bankInn:contract.bankInn||''},contract:{number:contract.number,date:contract.contractDate,ends:contract.ends,type:contract.type}};
    } else {
      need(submission.prepared&&!submission.paid,'Подготовьте платёжку перед отметкой оплаты');
      need(submission.prepared.amount==null||submission.prepared.amount===submission.amount,'Сумма изменилась. Отмените подготовку и сверьте платёжку');
      if(submission.selfService&&submission.prepared.requisites){
        const owner=state.users.find(u=>u.id===request.owner);
        need(expertBankFields.every(k=>submission.prepared.requisites[k]===owner?.requisites?.[k])&&
          submission.prepared.requisites.bankInn===(owner?.expertProfile?.bankInn||''),'Реквизиты изменились. Отмените подготовку и сверьте платёжку');
      }
      if(submission.expertSignature?.review)checkExpertUpload(upload,submission.document);
      const reference=get('paymentNumber',80), date=get('paymentDate',10);
      need(reference&&clean(date)&&date<=moscowToday(),'Укажите номер и фактическую дату платёжного поручения');
      const same=(state.expertPayouts||[]).some(entry=>entry.submission?.paid?.number===reference&&entry.submission.paid.date===date);
      need(!same,'Платёжное поручение с этим номером и датой уже зарегистрировано');
      let fileId;
      if(submission.selfService) {
        need(get('bothSigned')==='on','Подтвердите обе подписи в финальном комплекте');
        need(submission.expertSignature?.version===submission.document?.version,'Подписанный акт изменился');
        const file=saveExpertPdf(upload,'expert-final',paymentDocumentName(submission.document,' — обе подписи'));
        state.files.push(file);
        submission.finalSignature={at:stamp(),by:user.id,file:file.id,version:submission.document.version};
      } else if(upload) {
        need(/\.pdf$/i.test(upload.name),'Прикрепите подтверждение в PDF');
        fileId=id();
        db.prepare('INSERT INTO files VALUES (?,?)').run(fileId,upload.bytes);
        state.files.push({id:fileId,name:upload.name,type:'expert-payment',at:stamp()});
      }
      submission.paid={at:stamp(),by:user.id,number:reference,date,fileId};
    }
    return {location:'?tab=plan&period='+submission.period};
  }
  if(action==='payout-month-settings') {
    need(admin,'Месяц выплат настраивает администратор');
    const days=get('previousPayoutMonthDays');
    need(/^(0|[1-9]|[12]\d|3[01])$/.test(days),'Укажите число дней от 0 до 31');
    state.previousPayoutMonthDays=Number(days);
    return {location:'?tab=plan'};
  }
  if(action==='accountant-access') {
    need(admin&&member&&member.role!=='admin','Выдавать права может администратор');
    member.accountant=get('accountant')==='on';
    return {location:'?tab=people&person='+member.id};
  }
  if(action.startsWith('contract-renewal-')) {
    const owner=admin?member:user;
    need(owner?.role==='staff','Откройте карточку самозанятого');
    const today=moscowToday(),context=renewalContext(owner,today);
    need(context,'Для актуального договора пролонгация сейчас недоступна');
    need(context.mode==='renewal','Пролонгацию должен назначить администратор');
    const {contract,renewal,renewalDate}=context;
    const resume=findCase(state,get('resume'));
    const ownResume=resume?.owner===owner.id?resume:null;
    const requestedPeriod=get('period');
    const paymentPeriod=/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedPeriod)&&requestedPeriod<=month()?requestedPeriod:month();
    let location=admin?'?tab=people&person='+owner.id:'?tab=contract-profile'+(ownResume?'&resume='+ownResume.id:'');
    if(!admin&&get('returnToPayment')==='1') {
      location=ownResume?'?case='+ownResume.id:'?tab=calculations&period='+paymentPeriod;
    }
    const {fullName,parts,signatureName}=transitionContractName(owner);
    const storePdf=(bytes,type,name)=>{
      const key=id();
      db.prepare('INSERT INTO files VALUES (?,?)').run(key,bytes);
      state.files.push({id:key,name,type,owner:owner.id,contractDate:contract.date,at:stamp()});
      return key;
    };
    const signedUpload=()=>{
      need(upload&&/\.pdf$/i.test(upload.name)&&upload.bytes.subarray(0,5).equals(Buffer.from('%PDF-')),'Прикрепите подписанный PDF');
      return storePdf(upload.bytes,'contract-renewal-signed',upload.name);
    };
    if(action==='contract-renewal-prepare') {
      need(fullName,'Сначала укажите ФИО по договору');
      need(!renewal?.submission,'Соглашение уже передано на проверку');
      if(renewal&&!get('draftId')) return {location};
      need(!get('draftId')||renewal?.draftId===get('draftId'),'Откройте актуальную версию соглашения');
      const newEnd=get('newEnd')||renewalEnd(renewalDate>today?renewalDate:today);
      need(clean(newEnd)&&newEnd>renewalDate&&newEnd>today,'Укажите новую дату окончания позже текущего срока и сегодняшней даты');
      if(renewal?.renewalDate===renewalDate&&renewal.newEnd===newEnd&&renewal.fullName===fullName&&renewal.signatureName===signatureName&&renewal.templateVersion===renewalTemplateVersion) return {location};
      const bytes=renderPaymentPdf({kind:'renewal',contractDate:contract.date,contractType:contract.type,customer:contract.customer||paymentCustomer,fullName,newEnd,renewalDate,contractorName:parts});
      const draftId=storePdf(bytes,'contract-renewal-draft','Проект соглашения о пролонгации — '+fullName+'.pdf');
      if(renewal?.draftId) {
        state.files=state.files.filter(file=>file.id!==renewal.draftId);
        db.prepare('DELETE FROM files WHERE id=?').run(renewal.draftId);
      }
      const updated={contractDate:contract.date,previousEnds:contract.ends,fullName,signatureName,newEnd,renewalDate,draftId,createdDate:today,templateVersion:renewalTemplateVersion};
      if(renewal) Object.assign(renewal,updated);
      else (owner.contractRenewals??=[]).push(updated);
      return {location};
    }
    need(renewal?.draftId&&renewal.draftId===get('draftId'),'Откройте актуальную версию соглашения');
    if(action!=='contract-renewal-return') need(renewal.fullName===fullName,'Обновите проект соглашения после изменения данных исполнителя');
    if(action==='contract-renewal-submit') {
      need(!admin&&!renewal.submission&&get('reviewed')==='on','Подтвердите, что проверили соглашение');
      need(renewal.renewalDate===renewalDate&&renewal.signatureName===signatureName&&renewal.templateVersion===renewalTemplateVersion,'Обновите соглашение, скачайте и подпишите новый PDF');
      renewal.submission={fileId:signedUpload(),at:stamp()};
    } else if(action==='contract-renewal-return') {
      need(admin&&renewal.submission,'Соглашение ещё не отправлено');
      (renewal.returnedFiles??=[]).push(renewal.submission.fileId);
      delete renewal.submission;
      contract.continuation={ends:contract.ends,mode:'renewal'};
    } else if(action==='contract-renewal-approve') {
      need(admin&&renewal.submission&&get('verified')==='on','Сверьте даты и подтвердите подписи обеих сторон');
      const signedDate=get('signedDate');
      const earliestSignature=renewal.submission.signedDate||renewal.createdDate;
      need(clean(signedDate)&&signedDate>=earliestSignature&&signedDate<=today&&signedDate<renewal.newEnd,'Укажите фактическую дату подписания обеими сторонами');
      const fileId=upload?signedUpload():renewal.submission.fileId;
      (contract.renewals??=[]).push({previousEnds:contract.ends,signedDate,newEnd:renewal.newEnd,fileId});
      contract.ends=renewal.newEnd;
      delete contract.continuation;
      Object.assign(renewal,{fileId,signedDate,approvedAt:stamp(),approvedBy:user.id});
      for(const calculation of state.cases.filter(entry=>entry.owner===owner.id&&!entry.paymentTransition?.completedAt)) {
        const stage=calculation.paymentTransition;
        if(stage?.confirmedContract?.date===contract.date&&stage.confirmedContract.ends===renewal.previousEnds) {
          stage.confirmedContract={date:contract.date,ends:contract.ends};
        }
      }
    } else need(false,'Действие недоступно');
    return {location};
  }
  if(action==='contract-verify-signature') {
    need(admin&&member?.role==='staff','Подтверждение доступно администратору');
    const file=state.files.find(entry=>entry.id===get('contractFile')&&entry.owner===member.id&&entry.type==='contract');
    need(file,'Файл договора не найден');
    if(get('verified')==='1') file.signatureVerified={by:user.id,at:stamp()};
    else delete file.signatureVerified;
    return {location:'?tab=people&person='+member.id+(file.contractDate?'&contract='+encodeURIComponent(file.contractDate):'')};
  }
  if(['contract-choice','contract-offer','contract-cancel-offer','contract-replace','contract-sign'].includes(action)) {
    const signing=action==='contract-sign';
    need(signing?!admin:admin,'Способ продолжения работы выбирает администратор');
    const owner=signing?user:member;
    need(owner?.role==='staff','Откройте карточку подрядчика');
    const {contract:previous,mode,renewal,proposal}=continuation(owner);
    const first=!previous&&get('previousDate')===''&&get('previousEnd')===''&&action!=='contract-choice';
    need(first||previous?.ends&&get('previousDate')===previous.date&&get('previousEnd')===previous.ends,
      'Срок договора изменился. Обновите карточку');
    need(!renewal?.submission,'Сначала проверьте отправленное соглашение или верните его подрядчику');
    const location='?tab=people&person='+owner.id;
    const record=fields=>(owner.continuationHistory??=[]).push({action,by:user.id,at:stamp(),
      previousDate:previous?.date,previousEnd:previous?.ends,...fields});
    if(action==='contract-cancel-offer') {
      need(proposal&&get('offer')===proposal.file,'Обновите карточку договора');
      record({proposal});
      if(first) delete owner.firstOffer; else delete previous.continuation.proposal;
      return {location};
    }
    if(action==='contract-choice') {
      const next=get('mode');
      need(!proposal,'Сначала отзовите отправленный проект договора');
      need(['renewal','replacement'].includes(next),'Выберите способ продолжения работы');
      previous.continuation={ends:previous.ends,mode:next};
      record({from:mode,to:next});
      return {location};
    }
    need(mode==='replacement','Администратор выбрал пролонгацию');
    need(signing?proposal&&proposal.file===get('offer'):!proposal,'Проект изменился. Обновите страницу');
    const {date,type}=proposal||{date:get('contractDate'),type:get('contractType')};
    const generate=action==='contract-offer'&&get('generate')==='1';
    const ends=proposal?.ends||get('ends')||(generate&&clean(date)?renewalEnd(date):'');
    need(clean(date),'Укажите корректную дату начала действия договора');
    checkTerm(date,ends);
    if(signing&&proposal.applied){
      need(previous.date===date&&previous.ends===ends&&previous.type===type&&
        state.cases.some(t=>t.id===proposal.correctItem&&t.owner===owner.id&&t.status==='signature'&&!t.paid&&
          t.document?.contract?.date===date&&digest(JSON.stringify(t.document))===proposal.snapshot),
        'Комплект изменился. Обратитесь к администратору');
      need(get('signedContract')==='on'&&upload?.bytes?.length&&/\.(pdf|docx|jpg|jpeg|png)$/i.test(upload.name),'Прикрепите подписанный договор и подтвердите подписание');
      if(/\.pdf$/i.test(upload.name))need(upload.bytes.subarray(0,5).toString()==='%PDF-','Файл договора не является PDF');
      const key=id();
      db.prepare('INSERT INTO files VALUES (?,?)').run(key,upload.bytes);
      state.files.push({id:key,name:upload.name,type:'contract',owner:owner.id,contractDate:date,at:stamp()});
      record({date,ends,type,file:key,offer:proposal.file});
      delete previous.continuation;
      previous.receivedAt=stamp();
      return {location:'?case='+proposal.correctItem};
    }
    need(!(owner.contracts||[]).some(c=>c.date===date),'Договор с этой датой уже зарегистрирован');
    const correctFile=signing?proposal.correctFile:get('correctFile');
    let fix;
    if(correctFile){
      need(previous&&(signing||generate&&(get('correctDate')==='on'||get('preview')==='1')),'Подтвердите исправление даты');
      fix=unsignedFirstSet(state,owner,archiveEntries);
      need(fix&&fix.file.id===correctFile,'Комплект или договор изменился. Обновите карточку и проверьте подписи');
      const d=fix.item.document;
      need(!signing||proposal.correctItem===fix.item.id&&proposal.snapshot===digest(JSON.stringify(d)),'Комплект изменился. Отзовите проект и повторите проверку');
      need(type===d.contract.type&&date>previous.date&&date<=d.orderDate&&date<=d.start&&ends>=d.end&&ends>=d.actDate,
        'Сохраните тип договора и выберите дату после ошибочной записи, не позднее заказа и начала работ');
      need(!owner.contracts.some(c=>c!==previous&&c.date<previous.date&&c.ends>=date),'Проверьте пересечение с предыдущим договором');
    }
    const timeline=fix?replacementTimeline({...state,cases:state.cases.filter(c=>c!==fix.item)},
      {...owner,contracts:owner.contracts.filter(c=>c!==previous)},db):replacementTimeline(state,owner,db);
    const conflicts=[];
    if(date<=timeline.contractEnd) conflicts.push('Предыдущий договор действует по '+contractDate(timeline.contractEnd)+'.');
    if(date<=timeline.workEnd) conflicts.push('Предыдущие работы заканчиваются '+contractDate(timeline.workEnd)+'.');
    if(conflicts.length)need(false,signing?'Даты изменились. Обратитесь к администратору для проверки договора.':
      conflicts.join(' ')+(timeline.earliest?' Укажите дату с '+contractDate(timeline.earliest)+'.':''));
    need(clean(ends)&&ends>=date,'Проверьте дату окончания нового договора');
    need(Object.hasOwn(contractTypes,type),'Выберите тип договора');
    const offer=action==='contract-offer';
    let customer=proposal?.customer;
    if(generate) {
      need(clean(ends),'Проверьте год договора');
      const r=owner.requisites||{};
      need(Object.keys(requisitesFields).every(k=>r[k]?.trim()),'Сначала заполните ФИО и банковские реквизиты в карточке подрядчика');
      const status=get('civilStatus');
      need(type==='ip'||['Гражданка','Гражданин'].includes(status),'Укажите обращение к исполнителю');
      const personal=get('personalDetails',1600), org=get('customerDetails',1600);
      customer=get('customerName',160);
      need(/^ИП\s+\S+\s+\S+/u.test(customer)&&org&&personal,'Укажите ФИО заказчика с ИП и реквизиты обеих сторон');
      need(personal.includes('@')&&org.includes('@'),'Укажите электронную почту обеих сторон в реквизитах');
      need(type==='ip'||!/^(?:ИП|Индивидуальный предприниматель)\s+/iu.test(r.fullName.trim()),'Проверьте статус ИП в реквизитах и выбранный тип договора');
      const fullName=r.fullName.trim().replace(/^(?:ИП|Индивидуальный предприниматель)\s+/iu,'');
      need(fullName.split(/\s+/).length>=2,'Проверьте фамилию и имя исполнителя');
      const details=[personal,'ИНН '+r.inn,'Рас. счет '+r.account,'Банк: '+r.bank,'БИК банка: '+r.bik,'Кор. счет '+r.correspondent].join('\n');
      upload={name:'Договор от '+contractDate(date)+'.pdf',bytes:renderPaymentPdf({
        kind:'contract',contractType:type,contractDate:date,fullName,customer,org,details,status,clauses:clausesForTerm(type,date,ends)
      })};
      if(get('preview')==='1') return {contractPreview:upload.bytes};
      if(!fix)state.contractCustomer={name:customer,details:org};
    }
    need(upload?.bytes?.length&&/\.(pdf|docx|jpg|jpeg|png)$/i.test(upload.name),'Прикрепите договор в PDF, DOCX, JPG или PNG');
    if(/\.pdf$/i.test(upload.name)) need(upload.bytes.subarray(0,5).toString()==='%PDF-','Файл договора не является PDF');
    need(offer||get('signedContract')==='on','Подтвердите подписание договора');
    const key=id();
    db.prepare('INSERT INTO files VALUES (?,?)').run(key,upload.bytes);
    state.files.push({id:key,name:upload.name,type:offer?'contract-proposal':'contract',owner:owner.id,contractDate:date,at:stamp(),
      ...(admin&&!offer?{signatureVerified:{by:user.id,at:stamp()}}:{})});
    record({date,ends,type,file:key,offer:proposal?.file});
    if(offer) {
      const project={date,ends,type,file:key,...(customer?{customer,generatedType:type}:{})};
      if(fix){
        const d=fix.item.document;
        const prepared={...d,contract:{...d.contract,date,type,customer,generatedType:type}};
        prepared.fileName=paymentDocumentName(prepared);
        const preparedId=id();
        db.prepare('INSERT INTO files VALUES (?,?)').run(preparedId,renderPaymentPdf(prepared));
        Object.assign(project,{correctItem:fix.item.id,correctFile,snapshot:digest(JSON.stringify(d)),preparedId});
      }
      if(first) owner.firstOffer=project;
      else previous.continuation={ends:previous.ends,mode,proposal:project};
      return {location};
    }
    if(first) delete owner.firstOffer; else delete previous.continuation;
    const contract={date,ends,type,next:1,...(customer?{customer,generatedType:type}:{}),...(first?{}:{replaces:previous.date}),receivedAt:stamp()};
    (owner.contracts??=[]).push(contract);
    if(fix){
      previous.archivedAt=stamp();
      applyNewSet(state,owner,user,previous.date,contract,proposal,fix);
    }
    if(first) return {location:admin?location:'?tab=contract-profile'};
    for(const entry of owner.contractRenewals||[]) {
      if(entry.contractDate===previous.date&&!entry.submission&&!entry.approvedAt&&!entry.supersededAt) entry.supersededAt=stamp();
    }
    // Only rebind unfinished estimates without a reserved number or submitted documents.
    for(const draft of state.cases.filter(c=>c.owner===owner.id&&c.status==='draft'&&!c.document&&!c.documentDraft&&
      !c.paid&&!c.reports?.length&&!c.paymentTransition?.reissue&&c.period>previous.ends.slice(0,7)&&
      overlapsPaymentMonth(c.period,date,ends)&&paymentContractForCase(owner,c)?.date===previous.date)) {
      const dates=draft.workPeriod||draft.paymentTransition?.period;
      if(dates&&!periodWithinContract(contract,dates.start,dates.end)) continue;
      updateDraftContract(state,draft,contract,false);
      if(draft.paymentTransition) draft.paymentTransition.actNumber={contractDate:date,last:0};
    }
    const resume=findCase(state,get('resume'));
    if(signing&&resume?.owner===owner.id) return {location:'?case='+resume.id};
    if(signing&&get('returnToPayment')==='1'&&/^\d{4}-(0[1-9]|1[0-2])$/.test(get('period'))) return {location:'?tab=calculations&period='+get('period')};
    return {location:(admin?location:'?tab=contract-profile')+'&contract='+date};
  }
  if(action==='contract-set-type') {
    need(admin&&member?.role==='staff','Тип договора меняет администратор');
    const contract=paymentContracts(member).find(entry=>entry.date===get('contractDate'));
    const type=get('contractType');
    need(contract&&Object.hasOwn(contractTypes,type),'Выберите договор и его тип');
    need(!contract.archivedAt&&!contract.continuation?.proposal,'Архивный договор или проект на подписи нельзя менять');
    if(contract.type!==type) {
      contract.type=type;
      for(const agreement of member.contractRenewals||[]) {
        if(agreement.contractDate===contract.date&&!agreement.submission&&!agreement.approvedAt) agreement.supersededAt=stamp();
      }
      for(const draft of state.cases.filter(entry=>entry.owner===member.id&&['draft','revision'].includes(entry.status))) {
        if(paymentContractForCase(member,draft)?.date===contract.date) discardDocumentPreview(state,draft);
      }
    }
    return {location:'?tab=people&person='+member.id+'&contract='+contract.date};
  }
  if(['contract-details','contract-upload','requisites'].includes(action)) {
    const owner=admin?member:user;
    need(owner?.role==='staff','Откройте карточку самозанятого');
    const resume=findCase(state,get('resume'));
    const paymentSetup=!admin&&isCareContractor(owner)&&get('fromPayment')==='1'&&
      (action==='contract-details'||action==='requisites');
    const period=get('period');
    if(paymentSetup) need(/^\d{4}-(0[1-9]|1[0-2])$/.test(period)&&period<=month(),
      'Выберите текущий или прошедший месяц');
    const paymentLocation=item?.owner===owner.id?'?case='+item.id:'?tab=calculations&period='+period;
    const location=admin?'?tab=people&person='+owner.id:'?tab=contract-profile'+(resume?.owner===owner.id?'&resume='+resume.id:'');
    if(action==='requisites') {
      owner.requisites=Object.fromEntries(Object.keys(requisitesFields).map(key=>[key,get(key,250)]));
      return {location:paymentSetup?paymentLocation:location};
    }
    const date=get('contractDate'), contracts=(owner.contracts??=[]);
    need(clean(date),'Укажите корректную дату договора');
    let contract=contracts.find(entry=>entry.date===date);
    if(action==='contract-details') {
      const previousDate=get('previousDate');
      const editDate=previousDate||date;
      const saved=contracts.find(entry=>entry.date===editDate);
      const ends=get('ends');
      const latest=activePaymentContract(owner);
      need(saved||!latest||(admin&&date<latest.date),
        'Добавьте подписанный договор через «Добавить новый договор»');
      const changed=Boolean(saved&&(saved.date!==date||saved.ends!==ends));
      if(ends&&(!saved||changed))checkTerm(date,ends);
      need(admin||!saved?.archivedAt,'Архивный договор доступен только для просмотра');
      need(!changed||!saved.continuation?.proposal,'Сначала отзовите отправленный проект договора');
      need(!changed||!contracts.some(c=>c.replaces===editDate&&(date!==editDate||!ends)),
        'Сохраните дату начала и укажите срок договора, с которым связана следующая запись');
      need(admin||!changed||!saved.ends&&saved.date===date,
        'Даты сохранённого договора может исправить администратор. Для другого договора добавьте отдельную запись');
      const agreements=(owner.contractRenewals||[]).filter(entry=>entry.contractDate===editDate);
      const hasSignedAgreement=saved&&(saved.renewals?.length||agreements.some(entry=>
        entry.submission||entry.approvedAt||entry.returnedFiles?.length));
      need(!changed||!hasSignedAgreement,'К этой записи привязано подписанное соглашение. Если у вас другой договор, добавьте его отдельной записью');
      const ownedDrafts=state.cases.filter(entry=>entry.owner===owner.id&&['draft','revision'].includes(entry.status));
      const affected=changed?ownedDrafts.filter(entry=>paymentContractForCase(owner,entry)?.date===editDate):[];
      const resumeDraft=ownedDrafts.find(entry=>entry.id===resume?.id||paymentSetup&&entry.id===item?.id);
      const resumeContract=resumeDraft&&paymentContractForCase(owner,resumeDraft);
      if(previousDate&&previousDate!==date) {
        const previous=contracts.find(entry=>entry.date===previousDate);
        need(previous&&!contract,'Договор с такой датой уже есть либо исходный договор не найден');
        need(!state.cases.some(item=>item.owner===owner.id&&item.document?.contract.date===previousDate),
          'По этой записи уже оформлен комплект. Если у вас другой договор, добавьте его отдельной записью');
        previous.date=date;
        for(const file of state.files.filter(entry=>entry.owner===owner.id&&entry.contractDate===previousDate)) {
          file.contractDate=date;
        }
        contract=previous;
      }
      need(!ends||(clean(ends)&&ends>=date),'Проверьте дату окончания договора');
      need(!paymentSetup||ends,'Укажите дату окончания договора');
      const next=get('next');
      need(!admin||!next||/^[1-9]\d{0,7}$/.test(next),'Укажите положительный номер комплекта');
      const used=highestContractDocumentNumber(state,owner.id,editDate);
      need(!admin||!next||Number(next)>used,'Этот номер уже использовался');
      need(!owner.firstOffer,'Сначала подпишите или отзовите проект первого договора');
      if(!contract) {
        const type=admin&&get('contractType');
        need(!type||Object.hasOwn(contractTypes,type),'Выберите тип договора');
        contracts.push(contract={date,next:1,...(type?{type}:{})});
      }
      contract.ends=ends;
      if(admin&&next) contract.next=Number(next);
      if(changed&&agreements.length) {
        const draftIds=new Set(agreements.map(entry=>entry.draftId));
        owner.contractRenewals=owner.contractRenewals.filter(entry=>!draftIds.has(entry.draftId));
        state.files=state.files.filter(file=>!draftIds.has(file.id));
        for(const fileId of draftIds) db.prepare('DELETE FROM files WHERE id=?').run(fileId);
      }
      for(const entry of affected) updateDraftContract(state,entry,contract,true);
      if(resumeDraft&&!affected.includes(resumeDraft)&&ends&&
        (resumeContract?.date!==date||resumeDraft.paymentTransition?.confirmedContract?.ends!==ends&&resumeDraft.paymentTransition)) {
        updateDraftContract(state,resumeDraft,contract,resumeContract?.date===date);
      }
    } else {
      need(upload&&/\.(pdf|docx|jpg|jpeg|png)$/i.test(upload.name),'Выберите файл договора');
      need(contract,'Сначала сохраните даты договора');
      need(admin||!contract.archivedAt,'Архивный договор доступен только для просмотра');
      const key=id();
      db.prepare('INSERT INTO files VALUES (?,?)').run(key,upload.bytes);
      const finalCopy=get('bothSigned')==='on';
      if(finalCopy) {
        need(admin&&!contract.archivedAt,'Итоговый экземпляр добавляет администратор к действующему договору');
        need(/\.pdf$/i.test(upload.name)&&upload.bytes.subarray(0,5).toString()==='%PDF-','Загрузите подписанный обеими сторонами PDF');
      }
      state.files.push({id:key,name:upload.name,type:'contract',owner:owner.id,contractDate:date,at:stamp(),
        ...(finalCopy?{signatureVerified:{by:user.id,at:stamp()},uploadedBy:user.id}:{})});
    }
    return {location:paymentSetup?paymentLocation:location+'&contract='+date};
  }
  if(action==='analytics-sync'||action==='analytics-cost') {
    need(canAnalytics(user),'Доступ к аналитике закрыт');
    if(action==='analytics-sync') {
      const error=queueBusiness(state,user,{manual:true,metadata:analyticsMetadata()});need(!error,error);
    } else {
      const basis=get('basis',100);
      try {
        saveAnalyticsCost(state,user,{id:get('costId',80),period:get('period',7),source:get('source',250),campaign:get('campaign',250),offer:get('offer',2000),budget:get('budget',40),commission:get('commission',40),reportId:basis.startsWith('pre:')?'':basis,owner:basis.startsWith('pre:')?basis.slice(4):''});
      } catch(error) {need(false,error.message);}
    }
    return {location:action==='analytics-cost'?'?tab=business-money&period='+encodeURIComponent(get('period',7)):'?tab=analytics'};
  }
  if(['club-history-sync','club-sync','club-approve'].includes(action)) {
    need(canAnalytics(user),'Доступ к аналитике закрыт');
    const period=get('period',7);need(validClubMonth(period),'Выберите корректный месяц');
    if(action==='club-history-sync') {
      const error=queueClubHistory(state,user,{manual:true});need(!error,error);
    } else if(action==='club-sync') {
      const error=queueClubMonth(state,user,period);need(!error,error);
    } else {
      need(user.canPreview,'Подтверждение тарифа доступно владельцу');
      const value=get('code',30);
      need(clubSummary(state,period).pending.includes(value),'Тариф не найден в выгрузке');
      state.clubApprovedCodes=[...new Set([...(state.clubApprovedCodes||[]),value])];
    }
    return {location:'?tab='+(action==='club-history-sync'?'club-base':'club')+'&period='+encodeURIComponent(period)};
  }
  if(action==='panel-member') {
    need(user.canPreview,'Изменение пользователей недоступно');
    const name=get('name',180).trim(),address=email(get('email',254));
    need(name&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address),'Укажите имя и корректную почту');
    need(!state.users.some(person=>person.email===address),'Эта почта уже используется');
    state.users.push({id:id(),name,email:address,role:'staff',active:true,requestsOnly:true,financeDisabled:true});
    return {location:'?tab=users'};
  }
  if(action==='panel-access') {
    need(user.canPreview&&member&&member.id!==user.id,'Изменение доступа недоступно');
    if(member.role==='staff'&&get('manageActive')==='1') {
      member.active=get('active')==='on';
      if(!member.active) {
        state.sessions=state.sessions.filter(session=>session.user!==member.id);
      }
    }
    member.financeAccess=get('finance')==='on';
    member.financeDisabled=!member.financeAccess;
    member.trafficAccess=get('traffic')==='on';
    if(member.role==='staff') member.advertiser=member.trafficAccess;
    member.analyticsAccess=get('analytics')==='on';
    const role=get('requestsRole');
    need(['','agent','lead','admin','tech'].includes(role),'Неизвестная роль');
    member.requestsRole=role;
    state.audit||=[];
    state.audit.push({at:stamp(),by:user.id,target:member.id,action:'Изменены доступы к сервисам'});
    return {location:'?tab=users'};
  }
  if(action==='gc-export') {
    const error=requestGcExport(state,user,{product:get('product')||undefined,from:get('from'),to:get('to'),kind:get('kind')});
    need(!error,error);
    return {location:'?tab=gc'};
  }
  if(action==='gc-access') {
    need(admin&&member?.role==='staff'&&member.active&&member.advertiser,'Выберите активного подрядчика по трафику');
    const enabled=get('enabled')==='1';
    need(!enabled||member.password,'Подрядчик должен завершить первый вход');
    member.getcourseExport=enabled;
    if(!enabled) for(const job of state.gcExports||[]) {
      if(job.owner!==member.id||!['queued','polling','ready'].includes(job.status)) continue;
      if(job.status==='ready') db.prepare('DELETE FROM files WHERE id=?').run(job.id);
      job.status='revoked';
    }
    return {location:'?tab=gc'};
  }
  if(['member','set-member-password','case','rule','retry','link-task','clear-task'].includes(action)) need(admin,'Действие доступно администратору');

  if(action==='change-password') {
    const firstLogin=!user.password;
    need(firstLogin || matchesPassword(user,get('current')),'Текущий пароль указан неверно');
    const password=get('password');
    need(password.length>=12 && email(password)!==user.email && password===get('confirm'),'Введите одинаковый новый пароль длиной от 12 символов');
    user.password=hash(password);
    delete user.invite;
    delete user.reset;
    delete user.phrase;
    state.sessions=state.sessions.filter(session=>session.user!==user.id);
    if(firstLogin) return {newPasswordToken:newSession(state,user)};
    return {passwordChanged:true};
  }
  if(user.role==='staff'&&user.advertiser&&['my-month','work','delete-work','report','order-payment'].includes(action)) {
    need(user.financeAccess,'Для работы с рекламой используйте отчёты по трафику');
  }
  if(['ad-report','ad-weekly-report','ad-paid'].includes(action)) {
    const period=get('period');
    const weekly=action==='ad-weekly-report';
    need(weekly?validReportWeek(period):/^\d{4}-(0[1-9]|1[0-2])$/.test(period) && period<=month(),
      weekly?'Укажите понедельник завершённой недели':'Выберите текущий или прошедший месяц');
    const reports=weekly?(state.adWeeklyReports||=[]):(state.adReports||=[]);
    if(action==='ad-paid') {
      need(admin,'Выплату подтверждает администратор');
      const row=trafficCommissionPlan(state,period).find(entry=>entry.owner===get('owner'));
      need(row?.remaining>0,'У этого подрядчика нет комиссии к выплате за выбранный месяц');
      need(row.version===get('version'),'Комиссия изменилась. Обновите страницу и проверьте сумму');
      const payment={at:stamp(),by:user.id,amount:row.remaining};
      if(row.report) row.report.paid=payment;
      else (state.adCommissionPayments||=[]).push({owner:row.owner,period,...payment});
      return {location:'?tab='+(get('back')==='ads-month'?'ads-month':'plan')+'&period='+period};
    }
    const owner=admin?member:user;
    const report=reports.find(entry=>entry.owner===owner?.id&&entry.period===period);
    need(owner?.role==='staff'&&(owner.advertiser||(admin&&report)),
      admin?'Выберите подрядчика по трафику':'Отчёты по рекламе доступны таргетологам');
    need(admin||!get('user')||get('user')===user.id,'Можно отправить только свой отчёт');
    need(!report?.paid,'Оплаченный отчёт уже закрыт');
    need(get('reportFormat')==='2','Форма обновилась. Откройте отчёт заново и проверьте разбивку по воронкам');
    need(get('revision')===String(report?.revision??(report?'legacy':'new')),
      'Отчёт изменился. Откройте его в новой вкладке и сверьте сохранённые цифры с вашим вводом');
    need(!report||report.funnels||get('convert')==='on','Подтвердите разбивку прежнего отчёта по воронкам');
    const description=get('description',7001);
    need(description&&description.length<=7000,'Заполните общий отчёт, до 7 000 знаков');
    const fields={...trafficFields(data,description),submitted:stamp(),submittedBy:user.id,revision:(report?.revision??0)+1};
    if(report) {
      const {history=[],...previous}=report;
      report.history=[...history,previous];
      Object.assign(report,fields);
    } else reports.push({id:id(),owner:owner.id,period,...fields});
    return {location:'?tab='+(weekly?'ads-week':'ads-month')+'&period='+period};
  }
  if(action==='expense-reimbursement') {
    need(admin,'Возврат расходов настраивает администратор');
    const expense=(state.expenses||[]).find(entry=>entry.id===get('expense')&&entry.owner===user.id);
    need(expense,'Расход не найден');
    need(!expense.reimbursedAt,'По этому расходу возврат уже отмечен выполненным');
    expense.excludedFromReimbursement=get('excluded')==='1';
    const tab=get('back')==='plan'?'plan':'expenses';
    return {location:'?tab='+tab+'&period='+expense.date.slice(0,7)};
  }
  if(action==='expense-reimburse-month') {
    need(admin,'Возврат расходов отмечает администратор');
    const period=get('period',7), tab=get('back')==='plan'?'plan':'expenses';
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(period),'Выберите месяц возврата');
    const pending=refundableExpenses((state.expenses||[]).filter(entry=>entry.date.startsWith(period+'-')&&
      (tab==='plan'||entry.owner===user.id)));
    need(pending.length&&get('batch')===workFingerprint(pending),
      'Список расходов изменился. Обновите страницу и проверьте сумму возврата');
    const at=stamp();
    for(const entry of pending) Object.assign(entry,{reimbursedAt:at,reimbursedBy:user.id});
    return {location:'?tab='+tab+'&period='+period};
  }
  if(action==='tax-plan-save') {
    need(canManageTaxPlan(state,user),'План налоговых расходов может редактировать Нина Дуванова');
    const date=get('date'), description=get('description',2000), amount=money(get('amount'));
    need(clean(date)&&description&&amount>0,'Укажите название налога, плановую дату и сумму больше нуля');
    const entries=state.taxPlan||=[];
    const key=get('tax');
    const entry=entries.find(row=>row.id===key&&row.owner===user.id);
    need(!key||entry,'Запись не найдена');
    state.taxPlannerId=user.id;
    const fields={date,description,amount,owner:user.id};
    if(entry) Object.assign(entry,fields);
    else entries.push({id:id(),...fields});
    return {location:'?tab=plan&period='+date.slice(0,7)};
  }
  if(action==='expense') {
    need(admin,'Личные расходы доступны администраторам');
    const expenseDate=get('date');
    const description=get('description',2000);
    const amount=money(get('amount'));
    need(clean(expenseDate) && description && amount>0,'Укажите дату, описание и сумму больше нуля');
    const expenses=state.expenses||=[];
    const key=get('expense');
    const expense=expenses.find(entry=>entry.id===key&&entry.owner===user.id);
    need(!key || expense,'Запись не найдена');
    need(!expense?.reimbursedAt,'Расход уже отмечен возвращённым');
    if(expense) Object.assign(expense,{date:expenseDate,description,amount});
    else expenses.push({id:id(),owner:user.id,date:expenseDate,description,amount});
    return {location:'?tab=expenses&period='+expenseDate.slice(0,7)};
  }
  if(action==='fixed-pay') {
    need(admin && member?.role==='staff' && !member.guest,'Фиксированную оплату задаёт администратор для постоянного исполнителя');
    const period=get('period');
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(period) && period>=month(),'Укажите текущий или будущий месяц');
    const amount=money(get('amount'));
    member.fixedRates=(member.fixedRates||[]).filter(rate=>rate.period!==period);
    member.fixedRates.push({period,amount});
    return {location:'?tab=people&person='+member.id};
  }
  if(action==='contractor-groups') {
    need(admin&&member?.role==='staff','Группы подрядчика меняет администратор');
    const groups=[...new Set(data.getAll('contractorGroup'))];
    need(groups.every(group=>Object.hasOwn(contractorCatalogs,group)),'Выберите группу из списка');
    member.contractorGroups=groups;
    return {location:'?tab=people&person='+member.id};
  }
  if(action==='save-care-rates') {
    need(admin&&!user.testRun,'Справочник расценок может менять только администратор');
    const from=get('from');
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(from),'Укажите месяц начала действия расценок');
    need(get('rateVersion')===digest(JSON.stringify(state.careRates||{})),'Справочник изменился. Обновите страницу');
    const rates={};
    for(const position of carePositionById.values()) {
      const price=get('rate-'+position.id);
      if(!price) continue;
      need(/^[1-9]\d{0,9}$/.test(price),'Укажите цену в целых рублях: '+position.title);
      need(roundUnitPrice(Number(price)*100),'Расценка должна быть кратна 10 ₽: '+position.title);
      rates[position.id]=Number(price);
    }
    need(Object.keys(rates).length,'Заполните хотя бы одну согласованную расценку');
    (state.careRates??={})[from]=rates;
    return {location:'?tab=care-rates&from='+from};
  }
  if(action==='member') {
    const firstName=get('firstName',80), lastName=get('lastName',100), address=email(get('email',254));
    const patronymic=data.has('patronymic')?get('patronymic',80):contractorName(member).patronymic;
    const displayName=data.has('displayName')?get('displayName',180):member?.displayName;
    const name=displayName||[lastName,firstName,patronymic].filter(Boolean).join(' ');
    need(firstName && lastName && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address),'Укажите имя, фамилию и корректную почту');
    need(!state.users.some(entry=>entry.email===address && entry.id!==member?.id),'Эта почта уже используется');
    const target=member || {id:id()};
    need(target.role!=='admin','Главный администратор настраивается на сервере');
    const role=get('role')==='curator'?'curator':'staff';
    need(!target.role || target.role===role,'Роль закреплена за аккаунтом');
    const previousEmail=target.email;
    if(target.role==='staff'&&address!==previousEmail&&!target.contractorGroups) target.contractorGroups=contractorGroups(target);
    Object.assign(target,{name,firstName,lastName,patronymic,email:address,telegram:get('telegram'),phone:get('phone'),yougile:get('yougile')||yougileId(address),role,advertiser:role==='staff'&&get('advertiser')==='on',guest:role==='staff'&&get('membership')==='guest',active:get('active')==='on'});
    if(displayName) target.displayName=displayName;
    else delete target.displayName;
    if(!member) state.users.push(target);
    if(!target.active || target.email!==previousEmail) {
      delete target.getcourseExport;
      state.sessions=state.sessions.filter(entry=>entry.user!==target.id);
      delete target.invite;
      delete target.reset;
    }
    return {location:'?tab=people&person='+target.id+(target.advertiser?'&from=target':'')};
  }
  if(action==='set-member-password') {
    need(member?.active && member.role!=='admin','Выберите действующего исполнителя или куратора');
    const password=get('password');
    need(password.length>=12 && email(password)!==member.email,'Введите пароль от 12 символов, отличный от почты');
    member.password=hash(password);
    delete member.getcourseExport;
    delete member.invite;
    delete member.reset;
    delete member.phrase;
    state.recovery=state.recovery.filter(entry=>entry.user!==member.id);
    state.sessions=state.sessions.filter(entry=>entry.user!==member.id);
    return {message:'Пароль установлен',query:'?tab=people&person='+member.id};
  }
  if(action==='case') {
    need(member?.role==='staff' && member.active,'Выберите действующего исполнителя');
    const label=member.guest?get('label'):'';
    const period=get('period');
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(period),'Выберите месяц');
    need(!member.guest || (label && clean(get('appearance'))),'Для гостя укажите выступление и дату');
    need(member.guest || !state.cases.some(entry=>entry.owner===member.id&&entry.period===period),'Расчёт за этот месяц уже есть');
    const created=makeCase(member.id,period,label);
    if(member.guest) created.appearance=get('appearance');
    state.cases.push(created);
    return {location:'?case='+created.id};
  }
  if(action==='my-month') {
    need(user.role==='staff'&&!user.guest,'Расчёт гостю открывает администратор');
    const period=get('period')||defaultPayoutMonth(state);
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(period)&&period<=month(),'Выберите текущий или прошедший месяц');
    let existing=state.cases.find(entry=>entry.owner===user.id&&entry.period===period&&!entry.label);
    if(!existing) {
      existing=makeCase(user.id,period);
      state.cases.push(existing);
    }
    return {location:'?case='+existing.id};
  }
  if(action==='rule') {
    const status=get('status'), days=Number(get('days'));
    const message=get('message');
    need(stages[status]?.[2]==='staff' && Number.isInteger(days) && days>=1 && days<=365 && message,'Укажите действие, срок и текст');
    const rule=state.rules.find(entry=>entry.id===get('rule')) || {id:id()};
    Object.assign(rule,{status,days,message,enabled:get('enabled')==='on'});
    if(!state.rules.includes(rule)) state.rules.push(rule);
    return {location:'?tab=alerts'};
  }
  if(action==='seen') {
    const entry=state.alerts.find(entry=>entry.id===get('alert')&&entry.recipient===user.id);
    if(entry) entry.seen=stamp();
    return {location:'?tab=alerts'};
  }
  if(action==='rename-template') {
    need(admin,'Шаблоны редактирует главный администратор');
    const file=state.files.find(entry=>entry.id===get('template')&&entry.type==='template');
    const title=get('title',150);
    need(file&&title,'Выберите шаблон и укажите название');
    file.title=title;
    return {location:'?tab=files'};
  }
  if(action==='file') {
    const type=get('type');
    if(item?.paymentRevisions?.length&&['act','signed','payment'].includes(type)) {
      need(get('caseVersion')===String(item.version),'Заявка изменилась. Обновите страницу перед загрузкой файла');
      need(['documents','signature','payment','prepared','receipt','closed'].includes(item.status),'Дождитесь нового комплекта документов');
    }
    const ownSignature=user.role==='staff' && item?.owner===user.id && item.status==='signature' && type==='signed';
    if(type==='calculation') {
      need(item&&(accountant||user.role==='staff'&&item.owner===user.id),'Расчёт недоступен');
      need(upload&&/\.(pdf|xlsx|docx)$/i.test(upload.name),'Прикрепите расчёт в PDF, XLSX или DOCX');
      const key=id();
      db.prepare('INSERT INTO files VALUES (?,?)').run(key,upload.bytes);
      state.files.push({id:key,name:upload.name,type,owner:item.owner,item:item.id,uploadedBy:user.id,at:stamp()});
      event(item,user,'Прикреплён дополнительный расчёт');
      return {location:'?case='+item.id};
    }
    need(admin || ownSignature || (accountant&&item&&['act','signed','payment','receipt'].includes(type)),'Прикрепление файла недоступно на этом этапе');
    need(['contract','act','signed','payment','receipt','template'].includes(type),'Выберите тип файла');
    if(type==='template') {
      const title=get('title',150);
      need(upload&&title,'Укажите название и выберите файл шаблона');
      const key=id();
      db.prepare('INSERT INTO files VALUES (?,?)').run(key,upload.bytes);
      state.files.push({id:key,name:upload.name,title,type,at:stamp()});
      return {location:'?tab=files'};
    }
    const owner= type==='contract' ? member?.id : item?.owner;
    need(owner && upload,'Выберите получателя и файл');
    if(type==='signed'&&!state.files.some(file=>file.item===item.id&&file.type==='signed')) {
      checkPaymentPositionLimit(paymentPositions(item.document?.services||item.reports.at(-1)?.work).length);
    }
    if(item?.contractorFirst&&['act','signed'].includes(type)) {
      need(type==='signed'?item.status==='signature':['signature','payment','prepared','receipt','closed'].includes(item.status),
        'Загрузка подписанного документа сейчас недоступна');
      need(/\.pdf$/i.test(upload.name)&&upload.bytes.subarray(0,5).equals(Buffer.from('%PDF-')),'Прикрепите подписанный PDF');
      need(type==='signed'?ownSignature:state.files.some(file=>file.item===item.id&&file.type==='signed'),'Дождитесь документа с подписью подрядчика');
      if(ownSignature) {
        checkWorkWindow(state,item,item.document?.start,item.document?.end);
        checkContractPeriod(paymentContractForCase(user,item),item.document?.start,item.document?.end);
        need(roundUnitRows(item.document.services),'Укажите цены за единицу, кратные 10 ₽, и сформируйте комплект заново');
        need(item.document?.templateVersion===paymentTemplateVersion,'Сначала обновите PDF по утверждённой форме и подпишите его');
        need(!state.files.some(file=>file.item===item.id&&file.type==='signed'),'Документ уже отправлен. Ожидайте выплату');
      }
    }
    const key=id();
    db.prepare('INSERT INTO files VALUES (?,?)').run(key,upload.bytes);
    const name=item?.contractorFirst&&item.document?.createdDate&&['signed','act'].includes(type)
      ? paymentDocumentName(item.document,type==='act'?' — обе подписи':' — подпись подрядчика'):upload.name;
    state.files.push({id:key,name,type,owner,item:type==='contract'?null:item.id,at:stamp()});
    if(type!=='contract') event(item,user,ownSignature?'Исполнитель отправил подписанные документы':'Прикреплён файл');
    const finalSignature=item?.contractorFirst&&type==='act';
    if(item?.contractorFirst&&ownSignature) {
      const previous=item.paid&&item.paymentTransition?.returnAfterSignature;
      advance(item,previous||'payment',user,previous?'Получена повторная подпись. Отметка об оплате сохранена.':
        'Подписанный комплект передан к оплате');
    }
    if(finalSignature&&item.status==='signature') advance(item,'payment',user,'Подписанный комплект передан к оплате');
    if((ownSignature||finalSignature) && queueEnabled && !user.testRun) item.sync={...item.sync,pending:true,next:0,generation:(item.sync?.generation||0)+1};
    return {location:type==='contract'?'?tab=people&person='+owner:'?case='+item.id};
  }
  if(['work','order-payment','set-work-period','prepare-care-payment','start-payment-breakdown'].includes(action) && !item && !get('case') && user.role==='staff' && !user.guest) {
    const period=get('period');
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(period) && period<=month(),'Выберите текущий или прошедший месяц');
    item=state.cases.find(entry=>entry.owner===user.id&&entry.period===period&&!entry.label);
    if(!item) {
      item=makeCase(user.id,period);
      state.cases.push(item);
    }
  }
  need(authorized(item,user),'Расчёт недоступен');
  const editable=user.role==='staff'&&item.owner===user.id&&['draft','revision'].includes(item.status);
  const transition=item.paymentTransition&&!item.paymentTransition.completedAt?item.paymentTransition:null;
  if(action==='save-work-links') {
    need(editable&&data.has('workLinks'),'Откройте редактируемую выплату');
    saveWorkLinks(state,item,user,data);
    event(item,user,'Обновлены ссылки на работы');
    return {location:'?case='+item.id};
  }
  if(action==='restart-submitted-payment') {
    const paidReissue=canReissuePaidPaymentDocuments(state,item);
    need(user.role==='staff'&&item.owner===user.id&&(canRestartPayment(state,item)||paidReissue),
      'Пересборка доступна до начала оплаты или после подтверждения оплаты подписанного комплекта');
    need(get('caseVersion')===String(item.version),'Заявка изменилась. Проверьте её текущий статус и повторите отзыв.');
    need(get('confirmed')==='on','Отметьте галочку «Подтверждаю отзыв текущего комплекта».');
    reopenPaymentDocuments(state,item,user,user,paidReissue);
    return {location:'?case='+item.id};
  }
  if(action==='change-payment-breakdown-amount') {
    need(!item.paymentTransition?.reissue,'При пересборке сохраните исходную сумму выплаты');
    need(user.role==='staff'&&item.owner===user.id&&canRecalculatePayment(state,item),'Изменить сумму можно до отправки подписанных документов');
    const total=get('total');
    need(/^[1-9]\d{0,9}$/.test(total),'Укажите сумму выплаты в целых рублях');
    const amount=money(total);
    if(!transition||transition.amount!==amount||item.document&&!roundUnitRows(item.document.services)) {
      recalculatePayment(state,item,user,amount);
      event(item,user,'Изменена сумма и обновлён предварительный расчёт');
    }
    return {location:'?case='+item.id};
  }
  if(action==='refresh-unsigned-payment-document') {
    need(user.role==='staff'&&item.owner===user.id&&item.status==='signature'&&canRecalculatePayment(state,item),
      'Комплект можно обновить до отправки подписанных документов');
    const current=item.document;
    checkWorkWindow(state,item,current.start,current.end);
    checkContractPeriod(paymentContractForCase(user,item),current.start,current.end);
    need(roundUnitRows(current.services),'Укажите цены за единицу, кратные 10 ₽, и сформируйте комплект заново');
    if(current.templateVersion===paymentTemplateVersion) return {location:'?case='+item.id};
    const services=separateWorkRows(current.services);
    checkPaymentPositionLimit(services.length);
    need(services.every(row=>!row.needsRate),'Сначала уточните детализацию работ через «Изменить сумму»');
    const contractorName=current.contractorName||transitionContractName({...user,requisites:current.requisites}).parts;
    const document={...current,contractorName,services,templateVersion:paymentTemplateVersion};
    document.fileName=paymentDocumentName(document);
    const bytes=renderPaymentPdf(document);
    const previous=state.files.filter(file=>file.item===item.id&&file.type==='generated-act');
    for(const file of previous) db.prepare('DELETE FROM files WHERE id=?').run(file.id);
    state.files=state.files.filter(file=>!previous.includes(file));
    const key=id();
    db.prepare('INSERT INTO files VALUES (?,?)').run(key,bytes);
    state.files.push({id:key,name:document.fileName,type:'generated-act',owner:user.id,item:item.id,at:stamp()});
    item.document=document;
    event(item,user,'Комплект обновлён по утверждённой форме');
    return {location:'?case='+item.id};
  }
  if(action==='start-payment-breakdown') {
    need(user.testRun||!needsContinuation(user,item,item?.period||get('period')),
      'В этом месяце нет доступного периода. Откройте раздел «Договоры и реквизиты»');
    need(editable&&!transition&&!item.documentDraft?.file,'Откройте черновик выплаты');
    const total=get('total');
    need(/^[1-9]\d{0,9}$/.test(total),'Укажите сумму выплаты в целых рублях');
    saveWorkLinks(state,item,user,data);
    startPaymentEstimate(state,item,user,money(total));
    event(item,user,'Открыт расчёт детализации выплаты');
    return {location:'?case='+item.id};
  }
  if(transition&&['work','delete-work','correct-service','set-work-period','prepare-care-payment','prepare-copy-payment',
    'prepare-source-payment','catalog-breakdown','care-breakdown','save-care-source','save-copy-source','save-work-source','report'].includes(action)) {
    need(false,'Откройте одноразовый этап подготовки заказа и акта');
  }
  if(action==='save-transition-rows') {
    need(transition&&(accountant||editable),'Откройте детализацию своей выплаты');
    need(transition.amount>0,'Сначала введите сумму выплаты');
    const legacy=get('transitionRows',48001);
    const fields=['lineTitle','lineUnit','lineQuantity','lineRate','lineKind'].map(key=>data.getAll(key));
    const count=fields[0].length;
    need(count<=20&&fields.every(values=>values.length===count),'Проверьте строки детализации');
    const entered=fields[0].map((_,index)=>fields.map(values=>values[index].trim()))
      .filter(row=>row.slice(0,4).some(Boolean));
    need(entered.every(row=>row.every(value=>!/[\r\n\t]/u.test(value))),'Заполните каждую услугу отдельной строкой');
    const report=accountant&&legacy?legacy:entered.map(row=>row.join('\t')).join('\n');
    need(report.length<=48000,'Сократите описания позиций. Общий предел — 48 000 символов');
    need(get('verified')==='on','Поставьте галочку о сверке выполненных работ, количества и расценок');
    const rows=confirmedTransitionRows(report);
    const owner=state.users.find(entry=>entry.id===item.owner);
    const contract=paymentContractForCase(owner,item);
    need(fitsContract(contract,rows),positionWarning(contract));
    const total=rows.reduce((sum,row)=>sum+row.amount,0), difference=(transition.amount-total)/100;
    need(difference===0,'По позициям '+total/100+' ₽, к выплате '+transition.amount/100+' ₽. '+
      (difference>0?'Не хватает '+difference+' ₽.':'На '+Math.abs(difference)+' ₽ больше.')+
      ' Проверьте количество и цены или исправьте согласованную сумму выплаты');
    saveWorkLinks(state,item,user,data);
    transition.rows=rows;
    delete transition.applied;
    discardDocumentPreview(state,item);
    event(item,user,'Подтверждена детализация для одноразового комплекта');
    return {location:'?case='+item.id};
  }
  if(action==='save-transition-period') {
    need(transition&&(editable||accountant&&['draft','revision'].includes(item.status)),
      'Период можно изменить до подтверждения заказа и акта');
    const start=get('start'),end=get('end');
    const owner=state.users.find(user=>user.id===item.owner);
    const alternate=get('periodContract');
    const chosen=alternate?alternativePeriods(owner,item).find(c=>c.date===alternate):paymentContractForCase(owner,item);
    need(chosen&&(!alternate||editable&&get('useSuggested')!=='1'),'Обновите страницу и выберите доступный договор');
    if(get('useSuggested')==='1') {
      const details=transitionDetails(item,owner,state);
      need(get('confirmPeriod')==='on','Отметьте, что работы выполнены в рекомендуемый период');
      need(details.suggestedPeriod&&details.period.start===start&&details.period.end===end,
        'Рекомендуемые даты изменились. Обновите страницу и проверьте период');
    } else {
      checkManualWorkPeriod(start,end,chosen);
      need(end<=moscowToday(),'Дата окончания работ ещё не наступила. Укажите фактическую дату');
      need(overlapsPaymentMonth(item.period,start,end),'Указанные даты не захватывают расчётный месяц. Проверьте выбранный месяц или исправьте период работ');
    }
    checkWorkWindow(state,item,start,end);
    checkContractPeriod(chosen,start,end);
    if(alternate) {
      updateDraftContract(state,item,chosen,false);
      transition.actNumber={contractDate:chosen.date,last:Math.max((chosen.next||1)-1,highestContractDocumentNumber(state,owner.id,chosen.date))};
      delete transition.dates;
      delete item.documentDates;
    }
    transition.period={start,end};
    delete transition.applied;
    discardDocumentPreview(state,item);
    event(item,user,'Уточнён фактический период работ');
    return {location:'?case='+item.id};
  }
  if(action==='save-transition-fields'||action==='prepare-transition-document') {
    need(transition&&editable,'Откройте одноразовый этап своей выплаты');
    const details=transitionDetails(item,user,state);
    const name=transitionContractName(user);
    if(action==='prepare-transition-document') {
      need(details.contractConfirmed,'Укажите и сохраните даты договора');
      need(name.fullName,'Укажите ФИО для заказа и акта');
      need(details.period&&details.dates&&!details.suggestedPeriod,'Укажите фактический период работ или подтвердите рекомендуемый');
      need(details.nextNumber,'Укажите номер последнего акта по этому договору');
      need(details.readyRows,'Подтвердите детализацию работ. Итог по позициям должен совпадать с суммой к выплате');
      user.requisites={...user.requisites,fullName:name.fullName};
      item.workPeriod=details.period;
      item.documentDates=details.dates;
      transition.contractDate=details.contract.date;
      if(transition.applied!==workFingerprint(item.work,transition.amount)) {
        item.work=details.rows.map(row=>({id:id(),title:row.title,kind:row.kind||'service',unit:row.unit,
          quantity:row.quantity,price:row.price,amount:row.amount,...details.period,flatService:true,category:'main',included:false}));
        transition.applied=workFingerprint(item.work,transition.amount);
      }
      return handle(state,user,new URLSearchParams({case:item.id,documentContract:details.contract.date}),'generate-payment-document');
    }
    if(!name.fullName) {
      const lastName=get('lastName',100),firstName=get('firstName',80),patronymic=get('patronymic',80);
      need(lastName&&firstName,'Укажите фамилию и имя по договору');
      const fullName=[lastName,firstName,patronymic].filter(Boolean).join(' ');
      Object.assign(user,{lastName,firstName,patronymic,name:fullName});
      user.requisites={...user.requisites,fullName};
    }
    if(!details.contractConfirmed&&(data.has('contractDate')||data.has('ends'))) {
      const date=get('contractDate'),ends=get('ends');
      need(clean(date)&&clean(ends)&&date<=ends,'Проверьте даты начала и окончания договора');
      const contracts=user.contracts??=[];
      const existing=contracts.find(contract=>contract.date===date);
      if(!existing?.ends)checkTerm(date,ends);
      need(!existing?.archivedAt,'Архивный договор доступен только для просмотра');
      need(!user.firstOffer&&(existing||!activePaymentContract(user)),'Новый договор добавляет администратор');
      need(!existing?.ends||ends===existing.ends,'Даты сохранённого договора может исправить администратор');
      const hasAgreement=existing&&(existing.renewals?.length||user.contractRenewals?.some(entry=>
        entry.contractDate===date&&entry.previousEnds===existing.ends));
      need(!hasAgreement||ends===existing.ends,'Срок договора изменяется через соглашение');
      need(!item.documentDraft?.number||item.documentDraft.contractDate===date,
        'Для комплекта уже зарезервирован номер по другому договору. Передайте заявку бухгалтеру');
      if(existing) existing.ends=ends;
      else contracts.push({date,ends,next:1});
      transition.contractDate=date;
      transition.confirmedContract={date,ends};
    }
    const {contract,contractConfirmed}=transitionDetails(item,user,state);
    if(data.has('lastAct')) {
      need(contractConfirmed,'Укажите даты договора, к которому относится предыдущий акт');
      need(item.documentDraft?.contractDate!==contract.date,'Номер комплекта уже зарезервирован');
      const last=get('lastAct');
      need(/^(0|[1-9]\d{0,7})$/.test(last),'Укажите номер последнего акта или 0, если актов ещё не было');
      need(Number(last)>=highestContractDocumentNumber(state,user.id,contract.date),
        'Номер меньше уже оформленного или зарезервированного. Сверьте номер с бухгалтером');
      transition.actNumber={contractDate:contract.date,last:Number(last)};
      transition.contractDate=contract.date;
    }
    delete transition.applied;
    discardDocumentPreview(state,item);
    event(item,user,'Заполнены данные для одноразового комплекта');
    return {location:'?case='+item.id};
  }
  if(['save-care-source','save-copy-source','save-work-source'].includes(action)) {
    const reporting=action!=='save-care-source';
    const contractor=state.users.find(entry=>entry.id===item.owner);
    const groups=reportCatalogsFor(contractor);
    const eligible=reporting?groups.length:isCareContractor(contractor);
    need(accountant&&eligible&&['draft','revision'].includes(item.status),'Фактические данные сохраняются бухгалтером в черновике подрядчика');
    const start=get('start'),end=get('end'),orderDate=get('orderDate'),actDate=get('actDate');
    const sourceContract=paymentContracts(contractor).find(entry=>entry.date===get('documentContract'))||paymentContractForCase(contractor,item);
    const maximum=maximumWorkDays(sourceContract);
    need(clean(start)&&clean(end)&&serviceDays(start,end)>=3&&serviceDays(start,end)<=maximum&&
      overlapsPaymentMonth(item.period,start,end),'Укажите фактический период от 3 до '+maximum+' дней, пересекающий расчётный месяц');
    need(clean(orderDate)&&clean(actDate)&&actDate>=end&&orderDate<=actDate&&actDate<=moscowToday(),'Проверьте даты заказа и фактической приёмки');
    let report=String(data.get(reporting?'workImport':'careImport')||data.get(reporting?'copyImport':'careImport')||'').trim();
    need(report&&report.length<=(reporting?24000:12000)&&get('verified')==='on','Добавьте отчёт и подтвердите фактические данные');
    if(reporting) {
      report=parseWorkSource(report,groups).map(row=>
        [row.sourcePosition,row.quantity,row.price/100,row.unit].join('\t')).join('\n');
    } else {
      const rows=parseCareReport(report);
      need(rows.size>=CARE_MIN_POSITIONS&&rows.size<=CARE_MAX_POSITIONS,
        'В отчёте должно быть от '+CARE_MIN_POSITIONS+' до '+CARE_MAX_POSITIONS+' фактических позиций');
      const rates=careRatesFor(state,item.period,user.testRun);
      for(const [key,row] of rows) {
        const position=carePositionById.get(key);
        need(rates[key]&&row.unit===position.unit&&/^[1-9]\d{0,6}$/.test(row.quantity)&&
          (!row.price||(/^[1-9]\d{0,9}$/.test(row.price)&&Number(row.price)===rates[key])),
          'Проверьте единицу, количество и утверждённую расценку: '+position.title);
        need(!contractorCatalogs.care.messagingPositions.has(key)||row.platforms,'Укажите площадку в отчёте: '+position.title);
      }
    }
    const selected=get('documentContract');
    const contract=selected?paymentContracts(contractor).find(entry=>entry.date===selected):paymentContractForCase(contractor,item);
    need(!selected||contract,'Выберите сохранённый договор');
    checkWorkWindow(state,item,start,end);
    checkContractPeriod(contract,start,end);
    item[reporting?'workSource':'careSource']={start,end,orderDate,actDate,report,contractDate:contract?.date||''};
    discardDocumentPreview(state,item);
    event(item,user,reporting?'Подтверждены фактические работы по отчёту':'Подтверждены фактические работы отдела заботы');
    return {location:'?case='+item.id};
  }
  if(action==='prepare-copy-payment'||action==='prepare-source-payment') {
    const groups=reportCatalogsFor(user);
    need(editable&&groups.length,'Откройте свой черновик выплаты');
    const source=workSourceFor(item);
    need(source,'Бухгалтер ещё не подтвердил отчёт за этот период');
    need(get('version')===workFingerprint(item.work,source),'Черновик или отчёт изменился. Обновите страницу');
    const {start,end,orderDate,actDate}=source;
    const contractDate=source.contractDate||paymentContractForCase(user,item)?.date||'';
    const rows=parseWorkSource(source.report,groups);
    const importedGroups=new Set(rows.map(row=>row.generatedCatalog));
    need(item.work.every(row=>confirmedPosition(row)||!['copy','club'].includes(generatedCatalog(row))||
      importedGroups.has(generatedCatalog(row))),
    'Добавьте в отчёт работы из прежней сводной позиции или удалите её в разделе «Мои работы»');
    const manualRows=item.work.filter(row=>!confirmedPosition(row)&&!importedGroups.has(generatedCatalog(row)));
    need(manualRows.every(row=>!row.amount||(row.flatService&&row.start===start&&row.end===end)),
      'Сверьте добавленные вручную позиции с общим периодом подтверждённого отчёта');
    const sourceVersion=digest(JSON.stringify(source));
    if((item.workSourceApplied||item.copySourceApplied)!==sourceVersion||!item.work.some(confirmedPosition)) {
      item.work=[...manualRows,...rows.map(row=>({
        ...row,id:id(),start,end,flatService:true,category:'main',included:false
      }))];
      item.workSourceApplied=sourceVersion;
    }
    item.workPeriod={start,end};
    item.documentDates={orderDate,actDate};
    return handle(state,user,new URLSearchParams({case:item.id,documentContract:contractDate}),'generate-payment-document');
  }
  if(action==='prepare-care-payment') {
    need(editable&&isCareContractor(user),'Откройте черновик выплаты отдела заботы');
    const total=get('total');
    need(/^[1-9]\d{0,9}$/.test(total),'Укажите сумму выплаты в целых рублях');
    const sample=user.testRun&&state.testRun&&!item.careSource;
    const source=item.careSource;
    need(source||sample,'Бухгалтер ещё не загрузил подтверждённые данные для этой выплаты');
    if(sample) {
      const today=moscowToday();
      const [year,monthNumber]=item.period.split('-').map(Number);
      const last=item.period===today.slice(0,7)?Number(today.slice(8)):new Date(Date.UTC(year,monthNumber,0)).getUTCDate();
      need(last>=3,'В расчётном месяце пока меньше трёх дней');
      const day=n=>item.period+'-'+String(n).padStart(2,'0');
      user.contracts ||= [];
      if(!user.contracts.length) user.contracts.push({date:day(1),ends:day(last),next:1,testFixture:true});
      const period=proposedWorkPeriod(item.period,today,paymentContractForCase(user,item),item.id,3,workWindow(state,item));
      need(period,'В расчётном месяце нет подходящего периода действия договора');
      item.workPeriod=period;
      item.documentDates={orderDate:period.start,actDate:period.end};
      user.requisites ||= {fullName:user.name};
    } else {
      checkWorkWindow(state,item,source.start,source.end);
      checkContractPeriod(paymentContractForCase(user,item),source.start,source.end);
      item.workPeriod={start:source.start,end:source.end};
      item.documentDates={orderDate:source.orderDate,actDate:source.actDate};
      item.careSourceApplied=digest(JSON.stringify(source));
    }
    const fields=new URLSearchParams({case:item.id,catalog:'care',total,confirmedCare:'on',
      version:workFingerprint(item.work,item.workPeriod),careImport:source?.report||'',careSample:sample?'1':'0'});
    return handle(state,user,fields,'catalog-breakdown',undefined,true);
  }
  if(action==='catalog-breakdown'||action==='care-breakdown') {
    const group=action==='care-breakdown'?'care':get('catalog');
    need(group==='care','Используйте подтверждённый отчёт или добавьте позиции вручную');
    need(verifiedCare||user.testRun,'Используйте «Заказать выплату». Отчёт загружает бухгалтер');
    need(editable&&contractorGroups(user).includes(group)&&item.workPeriod,'Откройте черновик своего направления и сохраните период');
    const profile=contractorCatalogs[group];
    need(get('version')===workFingerprint(item.work,item.workPeriod),'Черновик изменился. Обновите страницу');
    const sample=get('careSample')==='1';
    need(!sample||(user.testRun&&state.testRun),'Тестовые данные доступны только внутри тестового прогона');
    need(sample||get('confirmedCare')==='on','Подтвердите данные выполненных работ');
    const totalText=get('total');
    need(/^[1-9]\d{0,9}$/.test(totalText),'Укажите общую сумму в целых рублях');
    const rates=careRatesFor(state,item.period,user.testRun);
    need(Object.keys(rates).length,'Для месяца выплаты администратор должен утвердить расценки отдела заботы');
    const rawImport=String(data.get('careImport')||'').trim();
    const imported=rawImport&&!sample?parseCareReport(rawImport):new Map();
    const manualRows=sample?[]:item.work.filter(row=>generatedCatalog(row)!==group);
    const manualTotal=manualRows.reduce((sum,row)=>sum+row.amount,0);
    const remaining=money(totalText)-manualTotal;
    need(remaining>0,'Сумма выплаты должна быть больше суммы уже добавленных позиций');
    if(sample) {
      for(const row of sampleCareRows(remaining)) imported.set(row.position.id,row);
    }
    need(imported.size,sample?
      'Не удалось собрать пример с заданной суммой по тестовым расценкам. Измените сумму':
      'Вставьте фактические строки отчёта');
    const ids=[...imported.keys()];
    const positions=ids.map(key=>carePositionById.get(key));
    need(positions.length>=CARE_MIN_POSITIONS&&positions.length<=CARE_MAX_POSITIONS,
      'Для одного комплекта отдела заботы нужно от '+CARE_MIN_POSITIONS+' до '+CARE_MAX_POSITIONS+' фактических позиций');
    need(positions.every(Boolean),'Проверьте выбранные позиции из каталога');
    const channelCodes=new Set(data.getAll('careChannel'));
    const careChannels=profile.channels||[];
    need([...channelCodes].every(code=>careChannels.some(([key])=>key===code)),'Выберите канал из списка');
    const channels=careChannels.filter(([key])=>channelCodes.has(key)).map(([,label])=>label);
    const otherChannel=profile.channels?get('careOtherChannel',80):'';
    if(otherChannel) {
      need(!careChannels.some(([,label])=>label.toLocaleLowerCase('ru')===otherChannel.toLocaleLowerCase('ru')),
        'Для этого сервиса уже есть отдельное поле количества');
      channels.push(otherChannel);
    }
    if(ids.some(id=>profile.messagingPositions?.has(id)&&!imported.get(id)?.platforms)) {
      need(channels.length,'Для обработки сообщений укажите фактическую площадку в отчёте');
    }
    const {start,end}=item.workPeriod;
    checkWorkWindow(state,item,start,end);
    const base={flatService:true,category:'main',included:false,start,end,generatedCatalog:group};
    const lines=positions.map((position,index)=>{
      const {unit,quantity,price:priceText,platforms}=imported.get(position.id);
      const approved=rates[position.id];
      need(approved,'Нет утверждённой расценки для позиции «'+position.title+'»');
      need(roundUnitPrice(approved*100),'Утвердите расценку, кратную 10 ₽, для позиции: '+position.title);
      need(unit===position.unit&&/^[1-9]\d{0,6}$/.test(quantity),
        'Проверьте количество и единицу «'+billingUnitLabel(position.unit,position.kind)+'» для позиции «'+position.title+'»');
      need(!priceText||(/^[1-9]\d{0,9}$/.test(priceText)&&Number(priceText)===approved),
        'Цена из отчёта расходится со справочником: «'+position.title+'» — '+approved+' ₽');
      const price=approved*100, amount=serviceAmount(quantity,price);
      need(amount>0,'Проверьте стоимость позиции «'+position.title+'»');
      return {...base,id:id(),kind:position.kind,title:position.title,careIds:[position.id],careLine:true,
        careChannels:platforms?[...new Set(platforms.split(',').map(label=>label.trim()).filter(Boolean))]:index===0?channels:[],
        unit,quantity,price,amount};
    });
    const actual=lines.reduce((sum,row)=>sum+row.amount,0);
    need(Math.abs(actual-remaining)<=CARE_TOLERANCE*100,'Сумма по утверждённым расценкам — '+actual/100+
      ' ₽. Указано '+remaining/100+' ₽. Допуск — '+CARE_TOLERANCE+' ₽');
    item.work=[...manualRows,...lines];
    item.careRequestedAmount=money(totalText);
    discardDocumentPreview(state,item);
    event(item,user,'Подготовлена детализация · '+profile.label);
    const contract=paymentContractForCase(user,item);
    const dates=item.documentDates;
    const readyDates=dates&&dates.orderDate<=dates.actDate&&
      dates.actDate>=end&&dates.actDate<=moscowToday();
    if((readyDates||(user.testRun&&!dates))&&contract&&user.requisites?.fullName&&item.work.every(row=>!row.amount||row.flatService)) {
      return handle(state,user,new URLSearchParams({case:item.id,documentContract:contract.date}),'generate-payment-document');
    }
    return {location:'?case='+item.id};
  } else if(action==='set-work-period') {
    need(editable,'Период можно изменить до подтверждения заказа и акта');
    const start=get('start'), end=get('end');
    need(!item.work.some(row=>confirmedPosition(row)&&(row.start!==start||row.end!==end)),
      'Период подготовленного расчёта меняется через подтверждённый отчёт');
    need(!isCareContractor(user)||user.testRun,'Период выплаты отдела заботы берётся из подтверждённых данных');
    checkManualWorkPeriod(start,end,paymentContractForCase(user,item));
    need(item.label||overlapsPaymentMonth(item.period,start,end),'Период работ должен хотя бы частично приходиться на расчётный месяц');
    checkWorkWindow(state,item,start,end);
    checkContractPeriod(paymentContractForCase(user,item),start,end);
    const location=item.label?'?workCase='+item.id:'?period='+item.period;
    if(item.workPeriod?.start===start&&item.workPeriod.end===end) return {location};
    item.workPeriod={start,end};
    item.work=item.work.flatMap(row=>row.flatService&&row.components?.length?
      row.components.map(component=>({id:id(),title:component.title,amount:component.amount,kind:component.kind,
        flatService:true,category:row.category,included:false,start,end})):
      row.flatService?[{...row,kind:row.kind||'service',start,end}]:[row]);
    discardDocumentPreview(state,item);
    return {location};
  } else if(action==='generate-payment-document') {
    need(editable,'Формирование доступно до отправки заявки');
    const transitionData=transition?transitionDetails(item,user,state):null;
    if(transitionData) {
      need(transition.applied===workFingerprint(item.work,transition.amount)&&transitionData.readyRows&&
        transitionData.contractConfirmed&&transitionData.nextNumber&&
        get('documentContract')===transitionData.contract?.date&&!data.has('orderDate')&&!data.has('actDate'),
      'Сформируйте комплект на одноразовом этапе');
    }
    need(transition||!isCareContractor(user)||user.testRun||(item.careSource&&item.careSourceApplied===digest(JSON.stringify(item.careSource))),
      'Подготовьте комплект на вкладке «Заказать выплату» по подтверждённым данным бухгалтера');
    assertCurrentCareRates(state,item,user);
    assertWorkSource(item);
    need(!item.work.some(row=>generatedCatalog(row)==='care'&&!row.careLine),
      'Откройте каталог отдела заботы и добавьте фактические количества и расценки для каждой позиции');
    need(transition||!isCareContractor(user)||item.work.some(row=>generatedCatalog(row)),
      'Соберите выплату отдела заботы по каталогу в разделе «Мои работы»');
    const services=paymentPositions(item.work);
    checkPaymentPositionLimit(services.length);
    need(services.every(row=>!row.needsRate),'Разнесите разные услуги по строкам и укажите их количество и стоимость');
    need(services.length&&services.every(row=>row.flatService),'Укажите для каждой услуги сумму в целых рублях и общий период работ');
    need(wholeRubleRows(services),'Проверьте строки черновика. Суммы и расценки для нового комплекта должны быть в целых рублях');
    need(roundUnitRows(services),'Укажите цены за единицу, кратные 10 ₽, например 550 ₽');
    need(item.workPeriod,'Выберите общий период в разделе «Мои работы»');
    const {start,end}=item.workPeriod;
    if(user.testRun&&state.testRun&&!user.contracts?.length) user.contracts=[{date:start,ends:end,next:1,testFixture:true}];
    const selected=get('documentContract');
    const contract=selected?paymentContracts(user).find(entry=>entry.date===selected):paymentContractForCase(user,item);
    need(contract,'Укажите договор для заказа и акта');
    checkWorkWindow(state,item,start,end);
    checkContractPeriod(contract,start,end);
    const maximum=maximumWorkDays(contract);
    need(serviceDays(start,end)>=3&&serviceDays(start,end)<=maximum,'Для нового комплекта укажите период от 3 до '+maximum+' календарных дней');
    need(fitsContract(contract,services),positionWarning(contract));
    need(user.requisites?.fullName,'Укажите ФИО по договору в разделе «Договоры и реквизиты»');
    const orderDate=get('orderDate')||item.documentDates?.orderDate||start;
    const actDate=get('actDate')||item.documentDates?.actDate||(user.testRun?end:'');
    if(item.work.some(confirmedPosition)) {
      const source=workSourceFor(item);
      need((!source.contractDate||contract.date===source.contractDate)&&orderDate===source.orderDate&&actDate===source.actDate,
        'Договор и даты берутся из подтверждённого отчёта');
    }
    need(clean(orderDate)&&clean(actDate),'Укажите дату заказа и фактическую дату приёмки для акта');
    need(orderDate<=actDate,'Дата заказа должна быть не позже даты приёмки');
    need(actDate>=end&&(user.testRun||actDate<=moscowToday()),'Дата приёмки должна быть не раньше окончания работ и не позже сегодняшнего дня');
    const dates={orderDate,actDate};
    const same=item.documentDraft?.contractDate===contract.date;
    const number=same?item.documentDraft.number:transitionData?.nextNumber||contract.next||1;
    if(transitionData&&!same) need(number>highestContractDocumentNumber(state,user.id,contract.date),
      'Номер комплекта уже занят. Укажите фактический номер последнего акта ещё раз');
    const version=workFingerprint(item.work,[item.workPeriod,dates,contract.date,contract.ends,user.requisites,paymentTemplateVersion]);
    if(same&&item.documentDraft.version===version&&item.documentDraft.file) return {location:'?case='+item.id};
    const document={number,start,end,...dates,createdDate:moscowToday(),testRun:Boolean(user.testRun),templateVersion:paymentTemplateVersion,flatServices:true,sharedPeriod:true,contract:{date:contract.date,customer:contract.customer||paymentCustomer,type:contract.type||'mixed',generatedType:contract.generatedType},
      requisites:structuredClone(user.requisites),contractorName:transitionContractName(user).parts,services,total:services.reduce((sum,row)=>sum+row.amount,0)};
    document.fileName=paymentDocumentName(document);
    need(amountsMatch(services,document.total),'Сверьте количество, цену и сумму каждой строки в детализации');
    const bytes=renderPaymentPdf(document);
    discardDocumentPreview(state,item);
    const key=id();
    db.prepare('INSERT INTO files VALUES (?,?)').run(key,bytes);
    state.files.push({id:key,name:document.fileName,type:'generated-act',owner:user.id,item:item.id,at:stamp()});
    item.documentDraft={file:key,contractDate:contract.date,number,version,document};
    item.documentDates=dates;
    if(!same) contract.next=Math.max(contract.next||1,number+1);
    event(item,user,'Сформирован заказ и акт №'+number);
  } else if(action==='work' || action==='delete-work' || action==='correct-service') {
    const correction=action==='correct-service';
    need(editable||(correction&&accountant&&item.status==='review'&&item.reports.at(-1)?.automated),'Работы редактируются до утверждения заявки');
    need(action!=='work'||!isCareContractor(user),'Для отдела заботы работы добавляются через каталог');
    const row=item.work.find(entry=>entry.id===get('work'));
    need(!row||!confirmedPosition(row),'Эта позиция меняется через подтверждённый отчёт');
    if(action==='delete-work') {
      need(row,'Работа не найдена');
      need(generatedCatalog(row)!=='care','Детализация отдела заботы обновляется целиком из отчёта');
      item.work=item.work.filter(entry=>entry!==row);
    } else {
      const kind=get('entryKind');
      need(!kind||(['service','work'].includes(kind)&&item.workPeriod),'Сначала укажите общий период работ');
      const shared=(kind||get('flatService')==='1')&&item.workPeriod;
      const title=get('title'), start=shared?shared.start:get('start'), end=shared?shared.end:get('end') || start;
      const category=get('category')==='extra'?'extra':'main';
      need(title,'Укажите наименование услуги или произведения');
      need(clean(start),'Укажите корректную дату начала работ');
      need(clean(end),'Укажите корректную дату окончания работ');
      need(end>=start,'Окончание работ раньше начала. Исправьте одну из дат');
      const owner=correction?state.users.find(person=>person.id===item.owner):user;
      const contract=paymentContractForCase(owner,item);
      checkWorkWindow(state,item,start,end);
      if(shared||contract) checkContractPeriod(contract,start,end);
      need(permitsPosition(contract,kind),positionWarning(contract));
      need(workPositionTitles(title).length===1,'Укажите одну услугу в строке. Остальные услуги добавьте отдельно');
      need(item.label||overlapsPaymentMonth(item.period,start,end),'Период работ должен хотя бы частично приходиться на расчётный месяц');
      const mode=get('paymentMode');
      need(!mode || ['billable','report-only'].includes(mode),'Выберите, оплачивается ли работа');
      const flatService=Boolean(kind)||get('flatService')==='1';
      const included=!flatService&&(mode ? mode==='report-only' : category==='main' && get('included')==='on');
      const unit=get('unit',80), quantity=get('quantity',12), priceText=get('price',15);
      const perUnit=Boolean(kind)&&get('perUnit')==='on';
      const detailed=!flatService&&Boolean(unit||quantity||priceText);
      if(perUnit) need(unit&&/^[1-9]\d{0,6}$/.test(quantity)&&/^[1-9]\d{0,9}$/.test(priceText),
        'Укажите единицу расчёта, количество и цену за единицу в целых рублях');
      const price=perUnit||(detailed&&!included)?money(priceText):0;
      if(price) need(roundUnitPrice(price),'Укажите цену за единицу, кратную 10 ₽, например 550 ₽');
      const value=included?0:detailed||perUnit?serviceAmount(quantity,price):money(get('amount'));
      need(!detailed||included||Boolean(unit&&value),'Укажите единицу, количество и цену');
      need(mode!=='billable' || value>0,'Укажите сумму к выплате больше нуля');
      const record={id:row?.id||id(),title,start,end,category,included,amount:value,result:get('result',2000)};
      if(flatService) {
        need(value>0&&(perUnit||/^\d{1,10}$/.test(get('amount'))),
          perUnit?'Сумма позиции превышает допустимый предел':'Укажите сумму целым числом в рублях');
        if(!shared) checkManualWorkPeriod(start,end,contract);
        if(!perUnit&&!data.getAll('componentTitle').some(Boolean)) {
          need(roundUnitPrice(value),'Сумма за одну услугу должна быть кратна 10 ₽. Если единиц несколько, укажите цену и количество');
        }
        record.flatService=true;
        if(kind) record.kind=kind;
        if(row&&generatedCatalog(row)) {
          Object.assign(record,{generatedCatalog:generatedCatalog(row),careIds:row.careIds,careDetails:row.careDetails,
            careMaterials:row.careMaterials,careChannels:row.careChannels,catalogContext:row.catalogContext});
        }
        if(perUnit) Object.assign(record,{unit,quantity,price});
        const names=data.getAll('componentTitle');
        const kinds=data.getAll('componentKind');
        const amounts=data.getAll('componentAmount');
        need(names.length<=20&&names.length===kinds.length&&names.length===amounts.length,'Проверьте детализацию услуги. Можно добавить до 20 строк');
        const components=[];
        for(const [index,rawTitle] of names.entries()) {
          const componentTitle=String(rawTitle).trim();
          const amount=String(amounts[index]).trim();
          const kind=kinds[index];
          if(!componentTitle&&!amount) continue;
          need(permitsPosition(contract,kind),positionWarning(contract));
          need(componentTitle&&componentTitle.length<=500&&['service','work'].includes(kind)&&/^\d{1,10}$/.test(amount)&&Number(amount)>0,
            'Для каждой строки детализации укажите вид, название и сумму в целых рублях');
          need(workPositionTitles(componentTitle).length===1,'Укажите одну услугу или произведение в каждой строке');
          need(roundUnitPrice(money(amount)),'Сумма строки детализации должна быть кратна 10 ₽');
          components.push({title:componentTitle,kind,amount:money(amount)});
        }
        if(components.length) {
          need(components.reduce((sum,component)=>sum+component.amount,0)===value,
            'Сумма строк детализации должна совпадать с суммой услуги');
          record.components=components;
        }
      }
      if(detailed&&!included) Object.assign(record,{unit,quantity,price});
      const previousCount=paymentPositions(item.work).length;
      if(row) item.work[item.work.indexOf(row)]=record; else item.work.push(record);
      const count=paymentPositions(item.work).length;
      if(count>previousCount) checkPaymentPositionLimit(count);
      if(flatService) {
        const paidRows=item.work.filter(entry=>entry.flatService);
        need(serviceDays(paidRows.map(entry=>entry.start).sort()[0],paidRows.map(entry=>entry.end).sort().at(-1))<=maximumWorkDays(contract),
          'Общий период выплаты не может превышать '+maximumWorkDays(contract)+' календарных дней');
      }
      if(correction) {
        need(row&&(detailed||flatService)&&!included,'Выберите оплачиваемую строку заявки');
        item.comment='Бухгалтер внёс правки в услуги. Сверьте изменения и подтвердите заявку повторно.';
        advance(item,'revision',user,'Бухгалтер изменил услугу «'+title+'»');
      }
    }
    discardDocumentPreview(state,item);
    if(get('back')==='work') return {location:item.label?'?workCase='+item.id:'?period='+item.period};
  } else if(action==='report' || action==='order-payment') {
    need(editable,'Заявка уже отправлена');
    for(const row of item.work) if(row.amount>0) checkWorkWindow(state,item,row.start,row.end);
    checkPaymentPositionLimit(paymentPositions(item.work).length);
    need(transition||!isCareContractor(user)||(action==='order-payment'&&item.work.some(row=>generatedCatalog(row))),
      'Соберите выплату отдела заботы по каталогу');
    need(!item.work.some(row=>generatedCatalog(row)==='care'&&!row.careLine),
      'Сначала обновите детализацию отдела заботы по фактическим данным');
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format();
    need(!item.appearance || today>=item.appearance,'Заявка доступна после выступления');
    const ordered=action==='order-payment';
    const report=ordered?'Состав услуг согласован исполнителем':get('report',7000);
    const reason=ordered?'':get('reason',2000);
    const automated=ordered&&usesServiceRates(user,item.work);
    const {total:sum,fixed}=payBreakdown(user,item.period,item.work,null,automated);
    const amount=ordered?sum:money(get('amount'));
    const contractorFirst=ordered&&Boolean(item.documentDraft||item.work.some(row=>row.flatService));
    if(ordered) {
      if(transition) {
        const details=transitionDetails(item,user,state);
        need(transition.amount===amount&&transition.applied===workFingerprint(item.work,transition.amount)&&
          details.contractConfirmed&&details.nextNumber===item.documentDraft?.number,
          'Проверьте сохранённую сумму, даты договора и номер комплекта');
      }
      need(contractorFirst||!automated||item.work.every(row=>!row.amount||row.unit),'Укажите единицу, количество и цену для каждой оплачиваемой услуги');
      need(amount>0,'Добавьте работу с суммой к выплате');
      need(get('confirmed')==='on','Подтвердите сумму и перечень услуг');
      need(get('version')===workFingerprint(item.work,fixed),'Работы изменились. Сверьте сумму и перечень ещё раз');
      if(contractorFirst) {
        need(transition||!isCareContractor(user)||user.testRun||(item.careSource&&item.careSourceApplied===digest(JSON.stringify(item.careSource))),
          'Бухгалтер обновил данные. Подготовьте комплект заново');
        assertCurrentCareRates(state,item,user);
        assertWorkSource(item);
        need(wholeRubleRows(item.work),'Обновите черновик. В новом комплекте суммы и расценки указываются в целых рублях');
        need(roundUnitRows(item.work),'Укажите цены за единицу, кратные 10 ₽, и обновите комплект');
        const draft=item.documentDraft;
        const contract=(user.contracts||[]).find(entry=>entry.date===draft?.contractDate);
        need(draft?.file&&contract&&item.workPeriod&&item.documentDates&&get('documentFile')===draft.file&&draft.version===workFingerprint(item.work,[item.workPeriod,item.documentDates,contract.date,contract.ends,user.requisites,paymentTemplateVersion]),
          'Сформируйте актуальный заказ и акт и проверьте документ перед подтверждением');
        checkWorkWindow(state,item,draft.document.start,draft.document.end);
        checkContractPeriod(contract,draft.document.start,draft.document.end);
        item.document=draft.document;
        item.contractorFirst=true;
        delete item.documentDraft;
        if(transition) {
          transition.completedAt=stamp();
          for(const notice of state.alerts.filter(entry=>entry.unique==='payment-transition-'+item.id)) notice.seen=true;
        }
      }
    }
    need(report,'Заполните итоговый отчёт');
    need(amount===sum || reason,'Поясните разницу с суммой внесённых работ');
    item.reports.push({report,amount,reason,sum,fixed,work:structuredClone(item.work),ordered,automated,at:stamp()});
    advance(item,contractorFirst?'signature':'review',user,contractorFirst?'Подрядчик подтвердил заказ и акт':'Отчёт и заявка отправлены');
  } else if(action==='retry') {
    if(item.sync?.pending && !item.sync.uncertain) item.sync.next=0;
  } else if(action==='clear-task') {
    need(item.sync?.uncertain && get('confirmed')==='on','Подтвердите, что карточки нет в YouGile');
    item.sync={pending:true,next:0};
  } else if(action==='link-task') {
    const task=get('task');
    need(item.sync?.uncertain && /^[A-Za-z0-9_-]{8,80}$/.test(task),'Проверьте ID карточки');
    item.sync={task,pending:true,next:0};
  } else if(action==='remind') {
    need(admin && stages[item.status][2]==='staff','Сейчас нет действия для исполнителя');
    alert(state,item,item.owner,get('message') || stages[item.status][1]);
    event(item,user,'Отправлено напоминание в кабинет');
    if(get('back')==='alerts') return {location:'?tab=alerts'};
  } else {
    const transition=transitions[action];
    need(transition && (user.role===transition[0]||accountant) && item.status===transition[1],'Проверьте текущий этап и права');
    if(['prepared','paid'].includes(action)) {
      need(!item.paid&&item.owner!==user.id,'Выплата уже отмечена или недоступна для самостоятельного подтверждения');
      need(get('caseVersion')===String(item.version),'Заявка изменилась. Обновите страницу, чтобы оплатить актуальный комплект');
    }
    if(['accept','send'].includes(action)) {
      checkPaymentPositionLimit(paymentPositions(item.document?.services||item.reports.at(-1)?.work).length);
    }
    if(action==='accept'&&item.reports.at(-1)?.automated) {
      const owner=state.users.find(entry=>entry.id===item.owner);
      const report=item.reports.at(-1);
      const services=separateWorkRows(report.work.filter(row=>row.amount>0));
      need(services.every(row=>!row.needsRate),'Разнесите разные услуги по строкам перед формированием заказа и акта');
      need(roundUnitRows(services),'Укажите цены за единицу, кратные 10 ₽');
      const start=services.map(row=>row.start).sort()[0];
      const end=services.map(row=>row.end).sort().at(-1);
      if(owner.testRun&&state.testRun&&!owner.contracts?.length) owner.contracts=[{date:start,ends:end,next:1,testFixture:true}];
      const selected=get('documentContract');
      const contract=selected?paymentContracts(owner).find(entry=>entry.date===selected):paymentContractForCase(owner,item);
      need(contract,'Укажите договор для заказа и акта');
      checkWorkWindow(state,item,start,end);
      checkContractPeriod(contract,start,end);
      need(owner.requisites?.fullName,'Укажите ФИО по договору в карточке подрядчика');
      const number=contract.next||1;
      need(fitsContract(contract,services),positionWarning(contract));
      const document={number,start,end,createdDate:moscowToday(),testRun:Boolean(user.testRun),
        flatServices:true,contract:{date:contract.date,customer:contract.customer||paymentCustomer,type:contract.type||'mixed',generatedType:contract.generatedType},
        requisites:structuredClone(owner.requisites),contractorName:transitionContractName(owner).parts,services,total:report.amount};
      document.fileName=paymentDocumentName(document);
      need(amountsMatch(services,document.total),'Сверьте количество, цену и общую сумму отчёта с детализацией');
      const bytes=renderPaymentPdf(document);
      const key=id();
      db.prepare('INSERT INTO files VALUES (?,?)').run(key,bytes);
      state.files.push({id:key,name:document.fileName,type:'generated-act',owner:owner.id,item:item.id,at:stamp()});
      item.document=document;
      contract.next=number+1;
    }
    if(action==='return') {
      item.comment=get('comment',2000);
      need(item.comment,'Укажите, что исправить');
    }
    if(action==='send' && item.reports.at(-1)?.ordered) {
      need(state.files.some(file=>file.item===item.id&&file.type==='act'),'Прикрепите документы, подписанные командой');
    }
    if(action==='signed' || action==='received') {
      need(state.files.some(file=>file.item===item.id&&file.type===(action==='signed'?(item.reports.at(-1)?.ordered?'signed':'act'):'receipt')),'Сначала прикрепите нужный документ');
      if(action==='signed'&&item.contractorFirst) {
        need(state.files.some(file=>file.item===item.id&&file.type==='act'),'Прикрепите комплект с подписью заказчика');
      }
    }
    if(action==='prepared') item.paymentRef=get('reference');
    if(action==='paid') {
      const date=get('date');
      need(clean(date) && date<=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format(),'Введите дату фактической выплаты');
      item.paid={date,amount:item.reports.at(-1).amount};
      if(get('reference')) item.paymentRef=get('reference');
    }
    advance(item,transition[2],user,transition[3]);
  }
  return {location:'?case='+item.id};
}
async function payload(req) {
  const chunks=[];
  let size=0;
  for await(const chunk of req) {
    size+=chunk.length;
    need(size<=limit,'Допустимый размер файла — 8 МБ');
    chunks.push(chunk);
  }
  const type=req.headers['content-type'] || '';
  const bytes=Buffer.concat(chunks);
  if(type.startsWith('multipart/form-data')) {
    const data=await new Response(bytes,{headers:{'content-type':type}}).formData();
    if(data.get('action')==='plan-stage'&&data.get('op')==='bulk'){
      const files=new Map();
      for(const [key,file] of data)if(key.startsWith('proofexpert-')&&typeof file!=='string'&&file.size){
        need(file.size<=8*1024*1024&&/\.pdf$/i.test(file.name),'Подтверждение должно быть в PDF до 8 МБ');
        files.set(key.slice(5),{name:'confirmation.pdf',bytes:Buffer.from(await file.arrayBuffer())});
      }
      return {data,upload:files};
    }
    const file=data.get('file');
    let upload=null;
    if(file && typeof file!=='string' && file.size) {
      const name=file.name.replace(/[\x00-\x1f\\/]/g,'_').slice(0,180);
      need(file.size<=8*1024*1024 && (/\.(pdf|docx|xlsx|jpg|jpeg|png)$/i.test(name)||data.get('action')==='vault-batch'&&/\.zip$/i.test(name)||data.get('action')==='vault-upload'&&/\.heic$/i.test(name)),'Выберите PDF, DOCX, XLSX, JPEG или PNG до 8 МБ');
      upload={name,bytes:Buffer.from(await file.arrayBuffer())};
    }
    return {data,upload};
  }
  need(type.startsWith('application/x-www-form-urlencoded') && size<=65536,'Неверный формат формы');
  return {data:new URLSearchParams(bytes.toString())};
}
function importRoster(state,path) {
  const rows=readFileSync(path,'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/).map(line=>line.split('\t'));
  for(const [name,address,telegram='',phone='',availability='active'] of rows) {
    const normalized=email(address || '');
    if(!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new Error('Invalid TSV name or email');
    const existing=state.users.find(user=>user.email===normalized);
    if(existing) {
      if(existing.role==='staff') {
        existing.phone ||= phone;
        if(phone && existing.telegram===phone) existing.telegram=telegram;
        existing.telegram ||= telegram;
        existing.yougile ||= yougileId(normalized);
      }
      continue;
    }
    state.users.push({id:id(),name,email:normalized,telegram,phone,yougile:yougileId(normalized),role:'staff',active:availability!=='inactive',guest:false});
  }
}
export let handleRequest;
// Local operator only. Pin the reviewed archive file and verify both identities before reuse.
if(process.argv[2]==='--prepare-correction'){
  const [uid,period,oldDate,newDate,amount,hash,newEnd]=process.argv.slice(3);
  if(newEnd)checkTerm(newDate,newEnd);
  const bytes=originalsDb().prepare('SELECT bytes FROM originals WHERE hash=?').get(hash)?.bytes;
  need(bytes&&originalHash(bytes)===hash,'Проверенный оригинал отсутствует');
  const [org,person]=JSON.parse(execFileSync(process.env.SMZ_PDF_PYTHON||'python3',['-c',`import io,sys,json,zipfile,xml.etree.ElementTree as ET
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert z.getinfo('word/document.xml').file_size < 5000000
doc=ET.fromstring(z.read('word/document.xml'))
cells=[[''.join(n.text or '' for n in p.iter() if n.tag.endswith('}t')).strip() for p in t.iter() if p.tag.endswith('}p')] for t in doc.iter() if t.tag.endswith('}tc')]
print(json.dumps([c for c in cells if any('ИНН' in v for v in c)]))`],{input:bytes}));
  const result=change(state=>{
    const owner=state.users.find(u=>u.id===uid&&u.role==='staff'&&u.active);
    need(owner,'Карточка не найдена');
    const flow=continuation(owner);
    const fix=unsignedFirstSet(state,owner,archiveEntries);
    const d=fix?.item.document;
    const pending=flow.proposal;
    need(!pending||newEnd&&!pending.applied&&pending.date===newDate&&pending.ends===renewalEnd(newDate)&&
      pending.type===flow.contract.type&&state.files.some(f=>f.id===pending.file&&f.owner===uid&&f.type==='contract-proposal')&&
      (!pending.correctItem||pending.correctItem===fix?.item.id),'Проект изменился. Проверьте договор');
    need(flow.contract?.date===oldDate&&fix&&fix.item.period===period&&String(d.total)===amount&&
      d.orderDate===newDate&&d.contract.type===flow.contract.type,'Проверьте договор и неподписанный комплект');
    const normalize=s=>String(s||'').trim().replace(/\s+/g,' ').toLowerCase();
    const inn=s=>String(s).match(/ИНН\D{0,4}(\d{12})/u)?.[1];
    need(org.length>=12&&person.length>=10&&org[0].startsWith('Заказчик')&&person[0].startsWith('Исполнитель')&&
      person[1].startsWith('Гражданка')&&person[3].startsWith('Паспорт')&&person[5].startsWith('Адрес')&&
      normalize('ИП '+org[2])===normalize(paymentCustomer)&&inn(org[4])&&
      normalize(person[2])===normalize(owner.requisites?.fullName)&&inn(person[4])&&inn(person[4])===owner.requisites.inn&&
      normalize(person[2])===normalize(d.requisites?.fullName)&&inn(person[4])===d.requisites.inn,
      'Реквизиты отличаются. Нужна ручная проверка');
    const data=new URLSearchParams({user:uid,previousDate:oldDate,previousEnd:flow.contract.ends,
      generate:'1',correctDate:'on',correctFile:fix.file.id,contractDate:newDate,contractType:d.contract.type,
      customerName:paymentCustomer,customerDetails:org.slice(3,12).join('\n'),civilStatus:'Гражданка',
      personalDetails:[person[3],person[5],person[9]].join('\n')});
    const actor={role:'admin',id:'local-operator',name:'Администратор'};
    if(newEnd){
      need(pending&&owner.contracts.filter(c=>!c.archivedAt&&!c.testFixture).length===1,'Сверьте активные договоры');
      data.set('ends',newEnd);
      data.set('offer',pending.file);
      handle(state,actor,data,'contract-cancel-offer');
    }
    handle(state,actor,data,'contract-offer');
    const p=continuation(owner).proposal;
    need(p?.preparedId&&p.correctItem===fix.item.id,'Не удалось подготовить комплект');
    if(newEnd){
      const c=flow.contract;
      const before=structuredClone(c);
      delete before.continuation;
      Object.assign(c,{date:p.date,ends:p.ends,customer:p.customer,generatedType:p.generatedType,
        continuation:{ends:p.ends,mode:'replacement',proposal:p}});
      (owner.continuationHistory??=[]).push({action:'correct-unfiled-date',at:stamp(),by:actor.id,before,date:p.date,ends:p.ends});
      for(const r of owner.contractRenewals||[])if(r.contractDate===oldDate&&!r.submission&&!r.approvedAt&&!r.supersededAt)r.supersededAt=stamp();
      applyNewSet(state,owner,actor,oldDate,c,p,fix);
      p.applied=true;
      p.snapshot=digest(JSON.stringify(fix.item.document));
      need(activePaymentContract(owner)===c&&fix.item.document.contract.date===newDate&&p.ends===newEnd&&
        continuation(owner).proposal===p&&fix.item.document.total===d.total,'Не удалось проверить замену');
    }
    return {start:p.date,end:p.ends,number:d.number,total:d.total/100,rows:d.services.length,awaiting:'contract-sign'};
  });
  console.log(JSON.stringify(result));
}else if(['--bootstrap','--add-admin'].includes(process.argv[2])) {
  const address=email(process.env.SMZ_ADMIN_EMAIL || '');
  const password=process.env.SMZ_ADMIN_PASSWORD || '';
  const name=(process.env.SMZ_ADMIN_NAME || '').trim();
  const adding=process.argv[2]==='--add-admin';
  if(adding&&!name) throw new Error('Set SMZ_ADMIN_NAME');
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address) || password.length<16) throw new Error('Set SMZ_ADMIN_EMAIL and SMZ_ADMIN_PASSWORD (16+ characters)');
  change(state=>{
    if(state.users.some(user=>user.email===address) || state.users.some(user=>user.role==='admin')===!adding) throw new Error('Check whether to bootstrap or add an administrator and use a unique address');
    state.users.push({id:id(),name:name||'Главный администратор',email:address,password:hash(password),role:'admin',active:true,canPreview:!adding});
    const roster=process.env.SMZ_ROSTER_FILE;
    if(!adding && roster) importRoster(state,roster);
    if(!adding) state.rules.push({id:id(),status:'receipt',days:5,message:'Отправьте чек на почту команды',enabled:true});
  });
} else if(process.argv[2]==='--import') {
  change(state=>importRoster(state,process.argv[3]));
} else if(process.argv[2]==='--prepare-contract-renewal') {
  try {
    const [ownerId,contractDateValue,option]=process.argv.slice(3);
    need(ownerId&&contractDateValue&&clean(contractDateValue)&&(!option||option==='--require-ip'),
      'Укажите ID подрядчика и дату исходного договора');
    const {fullName,renewalDate,newEnd}=change(state=>{
      const owner=state.users.find(user=>user.id===ownerId&&user.role==='staff'&&user.active);
      need(owner,'Карточка действующего подрядчика не найдена');
      need(!option||transitionContractName(owner).signatureName.startsWith('ИП '),'В ФИО по договору не указан статус ИП');
      const context=renewalContext(owner);
      need(context?.contract.date===contractDateValue,'Исходный договор не совпадает с актуальной записью для пролонгации');
      need(!context.renewal?.submission,'Соглашение уже передано на проверку. Для исправления верните его из карточки подрядчика');
      const params=new URLSearchParams({newEnd:context.renewal?.newEnd||renewalEnd(context.renewalDate)});
      if(context.renewal) params.set('draftId',context.renewal.draftId);
      handle(state,owner,params,'contract-renewal-prepare');
      return renewalContext(owner).renewal;
    });
    console.log('Проект в кабинете: '+fullName+'. Дата пролонгации '+contractDate(renewalDate)+', новый срок до '+contractDate(newEnd)+'.');
  } catch(error) {
    if(!(error instanceof Rejection)) throw error;
    console.error(error.message);
    process.exitCode=1;
  } finally {
    db.close();
  }
} else if(process.argv[2]==='--reset-payment-previews') {
  try {
    const period=process.argv[3], option=process.argv[4];
    need(/^\d{4}-(0[1-9]|1[0-2])$/.test(period)&&period<=month()&&(!option||option==='--apply'),
      'Укажите месяц ГГГГ-ММ и при необходимости --apply');
    const apply=option==='--apply';
    const {reopened,skipped}=apply?change(state=>resetPaymentPreviews(state,period,true)):resetPaymentPreviews(read(),period,false);
    console.log((apply?'Открыт пересчёт: ':'Будет открыт пересчёт: ')+(reopened.join(', ')||'нет'));
    console.log('Пропущены: '+(skipped.join(', ')||'нет'));
  } catch(error) {
    if(!(error instanceof Rejection)) throw error;
    console.error(error.message);
    process.exitCode=1;
  } finally {
    db.close();
  }
} else if(process.argv[2]==='--apply-payment-transition') {
  try {
    const {period,enabled,already,review,resetMessage}=change(applyPaymentTransitionBatch);
    console.log('Одноразовый этап за '+period+'. Открыто: '+enabled.length+'; уже перенесено: '+already.length+'.');
    if(enabled.length) console.log('Открыт этап: '+enabled.join(', '));
    for(const message of review) console.log('Сверить: '+message);
    console.log(resetMessage);
  } catch(error) {
    if(!(error instanceof Rejection)) throw error;
    console.error(error.message);
    process.exitCode=1;
  } finally {
    db.close();
  }
} else {
  change(state=>{
    applyConfirmedRosterGroups(state);
    restoreConfirmedFinanceAccess(state);
    completeVerifiedPatronymic(state);
    releaseSignedPayments(state);
  });
  if(Object.keys(yougileUsers).length) change(state=>{
    for(const user of state.users) if(!user.yougile) user.yougile=yougileId(user.email);
  });
  const host=process.env.SMZ_HOST || '127.0.0.1';
  const port=Number(process.env.SMZ_PORT || 3192);
  const origin=process.env.SMZ_ORIGIN || (secure?'https://tech.gomolodost.ru':'http://'+host+':'+port);
  const baseTestRoot=prefix+'/test';
  const testActions=new Set(['contract-details','contract-upload','contract-renewal-prepare','contract-renewal-submit','contract-renewal-return','contract-renewal-approve','requisites','work','catalog-breakdown','care-breakdown','set-work-period','prepare-care-payment','save-care-source','prepare-copy-payment','save-copy-source','prepare-source-payment','save-work-source','delete-work','order-payment','generate-payment-document',
    'save-work-links','start-payment-breakdown','change-payment-breakdown-amount','restart-submitted-payment','refresh-unsigned-payment-document','save-transition-fields','save-transition-rows','save-transition-period','prepare-transition-document',
    'correct-service','accept','return','send','signed','prepared','paid','received','file']);
  async function paymentTestRequest(req,requestedUrl,token,reply) {
    const production=read(), actor=userFor(production,token);
    const named=requestedUrl.pathname.slice(baseTestRoot.length).match(/^\/person\/([\w-]+)(?=\/|$)/);
    const testRoot=baseTestRoot+(named?named[0]:'');
    if(!actor?.password) return reply(303,'','text/plain',{Location:'/login/?returnTo='+encodeURIComponent(testRoot+'/')});
    const preview=previewFor(production,token,actor);
    if(actor.role!=='admin'||!canFinance(actor)||(preview&&(!named||preview.id!==named[1]))) {
      return reply(403,'Режим доступен администратору','text/plain; charset=utf-8');
    }
    if(named&&(!actor.canPreview||process.env.SMZ_TEST_PROFILE_EDIT==='0')) {
      return reply(403,'Редактирование тестовой копии отключено','text/plain; charset=utf-8');
    }
    const source=named&&production.users.find(entry=>entry.id===named[1]&&entry.role==='staff');
    if(named&&!source) return reply(404,'Подрядчик не найден','text/plain; charset=utf-8');
    if(req.method==='GET'&&requestedUrl.pathname===testRoot) return reply(308,'','text/plain',{Location:testRoot+'/'});
    const path=requestedUrl.pathname.slice(testRoot.length);
    const targetPath=path==='/'?null:path;
    const financePath=targetPath?.startsWith('/finance/')&&panelPath(targetPath);
    const fileId=targetPath?.match(/^\/smz\/file\/([\w-]+)$/)?.[1];
    if(targetPath&&!financePath&&!fileId) return reply(404,'Страница не найдена','text/plain; charset=utf-8');
    const query=financePath?panelQuery(new URL(targetPath+requestedUrl.search,origin)):new URLSearchParams();
    if(financePath&&!query.has('case')&&!['','plan','contractors','people','calculations','contract-profile','files','signatures','payment-queue'].includes(query.get('tab'))) {
      return reply(404,'Страница не найдена','text/plain; charset=utf-8');
    }
    return withTestDatabase(source?actor.id+':person:'+source.id:actor.id,async()=>{
      if(read().cases.some(item=>item.contractorFirst&&item.status==='signature')) change(releaseSignedPayments);
      const redirect=target=>reply(303,'','text/plain',{Location:target});
      const page=(message='',status=200)=>{
        const state=read();
        const run=state.testRun;
        const user=run&&state.users.find(entry=>entry.role===run.role);
        const item=state.cases[0];
        if(run&&query.has('case')&&query.get('case')!==item?.id) return redirect(testRoot+'/');
        if(run&&query.get('tab')==='people'&&query.get('person')!==item?.owner) return redirect(testRoot+'/');
        const content=user&&financePath?panelLinks(render(state,user,query,message),user):'';
        return reply(status,renderTestRun(state,content,testRoot,message,source?.name||'',Boolean(preview)));
      };
      try {
        if(req.method==='GET') {
          if(!fileId) return page();
          const state=read(), file=state.files.find(entry=>entry.id===fileId);
          const user=state.testRun&&state.users.find(entry=>entry.role===state.testRun.role);
          if(!file||!user||(user.role!=='admin'&&file.owner!==user.id)) return reply(404,'Файл не найден','text/plain; charset=utf-8');
          const item=findCase(state,file.item);
          if(user.role==='staff'&&((file.type==='payment'&&!item?.paid)||(file.type==='act'&&['review','documents'].includes(item?.status)))) {
            return reply(404,'Файл не найден','text/plain; charset=utf-8');
          }
          const stored=db.prepare('SELECT bytes FROM files WHERE id=?').get(file.id);
          return reply(200,Buffer.from(stored.bytes),file.type==='generated-act'||file.type.startsWith('contract-renewal-')?'application/pdf':'application/octet-stream',
            {'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()]/g,char=>'%'+char.charCodeAt(0).toString(16))});
        }
        if(req.method!=='POST'||fileId) return reply(405);
        need(req.headers.origin===origin,'Обновите страницу и повторите действие');
        const {data,upload}=await payload(req);
        const action=text(data,'action');
        const result=change(state=>{
          const run=state.testRun;
          need(!run||requestedUrl.searchParams.get('run')===run.id,'Откройте текущий прогон и повторите действие');
          if(!targetPath&&action==='test-start') {
            resetTestState(state);
            const preset=text(data,'preset');
            const presetGroups={care:['care'],copy:['copy','club'],tech:['tech'],assistant:['assistant']};
            const staff={id:id(),role:'staff',name:'Анна Иванова',active:true,password:'test-session',testRun:true,
              contractorGroups:Object.hasOwn(presetGroups,preset)?presetGroups[preset]:[]};
            const admin={id:id(),role:'admin',name:'Администратор · тест',active:true,password:'test-session',testRun:true};
            const draft=source&&production.cases.filter(item=>item.owner===source.id&&['draft','revision'].includes(item.status))
              .sort((a,b)=>b.period.localeCompare(a.period)||b.changed.localeCompare(a.changed))[0];
            const period=draft?.period||month(), start=period+'-01';
            if(source) {
              Object.assign(staff,{name:source.name,firstName:source.firstName,lastName:source.lastName,patronymic:source.patronymic,
                contractorGroups:contractorGroups(source),contracts:structuredClone(source.contracts||[]),
                fixedRates:structuredClone(source.fixedRates||[])});
              if(source.requisites) {
                const sample={inn:'111111111111',account:'11111111111111111111',bank:'Тестовый банк',bik:'111111111',correspondent:'11111111111111111111'};
                staff.requisites=Object.fromEntries(Object.keys(requisitesFields).filter(key=>source.requisites[key]).map(key=>
                  [key,key==='fullName'?source.requisites.fullName:sample[key]]));
              }
            } else if(['filled','copy','tech','assistant'].includes(preset)) {
              staff.contracts=[{date:start,ends:period+'-28',next:1}];
              staff.requisites={fullName:'Иванова Анна Сергеевна',inn:'111111111111',account:'11111111111111111111',
                bank:'Тестовый банк',bik:'111111111',correspondent:'11111111111111111111'};
            }
            state.testRun={id:id(),role:'staff'};
            state.users.push(staff,admin);
            const item=makeCase(staff.id,period);
            if(draft) {
              item.work=structuredClone(draft.work);
              if(draft.workPeriod) item.workPeriod=structuredClone(draft.workPeriod);
              if(draft.paymentTransition&&!draft.paymentTransition.completedAt) {
                const {knownPeriod,dates}=transitionDetails(draft,source);
                item.paymentTransition=structuredClone(draft.paymentTransition);
                delete item.paymentTransition.applied;
                if(knownPeriod) item.paymentTransition.period=knownPeriod;
                if(knownPeriod&&dates) item.paymentTransition.dates=dates;
              }
            }
            state.cases.push(item);
            return {path:draft?'/finance/work/?period='+period:'/finance/contract-profile/'};
          }
          need(run,'Сначала начните тестовый прогон');
          const item=state.cases[0];
          if(!targetPath&&action==='test-role') {
            const role=text(data,'role');
            need(['staff','admin'].includes(role),'Выберите роль');
            run.role=role;
            const screen=text(data,'screen');
            if(role==='staff'&&screen==='work') return {path:'/finance/work/?period='+item.period};
            if(role==='staff'&&screen==='profile') return {path:'/finance/contract-profile/'};
            if(role==='admin'&&screen==='profile') return {path:'/finance/contractors/'+item.owner+'/'};
            return {path:'/finance/calculations/'+item.id+'/'};
          }
          const user=state.users.find(entry=>entry.role===run.role);
          need(financePath&&testActions.has(action),'Действие недоступно в тестовом прогоне');
          need(requestedUrl.searchParams.get('role')===run.role,'Роль изменилась. Откройте актуальный экран прогона');
          if(text(data,'case')) need(text(data,'case')===item.id,'Выберите выплату этого прогона');
          if(text(data,'period')) need(text(data,'period')===item.period,'Выберите месяц этого прогона');
          if(upload) need(state.files.length<40,'Достигнут лимит файлов. Начните новый прогон');
          if(action==='file') {
            need(text(data,'case')===item.id&&['act','signed','payment','receipt'].includes(text(data,'type')),'Выберите файл этой выплаты');
          }
          const outcome=handle(state,user,data,action,upload);
          return {path:canonical(outcome.location,user)};
        });
        return redirect(testRoot+result.path);
      } catch(error) {
        if(error instanceof Rejection) return page(error.message,400);
        throw error;
      }
    });
  }
  handleRequest=async (req,res)=>{
    let url=new URL(req.url,origin);
    const legacyRequest=['/new','/ticket','/file','/retry','/attach','/users','/style.css','/logout'].includes(url.pathname);
    if(legacyRequest) url.pathname='/requests'+url.pathname;
    const requestedUrl=new URL(url);
    const isLaunch=launchPath(url.pathname);
    const isTranscriber=url.pathname==='/transcriber'||url.pathname.startsWith('/transcriber/');
    const isPanel=!isLaunch&&panelPath(url.pathname);
    if(isPanel) url=new URL('/smz/?'+panelQuery(url),origin);
    const path=url.pathname;
    const token=tokenFor(req);
    const requestId=code();
    let trafficDraft;
    let trafficReport=req.method==='POST'&&['/traffic/weekly/','/traffic/monthly/'].includes(requestedUrl.pathname)
      ?(requestedUrl.pathname==='/traffic/weekly/'?'weekly':'monthly'):undefined;
    let trafficStage='origin';
    const requestArea=requestedUrl.pathname==='/requests'||requestedUrl.pathname.startsWith('/requests/');
    const csrf=digest('requests-form|'+token);
    const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'self'; script-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"};
    if(isLaunch||isTranscriber||['/traffic/','/traffic/weekly/','/traffic/monthly/','/finance/','/finance/documents/','/smz/'].includes(requestedUrl.pathname)) headers['Content-Security-Policy']+="; connect-src 'self'";
    const currentSession=sessionFor(read(),token);
    if(currentSession&&currentSession.expires<Date.now()+364*86400000) {
      change(state=>{const session=sessionFor(state,token);if(session)session.expires=Date.now()+365*86400000;});
      headers['Set-Cookie']=sessionCookie(token);
    }
    if(token&&req.headers.cookie?.includes('smz_session=')&&!req.headers.cookie.includes('panel_session=')&&userFor(read(),token)) {
      headers['Set-Cookie']=[sessionCookie(token),'smz_session=; Path=/smz; HttpOnly; SameSite=Strict; Max-Age=0'+(secure?'; Secure':'')];
    }
    const reply=(status,body='',type='text/html; charset=utf-8',more={})=>{
      if(trafficReport) {
        const period=trafficDraft?.period||url.searchParams.get('period')||'';
        console.info('Traffic report',JSON.stringify({requestId,report:trafficReport,status,stage:trafficStage,
          period:/^\d{4}-\d{2}(?:-\d{2})?$/.test(period)?period:null}));
        headers['X-Request-ID']=requestId;
      }
      res.writeHead(status,{...headers,'Content-Type':type,...more});
      res.end(body);
    };
    const requestsError=(message,status=400)=>{
      const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
      return reply(status,'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Заявки</title><h1>Не удалось выполнить действие</h1><p role="alert">'+escape(message)+'</p><p>Номер обращения для проверки: '+escape(requestId)+'</p><p><a href="/requests/new">Вернуться к форме</a> · <a href="/login/?returnTo=%2Frequests%2Fnew">Войти</a></p></html>','text/html; charset=utf-8',{'X-Request-ID':requestId});
    };
    const auditRequests=(result)=>{
      change(state=>{
        state.audit||=[];
        state.audit.push({at:stamp(),by:userFor(state,token)?.id,requestId,action:'Заявки · '+req.method+' '+requestedUrl.pathname+' · '+result});
      });
    };
    const redirect=(query='',more={})=>reply(303,'','text/plain',{Location:canonical(query.replace(/^\?/,''),userFor(read(),token)),...more});
    const page=(query=url.search,message='',responseCode=200)=>{
      const state=read();
      const actor=userFor(state,token);
      const preview=previewFor(state,token,actor);
      const pageQuery=new URLSearchParams(query);
      if(!actor&&req.method==='GET'&&requestedUrl.pathname!=='/login/') {
        pageQuery.set('returnTo',safeReturnTo(requestedUrl.pathname+requestedUrl.search));
      }
      const person=preview||actor;
      if(person&&pageQuery.has('case')&&!canFinance(person)) return reply(403,'Доступ к финансам закрыт','text/plain; charset=utf-8');
      if(person&&!allowedTab(person,pageQuery.get('tab')||'',pageQuery)) return reply(403,'Доступ к разделу закрыт','text/plain; charset=utf-8');
      reply(responseCode,panelLinks(render(state,person,pageQuery,message,Boolean(preview),
        !preview&&person?.id===trafficDraft?.owner?trafficDraft:undefined),person));
    };
    try {
      const expertPath='/smz/expert-payout/';
      const expertAccess=path.match(/^\/smz\/expert-payout\/access\/([\w-]{32})\/$/);
      const expertDocument=path.match(/^\/smz\/expert-payout\/document\/([\w-]+)\/(?:(draft|signed|final)\/)?$/);
      if(expertAccess||expertDocument) {
        const pageHeaders={'Referrer-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow',
          'Content-Security-Policy':headers['Content-Security-Policy']+"; connect-src 'self'"};
        const pageFor=(status,options)=>reply(status,renderExpertDocuments(expertPath,path,options),'text/html; charset=utf-8',pageHeaders);
        const redirect=(location,more={})=>reply(303,'','text/plain',{Location:location,...pageHeaders,...more});
        try {
          if(expertAccess) {
            const find=state=>state.users.find(user=>canApplyAsExpert(user)&&user.expertDocumentInvite?.token===expertAccess[1]&&
              user.expertDocumentInvite.expires>Date.now());
            if(!find(read())) return pageFor(404,{message:'Ссылка доступа закрыта. Запросите новую у организатора'});
            if(req.method==='GET') return pageFor(200,{access:true});
            need(req.method==='POST'&&req.headers.origin===origin,'Откройте ссылку и подтвердите доступ из этого окна');
            const token=code();
            change(state=>{
              const owner=find(state);
              need(owner,'Ссылка доступа уже использована');
              delete owner.expertDocumentInvite;
              const now=Date.now();
              state.expertDocumentSessions=(state.expertDocumentSessions||[]).filter(entry=>entry.expires>now&&entry.owner!==owner.id);
              state.expertDocumentSessions.push({owner:owner.id,key:digest(token),expires:now+90*86400000});
            });
            return redirect(expertPath,{'Set-Cookie':'expert_documents='+token+'; Path='+expertPath+'; HttpOnly; SameSite=Strict; Max-Age=7776000'+(secure?'; Secure':'')});
          }
          const [,requestId,download]=expertDocument;
          const find=(state,owner)=>(state.expertPayouts||[]).find(entry=>entry.id===requestId&&entry.submission.selfService&&
            (owner?entry.owner===owner.id:expertBrowserOwns(entry,req)));
          const state=read(), verified=verifiedExpert(state,req), entry=find(state,verified);
          const owner=entry&&state.users.find(user=>user.id===entry.owner&&canApplyAsExpert(user));
          if(!entry||!owner) return pageFor(404,{message:'Откройте свои заявки в браузере, в котором вы их отправили'});
          const sub=entry.submission;
          const allowedContracts=(current,actor,accountVerified)=>expertDocumentContracts(actor,current.submission.lines)
            .filter(contract=>accountVerified||expertContractKey(contract)===current.confirmedContract);
          const accountVerified=verified?.id===owner.id;
          const proved=accountVerified||Boolean(entry.confirmedContract);
          if(download) {
            if(req.method!=='GET') return reply(405,'','text/plain',{Allow:'GET',...pageHeaders});
            if(!proved||(!accountVerified&&sub.document?.contractKey&&entry.confirmedContract!==sub.document.contractKey)) return reply(404,'Документ недоступен','text/plain',pageHeaders);
            const id=({draft:sub.document?.file,signed:sub.expertSignature?.file,final:sub.finalSignature?.file})[download];
            const file=id&&state.files.find(item=>item.id===id);
            const stored=file&&db.prepare('SELECT bytes FROM files WHERE id=?').get(id);
            if(!stored) return reply(404,'Документ ещё не готов','text/plain',pageHeaders);
            return reply(200,Buffer.from(stored.bytes),'application/pdf',{...pageHeaders,'Content-Disposition':
              "attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()]/g,char=>'%'+char.charCodeAt(0).toString(16))});
          }
          const model=(current,expert)=>({entry:current,
            reasons:expertAttention(expert,current.submission,{verified:accountVerified||Boolean(current.confirmedContract)}),
            confirmationNeeded:!(accountVerified||current.confirmedContract),
            split:!current.submission.document&&splitGroups(expert,current.submission.lines).length>1,awaitingContract:!current.submission.document&&!expertDocumentContracts(expert,current.submission.lines).length,
            accountDigitsRequired:/^\d{20}$/.test(expert.requisites?.account||''),
            contracts:allowedContracts(current,expert,accountVerified).map(contract=>({
            key:expertContractKey(contract),number:contract.number,date:contract.contractDate,type:contract.type||'services',
          }))});
          if(req.method==='GET') {
            if(process.env.SMZ_EXPERT_AUTO==='0'&&!sub.document&&!sub.returned&&!entry.confirmedContract)
              return pageFor(200,{entry,receipt:true});
            return pageFor(200,model(entry,owner));
          }
          need(req.method==='POST'&&req.headers.origin===origin,'Откройте акт и отправьте форму из этого окна');
          const {data,upload}=await payload(req);
          if(text(data,'action')==='confirm-contract') withThrottle(req,'expert-contract-proof',owner.id);
          try {
            change(working=>{
              const verified=verifiedExpert(working,req), request=find(working,verified);
              const actor=request&&working.users.find(user=>user.id===request.owner&&canApplyAsExpert(user));
              need(request&&actor,'Доступ к акту изменился');
              const submission=request.submission;
              need(!submission.paid&&!submission.prepared,'Платёжка уже подготовлена');
              if(text(data,'action')==='withdraw'){
                need((verified?.id===actor.id||request.confirmedContract===submission.document?.contractKey)&&submission.expertSignature&&
                  submission.document?.version===text(data,'version'),'Проверьте текущий акт');
                (submission.signatureHistory||=[]).push(submission.expertSignature);
                (submission.documentHistory||=[]).push(submission.document);
                delete submission.approved;
                delete submission.expertSignature;
                delete submission.document;
                submission.returned={at:stamp(),by:actor.id,reason:'Вы отозвали акт для исправления'};
                return;
              }
              need(!submission.expertSignature,'Комплект уже передан на оплату');
              const action=text(data,'action');
              const accountVerified=verified?.id===actor.id;
              need(process.env.SMZ_EXPERT_AUTO!=='0'||submission.document||submission.returned||request.confirmedContract,'Заявка отправлена организатору. Повторно заполнять её не нужно.');
              if(action==='split'){
                const groups=splitGroups(actor,submission.lines);
                need(!submission.document&&!submission.documentHistory?.length&&groups.length>1&&text(data,'revision')===(submission.revisionAt||submission.at),
                  'Сверьте договоры и данные заявки');
                const original=submission.amount;
                let total=0;
                for(const [index,lines] of groups.entries()){
                  const part=index?{...request,id:id(),submission:{...submission,splitFrom:request.id}}:request;
                  delete part.confirmedContract;
                  Object.assign(part.submission,{editor:true,lines,period:lines.map(row=>row.appearance).sort().at(-1).slice(0,7),
                    amount:lines.reduce((n,row)=>n+row.amount,0),revisionAt:stamp()});
                  total+=part.submission.amount;
                  part.fingerprint=digest(JSON.stringify(lines.map(line=>JSON.stringify(line)).sort()));
                  need(!working.expertPayouts.some(e=>e.id!==part.id&&e.owner===part.owner&&e.fingerprint===part.fingerprint),'Найдена другая заявка с теми же мероприятиями');
                  if(index)working.expertPayouts.push(part);
                }
                need(total===original,'Сверьте суммы мероприятий');
                return;
              }
              if(action==='confirm-contract') {
                const number=text(data,'contractNumber',250), date=text(data,'contractDate',10);
                const bank=actor.requisites?.account||'';
                const matches=expertDocumentContracts(actor,submission.lines).filter(contract=>
                  expertNameKey(contract.number)===expertNameKey(number)&&contract.contractDate===date);
                need(matches.length===1&&(!submission.document?.contractKey||submission.document.contractKey===expertContractKey(matches[0]))&&(!/^\d{20}$/.test(bank)||bank.slice(-4)===text(data,'accountDigits',5)),
                  'Сверьте номер и дату договора и последние четыре цифры счёта, если это поле показано');
                request.confirmedContract=expertContractKey(matches[0]);
                return;
              }
              need(accountVerified||request.confirmedContract,'Подтвердите данные договора перед формированием документов');
              if(submission.document?.contractKey&&!accountVerified) need(request.confirmedContract===submission.document.contractKey,
                'Проверьте данные для доступа к акту');
              if(action==='report-error'){
                const reason=text(data,'reason',500);
                need(reason,'Опишите ошибку');
                submission.issue=reason;
                return;
              }
              if(action==='generate'||action==='save-draft') {
                const lines=parseExpertLines(expertRowsFromForm(data));
                const period=lines.map(row=>row.appearance).sort().at(-1).slice(0,7);
                const revision=submission.document?.version||submission.revisionAt||submission.at;
                const identical=JSON.stringify(lines)===JSON.stringify(submission.lines);
                need(text(data,'revision')===revision||(identical&&action==='generate'&&submission.document?.contractKey===text(data,'contract')),
                  'Заявка обновлена в другом окне. Откройте её заново');
                if(identical&&submission.document?.contractKey===text(data,'contract')&&action==='generate'&&submission.document?.requisites?.fullName===actor.requisites?.fullName)return;
                if(submission.document){
                  (submission.documentHistory||=[]).push(submission.document);
                  delete submission.document;
                }
                submission.editor=true;
                submission.revisionAt=stamp();
                submission.lines=lines;
                submission.amount=lines.reduce((sum,row)=>sum+row.amount,0);
                submission.period=period;
                const fingerprint=digest(JSON.stringify(lines.map(line=>JSON.stringify(line)).sort()));
                need(!working.expertPayouts.some(other=>other.id!==request.id&&other.owner===actor.id&&other.fingerprint===fingerprint),
                  'Такие позиции уже указаны в другой заявке');
                request.fingerprint=fingerprint;
                const selected=text(data,'contract');
                need(allowedContracts(request,actor,accountVerified).some(offer=>expertContractKey(offer)===selected),
                  'Проверьте договор и фактические даты позиций. При необходимости подайте отдельную заявку');
                if(action==='save-draft'){submission.draftContract=selected;return}
                delete submission.draftContract;
                need(!working.expertPayouts.some(e=>e.owner===actor.id&&e.id!==request.id&&!e.submission.demo&&
                  e.submission.lines?.some(l=>lines.some(x=>x.title===l.title&&x.appearance===l.appearance&&x.amount===l.amount&&x.duration===l.duration))),
                  'Проверьте повтор мероприятия в другой заявке');
                makeExpertDocument(working,request,actor,selected);
              } else {
                const doc=submission.document;
                need(action==='sign'&&doc?.kind==='expertAct'&&text(data,'version')===doc.version,'Сначала сформируйте и проверьте актуальный акт');
                need(text(data,'confirmed')==='on','Подтвердите проверку и подпись акта');
                need(allowedContracts(request,actor,accountVerified).some(c=>expertContractKey(c)===doc.contractKey)&&actor.requisites?.fullName===doc.requisites.fullName,
                  'Договор или ФИО изменились. Сверьте данные с организатором');
                need(!submission.issue,'Дождитесь исправления данных организатором');
                checkExpertUpload(upload,doc);
                const file=saveExpertPdf(upload,'expert-signed',paymentDocumentName(doc,' — подпись эксперта'));
                working.files.push(file);
                const at=stamp(),by=actor.id;
                submission.expertSignature={at,by,file:file.id,version:doc.version,review:true};
                submission.approved={at,by};
                delete submission.returned;
              }
            });
            if(text(data,'action')==='split')return redirect(expertPath);
            if(text(data,'action')==='save-draft')return reply(200,JSON.stringify({revision:read().expertPayouts.find(e=>e.id===entry.id).submission.revisionAt}),'application/json',pageHeaders);
            return redirect(path);
          } catch(error) {
            if(text(data,'action')==='save-draft')return reply(400,error instanceof Rejection?error.message:'Не удалось сохранить изменения','text/plain',pageHeaders);
            if(!(error instanceof Rejection)&&text(data,'action')==='generate')return pageFor(503,{...model(entry,owner),rows:expertRowsFromForm(data),message:'Заявка сохранена. Не удалось выпустить PDF. Повторите формирование.'});
            if(!(error instanceof Rejection)) throw error;
            const values=text(data,'action')==='generate'?{rows:expertRowsFromForm(data),contract:text(data,'contract')}:{};
            return pageFor(400,{...model(entry,owner),...values,message:error.message});
          }
        } catch(error) {
          if(!(error instanceof Rejection)) throw error;
          return pageFor(400,{message:error.message});
        }
      }
      if(path===expertPath||path===expertPath+'lookup/') {
        const lookup=path!==expertPath;
        const expertHeaders={'Referrer-Policy':'same-origin','X-Robots-Tag':'noindex, nofollow',
          'Content-Security-Policy':headers['Content-Security-Policy']+"; connect-src 'self'"};
        const expertPage=(status,options)=>reply(status,renderExpertPayout(expertPath,options),'text/html; charset=utf-8',expertHeaders);
        const expertJson=(status,options)=>reply(status,JSON.stringify(options),'application/json',expertHeaders);
        if(lookup&&req.method!=='POST') return reply(405,'','text/plain',{Allow:'POST',...expertHeaders});
        if(req.method==='GET') {
          const state=read(), expert=verifiedExpert(state,req);
          const entries=(state.expertPayouts||[]).filter(entry=>entry.submission.selfService&&
            (expert?entry.owner===expert.id:expertBrowserOwns(entry,req))).slice().reverse();
          return expertPage(200,{sent:url.searchParams.get('sent')==='1',entries:entries.map(entry=>({
            ...entry,reasons:expertAttention(expert||state.users.find(u=>u.id===entry.owner),entry.submission,
              {verified:Boolean(expert||entry.confirmedContract)})
          }))});
        }
        if(req.method!=='POST') return reply(405,'','text/plain',{Allow:'GET, POST',...expertHeaders});
        let rows=[];
        let names={};
        try {
          need(req.headers.origin===origin,'Откройте ссылку и отправьте форму из этого окна');
          need(req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'),'Неверный формат формы');
          const {data}=await payload(req);
          names=Object.fromEntries(['lastName','firstName','patronymic'].map(key=>[key,text(data,key,100)]));
          const {lastName,firstName,patronymic}=names;
          need(lastName&&firstName,'Введите фамилию и имя полностью');
          const match=user=>{
            const expert=expertIdentity(user);
            return canApplyAsExpert(user)&&expertNameKey(expert.lastName||'')===expertNameKey(lastName)&&
              expertNameKey(expert.firstName||'')===expertNameKey(firstName);
          };
          const select=(state)=>{
            const matches=state.users.filter(match);
            return matches.length>1&&patronymic?matches.filter(user=>expertNameKey(expertIdentity(user).patronymic||'')===expertNameKey(patronymic)):matches;
          };
          if(lookup) {
            withThrottle(req,'expert-lookup',expertNameKey(lastName+' '+firstName));
            const matches=select(read());
            if(matches.length>1) return expertJson(200,{patronymic:true});
            if(!matches.length) return expertJson(200,{message:'Проверьте имя и фамилию или свяжитесь с организатором'});
            const [expert]=matches;
            const key=change(state=>state.expertSelectionKey||=code());
            const expires=Date.now()+60*60000;
            const record=expertIdentity(expert);
            return expertJson(200,{label:[record.lastName,record.firstName,record.patronymic].filter(Boolean).join(' '),
              selection:expires+'.'+expertSelection(key,expert.id,expires)});
          }
          if(text(data,'action')==='restore'){
            withThrottle(req,'expert-restore',expertNameKey(lastName+' '+firstName));
            const token=code();
            change(state=>{
              const matches=select(state), owner=matches[0];
              const digits=text(data,'digits',12);
              need(matches.length===1&&/^\d{8}$/.test(digits)&&/^\d{20}$/.test(owner.requisites?.account||'')&&
                owner.requisites.account.endsWith(digits)&&expertDocumentContracts(owner,[]).some(c=>
                  c.contractDate===text(data,'contractDate',10)&&expertNameKey(c.number)===expertNameKey(text(data,'contractNumber',250))),
                'Проверьте ФИО, договор и последние восемь цифр счёта или обратитесь к организатору');
              state.expertDocumentSessions=(state.expertDocumentSessions||[]).filter(s=>s.expires>Date.now());
              state.expertDocumentSessions.push({owner:owner.id,key:digest(token),expires:Date.now()+3600000});
            });
            return reply(303,'','text/plain',{Location:expertPath,...expertHeaders,'Set-Cookie':'expert_documents='+token+'; Path='+expertPath+'; HttpOnly; SameSite=Strict; Max-Age=3600'+(secure?'; Secure':'')});
          }
          withThrottle(req,'expert-payout',expertNameKey(lastName+' '+firstName));
          rows=expertRowsFromForm(data);
          const lines=parseExpertLines(rows);
          let browserToken=expertBrowser(req)||code();
          const target=change(state=>{
            const matches=select(state);
            need(matches.length===1,'Проверьте имя и фамилию или свяжитесь с организатором');
            const [expert]=matches;
            const verified=verifiedExpert(state,req);
            need(!verified||verified.id===expert.id,'Выберите свой профиль эксперта');
            const [expiry,signature]=text(data,'selection',80).split('.');
            const expires=Number(expiry), now=Date.now();
            need(state.expertSelectionKey&&Number.isSafeInteger(expires)&&expires>now&&expires<=now+60*60000&&
              expertSelection(state.expertSelectionKey,expert.id,expires)===signature,'Выберите эксперта в списке ещё раз');
            if(!expert.expertProfile?.number) expert.expertReservedNumber||=nextExpertNumber(state);
            const requests=state.expertPayouts||=[];
            if(requests.some(entry=>entry.owner!==expert.id&&expertBrowserOwns(entry,req))) browserToken=code();
            const fingerprint=digest(JSON.stringify(lines.map(line=>JSON.stringify(line)).sort()));
            let entry=requests.find(entry=>entry.owner===expert.id&&entry.fingerprint===fingerprint);
            if(!entry) {
              entry={id:id(),owner:expert.id,name:expert.name,fingerprint,browserKey:digest(browserToken),browserExpires:Date.now()+90*86400000,
                submission:{at:stamp(),selfService:true,editor:true,
                period:lines.map(row=>row.appearance).sort().at(-1).slice(0,7),lines,amount:lines.reduce((sum,row)=>sum+row.amount,0)}};
              requests.push(entry);
            }
            return entry.submission.selfService&&(verified?.id===expert.id||entry.browserKey===digest(browserToken)&&entry.browserExpires>Date.now())?
              expertPath+'document/'+entry.id+'/':expertPath+'?sent=1';
          });
          return reply(303,'','text/plain',{Location:target,...expertHeaders,'Set-Cookie':'expert_case='+browserToken+
            '; Path='+expertPath+'; HttpOnly; SameSite=Strict; Max-Age=7776000'+(secure?'; Secure':'')});
        } catch(error) {
          if(!(error instanceof Rejection)) throw error;
          if(lookup) return expertJson(400,{message:error.message});
          return expertPage(400,{rows,names,message:error.message});
        }
      }
      if(isTranscriber) {
        const state=read(),actor=userFor(state,token);
        const allowed=()=>{
          const latest=read(),user=userFor(latest,token);
          return user?.id===actor?.id&&user?.password&&canTranscribe(user)&&!previewFor(latest,token,user);
        };
        return await serveTranscriber(req,requestedUrl,{state,actor,allowed,origin,reply});
      }
      if(req.method==='GET'&&requestedUrl.pathname==='/launches') return reply(308,'','text/plain',{Location:'/launches/'+requestedUrl.search});
      if(isLaunch) {
        const state=read(),actor=userFor(state,token);
        const query=requestedUrl.searchParams;
        const section=requestedUrl.pathname.split('/')[2];
        const catalog=section==='catalog',newLaunch=section==='new';
        const id=catalog||newLaunch?'':section;
        const preview=previewFor(state,token,actor);
        const user=preview||actor;
        const missing=()=>reply(404,'Не найдено','text/plain; charset=utf-8');
        if(!actor?.password) {
          if(req.method==='POST') return reply(401,'Войдите в календарь','text/plain; charset=utf-8');
          return reply(303,'','text/plain',{Location:'/login/?returnTo='+encodeURIComponent(safeReturnTo(requestedUrl.pathname+requestedUrl.search))});
        }
        if(!launchMember(user)) return missing();
        const dataStore=launchData(state);
        const launch=id?launchById(dataStore,id):null;
        if(id&&!canViewLaunch(user,launch)||newLaunch&&(!launchOwner(user)||preview)||catalog&&(!audienceManager(dataStore,user)||preview)) return missing();
        const launchPage=(status=200,attempt,working=state)=>{
          const currentActor=userFor(working,token),currentPreview=previewFor(working,token,currentActor);
          const currentUser=currentPreview||currentActor;
          const currentStore=launchData(working),currentLaunch=id?launchById(currentStore,id):null;
          if(!currentActor?.password||!launchMember(currentUser)||id&&!canViewLaunch(currentUser,currentLaunch)||
            newLaunch&&(!launchOwner(currentUser)||currentPreview)||catalog&&(!audienceManager(currentStore,currentUser)||currentPreview)) return missing();
          const html=catalog?catalogMarkup(working,currentUser,query,attempt?.message,attempt?.data):launchMarkup(working,currentUser,query,
            {launch:currentLaunch,newLaunch,preview:currentPreview,attempt:currentPreview?undefined:attempt});
          return reply(status,panelLinks(render(working,currentUser,new URLSearchParams(),'',Boolean(currentPreview),undefined,{
            html,path:'/launches/',script:'/smz/launches.js'
          }),currentUser));
        };
        if(req.method==='GET') return launchPage();
        if(req.method!=='POST'||!section) return reply(405);
        if(preview||req.headers.origin!==origin) return reply(403,'Действие недоступно','text/plain; charset=utf-8');
        let data;
        const checking=query.get('check')==='1'&&!catalog;
        const json=(status,result)=>reply(status,JSON.stringify(result),'application/json; charset=utf-8');
        try {
          ({data}=await payload(req));
          if(checking) {
            const verified=read(),currentUser=userFor(verified,token);
            if(!currentUser?.password||previewFor(verified,token,currentUser)) return json(403,{error:'Действие недоступно'});
            const {conflicts}=updateLaunch(verified,currentUser,id,data,{check:true});
            return json(200,{html:warningMarkup(conflicts),signature:conflicts.signature});
          }
          const result=change(working=>{
            const currentUser=userFor(working,token);
            if(!currentUser?.password||previewFor(working,token,currentUser)) throw new LaunchError('Действие недоступно',403);
            return catalog?{catalog:updateLaunchCatalog(working,currentUser,data)}:updateLaunch(working,currentUser,id,data);
          });
          const location=catalog?'/launches/catalog/?tab='+result.catalog:launchLocation(result.id,query,{edit:result.section==='access'?'1':''})+
            (['content','traffic'].includes(result.section)?'#'+result.section:'');
          return reply(303,'','text/plain',{Location:location});
        } catch(error) {
          if(!(error instanceof LaunchError||error instanceof Rejection)) throw error;
          const status=error.status||400;
          if(status===404) return missing();
          if(checking) return json(status,{error:error.message});
          return launchPage(status,{message:error.message,data,conflicts:error.conflicts,duplicate:error.duplicate},read());
        }
      }
      if(requestedUrl.pathname===baseTestRoot||requestedUrl.pathname.startsWith(baseTestRoot+'/')) {
        return await paymentTestRequest(req,requestedUrl,token,reply);
      }
      if(legacyRequest&&req.method==='GET') return reply(308,'','text/plain',{Location:requestedUrl.pathname+requestedUrl.search});
      if(['/login','/activate'].includes(requestedUrl.pathname)) return reply(303,'','text/plain',{Location:'/login/'});
      if(requestedUrl.pathname==='/requests'||requestedUrl.pathname.startsWith('/requests/')) {
        const requestPath=requestedUrl.pathname==='/requests/'?requestedUrl.pathname:requestedUrl.pathname.replace(/\/$/,'');
        if(req.method==='GET' && /^\/requests\/preview\/[a-f0-9-]{36}\/[a-f0-9]{64}$/.test(requestPath)) {
          try {
            const settings=requestsSettings();
            const upstream=new URL(requestPath,process.env.PANEL_REQUESTS_URL||settings.url||'http://tech-requests:8787');
            const image=await fetch(upstream,{redirect:'manual',signal:AbortSignal.timeout(60000)});
            if(!image.ok) {
              await image.body?.cancel();
              return reply([404,410].includes(image.status)?image.status:502,'','text/plain');
            }
            const type=image.headers.get('content-type');
            if(!['image/png','image/jpeg','image/webp','image/gif'].includes(type)) {
              await image.body?.cancel();
              return reply(502,'','text/plain');
            }
            res.writeHead(200,{...headers,'Content-Type':type,'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'cross-origin'});
            const {pipeline}=await import('node:stream/promises');
            await pipeline(image.body,res);
            return;
          } catch {
            if(res.headersSent) return res.destroy();
            return reply(502,'','text/plain');
          }
        }
        const state=read(),actor=userFor(state,token);
        if(!actor?.password) {
          if(req.method==='POST') {auditRequests('сеанс завершён');return requestsError('Войдите и повторите отправку. Текст сохранён в этом браузере, если форма была открыта после обновления.',401);}
          return reply(303,'','text/plain',{Location:'/login/?returnTo='+encodeURIComponent(safeReturnTo(requestedUrl.pathname+requestedUrl.search))});
        }
        need(actor.requestsRole&&!previewFor(state,token,actor),'Доступ к заявкам закрыт');
        if(!['GET','HEAD'].includes(req.method)) {
          const expectedOrigin=new URL(origin).origin;
          const sameOrigin=req.headers.origin===expectedOrigin;
          const verifiedForm=(!req.headers.origin||req.headers.origin==='null')&&
            req.headers['x-requests-csrf']===csrf&&req.headers['sec-fetch-site']!=='cross-site';
          need(sameOrigin||verifiedForm,'Проверка отправки не пройдена. Вернитесь к форме и повторите действие');
        }
        if(requestPath==='/requests/client.js'&&req.method==='GET') {
          return reply(200,readFileSync(new URL('./requests-client.js',import.meta.url)),'text/javascript; charset=utf-8');
        }
        if(requestPath==='/requests/logout'&&req.method==='POST') {
          change(state=>{state.sessions=state.sessions.filter(session=>session.key!==digest(token));});
          return reply(303,'','text/plain',{Location:'/login/','Set-Cookie':sessionCookie('',0)});
        }
        if(requestPath==='/requests/users') return reply(303,'','text/plain',{Location:'/settings/users/'});
        if(requestPath==='/requests/login') return reply(303,'','text/plain',{Location:'/'});
        const settings=requestsSettings();
        const key=process.env.PANEL_REQUESTS_SECRET||settings.secret;
        need(key&&key.length>=32,'Связь с сервисом заявок ещё не настроена');
        const name=actor.firstName?.trim()&&actor.lastName?.trim()
          ? [actor.firstName.trim(),actor.lastName.trim()].join(' ')
          : actor.name;
        const payload=Buffer.from(JSON.stringify({email:actor.email,name,role:actor.requestsRole,services:services(actor),exp:Date.now()+30000,method:req.method,path:requestPath+requestedUrl.search})).toString('base64url');
        const signature=createHmac('sha256',key).update(payload).digest('hex');
        const upstream=new URL(process.env.PANEL_REQUESTS_URL||settings.url||'http://tech-requests:8787');
        upstream.pathname=requestPath;upstream.search=requestedUrl.search;
        const requestHeaders={...req.headers,'x-panel-identity':payload,'x-panel-signature':signature};
        delete requestHeaders.cookie;delete requestHeaders.host;delete requestHeaders['content-length'];
        const response=await fetch(upstream,{method:req.method,headers:requestHeaders,
          ...(['GET','HEAD'].includes(req.method)?{}:{body:req,duplex:'half'}),redirect:'manual',signal:AbortSignal.timeout(15*60000)});
        if(req.method==='POST') change(state=>{
          state.audit||=[];
          state.audit.push({at:stamp(),by:actor.id,action:'Заявки · '+requestPath+' · HTTP '+response.status});
        });
        const responseHeaders=Object.fromEntries(response.headers);
        delete responseHeaders['set-cookie'];delete responseHeaders['content-encoding'];delete responseHeaders['content-length'];delete responseHeaders['transfer-encoding'];
        responseHeaders['referrer-policy']='same-origin';
        // The request form submits and follows its receipt URL using same-origin fetch.
        responseHeaders['content-security-policy']=headers['Content-Security-Policy']+"; connect-src 'self'; img-src 'self'";
        responseHeaders['x-request-id']=requestId;
        if((response.headers.get('content-type')||'').includes('text/html')) {
          const escape=value=>String(value).replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
          const html=await response.text();
          const script='<script defer src="/requests/client.js" data-email="'+escape(actor.email)+'" data-csrf="'+csrf+'"></script>';
          res.writeHead(response.status,responseHeaders);
          return res.end(html.replace('</html>',script+'</html>'));
        }
        res.writeHead(response.status,responseHeaders);
        for await(const chunk of response.body||[])if(res.write(chunk)===false)await once(res,'drain');
        return res.end();
      }
      if(req.method==='GET'&&requestedUrl.pathname==='/smz/') return redirect(requestedUrl.search);
      if(path===prefix && req.method==='GET') return redirect();
      if(!path.startsWith(prefix+'/')) return reply(404,'Не найдено','text/plain; charset=utf-8');
      if(req.method==='GET' && path===prefix+'/health') return reply(200,'ok','text/plain');
      if(req.method==='GET' && path===prefix+'/style.css') return reply(200,css,'text/css; charset=utf-8');
      if(req.method==='GET' && path===prefix+'/club-timer.js') return reply(200,readFileSync(new URL('./club-timer.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET' && path===prefix+'/payment-copy.js') return reply(200,readFileSync(new URL('./payment-copy.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET' && path===prefix+'/service-components.js') return reply(200,readFileSync(new URL('./service-components.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET' && path===prefix+'/launches.js') return reply(200,readFileSync(new URL('./launches.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET' && path===prefix+'/transcriber.js') return reply(200,readFileSync(new URL('./transcriber.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET' && path.startsWith(prefix+'/gc-file/')) {
        const state=read(), actor=userFor(state,token);
        const file=!previewFor(state,token,actor)&&gcDownload(actor,path.slice((prefix+'/gc-file/').length));
        if(!file) return reply(404,'Не найдено','text/plain; charset=utf-8');
        return reply(200,file.bytes,'text/csv; charset=utf-8',{'Content-Disposition':'attachment; filename="'+file.name+'"'});
      }
      if(req.method==='GET'&&['/smz/original','/smz/originals.zip','/smz/originals.xlsx'].includes(path)){
        const state=read(),actor=userFor(state,token);
        if(actor?.role!=='admin'||actor.testRun||!actor.password||!canFinance(actor)||previewFor(state,token,actor))return reply(403,'Доступ закрыт','text/plain; charset=utf-8');
        return serveOriginals(state,actor,path,url.searchParams,reply);
      }
      if(req.method==='GET'&&path===prefix+'/signed-documents.zip') {
        const state=read(), actor=userFor(state,token);
        if(actor?.role!=='admin'||!actor.password||!canFinance(actor)||previewFor(state,token,actor)) {
          return reply(403,'Архив доступен администратору','text/plain; charset=utf-8');
        }
        const filters=signedRegistryFilters(url.searchParams,defaultPayoutMonth(state));
        if(!filters) return reply(400,'Проверьте месяц и тип документа','text/plain; charset=utf-8');
        const files=signedRegistry(state,filters).flatMap(({user,files},index)=>
          files.map(({file})=>({file,folder:(index+1)+' — '+user.name})));
        if(!files.length) return reply(404,'По выбранным фильтрам подписанных документов нет','text/plain; charset=utf-8');
        const archive=signedDocumentsZip(files,db.prepare('SELECT bytes FROM files WHERE id=?'));
        return reply(200,archive,'application/zip',{'Content-Disposition':'attachment; filename="signed-documents-'+(filters.period||'all')+'.zip"'});
      }
      if(req.method==='GET' && path.startsWith(prefix+'/file/')) {
        const state=read(), actor=userFor(state,token);
        const user=previewFor(state,token,actor)||actor;
        const fileId=path.split('/').at(-1);
        const file=state.files.find(entry=>entry.id===fileId)||
          (user?.role==='admin'&&state.cases.flatMap(entry=>entry.paymentRevisions||[])
            .flatMap(revision=>revision.files||[]).find(entry=>entry.id===fileId));
        const calculation=file && state.cases.find(item=>item.id===file.item);
        if(user?.role==='staff'&&file?.type==='act'&&calculation?.reports.at(-1)?.ordered&&['review','documents'].includes(calculation.status)) return reply(404,'Не найдено','text/plain; charset=utf-8');
        if(!actor?.password || !canFinance(user) || !file || (user.role!=='admin' && !(user.accountant&&calculation) && !(user.role==='staff'&&user.id===file.owner&&(file.type!=='payment'||calculation?.paid)))) return reply(404,'Не найдено','text/plain; charset=utf-8');
        const stored=db.prepare('SELECT bytes FROM files WHERE id=?').get(file.id);
        return reply(200,Buffer.from(stored.bytes),file.type==='generated-act'||file.type.startsWith('contract-renewal-')?'application/pdf':'application/octet-stream',{'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replace(/['()]/g,char=>'%'+char.charCodeAt(0).toString(16))});
      }
      if(path!==prefix+'/') return reply(404,'Не найдено','text/plain; charset=utf-8');
      if(req.method==='GET') return page();
      if(req.method!=='POST') return reply(405);
      need(req.headers.origin===origin,'Обновите страницу и повторите действие');
      trafficStage='body';
      const {data,upload}=await payload(req);
      const action=text(data,'action');
      if(['vault-review','vault-upload','vault-batch'].includes(action)){
        const state=read(),actor=userFor(state,token);
        need(actor?.role==='admin'&&!actor.testRun&&actor.password&&canFinance(actor)&&!previewFor(state,token,actor),'Архив закрыт');
        if(action==='vault-batch'){
          try{return reply(200,JSON.stringify(vaultBatch(actor,data,upload)),'application/json')}
          catch{return reply(200,JSON.stringify({error:'Не удалось загрузить ZIP. Проверьте имена, форматы и размеры файлов.'}),'application/json')}
        }
        return reply(303,'','text/plain',{Location:saveVault(state,actor,data,upload)});
      }
      trafficReport=action==='ad-weekly-report'?'weekly':action==='ad-report'?'monthly':undefined;
      trafficStage='session';
      if(action==='login') {
        const state=read();
        need(!previewFor(state,token,userFor(state,token)),'Выйдите из режима просмотра');
        const result=handleAuth(req,data);
        return reply(303,'','text/plain',{Location:result.firstLogin?'/account/':result.returnTo,'Set-Cookie':sessionCookie(result.token)});
      }
      const result=change(state=>{
        const user=userFor(state,token);
        need(user,'Войдите в кабинет');
        need(user.password || ['change-password','logout'].includes(action),'Задайте новый пароль');
        if(isPanel&&!['logout','change-password','stop-preview'].includes(action)) need(allowedTab(user,url.searchParams.get('tab')||'',url.searchParams),'Доступ к разделу закрыт');
        if(action==='stop-preview') {
          need(user.role==='admin'&&user.canPreview,'Действие недоступно');
          const session=sessionFor(state,token);
          const person=session.preview;
          delete session.preview;
          state.audit||=[];
          state.audit.push({at:stamp(),by:user.id,action:'Завершён просмотр кабинета',target:person});
          return {location:person?'?tab=people&person='+person:''};
        }
        need(!previewFor(state,token,user),'В режиме просмотра изменения недоступны');
        if((user.role==='admin'||(user.role==='staff'&&user.advertiser))&&['ad-weekly-report','ad-report'].includes(action)) {
          trafficStage='report';
          trafficDraft={
            owner:user.id,reportOwner:user.role==='admin'?text(data,'user'):user.id,
            weekly:action==='ad-weekly-report',period:text(data,'period',10),
            description:String(data.get('description')||'').slice(0,7000),
            fields:Object.fromEntries([...data.entries()].filter(([k])=>k.includes('.')||['revision','convert','feeMode','sharedFee'].includes(k))
              .map(([k,v])=>[k,String(v).slice(0,1000)]))
          };
        }
        if(action==='start-preview') {
          need(user.role==='admin'&&user.canPreview,'Действие недоступно');
          const person=state.users.find(entry=>entry.id===text(data,'user')&&entry.role==='staff');
          need(person,'Выберите самозанятого');
          sessionFor(state,token).preview=person.id;
          state.audit||=[];
          state.audit.push({at:stamp(),by:user.id,action:'Начат просмотр кабинета',target:person.id});
          return {location:''};
        }
        if(action==='logout') {
          state.sessions=state.sessions.filter(entry=>entry.key!==digest(token));
          return {logout:true};
        }
        const returnTo=sessionFor(state,token)?.returnTo;
        const outcome=handle(state,user,data,action,upload);
        if(outcome.newPasswordToken) {
          outcome.returnTo=safeReturnTo(returnTo);
          delete sessionFor(state,outcome.newPasswordToken).returnTo;
        }
        state.audit||=[];
        state.audit.push({at:stamp(),by:user.id,action,
          ...(trafficReport&&user.role==='admin'?{target:text(data,'user')}: {})});
        const target=text(data,'case') || new URLSearchParams(outcome.location).get('case');
        const item=findCase(state,target);
        if(item && queueEnabled && !(['order-payment','restart-submitted-payment'].includes(action)&&item.paid&&item.paymentTransition?.reissue) &&
          ['accept','return','send','signed','prepared','paid','received','report','order-payment','restart-submitted-payment'].includes(action)) {
          item.sync={...item.sync,pending:true,next:0,generation:(item.sync?.generation||0)+1};
        }
        return outcome;
      });
      if(result.contractPreview) return reply(200,result.contractPreview,'application/pdf',{
        'Content-Disposition':'inline; filename="contract-preview.pdf"','Cache-Control':'private, no-store'
      });
      if(trafficReport) trafficStage='saved';
      if(result.newPasswordToken) return reply(303,'','text/plain',{Location:result.returnTo||'/','Set-Cookie':sessionCookie(result.newPasswordToken)});
      if(result.passwordChanged) return redirect('?changed=1',{'Set-Cookie':sessionCookie('',0)});
      if(result.logout) return redirect('',{'Set-Cookie':sessionCookie('',0)});
      if(result.message) return page(result.query,result.message);
      return redirect(result.location);
    } catch(error) {
      if(requestArea) {
        console.error('Requests failure',requestId,error.code||error.name);
        auditRequests(error instanceof Rejection?'проверка отклонена · '+error.message:'сервис недоступен');
        if(res.headersSent)return res.destroy();
        return requestsError(error instanceof Rejection?error.message:'Сервис заявок временно недоступен. Повторите отправку из формы с тем же номером.',error instanceof Rejection?400:502);
      }
      if(error instanceof Rejection&&(req.headers['x-plan-action']==='1'||(trafficReport&&req.headers['x-traffic-form']==='1')))return reply(400,error.message,'text/plain; charset=utf-8');
      if(error instanceof Rejection) return page(url.search,error.message,400);
      console.error('Request failed:',error.code || error.name);
      return reply(500,'Ошибка сервиса','text/plain; charset=utf-8');
    }
  };
  if(process.env.SMZ_HANDLER_ONLY!=='1') {
    const server=createServer(handleRequest);
    server.requestTimeout=15*60000;
    server.listen(port,host,()=>console.log('SMZ '+origin+prefix+'/'));
    if(process.env.SMZ_EXPERT_AUTO!=='0')setImmediate(()=>{
      try{
        const preview=prepareExistingActs();
        if(preview.eligible){
          const result=prepareExistingActs(false);
          change(state=>{state.expertActBatch={...result,at:stamp()}});
          console.log('Expert acts',result);
        }
      }catch{console.error('Expert act review needed')}
    });
    void tickTranscriber();
    setInterval(tickTranscriber,2000).unref();
  const tick=()=>{try{if(requestsSettings().maintenance)return;reminders();sync().catch(error=>console.error('YouGile:',error.name));}catch(error){console.error('Background:',error.name)}};
    tick();
    setInterval(tick,60000).unref();
    let exportWorker;
    let retryAfter = 0;
    function superviseExports() {
      if (exportWorker || Date.now() < retryAfter || !gcConfigured() || requestsSettings().maintenance) return;
      const worker = fork(new URL('./getcourse-worker.mjs', import.meta.url), [], {
        execArgv: ['--max-old-space-size=192']
      });
      exportWorker = worker;
      worker.on('error', error => console.error('GetCourse worker launch:', error.code));
      worker.once('close', (code, signal) => {
        exportWorker = undefined;
        retryAfter = Date.now() + 60000;
        console.error('GetCourse worker stopped:', code ?? signal);
      });
    }
    superviseExports();
    setInterval(superviseExports, 15000).unref();
  }
}


function originalFormat(b){
  if(b.subarray(0,5).toString()==='%PDF-'&&b.subarray(-4096).includes('%%EOF'))return 'pdf';
  if(b.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return 'png';
  if(b.subarray(0,3).toString('hex')==='ffd8ff')return 'jpg';
  if(b.subarray(4,8).toString()==='ftyp'&&['heic','heix','mif1'].includes(b.subarray(8,12).toString()))return 'heic';
  if(b.subarray(0,4).toString('hex')==='504b0304'&&b.includes('word/document.xml')&&!b.includes('vbaProject.bin'))return 'docx';
  return '';
}
function saveVault(state,user,data,upload){
  const archive=originalsDb(),get=k=>text(data,k,400),edit=get('action')==='vault-review';
  const uid=get('owner'),item=get('paymentId'),kind=get('kind'),decision=get('decision'),reason=get('reason');
  const owner=state.users.find(u=>u.id===uid&&u.role==='staff'&&!u.guest&&!u.testRun);
  const c=state.cases.find(c=>c.id===item&&c.owner===uid&&!c.testRun&&c.status!=='cancelled');
  need(owner&&(!item||c),'Проверьте исполнителя и выбранную выплату');
  need(Object.hasOwn(docKinds,kind)&&['review','executor','verified','excluded'].includes(decision)&&reason,'Проверьте тип файла и укажите основание');
  const cd=get('contract')||c?.document?.contract?.date||'',period=get('workMonth')||c?.period||'';
  need((!cd||clean(cd))&&(!period||/^\d{4}-(0[1-9]|1[0-2])$/.test(period)),'Проверьте дату и месяц');
  const verified=decision==='verified';
  if(verified){
    if(['contract','renewal'].includes(kind))need(cd,'Для договора или соглашения укажите дату договора');
    if(c){
      need(c.period===period,'Месяц работ не совпадает с выплатой');
      need(!c.document?.contract?.date||cd===c.document.contract.date,'Проверьте дату договора в выплате');
      if(['order','act','pair'].includes(kind)&&c.document?.number)need(String(c.document.number)===get('number'),'Проверьте номер комплекта');
    }
  }
  const changes={owner:uid,item,kind,contract:cd,period,number:get('number'),verified,signature:decision,excluded:decision==='excluded'};
  const key=edit?get('entry'):'manual-'+id();
  archive.exec('BEGIN IMMEDIATE');
  try{
    let before;
    if(edit){
      const f=archiveIndex(state).entries.find(f=>f.id===key);
      need(f&&!f.broken&&!f.draft&&!f.old&&String(f.revision)===get('revision'),'Файл недоступен или уже изменён. Обновите страницу');
      before=JSON.parse(archive.prepare('SELECT meta FROM entries WHERE id=?').get(key).meta);
      archive.prepare('UPDATE entries SET meta=?,revision=revision+1 WHERE id=?').run(JSON.stringify({...before,...changes}),key);
    }else{
      const format=upload&&originalFormat(upload.bytes);
      need(format&&new RegExp('\\.'+(format==='jpg'?'jpe?g':format)+'$','i').test(upload.name),'Проверьте содержимое и расширение файла');
      const checksum=originalHash(upload.bytes);
      need(!archiveEntries().some(f=>f.hash===checksum&&f.owner===uid&&f.item===item&&f.kind===kind&&!f.excluded),'Файл уже есть в архиве. Откройте существующую запись');
      storeOriginal({...changes,name:upload.name,format,at:stamp()},upload.bytes,'manual',key);
    }
    archiveEvent(user.id,edit?'review':'upload',{id:key,reason,before,changes});
    archive.exec('COMMIT');
  }catch(e){archive.exec('ROLLBACK');throw e}
  return '/finance/documents/?vault=people&who='+encodeURIComponent(uid)+'&file='+encodeURIComponent(key);
}
function vaultWorkbook(rows){
  const xml=s=>String(s??'').replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const data=[['Исполнитель','Месяц','Договор','№','Сумма акта, ₽','Дата оплаты','Оплата, ₽','Статус','Что проверить','Карточка'],
    ...rows.map(c=>[c.name,c.period,c.contract,c.number,c.total!=null?c.total/100:'',c.paid?.date,c.paid?.amount!=null?c.paid.amount/100:'',docStatus[c.result],c.issues.join('\n'),'https://tech.gomolodost.ru/finance/contractors/'+encodeURIComponent(c.owner)+'/'])];
  const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const ns='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relationships=(type,target)=>'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+type+'" Target="'+target+'"/></Relationships>';
  const hyperlinks=rows.map((r,i)=>'<hyperlink ref="J'+(i+2)+'" r:id="rId'+(i+1)+'"/>').join('');
  const content={
    'xl/worksheets/_rels/sheet1.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'+rows.map((r,i)=>'<Relationship Id="rId'+(i+1)+'" Type="'+rel+'/hyperlink" TargetMode="External" Target="'+xml(data[i+1][9])+'"/>').join('')+'</Relationships>',
    '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    '_rels/.rels':relationships('officeDocument','xl/workbook.xml'),
    'xl/workbook.xml':'<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets><sheet name="Сверка" sheetId="1" r:id="rId1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':relationships('worksheet','worksheets/sheet1.xml'),
    'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+ns+'" xmlns:r="'+rel+'"><cols><col min="1" max="1" width="38" customWidth="1"/><col min="2" max="8" width="19" customWidth="1"/><col min="9" max="10" width="85" customWidth="1"/></cols><sheetData>'+data.map((r,i)=>'<row r="'+(i+1)+'">'+r.map(v=>typeof v==='number'?'<c><v>'+v+'</v></c>':'<c t="inlineStr"><is><t>'+xml(v)+'</t></is></c>').join('')+'</row>').join('')+'</sheetData><autoFilter ref="A1:J'+data.length+'"/>'+(hyperlinks?'<hyperlinks>'+hyperlinks+'</hyperlinks>':'')+'</worksheet>'
  };
  return signedDocumentsZip(Object.keys(content).map(name=>({file:{id:name},internal:name})),{get:name=>({bytes:Buffer.from(content[name])})});
}
function serveOriginals(state,user,path,q,reply){
  const index=archiveIndex(state);
  const {rows,files}=selectOriginals(index,q);
  const load=f=>{
    const row=originalsDb().prepare('SELECT bytes FROM originals WHERE hash=?').get(f.hash);
    need(row?.bytes.length&&originalHash(row.bytes)===f.hash,'Ошибка сверки оригинала');
    return Buffer.from(row.bytes);
  };
  if(path.endsWith('.xlsx')){
    archiveEvent(user.id,'report',{count:rows.length});
    return reply(200,vaultWorkbook(rows),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',{'Content-Disposition':'attachment; filename="audit.xlsx"'});
  }
  if(path.endsWith('.zip')){
    const parts=[[]];let n=0;
    const seen=new Set();
    for(const f of files.filter(f=>!f.broken)){
      const key=(f.owner||f.folder)+'/'+f.hash;
      if(seen.has(key))continue;
      seen.add(key);
      if(n+f.size>40*1024*1024){parts.push([]);n=0}
      parts.at(-1).push(f);n+=f.size;
    }
    const part=Number(q.get('part')||0);
    if(parts.length>1&&!q.has('part')){
      const links=parts.map((p,i)=>{q.set('part',i);return '<p><a href="?'+q.toString().replaceAll('&','&amp;')+'">Часть '+(i+1)+' · '+p.length+' файлов</a></p>'});
      return reply(200,'<!doctype html><meta charset="utf-8"><h1>Скачать архив по частям</h1>'+links.join(''));
    }
    need(parts[part]?.length,'Нет доступных файлов');
    const chosen=parts[part],lookup=new Map(chosen.map(f=>[f.id,f]));
    const items=chosen.map(f=>({file:{id:f.id,name:[f.period,docKinds[f.kind],f.name].filter(Boolean).join(' — ')},folder:index.people.find(u=>u.id===f.owner)?.name||f.folder||'Проверить'}));
    items.push({file:{id:'index'},internal:'audit.xlsx'});
    const bytes=signedDocumentsZip(items,{get:key=>({bytes:key==='index'?vaultWorkbook(rows):load(lookup.get(key))})});
    archiveEvent(user.id,'zip',{ids:[...lookup.keys()]});
    return reply(200,bytes,'application/zip',{'Content-Disposition':'attachment; filename="originals-'+(part+1)+'.zip"'});
  }
  const f=index.entries.find(f=>f.id===q.get('id'));
  if(!f||f.broken)return reply(404,'Файл недоступен','text/plain; charset=utf-8');
  const b=load(f),mime=({pdf:'application/pdf',png:'image/png',jpg:'image/jpeg'})[originalFormat(b)];
  const inline=!!mime&&q.get('open')==='1';
  archiveEvent(user.id,inline?'open':'download',{id:f.id});
  return reply(200,b,inline?mime:'application/octet-stream',{'Content-Disposition':(inline?'inline':'attachment')+"; filename*=UTF-8''"+encodeURIComponent(f.name.replace(/[\x00-\x1f\\/]/g,'_')).replace(/['()]/g,ch=>'%'+ch.charCodeAt(0).toString(16))});
}

function unpackOriginals(bytes){
  const files=[];
  const e=bytes.lastIndexOf(Buffer.from([80,75,5,6]));
  const invalid='Нужен обычный ZIP без шифрования, до 80 файлов и 24 МБ после распаковки';
  need(e>=0&&e+22<=bytes.length&&bytes.readUInt16LE(e+10)<=100,invalid);
  let p=bytes.readUInt32LE(e+16),total=0;
  for(let i=0;i<bytes.readUInt16LE(e+10);i++){
    need(p+46<=e&&bytes.readUInt32LE(p)===0x02014b50,invalid);
    const flags=bytes.readUInt16LE(p+8),method=bytes.readUInt16LE(p+10),sum=bytes.readUInt32LE(p+16);
    const packed=bytes.readUInt32LE(p+20),size=bytes.readUInt32LE(p+24),len=bytes.readUInt16LE(p+28),offset=bytes.readUInt32LE(p+42);
    const path=bytes.subarray(p+46,p+46+len).toString('utf8');
    need(!(flags&1)&&[0,8].includes(method)&&!(bytes.readUInt16LE(p+38)>>12===10)&&path.length<=380&&
      !/[\u0000-\u001f\uFFFD\\:]/.test(path)&&!path.startsWith('/')&&!path.split('/').includes('..')&&offset+30<=e,invalid);
    p+=46+len+bytes.readUInt16LE(p+30)+bytes.readUInt16LE(p+32);
    if(path.endsWith('/'))continue;
    total+=size;
    need(size>0&&size<=8*1024*1024&&total<=24*1024*1024&&files.length<80&&bytes.readUInt32LE(offset)===0x04034b50,invalid);
    const start=offset+30+bytes.readUInt16LE(offset+26)+bytes.readUInt16LE(offset+28);
    need(start+packed<=e,invalid);
    const raw=bytes.subarray(start,start+packed);
    const b=method===0?raw:inflateRawSync(raw,{maxOutputLength:size});
    need(b.length===size&&crc32(b)===sum,invalid);
    const format=originalFormat(b);
    need(format&&new RegExp('\\.'+(format==='jpg'?'jpe?g':format)+'$','i').test(path),'Не поддерживается файл '+path);
    files.push({path,format,bytes:b,name:path.split('/').at(-1)});
  }
  need(files.length,'В архиве нет документов');
  return files;
}
function vaultBatch(actor,data,upload){
  const archive=originalsDb();
  need(upload?.bytes&&/\.zip$/i.test(upload.name),'Выберите ZIP до 8 МБ');
  const files=unpackOriginals(upload.bytes),hash=originalHash(upload.bytes);
  const known=new Set(archiveEntries().map(f=>f.hash));
  if(!text(data,'confirmHash'))return {preview:files.map(f=>({name:f.path,size:f.bytes.length,copy:known.has(originalHash(f.bytes))})),hash};
  need(text(data,'confirmHash')===hash,'Состав ZIP изменился. Проверьте его заново.');
  archive.exec('BEGIN IMMEDIATE');
  try{
    let added=0;
    for(const f of files){
      const key='zip-'+originalHash(Buffer.from(hash+'|'+f.path+'|'+originalHash(f.bytes)));
      if(archive.prepare('SELECT id FROM entries WHERE id=?').get(key))continue;
      storeOriginal({name:f.name,path:f.path,format:f.format,folder:upload.name,kind:'other',at:stamp(),verified:false,group:hash},f.bytes,'manual',key);
      added++;
    }
    archiveEvent(actor.id,'batch',{hash,added});
    archive.exec('COMMIT');
    return {added};
  }catch(e){archive.exec('ROLLBACK');throw e}
}
