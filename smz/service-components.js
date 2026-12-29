for (const form of document.querySelectorAll('[data-expert-form]')) {
  const {lastName,firstName,patronymic,selection}=form.elements;
  const extra=form.querySelector('[data-expert-patronymic]');
  const choice=form.querySelector('[data-expert-choice]');
  const status=form.querySelector('[data-expert-status]');
  const submit=form.querySelector('[data-expert-submit]');
  let timer;
  let active;
  function reset() {
    active?.abort();
    clearTimeout(timer);
    selection.replaceChildren(new Option('Выберите себя',''));
    choice.hidden=true;
    submit.disabled=true;
    status.textContent='';
  }
  function schedule(clearPatronymic=false) {
    reset();
    if(clearPatronymic) {
      patronymic.value='';
      extra.hidden=true;
    }
    const last=lastName.value.trim(), first=firstName.value.trim();
    if(!last||!first||(document.activeElement===patronymic&&!patronymic.value.trim())) return;
    timer=setTimeout(async()=>{
      const request=new AbortController();
      active=request;
      const body=new URLSearchParams({lastName:last,firstName:first,patronymic:patronymic.value.trim()});
      try {
        const response=await fetch(form.action+'lookup/',{method:'POST',body,signal:request.signal});
        const result=await response.json();
        if(request.signal.aborted) return;
        if(result.patronymic) {
          extra.hidden=false;
          status.textContent='Введите отчество полностью';
        } else if(result.selection) {
          selection.add(new Option(result.label,result.selection));
          choice.hidden=false;
        } else status.textContent=result.message||'Повторите поиск эксперта';
      } catch(error) {
        if(error.name!=='AbortError') status.textContent='Поиск временно недоступен. Повторите попытку';
      }
    },650);
  }
  lastName.addEventListener('input',()=>schedule(true));
  firstName.addEventListener('input',()=>schedule(true));
  patronymic.addEventListener('input',()=>schedule());
  selection.addEventListener('change',()=>{submit.disabled=!selection.value;});
  schedule();
}

for (const details of document.querySelectorAll('[data-service-components]')) {
  const list = details.querySelector('[data-component-list]');
  const template = details.querySelector('template');
  const add = details.querySelector('[data-add-component]');

  const limit = Number(details.dataset.positionLimit);
  const guest=!!list.querySelector('[name="appearance"]');
  const update = () => {
    add.disabled = list.children.length >= limit;
    if(guest)for(const button of list.querySelectorAll('[data-remove-component]'))button.disabled=list.children.length===1;
  };
  add.addEventListener('click', () => {
    if (add.disabled) return;
    list.append(template.content.cloneNode(true));
    if(guest)list.dispatchEvent(new Event('input',{bubbles:true}));
    list.lastElementChild.querySelector('input').focus();
    update();
  });
  list.addEventListener('click', event => {
    if (!event.target.matches('[data-remove-component]')) return;
    if(guest&&(list.children.length<=1||!confirm('Убрать это мероприятие?')))return;
    event.target.closest('[data-service-component]').remove();
    if(guest)list.dispatchEvent(new Event('input',{bubbles:true}));
    update();
  });
  update();
}

