import {createHmac,randomUUID,timingSafeEqual} from 'node:crypto';
import {createReadStream,createWriteStream,mkdirSync,readFileSync} from 'node:fs';
import {open,readdir,stat,unlink} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {db} from './store.mjs';
import {mediaPosts,modelInput,models,publicMediaUrl,VoiceeInputError} from './voicee-formats.mjs';

const VOICEE='https://api.voicee.ru/v1/replicate/v1';
const DAY=86400000;
const UPLOAD_TIMEOUT=10*60000;
const POLL_TIMEOUT=15000;
const RETRY_WINDOW=3600000;
const PAGE_SIZE=25;
export const MAX_TRANSCRIBER_FILE=300*1024*1024;
export const operationId=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const audio={mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',ogg:'audio/ogg',opus:'audio/ogg',flac:'audio/flac',aac:'audio/aac'};
const video={mp4:'video/mp4',webm:'video/webm',mov:'video/quicktime',mkv:'video/x-matroska',avi:'video/x-msvideo'};
const image={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif'};
const formats={...audio,...video,...image};
const uploadFormats={audio:{...audio,...video},video,image,input_images:image};
export const transcriberExtensions=field=>Object.keys(uploadFormats[field]||{}).map(extension=>'.'+extension);
const spool=resolve(process.env.SMZ_DATA_DIR||'data','transcriber-uploads');
function key() {
  const value=process.env.VOICEE_API_KEY?.trim();
  if(value) return value;
  const file=process.env.VOICEE_API_KEY_FILE||resolve(process.env.SMZ_DATA_DIR||'data','voicee-api-key');
  try {return readFileSync(file,'utf8').trim();}
  catch {return '';}
}
export const voiceeConfigured=()=>Boolean(key());

db.exec(`
  CREATE TABLE IF NOT EXISTS transcriptions (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL,
    file TEXT, size INTEGER NOT NULL, status TEXT NOT NULL,
    created INTEGER NOT NULL, finished INTEGER, next_check INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, prediction TEXT, transcript TEXT,
    notice TEXT, hidden INTEGER NOT NULL DEFAULT 0,
    model TEXT NOT NULL DEFAULT 'transcribe', input TEXT, output TEXT, transform TEXT,
    lease INTEGER NOT NULL DEFAULT 0, cancellation INTEGER NOT NULL DEFAULT 0, speech_end REAL
  );
  CREATE TABLE IF NOT EXISTS voicee_uploads (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL,
    size INTEGER NOT NULL, created INTEGER NOT NULL, job TEXT
  );
  CREATE INDEX IF NOT EXISTS voicee_uploads_job ON voicee_uploads(job);
  CREATE INDEX IF NOT EXISTS transcriptions_owner ON transcriptions(owner,created DESC);
  CREATE INDEX IF NOT EXISTS transcriptions_schedule ON transcriptions(status,next_check);
`);
const columns=new Set(db.prepare('PRAGMA table_info(transcriptions)').all().map(row=>row.name));
for(const [name,type] of Object.entries({
  model:"TEXT NOT NULL DEFAULT 'transcribe'",input:'TEXT',output:'TEXT',transform:'TEXT',
  lease:'INTEGER NOT NULL DEFAULT 0',cancellation:'INTEGER NOT NULL DEFAULT 0',speech_end:'REAL'
})) {
  if(!columns.has(name)) db.exec('ALTER TABLE transcriptions ADD COLUMN '+name+' '+type);
}

export class TranscriberError extends Error {
  constructor(status,message) {
    super(message);
    this.status=status;
  }
}

const messages={
  balance:'Недостаточно средств на балансе Voicee. Обратитесь к администратору.',
  subscription:'Подписка Voicee истекла. Обратитесь к администратору.',
  limit:'Достигнут лимит Voicee. Обратитесь к администратору.',
  busy:'Voicee сейчас занят. Портал продолжит проверку автоматически.',
  offline:'Voicee временно не отвечает. Портал продолжит проверку автоматически.',
  credentials:'Проверьте подключение Voicee у администратора портала.',
  invalid:'Voicee не смог обработать этот файл. Проверьте запись и попробуйте ещё раз.',
  size:'Файл превышает лимит Voicee в 300 МиБ.',
  failed:'Voicee завершил обработку с ошибкой. Попробуйте загрузить файл ещё раз.',
  unknown:'Не удалось подтвердить обработку в Voicee. Обратитесь к администратору перед повторной отправкой.',
  empty:'В записи не обнаружено речи.',
  canceled:'Обработка отменена.',
  cancel_sent:'Запрос на отмену отправлен. Если Voicee уже завершает обработку, результат может появиться и оплата может быть списана.'
};
export const transcriberNotice=code=>messages[code]||'';
export const transcriberPending=job=>['queued','processing'].includes(job.status);
const visibleFields='id,name,status,created,finished,notice,model,cancellation';

export function transcriberHistory(owner,page) {
  const rows=db.prepare(`SELECT ${visibleFields} FROM transcriptions WHERE owner=? AND hidden=0
    ORDER BY created DESC,id DESC LIMIT ? OFFSET ?`).all(owner,PAGE_SIZE+1,(page-1)*PAGE_SIZE);
  return {jobs:rows.slice(0,PAGE_SIZE),hasMore:rows.length>PAGE_SIZE};
}

export function transcriberJob(owner,id) {
  const row=db.prepare(`SELECT ${visibleFields},transcript,prediction,input,output FROM transcriptions
    WHERE owner=? AND id=? AND hidden=0`).get(owner,id);
  if(!row) return null;
  return {...row,input:JSON.parse(row.input||'{}'),output:JSON.parse(row.output||'null')};
}

export function transcriberTeamHistory(owner,page) {
  const where="model='transcribe' AND hidden=0"+(owner?' AND owner=?':'');
  const filter=owner?[owner]:[];
  const jobs=db.prepare(`SELECT ${visibleFields},owner,speech_end FROM transcriptions WHERE ${where}
    ORDER BY created DESC,id DESC LIMIT ? OFFSET ?`).all(...filter,PAGE_SIZE+1,(page-1)*PAGE_SIZE);
  const totals=db.prepare(`SELECT owner,COUNT(*) AS total,
    SUM(CASE WHEN status='ready' THEN 1 ELSE 0 END) AS completed,
    SUM(speech_end) AS speech_end, COUNT(speech_end) AS measured
    FROM transcriptions WHERE ${where} GROUP BY owner`).all(...filter);
  return {jobs:jobs.slice(0,PAGE_SIZE),hasMore:jobs.length>PAGE_SIZE,totals};
}

export function transcriberTeamJob(id) {
  const row=db.prepare("SELECT owner FROM transcriptions WHERE id=? AND model='transcribe' AND hidden=0").get(id);
  return row?{...transcriberJob(row.owner,id),owner:row.owner}:null;
}

export function voiceeSources(owner) {
  return db.prepare(`SELECT id,name,model FROM transcriptions WHERE owner=? AND status='ready' AND hidden=0
    AND prediction IS NOT NULL AND model IN ('transcribe','image') ORDER BY created DESC`).all(owner);
}

export function deleteTranscription(owner,id) {
  // Keep the operation ID until expiry so a delayed upload retry cannot recreate it.
  return db.prepare(`UPDATE transcriptions SET hidden=1,transcript=NULL,input=NULL,output=NULL,transform=NULL,name='' WHERE owner=? AND id=?
    AND hidden=0 AND status IN ('ready','error')`).run(owner,id).changes===1;
}

function mediaHeader(bytes,extension) {
  const ascii=(start,end)=>bytes.toString('ascii',start,end);
  switch(extension) {
    case 'mp3': return ascii(0,3)==='ID3'||bytes[0]===0xff&&(bytes[1]&0xe0)===0xe0;
    case 'aac': return ascii(0,3)==='ID3'||bytes[0]===0xff&&(bytes[1]&0xf6)===0xf0;
    case 'wav': return ['RIFF','RF64'].includes(ascii(0,4))&&ascii(8,12)==='WAVE';
    case 'flac': return ascii(0,4)==='fLaC';
    case 'm4a':
    case 'mp4': return ascii(4,8)==='ftyp';
    case 'mov': return ['ftyp','wide','mdat','moov','free'].includes(ascii(4,8));
    case 'avi': return ascii(0,4)==='RIFF'&&ascii(8,12)==='AVI ';
    case 'ogg':
    case 'opus': return ascii(0,4)==='OggS';
    case 'webm':
    case 'mkv': return bytes.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]));
    case 'jpg':
    case 'jpeg': return bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff;
    case 'png': return bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
    case 'webp': return ascii(0,4)==='RIFF'&&ascii(8,12)==='WEBP';
    case 'gif': return ['GIF87a','GIF89a'].includes(ascii(0,6));
    default: return false;
  }
}

