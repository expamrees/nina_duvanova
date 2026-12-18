import {db} from './store.mjs';
import {normalizeBusiness,businessKinds,businessHistoryStart} from './analytics.mjs';
import {previousClubMonth} from './club.mjs';

db.exec(`CREATE TABLE IF NOT EXISTS analytics_rows(kind TEXT NOT NULL,id TEXT NOT NULL,json TEXT NOT NULL,PRIMARY KEY(kind,id));
  CREATE TABLE IF NOT EXISTS analytics_meta(kind TEXT PRIMARY KEY,json TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS analytics_registration_month ON analytics_rows(kind,substr(json_extract(json,'$.registered'),1,7));`);
let cache=null,cacheKey='';
export function analyticsMetadata() {
  return Object.fromEntries(db.prepare('SELECT kind,json FROM analytics_meta').all().map(row=>[row.kind,JSON.parse(row.json)]));
}
export function storeAnalytics(kind,payload,job) {
  const result=normalizeBusiness(kind,payload);
  // One malformed row must not make a replacement snapshot silently incomplete.
  if(result.rejected)throw new Error('Analytics rows require review');
  return publishAnalytics(kind,result.rows,job);
}
export function publishAnalytics(kind,rows,job) {
  db.exec('SAVEPOINT analytics_import');
  try {
    if(job.full)db.prepare('DELETE FROM analytics_rows WHERE kind=?').run(kind);
    const insert=db.prepare('INSERT INTO analytics_rows(kind,id,json) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET json=excluded.json');
    let count=0;
    for(const row of rows){insert.run(kind,row.id,JSON.stringify(row));count++;}
    const old=analyticsMetadata()[kind]||{};
    const historyMonths=[...new Set([...(old.historyMonths||[]),...(job.historyMonth?[job.historyMonth]:[])])].sort();
    const covered=new Set(historyMonths);
    let month=previousClubMonth((old.currentThrough||job.to).slice(0,7));
    while(month>=businessHistoryStart&&covered.has(month))month=previousClubMonth(month);
    const historyComplete=Boolean(job.full||old.historyComplete||old.currentThrough&&month<businessHistoryStart);
    const meta={...old,syncedAt:Date.now(),lastRows:count,historyComplete,historyMonths,
      historyAt:job.full?Date.now():old.historyAt,from:old.from&&old.from<job.from?old.from:job.from,
      to:old.to&&old.to>job.to?old.to:job.to,exportId:job.exportId,version:(old.version||0)+1};
    if(job.changes)meta.changesThrough=job.to;
    else if(!job.historyMonth)meta.currentThrough=job.to;
    db.prepare('INSERT INTO analytics_meta(kind,json) VALUES(?,?) ON CONFLICT(kind) DO UPDATE SET json=excluded.json').run(kind,JSON.stringify(meta));
    db.exec('RELEASE analytics_import');cache=null;
    return count;
  } catch(error) {db.exec('ROLLBACK TO analytics_import; RELEASE analytics_import');throw error;}
}
export function analyticsDataset(period='') {
  const meta=analyticsMetadata(),key=JSON.stringify(meta)+'|'+period;
  if(cache&&key===cacheKey)return cache;
  const result={meta};
  for(const kind of businessKinds) {
    // Keep the selected registration cohort plus customers with orders in memory;
    // unrelated lead-only profiles stay in SQLite.
    const rows=kind==='users'&&/^\d{4}-\d{2}$/.test(period)?db.prepare("SELECT json FROM analytics_rows WHERE kind='users' AND (substr(json_extract(json,'$.registered'),1,7)=? OR id IN (SELECT json_extract(json,'$.userId') FROM analytics_rows WHERE kind='orders'))").all(period):db.prepare('SELECT json FROM analytics_rows WHERE kind=?').all(kind);
    result[kind]=rows.map(row=>JSON.parse(row.json));
  }
  cache=result;cacheKey=key;return result;
}
