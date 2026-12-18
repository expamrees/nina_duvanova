import {readFileSync} from 'node:fs';
import {tickGcExports,upgradeBusinessQueue,setGcWorkerStatus} from './getcourse.mjs';

process.on('disconnect', () => process.exit(0));

let phase='idle';
let jobId=null;
let busy=false;
function report(next,job=null) {
  phase=next;
  jobId=job;
  setGcWorkerStatus(phase,jobId);
}
async function tick() {
  let maintenance = false;
  try {
    maintenance = JSON.parse(readFileSync(new URL('./panel-requests.local.json', import.meta.url), 'utf8')).maintenance;
  } catch {}
  try {
    if(busy){setGcWorkerStatus(phase,jobId);return;}
    if(maintenance){report('maintenance');return;}
    busy=true;
    try {await tickGcExports(report);}
    finally {busy=false;report('idle');}
  } catch(error) {
    console.error('GetCourse worker:',error.code||error.name);
  }
}

upgradeBusinessQueue();
tick();
setInterval(tick, 15000);
