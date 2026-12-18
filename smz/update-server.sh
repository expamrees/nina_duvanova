#!/usr/bin/env bash
set -euo pipefail
umask 077

release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
app=/opt/fincontrol-smz/app
container=fincontrol-smz
files=(server.mjs view.mjs store.mjs)

docker inspect "$container" >/dev/null
for file in "${files[@]}"; do
  test -s "$release/$file"
  test -f "$app/$file"
done
backup=$(mktemp -d /opt/fincontrol-smz/release-backup.XXXXXX)
for file in "${files[@]}"; do cp -p -- "$app/$file" "$backup/"; done

health() {
  curl -fsS --max-time 5 --retry 5 --retry-connrefused --retry-max-time 20 \
    https://tech.gomolodost.ru/smz/health | grep -qx ok
}
rollback() {
  for file in "${files[@]}"; do cp -p -- "$backup/$file" "$app/$file"; done
  docker restart "$container" >/dev/null
  echo 'Прежние файлы приложения восстановлены.'
}
install_release() {
  for file in "${files[@]}"; do
    install -m 0644 -- "$release/$file" "$app/$file.new" || return
    mv -f -- "$app/$file.new" "$app/$file" || return
  done
}
if ! install_release || ! docker restart "$container" >/dev/null || ! health; then
  rollback
  exit 1
fi

if ! docker exec -i -w /app "$container" node --input-type=module - <<'JS'
import { randomUUID } from 'node:crypto';
import { change, db } from './store.mjs';

const teams = [
  { name: 'Аникин', email: 'account-003@example.test', demo: 'anikin@smz.test', alias: /(?:^|\s)(?:Аникин|Anikin)(?:\s|$)/iu },
  { name: 'Ниагара', email: 'account-014@example.test', demo: 'niagara@smz.test', alias: /(?:^|\s)(?:Ниагара|Niagara)(?:\s|$)/iu },
];
try {
  const lines = change(state => teams.map(team => {
    const candidates = state.users.filter(user =>
      user.email === team.email || user.email === team.demo ||
      (user.role === 'staff' && team.alias.test(user.name || ''))
    );
    if (candidates.length > 1 || (candidates[0] && candidates[0].role !== 'staff')) {
      throw new Error('Проверьте совпадения в профилях команды «' + team.name + '».');
    }
    const user = candidates[0] || { id: randomUUID(), name: team.name, lastName: team.name, role: 'staff' };
    if (user.email !== team.email) {
      delete user.password;
      state.sessions = state.sessions.filter(session => session.user !== user.id);
    }
    Object.assign(user, { email: team.email, active: true, advertiser: true });
    if (!candidates.length) state.users.push(user);
    return team.name + ' · ' + user.email + (user.password ? ' · действующий пароль сохранён' : ' · первый вход по почте');
  }));
  for (const line of lines) console.log(line);
} finally {
  db.close();
}
JS
then
  rollback
  exit 1
fi

echo 'Готово: https://tech.gomolodost.ru/smz/'
