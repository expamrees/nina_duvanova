// Park the imported batch without deleting the original rows or administrator decisions.
const {DatabaseSync}=require('node:sqlite');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const batch='archive-20261225';
assert.ok(['park','restore'].includes(process.argv[2])&&process.argv[3]===batch,'Specify park or restore followed by the batch ID');
const db=new DatabaseSync(resolve(process.env.SMZ_DATA_DIR||'data','smz.sqlite'));
db.exec('PRAGMA busy_timeout=10000; BEGIN IMMEDIATE');
try {
  db.exec('CREATE TABLE IF NOT EXISTS parked_history AS SELECT * FROM contractor_history WHERE 0');
  const tables=['contractor_history','parked_history'];
  const [from,to]=process.argv[2]==='park'?tables:tables.reverse();
  assert.equal(db.prepare('SELECT count(*) n FROM '+to+' WHERE batch=?').get(batch).n,0);
  assert.equal(db.prepare('INSERT INTO '+to+' SELECT * FROM '+from+' WHERE batch=?').run(batch).changes,21);
  assert.equal(db.prepare('DELETE FROM '+from+' WHERE batch=?').run(batch).changes,21);
  db.exec('COMMIT');
} catch(error){ db.exec('ROLLBACK');throw error }
finally{ db.close() }
