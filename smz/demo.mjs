
import {change,code,hash,makeCase,month,stamp,advance} from './store.mjs';

if (process.env.SMZ_DEMO !== '1' || process.env.SMZ_LOCAL !== '1') {
  throw new Error('Demo seeding requires SMZ_DEMO=1 and SMZ_LOCAL=1');
}

change(state => {
  function addTargetExamples() {
    for(const [login,name] of [['niagara','Ниагара'],['anikin','Аникин']]) {
      const email=login+'@smz.test';
      if(!state.users.some(user=>user.email===email)) state.users.push({id:code(),email,name,firstName:name,role:'staff',advertiser:true,active:true,password:hash('smz-demo-2026')});
    }
  }
  if (state.demoSeeded) {
    const ilya=state.users.find(user=>user.email==='admin@smz.test'&&user.role==='admin');
    if(ilya) {ilya.name='Илья Песочников'; ilya.canPreview=true;}
    if(!state.users.some(user=>user.email==='nina@smz.test')) state.users.push({
      id:code(),email:'nina@smz.test',name:'Нина Дуванова',role:'admin',active:true,
      password:hash('smz-demo-2026')
    });
    addTargetExamples();
    return;
  }
  if (state.users.length || state.cases.length) throw new Error('Demo requires an empty database');

  const identities = [
    ['admin','Илья Песочников','admin'],
    ['nina','Нина Дуванова','admin'],
    ['elena','Елена · куратор','curator'],
    ['demo','Анна · исполнитель','staff'],
    ['guest','Ирина · гость клуба','staff']
  ];
  const rosterPreview=process.env.SMZ_ROSTER_PREVIEW==='1';
  const users = identities.filter(([, ,role])=>!rosterPreview||role!=='staff').map(([login,name,role]) => ({
    id:code(), email:login+'@smz.test', name, role, active:true, guest:login==='guest',
    canPreview:login==='admin', password:hash('smz-demo-2026'), phrase:hash('Тестовая фраза для кабинета demo')
  }));
  state.users.push(...users);
  addTargetExamples();
  if(rosterPreview) {
    state.demoSeeded=true;
    return;
  }
  const [admin,,,staff,guest] = users;
  const period=month();
  const prior=new Date(period+'-01T12:00:00Z');
  prior.setUTCDate(0);
  const previous=prior.toISOString().slice(0,7);
  prior.setUTCDate(1);
  prior.setUTCDate(0);
  const older=prior.toISOString().slice(0,7);

  const draft=makeCase(staff.id,period);
  draft.work.push(
    {id:code(),title:'Подготовка материалов клуба',start:period+'-01',end:period+'-01',category:'main',included:false,amount:1200000,result:'Материалы для двух встреч'},
    {id:code(),title:'Дополнительная редактура рассылки',start:period+'-01',end:period+'-01',category:'extra',included:false,amount:250000,result:'Подготовлено письмо для участниц'}
  );
  const receipt=makeCase(staff.id,previous);
  receipt.reports.push({report:'Материалы клуба переданы команде',amount:1450000,work:[],at:stamp()});
  const paymentDate=new Date(Date.now()-6*86400000).toISOString().slice(0,10);
  receipt.paid={date:paymentDate,amount:1450000};
  advance(receipt,'receipt',admin,'Выплата подтверждена');
  const payment=makeCase(staff.id,older);
  payment.reports.push({report:'Оформлены материалы к встрече клуба',amount:1400000,work:[],at:stamp()});
  advance(payment,'payment',admin,'Подтверждены обе подписи');
  const talk=makeCase(guest.id,period,'Встреча клуба · приглашённый эксперт');
  talk.appearance=paymentDate;
  state.cases.push(draft,receipt,payment,talk);
  state.rules.push({id:code(),status:'receipt',days:5,message:'Отправьте чек на почту команды',enabled:true});
  state.demoSeeded=true;
});