async function removeFile(file) {
  try {await unlink(join(spool,file));}
  catch(error) {if(error.code!=='ENOENT') throw error;}
}

const extensionOf=name=>name.split('.').at(-1).toLowerCase();

export async function uploadTranscription(req,owner,stillAllowed) {
  if(!voiceeConfigured()) throw new TranscriberError(503,'Voicee ещё не подключён. Обратитесь к администратору.');
  const length=Number(req.headers['content-length']);
  if(length>MAX_TRANSCRIBER_FILE) throw new TranscriberError(413,messages.size);
  let name;
  try {name=decodeURIComponent(String(req.headers['x-transcriber-filename']||''));}
  catch {throw new TranscriberError(400,'Проверьте имя файла.');}
  name=name.split(/[\\/]/).at(-1).replace(/[\x00-\x1f\x7f]/g,'').trim();
  const extension=extensionOf(name);
  if(name.length>255||!name.includes('.')||!Object.hasOwn(formats,extension)) {
    throw new TranscriberError(415,'Выберите файл в одном из указанных форматов.');
  }
  mkdirSync(spool,{recursive:true,mode:0o700});
  const file=randomUUID();
  const path=join(spool,file);
  let size=0,stored=false;
  const stream=new Transform({
    transform(chunk,encoding,callback) {
      size+=chunk.length;
      if(size>MAX_TRANSCRIBER_FILE) {
        req.unpipe(this);
        req.pause();
        return callback(new TranscriberError(413,messages.size));
      }
      callback(null,chunk);
    }
  });
  const abort=()=>stream.destroy(new TranscriberError(400,'Загрузка прервалась. Повторите отправку файла.'));
  req.once('close',()=>{if(!req.complete) abort();});
  req.once('error',abort);
  try {
    const writing=pipeline(stream,createWriteStream(path,{flags:'wx',mode:0o600}));
    req.pipe(stream);
    await writing;
    if(!size) throw new TranscriberError(400,'Файл пуст. Выберите другую запись.');
    const handle=await open(path,'r');
    let bytes;
    try {
      const buffer=Buffer.alloc(16);
      const {bytesRead}=await handle.read(buffer,0,buffer.length,0);
      bytes=buffer.subarray(0,bytesRead);
    } finally {await handle.close();}
    if(!mediaHeader(bytes,extension)) throw new TranscriberError(415,'Содержимое файла не соответствует формату записи.');
    if(!stillAllowed()) throw new TranscriberError(403,'Доступ к транскрибатору закрыт.');
    db.prepare('INSERT INTO voicee_uploads (id,owner,name,size,created) VALUES (?,?,?,?,?)').run(file,owner,name,size,Date.now());
    stored=true;
    return file;
  } finally {
    if(!stored) await removeFile(file).catch(error=>console.error('Transcriber cleanup',file,error.code||error.name));
  }
}

