import {archiveEntries,archiveIndex,docKinds,docStatus,selectOriginals,originalsDb} from './store.mjs';
import {unsignedFirstSet,replacementTimeline,workWindow,windowIssue} from './payment-documents.mjs';

import {db,digest,stages,month,waitSince,workFingerprint,awaitingSignature,payBreakdown,highestContractDocumentNumber,canRecalculatePayment,canRestartPayment,canReissuePaidPaymentDocuments,adCommission,trafficCommissionPlan,previousWeek,validReportWeek,weekEnd} from './store.mjs';
import {analyticsPage} from './analytics-view.mjs';
import {analyticsDataset,analyticsMetadata} from './analytics-data.mjs';
import {businessScope} from './analytics.mjs';
import {clubPage} from './club-view.mjs';
import {validClubMonth} from './club.mjs';
import {gcAllowed,gcConfigured,gcProducts,gcProduct,gcPaused,gcWorkerStatus} from './getcourse.mjs';
import {services,canFinance,canTraffic,canAnalytics} from './panel.mjs';
import {billingLine,billingUnitLabel,contractDate,contractorName,expiryMessage,isAccountant,MAX_WORK_DAYS,MIN_MANUAL_WORK_DAYS,moscowToday,paymentContractForCase,paymentContracts,paymentCustomer,paymentPurpose,paymentTemplateVersion,periodWithinContract,proposedWorkPeriod,renewalContext,renewalEnd,renewalTemplateVersion,requisitesFields,roundUnitRows,separateWorkRows,shiftContractDate,transitionContractName,transitionDetails,usesServiceRates,wholeRubleRows} from './payment-documents.mjs';
import {payoutRows,batchKey,adminRows,paymentPlanAmount,signedDocumentExport,signedRegistryFilters,signedRegistry,signedRegistryTypes,canManageTaxPlan,refundableExpenses,reimbursementTotals} from './payment-plan.mjs';
import {expertAttention,expertTypes,positionWarning,fitsContract,permitsPosition,expertDocumentContracts,expertContractKey,activePaymentContract,alternativePeriods,continuation,continuationLabels,needsContinuation,contractTypes,maximumWorkDays} from './payment-documents.mjs';
import {confirmedPosition,contractorCatalogs,contractorGroups,generatedCatalog,isCareContractor,reportCatalogsFor,workSourceFor} from './contractor-catalogs.mjs';
import {careRatesFor} from './care-services.mjs';
import {suggestPaymentRows} from './payment-estimate.mjs';
import {MAX_PAYMENT_POSITIONS,paymentPositions} from './payment-documents.mjs';
import {defaultPayoutMonth,previousPayoutMonthDays} from './payment-documents.mjs';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money=value=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(value/100);
const rubles=value=>value%100?money(value):new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB',maximumFractionDigits:0}).format(value/100);
const date=value=>value ? new Intl.DateTimeFormat('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short'}).format(new Date(value)) : '';
const route='/smz/';
const documentsRoute='/finance/documents/';
const types={contract:'Договор',calculation:'Дополнительный расчёт','contract-renewal-draft':'Проект пролонгации','contract-renewal-signed':'Соглашение о пролонгации',
  'generated-act':'Заказ и акт',act:'Документы с подписью команды',signed:'Документы с подписью исполнителя',payment:'Платёжка',receipt:'Чек'};
const people={staff:'Исполнитель',admin:'Главный администратор',curator:'Куратор'};
const hidden=(name,value)=>'<input type="hidden" name="'+name+'" value="'+esc(value)+'">';
const getlink=(label,query)=>'<a href="'+route+esc(query)+'">'+esc(label)+'</a>';
const input=(label,name,type='text',value='',attrs='')=>'<label>'+esc(label)+'<input type="'+type+'" name="'+name+'" value="'+esc(value)+'" '+attrs+'></label>';
const area=(label,name,value='',attrs='')=>'<label>'+esc(label)+'<textarea name="'+name+'" '+attrs+'>'+esc(value)+'</textarea></label>';
const select=(label,name,options,value)=>'<label>'+esc(label)+'<select name="'+name+'">'+options.map(([key,title])=>'<option value="'+esc(key)+'"'+(value===key?' selected':'')+'>'+esc(title)+'</option>').join('')+'</select></label>';
const check=(label,name,value,required=false)=>'<label><input type="checkbox" name="'+name+'"'+(value?' checked':'')+
  (required?' required':'')+'> '+esc(label)+'</label>';
