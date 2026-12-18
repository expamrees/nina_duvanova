#!/usr/bin/python3
"""Restricted SSH entry point for the Fincontrol deployment account."""
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess
import sys
import tempfile
import time


ROOT = Path("/opt/fincontrol-smz")
APP = ROOT / "app"
CONTAINER = "fincontrol-smz"
FILES = frozenset(("server.mjs", "view.mjs", "store.mjs", "panel.mjs", "style.css",
                   "payment-documents.mjs", "payment-pdf.py", "payment-copy.js",
                   "service-components.js", "care-services.mjs", "contractor-catalogs.mjs",
                   "tech-catalog.mjs", "assistant-catalog.mjs", "payment-estimate.mjs",
                   "payment-plan.mjs"))
HEALTH = ("fetch('http://127.0.0.1:3192/smz/health',{signal:AbortSignal.timeout(3000)})"
          ".then(async r=>{if(!r.ok||await r.text()!=='ok')process.exit(1)})"
          ".catch(()=>process.exit(1))")
LIMIT = 4 * 1024 * 1024


def docker(*args, check=True):
    return subprocess.run(["/usr/bin/docker", *args], check=check, capture_output=True,
                          text=True, errors="replace", timeout=90)


def inspect():
    info = json.loads(docker("inspect", CONTAINER).stdout)[0]
    user = info["Config"]["User"].split(":")[0]
    if (not user or user in {"0", "root"} or info["HostConfig"]["Privileged"]
            or APP.resolve() != APP):
        raise ValueError("Unexpected container or application privileges")
    if not any(mount["Type"] == "bind" and mount["Source"] == str(APP)
               and mount["Destination"] == "/app" for mount in info["Mounts"]):
        raise ValueError("Unexpected application mount")
    return info


def healthy():
    return docker("exec", CONTAINER, "node", "-e", HEALTH, check=False).returncode == 0


def restart():
    docker("restart", CONTAINER)
    for _ in range(20):
        if healthy():
            return
        time.sleep(1)
    raise ValueError("Fincontrol health check failed")


def read_file(path):
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), "rb") as stream:
        mode = os.fstat(stream.fileno())
        if not stat.S_ISREG(mode.st_mode) or mode.st_size > LIMIT:
            raise ValueError("Unexpected application file")
        return stream.read(), mode


def replace(path, data, mode):
    fd, name = tempfile.mkstemp(prefix=".fincontrol-deploy-", dir=APP)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            os.fchown(stream.fileno(), mode.st_uid, mode.st_gid)
            os.fchmod(stream.fileno(), stat.S_IMODE(mode.st_mode) & 0o777)
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def deploy(changes):
    if not isinstance(changes, dict) or not changes or not changes.keys() <= FILES:
        raise ValueError("Supply an allowed set of existing Fincontrol files")
    inspect()
    if not healthy():
        raise ValueError("Fincontrol is unhealthy before deployment")
    previous, proposed = {}, {}
    for name, change in changes.items():
        previous[name] = read_file(APP / name)
        if hashlib.sha256(previous[name][0]).hexdigest() != change["expected"]:
            raise ValueError("Fincontrol file changed since review: " + name)
        proposed[name] = base64.b64decode(change["content"], validate=True)
        proposed[name].decode("utf-8")
        if not proposed[name]:
            raise ValueError("Empty release file: " + name)
    backup = Path(tempfile.mkdtemp(prefix="ssh-backup-", dir=ROOT))
    for name, (content, _) in previous.items():
        (backup / name).write_bytes(content)
    try:
        for name, content in proposed.items():
            replace(APP / name, content, previous[name][1])
        restart()
    except Exception:
        for name, (content, mode) in previous.items():
            replace(APP / name, content, mode)
        restart()
        raise
    return {"deployed": sorted(proposed), "health": "ok", "backup": backup.name}


def traffic_logs():
    output = docker("logs", "--timestamps", "--tail", "300", CONTAINER)
    events = []
    for line in (output.stdout + "\n" + output.stderr).splitlines():
        timestamp, marker, data = line.partition(" Traffic report ")
        if not marker:
            continue
        try:
            event = json.loads(data)
            events.append({"time": timestamp, **{field: event[field] for field in
                           ("requestId", "report", "status", "stage", "period")}})
        except (ValueError, KeyError, TypeError):
            continue
    return {"events": sorted(events, key=lambda event: event["time"])}


def main():
    os.umask(0o077)
    raw = sys.stdin.buffer.read(LIMIT + 1)
    if len(raw) > LIMIT:
        raise ValueError("Deployment request exceeds size limit")
    request = json.loads(raw)
    action = request["action"]
    with open("/run/fincontrol-ssh-deploy.lock", "a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if action == "status":
            inspect()
            return {"health": "ok" if healthy() else "unavailable", "files": {
                name: hashlib.sha256(read_file(APP / name)[0]).hexdigest()
                for name in sorted(FILES) if (APP / name).is_file()
            }}
        if action == "traffic-logs":
            return traffic_logs()
        if action == "restart":
            inspect()
            restart()
            return {"health": "ok"}
        if action == "deploy":
            return deploy(request["files"])
        raise ValueError("Unknown Fincontrol operation")


if __name__ == "__main__":
    try:
        print(json.dumps(main()))
    except (OSError, KeyError, TypeError, ValueError, subprocess.SubprocessError) as error:
        sys.exit(str(error) if isinstance(error, ValueError) else type(error).__name__)
