
import {createServer} from 'node:http';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {crc32} from 'node:zlib';
import {db,read,change,stamp,code,digest,hash,verify,month,stages,makeCase,advance,event,alert,reminders,awaitingSignature,withTestDatabase,resetTestState} from './store.mjs';
import {workFingerprint,payBreakdown,paymentTransitionCandidate,highestContractDocumentNumber,canRecalculatePayment,canRestartPayment,canReissuePaidPaymentDocuments} from './store.mjs';
import {adCommission,validReportWeek,trafficCommissionPlan} from './store.mjs';
import {paymentPlanAmount,signedRegistryFilters,signedRegistry,canManageTaxPlan,refundableExpenses} from './payment-plan.mjs';
import {render,renderTestRun} from './view.mjs';
import {sync,queueEnabled} from './yougile.mjs';
import {gcDownload,requestGcExport,gcConfigured} from './getcourse.mjs';
import {allowedTab,canFinance,canTraffic,canAnalytics,canTranscribe,canonical,launchPath,panelLinks,panelPath,panelQuery,safeReturnTo,services} from './panel.mjs';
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
import {activePaymentContract,contractTypes,newContractWindow,maximumWorkDays} from './payment-documents.mjs';

// Calendar release modules bundled for the existing-file deployment interface.
const calendarDomain=(()=>{
const launchStatuses={draft:'Черновик',published:'Опубликован',completed:'Завершён',cancelled:'Отменён',archived:'В архиве'};
const stageTypes={announcement:'Анонс',warmup:'Прогрев',traffic:'Окно трафика',salesOpen:'Открытие продаж',salesClose:'Закрытие продаж',webinar:'Вебинар',other:'Свой этап'};
const defaultStages=['announcement','warmup','traffic','salesOpen','webinar','salesClose'];
const clubColor='#7c3aed';
const clubNames=new Set(['женщинадзен','женщинанадзен','женщинавдзен']);
const transitions={published:['completed','cancelled','archived'],completed:['archived'],cancelled:['archived'],draft:['archived'],archived:[]};
const audienceEditors=new Set(['account-008@example.test','account-006@example.test']);
const types=['products','channels','segments'];
const dayMs=86400000;
const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'});
const names=new Intl.Collator('ru',{sensitivity:'base'});

const launchToday=()=>localDate.format();
const launchDate=value=>/^20\d\d-\d\d-\d\d$/.test(value)&&new Date(value+'T00:00:00Z').toJSON()?.slice(0,10)===value;
const launchMonth=value=>launchDate(value+'-01');
const nextDate=(date,delta)=>new Date(Date.parse(date+'T00:00:00Z')+dayMs*delta).toISOString().slice(0,10);
function nextMonth(period,delta) {
  const date=new Date(period+'-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+delta);
  return date.toISOString().slice(0,7);
}

const initial=()=>({launches:[],products:[],channels:[],segments:[],relations:[],history:[]});
const launchData=state=>state.launchCalendar??initial();
function clubProduct(store) {
  if(store.clubProductId) return store.products.find(item=>item.id===store.clubProductId);
  const candidates=store.products.filter(item=>!item.archived&&clubNames.has(item.name.normalize('NFKC').toLowerCase()
    .replace(/[^а-яё]/g,'').replace(/^клуб/,'')));
  return candidates.length===1?candidates[0]:undefined;
}
function initializeClubColor(store) {
  const product=clubProduct(store);
  if(!product) return;
  store.clubProductId=product.id;
  product.color??=clubColor;
}
function writable(state) {
  const store=state.launchCalendar??=initial();
  initializeClubColor(store);
  return store;
}
const launchMember=user=>Boolean(user?.active&&['admin','staff','curator'].includes(user.role)&&!user.testRun);
const launchOwner=user=>launchMember(user)&&user.role==='admin';
const audienceManager=(store,user)=>launchOwner(user)||launchMember(user)&&
  (store.audienceManagers?.includes(user.id)??audienceEditors.has(user.email?.toLowerCase()));
const trafficMember=user=>launchMember(user)&&user.role==='staff'&&(user.trafficAccess??user.advertiser)===true;
const launchById=(store,id)=>store.launches.find(launch=>launch.id===id);
const catalogById=(store,kind,id)=>store[kind].find(entry=>entry.id===id);
const launchFormToken=()=>code();
const activeLaunch=launch=>Boolean(launch?.publishedAt&&!launch.deletedAt&&!['archived','cancelled'].includes(launch.status));
const launchPriorities=launch=>launch.priorities??[...new Set(launch.touches.map(row=>row.segment))];
const validColor=value=>/^#[0-9a-f]{6}$/i.test(value);
function productCalendarColor(store,product) {
  if(!product) return '';
  if(validColor(product.color)) return product.color.toLowerCase();
  return product.color===undefined&&clubProduct(store)?.id===product.id?clubColor:'';
}
const launchCalendarColor=(store,launch)=>launch.cardColor||productCalendarColor(store,catalogById(store,'products',launch.product));

function launchEventTypes(store) {
  const entries=store.eventTypes??[];
  const builtIn=Object.entries(stageTypes).filter(([id])=>id!=='other').map(([id,name])=>[id,entries.find(entry=>entry.id===id)?.name??name]);
  return [...builtIn,...entries.filter(entry=>!Object.hasOwn(stageTypes,entry.id)).map(({id,name})=>[id,name])];
}

const compareStageDates=(a,b)=>((a.start||'9999')+(a.time||'00:00')).localeCompare((b.start||'9999')+(b.time||'00:00'));
function identifiedStages(launch) {
  return launch.stages.map((stage,index)=>({...stage,id:stage.id||(launch.id?'legacy-'+digest(launch.id+'|stage|'+index).slice(0,24):''),
    customType:stage.type==='other'?stage.customType||stageTypes.other:''}));
}
function orderedLaunchStages(launch) {
  const stages=identifiedStages(launch);
  return stages.every(stage=>Number.isSafeInteger(stage.position))?stages.sort((a,b)=>a.position-b.position):stages.sort(compareStageDates);
}
function launchPeriod(launch) {
  const dated=launch.stages.filter(stage=>stage.start);
  if(!dated.length) return null;
  return {start:dated.map(stage=>stage.start).sort()[0],end:dated.map(stage=>stage.end||stage.start).sort().at(-1)};
}

function canViewLaunch(user,launch) {
  if(!launch||launch.deletedAt||!launchMember(user)) return false;
  if(launchOwner(user)) return true;
  if(launch.hidden.includes(user.id)) return false;
  return launch.editors.includes(user.id)||launch.trafficManagers.includes(user.id)||launch.contentManagers.includes(user.id)||Boolean(launch.publishedAt);
}
const canEditLaunch=(user,launch)=>canViewLaunch(user,launch)&&(launchOwner(user)||launch.editors.includes(user.id));
const canEditLaunchPlan=(user,launch,plan)=>canViewLaunch(user,launch)&&launch[plan+'Managers'].includes(user.id);
const canViewLaunchPlan=(user,launch,plan)=>canViewLaunch(user,launch)&&(
  canEditLaunchPlan(user,launch,plan)||launch[plan+'People'].includes(user.id)&&(plan!=='traffic'||trafficMember(user)));
const nextLaunchStatuses=launch=>transitions[launch.status];

function freshLaunch() {
  return {version:0,status:'draft',hidden:[],editors:[],trafficPeople:[],contentPeople:[],trafficManagers:[],contentManagers:[],
    traffic:{currency:'RUB',allocations:[],metrics:[]},content:{},channels:[],stages:[],touches:[],exclusions:[]};
}
const newLaunchDraft=()=>({...freshLaunch(),stages:defaultStages.map(type=>({type}))});

class LaunchError extends Error {
  constructor(message,status=400) {super(message);this.status=status;}
}
function requireLaunch(condition,message,status) {
  if(!condition) throw new LaunchError(message,status);
}
const notFound=()=>new LaunchError('Запуск не найден',404);
const field=(data,key)=>String(data.get(key)??'').trim();
const clean=(value,max=120)=>String(value??'').trim().slice(0,max);
const unique=items=>[...new Set(items)];
const checked=(data,key)=>data.getAll(key).map(value=>clean(value));
const same=(a,b)=>names.compare(a,b)===0;

function readRows(data,prefix,fields) {
  const indexes=new Set();
  const pattern=new RegExp('^'+prefix+'\\.(\\d{1,4})\\.');
  for(const name of data.keys()) {
    const match=name.match(pattern);
    if(match) indexes.add(match[1]);
  }
  requireLaunch(indexes.size<=160,'В одной форме можно заполнить до 160 строк.');
  return [...indexes].sort((a,b)=>Number(a)-Number(b)).map(index=>Object.fromEntries(
    fields.map(key=>[key,clean(data.get(`${prefix}.${index}.${key}`),key==='url'?600:key==='note'?1000:120)])));
}

const scheduleFields=['id','position','include','type','customType','label','start','end','time','endTime','channel','url','note'];
const touchFields=['segment','start','end','channel','fact','source'];
const exclusionFields=['segment','channel','note'];
const inlineFields=['kind','key','id','name','url','color'];
const readInlineLaunchCatalog=data=>readRows(data,'inline',inlineFields);
function readLaunchDraft(data) {
  const stages=readRows(data,'stage',scheduleFields);
  const positions=stages.map(stage=>stage.position);
  if(positions.every(position=>/^(?:0|[1-9]\d{0,2})$/.test(position))&&unique(positions).length===stages.length) {
    stages.sort((a,b)=>Number(a.position)-Number(b.position));
  }
  return {product:clean(data.get('product')),name:clean(data.get('name')),cardColor:field(data,'cardColor').toLowerCase(),responsible:clean(data.get('responsible')),
    note:clean(data.get('note'),2000),channels:checked(data,'channel'),stages,
    touches:readRows(data,'touch',touchFields),exclusions:readRows(data,'exclusion',exclusionFields),
    contentRequired:data.get('contentRequired')==='1',warningKey:clean(data.get('warningKey')),warningComment:clean(data.get('warningComment'),500)};
}

function webUrl(value) {
  if(!value) return '';
  try {
    const url=new URL(value);
    if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password) return url.href;
  } catch {}
  throw new LaunchError('Ссылка должна начинаться с https:// или http://.');
}

function dataDate(value,label) {
  requireLaunch(!value||launchDate(value),`${label}. Укажите корректную дату.`);
  return value;
}
function windowFor(start,end,label) {
  dataDate(start,label);dataDate(end,label);
  requireLaunch(!end||Boolean(start)&&end>=start,`${label}. Конец периода должен быть не раньше начала.`);
}

function known(state,id,previous,check=launchMember) {
  requireLaunch(!id||state.users.some(user=>user.id===id&&(check(user)||previous?.includes(id))),'Выберите действующую учётную запись.');
  return id;
}
function catalogSelection(store,kind,id,previous=[]) {
  requireLaunch(!id||store[kind].some(item=>item.id===id&&(!item.archived||previous.includes(id))),
    'Выберите действующую запись справочника.');
  return id;
}

function lookupRows(rows,key) {return rows.map(row=>row[key]);}
function nonempty(row,keys) {return keys.some(key=>Boolean(row[key]));}

function launchGeneral(state,store,old,input,data,user) {
  const channels=unique(input.channels.filter(Boolean));
  const extraChannel=clean(data.get('newChannel'));
  const extraUrl=clean(data.get('newChannelUrl'),600);
  const newChannel=extraChannel||extraUrl?entryFor(store,'channels',{name:extraChannel,url:extraUrl}):null;
  const checkChannel=(id,previous=[])=>catalogSelection(store,'channels',id,previous);
  const product=catalogSelection(store,'products',input.product,[old.product]);
  const cardColor=data.has('cardColor')?input.cardColor:old.cardColor||'';
  requireLaunch(!cardColor||validColor(cardColor),'Выберите цвет карточки в формате #RRGGBB.');
  channels.forEach(id=>checkChannel(id,old.channels));
  if(newChannel&&!channels.includes(newChannel.id)) channels.push(newChannel.id);
  known(state,input.responsible,[old.responsible]);
  const previousStages=identifiedStages(old);
  const previousById=new Map(previousStages.map(stage=>[stage.id,stage]));
  const legacyForm=input.stages.every(row=>!row.position&&!row.id);
  if(!legacyForm) {
    const positions=input.stages.map(row=>row.position);
    requireLaunch(positions.every(position=>/^(?:0|[1-9]\d{0,2})$/.test(position))&&unique(positions).length===positions.length,
      'Проверьте порядок этапов и повторите сохранение.');
  }
  const usedIds=new Set();
  const stages=[];
  const simplified=field(data,'scheduleVersion')==='2';
  const eventTypes=new Set(launchEventTypes(store).map(([id])=>id));
  for(const [index,row] of input.stages.entries()) {
    const previous=row.id?previousById.get(row.id):legacyForm?previousStages[index]:null;
    requireLaunch(!row.id||previous&&!usedIds.has(row.id),'Этап изменился. Откройте свежую версию карточки.');
    if(row.id) usedIds.add(row.id);
    if(!row.id&&row.include!=='1'&&!nonempty(row,['customType','label','start','end','time','endTime','channel','url','note'])) continue;
    const label='Этап '+(index+1);
    requireLaunch(eventTypes.has(row.type)||row.type==='other'&&(!simplified||previous?.type==='other'),`${label}. Укажите тип.`);
    const customType=row.type==='other'?(simplified?previous.customType:row.customType)||
      (legacyForm&&row.label?previous?.customType||stageTypes.other:''):'';
    requireLaunch(row.type!=='other'||customType,`${label}. Введите свой тип.`);
    if(simplified) {
      dataDate(row.start,label);
      row.end=previous?.start&&previous.end&&row.start?
        nextDate(row.start,(Date.parse(previous.end)-Date.parse(previous.start))/dayMs):'';
      row.endTime=row.end?previous.endTime||'':'';
      row.channel=previous?.channel||'';
      row.url=previous?.url||'';
    }
    windowFor(row.start,row.end,label);
    for(const time of [row.time,row.endTime]) requireLaunch(!time||/^([01]\d|2[0-3]):[0-5]\d$/.test(time),`${label}. Проверьте время.`);
    requireLaunch(row.start||!row.time&&!row.endTime,`${label}. Укажите дату для времени.`);
    requireLaunch(!row.endTime||row.end,`${label}. Для времени окончания укажите дату окончания.`);
    requireLaunch(simplified||!(row.start===(row.end||row.start)&&row.time&&row.endTime&&row.endTime<row.time),`${label}. Проверьте порядок времени.`);
    checkChannel(row.channel,lookupRows(old.stages,'channel'));
    const {include,...stage}=row;
    stages.push({...stage,id:previous?.id||code(),position:stages.length,customType,url:webUrl(row.url)});
  }
  const opening=stages.filter(row=>row.type==='salesOpen'&&row.start).map(row=>row.start+'T'+(row.time||'00:00')).sort()[0];
  const closing=stages.filter(row=>row.type==='salesClose'&&row.start).map(row=>row.start+'T'+(row.time||'23:59')).sort()[0];
  requireLaunch(!opening||!closing||opening<=closing,'Закрытие продаж должно быть не раньше открытия.');

  const canConfirm=audienceManager(store,user);
  const touches=input.touches.filter(row=>nonempty(row,['segment','start','end','channel','source'])).map((row,index)=>{
    const label='Касание '+(index+1);
    requireLaunch(row.segment,`${label}. Выберите сегмент.`);
    catalogSelection(store,'segments',row.segment,lookupRows(old.touches,'segment'));
    checkChannel(row.channel,lookupRows(old.touches,'channel'));
    windowFor(row.start,row.end,label);
    const previousFact=old.touches.some(touch=>touch.fact&&
      ['segment','start','end','channel','source'].every(key=>touch[key]===row[key]));
    const fact=row.fact==='1'&&(canConfirm||previousFact);
    requireLaunch(!fact||row.start&&row.source&&(row.end||row.start)<=launchToday(),
      `${label}. Для факта укажите прошедшее окно и источник подтверждения.`);
    return {...row,fact};
  });
  if(!canConfirm) {
    for(const fact of old.touches.filter(touch=>touch.fact)) {
      if(!touches.some(touch=>touch.fact&&['segment','start','end','channel','source'].every(key=>touch[key]===fact[key]))) touches.push(fact);
    }
  }
  const exclusions=input.exclusions.filter(row=>nonempty(row,['segment','channel','note'])).map(row=>{
    requireLaunch(row.segment,'Для исключения выберите сегмент.');
    catalogSelection(store,'segments',row.segment,lookupRows(old.exclusions,'segment'));
    checkChannel(row.channel,lookupRows(old.exclusions,'channel'));
    return row;
  });
  return {...old,product,cardColor,name:input.name,responsible:input.responsible,note:input.note,channels,stages,touches,exclusions,
    contentRequired:input.contentRequired};
}

function applyInlineCatalog(state,store,user,data) {
  const pending=readInlineLaunchCatalog(data);
  if(!pending.length) return data;
  const selected=new Map();
  for(const entry of pending) {
    const {key,kind,id}=entry;
    requireLaunch(types.includes(kind)&&(/^temp-[a-zA-Z0-9_-]{1,60}$/.test(key)||key===id&&Boolean(id))&&!selected.has(key),
      'Проверьте изменения в справочниках.');
    const existing=id?catalogById(store,kind,id):null;
    if(id) requireLaunch(existing&&audienceManager(store,user),'Изменение общей записи недоступно.',403);
    const duplicate=store[kind].find(item=>!id&&!item.archived&&same(item.name,entry.name)&&
      (kind!=='channels'||item.url===webUrl(entry.url)));
    const item=duplicate||entryFor(store,kind,{...existing,...entry},existing);
    selected.set(key,item.id);
    if(!duplicate) log(state,user,'Изменён справочник из запуска',item.id);
  }
  const resolved=new URLSearchParams();
  for(const [name,value] of data) {
    const reference=['product','channel','priority','excluded'].includes(name)||/^(stage|allocation)\.\d+\.channel$/.test(name);
    resolved.append(name,reference&&selected.has(value)?selected.get(value):value);
  }
  return resolved;
}

function setLaunchAudience(store,launch,old,data) {
  const priorities=unique(checked(data,'priority').filter(Boolean));
  const exclusions=unique(checked(data,'excluded').filter(Boolean));
  const knownOld=unique([...launchPriorities(old),...lookupRows(old.exclusions,'segment')]);
  for(const id of [...priorities,...exclusions]) catalogSelection(store,'segments',id,knownOld);
  requireLaunch(!exclusions.some(item=>priorities.includes(item)),'Один сегмент выбран и в приоритетах, и в исключениях. Снимите один из вариантов.');
  const period=launchPeriod(launch);
  const facts=old.touches.filter(touch=>touch.fact);
  const implied=period?priorities.map(segment=>({segment,...period,channel:'',source:'',fact:false})):[];
  const notes=new Map(old.exclusions.map(row=>[row.segment,row.note]));
  launch.priorities=priorities;
  launch.touches=[...facts,...implied];
  launch.exclusions=exclusions.map(segment=>({segment,channel:'',note:notes.get(segment)||''}));
  delete launch.contentRequired;
}

function possibleLaunchDuplicates(store,user,launch) {
  const period=launchPeriod(launch);
  if(!period||!launch.name||!launch.product) return [];
  return store.launches.filter(other=>other.id!==launch.id&&activeLaunch(other)&&canViewLaunch(user,other)&&
    other.product===launch.product&&same(other.name,launch.name)).filter(other=>{
      const dates=launchPeriod(other);
      return dates?.start===period.start&&dates.end===period.end;
    });
}

const bounds=touch=>[touch.start,touch.end||touch.start];
const gapDays=(after,before)=>(Date.parse(after)-Date.parse(before))/dayMs-1;

function knownContacts(store,except='') {
  return [...store.launches.filter(launch=>launch.id!==except).flatMap(launch=>launch.touches
    .filter(touch=>touch.start&&(touch.fact||activeLaunch(launch)&&launch.status==='published'))
    .map(touch=>({...touch,launch:launch.id,contactKey:launch.id}))),
  ...store.history.filter(touch=>!touch.revokedAt).map(touch=>({...touch,contactKey:touch.candidate||touch.id}))];
}

function connectedSegments(store,id) {
  const equivalents=seed=>{
    const seen=new Set([seed]),pending=[seed];
    for(const item of pending) for(const relation of store.relations) {
      if(relation.type!=='same') continue;
      const peer=relation.first===item?relation.second:relation.second===item?relation.first:null;
      if(peer&&!seen.has(peer)) {seen.add(peer);pending.push(peer);}
    }
    return seen;
  };
  const exact=equivalents(id),related=new Set(exact);
  for(const relation of store.relations) {
    if(relation.type!=='overlap') continue;
    if(exact.has(relation.first)||exact.has(relation.second)) {
      const peer=exact.has(relation.first)?relation.second:relation.first;
      for(const match of equivalents(peer)) related.add(match);
    }
  }
  return related;
}

function launchConflicts(store,launch,user) {
  const contacts=knownContacts(store,launch.id);
  const found=[];
  const bySegment=new Map();
  for(const touch of launch.touches) {
    if(launch.priorities&&touch.fact) continue;
    if(!touch.segment) continue;
    const segment=catalogById(store,'segments',touch.segment);
    if(!segment) continue;
    const matches=bySegment.get(segment.id)||connectedSegments(store,segment.id);
    bySegment.set(segment.id,matches);
    const name=segment.name;
    const [start,end]=bounds(touch);
    if(launch.exclusions.some(row=>row.segment===touch.segment&&(!row.channel||!touch.channel||row.channel===touch.channel))) {
      found.push({type:'excluded',name,key:['excluded',touch.segment,start,end,touch.channel]});
    }
    if(!start) {
      found.push({type:'missing',name,key:['missing',touch.segment,touch.channel]});
      continue;
    }
    let last=null;
    for(const other of contacts) {
      if(!matches.has(other.segment)) continue;
      const [from,to]=bounds(other);
      if(from<=end&&to>=start) {
        found.push({type:'overlap',name,from,to,launch:visibleContact(store,user,other),
          key:['overlap',touch.segment,start,end,touch.channel,other.segment,from,to,other.contactKey,other.channel]});
      } else if(other.fact&&to<start&&(!last||to>bounds(last)[1])) last=other;
    }
    if(last) {
      const [from,to]=bounds(last);
      const days=gapDays(start,to);
      if(days<(segment.pauseDays??14)) found.push({type:'recent',name,from,to,days,pause:segment.pauseDays??14,
        launch:visibleContact(store,user,last),key:['recent',touch.segment,start,end,touch.channel,last.segment,from,to,last.contactKey,days,segment.pauseDays??14]});
    }
  }
  const items=[...new Map(found.map(item=>[JSON.stringify(item.key),item])).values()];
  const marker=items.filter(item=>item.type!=='missing').map(item=>JSON.stringify(item.key)).sort();
  return {items:items.map(({key,...item})=>item),signature:marker.length?digest(JSON.stringify(marker)):''};
}

function visibleContact(store,user,contact) {
  const launch=launchById(store,contact.launch);
  return canViewLaunch(user,launch)?{id:launch.id,name:launch.name}:null;
}

function segmentLoad(store,segment,today=launchToday()) {
  const related=connectedSegments(store,segment.id);
  const contacts=knownContacts(store).filter(contact=>related.has(contact.segment));
  const past=contacts.filter(contact=>contact.fact&&bounds(contact)[1]<=today).sort((a,b)=>bounds(b)[1].localeCompare(bounds(a)[1]));
  const last=past.length?bounds(past[0])[1]:'';
  const activeUntil=contacts.filter(contact=>contact.start<=today&&bounds(contact)[1]>=today).map(contact=>bounds(contact)[1]).sort().at(-1);
  const next=contacts.filter(contact=>contact.start>today).map(contact=>contact.start).sort()[0];
  const start90=nextDate(today,-89);
  return {last,days:last?gapDays(today,last)+1:null,activeUntil,next,
    recentCount:new Set(past.filter(contact=>bounds(contact)[1]>=start90).map(contact=>contact.contactKey)).size};
}

function log(state,user,action,target) {
  state.audit??=[];
  state.audit.push({at:stamp(),by:user.id,action:'Календарь запусков · '+action,...(target?{target}:{})});
}
function versionFor(launch,data) {
  requireLaunch(field(data,'version')===String(launch.version),'Карточку изменили. Введённые правки сохранены в форме. Откройте свежую версию в другой вкладке и сверяйте изменения.',409);
}

function updateLaunch(state,user,id,data,{check=false}={}) {
  const store=writable(state);
  const old=id?launchById(store,id):freshLaunch();
  const action=field(data,'action');
  if(id&&!canViewLaunch(user,old)) throw notFound();
  if(!id&&!launchOwner(user)) throw new LaunchError('Создание запуска доступно владельцу календаря.',403);
  if(!check&&id&&action==='access') return updateLaunchAccess(state,store,user,old,data);
  if(!check&&id&&['traffic','content'].includes(action)) return updateLaunchPlan(state,store,user,old,data,action);
  requireLaunch(!id||canEditLaunch(user,old),'Изменение запуска доступно редактору.',403);
  const integrated=field(data,'editor')==='1';
  const creationKey=integrated&&!id?field(data,'creationKey'):'';
  if(integrated&&!id) {
    requireLaunch(/^[A-Za-z0-9_-]{24,64}$/.test(creationKey),'Обновите форму нового запуска.');
    const saved=store.launches.find(item=>item.creationKey===creationKey&&item.createdBy===user.id);
    if(saved&&!check) return {id:saved.deletedAt?'':saved.id};
  }
  versionFor(old,data);
  if(!check&&id&&action==='delete') {
    old.deletedAt=stamp();old.deletedBy=user.id;old.version++;
    log(state,user,'Удалён запуск',old.id);
    return {id:''};
  }
  if(!check&&id&&action==='status') {
    const status=field(data,'status');
    requireLaunch(nextLaunchStatuses(old).includes(status),'Такой переход статуса недоступен.');
    old.status=status;old.version++;old.updatedAt=stamp();
    log(state,user,launchStatuses[status],old.id);
    return {id:old.id};
  }
  requireLaunch(check||['save','publish'].includes(action),'Выберите действие.');
  const resolved=integrated?applyInlineCatalog(state,store,user,data):data;
  const input=readLaunchDraft(resolved);
  if(integrated) {
    input.responsible=old.responsible||'';
    input.touches=[];
    input.exclusions=[];
  }
  const launch=launchGeneral(state,store,old,input,resolved,user);
  if(integrated) {
    setLaunchAudience(store,launch,old,resolved);
    if(!id) launch.trafficManagers=[user.id];
    if(field(resolved,'editAccess')==='1') {
      requireLaunch(launchOwner(user),'Настройки доступа доступны владельцу календаря.',403);
      applyAccess(state,launch,resolved,false);
    }
    if(creationKey&&!launch.trafficManagers.includes(user.id)) launch.trafficManagers.push(user.id);
    if(field(resolved,'editTraffic')==='1') {
      requireLaunch(!id||canEditLaunchPlan(user,old,'traffic'),'Редактирование плана недоступно.',403);
      launch.traffic=validatedLaunchPlan(store,launch,resolved,'traffic');
    }
  }
  const conflicts=launchConflicts(store,launch,user);
  if(check) return {conflicts};
  const publishing=action==='publish'||integrated&&launch.status==='draft';
  const live=publishing||launch.status==='published'||integrated&&activeLaunch(launch);
  requireLaunch(action!=='publish'||launch.status==='draft','Публикация доступна для черновика.');
  requireLaunch(launch.name,'Введите название запуска.');
  if(live) {
    requireLaunch(launch.product&&launch.stages.some(stage=>stage.start),integrated?
      'Заполните «Что продаём» и добавьте событие с датой.':'Для публикации выберите продукт и добавьте датированный этап.');
    requireLaunch(!launch.contentRequired||launch.content.count!==undefined,
      'Перед публикацией заполните план регистраций через контент или снимите требование.');
    if(conflicts.signature&&old.acknowledgment?.signature!==conflicts.signature) {
      if(input.warningKey!==conflicts.signature||!input.warningComment) {
        const error=new LaunchError('Проверьте предупреждения и укажите причину, если сохраняете запуск с пересечением.',409);
        error.conflicts=conflicts;
        throw error;
      }
      launch.acknowledgment={signature:conflicts.signature,comment:input.warningComment,by:user.id,at:stamp()};
    }
    if(!conflicts.signature) delete launch.acknowledgment;
  }
  if(integrated&&publishing) {
    const duplicates=possibleLaunchDuplicates(store,user,launch);
    const duplicate=duplicates[0];
    if(duplicate&&!duplicates.some(item=>item.id===field(data,'confirmDuplicate'))) {
      const error=new LaunchError('В календаре уже есть запуск с этим названием, продуктом и датами. Откройте его для сверки или подтвердите создание отдельного запуска.',409);
      error.duplicate={id:duplicate.id,name:duplicate.name};
      error.conflicts=conflicts;
      throw error;
    }
  }
  if(publishing) {launch.status='published';launch.publishedAt=stamp();}
  const generalChanged=JSON.stringify(old.stages)!==JSON.stringify(launch.stages);
  const audienceChanged=['channels','touches','exclusions'].some(key=>JSON.stringify(old[key])!==JSON.stringify(launch[key]));
  const rightsChanged=['hidden','editors','trafficPeople','trafficManagers'].some(key=>JSON.stringify(old[key])!==JSON.stringify(launch[key]));
  const trafficChanged=JSON.stringify(old.traffic)!==JSON.stringify(launch.traffic);
  launch.id||=code();
  if(creationKey) {launch.creationKey=creationKey;launch.createdBy=user.id;}
  launch.version++;
  launch.updatedAt=stamp();
  if(id) store.launches[store.launches.indexOf(old)]=launch;
  else store.launches.push(launch);
  const changes=[generalChanged?'расписание':'',audienceChanged?'каналы и аудитории':'',rightsChanged?'доступ':'',trafficChanged?'бюджет и KPI':''].filter(Boolean).join(', ');
  log(state,user,(!integrated&&publishing?'Опубликован':id?'Изменён':'Создан')+(changes?' · '+changes:''),launch.id);
  return {id:launch.id};
}

function updateLaunchAccess(state,store,user,launch,data) {
  requireLaunch(launchOwner(user),'Настройки доступа доступны владельцу календаря.',403);
  versionFor(launch,data);
  applyAccess(state,launch,data,true);
  launch.version++;launch.updatedAt=stamp();
  log(state,user,'Изменены права доступа',launch.id);
  return {id:launch.id,section:'access'};
}

function applyAccess(state,launch,data,withContent) {
  const keys=['hidden','editors','trafficPeople','trafficManagers'];
  if(withContent) keys.push('contentPeople','contentManagers');
  for(const key of keys) {
    const selected=unique(checked(data,key).filter(Boolean));
    for(const id of selected) known(state,id,launch[key],key==='trafficPeople'?trafficMember:launchMember);
    if(key==='hidden') requireLaunch(!selected.some(id=>state.users.some(person=>person.id===id&&launchOwner(person))),
      'Владелец календаря сохраняет доступ к управлению запуском.');
    launch[key]=selected;
  }
}

function numberField(value,label,{max=1e12,whole=false}={}) {
  if(!value) return undefined;
  const normalized=value.replace(/\s/g,'').replace(',','.');
  const number=Number(normalized);
  requireLaunch(/^\d+(?:\.\d{1,4})?$/.test(normalized)&&number<=max&&(!whole||Number.isInteger(number)),`${label}. Проверьте число.`);
  return number;
}

const trafficFields=['currency','budget','cpl','registrations'];
const metricFields=['name','value','unit','from','to','person'];
const allocationFields=['channel','person','amount'];
function readLaunchPlan(data,plan) {
  const contentFields=['count','start','end','note'];
  const fields=plan==='content'?contentFields:trafficFields;
  const values=Object.fromEntries(fields.map(key=>[key,clean(data.get(key),key==='note'?1000:120)]));
  if(plan==='traffic') {
    values.allocations=readRows(data,'allocation',allocationFields);
    values.metrics=readRows(data,'metric',metricFields);
  }
  return values;
}

function updateLaunchPlan(state,store,user,launch,data,plan) {
  requireLaunch(canEditLaunchPlan(user,launch,plan),'Редактирование плана недоступно.',403);
  versionFor(launch,data);
  launch[plan]=validatedLaunchPlan(store,launch,data,plan);
  launch.version++;launch.updatedAt=stamp();
  log(state,user,plan==='traffic'?'Обновлены настройки трафика':'Обновлён план контента',launch.id);
  return {id:launch.id,section:plan};
}

function validatedLaunchPlan(store,launch,data,plan) {
  const input=readLaunchPlan(data,plan);
  if(plan==='content') {
    windowFor(input.start,input.end,'Период плана');
    input.count=numberField(input.count,'План регистраций',{whole:true});
    requireLaunch(!launch.contentRequired||launch.status!=='published'||input.count!==undefined,
      'Для этого опубликованного запуска план контента обязателен.');
  } else {
    requireLaunch(/^[A-Z]{3}$/.test(input.currency),'Укажите трёхбуквенный код валюты, например RUB.');
    input.budget=numberField(input.budget,'Бюджет');
    input.cpl=numberField(input.cpl,'Стоимость регистрации');
    input.registrations=numberField(input.registrations,'План регистраций',{whole:true});
    const formerRecipients=[...launch.traffic.allocations,...launch.traffic.metrics].map(row=>row.person);
    const personAllowed=person=>requireLaunch(!person||launch.trafficPeople.includes(person)||formerRecipients.includes(person),
      'Выберите подрядчика, назначенного на запуск.');
    input.allocations=input.allocations.filter(row=>nonempty(row,allocationFields)).map(row=>{
      requireLaunch(row.person||row.channel,'Для строки бюджета выберите канал или подрядчика.');
      personAllowed(row.person);
      catalogSelection(store,'channels',row.channel,lookupRows(launch.traffic.allocations,'channel'));
      const amount=numberField(row.amount,'Бюджет строки');
      requireLaunch(amount!==undefined,'Введите сумму для строки бюджета.');
      return {...row,amount};
    });
    input.metrics=input.metrics.filter(row=>nonempty(row,['name','value','from','to','person'])).map(row=>{
      requireLaunch(row.name&&row.unit,'Укажите название и единицу измерения KPI.');
      requireLaunch(Boolean(row.from)===Boolean(row.to),'Для конверсии укажите оба этапа.');
      requireLaunch(!row.from||['%','процент','проценты'].includes(row.unit.toLowerCase()),'Укажите % как единицу конверсии.');
      personAllowed(row.person);
      const value=numberField(row.value,'Значение KPI',{max:['%','процент','проценты'].includes(row.unit.toLowerCase())?100:1e12});
      requireLaunch(value!==undefined,'Укажите значение KPI.');
      return {...row,value};
    });
  }
  return input;
}

function entryFor(store,kind,input,old=null) {
  const name=clean(input.name);
  requireLaunch(name,'Введите название.');
  const duplicate=store[kind].find(item=>item.id!==old?.id&&same(item.name,name));
  const entry={id:old?.id||code(),name,archived:old?.archived||false};
  if(kind==='channels') {
    entry.url=webUrl(input.url);
    requireLaunch(entry.url,'Введите ссылку на канал.');
  }
  if(kind!=='channels') entry.source=clean(input.source,240);
  if(kind==='products'&&input.color!==undefined) {
    requireLaunch(!input.color||validColor(input.color),'Выберите цвет в палитре или укажите код в формате #RRGGBB.');
    if(input.color||old?.color!==undefined) entry.color=input.color.toLowerCase();
  }
  if(kind==='segments') {
    entry.rule=clean(input.rule,1000);
    entry.externalId=clean(input.externalId);
    const pause=clean(input.pauseDays,4);
    entry.pauseDays=numberField(pause,'Пауза между запусками',{max:365,whole:true})??14;
  }
  if(duplicate) {
    if(kind==='channels'&&!old&&!duplicate.archived&&duplicate.url===entry.url) return duplicate;
    throw new LaunchError('В справочнике уже есть запись с таким названием.');
  }
  if(old) Object.assign(old,entry);
  else store[kind].push(entry);
  if(kind==='products') initializeClubColor(store);
  return entry;
}

const historyCandidates=[
  {id:'cups-2026-09',name:'Молодильные баночки',dates:'9–14 сентября · 57 заказов',proof:'Поток с 14 сентября указан в предложениях.',groups:'4694107'},
  {id:'health-2026-09',name:'Активатор здоровья',dates:'23 сентября – 23 октября · 183 заказа',proof:'Тарифы «Первый вдох», «Второе дыхание», «Ветер перемен».',groups:'4973690, 4973692, 4973694'},
  {id:'cook-2026-10',name:'КБЖУ',dates:'21 октября – 8 ноября · 115 заказов',proof:'Тарифы и тест-драйв.',groups:'5008863, 5009011'},
  {id:'compliments-2026-11',name:'Комплименты',dates:'10 ноября – 1 декабря · 273 заказа',proof:'Тарифы и тест-драйв.',groups:'4787226, 4874790'},
  {id:'fit-2026-11',name:'ФитРитмика и Чудесное пробуждение',dates:'25 ноября – 1 декабря · 281 заказ',proof:'Поток с 30 ноября указан в предложениях.',groups:'4023382, 4772721'}
];

function saveHistory(state,store,user,data) {
  const id=field(data,'id');
  const previous=store.history.find(item=>item.id===id&&!item.revokedAt);
  requireLaunch(!id||previous,'Историческая запись не найдена.',404);
  const candidate=field(data,'candidate');
  const entry=historyCandidates.find(item=>item.id===candidate);
  requireLaunch(!candidate||entry,'Историческая запись не найдена.');
  const segment=catalogSelection(store,'segments',field(data,'segment'),[previous?.segment]);
  const channel=catalogSelection(store,'channels',field(data,'channel'),[previous?.channel]);
  const start=field(data,'start'),end=field(data,'end')||start;
  const source=clean(data.get('source'),240);
  windowFor(start,end,'Период касания');
  requireLaunch(segment&&start&&end<=launchToday()&&source&&field(data,'confirm')==='1',
    'Выберите сегмент, укажите фактические даты и источник и подтвердите касание.');
  const item={id:previous?.id??code(),candidate,segment,channel,start,end,source,fact:true,by:user.id,confirmedAt:stamp()};
  const fields=['candidate','segment','channel','start','end'];
  const duplicate=store.history.some(other=>other.id!==item.id&&!other.revokedAt&&fields.every(key=>other[key]===item[key]));
  if(previous) {
    requireLaunch(!duplicate,'Такое подтверждённое касание уже есть.');
    Object.assign(previous,item);
    log(state,user,'Изменено историческое касание',item.id);
  } else if(!duplicate) {
    store.history.push(item);
    log(state,user,'Подтверждено историческое касание',item.id);
  }
}

function updateLaunchCatalog(state,user,data) {
  const store=writable(state);
  requireLaunch(audienceManager(store,user),'Справочники доступны редактору аудиторий.',403);
  const action=field(data,'action');
  if(action==='event-type-save') {
    requireLaunch(launchOwner(user),'Конструктор событий доступен владельцу календаря.',403);
    const id=field(data,'id');
    const name=field(data,'name');
    const options=launchEventTypes(store);
    requireLaunch(!id||options.some(([key])=>key===id),'Тип события не найден.',404);
    requireLaunch(name&&name.length<=120,'Введите название типа события до 120 символов.');
    requireLaunch(!options.some(([key,title])=>key!==id&&title.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru')),
      'Тип события с таким названием уже есть.');
    const key=id||'event-'+code();
    const entries=store.eventTypes??=[];
    const old=entries.find(entry=>entry.id===key);
    if(old) old.name=name;
    else entries.push({id:key,name});
    log(state,user,id?'Переименован тип события':'Добавлен тип события',key);
    return 'events';
  }
  if(action==='restore-launch') {
    requireLaunch(launchOwner(user),'Восстановление доступно владельцу календаря.',403);
    const launch=launchById(store,field(data,'id'));
    requireLaunch(launch?.deletedAt,'Удалённый запуск не найден.',404);
    delete launch.deletedAt;delete launch.deletedBy;launch.version++;launch.updatedAt=stamp();
    log(state,user,'Восстановлен запуск',launch.id);
    return 'records';
  }
  if(action==='history-save') {saveHistory(state,store,user,data);return 'history';}
  if(action==='history-remove') {
    const item=store.history.find(entry=>entry.id===field(data,'id')&&!entry.revokedAt);
    requireLaunch(item,'Историческая запись не найдена.',404);
    item.revokedAt=stamp();
    item.revokedBy=user.id;
    log(state,user,'Отозвано историческое касание',item.id);
    return 'history';
  }
  if(action==='catalog-permissions') {
    requireLaunch(launchOwner(user),'Права справочника задаёт владелец календаря.',403);
    store.audienceManagers=unique(checked(data,'manager').filter(id=>known(state,id,[],launchMember)));
    log(state,user,'Изменены права на справочники');
    return 'permissions';
  }
  if(action==='relation-save'||action==='relation-remove') {
    if(action==='relation-remove') {
      store.relations=store.relations.filter(row=>row.id!==field(data,'id'));
    } else {
      const first=catalogSelection(store,'segments',field(data,'first'));
      const second=catalogSelection(store,'segments',field(data,'second'));
      const type=field(data,'type'),reason=clean(data.get('reason'),240);
      requireLaunch(first&&second&&first!==second&&['same','overlap'].includes(type)&&reason,
        'Выберите два разных сегмента и укажите основание связи.');
      const relation=store.relations.find(row=>[row.first,row.second].includes(first)&&[row.first,row.second].includes(second));
      if(relation) Object.assign(relation,{type,reason});
      else store.relations.push({id:code(),first,second,type,reason});
    }
    log(state,user,'Изменены связи сегментов');
    return 'segments';
  }
  const kind=field(data,'kind');
  requireLaunch(types.includes(kind),'Выберите справочник.');
  const id=field(data,'id');
  const old=catalogById(store,kind,id);
  requireLaunch(!id||old,'Запись справочника не найдена.',404);
  if(action==='catalog-archive') {
    requireLaunch(old,'Выберите запись.');
    old.archived=!old.archived;
  } else if(action==='catalog-save') {
    const input=Object.fromEntries(['name','url','source','rule','externalId','pauseDays'].map(key=>[key,field(data,key)]));
    if(data.has('color')) input.color=field(data,'color');
    entryFor(store,kind,input,old);
  } else throw new LaunchError('Выберите действие.');
  log(state,user,'Обновлён справочник',id);
  return kind;
}
return {launchStatuses,stageTypes,defaultStages,launchToday,launchDate,launchMonth,nextDate,nextMonth,launchData,launchMember,launchOwner,audienceManager,trafficMember,launchById,catalogById,launchFormToken,activeLaunch,launchPriorities,productCalendarColor,launchCalendarColor,launchEventTypes,compareStageDates,orderedLaunchStages,launchPeriod,canViewLaunch,canEditLaunch,canEditLaunchPlan,canViewLaunchPlan,nextLaunchStatuses,newLaunchDraft,LaunchError,readInlineLaunchCatalog,readLaunchDraft,possibleLaunchDuplicates,launchConflicts,segmentLoad,updateLaunch,readLaunchPlan,historyCandidates,updateLaunchCatalog};
})();
const calendarView=(()=>{
const {activeLaunch,audienceManager,canEditLaunch,canEditLaunchPlan,canViewLaunch,canViewLaunchPlan,catalogById,historyCandidates,compareStageDates,launchCalendarColor,launchConflicts,launchData,launchDate,launchEventTypes,launchFormToken,launchMember,launchMonth,launchOwner,launchPeriod,launchPriorities,launchToday,nextDate,nextMonth,newLaunchDraft,orderedLaunchStages,possibleLaunchDuplicates,productCalendarColor,readInlineLaunchCatalog,readLaunchDraft,readLaunchPlan,segmentLoad,trafficMember}=calendarDomain;
const root='/launches/',catalogUrl=root+'catalog/';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const dayFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'long'});
const monthFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',month:'long',year:'numeric'});
const formatNumber=new Intl.NumberFormat('ru-RU');
const moscowClock=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const plural=new Intl.PluralRules('ru');
const day=value=>launchDate(value)?dayFormat.format(new Date(value+'T12:00:00Z')):'';
const monthLabel=month=>monthFormat.format(new Date(month+'-01T12:00:00Z')).replace(/ г\.$/,'').replace(/^./u,letter=>letter.toUpperCase());
const span=(start,end)=>day(start)+(end&&end!==start?' – '+day(end):'');
const option=(value,label,active)=>`<option value="${esc(value)}"${String(value)===String(active)?' selected':''}>${esc(label)}</option>`;
const input=(label,name,value='',type='text',extra='')=>type==='date'?
  `<div class="launch-date-control"><span>${esc(label)}</span><input aria-label="${esc(label)}" name="${esc(name)}" type="date" value="${esc(value)}" ${extra}></div>`:
  `<label>${esc(label)}<input name="${esc(name)}" type="${type}" value="${esc(value)}" ${extra}></label>`;
const hidden=(key,value)=>`<input type="hidden" name="${esc(key)}" value="${esc(value)}">`;
const select=(label,name,options,value)=>`<label>${esc(label)}<select name="${esc(name)}">${options.map(([id,text])=>option(id,text,value)).join('')}</select></label>`;
const note=(label,name,value='')=>`<label>${esc(label)}<textarea name="${esc(name)}" maxlength="2000" rows="2">${esc(value)}</textarea></label>`;
const check=(label,name,value,checked)=>`<label class="launch-check"><input type="checkbox" name="${esc(name)}" value="${esc(value)}"${checked?' checked':''}>${esc(label)}</label>`;
const link=(text,path,cls='',attrs='')=>`<a href="${esc(path)}"${cls?` class="${cls}"`:''} ${attrs}>${esc(text)}</a>`;
const button=(text,action,cls='')=>`<button${action?` name="action" value="${action}"`:''}${cls?` class="${cls}"`:''}>${esc(text)}</button>`;
const notice=value=>value?`<p class="notice launch-notice" role="alert">${esc(value)}</p>`:'';
const section=(title,body)=>`<section class="launch-section"><h2>${esc(title)}</h2>${body}</section>`;
const details=(title,body,open=false,cls='')=>`<details${cls?` class="${cls}"`:''}${open?' open':''}><summary>${esc(title)}</summary>${body}</details>`;
const external=(label,url)=>/^https?:\/\//i.test(String(url||''))?link(label,url,'','target="_blank" rel="noopener noreferrer"'):esc(label);
const catalogName=(store,kind,id)=>catalogById(store,kind,id)?.name||'';
const catalogOptions=(store,kind,keep=[],empty='—')=>[['',empty],...store[kind].filter(item=>!item.archived||keep.includes(item.id))
  .slice().sort((a,b)=>a.name.localeCompare(b.name,'ru')).map(item=>[item.id,item.name+(item.archived?' (в архиве)':'')])];
function peopleOptions(state,keep=[],predicate=launchMember) {
  return state.users.filter(person=>predicate(person)||keep.includes(person.id)).slice().sort((a,b)=>a.name.localeCompare(b.name,'ru'))
    .map(person=>[person.id,person.name+(person.active?'':' (отключён)')]);
}
const checkboxList=(options,selected,name)=>options.length?`<div class="launch-checks">${options.map(([id,label])=>check(label,name,id,selected.includes(id))).join('')}</div>`:
  '<p class="muted">Нет доступных записей.</p>';

function context(query) {
  return {month:launchMonth(query.get('month')||'')?query.get('month'):launchToday().slice(0,7),
    view:['grid','list'].includes(query.get('view'))?query.get('view'):'',
    product:(query.get('product')||'').slice(0,50),channel:(query.get('channel')||'').slice(0,50)};
}
function address(path,settings={},more={}) {
  const query=new URLSearchParams(Object.entries({...settings,...more}).filter(([,value])=>Boolean(value)));
  return path+(query.size?'?'+query:'');
}
const launchLocation=(id,query,more)=>address(id?root+id+'/':root,context(query),more);
const launchLink=(id,ctx,more)=>address(root+id+'/',ctx,more);
const eventLink=(launch,stage)=>address(root+launch.id+'/',{event:stage.id});

function displayStages(launch,eventTypes) {
  let webinar=0;
  return orderedLaunchStages(launch)
    .map(stage=>{
      const typeLabel=stage.type==='other'?stage.customType:eventTypes.get(stage.type)||'Событие';
      const autoLabel=stage.type==='webinar'?typeLabel+' '+(++webinar):typeLabel;
      return {...stage,title:stage.label||autoLabel,typeLabel};
    });
}
function referencedChannels(launch) {
  return new Set([...launch.channels,...[...launch.stages,...launch.touches,...launch.exclusions].map(row=>row.channel)].filter(Boolean));
}
function calendarView(store,user,ctx,selectedId='') {
  const eventTypes=new Map(launchEventTypes(store));
  const visible=store.launches.filter(launch=>activeLaunch(launch)&&canViewLaunch(user,launch));
  const launches=visible.filter(launch=>(!ctx.product||launch.product===ctx.product)&&(!ctx.channel||referencedChannels(launch).has(ctx.channel)));
  const items=launches.flatMap(launch=>{
    const period=launchPeriod(launch);
    const color=launchCalendarColor(store,launch);
    return period?[{...period,launch,color,schedule:displayStages(launch,eventTypes)}]:[];
  }).sort((a,b)=>a.start.localeCompare(b.start)||a.launch.name.localeCompare(b.launch.name,'ru')||a.launch.id.localeCompare(b.launch.id));
  const path=selectedId?root+selectedId+'/':root, title=monthLabel(ctx.month);
  const previous=nextMonth(ctx.month,-1),next=nextMonth(ctx.month,1);
  const filterOptions=(kind,ids)=>catalogOptions(store,kind,[...ids],'Все').filter(([id])=>!id||ids.has(id));
  const filters=details('Фильтры','<form method="get" class="launch-filters" action="'+path+'">'+
    hidden('month',ctx.month)+hidden('view',ctx.view)+select('Продукт','product',filterOptions('products',new Set(visible.map(item=>item.product))),ctx.product)+
    select('Канал','channel',filterOptions('channels',new Set(visible.flatMap(item=>[...referencedChannels(item)]))),ctx.channel)+
    '<div class="launch-actions">'+button('Применить')+link('Сбросить',address(path,{month:ctx.month,view:ctx.view}),'button secondary')+'</div></form>',false,'launch-filter-menu');
  const pager='<div class="launch-controls"><div class="launch-pager">'+
    link('‹',address(path,ctx,{month:previous}),'button secondary','aria-label="Предыдущий месяц"')+
    `<h2>${esc(title)}</h2>`+link('›',address(path,ctx,{month:next}),'button secondary','aria-label="Следующий месяц"')+
    '</div><div class="launch-actions">'+link('Сегодня',address(path,ctx,{month:launchToday().slice(0,7)}),'button secondary')+
    details('Месяц',`<form action="${path}" method="get">${Object.entries(ctx).filter(([key])=>key!=='month').map(([key,value])=>hidden(key,value)).join('')}`+
      input('Перейти к месяцу','month',ctx.month,'month','min="2000-01" max="2099-12" required')+button('Открыть')+'</form>',false,'launch-month-menu')+
    filters+'</div></div>';
  const viewSwitch='<div class="launch-view-switch" aria-label="Вид календаря">'+
    link('Сетка',address(path,ctx,{view:'grid'}),'',ctx.view==='grid'?'aria-current="page"':'')+
    link('Список',address(path,ctx,{view:'list'}),'',ctx.view==='list'?'aria-current="page"':'')+'</div>';
  return '<div class="launch-calendar"><div class="launch-topline"><h1>Календарь запусков</h1><div class="launch-actions">'+
    (audienceManager(store,user)?link('Справочники',catalogUrl,'button secondary'):'')+
    (launchOwner(user)?link('Создать запуск',address(root+'new/',ctx),'button'):'')+'</div></div>'+pager+viewSwitch+
    `<div class="launch-views launch-view-${ctx.view||'auto'}">${monthGrid(ctx,items,selectedId)}${listView(ctx,items,selectedId)}</div></div>`;
}

const monthEnd=month=>nextDate(nextMonth(month,1)+'-01',-1);
const daysFrom=(start,end)=>(Date.parse(end)-Date.parse(start))/86400000;
function periodLink(item,ctx,selectedId,fragment) {
  const {launch,start,end,color}=item;
  const displayPeriod=span(start,end);
  const label=launch.name+' · '+displayPeriod;
  const placement=fragment?` launch-col-${fragment.column} launch-span-${fragment.width}`:'';
  const continuation=(fragment?.fromBefore?' launch-band-from':'')+(fragment?.toAfter?' launch-band-to':'');
  const attrs=`aria-label="${esc(label)}" title="${esc(label)}"${selectedId===launch.id?' aria-current="true"':''}`;
  const text=`<span class="launch-band-label"><strong>${esc(launch.name)}</strong>${fragment?'':`<small>${esc(displayPeriod)}</small>`}</span>`;
  const className=`launch-band${fragment?' launch-band-grid':' launch-band-list'}${placement}${continuation}${color==='#7c3aed'?' launch-band-violet':''}`;
  const dataAttributes=`data-launch-card="${esc(launch.id)}" data-launch-color="${esc(color)}"`;
  const href=`href="${esc(launchLink(launch.id,ctx))}"`;
  const labelContent=
    (fragment?.fromBefore?'<span class="launch-continuation" aria-hidden="true">‹</span>':'')+text+
    (fragment?.toAfter?'<span class="launch-continuation" aria-hidden="true">›</span>':'');
  return fragment?`<div class="${className}" ${dataAttributes}><a class="launch-band-open" ${href} ${attrs}>${labelContent}</a>`+
    eventMarkers(launch,item.schedule,fragment)+'</div>':`<a class="${className}" ${dataAttributes} ${href} ${attrs}>${labelContent}</a>`;
}

const icons={announcement:'<path d="M3 11v3l16 5V6L3 11Z"/><path d="m7 15 2 5h4l-2-4m8-3h3"/>',
  warmup:'<path d="M12 22a7 7 0 0 0 6-11c-1-2-3-4-4-5 0 3-2 5-2 5 0-4-3-7-4-8 1 5-3 8-3 12a7 7 0 0 0 7 7Z"/>',
  traffic:'<path d="m9 9 10 5-5 1-2 5-3-11Zm7 7 4 4M5 5l2 2M4 10H2m8-6V2"/>',
  salesOpen:'<rect x="4" y="7" width="16" height="14" rx="2"/><path d="M8 9V6a4 4 0 0 1 8 0v3"/>',
  salesClose:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v3"/>',
  webinar:'<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  other:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18m-13 5h1m6 0h1"/>',
  link:'<path d="m10 13 4-4m-6 7-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 0 1-1a3.5 3.5 0 0 1 5 5l-4 4a3.5 3.5 0 0 1-5 0" transform="translate(1 0)"/>',
  trash:'<path d="M3 6h18m-13 0V4h8v2M5 6l1 14h12l1-14m-9 4v6m4-6v6"/>'};
function svgIcon(type) {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+
    (icons[type]||icons.other)+'</svg>';
}
function eventMarkers(launch,schedule,fragment) {
  const byDay=new Map();
  for(const stage of schedule) {
    if(!stage.start) continue;
    const split=stage.end&&stage.end!==stage.start;
    const dates=split?[[stage.start,stage.time,'Начало'],[stage.end,stage.endTime,'Окончание']]:[[stage.start,stage.time,'']];
    for(const [date,time,edge] of dates) {
      if(date<fragment.from||date>fragment.to) continue;
      if(!byDay.has(date)) byDay.set(date,[]);
      byDay.get(date).push({stage,time,edge});
    }
  }
  const cells=Array.from({length:fragment.width},(_,index)=>nextDate(fragment.from,index)).map(date=>{
    const events=(byDay.get(date)||[]).sort((a,b)=>(a.time||'00:00').localeCompare(b.time||'00:00'));
    if(!events.length) return '<div class="launch-marker-day"></div>';
    const marker=(list,caption,variant='')=>{
      const label=launch.name+' · '+day(date)+' · '+(caption.startsWith('+')?'Остальные события · '+list.length:list[0].stage.title);
      const items=list.map(({stage,time,edge})=>'<li><strong>'+esc(stage.title)+'</strong><span>'+esc(
        [stage.typeLabel,edge,time?time+' МСК':'Весь день'].filter(Boolean).join(' · '))+'</span></li>').join('');
      return `<span class="launch-marker-unit ${variant}"><button type="button" class="launch-marker" data-launch-marker aria-label="${esc(label)}" aria-expanded="false">${caption}</button>`+
        `<template><strong>${esc(launch.name)} · ${esc(day(date))}</strong><ul>${items}</ul></template></span>`;
    };
    return '<div class="launch-marker-day">'+events.slice(0,2).map((item,i)=>marker([item],svgIcon(item.stage.type),i?'launch-marker-wide':'')).join('')+
      (events.length>2?marker(events.slice(2),'+'+(events.length-2),'launch-marker-wide'):'')+
      (events.length>1?marker(events.slice(1),'+'+(events.length-1),'launch-marker-narrow'):'')+'</div>';
  });
  return '<div class="launch-marker-grid">'+cells.join('')+'</div>';
}
function weekLanes(items,weekStart,visibleStart,visibleEnd) {
  const lanes=[];
  for(const item of items) {
    if(item.start>visibleEnd||item.end<visibleStart) continue;
    const from=item.start<visibleStart?visibleStart:item.start;
    const to=item.end>visibleEnd?visibleEnd:item.end;
    const column=daysFrom(weekStart,from)+1;
    const width=daysFrom(from,to)+1;
    const lastColumn=column+width-1;
    const fragment={item,column,width,lastColumn,from,to,fromBefore:item.start<from,toAfter:item.end>to};
    const lane=lanes.find(row=>row.every(other=>other.lastColumn<column||lastColumn<other.column));
    if(lane) lane.push(fragment);
    else lanes.push([fragment]);
  }
  return lanes;
}
function monthGrid(ctx,items,selectedId) {
  const first=ctx.month+'-01',last=monthEnd(ctx.month),today=launchToday();
  const monday=(new Date(first+'T00:00:00Z').getUTCDay()+6)%7;
  const weeks=[];
  for(let start=nextDate(first,-monday);start<=last;start=nextDate(start,7)) {
    const end=nextDate(start,6);
    const days=Array.from({length:7},(_,index)=>nextDate(start,index)).map(date=>date<first||date>last?
      '<div class="launch-day launch-day-out" aria-hidden="true"></div>':
      `<div class="launch-day${date===today?' launch-day-current':''}"><time datetime="${date}">${Number(date.slice(-2))}</time></div>`);
    const lanes=weekLanes(items,start,start<first?first:start,end>last?last:end);
    const line=lane=>'<div class="launch-band-line">'+lane.map(piece=>periodLink(piece.item,ctx,selectedId,piece)).join('')+'</div>';
    const extra=lanes.slice(3);
    weeks.push('<div class="launch-week"><div class="launch-date-line">'+days.join('')+'</div>'+lanes.slice(0,3).map(line).join('')+
      (extra.length?details(moreLaunches(extra.flat().length),extra.map(line).join(''),false,'launch-week-more'):'')+'</div>');
  }
  return '<div class="launch-grid-wrap"><div class="launch-grid" aria-label="'+esc(monthLabel(ctx.month))+'">'+
    '<div class="launch-date-line">'+['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(label=>`<div class="launch-weekday">${label}</div>`).join('')+'</div>'+weeks.join('')+'</div></div>';
}
function moreLaunches(count) {
  return 'Ещё '+count+' '+({one:'запуск',few:'запуска'}[plural.select(count)]||'запусков');
}
function monthList(ctx,items,selectedId) {
  const first=ctx.month+'-01',last=monthEnd(ctx.month);
  const visible=items.filter(item=>item.start<=last&&item.end>=first);
  return visible.length?'<div class="launch-period-list">'+visible.map(item=>periodLink(item,ctx,selectedId)).join('')+'</div>':
    '<p class="launch-empty">В этом месяце нет запланированных этапов.</p>';
}
function listView(ctx,items,selectedId) {
  return '<div class="launch-list-view">'+[-1,0,1].map(offset=>{
    const settings={...ctx,month:nextMonth(ctx.month,offset)};
    return details(monthLabel(settings.month),monthList(settings,items,selectedId),offset===0,'launch-month-group');
  }).join('')+'</div>';
}

function warningMarkup(conflicts,ctx={}) {
  if(!conflicts?.items.length) return '';
  return `<div class="launch-warnings" role="status"><ul>${conflicts.items.map(item=>{
    const reason={missing:'Укажите окно касания.',excluded:'Сегмент одновременно приглашён и исключён.',
      overlap:'Пересечение с другим касанием · '+span(item.from,item.to)+'.',
      recent:'После касания '+day(item.to)+' пауза '+item.days+' дн. при пороге '+item.pause+' дн.'}[item.type];
    return `<li class="launch-warning-${item.type}"><strong>${esc(item.name)}</strong> ${esc(reason)}${item.launch?' '+link(item.launch.name,launchLink(item.launch.id,ctx)):''}</li>`;
  }).join('')}</ul></div>`;
}

const rowTemplate=(prefix,body)=>`<div class="launch-row-set" data-row-set="${prefix}">${body}<button type="button" class="secondary launch-row-remove" data-remove-row>Удалить строку</button></div>`;
function rowsControl(prefix,rows,render,label,extra='') {
  return `<div class="launch-rows" data-rows="${prefix}"><div data-row-list>${rows.map((row,index)=>render(row,index)).join('')}</div>`+
    `<template>${render({},'INDEX')}</template><button type="button" class="button secondary" data-add-row="${prefix}">${esc(label)}</button>${extra}</div>`;
}
const rowFields=(prefix,index)=>suffix=>`${prefix}.${index}.${suffix}`;

function stageRow(eventTypes,row,index,expanded=false) {
  const key=rowFields('stage',index);
  const type=row.type||'';
  const typeLabel=type==='other'?row.customType||'Свой этап':eventTypes.get(type)||'Выберите тип';
  const typeOptions=[['','Выберите тип'],...eventTypes];
  if(row.id&&type==='other') typeOptions.push(['other',typeLabel]);
  const heading=`<strong data-stage-label>${esc(row.label||typeLabel)}</strong>`+
    `<span data-stage-summary-type${row.label&&row.label!==typeLabel?'':' hidden'}>${esc(typeLabel)}</span>`+
    `<span data-stage-date>${esc(row.start?day(row.start)+(row.time?' · '+row.time+' МСК':''):'Дата уточняется')}</span>`;
  const fields='<div class="launch-form-grid">'+select('Тип',key('type'),typeOptions,type)+
    input('Название события',key('label'),row.label,'text','maxlength="120"')+'</div><div class="launch-event-datetime">'+
    input('Дата начала',key('start'),row.start,'date')+input('Время начала · МСК',key('time'),row.time,'time')+'</div>'+
    `<label>Комментарий<textarea name="${esc(key('note'))}" maxlength="1000" rows="2">${esc(row.note)}</textarea></label>`;
  return `<div class="launch-row-set launch-stage-row" data-row-set="stage">${hidden(key('id'),row.id??'')}`+
    hidden(key('position'),index)+hidden(key('include'),index==='INDEX'?'1':row.include||'')+
    '<button type="button" class="launch-stage-handle secondary" data-stage-handle aria-label="Переместить этап">⠿</button>'+
    `<details class="launch-stage-editor" data-stage-editor${expanded?' open':''}><summary>${heading}</summary><div class="launch-stage-fields">${fields}</div></details>`+
    '<details class="launch-stage-menu"><summary aria-label="Действия с этапом">⋯</summary><div>'+
    '<button type="button" class="secondary" data-stage-move="-1">Выше</button><button type="button" class="secondary" data-stage-move="1">Ниже</button>'+
    '<button type="button" class="secondary" data-remove-row>Удалить этап</button></div></details></div>';
}
function stagedCatalog(store,pending) {
  const copy={...store};
  for(const kind of ['products','channels','segments']) {
    const edits=pending.filter(row=>row.kind===kind);
    const byId=new Map(edits.filter(row=>row.id).map(row=>[row.id,row]));
    copy[kind]=[...store[kind].map(row=>byId.has(row.id)?{...row,...byId.get(row.id)}:row),
      ...edits.filter(row=>!row.id).map(row=>({...row,id:row.key}))];
  }
  return copy;
}
const quickLabels={products:'продукт',channels:'канал',segments:'сегмент'};
function catalogPicker(store,kind,key,label,selected,editable) {
  const options=catalogOptions(store,kind,selected,'Выберите продукт');
  const editorItems=store[kind].filter(item=>!item.archived||selected.includes(item.id)).map(item=>
    `<option value="${esc(item.id)}" data-name="${esc(item.name)}" data-url="${esc(item.url)}" data-color="${esc(kind==='products'?productCalendarColor(store,item):'')}">${esc(item.name)}</option>`).join('');
  const multiple=kind!=='products';
  const picker=multiple?'<label class="launch-picker-search">Поиск <input type="search" data-picker-search></label>'+
    `<div class="launch-checks" data-picker-items>${options.slice(1).map(([id,name])=>check(name,key,id,selected.includes(id))).join('')}</div>`:
    select(label,key,options,selected[0]);
  return `<div class="launch-picker" data-catalog-picker="${kind}" data-picker-field="${key}">${picker}`+
    '<div class="launch-actions"><button type="button" class="secondary" data-inline-add>Добавить '+quickLabels[kind]+'</button>'+
    (editable?'<button type="button" class="secondary" data-inline-edit>Редактировать запись</button>':'')+'</div>'+
    '<div class="launch-inline-editor" data-inline-panel hidden><label data-inline-target-label hidden>Запись справочника<select data-inline-target>'+editorItems+'</select></label>'+
    '<div class="launch-form-grid"><label>Название<input data-inline-name maxlength="120"></label>'+
    (kind==='channels'?'<label>Ссылка<input type="url" data-inline-url maxlength="600"></label>':'')+
    (kind==='products'?'<label>Цвет в календаре<input data-inline-color maxlength="7" placeholder="#7C3AED"></label>':'')+'</div>'+
    '<p class="muted" data-inline-shared hidden>Изменения общей записи применятся при сохранении запуска.</p><p role="alert" data-inline-error hidden></p>'+
    '<div class="launch-actions"><button type="button" data-inline-apply>Применить</button><button type="button" class="secondary" data-inline-cancel>Отмена</button></div></div></div>';
}

function editPage(state,store,user,launch,ctx,attempt) {
  const draft=launch?{...launch,stages:orderedLaunchStages(launch)}:newLaunchDraft();
  const formData=attempt?.data?.get('editor')==='1'?attempt.data:null;
  let values=draft;
  let pending=[];
  const owner=launchOwner(user);
  const canEditTraffic=launch?canEditLaunchPlan(user,launch,'traffic'):owner;
  let traffic=draft.traffic;
  if(formData) {
    try {
      values={...draft,...readLaunchDraft(formData)};
      const previous=new Map(draft.stages.map(stage=>[stage.id,stage]));
      for(const row of values.stages) if(row.type==='other') row.customType=previous.get(row.id)?.customType||row.customType;
      pending=readInlineLaunchCatalog(formData);
    }
    catch {}
    if(canEditTraffic&&formData.get('editTraffic')==='1') {
      try {traffic=readLaunchPlan(formData,'traffic');}
      catch {}
    }
  }
  const records=stagedCatalog(store,pending);
  const staged=`<div data-inline-pending hidden>${pending.map((row,index)=>'<div data-inline-record>'+Object.entries(row)
    .map(([key,value])=>hidden(`inline.${index}.${key}`,value)).join('')+'</div>').join('')}</div>`;
  const path=launch?launchLink(launch.id,ctx,{edit:'1'}):address(root+'new/',ctx);
  const warning=attempt?.conflicts||(!formData&&launch?launchConflicts(store,launch,user):null);
  const catalogEdit=audienceManager(store,user);
  const exclusions=formData?.getAll('excluded')??[...new Set(draft.exclusions.map(row=>row.segment))];
  const converted=draft.exclusions.filter(row=>row.channel&&exclusions.includes(row.segment));
  const accessState=!launch?{...draft,trafficManagers:[user.id]}:draft;
  const duplicate=attempt?.duplicate;
  const eventTypes=new Map(launchEventTypes(store));
  return '<div class="launch-edit"><div class="launch-topline"><h1>'+esc(launch?'Редактирование запуска':'Новый запуск')+'</h1>'+
    link(launch?'К карточке':'К календарю',launch?launchLink(launch.id,ctx):address(root,ctx),'button secondary')+'</div>'+notice(attempt?.message)+
    `<form class="launch-edit-form" method="post" action="${esc(path)}" data-launch-form>`+hidden('version',formData?.get('version')??draft.version)+
    hidden('editor','1')+hidden('scheduleVersion','2')+(!launch?hidden('creationKey',formData?.get('creationKey')||launchFormToken()):'')+staged+
    (duplicate?'<div class="launch-duplicate">'+link('Открыть для сверки · '+duplicate.name,launchLink(duplicate.id,ctx),'','target="_blank" rel="noopener"')+
      check('Сохранить отдельным запуском','confirmDuplicate',duplicate.id,false)+'</div>':'')+
    launchColorFields(records,values)+section('Основное','<div class="launch-form-grid">'+input('Что запускаем','name',values.name,'text','maxlength="120" required')+
      catalogPicker(records,'products','product','Что продаём',[values.product||''],catalogEdit)+'</div>'+note('Что нового','note',values.note))+
    section('Расписание · МСК','<p class="muted">Для события на весь день оставьте время пустым.</p>'+
      rowsControl('stage',values.stages,(row,index)=>stageRow(eventTypes,row,index,Boolean(formData)),'Добавить событие')+
      '<p class="launch-sr-only" role="status" data-stage-announcement></p>')+
    details('В каких каналах запускаем',catalogPicker(records,'channels','channel','Каналы',values.channels,catalogEdit),true)+
    section('Аудитории и исключения','<div class="launch-audience-grid"><div><h3>Приоритет</h3>'+
      catalogPicker(records,'segments','priority','Приоритет',formData?.getAll('priority')??launchPriorities(draft),catalogEdit)+'</div>'+
      '<div><h3>Исключения</h3>'+catalogPicker(records,'segments','excluded','Исключения',exclusions,catalogEdit)+
      (converted.length?'<p class="notice">После сохранения исключения будут действовать для всего запуска: '+esc([...new Set(converted.map(row=>catalogName(store,'segments',row.segment)))].join(', '))+'.</p>':'')+'</div></div>')+
    (canEditTraffic?section('Бюджет и KPI',hidden('editTraffic','1')+trafficFields(state,records,accessState,traffic,owner)):'')+
    (owner?details('Доступ к запуску',hidden('editAccess','1')+accessFields(state,accessState,formData),Boolean(formData)):'')+
    `<div class="launch-conflict-area" data-conflicts>${warningMarkup(warning,ctx)}</div>`+hidden('warningKey',warning?.signature||'')+
    `<div class="launch-ack" data-ack${warning?.signature?'':' hidden'}>`+
    input('Причина сохранения с предупреждением','warningComment',values.warningComment,'text','maxlength="500"')+'</div>'+
    '<div class="launch-actions launch-save">'+button('Сохранить','save')+'</div></form></div>';
}
function accessFields(state,launch,retry) {
  const groups={hidden:'Скрыть запуск от выбранных пользователей',editors:'Редакторы запуска',trafficPeople:'Подрядчики по трафику',
    trafficManagers:'Ответственные за бюджет и KPI'};
  return '<div class="launch-form-grid">'+
    Object.entries(groups).map(([key,label])=>details(label,checkboxList(peopleOptions(state,launch[key],key==='trafficPeople'?trafficMember:
      key==='hidden'?person=>launchMember(person)&&!launchOwner(person):launchMember),retry?.getAll(key)??launch[key],key))).join('')+'</div>';
}

function trafficPanel(state,store,user,launch,path,preview,attempt) {
  const editable=canEditLaunchPlan(user,launch,'traffic')&&!preview;
  const values=attempt||launch.traffic;
  const fmt=value=>value===undefined||value===''?'':formatNumber.format(value);
  const allocations=values.allocations.filter(row=>editable||!row.person||row.person===user.id);
  const metrics=values.metrics.filter(row=>editable||!row.person||row.person===user.id);
  const properties=[['Бюджет',values.budget,values.currency],['Стоимость регистрации',values.cpl,values.currency],['Регистрации',values.registrations,'']];
  const person=id=>state.users.find(entry=>entry.id===id)?.name||'';
  const filled=(value)=>value!==undefined&&value!=='';
  const readout='<dl class="launch-plan">'+properties.filter(([,value])=>filled(value)).map(([label,value,unit])=>
    `<div><dt>${label}</dt><dd>${esc(fmt(value)+' '+unit)}</dd></div>`).join('')+'</dl>'+
    (allocations.length?'<h3>Распределение бюджета</h3><ul>'+allocations.map(row=>'<li>'+esc([catalogName(store,'channels',row.channel),person(row.person),fmt(row.amount)+' '+values.currency].filter(Boolean).join(' · '))+'</li>').join('')+'</ul>':'')+
    (metrics.length?'<h3>KPI и конверсии</h3><ul>'+metrics.map(row=>'<li>'+esc([row.name,row.from&&row.from+' → '+row.to,fmt(row.value)+' '+row.unit,person(row.person)].filter(Boolean).join(' · '))+'</li>').join('')+'</ul>':'')+
    (!properties.some(([,value])=>filled(value))&&!allocations.length&&!metrics.length?'<p class="muted">План по трафику пока не задан.</p>':'');
  if(!editable||canEditLaunch(user,launch)) return details('Бюджет и KPI',readout,true);
  const form=`<form method="post" action="${esc(path)}" id="traffic">${hidden('version',attempt?.version??launch.version)}`+
    trafficFields(state,store,launch,values)+button('Сохранить план трафика','traffic')+'</form>';
  return details('Бюджет и KPI',readout+details('Редактировать показатели',form,Boolean(attempt)),true);
}
function trafficFields(state,store,launch,values,assigning=false) {
  const team=peopleOptions(state,launch.trafficPeople,entry=>assigning?trafficMember(entry):launch.trafficPeople.includes(entry.id));
  const teamFor=person=>[['','Общий'],...team,...(person&&!team.some(([id])=>id===person)?
    [[person,(state.users.find(entry=>entry.id===person)?.name||'Подрядчик')+' (доступ снят)']]:[])];
  const allocation=(row,index)=>{
    const key=rowFields('allocation',index);
    return rowTemplate('allocation','<div class="launch-form-grid">'+select('Канал',key('channel'),catalogOptions(store,'channels',[row.channel],'—'),row.channel)+
      select('Подрядчик',key('person'),teamFor(row.person),row.person)+input('Сумма',key('amount'),row.amount,'text','inputmode="decimal"')+'</div>');
  };
  const metric=(row,index)=>{
    const key=rowFields('metric',index);
    return rowTemplate('metric','<div class="launch-form-grid">'+input('Название KPI',key('name'),row.name)+input('Значение',key('value'),row.value,'text','inputmode="decimal"')+
      input('Единица',key('unit'),row.unit)+select('Подрядчик',key('person'),teamFor(row.person),row.person)+input('Из этапа',key('from'),row.from)+input('В этап',key('to'),row.to)+'</div>');
  };
  return '<div class="launch-form-grid">'+
    input('Валюта','currency',values.currency,'text','maxlength="3" required')+input('Общий бюджет','budget',values.budget,'text','inputmode="decimal"')+
    input('Цена регистрации','cpl',values.cpl,'text','inputmode="decimal"')+input('План регистраций','registrations',values.registrations,'text','inputmode="numeric"')+'</div>'+
    rowsControl('allocation',values.allocations,allocation,'Добавить строку бюджета')+
    rowsControl('metric',values.metrics,metric,'Добавить KPI');
}

function eventRows(launch,stages,requestedEvent) {
  const selected=stages.find(stage=>stage.id===requestedEvent);
  const unavailable=requestedEvent&&!selected?notice('Событие недоступно. Ниже расписание запуска.') : '';
  if(!stages.length) return unavailable+'<p class="muted">Расписание пока не заполнено.</p>';
  return unavailable+'<ol class="launch-timeline">'+stages.map(stage=>`<li data-stage-id="${esc(stage.id)}"${stage===selected?' data-open-event tabindex="-1"':''}><strong>${esc(stage.title)}</strong>`+
    (stage.label&&stage.typeLabel!==stage.title?`<small>${esc(stage.typeLabel)}</small>`:'')+`<span>${esc(stage.start?
    day(stage.start)+(stage.time?' · '+stage.time+' МСК':' · Весь день'):'Дата уточняется')}</span>`+
    (stage.note?`<p>${esc(stage.note)}</p>`:'')+
    `<button type="button" class="secondary launch-event-copy" data-copy-event="${esc(eventLink(launch,stage))}" title="Скопировать ссылку" aria-label="Скопировать ссылку на событие «${esc(stage.title)}»">${svgIcon('link')}</button>`+
    '<small class="launch-event-copy-status" role="status" data-event-copy-status></small></li>').join('')+'</ol>';
}
function audienceRows(launch,store) {
  const priorities=launchPriorities(launch);
  const exclusions=[...new Set(launch.exclusions.map(row=>row.segment))];
  if(!priorities.length&&!exclusions.length) return '';
  const rows=items=>items.map(id=>'<li>'+esc(catalogName(store,'segments',id))+'</li>').join('');
  return details('Аудитории и исключения',(priorities.length?'<h3>Приоритет</h3><ul>'+rows(priorities)+'</ul>':'')+
    (exclusions.length?'<h3>Исключения</h3><ul>'+rows(exclusions)+'</ul>':''));
}
function card(state,store,user,launch,ctx,preview,attempt,requestedEvent) {
  const editor=canEditLaunch(user,launch)&&!preview;
  const path=launchLink(launch.id,ctx);
  const channelItems=[...referencedChannels(launch)].map(id=>catalogById(store,'channels',id)).filter(Boolean);
  const schedule=displayStages(launch,new Map(launchEventTypes(store)));
  const now=launchToday()+'T'+moscowClock.format();
  const next=schedule.slice().sort(compareStageDates).find(stage=>stage.start&&
    (stage.end||stage.start)+'T'+((stage.end?stage.endTime:stage.time)||'23:59')>=now);
  function planAttempt(plan) {
    if(attempt?.data?.get('action')!==plan||!canEditLaunchPlan(user,launch,plan)) return undefined;
    try {return {...readLaunchPlan(attempt.data,plan),version:attempt.data.get('version')};}
    catch {return undefined;}
  }
  return '<div class="launch-workspace"><div class="launch-context">'+calendarView(store,user,ctx,launch.id)+'</div>'+
    `<aside class="launch-card-panel" aria-label="Карточка запуска"><div class="launch-card-nav">${link('← К календарю',address(root,ctx))}`+
    (editor?'<div class="launch-actions">'+link('Редактировать',launchLink(launch.id,ctx,{edit:'1'}),'button secondary')+
      '<button class="launch-delete-icon" type="button" data-delete-open aria-label="Удалить запуск" title="Удалить запуск">'+svgIcon('trash')+'</button></div>':'')+'</div>'+notice(attempt?.message)+
    (editor?`<dialog class="launch-delete-dialog" data-delete-dialog><form method="post" action="${esc(path)}">`+hidden('version',launch.version)+
      `<h2>Удалить запуск?</h2><p>${esc(launch.name)}</p><div class="launch-actions"><button type="button" class="secondary" data-delete-cancel>Отмена</button>`+
      '<button class="launch-delete-confirm" name="action" value="delete">Удалить</button></div></form></dialog>':'')+
    `<h1>${esc(launch.name)}</h1><p class="muted">${esc(catalogName(store,'products',launch.product))}</p>`+
    (next?`<p class="launch-next"><strong>Ближайший этап</strong> ${esc(next.title)} · ${esc(day(next.start))}</p>`:'')+
    (launch.note?section('Что нового',`<p class="launch-prewrap">${esc(launch.note)}</p>`):'')+section('Расписание · МСК',eventRows(launch,schedule,requestedEvent))+
    (channelItems.length?details('В каких каналах запускаем','<ul>'+channelItems.map(channel=>'<li>'+external(channel.name,channel.url)+'</li>').join('')+'</ul>',true):'')+
    audienceRows(launch,store)+(editor?warningMarkup(launchConflicts(store,launch,user),ctx):'')+
    (!preview&&canViewLaunchPlan(user,launch,'traffic')?trafficPanel(state,store,user,launch,path,preview,planAttempt('traffic')):'')+'</aside></div>';
}

function launchMarkup(state,user,query,{launch,newLaunch=false,preview=false,attempt}={}) {
  const store=launchData(state),ctx=context(query);
  if(newLaunch||launch&&query.get('edit')==='1'&&!preview&&canEditLaunch(user,launch)) return editPage(state,store,user,launch,ctx,attempt);
  if(!launch) return calendarView(store,user,ctx);
  return card(state,store,user,launch,ctx,preview,attempt,query.get('event'));
}

const catalogTabs={events:'Конструктор событий',products:'Продукты',channels:'Каналы',segments:'Сегменты',history:'История касаний',permissions:'Доступ',records:'Проверка записей'};
const colors=[['#7c3aed','Фиолетовый'],['#2264bc','Синий'],['#14734e','Зелёный'],['#096b76','Бирюзовый'],['#a34e14','Оранжевый'],['#a23b60','Розовый']];
const colorSwatches=color=>colors.map(([value,name])=>`<button type="button" class="launch-color-swatch" data-color-swatch="${value}" data-launch-color="${value}" title="${name}" aria-label="${name}" aria-pressed="${value===color}"><span aria-hidden="true">✓</span></button>`).join('');
const colorExample=(name,color)=>`<div class="launch-band launch-color-example${color==='#7c3aed'?' launch-band-violet':''}" data-color-example data-launch-color="${esc(color)}">${esc(name)}</div>`;
function launchColorFields(store,launch) {
  const manual=/^#[0-9a-f]{6}$/.test(launch.cardColor)?launch.cardColor:'';
  const color=launchCalendarColor(store,{...launch,cardColor:manual});
  return '<fieldset class="launch-product-color launch-card-color" data-card-color><legend>Цвет карточки</legend>'+hidden('cardColor',manual)+
    '<div class="launch-color-palette">'+colorSwatches(manual)+
    `<label class="launch-custom-color">Свой цвет<input type="color" data-color-picker value="${color||'#54677f'}"></label>`+
    `<button type="button" class="secondary" data-color-reset aria-pressed="${!manual}">Использовать цвет продукта</button></div>`+
    colorExample(launch.name||'Карточка запуска',color)+'</fieldset>';
}
function colorFields(store,item) {
  const color=productCalendarColor(store,item);
  return '<fieldset class="launch-product-color" data-product-color><legend>Цвет в календаре</legend>'+
    '<div class="launch-color-palette">'+colorSwatches(color)+
    '<button type="button" class="secondary" data-color-reset>Нейтральный</button></div>'+
    '<div class="launch-form-grid">'+input('Код цвета','color',color,'text','placeholder="#7C3AED" pattern="#[0-9A-Fa-f]{6}" maxlength="7"')+
    `<label>Свой цвет<input type="color" data-color-picker value="${color||'#54677f'}"></label></div>`+
    colorExample(item.name||'Название продукта',color)+'</fieldset>';
}
function catalogForm(store,kind,item={}) {
  return `<form method="post" action="${catalogUrl}">${hidden('kind',kind)}${hidden('id',item.id??'')}<div class="launch-form-grid">`+
    input('Название','name',item.name,'text','maxlength="120" required')+
    (kind==='channels'?input('Ссылка','url',item.url,'url','maxlength="600" required'):input('Источник или идентификатор','source',item.source,'text','maxlength="240"'))+
    (kind==='segments'?input('ID группы GetCourse','externalId',item.externalId,'text','maxlength="120"')+
      input('Минимальная пауза, дней','pauseDays',item.pauseDays??14,'number','min="0" max="365"'):'')+'</div>'+
    (kind==='segments'?note('Правило включения в сегмент','rule',item.rule):'')+(kind==='products'?colorFields(store,item):'')+
    button(item.id?'Сохранить':'Добавить','catalog-save')+'</form>';
}
const catalogEntryAction=(action,label,fields)=>`<form method="post" action="${catalogUrl}">`+
  Object.entries(fields).map(([key,value])=>hidden(key,value)).join('')+button(label,action,'secondary')+'</form>';
function relationsView(store) {
  const options=catalogOptions(store,'segments',[],'Выберите сегмент');
  return section('Связи между сегментами',`<form method="post" action="${catalogUrl}"><div class="launch-form-grid">`+
    select('Первый сегмент','first',options)+select('Второй сегмент','second',options)+select('Связь','type',[['overlap','Пересекаются'],['same','Совпадают']])+
    input('Основание','reason',undefined,'text','maxlength="240" required')+'</div>'+button('Сохранить связь','relation-save')+'</form>'+
    (store.relations.length?'<ul class="launch-catalog-list">'+store.relations.map(row=>'<li><p><strong>'+esc(catalogName(store,'segments',row.first)+' ↔ '+catalogName(store,'segments',row.second))+
      '</strong> · '+esc((row.type==='same'?'Совпадают':'Пересекаются')+' · '+row.reason)+'</p>'+
      catalogEntryAction('relation-remove','Убрать связь',{id:row.id})+'</li>').join('')+'</ul>':'<p class="muted">Связи пока не настроены.</p>'));
}
function historyForm(store,candidate='',item={}) {
  return `<form method="post" action="${catalogUrl}">${hidden('candidate',candidate)}${hidden('id',item.id??'')}<div class="launch-form-grid">`+
    select('Сегмент','segment',catalogOptions(store,'segments',[item.segment],'Выберите сегмент'),item.segment)+select('Канал','channel',catalogOptions(store,'channels',[item.channel],'—'),item.channel)+
    input('Дата начала','start',item.start,'date','required')+input('Дата окончания','end',item.end,'date','data-date-start="start"')+
    input('Источник фактических дат','source',item.source,'text','maxlength="240" required')+'</div>'+check('Подтверждаю фактическое касание','confirm','1',Boolean(item.id))+
    button('Сохранить касание','history-save')+'</form>';
}
function historyView(store) {
  const confirmed=store.history.filter(item=>!item.revokedAt).reverse();
  const candidates=historyCandidates.map(item=>details(item.name+' · '+item.dates,
    `<p>${esc(item.proof)} Группы для сверки · ${esc(item.groups)}.</p>`+historyForm(store,item.id)));
  return section('Кандидаты из GetCourse','<p class="muted">Заказы за 4 сентября – 4 декабря 2026 года. В загрузку аудитории входят подтверждённые касания.</p>'+candidates.join(''))+
    details('Добавить касание вручную',historyForm(store),false)+section('Подтверждённые касания',confirmed.length?
      '<ul class="launch-catalog-list">'+confirmed.map(item=>{
        const candidate=historyCandidates.find(row=>row.id===item.candidate);
        return '<li><p><strong>'+esc(catalogName(store,'segments',item.segment))+'</strong> · '+esc(span(item.start,item.end))+'<br>'+esc(
          [candidate?.name,catalogName(store,'channels',item.channel),item.source].filter(Boolean).join(' · '))+'</p>'+
          details('Редактировать касание',historyForm(store,item.candidate,item))+
          catalogEntryAction('history-remove','Отозвать подтверждение',{id:item.id})+'</li>';
      }).join('')+'</ul>':'<p class="muted">Подтверждённых записей пока нет.</p>');
}
function coverage(store,item) {
  const load=segmentLoad(store,item);
  return '<p>'+esc([load.activeUntil?'Сейчас занят до '+day(load.activeUntil):'',load.next?'Ближайшее касание '+day(load.next):'',
    load.last?'Последнее '+day(load.last)+' · '+load.days+' дн. назад · запусков за 90 дней: '+load.recentCount:'История пока не подтверждена'].filter(Boolean).join(' · '))+'</p>';
}
function reviewRecords(store,user) {
  const deleted=store.launches.filter(item=>item.deletedAt);
  const descriptions=launch=>{
    const dates=launchPeriod(launch);
    return [catalogName(store,'products',launch.product),dates&&span(dates.start,dates.end),launch.stages.length+' событий'].filter(Boolean).join(' · ');
  };
  const candidates=store.launches.filter(item=>item.status==='draft'&&!item.deletedAt).map(item=>{
    const copies=possibleLaunchDuplicates(store,user,item);
    return '<li><p>'+link(item.name,root+item.id+'/?edit=1')+' · '+esc(descriptions(item))+'</p>'+
      (copies.length?'<p>Совпадения в календаре: '+copies.map(copy=>link(copy.name,root+copy.id+'/')).join(', ')+'</p>':'')+'</li>';
  });
  const seen=new Set();
  const parallels=[];
  for(const item of store.launches.filter(activeLaunch)) {
    if(seen.has(item.id)) continue;
    const copies=possibleLaunchDuplicates(store,user,item);
    if(!copies.length) continue;
    const group=[item,...copies];
    group.forEach(launch=>seen.add(launch.id));
    parallels.push('<li><p>'+esc(item.name+' · '+descriptions(item))+'</p>'+group.map((launch,index)=>
      '<p>'+link('Карточка '+(index+1),root+launch.id+'/')+' · '+esc(launch.id)+'</p>').join('')+'</li>');
  }
  const list=(items,empty)=>items.length?'<ul class="launch-catalog-list">'+items.join('')+'</ul>':'<p class="muted">'+empty+'</p>';
  return section('Похожие активные запуски',list(parallels,'Совпадений по названию, продукту и датам нет.'))+
    section('Старые записи для завершения',list(candidates,'Записей для завершения нет.'))+
    section('Удалённые запуски',list(deleted.map(item=>'<li><p><strong>'+esc(item.name)+'</strong> · '+esc(descriptions(item))+'</p>'+
      catalogEntryAction('restore-launch','Восстановить',{id:item.id})+'</li>'),'Удалённых записей нет.'));
}
function eventConstructor(store,retry) {
  const active=retry?.get('action')==='event-type-save'?retry.get('id')??'':null;
  const form=(id,name)=>`<form method="post" action="${catalogUrl}?tab=events">${hidden('id',id)}`+
    input('Название типа','name',active===id?retry.get('name'):name,'text','maxlength="120" required')+
    '<div class="launch-actions">'+button('Сохранить','event-type-save')+
    '<a class="button secondary" href="'+catalogUrl+'?tab=events">Отмена</a></div></form>';
  return details('Добавить тип',form('',''),active==='')+launchEventTypes(store).map(([id,name])=>details(name,form(id,name),active===id)).join('');
}
function catalogMarkup(state,user,query,error='',retry) {
  const store=launchData(state),tab=query.get('tab')||'segments';
  const tabAllowed=key=>!['events','permissions','records'].includes(key)||launchOwner(user);
  const active=Object.hasOwn(catalogTabs,tab)&&tabAllowed(tab)?tab:'segments';
  const tabs='<nav class="launch-catalog-tabs" aria-label="Справочники">'+Object.entries(catalogTabs).filter(([key])=>tabAllowed(key))
    .map(([key,label])=>link(label,address(catalogUrl,{tab:key}),'',active===key?'aria-current="page"':'')).join('')+'</nav>';
  let body;
  if(active==='history') body=historyView(store);
  else if(active==='records') body=reviewRecords(store,user);
  else if(active==='events') body=eventConstructor(store,retry);
  else if(active==='permissions') body=section('Редакторы справочников',`<form method="post" action="${catalogUrl}">`+
    checkboxList(peopleOptions(state,[],person=>launchMember(person)&&!launchOwner(person)),state.users.filter(person=>audienceManager(store,person)).map(person=>person.id),'manager')+
    button('Сохранить права','catalog-permissions')+'</form>');
  else body=details('Добавить запись',catalogForm(store,active),!store[active].length)+
    (store[active].length?store[active].slice().sort((a,b)=>a.name.localeCompare(b.name,'ru')).map(item=>details(item.name+(item.archived?' · В архиве':''),
      (active==='segments'?coverage(store,item):'')+catalogForm(store,active,item)+
      catalogEntryAction('catalog-archive',item.archived?'Восстановить':'В архив',{kind:active,id:item.id}))).join(''):'')+
    (active==='segments'?relationsView(store):'');
  return '<div class="launch-catalog"><div class="launch-topline"><h1>Справочники запусков</h1>'+link('К календарю',root,'button secondary')+'</div>'+
    notice(error)+tabs+body+'</div>';
}
return {launchLocation,warningMarkup,launchMarkup,catalogMarkup};
})();

