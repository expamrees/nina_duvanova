"""Install the Voicee module over the live Fincontrol application."""
import base64
import fcntl
import io
import json
import os
from pathlib import Path, PurePosixPath
import stat
import subprocess
import sys
import tempfile
import time
import zipfile

ROOT = Path("/opt/fincontrol-smz")
APP = ROOT / "app"
CONTAINER = "fincontrol-smz"
MODULES = ("transcriber.mjs", "transcriber-http.mjs", "transcriber-view.mjs",
           "voicee-formats.mjs", "transcriber.js")
CORE = ("server.mjs", "view.mjs", "panel.mjs", "style.css")
MARKER = APP / ".voicee-release.json"

CHECK_APP = """
const base='http://127.0.0.1:3192';
const get=path=>fetch(base+path,{redirect:'manual',signal:AbortSignal.timeout(3000)});
const health=await get('/smz/health');
if(!health.ok||await health.text()!=='ok')process.exit(1);
if(process.argv[1]==='voicee'){
 const page=await get('/transcriber/'),script=await get('/smz/transcriber.js');
 if(page.status!==303||!page.headers.get('location')?.startsWith('/login/')||!script.ok)process.exit(2);
}
"""
CHECK_KEY = """
let key='';
for await(const chunk of process.stdin)key+=chunk;
try {
 const r=await fetch('https://api.voicee.ru/v1/replicate/v1/balance',{
  headers:{Authorization:'Bearer '+key.trim()},redirect:'error',signal:AbortSignal.timeout(15000)
 });
 process.stdout.write(String(r.status));
 process.exitCode=r.ok?0:1;
} catch {process.exitCode=2;}
"""
MANAGE_KEY = """
import {existsSync,renameSync,unlinkSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
const [action,tag]=process.argv.slice(1);
const target=join(resolve(process.env.SMZ_DATA_DIR||'data'),'voicee-api-key');
const backup=target+'.backup-'+tag,temp=target+'.new-'+tag;
if(action==='install'){
 let key='';
 for await(const chunk of process.stdin)key+=chunk;
 writeFileSync(temp,key.trim()+'\\n',{flag:'wx',mode:0o600});
 try {
  if(existsSync(target))renameSync(target,backup);
  try {renameSync(temp,target);} catch(error){
   if(existsSync(backup))renameSync(backup,target);
   throw error;
  }
 } finally {if(existsSync(temp))unlinkSync(temp);}
} else if(action==='rollback'){
 if(existsSync(target))unlinkSync(target);
 if(existsSync(backup))renameSync(backup,target);
} else if(action==='commit'&&existsSync(backup))unlinkSync(backup);
"""


def docker(*args, data=None, check=True):
    result = subprocess.run(["docker", *args], input=data, capture_output=True, timeout=100)
    if check and result.returncode:
        raise RuntimeError(f"Docker command failed ({args[0]}, exit {result.returncode})")
    return result


def node(code, *args, data=None, check=True):
    return docker("exec", "-i", CONTAINER, "node", "--input-type=module", "-e", code, *args,
                  data=data, check=check)


def install_file(path, data, original=None):
    fd, name = tempfile.mkstemp(prefix=".voicee-", dir=APP)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            os.fchmod(stream.fileno(), stat.S_IMODE(original.st_mode) if original else 0o644)
            if original:
                os.fchown(stream.fileno(), original.st_uid, original.st_gid)
        os.replace(name, path)
    finally:
        Path(name).unlink(missing_ok=True)


def patch_text(text, edits, name):
    for edit in edits:
        variants = [edit] if isinstance(edit[0], str) else edit
        matching = [(before, after) for before, after in variants if text.count(before) == 1]
        if len(matching) != 1:
            anchor = variants[0][0].strip().splitlines()[0][:120]
            raise RuntimeError(f"Live file differs in {name} near {anchor}. Nothing changed.")
        before, after = matching[0]
        text = text.replace(before, after, 1)
    return text


def inspect():
    info = json.loads(docker("inspect", CONTAINER).stdout)[0]
    mounts = info["Mounts"]
    config = info["Config"]
    user = config["User"].split(":")[0]
    env = dict(item.split("=", 1) for item in config["Env"] if "=" in item)
    if not user or user in {"0", "root"} or info["HostConfig"]["Privileged"]:
        raise RuntimeError("Unexpected container privileges.")
    if APP.resolve() != APP or not any(m["Type"] == "bind" and m["Source"] == str(APP)
                                      and m["Destination"] == "/app" for m in mounts):
        raise RuntimeError("Unexpected application mount.")
    data = PurePosixPath(env.get("SMZ_DATA_DIR", ""))
    if not data.is_absolute() or ".." in data.parts or not any(
        m["Type"] in {"bind", "volume"} and m["RW"] and
        (PurePosixPath(m["Destination"]) == data or PurePosixPath(m["Destination"]) in data.parents)
        for m in mounts
    ):
        raise RuntimeError("Persistent writable application data directory was not found.")
    if env.get("VOICEE_API_KEY") or env.get("VOICEE_API_KEY_FILE"):
        raise RuntimeError("The live container already has an explicit Voicee secret setting.")


