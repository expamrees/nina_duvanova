import {code,digest,stamp} from './store.mjs';

export const launchStatuses={draft:'Черновик',published:'Опубликован',completed:'Завершён',cancelled:'Отменён',archived:'В архиве'};
export const stageTypes={announcement:'Анонс',warmup:'Прогрев',traffic:'Окно трафика',salesOpen:'Открытие продаж',salesClose:'Закрытие продаж',webinar:'Вебинар',other:'Свой этап'};
export const defaultStages=['announcement','warmup','traffic','salesOpen','webinar','salesClose'];
const clubColor='#7c3aed';
const clubNames=new Set(['женщинадзен','женщинанадзен','женщинавдзен']);
const transitions={published:['completed','cancelled','archived'],completed:['archived'],cancelled:['archived'],draft:['archived'],archived:[]};
const audienceEditors=new Set(['account-008@example.test','account-006@example.test']);
const types=['products','channels','segments'];
const dayMs=86400000;
const localDate=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'});
const names=new Intl.Collator('ru',{sensitivity:'base'});

export const launchToday=()=>localDate.format();
export const launchDate=value=>/^20\d\d-\d\d-\d\d$/.test(value)&&new Date(value+'T00:00:00Z').toJSON()?.slice(0,10)===value;
export const launchMonth=value=>launchDate(value+'-01');
export const nextDate=(date,delta)=>new Date(Date.parse(date+'T00:00:00Z')+dayMs*delta).toISOString().slice(0,10);
export function nextMonth(period,delta) {
  const date=new Date(period+'-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth()+delta);
  return date.toISOString().slice(0,7);
}

const initial=()=>({launches:[],products:[],channels:[],segments:[],relations:[],history:[]});
export const launchData=state=>state.launchCalendar??initial();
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
export const launchMember=user=>Boolean(user?.active&&['admin','staff','curator'].includes(user.role)&&!user.testRun);
export const launchOwner=user=>launchMember(user)&&user.role==='admin';
export const audienceManager=(store,user)=>launchOwner(user)||launchMember(user)&&
  (store.audienceManagers?.includes(user.id)??audienceEditors.has(user.email?.toLowerCase()));
export const trafficMember=user=>launchMember(user)&&user.role==='staff'&&(user.trafficAccess??user.advertiser)===true;
export const launchById=(store,id)=>store.launches.find(launch=>launch.id===id);
export const catalogById=(store,kind,id)=>store[kind].find(entry=>entry.id===id);
export const launchFormToken=()=>code();
export const activeLaunch=launch=>Boolean(launch?.publishedAt&&!launch.deletedAt&&!['archived','cancelled'].includes(launch.status));
export const launchPriorities=launch=>launch.priorities??[...new Set(launch.touches.map(row=>row.segment))];
const validColor=value=>/^#[0-9a-f]{6}$/i.test(value);
export function productCalendarColor(store,product) {
  if(!product) return '';
  if(validColor(product.color)) return product.color.toLowerCase();
  return product.color===undefined&&clubProduct(store)?.id===product.id?clubColor:'';
}
export const launchCalendarColor=(store,launch)=>launch.cardColor||productCalendarColor(store,catalogById(store,'products',launch.product));

export function launchEventTypes(store) {
  const entries=store.eventTypes??[];
  const builtIn=Object.entries(stageTypes).filter(([id])=>id!=='other').map(([id,name])=>[id,entries.find(entry=>entry.id===id)?.name??name]);
  return [...builtIn,...entries.filter(entry=>!Object.hasOwn(stageTypes,entry.id)).map(({id,name})=>[id,name])];
}

export const compareStageDates=(a,b)=>((a.start||'9999')+(a.time||'00:00')).localeCompare((b.start||'9999')+(b.time||'00:00'));
function identifiedStages(launch) {
  return launch.stages.map((stage,index)=>({...stage,id:stage.id||(launch.id?'legacy-'+digest(launch.id+'|stage|'+index).slice(0,24):''),
    customType:stage.type==='other'?stage.customType||stageTypes.other:''}));
}
export function orderedLaunchStages(launch) {
  const stages=identifiedStages(launch);
  return stages.every(stage=>Number.isSafeInteger(stage.position))?stages.sort((a,b)=>a.position-b.position):stages.sort(compareStageDates);
}
export function launchPeriod(launch) {
  const dated=launch.stages.filter(stage=>stage.start);
  if(!dated.length) return null;
  return {start:dated.map(stage=>stage.start).sort()[0],end:dated.map(stage=>stage.end||stage.start).sort().at(-1)};
}

export function canViewLaunch(user,launch) {
  if(!launch||launch.deletedAt||!launchMember(user)) return false;
  if(launchOwner(user)) return true;
  if(launch.hidden.includes(user.id)) return false;
  return launch.editors.includes(user.id)||launch.trafficManagers.includes(user.id)||launch.contentManagers.includes(user.id)||Boolean(launch.publishedAt);
}
export const canEditLaunch=(user,launch)=>canViewLaunch(user,launch)&&(launchOwner(user)||launch.editors.includes(user.id));
export const canEditLaunchPlan=(user,launch,plan)=>canViewLaunch(user,launch)&&launch[plan+'Managers'].includes(user.id);
export const canViewLaunchPlan=(user,launch,plan)=>canViewLaunch(user,launch)&&(
  canEditLaunchPlan(user,launch,plan)||launch[plan+'People'].includes(user.id)&&(plan!=='traffic'||trafficMember(user)));
export const nextLaunchStatuses=launch=>transitions[launch.status];

function freshLaunch() {
  return {version:0,status:'draft',hidden:[],editors:[],trafficPeople:[],contentPeople:[],trafficManagers:[],contentManagers:[],
    traffic:{currency:'RUB',allocations:[],metrics:[]},content:{},channels:[],stages:[],touches:[],exclusions:[]};
}
export const newLaunchDraft=()=>({...freshLaunch(),stages:defaultStages.map(type=>({type}))});

export class LaunchError extends Error {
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
export const readInlineLaunchCatalog=data=>readRows(data,'inline',inlineFields);
export function readLaunchDraft(data) {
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

export function possibleLaunchDuplicates(store,user,launch) {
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

export function launchConflicts(store,launch,user) {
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

export function segmentLoad(store,segment,today=launchToday()) {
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

export function updateLaunch(state,user,id,data,{check=false}={}) {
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
export function readLaunchPlan(data,plan) {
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

export const historyCandidates=[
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

export function updateLaunchCatalog(state,user,data) {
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
