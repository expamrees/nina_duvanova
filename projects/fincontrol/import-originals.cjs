const {DatabaseSync,backup}=require('node:sqlite'),fs=require('node:fs'),path=require('node:path');
const assert=require('node:assert/strict'),sha=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const dir=path.resolve(process.env.SMZ_DATA_DIR||'data'),batch='drive-20261225';
const read=n=>{const b=Buffer.alloc(n);let p=0;while(p<n){const k=fs.readSync(0,b,p,n-p,null);if(!k)throw Error('Incomplete stream');p+=k}return b};
async function run(){
 process.umask(0o077);
 const src=new DatabaseSync(path.join(dir,'smz.sqlite'),{readOnly:true});
 const manifest=JSON.parse(read(read(4).readUInt32BE()).toString());
 assert.equal(manifest.length,621);
 const space=fs.statfsSync(dir),target=path.join(dir,'originals.sqlite');
 const room=space.bavail*space.bsize;
 const reserve=fs.statSync(path.join(dir,'smz.sqlite')).size+(fs.existsSync(target)?fs.statSync(target).size:0)+1250000000;
 assert.ok(room>reserve,'Insufficient backup space');
 const save=path.join(dir,'before-originals-'+Date.now());
 fs.mkdirSync(save,{mode:0o700});
 await backup(src,path.join(save,'smz.sqlite'));
 const copy=new DatabaseSync(path.join(save,'smz.sqlite'),{readOnly:true});
 assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');
 const had=fs.existsSync(target),vault=new DatabaseSync(target);
 if(had)await backup(vault,path.join(save,'originals.sqlite'));
 vault.exec("PRAGMA busy_timeout=10000;\nCREATE TABLE IF NOT EXISTS originals (hash TEXT PRIMARY KEY,bytes BLOB NOT NULL);\nCREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, hash TEXT NOT NULL REFERENCES originals(hash), batch TEXT NOT NULL, meta TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0);\nCREATE INDEX IF NOT EXISTS by_batch ON entries(batch);\nCREATE TABLE IF NOT EXISTS activity (id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL);\nCREATE TABLE IF NOT EXISTS batches(id TEXT PRIMARY KEY, active INTEGER NOT NULL);");
 const hash=sha(JSON.stringify(manifest));
 const insert=vault.prepare('INSERT OR IGNORE INTO originals VALUES(?,?)'),find=vault.prepare('SELECT bytes FROM originals WHERE hash=?');
 const add=vault.prepare('INSERT OR IGNORE INTO entries(id,hash,batch,meta) VALUES(?,?,?,?)');
 const history=copy.prepare('SELECT owner,body FROM contractor_history').all().map(r=>({...JSON.parse(r.body),owner:r.owner}));
 const state=JSON.parse(copy.prepare('SELECT json FROM state WHERE id=1').get().json);
 const rows=state.cases.filter(c=>['2026-11','2026-12'].includes(c.period)&&!c.testRun&&c.status!=='cancelled'&&(c.document||c.documentDraft||c.paid||c.reports?.length||c.work?.length||c.paymentTransition));
 const users=state.users.filter(u=>u.role==='staff'&&!u.guest&&!u.testRun);
 const audit=rows.filter(c=>users.some(u=>u.id===c.owner)).map(c=>{
 const u=users.find(u=>u.id===c.owner),d=c.document||c.documentDraft?.document||{};
 const cd=d.contract?.date||c.workContractDate||c.paymentTransition?.contractDate;
 const k=u.contracts?.find(k=>k.date===cd);
 return {id:c.id,owner:u.id,name:u.name,period:c.period,label:c.label,status:c.status,contract:cd,type:k?.type,ends:k?.ends,renewal:!!k?.renewals?.length,
 first:!!c.contractorFirst,number:d.number,orderDate:d.orderDate,actDate:d.actDate,start:d.start,end:d.end,total:d.total,paid:c.paid&&{date:c.paid.date,amount:c.paid.amount},generated:!!c.document};
 });
 const files=[],lookup=copy.prepare('SELECT bytes FROM files WHERE id=?');
 let added=0,verified=0,linked=0;
 const store=(id,hash,bytes,group,m)=>{
 insert.run(hash,bytes);
 assert.equal(sha(find.get(hash).bytes),hash);
 const n=add.run(id,hash,group,JSON.stringify(m)).changes;
 if(!n)assert.equal(vault.prepare('SELECT hash FROM entries WHERE id=?').get(id).hash,hash);
 return n;
 };
 vault.exec('BEGIN IMMEDIATE');
 try{
 for(const m of manifest){
   assert.ok(Number.isInteger(m.size)&&m.size>=0&&m.size<25000000);
   const b=read(m.size);
   assert.equal(sha(b),m.hash);
   const h=history.find(h=>h.name===m.history);
   const exact=h?.rows.some(r=>r.source===m.source&&r.id===m.row);
   const candidate=h?.owner||'';
   const owner=exact?candidate:'';
   if(owner)linked++;
   added+=store(batch+'-'+m.source,m.hash,b,batch,{...m,candidate,owner,verified:false});
   verified++;
 }
 assert.equal(vault.prepare('SELECT count(*) n FROM entries WHERE batch=?').get(batch).n,621);
 assert.equal(vault.prepare('SELECT count(distinct hash) n FROM entries WHERE batch=?').get(batch).n,614);
 for(const f of state.files){
  if(!users.some(u=>u.id===f.owner)||!['contract','contract-renewal-signed','signed','act','receipt','payment','calculation','generated-act'].includes(f.type))continue;
  const c=state.cases.find(c=>c.id===f.item&&c.owner===f.owner);
  if(f.item&&(!c||c.testRun||c.status==='cancelled'))continue;
  const data=lookup.get(f.id)?.bytes;
  const meta={id:f.id,type:f.type,owner:f.owner,contract:f.contractDate||'',item:f.item||'',size:data?.length||0,verified:!!f.signatureVerified};
  if(data?.length){
   meta.hash=sha(data);
   store('live-'+f.id,meta.hash,data,'portal',{...meta,name:f.name,period:c?.period||'',kind:['signed','act','generated-act'].includes(f.type)?'pair':f.type==='contract-renewal-signed'?'renewal':f.type,at:f.at});
  }
  files.push(meta);
 }
 vault.prepare('INSERT OR IGNORE INTO batches VALUES(?,1)').run(batch);
 vault.prepare('INSERT OR IGNORE INTO batches VALUES(?,1)').run('portal');
 vault.prepare('INSERT INTO activity(at,actor,action,detail) VALUES(?,?,?,?)').run(new Date().toISOString(),'import','verify',JSON.stringify({batch,hash,added,verified}));
 vault.exec('COMMIT');
 }catch(e){vault.exec('ROLLBACK');throw e}
 assert.equal(vault.prepare('PRAGMA quick_check').get().quick_check,'ok');
 vault.close();copy.close();src.close();
 console.log(JSON.stringify({batch,added,verified,linked,hash,backup:path.basename(save),audit,files}));
}
run().catch(e=>{console.error(e.message);process.exitCode=1});
