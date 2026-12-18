"""Migrate the inspected Docker services into the shared panel."""
import hashlib
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import time
import tempfile

release = pathlib.Path(__file__).resolve().parent
app = pathlib.Path("/opt/fincontrol-smz/app")
panel = "fincontrol-smz"
requests = "care-tech-requests-app-1"
caddy = "petersburg-culture-caddy-1"
expected_hashes = {
    "server.mjs": "7d8e8e813a26dda7b049f5f880ba948471eccaec2fbd84fdd29ce3fbde412ca1",
    "view.mjs": "dca9ed0194592987b4a59da6063fe3b1a09d13763a974c496a149c332c8953ee",
    "store.mjs": "a86f128dd0a7d48bb3681231e7e8e1dc2374ca8aceec7fc357aa31d8d1324cb3",
}

def run(args, data=None, capture=False):
    result = subprocess.run(args, input=data, text=True, capture_output=capture, check=False, timeout=240)
    if result.returncode:
        if capture and result.stderr:
            print(result.stderr[-3000:], file=sys.stderr)
        raise RuntimeError("Command failed: " + " ".join(args[:4]))
    return result.stdout if capture else ""

def inspect(name):
    return json.loads(run(["docker", "inspect", name], capture=True))[0]

def helper(container, code, data=None):
    image = inspect(panel)["Config"]["Image"]
    return run(["docker", "run", "--rm", "-i", "--volumes-from", container,
                "--network", "none", "-e", "SMZ_DATA_DIR=/data", "-w", "/app",
                image, "node", "--input-type=module", "-e", code], data, True)

def reload_caddy(text):
    run(["docker", "exec", "-i", caddy, "caddy", "reload",
         "--config", "-", "--adapter", "caddyfile"], text)

def write_private(path, data, uid=None):
    path.write_text(data, encoding="utf-8")
    path.chmod(0o600 if uid is None else 0o400)
    if uid is not None:
        os.chown(path, uid, uid)

def wait_panel():
    for attempt in range(30):
        result = subprocess.run(["docker", "exec", panel, "node", "-e",
            "fetch('http://127.0.0.1:3192/smz/health').then(async r=>{if(!r.ok||await r.text()!=='ok')process.exit(1)}).catch(()=>process.exit(1))"],
            capture_output=True)
        if result.returncode == 0:
            return
        time.sleep(1)
    raise RuntimeError("Panel health check failed")

if (app / "panel-migration.complete").exists():
    run([sys.executable, str(release / "update-club.py")])
    sys.exit(0)

for name, expected in expected_hashes.items():
    if hashlib.sha256((app / name).read_bytes()).hexdigest() != expected:
        sys.exit("Рабочая версия изменилась после проверки. Остановка до переключения: " + name)

info = inspect(requests)
labels = info["Config"]["Labels"]
project_dir = pathlib.Path(labels["com.docker.compose.project.working_dir"])
compose_files = [pathlib.Path(name) for name in labels["com.docker.compose.project.config_files"].split(",")]
project_name = labels["com.docker.compose.project"]
if not all(path.is_file() for path in compose_files):
    sys.exit("Не найдены действующие compose-файлы сервиса заявок.")
if not (project_dir / ".env").is_file():
    sys.exit("Не найден файл окружения сервиса заявок.")
if "petersburg-culture_default" not in info["NetworkSettings"]["Networks"]:
    sys.exit("Сеть сервиса заявок изменилась.")

caddy_info = inspect(caddy)
caddy_mount = next(mount for mount in caddy_info["Mounts"] if mount["Destination"] == "/etc/caddy/Caddyfile")
config_path = pathlib.Path(caddy_mount["Source"])
old_config = config_path.read_text()
match = re.search(r"(?ms)^tech\.gomolodost\.ru\s*\{.*?^\}", old_config)
if not match:
    sys.exit("Не найден блок tech.gomolodost.ru.")