const {audienceManager,canViewLaunch,launchById,launchData,LaunchError,launchMember,launchOwner,updateLaunch,updateLaunchCatalog}=calendarDomain;
const {catalogMarkup,launchLocation,launchMarkup,warningMarkup}=calendarView;
const launchBrowserScript = "(() => {\n  const form=document.querySelector('[data-launch-form]');\n  let request=null;\n  let timer;\n  let drag=null;\n  let scrollFrame=0;\n  const stageSelector='[data-row-set=\"stage\"]';\n  const stageRows=list=>[...list.children].filter(row=>row.matches(stageSelector));\n  const stageField=(row,key)=>row.querySelector(`[name$=\".${key}\"]`);\n  const colorPattern=/^#[0-9a-f]{6}$/i;\n  const dateFormat=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'});\n\n  function paint(element,color) {\n    element.classList.toggle('launch-band-violet',color.toLowerCase()==='#7c3aed');\n    if(!colorPattern.test(color)) {\n      element.style.removeProperty('--launch-product-color');\n      element.style.removeProperty('--launch-product-text');\n      return;\n    }\n    const linear=[1,3,5].map(index=>parseInt(color.slice(index,index+2),16)/255)\n      .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);\n    const luminance=linear[0]*.2126+linear[1]*.7152+linear[2]*.0722;\n    element.style.setProperty('--launch-product-color',color);\n    element.style.setProperty('--launch-product-text',luminance>.179?'#000':'#fff');\n  }\n  document.querySelectorAll('[data-launch-color]').forEach(element=>paint(element,element.dataset.launchColor));\n\n  const linkedEvent=document.querySelector('[data-open-event]');\n  if(linkedEvent) {\n    linkedEvent.focus({preventScroll:true});\n    linkedEvent.scrollIntoView({block:'center'});\n  }\n  for(const button of document.querySelectorAll('[data-copy-event]')) {\n    button.addEventListener('click',async()=>{\n      const url=new URL(button.dataset.copyEvent,location.origin).href;\n      const row=button.closest('[data-stage-id]');\n      const status=row.querySelector('[data-event-copy-status]');\n      status.textContent='';\n      try {\n        await navigator.clipboard.writeText(url);\n        row.querySelector('[data-event-copy-field]')?.remove();\n        status.textContent='Ссылка скопирована.';\n      } catch {\n        let field=row.querySelector('[data-event-copy-field]');\n        if(!field) {\n          field=document.createElement('input');\n          field.type='url';\n          field.readOnly=true;\n          field.dataset.eventCopyField='';\n          field.setAttribute('aria-label','Ссылка на событие');\n          row.append(field);\n        }\n        field.value=url;\n        field.focus();\n        field.select();\n        status.textContent='Скопируйте выделенную ссылку.';\n      }\n    });\n  }\n\n  function updateColor(group,raw,selection=raw) {\n    const color=raw.toLowerCase();\n    const valid=colorPattern.test(color);\n    const picker=group.querySelector('[data-color-picker]');\n    picker.value=valid?color:'#54677f';\n    group.querySelectorAll('[data-color-swatch]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.colorSwatch===selection)));\n    paint(group.querySelector('[data-color-example]'),valid?color:'');\n  }\n  document.querySelectorAll('[data-product-color]').forEach(group=>{\n    const color=group.querySelector('[name=\"color\"]');\n    const name=group.closest('form').querySelector('[name=\"name\"]');\n    group.addEventListener('input',event=>{\n      if(event.target.matches('[data-color-picker]')) color.value=event.target.value;\n      updateColor(group,color.value);\n    });\n    group.addEventListener('click',event=>{\n      const button=event.target.closest('[data-color-swatch],[data-color-reset]');\n      if(!button) return;\n      color.value=button.dataset.colorSwatch||'';\n      updateColor(group,color.value);\n    });\n    name.addEventListener('input',()=>{group.querySelector('[data-color-example]').textContent=name.value.trim()||'Название продукта';});\n  });\n  const cardColors=form?.querySelector('[data-card-color]');\n  function refreshCardColor() {\n    if(!cardColors) return;\n    const manual=cardColors.querySelector('[name=\"cardColor\"]').value;\n    const product=form.elements.product.value;\n    const products=form.querySelector('[data-catalog-picker=\"products\"] [data-inline-target]').options;\n    const defaultColor=[...products].find(option=>option.value===product)?.dataset.color||'';\n    updateColor(cardColors,manual||defaultColor,manual);\n    cardColors.querySelector('[data-color-reset]').setAttribute('aria-pressed',String(!manual));\n    cardColors.querySelector('[data-color-example]').textContent=form.elements.name.value.trim()||'Карточка запуска';\n  }\n  cardColors?.addEventListener('click',event=>{\n    const button=event.target.closest('[data-color-swatch],[data-color-reset]');\n    if(!button) return;\n    cardColors.querySelector('[name=\"cardColor\"]').value=button.dataset.colorSwatch||'';\n    refreshCardColor();\n  });\n  cardColors?.addEventListener('input',event=>{\n    if(!event.target.matches('[data-color-picker]')) return;\n    cardColors.querySelector('[name=\"cardColor\"]').value=event.target.value;\n    refreshCardColor();\n  });\n\n  const dateDialog=document.createElement('dialog');\n  dateDialog.className='launch-date-picker';\n  dateDialog.setAttribute('aria-labelledby','launch-date-dialog-label');\n  dateDialog.innerHTML=`<h2 id=\"launch-date-dialog-label\"></h2>\n    <div class=\"launch-date-navigation\"><button type=\"button\" class=\"secondary\" data-date-prev aria-label=\"Предыдущий месяц\">‹</button>\n    <strong data-date-month aria-live=\"polite\"></strong><button type=\"button\" class=\"secondary\" data-date-next aria-label=\"Следующий месяц\">›</button></div>\n    <div class=\"launch-date-week\" aria-hidden=\"true\"><span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span>Сб</span><span>Вс</span></div>\n    <div class=\"launch-date-days\" data-date-days></div>\n    <div class=\"launch-actions\"><button type=\"button\" class=\"secondary\" data-date-clear>Очистить</button>\n    <button type=\"button\" class=\"secondary\" data-date-close>Отмена</button></div>`;\n  const dateToday=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'});\n  const monthFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',month:'long',year:'numeric'});\n  const fullDateFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'});\n  const firstMonth='2000-01',lastMonth='2099-12';\n  const dateObj=value=>new Date(value+'T12:00:00Z');\n  const dateKey=date=>date.toISOString().slice(0,10);\n  const validMonth=value=>value>=firstMonth&&value<=lastMonth;\n  let dateField,shownMonth;\n\n  function renderDateMonth(focusDay) {\n    const start=dateObj(shownMonth+'-01');\n    const monthDays=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();\n    const days=dateDialog.querySelector('[data-date-days]');\n    const today=dateToday.format();\n    dateDialog.querySelector('[data-date-month]').textContent=monthFormat.format(start);\n    dateDialog.querySelector('[data-date-prev]').disabled=shownMonth<=firstMonth;\n    dateDialog.querySelector('[data-date-next]').disabled=shownMonth>=lastMonth;\n    days.replaceChildren();\n    for(let day=1;day<=monthDays;day++) {\n      const current=dateObj(shownMonth+'-'+String(day).padStart(2,'0'));\n      const key=dateKey(current);\n      const button=document.createElement('button');\n      button.type='button';\n      button.dataset.dateValue=key;\n      button.textContent=day;\n      button.setAttribute('aria-label',fullDateFormat.format(current));\n      button.setAttribute('aria-pressed',String(key===dateField.value));\n      if(key===today) button.setAttribute('aria-current','date');\n      if(day===1) button.style.gridColumnStart=(current.getUTCDay()+6)%7+1;\n      button.disabled=Boolean(dateField.min&&key<dateField.min);\n      days.append(button);\n    }\n    if(focusDay) (days.querySelector(`[data-date-value=\"${focusDay}\"]:enabled`)||days.querySelector('button:enabled')||\n      dateDialog.querySelector('[data-date-next]:enabled,[data-date-close]')).focus();\n  }\n\n  function dateTrigger(field) {return field.parentElement.querySelector('.launch-date-button');}\n  function openDatePicker(field) {\n    dateField=field;\n    const today=dateToday.format();\n    const base=field.value||field.min||today;\n    const month=base.slice(0,7);\n    shownMonth=validMonth(month)?month:today.slice(0,7);\n    dateDialog.querySelector('h2').textContent=field.getAttribute('aria-label');\n    dateDialog.querySelector('[data-date-clear]').hidden=field.required||!field.value;\n    dateDialog.showModal();\n    renderDateMonth(base);\n  }\n\n  function chooseDate(value) {\n    dateField.value=value;\n    for(const name of ['input','change']) dateField.dispatchEvent(new Event(name,{bubbles:true}));\n    dateDialog.close();\n  }\n\n  function wireDateFields(container) {\n    if(typeof dateDialog.showModal!=='function') return;\n    for(const field of container.querySelectorAll('.launch-date-control input[type=\"date\"]')) {\n      const area=field.parentElement;\n      const control=document.createElement('button');\n      control.type='button';\n      control.className='launch-date-button secondary';\n      control.setAttribute('aria-haspopup','dialog');\n      control.innerHTML='<span></span><svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" aria-hidden=\"true\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M8 3v4m8-4v4M3 10h18\"/></svg>';\n      const error=document.createElement('small');\n      error.className='launch-date-error';\n      error.setAttribute('role','alert');\n      const label=field.getAttribute('aria-label');\n      const start=field.dataset.dateStart?field.form.elements[field.dataset.dateStart]:null;\n      const text=control.querySelector('span');\n      const refresh=()=>{\n        if(start) field.min=start.value;\n        text.textContent=field.value?fullDateFormat.format(dateObj(field.value)):'Выбрать дату';\n        control.setAttribute('aria-label',label+', '+text.textContent);\n        control.removeAttribute('aria-invalid');\n        error.hidden=true;\n      };\n      refresh();\n      field.addEventListener('input',refresh);\n      start?.addEventListener('input',refresh);\n      field.addEventListener('invalid',event=>{\n        event.preventDefault();\n        error.textContent=field.validity.rangeUnderflow?'Дата окончания должна быть не раньше начала.':'Выберите дату.';\n        control.setAttribute('aria-invalid','true');\n        error.hidden=false;\n        if(!document.activeElement?.matches('[aria-invalid=\"true\"]')) control.focus();\n      });\n      control.addEventListener('click',()=>openDatePicker(field));\n      area.firstElementChild.addEventListener('click',()=>openDatePicker(field));\n      field.hidden=true;\n      area.append(control,error);\n    }\n  }\n\n  dateDialog.addEventListener('click',event=>{\n    if(event.target===dateDialog||event.target.closest('[data-date-close]')) {dateDialog.close();return;}\n    if(event.target.closest('[data-date-clear]')) {chooseDate('');return;}\n    const selected=event.target.closest('[data-date-value]');\n    if(selected) {chooseDate(selected.dataset.dateValue);return;}\n    const direction=event.target.closest('[data-date-prev]')?-1:event.target.closest('[data-date-next]')?1:0;\n    if(direction) {\n      const next=dateObj(shownMonth+'-01');\n      next.setUTCMonth(next.getUTCMonth()+direction);\n      shownMonth=dateKey(next).slice(0,7);\n      renderDateMonth();\n      if(document.activeElement.disabled) dateDialog.querySelector('button:enabled').focus();\n    }\n  });\n  dateDialog.addEventListener('keydown',event=>{\n    const key=event.target.dataset.dateValue;\n    const shift={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];\n    if(!key||!shift) return;\n    event.preventDefault();\n    const target=dateObj(key);\n    target.setUTCDate(target.getUTCDate()+shift);\n    const date=dateKey(target),month=date.slice(0,7);\n    if(!validMonth(month)||dateField.min&&date<dateField.min) return;\n    if(month!==shownMonth) {shownMonth=month;renderDateMonth(date);}\n    else dateDialog.querySelector(`[data-date-value=\"${date}\"]`).focus();\n  });\n  dateDialog.addEventListener('close',()=>dateTrigger(dateField)?.focus());\n  document.body.append(dateDialog);\n  wireDateFields(document);\n\n  const markerPanel=document.createElement('div');\n  markerPanel.className='launch-marker-popover';\n  markerPanel.hidden=true;\n  markerPanel.setAttribute('role','status');\n  document.body.append(markerPanel);\n  let markerAnchor=null;\n  function closeMarker(restoreFocus=false) {\n    markerAnchor?.setAttribute('aria-expanded','false');\n    if(restoreFocus) markerAnchor?.focus();\n    markerAnchor=null;\n    markerPanel.hidden=true;\n  }\n  function showMarker(anchor) {\n    if(markerAnchor===anchor) {closeMarker();return;}\n    closeMarker();\n    const template=anchor.parentElement.querySelector('template');\n    markerPanel.replaceChildren(template.content.cloneNode(true));\n    markerAnchor=anchor;\n    anchor.setAttribute('aria-expanded','true');\n    markerPanel.hidden=false;\n    const rect=anchor.getBoundingClientRect();\n    const panel=markerPanel.getBoundingClientRect();\n    markerPanel.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-panel.width-8))+'px';\n    markerPanel.style.top=(rect.bottom+panel.height+12<window.innerHeight?rect.bottom+5:Math.max(8,rect.top-panel.height-5))+'px';\n  }\n  document.addEventListener('keydown',event=>{\n    if(event.key==='Escape'&&markerAnchor) {event.preventDefault();closeMarker(true);}\n  });\n  window.addEventListener('resize',()=>closeMarker());\n  document.addEventListener('scroll',()=>closeMarker(),true);\n\n  function inlineError(panel,message) {\n    const error=panel.querySelector('[data-inline-error]');\n    error.textContent=message;\n    error.hidden=!message;\n  }\n  function fillInline(picker,editing) {\n    const panel=picker.querySelector('[data-inline-panel]');\n    const target=picker.querySelector('[data-inline-target]');\n    panel.dataset.mode=editing?'edit':'add';\n    picker.querySelector('[data-inline-target-label]').hidden=!editing;\n    picker.querySelector('[data-inline-shared]').hidden=!editing;\n    const item=editing?target.selectedOptions[0]:null;\n    panel.querySelector('[data-inline-name]').value=item?.dataset.name||'';\n    const website=panel.querySelector('[data-inline-url]');\n    const color=panel.querySelector('[data-inline-color]');\n    if(website) website.value=item?.dataset.url||'';\n    if(color) color.value=item?.dataset.color||'';\n    inlineError(panel,'');\n  }\n  function openInline(picker,editing) {\n    const panel=picker.querySelector('[data-inline-panel]');\n    const target=picker.querySelector('[data-inline-target]');\n    if(editing) {\n      const field=picker.dataset.pickerField;\n      const selected=picker.querySelector(`select[name=\"${field}\"],input[name=\"${field}\"]:checked`);\n      if(selected?.value) target.value=selected.value;\n      if(!target.value) target.selectedIndex=0;\n    }\n    fillInline(picker,editing);\n    panel.hidden=false;\n    if(editing&&!target.value) inlineError(panel,'В справочнике пока нет записей.');\n    panel.querySelector('[data-inline-name]').focus();\n  }\n  function setOption(select,key,name,metadata) {\n    let option=[...select.options].find(item=>item.value===key);\n    if(!option) {\n      option=new Option(name,key);\n      select.add(option);\n    }\n    option.textContent=name;\n    if(metadata) Object.assign(option.dataset,metadata);\n  }\n  function syncCatalog(kind,entry,source,selectNew) {\n    for(const picker of form.querySelectorAll(`[data-catalog-picker=\"${kind}\"]`)) {\n      const target=picker.querySelector('[data-inline-target]');\n      setOption(target,entry.key,entry.name,{name:entry.name,url:entry.url,color:entry.color});\n      const field=picker.dataset.pickerField;\n      if(kind==='products') {\n        const select=picker.querySelector('select[name=\"product\"]');\n        setOption(select,entry.key,entry.name);\n        if(selectNew&&picker===source) select.value=entry.key;\n        continue;\n      }\n      const box=picker.querySelector('[data-picker-items]');\n      let existing=[...box.querySelectorAll('input[type=\"checkbox\"]')].find(input=>input.value===entry.key);\n      if(!existing) {\n        const label=document.createElement('label');\n        label.className='launch-check';\n        existing=document.createElement('input');\n        existing.type='checkbox';existing.name=field;existing.value=entry.key;\n        label.append(existing,document.createTextNode(entry.name));\n        box.append(label);\n      } else {\n        const label=existing.parentElement;\n        label.replaceChildren(existing,document.createTextNode(entry.name));\n      }\n      if(selectNew&&picker===source) existing.checked=true;\n    }\n    if(kind==='channels') {\n      const selectors=[...form.querySelectorAll('select[name$=\".channel\"]')];\n      for(const template of form.querySelectorAll('template')) selectors.push(...template.content.querySelectorAll('select[name$=\".channel\"]'));\n      for(const select of selectors) setOption(select,entry.key,entry.name);\n    }\n  }\n  function filterPicker(picker) {\n    const term=picker.querySelector('[data-picker-search]')?.value.trim().toLocaleLowerCase('ru');\n    for(const label of picker.querySelectorAll('[data-picker-items] label')) {\n      label.hidden=Boolean(term)&&!label.querySelector('input').checked&&!label.textContent.toLocaleLowerCase('ru').includes(term);\n    }\n  }\n  function applyInline(picker) {\n    const panel=picker.querySelector('[data-inline-panel]');\n    const kind=picker.dataset.catalogPicker;\n    const target=panel.querySelector('[data-inline-target]');\n    const editing=panel.dataset.mode==='edit';\n    const name=panel.querySelector('[data-inline-name]').value.trim();\n    const urlField=panel.querySelector('[data-inline-url]');\n    const url=urlField?.value.trim()||'';\n    const color=panel.querySelector('[data-inline-color]')?.value.trim()||'';\n    if(!name) return inlineError(panel,'Введите название.');\n    if(kind==='channels'&&(!url||!/^https?:\\/\\//i.test(url)||!urlField.validity.valid)) return inlineError(panel,'Введите ссылку HTTP(S).');\n    if(kind==='products'&&color&&!colorPattern.test(color)) return inlineError(panel,'Введите цвет в формате #RRGGBB.');\n    if(editing&&!target.value) return inlineError(panel,'Выберите запись из справочника.');\n    const known=!editing&&[...target.options].find(item=>item.dataset.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'));\n    if(known&&kind==='channels'&&known.dataset.url!==new URL(url).href) return inlineError(panel,'Канал с таким названием уже есть. Укажите другое название или отредактируйте запись.');\n    const key=editing?target.value:known?known.value:'temp-'+crypto.randomUUID();\n    const entry={kind,key,id:key.startsWith('temp-')?'':key,name,url,color:color.toLowerCase()};\n    if(!known) {\n      const pending=form.querySelector('[data-inline-pending]');\n      let record=[...pending.children].find(row=>row.querySelector('[name$=\".key\"]').value===key);\n      const index=record?record.querySelector('input').name.split('.')[1]:pending.children.length;\n      if(!record) {record=document.createElement('div');record.dataset.inlineRecord='';pending.append(record);}\n      record.replaceChildren(...Object.entries(entry).map(([field,value])=>{\n        const input=document.createElement('input');\n        input.type='hidden';input.name=`inline.${index}.${field}`;input.value=value;\n        return input;\n      }));\n    } else {\n      entry.name=known.dataset.name;entry.url=known.dataset.url;entry.color=known.dataset.color;\n    }\n    syncCatalog(kind,entry,picker,!editing);\n    if(kind==='products') refreshCardColor();\n    for(const other of form.querySelectorAll(`[data-catalog-picker=\"${kind}\"]`)) filterPicker(other);\n    panel.hidden=true;\n    picker.querySelector(editing?'[data-inline-edit]':'[data-inline-add]').focus();\n    if(kind==='segments') scheduleCheck();\n  }\n\n  function stageSummary(row) {\n    const type=stageField(row,'type');\n    const typeLabel=type.selectedOptions[0]?.textContent||'Выберите тип';\n    const label=stageField(row,'label').value.trim();\n    const start=stageField(row,'start').value;\n    const time=stageField(row,'time').value;\n    row.querySelector('[data-stage-label]').textContent=label||typeLabel;\n    const subtype=row.querySelector('[data-stage-summary-type]');\n    subtype.textContent=typeLabel;\n    subtype.hidden=!label||label===typeLabel;\n    row.querySelector('[data-stage-date]').textContent=start?dateFormat.format(dateObj(start))+(time?' · '+time+' МСК':''):'Дата уточняется';\n    row.querySelector('[data-stage-handle]').setAttribute('aria-label','Переместить этап «'+(label||typeLabel)+'»');\n  }\n\n  function refreshStageOrder(list) {\n    const rows=stageRows(list);\n    rows.forEach((row,index)=>{\n      stageField(row,'position').value=index;\n      row.querySelector('[data-stage-move=\"-1\"]').disabled=index===0;\n      row.querySelector('[data-stage-move=\"1\"]').disabled=index===rows.length-1;\n    });\n  }\n\n  function moveStage(row,index,keyboard=false) {\n    const list=row.parentElement,rows=stageRows(list);\n    if(index<0||index>=rows.length||rows.indexOf(row)===index) return;\n    const rest=rows.filter(other=>other!==row);\n    list.insertBefore(row,rest[index]||null);\n    refreshStageOrder(list);\n    const label=row.querySelector('[data-stage-label]').textContent;\n    form.querySelector('[data-stage-announcement]').textContent=`${label}. Позиция ${index+1} из ${rows.length}.`;\n    if(keyboard) row.querySelector('[data-stage-handle]').focus();\n  }\n\n  function markDrop() {\n    drag?.target?.classList.remove('launch-stage-drop-before','launch-stage-drop-after');\n    if(!drag) return;\n    const over=document.elementFromPoint(drag.x,drag.y)?.closest(stageSelector);\n    drag.target=over?.parentElement===drag.row.parentElement&&over!==drag.row?over:null;\n    if(!drag.target) return;\n    const rect=drag.target.getBoundingClientRect();\n    drag.after=drag.y>=rect.top+rect.height/2;\n    drag.target.classList.add(drag.after?'launch-stage-drop-after':'launch-stage-drop-before');\n  }\n\n  function scrollDuringDrag() {\n    if(!drag?.moved) {scrollFrame=0;return;}\n    const edge=54;\n    const delta=drag.y<edge?-12:drag.y>window.innerHeight-edge?12:0;\n    if(delta) {window.scrollBy(0,delta);markDrop();}\n    scrollFrame=window.requestAnimationFrame(scrollDuringDrag);\n  }\n\n  function endDrag(event,drop) {\n    if(!drag||drag.pointer!==event.pointerId) return;\n    const {row,target,after}=drag;\n    target?.classList.remove('launch-stage-drop-before','launch-stage-drop-after');\n    row.classList.remove('launch-stage-dragging');\n    drag=null;\n    window.cancelAnimationFrame(scrollFrame);\n    scrollFrame=0;\n    if(drop&&target) {\n      const rest=stageRows(row.parentElement).filter(other=>other!==row);\n      moveStage(row,rest.indexOf(target)+(after?1:0));\n    }\n  }\n\n  form?.addEventListener('pointerdown',event=>{\n    const handle=event.target.closest('[data-stage-handle]');\n    if(!handle||event.button!==0||drag) return;\n    const row=handle.closest(stageSelector);\n    drag={row,pointer:event.pointerId,x:event.clientX,y:event.clientY,startY:event.clientY,target:null,moved:false};\n    handle.setPointerCapture(event.pointerId);\n  });\n  form?.addEventListener('pointermove',event=>{\n    if(!drag||drag.pointer!==event.pointerId) return;\n    drag.x=event.clientX;drag.y=event.clientY;\n    if(!drag.moved&&Math.abs(drag.startY-drag.y)<5) return;\n    drag.moved=true;\n    drag.row.classList.add('launch-stage-dragging');\n    markDrop();\n    if(!scrollFrame) scrollFrame=window.requestAnimationFrame(scrollDuringDrag);\n  });\n  form?.addEventListener('pointerup',event=>endDrag(event,true));\n  form?.addEventListener('pointercancel',event=>endDrag(event,false));\n  form?.addEventListener('lostpointercapture',event=>endDrag(event,false));\n  form?.addEventListener('keydown',event=>{\n    const handle=event.target.closest('[data-stage-handle]');\n    if(!handle||!['ArrowUp','ArrowDown'].includes(event.key)) return;\n    event.preventDefault();\n    const row=handle.closest(stageSelector);\n    const index=stageRows(row.parentElement).indexOf(row);\n    moveStage(row,index+(event.key==='ArrowUp'?-1:1),true);\n  });\n  const stages=form?.querySelector('[data-rows=\"stage\"] [data-row-list]');\n  if(stages) {\n    stageRows(stages).forEach(stageSummary);\n    refreshStageOrder(stages);\n  }\n\n  async function checkAudiences() {\n    const pending=new AbortController();\n    request=pending;\n    try {\n      const url=new URL(form.getAttribute('action'),location.href);\n      url.searchParams.set('check','1');\n      const body=new URLSearchParams(new FormData(form));\n      const response=await fetch(url,{method:'POST',body,signal:pending.signal});\n      if(!response.ok||request!==pending) return;\n      const result=await response.json();\n      if(request!==pending) return;\n      const warning=form.querySelector('[name=warningKey]');\n      if(warning.value!==result.signature) form.querySelector('[name=warningComment]').value='';\n      warning.value=result.signature;\n      form.querySelector('[data-conflicts]').innerHTML=result.html;\n      form.querySelector('[data-ack]').hidden=!result.signature;\n    } catch (error) {\n      if(error.name!=='AbortError') form.querySelector('[data-conflicts]').textContent='Предупреждения будут проверены при сохранении.';\n    }\n  }\n\n  function scheduleCheck() {\n    if(!form) return;\n    window.clearTimeout(timer);\n    request?.abort();\n    timer=window.setTimeout(checkAudiences,300);\n  }\n\n  document.addEventListener('click',event=>{\n    const marker=event.target.closest('[data-launch-marker]');\n    if(marker) {showMarker(marker);return;}\n    if(!markerPanel.contains(event.target)) closeMarker();\n    const deleteOpen=event.target.closest('[data-delete-open]');\n    if(deleteOpen) {deleteOpen.closest('.launch-card-panel').querySelector('[data-delete-dialog]').showModal();return;}\n    if(event.target.closest('[data-delete-cancel]')) {event.target.closest('dialog').close();return;}\n    const quick=event.target.closest('[data-inline-add],[data-inline-edit],[data-inline-apply],[data-inline-cancel]');\n    if(quick) {\n      const picker=quick.closest('[data-catalog-picker]');\n      if(quick.hasAttribute('data-inline-apply')) applyInline(picker);\n      else if(quick.hasAttribute('data-inline-cancel')) {\n        const panel=picker.querySelector('[data-inline-panel]');\n        const website=panel.querySelector('[data-inline-url]');\n        if(website) website.value='';\n        panel.hidden=true;\n        picker.querySelector(panel.dataset.mode==='edit'?'[data-inline-edit]':'[data-inline-add]').focus();\n      } else openInline(picker,quick.hasAttribute('data-inline-edit'));\n      return;\n    }\n    const move=event.target.closest('button[data-stage-move]');\n    if(move) {\n      const row=move.closest(stageSelector);\n      const index=stageRows(row.parentElement).indexOf(row);\n      move.closest('details').open=false;\n      moveStage(row,index+Number(move.dataset.stageMove),true);\n      return;\n    }\n    const control=event.target.closest('button[data-add-row],button[data-remove-row]');\n    if(!control) return;\n    if(control.hasAttribute('data-remove-row')) {\n      const row=control.closest('[data-row-set]');\n      const group=row.closest('[data-rows]');\n      const list=row.parentElement;\n      row.remove();\n      if(group.dataset.rows==='stage') refreshStageOrder(list);\n      group.querySelector('[data-add-row]').focus();\n      if(form?.contains(group)) scheduleCheck();\n      return;\n    }\n    const group=control.closest('[data-rows]');\n    const list=group.querySelector('[data-row-list]');\n    const existing=[...list.querySelectorAll('[name]')].map(field=>Number(field.name.split('.')[1])).filter(Number.isInteger);\n    const index=Math.max(-1,...existing)+1;\n    const fragment=group.querySelector('template').content.cloneNode(true);\n    for(const field of fragment.querySelectorAll('[name]')) field.name=field.name.replace('.INDEX.','.'+index+'.');\n    if(control.dataset.stageType) fragment.querySelector('select').value=control.dataset.stageType;\n    const stage=fragment.querySelector(stageSelector);\n    if(stage) {\n      stage.querySelector('[data-stage-editor]').open=true;\n      stageSummary(stage);\n    }\n    const first=fragment.querySelector('select,input:not([type=\"hidden\"])');\n    wireDateFields(fragment);\n    list.append(fragment);\n    if(stage) refreshStageOrder(list);\n    first.focus();\n  });\n  form?.addEventListener('input',event=>{\n    const row=event.target.closest(stageSelector);\n    if(row) stageSummary(row);\n    if(event.target.matches('[data-picker-search]')) filterPicker(event.target.closest('[data-catalog-picker]'));\n    if(event.target===form.elements.name) refreshCardColor();\n  });\n  form?.addEventListener('change',event=>{\n    if(event.target===form.elements.product) refreshCardColor();\n    if(event.target.matches('[data-inline-target]')) fillInline(event.target.closest('[data-catalog-picker]'),true);\n    if(/^(?:priority$|excluded$|stage\\.\\d+\\.(?:start|end)$)/.test(event.target.name||'')) scheduleCheck();\n  });\n  form?.addEventListener('keydown',event=>{\n    if(event.key==='Enter'&&event.target.matches('[data-inline-panel] input')) {\n      event.preventDefault();\n      applyInline(event.target.closest('[data-catalog-picker]'));\n    }\n  });\n})();\n";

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
  for(const [index,{file,folder}] of files.entries()) {
    const stored=lookup.get(file.id);
    if(!stored) throw new Error('Signed document missing from storage');
    const bytes=Buffer.from(stored.bytes);
    const safeName=value=>String(value).replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g,'_').replace(/[ .]+$/,'');
    const name=Buffer.from(safeName(folder)+'/'+(index+1)+' — '+(safeName(file.name||'')||'Документ'));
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
const money = value => {
  const normalized = value.replace(',','.');
  need(/^\d{1,10}(\.\d{1,2})?$/.test(normalized),'Укажите корректную сумму');
  return Math.round(Number(normalized)*100);
};
function trafficMoney(value,label) {
  const amount=value.replace(/[ \u00a0\u202f]?₽$/,'');
  const normalized=amount.replace(/[ \u00a0\u202f]/g,'');
  need(/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(amount)
    && /^\d{1,10}(?:[,.]\d{1,2})?$/.test(normalized),
    'Проверьте поле «'+label+'». Укажите сумму от 0 ₽, например 12 500,50');
  return money(normalized);
}
const findCase = (state, key) => state.cases.find(item => item.id === key);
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
function handle(state,user,data,action,upload,verifiedCare=false) {
  const get = (key,max) => text(data,key,max);
  const admin = user.role==='admin';
  const member = state.users.find(entry=>entry.id===get('user'));
  let item = findCase(state,get('case'));
  if(['gc-access','gc-export','ad-report','ad-weekly-report'].includes(action)) need(canTraffic(user),'Доступ к трафику закрыт');
  if(!canFinance(user)&&
    !['analytics-sync','analytics-cost','club-history-sync','club-sync','club-approve','change-password','panel-access','panel-member','gc-access','gc-export','ad-report','ad-weekly-report'].includes(action)) {
    need(false,'Доступ к финансовым операциям закрыт');
  }
  const accountant=isAccountant(user);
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
      const bytes=renderPaymentPdf({kind:'renewal',contractDate:contract.date,contractType:contract.type,fullName,newEnd,renewalDate,contractorName:parts});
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
    } else if(action==='contract-renewal-approve') {
      need(admin&&renewal.submission&&get('verified')==='on','Сверьте даты и подтвердите подписи обеих сторон');
      const signedDate=get('signedDate');
      const earliestSignature=renewal.submission.signedDate||renewal.createdDate;
      need(clean(signedDate)&&signedDate>=earliestSignature&&signedDate<=today&&signedDate<renewal.newEnd,'Укажите фактическую дату подписания обеими сторонами');
      const fileId=upload?signedUpload():renewal.submission.fileId;
      (contract.renewals??=[]).push({previousEnds:contract.ends,signedDate,newEnd:renewal.newEnd,fileId});
      contract.ends=renewal.newEnd;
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
  if(action==='contract-replace') {
    const owner=admin?member:user;
    need(owner?.role==='staff','Откройте карточку самозанятого');
    const previous=activePaymentContract(owner);
    need(previous?.ends&&get('previousDate')===previous.date,'Договор изменился. Обновите карточку');
    const date=get('contractDate'), ends=get('ends'), type=get('contractType');
    const {min,max}=newContractWindow(previous.ends);
    need(clean(date)&&date>=min&&date<=max,'Предыдущий договор истекает '+contractDate(previous.ends)+
      '. Укажите дату нового договора с '+contractDate(min)+' по '+contractDate(max)+' включительно');
    need(clean(ends)&&ends>=date,'Проверьте дату окончания нового договора');
    need(Object.hasOwn(contractTypes,type),'Выберите тип договора');
    need(upload&&/\.(pdf|docx|jpg|jpeg|png)$/i.test(upload.name)&&get('signedContract')==='on',
      'Прикрепите подписанный договор и подтвердите его подписание');
    const key=id();
    db.prepare('INSERT INTO files VALUES (?,?)').run(key,upload.bytes);
    state.files.push({id:key,name:upload.name,type:'contract',owner:owner.id,contractDate:date,at:stamp(),
      ...(admin?{signatureVerified:{by:user.id,at:stamp()}}:{})});
    owner.contracts.push({date,ends,type,next:1,replaces:previous.date});
    for(const entry of owner.contractRenewals||[]) {
      if(entry.contractDate===previous.date&&!entry.submission&&!entry.approvedAt) entry.supersededAt=stamp();
    }
    const resume=findCase(state,get('resume'));
    const location=admin?'?tab=people&person='+owner.id:'?tab=contract-profile';
    return {location:location+'&contract='+date+
      (!admin&&resume?.owner===owner.id?'&resume='+resume.id:'')};
  }
  if(action==='contract-set-type') {
    need(admin&&member?.role==='staff','Тип договора меняет администратор');
    const contract=paymentContracts(member).find(entry=>entry.date===get('contractDate'));
    const type=get('contractType');
    need(contract&&Object.hasOwn(contractTypes,type),'Выберите договор и его тип');
    if((contract.type||'services')!==type) {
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
      need(saved||!latest?.ends||latest.ends>=moscowToday()||(admin&&date<=latest.date),
        'Добавьте подписанный договор через «Добавить новый договор»');
      if(saved?.replaces&&saved.date!==date) {
        const previous=contracts.find(entry=>entry.date===saved.replaces);
        need(previous?.ends,'Не найдена дата окончания предыдущего договора');
        const {min,max}=newContractWindow(previous.ends);
        need(date>=min&&date<=max,'Укажите дату нового договора с '+contractDate(min)+' по '+contractDate(max));
      }
      const changed=Boolean(saved&&(saved.date!==date||saved.ends!==ends));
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
      if(!contract) contracts.push(contract={date,next:1});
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
      const key=id();
      db.prepare('INSERT INTO files VALUES (?,?)').run(key,upload.bytes);
      state.files.push({id:key,name:upload.name,type:'contract',owner:owner.id,contractDate:date,at:stamp()});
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
    const error=requestGcExport(state,user,{from:get('from'),to:get('to'),kind:get('kind')});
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
    const description=get('description',7000);
    need(description,'Заполните поле «Отчёт в свободной форме»');
    const net=trafficMoney(get('net'),'Расходы на рекламу без комиссии');
    const commission=trafficMoney(get('commission'),'Ваша комиссия');
    const count=get('payments');
    need(/^\d{1,9}$/.test(count),'Укажите целое количество оплат от нуля');
    const payments=Number(count), revenue=trafficMoney(get('revenue'),'Выручка с трафика');
    need(payments>0||revenue===0,'При нуле оплат укажите нулевую выручку');
    need(!report?.paid,'Оплаченный отчёт уже закрыт');
    const fields={description,net,commission,payments,revenue,submitted:stamp(),submittedBy:user.id};
    if(report) Object.assign(report,fields);
    else reports.push({id:id(),owner:owner.id,period,...fields});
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
    need(editable&&!transition&&!item.documentDraft?.file,'Откройте черновик выплаты');
    const total=get('total');
    need(/^[1-9]\d{0,9}$/.test(total),'Укажите сумму выплаты в целых рублях');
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
    need(contract?.type!=='author'||rows.every(row=>row.kind==='work'),'В авторский заказ можно включить только произведения');
    const total=rows.reduce((sum,row)=>sum+row.amount,0), difference=(transition.amount-total)/100;
    need(difference===0,'По позициям '+total/100+' ₽, к выплате '+transition.amount/100+' ₽. '+
      (difference>0?'Не хватает '+difference+' ₽.':'На '+Math.abs(difference)+' ₽ больше.')+
      ' Проверьте количество и цены или исправьте согласованную сумму выплаты');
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
    if(get('useSuggested')==='1') {
      const details=transitionDetails(item,owner,state);
      need(get('confirmPeriod')==='on','Отметьте, что работы выполнены в рекомендуемый период');
      need(details.suggestedPeriod&&details.period.start===start&&details.period.end===end,
        'Рекомендуемые даты изменились. Обновите страницу и проверьте период');
    } else {
      checkManualWorkPeriod(start,end,paymentContractForCase(owner,item));
      need(end<=moscowToday(),'Дата окончания работ ещё не наступила. Укажите фактическую дату');
      need(overlapsPaymentMonth(item.period,start,end),'Указанные даты не захватывают расчётный месяц. Проверьте выбранный месяц или исправьте период работ');
    }
    checkContractPeriod(paymentContractForCase(owner,item),start,end);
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
      const period=proposedWorkPeriod(item.period,today,paymentContractForCase(user,item),item.id);
      need(period,'В расчётном месяце нет подходящего периода действия договора');
      item.workPeriod=period;
      item.documentDates={orderDate:period.start,actDate:period.end};
      user.requisites ||= {fullName:user.name};
    } else {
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
    checkContractPeriod(contract,start,end);
    const maximum=maximumWorkDays(contract);
    need(serviceDays(start,end)>=3&&serviceDays(start,end)<=maximum,'Для нового комплекта укажите период от 3 до '+maximum+' календарных дней');
    need(contract.type!=='author'||services.every(row=>row.kind==='work'),'В авторский заказ можно включить только произведения');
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
    const document={number,start,end,...dates,createdDate:moscowToday(),testRun:Boolean(user.testRun),templateVersion:paymentTemplateVersion,flatServices:true,sharedPeriod:true,contract:{date:contract.date,customer:paymentCustomer,type:contract.type||'services'},
      requisites:structuredClone(user.requisites),contractorName:transitionContractName(user).parts,services,total:services.reduce((sum,row)=>sum+row.amount,0)};
    document.fileName=paymentDocumentName(document);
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
      if(shared||contract) checkContractPeriod(contract,start,end);
      if(contract?.type==='author') need(kind==='work','В авторский заказ можно включить только произведения');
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
      checkContractPeriod(contract,start,end);
      need(owner.requisites?.fullName,'Укажите ФИО по договору в карточке подрядчика');
      const number=contract.next||1;
      need(contract.type!=='author'||services.every(row=>row.kind==='work'),'В авторский заказ можно включить только произведения');
      const document={number,start,end,createdDate:moscowToday(),testRun:Boolean(user.testRun),
        flatServices:contract.type==='author',contract:{date:contract.date,customer:paymentCustomer,type:contract.type||'services'},
        requisites:structuredClone(owner.requisites),contractorName:transitionContractName(owner).parts,services,total:report.amount};
      document.fileName=paymentDocumentName(document);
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
    const file=data.get('file');
    let upload=null;
    if(file && typeof file!=='string' && file.size) {
      const name=file.name.replace(/[\x00-\x1f\\/]/g,'_').slice(0,180);
      need(file.size<=8*1024*1024 && /\.(pdf|docx|xlsx|jpg|jpeg|png)$/i.test(name),'Выберите PDF, DOCX, XLSX, JPEG или PNG до 8 МБ');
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
if(['--bootstrap','--add-admin'].includes(process.argv[2])) {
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
    'start-payment-breakdown','change-payment-breakdown-amount','restart-submitted-payment','refresh-unsigned-payment-document','save-transition-fields','save-transition-rows','save-transition-period','prepare-transition-document',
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
    if(isLaunch||isTranscriber) headers['Content-Security-Policy']+="; connect-src 'self'";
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
      if(req.method==='GET' && path===prefix+'/launches.js') return reply(200,launchBrowserScript,'text/javascript; charset=utf-8');
      if(req.method==='GET' && path===prefix+'/transcriber.js') return reply(200,readFileSync(new URL('./transcriber.js',import.meta.url)),'text/javascript; charset=utf-8');
      if(req.method==='GET' && path.startsWith(prefix+'/gc-file/')) {
        const state=read(), actor=userFor(state,token);
        const file=!previewFor(state,token,actor)&&gcDownload(actor,path.slice((prefix+'/gc-file/').length));
        if(!file) return reply(404,'Не найдено','text/plain; charset=utf-8');
        return reply(200,file.bytes,'text/csv; charset=utf-8',{'Content-Disposition':'attachment; filename="'+file.name+'"'});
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
            net:text(data,'net',40),commission:text(data,'commission',40),
            payments:text(data,'payments',20),revenue:text(data,'revenue',40)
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
      if(error instanceof Rejection) return page(url.search,error.message,400);
      console.error('Request failed:',error.code || error.name);
      return reply(500,'Ошибка сервиса','text/plain; charset=utf-8');
    }
  };
  if(process.env.SMZ_HANDLER_ONLY!=='1') {
    const server=createServer(handleRequest);
    server.requestTimeout=15*60000;
    server.listen(port,host,()=>console.log('SMZ '+origin+prefix+'/'));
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





