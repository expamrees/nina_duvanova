import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { change, db } from './store.mjs';

const input=JSON.parse(readFileSync(0,'utf8'));
if(!Array.isArray(input)||input.some(user=>!Number.isInteger(user.id)||typeof user.email!=='string'||!['admin','lead','agent','tech'].includes(user.role))) {
  throw new Error('Неожиданный формат сотрудников сервиса заявок');
}
try {
  const result=change(state=>{
    const addresses=new Set();
    const merged=[];
    for(const source of input) {
      const email=source.email.trim().toLowerCase();
      if(addresses.has(email)) throw new Error('Дублирующаяся почта в сервисе заявок: '+email);
      addresses.add(email);
      const candidates=state.users.filter(user=>user.email.trim().toLowerCase()===email);
      if(candidates.length>1) throw new Error('Дублирующаяся почта в панели: '+email);
      let user=candidates[0];
      if(user&&user.requestsId&&user.requestsId!==source.id) throw new Error('Конфликт связи аккаунтов: '+email);
      if(!user) {
        user={id:randomUUID(),name:source.name,email,role:'staff',active:Boolean(source.active),requestsOnly:true};
        state.users.push(user);
      }
      user.requestsId=source.id;
      user.requestsRole=source.active?source.role:'';
      if(source.active&&!user.active) {
        user.financeDisabled=true;
        user.active=true;
      }
      merged.push({email,requestsId:source.id,panelId:user.id,active:user.active});
    }
    state.panelMigration={version:1,at:new Date().toISOString()};
    return merged;
  });
  console.log(JSON.stringify(result,null,2));
} finally {db.close();}