const rubles = new Intl.NumberFormat('ru-RU', {style:'currency', currency:'RUB', maximumFractionDigits:0});
const rubleNumber = new Intl.NumberFormat('ru-RU');
for (const breakdown of document.querySelectorAll('[data-payment-breakdown]')) {
  const form = breakdown.closest('form');
  const target = Number(breakdown.dataset.paymentBreakdown);
  const totalField = breakdown.querySelector('[data-breakdown-total]');
  const status = breakdown.querySelector('[data-breakdown-status]');
  const submit = form.querySelector('button:not([type="button"])');
  const verified = form.elements.verified;
  const limit = Number(breakdown.dataset.positionLimit);
  const update = () => {
    let total = 0;
    const rows = [...breakdown.querySelectorAll('[data-service-component]')];
    let firstError = rows.length > limit ? 'В чеке максимум '+limit+' позиций. Уберите лишние строки.' : '';
    for (const [index,row] of rows.entries()) {
      const title = row.querySelector('[name="lineTitle"]').value.trim();
      const quantityField = row.querySelector('[name="lineQuantity"]');
      const priceField = row.querySelector('[name="lineRate"]');
      const quantity = quantityField.valueAsNumber;
      const price = priceField.valueAsNumber;
      const unit = row.querySelector('[name="lineUnit"]').value.trim().replace(/^за\s+/iu, '');
      const billingUnit = /^\d+(?:[.,]\d+)?\s+\S/u.test(unit) ? unit : '1 '+unit;
      const amount = quantity * price;
      const validQuantity = Number.isInteger(quantity) && quantity > 0 && quantityField.validity.valid;
      const validPrice = Number.isInteger(price) && price > 0 && price%10===0 && priceField.validity.valid;
      const validAmount = validQuantity && validPrice && Number.isSafeInteger(amount) && amount <= 10000000000;
      const started = title || unit || quantityField.value || priceField.value || quantityField.validity.badInput || priceField.validity.badInput;
      let message = '';
      if (started) {
        if (!title) message = 'Укажите наименование.';
        else if (!unit) message = 'Укажите единицу расчёта.';
        else if (!validQuantity) message = 'Введите целое количество от 1 до 9 999 999.';
        else if (!validPrice) message = 'Укажите цену за единицу, кратную 10 ₽, например 550 ₽.';
        else if (!validAmount) message = 'Стоимость строки слишком большая. Проверьте количество и цену.';
      }
      const error = row.querySelector('[data-line-error]');
      error.hidden = !message;
      error.textContent = message;
      if (message && !firstError) firstError = 'Строка '+(index+1)+'. '+message;
      row.querySelector('[data-line-total]').textContent = unit && validAmount
        ? rubleNumber.format(price)+' руб. за '+billingUnit+' · Количество '+rubleNumber.format(quantity)+' · Итого '+rubleNumber.format(amount)+' руб.' : '';
      if (validAmount) total += amount;
    }
    const difference = target-total;
    const message = firstError || (!total ? 'Добавьте хотя бы одну позицию с ценой и количеством.' :
      difference > 0 ? 'Не хватает '+rubles.format(difference)+'. Проверьте цены и количество.' :
      difference < 0 ? 'На '+rubles.format(-difference)+' больше суммы к выплате. Проверьте цены и количество.' :
      verified.checked ? 'Сумма совпадает. Можно подтвердить детализацию.' : 'Сумма совпадает. Поставьте галочку, что сверили работы.');
    totalField.textContent = rubles.format(total);
    if (status.textContent !== message) status.textContent = message;
    breakdown.dataset.balanced = String(!firstError && difference === 0 && total > 0);
    submit.disabled = Boolean(firstError || difference || !total || !verified.checked);
  };
  form.addEventListener('input',update);
  breakdown.addEventListener('click',update);
  update();
}
for (const pricing of document.querySelectorAll('[data-payment-pricing]')) {
  const toggle = pricing.querySelector('[name="perUnit"]');
  const fixed = pricing.querySelector('[data-fixed-price]');
  const measured = pricing.querySelector('[data-unit-price]');
  const amount = fixed.querySelector('input');
  const unitInputs = measured.querySelectorAll('input');
  const price = measured.querySelector('[name="price"]');
  const quantity = measured.querySelector('[name="quantity"]');
  const output = measured.querySelector('[data-calculated-price]');
  const projected = pricing.querySelector('[data-projected-total]');
  const prior = Number(pricing.dataset.priorTotal);

  const update = () => {
    const perUnit = toggle.checked;
    fixed.hidden = perUnit;
    amount.disabled = perUnit;
    amount.required = !perUnit;
    measured.hidden = !perUnit;
    for (const input of unitInputs) {
      input.disabled = !perUnit;
      input.required = perUnit;
    }
    const total = price.valueAsNumber * quantity.valueAsNumber;
    const measuredValid = Number.isSafeInteger(total) && total > 0 && price.validity.valid && quantity.validity.valid;
    output.textContent = measuredValid ? 'Сумма позиции '+rubles.format(total) : '';
    const value = perUnit ? (measuredValid ? total : 0) : (amount.validity.valid && amount.valueAsNumber > 0 ? amount.valueAsNumber : 0);
    projected.textContent = 'Общий итог '+rubles.format(prior+value);
  };
  pricing.addEventListener('input', update);
  update();
}
for (const period of document.querySelectorAll('[data-work-period]')) {
  const form = period.closest('form');
  const {start,end} = form.elements;
  const min = Number(period.dataset.minDays);
  const max = Number(period.dataset.maxDays);
  const feedback = period.querySelector('[data-period-feedback]');
  const suggestion = form.querySelector('[data-period-start]');
  function update(showMissing=false, suggested=false) {
    const days = (end.valueAsNumber-start.valueAsNumber)/86400000+1;
    let field = end;
    let message = '';
    if (!start.value) { field = start; if (showMissing) message = 'Укажите дату начала работ.'; }
    else if (!end.value) { if (showMissing) message = 'Укажите дату окончания работ.'; }
    else if (start.validity.rangeUnderflow || start.validity.rangeOverflow) { field=start; message=start.validity.rangeUnderflow?'Начать работы можно с '+start.min.split('-').reverse().join('.')+'.':'Начало позже разрешённой даты.'; }
    else if (end.validity.rangeUnderflow || end.validity.rangeOverflow) message=end.validity.rangeOverflow?'Завершите работы не позднее '+end.max.split('-').reverse().join('.')+'.':'Проверьте дату окончания работ.';
    else if (days < 1) message='Окончание раньше начала работ. Исправьте одну из дат.';
    else if (days < min) message='Сейчас '+days+' дн. Нужно минимум '+min+' календарных дня. Измените начало или окончание.';
    else if (days > max) message='Сейчас '+days+' дн. Максимум '+max+' календарных дней. Сократите период.';
    start.setCustomValidity(field===start ? message : '');
    end.setCustomValidity(field===end ? message : '');
    feedback.dataset.invalid = String(Boolean(message));
    feedback.textContent = message || (suggested ? 'Сверьте предложенные даты с фактическим периодом работ и сохраните.' :
      Number.isFinite(days) ? 'Продолжительность '+days+' дн.' : '');
  }
  period.addEventListener('input', () => update());
  period.addEventListener('invalid', () => update(true), true);
  suggestion?.addEventListener('click', () => {
    start.value = suggestion.dataset.periodStart;
    end.value = suggestion.dataset.periodEnd;
    update(false,true);
  });
  update();
}