export function createVoiceeJob(owner,{id,model,values,uploads=[],source,imageReference}={}) {
  if(typeof id!=='string'||!operationId.test(id)||typeof model!=='string'||!Object.hasOwn(models,model)) {
    throw new VoiceeInputError('Выберите инструмент и обновите страницу.',400);
  }
  if(!voiceeConfigured()) throw new VoiceeInputError('Voicee ещё не подключён. Обратитесь к администратору.',503);
  const spec=models[model];
  if(!Array.isArray(uploads)||uploads.length>(spec.multiple?10:spec.file?1:0)||
    new Set(uploads).size!==uploads.length||!uploads.every(id=>typeof id==='string'&&operationId.test(id))) {
    throw new VoiceeInputError('Проверьте выбранные файлы.');
  }
  const sourceFor=(id,model,enabled)=>{
    if(!id) return null;
    const record=enabled&&typeof id==='string'&&operationId.test(id)&&db.prepare(`SELECT prediction,name FROM transcriptions
      WHERE owner=? AND id=? AND model=? AND status='ready' AND hidden=0`).get(owner,id,model);
    if(!record?.prediction?.startsWith('gpa:')) throw new VoiceeInputError('Готовая запись недоступна.',404);
    return record;
  };
  db.exec('BEGIN IMMEDIATE');
  try {
    const existing=db.prepare('SELECT owner,hidden FROM transcriptions WHERE id=?').get(id);
    if(existing) {
      if(existing.owner!==owner||existing.hidden) throw new VoiceeInputError('Запрос уже закрыт или принадлежит другому пользователю.',409);
    } else {
      const sourceJob=sourceFor(source,'transcribe',spec.source);
      const imageJob=sourceFor(imageReference,'image',spec.imageReference);
      const findUpload=db.prepare('SELECT id,name,size FROM voicee_uploads WHERE id=? AND owner=? AND job IS NULL');
      const files=uploads.map(file=>{
        const row=findUpload.get(file,owner);
        if(!row) throw new VoiceeInputError('Срок загрузки истёк. Выберите файл заново.',409);
        if(!Object.hasOwn(uploadFormats[spec.file],extensionOf(row.name))) throw new VoiceeInputError('Этот формат файла не подходит для выбранного инструмента.');
        return row;
      });
      const size=files.reduce((sum,file)=>sum+file.size,0);
      if(size>MAX_TRANSCRIBER_FILE) throw new VoiceeInputError('Общий размер файлов превышает 300 МиБ.',413);
      const {input,transform}=modelInput(model,values,{files,source:sourceJob?.prediction,imageReference:imageJob?.prediction});
      const name=files[0]?.name||sourceJob?.name||spec.title;
      const now=Date.now();
      db.prepare(`INSERT INTO transcriptions (id,owner,name,size,status,created,next_check,model,input,transform)
        VALUES (?,?,?,?,'queued',?,?,?,?,?)`).run(id,owner,name,size,now,now,model,JSON.stringify(input),JSON.stringify(transform));
      const attach=db.prepare('UPDATE voicee_uploads SET job=? WHERE id=?');
      for(const file of files) attach.run(id,file.id);
    }
    db.exec('COMMIT');
    return id;
  } catch(error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function timestamp(seconds) {
  if(typeof seconds!=='number'||!Number.isFinite(seconds)||seconds<0) return '';
  const total=Math.floor(seconds);
  return [Math.floor(total/3600),Math.floor(total/60)%60,total%60].map(value=>String(value).padStart(2,'0')).join(':');
}

export function transcriptText(output) {
  const value=output?.transcript??output;
  if(typeof value==='string') return value.trim();
  if(Array.isArray(value?.segments)) {
    const names={...output?.results?.speaker_names,...value.names};
    if(value.speakers&&!Array.isArray(value.speakers)) {
      for(const [label,speaker] of Object.entries(value.speakers)) if(speaker?.name) names[label]=speaker.name;
    }
    return value.segments.filter(segment=>typeof segment?.text==='string'&&segment.text.trim()).map(segment=>{
      const time=timestamp(segment.start);
      const speaker=['string','number'].includes(typeof segment.speaker)?String(segment.speaker).trim():'';
      const name=Object.hasOwn(names,speaker)&&typeof names[speaker]==='string'?names[speaker]:'';
      return (time?'['+time+'] ':'')+(speaker?(name||'Спикер '+speaker)+': ':'')+segment.text.trim();
    }).join('\n\n');
  }
  return typeof value?.text==='string'?value.text.trim():null;
}

function errorNotice(reason) {
  const notices={
    not_enough_tokens:'balance',subscription_expired:'subscription',limit_exceeded:'limit',
    unsupported_format:'invalid',download_failed:'invalid'
  };
  const code=typeof reason==='string'?reason:reason?.code;
  return Object.hasOwn(notices,code)?notices[code]:'failed';
}

async function requestVoicee(path,{method,body,headers={},timeout=POLL_TIMEOUT}={}) {
  if(!voiceeConfigured()) throw new TranscriberError(503,messages.credentials);
  return fetch(VOICEE+path,{
    method:method||(body?'POST':'GET'),body,...(body instanceof Readable?{duplex:'half'}:{}),redirect:'error',
    headers:{...headers,Authorization:'Bearer '+key()},signal:AbortSignal.timeout(timeout)
  });
}

function webhookSignature(id) {
  const secret=process.env.VOICEE_WEBHOOK_SECRET;
  return secret?createHmac('sha256',secret).update(id).digest('hex'):'';
}

export function voiceeWebhook(id,signature) {
  const expected=webhookSignature(id);
  if(!expected||!operationId.test(id)||!/^[0-9a-f]{64}$/.test(signature)||
    !timingSafeEqual(Buffer.from(expected),Buffer.from(signature))) return false;
  db.prepare("UPDATE transcriptions SET next_check=MIN(next_check,?) WHERE id=? AND status='processing'").run(Date.now(),id);
  return true;
}

function submit(job) {
  const input=JSON.parse(job.input||'{"output_format":"json"}');
  const transform=Object.entries(JSON.parse(job.transform||'{}'));
  const signature=webhookSignature(job.id);
  const origin=process.env.SMZ_ORIGIN;
  const webhook=signature&&origin?.startsWith('https://')?origin+'/transcriber/hook/'+job.id+'/'+signature+'/':'';
  const headers={'Idempotency-Key':job.id,Prefer:'wait=1'};
  if(transform.length) headers['X-Voicee-Output-Transformers']='text?'+new URLSearchParams(transform);
  const path='/models/voicee/'+job.model+'/predictions';
  const files=job.file?[{id:job.file,name:job.name,size:job.size}]:
    db.prepare('SELECT id,name,size FROM voicee_uploads WHERE job=? ORDER BY created,id').all(job.id);
  if(!files.length) {
    return requestVoicee(path,{body:JSON.stringify({input,...(webhook?{webhook,webhook_events_filter:['completed']}: {})}),
      headers:{...headers,'Content-Type':'application/json'}});
  }
  const boundary='voicee-'+files[0].id;
  const field=models[job.model].file;
  const parts=[];
  const fieldPart=(field,value)=>Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="'+field+
    '"\r\n\r\n'+(typeof value==='string'?value:JSON.stringify(value))+'\r\n');
  for(const [name,value] of Object.entries(input)) {
    if(name==='input_images') {
      for(const link of value) parts.push(fieldPart('input.input_images',link));
    } else {
      parts.push(fieldPart('input.'+name,value));
    }
  }
  if(webhook) parts.push(fieldPart('webhook',webhook),fieldPart('webhook_events_filter',['completed']));
  for(const file of files) {
    const extension=extensionOf(file.name);
    parts.push(Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="input.'+field+
      '"; filename="recording.'+extension+'"\r\nContent-Type: '+formats[extension]+'\r\n\r\n'),file,Buffer.from('\r\n'));
  }
  parts.push(Buffer.from('--'+boundary+'--\r\n'));
  const body=Readable.from((async function*(){
    for(const part of parts) {
      if(Buffer.isBuffer(part)) yield part;
      else yield*createReadStream(join(spool,part.id));
    }
  })());
  return requestVoicee(path,{body,timeout:UPLOAD_TIMEOUT,headers:{...headers,
    'Content-Type':'multipart/form-data; boundary='+boundary,
    'Content-Length':String(parts.reduce((sum,part)=>sum+(Buffer.isBuffer(part)?part.length:part.size),0))
  }});
}