const button=(label,secondary=false,attributes='')=>'<button'+(secondary?' class="secondary"':'')+(attributes?' '+attributes:'')+'>'+esc(label)+'</button>';
const block=(title,body)=>'<section class="card"><h2>'+esc(title)+'</h2>'+body+'</section>';
const details=(title,body)=>'<details><summary>'+esc(title)+'</summary>'+body+'</details>';
const completedStep=(title,body)=>'<details class="completed-step"><summary>'+esc(title)+'</summary>'+body+'</details>';
const form=(query,action,fields,label,more='',upload=false,submitAttributes='')=>'<form method="post" action="'+route+esc(query)+'"'+(upload?' enctype="multipart/form-data"':'')+'>'+hidden('action',action)+more+(fields?'<div class="fields">'+fields+'</div>':'')+button(label,!fields,submitAttributes)+'</form>';
const table=(headers,rows,empty='Пока здесь пусто.',responsive=false)=>rows.length?'<div class="table"><table><thead><tr>'+headers.map(label=>'<th>'+esc(label)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map((cell,index)=>'<td'+(responsive?' data-label="'+esc(headers[index])+'"':'')+'>'+(responsive?'<span>'+cell+'</span>':cell)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>':'<p class="muted">'+esc(empty)+'</p>';
const expertFields=([title,appearance,rate,duration,format,materials]=[],removable=false)=>'<fieldset class="card" data-service-component><legend>Мероприятие</legend>'+
  input('Тема','title','text',title,'required maxlength="240"')+
  '<div class="grid">'+select('Формат','format',['Прямой эфир','Видеоурок','Встреча'].map(x=>[x,x]),format)+
  input('Дата мероприятия','appearance','date',appearance,'required max="'+moscowToday()+'"')+
  input('Фактическая длительность, мин','duration','number',duration,'required min="1" max="1440" step="1"')+
  input('Стоимость мероприятия, ₽','rate','text',rate,'required inputmode="decimal" maxlength="24"')+'</div>'+
  '<details'+(materials?' open':'')+'><summary>Есть дополнительные материалы</summary>'+
  '<p>Если вы передаёте презентацию, памятку или отдельную запись, добавьте ссылку на каждый материал. Запись самого мероприятия передаётся автоматически.</p>'+
  area('Ссылки на дополнительные материалы (по одной в строке)','materials',materials,'maxlength="2000" placeholder="https://…"')+'</details>'+
  (removable?button('Убрать мероприятие',true,'type="button" data-remove-component'):'')+'</fieldset>';
const expertRows=rows=>'<div data-service-components data-position-limit="Infinity">'+
  '<div data-component-list>'+(rows.length?rows:[undefined]).map((row,index)=>expertFields(row,true)).join('')+'</div>'+
  '<template>'+expertFields(undefined,true)+'</template>'+button('Добавить мероприятие',true,'type="button" data-add-component')+'</div>';
function expertNotice(reasons,period){
  if(!reasons?.length)return '';
  return '<div class="notice" data-expert-attention role="status"><strong>Требует внимания · '+esc(payoutMonth(period))+
    '</strong><ul>'+reasons.map(reason=>'<li>'+esc(reason)+'</li>').join('')+'</ul></div>';
}
export function renderExpertPayout(path,{sent=false,names={},rows=[],message='',entries=[]}={}) {
  const links=entries.length?'<h2>Мои заявки</h2><ul>'+entries.map(entry=>'<li><a href="'+esc(path+'document/'+entry.id+'/')+'">'+
    esc(entry.submission.lines[0]?.title||'Заявка')+' · '+esc(money(entry.submission.amount))+'</a>'+expertNotice(entry.reasons,entry.submission.period)+'</li>').join('')+'</ul>':'';
  const content=sent?'<p role="status">Заявка уже передана организатору. Повторно заполнять форму не нужно.</p><p><a href="'+esc(path)+'">К моим заявкам</a></p>':
    '<p>Укажите проведённые мероприятия. Если выступления прошли в разных месяцах, заявка попадёт в месяц последнего выступления.</p>'+
    '<form method="post" action="'+esc(path)+'" data-expert-form><div class="grid">'+
    input('Фамилия','lastName','text',names.lastName,'required maxlength="100" autocomplete="family-name"')+
    input('Имя','firstName','text',names.firstName,'required maxlength="100" autocomplete="given-name"')+
    '</div><div data-expert-patronymic'+(names.patronymic?'':' hidden')+'>'+
    input('Отчество','patronymic','text',names.patronymic,'maxlength="100" autocomplete="additional-name"')+'</div>'+
    '<div data-expert-choice hidden><label>Выберите эксперта<select name="selection"><option value="">Выберите себя</option></select></label></div>'+
    '<p role="status" data-expert-status></p>'+expertRows(rows)+
    '<p>'+button('Продолжить к акту',false,'data-expert-submit disabled')+'</p></form>';
  const restore=details('Открыть мои заявки на другом устройстве','<form method="post" action="'+esc(path)+'">'+hidden('action','restore')+
    input('Фамилия','lastName','text','','required')+input('Имя','firstName','text','','required')+input('Отчество','patronymic')+
    input('Номер договора','contractNumber','text','','required')+input('Дата договора','contractDate','date','','required')+
    input('Последние восемь цифр счёта','digits','text','','required inputmode="numeric" pattern="[0-9]{8}"')+button('Открыть заявки')+'</form>');
  return expertPage(restore+(message?'<p class="notice" role="alert">'+esc(message)+'</p>':'')+links+content);
}
function expertPage(content) {
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<title>Выплата гостю-эксперту</title><link rel="stylesheet" href="/smz/style.css"></head><body><main><h1>Выплата гостю-эксперту</h1>'+
    content+'</main><script src="/smz/service-components.js?v=expert3" defer></script></body></html>';
}
export function renderExpertDocuments(back,path,{access=false,entry,reasons=[],split=false,receipt=false,awaitingContract=false,confirmationNeeded=false,accountDigitsRequired=false,contracts=[],rows,contract='',message=''}={}) {
  const notice=(message?'<p class="notice" role="alert">'+esc(message)+'</p>':'')+expertNotice(reasons,entry?.submission.period);
  if(access) return expertPage(notice+'<form method="post" action="'+esc(path)+'"><p>Подтвердите личную ссылку, чтобы открыть свои заявки и документы.</p>'+button('Открыть мои документы')+'</form>');
  if(!entry) return expertPage(notice+'<p><a href="'+esc(back)+'">Открыть форму заявки</a></p>');
  if(split)return expertPage(notice+block('Заявка сохранена','<p>Мероприятия относятся к разным договорам. Подготовьте отдельный акт по каждому. Общая сумма сохранится.</p>'+
    '<form method="post" action="'+esc(path)+'">'+hidden('action','split')+hidden('revision',entry.submission.revisionAt||entry.submission.at)+button('Разделить по договорам')+'</form>'));
  if(receipt||awaitingContract) return expertPage(notice+block('Заявка отправлена',
    (awaitingContract&&!reasons.length?'<p>Нужно уточнить договор и даты мероприятий. После уточнения откройте «Мои заявки».</p>':'')+
    '<p role="status">Организатор получил заявку. Повторно заполнять форму не нужно.</p>'+
    '<p>Мероприятий — '+entry.submission.lines.length+' · К выплате '+esc(money(entry.submission.amount))+'</p>'+
    '<a href="'+esc(back)+'">Мои заявки</a>'));
  if(confirmationNeeded) return expertPage('<p><a href="'+esc(back)+'">Мои заявки</a></p>'+notice+
    block('Заявка сохранена · откройте акт','<p>Укажите данные из своего подписанного договора.</p><form method="post" action="'+esc(path)+'">'+
      hidden('action','confirm-contract')+input('Номер договора','contractNumber','text','','required maxlength="250"')+
      input('Дата договора','contractDate','date','','required')+(accountDigitsRequired?
        input('Последние четыре цифры вашего счёта','accountDigits','text','','required inputmode="numeric" pattern="[0-9]{4}" maxlength="4"'):'')+
      button('Открыть акт')+'</form>'));
  const sub=entry.submission, doc=sub.expertSignature||sub.document?.kind==='expertAct'?sub.document:null;

  const download=(kind,label)=>'<p><a href="'+esc(path+kind+'/')+'">'+esc(label)+'</a></p>';
  const returned=sub.returned?'<p role="status">Организатор вернул акт на правку. '+esc(sub.returned.reason||'')+'</p>':'';
  const signed=sub.expertSignature?'<p role="status">'+(sub.paid?'Оплата отмечена':'Акт передан на оплату')+'</p>'+download('signed','Скачать файл с моей подписью')+
    (sub.finalSignature?download('final','Скачать акт с обеими подписями'):''):'';
  const options=contracts.map(item=>[item.key,'№ '+item.number+' от '+contractDate(item.date)]);
  const editor=!options.length?'':'<form data-act-editor method="post" action="'+esc(path)+'">'+hidden('action','generate')+
    hidden('revision',doc?.version||sub.revisionAt||sub.at)+
    select('Договор','contract',options.length>1?[['','Выберите договор'],...options]:options,contract||doc?.contractKey||sub.draftContract||(options.length===1?options[0][0]:''))+
    '<p>Дата акта и даты под подписями — '+contractDate(doc?.actDate||sub.documentHistory?.at(-1)?.actDate||moscowToday())+'.</p>'+
    expertRows(rows||sub.lines.map(row=>[row.title,row.appearance,String(row.amount/100),row.duration,row.format,row.materials]))+
    '<p role="status" data-save-state></p><p>'+button('Сформировать акт')+'</p></form>';
  const sign=doc&&!rows&&!sub.expertSignature&&!sub.issue?'<form method="post" enctype="multipart/form-data" action="'+esc(path)+'">'+
    '<p>Подпишите скачанный акт и приложите PDF до 8 МБ.</p>'+hidden('action','sign')+hidden('version',doc.version)+input('Подписанный акт, PDF','file','file','','required accept=".pdf"')+
    check('Проверил акт и подписал его', 'confirmed',false,true)+button('Передать на оплату')+'</form>':'';
  const withdraw=sub.expertSignature&&!sub.prepared&&!sub.paid&&doc?details('Исправить после отправки',
    '<form method="post" action="'+esc(path)+'">'+hidden('action','withdraw')+hidden('version',doc.version)+
    '<p>Акт уйдёт из очереди оплаты до новой подписи.</p>'+button('Отозвать и исправить',true)+'</form>'):'';
  const issue=sub.issue?'':
    details('Сообщить об ошибке в реквизитах','<form method="post" action="'+esc(path)+'">'+hidden('action','report-error')+
    input('Что исправить','reason','text','','required maxlength="500"')+button('Передать организатору',true)+'</form>');
  return expertPage('<p><a href="'+esc(back)+'">Мои заявки</a></p>'+notice+returned+
    block(doc?'Акт № '+doc.number+' от '+contractDate(doc.actDate):'Проверьте проект акта',
      '<p>'+esc(entry.name)+' · '+esc(money(sub.amount))+' · '+esc(payoutMonth(sub.period))+'</p>'+
      (doc&&!rows?'<div data-current-act>'+download('draft','Скачать акт')+signed+sign+withdraw+'</div>':'')+
      (editor&&!sub.expertSignature?'<details'+(!doc||message?' open':'')+'><summary>Исправить данные мероприятий</summary>'+
        '<p>После изменения данных сформируйте и подпишите новый PDF.</p>'+editor+'</details>'+issue:'')));
}
const fileList=files=>table(['Тип','Файл','Добавлен'],files.map(file=>[types[file.type],getlink(file.name,'file/'+file.id),date(file.at)]),'Файлы ещё не прикреплены.');
const total=(item,category)=>item.work.reduce((sum,row)=>sum+(category&&row.category!==category?0:row.amount),0);
const emailInput=value=>input('Почта','email','email',value,'required autocomplete="username"');
const formatPeriod=item=>item.label||item.period;
const payoutMonth=period=>new Intl.DateTimeFormat('ru-RU',{month:'long',timeZone:'UTC'}).format(new Date(period+'-01T00:00:00Z'))+
  ' '+period.slice(0,4)+' года';
const fieldAmount=(label,value='')=>input(label,'amount','text',value,'required inputmode="decimal"');
const reviewActions={
  review:[['admin','accept','Принять заявку'],['admin','return','Вернуть на правку']],
  documents:[['admin','send','Отметить отправку на подпись']],
  signature:[['admin','signed','Подтвердить обе подписи']],
  payment:[['curator','prepared','Платёжка готова']],
  prepared:[['admin','paid','Подтвердить выплату']],
  receipt:[['admin','received','Подтвердить получение чека']]
};
const isStaff=user=>user.role==='staff';
function entry(query) {
  const fields=emailInput()+input('Пароль','password','password','','required autocomplete="current-password"');
  return '<section class="card login"><h1>Вход в кабинет</h1>'+
    (query.get('changed')==='1'?'<p class="notice">Пароль изменён. Войдите с новым паролем.</p>':'')+
    '<p class="muted">При первом входе введите свою почту в обоих полях.</p>'+
    form('','login',fields,'Войти',hidden('returnTo',query.get('returnTo')||'/'))+'</section>';
}
function upload(query,typeOptions,key) {
  return details('Прикрепить файл',form(query,'file',select('Тип документа','type',typeOptions)+input('Файл','file','file','','required accept=".pdf,.docx,.xlsx,.jpg,.jpeg,.png"'),'Прикрепить',key,true));
}
function editWork(query,key,row={},correction=false) {
  return form(query,correction?'correct-service':'work',input('Наименование услуги или работы','title','text',row.title,'required maxlength="500"')+
    '<div class="grid">'+input('Дата выполнения или начала периода','start','date',row.start,'required')+input('Дата завершения периода','end','date',row.end)+'</div>'+
    select('Тип работы','category',[['main','Основная'],['extra','Дополнительная']],row.category)+
    (correction?hidden('paymentMode','billable'):select('Как учесть работу','paymentMode',[['report-only','Только для отчёта'],['billable','Добавить сумму к выплате']],!row.id||row.amount>0?'billable':'report-only'))+
    '<div class="grid">'+input('За что указана цена','unit','text',row.unit?billingUnitLabel(row.unit):'',
      'maxlength="80" placeholder="Например, 1 рассылку"')+
    input('Количество','quantity','text',row.quantity,'inputmode="decimal"')+
    input('Цена за единицу, ₽','price','text',row.price===undefined?'':row.price/100,'inputmode="decimal"')+'</div>'+
    (row.id&&row.amount>0&&!row.unit?input('Сумма по старой записи, ₽','amount','text',row.amount/100,'inputmode="decimal"'):'')+
    area('Результат или ссылка','result',row.result),
    row.id?'Сохранить':'Добавить работу',key+hidden('work',row.id||''));
}
const componentKinds=[['service','Услуга'],['work','Произведение']];
function componentFields(component={}) {
  return '<fieldset data-service-component><legend>Позиция</legend><div class="grid">'+
    select('Вид','componentKind',componentKinds,component.kind)+
    input('Наименование','componentTitle','text',component.title,'maxlength="500"')+
    input('Сумма, ₽','componentAmount','number',component.amount?component.amount/100:'','min="1" max="9999999999" step="1"')+
    '</div><button type="button" class="secondary" data-remove-component>Убрать позицию</button></fieldset>';
}
function componentSummary(row) {
  if(row.careLine&&row.careChannels?.length) return '<p class="muted">Каналы: '+esc(row.careChannels.join(', '))+'</p>';
  if(row.careDetails?.length) return details('Что входит в общую сумму',
    (row.catalogContext?'<p>Контекст: '+esc(row.catalogContext)+'</p>':'')+
    '<ul>'+row.careDetails.map(title=>'<li>'+esc(title)+'</li>').join('')+'</ul>'+
    (row.careMaterials?.length?'<p>Переданные материалы</p><ul>'+row.careMaterials.map(title=>'<li>'+esc(title)+'</li>').join('')+'</ul>':'')+
    (row.careChannels?.length?'<p>Каналы: '+esc(row.careChannels.join(', '))+'</p>':''));
  return row.components?.length?details('Из чего состоит услуга',table(['Вид','Наименование','Сумма'],row.components.map(component=>[
    component.kind==='work'?'Произведение':'Услуга',esc(component.title),rubles(component.amount)
  ]))):'';
}
function editService(query,key,row={},correction=false) {
  const components=row.components||[];
  const optional='<details data-service-components data-position-limit="'+MAX_PAYMENT_POSITIONS+'"'+(components.length?' open':'')+'><summary>Из чего состоит услуга</summary>'+
    '<p class="muted">При необходимости перечислите услуги и произведения. Сумма позиций должна совпадать с общей суммой услуги.</p>'+
    '<div data-component-list>'+(components.length?components.map(componentFields).join(''):componentFields())+'</div>'+
    '<template>'+componentFields()+'</template><button type="button" class="secondary" data-add-component>Добавить позицию</button></details>';
  return form(query,correction?'correct-service':'work',hidden('flatService','1')+input('Наименование услуги','title','text',row.title,'required maxlength="500"')+
    input('Сумма за услугу, ₽','amount','number',row.amount?row.amount/100:'','required min="1" max="9999999999" step="1"')+
    workDateInputs(null,row.start,row.end)+
    hidden('category',row.category||'main')+optional,row.id?'Сохранить услугу':'Добавить услугу',key+hidden('work',row.id||''));
}
function editPaymentEntry(query,key,kind,savedTotal,row={}) {
  const work=kind==='work';
  const perUnit=Boolean(row.unit&&row.price&&row.quantity);
  return form(query,'work',hidden('entryKind',kind)+
    input(work?'Какой материал вы передали':'Что вы сделали','title','text',row.title,'required maxlength="500"')+
    '<div data-payment-pricing data-prior-total="'+esc((savedTotal-(row.amount||0))/100)+'">'+check('Рассчитать по количеству','perUnit',perUnit)+
    '<div data-fixed-price>'+input('Сумма за одну услугу, ₽','amount','number',!perUnit&&row.amount?row.amount/100:'','min="10" max="9999999990" step="10"')+'</div>'+
    '<fieldset data-unit-price><legend>Цена и количество</legend><div class="grid">'+
    input('За что указана цена','unit','text',row.unit?billingUnitLabel(row.unit,kind):'',
      'maxlength="80" placeholder="Например, 1 сценарий или 2 текста"')+
    input('Цена за единицу, ₽ (кратно 10 ₽)','price','number',perUnit?row.price/100:'','min="10" max="9999999990" step="10"')+
    input('Фактическое количество таких единиц','quantity','number',row.quantity,'min="1" max="9999999" step="1"')+
    '</div><output data-calculated-price aria-live="polite"></output></fieldset>'+
    '<output class="entry-total" data-projected-total aria-live="polite">Общий итог: '+rubles(savedTotal)+'</output></div>'+
    hidden('category',row.category||'main'),row.id?'Сохранить':work?'Добавить произведение':'Добавить услугу',
    key+hidden('work',row.id||''));
}
function entryAmount(row) {
  if(row.needsRate) return 'Уточнить количество и цену';
  if(!row.amount) return 'Без отдельной оплаты';
  const {label,quantity,price}=billingLine(row);
  return '<span class="muted">'+esc(quantity)+' × '+rubles(price)+' за '+esc(label)+'</span><br>'+
    (row.flatService?rubles(row.amount):money(row.amount));
}
function signaturesPage(state) {
  const pending=state.cases.filter(item=>item.contractorFirst&&item.status==='signature'&&state.files.some(file=>file.item===item.id&&file.type==='signed'));
  return '<h1>Документы на подпись</h1>'+table(['Подрядчик','Заказ и акт','Сумма','Действие'],pending.map(item=>[
    esc(state.users.find(user=>user.id===item.owner)?.name),'№ '+esc(item.document.number),rubles(item.document.total),
    getlink('Открыть и подписать','?case='+item.id)
  ]),'Документов на подпись пока нет.');
}
function careRatePage(state,query) {
  const requested=query.get('from')||'';
  const from=/^\d{4}-(0[1-9]|1[0-2])$/.test(requested)?requested:month();
  const rates=careRatesFor(state,from);
  const selector='<form method="get" class="row" action="/finance/care-rates/">'+
    input('Месяц начала действия','from','month',from,'required')+button('Показать',true)+'</form>';
  const fields=contractorCatalogs.care.catalog.map(group=>details(group.title,table(['Позиция','Единица','Цена, ₽'],group.items.map(position=>[
    esc(position.title),esc(billingUnitLabel(position.unit,position.kind)),input('','rate-'+position.id,'number',rates[position.id],
      'min="1" max="9999999999" step="1" aria-label="'+esc(position.title)+'"')
  ])))).join('');
  return '<h1>Расценки отдела заботы</h1>'+selector+
    '<p>Тарифы уже заполнены. Здесь можно изменить цену или отключить позицию, оставив поле пустым. Сохранённая версия действует с выбранного месяца.</p>'+
    form('?tab=care-rates&from='+from,'save-care-rates',fields,'Утвердить расценки',
      hidden('from',from)+hidden('rateVersion',digest(JSON.stringify(state.careRates||{}))));
}
function paymentQueuePage(state) {
  const queue=state.cases.filter(item=>['payment','prepared','receipt'].includes(item.status))
    .sort((left,right)=>left.changed.localeCompare(right.changed));
  const row=item=>[
    esc(state.users.find(user=>user.id===item.owner)?.name),esc(formatPeriod(item)),
    money(item.paid?.amount??item.reports.at(-1)?.amount??0),
    getlink(item.status==='receipt'?'Открыть выплату':'Перейти к оплате','?case='+item.id)
  ];
  const headings=['Подрядчик','Период','Сумма','Действие'];
  return '<h1>К оплате</h1>'+block('Ожидают перевода',
    table(headings,queue.filter(item=>item.status!=='receipt').map(row),'Выплат к оплате пока нет.'))+
    block('Ожидают чек',table(headings,queue.filter(item=>item.status==='receipt').map(row),'Все чеки получены.'));
}
function bankDetails(document) {
  const missing=['account','bik','bank'].filter(key=>!document.requisites[key]);
  return '<p><strong>К переводу '+(document.flatServices?rubles(document.total):money(document.total))+'</strong></p>'+
    (missing.length?'<p class="setup-alert">В этой выплате отсутствуют банковские реквизиты: '+esc(missing.map(key=>requisitesFields[key]).join(', '))+'. Сверьте их перед переводом.</p>':'')+
    table(['Реквизиты получателя','Значение'],Object.entries(requisitesFields)
      .map(([key,label])=>[esc(label),esc(document.requisites[key]||'—')]),'Реквизиты не заполнены.')+
    '<label for="payment-purpose">Назначение платежа</label><textarea id="payment-purpose" readonly rows="3">'+esc(paymentPurpose(document))+'</textarea>'+
    '<button type="button" data-copy-payment>Скопировать назначение</button> <span id="payment-copy-status" role="status"></span><script defer src="/smz/payment-copy.js"></script>';
}
function casePage(state,user,item) {
  if(isStaff(user)&&(!user.accountant||item.owner===user.id)) return paymentPage(state,user,item);
  const admin=isAccountant(user), staff=false, curator=user.role==='curator'&&!admin;
  const query='?case='+item.id, key=hidden('case',item.id)+hidden('caseVersion',item.version);
  const workQuery=item.label?'?workCase='+item.id:'?period='+item.period;
  const phase=stages[item.status][0];
  const steps=['Отчёт и заявка','Подписанные документы','Выплата','Чек'];
  const current=steps.indexOf(phase);
  const report=item.reports.at(-1);
  const editable=staff&&['draft','revision'].includes(item.status);
  const person=state.users.find(entry=>entry.id===item.owner);
  // The current breakdown is enabled for this payout while the other discrepancies are reviewed.
  const showCurrentBreakdown=admin&&item.id==='ZYx32G8Z8XcSRJdaA9EJqmLzDEi7iZCe'&&
    ['draft','revision'].includes(item.status)&&item.paymentTransition&&!item.paymentTransition.completedAt;
  const files=state.files.filter(file=>file.item===item.id&&file.type!=='calculation'&&(admin||file.type!=='payment'));
  const showWork=!curator;
  let html='<p>'+getlink('← Все расчёты',staff?'?tab=calculations':'')+'</p><h1>'+esc(formatPeriod(item))+'</h1><p class="muted">'+esc(staff?'Ваш расчёт':person?.name)+'</p>';
  html+='<ol class="steps">'+steps.map((step,num)=>'<li class="'+(num===current&&item.status!=='closed'?'current':num<current||item.status==='closed'?'done':'')+'">'+(num+1)+'. '+esc(step)+'</li>').join('')+'</ol>';
  const contractorFile=files.findLast(file=>file.type==='signed');
  const newSignature=item.contractorFirst&&item.status==='signature';
  const payNow=item.contractorFirst&&admin&&item.status==='prepared';
  const startPayment=item.contractorFirst&&admin&&item.status==='payment';
  const signedByBoth=files.findLast(file=>file.type==='act');
  const receiveReceipt=item.contractorFirst&&admin&&item.status==='receipt';
  const receiptFile=files.findLast(file=>file.type==='receipt');
  html+='<section class="card action"><h2>'+esc(newSignature?'Подписание заказа и акта':payNow?'Оплатите в банке':stages[item.status][1])+'</h2>'+
    (!newSignature&&!payNow&&stages[item.status][2]?'<p>'+esc(people[stages[item.status][2]])+'</p>':'')+
    (item.status==='revision'?'<p class="break">'+esc(item.comment)+'</p>':'')+
    (item.status==='receipt'&&!user.testRun&&process.env.SMZ_RECEIPT_EMAIL?'<p class="break">'+esc(process.env.SMZ_RECEIPT_EMAIL)+'</p>':'')+
    (item.appearance?'<p>Дата выступления '+date(item.appearance)+'</p>':'')+
    (newSignature&&admin?(contractorFile?
      '<p>Скачайте комплект с подписью подрядчика, подпишите со стороны заказчика и загрузите итоговый PDF.</p>'+
      fileList([contractorFile])+form(query,'file',input('PDF с обеими подписями','file','file','','required accept=".pdf"'),
        'Загрузить подписанный комплект',key+hidden('type','act'),true):
      '<p>Ожидается подписанный файл от подрядчика.</p>'):'')+
    (startPayment?'<p>Сначала возьмите заявку в оплату. После этого подрядчик не сможет отозвать её.</p>'+
      form(query,'prepared','','Начать оплату',key):'')+
    (payNow?bankDetails(item.document)+
      (signedByBoth?'<p>'+getlink('Скачать заказ и акт с обеими подписями','file/'+signedByBoth.id)+'</p>':
        contractorFile?'<p>'+getlink('Скачать комплект от подрядчика','file/'+contractorFile.id)+'</p>':'')+
      '<p>После перевода укажите фактическую дату и отметьте выплату.</p>'+
      form(query,'paid',input('Дата перевода','date','date',moscowToday(),'required max="'+moscowToday()+'"')+
        input('Номер платёжки, если нужно','reference','text',item.paymentRef),'Отметить выплату',key):'')+
    (receiveReceipt?(receiptFile?fileList([receiptFile]):
      form(query,'file',input('Файл чека','file','file','','required accept=".pdf,.jpg,.jpeg,.png"'),'Прикрепить чек',key+hidden('type','receipt'),true)):'')+
    (startPayment||payNow||(receiveReceipt&&!receiptFile)?[]:reviewActions[item.status]||[]).filter(([role,action])=>(role===user.role||admin)&&(!newSignature||action!=='signed')).map(([,action,label])=>{
      const choices=paymentContracts(person);
      const fields={return:area('Что исправить','comment','','required'),paid:input('Дата фактической выплаты','date','date','','required'),prepared:input('Номер или реквизиты платёжки','reference'),
        accept:report?.automated&&choices.length>1?select('Договор','documentContract',choices.map(entry=>[entry.date,contractDate(entry.date)]),choices[0].date):''};
      return form(query,action,fields[action]||'',label,key);
    }).join('')+'</section>';
  const cards=[];
  if(showWork&&!item.contractorFirst) cards.push(['Основные работы',money(total(item,'main'))],['Допработы',money(total(item,'extra'))]);
  if(report&&!payNow&&!item.paid) cards.push([['review','revision'].includes(item.status)?'Заявлено':'К выплате',money(report.amount)]);
  if(item.paid) cards.push(['Выплачено '+date(item.paid.date),money(item.paid.amount)]);
  if(cards.length) html+='<div class="stats">'+cards.map(([label,value])=>'<div class="card stat">'+esc(label)+'<strong>'+esc(value)+'</strong></div>').join('')+'</div>';
  if(item.paymentRef && !staff) html+='<p class="break">Платёжка '+esc(item.paymentRef)+'</p>';
  if(item.document&&(admin||curator)&&!payNow&&!startPayment&&(!item.contractorFirst||item.paid)) {
    html+=block('Назначение платежа','<textarea id="payment-purpose" readonly aria-label="Назначение платежа" rows="3">'+esc(paymentPurpose(item.document))+'</textarea>'+
      '<button type="button" data-copy-payment>Скопировать назначение</button> <span id="payment-copy-status" role="status"></span><script defer src="/smz/payment-copy.js"></script>');
  }
  if(item.document&&admin&&!payNow&&(!item.contractorFirst||item.paid)) {
    html+=block('Реквизиты для выплаты',table(['Поле','Значение'],Object.entries(requisitesFields)
      .map(([key,label])=>[esc(label),esc(item.document.requisites[key])]),'Реквизиты не заполнены.'));
  }
  if(admin&&item.status==='review'&&report?.automated) {
    html+=block('Исправить услугу',item.work.filter(row=>row.amount>0).map(row=>details(row.title,row.flatService?
      editService(query,key,row,true):editWork(query,key,row,true))).join(''));
  }
  if(showWork) {
    if(item.contractorFirst) html+=details('Услуги по выплате',table(['Услуга','Период','Сумма'],separateWorkRows(report.work.filter(row=>row.amount>0)).map(row=>[
      esc(row.title)+componentSummary(row),date(row.start)+' — '+date(row.end),entryAmount(row)
    ]),'Услуг пока нет.'));
    else if(!showCurrentBreakdown) html+=block('Работы',table(['Работа','Период','Тип','Стоимость','Результат'],separateWorkRows(item.work).map(row=>[
      esc(row.title),date(row.start)+(row.end!==row.start?' — '+date(row.end):''),row.category==='extra'?'Дополнительная':'Основная',
      row.needsRate?'Уточнить количество и цену':row.amount>0?money(row.amount):'Только для отчёта',esc(row.result)
    ]),'Работ пока нет.')+(editable?'<p>'+getlink('Добавить или изменить работу',workQuery)+'</p>':''));
    if(editable) html+=block('Итоговый отчёт',form(query,'report',area('Итоги периода','report',report?.report,'required')+
      fieldAmount('Сумма к выплате, ₽',total(item)/100)+area('Пояснение, если сумма отличается от записей','reason',report?.reason),'Отправить заявку',key));
    if(report&&!item.contractorFirst) html+=(showCurrentBreakdown?details:block)(
      showCurrentBreakdown?'История заявок':'Согласованный перечень услуг и версии заявки',
      item.reports.map((entry,index)=>details('Версия '+(index+1)+' · '+date(entry.at)+' · '+money(entry.amount),
      '<p class="break">'+esc(entry.report)+'</p>'+(entry.reason?'<p class="break">'+esc(entry.reason)+'</p>':'')+
      table(['Работа','Стоимость'],separateWorkRows(entry.work).map(row=>[esc(row.title),
        row.needsRate?'Уточнить количество и цену':row.included?'Включено':money(row.amount)])))).reverse().join(''));
  }
  if(!curator) {
    const documents=fileList(files)+(admin&&!item.contractorFirst?upload(query,Object.entries(types).filter(([key])=>!['contract','generated-act'].includes(key)),key):
      admin&&['payment','prepared'].includes(item.status)?upload(query,[['payment','Платёжка']],key):'');
    html+=item.contractorFirst?details('Все документы расчёта',documents):block('Документы расчёта',documents);
    html+=adminWorkLinks(state,user,item)+paymentAttachments(state,item);
  }
  if(user.role==='admin'&&item.paymentRevisions?.some(revision=>revision.files?.length)) {
    html+=details('Предыдущие комплекты',fileList(item.paymentRevisions.flatMap(revision=>revision.files||[])));
  }
  if(admin&&item.contractorFirst&&contractorFile&&['payment','prepared','receipt','closed'].includes(item.status)) {
    html+=details('Прикрепить итоговый подписанный PDF',form(query,'file',
      input('Итоговый подписанный PDF','file','file','','required accept=".pdf"'),
      'Показать файл подрядчику',key+hidden('type','act'),true));
  }
  if(admin && stages[item.status][2]==='staff'&&(!item.contractorFirst||!contractorFile||item.status==='receipt')) html+=details('Напомнить исполнителю',form(query,'remind',area('Сообщение','message',stages[item.status][1]),'Отправить в кабинет',key));
  if(admin && item.sync) html+=block('YouGile',item.sync.uncertain?'<p>Нужно сверить карточку в YouGile. Ответ о создании мог потеряться.</p>'+form(query,'link-task',input('ID найденной карточки','task','text','','required'),'Связать карточку',key)+form(query,'clear-task',check('Я проверил: карточки нет в YouGile','confirmed',false),'Разрешить создание',key):item.sync.error?'<p>'+esc(item.sync.error)+'</p>'+form(query,'retry','','Повторить синхронизацию',key):'<p>'+(item.sync.pending?'Ожидает синхронизации':'Синхронизировано')+'</p>');
  if(item.history.length) html+=block('История',table(['Дата','Кто','Действие'],item.history.slice().reverse().map(entry=>[date(entry.at),esc(entry.by),esc(entry.note)])));
  const careProfile=isCareContractor(person);
  const reportCatalogs=reportCatalogsFor(person);
  const reporting=reportCatalogs.length>0;
  if(admin&&item.paymentTransition&&!item.paymentTransition.completedAt) {
    const stage=item.paymentTransition;
    const current=transitionDetails(item,person,state);
    const {period,contract,rows,readyRows}=current;
    if(showCurrentBreakdown) {
      const visibleRows=paymentTransitionDisplayRows(state,item,person,current);
      html+=block('Текущая детализация выплаты',
        '<p>'+(readyRows?'Подтверждено в детализации подрядчика.':'Предварительные позиции. Детализация ещё не подтверждена.')+'</p>'+
        table(['Позиция','Расценка и сумма'],visibleRows.map(row=>[esc(row.title),entryAmount(row)]),
          'Подрядчик ещё не сохранил позиции.',true));
    }
    const entries=rows.map(row=>[row.title,row.unit||'',row.quantity||'',row.price?row.price/100:'',row.kind||'service'].join('\t')).join('\n');
    const editor=form(query,'save-transition-rows',
      '<p>Столбцы через табуляцию: наименование, единица, количество, цена за единицу в рублях, тип (service или work).</p>'+
      area('Фактические позиции','transitionRows',entries,'required maxlength="48000" rows="6"')+
      check('Подтверждаю фактически выполненные работы и расценки','verified',false),'Сохранить детализацию',key);
    html+=block('Одноразовый этап заказа и акта',
      '<p>К выплате '+rubles(stage.amount)+(stage.amount!==stage.original?' · исходно '+money(stage.original):'')+'</p>'+
      '<p>'+(readyRows?'Детализация сходится с суммой выплаты.':'Требуется сверить фактические работы с суммой выплаты.')+'</p>'+
      (readyRows?details('Изменить детализацию',editor):editor)+
      contractPeriodSummary(contract)+
      (contract?.ends?details('Уточнить фактический период',form(query,'save-transition-period',
        workDateInputs(contract,period?.start,period?.end,true,workWindow(state,item)),'Сохранить период',key)):''));
  } else if(admin&&(careProfile||reporting)&&['draft','revision'].includes(item.status)) {
    const source=(reporting?workSourceFor(item):item.careSource)||{};
    const contractOptions=paymentContracts(person).map(contract=>[contract.date,
      contractDate(contract.date)+(contract.ends?' — '+contractDate(contract.ends):' (без даты окончания)')]);
    const catalogs=reportCatalogs.map(key=>details('Каталог · '+contractorCatalogs[key].label,
      contractorCatalogs[key].catalog.map(group=>details(group.title,table(['Код','Позиция','Единица','Цена по умолчанию, ₽'],
        group.items.map(position=>[esc(position.id),esc(position.title),esc(billingUnitLabel(position.unit||position.suggestedUnit,position.kind)),
          esc(position.defaultRate)])))).join(''))).join('');
    html+=block('Фактические данные для выплаты',form(query,reporting?'save-work-source':'save-care-source',
      contractPeriodSummary(paymentContractForCase(person,item))+
      '<div class="grid">'+input('Начало работ','start','date',source.start,'required')+
      input('Окончание работ','end','date',source.end,'required')+
      input('Дата заказа','orderDate','date',source.orderDate,'required')+
      input('Дата приёмки','actDate','date',source.actDate,'required')+'</div>'+
      (contractOptions.length>1?select('Договор','documentContract',contractOptions,paymentContractForCase(person,item)?.date):'')+
      (reporting?'<p>Вставьте из таблицы код или название позиции и фактическое количество. Цена подставится из каталога. Чтобы её изменить, укажите цену третьим столбцом. Своя единица при необходимости указывается четвёртым столбцом.</p>':
        '<p>Столбцы отчёта: позиция из каталога, единица, количество, цена (необязательно), площадки.</p>')+
      area('Фактические строки отчёта',reporting?'workImport':'careImport',source.report,
        'required maxlength="'+(reporting?24000:12000)+'" rows="5"')+
      check('Подтверждаю фактические даты и работы','verified',false),'Сохранить данные для выплаты',key)+catalogs);
  }
  return html;
}
function contractWarnings(member,showName=false) {
  if(member.testRun) return '';
  const latest=activePaymentContract(member);
  const message=expiryMessage(latest);
  return message?'<p class="setup-alert" role="status">'+(showName?getlink(member.name,'?tab=people&person='+member.id+'#contract-renewal')+' · ':'')+esc(message)+'</p>':'';
}
function contractPeriodSummary(contract) {
  if(!contract?.date) return '<p>Даты договора ещё не указаны.</p>';
  return '<p>Договор действует с '+esc(contractDate(contract.date))+(contract.ends
    ?' по '+esc(contractDate(contract.ends))+' включительно.' :'. Укажите дату окончания.')+'</p>';
}
function editContractLink(contract,item,label='Проверить договор') {
  return getlink(label,'?tab=contract-profile'+(item?'&resume='+encodeURIComponent(item.id):'')+
    (contract?.date?'&contract='+encodeURIComponent(contract.date):'')+'#contract-dates');
}
function periodAlert(limits,contract) {
  if(!limits.earliest) return '';
  const first=[limits.earliest,contract?.date||''].sort().at(-1);
  const last=[limits.latest,contract?.ends].filter(Boolean).sort()[0];
  return '<aside class="work-window" role="note"><strong>Проверьте даты работ</strong>'+
    (limits.previous?'Предыдущие работы с '+contractDate(limits.previous.start)+' по '+contractDate(limits.previous.end)+'. ':'')+
    'Периоды не должны пересекаться. Начало — не раньше первого числа расчётного месяца и через 5 дней или позже после предыдущих работ.'+
    (last&&last<first?'<b>Нет доступных дат. Проверьте месяц и срок договора.</b>':
    '<b>Начать можно с '+contractDate(first)+' включительно.'+(limits.latest?' Закончить нужно до '+contractDate(limits.latest)+' включительно.':'')+'</b>')+'</aside>';
}

function workLinksField(state,item) {
  const links=item&&state.payoutWorkLinks?.[item.id];
  return area('Ссылки на работы (если есть)','workLinks',links?links.join('\n'):'',
    'rows="3" maxlength="10000" placeholder="https://docs.google.com/…"')+
    '<p class="muted">До 20 ссылок, каждая с новой строки. Их увидят только администраторы. В заказ и акт ссылки не попадут.</p>';
}

function adminWorkLinks(state,user,item) {
  if(user.role!=='admin') return '';
  const links=state.payoutWorkLinks?.[item.id];
  return links?.length?block('Ссылки на работы','<ul class="work-links">'+links.map(link=>
    '<li><a href="'+esc(link)+'" target="_blank" rel="noopener noreferrer">'+esc(link)+'</a></li>').join('')+'</ul>'):'';
}

function workDateInputs(contract,start,end,showHint=true,limits={}) {
  const first=[limits.earliest||'',contract?.date||''].sort().at(-1);
  const last=[limits.latest,contract?.ends].filter(Boolean).sort()[0];
  const bounds=limits.earliest?'required min="'+esc(first)+'"'+(last?' max="'+esc(last)+'"':''):'required'+(contract?' min="'+esc(contract.date)+'" max="'+esc(contract.ends)+'"':'');
  return '<div data-work-period data-min-days="'+MIN_MANUAL_WORK_DAYS+'" data-max-days="'+maximumWorkDays(contract)+'">'+
    (showHint?workPeriodHint(contract):'')+
    '<div class="grid">'+input('Начало периода','start','date',start,bounds)+input('Окончание периода','end','date',end,bounds)+'</div>'+
    '<output class="work-period-feedback" data-period-feedback aria-live="polite"></output></div>';
}
const workPeriodHint=contract=>'<p class="muted">Укажите фактический период в пределах договора. При ручном вводе он должен длиться от '+
  MIN_MANUAL_WORK_DAYS+' до '+maximumWorkDays(contract)+' календарных дней, включая обе даты.</p>';
function paymentAttachments(state,item) {
  const files=state.files.filter(file=>file.item===item.id&&file.owner===item.owner&&file.type==='calculation');
  return block('Дополнительные документы',
    table(['Файл','Добавил','Дата'],files.map(file=>[
      getlink(file.name,'file/'+file.id),esc(state.users.find(user=>user.id===file.uploadedBy)?.name||'—'),date(file.at)
    ]),'Дополнительные расчёты пока не прикреплены.',true)+
    form('?case='+item.id,'file',input('Расчёт в PDF, XLSX или DOCX','file','file','','required accept=".pdf,.xlsx,.docx"'),
      'Прикрепить расчёт',hidden('case',item.id)+hidden('type','calculation'),true));
}
function renewalPrompt(member,item) {
  const context=renewalContext(member);
  if(!context) return '';
  if(context.renewal?.submission) return '<p class="muted" role="status">'+renewalRegistryHint+'</p>';
  return '<p class="setup-alert" role="status">'+esc(expiryMessage(context.contract))+' '+getlink(context.proposal?'Подписать новый договор':context.mode==='renewal'?'Оформить пролонгацию':'Новый договор · ожидается от администратора',
      '?tab=contract-profile'+(item?'&resume='+encodeURIComponent(item.id):'')+'#contract-renewal')+'</p>';
}
const renewalRegistryHint='После проверки соглашение появится в разделе «Договоры и реквизиты».';
function replacementSummary(member,contract,info){
  const {last,ends,earliest,warnings}=info;
  const fmt=d=>d?esc(contractDate(String(d))):'—';
  const prior=contract.date?'<strong>'+esc(contractTypes[contract.type]||'Договор')+'</strong> · '+fmt(contract.date)+' — '+fmt(ends)+
    (ends&&ends<moscowToday()?' · срок истёк':''):(info.hasArchive||last?'Нет действующей записи в карточке':'Первый договор');
  const status=last?.archive?'По архиву · нет данных об оплате':last?.paid?'Оплачено':last?.status==='payment'?'Ожидает оплаты':'Оплата не подтверждена';
  return '<section class="card"><h3>Предыдущий договор и последние работы</h3><p>'+prior+'</p>'+
    (last?'<p>'+(last.contract!==contract.date?'Последний акт по другому договору от '+fmt(last.contract)+'<br>':'')+
      'Заказ № '+esc(last.number)+' от '+fmt(last.orderDate)+' · <strong>Акт № '+esc(last.number)+' от '+fmt(last.actDate)+'</strong><br>'+
      'Работы с '+fmt(last.start)+' по '+fmt(last.end)+' · '+(Number.isFinite(last.total)?rubles(last.total):'Сумма неизвестна')+' · '+status+'</p>':
      '<p>Подтверждённых актов пока нет.</p>')+
    (earliest?'<p><strong>Начало нового договора по проверенным датам — с '+fmt(earliest)+'</strong></p>':'')+
    (warnings.length?'<p class="setup-alert">'+warnings.map(esc).join('<br>')+'</p>':'')+
    (info.hasArchive?getlink('Посмотреть историю сотрудничества','?tab=people&person='+encodeURIComponent(member.id)+'&archive=1'):'')+'</section>';
}
function replacementField(label,info){
  const {contractEnd,workEnd,earliest,duplicateDates,warnings}=info;
  return '<div data-contract-boundary="'+esc(JSON.stringify({contractEnd,workEnd,earliest,duplicateDates,review:!!warnings.length}))+'">'+
    input(label,'contractDate','date','','required')+
    (earliest?button('Подставить ближайшую свободную дату',true,'type="button"'):'')+
    '<p role="status" aria-live="polite"></p></div>';
}
function renewalPanel(state,member,query,key,admin,{includeHistory=true}={}) {
  const history=includeHistory?(member.contractRenewals||[]).filter(entry=>entry.approvedAt&&!entry.archivedAt).slice().reverse():[];
  const archived=includeHistory?(member.contractRenewals||[]).filter(entry=>entry.archivedAt).slice().reverse():[];
  const context=renewalContext(member);
  let current='';
  const download=(id,label)=>state.files.some(file=>file.id===id&&file.owner===member.id)?getlink(label,'file/'+id):'';
  const flow=continuation(member);
  if(flow.contract?.ends&&(admin||context)||!flow.contract&&(admin||flow.proposal)) {
    const {mode,proposal,renewal}=flow;
    const contract=flow.contract||{date:'',ends:''};
    const identity=key+hidden('previousDate',contract.date)+hidden('previousEnd',contract.ends);
    const warning=expiryMessage(contract);
    if(warning&&!renewal?.submission) current+='<p class="contract-renewal-warning'+(contract.ends<moscowToday()?' is-expired':'')+'">'+esc(warning)+'.</p>';
    if(admin&&contract.ends&&!renewal?.submission&&!proposal) current+=form(query,'contract-choice',
      select('После окончания договора от '+contractDate(contract.date),'mode',
        [['replacement','Заключить новый договор'],['renewal','Пролонгировать действующий']],mode),
      'Сохранить выбор',identity);
    if(proposal) {
      current+='<h3>Ожидается подпись подрядчика</h3><p>'+esc(contractTypes[proposal.type])+' с '+contractDate(proposal.date)+' по '+contractDate(proposal.ends)+'</p><p>'+
        download(proposal.file,'Скачать новый договор')+'</p>';
      const offerKey=identity+hidden('offer',proposal.file);
      current+=admin?form(query,'contract-cancel-offer','','Отозвать проект',offerKey):
        form(query,'contract-sign',input('Подписанный договор','file','file','','required accept=".pdf,.docx,.jpg,.jpeg,.png"')+
          check('Я проверил даты и подписал договор','signedContract',false,true),'Отправить подписанный договор',offerKey,true);
    } else if(mode==='replacement') {
      if(admin) {
        const timeline=replacementTimeline(state,member,db);
        const fields=select('Тип договора','contractType',Object.entries(contractTypes),contract.type||'services')+
          replacementField('Начало действия',timeline)+
          input('Окончание действия','ends','date','','required')+
          input('Файл договора','file','file','','required accept=".pdf,.docx,.jpg,.jpeg,.png"');
        const org=state.contractCustomer||{};
        const generate=select('Тип договора','contractType',Object.entries(contractTypes),contract.type||'services')+
          replacementField('Дата договора',timeline)+
          input('Окончание договора · оставьте пустым для срока в один год','ends','date','')+
          select('Для физического лица','civilStatus',[['Гражданка','Гражданка РФ'],['Гражданин','Гражданин РФ']],'Гражданка')+
          input('Заказчик · ИП и полное ФИО','customerName','text',org.name||paymentCustomer,'required maxlength="160"')+
          area('Реквизиты заказчика · адрес, ИНН, ОГРНИП, банк и почта','customerDetails',org.details||'','required maxlength="1600"')+
          area('Исполнитель · адрес, паспорт или ОГРНИП, почта','personalDetails','','required maxlength="1600"');
        const fix=unsignedFirstSet(state,member,archiveEntries);
        if(fix){
          const d=fix.item.document;
          const fields=generate.replace(replacementField('Дата договора',timeline),
            input('Дата нового договора','contractDate','date',d.orderDate,'required'));
          current+='<section id="correct-agreement" class="block"><h3>Исправить дату договора и переоформить комплект №1</h3>'+
            '<p>Файл договора от '+contractDate(contract.date)+' отсутствует. Заказ от '+contractDate(d.orderDate)+' и акт от '+contractDate(d.actDate)+
            ' на '+money(d.total)+' ещё не подписаны. После подписания нового договора прежняя запись уйдёт в архив. Сумма, работы и номер сохранятся.</p>'+
            form(query,'contract-offer',fields+
            '<button type="submit" class="secondary" name="preview" value="1" formtarget="_blank" formnovalidate>Проверить новый договор</button>'+
            check('Подтверждаю, что прежняя дата ошибочна и договор по ней не подписан','correctDate',false,true),
            'Передать исправленный договор на подпись',identity+hidden('generate','1')+hidden('correctFile',fix.file.id))+'</section>';
        }
        current+='<h3>Новый договор · '+esc(member.requisites?.fullName||member.name)+'</h3><p>Выберите срок до одного года. Нумерация начнётся с №1.</p>'+
          '<p>Проверьте ФИО исполнителя и банковские реквизиты в карточке. В PDF они подставляются автоматически. Для ИП обращение выбирается автоматически.</p>'+
          replacementSummary(member,contract,timeline)+form(query,'contract-offer',generate+
            '<button type="submit" class="secondary" name="preview" value="1" formtarget="_blank">Проверить PDF в новой вкладке</button>'+
            '<p class="muted">Предпросмотр не отправляет договор. После сверки вернитесь в эту вкладку и передайте договор подрядчику.</p>',
            'Передать договор на подпись',identity+hidden('generate','1'))+
          details('Загрузить свой проект',form(query,'contract-offer',fields,'Передать на подпись',identity,true))+
          details('Договор уже подписан',form(query,'contract-replace',fields+
            check('Подтверждаю подписание договора','signedContract',false,true),'Зарегистрировать договор',identity,true));
        if(renewal?.draftId) current+=details('Предыдущий проект пролонгации',download(renewal.draftId,'Скачать проект'));
      } else current+='<h3>Ожидается новый договор</h3><p>Когда администратор подготовит договор, здесь появится файл для подписания. Работы в пределах прежнего срока можно оформить за соответствующий месяц.</p>';
    } else if(admin&&!context) current+='<p>Пролонгация станет доступна за месяц до окончания договора.</p>';
  }
  if(context?.mode==='renewal') {
    const {contract,renewal,renewalDate=contract.ends}=context;
    const draftKey=key+(renewal?hidden('draftId',renewal.draftId):'');
    const {fullName:name,signatureName}=transitionContractName(member);
    const draftReady=renewal?.renewalDate===renewalDate&&renewal.fullName===name&&renewal.signatureName===signatureName&&renewal.templateVersion===renewalTemplateVersion;
    const today=moscowToday();
    const latestDate=renewalDate>today?renewalDate:today;
    const resume=new URLSearchParams(query.slice(1)).get('case');
    const profile='?tab=contract-profile'+(resume?'&resume='+encodeURIComponent(resume):'');
    const dateLabel='<p>Дата пролонгации — <strong>'+esc(contractDate(renewalDate))+'</strong>, последний день текущего договора.</p>';
    if(!name&&!renewal?.submission) current+='<p>Укажите ФИО по договору в реквизитах. '+
      getlink('Открыть реквизиты',(admin?query:profile)+'#contract-requisites')+'</p>';
    else if(!renewal?.submission) {
      const prepare=form(query,'contract-renewal-prepare',
        input('Новый срок договора до','newEnd','date',renewal?.newEnd>latestDate?renewal.newEnd:renewalEnd(latestDate),
          'required min="'+shiftContractDate(latestDate,1)+'"'),
        renewal?'Обновить соглашение':'Подготовить соглашение',draftKey);
      current+='<p>Договор от '+esc(contractDate(contract.date))+'</p>'+dateLabel+prepare;
      if(draftReady) current+='<p>'+download(renewal.draftId,'Скачать соглашение о пролонгации')+'</p>'+
        (!admin?form(query,'contract-renewal-submit',input('Подписанное соглашение, PDF','file','file','','required accept=".pdf"')+
          check('Я сверил ФИО, даты и срок, затем подписал соглашение','reviewed',false),'Отправить на проверку',draftKey,true):'');
    } else {
      const sent='<p>Договор от '+esc(contractDate(contract.date))+'. Новый срок до '+esc(contractDate(renewal.newEnd))+'.</p><p>'+
        download(renewal.submission.fileId,'Скачать отправленное соглашение')+'</p>';
      current+=admin?'<p>Соглашение передано на проверку.</p>'+sent+form(query,'contract-renewal-approve',input('Дата подписания обеими сторонами','signedDate','date',renewal.submission.signedDate,
        'required min="'+(renewal.submission.signedDate||renewal.createdDate)+'" max="'+moscowToday()+'"')+
        input('PDF с обеими подписями, если нужно заменить файл','file','file','','accept=".pdf"')+
        check('Сверил данные и даты, в PDF есть обе подписи','verified',false),'Зарегистрировать соглашение',draftKey,true)+
        details('Вернуть на исправление',form(query,'contract-renewal-return','','Вернуть подрядчику',draftKey)):
        completedStep('Соглашение отправлено','<p>'+renewalRegistryHint+'</p>'+sent);
    }
  }
  if(history.length) current+=completedStep('Зарегистрированные соглашения',table(['Договор','Подписано','Продлён до','Соглашение'],history.map(entry=>[
    esc(contractDate(entry.contractDate)),esc(contractDate(entry.signedDate)),esc(contractDate(entry.newEnd)),download(entry.fileId,'Скачать PDF')
  ])));
  if(archived.length) current+=details('Архив пролонгаций · '+archived.length,
    table(['Договор','Окончание по соглашению','Документ'],archived.map(entry=>[
      esc(contractDate(entry.contractDate)),entry.newEnd?esc(contractDate(entry.newEnd)):'—',
      download(entry.fileId||entry.submission?.fileId||entry.draftId,'Скачать PDF')||'—'
    ])));
  return current?'<div id="contract-renewal">'+block(context?.mode==='renewal'?'Пролонгация договора':'Продолжение работы',current)+'</div>':'';
}
function contractProfile(state,member,query,key='',admin=false) {
  const contracts=(member.contracts||[]).slice().sort((a,b)=>b.date.localeCompare(a.date));
  const profileQuery=new URLSearchParams(query.slice(1));
  const selection=profileQuery.get('contract');
  const resume=!admin&&state.cases.find(item=>item.id===profileQuery.get('resume')&&item.owner===member.id&&['draft','revision'].includes(item.status));
  const selected=selection==='new'&&(admin||!activePaymentContract(member))?null:contracts.find(contract=>contract.date===selection)||paymentContractForCase(member,resume);
  const baseQuery=query.replace(/&contract=[^&]*/,'');
  const ready=resume&&!needsContinuation(member,resume,resume.period)&&transitionContractName(member).fullName&&paymentContractForCase(member,resume)?.ends;
  if(resume) key+=hidden('resume',resume.id);
  const editableDates=!member.firstOffer&&(admin||!selected||!selected.ends&&!selected.archivedAt);
  const expired=selected?.ends&&selected.ends<moscowToday();
  const future=selected?.date>moscowToday();
  const fields=(admin&&!selected?select('Тип договора','contractType',Object.entries(contractTypes),'services'):'')+hidden('previousDate',selected?.date||'')+(selected&&!admin
    ?hidden('contractDate',selected.date)
    :input('Дата начала действия договора','contractDate','date',selected?.date,'required'))+
    input('Дата окончания действия договора','ends','date',selected?.ends,admin?'':'required')+
    (admin?input('Следующий номер комплекта','next','number',selected?.next,'min="1"'):'');
  const contractFiles=state.files.filter(file=>file.owner===member.id&&file.type==='contract'&&
    (!selected||file.contractDate===selected.date));
  const undated=selected?state.files.filter(f=>f.owner===member.id&&f.type==='contract'&&!f.contractDate):[];
  const contractFileList=admin?table(['Файл','Добавлен','Подписи'],contractFiles.map(file=>[
    getlink(file.name,'file/'+file.id),date(file.at),
    '<p>'+(file.signatureVerified?'Подписи подтверждены':'Подписи не проверены')+'</p>'+
    form(query,'contract-verify-signature','',file.signatureVerified?'Снять отметку':'Подтвердить подписи',
      key+hidden('contractFile',file.id)+hidden('verified',file.signatureVerified?'0':'1'))
  ]),'Файлы ещё не прикреплены.',true):fileList(contractFiles);
  const savedDates=selected?'<p>'+esc(contractTypes[selected.type]||'Тип договора ещё не уточнён')+'</p><p>Начало действия — '+esc(contractDate(selected.date))+
    (selected.ends?'. Окончание — '+esc(contractDate(selected.ends))+'.':'. Дата окончания не указана.')+'</p>':'';
  const savedRecord=selected?.archivedAt?details('Архивный договор от '+contractDate(selected.date),savedDates):
    selected?.continuation?.proposal?.applied?'<h3>Договор от '+contractDate(selected.date)+' · ожидается подпись</h3>'+savedDates:
    selected?.ends&&!expired&&!future?completedStep('Действующий договор от '+contractDate(selected.date),savedDates):
    selected?'<h3>'+(expired?'Истёкший договор':future?'Договор ещё не вступил в силу':'Данные договора')+'</h3>'+savedDates:'';
  const requisites=form(query,'requisites',Object.entries(requisitesFields).map(([name,label])=>
    input(label,name,'text',member.requisites?.[name],'maxlength="250"')).join(''),'Сохранить реквизиты',key);
  const requisitesComplete=Object.keys(requisitesFields).every(name=>member.requisites?.[name]);
  return renewalPanel(state,member,query,key,admin)+(ready?'<p><a class="button" href="'+route+'?case='+esc(resume.id)+'">Продолжить выплату</a></p>':'')+
    '<div id="contract-dates">'+block('Договоры','<p>Заказчик — '+esc(selected?.customer||paymentCustomer)+'</p>'+
    (contracts.length?'<p>'+contracts.map(contract=>getlink(contractDate(contract.date)+(contract.archivedAt?' (архив)':''),baseQuery+'&contract='+contract.date)).join(' · ')+(admin?' · '+getlink('Добавить прежний договор',baseQuery+'&contract=new'):'')+'</p>':'')+
    savedRecord+
    (admin&&selected&&!selected.archivedAt&&!selected.continuation?.proposal?details('Изменить тип договора',form(query,'contract-set-type',
      select('Тип договора','contractType',Object.entries(contractTypes),selected.type||'services'),
      'Сохранить тип',key+hidden('contractDate',selected.date))):'')+
    (editableDates?(admin&&selected?.ends?details('Исправить запись договора',form(query,'contract-details',fields,'Сохранить данные договора',key)):
      form(query,'contract-details',fields,'Сохранить данные договора',key)):'')+
    (selected&&(!expired&&!selected.archivedAt||admin)?form(query,'contract-upload',
      input('Файл договора','file','file','','required accept=".pdf,.docx,.jpg,.jpeg,.png"'),'Прикрепить договор',
      key+hidden('contractDate',selected.date),true):!selected?'<p class="muted">Файл договора можно прикрепить после сохранения дат.</p>':'')+
    (admin&&selected&&!selected.archivedAt?details('Подписать со стороны заказчика',
      '<p>Скачайте экземпляр подрядчика из списка, подпишите и загрузите PDF с обеими подписями. Исходный файл сохранится.</p>'+
      form(query,'contract-upload',input('Экземпляр с обеими подписями','file','file','','required accept=".pdf"')+
        check('Я подписал договор и проверил обе подписи','bothSigned',false,true),
        'Сохранить подписанный PDF',key+hidden('contractDate',selected.date),true)):'')+
    contractFileList+(undated.length?details('Договоры без привязки к дате',fileList(undated)):''))+'</div>'+
    '<div id="contract-requisites">'+(requisitesComplete?completedStep('Реквизиты самозанятого заполнены',requisites):
      block('Реквизиты самозанятого',requisites))+'</div>';
}
const historyDate=value=>value?contractDate(value):'—';
function archiveSummary(state){
  const rows=db.prepare('SELECT id,owner,body,revision FROM contractor_history ORDER BY owner').all();
  if(!rows.length)return '';
  const choices=[['','Выберите профиль'],...state.users.filter(u=>u.role==='staff'&&!u.guest&&!u.testRun&&!rows.some(r=>r.owner===u.id)).map(u=>[u.id,u.name])];
  const pending=rows.filter(r=>!r.owner).length;
  return details('История сотрудничества · '+rows.length+' архивов · без профиля '+pending,
    '<p>Здесь только архивные записи. Новые начисления и аккаунты не создаются.</p>'+
    table(['По архиву','Акты','На сверке','Профиль'],rows.map(r=>{
      const a=JSON.parse(r.body);
      const link=r.owner?getlink('Открыть историю','?tab=people&person='+encodeURIComponent(r.owner)+'&archive=1'):
        details('Привязать вручную',form('?tab=contractors','archive-bind',select('Подрядчик','target',choices,'')+
          input('Основание','reason','text','','required')+check('Я сверил ФИО и договор','verified',false,true),
          'Связать с профилем',hidden('archive',r.id)+hidden('revision',String(r.revision))));
      return [esc(a.name),String(a.rows.filter(x=>x.kind==='act').length),String(a.rows.filter(x=>x.status==='review').length),link];
    }),'',true));
}
function contractorArchive(state,member,key,query){
  const entry=db.prepare('SELECT * FROM contractor_history WHERE owner=?').get(member.id);
  if(!entry)return '';
  const archive=JSON.parse(entry.body);
  const target='?tab=people&person='+encodeURIComponent(member.id)+'&archive=1';
  const identity=key+hidden('archive',entry.id)+hidden('revision',String(entry.revision));
  const source=row=>row.values||row.original;
  const acts=archive.rows.filter(r=>r.kind==='act');
  const current=state.cases.filter(c=>c.owner===member.id&&c.document&&!c.testRun);
  const included=r=>['confirmed','archive'].includes(r.status);
  const year=query.get('year')||'', cd=query.get('agreement')||'',filter=query.get('review')||'';
  const dateOf=r=>source(r).actualStart||source(r).start||source(r).date||'';
  const visible=archive.rows.filter(r=>(!year||dateOf(r).startsWith(year))&&(!cd||(r.kind==='contract'?source(r).date:source(r).contract)===cd)&&(!filter||r.status===filter))
    .sort((a,b)=>dateOf(b).localeCompare(dateOf(a)));
  const total=rows=>rubles(rows.filter(r=>r.kind==='act').reduce((n,r)=>n+source(r).amount,0));
  const statuses={review:'На сверке',archive:'По архиву',confirmed:'Проверено',excluded:'Исключено'};
  const dateNames={contract:'Договор от',date:'Дата документа',start:'План с',end:'План по',accepted:'Дата акта',actualStart:'Факт с',actualEnd:'Факт по',refDate:'Дата заказа в акте',ends:'Подтверждённое окончание',effective:'Дата прекращения договора'};
  function item(r){
    const o=source(r);
    const date=historyDate(o.date);
    const act=r.kind==='act';
    const title=act?'Акт № '+o.act+' от '+historyDate(o.accepted)+' · '+rubles(o.amount):
      r.kind==='contract'?o.form+' от '+date:o.title+' от '+date;
    const c=member.contracts?.find(c=>c.date===(r.kind==='contract'?o.date:o.contract));
    const sum=act&&o.lines?.length?o.lines.reduce((n,line)=>{
      const value=String(line[3]||'').replace(/\s/g,'').replace(',','.');
      return /^\d+([.]\d{1,2})?$/.test(value)?n+Math.round(Number(value)*100):NaN;
    },0):NaN;
    const memo=act?'<p>Заказ № '+esc(o.number)+' от '+date+' · договор от '+historyDate(o.contract)+
      '<br>Ссылка в акте на заказ № '+esc(o.ref)+' от '+historyDate(o.refDate)+
      '<br>Нет данных об оплате по архиву<br>По заказу '+historyDate(o.start)+' — '+historyDate(o.end)+' · по акту '+historyDate(o.actualStart)+' — '+historyDate(o.actualEnd)+'</p>'+
      (Number.isFinite(sum)?'<p>Сумма строк '+rubles(sum)+(sum!==o.amount?' · разница с итогом '+rubles(o.amount-sum):'')+'</p>':'')+
      (o.receipt?'<p>Чек по архиву · '+esc(o.receipt)+'</p>':'')+
      (o.lines?.length?details('Строки исходного акта',table(['Позиция','Цена','Кол-во','Сумма'],o.lines.map(line=>line.map(v=>esc(v))),'',true)):''):
      r.kind==='contract'?'<p>'+esc(o.term)+(o.automatic?' · предусмотрено автопродление':'')+
      (o.ends?' · до '+historyDate(o.ends):'')+(c?' · в портале до '+historyDate(c.ends):' · в портале на эту дату нет записи')+'</p>':
      '<p>К договору от '+historyDate(o.contract)+'</p>';
    const editing=Object.entries(dateNames).filter(([field])=>field in o||field==='effective'&&o.title==='Расторжение'||field==='ends'&&r.kind==='contract')
      .map(([field,label])=>input(label,field,'date',o[field]||'')).join('')+
      (act?input('Номер заказа','number','text',o.number)+input('Номер акта','act','text',o.act)+
      input('Заказ в акте','ref','text',o.ref)+input('Итог акта, ₽','amount','text',String(o.amount/100)):'');
    const original=r.values?details('Исходные данные',Object.entries(r.original).filter(([k])=>k in dateNames||['number','act','ref','amount'].includes(k))
      .map(([k,v])=>esc(dateNames[k]||({number:'Номер заказа',act:'Номер акта',ref:'Ссылка на заказ',amount:'Итог'})[k])+' — '+esc(k==='amount'?rubles(v):k in dateNames?historyDate(v):v)).join('<br>')):'';
    return details(statuses[r.status]+' · '+title,memo+original+
      (r.notes.length?'<p class="setup-alert">'+r.notes.map(x=>esc(x)).join('<br>')+'</p>':'')+
      details('Проверить запись',form(target,'archive-review',editing+
      select('Решение','decision',[['review','Оставить на сверке'],['confirmed','Подтвердить с указанными данными'],['excluded','Исключить из итогов']],'review')+
      input('Основание решения','reason','text','','required maxlength="400"'),'Сохранить в истории',identity+hidden('row',r.id)))+
      '<small>Архив · запись '+esc(r.source)+' · <a href="/finance/documents/?vault=people&amp;who='+encodeURIComponent(member.id)+'&amp;file=drive-20261225-'+encodeURIComponent(r.source)+'">К оригиналу</a></small>');
  }
  const years=[...new Set(acts.map(r=>dateOf(r).slice(0,4)))].sort();
  const agreements=[...new Set(archive.rows.map(r=>r.kind==='contract'?source(r).date:source(r).contract).filter(Boolean))].sort();
  const selected=visible.filter(r=>r.kind==='act');
  const first=selected.map(r=>source(r).actualStart).filter(Boolean).sort()[0];
  const last=selected.map(r=>source(r).actualEnd).filter(Boolean).sort().at(-1);
  const breakdown=table(['Год','Акты','Учтено','На сверке'],years.map(y=>{
    const rows=selected.filter(r=>dateOf(r).startsWith(y));
    return rows.length?[esc(y),String(rows.length),total(rows.filter(included)),total(rows.filter(r=>r.status==='review'&&!source(r).variant))]:null;
  }).filter(Boolean),'',true);
  const filters='<form class="row" method="get" action="/finance/contractors/'+encodeURIComponent(member.id)+'/">'+hidden('archive','1')+
    select('Год работ','year',[['','Все'],...years.map(y=>[y,y])],year)+
    select('Договор','agreement',[['','Все'],...agreements.map(v=>[v,historyDate(v)])],cd)+
    select('Проверка','review',[['','Все'],...Object.entries(statuses)],filter)+button('Показать',true)+'</form>';
  const content='<p>'+esc(archive.name)+' · работы по выборке '+historyDate(first)+' — '+historyDate(last)+'</p><small>Партия '+esc(entry.batch)+' · импорт '+esc(archive.imported?.slice(0,10))+' · статус НПД и подписи требуют сверки</small>'+
    '<p>Архив не меняет план выплат, сроки или нумерацию. Суммы актов не подтверждают оплату.</p>'+filters+
    '<p><strong>По выборке · '+total(visible.filter(included))+'</strong> · на сверке '+total(visible.filter(r=>r.status==='review'&&!source(r).variant))+
    ' (без альтернативных версий)</p>'+breakdown+
    ['contract','event','act'].map((kind,i)=>{
      const list=visible.filter(r=>r.kind===kind);
      return list.length?'<h3>'+['Договоры','Соглашения','Акты и заказы'][i]+' · '+list.length+'</h3>'+list.map(item).join(''):'';
    }).join('')+
    (current.length?details('Выплаты в портале · отдельно от архива',table(['Месяц','Договор','№','Сумма','Статус'],current.map(c=>[
      getlink(c.period,'?case='+c.id),historyDate(c.document.contract?.date),esc(c.document.number),rubles(c.document.total),c.paid?'Оплачено':'Оплата не подтверждена']),'',true)):'')+
    details('Журнал решений',archive.log.map(l=>'<p>'+esc(l.at)+' · '+esc(state.users.find(u=>u.id===l.by)?.name||'Администратор')+' · '+esc(l.row?'Запись '+archive.rows.find(r=>r.id===l.row)?.source+' · '+statuses[l.to]:l.to?'Привязка':'Отвязка')+' · '+esc(l.reason)+'</p>').join('')||'Решений пока нет')+
    details('Отвязать архив',form(target,'archive-bind',input('Основание','reason','text','','required')+check('Вернуть архив на сверку','verified',false,true),'Отвязать',identity));
  return '<details class="card"'+(query.get('archive')?' open':'')+'><summary>История сотрудничества · '+acts.length+' актов · на сверке '+archive.rows.filter(r=>r.status==='review').length+'</summary>'+content+'</details>';
}

function memberPage(state,query,admin) {
  const id=query.get('person');
  const member=state.users.find(entry=>entry.id===id && entry.role!=='admin');
  const fromTarget=query.get('from')==='target';
  const q='?tab=people'+(member?'&person='+member.id:'')+(fromTarget?'&from=target':'')+
    (query.has('contract')?'&contract='+encodeURIComponent(query.get('contract')):'');
  const key=hidden('user',member?.id||'');
  const names=contractorName(member);
  let body='<div class="grid">'+input('Фамилия','lastName','text',names.lastName,'required maxlength="100"')+
    input('Имя','firstName','text',names.firstName,'required maxlength="80"')+input('Отчество','patronymic','text',names.patronymic,'maxlength="80"')+
    '</div>'+input('Имя в реестре (необязательно)','displayName','text',member?.displayName,'maxlength="180"')+
    emailInput(member?.email)+input('Телефон','phone','tel',member?.phone)+input('Telegram','telegram','text',member?.telegram)+
    (member?hidden('role',member.role):select('Роль','role',[['staff','Исполнитель'],['curator','Куратор']],'staff'))+
    input('ID исполнителя в YouGile','yougile','text',member?.yougile)+(member?.role==='curator'?'':select('Статус','membership',[['team','Команда'],['guest','Гость клуба']],member?.guest?'guest':'team'))+(member?.role==='curator'?'':check('Таргетолог · доступ к отчётам по рекламе','advertiser',member?.advertiser??fromTarget))+check('Доступ активен','active',member?.active??true);
  const groups=contractorGroups(member);
  let html='<p>'+getlink(fromTarget?'← Трафик':'← Самозанятые',fromTarget?'?tab=ads':'?tab=contractors')+'</p><h1>'+(fromTarget?'Подрядчики по трафику':'Самозанятые')+'</h1>'+
    block(member?'Профиль · '+member.name:fromTarget?'Добавить подрядчика':'Добавить самозанятого',form(q,'member',body,member?'Сохранить':'Добавить',key));
  if(member?.role==='staff'&&admin.role==='admin'&&!admin.testRun&&!fromTarget) html+='<p><a class="button" href="/finance/documents/?vault=people&amp;who='+encodeURIComponent(member.id)+'">Оригиналы и загрузка документов</a></p>'+contractorArchive(state,member,key,query);
  if(member?.role==='staff'&&!admin.testRun) {
    html+=block('Группы подрядчика',form(q,'contractor-groups',Object.entries(contractorCatalogs).map(([id,profile])=>
      '<label><input type="checkbox" name="contractorGroup" value="'+id+'"'+(groups.includes(id)?' checked':'')+'> '+esc(profile.label)+'</label>'
    ).join(''),'Сохранить группы',key));
  }
  if(member?.role==='staff' && admin.canPreview) {
    html+=block('Кабинет самозанятого',form(q,'start-preview','','Посмотреть глазами самозанятого',key)+
      (process.env.SMZ_TEST_PROFILE_EDIT==='0'?'':'<p><a href="/smz/test/person/'+esc(member.id)+'/">Редактировать тестовую копию</a></p>'));
  }
  if(member && member.active && !admin.testRun) {
    html+=block('Доступ',form(q,'set-member-password',
      input('Новый пароль','password','password','','required minlength="12" autocomplete="new-password"'),'Установить пароль',key));
  }
  if(!fromTarget&&member?.role==='staff' && !member.guest && !admin.testRun) {
    html+=block('Фиксированная оплата за месяц',form(q,'fixed-pay',input('Действует с месяца','period','month',month(),'required min="'+month()+'"')+
      fieldAmount('Фиксированная сумма, ₽',payBreakdown(member,month(),[]).fixed/100),'Сохранить оплату',key)+
      '<p class="muted">Укажите 0, чтобы отменить фиксированную оплату с выбранного месяца. Поданные заявки сохраняют согласованную сумму.</p>'+
      table(['Действует с','Сумма'],(member.fixedRates||[]).slice().sort((a,b)=>b.period.localeCompare(a.period)).map(rate=>[esc(rate.period),money(rate.amount)])));
  }
  if(member&&!admin.testRun) {
    html+=block('Права бухгалтера',form(q,'accountant-access',check('Может проверять и оформлять выплаты','accountant',member.accountant),'Сохранить права',key));
  }
  if(member?.role==='staff') html+=(admin?.role==='admin'&&!admin.testRun?latestAgreement(state,member,contractArchive()):'')+contractProfile(state,member,q,key,true);
  if(!fromTarget&&member?.role==='staff'&&!admin.testRun) {
    html+=block('Открыть расчёт',form(q,'case',input('Месяц','period','month',month(),'required')+
      (member.guest?input('Название выступления','label','text','','required')+input('Дата выступления','appearance','date','','required'):''),'Открыть расчёт',key)+
      '<div class="row">'+state.cases.filter(item=>item.owner===member.id).map(item=>getlink(formatPeriod(item),'?case='+item.id)).join('')+'</div>');
  }
  if(member&&!admin.testRun) html+='<p>'+getlink(fromTarget?'Добавить подрядчика':'Добавить самозанятого','?tab=people'+(fromTarget?'&from=target':''))+'</p>';
  return html+block(fromTarget?'Подрядчики по трафику':'Все самозанятые и кураторы',table(['ФИО','Почта','Доступ'],state.users.filter(entry=>entry.role!=='admin'&&(fromTarget?entry.advertiser:!entry.requestsOnly||entry.financeAccess)).map(entry=>[
    getlink(entry.name,'?tab=people&person='+entry.id+(fromTarget?'&from=target':'')),esc(entry.email),entry.active?(entry.password?'Пароль задан':'Первый вход по почте'):'Отключён'
  ])));
}
function alertsPage(state,user) {
  const q='?tab=alerts';
  if(isStaff(user)) return '<h1>Уведомления</h1>'+table(['Дата','Действие','Расчёт','Статус'],state.alerts.filter(entry=>entry.recipient===user.id).reverse().map(entry=>[
    date(entry.at),esc(entry.message),getlink('Открыть','?case='+entry.item),
    entry.seen?'Прочитано':form(q,'seen','','Прочитано',hidden('alert',entry.id))
  ]),'Уведомлений пока нет.');
  const options=Object.entries(stages).filter(([,info])=>info[2]==='staff').map(([key,info])=>[key,info[1]]);
  const ruleForm=(rule={})=>form(q,'rule',select('Ожидаемое действие','status',options,rule.status)+
    input('Календарных дней ожидания','days','number',rule.days||5,'required min="1" max="365"')+
    area('Текст уведомления','message',rule.message,'required')+check('Включено','enabled',rule.enabled??true),
    rule.id?'Сохранить правило':'Добавить правило',hidden('rule',rule.id||''));
  return block('Ожидаем действия от исполнителя',table(['Исполнитель','Действие','Дата начала','Напоминание'],
    state.cases.filter(item=>stages[item.status][2]==='staff'&&(item.status!=='signature'||awaitingSignature(state,item))).map(item=>[
      esc(state.users.find(entry=>entry.id===item.owner)?.name),getlink(stages[item.status][1],'?case='+item.id),date(item.changed),
      form(q,'remind','','Отправить',hidden('case',item.id)+hidden('back','alerts'))
    ])))+block('Правила · уведомления в кабинете',state.rules.map(rule=>details(stages[rule.status][1]+' · '+rule.days+' д.',ruleForm(rule))).join('')+
    details('Добавить правило',ruleForm()))+block('История отправок',table(['Дата','Получатель','Текст'],state.alerts.slice().reverse().map(entry=>[
      date(entry.at),esc(state.users.find(person=>person.id===entry.recipient)?.name),esc(entry.message)
    ])));
}
function workPage(state,user,query) {
  const own=state.cases.filter(item=>item.owner===user.id);
  const periodValue=query.get('period') || defaultPayoutMonth(state);
  const period=/^\d{4}-(0[1-9]|1[0-2])$/.test(periodValue) && periodValue<=month()?periodValue:defaultPayoutMonth(state);
  const item=user.guest?(own.find(entry=>entry.id===query.get('workCase'))||own[0]):own.find(entry=>!entry.label&&entry.period===period);
  if(item?.paymentTransition&&!item.paymentTransition.completedAt) return paymentPage(state,user,item);
  const pending=own.find(entry=>entry.paymentTransition&&!entry.paymentTransition.completedAt);
  const viewQuery=user.guest?'?workCase='+encodeURIComponent(item?.id||''):'?period='+period;
  const key=hidden('case',item?.id||'')+hidden('period',period)+hidden('back','work');
  const editable=item?['draft','revision'].includes(item.status):!user.guest;
  const rows=item?.work||[];
  const positionCount=paymentPositions(rows).length;
  const {fixed,extra,total:amount}=payBreakdown(user,item?.period||period,rows,item&&!editable?item.reports.at(-1):null,usesServiceRates(user,rows));
  const filters=user.guest
    ? (own.length>1?'<form class="row" method="get" action="'+route+'">'+select('Выступление','workCase',own.map(entry=>[entry.id,formatPeriod(entry)]),item?.id)+button('Показать')+'</form>':'')
    : '<form class="row" method="get" action="/finance/work/">'+input('Расчётный месяц','period','month',period,'max="'+month()+'" required')+button('Показать')+'</form>';
  const shared=item?.workPeriod;
  const paidRows=rows.filter(row=>row.amount>0&&row.start&&row.end);
  const start=shared?.start||paidRows.map(row=>row.start).sort()[0];
  const end=shared?.end||paidRows.map(row=>row.end).sort().at(-1);
  const contract=paymentContractForCase(user,item||{period});
  const correctionOffer=continuation(user).proposal;
  if(item&&correctionOffer?.correctItem===item.id)return block('Сначала подпишите исправленный договор',
    getlink('Перейти к договору','?tab=contract-profile')+'<p>После подписания заказ и акт №1 обновятся автоматически.</p>');
  const limits=workWindow(state,item||{owner:user.id,period});
  const suggestion=contract?.ends?proposedWorkPeriod(period,moscowToday(),contract,user.id,MIN_MANUAL_WORK_DAYS,limits):null;
  const issue=shared&&windowIssue(limits,start,end);
  const validShared=shared&&!issue&&periodWithinContract(contract,shared.start,shared.end);
  const validDates=contract?.date&&contract.ends;
  const periodFields='<p class="muted">Укажите один период для всех услуг и произведений.</p>'+
    (validDates?workDateInputs(contract,start,end,true,limits):'')+
    (suggestion?'<button type="button" class="secondary" data-period-start="'+suggestion.start+'" data-period-end="'+suggestion.end+'">Предложить даты</button>'
      :'<p>Для этого месяца нет подходящего предложения в пределах договора.</p>');
  const common=editable?block('Период работ',periodAlert(limits,contract)+contractPeriodSummary(contract)+
    '<p>'+editContractLink(contract,item,validDates?'Исправить даты договора':'Заполнить даты договора')+'</p>'+(!validDates?'':shared?
    '<p>'+esc(contractDate(shared.start)+' — '+contractDate(shared.end))+'</p>'+(validShared?'':issue?'<p>'+esc(issue)+'</p>':'<p>Исправьте период работ. Он выходит за срок договора.</p>')+
    details('Изменить период',form(viewQuery,'set-work-period',periodFields,'Сохранить период',key)):
    form(viewQuery,'set-work-period',periodFields,'Сохранить период',key))):'';
  const manual=editable&&validShared&&!isCareContractor(user);
  const bundles=manual?rows.filter(row=>separateWorkRows([row]).some(position=>position.needsRate)):[];
  const next=item&&(!editable||(validShared&&rows.some(row=>row.amount>0)))?'<a class="button" href="'+route+'?case='+esc(item.id)+'">'+
    (editable?'Перейти к заказу и акту':'Открыть выплату')+'</a>':'';
  const group=(kind,title,hint)=>{
    const label=kind==='work'?'Добавить произведение':'Добавить услугу';
    const positionRows=separateWorkRows(rows).filter(row=>(row.kind||'service')===kind);
    return block(title,'<p class="muted">'+hint+'</p>'+
      table(['Название','К выплате',...(editable&&shared?['Действия']:[])],positionRows.map(row=>[
        esc(row.title)+componentSummary(row),row.amount>0||row.needsRate?entryAmount(row):'Только для отчёта',
        ...(editable&&shared?[confirmedPosition(row)?'По подтверждённому отчёту':row.needsRate||!row.id?'':manual?details('Изменить',editPaymentEntry(viewQuery,key,kind,amount,row)+
          form(viewQuery,'delete-work','','Удалить',key+hidden('work',row.id))):
          generatedCatalog(row)?'':form(viewQuery,'delete-work','','Удалить',key+hidden('work',row.id))]:[])
      ]),'Позиций пока нет.')+(manual&&positionCount<MAX_PAYMENT_POSITIONS&&permitsPosition(contract,kind)?
        details(label,editPaymentEntry(viewQuery,key,kind,amount)):''));
  };
  return '<h1>Мои работы</h1>'+
    (pending?'<p class="setup-alert" role="status">'+getlink('Дополнить данные для заказа и акта','?case='+pending.id)+'</p>':'')+
    '<div class="row">'+filters+'</div>'+
    (user.guest&&!item?'<p class="muted">Администратор ещё не открыл расчёт за выступление.</p>':'')+
    (editable&&workSourceFor(item)&&reportCatalogsFor(user).length?
      '<p>'+getlink('Перейти к расчёту по отчёту','?case='+item.id)+'</p>':'')+
    common+
    (editable&&positionCount>=MAX_PAYMENT_POSITIONS?'<p class="notice">'+
      (positionCount>MAX_PAYMENT_POSITIONS?'Сократите оплачиваемый перечень до '+MAX_PAYMENT_POSITIONS+' позиций для заказа, акта и чека.':
        'Достигнут лимит: '+MAX_PAYMENT_POSITIONS+' оплачиваемых позиций. Чтобы добавить новую, удалите одну из внесённых.')+'</p>':'')+
    (bundles.length?details('Заменить сводные записи',
      '<p>Добавьте каждую выполненную услугу отдельной строкой, затем удалите сводную запись.</p>'+
      bundles.map(row=>form(viewQuery,'delete-work','','Удалить сводную запись · '+rubles(row.amount),
        key+hidden('work',row.id))).join('')):'')+
    (shared||rows.length?(contract?.type!=='author'||rows.some(row=>row.kind!=='work')?
      group('service','Услуги','Что вы сделали. Например, расшифровали запись, опубликовали материалы или вычитали текст.'):'')+
      (permitsPosition(contract,'work')||rows.some(row=>row.kind==='work')?group('work','Произведения','Какие материалы вы создали и передали. Например, пост, сценарий или готовый ролик.'):''):'')+
    '<div class="card stat">Моя сумма к выплате за '+esc(user.guest?(item?.label||'выступление'):period)+'<strong>'+(rows.some(row=>row.flatService)?rubles(amount):money(amount))+'</strong>'+payDetails(fixed,extra)+
    (fixed?'<p class="muted">Основные работы входят в фиксированную оплату.</p>':'')+next+'</div>';
}
const payDetails=(fixed,extra)=>fixed?'<p>Фиксированная оплата '+money(fixed)+' · Допработы '+money(extra)+'</p>':'';
const rubleNumber=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2});
function changePaymentAmountForm(query,key,amount) {
  return form(query,'change-payment-breakdown-amount',
    input('Новая сумма к выплате, ₽','total','number',amount>0&&amount%100===0?amount/100:'',
      'required min="1" max="9999999999" step="1"'),
    'Пересчитать по новой сумме',key);
}
function paymentBreakdownForm(query,key,rows,amount,links,contract) {
  const allowed=componentKinds.filter(([kind])=>permitsPosition(contract,kind));
  const line=(row={})=>'<fieldset data-service-component><legend>Позиция</legend><div class="grid">'+
    input('Услуга или результат','lineTitle','text',row.title,'maxlength="500"')+
    select('Вид','lineKind',row.kind&&!permitsPosition(contract,row.kind)?componentKinds:allowed,row.kind||allowed[0][0])+
    input('Единица расчёта','lineUnit','text',row.unit,'maxlength="80"')+
    input('Количество','lineQuantity','number',row.quantity,'min="1" max="9999999" step="1"')+
    input('Цена за единицу, ₽ (кратно 10 ₽)','lineRate','number',row.price?row.price/100:'','min="10" max="9999999990" step="10"')+
    '<output data-line-total aria-live="polite">'+(row.price&&row.quantity&&row.unit?
      esc(rubleNumber.format(row.price/100)+' руб. за '+billingUnitLabel(row.unit,row.kind)+
        ' · Количество '+row.quantity+' · Итого '+rubleNumber.format(row.price*Number(row.quantity)/100)+' руб.'):'')+'</output></div>'+
    '<p class="entry-error" data-line-error hidden></p>'+
    '<button type="button" class="secondary" data-remove-component>Убрать позицию</button></fieldset>';
  return form(query,'save-transition-rows',
    '<div data-service-components data-position-limit="'+MAX_PAYMENT_POSITIONS+'" data-payment-breakdown="'+esc(amount/100)+'">'+
    (!fitsContract(contract,rows)?'<p class="setup-alert">'+esc(positionWarning(contract))+'</p>':'')+
    '<p class="muted">До '+MAX_PAYMENT_POSITIONS+' оплачиваемых позиций на заказ, акт и чек.</p>'+
    '<div class="breakdown-check"><div class="breakdown-totals"><span>К выплате <strong>'+rubles(amount)+'</strong></span>'+
    '<span>По позициям <output data-breakdown-total>—</output></span></div>'+
    '<p data-breakdown-status role="status"></p></div>'+
    '<div data-component-list>'+(rows.length?rows.map(line).join(''):line())+'</div>'+
    '<template>'+line()+'</template><button type="button" class="secondary" data-add-component>Добавить позицию</button></div>'+
    links+check('Подтверждаю фактически выполненные работы, количество и согласованные цены','verified',false),
    'Подтвердить детализацию',key);
}
function payoutStepCard(id,number,title,body,complete=false) {
  const label='<span class="payout-step-label">Шаг '+number+'</span> ';
  return complete?'<details id="'+id+'" class="completed-step payout-step-card"><summary>'+label+esc(title)+'</summary>'+body+'</details>':
    '<section id="'+id+'" class="card payout-step-card is-incomplete'+(id==='payout-amount'?' payout-entry':'')+'"><div class="payout-step-heading"><h2>'+label+esc(title)+
    '</h2><span class="payout-step-status">Нужно заполнить</span></div>'+body+'</section>';
}
function payoutDocumentCard(blockers,body='',number) {
  return '<section class="card payout-document-card"><h2>'+(number?'<span class="payout-step-label">Шаг '+number+'</span> ':'')+
    'Заказ и акт</h2>'+(blockers.length?'<p>Чтобы сформировать PDF, выполните следующие пункты.</p><ul class="payout-document-checklist">'+
      blockers.map(({text,href})=>'<li>'+(href?'<a href="'+esc(href)+'">'+esc(text)+'</a>':esc(text))+'</li>').join('')+
      '</ul><button type="button" disabled>Сформировать заказ и акт</button>':body)+'</section>';
}
function datedPaymentForm(query,key,options,contract,workPeriod,dates,draftFile,testRun) {
  const order=dates?.orderDate||workPeriod.start;
  const act=dates?.actDate||'';
  const latest=testRun?'':moscowToday();
  const dateIssue=!order?'Укажите дату заказа.':!act?'Укажите дату приёмки работ.':act<workPeriod.end?
    'Дата приёмки должна быть не раньше окончания работ.':latest&&act>latest?'Укажите дату приёмки не позже сегодняшнего дня.':
      order>act?'Дата заказа должна быть не позже даты приёмки.':'';
  const available=options.filter(entry=>periodWithinContract(entry,workPeriod.start,workPeriod.end));
  const contractField=available.length>1?select('Договор','documentContract',available.map(entry=>[entry.date,contractDate(entry.date)]),contract?.date):
    contract?hidden('documentContract',contract.date):'';
  const fields='<div data-payout-document-dates><div class="grid">'+input('Дата заказа','orderDate','date',order,'required')+
    input('Дата приёмки (дата акта)','actDate','date',act,'required min="'+esc(workPeriod.end)+'"'+(latest?' max="'+latest+'"':''))+
    '</div><p data-document-date-status role="status">'+dateIssue+'</p></div>';
  return form(query,'generate-payment-document',contractField+fields,draftFile?'Обновить заказ и акт':'Сформировать заказ и акт',key,false,
    'data-document-submit'+(dateIssue?' disabled':''));
}
function paymentTransitionDisplayRows(state,item,user,{rows,readyRows}) {
  return readyRows||rows.length>MAX_PAYMENT_POSITIONS?rows:suggestPaymentRows(state,item,user,rows);
}
function paymentTransitionPage(state,user,item,files) {
  const stage=item.paymentTransition;
  const current=transitionDetails(item,user,state);
  const {period,suggestedPeriod,dates,contract,contractConfirmed,nextNumber,rows,readyRows}=current;
  const {fullName,parts}=transitionContractName(user);
  const key=hidden('case',item.id),query='?case='+item.id;
  const changeAmount=changePaymentAmountForm(query,key,stage.amount);
  if(!stage.amount) return '<h1>Ежемесячная выплата</h1>'+payoutProgress(0)+
    '<p>Сумма к выплате за этот месяц ещё не указана.</p>'+payoutStepCard('payout-amount',1,'Добавить услуги',
      form(query,'change-payment-breakdown-amount',input('Укажите сумму к выплате за этот месяц','total','number','',
        'required min="1" max="9999999999" step="1"'),'Детализировать услуги',key))+
    payoutDocumentCard([{text:'Укажите сумму к выплате за этот месяц',href:'#payout-amount'}]);
  const draft=item.documentDraft;
  const reserved=contract&&draft?.contractDate===contract.date?draft.number:null;
  const confirmedNumber=reserved||(contract&&nextNumber>highestContractDocumentNumber(state,user.id,contract.date)?nextNumber:null);
  const contractFields=contractConfirmed?'':contract?.ends?hidden('contractDate',contract.date)+hidden('ends',contract.ends):
    '<div class="grid">'+(contract?.date?hidden('contractDate',contract.date):input('Дата начала действия договора','contractDate','date','','required'))+
      input('Дата окончания действия договора','ends','date','','required')+'</div>';
  const fields=(!fullName?'<fieldset><legend>ФИО для документов</legend><div class="grid">'+
    input('Фамилия','lastName','text',parts.lastName,'required maxlength="100"')+
    input('Имя','firstName','text',parts.firstName,'required maxlength="80"')+
    input('Отчество, если есть','patronymic','text',parts.patronymic,'maxlength="80"')+'</div></fieldset>':'')+
    contractFields+
    (!confirmedNumber?input('Номер последнего акта по этому договору','lastAct','number','','required min="0" max="99999999" step="1"')+
      '<p class="muted">Если по этому договору актов ещё не было, укажите 0.</p>':'');
  const draftFile=files.find(file=>file.id===draft?.file);
  const ready=draftFile&&contractConfirmed&&!suggestedPeriod&&period&&draft.document?.start===period.start&&draft.document?.end===period.end&&dates&&periodWithinContract(contract,draft.document?.start,draft.document?.end)&&draft.version===workFingerprint(item.work,
    [item.workPeriod,dates,contract.date,contract.ends,user.requisites,paymentTemplateVersion]);
  const proposal=paymentTransitionDisplayRows(state,item,user,current);
  const preview=stage.catalogReview&&!readyRows
    ?details('Показать готовые позиции',
      '<p>Ниже пример расчёта по каталогу. В редакторе укажите фактические количества.</p>'+
      table(['Позиция','Расценка и пробная сумма'],proposal.map(row=>[esc(row.title),entryAmount(row)]))+
      '<p>Итого в расчёте: '+rubles(proposal.reduce((sum,row)=>sum+(row.amount||0),0))+'</p>'+
      paymentBreakdownForm(query,key,proposal.map(row=>({...row,quantity:undefined})),stage.amount,workLinksField(state,item),contract))
    :paymentBreakdownForm(query,key,proposal,stage.amount,workLinksField(state,item),contract);
  const limits=workWindow(state,item);
  const periodLabel=period?contractDate(period.start)+' — '+contractDate(period.end):'';
  const confirmSuggestion=suggestedPeriod?form(query,'save-transition-period',
    '<label><input type="checkbox" name="confirmPeriod" required> Работы выполнены в рекомендуемый период</label>',
    'Подтвердить период',key+hidden('useSuggested','1')+hidden('start',period.start)+hidden('end',period.end)):'';
  const periodEditor=contractConfirmed?details('Указать фактический период',form(query,'save-transition-period',
    workDateInputs(contract,period?.start,period?.end,false,limits),'Сохранить период',key)):'';
  const alternate=alternativePeriods(user,item).map(other=>details('Указать работы по договору от '+contractDate(other.date),
    contractPeriodSummary(other)+form(query,'save-transition-period',workDateInputs(other,'','',false,limits),
      'Сохранить период по этому договору',key+hidden('periodContract',other.date)))).join('');
  const periodBlock=(periodLabel?'<p>'+(suggestedPeriod?'Рекомендуемый период работ — ':'Период работ — ')+esc(periodLabel)+'</p>':'')+
    contractPeriodSummary(contract)+'<p>'+editContractLink(contract,item)+'</p>'+workPeriodHint(contract)+confirmSuggestion+periodEditor+alternate;
  const numberHelp='<p class="muted">Укажите номер последнего акта по этому договору. Например, после акта № 4 следующий заказ и акт будут № 5.</p>';
  const numberBlock=(confirmedNumber?'<p>Номер заказа и акта № '+esc(confirmedNumber)+'</p>':'')+numberHelp+
    (fields?form(query,'save-transition-fields',fields,'Сохранить данные',key):'');
  const instructions='<p>Укажите работы, услуги и произведения, выполненные за этот месяц. В расчёте уже есть готовые позиции. Исправьте их или замените целиком по фактически выполненным работам. Проверьте, что позиции не дублируют друг друга и их итог совпадает с суммой к выплате.</p>';
  const amountNotice=stage.amount%1000!==0?'<p class="notice">При целых количествах и расценках, кратных 10 ₽, итог тоже должен быть кратен 10 ₽. Используйте «Хочу изменить сумму» после сверки.</p>':'';
  const savedRows=readyRows?table(['Наименование','Расценка и сумма'],rows.map(row=>[esc(row.title),entryAmount(row)])):'';
  const worksBlock=readyRows?savedRows+details('Уточнить детализацию',paymentBreakdownForm(query,key,proposal,stage.amount,workLinksField(state,item),contract)):instructions+preview;
  const periodReady=Boolean(period&&dates&&!suggestedPeriod);
  const blockers=[];
  if(proposal.length>MAX_PAYMENT_POSITIONS) {
    blockers.push({text:'Сократите перечень до '+MAX_PAYMENT_POSITIONS+' позиций',href:'#payout-work-details'});
  }
  if(!contractConfirmed) blockers.push({text:'Укажите и сохраните даты договора',href:'#payout-order-number'});
  if(!fullName) blockers.push({text:'Укажите ФИО для заказа и акта',href:'#payout-order-number'});
  if(!periodReady) blockers.push({text:suggestedPeriod?'Подтвердите рекомендуемый период работ · '+periodLabel:
    'Укажите фактический период работ',href:'#payout-work-period'});
  if(!confirmedNumber) blockers.push({text:'Укажите номер последнего акта по этому договору',href:'#payout-order-number'});
  if(!readyRows) blockers.push({text:'Подтвердите детализацию работ',href:'#payout-work-details'});
  const documentStep=ready?'<p>'+getlink(draftFile.name,'file/'+draftFile.id)+'</p>'+
      form(query,'order-payment',check('Я проверил заказ и акт, всё верно','confirmed',false),'Перейти к подписанию',
        key+hidden('version',workFingerprint(item.work,0))+hidden('documentFile',draft.file)):
      '<p>Все данные заполнены. Сформируйте PDF и проверьте его перед подписанием.</p>'+
      form(query,'prepare-transition-document','','Сформировать заказ и акт',key);
  return '<h1>Детализация выплаты</h1><section class="card payout-heading">'+
    (stage.restarted?'<p role="status">Заявка отозвана. Добавьте работы для нового заказа и акта.</p>':'')+
    '<p>'+(item.paid?'Выплачено за ':'Вы заказали к выплате за ')+esc(payoutMonth(item.period))+' <strong>'+rubles(stage.amount)+'</strong></p>'+
    (stage.reissue?'<p>Обновите перечень и подпишите новый комплект. Итоговая сумма сохраняется.</p>':
      '<details class="payout-heading-action"><summary>Хочу изменить сумму</summary>'+changeAmount+'</details>')+
    (stage.original%100&&stage.amount===Math.ceil(stage.original/100)*100?
      '<p class="muted">Исходная сумма '+money(stage.original)+'. Округлили вверх до целого рубля.</p>':'')+'</section>'+
    amountNotice+periodAlert(limits,contract)+payoutStepCard('payout-work-period',1,periodReady?'Период работ · '+periodLabel:'Когда вы выполняли работы?',periodBlock,periodReady)+
    payoutStepCard('payout-order-number',2,confirmedNumber&&!fields?'Номер заказа и акта № '+confirmedNumber:'Номер заказа и акта',numberBlock,Boolean(confirmedNumber&&!fields))+
    payoutStepCard('payout-work-details',3,readyRows?'Работы за месяц подтверждены':'Работы за месяц',worksBlock,readyRows)+
    payoutDocumentCard(blockers,documentStep,4);
}
const payoutPhases=[
  ['Услуги','M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01'],
  ['Заказ и акт','M6 3h8l4 4v14H6zM14 3v5h5M9 12h6M9 16h6'],
  ['Подписание','m4 17 3-.5L19 4l2 2L9 18l-5 1zM4 22h16'],
  ['Выплата','M3 6h18v12H3zM3 10h18M7 15h3'],
  ['Чек','M5 3h14v18l-3-2-4 2-4-2-3 2zM8 8h8M8 12h8M8 16h5']
];
function payoutProgress(current) {
  return '<ol class="payout-steps" aria-label="Этапы выплаты">'+payoutPhases.map(([label,path],index)=>{
    const stage=index<current?' done':index===current?' current':'';
    const icon=index<current?'m5 12 4 4 10-10':path;
    return '<li class="payout-step'+stage+'"'+(index===current?' aria-current="step"':'')+'><span class="payout-step-icon" aria-hidden="true">'+
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+icon+'"/></svg></span>'+esc(label)+'</li>';
  }).join('')+'</ol>';
}
function paymentPage(state,user,selected,params=new URLSearchParams()) {
  const care=isCareContractor(user);
  const reporting=reportCatalogsFor(user).length>0;
  const cases=state.cases.filter(item=>item.owner===user.id).sort((a,b)=>b.period.localeCompare(a.period));
  const activeTransition=cases.find(entry=>entry.paymentTransition&&!entry.paymentTransition.completedAt);
  const activeSource=!user.testRun&&cases.find(entry=>entry.status!=='closed'&&((care&&entry.careSource)||(reporting&&workSourceFor(entry))));
  const defaultPeriod=defaultPayoutMonth(state);
  const requested=params.get('period')||'';
  const explicitPeriod=/^\d{4}-(0[1-9]|1[0-2])$/.test(requested)&&requested<=month()?requested:'';
  const period=selected?.period||explicitPeriod||(defaultPeriod!==month()?defaultPeriod:
    activeTransition?.period||activeSource?.period||defaultPeriod);
  const item=selected||cases.find(entry=>entry.id===params.get('paymentCase'))||
    (user.guest?cases[0]:cases.find(entry=>entry.period===period&&!entry.label));
  const correctionOffer=continuation(user).proposal;
  if(item&&correctionOffer?.correctItem===item.id)return block('Сначала подпишите исправленный договор',
    getlink('Перейти к договору','?tab=contract-profile')+'<p>После подписания заказ и акт №1 обновятся автоматически.</p>');
  const limits=workWindow(state,item||{owner:user.id,period});
  const report=item?.reports.at(-1);
  const status=item?.status||'draft';
  const editable=['draft','revision'].includes(status);
  const services=(editable?item?.work:report?.work)||[];
  const positionCount=paymentPositions(services).length;
  const servicesOnly=usesServiceRates(user,services);
  const {fixed,extra,total:amount}=payBreakdown(user,item?.period||period,services,editable?null:report,servicesOnly);
  const workQuery=user.guest?'?workCase='+encodeURIComponent(item?.id||''):'?period='+encodeURIComponent(period);
  const query=item?'?case='+item.id:'?tab=calculations&period='+encodeURIComponent(period);
  const key=hidden('case',item?.id||'')+hidden('period',period)+hidden('caseVersion',item?.version);
  const files=item?state.files.filter(file=>file.item===item.id&&file.owner===user.id&&
    (file.type!=='payment'||item.paid)&&!(file.type==='act'&&report?.ordered&&['review','documents'].includes(status))):[];
  const renewal=renewalContext(user);
  const reissue=item?.paymentTransition?.reissue&&['draft','revision','signature'].includes(status);
  const paidReissue=canReissuePaidPaymentDocuments(state,item);
  const selectable=user.guest
    ? (cases.length>1?select('Выступление','paymentCase',cases.map(entry=>[entry.id,formatPeriod(entry)]),item?.id):'')
    : input('Месяц выплаты','period','month',period,'max="'+month()+'" required');
  const picker=selectable?'<form class="row" method="get" action="/finance/payments/">'+selectable+button('Показать',true)+'</form>':'';
  if(!user.testRun&&renewal&&!reissue&&!paidReissue&&needsContinuation(user,item,period)) {
    const renewalKey=hidden('returnToPayment','1')+hidden('period',period)+(item?hidden('resume',item.id):'');
    const restartNotice=editable&&item?.paymentTransition?.restarted?
      '<p class="notice" role="status">Заявка отозвана. Для продолжения оформите документы ниже.</p>':'';
    return '<h1>Ежемесячная выплата</h1>'+picker+restartNotice+renewalPanel(state,user,query,renewalKey,false,{includeHistory:false})+
      (item?paymentAttachments(state,item):'')+
      (care?'<p>'+getlink('Договоры и реквизиты','?tab=contract-profile'+(item?'&resume='+item.id:''))+'</p>':'');
  }
  if(editable&&item?.paymentTransition&&!item.paymentTransition.completedAt) return renewalPrompt(user,item)+picker+
    paymentTransitionPage(state,user,item,files)+paymentAttachments(state,item);
  const signed=files.some(file=>file.type==='signed');
  const index={draft:amount>0?1:0,revision:1,review:1,documents:2,signature:2,payment:3,prepared:3,receipt:4,closed:5}[status];
  const progress=payoutProgress(index);
  const source=workSourceFor(item);
  const reportRows=services.filter(row=>confirmedPosition(row)||['copy','club'].includes(generatedCatalog(row)));
  const preparedReport=source&&reportRows.length&&reportRows.every(confirmedPosition)&&
    (item.workSourceApplied||item.copySourceApplied)===digest(JSON.stringify(source));
  const prepareReport=reporting&&editable&&source?(
    !user.requisites?.fullName||(!user.testRun&&!paymentContracts(user).some(contract=>!source.contractDate||contract.date===source.contractDate))?
      '<p>'+getlink('Проверить договор и реквизиты','?tab=contract-profile&resume='+item.id)+'</p>':
    form(query,'prepare-source-payment','','Рассчитать выплату по отчёту',
      key+hidden('version',workFingerprint(item.work,source)))):'';
  let action='', careEntry='', careAmountReady=false, documentCard='';
  const careBlockers=[];
  if(editable&&care) {
    const careSource=item?.careSource;
    const contracts=user.contracts||[];
    const currentContract=paymentContractForCase(user,item||{period});
    const eligible=Boolean(currentContract?.date&&currentContract.ends);
    const draft=item?.documentDraft;
    const draftFile=files.find(file=>file.id===draft?.file);
    const contract=(user.contracts||[]).find(contract=>contract.date===draft?.contractDate);
    const ready=draftFile&&contract&&item.documentDates&&periodWithinContract(contract,draft.document?.start,draft.document?.end)&&draft.version===workFingerprint(item.work,
      [item.workPeriod,item.documentDates,contract.date,contract.ends,user.requisites,paymentTemplateVersion]);
    const setupKey=key+hidden('fromPayment','1');
    careAmountReady=eligible&&Boolean(user.requisites?.fullName);
    if(!user.testRun&&!eligible) {
      careBlockers.push({text:'Укажите даты договора',href:'#payout-setup'});
      const incomplete=contracts.find(contract=>!contract.ends);
      action='<p>Укажите даты договора для этой выплаты.</p>'+
        form(query,'contract-details',hidden('previousDate',incomplete?.date||'')+
          '<div class="grid">'+input('Дата начала действия договора','contractDate','date',incomplete?.date,'required')+
          input('Дата окончания договора','ends','date',incomplete?.ends,'required')+'</div>',
          'Сохранить даты договора',setupKey);
    } else if(!user.testRun&&!user.requisites?.fullName) {
      careBlockers.push({text:'Укажите ФИО для заказа и акта',href:'#payout-setup'});
      action=form(query,'requisites',Object.entries(requisitesFields).map(([name,label])=>
        input(label,name,'text',user.requisites?.[name],'maxlength="250"'+(name==='fullName'?' required':''))).join(''),
        'Сохранить реквизиты',setupKey);
    } else if(careSource&&!periodWithinContract(currentContract,careSource.start,careSource.end)) {
      careBlockers.push({text:'Сверьте период работ в подтверждённом отчёте',href:'#payout-setup'});
      action=contractPeriodSummary(currentContract)+'<p>'+editContractLink(currentContract,item)+'</p>'+
        '<p>Если даты договора верны, попросите бухгалтера сверить период в отчёте.</p>';
    } else if(positionCount>MAX_PAYMENT_POSITIONS) {
      careBlockers.push({text:'Сократите перечень до '+MAX_PAYMENT_POSITIONS+' позиций',href:'#payout-setup'});
      action='<p>Попросите бухгалтера уточнить список работ в подтверждённом отчёте. Сейчас позиций '+positionCount+'.</p>';
    } else if(ready) {
      documentCard=payoutDocumentCard([],'<p>Ознакомьтесь с работами, периодом и суммой в документе.</p><p>'+getlink(draftFile.name,'file/'+draftFile.id)+'</p>'+
        form(query,'order-payment',check('Я проверил заказ и акт, всё верно','confirmed',false),
          'Перейти к подписанию',key+hidden('version',workFingerprint(item.work,fixed))+hidden('documentFile',draft.file)));
    } else if(!user.testRun&&!item?.careSource) {
      action='';
    } else {
      careEntry=form(query,'prepare-care-payment',input('Укажите сумму к выплате за этот месяц','total','number','',
        'required min="1" max="9999999999" step="1"'),'Детализировать услуги',
        key+hidden('version',workFingerprint(item?.work||[],item?.workPeriod)));
      if(amount) action=contractPeriodSummary(currentContract)+'<p>'+editContractLink(currentContract,item)+'</p>'+careEntry;
    }
  } else if(editable) {
    const revise=status==='revision'?'<p class="break">Комментарий команды: '+esc(item.comment)+'</p>':'';
    if(amount>0 && item) {
      const draft=item.documentDraft;
      const contractOptions=paymentContracts(user);
      const chosen=contractOptions.find(contract=>contract.date===draft?.contractDate);
      const draftFile=files.find(file=>file.id===draft?.file);
      const dates=item.documentDates;
      const ready=item.workPeriod&&chosen&&dates&&draftFile&&periodWithinContract(chosen,draft.document?.start,draft.document?.end)&&
        draft.version===workFingerprint(item.work,[item.workPeriod,dates,chosen.date,chosen.ends,user.requisites,paymentTemplateVersion]);
      const workPeriod=source?.start&&prepareReport?source:item.workPeriod;
      const preferred=paymentContractForCase(user,item);
      const alternate=!source?.contractDate&&workPeriod&&contractOptions.find(option=>periodWithinContract(option,workPeriod.start,workPeriod.end));
      const contract=alternate&&!periodWithinContract(preferred,workPeriod.start,workPeriod.end)?alternate:preferred;
      const profileHref=route+'?tab=contract-profile&resume='+encodeURIComponent(item.id);
      const workHref=route+workQuery;
      const blockers=[];
      if(positionCount>MAX_PAYMENT_POSITIONS) blockers.push({text:'Сократите перечень до '+MAX_PAYMENT_POSITIONS+' позиций',href:workHref});
      if(!fitsContract(contract,paymentPositions(services))) {
        blockers.push({text:positionWarning(contract),href:workHref});
      }
      if(!contract?.ends) blockers.push({text:'Укажите даты договора',href:profileHref});
      if(!user.requisites?.fullName) blockers.push({text:'Укажите ФИО для заказа и акта',href:profileHref});
      const conflict=workPeriod&&windowIssue(limits,workPeriod.start,workPeriod.end);
      if(conflict) blockers.push({text:conflict,href:workHref});
      if(!workPeriod) blockers.push({text:'Укажите фактический период работ',href:workHref});
      else if(contract?.ends&&!periodWithinContract(contract,workPeriod.start,workPeriod.end)) {
        blockers.push({text:'Укажите период работ в пределах договора',href:workHref});
      }
      if(reportRows.length&&!preparedReport&&!prepareReport) blockers.push({text:'Добавьте подтверждённый отчёт или внесите работы отдельными строками',href:workHref});
      if(!prepareReport&&separateWorkRows(services).some(row=>(row.amount>0&&!row.flatService)||row.needsRate)) {
        blockers.push({text:'Укажите работы отдельными строками с количеством и ценой',href:workHref});
      }
      if(!prepareReport&&!wholeRubleRows(services)) blockers.push({text:'Укажите цены и суммы в целых рублях',href:workHref});
      else if(!prepareReport&&!roundUnitRows(services)) blockers.push({text:'Укажите цены за единицу, кратные 10 ₽',href:workHref});
      const formDocument=workPeriod?datedPaymentForm(query,key,contractOptions,contract,workPeriod,dates,draftFile,user.testRun):'';
      const existingDocument=ready?'<p>Скачайте PDF и проверьте данные, даты и суммы.</p><p>'+getlink(draftFile.name,'file/'+draftFile.id)+'</p>'+
        form(query,'order-payment',check('Я изучил заказ и акт, всё верно и я согласен','confirmed',false),'Подтвердить и перейти к подписанию',
          key+hidden('version',workFingerprint(item.work,fixed))+hidden('documentFile',draft.file))+
        (preparedReport?'':details('Изменить даты или договор',formDocument)):'';
      documentCard=payoutDocumentCard(blockers,existingDocument||prepareReport||formDocument);
      action=revise;
    }
    else action=revise+(prepareReport||'<p>'+(user.guest&&!item?'Команда ещё не открыла выплату за выступление.':
      reporting?'Расчёт по отчёту появится после подтверждения работ. Вы также можете добавить позиции вручную.':
        'Добавьте работу с суммой к выплате, чтобы отправить заявку.')+'</p>');
    action+='<p>'+getlink(services.length?'Изменить или добавить позиции':'Перейти к работам',workQuery)+'</p>'+
      '<p>'+editContractLink(paymentContractForCase(user,item||{period}),item)+'</p>';
  } else if(status==='signature' && !signed) {
    if(positionCount>MAX_PAYMENT_POSITIONS) {
      action='<p>В комплекте '+positionCount+' позиций. Откройте «Переделать работы с нуля» и соберите комплект из '+MAX_PAYMENT_POSITIONS+' позиций или меньше.</p>';
    } else if(item.contractorFirst&&!periodWithinContract(paymentContractForCase(user,item),item.document?.start,item.document?.end)) {
      action='<p>Период услуг выходит за срок договора. Пересчитайте комплект с актуальным периодом.</p>';
    } else if(item.contractorFirst&&!roundUnitRows(item.document.services)) {
      action='<p>Укажите цены за единицу, кратные 10 ₽. Откройте «Изменить сумму», чтобы пересобрать комплект.</p>';
    } else if(item.contractorFirst&&item.document.templateVersion!==paymentTemplateVersion) {
      action='<p>Скачайте актуальную форму перед подписанием.</p>'+
        form(query,'refresh-unsigned-payment-document','','Обновить PDF по утверждённой форме',key);
    } else action=(item.contractorFirst?'<p>Подпишите сформированные заказ и акт и загрузите подписанный PDF.</p>':
      '<p>Скачайте документы с подписью команды, подпишите со своей стороны и прикрепите подписанный файл.</p>')+
      fileList(files.filter(file=>file.type===(item.contractorFirst?'generated-act':'act')))+
      form(query,'file',input('Подписанный файл','file','file','',item.contractorFirst?'required accept=".pdf"':'required accept=".pdf,.docx,.xlsx,.jpg,.jpeg,.png"'),'Отправить подписанные документы',key+hidden('type','signed'),true);
  } else if(status==='signature') {
    action=item.contractorFirst?'<p>Документ получен. Ожидайте выплату.</p>':'<p>Документы отправлены. Команда проверит подписи и подготовит выплату.</p>';
  } else if(status==='receipt') {
    const address=process.env.SMZ_RECEIPT_EMAIL;
    action='<p>После получения денег сформируйте чек в «Моём налоге». Описание услуг можно взять из согласованного списка ниже.</p>'+
      (user.testRun?'<p>На этом шаге подрядчик отправляет чек. Для прогона переключитесь на администратора, прикрепите тестовый файл как чек и отметьте получение.</p>':
        address?'<p><a class="button" href="mailto:'+esc(address)+'">Отправить чек на '+esc(address)+'</a></p>':'<p>Отправьте чек на почту команды.</p>');
  } else {
    action='<p>'+({review:'Заявка отправлена. Команда проверит сумму и список услуг.',documents:'Команда готовит и подписывает документы.',payment:'Ожидайте перевода. После оплаты здесь появится шаг отправки чека.',prepared:'Ожидайте перевода. После оплаты здесь появится шаг отправки чека.',closed:'Чек получен. Выплата закрыта.'}[status]||'')+'</p>';
  }
  const title={draft:item?.documentDraft?.file?'Проверьте заказ и акт':care?'Укажите сумму выплаты':amount>0?'Сформируйте заказ и акт':'Добавьте услуги',revision:'Заявка возвращена на правку',review:'Заявка на проверке',documents:'Ожидаются документы',signature:signed?(item.contractorFirst?'Документы отправлены':'Подписи проверяет команда'):'Подпишите документы',payment:'Ожидается выплата',prepared:'Ожидается выплата',receipt:'Отправьте чек',closed:'Выплата завершена'}[status];
  const sharedPeriod=item?.workPeriod;
  const serviceList=(sharedPeriod?'<p>Период работ: '+esc(contractDate(sharedPeriod.start)+' — '+contractDate(sharedPeriod.end))+'</p>':'')+
    table(['Название','Вид',...(sharedPeriod?[]:['Дата выполнения']),'К выплате'],separateWorkRows(services).map(row=>[
    esc(row.title)+componentSummary(row),row.kind==='work'?'Произведение':'Услуга',
    ...(sharedPeriod?[]:[date(row.start)+(row.end&&row.end!==row.start?' — '+date(row.end):'')]),
    fixed&&row.category!=='extra'?'В фиксированной оплате':entryAmount(row)
  ]),'За этот период пока нет работ.');
  const fixedService=fixed?'<p>Фиксированная оплата за услуги за месяц — '+money(fixed)+'</p>':'';
  const completedFile=item?.contractorFirst&&files.findLast(file=>file.type==='act');
  const careDifference=item?.careRequestedAmount&&services.some(row=>generatedCatalog(row)==='care')?amount-item.careRequestedAmount:0;
  if(item?.contractorFirst&&signed&&!completedFile&&['signature','payment','prepared'].includes(status)) {
    action='<p>Документ получен. Ожидайте выплату. Итоговый подписанный файл появится здесь, когда будет готов.</p>';
  }
  const otherFiles=files.filter(file=>file!==completedFile&&file.type!=='calculation');
  const estimate=editable&&(!user.guest||item)&&!item?.documentDraft?.file?form(query,'start-payment-breakdown',
    input('Укажите сумму к выплате за этот месяц','total','number',amount>0&&amount%100===0?amount/100:'',
      'required min="1" max="9999999999" step="1"')+(!item||!amount?workLinksField(state,item):''),
    'Детализировать услуги',key):'';
  const primaryEntry=(!amount&&careEntry)||(!amount&&!care?estimate:care&&!user.testRun&&!item?.careSource&&!action&&careAmountReady?estimate:'');
  const entry=primaryEntry?payoutStepCard('payout-amount',1,'Добавить услуги',primaryEntry):'';
  const mainAction=action+(estimate&&!primaryEntry&&(!care||careAmountReady)?details('Рассчитать по сумме',estimate):'');
  const reviseAmount=!reissue&&canRecalculatePayment(state,item)&&(item?.documentDraft?.file||status==='signature')
    ?details('Изменить сумму',changePaymentAmountForm(query,key,amount)):'';
  const restart=!reissue&&(paidReissue||canRestartPayment(state,item))?details('Переделать работы с нуля',
    (paidReissue?'<p>Уточните работы, сформируйте новый заказ и акт и подпишите их повторно. Оплата уже проведена, её сумма сохранится.</p>':
      '<p>Заявка уйдёт из очереди на оплату. Заново заполните работы, сформируйте заказ и акт, подпишите и отправьте их.</p>')+
    form(query,'restart-submitted-payment',check('Подтверждаю отзыв текущего комплекта','confirmed',false,true),
      paidReissue?'Переделать документы':'Отозвать и переделать',key)):'';
  if(editable&&!documentCard) {
    const blockers=careBlockers.length?careBlockers:primaryEntry?[{text:'Укажите сумму к выплате за этот месяц',href:'#payout-amount'}]:
      care&&amount?[{text:'Подтвердите детализацию работ',href:'#payout-setup'}]:[];
    if(blockers.length) documentCard=payoutDocumentCard(blockers);
  }
  return renewalPrompt(user,item)+'<h1>'+(care?(editable?'Заказать выплату':'Статус выплаты и чека'):'Ежемесячная выплата')+'</h1>'+picker+progress+
    (editable?periodAlert(limits,paymentContractForCase(user,item)): '')+
    (editable&&item&&(amount||primaryEntry!==estimate)?details('Ссылки на работы',form(query,'save-work-links',workLinksField(state,item),'Сохранить ссылки',key)):'')+
    (!amount&&!item?.paid?'<p>Сумма к выплате за этот месяц ещё не указана.</p>':'')+
    ((amount||item?.paid)&&(!care||!editable||item?.documentDraft?.file)?'<div class="card stat">'+(item?.paid?'Выплачено '+date(item.paid.date):'Сумма к выплате')+'<strong>'+(services.some(row=>row.flatService)?rubles(item?.paid?.amount??amount):money(item?.paid?.amount??amount))+'</strong>'+payDetails(fixed,extra)+
    (editable&&careDifference?'<p class="notice">Указанная сумма: '+rubles(item.careRequestedAmount)+
      '. По расценкам: '+rubles(amount)+'. Разница: '+rubles(Math.abs(careDifference))+
      '. При подтверждении в выплату пойдёт сумма по расценкам.</p>':'')+'</div>':'')+
    (amount&&editable&&(!care||item?.documentDraft?.file)?block('Работы для заказа и акта',fixedService+serviceList):'')+
    entry+
    (primaryEntry&&!prepareReport&&!amount&&!care?'':mainAction||reviseAmount?
      editable&&!amount&&!primaryEntry?payoutStepCard('payout-setup',1,title,mainAction+reviseAmount):
        '<section id="payout-setup" class="card action"><h2>'+(editable&&documentCard?'Данные выплаты':title)+'</h2>'+mainAction+reviseAmount+'</section>':'')+
    documentCard+restart+
    (completedFile?completedStep('Заказ и акт с обеими подписями',getlink('Скачать подписанный PDF','file/'+completedFile.id)):'')+
    (!editable&&amount?completedStep('Согласованные работы',fixedService+serviceList):'')+
    (otherFiles.length?(signed||item?.paid?completedStep('Документы по выплате',fileList(otherFiles)):
      details('Документы по выплате',fileList(otherFiles))):'')+(item?paymentAttachments(state,item):'');
}
function monthPicker(query,tab='',defaultPeriod=month()) {
  const value=query.get('period')||defaultPeriod;
  const period=/^\d{4}-(0[1-9]|1[0-2])$/.test(value)?value:defaultPeriod;
  return {period,html:'<form class="row" method="get" action="'+route+'">'+
    (tab?hidden('tab',tab):'')+input('Месяц','period','month',period,'required')+button('Показать',true)+'</form>'};
}
function signedDocumentsReadiness(state,period,person) {
  const people=signedDocumentExport(state,period).filter(entry=>!person||entry.user.id===person);
  const missing=people.filter(entry=>entry.missing.length);
  return block('Подписанные заказы и акты за '+period,
    (people.length?'<p><strong>Полностью готовы '+(people.length-missing.length)+' из '+people.length+'</strong></p>':
      '<p>За этот месяц нет подрядчиков с выплатой по этому фильтру.</p>')+
    (missing.length?'<h3>Ожидаются подписанные документы</h3><ul>'+missing.map(({user,files,missing:cases})=>
      '<li>'+esc(user.name)+(files.length?' · готова часть документов':'')+
      (cases.some(item=>item?.label)?' · '+cases.filter(item=>item?.label).map(item=>esc(item.label)).join(', '):'')+'</li>').join('')+'</ul>':''));
}
function adminDocumentsPage(state,query) {
  const defaultPeriod=defaultPayoutMonth(state);
  const filters=signedRegistryFilters(query,defaultPeriod);
  const {period,types,person,sort}=filters||{period:defaultPeriod,types:new Set(),person:'',sort:'asc'};
  const people=state.users.filter(user=>user.role==='staff').sort((a,b)=>a.name.localeCompare(b.name,'ru'));
  const groups=filters?signedRegistry(state,filters):[];
  const count=groups.reduce((sum,group)=>sum+group.files.length,0);
  const archiveQuery=new URLSearchParams({period,person,sort,typesSelected:'1'});
  for(const type of types) archiveQuery.append('type',type);
  const typeChoices='<fieldset class="document-types"><legend>Типы документов</legend>'+
    Object.entries(signedRegistryTypes).map(([type,label])=>
      '<label><input type="checkbox" name="type" value="'+type+'"'+(types.has(type)?' checked':'')+'> '+esc(label)+'</label>').join('')+
    '</fieldset>';
  const registry=groups.map(({user,files})=>'<section><h3>'+esc(user.name)+' <small>· Документов '+files.length+'</small></h3>'+
    table(['Тип','Файл','Месяц','Расчёт'],files.map(({file,kind,period,item})=>[
      esc(kind),getlink(file.name,'file/'+file.id),esc(period||'—'),
      item?getlink(formatPeriod(item),'?case='+item.id):'—'
    ]),'',true)+'</section>').join('');
  return '<h1>Документы</h1><form method="get" action="'+documentsRoute+'" class="document-filters">'+
    hidden('typesSelected','1')+typeChoices+'<div class="row document-filter-fields">'+
    select('Исполнитель','person',[['','Все исполнители'],...people.map(user=>[user.id,user.name])],person)+
    input('Месяц (пусто — за всё время)','period','month',period)+
    select('Порядок исполнителей','sort',[['asc','А → Я'],['desc','Я → А']],sort)+button('Применить')+'</div></form>'+
    (count?'<p><a class="button" href="'+route+'signed-documents.zip?'+esc(archiveQuery.toString())+
      '">Скачать ZIP · файлов '+count+'</a></p>':'')+
    (period&&types.has('payment')?signedDocumentsReadiness(state,period,person):'')+
    block('Реестр подписанных документов',registry?'<div class="signed-registry smz-summary">'+registry+'</div>':'<p class="muted">'+
      (!filters?'Проверьте месяц и тип документа.':types.size?'По выбранным фильтрам подписанных документов нет.':
        'Отметьте хотя бы один тип документа и нажмите «Применить».')+'</p>')+
    details('Управление шаблонами',templateLibrary(state));
}
function statusLabel(state,item) {
  if(item?.paymentTransition&&!item.paymentTransition.completedAt) return 'Нужно дополнить данные для заказа и акта';
  if(!item || item.status==='draft') return '—';
  return ({
    revision:'Нужна правка заявки',review:'Заказал выплату',documents:'Документы готовятся',
    signature:awaitingSignature(state,item)?'Документы отправлены · ждём подпись':'Подписанные документы получены',
    payment:'Готовим платёжку',prepared:'Платёжка готова',receipt:'Выплачено · ждём чек',closed:'Выплачено · чек получен'
  })[item.status];
}
function reimbursementAction(entry,tab) {
  if(entry.reimbursedAt) return '';
  return '<div class="expense-action'+(entry.excludedFromReimbursement?'':' expense-action-exclude')+'">'+form('?tab='+tab+'&period='+entry.date.slice(0,7),'expense-reimbursement','',
    entry.excludedFromReimbursement?'Вернуть в расчёт':'Исключить из возврата',
    hidden('expense',entry.id)+hidden('excluded',entry.excludedFromReimbursement?'0':'1')+hidden('back',tab))+'</div>';
}
function reimburseMonthAction(entries,tab,period) {
  const pending=refundableExpenses(entries);
  if(!pending.length) return '';
  return form('?tab='+tab+'&period='+period,'expense-reimburse-month',
    '<p class="muted">Расходов к возврату '+pending.length+' на сумму '+money(reimbursementTotals(pending).remaining)+'.</p>',
    'Отметить весь возврат выполненным',hidden('back',tab)+hidden('period',period)+hidden('batch',workFingerprint(pending)));
}
const reimbursementStatus=entry=>entry.reimbursedAt?'Возвращено':entry.excludedFromReimbursement?'Исключено из возврата':'К возврату';
function taxPlanPanel(state,viewer,period,query) {
  const entries=(state.taxPlan||[]).filter(entry=>entry.date.startsWith(period+'-'))
    .sort((a,b)=>a.date.localeCompare(b.date));
  const manager=canManageTaxPlan(state,viewer);
  const selected=manager&&entries.find(entry=>entry.id===query.get('tax'));
  const path='?tab=plan&period='+period;
  const editor=manager?'<details'+(selected?' open':'')+'><summary>'+
    (selected?'Изменить налоговый расход':'Добавить налоговый расход')+'</summary>'+
    form(path,'tax-plan-save',input('Название','description','text',selected?.description,'required maxlength="2000"')+
      input('Плановая дата','date','date',selected?.date||period+'-01','required')+
      fieldAmount('Планируемая сумма, ₽',selected?selected.amount/100:''),'Сохранить',hidden('tax',selected?.id||''))+'</details>':'';
  const taxTotal=actual=>entries.filter(entry=>Boolean(entry.actual)===actual).reduce((sum,entry)=>sum+entry.amount,0);
  return '<div id="tax-plan">'+block('Налоговая нагрузка',
    '<p>Запланировано <strong>'+money(taxTotal(false))+'</strong> · Учтено по расходам <strong>'+money(taxTotal(true))+'</strong></p>'+
    table(['Дата','Налог','Сумма','Статус',...(manager?['Действия']:[])],entries.map(entry=>[
      date(entry.date),esc(entry.description),money(entry.amount),entry.actual?'Учтено по расходам':'Запланировано',...(manager?[getlink('Изменить',path+'&tax='+entry.id+'#tax-plan')]:[])
    ]),'Налоговые расходы на этот месяц пока не добавлены.',true)+editor)+'</div>';
}
function expertPayoutPanel(state,requests,period,viewer,query,inline=false) {
  const path='?tab=plan&period='+period;
  const experts=state.users.filter(user=>user.role==='staff'&&(user.expertProfile||user.guest));
  const selected=experts.find(user=>user.id===query.get('expertProfile'));
  const otherMonths=new Map();
  for(const {submission:r} of state.expertPayouts||[]) {
    if(r?.selfService&&!r.demo&&!r.paid&&!r.expertSignature&&r.period&&r.period!==period)
      otherMonths.set(r.period,(otherMonths.get(r.period)||0)+1);
  }
  const otherInbox=otherMonths.size?'<p>Полученные заявки за другие месяцы · '+[...otherMonths].sort().reverse()
    .map(([month,count])=>getlink(month+' ('+count+')','?tab=plan&period='+encodeURIComponent(month)+'#expert-registry')).join(' · ')+'</p>':'';
  const profileLink=user=>path+'&expertProfile='+user.id+'#expert-registry';
  const expertFilter=query.get('expertFilter')||'';
  const statusFilter=query.get('expertStatus')||'';
  const readyFilter=query.get('expertReady')||'';
  const requiredBank=['fullName','account','bank','bik','correspondent'];
  const isReady=entry=>{
    if(entry.submission.paid||entry.submission.prepared) return true;
    const owner=experts.find(user=>user.id===entry.owner);
    const contract=owner?.expertProfile;
    const valid=entry.submission.selfService?entry.submission.document||expertDocumentContracts(owner,entry.submission.lines).length:
      contract?.number&&contract.contractDate&&contract.type;
    return Boolean(valid&&requiredBank.every(key=>owner?.requisites?.[key]));
  };
  const status=request=>request.demo?'Демонстрационный черновик':request.paid?'Оплачено':request.prepared?'Платёжка подготовлена':
    request.expertSignature?'К оплате':request.selfService?(request.returned?'Возвращено эксперту':request.document?'Ждём подпись эксперта':'Заявка получена'):request.approved?'Согласовано':'На проверке';
  const stages=['Заявка получена','На проверке','Согласовано','Ждём подпись эксперта','Возвращено эксперту','К оплате','Платёжка подготовлена','Оплачено','Демонстрационный черновик'];
  const filter='<form method="get" action="/finance/" class="row">'+hidden('period',period)+
    select('Эксперт','expertFilter',[['','Все'],...experts.map(user=>[user.id,user.name])],expertFilter)+
    select('Готовность данных','expertReady',[['','Все'],['ready','Заполнены'],['missing','Требуют сверки']],readyFilter)+
    select('Статус выплаты','expertStatus',[['','Все'],...stages.map(value=>[value,value])],statusFilter)+button('Показать',true)+'</form>';
  const requestKey=id=>hidden('expert',id)+hidden('period',period);
  function paymentActions(entry,owner) {
    const request=entry.submission;
    if(request.paid) return '';
    if(inline&&request.selfService&&!request.expertSignature)return '';
    const key=requestKey(entry.id);
    if(request.selfService&&!request.expertSignature) {
      if(request.document||request.returned||!owner||viewer?.role!=='admin') return '';
      const choices=expertDocumentContracts(owner,request.lines).map(c=>[expertContractKey(c),'№ '+c.number+' от '+contractDate(c.contractDate)]);
      return choices.length?form(path,'expert-create-act',select('Договор для акта','contract',choices,choices[0][0]),'Сформировать акт',key):
        '<p>Заявка принята. Для подготовки акта '+getlink('сверьте договор и даты в карточке',profileLink(owner))+'.</p>';
    }
    if(!request.approved) return form(path,'expert-approve','','Согласовать',key);
    const back=form(path,'expert-return',request.selfService?input('Что нужно исправить','reason','text','','required maxlength="500"'):'',
      request.selfService?'Вернуть эксперту':'Вернуть на проверку',key+hidden('version',request.document?.version||''));
    if(inline)return request.prepared?'':back;
    if(!request.prepared) {
      const contract=request.selfService?{...request.document.contract,contractDate:request.document.contract.date}:owner?.expertProfile;
      const defaultPurpose=contract?.number&&contract.contractDate&&expertTypes[contract.type]
        ?'Оплата по договору '+(contract.type==='author'?'авторского заказа':'возмездного оказания услуг')+
          ' № '+contract.number+' от '+contractDate(contract.contractDate)+' г.':'';
      const purpose=contract?.purposeTemplate||defaultPurpose;
      return form(path,'expert-prepare',(request.expertSignature?.review?check('Сверил акт','reviewed',false,true):'')+input('Назначение платежа','purpose','text',purpose,'required maxlength="300"'),'Подготовить платёжку',key)+back;
    }
    return form(path,'expert-paid',input('Номер платёжного поручения','paymentNumber','text','','required maxlength="80"')+
      input('Дата оплаты','paymentDate','date',moscowToday(),'required')+(request.selfService?
        input('Акт с обеими подписями, PDF','file','file','','required accept=".pdf"')+check('В акте есть обе подписи','bothSigned',false,true):
        input('Подтверждение оплаты, PDF','file','file','','accept=".pdf"')),
      'Отметить оплату',key,true)+back;
  }
  const requestTable=entries=>table(['Эксперт','Выступления','К выплате','Статус','Действие'],entries.map(invite=>{
    const request=invite.submission;
    const owner=experts.find(user=>user.id===invite.owner);
    const contract=request.prepared?.contract||request.document?.contract||owner?.expertProfile;
    const bank=request.historical?{}:request.prepared?.requisites||owner?.requisites;
    const gaps=request.historical?[]:requiredBank.filter(key=>!bank?.[key]);
    const trace=[['Создана',request.at],['Подпись эксперта',request.expertSignature?.at],['Согласована',request.selfService?null:request.approved?.at],
      ['Платёжка подготовлена',request.prepared?.at],['Подпись заказчика',request.finalSignature?.at],['Оплата подтверждена',request.paid?.at]]
      .filter(([,at])=>at).map(([label,at])=>esc(label)+' '+date(at)).join('<br>');
    const payment=(contract?.number?'<p>Договор № '+esc(contract.number)+' от '+esc((contract.date||contract.contractDate)?contractDate(contract.date||contract.contractDate):'дата не указана')+'</p>':'<p>Укажите договор в карточке эксперта. '+(owner?.expertReservedNumber?'Резерв № '+esc(owner.expertReservedNumber):'')+'</p>')+
      (gaps.length?'<p>Заполните '+esc(gaps.map(key=>requisitesFields[key]).join(', '))+'.</p>':'')+
      table(['Реквизиты','Значение'],Object.entries({...requisitesFields,bankInn:'ИНН банка'})
        .map(([key,label])=>[label,key==='bankInn'?(bank?.bankInn||(!request.prepared?owner?.expertProfile?.bankInn:'')):bank?.[key]])
        .filter(([,value])=>value).map(([label,value])=>[esc(label),esc(value)]),'Реквизиты ещё не заполнены.')+
      (request.prepared?'<p>Назначение платежа</p>'+input('Текст для банка','paymentCopy','text',request.prepared.purpose,'readonly'):'')+
      (request.paid?.number?'<p>Платёжное поручение № '+esc(request.paid.number)+' от '+date(request.paid.date)+'</p>':'')+
      (request.paid?.fileId?getlink('Скачать подтверждение','file/'+request.paid.fileId):'');
    const documentFiles=[[request.document?.kind==='expertAct'?'Акт №'+request.document.number:'Заказ и акт',request.document?.file],['С подписью эксперта',request.expertSignature?.file],
      ['Акт с обеими подписями',request.finalSignature?.file]].filter(([,id])=>id).map(([label,id])=>'<p>'+getlink(label,'file/'+id)+'</p>').join('');
    const history=(request.documentHistory||[]).map(doc=>'<p>'+getlink('Прежняя версия №'+doc.number,'file/'+doc.file)+'</p>').join('')+
      (request.signatureHistory||[]).map(record=>'<p>'+getlink('Прежняя версия с подписью эксперта','file/'+record.file)+'</p>').join('');
    return [owner?getlink(invite.name,profileLink(owner)):esc(invite.name),
      request.historical?'Историческая выплата':details('Выступления · '+request.lines.length,table(['Дата','Мероприятие','Количество','За одно','Сумма'],
      request.lines.map(row=>[date(row.appearance),esc([row.title,row.format,row.duration?row.duration+' мин':'',row.recording,row.materials].filter(Boolean).join(' · ')),String(row.quantity),money(row.rate),money(row.amount)]),'')),
      money(request.amount),status(request),request.demo?documentFiles+form(path,'expert-demo-document','','Сформировать демонстрационный PDF',requestKey(invite.id))+
        form(path,'expert-remove-demo','','Убрать черновик',requestKey(invite.id)):
        details('Договор, реквизиты и платёжка',documentFiles+payment+paymentActions(invite,owner)+details('История',trace+history))];
  }),'Заявок за выбранный месяц пока нет.',true);
  const visible=requests.filter(entry=>(!expertFilter||entry.owner===expertFilter)&&(!statusFilter||status(entry.submission)===statusFilter)&&
    (!readyFilter||(readyFilter==='ready')===isReady(entry)));
  if(inline)return requestTable(requests);
  const paid=visible.filter(entry=>entry.submission.paid);
  const profile=selected?.expertProfile||contractorName(selected);
  const field=(label,key,type='text')=>input(label,key,type,profile[key]);
  const profileEditor=selected?block('Карточка · '+selected.name,form(profileLink(selected).split('#')[0],'expert-profile',
    '<div class="grid">'+field('Фамилия','lastName')+field('Имя','firstName')+field('Отчество','patronymic')+field('Направление','direction')+
    input('Номер договора (для нового — следующий ПЭ при сохранении даты)','number','text',profile.number||selected.expertReservedNumber||'')+field('Дата договора','contractDate','date')+field('Окончание договора','ends','date')+
    input('Следующий номер акта','nextDocumentNumber','number',Math.max(/^ПЭ-[1-6]$/iu.test(profile.number)?2:1,Number(profile.nextDocumentNumber)||0))+
    select('Тип договора','type',[['','Требует уточнения'],...Object.entries(expertTypes)],profile.type||'')+
    field('Назначение по договору','purposeTemplate')+
    input('Файл договора, PDF','file','file','','accept=".pdf"')+
    Object.entries(requisitesFields).map(([key,label])=>input(label,key,'text',selected.requisites?.[key])).join('')+
    field('ИНН банка','bankInn')+field('Назначение из банковских реквизитов','bankReference')+field('Готовность по реестру','readiness')+
    field('Сумма из рабочей таблицы','amountHint')+'</div>','Сохранить карточку',requestKey(selected.id),true)+
    (profile.fileId?getlink('Скачать действующий договор','file/'+profile.fileId):'')+
    ((profile.history||[]).length?details('История договоров',table(['Номер','Дата','Окончание','Документ'],profile.history.map(contract=>[
      esc(contract.number),date(contract.contractDate),date(contract.ends),contract.fileId?getlink('Скачать','file/'+contract.fileId):'—']))):'')+
    details('Учесть ранее проведённую выплату',form(path,'expert-history-paid',fieldAmount('Сумма перевода, ₽')+
      input('Номер платёжного поручения','paymentNumber','text','','required maxlength="80"')+
      input('Фактическая дата оплаты','paymentDate','date','','required')+
      input('Назначение из платёжного поручения','purpose','text','','required maxlength="300"')+
      check('Подтверждаю сверку по банку','verified',false,true),'Учесть как оплаченную',requestKey(selected.id)))) : '';
  const preview=state.expertImportPreviews?.[viewer?.id];
  const importPanel=details('Импорт реестра',form(path,'expert-import-preview',area('Строки импорта в формате JSON','expertRows','',
    'required maxlength="45000" placeholder="lastName, firstName, patronymic, direction, number, contractDate, fullName, bank, account, bik, correspondent"'),
    'Проверить импорт',hidden('period',period))+(preview?.expires>Date.now()?table(['Эксперт','Операция','Реквизиты','Расхождения'],preview.plan.map(row=>[
      esc([row.data.lastName,row.data.firstName].join(' ')),row.ambiguous?'Нужна сверка':row.owner?'Обновить':'Добавить',
      row.data.account?'•••• '+esc(row.data.account.slice(-4)):'—',esc(row.conflicts.join(', '))]))+
    form(path,'expert-import','','Применить импорт',hidden('period',period)+hidden('version',preview.version)):''));
  const registry=table(['Эксперт','Направление','Договор','Реквизиты','Сумма из таблицы'],experts.map(user=>{
    const info=user.expertProfile||{};
    return [getlink(user.name,profileLink(user)),esc(info.direction||'—'),esc([info.number,info.contractDate?contractDate(info.contractDate):''].filter(Boolean).join(' · ')||'—'),
      requiredBank.every(key=>user.requisites?.[key])?'Заполнены':'Требуют сверки',esc(info.amountHint||'—')];
  }),'Профилей пока нет.',true);
  return '<div id="expert-registry">'+block('Гости-эксперты','<p>'+getlink('Общая форма заявки для гостей','expert-payout/')+'</p>'+
    (state.expertActBatch?'<p>Анкеты до обновления · сформировано '+state.expertActBatch.created+' · требовали сверки '+state.expertActBatch.review+' · ошибок '+state.expertActBatch.errors+'</p>':'')+
    otherInbox+(viewer?.role==='admin'&&!viewer.testRun?
      (requests.some(e=>e.submission.demo)?details('Демо',requestTable(requests.filter(e=>e.submission.demo))):''):
      filter+requestTable(visible.filter(entry=>!entry.submission.paid))+(paid.length?details('Оплачено · '+paid.length,requestTable(paid)):''))+
    profileEditor+details('Реестр экспертов · '+experts.length,registry)+importPanel)+'</div>';
}
function contractArchive(){
  try{return archiveEntries().filter(f=>!f.excluded&&f.kind==='contract'&&f.owner&&f.actual&&f.actual===f.size)}
  catch{return null}
}
function latestAgreement(state,member,archive){
  const active=activePaymentContract(member);
  const c=active||paymentContracts(member).find(row=>!row.testFixture);
  const profile='?tab=people&person='+encodeURIComponent(member.id);
  if(!c?.date)return '<br><small>'+getlink('Договор не указан',profile)+'</small>';
  const entries=new Set(state.files.filter(f=>f.type==='contract'&&f.owner===member.id&&f.contractDate===c.date).map(f=>'live-'+f.id));
  for(const f of archive||[])if(f.owner===member.id&&f.contract===c.date&&f.batch!=='portal')entries.add(f.id);
  const links=[...entries].reverse().map((id,i)=>{
    const key=encodeURIComponent(id);
    return '<a target="_blank" rel="noopener" href="'+route+'original?open=1&amp;id='+key+'">Открыть'+(entries.size>1?' '+(i+1):'')+'</a> · '+getlink('Скачать','original?id='+key);
  });
  const pending=c.continuation?.proposal;
  if(pending?.applied&&pending.date===c.date&&state.files.some(f=>f.id===pending.file&&f.owner===member.id&&f.type==='contract-proposal'))
    links.unshift(getlink('Скачать договор · ожидается подпись','file/'+pending.file));
  const title=(active?'Последний договор':'Архивный договор')+' от '+contractDate(c.date)+(c.ends?' до '+contractDate(c.ends):'');
  return '<br><small>'+getlink(title,profile+'&contract='+c.date)+'<br>'+
    (links.join('<br>')||(archive?'Файл за эту дату не найден':'Архив недоступен')+' · '+getlink('Проверить',profile+'&contract='+c.date+'#contract-dates'))+'</small>';
}

