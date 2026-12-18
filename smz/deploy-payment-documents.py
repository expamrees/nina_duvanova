"""Install the payment-document release into the existing Fincontrol container."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time


CONTAINER = "fincontrol-smz"
ROOT = Path("/opt/fincontrol-smz")
APP = ROOT / "app"
RELEASE = Path(__file__).resolve().parent
EXISTING = ("server.mjs", "view.mjs", "store.mjs", "panel.mjs", "style.css")
ADDED = (
    "payment-documents.mjs", "payment-pdf.py", "payment-copy.js", "service-components.js",
    "care-services.mjs", "contractor-catalogs.mjs", "tech-catalog.mjs", "assistant-catalog.mjs", "payment-estimate.mjs",
    "payment-plan.mjs", "export-payment-plan.mjs",
)
FILES = EXISTING + ADDED
HEALTH = (
    "fetch('http://127.0.0.1:3192/smz/health')"
    ".then(async r=>{if(!r.ok||await r.text()!=='ok')process.exit(1)})"
    ".catch(()=>process.exit(1))"
)


def run(*command, capture=False):
    return subprocess.run(command, check=True, timeout=360, text=True,
                          stdout=subprocess.PIPE if capture else None).stdout


def docker_exec(*command, root=False):
    return run("docker", "exec", *(("-u", "0") if root else ()), CONTAINER, *command)


def healthy():
    for _ in range(25):
        check = subprocess.run(["docker", "exec", CONTAINER, "node", "-e", HEALTH],
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
        if check.returncode == 0:
            return
        time.sleep(1)
    raise RuntimeError("Локальная проверка доступности «Финконтроля» не прошла.")


def replace(source, target):
    temporary = target.with_name(f".{target.name}.payment-{os.getpid()}")
    shutil.copyfile(source, temporary)
    temporary.chmod(target.stat().st_mode & 0o777 if target.exists() else 0o644)
    temporary.replace(target)


def main(traffic_only=False):
    os.umask(0o077)
    files = ("server.mjs", "view.mjs") if traffic_only else FILES
    info = json.loads(run("docker", "inspect", CONTAINER, capture=True))[0]
    mounts = info["Mounts"]
    if not info["State"]["Running"] or not any(
        mount["Type"] == "bind" and Path(mount["Source"]).resolve() == APP.resolve()
        and mount["Destination"] == "/app" for mount in mounts
    ):
        raise RuntimeError("Рабочий контейнер не использует ожидаемую папку приложения.")
    for name in files + ("smoke.mjs",):
        if not (RELEASE / name).is_file():
            raise RuntimeError(f"В пакете отсутствует {name}.")
    for name in EXISTING:
        if not (APP / name).is_file() or (APP / name).is_symlink():
            raise RuntimeError(f"Не найден ожидаемый рабочий файл {name}.")
    if traffic_only:
        baseline = json.loads((RELEASE / "traffic-baseline.json").read_text(encoding="utf-8"))
        if all((APP / name).read_bytes() == (RELEASE / name).read_bytes() for name in files):
            healthy()
            print("Исправление отчётов уже установлено.", flush=True)
            return
        current = {name: hashlib.sha256((APP / name).read_bytes().replace(b"\r\n", b"\n")).hexdigest()
                   for name in files}
        if current not in (baseline if isinstance(baseline, list) else [baseline]):
            raise RuntimeError("Рабочая версия файлов отличается от ожидаемой. Файлы не изменены.")
    healthy()
    backup = Path(tempfile.mkdtemp(prefix="payment-docs-backup-", dir=ROOT))
    for name in files:
        if (APP / name).exists():
            shutil.copy2(APP / name, backup / name)
    print(f"Резервная копия файлов: {backup}", flush=True)

    # Keep the existing image, networks, volumes and reverse proxy.
    dependency_check = (
        "test -r /usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf"
        " && python3 -c 'import reportlab'"
    )
    try:
        docker_exec("sh", "-ec", dependency_check)
    except subprocess.CalledProcessError:
        if traffic_only:
            raise
        docker_exec("sh", "-ec", "apt-get update && apt-get install -y --no-install-recommends "
                    "python3-reportlab fonts-dejavu-core", root=True)
    docker_exec("sh", "-ec", dependency_check)

    stage = run("docker", "exec", CONTAINER, "mktemp", "-d", "/tmp/payment-release.XXXXXX",
                capture=True).strip()
    try:
        docker_exec("sh", "-ec", 'cp /app/*.mjs "$1"/ && cp /app/*.css "$1"/', "sh", stage)
        if traffic_only:
            docker_exec("sh", "-ec", 'cp /app/*.js /app/payment-pdf.py "$1"/', "sh", stage)
        for name in files + ("smoke.mjs",):
            run("docker", "cp", str(RELEASE / name), f"{CONTAINER}:{stage}/{name}")
        docker_exec("sh", "-ec", 'cd "$1"; env -i PATH="$PATH" SMZ_DEMO=1 node smoke.mjs',
                    "sh", stage)
    finally:
        docker_exec("sh", "-ec", 'case "$1" in /tmp/payment-release.*) rm -rf -- "$1";; esac', "sh", stage)

    try:
        for name in files:
            replace(RELEASE / name, APP / name)
        run("docker", "restart", CONTAINER)
        healthy()
    except Exception:
        print("Восстанавливаю предыдущий код из резервной копии.", flush=True)
        for name in files:
            if (backup / name).exists():
                replace(backup / name, APP / name)
            elif name in ADDED:
                (APP / name).unlink(missing_ok=True)
        run("docker", "restart", CONTAINER)
        healthy()
        raise
    print("Обновление установлено. https://tech.gomolodost.ru/finance/", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:] == ["--traffic-only"])
