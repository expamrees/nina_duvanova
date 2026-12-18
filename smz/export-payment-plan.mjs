import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {contractorGroups} from './contractor-catalogs.mjs';
import {expiryMessage,moscowToday,paymentContractForCase,paymentContracts,periodWithinContract,renewalContext,transitionContractName} from './payment-documents.mjs';
import {adminRows,paymentPlanAmount} from './payment-plan.mjs';

const options=process.argv.slice(2);
const date=moscowToday();
const period=options.find(option=>option!=='--base64')||date.slice(0,7);
if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)||period>date.slice(0,7)) throw new Error('Укажите расчётный месяц в формате ГГГГ-ММ');

function workFields(row) {
  const {title,kind,unit,quantity,price,amount,start,end,components}=row;
  return {title,kind,unit,quantity,priceKopecks:price,amountKopecks:amount,start,end,
    ...(components?.length?{components:components.map(workFields)}:{})};
}
const contractFields=({date,ends,next})=>({start:date,end:ends||null,nextDocumentNumber:next||1});

const db=new DatabaseSync(resolve(process.env.SMZ_DATA_DIR||'data','smz.sqlite'),{readOnly:true});
try {
  const state=JSON.parse(db.prepare('SELECT json FROM state WHERE id=1').get().json);
  const payouts=adminRows(state,period).map(({user,item})=>{
    const stage=item?.paymentTransition;
    const document=item?.document||item?.documentDraft?.document;
    const report=item?.reports.at(-1);
    const source=item?.careSource||item?.workSource||item?.copySource;
    const contract=paymentContractForCase(user,item);
    const latest=paymentContracts(user).find(entry=>!entry.testFixture);
    const renew=renewalContext(user,date)?.renewal;
    const workPeriod=item?.workPeriod||stage?.period||(source?.start?{start:source.start,end:source.end}:null);
    const names=transitionContractName(user);
    const {fixed,extra,amount}=paymentPlanAmount(user,item,period);
    return {contractorId:user.id,caseId:item?.id||null,displayName:user.name,fullNameOnContract:names.fullName||null,
      ...names.parts,groups:contractorGroups(user),active:Boolean(user.active),status:item?.status||null,
      amountKopecks:amount,fixedKopecks:fixed,extraKopecks:extra,paidKopecks:item?.paid?.amount||0,
      contract:contract?contractFields(contract):null,contracts:paymentContracts(user).map(contractFields),
      latestContract:latest?contractFields(latest):null,contractExpiry:expiryMessage(latest,date)||null,
      renewalStatus:renew?.submission?'submitted':renew?'draft':null,
      documentContractDate:document?.contract?.date||null,
      workPeriod,documentDates:item?.documentDates||stage?.dates||null,
      reservedDocumentNumber:item?.document?.number||item?.documentDraft?.number||null,
      periodWithinContract:workPeriod?periodWithinContract(contract,workPeriod.start,workPeriod.end):null,
      documentWork:document?.services?.map(workFields)||[],confirmedWork:stage?.rows?.map(workFields)||[],
      submittedWork:report?.work?.map(workFields)||[],savedWork:(item?.work||[]).map(workFields),
      confirmedSource:source?{start:source.start,end:source.end,orderDate:source.orderDate,
        actDate:source.actDate,contractDate:source.contractDate,report:source.report}:null};
  });
  const json=JSON.stringify({period,exportedAt:new Date().toISOString(),payouts},null,2);
  console.log(options.includes('--base64')?Buffer.from(json,'utf8').toString('base64'):json);
} finally {
  db.close();
}
