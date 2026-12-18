import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {createServer,request as sendHttp} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

const directory=await mkdtemp(join(tmpdir(),'smz-transcriber-'));
const app=createServer();
app.listen(0,'127.0.0.1');
await once(app,'listening');
const origin='http://127.0.0.1:'+app.address().port;
Object.assign(process.env,{SMZ_DATA_DIR:directory,SMZ_HANDLER_ONLY:'1',SMZ_LOCAL:'1',SMZ_DEMO:'1',
  SMZ_ORIGIN:origin,SMZ_YOUGILE_TOKEN:'',VOICEE_API_KEY:''});
const {change,db,digest,hash,read}=await import('./store.mjs');
const {handleRequest}=await import('./server.mjs');
const {MAX_TRANSCRIBER_FILE,tickTranscriber}=await import('./transcriber.mjs');
const {models,postProcesses}=await import('./voicee-formats.mjs');
app.on('request',handleRequest);

const formats={
  mp3:Buffer.from('ID3 example audio'),wav:Buffer.from('RIFF0000WAVEfmt '),m4a:Buffer.from('0000ftypM4A test'),
  ogg:Buffer.from('OggS example audio'),opus:Buffer.from('OggS example opus'),mp4:Buffer.from('0000ftypMP4 test'),
  webm:Buffer.from([0x1a,0x45,0xdf,0xa3,0x85,0,0,0]),
  png:Buffer.from([137,80,78,71,13,10,26,10])
};
const baseFetch=globalThis.fetch;
const voicee='https://api.voicee.ru/v1/replicate/v1';
const fixtureKey='fixture-only-key';
const submissions=new Map();
let attempts=0,loseResponse=true,providerFailure;
const providers=new Map();
const vendorMedia='https://storage.example.com/result';
let renamed='',forgotten=false;

globalThis.fetch=async (url,options)=>{
  if(!String(url).startsWith(voicee+'/')) return baseFetch(url,options);
  assert.equal(options.headers.Authorization,'Bearer '+fixtureKey);
  assert.equal(options.redirect,'error');
  if(url===voicee+'/balance') return Response.json({type:'debit',balance_tokens:3600});
  if(url===voicee+'/speakers') return Response.json(forgotten?[]:[{id:'profile-1',name:'Алексей',samples:2}]);
  if(url===voicee+'/speakers/profile-1') {
    assert.equal(options.method,'DELETE');
    forgotten=true;
    return new Response(null,{status:204});
  }
  const model=url.match(/\/models\/voicee\/(\w+)\/predictions$/)?.[1];
  if(model) {
    assert.ok(Object.hasOwn(models,model));
    const id=options.headers['Idempotency-Key'];
    let body;
    if(options.headers['Content-Type'].startsWith('multipart/form-data')) {
      const chunks=[];
      for await(const chunk of options.body) chunks.push(chunk);
      body=Buffer.concat(chunks);
      assert.equal(body.length,Number(options.headers['Content-Length']));
      const request=new Request(url,{method:'POST',headers:options.headers,body});
      const form=await request.formData();
      const field=models[model].file;
      const files=form.getAll('input.'+field).filter(value=>typeof value!=='string');
      for(const file of files) assert.deepEqual(Buffer.from(await file.arrayBuffer()),formats[file.name.split('.').at(-1)]);
      const entries=Object.fromEntries([...form].filter(([key,value])=>key.startsWith('input.')&&typeof value==='string')
        .map(([key,value])=>[key.slice(6),key==='input.post_process'?JSON.parse(value):value]));
      providers.set(id,{model,input:entries,files:files.length});
    } else {
      body=options.body;
      const {input,webhook}=JSON.parse(body);
      providers.set(id,{model,input,webhook});
    }
    attempts++;
    if(submissions.has(id)) assert.deepEqual(body,submissions.get(id));
    else submissions.set(id,body);
    if(loseResponse) {
      loseResponse=false;
      throw new TypeError('Fixture lost response after acceptance');
    }
    return Response.json(providerFailure?{id:'gpa:'+id,status:'failed',error:providerFailure}:{id:'gpa:'+id,status:'processing'});
  }
  if(url.endsWith('/cancel')) {
    assert.equal(options.method,'POST');
    return Response.json({status:'canceled'});
  }
  if(url.includes('/speakers/')) {
    assert.equal(options.method,'PATCH');
    renamed=JSON.parse(options.body).name;
    return Response.json({name:renamed,remembered:true,profile_id:'profile-1'});
  }
  assert.match(url,/\/predictions\/gpa%3A[\w-]+$/);
  const job=providers.get(url.split('%3A').at(-1));
  const structured={names:renamed?{A:renamed}:{},segments:[
    {start:62.1,end:65,speaker:'A',text:'Проверка <script>.'},{start:66.8,end:72,speaker:'B',text:'Вторая реплика.'}
  ]};
  const payload=job.input.output_format==='srt'?'1\n00:00:00,000 --> 00:00:01,000\nТест':structured;
  const results=Object.fromEntries((job.input.post_process||[]).map(type=>[type,
    type==='slides'?[{url:vendorMedia+'.jpg',start:0,caption:'Фрагмент'}]:type==='voice_cleanup'?vendorMedia+'.m4a':'Текст постобработки']));
  return Response.json({status:'succeeded',
    output:job.model==='transcribe'?(job.input.post_process?{transcript:payload,results}:payload):vendorMedia+'.'+job.model});
};

