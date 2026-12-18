"""Install the history and author update on the v3 requests deployment."""
from hashlib import sha256
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


def docker(*args, **kwargs):
    return subprocess.run(["docker", *args], check=True, timeout=60, **kwargs)


def mounted_source(container, destination):
    info = json.loads(docker("inspect", container, capture_output=True).stdout)[0]
    sources = [
        Path(entry["Source"]) for entry in info["Mounts"]
        if entry["Type"] == "bind" and entry["Destination"] == destination
    ]
    if len(sources) != 1:
        raise SystemExit(f"Unexpected bind mount for {container} {destination}.")
    return sources[0]


def wait_ready(container, url):
    script = (
        "fetch(process.argv[1],{signal:AbortSignal.timeout(2500)})"
        ".then(r=>{if(r.status!==200)process.exitCode=1;return r.body?.cancel()})"
        ".catch(()=>{process.exitCode=1})"
    )
    for _ in range(20):
        try:
            docker("exec", container, "node", "-e", script, url, capture_output=True)
            return
        except subprocess.CalledProcessError:
            time.sleep(1)
    raise RuntimeError(f"{container} failed its health check")


os.umask(0o077)
panel = "fincontrol-smz"
requests = "care-tech-requests-app-1"
panel_file = mounted_source(panel, "/app") / "server.mjs"
requests_file = mounted_source(requests, "/app/server.mjs")
requests_source = (Path(__file__).parent / "server.mjs").read_bytes()
live_requests = requests_file.read_bytes()
v3_hash = "6bf9eca326488ded4c859526e2a821bc78461ca8d7efea7c5d3c05ed990c7408"
if live_requests != requests_source and sha256(live_requests).hexdigest() != v3_hash:
    raise SystemExit("Requests server differs from v3. No files changed.")

old_payload = b'const payload=Buffer.from(JSON.stringify({email:actor.email,name:actor.name,role:actor.requestsRole,'
new_payload = b"""const name=actor.firstName?.trim()&&actor.lastName?.trim()
          ? [actor.firstName.trim(),actor.lastName.trim()].join(' ')
          : actor.name;
        const payload=Buffer.from(JSON.stringify({email:actor.email,name,role:actor.requestsRole,"""
live_panel = panel_file.read_bytes()
if live_panel.count(old_payload) + live_panel.count(new_payload) != 1:
    raise SystemExit("Expected requests identity in panel was not found. No files changed.")
panel_source = live_panel.replace(old_payload, new_payload, 1)

profile_check = r"""
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
const db = new DatabaseSync(resolve(process.env.SMZ_DATA_DIR || 'data','smz.sqlite'),{readOnly:true});
const users = JSON.parse(db.prepare('SELECT json FROM state WHERE id=1').get().json).users;
db.close();
const visible = users.filter(user=>user.active&&user.requestsRole);
const expected = new Set(['account-017@example.test','account-015@example.test']);
const unavailable = [...expected].filter(email=>!visible.some(user=>user.email===email));
const incomplete = visible.filter(user=>['agent','lead','admin'].includes(user.requestsRole)).filter(user=>{
  const name = (user.firstName?.trim()&&user.lastName?.trim()
    ? [user.firstName.trim(),user.lastName.trim()].join(' ') : user.name || '').trim().replace(/\s+/g,' ');
  return name.length>200 || name.includes('@') || !name.includes(' ');
}).map(user=>user.email);
console.log(JSON.stringify({unavailable,incomplete}));
""".strip()
profiles = json.loads(docker(
    "exec", "-i", "-w", "/app", panel, "node", "--input-type=module", "-",
    input=profile_check.encode(), capture_output=True,
).stdout)
if profiles["unavailable"] or profiles["incomplete"]:
    if profiles["unavailable"]:
        print("Requests access missing:", ", ".join(profiles["unavailable"]), flush=True)
    if profiles["incomplete"]:
        print("Accounts missing first and last name:", ", ".join(profiles["incomplete"]), flush=True)
    raise SystemExit("Update the listed accounts in panel settings and rerun. No files changed.")

updates = [
    (panel, panel_file, live_panel, panel_source, "http://127.0.0.1:3192/smz/health"),
    (requests, requests_file, live_requests, requests_source, "http://127.0.0.1:8787/requests/style.css"),
]
for container, _, _, source, url in updates:
    docker("exec", "-i", container, "node", "--input-type=module", "--check", input=source)
    wait_ready(container, url)
updates = [update for update in updates if update[2] != update[3]]
if not updates:
    print("Requests history and author update already installed.")
    raise SystemExit(0)

backup = Path(tempfile.mkdtemp(prefix="requests-history-backup-", dir="/root"))
for container, path, original, _, _ in updates:
    if path.read_bytes() != original:
        raise SystemExit(f"Concurrent update detected for {container}. No files changed.")
    shutil.copy2(path, backup / (container + ".mjs"))
applied = []
try:
    for container, path, original, source, url in updates:
        if path.read_bytes() != original:
            raise RuntimeError(f"Concurrent update detected for {container}")
        applied.append((container, path, url))
        # Preserve the inode of the single-file Docker bind mount.
        path.write_bytes(source)
        docker("restart", container, capture_output=True)
        wait_ready(container, url)
except Exception:
    for container, path, url in reversed(applied):
        path.write_bytes((backup / (container + ".mjs")).read_bytes())
        docker("restart", container, capture_output=True)
        wait_ready(container, url)
    raise
print("Requests history and author update installed. Backup:", backup)
