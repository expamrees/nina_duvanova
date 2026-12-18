"""Update the migrated panel without changing routes, accounts or credentials."""
import json
import pathlib
import shutil
import subprocess
import time
import sys

release = pathlib.Path(__file__).resolve().parent
app = pathlib.Path('/opt/fincontrol-smz/app')
container = 'fincontrol-smz'
files = ['server.mjs', 'view.mjs', 'panel.mjs', 'style.css', 'getcourse.mjs', 'getcourse-worker.mjs', 'club.mjs', 'club-view.mjs', 'club-timer.js', 'analytics.mjs', 'analytics-data.mjs', 'analytics-view.mjs']

def run(args):
    subprocess.run(args, check=True)

if not (app / 'panel-migration.complete').is_file():
    sys.exit('Сначала требуется переход на общую панель.')
info = json.loads(subprocess.check_output(['docker', 'inspect', container]))[0]
image = info['Config']['Image']
for test in ['smoke.mjs', 'club-smoke.mjs', 'club-worker-test.mjs', 'analytics-test.mjs', 'analytics-worker-test.mjs']:
    run(['docker', 'run', '--rm', '--network', 'none', '-v', str(release)+':/release:ro', '-w', '/release', image, 'node', test])
backup = app.parent / 'backups' / ('club-' + time.strftime('%Y%m%d-%H%M%S'))
backup.mkdir(parents=True)
present = [name for name in files if (app / name).exists()]
for name in present:
    shutil.copy2(app / name, backup / name)
try:
    for name in files:
        shutil.copyfile(release / name, app / name)
        (app / name).chmod(0o644)
    run(['docker', 'restart', container])
    for attempt in range(30):
        check = subprocess.run(['docker', 'exec', container, 'node', '-e', "fetch('http://127.0.0.1:3192/smz/health').then(async r=>{if(!r.ok||await r.text()!=='ok')process.exit(1)}).catch(()=>process.exit(1))"], capture_output=True)
        if check.returncode == 0:
            break
        time.sleep(1)
    else:
        raise RuntimeError('Проверка запуска не прошла')
except Exception:
    for name in files:
        if name in present:
            shutil.copy2(backup / name, app / name)
        elif (app / name).exists():
            (app / name).unlink()
    run(['docker', 'restart', container])
    raise
print('Готово: https://tech.gomolodost.ru/analytics/')
print('Монитор: https://tech.gomolodost.ru/analytics/monitors/club-sales/')
print('Первая загрузка GetCourse выполняется в очереди. Резервная копия: ' + str(backup))