function payoutBoard(state,period,commissions,archive,viewer,query){
  const rows=payoutRows(state,period,commissions);
  const sum=list=>list.reduce((n,r)=>n+r.amount,0);
  const group=k=>rows.filter(r=>r.stage===k);
  const ready=group('ready'),prepared=group('prepared'),paid=group('paid'),waiting=group('waiting');
  const issues=new Map(rows.filter(r=>r.kind==='expert').map(r=>[r,expertAttention(r.user,r.entry.submission,{admin:true})]));
  const attention=r=>r.kind==='expert'&&issues.get(r).length>0;
  const payable=rows.filter(r=>r.kind!=='expert'||r.stage!=='waiting');
  const metrics=[['all','Всего к выплате',payable],['ready','Подготовить платёжки',ready],['prepared','Сформированы',prepared],
    ['paid','Оплачено',paid],['remaining','Осталось оплатить',payable.filter(r=>r.stage!=='paid')]];
  const today=moscowToday();
  const post=(op,r,content)=>'<form method="post" action="/finance/?period='+period+'" enctype="multipart/form-data" data-stage-form="'+op+'">'+
    hidden('action','plan-stage')+hidden('op',op)+hidden('period',period)+hidden('target',r?.key||'')+
    hidden('version',r?.version||batchKey(prepared))+content+'</form>';
  const proof=(r,k)=>r.kind!=='expert'?'':'<fieldset><legend>'+esc(r.name)+' · '+money(r.amount)+'</legend>'+
    input('Номер платёжки','number'+k,'text','','required maxlength="80"')+(r.entry.submission.selfService?
    input('Акт с обеими подписями',(k?'proof'+k:'file'),'file','','required accept=".pdf"')+
    check('Проверены обе подписи','signed'+k,false,true):'')+'</fieldset>';
  const confirmation=r=>{
    const list=r?[r]:prepared;
    return post(r?'pay':'bulk',r,
      (r?'':'<ul>'+list.map(x=>'<li>'+esc(x.name)+' · '+money(x.amount)+'</li>').join('')+'</ul>')+
      input('Дата перевода','date','date',today,'required max="'+today+'"')+
      list.map(x=>proof(x,r?'':x.key)).join('')+
      check('Перевод по банку подтверждён · '+list.length+' на '+money(sum(list)),'confirmed',false,true)+
      button('Подтвердить оплату'));
  };
  function action(r){
    if(r.stage==='prepared')return details('Оплачено',confirmation(r))+post('undo',r,button('Отменить подготовку',true));
    if(r.stage!=='ready')return '';
    const box='<label class="pay-tick"><input type="checkbox" name="ready" required>Платёжка готова</label><noscript>'+button('Сохранить')+'</noscript>';
    if(r.kind!=='expert')return post('prepare',r,box);
    const s=r.entry.submission,c=s.document?.contract||r.user?.expertProfile;
    const purpose=c?.purposeTemplate||(c?.number?'Оплата по договору '+(c.type==='author'?'авторского заказа':'возмездного оказания услуг')+
      ' № '+c.number+' от '+contractDate(c.date||c.contractDate)+' г.':'');
    const missing=['fullName','account','bank','bik','correspondent'].filter(k=>!r.user?.requisites?.[k]);
    if(missing.length)return getlink('Дополнить реквизиты · '+missing.map(k=>requisitesFields[k]).join(', '),'?tab=plan&period='+period+'&expertProfile='+r.owner+'#expert-registry');
    return post('prepare',r,(s.expertSignature?.review?check('Сверил подписанный PDF с актом','reviewed',false,true):'')+input('Назначение платежа','purpose','text',purpose,'required maxlength="300"')+box);
  }
  function line(r){
    const who=r.kind==='case'?getlink(r.name,r.item?'?case='+r.item.id:'?tab=people&person='+r.owner):
      r.kind==='expert'?esc(r.name):getlink(r.name,'?tab=ads-month&period='+period);
    const category=r.kind==='case'?'Подрядчик':r.kind==='expert'?'Гость-эксперт':'Комиссия за трафик';
    const waitingOnGuest=r.kind==='expert'&&r.stage==='waiting'&&r.entry.submission.selfService;
    const reason=attention(r)?'':waitingOnGuest?
      (r.entry.submission.returned?'Возвращено эксперту':r.entry.submission.document?'Ожидается подпись эксперта':'Эксперту нужно сформировать акт'):
      r.stage==='ready'?'Готово к оплате':r.stage==='prepared'?'Платёжка сформирована':r.reason;
    const mark=state.planMarks?.[period]?.[r.key];
    const by=mark?.by&&state.users.find(u=>u.id===mark.by);
    const extra=r.kind==='expert'?details('Заявка · '+(r.entry.submission.document?'Акт № '+r.entry.submission.document.number+' · ':'')+
      (r.entry.submission.lines?.length||0)+' мероприятий',expertPayoutPanel(state,[r.entry],period,viewer,query,true)):'';
    return '<article class="pay-line" data-kind="'+r.kind+'" data-row="'+esc(r.key)+'"><div><strong>'+who+'</strong><small>'+category+
      (r.item?.label?' · '+esc(r.item.label):'')+'</small>'+(r.kind==='case'?latestAgreement(state,r.user,archive):'')+extra+
      '</div><strong>'+money(r.amount)+'</strong><div>'+esc(reason)+
      (attention(r)?expertNotice(issues.get(r),period)+(r.stage==='waiting'?getlink('Открыть карточку эксперта','?tab=plan&period='+period+'&expertProfile='+r.owner+'#expert-registry'):''):'')+
      (r.warning?'<p role="alert">Данные изменились. Сверьте платёжку заново.</p>':'')+
      (by?'<small>'+esc(by.name)+' · '+date(mark.at)+'</small>':'')+'</div><div>'+action(r)+'</div></article>';
  }
  const section=(k,title,list,collapsed=false)=>'<details data-group="'+k+'" '+(collapsed?'':'open')+'><summary>'+title+
    ' · '+list.length+'<strong>'+money(sum(list))+'</strong></summary>'+
    (k==='prepared'&&list.length?details('Отметить все сформированные платёжки оплаченными',confirmation(null)):'')+
    (list.length?list.map(line).join(''):'<p class="muted">Нет выплат на этом этапе</p>')+'</details>';
  return '<section class="pay-board" data-period="'+period+'"><div class="pay-metrics">'+metrics.map(([k,label,list])=>
    '<button type="button" data-filter="'+k+'" aria-pressed="'+(k==='all')+'"><h2>'+label+'</h2><strong>'+money(sum(list))+'</strong><small>'+'Позиций · '+list.length+'</small></button>').join('')+
    '</div><p class="muted">Выплаты подрядчикам, комиссии и гости. Отмечайте оплату только после перевода в банке. Возвраты и налоги — отдельно ниже.</p>'+
    '<div class="grid"><label>Поиск по получателю<input type="search" data-pay-search></label>'+
    '<label>Получатели<select data-pay-kind><option value="">Все</option><option value="expert">Гости-эксперты</option><option value="case">Подрядчики</option><option value="ad">Трафик</option></select></label>'+
    '<label>По фамилии<select data-pay-sort><option value="asc">А → Я</option><option value="desc">Я → А</option></select></label></div>'+
    section('ready','Подготовить платёжки',ready)+section('prepared','Платёжки сформированы',prepared)+
    section('waiting','Ожидаем документы',waiting.filter(r=>r.kind!=='expert'))+
    section('attention','Требует внимания',waiting.filter(attention))+
    section('guests','Ожидаем эксперта',waiting.filter(r=>r.kind==='expert'&&!attention(r)),true)+section('paid','Оплачено',paid,true)+'</section>';
}
function adminHome(state,query,showPlan=false,viewer) {
  const showLatest=viewer?.role==='admin'&&!viewer.testRun;
  const archive=showLatest?contractArchive():null;
  const {period,html}=monthPicker(query,showPlan?'plan':'contractors',defaultPayoutMonth(state));
  const filter=query.get('continuation');
  const statusFilter=!showPlan&&Object.hasOwn(continuationLabels,filter)?filter:'';
  const selectedGroup=query.get('group');
  const group=!showPlan&&Object.hasOwn(contractorCatalogs,selectedGroup)?selectedGroup:'';
  let planned=0, paid=0, remaining=0;
  const rows=adminRows(state,period).filter(({user})=>(!group||contractorGroups(user).includes(group))&&(!statusFilter||continuation(user).status===statusFilter)).map(({user,item})=>{
    const {extra,amount}=paymentPlanAmount(user,item,period);
    const contract=paymentContractForCase(user,item);
    planned+=amount;
    paid+=item?.paid?.amount||0;
    remaining+=Math.max(0,amount-(item?.paid?.amount||0));
    const cells=[
      getlink(user.name,'?tab=people&person='+user.id)+(showLatest?latestAgreement(state,user,archive):'')+(!user.active?'<br><small>Аккаунт отключён</small>':!canFinance(user)?'<br><small>Доступ к финансам отключён</small>':'')+(item?.label?'<br><small>'+esc(item.label)+'</small>':''),
      contractorGroups(user).map(id=>esc(contractorCatalogs[id].label)).join(', ')||(user.guest?'Гость клуба':'Команда'),
      contract?.date?esc(contractDate(contract.date)):'—',contract?.ends?esc(contractDate(contract.ends)):'—',
      money(extra),money(amount),
      esc(statusLabel(state,item)),item?getlink('Открыть расчёт','?case='+item.id):'—'
    ];
    if(!showPlan) {
      const flow=continuation(user);
      cells[2]=flow.contract?.date?contractDate(flow.contract.date):'—';
      cells[3]=flow.contract?.ends?contractDate(flow.contract.ends):'—';
      cells.splice(4,0,getlink(continuationLabels[flow.status],'?tab=people&person='+user.id+'#contract-renewal'));
    }
    return {cells,amount,paid:Boolean(item?.paid)};
  });
  const contractorTable=(entries,empty)=>'<div class="smz-summary">'+table([
    'Имя и фамилия','Группа','Начало договора','Окончание договора',...(showPlan?[]:['Статус договора']),'Допработы','К выплате','Статус заявки','Расчёт'
  ],entries.map(entry=>entry.cells),empty,true)+'</div>';
  const contractors=block(showPlan?'Осталось оплатить подрядчикам':group?contractorCatalogs[group].label:'Подрядчики',
    contractorTable(showPlan?rows.filter(entry=>!entry.paid&&entry.amount>0):rows,
      showPlan?'Нет выплат к оплате.':'Подрядчиков пока нет.'));
  if(!showPlan) return '<h1>Самозанятые</h1>'+(viewer?.role==='admin'&&!viewer.testRun&&!group&&!statusFilter?archiveSummary(state):'')+'<div class="row">'+html.replace('<button',select('Статус договора','continuation',[['','Все статусы'],...Object.entries(continuationLabels)],statusFilter)+(group?hidden('group',group):'')+'<button')+
    '<a class="button" href="'+route+'?tab=people">Добавить самозанятого</a></div><p>'+
    [['','Все подрядчики'],...Object.entries(contractorCatalogs).map(([key,profile])=>[key,profile.label])]
      .map(([id,label])=>group===id?'<strong>'+esc(label)+'</strong>':getlink(label,'?tab=contractors&period='+period+(statusFilter?'&continuation='+statusFilter:'')+(id?'&group='+id:'')))
      .join(' · ')+'</p>'+contractors;
  const expenses=(state.expenses||[]).filter(entry=>entry.date.startsWith(period+'-'));
  const reimbursements=reimbursementTotals(expenses);
  const commissions=trafficCommissionPlan(state,period);
  const adRemaining=commissions.reduce((sum,row)=>sum+row.remaining,0);
  const adPaid=commissions.reduce((sum,row)=>sum+row.paid,0);
  const adTotal=adRemaining+adPaid;
  const expertRequests=(state.expertPayouts||[]).filter(entry=>entry.submission?.period===period);
  const actualExpertRequests=expertRequests.filter(entry=>!entry.submission.demo);
  const expertPending=actualExpertRequests.reduce((sum,{submission:s})=>sum+(!s.paid&&(!s.approved||s.selfService&&(!s.document||!s.expertSignature||s.expertSignature.version!==s.document.version))?s.amount:0),0);
  const expertTotal=actualExpertRequests.reduce((sum,invite)=>sum+invite.submission.amount,0);
  const expertPaid=actualExpertRequests.reduce((sum,invite)=>sum+(invite.submission.paid?invite.submission.amount:0),0);
  const monthSetting=details('Какой месяц открывать в начале месяца',
    form('?tab=plan','payout-month-settings',
      input('Дней в начале месяца, когда по умолчанию открыт предыдущий месяц','previousPayoutMonthDays','number',
        previousPayoutMonthDays(state),'required min="0" max="31" step="1"')+
      '<p class="muted">0 — сразу открывать новый месяц. Любой месяц можно выбрать вручную.</p>','Сохранить настройку'));
  const paidRows=rows.filter(entry=>entry.paid);
  const commissionTable=(entries,empty)=>table(['Таргетолог','Осталось / оплачено','Статус','Отчёт и действия'],entries,empty,true);
  const commissionRow=row=>[
    esc(state.users.find(person=>person.id===row.owner)?.name),money(row.remaining||row.paid),adPaymentStatus(row),
    adPaidButton(row,period,'plan')+(row.report?details('Открыть отчёт',reportDetail(row.report)):
      [...row.weeks].sort((a,b)=>a.period.localeCompare(b.period)).map(report=>
        getlink(date(report.period)+' — '+date(weekEnd(report.period)),'?tab=ads-week&period='+report.period)).join('<br>'))
  ];
  const paidCommissions=commissions.filter(row=>row.paid>0&&!row.remaining);
  const board=showLatest&&!state.testRun;
  return '<h1>План выплат</h1>'+html+
    (board?'<script defer src="/smz/payment-copy.js?v=expert4"></script><div id="pay-feedback" role="status" aria-live="polite"></div><div id="pay-content">'+payoutBoard(state,period,commissions,archive,viewer,query)+
      '<details class="pay-extra"><summary>Общий бюджет с возвратами и подробные расчёты</summary>':'')+
    '<div class="stats"><section class="card stat"><h2>Осталось оплатить</h2><strong>'+money(remaining+reimbursements.remaining+adRemaining+expertTotal-expertPaid-expertPending)+'</strong></section>'+
    '<section class="card stat"><h2>Оплачено</h2><strong>'+money(paid+reimbursements.paid+adPaid+expertPaid)+'</strong></section></div>'+
    (state.testRun?'':'<p><a class="button" href="/smz/test/">Тестовый прогон выплаты</a></p>'+monthSetting)+state.users.filter(person=>person.active).map(person=>contractWarnings(person,true)).join('')+
    '<section class="card stat action"><h2>План выплат за '+esc(period)+'</h2><strong class="plan-amount">'+money(planned+reimbursements.remaining+reimbursements.paid+adTotal+expertTotal-expertPending)+'</strong>'+
    '<p>Самозанятые '+money(planned)+' · Комиссии таргетологов '+money(adTotal)+' · Гости-эксперты '+money(expertTotal-expertPending)+(expertPending?' (отдельно до подписания '+money(expertPending)+')':'')+' · Возврат личных расходов '+money(reimbursements.remaining+reimbursements.paid)+'</p></section>'+
    contractors+

    block('Таргет', '<p class="muted">В план входит только комиссия. Пока месячного отчёта нет, комиссия считается по недельным отчётам с началом в этом месяце.</p>'+commissionTable(commissions.filter(row=>row.remaining||!row.paid).map(commissionRow),'Нет комиссий к оплате.'))+
    (paidRows.length?details('Оплачено · '+paidRows.length,contractorTable(paidRows,'')):'')+
    (paidCommissions.length?details('Оплаченные комиссии · '+paidCommissions.length,commissionTable(paidCommissions.map(commissionRow),'')):'')+
    (board?'</details>':'')+
    (state.testRun?'':expertPayoutPanel(state,expertRequests,period,viewer,query))+
    (board?'</div>':'')+
    block('Возврат личных расходов',expenses.length?reimburseMonthAction(expenses,'plan',period)+[...new Set(expenses.map(entry=>entry.owner))].map(owner=>{
      const entries=expenses.filter(entry=>entry.owner===owner).sort((a,b)=>b.date.localeCompare(a.date));
      const name=state.users.find(person=>person.id===owner)?.name||'Получатель не указан';
      return '<h3>'+esc(name)+' · '+money(reimbursementTotals(entries).remaining)+'</h3>'+
        table(['Дата','Описание','Сумма','Возврат'],entries.map(entry=>[
          date(entry.date),'<span class="break">'+esc(entry.description)+'</span>',money(entry.amount),
          reimbursementStatus(entry)+(entry.owner===viewer?.id?reimbursementAction(entry,'plan'):'')
        ]),'',true);
    }).join(''):'<p class="muted">За этот месяц личных расходов пока нет.</p>')+taxPlanPanel(state,viewer,period,query);
}
function adPaymentStatus(row) {
  if(row.paid>row.commission)return 'Требует сверки · превышение '+money(row.paid-row.commission);
  if(row.paid&&!row.remaining&&row.report&&!row.report.paid)return 'Выплачено по неделям';
  const status=row.remaining?(row.paid?'К доплате '+money(row.remaining):'Ожидает выплаты'):row.paid?'Выплачено':'К выплате 0 ₽';
  return status+(!row.report&&row.weeks.length?'<br><small>По недельным отчётам</small>':'');
}
function adPaidButton(row,period,back) {
  if(!row?.remaining) return '';
  return form('?tab='+back+'&period='+period,'ad-paid','','Отметить оплату',
    hidden('owner',row.owner)+hidden('period',period)+hidden('version',row.version)+hidden('back',back));
}
const adReportTitle=weekly=>weekly?'Еженедельный отчёт':'Ежемесячный отчёт';
const rublesField=(label,name,value)=>input(label,name,'text',value??'','required inputmode="decimal"');
function adResults(report) {
  const cost=report.net+adCommission(report);
  const returnRate=cost>0&&report.revenue!=null ? (report.revenue-cost)/cost : null;
  return [
    money(cost), report.payments??'—', report.revenue==null?'—':money(report.revenue),
    report.payments>0?money(cost/report.payments):'—',
    returnRate==null?'—':new Intl.NumberFormat('ru-RU',{style:'percent',maximumFractionDigits:1}).format(returnRate)
  ];
}
const adResultLabels=['Расходы с комиссией','Кол-во оплат','Выручка','Стоимость оплаты','Окупаемость (ROI)'];
function adReportPeriod(query,tab,weekly,admin=false) {
  if(!weekly&&!admin) return {...monthPicker(query,tab),label:null};
  if(!weekly) {
    const {period}=monthPicker(query,tab);
    return {period,label:period,html:'<form class="row" method="get" action="'+route+'">'+
      hidden('tab',tab)+hidden('reportType','month')+input('Месяц','period','month',period,'required')+button('Показать',true)+'</form>'};
  }
  const last=previousWeek();
  const value=query.get('period')||'';
  const period=validReportWeek(value)?value:last;
  return {period,label:date(period)+' — '+date(weekEnd(period)),html:'<form class="row" method="get" action="'+route+'">'+
    hidden('tab',tab)+input('Понедельник отчётной недели','period','date',period,'required max="'+last+'"')+
    button('Показать',true)+'</form>'};
}
const funnelTitle=id=>id==='healthy-feet'?'Здоровые стопы':id==='healthy-legs'?'Лёгкие ноги':id;
const weeklyHint='Пока месячного отчёта нет, комиссия считается по неделям. После сдачи месяца учтём его итог и вычтем уже выплаченное.';
const resultHeaders=['Бюджет','Комиссия',...adResultLabels];
function metrics(r) {
  if(!r)return resultHeaders.map(()=>'—');
  const fee=r.commission===null?null:adCommission(r);
  return [money(r.net),fee==null?'Общая':money(fee),...(fee==null?
    ['—',r.payments,money(r.revenue),'—','—']:adResults(r))];
}
function reportDetail(report) {
  const rows=(report.funnels||[]).map(r=>[esc(funnelTitle(r.id))+(r.active?'':' · Не работали'),...metrics(r)]);
  rows.push([rows.length?'Итого':'Без разбивки',...metrics(report)]);
  return table(['Воронка',...resultHeaders],rows,'',true)+
    (report.funnels?.some(f=>f.commission===null)?'<p>Комиссия общая. Полные расходы и окупаемость рассчитаны только в итоге.</p>':'')+
    (report.funnels||[]).filter(f=>f.comment).map(f=>'<p class="break"><b>'+esc(funnelTitle(f.id))+'</b> · '+esc(f.comment)+'</p>').join('')+
    '<p class="break">'+esc(report.description)+'</p>'+adStamp(report);
}
function adStamp(report) {
  return '<small>Сохранено '+(report.submitted?new Date(report.submitted).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК':'ранее')+
    (report.submittedBy&&report.submittedBy!==report.owner?' · Внесено администратором':'')+'</small>';
}
function trafficSummary(rows) {
  if(!rows.length)return '<p>Нет сданных отчётов по выбранному фильтру.</p>';
  const total=k=>rows.every(r=>r[k]!=null)?rows.reduce((s,r)=>s+r[k],0):null;
  const commission=rows.some(r=>r.commission===null)?null:rows.reduce((s,r)=>s+adCommission(r),0);
  const sum={net:total('net'),payments:total('payments'),revenue:total('revenue'),commission};
  return '<h3>Итого по отчётам · '+rows.length+'</h3>'+table(resultHeaders,[metrics(sum)],'',true)+
    (commission===null?'<p>Есть общая комиссия без распределения. Полные расходы и ROI смотрите в разделе «Все воронки».</p>':'');
}
function targetAdmin(state,query,draft) {
  const weekly=query.get('tab')!=='ads-month'&&query.get('reportType')!=='month'&&!/^\d{4}-\d{2}$/.test(query.get('period')||'');
  const tab=weekly?'ads-week':'ads-month';
  const {period,html,label}=adReportPeriod(query,tab,weekly,true);
  const reports=((weekly?state.adWeeklyReports:state.adReports)||[]).filter(r=>r.period===period);
  const commissions=new Map(weekly?[]:trafficCommissionPlan(state,period).map(row=>[row.owner,row]));
  const people=state.users.filter(p=>p.role==='staff'&&(p.advertiser||commissions.has(p.id)||reports.some(r=>r.owner===p.id)));
  const filters=[['','Все воронки'],...gcProducts.map(p=>[p.id,funnelTitle(p.id)]),['legacy','Без разбивки']];
  const filter=filters.find(([k])=>k===query.get('funnel'))?.[0]||'';
  const base='?tab='+tab+'&period='+period;
  const list=base+(filter?'&funnel='+filter:'');
  const links='<nav class="ad-filters">'+filters.map(([k,title])=>k===filter?'<strong>'+title+'</strong>':getlink(title,base+(k?'&funnel='+k:''))).join('')+'</nav>';
  const edit=p=>list+'&reportOwner='+encodeURIComponent(p.id);
  const selected=people.find(p=>p.id===query.get('reportOwner'));
  const current=reports.find(r=>r.owner===selected?.id);
  const editor=selected&&!current?.paid?block('Отчёт · '+selected.name,
    '<p>'+esc(label)+' · обе воронки</p>'+adReportForm(state,weekly,period,edit(selected),current,
      draft?.reportOwner===selected.id&&draft.period===period&&draft.weekly===weekly?draft:undefined,selected.id,selected.id)+
    '<p>'+getlink('Закрыть форму',list)+'</p>'):'';
  const included=[],rows=[];
  for(const person of people) {
    const report=reports.find(r=>r.owner===person.id);
    const allocation=commissions.get(person.id);
    const row=!filter?report:filter==='legacy'?(!report?.funnels?report:null):report?.funnels?.find(f=>f.id===filter);
    if(filter&&!row)continue;
    if(row)included.push(row);
    const status=!report?'Не сдан':!report.funnels?'Без разбивки':row?.active===false||!report.funnels.some(f=>f.active)?'Не работали':'Сдан';
    const payment=!filter&&allocation?'<br>'+adPaymentStatus(allocation)+
      (allocation.remaining?'<br>К выплате за месяц '+money(allocation.remaining)+adPaidButton(allocation,period,'ads-month'):''):'';
    rows.push([getlink(person.name,'?tab=people&person='+person.id+'&from=target'),...metrics(row),
      status+(report?'<br>'+adStamp(report):'')+payment,
      (report?details('Открыть отчёт · по воронкам',reportDetail(report)):'')+
      (report?.paid?'':getlink(report?'Редактировать отчёт':'Внести отчёт',edit(person)))]);
  }
  return '<h1>Таргет</h1><div class="row">'+getlink('Еженедельные отчёты','?tab=ads-week')+
    getlink('Ежемесячные отчёты','?tab=ads-month')+getlink('Выгрузки GetCourse','?tab=gc')+
    '<a class="button" href="/smz/?tab=people&amp;from=target">Добавить подрядчика</a></div>'+html+editor+
    block((weekly?'Неделя ':'Месяц ')+label,links+(weekly?'<p class="muted">'+weeklyHint+'</p>':'')+
      trafficSummary(included)+table(['Подрядчик',...resultHeaders,'Статус','Отчёт'],rows,'Нет данных по фильтру.',true))+
    (weekly?'':'<p>'+getlink('Открыть план выплат','?tab=plan&period='+period)+'</p>');
}
function gcPage(state,user,query) {
  const admin=user.role==='admin';
  const teams=admin?state.users.filter(person=>person.role==='staff'&&person.advertiser&&person.active):[];
  const selected=query.get('owner')||'';
  const statuses={queued:'В очереди',polling:'Формируется',ready:'Готово',failed:'Ошибка выгрузки',revoked:'Доступ отозван',expired:'Срок хранения истёк'};
  const jobs=(state.gcExports||[]).filter(job=>!businessScope(job)&&!['club','club-history'].includes(job.scope)&&(admin?(!selected||selected===job.owner):job.owner===user.id)).slice().reverse();
  const cells=jobs.map(job=>[
    ...(admin?[esc(job.ownerName)]:[]),date(job.created),esc(gcProduct(job)?.name??'Неизвестный продукт'),job.kind==='paid'?'Оплаченные заказы':'Все заказы',
    date(job.from)+' — '+date(job.to),statuses[job.status],esc(job.rows??'—'),job.lastDownload?date(job.lastDownload)+' · '+esc(job.lastDownloader):'—',
    job.status==='ready'&&job.expires>Date.now()&&gcAllowed(state.users.find(person=>person.id===job.owner))?getlink('Скачать CSV','gc-file/'+job.id):'—'
  ]);
  const week=previousWeek();
  const request=gcConfigured()?form('?tab=gc','gc-export',
    select('Продукт','product',gcProducts.map(item=>[item.id,item.name]),gcProducts[0].id)+
    '<div class="grid">'+input('С','from','date',week,'required')+input('По','to','date',weekEnd(week),'required')+'</div>'+
    select('Тип данных','kind',[['orders','Все заказы · по дате создания'],['paid','Оплаченные заказы · по дате оплаты']],'orders'),'Сформировать'):
    '<p class="notice">Серверный ключ GetCourse ещё не настроен.</p>';
  const access=admin?block('Доступы',
    '<p class="muted">Перед включением убедитесь, что подрядчик сам задал пароль и вы подтвердили, что кабинет принадлежит ему.</p>'+
    table(['Подрядчик','Доступ','Действие'],teams.map(person=>[
      esc(person.name),person.getcourseExport?'Открыт':'Закрыт',
      form('?tab=gc','gc-access','',person.getcourseExport?'Отозвать':'Разрешить',
        hidden('user',person.id)+hidden('enabled',person.getcourseExport?'0':'1'))
    ]),'Подрядчиков пока нет.',true)):'';
  const filter=admin?'<form class="row" method="get" action="'+route+'">'+hidden('tab','gc')+
    select('Подрядчик','owner',[['','Все'],...state.users.filter(person=>person.role==='admin'||person.advertiser).map(person=>[person.id,person.name])],selected)+
    button('Показать',true)+'</form>':'';
  return '<h1>Выгрузки GetCourse</h1>'+
    block('Новая выгрузка',request+'<p class="muted">Файл появится в истории после обработки. Срок скачивания — 7 дней.</p>')+
    block('История запросов',filter+table([...(admin?['Кто заказал']:[]),'Запрошено','Продукт','Тип','Период','Статус','Строк','Последнее скачивание','Файл'],cells,'Выгрузок пока нет.',true))+access;
}
function dashboard(state,user) {
  const cards=services(user).filter(([title])=>title!=='Главная').map(([title,path])=>
    '<a class="service-card" href="'+path+'"><h2>'+esc(title)+'</h2><span>Открыть →</span></a>').join('');
  const alerts=state.alerts.filter(entry=>entry.recipient===user.id&&!entry.seen);
  return '<h1>Рабочая панель</h1><div class="service-grid">'+cards+'</div>'+
    (alerts.length?block('Ожидают внимания',alerts.map(entry=>'<p>'+
      (entry.unique?.startsWith('payment-transition-')?getlink(entry.message,'?case='+entry.item):esc(entry.message))+'</p>').join('')):'');
}
function settingsPage(state,user,tab) {
  const links='<div class="row">'+getlink('Пользователи','?tab=users')+getlink('Интеграции','?tab=integrations')+getlink('История действий','?tab=audit')+'</div>';
  if(tab==='integrations') return '<h1>Интеграции</h1>'+links+
    block('GetCourse',gcConfigured()?'Серверная конфигурация найдена. Доступ к данным подтверждается готовой выгрузкой.':'Подключение ещё не настроено.')+
    block('YouGile','Настройки хранятся на сервере. Результаты синхронизации доступны в расчётах.');
  if(tab==='audit') return '<h1>История действий</h1>'+links+table(['Когда','Кто','Действие'],(state.audit||[]).slice(-200).reverse().map(entry=>[
    date(entry.at),esc(state.users.find(person=>person.id===entry.by)?.name),esc(entry.action)
  ]));
  return '<h1>Пользователи и доступы</h1>'+links+
    block('Добавить сотрудника',form('?tab=users','panel-member',input('Имя и фамилия','name','text','','required maxlength="180"')+emailInput(),'Добавить'))+
    table(['Сотрудник','Почта','Доступы'],state.users.map(person=>[
    esc(person.name),esc(person.email),person.id===user.id?'Владелец системы':form('?tab=users','panel-access',
      (person.role==='staff'?hidden('manageActive','1')+check('Аккаунт активен','active',person.active):'')+
      check('Финконтроль','finance',canFinance(person))+check('Трафик','traffic',canTraffic(person))+
      check('Аналитика','analytics',canAnalytics(person))+
      select('Заявки','requestsRole',[['','Доступ закрыт'],['agent','Сотрудник'],['lead','Руководитель'],['tech','Техотдел'],['admin','Администратор']],person.requestsRole||''),
      'Сохранить',hidden('user',person.id))
  ]),'Пользователей пока нет.',true);
}
function adReportForm(state,weekly,period,query,record,attempted,owner,adminOwner='') {
  const values=attempted?.fields||{};
  const feeMode=values.feeMode??record?.feeMode??'split';
  const revision=String(record?.revision??(record?'legacy':'new'));
  const legacy=record&&!record.funnels;
  const weeks=weekly?[]:(state.adWeeklyReports||[]).filter(r=>r.owner===owner&&r.period.startsWith(period+'-'));
  const weekTotal=weeks.reduce((n,r)=>n+adCommission(r),0);
  const crossing=weeks.some(r=>!weekEnd(r.period).startsWith(period+'-'));
  const paid=weekly?0:trafficCommissionPlan(state,period).find(r=>r.owner===owner)?.paid||0;
  const cards=gcProducts.map(p=>{
    const f=record?.funnels?.find(r=>r.id===p.id);
    const prefix=p.id+'.';
    const value=(k,v='')=>values[prefix+k]??v;
    const cash=k=>value(k,f?.active&&f[k]!=null?f[k]/100:'');
    const activity=value('activity',f?(f.active?'on':'off'):'');
    return '<fieldset data-funnel="'+p.id+'"><legend>'+esc(funnelTitle(p.id))+'</legend><small>'+esc(p.name)+'</small>'+
      select('Активность',prefix+'activity',[['','Выберите вариант'],['on','Была реклама или оплаты'],['off','Не работали']],activity)+
      '<div data-ad-inputs><div class="grid">'+
      rublesField('Бюджет без комиссии, ₽',prefix+'net',cash('net'))+
      rublesField('Комиссия, ₽',prefix+'commission',feeMode==='split'?cash('commission'):'')+
      input('Количество оплат',prefix+'payments','number',value('payments',f?.active?f.payments:''),'required min="0" max="999999999" step="1"')+
      rublesField('Выручка, ₽',prefix+'revenue',cash('revenue'))+'</div>'+
      area('Комментарий к воронке · по желанию',prefix+'comment',value('comment',f?.comment),'maxlength="1000"')+'</div>'+
      '<output></output></fieldset>';
  }).join('');
  const compare=weekly?'':'<p>Комиссия по неделям этого месяца · '+money(weekTotal)+'<br>Уже оплачено · '+money(paid)+'</p>'+
    (crossing?'<p>Переходящая неделя относится к месяцу понедельника. За месяц укажите фактические календарные итоги.</p>':'');
  const previous=legacy?details('Прежний отчёт без разбивки',reportDetail(record))+
    check('Разбить по воронкам и заменить прежний итог после сверки','convert',values.convert==='on',true):'';
  const metadata=hidden('period',period)+hidden('reportFormat','2')+hidden('revision',values.revision??revision)+(adminOwner?hidden('user',adminOwner):'');
  return form(query,weekly?'ad-weekly-report':'ad-report',
    '<div data-ad-form data-weeks="'+(weekly?'':weekTotal)+'" data-paid="'+paid+'">'+
    '<p>Учитывайте только результаты своей команды. В выгрузке есть заказы других команд. Не дублируйте оплаты без UTM.</p>'+
    previous+select('Как указать комиссию','feeMode',[['split','Отдельно по воронкам'],['shared','Одна комиссия за весь период']],feeMode)+
    '<div class="ad-cards">'+cards+'</div>'+
    rublesField('Общая комиссия, ₽','sharedFee',values.sharedFee??(record?.feeMode==='shared'?record.commission/100:''))+
    area('Общий отчёт за период','description',attempted?.description??record?.description,'required maxlength="7000"')+
    '<p class="muted">'+(weekly?weeklyHint:'В план выплат попадёт только комиссия за месяц за вычетом уже оплаченного.')+'</p>'+
    compare+'<div class="ad-total"><strong>Итого за период</strong><output aria-live="polite"></output></div>'+
    '<p data-ad-error role="alert"></p></div>',
    adminOwner?'Сохранить отчёт':record?'Обновить отчёт':'Отправить отчёт',metadata);
}
function advertisingPage(state,user,query,weekly,draft) {
  const tab=weekly?'ads-week':'ads-month';
  const {period,html,label}=adReportPeriod(query,tab,weekly);
  const record=((weekly?state.adWeeklyReports:state.adReports)||[]).find(r=>r.owner===user.id&&r.period===period);
  const allocation=weekly?null:trafficCommissionPlan(state,period).find(r=>r.owner===user.id);
  const attempted=draft?.period===period&&draft.weekly===weekly?draft:undefined;
  const title=label||new Date(period+'-01T00:00:00Z').toLocaleDateString('ru-RU',{year:'numeric',month:'long',timeZone:'Europe/Moscow'});
  return '<h1>'+adReportTitle(weekly)+'</h1>'+html+
    (allocation?'<p class="notice">'+adPaymentStatus(allocation)+(allocation.paid?' · оплачено '+money(allocation.paid):'')+'</p>':'')+
    (record&&!attempted?'<p class="notice">Отчёт за '+esc(title)+' сохранён · комиссия '+money(adCommission(record))+'<br>'+adStamp(record)+'</p>':'')+
    (record?.paid?'':block('Отчёт за '+title,adReportForm(state,weekly,period,'?tab='+tab+'&period='+period,record,attempted,user.id)))+
    (record?block('Сохранённые результаты рекламы',reportDetail(record)):'');
}
function adminStatuses(state,user,query) {
  const {period,html}=monthPicker(query,'alerts');
  const rows=adminRows(state,period).map(({user:person,item})=>{
    const status=item?.status;
    const documents=['signature','payment','prepared','receipt','closed'].includes(status);
    const returned=documents&&(!awaitingSignature(state,item)||['payment','prepared','receipt','closed'].includes(status));
    const opened=status&&!['draft','revision','review'].includes(status);
    return [
      getlink(person.name,'?tab=people&person='+person.id)+(item?.label?'<br><small>'+esc(item.label)+'</small>':''),
      esc(statusLabel(state,item)),
      documents?'Отправлены':opened?'Готовятся':'—',
      returned?'Получены':documents?'Ожидаются':'—',
      item?.paid?'Переведено '+date(item.paid.date):status==='prepared'?'Платёжка готова':status==='payment'?'Готовится':'—',
      status==='closed'?'Получен':status==='receipt'?'Ожидается':'—',
      item?getlink('Открыть','?case='+item.id):'—'
    ];
  });
  return '<h1>Статусы самозанятых</h1>'+html+
    block('Ход выплат',table(['Самозанятый','Заявка','Документы от команды','Подписаны исполнителем','Выплата','Чек','Расчёт'],rows,'Самозанятых пока нет.'))+
    details('Напоминания и история отправок',alertsPage(state,user));
}
function passwordPage(firstLogin=false) {
  const fields=(firstLogin?'':input('Текущий пароль','current','password','','required autocomplete="current-password"'))+
    input('Новый пароль','password','password','','required minlength="12" autocomplete="new-password"')+
    input('Повторите новый пароль','confirm','password','','required minlength="12" autocomplete="new-password"');
  return '<h1>Мой пароль</h1>'+block('Сменить пароль',form('?tab=password','change-password',fields,'Сохранить пароль'));
}
function expensesPage(state,user,query) {
  const {period,html}=monthPicker(query,'expenses');
  const entries=(state.expenses||[]).filter(entry=>entry.owner===user.id&&entry.date.startsWith(period+'-'))
    .sort((a,b)=>b.date.localeCompare(a.date));
  const queryString='?tab=expenses&period='+period;
  const selected=entries.find(entry=>!entry.reimbursedAt&&entry.id===query.get('expense'));
  const defaultDate=period===month()?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow'}).format():'';
  const entryForm=form(queryString+(selected?'&expense='+selected.id:''),'expense',
    area('На что потратились','description',selected?.description,'required maxlength="2000"')+
    '<div class="grid">'+input('Дата расхода','date','date',selected?.date||defaultDate,'required')+
    fieldAmount('Сумма, ₽',selected?selected.amount/100:'')+'</div>',
    selected?'Сохранить изменения':'Сохранить расход',hidden('expense',selected?.id||''));
  return '<h1>Возврат личных расходов</h1><div class="row">'+html+
    '<a class="button" href="'+route+esc(queryString)+'#expense-form">Добавить расход</a></div>'+
    '<section class="card stat action"><h2>К возврату за '+esc(period)+'</h2><strong class="plan-amount">'+
    money(reimbursementTotals(entries).remaining)+'</strong>'+reimburseMonthAction(entries,'expenses',period)+'</section>'+
    '<div id="expense-form">'+block(selected?'Редактировать расход':'Новый расход',entryForm)+'</div>'+
    block('Мои расходы за месяц',table(['Дата','Описание','Сумма','Действия'],entries.map(entry=>[
      date(entry.date),'<span class="break">'+esc(entry.description)+'</span>',money(entry.amount),
      reimbursementStatus(entry)+(entry.reimbursedAt?'':'<p>'+getlink('Изменить',queryString+'&expense='+entry.id+'#expense-form')+'</p>'+reimbursementAction(entry,'expenses'))
    ]),'За этот месяц расходов пока нет.'));
}
function templateLibrary(state) {
  const q='?tab=files';
  const uploadFields=input('Название шаблона','title','text','','required maxlength="150"')+
    input('Файл','file','file','','required accept=".pdf,.docx,.xlsx,.jpg,.jpeg,.png"');
  const rows=state.files.filter(file=>file.type==='template').map(file=>[
    esc(file.title),getlink(file.name,'file/'+file.id),date(file.at),
    details('Переименовать',form(q,'rename-template',input('Название','title','text',file.title,'required maxlength="150"'),'Сохранить',hidden('template',file.id)))
  ]);
  return block('Шаблоны документов',details('Добавить шаблон',form(q,'file',uploadFields,'Загрузить шаблон',hidden('type','template'),true))+
    table(['Название','Файл','Добавлен','Действия'],rows,'Шаблонов пока нет.'));
}
function home(state,user,query) {
  const admin=isAccountant(user), staff=isStaff(user)&&!admin;
  const period=query.get('period'), status=query.get('status'), overdue=query.get('overdue');
  const shown=state.cases.filter(item=>(
    staff?item.owner===user.id:admin||['payment','prepared','receipt','closed'].includes(item.status)
  )&&(!period||item.period===period)&&(!status||item.status===status)&&(!overdue||state.rules.some(rule=>rule.enabled&&rule.status===item.status&&Date.now()-waitSince(item)>=rule.days*86400000)));
  shown.sort((a,b)=>b.period.localeCompare(a.period)||b.changed.localeCompare(a.changed));
  const filters='<form class="row" method="get" action="'+route+'">'+(query.get('tab')==='finance-review'?hidden('tab','finance-review'):staff?hidden('tab','calculations'):'')+input('Месяц','period','month',period)+
    select('Статус','status',[['','Все'],...Object.entries(stages).map(([key,values])=>[key,values[1]])],status||'')+
    (admin?check('Просрочено','overdue',Boolean(overdue)):'')+button('Применить')+'</form>';
  const rows=shown.map(item=>[
    getlink(formatPeriod(item),'?case='+item.id),
    ...(!staff?[esc(state.users.find(entry=>entry.id===item.owner)?.name)]:[]),
    esc(stages[item.status][0]),esc(stages[item.status][1]),esc(people[stages[item.status][2]]||'—'),
    item.reports.length?money(item.reports.at(-1).amount):'—',item.paid?money(item.paid.amount):'—',
    date(item.changed)
  ]);
  return '<h1>'+(staff?'Мои расчёты':'Расчёты')+'</h1>'+(admin?state.users.filter(person=>person.active).map(person=>contractWarnings(person,true)).join(''):'')+(staff&&!user.guest?form('','my-month','','Открыть расчёт за '+payoutMonth(defaultPayoutMonth(state))):'')+filters+
    block('Список расчётов',table(['Период',...(!staff?['Исполнитель']:[]),'Этап','Следующее действие','Ответственный','Заявлено','Выплачено','Дата статуса'],rows));
}
export function renderTestRun(state,content,root,message,sourceName='',returnToPreview=false) {
  const run=state.testRun, item=state.cases[0];
  const home=root+'/';
  const postUrl=home+(run?'?run='+encodeURIComponent(run.id):'');
  const start=(preset,label)=>'<form method="post" action="'+postUrl+'">'+hidden('action','test-start')+
    hidden('preset',preset)+button(label)+'</form>';
  const roleForm=(role,label,screen='case')=>'<form method="post" action="'+postUrl+'">'+
    hidden('action','test-role')+hidden('role',role)+hidden('screen',screen)+button(label)+'</form>';
  const status=item?.status;
  const next={
    review:['admin','Проверить и утвердить заявку'], revision:['staff','Сверить правку и отправить заявку повторно'],
    documents:['admin','Скачать PDF и прикрепить тестовый документ команды'],
    signature:state.files.some(file=>file.type==='signed'&&file.item===item?.id)
      ?['admin',item?.contractorFirst?'Подписать и загрузить итоговый PDF':'Подтвердить обе подписи']:['staff','Скачать комплект и загрузить тестовый подписанный файл'],
    payment:['admin',item?.contractorFirst?'Открыть реквизиты и отметить выплату':'Скопировать назначение и отметить подготовку платёжки'],
    prepared:['admin','Подтвердить тестовый перевод'], receipt:['staff','Посмотреть этап отправки чека']
  }[status];
  const owner=run&&state.users.find(user=>user.id===item.owner);
  const draftNext=!item?.workPeriod?['staff','Указать период работ','work']:
    !item.work.some(row=>row.amount>0)?['staff','Добавить работы','work']:
    !owner?.contracts?.some(contract=>contract.ends)||!owner.requisites?.fullName
      ?['staff','Заполнить договор и реквизиты','profile']:['staff','Сверить заказ и акт'];
  const nextStep=status==='draft'?draftNext:next;
  const banner='<aside class="preview-banner"><strong>'+(sourceName?'ТЕСТОВАЯ КОПИЯ':'ТЕСТОВЫЙ РЕЖИМ')+
    (owner||sourceName?' · '+esc(owner?.name||sourceName):'')+'</strong>'+
    (run?'<span>Вы действуете как '+(run.role==='staff'?'подрядчик':'администратор')+'</span>'+
      roleForm('staff','Я подрядчик')+roleForm('admin','Я администратор')+
      '<a href="'+home+'">Этапы и результаты</a>'+
      '<a href="'+home+'#reset-test">Сбросить прогон</a>':'')+
    (returnToPreview?'<a href="/">Вернуться к просмотру</a>':'<a href="/finance/">Выйти в рабочий «Финконтроль»</a>')+'</aside>';
  if(content) {
    const scoped=content.replace(/\b(href|action)="((?:\/finance\/|\/smz\/file\/)[^"]*)"/g,(_,attr,path)=>
      attr+'="'+root+path+(attr==='action'?(path.includes('?')?'&amp;':'?')+'run='+encodeURIComponent(run.id)+'&amp;role='+run.role:'')+'"');
    return scoped.replace('class="brand" href="/smz/test/"','class="brand" href="'+home+'"').replace('</header>','</header>'+banner);
  }
  const files=run?state.files.filter(file=>file.item===item.id||file.type==='contract'):[];
  const availableFiles=files.filter(file=>run.role==='admin'||file.type!=='payment'||item.paid)
    .filter(file=>run.role==='admin'||file.type!=='act'||!['review','documents'].includes(status));
  const stagesText=run?'<p>Договор → Услуги → Проверка → Подписание → Выплата → Чек</p><p><strong>Текущий этап</strong> · '+
    esc(status==='closed'?'Выплата закрыта':stages[status][1])+'</p>':'';
  const shortcuts=run?'<div class="row">'+roleForm('staff','Договор и реквизиты','profile')+
    roleForm('admin','Карточка подрядчика','profile')+roleForm('staff','Услуги','work')+
    roleForm('staff','Выплата у подрядчика')+roleForm('admin','Выплата у администратора')+'</div>':'';
  const results=run?block('Результаты прогона',
    (item.document?'<p><strong>К выплате '+esc(money(item.document.total))+'</strong></p><p class="break">'+esc(paymentPurpose(item.document))+'</p>':'')+
    table(['Документ','Файл'],availableFiles.map(file=>[esc(types[file.type]),'<a href="'+root+'/smz/file/'+file.id+'">'+esc(file.name)+'</a>']),'Файлы появятся по мере прохождения сценария.')+
    table(['Дата','Кто','Действие'],item.history.map(entry=>[date(entry.at),esc(entry.by),esc(entry.note)]),'История появится после отправки заявки.')):'';
  const startPanel=sourceName?'<div id="reset-test">'+block(run?'Обновить тестовую копию':'Создать тестовую копию',
    '<p>'+esc(run?'Будут заменены только данные этой тестовой копии.':'Копируем профиль, даты договоров и последний черновик выплаты, если он есть.')+
    '</p>'+start('person',run?'Копировать заново':'Создать и редактировать'))+'</div>':
    '<div id="reset-test">'+block(run?'Сбросить тестовый прогон':'Начать тестовый прогон',
    (run?'<p>Сброс удалит договор, реквизиты, услуги и файлы этого тестового прогона.</p>':'')+
    '<div class="row">'+start('empty',run?'Сбросить и начать с нуля':'С пустого профиля')+
    start('filled',run?'Начать заново с примером':'С заполненным договором')+
    start('care','Прогон отдела заботы')+start('copy','Прогон копирайтера и клуба')+start('tech','Прогон техотдела')+
    start('assistant','Прогон ассистирования, дизайна и маркетинга')+'</div>')+'</div>';
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Тестовый прогон выплаты</title><link rel="stylesheet" href="/smz/style.css"></head><body>'+
    banner+'<main><h1>'+(sourceName?'Тестовая копия · '+esc(sourceName):'Тестовый прогон выплаты')+'</h1>'+
    (sourceName?'<p>Изменения видны только в вашей копии. Банковские реквизиты заменены тестовыми. Рабочие файлы и подписи в копию не переносятся.</p>':
      '<p>Данные доступны только вам в этом прогоне. Перевод и отправка чека отмечаются вручную. Письма и задачи в YouGile не отправляются.</p>')+
    (message?'<p class="notice" role="alert">'+esc(message)+'</p>':'')+
    stagesText+(nextStep?'<div class="row">'+roleForm(...nextStep)+(status==='receipt'?roleForm('admin','Прикрепить и принять тестовый чек'):'')+'</div>':'')+
    shortcuts+results+startPanel+'</main></body></html>';
}

