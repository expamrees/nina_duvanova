#!/usr/bin/env bash
set -euo pipefail
umask 077

release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
app=/opt/fincontrol-smz/app
container=fincontrol-smz
files=(server.mjs view.mjs getcourse.mjs)
docker inspect "$container" >/dev/null
for file in "${files[@]}"; do test -s "$release/$file"; done

config="$app/getcourse.local.json"
if [[ ! -s "$config" ]]; then
  echo 'Аккаунт GetCourse: gomolodost.getcourse.ru'
  read -rs -p 'Секретный ключ GetCourse Export API: ' key
  printf '\n'
  [[ "${#key}" -gt 10 ]] || { echo 'Ключ не введён'; exit 1; }
  printf '%s' "$key" | python3 -c '
import json, secrets, sys
key = sys.stdin.read().strip()
if len(key) <= 10:
    sys.exit("Ключ не введён")
print(json.dumps({"base":"https://gomolodost.getcourse.ru","key":key,"salt":secrets.token_hex(32)}))
' > "$config.new"
  unset key
  chown 1000:1000 "$config.new"
  chmod 0400 "$config.new"
  mv -f -- "$config.new" "$config"
fi

backup=$(mktemp -d /opt/fincontrol-smz/getcourse-backup.XXXXXX)
for file in "${files[@]}"; do
  if [[ -f "$app/$file" ]]; then cp -p -- "$app/$file" "$backup/"; fi
done

install_release() {
  for file in "${files[@]}"; do
    install -m 0644 -- "$release/$file" "$app/$file.new" || return
    mv -f -- "$app/$file.new" "$app/$file" || return
  done
}

if install_release && docker restart "$container" >/dev/null &&
   curl -fsS --max-time 5 --retry 5 --retry-connrefused --retry-max-time 25 \
     https://tech.gomolodost.ru/smz/health | grep -qx ok; then
  echo 'Готово: https://tech.gomolodost.ru/smz/?tab=gc'
else
  for file in "${files[@]}"; do
    if [[ -f "$backup/$file" ]]; then cp -p -- "$backup/$file" "$app/$file"
    else rm -f -- "$app/$file"
    fi
  done
  docker restart "$container" >/dev/null
  echo 'Проверка не прошла. Прежние файлы приложения восстановлены.'
  exit 1
fi
