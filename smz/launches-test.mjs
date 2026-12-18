import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';

const directory=mkdtempSync(join(tmpdir(),'smz-launches-'));
const origin='http://127.0.0.1:3193';
Object.assign(process.env,{SMZ_DATA_DIR:directory,SMZ_HANDLER_ONLY:'1',SMZ_LOCAL:'1',SMZ_ORIGIN:origin,SMZ_YOUGILE_TOKEN:''});
const {change,db,digest,read}=await import('./store.mjs');
const {handleRequest}=await import('./server.mjs');
const {launchToday,nextDate}=await import('./launches.mjs');
const testMonth='2026-12';

const people=[
  {id:'owner',name:'Владелец',role:'admin',canPreview:true},
  {id:'staff',name:'Подрядчик',role:'staff'},
  {id:'traffic',name:'Таргетолог',role:'staff',trafficAccess:true},
  {id:'traffic2',name:'Другой таргетолог',role:'staff',trafficAccess:true},
  {id:'content',name:'Александра Сценариев',email:'account-008@example.test',role:'staff'},
  {id:'history',name:'Дарья Имитацев',email:'account-006@example.test',role:'staff'},
  {id:'editor',name:'Редактор',role:'staff'},
  {id:'new',name:'Новый подрядчик',role:'staff'},
  {id:'disabled',name:'Отключённый подрядчик',role:'staff',active:false}
].map(person=>({active:true,password:'test-password',...person}));

async function request(path,{as='owner',body,site=origin}={}) {
  const data=body?new URLSearchParams(Object.entries(body).flatMap(([key,value])=>
    (Array.isArray(value)?value:[value]).map(entry=>[key,entry]))):null;
  const req=Object.assign(Readable.from(data?[Buffer.from(data.toString())]:[]),{url:path,method:data?'POST':'GET',
    headers:{cookie:as?'panel_session='+as:'',origin:site,'content-type':'application/x-www-form-urlencoded'},socket:{remoteAddress:'127.0.0.1'}});
  let status,headers,text;
  await handleRequest(req,{writeHead(code,h){status=code;headers=h;},end(value){text=String(value??'');}});
  return {status,headers,text};
}
const post=(path,action,fields={},as='owner')=>request(path,{as,body:{...fields,action}});
function success(result,status=303) {assert.equal(result.status,status,result.text.match(/role="alert">([^<]+)/)?.[1]||result.text.slice(0,200));return result;}
const stored=id=>read().launchCalendar.launches.find(launch=>launch.id===id);
const version=id=>stored(id).version;
const idFrom=result=>new URL(result.headers.Location,origin).pathname.split('/')[2];