export function render(state,user,query,message,preview=false,trafficDraft,servicePage) {
  const tab=query.get('tab')||'';
  const admin=user?.role==='admin';
  const staff=user&&isStaff(user);
  const traffic=staff&&user.advertiser&&(!canFinance(user)||['ads','ads-week','ads-month','gc'].includes(tab));
  const monthlyTraffic=tab==='ads-month'||(tab==='ads'&&/^\d{4}-\d{2}$/.test(query.get('period')||''));
  let html;
  let navigation='';
  if(!user) html=entry(query);
  else if(!preview&&!user.password) html='<p class="setup-alert" role="status">Замените временный пароль, чтобы открыть кабинет.</p>'+passwordPage(true);
  else if(servicePage) html=servicePage.html;
  else {
    const item=query.get('case')&&state.cases.find(entry=>entry.id===query.get('case'));
    const resume=staff&&item?.owner===user.id&&['draft','revision'].includes(item.status)?item.id:'';
    const mainLinks=admin?[['plan','План выплат'],['contractors','Самозанятые']]:staff?[['','Мои работы'],['calculations','Ежемесячная выплата'],['contract-profile','Договоры и реквизиты']]:[['','Расчёты']];
    if(user.accountant) mainLinks.push(['finance-review','Проверка выплат']);
    if(isAccountant(user)) mainLinks.push(['payment-queue','К оплате']);
    if(admin&&!user.testRun) mainLinks.push(['care-rates','Расценки отдела заботы']);
    const trafficContext=['ads','ads-week','ads-month','gc','traffic-people'].includes(tab)||(tab==='people'&&query.get('from')==='target');
    const links=isCareContractor(user)&&!traffic?[['calculations','Заказать выплату']]:user.testRun?mainLinks:admin&&trafficContext?[['ads','Обзор'],['ads-week','Еженедельные отчёты'],['ads-month','Ежемесячные отчёты'],['gc','Выгрузки GetCourse'],['traffic-people','Подрядчики']]:
      traffic?[['ads-week',adReportTitle(true)],['ads-month',adReportTitle(false)],...(gcAllowed(user)?[['gc','Выгрузки GetCourse']]:[])]:
      [...mainLinks,...(admin?[['expenses','Возврат личных расходов']]:[]),...(admin||staff?[['files','Документы']]:[]),...(admin||staff?[['alerts',admin?'Статусы выплат':'Уведомления']]:[])];
    const count=state.alerts.filter(entry=>entry.recipient===user.id&&!entry.seen).length;
    const activeTab=traffic?(['password','gc'].includes(tab)?tab:monthlyTraffic?'ads-month':'ads-week'):
      admin?(query.has('case')||tab==='people'?query.get('from')==='target'?'traffic-people':'contractors':tab||'plan'):query.has('case')&&staff?'calculations':tab;
    navigation='<nav aria-label="Разделы кабинета">'+links.map(([id,label])=>'<a '+(activeTab===id?'aria-current="page" ':'')+'href="'+route+
      (id?'?tab='+id:'')+(id==='contract-profile'&&resume?'&amp;resume='+esc(resume):'')+'">'+label+(id==='alerts'&&staff&&count?' ('+count+')':'')+'</a>').join('')+'</nav>';
    if(tab.startsWith('business-')||['dashboard','password','users','audit','integrations','analytics','club','club-base','club-monitor'].includes(tab)||
      (user.requestsOnly&&!canFinance(user))) navigation='';
    if(tab==='dashboard') html=dashboard(state,user);
    else if(['users','integrations','audit'].includes(tab)&&user.canPreview) html=settingsPage(state,user,tab);
    else if((tab==='analytics'||tab.startsWith('business-'))&&canAnalytics(user)) {
      const data=tab==='analytics'?{meta:analyticsMetadata()}:analyticsDataset(validClubMonth(query.get('period')||'')?query.get('period'):month());
      html=analyticsPage(state,user,query,data,gcConfigured(),gcPaused(),gcWorkerStatus());
    }
    else if(['club','club-base','club-monitor'].includes(tab)&&canAnalytics(user)) {
      const clubQuery=new URLSearchParams(query);
      clubQuery.set('view',tab==='club-base'?'base':tab==='club-monitor'?'monitor':'sales');
      html=clubPage(state,user,clubQuery,gcConfigured());
    }
    else if(tab==='traffic-people'&&admin) html=memberPage(state,new URLSearchParams('from=target'),user);
    else if(tab==='gc'&&gcAllowed(user)) html=gcPage(state,user,query);
    else if(traffic&&tab!=='password') html=advertisingPage(state,user,query,!monthlyTraffic,trafficDraft);
    else if(query.has('case')) html=item && (isAccountant(user) || (staff?item.owner===user.id:['payment','prepared','receipt','closed'].includes(item.status)))?casePage(state,user,item):'<h1>Расчёт недоступен</h1>';
    else if(tab==='contract-profile'&&staff) html='<h1>Договоры и реквизиты</h1>'+contractProfile(state,user,'?tab=contract-profile'+
      (query.has('contract')?'&contract='+encodeURIComponent(query.get('contract')):'')+
      (query.has('resume')?'&resume='+encodeURIComponent(query.get('resume')):''));
    else if(tab==='finance-review'&&isAccountant(user)) html=home(state,user,query);
    else if(tab==='signatures'&&isAccountant(user)) html=signaturesPage(state);
    else if(tab==='payment-queue'&&isAccountant(user)) html=paymentQueuePage(state);
    else if(tab==='care-rates'&&admin&&!user.testRun) html=careRatePage(state,query);
    else if(tab==='password'&&!preview) html=passwordPage();
    else if(admin&&(tab==='plan'||!tab)) html=adminHome(state,query,true,user);
    else if(['ads','ads-week','ads-month'].includes(tab)&&admin) html=targetAdmin(state,query,trafficDraft);
    else if(tab==='expenses'&&admin) html=expensesPage(state,user,query);
    else if(tab==='people'&&admin) html=memberPage(state,query,user);
    else if(tab==='alerts'&&(admin||staff)) html=admin?adminStatuses(state,user,query):alertsPage(state,user);
    else if(tab==='files'&&admin) html=preview||user.testRun?'<p>Архив закрыт в режиме просмотра.</p>':originalsPage(state,query);
    else if(tab==='files'&&staff) {
      const period=query.get('period'), type=query.get('type'), person=query.get('person');
      const show=state.files.filter(file=>file.type!=='template'&&file.owner===user.id&&file.type!=='payment'&&(!period||state.cases.find(item=>item.id===file.item)?.period===period)&&(!person||file.owner===person)&&(!type||file.type===type));
      html='<h1>Документы</h1><form method="get" action="'+documentsRoute+'" class="row">'+
        select('Тип файла','type',[['','Все'],...Object.entries(types).filter(([key])=>key!=='payment')],type||'')+
        input('Месяц','period','month',period)+button('Применить')+'</form>'+block('Реестр',table(['Тип','Файл','Исполнитель','Расчёт'],
          show.map(file=>{
            const related=state.cases.find(item=>item.id===file.item);
            return [types[file.type],getlink(file.name,'file/'+file.id),esc(state.users.find(entry=>entry.id===file.owner)?.name),related?getlink(formatPeriod(related),'?case='+related.id):'—'];
          }),'Документов пока нет.'));
    } else html=staff?(tab==='calculations'||isCareContractor(user)?paymentPage(state,user,null,query):workPage(state,user,query)):admin?adminHome(state,query,false,user):home(state,user,query);
  }
  if(user&&canAnalytics(user)&&user.password&&tab==='club-monitor') return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta http-equiv="refresh" content="60"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Клуб · Монитор</title><link rel="stylesheet" href="/smz/style.css"></head><body><main>'+html+'</main></body></html>';
  return '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+esc(servicePage?.title||'Рабочая панель')+' · Женщина Дзен</title><link rel="stylesheet" href="/smz/style.css"></head><body><header><div class="top"><a class="brand" href="'+(user?.testRun?'/smz/test/':'/')+'">Женщина Дзен</a>'+
    (user?'<div class="account"><span class="name">'+esc(user.name)+'</span>'+(preview||user.testRun?'':getlink('Мой пароль','?tab=password')+form('?tab=dashboard','logout','','Выйти'))+'</div>':'')+
    '</div></header>'+(preview?'<aside class="preview-banner"><strong>Просмотр кабинета · '+esc(user.name)+'</strong><span>Только просмотр</span>'+
      (process.env.SMZ_TEST_PROFILE_EDIT==='0'?'':'<a href="/smz/test/person/'+esc(user.id)+'/">Редактировать тестовую копию</a>')+
      form('','stop-preview','','Вернуться в свой профиль')+'</aside>':'')+
    (user&&!user.testRun?'<div class="panel-layout"><aside class="panel-sidebar" aria-label="Сервисы">'+services(user).map(([label,path])=>'<a href="'+path+'"'+(servicePage?.path===path?' aria-current="page"':'')+'>'+esc(label)+'</a>').join('')+'</aside>':'')+
    '<main>'+navigation+(message?'<p class="notice" role="status">'+esc(message)+'</p>':'')+html+'</main>'+(user&&!user.testRun?'</div>':'')+
    (servicePage?.script?'<script defer src="'+esc(servicePage.script)+'"></script>':'')+
    (html.includes('data-vault-batch')||html.includes('data-contract-boundary')||html.includes('data-service-components')||html.includes('data-payment-pricing')||html.includes('data-work-period')||
      html.includes('data-ad-form')||html.includes('data-payout-document-dates')?'<script defer src="/smz/service-components.js"></script>':'')+'</body></html>';
}