function finish(job,status,notice=null,transcript=null,output=null) {
  const segments=(output?.transcript??output)?.segments;
  const source=job.input?JSON.parse(job.input).source_prediction:null;
  const end=job.model==='transcribe'&&!source&&Array.isArray(segments)?segments.reduce((end,segment)=>
    typeof segment?.end==='number'&&Number.isFinite(segment.end)&&segment.end>=0?Math.max(end??0,segment.end):end,null):null;
  db.prepare('UPDATE transcriptions SET status=?,notice=?,transcript=?,output=?,finished=?,speech_end=? WHERE id=?')
    .run(status,notice,transcript,JSON.stringify(output),Date.now(),end,job.id);
  if(notice&&status==='error') console.warn('Transcriber',job.id,'finished',notice);
}

function retry(job,notice) {
  if(!job.prediction&&Date.now()-job.created>=RETRY_WINDOW) return finish(job,'error','unknown');
  const next=Date.now()+Math.min(300000,5000*2**Math.min(job.attempts,6));
  db.prepare('UPDATE transcriptions SET attempts=attempts+1,next_check=?,notice=? WHERE id=?').run(next,notice,job.id);
  console.warn('Transcriber',job.id,'retry',notice);
}

async function releaseFile(job) {
  try {
    if(job.file) {
      await removeFile(job.file);
      db.prepare('UPDATE transcriptions SET file=NULL WHERE id=? AND file=?').run(job.id,job.file);
    }
    const files=db.prepare('SELECT id FROM voicee_uploads WHERE job=?').all(job.id);
    for(const file of files) {
      await removeFile(file.id);
      db.prepare('DELETE FROM voicee_uploads WHERE id=? AND job=?').run(file.id,job.id);
    }
  } catch(error) {console.error('Transcriber cleanup',job.id,error.code||error.name);}
}

