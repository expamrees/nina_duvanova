import {randomInt} from 'node:crypto';
import {MAX_PAYMENT_POSITIONS} from './payment-documents.mjs';

const careEmails=new Set([
  'account-004@example.test','account-019@example.test','account-013@example.test',
  'account-007@example.test','account-005@example.test','account-012@example.test'
]);

export const isCareContractor=user=>user?.role==='staff'&&(
  (user.testRun&&user.careTeam)||careEmails.has(String(user.email||'').toLowerCase()));

export const careCatalog=[
  ['inbox','Сообщения и обращения','service',[
    ['inbox-review','Первичная обработка входящих обращений участников','обращение'],
    ['unanswered','Подготовка и отправка ответов на сообщения участников','сообщение'],
    ['clarifications','Уточнение информации по обращениям участников','обращение'],
    ['urgent','Обработка срочных обращений и передача ответственным','обращение'],
    ['follow-up','Повторная связь с участниками по открытым обращениям','обращение'],
    ['status','Информирование участников о статусе обращений','сообщение'],
    ['resolved','Подтверждение решения и закрытие обращений','обращение']
  ]],
  ['programs','Консультации по программам','service',[
    ['program-format','Консультирование участников по формату и содержанию учебных программ','консультацию'],
    ['program-selection','Разъяснение различий между программами и тарифами','запрос клиента'],
    ['program-start','Информирование о старте программы и порядке участия','сообщение'],
    ['program-schedule','Подготовка ответов на вопросы о расписании и продолжительности обучения','запрос клиента'],
    ['program-materials','Консультирование по использованию учебных материалов','консультацию'],
    ['program-conditions','Разъяснение условий участия и сроков доступа','запрос клиента'],
    ['program-navigation','Помощь в поиске нужных уроков и материалов программы','обращение']
  ]],
  ['access','Доступ и личный кабинет','service',[
    ['first-login','Помощь при первом входе в личный кабинет','обращение'],
    ['login-recovery','Сопровождение восстановления доступа к личному кабинету','запрос на восстановление'],
    ['account-contacts','Уточнение контактных данных для восстановления доступа','запрос на восстановление'],
    ['payments-access','Проверка наличия доступа к оплаченным программам','запрос на проверку доступа'],
    ['platform-navigation','Консультирование по навигации на учебной платформе','консультацию'],
    ['password-instructions','Отправка инструкций по восстановлению пароля','сообщение'],
    ['missing-materials','Обработка обращений об отсутствующих уроках или материалах','обращение']
  ]],
  ['orders','Заказы и оплаты','service',[
    ['checkout','Помощь с оформлением заказа на программу','заказ'],
    ['payment-options','Разъяснение доступных способов оплаты','запрос клиента'],
    ['payment-status','Уточнение статуса оплаты по обращениям участников','обращение'],
    ['payment-error','Сопровождение обращений по ошибкам оплаты','обращение'],
    ['payment-link','Отправка участникам актуальных ссылок для оплаты','сообщение'],
    ['refund-request','Приём и передача обращений о возврате ответственному сотруднику','запрос на возврат'],
    ['receipt-request','Обработка обращений по получению платёжных документов','обращение']
  ]],
  ['events','Вебинары и встречи','service',[
    ['event-registration','Помощь с регистрацией на вебинары и встречи','запрос на регистрацию'],
    ['event-links','Отправка участникам ссылок для подключения','сообщение'],
    ['event-time','Ответы на вопросы о времени и формате онлайн-встреч','запрос клиента'],
    ['event-join','Помощь при подключении к онлайн-встречам','обращение'],
    ['event-recordings','Обработка запросов на доступ к записям вебинаров','запрос клиента'],
    ['event-reminders','Отправка напоминаний о предстоящих мероприятиях','сообщение'],
    ['event-changes','Информирование об изменениях расписания мероприятий','сообщение'],
    ['webinar-support','Сопровождение участников во время вебинара','вебинар']
  ]],
  ['technical','Технические обращения','service',[
    ['tech-diagnosis','Сбор сведений о технических проблемах участников','техническое обращение'],
    ['tech-steps','Разъяснение шагов для устранения типовых технических проблем','консультацию'],
    ['tech-escalate','Передача технических обращений профильным специалистам','техническое обращение'],
    ['tech-media','Помощь при проблемах с воспроизведением видео и аудио','техническое обращение'],
    ['tech-device','Консультирование по работе учебной платформы на разных устройствах','консультацию'],
    ['tech-notifications','Обработка обращений о неполученных письмах и уведомлениях','обращение'],
    ['tech-result','Сверка решения технических проблем с участниками','техническое обращение']
  ]],
  ['community','Чаты и сопровождение','service',[
    ['chat-access','Помощь со вступлением в чаты участников','запрос на вступление'],
    ['chat-rules','Разъяснение правил общения в учебных сообществах','запрос клиента'],
    ['chat-inbox','Обработка вопросов участников в чатах программ','сообщение'],
    ['chat-routing','Передача учебных вопросов кураторам и специалистам','вопрос'],
    ['chat-moderation','Модерация сообщений в чатах участников','сообщение'],
    ['chat-announcements','Размещение согласованных объявлений в чатах','объявление'],
    ['chat-feedback','Сбор и передача обратной связи от участников','отзыв'],
    ['support-mailing','Отправка согласованных рассылок участникам','сообщение'],
    ['client-survey','Проведение опроса участников по согласованному заданию','опрошенного участника']
  ]],
  ['operations','Работа с обращениями внутри команды','service',[
    ['ops-routing','Распределение обращений по темам и ответственным сотрудникам','обращение'],
    ['ops-records','Учёт обращений и обновление их статусов','обращение'],
    ['ops-handoff','Передача открытых обращений между сменами отдела заботы','обращение'],
    ['ops-repeats','Группировка повторяющихся вопросов участников','вопрос'],
    ['ops-quality','Проверка полноты ответов на обращения участников','ответ'],
    ['ops-check','Сверка открытых обращений с ответственными сотрудниками','обращение'],
    ['ops-faq-review','Проверка актуальности готовых инструкций и ответов отдела заботы','инструкцию'],
    ['feedback-analysis','Анализ причин повторных обращений по согласованной выборке','анализ'],
    ['client-feedback-analysis','Анализ клиентских отзывов','анализ']
  ]],
  ['materials','Подготовленные и переданные материалы','work',[
    ['mat-faq','Памятка с ответами на частые вопросы участников','памятку'],
    ['mat-access','Иллюстрированная инструкция по входу на учебную платформу','инструкцию'],
    ['mat-event','Памятка по подключению к вебинару','памятку'],
    ['mat-templates','Комплект письменных шаблонов ответов отдела заботы','комплект'],
    ['mat-onboard','Руководство по началу обучения для новых участников','руководство'],
    ['mat-troubleshoot','Справочник по устранению типовых проблем с доступом','справочник'],
    ['mat-staff','Инструкция для сотрудников по обработке обращений','инструкцию'],
    ['mat-video','Видеоинструкция по работе с личным кабинетом','видеоинструкцию']
  ]]
].map(([id,title,kind,items])=>({
  id,title,kind,items:items.map(([id,title,unit])=>({id,title,kind,unit}))
}));

