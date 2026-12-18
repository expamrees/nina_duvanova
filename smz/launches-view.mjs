import {activeLaunch,audienceManager,canEditLaunch,canEditLaunchPlan,canViewLaunch,canViewLaunchPlan,catalogById,historyCandidates,
  compareStageDates,launchCalendarColor,launchConflicts,launchData,launchDate,launchEventTypes,launchFormToken,launchMember,launchMonth,launchOwner,launchPeriod,launchPriorities,launchToday,nextDate,
  nextMonth,newLaunchDraft,orderedLaunchStages,possibleLaunchDuplicates,productCalendarColor,readInlineLaunchCatalog,readLaunchDraft,readLaunchPlan,segmentLoad,trafficMember} from './launches.mjs';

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
export const launchLocation=(id,query,more)=>address(id?root+id+'/':root,context(query),more);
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

export function warningMarkup(conflicts,ctx={}) {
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

export function launchMarkup(state,user,query,{launch,newLaunch=false,preview=false,attempt}={}) {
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
export function catalogMarkup(state,user,query,error='',retry) {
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