def wait_app(voicee=False):
    for _ in range(25):
        if node(CHECK_APP, "voicee" if voicee else "original", check=False).returncode == 0:
            return
        time.sleep(1)
    raise RuntimeError("Application health check did not pass.")


def install(archive, key):
    inspect()
    wait_app()
    edits = json.loads(archive.read("patches.json"))
    previous, changed = {}, {}
    marker = {}
    if MARKER.is_file():
        if MARKER.is_symlink():
            raise RuntimeError("Unexpected installation marker.")
        marker = json.loads(MARKER.read_bytes())
    release = json.loads(archive.read("release.json"))
    access_update = json.loads(archive.read("access-update.json"))
    upgrade = marker == access_update["from"]
    if marker and marker != release and not upgrade:
        raise RuntimeError("Another Voicee release is already installed. No files replaced.")
    for name in CORE + MODULES + (MARKER.name,):
        path = APP / name
        if path.is_symlink() or path.exists() and not path.is_file():
            raise RuntimeError(f"Unexpected application file: {name}")
        if path.is_file():
            previous[name] = (path.read_bytes(), path.stat())
        if name in CORE and not marker:
            text = previous[name][0].decode("utf-8").replace("\r\n", "\n")
            changed[name] = patch_text(text, edits[name], name).encode()
        if upgrade and name in access_update["edits"]:
            text = previous[name][0].decode("utf-8").replace("\r\n", "\n")
            changed[name] = patch_text(text, access_update["edits"][name], name).encode()
        if name in MODULES:
            if marker and name not in previous or name in previous and previous[name][0] != archive.read(name):
                raise RuntimeError(f"An existing Voicee module differs: {name}")
            if not marker:
                changed[name] = archive.read(name)
    changed[MARKER.name] = archive.read("release.json")
    for name, data in changed.items():
        if name.endswith((".mjs", ".js")):
            docker("exec", "-i", CONTAINER, "node", "--check", "--input-type=module", data=data)
    status = node(CHECK_KEY, data=key, check=False)
    if status.returncode:
        result = status.stdout.decode().strip()
        raise RuntimeError("Voicee balance check failed"+(f" (HTTP {result})" if result.isdecimal() else "")+". No files replaced.")

    backup_root = ROOT / "backups"
    backup_root.mkdir(mode=0o700, exist_ok=True)
    backup = Path(tempfile.mkdtemp(prefix="voicee-", dir=backup_root))
    for name in changed.keys() & previous.keys():
        (backup / name).write_bytes(previous[name][0])
    key_changed = False
    files_changed = []
    try:
        node(MANAGE_KEY, "install", backup.name, data=key)
        key_changed = True
        for name, data in changed.items():
            install_file(APP / name, data, previous.get(name, (None, None))[1])
            files_changed.append(name)
        docker("restart", CONTAINER)
        wait_app(voicee=True)
    except Exception:
        for name in reversed(files_changed):
            if name in previous:
                install_file(APP / name, *previous[name])
            else:
                (APP / name).unlink(missing_ok=True)
        if files_changed:
            docker("restart", CONTAINER)
            wait_app()
        if key_changed:
            node(MANAGE_KEY, "rollback", backup.name)
        raise
    if node(MANAGE_KEY, "commit", backup.name, check=False).returncode:
        print("Previous secret backup remains protected in the application data directory.")
    print("Voicee balance and application routes verified.")
    print("https://tech.gomolodost.ru/transcriber/")
    print("Backup:", backup)


def main():
    packet = json.load(sys.stdin)
    key = base64.b64decode(packet["key"], validate=True).strip()
    if not 8 <= len(key) <= 512 or any(char <= 32 or char >= 127 for char in key):
        raise RuntimeError("The key file must contain one non-empty token line.")
    data = base64.b64decode(packet["release"], validate=True)
    os.umask(0o077)
    with (ROOT / ".voicee-install.lock").open("a") as lock, zipfile.ZipFile(io.BytesIO(data)) as archive:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        install(archive, key)


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, ValueError, OSError, subprocess.SubprocessError) as error:
        print("Voicee installer:", error, file=sys.stderr)
        sys.exit(1)
