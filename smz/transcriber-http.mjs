import {canTranscribe,panelLinks,safeReturnTo} from './panel.mjs';
import {render} from './view.mjs';
import {
  cancelVoiceeJob,createVoiceeJob,deleteTranscription,forgetVoiceeProfile,operationId,renameVoiceeSpeaker,
  TranscriberError,transcriberHistory,transcriberJob,transcriberTeamHistory,transcriberTeamJob,uploadTranscription,voiceeAssetUrl,
  voiceeBalance,voiceeProfiles,voiceeSources,voiceeWebhook
} from './transcriber.mjs';
import {transcriberHistoryMarkup,transcriberJobMarkup,transcriberMarkup,
  transcriberTeamJobMarkup,transcriberTeamMarkup,voiceeAccountMarkup} from './transcriber-view.mjs';
import {models,postProcesses,VoiceeInputError} from './voicee-formats.mjs';

async function smallBody(req,limit) {
  if(Number(req.headers['content-length'])>limit) throw new TranscriberError(413,'Параметры запроса слишком велики.');
  const chunks=[];
  let size=0;
  for await(const chunk of req.iterator({destroyOnReturn:false})) {
    size+=chunk.length;
    if(size>limit) throw new TranscriberError(413,'Параметры запроса слишком велики.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function downloadPart(job,part) {
  if(job?.status!=='ready'||job.model!=='transcribe') return null;
  if(part==='txt') return job.transcript?{body:job.transcript,extension:'txt'}:null;
  if(part==='transcript') {
    const format=job.input.output_format||'json';
    const value=job.output?.transcript??job.output;
    return value==null?null:typeof value==='string'?{body:value,extension:format==='text'?'txt':format}:
      {body:JSON.stringify(value,null,2),extension:'json'};
  }
  const result=Object.hasOwn(postProcesses,part)?job.output?.results?.[part]:null;
  const file=typeof result==='string'?result:result&&part==='speaker_names'?JSON.stringify(result,null,2):null;
  if(!file||/^https?:\/\/\S+$/.test(file)) return null;
  return {body:file,extension:part==='speaker_names'?'json':part==='translated_subtitles'?'srt':'txt'};
}

export async function serveTranscriber(req,url,{state,actor,allowed,origin,reply}) {
  const section=url.pathname;
  const plain=(status,message='',more)=>reply(status,message,'text/plain; charset=utf-8',more);
  const redirect=(location,status=303)=>plain(status,'',{Location:location});
  const notFound=()=>plain(404,'Результат не найден.');
  const closeUpload=section==='/transcriber/upload/'||section==='/transcriber/jobs/'?{Connection:'close'}:undefined;
  const hook=section.match(/^\/transcriber\/hook\/([^/]+)\/([^/]+)\/$/);
  if(hook) {
    if(req.method!=='POST'||!voiceeWebhook(hook[1],hook[2])) return notFound();
    return plain(204,'',{Connection:'close'});
  }
  if(req.method==='GET'&&section==='/transcriber') return redirect('/transcriber/'+url.search,308);
  if(!actor?.password) {
    return req.method==='GET'&&section==='/transcriber/'?
      redirect('/login/?returnTo='+encodeURIComponent(safeReturnTo(section+url.search))):
      plain(401,'Войдите в портал.',closeUpload);
  }
  if(!canTranscribe(actor)||!allowed()) return plain(403,'Доступ к транскрибатору закрыт.',closeUpload);
  if(req.method==='POST'&&req.headers.origin!==origin) return plain(403,'Обновите страницу и повторите действие.',closeUpload);

  const owner=actor.id;
  const account=Boolean(actor.canPreview);
  const layout=(html,options)=>{
    return reply(200,panelLinks(render(state,actor,new URLSearchParams(),'',false,undefined,{
      html:transcriberMarkup(html,options),path:'/transcriber/',title:'Транскрибатор',script:'/smz/transcriber.js'
    }),actor));
  };
  try {
    if(section==='/transcriber/upload/'&&req.method==='POST') return plain(201,await uploadTranscription(req,owner,allowed));
    if(section==='/transcriber/jobs/'&&req.method==='POST') {
      if(!req.headers['content-type']?.startsWith('application/json')) return plain(415,'Ожидаются параметры в JSON.');
      let params;
      try {params=JSON.parse(await smallBody(req,8*1024*1024));}
      catch(error) {
        if(error instanceof TranscriberError) throw error;
        return plain(400,'Не удалось прочитать параметры обработки.');
      }
      if(!params||typeof params!=='object'||Array.isArray(params)) return plain(400,'Проверьте параметры обработки.');
      if(!allowed()) return plain(403,'Доступ к транскрибатору закрыт.');
      const id=createVoiceeJob(owner,params);
      return plain(202,'',{Location:'/transcriber/?job='+id});
    }

    const media=section.match(/^\/transcriber\/media\/([^/]+)\/([\w-]+)\/$/);
    if(media&&req.method==='GET'&&operationId.test(media[1])) {
      return plain(303,'',{Location:await voiceeAssetUrl(owner,media[1],media[2]),'Referrer-Policy':'no-referrer'});
    }
    const jobPath=section.match(/^\/transcriber\/(download|delete|speaker|cancel)\/([^/]+)\/$/);
    if(jobPath) {
      const [,action,id]=jobPath;
      if(!operationId.test(id)) return notFound();
      if(action==='download'&&req.method==='GET') {
        const job=transcriberJob(owner,id);
        const part=url.searchParams.get('part')||'txt';
        const result=downloadPart(job,part);
        if(!result) return notFound();
        const name=job.name.replace(/\.[^.]+$/,'')+(part!=='txt'&&part!=='transcript'?'-'+part:'')+'.'+result.extension;
        const encoded=encodeURIComponent(name).replace(/['()*]/g,char=>'%'+char.charCodeAt(0).toString(16));
        return plain(200,result.body,{'Content-Disposition':"attachment; filename*=UTF-8''"+encoded});
      }
      if(req.method!=='POST'||action==='download') return plain(405);
      if(action==='delete') return deleteTranscription(owner,id)?redirect('/transcriber/'):notFound();
      if(action==='cancel') return await cancelVoiceeJob(owner,id)?redirect('/transcriber/?job='+id):notFound();
      const input=new URLSearchParams(await smallBody(req,4096));
      if(!allowed()) return plain(403,'Доступ к транскрибатору закрыт.');
      const remembered=await renameVoiceeSpeaker(owner,id,input.get('speaker'),input.get('name'));
      return redirect('/transcriber/?job='+id+'&speaker='+ (remembered?'remembered':'named'));
    }
    if(section==='/transcriber/forget/'&&req.method==='POST') {
      if(!account) return plain(403,'Память голосов доступна администратору.');
      const input=new URLSearchParams(await smallBody(req,4096));
      if(!allowed()) return plain(403,'Доступ к транскрибатору закрыт.');
      await forgetVoiceeProfile(input.get('profile'));
      return redirect('/transcriber/?tool=account');
    }
    if(section!=='/transcriber/') return notFound();
    if(req.method!=='GET') return plain(405);

    const requestedTool=url.searchParams.get('tool')||'transcribe';
    const pageNumber=Number(url.searchParams.get('page'));
    const index=Number.isSafeInteger(pageNumber)&&pageNumber>0&&pageNumber<100000?pageNumber:1;
    if(requestedTool==='team') {
      if(!account) return plain(403,'История команды доступна владельцу портала.');
      const id=url.searchParams.get('job');
      if(id) {
        const job=operationId.test(id)?transcriberTeamJob(id):null;
        if(!job) return notFound();
        return layout(transcriberTeamJobMarkup(job,state.users.find(user=>user.id===job.owner)?.name),
          {tool:'team',admin:account,detail:true});
      }
      const staff=(url.searchParams.get('owner')||'').slice(0,120);
      return layout(transcriberTeamMarkup(transcriberTeamHistory(staff,index),state.users,staff,index),
        {tool:'team',admin:account});
    }
    if(requestedTool==='account') {
      if(!account) return plain(403,'Настройки Voicee доступны администратору.');
      const [balance,profiles]=await Promise.allSettled([voiceeBalance(),voiceeProfiles()]);
      const failure=[balance,profiles].find(result=>result.status==='rejected');
      return layout(voiceeAccountMarkup(balance.value,profiles.value,
        failure?(failure.reason instanceof TranscriberError?failure.reason.message:'Не удалось получить данные Voicee.'):''),
        {tool:'account',admin:account});
    }
    const tool=Object.hasOwn(models,requestedTool)?requestedTool:'transcribe';
    const id=url.searchParams.get('job');
    const job=id&&operationId.test(id)?transcriberJob(owner,id):null;
    if(id&&!job) return notFound();
    const speaker=url.searchParams.get('speaker');
    const notice=speaker==='remembered'?'Имя обновлено. Голос сохранён.':speaker==='named'?'Имя сохранено в этой расшифровке.':'';
    const content=job?transcriberJobMarkup(job,notice):transcriberHistoryMarkup(transcriberHistory(owner,index),index,tool);
    if(url.searchParams.get('fragment')==='1') return reply(200,content);
    return layout(content,{tool,detail:Boolean(job),admin:account,sources:job?[]:voiceeSources(owner),selected:url.searchParams.get('source')});
  } catch(error) {
    if(error instanceof TranscriberError||error instanceof VoiceeInputError) return plain(error.status,error.message,closeUpload);
    throw error;
  }
}
