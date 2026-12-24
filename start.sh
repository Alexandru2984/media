#!/usr/bin/env bash
# Local development: a disposable API with demo data plus the Vite dev server.
# Nothing here reads backend/.env or touches an existing database; the
# temporary database is dropped on exit. Requires local MariaDB admin access.
set -euo pipefail
cd "$(dirname "$0")"

api_port="${MEDIA_API_PORT:-8099}"
origin="http://127.0.0.1:3005"

cargo build --locked --manifest-path backend/Cargo.toml --bins
# Socket-authenticated MariaDB administration usually belongs to root.
admin=()
mariadb --execute 'SELECT 1' >/dev/null 2>&1 || admin=(sudo)
"${admin[@]}" env MEDIA_TEST_BINARY_DIR="$PWD/backend/target/debug" PYTHONDONTWRITEBYTECODE=1 \
  python3 backend/tests/stack.py --serve "$api_port" --origin "$origin" --seed &
api=$!
trap 'kill "$api" 2>/dev/null || true; wait "$api" 2>/dev/null || true' EXIT

until curl --silent --fail --output /dev/null "http://127.0.0.1:$api_port/api/health/ready"; do
  kill -0 "$api" 2>/dev/null || { echo "The API did not start." >&2; exit 1; }
  sleep 0.5
done

[ -d frontend/node_modules ] || npm --prefix frontend ci
MEDIA_API_TARGET="http://127.0.0.1:$api_port" npm --prefix frontend run dev
