const text=(name,label,max=255,extra={})=>({name,label,type:'text',max,...extra});
const area=(name,label,max)=>({...text(name,label,max),type:'area'});
const select=(name,label,options)=>({name,label,type:'select',options});
const number=(name,label,min,max=Number.MAX_SAFE_INTEGER)=>({name,label,type:'number',min,max});
const flag=(name,label)=>({name,label,type:'flag'});
const languages='af sq am ar hy as az ba eu be bn bs br bg yue ca zh hr cs da nl en et fo fi fr gl ka de el gu ht ha haw he hi hu is id it ja jw kn kk km ko lo la lv ln lt lb mk mg ms ml mt mi mr mn my ne no nn oc ps fa pl pt pa ro ru sa sr sn sd si sk sl so es su sw sv tl tg ta tt te th bo tr tk uk ur uz vi cy yi yo'.split(' ');
const language=(name,label)=>({...text(name,label,80),languages});
const target=language('target_language','Язык результата');
const ratio=options=>select('aspect_ratio','Пропорции кадра',options);
const style=options=>select('style','Стиль',options);
const voice=text('voice','Название голоса из каталога');
const position=select('position','Расположение субтитров',['bottom','top','center','lower_third']);
const color={...text('color','Цвет текста в формате #RRGGBB',7),pattern:/^#[0-9a-f]{6}$/i};
const subtitlesStyle=[position,color,flag('oneword','По одному слову'),flag('karaoke','Подсвечивать текущее слово')];
const generationPrompt=area('prompt','Описание результата',4000);
const sourceOptions=[target,area('custom_prompt','Свой запрос к расшифровке',8192)];
const recognition=[
  language('language','Язык записи'),number('speakers','Ожидаемое число спикеров',1),
  select('domain','Тип записи',['auto','general','telephonic','meeting','surveillance','song','studio','news','experimental']),
  select('efficiency','Скорость и точность',['fast','balanced','accurate']),flag('multilingual','Несколько языков в записи'),
  area('prompt','Подсказка для распознавания',8192),area('hotwords','Ключевые слова через запятую',8192)
];

export const models={
  transcribe:{title:'Транскрибация',file:'audio',source:true,fields:[
    select('output_format','Формат транскрипта',['json','json2','text','srt','lrc']),
    ...sourceOptions
  ],recognition},
  dub:{title:'Переозвучка видео',file:'video',source:true,fields:[
    target,select('quality','Качество',['basic','premium']),voice,select('tts_engine','Движок озвучки',['basic']),
    flag('burn_subtitles','Встроить субтитры в видео'),...subtitlesStyle
  ]},
  synthesize:{title:'Озвучка текста',source:true,fields:[
    area('text','Текст для озвучки',100000),target,voice,text('tts_engine','Движок озвучки'),
    select('audio_format','Формат аудио',['m4a','opus'])
  ]},
  sing:{title:'Создание песни',fields:[
    area('prompt','Тема или текст песни',100000),text('style','Музыкальный стиль',500),
    number('duration_limit','Максимальная длительность в секундах, 0 — авто',0,300)
  ]},
  image:{title:'Создание изображения',file:'input_images',multiple:true,source:true,fields:[
    generationPrompt,ratio(['auto','1:1','16:9','9:16']),flag('hd','HD'),
    style(['auto','photo','illustration','minimal','vector','vector_illustration','anime','three_d','papercut'])
  ]},
  video:{title:'Создание видео',file:'image',source:true,imageReference:true,fields:[
    generationPrompt,ratio(['auto','16:9','9:16','21:9','1:1','4:3','3:4']),
    number('duration_seconds','Длительность в секундах',5,30),flag('hd','HD'),
    style(['auto','photo','cinematic','illustration','anime','three_d','minimal','vector']),
    {...text('last_frame','HTTPS-ссылка на последний кадр',4096),type:'url'}
  ]}
};

export const postProcesses={
  summary:'Краткое содержание',gist:'Суть в одном абзаце',detailed:'Подробный пересказ',
  meeting_minutes:'Протокол встречи',lecture_notes:'Конспект лекции',simple:'Простое объяснение',
  key_facts:'Ключевые факты',action_items:'Задачи и дальнейшие действия',chapters:'Тематические таймкоды',
  blog_post:'Пост для блога',article:'Статья',quiz:'Викторина',customer_insights:'Потребности клиентов',
  clean_up:'Отредактированный транскрипт',translation:'Перевод',translated_subtitles:'Переведённые субтитры',
  custom:'Свой запрос',speaker_names:'Узнавание спикеров',slides:'Слайды из видео',
  subtitles_video:'Видео с субтитрами',karaoke:'Видео караоке',montage:'Монтаж',
  vocal_removal:'Минусовка',voice_cleanup:'Очистка голоса от шума',vocal_extract:'Выделение голоса'
};

export const mediaOptions={
  subtitles_video:[...subtitlesStyle,area('subtitles','Свои субтитры SRT или ASS',1024*1024)],
  karaoke:[position,color,select('frame','Кадр',['landscape','portrait'])],
  montage:[{name:'segments',label:'Отрезки в секундах, по одному на строку (например, 12.5–45)',type:'segments'},
    flag('burn_subtitles','Встроить субтитры'),...subtitlesStyle]
};
export const mediaPosts=['slides','subtitles_video','karaoke','montage','vocal_removal','voice_cleanup','vocal_extract'];
export const textTransformers=[flag('speakers','Метки спикеров'),flag('timestamps','Таймкоды'),flag('pauses','Паузы')];

export class VoiceeInputError extends Error {
  constructor(message,status=422) {super(message);this.status=status;}
}
const fail=message=>{throw new VoiceeInputError(message);};

export function publicMediaUrl(value,httpsOnly=false) {
  try {
    const url=new URL(value);
    if(url.protocol!=='https:'&&(httpsOnly||url.protocol!=='http:')) return '';
    const host=url.hostname.toLowerCase().replace(/\.$/,'');
    if(url.username||url.password||!host.includes('.')||!/[a-z]/.test(host)||/\.(?:local|internal|localhost|test|invalid)$/.test(host)) return '';
    return url.href;
  } catch {return '';}
}

function fieldValue(field,value) {
  if(value===undefined||value===null||value==='') return undefined;
  const invalid=()=>fail('Проверьте поле «'+field.label+'».');
  if(field.type==='number') {
    const parsed=Number(value);
    if(!['number','string'].includes(typeof value)||!Number.isSafeInteger(parsed)||parsed<field.min||parsed>field.max) invalid();
    return parsed;
  }
  if(field.type==='flag') {
    if(value===true||value==='true') return true;
    if(value===false||value==='false') return false;
    invalid();
  }
  if(field.type==='segments') {
    if(typeof value!=='string') invalid();
    const segments=value.trim().split(/\r?\n/).filter(line=>line.trim()).map(line=>{
      const match=line.match(/^\s*(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)\s*$/);
      if(!match) invalid();
      const start=Number(match[1].replace(',','.')),end=Number(match[2].replace(',','.'));
      if(!Number.isFinite(end)||!Number.isFinite(start)||end-start<1) invalid();
      return {start,end};
    });
    if(segments.length<1||segments.length>50) invalid();
    return segments;
  }
  if(typeof value!=='string') invalid();
  const result=value.trim();
  if(!result) return undefined;
  if(field.options&&!field.options.includes(result)||field.max&&result.length>field.max||field.pattern&&!field.pattern.test(result)) invalid();
  if(field.name==='subtitles'&&Buffer.byteLength(result)>1024*1024) invalid();
  if(field.type==='url') return publicMediaUrl(result,true)||invalid();
  return result;
}

const fields=(list,values)=>Object.fromEntries(list.flatMap(field=>{
  const value=fieldValue(field,values?.[field.name]);
  return value===undefined?[]:[[field.name,value]];
}));

export function modelInput(model,values,{files=[],source,imageReference}={}) {
  if(!Object.hasOwn(models,model)||!values||typeof values!=='object'||Array.isArray(values)) fail('Выберите инструмент Voicee.');
  const spec=models[model],input=fields(spec.fields,values);
  if(source) input.source_prediction=source;
  const links=typeof values.links==='string'?values.links.trim().split(/\s+/).filter(Boolean):[];
  if(links.length&&!spec.file) fail('Этот инструмент принимает текст или готовую запись.');
  if(links.length>10||files.length+links.length>10) fail('Можно приложить до 10 изображений.');
  const urls=links.map(link=>publicMediaUrl(link,['image','video'].includes(model))||fail('Проверьте ссылки на файлы.'));
  if(spec.multiple&&urls.length) input.input_images=urls;
  if(spec.file&&!spec.multiple) {
    if(urls.length+files.length+Number(Boolean(imageReference))>1) fail('Выберите один источник файла.');
    if(urls[0]||imageReference) input[spec.file]=urls[0]||imageReference;
  }
  if(['transcribe','dub'].includes(model)&&Number(Boolean(source))+files.length+urls.length!==1) fail('Выберите файл, ссылку или готовую запись.');
  if(model==='transcribe') {
    if(!source) Object.assign(input,fields(recognition,values));
    input.output_format||='json';
    const requested=values.post_process??[];
    if(!Array.isArray(requested)||requested.length>8||new Set(requested).size!==requested.length||
      !requested.every(type=>typeof type==='string'&&Object.hasOwn(postProcesses,type))) fail('Выберите до восьми видов постобработки.');
    if(requested.length) input.post_process=requested;
    if(requested.includes('custom')&&!input.custom_prompt) fail('Введите свой запрос к расшифровке.');
    if(requested.some(type=>['translation','translated_subtitles'].includes(type))&&!input.target_language) fail('Выберите язык перевода.');
    const options=Object.fromEntries(requested.filter(type=>Object.hasOwn(mediaOptions,type)).flatMap(type=>{
      const entry=fields(mediaOptions[type],values.media?.[type]);
      if(type==='montage'&&!entry.segments) fail('Укажите отрезки для монтажа.');
      if(entry.subtitles&&Object.keys(entry).some(name=>!['subtitles','color'].includes(name))) fail('Со своими субтитрами можно настроить только цвет текста.');
      return Object.keys(entry).length?[[type,entry]]:[];
    }));
    if(Object.keys(options).length) input.post_process_options=options;
  }
  if(model==='dub') {
    if(!input.target_language) fail('Укажите язык переозвучки.');
    if(input.quality==='premium'&&Object.keys(input).some(name=>[
      'voice','tts_engine','burn_subtitles','position','color','oneword','karaoke'
    ].includes(name))) fail('Для качества Premium оставьте настройки голоса и субтитров по умолчанию.');
  }
  if(model==='synthesize'&&Number(Boolean(input.text))+Number(Boolean(source))!==1) fail('Введите текст или выберите готовую расшифровку.');
  if(model==='sing'&&!input.prompt) fail('Введите тему или текст песни.');
  if(model==='image') {
    if((!input.prompt&&!source)||(files.length+urls.length>0&&!input.prompt)) fail('Добавьте описание изображения.');
    if(['vector','vector_illustration'].includes(input.style)&&files.length+urls.length>1) fail('Для векторного изображения можно прикрепить одно фото.');
  }
  if(model==='video') {
    const firstFrame=input.image||files.length;
    if(!input.prompt&&!source&&!firstFrame) fail('Добавьте описание, расшифровку или первый кадр.');
    if(input.last_frame&&!firstFrame) fail('Чтобы задать последний кадр, укажите первый.');
  }
  const transform=input.output_format==='text'?fields(textTransformers,values.transform):{};
  return {input,transform};
}
