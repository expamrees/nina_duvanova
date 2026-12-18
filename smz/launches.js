(() => {
  const form=document.querySelector('[data-launch-form]');
  let request=null;
  let timer;
  let drag=null;
  let scrollFrame=0;
  const stageSelector='[data-row-set="stage"]';
  const stageRows=list=>[...list.children].filter(row=>row.matches(stageSelector));
  const stageField=(row,key)=>row.querySelector(`[name$=".${key}"]`);
  const colorPattern=/^#[0-9a-f]{6}$/i;
  const dateFormat=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'});

  function paint(element,color) {
    element.classList.toggle('launch-band-violet',color.toLowerCase()==='#7c3aed');
    if(!colorPattern.test(color)) {
      element.style.removeProperty('--launch-product-color');
      element.style.removeProperty('--launch-product-text');
      return;
    }
    const linear=[1,3,5].map(index=>parseInt(color.slice(index,index+2),16)/255)
      .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
    const luminance=linear[0]*.2126+linear[1]*.7152+linear[2]*.0722;
    element.style.setProperty('--launch-product-color',color);
    element.style.setProperty('--launch-product-text',luminance>.179?'#000':'#fff');
  }
  document.querySelectorAll('[data-launch-color]').forEach(element=>paint(element,element.dataset.launchColor));

  const linkedEvent=document.querySelector('[data-open-event]');
  if(linkedEvent) {
    linkedEvent.focus({preventScroll:true});
    linkedEvent.scrollIntoView({block:'center'});
  }
  for(const button of document.querySelectorAll('[data-copy-event]')) {
    button.addEventListener('click',async()=>{
      const url=new URL(button.dataset.copyEvent,location.origin).href;
      const row=button.closest('[data-stage-id]');
      const status=row.querySelector('[data-event-copy-status]');
      status.textContent='';
      try {
        await navigator.clipboard.writeText(url);
        row.querySelector('[data-event-copy-field]')?.remove();
        status.textContent='Ссылка скопирована.';
      } catch {
        let field=row.querySelector('[data-event-copy-field]');
        if(!field) {
          field=document.createElement('input');
          field.type='url';
          field.readOnly=true;
          field.dataset.eventCopyField='';
          field.setAttribute('aria-label','Ссылка на событие');
          row.append(field);
        }
        field.value=url;
        field.focus();
        field.select();
        status.textContent='Скопируйте выделенную ссылку.';
      }
    });
  }

  function updateColor(group,raw,selection=raw) {
    const color=raw.toLowerCase();
    const valid=colorPattern.test(color);
    const picker=group.querySelector('[data-color-picker]');
    picker.value=valid?color:'#54677f';
    group.querySelectorAll('[data-color-swatch]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.colorSwatch===selection)));
    paint(group.querySelector('[data-color-example]'),valid?color:'');
  }
  document.querySelectorAll('[data-product-color]').forEach(group=>{
    const color=group.querySelector('[name="color"]');
    const name=group.closest('form').querySelector('[name="name"]');
    group.addEventListener('input',event=>{
      if(event.target.matches('[data-color-picker]')) color.value=event.target.value;
      updateColor(group,color.value);
    });
    group.addEventListener('click',event=>{
      const button=event.target.closest('[data-color-swatch],[data-color-reset]');
      if(!button) return;
      color.value=button.dataset.colorSwatch||'';
      updateColor(group,color.value);
    });
    name.addEventListener('input',()=>{group.querySelector('[data-color-example]').textContent=name.value.trim()||'Название продукта';});
  });
  const cardColors=form?.querySelector('[data-card-color]');
  function refreshCardColor() {
    if(!cardColors) return;
    const manual=cardColors.querySelector('[name="cardColor"]').value;
    const product=form.elements.product.value;
    const products=form.querySelector('[data-catalog-picker="products"] [data-inline-target]').options;
    const defaultColor=[...products].find(option=>option.value===product)?.dataset.color||'';
    updateColor(cardColors,manual||defaultColor,manual);
    cardColors.querySelector('[data-color-reset]').setAttribute('aria-pressed',String(!manual));
    cardColors.querySelector('[data-color-example]').textContent=form.elements.name.value.trim()||'Карточка запуска';
  }
  cardColors?.addEventListener('click',event=>{
    const button=event.target.closest('[data-color-swatch],[data-color-reset]');
    if(!button) return;
    cardColors.querySelector('[name="cardColor"]').value=button.dataset.colorSwatch||'';
    refreshCardColor();
  });
  cardColors?.addEventListener('input',event=>{
    if(!event.target.matches('[data-color-picker]')) return;
    cardColors.querySelector('[name="cardColor"]').value=event.target.value;
    refreshCardColor();
  });

  const dateDialog=document.createElement('dialog');
  dateDialog.className='launch-date-picker';
  dateDialog.setAttribute('aria-labelledby','launch-date-dialog-label');
  dateDialog.innerHTML=`<h2 id="launch-date-dialog-label"></h2>
    <div class="launch-date-navigation"><button type="button" class="secondary" data-date-prev aria-label="Предыдущий месяц">‹</button>
    <strong data-date-month aria-live="polite"></strong><button type="button" class="secondary" data-date-next aria-label="Следующий месяц">›</button></div>
    <div class="launch-date-week" aria-hidden="true"><span>Пн</span><span>Вт</span><span>Ср</span><span>Чт</span><span>Пт</span><span>Сб</span><span>Вс</span></div>
    <div class="launch-date-days" data-date-days></div>
    <div class="launch-actions"><button type="button" class="secondary" data-date-clear>Очистить</button>
    <button type="button" class="secondary" data-date-close>Отмена</button></div>`;
  const dateToday=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',dateStyle:'short'});
  const monthFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',month:'long',year:'numeric'});
  const fullDateFormat=new Intl.DateTimeFormat('ru-RU',{timeZone:'UTC',day:'numeric',month:'long',year:'numeric'});
  const firstMonth='2000-01',lastMonth='2099-12';
  const dateObj=value=>new Date(value+'T12:00:00Z');
  const dateKey=date=>date.toISOString().slice(0,10);
  const validMonth=value=>value>=firstMonth&&value<=lastMonth;
  let dateField,shownMonth;

  function renderDateMonth(focusDay) {
    const start=dateObj(shownMonth+'-01');
    const monthDays=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
    const days=dateDialog.querySelector('[data-date-days]');
    const today=dateToday.format();
    dateDialog.querySelector('[data-date-month]').textContent=monthFormat.format(start);
    dateDialog.querySelector('[data-date-prev]').disabled=shownMonth<=firstMonth;
    dateDialog.querySelector('[data-date-next]').disabled=shownMonth>=lastMonth;
    days.replaceChildren();
    for(let day=1;day<=monthDays;day++) {
      const current=dateObj(shownMonth+'-'+String(day).padStart(2,'0'));
      const key=dateKey(current);
      const button=document.createElement('button');
      button.type='button';
      button.dataset.dateValue=key;
      button.textContent=day;
      button.setAttribute('aria-label',fullDateFormat.format(current));
      button.setAttribute('aria-pressed',String(key===dateField.value));
      if(key===today) button.setAttribute('aria-current','date');
      if(day===1) button.style.gridColumnStart=(current.getUTCDay()+6)%7+1;
      button.disabled=Boolean(dateField.min&&key<dateField.min);
      days.append(button);
    }
    if(focusDay) (days.querySelector(`[data-date-value="${focusDay}"]:enabled`)||days.querySelector('button:enabled')||
      dateDialog.querySelector('[data-date-next]:enabled,[data-date-close]')).focus();
  }

  function dateTrigger(field) {return field.parentElement.querySelector('.launch-date-button');}
  function openDatePicker(field) {
    dateField=field;
    const today=dateToday.format();
    const base=field.value||field.min||today;
    const month=base.slice(0,7);
    shownMonth=validMonth(month)?month:today.slice(0,7);
    dateDialog.querySelector('h2').textContent=field.getAttribute('aria-label');
    dateDialog.querySelector('[data-date-clear]').hidden=field.required||!field.value;
    dateDialog.showModal();
    renderDateMonth(base);
  }

  function chooseDate(value) {
    dateField.value=value;
    for(const name of ['input','change']) dateField.dispatchEvent(new Event(name,{bubbles:true}));
    dateDialog.close();
  }

  function wireDateFields(container) {
    if(typeof dateDialog.showModal!=='function') return;
    for(const field of container.querySelectorAll('.launch-date-control input[type="date"]')) {
      const area=field.parentElement;
      const control=document.createElement('button');
      control.type='button';
      control.className='launch-date-button secondary';
      control.setAttribute('aria-haspopup','dialog');
      control.innerHTML='<span></span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18"/></svg>';
      const error=document.createElement('small');
      error.className='launch-date-error';
      error.setAttribute('role','alert');
      const label=field.getAttribute('aria-label');
      const start=field.dataset.dateStart?field.form.elements[field.dataset.dateStart]:null;
      const text=control.querySelector('span');
      const refresh=()=>{
        if(start) field.min=start.value;
        text.textContent=field.value?fullDateFormat.format(dateObj(field.value)):'Выбрать дату';
        control.setAttribute('aria-label',label+', '+text.textContent);
        control.removeAttribute('aria-invalid');
        error.hidden=true;
      };
      refresh();
      field.addEventListener('input',refresh);
      start?.addEventListener('input',refresh);
      field.addEventListener('invalid',event=>{
        event.preventDefault();
        error.textContent=field.validity.rangeUnderflow?'Дата окончания должна быть не раньше начала.':'Выберите дату.';
        control.setAttribute('aria-invalid','true');
        error.hidden=false;
        if(!document.activeElement?.matches('[aria-invalid="true"]')) control.focus();
      });
      control.addEventListener('click',()=>openDatePicker(field));
      area.firstElementChild.addEventListener('click',()=>openDatePicker(field));
      field.hidden=true;
      area.append(control,error);
    }
  }

  dateDialog.addEventListener('click',event=>{
    if(event.target===dateDialog||event.target.closest('[data-date-close]')) {dateDialog.close();return;}
    if(event.target.closest('[data-date-clear]')) {chooseDate('');return;}
    const selected=event.target.closest('[data-date-value]');
    if(selected) {chooseDate(selected.dataset.dateValue);return;}
    const direction=event.target.closest('[data-date-prev]')?-1:event.target.closest('[data-date-next]')?1:0;
    if(direction) {
      const next=dateObj(shownMonth+'-01');
      next.setUTCMonth(next.getUTCMonth()+direction);
      shownMonth=dateKey(next).slice(0,7);
      renderDateMonth();
      if(document.activeElement.disabled) dateDialog.querySelector('button:enabled').focus();
    }
  });
  dateDialog.addEventListener('keydown',event=>{
    const key=event.target.dataset.dateValue;
    const shift={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
    if(!key||!shift) return;
    event.preventDefault();
    const target=dateObj(key);
    target.setUTCDate(target.getUTCDate()+shift);
    const date=dateKey(target),month=date.slice(0,7);
    if(!validMonth(month)||dateField.min&&date<dateField.min) return;
    if(month!==shownMonth) {shownMonth=month;renderDateMonth(date);}
    else dateDialog.querySelector(`[data-date-value="${date}"]`).focus();
  });
  dateDialog.addEventListener('close',()=>dateTrigger(dateField)?.focus());
  document.body.append(dateDialog);
  wireDateFields(document);

  const markerPanel=document.createElement('div');
  markerPanel.className='launch-marker-popover';
  markerPanel.hidden=true;
  markerPanel.setAttribute('role','status');
  document.body.append(markerPanel);
  let markerAnchor=null;
  function closeMarker(restoreFocus=false) {
    markerAnchor?.setAttribute('aria-expanded','false');
    if(restoreFocus) markerAnchor?.focus();
    markerAnchor=null;
    markerPanel.hidden=true;
  }
  function showMarker(anchor) {
    if(markerAnchor===anchor) {closeMarker();return;}
    closeMarker();
    const template=anchor.parentElement.querySelector('template');
    markerPanel.replaceChildren(template.content.cloneNode(true));
    markerAnchor=anchor;
    anchor.setAttribute('aria-expanded','true');
    markerPanel.hidden=false;
    const rect=anchor.getBoundingClientRect();
    const panel=markerPanel.getBoundingClientRect();
    markerPanel.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-panel.width-8))+'px';
    markerPanel.style.top=(rect.bottom+panel.height+12<window.innerHeight?rect.bottom+5:Math.max(8,rect.top-panel.height-5))+'px';
  }
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&markerAnchor) {event.preventDefault();closeMarker(true);}
  });
  window.addEventListener('resize',()=>closeMarker());
  document.addEventListener('scroll',()=>closeMarker(),true);

  function inlineError(panel,message) {
    const error=panel.querySelector('[data-inline-error]');
    error.textContent=message;
    error.hidden=!message;
  }
  function fillInline(picker,editing) {
    const panel=picker.querySelector('[data-inline-panel]');
    const target=picker.querySelector('[data-inline-target]');
    panel.dataset.mode=editing?'edit':'add';
    picker.querySelector('[data-inline-target-label]').hidden=!editing;
    picker.querySelector('[data-inline-shared]').hidden=!editing;
    const item=editing?target.selectedOptions[0]:null;
    panel.querySelector('[data-inline-name]').value=item?.dataset.name||'';
    const website=panel.querySelector('[data-inline-url]');
    const color=panel.querySelector('[data-inline-color]');
    if(website) website.value=item?.dataset.url||'';
    if(color) color.value=item?.dataset.color||'';
    inlineError(panel,'');
  }
  function openInline(picker,editing) {
    const panel=picker.querySelector('[data-inline-panel]');
    const target=picker.querySelector('[data-inline-target]');
    if(editing) {
      const field=picker.dataset.pickerField;
      const selected=picker.querySelector(`select[name="${field}"],input[name="${field}"]:checked`);
      if(selected?.value) target.value=selected.value;
      if(!target.value) target.selectedIndex=0;
    }
    fillInline(picker,editing);
    panel.hidden=false;
    if(editing&&!target.value) inlineError(panel,'В справочнике пока нет записей.');
    panel.querySelector('[data-inline-name]').focus();
  }
  function setOption(select,key,name,metadata) {
    let option=[...select.options].find(item=>item.value===key);
    if(!option) {
      option=new Option(name,key);
      select.add(option);
    }
    option.textContent=name;
    if(metadata) Object.assign(option.dataset,metadata);
  }
  function syncCatalog(kind,entry,source,selectNew) {
    for(const picker of form.querySelectorAll(`[data-catalog-picker="${kind}"]`)) {
      const target=picker.querySelector('[data-inline-target]');
      setOption(target,entry.key,entry.name,{name:entry.name,url:entry.url,color:entry.color});
      const field=picker.dataset.pickerField;
      if(kind==='products') {
        const select=picker.querySelector('select[name="product"]');
        setOption(select,entry.key,entry.name);
        if(selectNew&&picker===source) select.value=entry.key;
        continue;
      }
      const box=picker.querySelector('[data-picker-items]');
      let existing=[...box.querySelectorAll('input[type="checkbox"]')].find(input=>input.value===entry.key);
      if(!existing) {
        const label=document.createElement('label');
        label.className='launch-check';
        existing=document.createElement('input');
        existing.type='checkbox';existing.name=field;existing.value=entry.key;
        label.append(existing,document.createTextNode(entry.name));
        box.append(label);
      } else {
        const label=existing.parentElement;
        label.replaceChildren(existing,document.createTextNode(entry.name));
      }
      if(selectNew&&picker===source) existing.checked=true;
    }
    if(kind==='channels') {
      const selectors=[...form.querySelectorAll('select[name$=".channel"]')];
      for(const template of form.querySelectorAll('template')) selectors.push(...template.content.querySelectorAll('select[name$=".channel"]'));
      for(const select of selectors) setOption(select,entry.key,entry.name);
    }
  }
  function filterPicker(picker) {
    const term=picker.querySelector('[data-picker-search]')?.value.trim().toLocaleLowerCase('ru');
    for(const label of picker.querySelectorAll('[data-picker-items] label')) {
      label.hidden=Boolean(term)&&!label.querySelector('input').checked&&!label.textContent.toLocaleLowerCase('ru').includes(term);
    }
  }
  function applyInline(picker) {
    const panel=picker.querySelector('[data-inline-panel]');
    const kind=picker.dataset.catalogPicker;
    const target=panel.querySelector('[data-inline-target]');
    const editing=panel.dataset.mode==='edit';
    const name=panel.querySelector('[data-inline-name]').value.trim();
    const urlField=panel.querySelector('[data-inline-url]');
    const url=urlField?.value.trim()||'';
    const color=panel.querySelector('[data-inline-color]')?.value.trim()||'';
    if(!name) return inlineError(panel,'Введите название.');
    if(kind==='channels'&&(!url||!/^https?:\/\//i.test(url)||!urlField.validity.valid)) return inlineError(panel,'Введите ссылку HTTP(S).');
    if(kind==='products'&&color&&!colorPattern.test(color)) return inlineError(panel,'Введите цвет в формате #RRGGBB.');
    if(editing&&!target.value) return inlineError(panel,'Выберите запись из справочника.');
    const known=!editing&&[...target.options].find(item=>item.dataset.name.toLocaleLowerCase('ru')===name.toLocaleLowerCase('ru'));
    if(known&&kind==='channels'&&known.dataset.url!==new URL(url).href) return inlineError(panel,'Канал с таким названием уже есть. Укажите другое название или отредактируйте запись.');
    const key=editing?target.value:known?known.value:'temp-'+crypto.randomUUID();
    const entry={kind,key,id:key.startsWith('temp-')?'':key,name,url,color:color.toLowerCase()};
    if(!known) {
      const pending=form.querySelector('[data-inline-pending]');
      let record=[...pending.children].find(row=>row.querySelector('[name$=".key"]').value===key);
      const index=record?record.querySelector('input').name.split('.')[1]:pending.children.length;
      if(!record) {record=document.createElement('div');record.dataset.inlineRecord='';pending.append(record);}
      record.replaceChildren(...Object.entries(entry).map(([field,value])=>{
        const input=document.createElement('input');
        input.type='hidden';input.name=`inline.${index}.${field}`;input.value=value;
        return input;
      }));
    } else {
      entry.name=known.dataset.name;entry.url=known.dataset.url;entry.color=known.dataset.color;
    }
    syncCatalog(kind,entry,picker,!editing);
    if(kind==='products') refreshCardColor();
    for(const other of form.querySelectorAll(`[data-catalog-picker="${kind}"]`)) filterPicker(other);
    panel.hidden=true;
    picker.querySelector(editing?'[data-inline-edit]':'[data-inline-add]').focus();
    if(kind==='segments') scheduleCheck();
  }

  function stageSummary(row) {
    const type=stageField(row,'type');
    const typeLabel=type.selectedOptions[0]?.textContent||'Выберите тип';
    const label=stageField(row,'label').value.trim();
    const start=stageField(row,'start').value;
    const time=stageField(row,'time').value;
    row.querySelector('[data-stage-label]').textContent=label||typeLabel;
    const subtype=row.querySelector('[data-stage-summary-type]');
    subtype.textContent=typeLabel;
    subtype.hidden=!label||label===typeLabel;
    row.querySelector('[data-stage-date]').textContent=start?dateFormat.format(dateObj(start))+(time?' · '+time+' МСК':''):'Дата уточняется';
    row.querySelector('[data-stage-handle]').setAttribute('aria-label','Переместить этап «'+(label||typeLabel)+'»');
  }

  function refreshStageOrder(list) {
    const rows=stageRows(list);
    rows.forEach((row,index)=>{
      stageField(row,'position').value=index;
      row.querySelector('[data-stage-move="-1"]').disabled=index===0;
      row.querySelector('[data-stage-move="1"]').disabled=index===rows.length-1;
    });
  }

  function moveStage(row,index,keyboard=false) {
    const list=row.parentElement,rows=stageRows(list);
    if(index<0||index>=rows.length||rows.indexOf(row)===index) return;
    const rest=rows.filter(other=>other!==row);
    list.insertBefore(row,rest[index]||null);
    refreshStageOrder(list);
    const label=row.querySelector('[data-stage-label]').textContent;
    form.querySelector('[data-stage-announcement]').textContent=`${label}. Позиция ${index+1} из ${rows.length}.`;
    if(keyboard) row.querySelector('[data-stage-handle]').focus();
  }

  function markDrop() {
    drag?.target?.classList.remove('launch-stage-drop-before','launch-stage-drop-after');
    if(!drag) return;
    const over=document.elementFromPoint(drag.x,drag.y)?.closest(stageSelector);
    drag.target=over?.parentElement===drag.row.parentElement&&over!==drag.row?over:null;
    if(!drag.target) return;
    const rect=drag.target.getBoundingClientRect();
    drag.after=drag.y>=rect.top+rect.height/2;
    drag.target.classList.add(drag.after?'launch-stage-drop-after':'launch-stage-drop-before');
  }

  function scrollDuringDrag() {
    if(!drag?.moved) {scrollFrame=0;return;}
    const edge=54;
    const delta=drag.y<edge?-12:drag.y>window.innerHeight-edge?12:0;
    if(delta) {window.scrollBy(0,delta);markDrop();}
    scrollFrame=window.requestAnimationFrame(scrollDuringDrag);
  }

  function endDrag(event,drop) {
    if(!drag||drag.pointer!==event.pointerId) return;
    const {row,target,after}=drag;
    target?.classList.remove('launch-stage-drop-before','launch-stage-drop-after');
    row.classList.remove('launch-stage-dragging');
    drag=null;
    window.cancelAnimationFrame(scrollFrame);
    scrollFrame=0;
    if(drop&&target) {
      const rest=stageRows(row.parentElement).filter(other=>other!==row);
      moveStage(row,rest.indexOf(target)+(after?1:0));
    }
  }

  form?.addEventListener('pointerdown',event=>{
    const handle=event.target.closest('[data-stage-handle]');
    if(!handle||event.button!==0||drag) return;
    const row=handle.closest(stageSelector);
    drag={row,pointer:event.pointerId,x:event.clientX,y:event.clientY,startY:event.clientY,target:null,moved:false};
    handle.setPointerCapture(event.pointerId);
  });
  form?.addEventListener('pointermove',event=>{
    if(!drag||drag.pointer!==event.pointerId) return;
    drag.x=event.clientX;drag.y=event.clientY;
    if(!drag.moved&&Math.abs(drag.startY-drag.y)<5) return;
    drag.moved=true;
    drag.row.classList.add('launch-stage-dragging');
    markDrop();
    if(!scrollFrame) scrollFrame=window.requestAnimationFrame(scrollDuringDrag);
  });
  form?.addEventListener('pointerup',event=>endDrag(event,true));
  form?.addEventListener('pointercancel',event=>endDrag(event,false));
  form?.addEventListener('lostpointercapture',event=>endDrag(event,false));
  form?.addEventListener('keydown',event=>{
    const handle=event.target.closest('[data-stage-handle]');
    if(!handle||!['ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const row=handle.closest(stageSelector);
    const index=stageRows(row.parentElement).indexOf(row);
    moveStage(row,index+(event.key==='ArrowUp'?-1:1),true);
  });
  const stages=form?.querySelector('[data-rows="stage"] [data-row-list]');
  if(stages) {
    stageRows(stages).forEach(stageSummary);
    refreshStageOrder(stages);
  }

  async function checkAudiences() {
    const pending=new AbortController();
    request=pending;
    try {
      const url=new URL(form.getAttribute('action'),location.href);
      url.searchParams.set('check','1');
      const body=new URLSearchParams(new FormData(form));
      const response=await fetch(url,{method:'POST',body,signal:pending.signal});
      if(!response.ok||request!==pending) return;
      const result=await response.json();
      if(request!==pending) return;
      const warning=form.querySelector('[name=warningKey]');
      if(warning.value!==result.signature) form.querySelector('[name=warningComment]').value='';
      warning.value=result.signature;
      form.querySelector('[data-conflicts]').innerHTML=result.html;
      form.querySelector('[data-ack]').hidden=!result.signature;
    } catch (error) {
      if(error.name!=='AbortError') form.querySelector('[data-conflicts]').textContent='Предупреждения будут проверены при сохранении.';
    }
  }

  function scheduleCheck() {
    if(!form) return;
    window.clearTimeout(timer);
    request?.abort();
    timer=window.setTimeout(checkAudiences,300);
  }

  document.addEventListener('click',event=>{
    const marker=event.target.closest('[data-launch-marker]');
    if(marker) {showMarker(marker);return;}
    if(!markerPanel.contains(event.target)) closeMarker();
    const deleteOpen=event.target.closest('[data-delete-open]');
    if(deleteOpen) {deleteOpen.closest('.launch-card-panel').querySelector('[data-delete-dialog]').showModal();return;}
    if(event.target.closest('[data-delete-cancel]')) {event.target.closest('dialog').close();return;}
    const quick=event.target.closest('[data-inline-add],[data-inline-edit],[data-inline-apply],[data-inline-cancel]');
    if(quick) {
      const picker=quick.closest('[data-catalog-picker]');
      if(quick.hasAttribute('data-inline-apply')) applyInline(picker);
      else if(quick.hasAttribute('data-inline-cancel')) {
        const panel=picker.querySelector('[data-inline-panel]');
        const website=panel.querySelector('[data-inline-url]');
        if(website) website.value='';
        panel.hidden=true;
        picker.querySelector(panel.dataset.mode==='edit'?'[data-inline-edit]':'[data-inline-add]').focus();
      } else openInline(picker,quick.hasAttribute('data-inline-edit'));
      return;
    }
    const move=event.target.closest('button[data-stage-move]');
    if(move) {
      const row=move.closest(stageSelector);
      const index=stageRows(row.parentElement).indexOf(row);
      move.closest('details').open=false;
      moveStage(row,index+Number(move.dataset.stageMove),true);
      return;
    }
    const control=event.target.closest('button[data-add-row],button[data-remove-row]');
    if(!control) return;
    if(control.hasAttribute('data-remove-row')) {
      const row=control.closest('[data-row-set]');
      const group=row.closest('[data-rows]');
      const list=row.parentElement;
      row.remove();
      if(group.dataset.rows==='stage') refreshStageOrder(list);
      group.querySelector('[data-add-row]').focus();
      if(form?.contains(group)) scheduleCheck();
      return;
    }
    const group=control.closest('[data-rows]');
    const list=group.querySelector('[data-row-list]');
    const existing=[...list.querySelectorAll('[name]')].map(field=>Number(field.name.split('.')[1])).filter(Number.isInteger);
    const index=Math.max(-1,...existing)+1;
    const fragment=group.querySelector('template').content.cloneNode(true);
    for(const field of fragment.querySelectorAll('[name]')) field.name=field.name.replace('.INDEX.','.'+index+'.');
    if(control.dataset.stageType) fragment.querySelector('select').value=control.dataset.stageType;
    const stage=fragment.querySelector(stageSelector);
    if(stage) {
      stage.querySelector('[data-stage-editor]').open=true;
      stageSummary(stage);
    }
    const first=fragment.querySelector('select,input:not([type="hidden"])');
    wireDateFields(fragment);
    list.append(fragment);
    if(stage) refreshStageOrder(list);
    first.focus();
  });
  form?.addEventListener('input',event=>{
    const row=event.target.closest(stageSelector);
    if(row) stageSummary(row);
    if(event.target.matches('[data-picker-search]')) filterPicker(event.target.closest('[data-catalog-picker]'));
    if(event.target===form.elements.name) refreshCardColor();
  });
  form?.addEventListener('change',event=>{
    if(event.target===form.elements.product) refreshCardColor();
    if(event.target.matches('[data-inline-target]')) fillInline(event.target.closest('[data-catalog-picker]'),true);
    if(/^(?:priority$|excluded$|stage\.\d+\.(?:start|end)$)/.test(event.target.name||'')) scheduleCheck();
  });
  form?.addEventListener('keydown',event=>{
    if(event.key==='Enter'&&event.target.matches('[data-inline-panel] input')) {
      event.preventDefault();
      applyInline(event.target.closest('[data-catalog-picker]'));
    }
  });
})();