async function advance(job) {
  let response,data;
  try {
    const predictionPath=job.prediction?'/predictions/'+encodeURIComponent(job.prediction):'';
    const cancel=job.cancellation===1&&predictionPath;
    response=await (cancel?requestVoicee(predictionPath+'/cancel',{method:'POST'}):
      predictionPath?requestVoicee(predictionPath):submit(job));
    if(response.ok) data=await response.json();
    else await response.body?.cancel();
    if(response.ok&&cancel) db.prepare('UPDATE transcriptions SET cancellation=2 WHERE id=?').run(job.id);
  } catch(error) {
    retry(job,'offline');
    return;
  }
  if(!response.ok) {
    if(response.status===429) return retry(job,'busy');
    if(response.status>=500||response.status===408) return retry(job,'offline');
    if([401,403].includes(response.status)&&job.prediction) return retry(job,'credentials');
    const notices={400:'invalid',401:'credentials',402:'balance',403:'credentials',413:'size',415:'invalid',422:'invalid'};
    return finish(job,'error',notices[response.status]||'unknown');
  }
  const prediction=job.prediction||data?.id;
  if(typeof prediction!=='string'||!/^[\w.:-]{1,250}$/.test(prediction)||typeof data?.status!=='string') return retry(job,'offline');
  // Persist the provider ID before dropping the only local media copy.
  db.prepare(`UPDATE transcriptions SET prediction=?,status='processing',attempts=0,
    next_check=CASE cancellation WHEN 1 THEN 0 ELSE ? END,
    notice=CASE cancellation WHEN 2 THEN 'cancel_sent' ELSE NULL END WHERE id=?`)
    .run(prediction,Date.now()+5000,job.id);
  if(data.status==='succeeded') {
    const text=job.model==='transcribe'?transcriptText(data.output):null;
    if(job.model==='transcribe'&&text===null||job.model!=='transcribe'&&!publicMediaUrl(data.output,true)) finish(job,'error','unknown');
    else finish(job,'ready',text===''?'empty':null,text,data.output);
  } else if(data.status==='canceled') {
    finish(job,'error','canceled');
  } else if(['failed','aborted'].includes(data.status)) {
    finish(job,'error',errorNotice(data.error));
  }
  await releaseFile(job);
}

