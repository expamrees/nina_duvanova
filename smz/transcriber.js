{
  const root=document.querySelector('.transcriber');
  const form=root?.querySelector('[data-transcriber-upload]');
  const live=root?.querySelector('[data-transcriber-status]');

  if(form) {
    const picker=form.querySelector('input[type=file]');
    const zone=form.querySelector('[data-drop-zone]');
    const progress=form.querySelector('progress');
    const submit=form.querySelector('button');
    const status=form.querySelector('[data-upload-status]');
    const maxSize=Number(form.dataset.maxSize);
    const extensions=picker?.accept.split(',')||[];
    const staged=[];
    let selection=[],operation=crypto.randomUUID(),sending=false;

    function show(message) {
      status.textContent=message;
      status.hidden=!message;
    }

    function select(files) {
      staged.length=0;
      operation=crypto.randomUUID();
      const selected=Array.from(files);
      const selectionLimit=picker.multiple?10:1;
      const total=selected.reduce((sum,file)=>sum+file.size,0);
      const invalid=selected.some(file=>!file.size||!extensions.includes('.'+file.name.split('.').at(-1).toLowerCase()));
      if(selected.length>selectionLimit||total>maxSize||invalid) {
        picker.value='';
        selection=[];
        show(total>maxSize?'Общий размер файлов превышает 300 МиБ.':
          invalid?'Убедитесь, что файлы непустые и в одном из указанных форматов.':'Слишком много файлов.');
        return;
      }
      selection=selected;
      const size=total<1024?total+' Б':total<1048576?
        (total/1024).toLocaleString('ru-RU',{maximumFractionDigits:1})+' КиБ':
        (total/1048576).toLocaleString('ru-RU',{maximumFractionDigits:2})+' МиБ';
      show(selection.length?selection.map(file=>file.name).join(', ')+' · '+
        size:'');
    }

    picker?.addEventListener('change',()=>select(picker.files));
    zone?.addEventListener('dragover',event=>{
      event.preventDefault();
      if(!sending) zone.classList.add('is-over');
    });
    zone?.addEventListener('dragleave',()=>zone.classList.remove('is-over'));
    zone?.addEventListener('drop',event=>{
      event.preventDefault();
      zone.classList.remove('is-over');
      if(sending) return;
      picker.value='';
      select(event.dataTransfer.files);
    });
    const source=form.querySelector('[data-voicee-source]');
    const recognition=form.querySelector('[data-recognition]');
    const transform=form.querySelector('[data-text-transform]');
    const output=form.elements.namedItem('output_format');
    const postOptions=form.querySelectorAll('[data-post-options]');
    function showOptions() {
      if(recognition) recognition.hidden=Boolean(source?.value);
      if(transform) transform.hidden=output?.value!=='text';
      for(const fieldset of postOptions) {
        fieldset.hidden=!form.querySelector('[name=post_process][value='+fieldset.dataset.postOptions+']')?.checked;
      }
    }
    form.addEventListener('change',showOptions);
    showOptions();
    submit.disabled=false;

    function upload(file,index,total) {
      return new Promise((resolve,reject)=>{
        const request=new XMLHttpRequest();
        request.open('POST','/transcriber/upload/');
        request.setRequestHeader('Content-Type','application/octet-stream');
        request.setRequestHeader('X-Transcriber-Filename',encodeURIComponent(file.name));
        request.upload.addEventListener('progress',event=>{
          if(event.lengthComputable) progress.value=(index+event.loaded/event.total)/total*100;
        });
        request.addEventListener('error',()=>reject(new Error('Связь прервалась. Повторите отправку.')));
        request.addEventListener('load',()=>{
          if(request.status===201) resolve(request.responseText);
          else reject(new Error(request.status===413?'Файл превышает лимит загрузки.':
            request.getResponseHeader('Content-Type')?.startsWith('text/plain')&&request.responseText||'Не удалось загрузить файл.'));
        });
        request.send(file);
      });
    }

    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(sending) return;
      const values={media:{},transform:{},post_process:[]};
      const data=new FormData(form);
      for(const [name,value] of data) {
        if(!value) continue;
        const [section,type,field]=name.split('.');
        if(section==='media') {
          if(!form.querySelector('[data-post-options='+type+']')?.hidden) (values.media[type]??={})[field]=value;
        } else if(section==='transform') {
          if(!transform.hidden) values.transform[type]=value;
        } else if(section==='recognition') {
          if(!recognition.hidden) values[type]=value;
        } else if(section==='post_process') values.post_process.push(value);
        else if(!['source','imageReference'].includes(name)) values[name]=value;
      }
      if(values.post_process.length>8) {
        show('Выберите до восьми видов постобработки.');
        return;
      }
      sending=true;
      submit.disabled=true;
      if(picker) picker.disabled=true;
      const inputFiles=selection.slice();
      try {
        if(inputFiles.length>staged.length) {
          progress.value=staged.length/inputFiles.length*100;
          progress.hidden=false;
          show('Загружаем файлы…');
        }
        for(let index=staged.length;index<inputFiles.length;index++) {
          staged.push(await upload(inputFiles[index],index,inputFiles.length));
        }
        progress.hidden=true;
        show('Сохраняем заявку…');
        const response=await fetch('/transcriber/jobs/',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({id:operation,model:form.dataset.model,values,uploads:staged,
            source:data.get('source'),imageReference:data.get('imageReference')})
        });
        if(response.status!==202) {
          if(response.status===409) staged.length=0;
          const plain=response.headers.get('Content-Type')?.startsWith('text/plain');
          throw new Error(plain?await response.text():'Не удалось запустить обработку.');
        }
        window.location.assign('/transcriber/?job='+operation);
      } catch(error) {
        sending=false;
        submit.disabled=false;
        if(picker) picker.disabled=false;
        progress.hidden=true;
        show(error.message||'Повторите отправку.');
      }
    });
  }

  if(root) {
    root.addEventListener('submit',event=>{
      const message=event.target.dataset.confirmVoicee;
      if(message&&!window.confirm(message)) event.preventDefault();
    });

    root.addEventListener('click',async event=>{
      if(!event.target.closest('[data-copy-transcript]')) return;
      const transcript=root.querySelector('[data-transcript]');
      let message;
      try {
        await navigator.clipboard.writeText(transcript.textContent);
        message='Текст скопирован.';
      } catch {
        const range=document.createRange();
        range.selectNodeContents(transcript);
        const selection=window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        message='Текст выделен. Скопируйте его с помощью клавиатуры или меню.';
      }
      live.hidden=false;
      live.textContent=message;
    });

    const update=async ()=>{
      const current=root.querySelector('[data-transcriber-content]');
      if(current?.dataset.pending!=='true') return;
      try {
        const url=new URL(window.location.href);
        url.searchParams.set('fragment','1');
        const response=await fetch(url,{signal:AbortSignal.timeout(10000)});
        if(response.redirected||[401,403,404].includes(response.status)) {
          window.location.reload();
          return;
        }
        if(!response.ok) throw new Error();
        const fragment=new DOMParser().parseFromString(await response.text(),'text/html').querySelector('[data-transcriber-content]');
        if(!fragment) throw new Error();
        const active=document.activeElement;
        const link=active?.closest('a');
        if(current.outerHTML!==fragment.outerHTML) {
          current.replaceWith(fragment);
          if(link&&current.contains(link)) {
            Array.from(fragment.querySelectorAll('a')).find(candidate=>candidate.href===link.href)?.focus();
          }
          live.textContent=fragment.dataset.pending==='true'?'Статус обновлён.':'Обработка завершена.';
        } else {
          live.textContent='';
        }
        live.hidden=!live.textContent;
      } catch {
        live.hidden=false;
        live.textContent='Статус пока недоступен. Портал продолжит проверку.';
      }
      window.setTimeout(update,4500);
    };
    window.setTimeout(update,4500);
  }
}
