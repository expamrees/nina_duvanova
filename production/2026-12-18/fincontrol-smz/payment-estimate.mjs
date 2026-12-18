import {careRatesFor,CARE_MIN_POSITIONS,CARE_MAX_POSITIONS} from './care-services.mjs';
import {roundUnitPrice,paymentContractForCase} from './payment-documents.mjs';
import {contractorCatalogs,contractorGroups} from './contractor-catalogs.mjs';

const careAliases=[
  [/рассыл/iu,'support-mailing'],
  [/опрос/iu,'client-survey'],
  [/сопровожд.*вебинар/iu,'webinar-support'],
  [/анализ.*отзыв/iu,'client-feedback-analysis'],
  [/консультац/iu,'program-format']
];
const key=title=>title.trim().toLocaleLowerCase('ru').replace(/ё/g,'е');
const maxQuantity=unit=>{
  if(/сообщен|обращен|запрос|заявк|опрошенн/iu.test(unit)) return 2000;
  if(/вебинар|анализ|сценар|комплект|отч[её]т/iu.test(unit)) return 20;
  if(/час/iu.test(unit)) return 120;
  return 120;
};

function estimateQuantities(rates,total) {
  const count=rates.length;
  const limits=rates.map(({unit})=>maxQuantity(unit));
  const base=rates.reduce((sum,row)=>sum+row.rate,0);
  const extra=total-base;
  const suggested=rates.map(({rate},index)=>Math.max(1,Math.min(limits[index],Math.round(total/count/rate))));
  if(extra<0||extra>250000) return suggested;

  // Each row records which remainders can be made by the positions after it.
  const reachable=Array.from({length:count+1},()=>new Uint8Array(extra+1));
  reachable[count][0]=1;
  for(let index=count-1;index>=0;index--) {
    const {rate}=rates[index], following=reachable[index+1], current=reachable[index];
    const window=rate*limits[index];
    for(let offset=0;offset<rate&&offset<=extra;offset++) {
      let possible=0;
      for(let value=offset;value<=extra;value+=rate) {
        possible+=following[value]-(value>=window?following[value-window]:0);
        current[value]=Number(possible>0);
      }
    }
  }
  let remaining=extra;
  while(remaining>0&&!reachable[0][remaining]) remaining--;
  return rates.map(({rate},index)=>{
    let best=0,distance=Infinity;
    const max=Math.min(limits[index]-1,Math.floor(remaining/rate));
    for(let added=0;added<=max;added++) {
      const difference=Math.abs(added+1-suggested[index]);
      if(difference<distance&&reachable[index+1][remaining-added*rate]) {
        best=added;
        distance=difference;
      }
    }
    remaining-=best*rate;
    return best+1;
  });
}

const positionThresholds=[40000,50000,65000];

function catalogPositions(item,catalogs,positions,budget) {
  const offset=[...item.id].reduce((sum,char)=>sum+char.codePointAt(0),0);
  const count=Math.min(positions.length,CARE_MAX_POSITIONS,
    CARE_MIN_POSITIONS+positionThresholds.filter(threshold=>budget>=threshold).length);
  const affordable=positions.filter(position=>position.rate<=budget/count);
  const pool=affordable.length>=count?affordable:[...positions].sort((a,b)=>a.rate-b.rate).slice(0,count);
  const remaining=catalogs.map(group=>{
    const entries=pool.filter(position=>position.group===group);
    const start=entries.length?offset%entries.length:0;
    return [...entries.slice(start),...entries.slice(0,start)];
  }).filter(entries=>entries.length);
  const selected=[];
  const sections=new Set();
  while(selected.length<count) {
    for(const entries of remaining) {
      if(!entries.length||selected.length===count) continue;
      const next=entries.findIndex(position=>!sections.has(position.section));
      const [position]=entries.splice(Math.max(0,next),1);
      selected.push(position);
      sections.add(position.section);
    }
  }
  return selected;
}

export function suggestPaymentRows(state,item,user,rows) {
  const authorOrder=paymentContractForCase(user,item)?.type==='author';
  const groups=contractorGroups(user);
  const catalogs=groups.length?[...new Set(groups)]:['assistant','care'];
  const care=catalogs.includes('care')?careRatesFor(state,item.period,user.testRun):{};
  const positions=catalogs.flatMap(group=>contractorCatalogs[group].catalog.flatMap(section=>section.items.map(position=>({
    ...position,group,section:section.id,unit:position.unit||position.suggestedUnit||(position.kind==='work'?'произведение':'услугу'),
    rate:group==='care'?care[position.id]:position.defaultRate
  })))).filter(row=>(!authorOrder||row.kind==='work')&&roundUnitPrice(row.rate*100));
  const byTitle=new Map(positions.map(position=>[key(position.title),position]));
  const byId=new Map(positions.map(position=>[position.id,position]));
  const sourceRows=rows.filter(row=>row.title).slice(0,20);
  const fixed=sourceRows.filter(row=>row.unit&&row.quantity&&roundUnitPrice(row.price)&&row.amount>0);
  const unknown=sourceRows.filter(row=>!fixed.includes(row)).map(row=>{
    const match=byTitle.get(key(row.title))||byId.get(careAliases.find(([pattern])=>pattern.test(row.title))?.[1]);
    const comparable=positions.filter(position=>position.kind===(row.kind||'service')).map(position=>position.rate).sort((a,b)=>a-b);
    const fallbackRate=comparable[Math.floor(comparable.length/2)]||500;
    return {...row,unit:row.unit||match?.unit||(row.kind==='work'?'материал':'согласованный объём работ'),
      rate:row.price>0?Math.max(10,Math.round(row.price/1000)*10):match?.rate||fallbackRate};
  });
  const budget=item.paymentTransition.amount/100-fixed.reduce((sum,row)=>sum+row.amount/100,0);
  if(!sourceRows.length) {
    unknown.push(...catalogPositions(item,catalogs,positions,budget));
  }
  const rated=unknown.filter(row=>row.unit&&Number.isSafeInteger(row.rate)&&row.rate>0);
  const quantities=rated.length?estimateQuantities(rated,budget):[];
  return [...fixed,...unknown.map(row=>{
    const index=rated.indexOf(row);
    if(index<0) return row;
    const quantity=String(quantities[index]),price=row.rate*100;
    return {...row,quantity,price,amount:price*Number(quantity)};
  })];
}