let submitting=false,polling=false,cleaning=false,nextCleanup=0;
async function processJob(status,lease) {
  const now=Date.now();
  const job=db.prepare(`UPDATE transcriptions SET lease=? WHERE id=(
    SELECT id FROM transcriptions WHERE status=? AND next_check<=? AND lease<=? ORDER BY next_check,created LIMIT 1
  ) RETURNING *`).get(now+lease+5000,status,now,now);
  if(job) {
    try {await advance(job);}
    finally {db.prepare('UPDATE transcriptions SET lease=0 WHERE id=? AND lease=?').run(job.id,job.lease);}
  }
}

async function cleanup() {
  const now=Date.now();
  db.prepare(`UPDATE transcriptions SET status='error',notice='unknown',finished=? WHERE status='queued'
    AND created<? AND lease<?`).run(now,now-RETRY_WINDOW,now);
  const leftovers=db.prepare(`SELECT id,file FROM transcriptions WHERE
    (file IS NOT NULL OR EXISTS (SELECT 1 FROM voicee_uploads WHERE job=transcriptions.id))
    AND (prediction IS NOT NULL OR status IN ('ready','error'))`).all();
  for(const job of leftovers) await releaseFile(job);
  const abandoned=db.prepare('SELECT id FROM voicee_uploads WHERE created<? AND job IS NULL').all(now-RETRY_WINDOW);
  for(const file of abandoned) {
    if(db.prepare('DELETE FROM voicee_uploads WHERE id=? AND job IS NULL').run(file.id).changes) await removeFile(file.id);
  }
  db.prepare(`DELETE FROM transcriptions WHERE finished<? AND file IS NULL
    AND NOT EXISTS (SELECT 1 FROM voicee_uploads WHERE job=transcriptions.id)`).run(now-30*DAY);
  let files;
  try {files=await readdir(spool);}
  catch(error) {if(error.code==='ENOENT') return;throw error;}
  const referenced=db.prepare('SELECT 1 FROM transcriptions WHERE file=? UNION ALL SELECT 1 FROM voicee_uploads WHERE id=?');
  for(const file of files) {
    if(!operationId.test(file)||referenced.get(file,file)) continue;
    try {
      const info=await stat(join(spool,file));
      if(info.mtimeMs<now-RETRY_WINDOW&&!referenced.get(file,file)) await removeFile(file);
    } catch(error) {if(error.code!=='ENOENT') throw error;}
  }
}

