#!/bin/bash
set -eu
cd /root/tech-requests
test -f .env
test -f compose.override.yaml
config=/root/petersburg-culture/deploy/Caddyfile.cities
backup=$(mktemp /root/Caddyfile.before-requests.XXXXXX)
cp "$config" "$backup"
python3 - "$config" <<'PY'
import re
import sys
from pathlib import Path
p = Path(sys.argv[1])
s = p.read_text()
pattern = r'(?m)^tech\.gomolodost\.ru\s*\{\s*reverse_proxy tech-requests:8787\s*\}'
replacement = """tech.gomolodost.ru {
    handle /requests {
        redir /requests/ 308
    }
    handle /requests/* {
        reverse_proxy tech-requests:8787
    }
    handle {
        respond 404
    }
}"""
if replacement not in s:
    if len(re.findall(pattern, s)) != 1:
        raise SystemExit("Caddy route differs. Update stopped before changing configuration.")
    with p.open("w") as f:
        f.write(re.sub(pattern, replacement, s))
PY
caddy=petersburg-culture-caddy-1
if ! docker exec -i "$caddy" caddy validate --config - --adapter caddyfile < "$config"; then
    cat "$backup" > "$config"
    exit 1
fi
cat > compose.path.yaml <<'YAML'
services:
  app:
    healthcheck:
      test: ["CMD", "node", "-e", "fetch('http://127.0.0.1:8787/requests/login').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"]
YAML
if ! docker compose -f compose.yaml -f compose.override.yaml -f compose.path.yaml up -d --build --wait app; then
    cat "$backup" > "$config"
    exit 1
fi
if ! docker exec -i "$caddy" caddy reload --config - --adapter caddyfile < "$config"; then
    cat "$backup" > "$config"
    exit 1
fi
# Persist the healthcheck for subsequent ordinary compose updates.
python3 - <<'PY'
from pathlib import Path
p = Path("compose.yaml")
s = p.read_text().replace("8787/login", "8787/requests/login")
p.write_text(s)
PY
curl -fsS -o /dev/null -w 'Requests HTTP %{http_code}\n' http://127.0.0.1:8787/requests/login