function originalsPage(state,q){
  const mode=q.get('vault')||(q.has('typesSelected')||q.has('type')?'signed':'month');
  const directory=['people','review'].includes(mode);
  const period=q.has('period')?q.get('period'):directory?'':defaultPayoutMonth(state);
  const who=q.get('who')||'';
  const url=values=>documentsRoute+'?'+new URLSearchParams(values);
  const link=(title,fields)=>'<a href="'+esc(url(fields))+'">'+esc(title)+'</a>';
  const nav='<nav class="row">'+[['month','Комплектность за месяц'],['people','Архив по людям'],['review','На сверке'],['signed','Выгрузка подписанных']].map(([key,title])=>
    mode===key?'<strong>'+title+'</strong>':link(title,{vault:key,...(who?{who}:{}),...(!['people','review'].includes(key)&&period?{period}:{})})).join(' · ')+'</nav>';
  if(mode==='signed')return nav+adminDocumentsPage(state,q);
  let index;
  try{index=archiveIndex(state)}catch{return nav+block('Хранилище недоступно','Проверьте доступ к архиву. Выгрузка подписанных документов по-прежнему доступна.')}
  const people=index.people.map(u=>[u.id,u.name]).sort((a,b)=>a[1].localeCompare(b[1],'ru'));
  const params=new URLSearchParams(q);params.delete('tab');params.set('period',period);
  const {rows,files}=selectOriginals(index,params);
  const person=id=>people.find(p=>p[0]===id)?.[1];
  const choice=(label,name,options,all='Все')=>select(label,name,[['',all],...options],q.get(name)||'');
  const kinds=Object.entries(docKinds);
  const filters='<form method="get" action="'+documentsRoute+'" class="document-filters">'+hidden('vault',mode)+'<div class="grid">'+
    choice('Исполнитель','who',people)+input('Месяц','period','month',period)+input('Поиск по имени, номеру или дате','search','search',q.get('search')||'')+
    (directory?choice('Тип файла','kind',kinds)+choice('Источник','source',[['portal','Портал'],['manual','Загрузка'],['drive-20261225','Исходный архив']]):
    choice('Как учитывать месяц','basis',[['paid','По дате оплаты']],'По периоду работ')+
    choice('Тип договора','agreement',Object.entries(contractTypes))+choice('Оплата','pay',[['yes','Оплачено'],['no','Не оплачено']])+
    choice('Что проверить','kind',kinds.filter(([k])=>['contract','renewal','order','act','payment','receipt'].includes(k)))+
    choice('Состояние','result',[['gap','Оплачено с пробелами'],...Object.entries(docStatus).slice(0,4)]))+
    '</div>'+button('Применить')+' '+link('Сбросить',{vault:mode})+'</form>';
  const badge=(s,title)=>'<span class="vault-status vs-'+s+'">'+esc(title||docStatus[s])+'</span>';
  const download=f=>f.broken?badge('missing','Файл повреждён или недоступен'):
    getlink('Скачать','original?id='+encodeURIComponent(f.id))+' · '+getlink('Открыть','original?open=1&id='+encodeURIComponent(f.id));
  const fileLabel=f=>esc(f.name)+' · '+download(f)+' · '+link('Карточка файла',{vault:'people',file:f.id,who:f.owner||''});
  const header='<h1>Документы</h1>'+nav;
  const pick=index.entries.find(f=>f.id===q.get('file'));
  if(pick||q.has('add')){
    const owner=pick?.owner||who||pick?.candidate||'';
    const item=pick?.item||q.get('add')||'';
    const payout=index.rows.find(c=>c.id===item);
    const kind=pick?.kind||q.get('kind')||'other';
    const history=pick?originalsDb().prepare('SELECT at,detail FROM activity WHERE action IN (\'upload\',\'review\') AND json_extract(detail,\'$.id\')=? ORDER BY id DESC').all(pick.id):[];
    const related=pick?index.entries.filter(f=>f.id!==pick.id&&(f.hash===pick.hash||pick.item&&f.item===pick.item&&f.kind===pick.kind)):[];
    const context=pick?'<p>'+esc(pick.path||pick.name)+'</p><p>'+download(pick)+'</p><p>'+esc(pick.batch)+' · '+esc(pick.format||'')+' · '+esc(pick.size)+' байт</p>'+
      '<details><summary>Контрольная сумма и решения</summary><p class="vault-wrap">'+esc(pick.hash)+'</p>'+related.map(f=>'<p>'+fileLabel(f)+'</p>').join('')+history.map(h=>'<p>'+esc(h.at)+' · '+esc(JSON.parse(h.detail).reason)+'</p>').join('')+'</details>':'';
    const body=select('Исполнитель','owner',[['','Выберите исполнителя'],...people],owner)+
      select('Вид документа','kind',kinds,kind)+input('Договор от','contract','date',pick?.contract||pick?.hintDate||payout?.contract||'')+
      select('Связать с выплатой','paymentId',[['','Без связи'],...index.rows.map(c=>[c.id,c.name+' · '+c.period+' · '+(c.label||'Основная')+' · № '+(c.number||'—')])],item)+
      input('Месяц работ','workMonth','month',pick?.period||payout?.period||period)+
      input('Номер документа','number','text',pick?.number||payout?.number||'')+
      (pick?'':input('Оригинал до 8 МБ','file','file','','required accept=".pdf,.docx,.png,.jpeg,.jpg,.heic"'))+
      select('Результат сверки','decision',[['review','На сверке'],['executor','Только подпись исполнителя'],['verified','Реквизиты и все необходимые подписи проверены'],['excluded','Исключить из сверки, сохранить оригинал']],'review')+
      input('Основание решения','reason','text','','required maxlength="400"');
    return header+block(pick?'Проверить оригинал':'Загрузить оригинал',context+
      '<p>Для договора укажите дату. Для заказа, акта, чека или платёжки выберите выплату. Привязка не меняет начисления.</p>'+
      (pick?.old||pick?.draft||pick?.broken?'Эта версия хранится для справки.':form('?tab=files',pick?'vault-review':'vault-upload',body,'Сохранить в архиве',
      hidden('entry',pick?.id||'')+hidden('revision',String(pick?.revision??0)),!pick)));
  }
  const exportLink=(name,path)=>getlink(name,path+'?'+params.toString());
  const zip=files.some(f=>!f.broken)?exportLink('Скачать ZIP по выборке','originals.zip'):'';
  const add=link('Загрузить оригинал',{vault:'people',who,add:'',period});
  if(directory){
    const groups=new Map();
    const counts=new Map();
    for(const f of index.entries)counts.set(f.hash,(counts.get(f.hash)||0)+1);
    for(const f of files){
      const name=person(f.owner)||'На привязку · '+(f.folder||f.history||f.name);
      if(!groups.has(name))groups.set(name,[]);
      groups.get(name).push(f);
    }
    const cards=[...groups].sort(([a],[b])=>a.localeCompare(b,'ru')).map(([name,list])=>{
      list.sort((a,b)=>String(b.period||b.contract||'').localeCompare(String(a.period||a.contract||'')));
      const years=new Map();
      for(const f of list){
        const year=String(f.period||f.contract||f.hintDate||f.at||'').slice(0,4)||'Дата требует сверки';
        if(!years.has(year))years.set(year,[]);
        years.get(year).push(f);
      }
      return details(name+' · '+list.length,[...years].map(([year,part])=>'<h3>'+esc(year)+'</h3>'+table(['Месяц / договор','Вид','Оригинал','Проверка'],part.map(f=>[
        esc(f.period||'—')+'<br>'+historyDate(f.contract||f.hintDate),esc(docKinds[f.kind])+(f.kind!=='contract'&&f.roles?.includes('contract')?' · договор':'')+(f.number?' № '+esc(f.number):'')+(counts.get(f.hash)>1?'<br>Совпадает с другой копией':''),fileLabel(f),
        f.old||f.excluded||f.draft?badge('na',f.draft?'Проект':'Архивная версия'):f.verified&&!f.broken?badge('ok'):badge('check')]),'',true)).join(''));
    }).join('');
    return header+(q.has('file')?'<p class="setup-alert">Это вложение не загружено или недоступно.</p>':'')+filters+'<details><summary>Загрузить ZIP с предварительной проверкой</summary><p>До 8 МБ, не более 80 файлов. Имена в UTF-8. Все документы попадут на сверку.</p><form data-vault-batch method="post" action="/smz/?tab=files" enctype="multipart/form-data"><input type="hidden" name="action" value="vault-batch"><input type="hidden" name="confirmHash"><input type="file" required name="file" accept=".zip"><div role="status"></div><button>Проверить ZIP</button></form></details>'+block('Файлов в выборке · '+files.length,'<p>'+add+' · '+zip+'</p><p>Кандидаты из папок требуют привязки. Оригиналы остаются без изменений.</p>'+cards);
  }
  const count=(label,n,result)=>link(label+' · '+n,{...Object.fromEntries(params),result});
  const stats='<div class="row">'+[count('Выплаты',rows.length,''),count('Собрано',rows.filter(r=>r.result==='ok').length,'ok'),
    count('Оплачено с пробелами',rows.filter(r=>r.paid&&r.issues.length).length,'gap'),count('На сверке',rows.filter(r=>r.result==='check').length,'check')].join(' · ')+'</div>';
  const cards=rows.map(c=>block(c.name+' · '+c.period+' · '+(c.label||'Основная выплата'),
    badge(c.result)+' '+getlink('К выплате','?case='+encodeURIComponent(c.id))+' · '+link('Все оригиналы',{vault:'people',who:c.owner})+
    '<p>Договор от '+historyDate(c.contract)+' · № '+esc(c.number||'—')+' · работы '+historyDate(c.start)+' — '+historyDate(c.end)+
    '<br>Акт '+historyDate(c.actDate)+' · '+(c.total!=null?rubles(c.total):'Сумма не указана')+' · '+(c.paid?'Оплачено '+historyDate(c.paid.date)+' · '+rubles(c.paid.amount):'Нет отметки оплаты')+'</p>'+
    (c.issues.length?'<p class="setup-alert">'+c.issues.map(esc).join('<br>')+'</p>':'')+
    '<div class="grid">'+Object.entries(c.checks).map(([k,v])=>'<div class="vault-item"><strong>'+esc(docKinds[k])+'</strong> '+badge(v.status)+
      details('Файлы · '+v.files.length,v.files.map(f=>'<p>'+fileLabel(f)+'</p>').join('')+
      link('Загрузить',{vault:'people',add:c.id,kind:k,who:c.owner})+' · '+link('Найти в архиве',{vault:'people',who:c.owner,kind:k}))+'</div>').join('')+'</div>')).join('');
  return header+filters+block('Исполнителей · '+new Set(rows.map(r=>r.owner)).size,stats+'<p>'+exportLink('Сверка в Excel','originals.xlsx')+' · '+zip+' · '+add+'</p>')+(cards||'<p>Нет выплат по этим условиям.</p>');
}
