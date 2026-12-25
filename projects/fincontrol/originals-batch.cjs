// Disable or restore an imported batch without modifying entries, decisions, or payouts.
const {DatabaseSync}=require('node:sqlite');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const mode=process.argv[2],batch='drive-20261225';
assert.ok(['park','restore'].includes(mode)&&process.argv[3]===batch);
const db=new DatabaseSync(resolve(process.env.SMZ_DATA_DIR||'data','originals.sqlite'));
db.exec('PRAGMA busy_timeout=10000; BEGIN IMMEDIATE');
try{
  assert.equal(db.prepare('UPDATE batches SET active=? WHERE id=?').run(Number(mode==='restore'),batch).changes,1);
  db.prepare('INSERT INTO activity(at,actor,action,detail) VALUES(?,?,?,?)').run(new Date().toISOString(),'operator',mode,JSON.stringify({batch}));
  db.exec('COMMIT');
} catch(error){db.exec('ROLLBACK');throw error}
finally{db.close()}
