// Run locally in the Fincontrol container. Input contains archive metadata only.
const {DatabaseSync}=require('node:sqlite');
const {createHash}=require('node:crypto');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const db=new DatabaseSync(resolve(process.env.SMZ_DATA_DIR||'data','smz.sqlite'));
const sha=value=>createHash('sha256').update(value).digest('hex');
const normalize=s=>(String(s||'').replace(/\(.*\)/gu,'').toLowerCase().replaceAll('ё','е').match(/[а-я]+/gu)||[]).sort().join(' ');
const input=JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const batch='archive-20261225';
assert.equal(input.length,21);
assert.equal(input.flatMap(a=>a.rows).length,231);
db.exec('PRAGMA busy_timeout=10000; BEGIN IMMEDIATE');
try {
  db.exec("CREATE TABLE IF NOT EXISTS contractor_history (\n    id TEXT PRIMARY KEY, batch TEXT NOT NULL, source TEXT NOT NULL, owner TEXT UNIQUE,\n    body TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0\n  );");
  const snapshot=()=>db.prepare('SELECT json FROM state WHERE id=1').get().json;
  const before=snapshot(),state=JSON.parse(before);
  const existing=db.prepare("SELECT COUNT(*) AS n FROM contractor_history").get().n;
  const profiles=state.users.filter(u=>u.role==='staff'&&!u.guest&&!u.testRun);
  const result={batch,added:0,matched:0,pending:0,review:0,acts:0,duplicates:0,unchanged:false};
  for(const entry of input){
    const {name,rows,expected}=entry;
    const matches=profiles.filter(u=>[u.name,u.requisites?.fullName,[u.lastName,u.firstName,u.patronymic].join(' ')].some(v=>normalize(v)===normalize(name)));
    const u=matches.length===1?matches[0]:null;
    const owner=u&&expected===u.id&&rows.some(r=>r.kind==='contract'&&u.contracts?.some(c=>!c.testFixture&&c.date===r.original.date))?u.id:null;
    assert.equal(owner,expected,'Profile changed. Repeat reconciliation.');
    owner?result.matched++:result.pending++;
    const key=sha(batch+':'+name);
    const previous=db.prepare('SELECT source FROM contractor_history WHERE id=?').get(key);
    const source=sha(JSON.stringify({name,rows}));
    if(previous){assert.equal(previous.source,source);continue}
    const docs=state.cases.filter(c=>owner&&c.owner===owner);
    for(const row of rows){
      const o=row.original;
      if(row.kind==='act'){
        result.acts++;
        if(!o.accepted||!o.contract||!o.act||!o.amount||!o.actualEnd) row.notes.push('Проверьте недостающие данные акта.');
        if(rows.some(r=>r!==row&&r.kind==='act'&&r.original.contract===o.contract&&Number(r.original.act)===Number(o.act)))row.notes.push('Повтор номера акта по договору. Сверьте обе записи.');
        if(docs.some(c=>[c.document,c.documentDraft?.document].some(d=>d&&
          ((d.contract?.date===o.contract&&String(d.number)===o.act)||d.actDate===o.accepted&&o.accepted||d.orderDate===o.date&&o.date))||
          c.paid&&c.period===o.start?.slice(0,7))){
          row.notes.push('В портале найден возможный повтор. Сопоставьте с выплатой и исключите дубль.');
          result.duplicates++;
        }
      }
      if(row.kind==='contract'&&u){
        const c=u.contracts?.find(c=>c.date===o.date);
        if(c)row.notes.push('Дата совпадает с записью в портале. Сверьте тип и фактический срок. Действующая запись не менялась.');
      }
      if(row.notes.length){row.status='review';result.review++}
    }
    db.prepare('INSERT INTO contractor_history(id,batch,source,owner,body,revision) VALUES(?,?,?,?,?,0)').run(
      key,batch,source,owner,JSON.stringify({name,rows,log:[],imported:new Date().toISOString()}));
    result.added++;
  }
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM contractor_history').get().n,existing+result.added);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM contractor_history WHERE batch=?').get(batch).n,21);
  assert.equal(sha(snapshot()),sha(before));
  result.unchanged=true;
  db.exec('COMMIT');
  console.log(JSON.stringify(result));
} catch(e){db.exec('ROLLBACK');throw e}
finally{db.close()}