for (const dates of document.querySelectorAll('[data-payout-document-dates]')) {
  const form = dates.closest('form');
  const {orderDate,actDate}=form.elements;
  const status=dates.querySelector('[data-document-date-status]');
  const submit=form.querySelector('[data-document-submit]');
  function update() {
    let text='';
    if(!orderDate.value) text='Укажите дату заказа.';
    else if(!actDate.value) text='Укажите дату приёмки работ.';
    else if(actDate.validity.rangeUnderflow) text='Дата приёмки должна быть не раньше окончания работ.';
    else if(actDate.validity.rangeOverflow) text='Укажите дату приёмки не позже сегодняшнего дня.';
    else if(orderDate.value>actDate.value) text='Дата заказа должна быть не позже даты приёмки.';
    status.textContent=text;
    submit.disabled=Boolean(text);
  }
  dates.addEventListener('input',update);
  dates.addEventListener('change',update);
  update();
}

for(const box of document.querySelectorAll('[data-contract-boundary]')){
  const {contractEnd,workEnd,earliest,duplicateDates,review}=JSON.parse(box.dataset.contractBoundary);
  const field=box.querySelector('input'),message=box.querySelector('[role=status]');
  const fmt=d=>d.split('-').reverse().join('.');
  function checkDate(){
    const d=field.value,issues=[];
    if(d&&d<=contractEnd)issues.push('Предыдущий договор действует по '+fmt(contractEnd)+'.');
    if(d&&d<=workEnd)issues.push('Предыдущие работы заканчиваются '+fmt(workEnd)+'.');
    if(d&&duplicateDates.includes(d))issues.push('Договор с этой датой уже зарегистрирован.');
    const error=issues.join(' ')+(issues.length&&earliest?' Укажите дату с '+fmt(earliest)+'.':'');
    field.setCustomValidity(error);
    message.textContent=!d?'':error||(review?'По проверенным датам пересечений нет. Сверьте спорные записи.':'Пересечений нет.');
    message.style.color=error?'#a12020':review?'#795008':'#146541';
    for(const button of field.form.querySelectorAll('button:not([type=button])'))button.disabled=!!error;
  }
  box.querySelector('button')?.addEventListener('click',()=>{field.value=earliest;checkDate();field.focus()});
  field.addEventListener('input',checkDate);
  field.addEventListener('change',checkDate);
  window.addEventListener('pageshow',checkDate);
  checkDate();
}

for(const form of document.querySelectorAll('[data-vault-batch]')){
  const input=form.querySelector('input[type=file]'),confirm=form.querySelector('[name=confirmHash]');
  const message=form.querySelector('[role=status]'),button=form.querySelector('button');
  input.addEventListener('change',()=>{confirm.value='';message.textContent='';button.textContent='Проверить ZIP'});
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    button.disabled=true;input.disabled=false;
    const body=new FormData(form);
    input.disabled=true;
    try{
      const response=await fetch(form.action,{method:'POST',body});
      if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error('Проверьте вход, размер и формат ZIP.');
      const result=await response.json();
      if(result.error)throw Error(result.error);
      if(result.preview){
        confirm.value=result.hash;
        message.replaceChildren(...result.preview.map(f=>{
          const p=document.createElement('p');p.textContent=f.name+' · '+f.size+' байт'+(f.copy?' · уже есть':'');return p;
        }));
        button.textContent='Загрузить на сверку · '+result.preview.length;
      }else{
        form.reset();confirm.value='';button.textContent='Проверить ZIP';message.textContent='Добавлено на сверку · '+result.added;
      }
    }catch(error){message.textContent=error.message}
    finally{button.disabled=false;input.disabled=false}
  });
}