export async function tickTranscriber() {
  const tasks=[];
  if(!cleaning&&Date.now()>=nextCleanup) {
    cleaning=true;
    nextCleanup=Date.now()+60000;
    tasks.push(cleanup().finally(()=>{cleaning=false;}));
  }
  if(voiceeConfigured()&&!submitting) {
    submitting=true;
    tasks.push(processJob('queued',UPLOAD_TIMEOUT).finally(()=>{submitting=false;}));
  }
  if(voiceeConfigured()&&!polling) {
    polling=true;
    tasks.push(processJob('processing',POLL_TIMEOUT).finally(()=>{polling=false;}));
  }
  for(const result of await Promise.allSettled(tasks)) {
    if(result.status==='rejected') console.error('Transcriber worker',result.reason?.code||result.reason?.name);
  }
}

export async function cancelVoiceeJob(owner,id) {
  const now=Date.now();
  const local=db.prepare(`UPDATE transcriptions SET status='error',notice='canceled',finished=? WHERE owner=? AND id=?
    AND hidden=0 AND status='queued' AND attempts=0 AND lease=0 RETURNING id,file`).get(now,owner,id);
  if(local) {
    await releaseFile(local);
    return true;
  }
  return db.prepare(`UPDATE transcriptions SET cancellation=1,next_check=MIN(next_check,?) WHERE owner=? AND id=?
    AND hidden=0 AND status IN ('queued','processing') AND cancellation=0`).run(now,owner,id).changes===1;
}

