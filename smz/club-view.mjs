import {clubSummary,currentClubMonth,previousClubMonth,validClubMonth,clubSyncInterval,clubAccessEstimate,nextClubDailySync} from './club.mjs';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=value=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:2}).format(value/100);
const dateTime=value=>new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}).format(new Date(value));
const table=(headers,rows)=>rows.length?'<div class="table"><table><thead><tr>'+headers.map(value=>'<th>'+esc(value)+'</th>').join('')+
  '</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(value=>'<td>'+value+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="muted">В выбранной выборке строк пока нет.</p>';
const card=(title,value)=>'<section class="card stat"><h2>'+esc(title)+'</h2><strong>'+esc(value)+'</strong></section>';

function chart(current,previous,period) {
  const today=Number(new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',day:'2-digit'}).format());
  const days=period===currentClubMonth()?Math.min(today,current.length):current.length;
  const totals=rows=>{let sum=0;return rows.slice(0,days).map(row=>sum+=row.amount);};
  const now=totals(current),before=previous?totals(previous):[];
  const top=Math.max(...now,...before,100);
  const points=values=>values.map((value,i)=>(52+i/Math.max(days-1,1)*860).toFixed(1)+','+(230-value/top*185).toFixed(1)).join(' ');
  return '<svg class="club-chart" viewBox="0 0 960 280" role="img" aria-label="Накопленная сумма оплат клубных заказов по дням">'+
    '<line x1="52" y1="230" x2="912" y2="230" class="club-axis"/>'+
    '<text x="52" y="30">'+esc(money(top))+'</text><text x="52" y="258">1</text><text x="900" y="258">'+days+'</text>'+
    (before.length?'<polyline class="club-line previous" points="'+points(before)+'"/>':'')+
    '<polyline class="club-line" points="'+points(now)+'"/></svg>'+
    '<p class="muted">Сплошная линия — выбранный месяц'+(before.length?' · пунктир — предыдущий месяц за те же дни':'')+'.</p>';
}

export function clubPage(state,user,query,configured) {
  const selected=query.get('period');
  const period=validClubMonth(selected||'')?selected:currentClubMonth();
  const mode=query.get('view')||'sales';
  const monitor=mode==='monitor';
  const summary=clubSummary(state,period);
  const previous=clubSummary(state,previousClubMonth(period));
  const jobs=(state.gcExports||[]).filter(job=>job.scope==='club'&&job.period===period);
  const last=jobs.at(-1);
  const syncing=jobs.some(job=>['queued','polling'].includes(job.status));
  const data=Boolean(summary.snapshot);
  const stale=data&&Date.now()-summary.snapshot.syncedAt>clubSyncInterval+3600000;
  const nextAt=nextClubDailySync(Date.now(),state.clubDailyScheduledSlot);
  const seconds=Math.max(0,Math.ceil((nextAt-Date.now())/1000));
  const countdown=value=>[Math.floor(value/3600),Math.floor(value%3600/60),value%60].map(part=>String(part).padStart(2,'0')).join(':');
  const timer=configured?'<p class="muted">Автосбор продаж — ежедневно в 12:00 МСК. До следующего сбора: <span data-club-countdown="'+seconds+'">'+countdown(seconds)+'</span> · '+esc(dateTime(nextAt))+' МСК.</p><script src="/smz/club-timer.js" defer></script>':'';
  const status=!configured?'Не настроен серверный ключ GetCourse':syncing?'Обновление данных':
    last?.status==='failed'?'Не удалось обновить данные':data?'Данные получены':'Ожидается первая загрузка';
  const nav=monitor?'':'<nav aria-label="Клуб"><a href="/analytics/">Вся аналитика</a><a href="/analytics/club/">Продажи клуба</a>'+
    '<a href="/analytics/club/base/">База и продления</a><a href="/analytics/monitors/club-sales/">Монитор</a></nav>';
  const controls=monitor?'':'<div class="row"><form method="get" action="/analytics/club/">'+
    '<label>Месяц<input type="month" name="period" value="'+esc(period)+'" max="'+currentClubMonth()+'" required></label><button>Показать</button></form>'+
    '<form method="post" action="/analytics/club/"><input type="hidden" name="action" value="club-sync">'+
    '<input type="hidden" name="period" value="'+esc(period)+'"><button class="secondary"'+(!configured||syncing?' disabled':'')+'>Обновить сейчас</button></form></div>';
  const updated='<p class="'+(stale?'notice':'muted')+'" role="status">'+esc(status)+
    (data?' · '+esc(dateTime(summary.snapshot.syncedAt)):'')+(stale?' · Данные устарели':'')+'</p>'+timer;
  if(mode==='base') {
    const estimate=clubAccessEstimate(state);
    const historyJobs=(state.gcExports||[]).filter(job=>job.scope==='club-history');
    const loading=historyJobs.some(job=>['queued','polling'].includes(job.status));
    const historyStatus=!configured?'GetCourse не настроен':loading?'История покупок загружается':historyJobs.at(-1)?.status==='failed'?'Не удалось загрузить историю':estimate.complete?'История получена':'Ожидается первая загрузка истории';
    return '<h1>Клуб · расчётная база</h1>'+nav+
      '<p class="notice">Срок рассчитывается как дата оплаты заказа + число дней в названии купленного предложения. Это оценка, а не фактический доступ GetCourse. Учитываются полностью оплаченные заказы распознанных и подтверждённых V-тарифов. Ручные продления, заморозки, бонусы и перенос остатка подписки не учтены. Пересекающиеся покупки не складываются автоматически.</p>'+
      '<p role="status">'+esc(historyStatus)+(estimate.syncedAt?' · '+esc(dateTime(estimate.syncedAt))+' МСК':'')+'</p>'+
      '<p class="muted">Продажи текущего месяца обновляются ежедневно в 12:00 МСК. Полную историю можно обновить вручную.</p>'+
      '<form method="post" action="/analytics/club/base/"><input type="hidden" name="action" value="club-history-sync"><input type="hidden" name="period" value="'+esc(period)+'"><button'+(!configured||loading?' disabled':'')+'>Обновить историю сейчас</button></form>'+
      (!estimate.complete?'<p class="notice">До завершения полной загрузки данные основаны только на загруженных месяцах. Общие показатели базы пока не рассчитаны.</p>':'')+
      '<div class="club-metrics">'+card('Расчётно действующих',estimate.complete?estimate.active.length:'—')+
      card('Расчётно истекших',estimate.complete?estimate.expired.length:'—')+card('Истекают за 7 дней',estimate.complete?estimate.soon.length:'—')+
      card('Заказов без понятного срока',estimate.unknown.length)+'</div>';
  }
  const metrics='<div class="club-metrics">'+card('Оплатили клуб',data?summary.people:'—')+
    card('Оплаченные заказы',data?summary.orders:'—')+
    card('Оплаты отдельных клубных заказов',data?money(summary.amount):'—')+
    card('Тарифов в продажах',data?new Set(summary.rows.map(row=>row.code)).size:'—')+'</div>';
  const graph=data?'<section class="card"><h2>Накопленная сумма оплат</h2>'+chart(summary.daily,previous.snapshot?previous.daily:null,period)+'</section>':'';
  if(monitor) return '<section class="club-monitor"><div class="row"><h1>Клуб · '+esc(period)+'</h1><a href="/analytics/club/?period='+esc(period)+'">Открыть аналитику</a></div>'+
    updated+metrics+graph+'<p class="muted">По полностью оплаченным заказам V-тарифов · время оплаты заказа.</p></section>';
  const codes=[...new Set(summary.rows.map(row=>row.code))].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
  const byCode=codes.map(code=>{
    const orders=summary.rows.filter(row=>row.code===code);
    return [esc(code),new Set(orders.map(row=>row.userId)).size,orders.length,money(orders.reduce((sum,row)=>sum+(row.mixed?0:row.amount),0))];
  });
  const pending=summary.pending.length?'<section class="card"><h2>Новые V-коды требуют проверки</h2>'+
    summary.pending.map(code=>'<div>'+esc(code)+(user.canPreview?'<form method="post" action="/analytics/club/">'+
      '<input type="hidden" name="action" value="club-approve"><input type="hidden" name="period" value="'+esc(period)+'">'+
      '<input type="hidden" name="code" value="'+esc(code)+'"><button class="secondary">Учитывать '+esc(code)+'</button></form>':'')+'</div>').join('')+'</section>':'';
  return '<h1>Продажи клуба</h1>'+nav+controls+updated+metrics+graph+
    '<p class="muted">Учитываются уникальные люди и полностью оплаченные заказы V-тарифов. Суммы сгруппированы по дате оплаты заказа. Дневные числа людей могут пересекаться.</p>'+
    (summary.mixed?'<p class="notice">Смешанных заказов '+summary.mixed+' на '+money(summary.mixedAmount)+'. Их сумма требует распределения между продуктами.</p>':'')+
    pending+(data?'<section class="card"><h2>По V-тарифам</h2>'+table(['Тариф','Участниц','Заказов','Оплаты отдельных заказов'],byCode)+
    '<p class="muted">При смене тарифа человек может встретиться в нескольких строках. Общий счётчик людей объединён по ID GetCourse.</p></section>'+
    '<section class="card"><h2>История участия</h2><p>Из оплативших '+summary.seenBefore+' уже встречались в прошлых загруженных месяцах.</p>'+
    '<p class="muted">Для разделения на новых, продливших и вернувшихся ещё нужны полная история и интервалы платного доступа.</p></section>':'');
}