for(const box of document.querySelectorAll('[data-ad-form]')){
  const form=box.closest('form'),field=name=>form.elements.namedItem(name);
  const mode=field('feeMode'),shared=field('sharedFee'),cards=[...box.querySelectorAll('[data-funnel]')];
  const submit=form.querySelector('button:not([type=button])'),error=box.querySelector('[data-ad-error]');
  const total=box.querySelector('.ad-total output');
  let dirty=false,sending=false,lastMode=mode.value;
  const rub=n=>new Intl.NumberFormat('ru-RU',{style:'currency',currency:'RUB'}).format(n/100);
  function show(input,visible){
    input.disabled=!visible;
    input.closest('label').hidden=!visible;
  }
  function amount(input){
    const value=input.value.trim().replace(/\s?₽$/,'');
    const number=value.replace(/\s/g,'').replace(',','.');
    const ok=/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[,.]\d{1,2})?$/.test(value)&&/^\d{1,10}(\.\d{1,2})?$/.test(number);
    input.setCustomValidity(!ok&&value?'Укажите сумму от 0 ₽, например 12 500,50':'');
    return ok?Math.round(Number(number)*100):0;
  }
  function results(budget,fee,n,revenue){
    const base='Бюджет '+rub(budget)+' · Оплат '+n+' · Выручка '+rub(revenue);
    if(fee===null)return base+' · Комиссия общая';
    const cost=budget+fee;
    return base+'\nКомиссия '+rub(fee)+' · Расходы '+rub(cost)+
      '\nСтоимость оплаты '+(n?rub(cost/n):'—')+' · ROI '+(cost?((revenue-cost)*100/cost).toLocaleString('ru-RU',{maximumFractionDigits:1})+' %':'—');
  }
  const reset=(inputs,question)=>{
    if(inputs.some(el=>el.value!=='')&&!confirm(question))return false;
    for(const input of inputs)input.value='';
    return true;
  };
  function update(){
    const active=cards.filter(c=>field(c.dataset.funnel+'.activity').value==='on');
    const common=mode.value==='shared';
    show(shared,common&&active.length>0);
    let net=0,fee=shared.disabled?0:amount(shared),count=0,revenue=0;
    for(const card of cards){
      const get=k=>field(card.dataset.funnel+'.'+k);
      const activity=get('activity'),enabled=active.includes(card),group=card.querySelector('[data-ad-inputs]');
      activity.required=true;
      group.hidden=!enabled;
      for(const input of group.querySelectorAll('input,textarea'))input.disabled=!enabled;
      show(get('commission'),enabled&&!common);
      const out=card.querySelector('output');
      if(!enabled){
        out.textContent=activity.value?'Не работали':'Укажите активность';
        card.dataset.ready=String(Boolean(activity.value));
        continue;
      }
      const budget=amount(get('net')),income=amount(get('revenue')),n=Number(get('payments').value)||0;
      const commission=common?(active.length===1?fee:null):amount(get('commission'));
      get('revenue').setCustomValidity(income&&!n?'При нуле оплат укажите нулевую выручку':'');
      net+=budget;count+=n;revenue+=income;if(!common)fee+=commission;
      const missing=group.querySelector(':invalid');
      card.dataset.ready=String(!missing);
      out.textContent=(missing?'Проверьте поле «'+missing.closest('label').firstChild.textContent+'»\n':'')+results(budget,commission,n,income);
    }
    const note=box.dataset.weeks===''?'':'\nРазница с неделями '+rub(fee-Number(box.dataset.weeks))+
      (fee<Number(box.dataset.paid)?' · Превышение выплаты '+rub(Number(box.dataset.paid)-fee)+' · Требует сверки':' · К доплате '+rub(fee-Number(box.dataset.paid)));
    total.textContent=results(net,fee,count,revenue)+note;
  }
  for(const card of cards){
    const activity=field(card.dataset.funnel+'.activity');
    let before=activity.value;
    activity.addEventListener('change',()=>{
      const clear=[...card.querySelectorAll('input,textarea')];
      const lastActive=!cards.some(c=>c!==card&&field(c.dataset.funnel+'.activity').value==='on');
      if(lastActive&&mode.value==='shared')clear.push(shared);
      if(before==='on'&&activity.value!=='on'&&!reset(clear,lastActive&&mode.value==='shared'?'Очистить показатели и общую комиссию?':'Очистить показатели этой воронки?'))activity.value=before;
      before=activity.value;
    });
  }
  mode.addEventListener('change',()=>{
    if(!reset([shared,...cards.map(c=>field(c.dataset.funnel+'.commission'))],'При смене режима суммы комиссии очистятся. Продолжить?'))mode.value=lastMode;
    lastMode=mode.value;
  });
  box.addEventListener('input',e=>{dirty=true;if(e.target.tagName!=='SELECT')update()});
  box.addEventListener('change',()=>{dirty=true;update()});
  window.addEventListener('beforeunload',event=>{
    if(dirty){event.preventDefault();event.returnValue=''}
  });
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(sending)return;
    update();
    if(!form.reportValidity())return;
    if(field('convert')&&!confirm('Заменить прежние показатели итогом двух воронок?\n'+total.textContent))return;
    sending=true;submit.disabled=true;error.textContent='';
    try{
      const response=await fetch(form.getAttribute('action'),{method:'POST',body:new URLSearchParams(new FormData(form)),headers:{'X-Traffic-Form':'1'},signal:AbortSignal.timeout(30000)});
      if(!response.ok||!response.redirected){
        error.textContent=response.status===400?await response.text():'Сохранение не подтверждено. Проверьте вход и откройте отчёт в новой вкладке для сверки.';
        return;
      }
      dirty=false;location.assign(response.url);
    }catch{
      error.textContent='Связь прервалась. Введённые данные остались на странице. Проверьте отчёт в новой вкладке перед повторной отправкой.';
    }finally{sending=false;submit.disabled=false}
  });
  update();
}