block = match[0]
expected_block = """tech.gomolodost.ru {
 redir /smz /smz/ 308
 handle /smz/* {
  reverse_proxy fincontrol-smz:3192 {
   header_up X-SMZ-Client {http.request.remote.host}
  }
 }
 @dzenushka_guest path /guest /guest/*
 handle @dzenushka_guest { reverse_proxy dzenushka-guest:3186 }
 handle { reverse_proxy tech-requests:8787 }
}"""
if re.sub(r"\s+", " ", block).strip() != re.sub(r"\s+", " ", expected_block).strip():
    sys.exit("Маршруты Caddy изменились после проверки. Остановка до переключения.")

print("Проверяю пакет на изолированных тестовых данных.")
for test in [["analytics-test.mjs"], ["analytics-worker-test.mjs"], ["club-smoke.mjs"], ["club-worker-test.mjs"], ["smoke.mjs"], ["panel-integration.mjs", "/release/requests-server-baseline.mjs"]]:
    output = run(["docker", "run", "--rm", "--network", "none",
                  "-v", str(release) + ":/release:ro", "-w", "/release",
                  inspect(panel)["Config"]["Image"], "node"] + test, capture=True)
    print(output.strip())

backup_root = pathlib.Path("/opt/fincontrol-smz/backups")
backup_root.mkdir(parents=True, exist_ok=True, mode=0o700)
backup = pathlib.Path(tempfile.mkdtemp(prefix="panel-" + time.strftime("%Y%m%d-%H%M%S") + "-", dir=backup_root))
backup.chmod(0o700)
write_private(backup / "Caddyfile", old_config)
for name in ["server.mjs", "view.mjs", "style.css", "getcourse.mjs"]:
    shutil.copy2(app / name, backup / name)
shutil.copy2(project_dir / ".env", backup / "requests.env")
run(["docker", "cp", requests + ":/app/server.mjs", str(backup / "requests-server.mjs")])
candidate = backup / "requests-server.new.mjs"
shutil.copy2(backup / "requests-server.mjs", candidate)
run(["docker", "run", "--rm", "--network", "none", "-v", str(backup) + ":/check",
     "-v", str(release) + ":/release:ro", inspect(panel)["Config"]["Image"],
     "node", "/release/patch-requests.mjs", "/check/requests-server.new.mjs"])
run(["docker", "run", "--rm", "--network", "none", "-v", str(backup) + ":/check:ro",
     inspect(panel)["Config"]["Image"], "node", "--check", "/check/requests-server.new.mjs"])

base_compose = ["docker", "compose", "--project-name", project_name, "--project-directory", str(project_dir)]
for path in compose_files:
    base_compose += ["-f", str(path)]
overlay = project_dir / "compose.panel.yaml"
bridge_dir = project_dir / "panel"
if overlay.exists() or bridge_dir.exists():
    sys.exit("Каталог подключения панели уже существует. Требуется проверить предыдущую попытку.")
maintenance_block = """tech.gomolodost.ru {
 @dzenushka_guest path /guest /guest/*
 handle @dzenushka_guest {
  reverse_proxy dzenushka-guest:3186
 }
 handle {
  respond "Панель обновляется. Повторите вход через несколько минут." 503
 }
}"""
new_block = """tech.gomolodost.ru {
 @dzenushka_guest path /guest /guest/*
 handle @dzenushka_guest {
  reverse_proxy dzenushka-guest:3186
 }
 handle {
  reverse_proxy fincontrol-smz:3192 {
   header_up X-SMZ-Client {http.request.remote.host}
  }
 }
}"""
maintenance_config = old_config[:match.start()] + maintenance_block + old_config[match.end():]
new_config = old_config[:match.start()] + new_block + old_config[match.end():]
print("Проверяю обе конфигурации Caddy до переключения.")
for candidate_config in [maintenance_config, new_config]:
    json.loads(run(["docker", "exec", "-i", caddy, "caddy", "adapt",
                    "--config", "-", "--adapter", "caddyfile"],
                   candidate_config, capture=True))
