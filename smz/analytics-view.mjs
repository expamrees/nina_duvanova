import {randomUUID} from 'node:crypto';
import {businessMetrics,divide} from './analytics.mjs';
import {clubToday,nextClubDailySync,validClubMonth} from './club.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=value=>value==null?'—':new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(value/100);
const count=value=>value==null?'—':new Intl.NumberFormat('ru-RU').format(value);
const pct=value=>value==null?'—':new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1}).format(value);
const ratio=value=>value==null?'—':new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(value)+'×';
const table=(heads,rows)=>rows.length?'<div class="table"><table><thead><tr>'+heads.map(head=>'<th>'+esc(head)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(value=>'<td>'+value+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="muted">Нет данных для выбранных условий.</p>';
const card=(title,value,note='')=>'<section class="card stat"><h2>'+esc(title)+'</h2><strong>'+esc(value)+'</strong>'+(note?'<p class="muted">'+esc(note)+'</p>':'')+'</section>';
const hidden=(name,value)=>'<input type="hidden" name="'+name+'" value="'+esc(value)+'">';
const options=(values,selected,empty)=>'<option value="">'+esc(empty)+'</option>'+values.map(value=>'<option value="'+esc(value)+'"'+(value===selected?' selected':'')+'>'+esc(value)+'</option>').join('');
const routes=[['money','Деньги бизнеса','Оплаты, возвраты, комиссии и учтённые расходы'],['traffic','Окупаемость трафика','Результат привлечённых групп через 7–90 дней'],['funnels','Воронки','Регистрации, заказы и покупки'],['customers','Ценность клиентов','Повторные покупки и выручка за 30–365 дней'],['products','Продукты','Что покупают и как переходят между продуктами'],['sources','Качество источников','Сколько людей и денег удаётся связать с источником']];
const methods='<details class="card"><summary>Как считаются показатели</summary><p>Деньги: только платежи в рублях со статусом «Получен» или «Возвращен». Дата группировки — дата создания платежа, статус — на момент последней загрузки. Возвращённые платежи показаны в периоде создания исходного платежа; фактическая дата возврата из этой выгрузки неизвестна. Внутренний баланс и бонусы исключены. Частичные возвраты отдельно не определяются.</p><p>Источник клиента — сохранённые пользовательские UTM. Это не доказанный первый рекламный контакт. Конфликтующие источники не распределяются автоматически. Метки заказа используются для диагностики, но не подменяют источник регистрации.</p><p>Когорта — пользователи с датой регистрации в выбранном месяце. Последующие покупки относятся к той же группе. Окна 7/30/90 дней сравнивают только людей, для которых прошло полное число дней; если группа ещё не созрела, её окупаемость за это окно не показывается. До загрузки истории значения помечены как неполные.</p><p>Расходы: месячные отчёты по рекламе и дополнительные записи. Недельные отчёты не суммируются. Предварительные расходы подрядчика заменяются его месячным отчётом за тот же месяц. Остаток после рекламы и комиссий не является чистой прибылью: зарплаты, налоги, себестоимость и возмещение личных расходов в него не включены.</p><p>Состав заказа считается одной товарной группой. Если в заказе несколько продуктов, сумма не копируется каждому продукту. Визиты, посещения вебинаров и рекламные клики пока не подключены.</p></details>';

function spark(rows) {
  if(!rows.length)return '<p class="muted">График появится после загрузки платежей.</p>';
  const top=Math.max(1,...rows.map(row=>row.amount));
  return '<svg class="club-chart" viewBox="0 0 960 260" role="img" aria-label="Оплаты по дням">'+rows.map((row,index)=>{
    const width=850/rows.length,x=65+index*width,height=Math.max(0,row.amount/top*170);
    return '<rect class="analytics-bar" x="'+x.toFixed(1)+'" y="'+(210-height).toFixed(1)+'" width="'+Math.max(2,width-4).toFixed(1)+'" height="'+height.toFixed(1)+'"><title>'+esc(row.date+' · '+money(row.amount))+'</title></rect>';
  }).join('')+'<text x="45" y="25">'+esc(money(top))+'</text><text x="65" y="245">'+esc(rows[0].date)+'</text><text x="780" y="245">'+esc(rows.at(-1).date)+'</text></svg>';
}
function costEditor(state,user,metrics,query) {
  const rows=metrics.costs;
  const list=table(['Источник','Кампания','Состав заказа','Бюджет','Комиссия','Основание'],rows.map(row=>[esc(row.source),esc(row.campaign||'—'),esc(row.offer||'Все'),money(row.budget),money(row.commission),esc(row.origin)]));
  if(!(user.canPreview||user.role==='admin'))return '<section class="card"><h2>Учтённые расходы</h2>'+list+'</section>';
  const entries=(state.analyticsCosts||[]).filter(row=>row.period===metrics.period);
  const editing=entries.find(row=>row.id===query.get('cost'));
  const reportOptions=(state.adReports||[]).filter(report=>report.period===metrics.period).map(report=>[report.id,(state.users.find(person=>person.id===report.owner)?.name||report.owner)+' · месячный отчёт']);
  const provisional=state.users.filter(person=>person.advertiser).map(person=>['pre:'+person.id,person.name+' · предварительно']);
  const basis=editing?.reportId||(editing?.owner?'pre:'+editing.owner:'');
  return '<details class="card"'+(editing?' open':'')+'><summary>Расходы и исторические отчёты</summary><p>Если отчёта нет, выберите подрядчика с пометкой «предварительно». Когда он заполнит месячный отчёт, предварительные суммы станут распределением его отчёта и не прибавятся повторно. Не распределяйте бюджет между кампаниями приблизительно.</p>'+list+
    table(['Сохранённая запись','Сумма','Редактирование'],entries.map(row=>[esc(row.source+' / '+(row.campaign||'все кампании')),money(row.budget+row.commission),'<a href="/analytics/'+(query.get('section')||'money')+'/?period='+esc(metrics.period)+'&amp;cost='+esc(row.id)+'">Изменить</a>']))+
    '<form method="post" action="/analytics/money/">'+hidden('action','analytics-cost')+hidden('costId',editing?.id||randomUUID())+hidden('period',metrics.period)+
    '<div class="grid"><label>Основание<select name="basis">'+options(reportOptions.concat(provisional).map(row=>row[0]),basis,'Дополнительный расход вне отчётов').replace(/<option value="([^"]+)"([^>]*)>([^<]+)<\/option>/g,(all,id,attrs,text)=>id?'<option value="'+id+'"'+attrs+'>'+esc(reportOptions.concat(provisional).find(row=>row[0]===id)?.[1]||text)+'</option>':all)+'</select></label>'+
    '<label>Источник (utm_source)<input name="source" value="'+esc(editing?.source||'')+'" required maxlength="250" list="analytics-sources"></label>'+
    '<label>Кампания (utm_campaign, если известна)<input name="campaign" value="'+esc(editing?.campaign||'')+'" maxlength="250"></label>'+
    '<label>Состав заказа / воронка (если расход относится только к ней)<select name="offer">'+options(metrics.offerOptions,editing?.offer||'','Все продукты')+'</select></label>'+
    '<label>Рекламный бюджет, ₽<input name="budget" value="'+esc((editing?.budget||0)/100)+'" required inputmode="decimal"></label>'+
    '<label>Комиссия подрядчика, ₽<input name="commission" value="'+esc((editing?.commission||0)/100)+'" required inputmode="decimal"></label></div><button>Сохранить расход</button></form><p class="muted">Для удаления ошибочной суммы отредактируйте запись и сохраните нулевые бюджет и комиссию.</p></details>';
}
export function analyticsPage(state,user,query,dataset,configured,paused=false,worker) {
  const tab=query.get('tab')||'analytics';
  const section=routes.some(([id])=>tab==='business-'+id)?tab.slice(9):'home';
  const selected=query.get('period')||clubToday().slice(0,7),period=validClubMonth(selected)?selected:clubToday().slice(0,7);
  const filters={period,source:query.get('source')||'',campaign:query.get('campaign')||'',offer:query.get('offer')||'',horizonDays:Number(query.get('days')||90)};
  const metrics=businessMetrics(state,dataset,filters),m=metrics;
  const nav='<nav aria-label="Аналитика"><a href="/analytics/">Обзор</a>'+routes.map(([id,title])=>'<a '+(section===id?'aria-current="page" ':'')+'href="/analytics/'+id+'/?period='+esc(period)+'">'+esc(title)+'</a>').join('')+'<a href="/analytics/club/">Клуб</a></nav>';
  const activeJobs=(state.gcExports||[]).filter(job=>/^business-/.test(job.scope||'')&&['queued','polling'].includes(job.status));
  const failed=['orders','payments','users'].map(kind=>(state.gcExports||[]).filter(job=>job.scope==='business-'+kind).at(-1)).filter(job=>job?.status==='failed');
  const next=nextClubDailySync(Date.now(),state.businessDailySlot),seconds=Math.max(0,Math.ceil((next-Date.now())/1000));
  const clock=[Math.floor(seconds/3600),Math.floor(seconds%3600/60),seconds%60].map(value=>String(value).padStart(2,'0')).join(':');
  const labels={orders:'Заказы',payments:'Платежи',users:'Регистрации'};
  const jobs=state.gcExports||[];
  const active=jobs.find(job=>job.id===worker?.job)||jobs.find(job=>job.status==='polling');
  const foregroundWaiting=activeJobs.some(job=>!job.historyMonth);
  const backgroundWaiting=activeJobs.some(job=>job.historyMonth)||
    Object.keys(labels).some(kind=>dataset.meta?.[kind]?.currentThrough&&!dataset.meta[kind].historyComplete);
  const responsive=worker&&Date.now()-worker.updated<65000;
  const phaseLabel={requesting:'Запрашивает выгрузку',downloading:'Получает ответ GetCourse',saving:'Сохраняет данные',maintenance:'Техническая пауза'}[worker?.phase];
  const hour=Number(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',hour:'2-digit',hourCycle:'h23'}).format());
  const requestCount=(state.gcRequests||[]).filter(time=>time>Date.now()-7200000).length;
  const [activeFrom,activeTo]=active?.ranges?.[0]||[active?.from,active?.to];
  const activeLabel=active?esc((labels[active.businessKind]||'GetCourse')+' · '+activeFrom+' — '+activeTo):'';
  let statusLabel='Загрузчик работает · ждёт расписания';
  if(paused)statusLabel='Синхронизация на паузе';
  else if(!configured)statusLabel='GetCourse не подключён';
  else if(!worker)statusLabel='Запуск загрузчика ещё не подтверждён';
  else if(!responsive)statusLabel='Загрузчик не подтверждает работу';
  else if(phaseLabel)statusLabel=phaseLabel+(activeLabel?' · '+activeLabel:'');
  else if(active&&requestCount>=60)statusLabel='Ждёт освобождения лимита запросов · '+activeLabel;
  else if(active)statusLabel='GetCourse готовит файл · '+activeLabel;
  else if(foregroundWaiting)statusLabel=requestCount>=60?'Текущая загрузка ждёт лимита запросов':'Загрузчик работает · текущие данные в очереди';
  else if(backgroundWaiting)statusLabel=hour>=8?'Загрузчик работает · история ждёт полуночи':requestCount>=42?'История ждёт освобождения лимита запросов':'Загрузчик работает · история в очереди';
  else if(failed.length)statusLabel='Загрузчик работает · последняя попытка завершилась ошибкой';
  const statusChecked=new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',hour:'2-digit',minute:'2-digit',second:'2-digit'}).format();
  const status='<details class="card"><summary>Данные и обновление · '+statusLabel+'</summary>'+table(['Источник','Текущие данные по дату','История'],['orders','payments','users'].map((kind,index)=>[
    ['Заказы','Платежи','Регистрации'][index],esc(dataset.meta?.[kind]?.currentThrough||'Ещё не загружено'),
    dataset.meta?.[kind]?.historyComplete?'Готова':'Месяцев загружено: '+(dataset.meta?.[kind]?.historyMonths?.length||0)
  ]))+'<p class="muted">Статус на '+statusChecked+' МСК. <a href="?'+esc(new URLSearchParams([...query].filter(([key])=>key!=='tab')).toString())+'">Обновить статус</a></p>'+
    (configured?'<p>Обновление в 12:00 МСК. До запуска <span data-club-countdown="'+seconds+'">'+clock+'</span>. История догружается с 00:00 до 08:00 МСК.</p>':'')+
    '<form method="post" action="/analytics/">'+hidden('action','analytics-sync')+hidden('period',period)+'<button'+(!configured||activeJobs.some(job=>!job.historyMonth)?' disabled':'')+'>Обновить текущие данные</button></form>'+
    (failed.length?'<p class="notice">Есть неудачные загрузки. Сохранённые данные остаются доступны; повторите загрузку. Последние задачи: '+failed.map(job=>esc(job.businessKind)).join(', ')+'.</p>':'')+'</details><script src="/smz/club-timer.js" defer></script>';
  const selector='<form class="row analytics-filters" method="get" action="/analytics/'+(section==='home'?'':section+'/')+'"><label>Месяц<input type="month" name="period" value="'+period+'" max="'+clubToday().slice(0,7)+'" required></label>'+
    '<label>Источник<select name="source">'+options(m.sourceOptions,filters.source,'Все источники')+'</select></label><label>Кампания<select name="campaign">'+options(m.campaignOptions,filters.campaign,'Все кампании')+'</select></label><label>Продукт / состав заказа<select name="offer">'+options(m.offerOptions,filters.offer,'Все продукты')+'</select></label><label>Срок анализа, дней<input type="number" name="days" min="1" max="3650" value="'+m.horizonDays+'"></label><button>Показать</button></form><datalist id="analytics-sources">'+m.sourceOptions.map(value=>'<option value="'+esc(value)+'">').join('')+'</datalist>';
  const caution=(!m.fullHistory?'<p class="notice">История заказов, платежей и регистраций ещё не загружена полностью. Повторные покупки, ценность клиентов и окупаемость пока неполные.</p>':'')+
    (m.cost.missingReports?'<p class="notice">Нет месячных отчётов от '+m.cost.missingReports+' действующих подрядчиков. Расходы и окупаемость могут быть неполными; можно внести предварительные суммы ниже.</p>':'')+
    (m.unallocated?'<p class="notice">Не распределено по источникам: '+money(m.unallocated)+'. Эти расходы включены в общий итог.</p>':'')+
    m.cost.issues.map(issue=>'<p class="notice">'+esc(issue)+'</p>').join('');
  let body;
  if(section==='home')body='<h1>Управление выручкой</h1><p>Деньги, привлечение, повторные покупки и качество данных.</p><div class="analytics-services">'+routes.map(([id,title,desc])=>'<a class="service-card" href="/analytics/'+id+'/"><h2>'+esc(title)+'</h2><p>'+esc(desc)+'</p></a>').join('')+'<a class="service-card" href="/analytics/club/"><h2>Клуб</h2><p>Продажи, расчётная база и монитор</p></a></div>';
  if(section==='money')body='<h1>Деньги бизнеса</h1><p>Платежи выбранного месяца по дате создания, с текущим статусом на момент выгрузки.</p><div class="club-metrics">'+
    card('Оплаты без возвращённых',m.paymentsReady?money(m.received):'—')+card('Возвращённые платежи',m.paymentsReady?money(m.refunds):'—','Отнесены к дате создания платежа')+
    card('Реклама и комиссии',m.hasCost?money(m.spend):'—','Только внесённые расходы')+card('После комиссии платёжной системы и рекламы',m.paymentsReady&&m.hasCost?money(m.balance):'—','Не чистая прибыль')+'</div>'+
    '<section class="card"><h2>Оплаты по дням</h2>'+spark(m.daily)+table(['Дата','Оплаты без возвращённых','Возвращённые платежи'],m.daily.map(row=>[esc(row.date),money(row.amount),money(row.refunds)]))+'</section>'+
    '<section class="card"><h2>Состав затрат</h2>'+table(['Статья','Учтено'],[['Рекламный бюджет',money(m.budget)],['Комиссии подрядчиков',money(m.commission)],['Комиссии платёжных систем',m.paymentsReady?money(m.fees):'—']])+'</section>';
  if(section==='traffic')body='<h1>Окупаемость трафика</h1><p>Когорта регистрации '+esc(period)+'. Считаем все её последующие покупки, а не только продажи входного продукта.</p>'+table(['Источник','Людей','Покупателей','Учтённые затраты','Все последующие оплаты','ROAS за наблюдаемый срок','ROMI','CAC'],m.channels.map(row=>[
    esc(row.source),count(row.people),count(row.buyers),row.hasCost?money(row.spend):'—',m.paymentsReady?money(row.amount):'—',m.fullHistory?ratio(row.roas):'—',m.fullHistory&&row.roas!=null?pct(row.roas-1):'—',row.hasCost&&m.fullHistory?money(row.cac):'—'
  ]))+'<section class="card"><h2>Возврат вложений по срокам</h2>'+table(['Источник','Окно, дней','Созрело людей','Оплаты созревшей группы','Выручка на человека','ROAS всей группы'],m.channels.flatMap(row=>row.windows.map(win=>[
    esc(row.source),win.days,count(win.mature)+' / '+count(win.total),m.fullHistory?money(win.amount):'—',m.fullHistory?money(win.ltv):'—',m.fullHistory&&row.hasCost&&win.allMature?ratio(divide(win.amount,row.spend)):'—'
  ])))+'<p class="muted">ROAS = оплаты / (бюджет + комиссия). CAC = расходы / покупателей. Отсутствие расходов не считается нулевыми расходами. Нераспределённые затраты не приписываются известным источникам.</p></section>';
  if(section==='funnels')body='<h1>Эффективность воронок</h1><p>Воронка регистрации выбранного месяца. Последующие заказы и оплаты считаются до последней загрузки.</p><div class="club-metrics">'+
    card('Зарегистрировались',m.usersReady?count(m.registrations):'—')+card('Из них оформили заказ',m.usersReady&&m.ordersReady?count(m.registrationOrders):'—')+
    card('Из них купили',m.usersReady&&m.fullHistory?count(m.registrationBuyers):'—')+card('Регистрация → покупка',m.usersReady&&m.fullHistory?pct(divide(m.registrationBuyers,m.registrations)):'—')+'</div>'+
    '<section class="card"><h2>Заказы, созданные в выбранном месяце</h2>'+table(['Показатель','Значение'],[['Людей с заказом',m.ordersReady?count(m.orderUsers):'—'],['Из них оплатили',m.fullHistory?count(m.orderBuyers):'—'],['Конверсия заказ → покупка',m.fullHistory?pct(divide(m.orderBuyers,m.orderUsers)):'—']])+
    '<p class="notice">Посещения страниц, клики и посещения вебинаров не подключены. Бесплатные заказы не считаются оплатой. Фильтр продукта выбирает точный состав заказа; это ещё не полноценная событийная воронка.</p></section>';
  if(section==='customers')body='<h1>Ценность привлечённых клиентов</h1><p>Группа регистрации '+esc(period)+'. На человека считаются оплаты всех продуктов; при выборе продукта — только его оплаты.</p><div class="club-metrics">'+
    card('Людей в группе',count(m.cohort.length))+card('С двумя и более заказами',m.fullHistory?count(m.repeatBuyers):'—')+
    card('Доля повторных покупателей',m.fullHistory?pct(divide(m.repeatBuyers,m.cohortBuyers)):'—')+card('До второго заказа, медиана',m.fullHistory&&m.medianSecond!=null?count(m.medianSecond)+' дн.':'—')+'</div>'+
    table(['Окно, дней','Созрело людей','Оплаты созревшей группы','Выручка на человека'],m.windows.map(win=>[win.days,count(win.mature)+' / '+count(win.total),m.fullHistory?money(win.amount):'—',m.fullHistory?money(win.ltv):'—']))+
    '<p class="muted">Это наблюдаемая выручка на зарегистрированного пользователя, не прогноз пожизненной прибыли. Недавние группы не сравниваются с давними как будто у них одинаковый срок наблюдения.</p>';
  if(section==='products')body='<h1>Продукты и повторные покупки</h1><section class="card"><h2>Платежи выбранного месяца</h2>'+table(['Продукт / состав заказа','Оплаты без возвращённых','Возвраты','Покупателей','Заказов','Платежей','Средний платёж'],m.products.map(row=>[
    esc(row.offer),money(row.amount),money(row.refunds),count(row.people.size),count(row.orders.size),count(row.payments),money(divide(row.amount,row.payments))
  ]))+'<p class="muted">Заказ с несколькими продуктами учитывается одной строкой без дублирования выручки. Средний платёж и средний чек заказа различаются при рассрочке.</p></section>'+
    '<section class="card"><h2>Что купила группа регистрации '+esc(period)+' за '+m.horizonDays+' дней</h2><p class="muted">Только участники, у которых прошло полное окно наблюдения.</p>'+(m.fullHistory?table(['Продукт / состав заказа','Оплаты','Покупателей'],m.cohortProducts.map(row=>[esc(row.offer),money(row.amount),count(row.people.size)])):'<p>Ожидается полная история.</p>')+'</section>'+
    '<section class="card"><h2>Первый → второй оплаченный заказ у группы '+esc(period)+'</h2>'+(m.fullHistory?table(['Последовательность','Людей'],m.paths.map(([path,value])=>[esc(path),count(value)])):'<p>Ожидается полная история.</p>')+'</section>';
  if(section==='sources')body='<h1>Качество определения источников</h1><div class="club-metrics">'+
    card('Источник известен',pct(m.sourceCoverage),count(m.known)+' человек группы регистрации')+card('Источник неизвестен',count(m.unknown))+
    card('Оплаты с известным источником',m.paymentsReady?pct(m.revenueCoverage):'—','Доля оплат выбранного месяца')+card('Не распределено расходов',money(m.unallocated))+'</div>'+
    table(['Состояние разметки','Людей группы','Все последующие оплаты'],m.quality.map(row=>[esc(row.reason),count(row.people),m.paymentsReady?money(row.amount):'—']))+
    '<section class="card"><h2>Диагностика загрузки</h2>'+table(['Проверка','Количество'],[['Платежей без сопоставленного заказа (вся история)',count(m.unmatched)],['Исключено операций внутреннего баланса и бонусов',count(m.internal)],['Неизвестных статусов платежей, не учтённых в деньгах',count(m.unknownStatus)]])+
    '<p class="muted">«Источник не сохранён» — наблюдаемый факт. Без журналов переходов нельзя утверждать, что причина — браузер, потеря cookies или ошибка конкретной формы.</p></section>';
  const costQuery=new URLSearchParams(query);costQuery.set('section',section==='home'?'money':section);
  return nav+selector+status+caution+body+(section==='money'||section==='traffic'?costEditor(state,user,m,costQuery):'')+methods;
}