for(const form of document.querySelectorAll('[data-act-editor],[data-expert-form]')){
  const total=document.createElement('p');
  total.className='expert-sum';
  form.querySelector('[data-service-components]').after(total);
  const recalc=()=>{
    const rates=[...form.querySelectorAll('[name="rate"]')].map(i=>i.value.trim().replace(',','.').replaceAll(' ',''));
    const last=[...form.querySelectorAll('[name="appearance"]')].map(i=>i.value).sort().at(-1);
    const sum=rates.reduce((n,r)=>n+Math.round(Number(r)*100),0);
    total.textContent='Мероприятий · '+rates.length+' · '+(rates.every(r=>/^\d+(?:\.\d{1,2})?$/.test(r)&&Number(r)>0)?
      (sum/100).toLocaleString('ru-RU',{style:'currency',currency:'RUB'}):'Проверьте стоимость')+
      (last?' · Месяц выплаты '+last.slice(5,7)+'.'+last.slice(0,4):'');
  };
  recalc();
  form.addEventListener('input',recalc);
  const status=form.querySelector('[data-save-state]');
  if(!status)continue;
  const submit=form.querySelector('button:not([type="button"])');
  let timer,saving=false,dirty=false;
  async function save(){
    if(saving||!dirty)return;
    if(!form.checkValidity()||!form.elements.contract.value){status.textContent='Заполните обязательные поля для сохранения';return}
    saving=true;
    dirty=false;
    submit.disabled=true;
    const data=new URLSearchParams(new FormData(form));
    data.set('action','save-draft');
    try{
      const response=await fetch(form.getAttribute('action'),{method:'POST',body:data,signal:AbortSignal.timeout(20000)});
      if(!response.ok){status.textContent=response.status===400?await response.text():'Не удалось сохранить. Проверьте доступ';return}
      form.elements.revision.value=(await response.json()).revision;
      status.textContent='Сохранено · сформируйте новый PDF';
    }catch{status.textContent='Не удалось сохранить. Проверьте соединение и повторите изменение'}
    finally{saving=false;submit.disabled=false;if(dirty)void save()}
  }
  form.addEventListener('input',()=>{
    document.querySelector('[data-current-act]')?.remove();
    dirty=true;
    status.textContent='Есть несохранённые изменения';
    clearTimeout(timer);
    timer=setTimeout(save,850);
  });
  form.addEventListener('submit',e=>{
    if(saving||!form.elements.contract.value){
      e.preventDefault();
      status.textContent=saving?'Идёт сохранение':'Выберите договор';
    }else clearTimeout(timer);
  });
}
