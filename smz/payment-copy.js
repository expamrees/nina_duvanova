const button = document.querySelector('[data-copy-payment]');
button?.addEventListener('click', async () => {
  const field = document.getElementById('payment-purpose');
  try {
    await navigator.clipboard.writeText(field.value);
    document.getElementById('payment-copy-status').textContent = 'Назначение скопировано.';
  } catch {
    field.select();
    document.getElementById('payment-copy-status').textContent = 'Текст выделен. Нажмите Ctrl+C или ⌘C.';
  }
});

;(()=>{
  const feedback=document.getElementById('pay-feedback');
  if(!feedback)return;
  let busy=false,filter='all';
  const dirty=new Set();
  let messageTimer;
  const notify=(text,bad=false)=>{
    clearTimeout(messageTimer);
    messageTimer=setTimeout(()=>{feedback.textContent=''},bad?12000:4500);
    feedback.textContent=text;
    feedback.classList.toggle('pay-error',bad);
  };
  function show(k,expand=true){
    filter=k;
    document.querySelectorAll('.pay-board [data-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.filter===k)));
    for(const group of document.querySelectorAll('.pay-board [data-group]')){
      group.hidden=!(k==='all'||group.dataset.group===k||k==='remaining'&&!['paid','guests','attention'].includes(group.dataset.group));
      if(!group.hidden&&expand)group.open=k!=='all'||!['paid','guests'].includes(group.dataset.group);
    }
  }
  const options=['[data-pay-search]','[data-pay-kind]','[data-pay-sort]'];
  function refine(){
    const board=document.querySelector('.pay-board');
    if(!board)return;
    const [search,kind,sort]=options.map(q=>board.querySelector(q).value);
    for(const section of board.querySelectorAll('[data-group]')){
      const name=r=>r.querySelector('strong').textContent.toLocaleLowerCase('ru');
      const list=[...section.querySelectorAll('.pay-line')];
      for(const row of list.sort((a,b)=>name(a).localeCompare(name(b),'ru')*(sort==='desc'?-1:1))){
        row.hidden=!!(kind&&kind!==row.dataset.kind)||!name(row).includes(search.trim().toLocaleLowerCase('ru'));
        section.append(row);
      }
      const bulk=section.querySelector('[data-stage-form="bulk"]')?.closest('details');
      if(bulk)bulk.hidden=!!(search||kind);
    }
  }
  function refresh(content){
    const container=document.getElementById('pay-content');
    for(const q of options)content.querySelector(q).value=container.querySelector(q).value;
    for(const section of container.querySelectorAll('details[data-group],details.pay-extra')){
      const selector=section.dataset.group?'[data-group="'+section.dataset.group+'"]':'.pay-extra';
      content.querySelector(selector).open=section.open;
    }
    container.replaceChildren(...content.childNodes);
    dirty.clear();
    show(filter,false);
    refine();
  }
  const clean=()=>!busy&&!document.hidden&&![...dirty].some(f=>f.isConnected)&&
    !document.querySelector('.pay-line details[open],.pay-board form:focus-within,.pay-board input:focus,.pay-extra[open],.pay-board details details[open]');
  let polling=false;
  setInterval(async()=>{
    if(!clean()||polling)return;
    const before=document.querySelector('.pay-board');
    if(!before)return;
    polling=true;
    try{
      const res=await fetch(location.href,{cache:'no-store',signal:AbortSignal.timeout(12000)});
      if(!res.ok)return;
      const doc=new DOMParser().parseFromString(await res.text(),'text/html');
      const next=doc.querySelector('#pay-content');
      const versions=el=>[...el.querySelectorAll('.pay-line[data-kind="expert"]')].map(r=>JSON.stringify([r.dataset.row,r.closest('[data-group]').dataset.group,r.querySelector('[data-expert-attention]')?.textContent])).sort().join();
      if(clean()&&before.isConnected&&next?.querySelector('.pay-board')?.dataset.period===before.dataset.period&&versions(before)!==versions(next)){
        refresh(next);
        notify('Очередь выплат экспертам обновлена');
      }
    }catch{/* Retry on next refresh. */}finally{polling=false}
  },45000);
  document.addEventListener('input',e=>{if(e.target.matches(options.join(',')))refine()});
  document.addEventListener('click',e=>{
    const button=e.target.closest('.pay-board [data-filter]');
    if(button)show(button.dataset.filter===filter?'all':button.dataset.filter);
  });
  document.addEventListener('input',e=>{
    const f=e.target.form;
    if(f?.closest('#pay-content')&&e.target.name!=='ready')dirty.add(f);
  });
  document.addEventListener('change',e=>{
    if(e.target.matches('.pay-tick input')&&e.target.checked){
      const f=e.target.form;
      if(f.reportValidity())f.requestSubmit();
      else e.target.checked=false;
    }
  });
  document.addEventListener('submit',async e=>{
    const f=e.target;
    if(!f.dataset.stageForm)return;
    e.preventDefault();
    const box=f.querySelector('.pay-tick input');
    if(box)box.checked=false;
    if(busy)return;
    if([...dirty].some(other=>other!==f&&other.isConnected)&&!confirm('В других формах есть несохранённые данные. После обновления списка они исчезнут. Продолжить?'))return;
    const container=document.getElementById('pay-content');
    const period=container.querySelector('.pay-board').dataset.period;
    const data=new FormData(f);
    if(box)data.set('ready','on');
    if([...data.values()].reduce((s,v)=>s+(v.size||0),0)>8*1024*1024){
      notify('Общий размер файлов превышает 8 МБ. Отметьте эти выплаты по одной.',true);return;
    }
    busy=true;
    container.inert=true;
    container.setAttribute('aria-busy','true');
    const scroll=window.scrollY;
    notify('Сохраняем изменения…');
    try{
      const response=await fetch(f.getAttribute('action'),{method:'POST',body:data,headers:{'X-Plan-Action':'1'},signal:AbortSignal.timeout(30000)});
      if(!response.ok&&response.headers.get('content-type')?.startsWith('text/plain')){
        notify(await response.text(),true);return;
      }
      if(!response.ok||!response.redirected)throw Error();
      const page=new DOMParser().parseFromString(await response.text(),'text/html');
      const content=page.getElementById('pay-content');
      if(content?.querySelector('.pay-board')?.dataset.period!==period)throw Error();
      refresh(content);
      window.scrollTo(0,scroll);
      notify(({prepare:'Платёжка сформирована. Сумма остаётся к оплате.',undo:'Платёжка возвращена в очередь.',pay:'Оплата подтверждена.',bulk:'Оплаты подтверждены.'})[f.dataset.stageForm]);
    }catch{
      notify('Не удалось подтвердить результат. Обновите план и проверьте статус перед повторной отметкой.',true);
    }finally{
      busy=false;container.inert=false;container.removeAttribute('aria-busy');
    }
  });
})();
