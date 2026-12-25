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
      group.hidden=!(k==='all'||group.dataset.group===k||k==='remaining'&&group.dataset.group!=='paid');
      if(!group.hidden&&expand)group.open=k!=='all'||group.dataset.group!=='paid';
    }
  }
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
      for(const section of container.querySelectorAll('details[data-group],details.pay-extra')){
        const selector=section.dataset.group?'[data-group="'+section.dataset.group+'"]':'.pay-extra';
        content.querySelector(selector).open=section.open;
      }
      container.replaceChildren(...content.childNodes);
      dirty.clear();
      show(filter,false);
      window.scrollTo(0,scroll);
      notify(({prepare:'Платёжка сформирована. Сумма остаётся к оплате.',undo:'Платёжка возвращена в очередь.',pay:'Оплата подтверждена.',bulk:'Оплаты подтверждены.'})[f.dataset.stageForm]);
    }catch{
      notify('Не удалось подтвердить результат. Обновите план и проверьте статус перед повторной отметкой.',true);
    }finally{
      busy=false;container.inert=false;container.removeAttribute('aria-busy');
    }
  });
})();
