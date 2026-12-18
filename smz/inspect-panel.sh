#!/usr/bin/env bash
set -euo pipefail
umask 077
for container in fincontrol-smz care-tech-requests-app-1 petersburg-culture-caddy-1; do
  docker inspect --format '{{json .Name}} {{json .Config.Image}} {{json .Mounts}} {{json .NetworkSettings.Networks}}' "$container"
done
docker exec -i -w /app fincontrol-smz node --input-type=module - <<'JS'
import {read,db} from './store.mjs';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
try {
 const state=read();
 console.log(JSON.stringify({panelUsers:state.users.map(user=>({id:user.id,email:user.email,role:user.role,active:user.active,advertiser:user.advertiser})),
  counts:Object.fromEntries(['cases','expenses','adReports','adWeeklyReports','files','gcExports'].map(key=>[key,state[key]?.length||0])),
  code:Object.fromEntries(['server.mjs','view.mjs','store.mjs'].map(name=>[name,createHash('sha256').update(readFileSync(name)).digest('hex')]))},null,2));
}finally{db.close();}
JS
docker exec -i -w /app care-tech-requests-app-1 node --input-type=module - <<'JS'
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const db=new DatabaseSync(resolve(process.env.DATA_DIR||'data','requests.sqlite'),{readOnly:true});
try {
 console.log(JSON.stringify({requestsUsers:db.prepare('SELECT id,name,email,role,active FROM users').all(),
  tickets:db.prepare('SELECT count(*) AS count FROM tickets').get(),
  sourceHash:createHash('sha256').update(readFileSync('server.mjs')).digest('hex')},null,2));
}finally{db.close();}
JS
docker exec petersburg-culture-caddy-1 sh -c 'cat /etc/caddy/Caddyfile' |
  python3 -c 'import re,sys; text=sys.stdin.read(); match=re.search(r"(?ms)^tech\.gomolodost\.ru\s*\{.*?^\}",text); print(match[0] if match else "Блок домена не выделен автоматически")'