function request(path,{who='staff',method='GET',body,site=origin,headers={}}={}) {
  return baseFetch(origin+path,{method,body,redirect:'manual',headers:{Origin:site,
    ...(who?{Cookie:'panel_session='+who}:{}),...headers}});
}
const pathFor=id=>'/transcriber/?job='+id;
function stage({who='staff',extension='mp3',body=formats[extension],site}={}) {
  return request('/transcriber/upload/',{who,method:'POST',body,site,headers:{
    'Content-Type':'application/octet-stream','X-Transcriber-Filename':encodeURIComponent('Запись.'+extension)
  }});
}
const create=(id,params={},who='staff')=>request('/transcriber/jobs/',{
  who,method:'POST',body:JSON.stringify({id,model:'transcribe',values:{},...params}),headers:{'Content-Type':'application/json'}
});
async function upload(id,options) {
  const response=await stage(options);
  if(response.status!==201) return response;
  return create(id,{uploads:[await response.text()]});
}
const stored=id=>db.prepare('SELECT * FROM transcriptions WHERE id=?').get(id);
const makeDue=id=>db.prepare('UPDATE transcriptions SET next_check=0 WHERE id=?').run(id);

try {
  const people=[
    {id:'owner',role:'admin',canPreview:true},{id:'staff',role:'staff',transcriberAccess:false},
    {id:'colleague',role:'staff'},{id:'curator',role:'curator'},{id:'blocked',role:'staff',active:false}
  ].map(person=>({active:true,...person,password:hash('fixture-password'),name:person.id,email:person.id+'@example.test'}));
  change(state=>{
    state.users=people;
    state.sessions=people.map(person=>({key:digest(person.id),user:person.id,expires:Date.now()+365*86400000}));
  });

  const guest=await request(pathFor('example'),{who:''});
  assert.equal(guest.status,303);
  assert.equal(new URL(guest.headers.get('location'),origin).searchParams.get('returnTo'),pathFor('example'));
  const login=await request('/login/',{who:'',method:'POST',body:new URLSearchParams({
    action:'login',email:'staff@example.test',password:'fixture-password',returnTo:pathFor('example')
  })});
  assert.equal(login.headers.get('location'),pathFor('example'));
  assert.equal((await request('/transcriber/',{who:'blocked'})).status,303);
  assert.equal((await request('/transcriber/',{who:'colleague'})).status,200);
  assert.equal((await request('/transcriber/',{who:'curator'})).status,200);
  assert.doesNotMatch(await (await request('/settings/users/',{who:'owner'})).text(),/name="transcriber"/);
  assert.match(await (await request('/')).text(),/Транскрибатор/);
  assert.match(await (await request('/transcriber/')).text(),/Voicee ещё не подключён/);
  assert.equal((await upload(randomUUID())).status,503);
  process.env.VOICEE_API_KEY=fixtureKey;

  const page=await request('/transcriber/');
  assert.match(page.headers.get('content-security-policy'),/connect-src 'self'/);
  const html=await page.text();
  assert.match(html,/href="\/transcriber\/" aria-current="page"/);
  assert.match(html,/src="\/smz\/transcriber.js"/);
  assert.doesNotMatch(html,new RegExp(fixtureKey));
  assert.equal((await request('/smz/transcriber.js')).status,200);
  assert.equal((await upload(randomUUID(),{site:'https://other.invalid'})).status,403);
  assert.equal((await upload(randomUUID(),{body:Buffer.from('not audio')})).status,415);
  assert.equal((await upload(randomUUID(),{body:Buffer.alloc(0)})).status,400);
  const largeRequest=await new Promise((resolve,reject)=>{
    const req=sendHttp(origin+'/transcriber/upload/',{method:'POST',headers:{
      Cookie:'panel_session=staff',Origin:origin,'Content-Length':MAX_TRANSCRIBER_FILE+1,
      'X-Transcriber-Request':randomUUID(),'X-Transcriber-Filename':'test.mp3'
    }},res=>{res.resume();resolve(res.statusCode);});
    req.on('error',reject);
    req.end();
  });
  assert.equal(largeRequest,413);

  const id=randomUUID();
  const file=await (await stage()).text();
  const duplicate=await Promise.all([create(id,{uploads:[file]}),create(id,{uploads:[file]})]);
  assert.deepEqual(duplicate.map(response=>response.status),[202,202]);
  assert.equal(stored(id).status,'queued');
  assert.equal((await readdir(join(directory,'transcriber-uploads'))).length,1);
  assert.match(await (await request(pathFor(id))).text(),/В очереди/);
  await tickTranscriber();
  assert.equal(stored(id).notice,'offline');
  makeDue(id);
  await tickTranscriber();
  assert.equal(attempts,2);
  assert.equal(submissions.size,1);
  assert.equal(stored(id).file,null);
  assert.equal(stored(id).prediction,'gpa:'+id);
  assert.equal(stored(id).status,'processing');
  assert.match(await (await request(pathFor(id)+'&fragment=1')).text(),/Обрабатывается/);
  makeDue(id);
  await tickTranscriber();

  const result=await (await request(pathFor(id))).text();
  assert.match(result,/Готово/);
  assert.match(result,/\[00:01:02\] Спикер A: Проверка &lt;script&gt;\./);
  assert.doesNotMatch(result,/<script>\./);
  const download='/transcriber/download/'+id+'/';
  const deletion='/transcriber/delete/'+id+'/';
  const text=await (await request(download)).text();
  assert.equal(text,'[00:01:02] Спикер A: Проверка <script>.\n\n[00:01:06] Спикер B: Вторая реплика.');
  assert.equal((await request(pathFor(id),{who:'colleague'})).status,404);
  assert.doesNotMatch(await (await request('/transcriber/',{who:'colleague'})).text(),/Запись\.mp3/);
  assert.equal((await request(download,{who:'colleague'})).status,404);
  assert.equal((await request(deletion,{who:'colleague',method:'POST'})).status,404);
  assert.equal((await request(deletion,{method:'POST',site:'https://other.invalid'})).status,403);
  assert.equal((await request(deletion,{method:'POST'})).status,303);
  assert.equal((await request(download)).status,404);
  assert.equal(stored(id).transcript,null);
  assert.equal((await create(id)).status,409);
  assert.equal(stored(id).hidden,1);

  providerFailure='not_enough_tokens';
  for(const extension of Object.keys(formats).filter(ext=>!['mp3','png'].includes(ext))) {
    const other=randomUUID();
    assert.equal((await upload(other,{extension})).status,202);
    await tickTranscriber();
    assert.match(await (await request(pathFor(other))).text(),/Недостаточно средств/);
    assert.equal(stored(other).file,null);
  }
  assert.equal((await readdir(join(directory,'transcriber-uploads'))).length,0);
  providerFailure=undefined;
  const complete=async (id,params={})=>{
    const response=await create(id,params);
    assert.equal(response.status,202,await response.text());
    await tickTranscriber();
    assert.equal(stored(id).status,'processing');
    makeDue(id);
    await tickTranscriber();
    assert.equal(stored(id).status,'ready');
    return (await request(pathFor(id))).text();
  };
  const transcript=randomUUID();
  const extra={links:'https://files.example.com/call.mp4',output_format:'json2',
    domain:'meeting',efficiency:'accurate',multilingual:true,language:'ru',speakers:2,
    prompt:'Разговор о тренировках',hotwords:'плавание',target_language:'en',
    post_process:['summary','translated_subtitles','slides','voice_cleanup']};
  assert.match(await complete(transcript,{values:extra}),/Текст постобработки/);
  assert.deepEqual(providers.get(transcript).input,{audio:extra.links,output_format:'json2',domain:'meeting',efficiency:'accurate',
    multilingual:true,language:'ru',speakers:2,prompt:extra.prompt,hotwords:extra.hotwords,target_language:'en',post_process:extra.post_process});
  const slides='/transcriber/media/'+transcript+'/slides-0/';
  assert.equal((await request(slides)).headers.get('location'),vendorMedia+'.jpg');
  assert.equal((await request(slides,{who:'colleague'})).status,404);
  const source=randomUUID();
  assert.match(await complete(source,{source:transcript,values:{output_format:'srt',post_process:['custom'],custom_prompt:'Три пункта'}}),/Скачать SRT/);
  assert.equal(providers.get(source).input.source_prediction,'gpa:'+transcript);
  const team=await (await request('/transcriber/?tool=team&owner=staff',{who:'owner'})).text();
  assert.match(team,/Минуты по таймкодам/);
  assert.match(team,/<td>1,2<\/td><td>1<\/td>/);
  assert.match(await (await request('/transcriber/?tool=team&job='+transcript,{who:'owner'})).text(),/Вторая реплика/);
  assert.equal((await request('/transcriber/?tool=team&job='+transcript,{who:'colleague'})).status,403);
  assert.match(await (await request('/transcriber/download/'+source+'/?part=transcript')).text(),/00:00:00,000/);
  assert.equal((await create(randomUUID(),{source:transcript,values:{}},'colleague')).status,404);
  assert.equal((await create(randomUUID(),{values:{links:'http://127.0.0.1/a.mp3'}})).status,422);
  assert.equal((await create(randomUUID(),{values:{links:extra.links,post_process:Object.keys(postProcesses).slice(0,9)}})).status,422);
  assert.equal((await request('/transcriber/speaker/'+transcript+'/',{method:'POST',
    body:new URLSearchParams({speaker:'A',name:'Алексей'})})).status,303);
  assert.match(await (await request(pathFor(transcript))).text(),/Алексей: Проверка/);
  assert.equal((await request('/transcriber/?tool=account')).status,403);
  const account=await (await request('/transcriber/?tool=account',{who:'owner'})).text();
  assert.match(account,/3\s600/);
  assert.match(account,/Алексей/);
  assert.equal((await request('/transcriber/forget/',{method:'POST',body:new URLSearchParams({profile:'profile-1'})})).status,403);
  assert.equal((await request('/transcriber/forget/',{who:'owner',method:'POST',body:new URLSearchParams({profile:'profile-1'})})).status,303);
  assert.equal(forgotten,true);

  const picture=randomUUID();
  const pictures=await Promise.all([stage({extension:'png'}),stage({extension:'png'})]);
  assert.deepEqual(pictures.map(result=>result.status),[201,201]);
  assert.match(await complete(picture,{model:'image',uploads:await Promise.all(pictures.map(response=>response.text())),
    values:{prompt:'Иллюстрация к тренировке',style:'illustration'}}),/Открыть файл/);
  assert.equal(providers.get(picture).files,2);
  const generate=[
    {model:'dub',source:transcript,values:{target_language:'en',quality:'basic',burn_subtitles:true}},
    {model:'synthesize',source:transcript,values:{audio_format:'opus'}},
    {model:'sing',values:{prompt:'Тестовая песня',duration_limit:60}},
    {model:'video',imageReference:picture,values:{duration_seconds:6,aspect_ratio:'9:16'}}
  ];
  for(const params of generate) {
    const id=randomUUID();
    assert.match(await complete(id,params),/Открыть файл/);
    assert.equal((await request('/transcriber/media/'+id+'/output/')).headers.get('location'),vendorMedia+'.'+params.model);
  }
  const canceled=randomUUID();
  assert.equal((await create(canceled,generate[2])).status,202);
  assert.equal((await request('/transcriber/cancel/'+canceled+'/',{method:'POST'})).status,303);
  await tickTranscriber();
  assert.equal(providers.has(canceled),false);
  assert.equal(stored(canceled).notice,'canceled');
  const processing=randomUUID();
  assert.equal((await create(processing,generate[2])).status,202);
  await tickTranscriber();
  assert.equal((await request('/transcriber/cancel/'+processing+'/',{method:'POST'})).status,303);
  await tickTranscriber();
  assert.equal(stored(processing).notice,'canceled');
  process.env.SMZ_ORIGIN='https://portal.example.test';
  process.env.VOICEE_WEBHOOK_SECRET='fixture-webhook-secret';
  const hookJob=randomUUID();
  assert.equal((await create(hookJob,generate[2])).status,202);
  await tickTranscriber();
  const hook=new URL(providers.get(hookJob).webhook);
  const signature=createHmac('sha256',process.env.VOICEE_WEBHOOK_SECRET).update(hookJob).digest('hex');
  assert.equal(hook.pathname,'/transcriber/hook/'+hookJob+'/'+signature+'/');
  assert.equal((await request(hook.pathname.replace(signature,'0'.repeat(64)),{who:'',method:'POST'})).status,404);
  assert.equal((await request(hook.pathname,{who:'',method:'POST',body:'{"status":"failed"}'})).status,204);
  await tickTranscriber();
  assert.equal(stored(hookJob).status,'ready');
  change(state=>{state.users.find(user=>user.id==='staff').active=false;});
  assert.equal((await request('/transcriber/')).status,303);
  assert.equal((await upload(randomUUID())).status,401);
  assert.doesNotMatch(await (await request('/')).text(),/Транскрибатор/);
  console.log('OK: six Voicee models, multipart, idempotent retry, post-processing, file links, export, cancel, balance, voice memory, permissions and CSRF');
} finally {
  globalThis.fetch=baseFetch;
  app.closeAllConnections();
  await new Promise(resolve=>app.close(resolve));
  db.close();
  await rm(directory,{force:true,recursive:true});
}
