"""Install the requests attachment update on the existing Docker deployment."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import time


def docker(*args, **kwargs):
    return subprocess.run(["docker", *args], check=True, timeout=40, **kwargs)


def mounted_source(container, destination):
    info = json.loads(docker("inspect", container, capture_output=True).stdout)[0]
    matches = [
        Path(entry["Source"]) for entry in info["Mounts"]
        if entry["Type"] == "bind" and entry["Destination"] == destination
    ]
    if len(matches) != 1:
        raise SystemExit(f"Unexpected bind mount for {container} {destination}.")
    return matches[0]


def validate(container, source):
    docker("exec", "-i", container, "node", "--input-type=module", "--check", input=source)


def wait_ready(container, url, expected):
    code = (
        "fetch(process.argv[1],{signal:AbortSignal.timeout(2500)})"
        ".then(r=>r.status===Number(process.argv[2])?0:1).then(c=>process.exitCode=c)"
        ".catch(()=>{process.exitCode=1})"
    )
    for _ in range(20):
        try:
            docker("exec", container, "node", "-e", code, url, str(expected), capture_output=True)
            return
        except subprocess.CalledProcessError:
            time.sleep(1)
    raise RuntimeError(f"{container} failed its health check")


os.umask(0o077)
panel = "fincontrol-smz"
requests = "care-tech-requests-app-1"
panel_file = mounted_source(panel, "/app") / "server.mjs"
requests_file = mounted_source(requests, "/app/server.mjs")
if not panel_file.is_file() or not requests_file.is_file():
    raise SystemExit("Current application files could not be located.")
original_panel = panel_file.read_bytes()
policy_assignment = b"""responseHeaders['content-security-policy']=headers['Content-Security-Policy']+"""
old_policy = policy_assignment + b'''"; connect-src 'self'";'''
new_policy = policy_assignment + b'''"; connect-src 'self'; img-src 'self'";'''
if original_panel.count(old_policy) + original_panel.count(new_policy) != 1:
    raise SystemExit("Expected requests policy not found. Files were not changed.")
panel_source = original_panel.replace(old_policy, new_policy, 1)
anchor = rb"""const requestPath=requestedUrl.pathname==='/requests/'?requestedUrl.pathname:requestedUrl.pathname.replace(/\/$/,'');"""
preview_route = rb"""
        if(req.method==='GET' && /^\/requests\/preview\/[a-f0-9-]{36}\/[a-f0-9]{64}$/.test(requestPath)) {
          try {
            const settings=requestsSettings();
            const upstream=new URL(requestPath,process.env.PANEL_REQUESTS_URL||settings.url||'http://tech-requests:8787');
            const image=await fetch(upstream,{redirect:'manual',signal:AbortSignal.timeout(60000)});
            if(!image.ok) {
              await image.body?.cancel();
              return reply([404,410].includes(image.status)?image.status:502,'','text/plain');
            }
            const type=image.headers.get('content-type');
            if(!['image/png','image/jpeg','image/webp','image/gif'].includes(type)) {
              await image.body?.cancel();
              return reply(502,'','text/plain');
            }
            res.writeHead(200,{...headers,'Content-Type':type,'Referrer-Policy':'no-referrer','Cross-Origin-Resource-Policy':'cross-origin'});
            const {pipeline}=await import('node:stream/promises');
            await pipeline(image.body,res);
            return;
          } catch {
            if(res.headersSent) return res.destroy();
            return reply(502,'','text/plain');
          }
        }
"""
if preview_route.strip() not in panel_source:
    if panel_source.count(anchor) != 1:
        raise SystemExit("Expected requests router not found. Files were not changed.")
    panel_source = panel_source.replace(anchor, anchor + preview_route.rstrip(b"\n"), 1)
requests_source = (Path(__file__).parent / "server.mjs").read_bytes()
validate(panel, panel_source)
validate(requests, requests_source)
updates = [
    (panel, panel_file, panel_source, "http://127.0.0.1:3192/smz/health", 200),
    (requests, requests_file, requests_source, "http://127.0.0.1:8787/requests/style.css", 200),
]
backup = Path(tempfile.mkdtemp(prefix="requests-attachments-backup-", dir="/root"))
for name, path, *_ in updates:
    shutil.copy2(path, backup / (name + ".mjs"))
applied = []
try:
    for name, path, source, health_url, expected in updates:
        if path.read_bytes() == source:
            continue
        applied.append((name,path))
        path.write_bytes(source)
        docker("restart", name, capture_output=True)
        wait_ready(name, health_url, expected)
except Exception:
    for name,path in reversed(applied):
        path.write_bytes((backup / (name + ".mjs")).read_bytes())
    for name,_ in reversed(applied):
        docker("restart", name, capture_output=True)
    raise
print("Attachment update installed. Backup:", backup)