export const carePositionById=new Map(careCatalog.flatMap(group=>group.items.map(item=>[item.id,item])));

export const careChannels=[
  ['salesbot','Сейлбот'],['getcourse','Геткурс'],['senler','Сенлер'],['vk','ВКонтакте'],
];
export const careMessagingPositions=new Set(['inbox-review','unanswered','clarifications','chat-inbox','support-mailing']);

const demoRatesByUnit={
  'сообщение':40,'обращение':120,'консультацию':250,'запрос клиента':90,
  'техническое обращение':200,'вебинар':900,'анализ':700,'опрошенного участника':80,
  'инструкцию':1500,'памятку':1000,'видеоинструкцию':2400,'руководство':1700,
  'справочник':2100,'комплект':1400
};
const demoOverrides={'payment-link':30,'event-links':30,'support-mailing':20,'event-join':150};
export const demoCareRates=Object.fromEntries([...carePositionById.values()].map(position=>
  [position.id,demoOverrides[position.id]??demoRatesByUnit[position.unit]??110]));
const careRatesByUnit={
  'сообщение':100,'обращение':110,'консультацию':120,'запрос клиента':130,
  'техническое обращение':140,'вебинар':150,'анализ':160,'опрошенного участника':170,
  'инструкцию':180,'памятку':190,'видеоинструкцию':200,'руководство':210,
  'справочник':220,'комплект':230,'запрос на регистрацию':240,'вопрос':250,'ответ':260,
  'запрос на восстановление':270,'запрос на проверку доступа':280,'заказ':290,
  'запрос на возврат':300,'запрос на вступление':310,'объявление':320,'отзыв':330
};
const careRateOverrides={'payment-link':340,'event-links':350,'support-mailing':360,'event-join':370};
export const defaultCareRates=Object.fromEntries([...carePositionById.values()].map(position=>
  [position.id,careRateOverrides[position.id]??careRatesByUnit[position.unit]]));