async function voiceeJson(path,options) {
  let response;
  try {response=await requestVoicee(path,options);}
  catch(error) {
    if(error instanceof TranscriberError) throw error;
    throw new TranscriberError(503,'Voicee временно недоступен. Попробуйте позже.');
  }
  if(!response.ok) {
    await response.body?.cancel();
    const errors={401:messages.credentials,404:'Voicee не нашёл запись или профиль.',409:'Действие доступно после обработки.',
      422:'Voicee отклонил параметры. Проверьте ввод.',429:messages.busy};
    throw new TranscriberError(errors[response.status]?response.status:502,errors[response.status]||'Voicee не выполнил запрос.');
  }
  if(response.status===204) return null;
  try {return await response.json();}
  catch {throw new TranscriberError(502,'Voicee вернул неожиданный ответ.');}
}

export const voiceeBalance=()=>voiceeJson('/balance');
export const voiceeProfiles=()=>voiceeJson('/speakers');
export function forgetVoiceeProfile(profile) {
  if(typeof profile!=='string'||!/^[\w.:-]{1,250}$/.test(profile)) throw new TranscriberError(400,'Проверьте профиль.');
  return voiceeJson('/speakers/'+encodeURIComponent(profile),{method:'DELETE'});
}

export async function renameVoiceeSpeaker(owner,id,speaker,name) {
  const job=transcriberJob(owner,id);
  if(job?.status!=='ready'||job.model!=='transcribe'||!job.prediction) throw new TranscriberError(404,'Расшифровка не найдена.');
  if(typeof speaker!=='string'||!/^[\w.:-]{1,120}$/.test(speaker)||
    typeof name!=='string'||[...name.trim()].length<1||[...name.trim()].length>120||/[\x00-\x1f\x7f]/.test(name)) {
    throw new TranscriberError(422,'Укажите метку и имя спикера длиной до 120 символов.');
  }
  const path='/predictions/'+encodeURIComponent(job.prediction);
  const result=await voiceeJson(path+'/speakers/'+encodeURIComponent(speaker),{
    method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.trim()})
  });
  const fresh=await voiceeJson(path);
  if(fresh.status==='succeeded') {
    db.prepare(`UPDATE transcriptions SET transcript=?,output=? WHERE id=? AND owner=? AND hidden=0`)
      .run(transcriptText(fresh.output),JSON.stringify(fresh.output),id,owner);
  }
  return Boolean(result?.remembered);
}

export function voiceeAssets(job,output=job.output) {
  if(job.model!=='transcribe') return publicMediaUrl(output,true)?[{id:'output',url:output}]:[];
  const results=output?.results;
  if(!results||typeof results!=='object') return [];
  return mediaPosts.flatMap(type=>{
    const value=results[type];
    if(type==='slides'&&Array.isArray(value)) {
      return value.flatMap((slide,index)=>publicMediaUrl(slide?.url,true)?[{
        id:'slides-'+index,type,url:slide.url,caption:slide.caption,time:timestamp(slide.start)
      }]:[]);
    }
    return publicMediaUrl(value,true)?[{id:type,type,url:value}]:[];
  });
}

export async function voiceeAssetUrl(owner,id,asset) {
  const job=transcriberJob(owner,id);
  if(job?.status!=='ready'||!job.prediction||!voiceeAssets(job).some(entry=>entry.id===asset)) {
    throw new TranscriberError(404,'Результат не найден.');
  }
  const fresh=await voiceeJson('/predictions/'+encodeURIComponent(job.prediction));
  const result=voiceeAssets(job,fresh.output).find(entry=>entry.id===asset);
  if(!result) throw new TranscriberError(404,'Срок хранения результата в Voicee истёк.');
  return publicMediaUrl(result.url,true);
}
