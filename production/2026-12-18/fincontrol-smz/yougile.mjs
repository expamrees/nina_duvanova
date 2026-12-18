
import {readFileSync} from 'node:fs';
import {read,change,stages,awaitingSignature} from './store.mjs';

const demo=process.env.SMZ_DEMO==='1';
let board={};
if(!demo) {
  try { board=JSON.parse(readFileSync(new URL('./yougile-board.json',import.meta.url),'utf8')); }
  catch(error) { if(error.code!=='ENOENT') throw error; }
}
function accessToken() {
  if(demo) return '';
  if(process.env.SMZ_YOUGILE_TOKEN) return process.env.SMZ_YOUGILE_TOKEN.trim();
  if(process.env.SMZ_YOUGILE_TOKEN_FILE) return readFileSync(process.env.SMZ_YOUGILE_TOKEN_FILE,'utf8').trim();
  return '';
}
export const queueEnabled = Boolean(!demo && board.columns);

let busy=false;
export async function sync() {
  if(busy || !queueEnabled) return;
  const token=accessToken();
  if(!token) return;
  busy=true;
  try {
    const settings={...board.assignees,...JSON.parse(process.env.SMZ_YOUGILE_ASSIGNEES || '{}')};
    const snapshot=read();
    const {cases,users}=snapshot;
    for(const item of cases.filter(entry=>entry.sync?.pending&&!entry.sync.uncertain&&entry.sync.next<=Date.now())) {
      const task=item.sync.task;
      const staff=users.find(user=>user.id===item.owner);
      const columnId=board.columns[item.status];
      if(!columnId) continue;
      const delivered=item.status==='signature'&&!awaitingSignature(snapshot,item);
      const assignees=delivered?['admin']:settings[item.status]||[];
      const assigned=[...new Set(assignees.map(value=>value==='executor'?(staff?.yougile||board.people.admin):(board.people[value]||value)).filter(Boolean))];
      const body={columnId,title:delivered?'Проверить обе подписи':stages[item.status][1],description:'Откройте расчёт в защищённом кабинете: https://tech.gomolodost.ru/smz/?case='+item.id,assigned,completed:item.status==='closed'};
      // Persist the creation attempt before sending it. A lost response must not create a duplicate.
      if(!task) change(state=>{state.cases.find(entry=>entry.id===item.id).sync.uncertain=true});
      let remoteId;
      let failure;
      let uncertain=false;
      try {
        const result=await fetch('https://yougile.com/api-v2/tasks'+(task?'/'+encodeURIComponent(task):''),{
          method:task?'PUT':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)
        });
        if(!result.ok) {
          failure='YouGile HTTP '+result.status;
          uncertain=!task && result.status>=500;
        } else {
          remoteId=task || (await result.json()).id;
          if(!remoteId) {failure='YouGile не вернул ID'; uncertain=true}
        }
      } catch {
        failure='Ответ YouGile не получен';
        uncertain=!task;
      }
      change(state=>{
        const current=state.cases.find(entry=>entry.id===item.id);
        current.sync={task:remoteId||task,pending:Boolean(failure)||current.version!==item.version||current.sync.generation!==item.sync.generation,generation:current.sync.generation,error:failure,uncertain,next:failure?Date.now()+300000:0};
      });
    }
  } finally {
    busy=false;
  }
}