export const CARE_TOLERANCE=500;
export const CARE_MIN_POSITIONS=3;
export const CARE_MAX_POSITIONS=MAX_PAYMENT_POSITIONS;

export function careRatesFor(state,period,testRun=false) {
  if(testRun&&state.testRun) return demoCareRates;
  const editions=state.careRates||{};
  const active=Object.keys(editions).filter(month=>month<=period).sort().at(-1);
  return active?editions[active]:defaultCareRates;
}

function shuffle(values) {
  const items=[...values];
  for(let index=items.length-1;index>0;index--) {
    const other=randomInt(index+1);
    [items[index],items[other]]=[items[other],items[index]];
  }
  return items;
}

export function sampleCareRows(totalCents) {
  if(totalCents%100||totalCents<=0) return [];
  const total=totalCents/100;
  const limit=position=>position.kind==='work'?3:['вебинар','анализ'].includes(position.unit)?8:20;
  const pool=[...carePositionById.values()];
  const capacities=pool.map(position=>limit(position)*demoCareRates[position.id]).sort((a,b)=>b-a);
  const max=capacities.slice(0,CARE_MAX_POSITIONS).reduce((sum,value)=>sum+value,0);
  if(total>max+CARE_TOLERANCE) return [];
  const platforms=shuffle(careChannels.map(([,label])=>label)).slice(0,2).join(', ');
  const line=(position,quantity)=>({position,unit:position.unit,quantity:String(quantity),
    price:String(demoCareRates[position.id]),platforms:position.kind==='service'?platforms:''});
  let closest=[], distance=CARE_TOLERANCE+1;
  for(let attempt=0;attempt<50;attempt++) {
    const possibleCounts=Array.from({length:CARE_MAX_POSITIONS-CARE_MIN_POSITIONS+1},(_,index)=>CARE_MIN_POSITIONS+index)
      .filter(count=>capacities.slice(0,count).reduce((sum,value)=>sum+value,0)>=total-CARE_TOLERANCE);
    const count=possibleCounts[randomInt(possibleCounts.length)];
    const available=shuffle(pool);
    const rows=[];
    let remaining=total;
    for(let index=0;index<count-2;index++) {
      const budget=Math.max(1,Math.round(remaining/(count-index)));
      const candidates=available.filter(position=>(index>=3||position.kind==='service')&&demoCareRates[position.id]<=budget*1.25);
      if(!candidates.length) break;
      const position=candidates[randomInt(candidates.length)];
      const price=demoCareRates[position.id];
      const target=Math.max(1,Math.min(limit(position),Math.round(budget/price)));
      const quantity=randomInt(Math.max(1,target-4),Math.min(limit(position),target+3)+1);
      const amount=price*quantity;
      if(amount>=remaining) break;
      rows.push(line(position,quantity));
      available.splice(available.indexOf(position),1);
      remaining-=amount;
    }
    if(rows.length!==count-2) continue;
    const needed=Math.max(0,3-rows.filter(row=>row.position.kind==='service').length);
    for(const [index,left] of available.entries()) {
      const price=demoCareRates[left.id];
      for(const right of available.slice(index+1)) {
        if(Number(left.kind==='service')+Number(right.kind==='service')<needed) continue;
        const rightPrice=demoCareRates[right.id];
        for(let quantity=1;quantity<=limit(left);quantity++) {
          const other=Math.max(1,Math.min(limit(right),Math.round((remaining-price*quantity)/rightPrice)));
          const gap=Math.abs(remaining-price*quantity-rightPrice*other);
          if(gap<distance) {
            closest=[...rows,line(left,quantity),line(right,other)];
            distance=gap;
            if(gap===0||gap===Math.min(total%5,5-total%5)) return closest;
          }
        }
      }
    }
  }
  return closest;
}
