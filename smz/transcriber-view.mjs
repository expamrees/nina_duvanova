import {MAX_TRANSCRIBER_FILE,transcriberExtensions,transcriberNotice,transcriberPending,voiceeAssets,voiceeConfigured} from './transcriber.mjs';
import {mediaOptions,mediaPosts,models,postProcesses,textTransformers} from './voicee-formats.mjs';

const root='/transcriber/';
const statuses={queued:'В очереди',processing:'Обрабатывается',ready:'Готово',error:'Ошибка'};
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const dateFormat=new Intl.DateTimeFormat('ru-RU',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Moscow'});
const date=value=>'<time datetime="'+new Date(value).toISOString()+'">'+dateFormat.format(value)+'</time>';
const status=job=>'<span class="transcriber-status" data-status="'+job.status+'">'+statuses[job.status]+'</span>';
const jobLink=id=>root+'?job='+id;
const pageLink=(page,tool)=>root+'?tool='+tool+'&amp;page='+page;
const choices={
  json:'JSON с репликами',json2:'Расширенный JSON',text:'Текст',srt:'Субтитры SRT',lrc:'Текст с таймкодами LRC',
  basic:'Basic',premium:'Premium',auto:'Авто',fast:'Быстро',balanced:'Сбалансированно',accurate:'Точно',
  general:'Обычная',telephonic:'Телефон',meeting:'Встреча',surveillance:'Наблюдение',song:'Песня',
  studio:'Студия',news:'Новости',experimental:'Экспериментальный',bottom:'Снизу',top:'Сверху',
  center:'По центру',lower_third:'Нижняя треть',landscape:'Альбомный',portrait:'Вертикальный',
  photo:'Фото',cinematic:'Кино',illustration:'Иллюстрация',anime:'Аниме',three_d:'3D',minimal:'Минимализм',
  vector:'Вектор',vector_illustration:'Векторная иллюстрация',papercut:'Бумажная аппликация'
};
const opts=(entries,placeholder)=>'<option value="">'+escape(placeholder)+'</option>'+entries
  .map(([value,label])=>'<option value="'+escape(value)+'">'+escape(label)+'</option>').join('');

function fieldMarkup(field,prefix='') {
  const name=prefix+field.name;
  const attr=' name="'+name+'"';
  let control;
  if(field.type==='select'||field.type==='flag') {
    const options=field.options?.map(value=>[value,choices[value]||value])||[['true','Да'],['false','Нет']];
    control='<select'+attr+'>'+opts(options,'По умолчанию')+'</select>';
  } else if(['area','segments'].includes(field.type)) {
    control='<textarea'+attr+(field.max?' maxlength="'+field.max+'"':'')+'></textarea>';
  } else {
    control='<input type="'+field.type+'"'+attr+(field.max&&field.type!=='number'?' maxlength="'+field.max+'"':'')+
      (field.type==='number'?' min="'+field.min+'" max="'+field.max+'" step="1"':'')+
      (field.languages?' list="voicee-languages"':'')+'>';
  }
  return '<label>'+escape(field.label)+control+'</label>';
}

function sourceMarkup(model,records,selected) {
  if(!models[model].source||!records.length) return '';
  return '<label>Готовая расшифровка из моей истории<select data-voicee-source name="source">'+
    '<option value="">Выбрать расшифровку</option>'+records.map(record=>'<option value="'+record.id+'"'+
      (record.id===selected?' selected':'')+'>'+escape(record.name)+'</option>').join('')+'</select></label>';
}

function uploadMarkup(tool,sources,selected) {
  const model=models[tool],id='transcriber-file';
  const extensions=transcriberExtensions(model.file);
  const file=extensions.length?'<div class="transcriber-drop" data-drop-zone><label for="'+id+'">'+
    (model.multiple?'Выберите или перетащите изображения':'Выберите файл или перетащите его сюда')+'</label>'+
    '<input type="file" id="'+id+'" accept="'+extensions.join(',')+'" aria-describedby="transcriber-formats"'+
    (model.multiple?' multiple':'')+'><small id="transcriber-formats">'+
    extensions.map(extension=>extension.slice(1).toUpperCase()).join(', ')+' · до 300 МиБ всего</small></div>'+
    (model.multiple?'<label>Ссылки на фото, по одной на строку<textarea name="links" maxlength="40960"></textarea></label>':
      '<label>Или ссылка на файл<input name="links" type="url" maxlength="4096"></label>'):'';
  const imageOptions=sources.filter(record=>record.model==='image');
  const reference=model.imageReference&&imageOptions.length?
    '<label>Или готовое изображение для первого кадра<select name="imageReference">'+
      opts(imageOptions.map(record=>[record.id,record.name]),'Выбрать изображение')+'</select></label>':'';
  const lang=new Intl.DisplayNames(['ru'],{type:'language'});
  const languageList=(model.fields.find(field=>field.languages)||model.recognition?.[0])?.languages;
  const datalist=languageList?'<datalist id="voicee-languages">'+languageList.map(code=>'<option value="'+code+'">'+escape(lang.of(code))+'</option>').join('')+'</datalist>':'';
  const recognition=model.recognition?'<details data-recognition><summary>Настройки распознавания</summary><div class="grid">'+
    model.recognition.map(field=>fieldMarkup(field,'recognition.')).join('')+'</div></details>':'';
  const fieldset=tool==='transcribe'?'<details><summary>Постобработка записи</summary>'+
    '<p class="muted">Можно выбрать до восьми результатов за запрос.</p><div class="transcriber-posts">'+
    Object.entries(postProcesses).map(([type,label])=>'<label><input type="checkbox" name="post_process" value="'+type+'"> '+escape(label)+'</label>').join('')+
    '</div><div class="grid">'+model.fields.slice(1).map(field=>fieldMarkup(field)).join('')+'</div>'+
    Object.entries(mediaOptions).map(([type,fields])=>'<fieldset data-post-options="'+type+'" hidden><legend>'+escape(postProcesses[type])+
      '</legend><div class="grid">'+fields.map(field=>fieldMarkup(field,'media.'+type+'.')).join('')+'</div></fieldset>').join('')+'</details>'+
    '<details data-text-transform hidden><summary>Оформление текста</summary><div class="grid">'+
    textTransformers.map(field=>fieldMarkup(field,'transform.')).join('')+'</div></details>':'';
  const mainFields=tool==='transcribe'?model.fields.slice(0,1):model.fields;
  return '<section class="card transcriber-upload" aria-labelledby="transcriber-upload-title">'+
    '<h2 id="transcriber-upload-title">'+escape(model.title)+'</h2>'+
    (voiceeConfigured()?'<form data-transcriber-upload data-model="'+tool+'" data-max-size="'+MAX_TRANSCRIBER_FILE+'">'+
      file+'<div class="fields">'+reference+sourceMarkup(tool,sources.filter(record=>record.model==='transcribe'),selected)+
      '<div class="grid">'+mainFields.map(field=>fieldMarkup(field)).join('')+'</div></div>'+
      datalist+recognition+fieldset+
      '<p class="muted">'+(tool==='transcribe'?'Voicee списывает стоимость распознавания с общего баланса. Постобработки готовой записи не требуют повторной оплаты распознавания.':
        'Voicee спишет стоимость обработки с общего баланса команды.')+'</p>'+
      '<div class="row"><button disabled>'+(tool==='transcribe'?'Расшифровать':'Запустить обработку')+
      '</button><progress aria-label="Загрузка файлов" max="100" hidden></progress></div>'+
      '<p data-upload-status role="status" hidden></p><noscript><p>Для отправки включите JavaScript.</p></noscript></form>':
      '<p class="notice">Voicee ещё не подключён. Обратитесь к администратору.</p>')+'</section>';
}

export function transcriberHistoryMarkup({jobs,hasMore},page,tool) {
  const entries=jobs.map(job=>'<li><div><a href="'+jobLink(job.id)+'">'+escape(job.name)+'</a>'+
    '<div class="muted">'+escape(models[job.model].title)+' · '+date(job.created)+'</div></div>'+status(job)+'</li>').join('');
  return '<section class="card" data-transcriber-content data-pending="'+jobs.some(transcriberPending)+'" aria-labelledby="transcriber-history-title">'+
    '<h2 id="transcriber-history-title">Мои обработки</h2>'+
    (entries?'<ul class="transcriber-history">'+entries+'</ul>':'<p class="muted">Здесь появятся ваши расшифровки и другие результаты.</p>')+
    (page>1||hasMore?'<div class="row transcriber-pagination" aria-label="Страницы истории">'+
      (page>1?'<a href="'+pageLink(page-1,tool)+'">Предыдущая</a>':'')+
      (hasMore?'<a href="'+pageLink(page+1,tool)+'">Следующая</a>':'')+'</div>':'')+'</section>';
}

const dl=(job,part,label)=>'<a class="button secondary" href="'+root+'download/'+job.id+'/?part='+part+'">'+label+'</a>';
const action=(job,action,body,label,confirm='')=>'<form method="post" action="'+root+action+'/'+job.id+'/"'+
  (confirm?' data-confirm-voicee="'+escape(confirm)+'"':'')+'>'+body+'<button class="secondary">'+label+'</button></form>';

function resultMarkup(job) {
  if(job.status!=='ready') return '';
  const assets=voiceeAssets(job);
  const labels=job.output?.transcript?.segments??job.output?.segments;
  const speakers=[...new Set((Array.isArray(labels)?labels:[]).flatMap(segment=>
    typeof segment?.speaker==='string'||typeof segment?.speaker==='number'?[String(segment.speaker)]:[]))];
  const memory=job.model==='transcribe'?'<details class="transcriber-speakers"><summary>Назвать спикера</summary>'+
    '<p class="muted">Если Voicee сохранит голос, имя сможет появляться в будущих обработках команды.</p>'+
    action(job,'speaker','<div class="grid"><label>Метка спикера<input name="speaker" list="voicee-speaker-labels" required maxlength="120"></label>'+
      '<label>Имя<input name="name" required maxlength="120"></label></div>'+
      '<datalist id="voicee-speaker-labels">'+speakers.map(label=>'<option value="'+escape(label)+'"></option>').join('')+'</datalist>',
      'Сохранить имя','Voicee может сохранить голос этого человека в общей памяти команды. Продолжить?')+'</details>':'';
  const post=Object.entries(job.output?.results||{}).filter(([type])=>Object.hasOwn(postProcesses,type)&&!mediaPosts.includes(type)).map(([type,value])=>{
    const str=typeof value==='string'?value:Object.entries(value||{}).map(([label,name])=>label+' — '+(name||'Имя не задано')).join('\n');
    return '<section class="transcriber-extra"><h3>'+escape(postProcesses[type])+'</h3>'+
      (str?dl(job,type,type==='translated_subtitles'?'Скачать SRT':'Скачать результат')+
        '<pre class="transcriber-text">'+escape(str)+'</pre>':'<p class="muted">Voicee не вернул текст для этой обработки.</p>')+'</section>';
  }).join('');
  const media=assets.map(asset=>'<li><a href="'+root+'media/'+job.id+'/'+asset.id+'/" target="_blank" rel="noopener noreferrer">'+
    escape(asset.type?postProcesses[asset.type]:'Открыть файл')+(asset.time?' · '+asset.time:'')+'</a>'+
    (asset.caption?'<div class="muted">'+escape(asset.caption)+'</div>':'')+'</li>').join('');
  return (job.transcript?'<pre class="transcriber-text" data-transcript>'+escape(job.transcript)+'</pre>':'')+
    (media?'<section class="transcriber-extra"><h3>Медиафайлы</h3><ul>'+media+'</ul></section>':'')+post+memory;
}

export function transcriberJobMarkup(job,notice='') {
  const pending=transcriberPending(job);
  const note=transcriberNotice(job.notice);
  const format=job.input.output_format||'json';
  return '<article class="card transcriber-result" data-transcriber-content data-pending="'+pending+'">'+
    '<p class="muted">'+escape(models[job.model].title)+'</p><h2>'+escape(job.name)+'</h2>'+
    '<div class="row">'+status(job)+date(job.created)+'</div>'+
    (note||notice?'<p class="notice transcriber-note">'+escape(notice||note)+'</p>':'')+
    (pending?'<p class="muted">Результат появится здесь автоматически. Эту вкладку можно закрыть.</p>'+
      (job.cancellation?'<p class="muted">Отмена запрошена.</p>':
        action(job,'cancel','','Отменить обработку','Отправить запрос на отмену Voicee?')):
      '<div class="row transcriber-actions">'+
      (job.status==='ready'&&job.transcript?'<button class="secondary" type="button" data-copy-transcript>Копировать текст</button>'+
        dl(job,'txt','Скачать TXT')+(format==='text'?'':dl(job,'transcript','Скачать '+escape(format.toUpperCase())))+
        '<a class="button secondary" href="'+root+'?tool=transcribe&amp;source='+job.id+'">Постобработка</a>':'')+
      action(job,'delete','','Удалить','Удалить результат из личной истории?')+'</div>')+
    resultMarkup(job)+'</article>';
}

export function transcriberMarkup(content,{tool='transcribe',detail=false,sources=[],selected='',admin=false}={}) {
  const navigation='<nav aria-label="Инструменты Voicee">'+Object.entries(models).map(([key,model])=>
    '<a href="'+root+'?tool='+key+'"'+(!detail&&tool===key?' aria-current="page"':'')+'>'+escape(model.title)+'</a>').join('')+
    (admin?'<a href="'+root+'?tool=account"'+(tool==='account'?' aria-current="page"':'')+'>Баланс и голоса</a>'+
      '<a href="'+root+'?tool=team"'+(tool==='team'?' aria-current="page"':'')+'>История команды</a>':'')+'</nav>';
  return '<div class="transcriber"><h1>Транскрибатор</h1>'+
    navigation+(detail?'<p><a href="'+root+(tool==='team'?'?tool=team':'')+'">← '+(tool==='team'?'История команды':'Мои обработки')+
      '</a></p>':['account','team'].includes(tool)?'':uploadMarkup(tool,sources,selected))+
    '<p role="status" data-transcriber-status hidden></p>'+content+'</div>';
}

const minutes=value=>value==null?'—':(value/60).toLocaleString('ru-RU',{maximumFractionDigits:2});
export function transcriberTeamMarkup({jobs,hasMore,totals},people,owner,page) {
  const person=id=>people.find(entry=>entry.id===id)?.name||'Удалённый пользователь';
  const summary=totals.map(row=>'<tr><td>'+escape(person(row.owner))+'</td><td>'+row.total+'</td><td>'+
    row.completed+'</td><td>'+minutes(row.speech_end)+'</td><td>'+row.measured+'</td></tr>').join('');
  const rows=jobs.map(job=>'<tr><td>'+date(job.created)+'</td><td>'+escape(person(job.owner))+'</td><td>'+
    '<a href="'+root+'?tool=team&amp;job='+job.id+'">'+escape(job.name)+'</a></td><td>'+status(job)+'</td></tr>').join('');
  const link=page=>root+'?tool=team&amp;owner='+encodeURIComponent(owner)+'&amp;page='+page;
  return '<section class="card"><h2>История транскрибаций команды</h2>'+
    '<p class="muted">Voicee показывает баланс по общему ключу. Минуты здесь рассчитаны до последнего таймкода каждой записи с доступной разметкой. Постобработки готовых записей в минуты не входят.</p>'+
    '<form class="row" method="get" action="'+root+'"><input type="hidden" name="tool" value="team">'+
    '<label>Сотрудник<select name="owner"><option value="">Вся команда</option>'+
    people.map(user=>'<option value="'+escape(user.id)+'"'+(user.id===owner?' selected':'')+'>'+escape(user.name)+'</option>').join('')+
    '</select></label><button>Показать</button></form>'+
    (summary?'<div class="table"><table><thead><tr><th>Сотрудник</th><th>Всего заявок</th><th>Готово</th><th>Минуты по таймкодам</th><th>Записей с таймкодами</th></tr></thead><tbody>'+
      summary+'</tbody></table></div>':'<p>Транскрибаций пока нет.</p>')+'</section>'+
    (rows?'<section class="card"><h2>Записи</h2><div class="table"><table><thead><tr><th>Дата</th><th>Сотрудник</th><th>Запись</th><th>Статус</th></tr></thead><tbody>'+
      rows+'</tbody></table></div><div class="row transcriber-pagination">'+
      (page>1?'<a href="'+link(page-1)+'">Предыдущая</a>':'')+(hasMore?'<a href="'+link(page+1)+'">Следующая</a>':'')+'</div></section>':'');
}

export function transcriberTeamJobMarkup(job,person) {
  return '<article class="card transcriber-result"><h2>'+escape(job.name)+'</h2><div class="row">'+
    escape(person||'Удалённый пользователь')+' · '+date(job.created)+status(job)+'</div>'+
    (job.transcript?'<pre class="transcriber-text">'+escape(job.transcript)+'</pre>':'')+'</article>';
}

export function voiceeAccountMarkup(balance,profiles,notice='') {
  const format=new Intl.NumberFormat('ru-RU');
  const available=balance&&typeof balance.balance_tokens==='number'?'Остаток Voicee: '+format.format(balance.balance_tokens):
    balance&&typeof balance.spent_tokens_this_month==='number'?'Расход Voicee за месяц: '+format.format(balance.spent_tokens_this_month):'';
  const roster=Array.isArray(profiles)?profiles:[];
  return '<section class="card"><h2>Баланс Voicee</h2>'+
    (notice?'<p class="notice">'+escape(notice)+'</p>':'')+
    (available?'<p>'+escape(available)+' единиц Voicee.</p>':'')+'</section>'+
    '<section class="card"><h2>Память голосов команды</h2>'+
    '<p class="muted">После удаления Voicee перестанет узнавать голос в новых обработках. Готовые результаты сохранят имена.</p>'+
    (roster.length?'<ul class="transcriber-history">'+roster.filter(profile=>/^[\w.:-]{1,250}$/.test(profile.id)).map(profile=>
      '<li><div><strong>'+escape(profile.name)+'</strong><div class="muted">Образцов: '+escape(profile.samples)+'</div></div>'+
      '<form method="post" action="'+root+'forget/" data-confirm-voicee="Удалить этот голос из памяти Voicee?">'+
      '<input type="hidden" name="profile" value="'+escape(profile.id)+'"><button class="secondary">Забыть голос</button></form></li>').join('')+
      '</ul>':notice?'':'<p>Сохранённых голосов пока нет.</p>')+'</section>';
}
