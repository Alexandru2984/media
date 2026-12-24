#!/usr/bin/env bash
# Starts a throwaway MariaDB on the runner and puts a `mariadb` administrator
# client on PATH, which is what the disposable test stacks expect.
set -euo pipefail

password=$(openssl rand -hex 24)
docker run --detach --name media-db --network host \
  --env MARIADB_ROOT_PASSWORD="$password" \
  "$MARIADB_IMAGE" --bind-address=127.0.0.1 >/dev/null

mkdir -p "$HOME/ci-bin"
cat > "$HOME/ci-bin/mariadb" <<CLIENT
#!/bin/sh
exec docker exec --interactive --env MYSQL_PWD=$password media-db mariadb --user=root "\$@"
CLIENT
chmod 700 "$HOME/ci-bin/mariadb"
echo "$HOME/ci-bin" >> "$GITHUB_PATH"

# The image starts a temporary server without TCP first; wait for the real one.
for _ in $(seq 60); do
  if docker exec --env MYSQL_PWD="$password" media-db \
    mariadb --user=root --host=127.0.0.1 --execute='SELECT 1' >/dev/null 2>&1; then
    exit 0
  fi
  sleep 1
done
docker logs media-db
exit 1