try {
  change(state=>{
    state.users=people;
    state.sessions=people.map(person=>({key:digest(person.id),user:person.id,expires:Date.now()+365*86400000}));
  });
  const catalog='/launches/catalog/';
  assert.equal((await request('/launches/',{as:''})).headers.Location,'/login/?returnTo=%2Flaunches%2F');
  assert.equal((await request('/launches/',{as:'disabled'})).status,303);
  assert.match(success(await request('/launches/',{as:'staff'}),200).text,/Календарь запусков/);
  for(const person of ['content','history']) success(await request(catalog+'?tab=history',{as:person}),200);
  assert.equal((await request(catalog,{as:'staff'})).status,404);
  assert.equal((await request('/launches/new/',{as:'staff'})).status,404);
  assert.equal((await request('/launches/new/',{body:{action:'save'},site:'http://untrusted.test'})).status,403);
  success(await post(catalog,'catalog-save',{kind:'products',name:'Новый курс'}));
  success(await post(catalog,'catalog-save',{kind:'segments',name:'Клиенты сообщества ВК',pauseDays:'14'},'content'));
  success(await post(catalog,'catalog-save',{kind:'segments',name:'Клиенты Telegram',pauseDays:'14'},'history'));
  const {products:[product],segments:[first,second]}=read().launchCalendar;
  success(await post(catalog,'relation-save',{first:first.id,second:second.id,type:'overlap',reason:'Подтверждённое пересечение'},'content'));

  const mainFields={product:product.id,name:'Первый публичный запуск',note:'<script>опасный текст</script>',
    'stage.0.type':'warmup','stage.0.start':'2026-11-29','stage.0.end':'2026-12-03',
    'stage.1.type':'webinar','stage.1.start':'2026-12-12','stage.1.time':'18:00',
    'stage.2.type':'webinar','stage.2.start':'2026-12-10',
    'stage.3.type':'webinar','stage.3.start':'2026-12-11',
    'touch.0.segment':first.id,'touch.0.start':'2026-12-10','touch.0.end':'2026-12-12'};
  const main=idFrom(success(await post('/launches/new/?month='+testMonth,'save',{version:'0',...mainFields,newChannel:'Наш VK',newChannelUrl:'https://vk.com/example'})));
  const path='/launches/'+main+'/';
  const [channel]=stored(main).channels;
  assert.equal((await request(path,{as:'staff'})).status,404);
  success(await post(path+'?edit=1','access',{version:version(main),hidden:'traffic2',editors:['editor','content'],trafficPeople:['traffic','traffic2'],
    trafficManagers:'owner',contentPeople:'content',contentManagers:'owner'}));
  success(await post(path,'traffic',{version:version(main),currency:'RUB',budget:'85234',cpl:'70','allocation.0.person':'traffic','allocation.0.amount':'17009',
    'allocation.1.person':'traffic2','allocation.1.amount':'24917','metric.0.name':'Конверсия приватная','metric.0.value':'50','metric.0.unit':'%',
    'metric.0.from':'Регистрация','metric.0.to':'Эфир','metric.0.person':'traffic'}));
  success(await post(path,'content',{version:version(main),count:'654',note:'Личный план контент-команды'}));
  success(await post(path,'publish',{version:version(main),...mainFields,channel,contentRequired:'1'}));
  for(const viewer of ['owner','staff','new','editor','content','traffic']) {
    const page=success(await request(path+'?month='+testMonth,{as:viewer}),200).text;
    assert.match(page,/Первый публичный запуск/);
    assert.match(page,/Вебинар 1[\s\S]*Вебинар 2[\s\S]*Вебинар 3/);
    assert.doesNotMatch(page,/<script>опасный/);
    if(!['owner','traffic'].includes(viewer)) assert.doesNotMatch(page,/Конверсия приватная|85[\u00a0\u202f ]?234/);
    if(!['owner','content'].includes(viewer)) assert.doesNotMatch(page,/Личный план контент-команды/);
    if(viewer==='traffic') {
      assert.match(page,/17[\u00a0\u202f ]?009/);
      assert.match(page,/85[\u00a0\u202f ]?234/);
      assert.doesNotMatch(page,/24[\u00a0\u202f ]?917/);
    }
  }
  const hidden=await request(path,{as:'traffic2'});
  const absent=await request('/launches/absent/',{as:'traffic2'});
  assert.equal(hidden.status,404);assert.equal(hidden.text,absent.text);
  assert.doesNotMatch((await request('/launches/?month='+testMonth,{as:'traffic2'})).text,/Первый публичный запуск|Наш VK/);
  assert.equal((await post(path,'traffic',{version:version(main),currency:'RUB',budget:'1'},'staff')).status,403);
  assert.equal((await post(path,'content',{version:version(main),count:'4'},'editor')).status,403);
  assert.equal((await post(path,'save',{version:'0',...mainFields,name:'Черновик изменений'},'editor')).status,409);
  assert.equal(stored(main).name,mainFields.name);
  assert.equal(stored(main).traffic.budget,85234);

  const hiddenFields={product:product.id,name:'Закрытый запуск скрытого сообщества',
    'stage.0.type':'announcement','stage.0.start':'2026-12-10','touch.0.segment':second.id,'touch.0.start':'2026-12-10','touch.0.end':'2026-12-11'};
  // Create the second card as a draft, restrict visibility, then acknowledge its conflict.
  const separate=idFrom(success(await post('/launches/new/','save',{version:'0',...hiddenFields})));
  const separatePath='/launches/'+separate+'/';
  success(await post(separatePath,'access',{version:version(separate),hidden:['editor','content','traffic2']}));
  const partial=await post(separatePath+'?check=1','save',{version:version(separate),...hiddenFields});
  assert.match(JSON.parse(partial.text).html,/Пересечение/);
  assert.equal((await post(separatePath,'publish',{version:version(separate),...hiddenFields})).status,409);
  success(await post(separatePath,'publish',{version:version(separate),...hiddenFields,
    warningKey:JSON.parse(partial.text).signature,warningComment:'Согласовано с командой'}));
  const warnings=success(await post(path+'?check=1','save',{version:version(main),...mainFields,channel},'editor'),200);
  assert.match(JSON.parse(warnings.text).html,/Пересечение/);
  assert.doesNotMatch(warnings.text,/Закрытый запуск скрытого сообщества|Клиенты Telegram/);
  assert.equal((await post(path+'?check=1','save',{version:version(main),...mainFields},'staff')).status,403);
  success(await post(separatePath,'status',{version:version(separate),status:'cancelled'}));
  assert.equal(JSON.parse((await post(path+'?check=1','save',{version:version(main),...mainFields,channel},'editor')).text).signature,'');

  const today=launchToday();
  const past=nextDate(today,-1);
  const history={candidate:'cups-2026-09',segment:second.id,start:past,source:'Редакционный календарь',confirm:'1'};
  success(await post(catalog,'history-save',history,'history'));
  success(await post(catalog,'history-save',history,'history'));
  assert.equal(read().launchCalendar.history.length,1);
  const move=(date)=>post(path+'?check=1','save',{version:version(main),...mainFields,channel,'touch.0.start':date,'touch.0.end':date},'editor');
  assert.match(JSON.parse((await move(nextDate(past,14))).text).html,/пауза 13 дн/);
  assert.equal(JSON.parse((await move(nextDate(past,15))).text).signature,'');
  success(await post(catalog,'history-remove',{id:read().launchCalendar.history[0].id},'history'));
  success(await post(catalog,'catalog-archive',{kind:'channels',id:channel}));
  assert.match((await request(path,{as:'new'})).text,/https:\/\/vk.com\/example/);
  success(await post(path,'save',{version:version(main),...mainFields,channel,contentRequired:'1'}));
  assert.equal((await post('/launches/new/','save',{version:'0',...mainFields,channel})).status,400);

  success(await post(catalog,'catalog-save',{kind:'products',name:'Клуб «Женщина на дзен»'}));
  const club=read().launchCalendar.products.find(item=>item.name.includes('Женщина на дзен'));
  assert.equal(club.color,'#7c3aed');
  const clubFields={product:club.id,name:'Декабрьский запуск клуба',
    'stage.0.type':'announcement','stage.0.start':'2026-12-10',
    'stage.1.type':'webinar','stage.1.start':'2026-12-13',
    'stage.2.type':'salesClose','stage.2.start':'2026-12-16'};
  const launchId=idFrom(success(await post('/launches/new/','publish',{version:'0',...clubFields})));
  const launchPath='/launches/'+launchId+'/';
  const overNewYear=idFrom(success(await post('/launches/new/','publish',{version:'0',product:club.id,name:'Новогодний запуск клуба',
    'stage.0.type':'announcement','stage.0.start':'2026-12-29','stage.1.type':'salesClose','stage.1.start':'2027-01-04'})));
  const desktop=html=>html.split('<div class="launch-list-view">')[0];
  const pageFor=(month,as='staff')=>request('/launches/?month='+month,{as});
  const cardPattern=id=>new RegExp(`data-launch-card="${id}"`,'g');
  const december=desktop(success(await pageFor('2026-12'),200).text);
  assert.equal((december.match(cardPattern(launchId))||[]).length,2);
  assert.equal((december.match(cardPattern(overNewYear))||[]).length,1);
  assert.match(december,new RegExp(`launch-span-3 launch-band-from[^>]*data-launch-card="${launchId}"`));
  assert.match(december,new RegExp(`launch-span-4 launch-band-to[^>]*data-launch-card="${launchId}"`));
  assert.equal((desktop((await pageFor('2027-01')).text).match(cardPattern(overNewYear))||[]).length,2);
  const selectedMonth=(await pageFor('2026-12')).text.split('<details class="launch-month-group" open>')[1].split('</details>')[0];
  assert.equal((selectedMonth.match(cardPattern(launchId))||[]).length,1);
  assert.equal((await post(catalog,'catalog-save',{kind:'products',id:club.id,name:club.name,color:'red'},'content')).status,400);
  success(await post(catalog,'catalog-save',{kind:'products',id:club.id,name:club.name,color:'#1234AB'},'content'));
  const recolored=desktop((await pageFor('2026-12')).text);
  for(const id of [launchId,overNewYear]) assert.match(recolored,new RegExp(`data-launch-card="${id}" data-launch-color="#1234ab"`));
  assert.match(recolored,new RegExp(`data-launch-card="${main}" data-launch-color=""`));

  // Model a launch saved on the previous production version, where rows have no IDs or explicit positions.
  change(state=>{
    const launch=state.launchCalendar.launches.find(item=>item.id===launchId);
    launch.stages=launch.stages.slice().reverse().map(({id,position,...stage})=>stage);
  });
  const edit=success(await request(launchPath+'?edit=1'),200).text;
  assert.match(edit,/stage\.0\.id" value="legacy-/);
  const old=stored(launchId);
  const ids=[...edit.matchAll(/name="stage\.\d+\.id" value="(legacy-[a-f0-9]+)"/g)].map(match=>match[1]);
  assert.equal(new Set(ids).size,3);
  const changed={...clubFields,version:old.version,
    'stage.0.id':ids[0],'stage.0.position':'1','stage.1.id':ids[1],'stage.1.position':'2',
    'stage.2.id':ids[2],'stage.2.position':'0','stage.2.type':'other','stage.2.customType':'Подведение итогов','stage.2.label':'Ответы на вопросы',
    'stage.3.position':'3','stage.3.type':'webinar','stage.3.include':'1'};
  assert.equal((await post(launchPath,'save',{...changed,'stage.1.position':'0'})).status,400);
  success(await post(launchPath,'save',changed));
  const updated=stored(launchId);
  assert.deepEqual(updated.stages.map(stage=>stage.start),['2026-12-16','2026-12-10','2026-12-13','']);
  assert.deepEqual(updated.stages.slice(0,3).map(stage=>stage.id),[ids[2],ids[0],ids[1]]);
  const timeline=success(await request(launchPath,{as:'staff'}),200).text;
  assert.match(timeline,/Ответы на вопросы<\/strong><small>Подведение итогов<\/small>/);
  assert.match(timeline,/Ответы на вопросы[\s\S]*Анонс[\s\S]*Вебинар 1[\s\S]*Вебинар 2/);
  success(await post(launchPath,'save',{...changed,version:updated.version,'stage.2.start':'2026-12-18','stage.3.id':updated.stages[3].id}));
  const changedBand=desktop((await pageFor('2026-12')).text);
  assert.match(changedBand,new RegExp(`launch-span-5 launch-band-from[^>]*data-launch-card="${launchId}"`));

  const parallel=[];
  for(let index=0;index<4;index++) {
    parallel.push(idFrom(success(await post('/launches/new/','publish',{version:'0',product:product.id,name:'Параллельный запуск '+index,
      'stage.0.type':'announcement','stage.0.start':'2026-12-22'}))));
  }
  assert.match(desktop((await pageFor('2026-12')).text),/Ещё 1 запуск</);
  const hiddenParallel=parallel.at(-1);
  success(await post('/launches/'+hiddenParallel+'/','access',{version:version(hiddenParallel),hidden:'staff'}));
  const restricted=desktop((await pageFor('2026-12')).text);
  assert.doesNotMatch(restricted,/Ещё 1 запуск<|Параллельный запуск 3/);
  assert.match(restricted,new RegExp(`launch-span-1[^>]*data-launch-card="${parallel[0]}"`));

  const integrated={editor:'1',version:'0',creationKey:'creation-token-for-first-launch',name:'Запуск из общей формы',
    product:'temp-course',note:'Вводный текст',channel:'temp-channel',priority:['temp-priority',first.id],excluded:'temp-exclusion',
    editAccess:'1',editors:['editor'],trafficPeople:['traffic'],editTraffic:'1',currency:'RUB',budget:'99000',registrations:'1456',
    'metric.0.name':'Конверсия закрытая','metric.0.value':'25','metric.0.unit':'%','metric.0.from':'Регистрация','metric.0.to':'Заказ',
    'stage.0.type':'announcement','stage.0.start':'2026-12-27','stage.0.channel':'temp-channel','stage.0.note':'Комментарий к анонсу',
    'stage.1.type':'webinar','stage.1.start':'2026-12-27','stage.1.time':'18:00',
    'stage.2.type':'salesClose','stage.2.start':'2026-12-27',
    'inline.0.key':'temp-course','inline.0.kind':'products','inline.0.name':'Продукт на месте',
    'inline.1.key':'temp-channel','inline.1.kind':'channels','inline.1.name':'Канал на месте','inline.1.url':'https://example.test/channel',
    'inline.2.key':'temp-priority','inline.2.kind':'segments','inline.2.name':'Приоритет на месте',
    'inline.3.key':'temp-exclusion','inline.3.kind':'segments','inline.3.name':'Исключение на месте'};
  const rejected=await post('/launches/new/','save',{...integrated,budget:'ОШИБКА'});
  assert.equal(rejected.status,400);
  assert.ok(!read().launchCalendar.products.some(item=>item.name==='Продукт на месте'));
  const result=success(await post('/launches/new/','save',integrated));
  const created=idFrom(result),createdPath='/launches/'+created+'/';
  const saved=stored(created);
  assert.equal(saved.status,'published');
  assert.deepEqual(saved.trafficManagers,['owner']);
  assert.equal(saved.touches.filter(row=>!row.fact).length,2);
  assert.equal(saved.exclusions[0].channel,'');
  assert.ok(!saved.stages[0].channel.startsWith('temp-'));
  assert.equal(idFrom(success(await post('/launches/new/','save',integrated))),created);
  assert.equal(read().launchCalendar.launches.filter(item=>item.creationKey===integrated.creationKey).length,1);
  const newViewer=success(await request(createdPath+'?month='+testMonth,{as:'staff'}),200).text;
  assert.match(newViewer,/Что нового[\s\S]*Вводный текст/);
  assert.match(newViewer,/Приоритет на месте|Исключение на месте/);
  assert.doesNotMatch(newViewer,/Конверсия закрытая|99[\u00a0\u202f ]?000|name="action" value="delete"/);
  const trafficViewer=success(await request(createdPath+'?month='+testMonth,{as:'traffic'}),200).text;
  assert.match(trafficViewer,/Конверсия закрытая/);
  const editIntegrated=success(await request(createdPath+'?edit=1'),200).text;
  assert.match(editIntegrated,/Что запускаем[\s\S]*Что продаём[\s\S]*Что нового[\s\S]*Добавить событие/);
  assert.match(editIntegrated,/В каких каналах запускаем[\s\S]*Приоритет[\s\S]*Исключения[\s\S]*Бюджет и KPI[\s\S]*Доступ к запуску/);
  assert.doesNotMatch(editIntegrated,/Опубликовать|Добавить вебинар|План контента|Сохранить доступ|Область исключения/);
  assert.match(editIntegrated,/Комментарий к анонсу/);
  assert.match(newViewer,/launch-marker-grid[\s\S]*launch-marker-wide[\s\S]*>\+1<\/button>/);
  const editDenied=await post(createdPath+'?edit=1','save',{...integrated,version:version(created),editAccess:'0',editTraffic:'1',budget:'42'},'editor');
  assert.equal(editDenied.status,403);
  assert.doesNotMatch(editDenied.text,/Конверсия закрытая/);
  assert.equal(stored(created).traffic.budget,99000);
  const reused=await post('/launches/new/','save',{...integrated,creationKey:'creation-token-for-other-launch',name:'Запуск из общей формы',priority:[]});
  assert.equal(reused.status,409);
  assert.match(reused.text,/Открыть для сверки/);

  success(await post(createdPath,'delete',{version:version(created)},'editor'));
  assert.equal((await request(createdPath,{as:'owner'})).status,404);
  assert.doesNotMatch((await request('/launches/?month='+testMonth,{as:'staff'})).text,/Запуск из общей формы|Комментарий к анонсу/);
  assert.equal((await post(catalog,'restore-launch',{id:created},'content')).status,403);
  success(await post(catalog,'restore-launch',{id:created}));
  success(await request(createdPath,{as:'staff'}),200);

  const constructor=catalog+'?tab=events';
  assert.match(success(await request(constructor),200).text,/Конструктор событий/);
  assert.doesNotMatch(success(await request(constructor,{as:'content'}),200).text,/Конструктор событий/);
  assert.equal((await post(constructor,'event-type-save',{name:'Итоги'},'content')).status,403);
  success(await post(constructor,'event-type-save',{name:'Итоги'}));
  const eventType=read().launchCalendar.eventTypes[0].id;
  const duplicateType=await post(constructor,'event-type-save',{name:'  ИТОГИ  '});
  assert.equal(duplicateType.status,400);
  assert.match(duplicateType.text,/type="text" value="  ИТОГИ  "/);
  assert.equal((await post(constructor,'event-type-save',{id:'other',name:'Итог'})).status,404);

  const stageChannel=saved.channels[0];
  const oldRange=idFrom(success(await post('/launches/new/','publish',{version:'0',product:club.id,name:'Многодневный запуск',
    'stage.0.type':'warmup','stage.0.start':'2026-12-01','stage.0.end':'2026-12-04','stage.0.endTime':'09:00',
    'stage.0.channel':stageChannel,'stage.0.url':'https://example.test/legacy-event',
    'stage.1.type':eventType,'stage.1.label':'Собственное название','stage.1.start':'2026-12-05'})));
  const rangePath='/launches/'+oldRange+'/';
  const range=stored(oldRange);
  const simplified={editor:'1',scheduleVersion:'2',version:range.version,product:product.id,name:range.name,cardColor:'#14734e',
    'stage.0.type':eventType,'stage.0.id':range.stages[0].id,'stage.0.position':'0','stage.0.start':'2026-12-02','stage.0.time':'18:00',
    'stage.1.type':eventType,'stage.1.id':range.stages[1].id,'stage.1.position':'1','stage.1.start':'2026-12-05',
    'stage.1.label':'Собственное название','stage.1.end':'2026-12-30','stage.1.url':'https://example.test/extra'};
  assert.equal((await post(rangePath,'save',{...simplified,cardColor:'bad'})).status,400);
  success(await post(rangePath,'save',simplified));
  assert.deepEqual(stored(oldRange).stages.map(stage=>[stage.end,stage.channel,stage.url]),
    [['2026-12-05',stageChannel,'https://example.test/legacy-event'],['','','']]);
  assert.equal(stored(oldRange).cardColor,'#14734e');
  assert.match((await pageFor('2026-12')).text,new RegExp(`data-launch-card="${oldRange}" data-launch-color="#14734e"`));
  success(await post(constructor,'event-type-save',{id:eventType,name:'Финальные итоги'}));
  success(await post(constructor,'event-type-save',{id:'webinar',name:'Онлайн-встреча'}));
  const rangeCard=success(await request(rangePath),200).text.split('<ol class="launch-timeline">')[1].split('</ol>')[0];
  assert.match(rangeCard,/Финальные итоги<\/strong><span>2 декабря · 18:00 МСК/);
  assert.match(rangeCard,/Собственное название<\/strong><small>Финальные итоги/);
  assert.doesNotMatch(rangeCard,/Открыть ссылку|example\.test|Наш VK|09:00/);
  assert.match(success(await request(launchPath),200).text,/Онлайн-встреча 1/);
  const rangeEditor=success(await request(rangePath+'?edit=1'),200).text;
  assert.match(rangeEditor,/Цвет карточки[\s\S]*Что запускаем/);
  assert.doesNotMatch(rangeEditor,/name="stage\.\d+\.(end|endTime|url|channel)"/);
  assert.equal((await post(rangePath,'save',{...simplified,version:version(oldRange),'stage.0.type':'other'})).status,400);
  success(await post(rangePath,'save',{...simplified,version:version(oldRange),product:club.id,cardColor:''}));
  assert.match((await pageFor('2026-12')).text,new RegExp(`data-launch-card="${oldRange}" data-launch-color="#1234ab"`));

  const [firstEvent,secondEvent]=stored(oldRange).stages;
  const directEvent=rangePath+'?event='+encodeURIComponent(secondEvent.id);
  const firstLink=rangePath+'?event='+encodeURIComponent(firstEvent.id);
  const sharing=success(await request(directEvent,{as:'staff'}),200).text;
  assert.ok(sharing.includes(`data-copy-event="${firstLink}"`)&&sharing.includes(`data-copy-event="${directEvent}"`));
  assert.match(sharing,new RegExp(`data-stage-id="${secondEvent.id}" data-open-event tabindex="-1"><strong>Собственное название`));
  assert.equal((sharing.match(/data-open-event/g)||[]).length,1);
  assert.equal((await request(directEvent,{as:''})).headers.Location,'/login/?returnTo='+encodeURIComponent(directEvent));
  const unavailable=success(await request(rangePath+'?event=unknown',{as:'staff'}),200);
  assert.match(unavailable.text,/Событие недоступно/);
  assert.doesNotMatch(unavailable.text,/data-open-event/);
  success(await post(rangePath,'access',{version:version(oldRange),hidden:'traffic2'}));
  assert.equal((await request(directEvent,{as:'traffic2'})).status,404);
  success(await post(rangePath,'save',{...simplified,version:version(oldRange),
    'stage.0.position':'1','stage.1.position':'0','stage.1.label':'Новое название для той же ссылки'}));
  assert.match(success(await request(directEvent,{as:'staff'}),200).text,
    /data-open-event tabindex="-1"><strong>Новое название для той же ссылки/);
  console.log('Календарь: сохранение, права, бюджет, типы событий, цвет, старые диапазоны и прямые ссылки проверены.');
} finally {
  db.close();
  rmSync(directory,{recursive:true,force:true});
}