snapshot_name = "panel-migration-" + secrets.token_hex(6) + ".sqlite"
snapshots = []
maintenance = False
committed = False
temp_session = None

def restore_data():
    for container, database in snapshots:
        helper(container, """
import {copyFileSync,unlinkSync,existsSync} from 'node:fs';
const {backup,database}=JSON.parse(await new Promise(resolve=>{let s='';process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>resolve(s))}));
for(const suffix of ['-wal','-shm']) if(existsSync('/data/'+database+suffix)) unlinkSync('/data/'+database+suffix);
copyFileSync('/data/'+backup,'/data/'+database);
""", json.dumps({"backup": snapshot_name, "database": database}))

try:
    print("Включаю окно обновления панели.")
    reload_caddy(maintenance_config)
    config_path.write_text(maintenance_config)
    maintenance = True
    run(["docker", "stop", "--time", "60", panel, requests], capture=True)
    for container, database in [(panel, "smz.sqlite"), (requests, "requests.sqlite")]:
        helper(container, """
import {DatabaseSync} from 'node:sqlite';
const input=JSON.parse(await new Promise(resolve=>{let s='';process.stdin.on('data',x=>s+=x);process.stdin.on('end',()=>resolve(s))}));
const db=new DatabaseSync('/data/'+input.database);
db.exec("VACUUM INTO '/data/"+input.backup+"'");
db.close();
""", json.dumps({"database": database, "backup": snapshot_name}))
        run(["docker", "cp", container + ":/data/" + snapshot_name, str(backup / database)])
        snapshots.append((container, database))
    request_users = helper(requests, """
import {DatabaseSync} from 'node:sqlite';
const db=new DatabaseSync('/data/requests.sqlite',{readOnly:true});
console.log(JSON.stringify(db.prepare('SELECT id,name,email,role,active FROM users').all()));db.close();
""")
    write_private(backup / "requests-users.json", request_users)
    before = json.loads(helper(panel, """
import {read,db,digest} from './store.mjs';
const s=read();console.log(JSON.stringify(Object.fromEntries(['cases','expenses','adReports','adWeeklyReports','files','gcExports'].map(k=>[k,{count:s[k]?.length||0,hash:digest(JSON.stringify(s[k]||[]))}]))));db.close();
"""))
    for name in ["server.mjs", "view.mjs", "style.css", "getcourse.mjs", "getcourse-worker.mjs", "panel.mjs", "migrate-panel.mjs", "club.mjs", "club-view.mjs", "club-timer.js", "analytics.mjs", "analytics-data.mjs", "analytics-view.mjs"]:
        shutil.copyfile(release / name, app / name)
        (app / name).chmod(0o644)
    run(["docker", "run", "--rm", "-i", "--volumes-from", panel, "--network", "none",
         "-e", "SMZ_DATA_DIR=/data", "-w", "/app", inspect(panel)["Config"]["Image"],
         "node", "migrate-panel.mjs"], request_users, True)
    after = json.loads(helper(panel, """
import {read,db,digest} from './store.mjs';
const s=read();console.log(JSON.stringify(Object.fromEntries(['cases','expenses','adReports','adWeeklyReports','files','gcExports'].map(k=>[k,{count:s[k]?.length||0,hash:digest(JSON.stringify(s[k]||[]))}]))));db.close();
"""))
    if before != after:
        raise RuntimeError("Количество финансовых объектов изменилось при миграции.")
    write_private(backup / "object-counts.json", json.dumps(after, indent=2))
    secret = secrets.token_hex(32)
    bridge = json.dumps({"secret": secret, "url": "http://tech-requests:8787", "maintenance": True})
    write_private(app / "panel-requests.local.json", bridge, 1000)
    bridge_dir.mkdir(mode=0o755)
    shutil.copyfile(candidate, bridge_dir / "server.mjs")
    (bridge_dir / "server.mjs").chmod(0o644)
    write_private(bridge_dir / "panel-requests.local.json", bridge, 1000)
    overlay.write_text(json.dumps({"services": {"app": {
        "volumes": [str(bridge_dir / "server.mjs") + ":/app/server.mjs:ro",
                    str(bridge_dir / "panel-requests.local.json") + ":/app/panel-requests.local.json:ro"],
        "healthcheck": {"test": ["CMD", "node", "-e",
          "fetch('http://127.0.0.1:8787/requests/style.css').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]}
    }}}, indent=2))
    env_path = project_dir / ".env"
    env_text = env_path.read_text()
    env_text = re.sub(r"(?m)^COMPOSE_FILE=.*\n?", "", env_text)
    env_text += "\nCOMPOSE_FILE=" + ":".join(str(path) for path in compose_files + [overlay]) + "\n"
    write_private(env_path, env_text)
    run(base_compose + ["-f", str(overlay), "up", "-d", "--no-deps", "--force-recreate", "app"])
    run(["docker", "start", panel], capture=True)
    wait_panel()
    check = run(["docker", "exec", "-i", "-w", "/app", panel, "node", "--input-type=module", "-e", """
import {read,change,db,digest,code} from './store.mjs';
const token=code();
const admin=read().users.find(user=>user.canPreview&&user.active);
if(!admin?.requestsRole) throw Error('Владелец не сопоставлен с заявками');
change(state=>state.sessions.push({key:digest(token),user:admin.id,expires:Date.now()+60000}));
try {
 for(const path of ['/','/finance/','/traffic/','/settings/users/','/requests/']) {
  const response=await fetch('http://127.0.0.1:3192'+path,{headers:{Cookie:'panel_session='+token},redirect:'manual'});
  const html=await response.text();
  if(response.status!==200||!html.includes('<html')) throw Error('Проверка страницы '+path+' HTTP '+response.status);
  if(path==='/requests/'&&!html.includes('Заявки')) throw Error('Страница заявок не найдена');
 }
 const response=await fetch('http://tech-requests:8787/requests/');
 if(response.status!==401) throw Error('Сервис заявок принимает запрос без подтверждения панели');
 console.log('Проверены разделы панели и единый вход в заявки.');
} finally {
 change(state=>{state.sessions=state.sessions.filter(session=>session.key!==digest(token))});
 db.close();
}
"""], capture=True)
    print(check.strip())
    reload_caddy(new_config)
    committed = True
    config_path.write_text(new_config)
    bridge = json.dumps({"secret": secret, "url": "http://tech-requests:8787", "maintenance": False})
    write_private(app / "panel-requests.local.json", bridge, 1000)
    write_private(bridge_dir / "panel-requests.local.json", bridge, 1000)
    write_private(app / "panel-migration.complete", json.dumps({"version": 1, "backup": str(backup)}))
    print("Готово: https://tech.gomolodost.ru/")
    print("Заявки: https://tech.gomolodost.ru/requests/")
    print("Резервная копия: " + str(backup))
except Exception as error:
    if committed:
        print("Переключение завершено, требуется проверить итоговое состояние: " + str(error), file=sys.stderr)
        sys.exit(1)
    print("Ошибка. Возвращаю предыдущую версию: " + str(error), file=sys.stderr)
    if maintenance:
        subprocess.run(["docker", "stop", "--time", "30", panel, requests], capture_output=True)
        for name in ["server.mjs", "view.mjs", "style.css", "getcourse.mjs"]:
            shutil.copy2(backup / name, app / name)
        shutil.copy2(backup / "requests.env", project_dir / ".env")
        restore_data()
        run(base_compose + ["up", "-d", "--no-deps", "--force-recreate", "app"])
        run(["docker", "start", panel], capture=True)
        wait_panel()
        reload_caddy(old_config)
        config_path.write_text(old_config)
        # Keep a failed attempt available for inspection without affecting the next attempt.
        if overlay.exists():
            overlay.rename(backup / "compose.panel.failed.yaml")
        if bridge_dir.exists():
            bridge_dir.rename(backup / "requests-bridge-failed")
    raise
