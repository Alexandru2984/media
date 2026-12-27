#!/usr/bin/env bash
# Validates the tracked vhost without touching the host's Nginx: syntax by
# default, or serve it with `check-config.sh --serve HTTPS_PORT API_PORT`.
set -euo pipefail

source_directory=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
document_root=$(cd "$source_directory/../../frontend" && pwd)/dist
mode=${1:-}
https_port=${2:-28443}
api_port=${3:-8099}
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
mkdir "$work/snippets" "$work/tmp" "$work/acme"

openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=media.micutu.com \
  -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
cp "$source_directory"/snippets/*.conf "$work/snippets/"
# Match the shared host policy, including public well-known resources.
cat > "$work/snippets/block-dotfiles.conf" <<'NGINX'
location ~ /\.(?!well-known).* { deny all; access_log off; log_not_found off; }
NGINX
sed -e "s#listen 443 ssl;#listen 127.0.0.1:$https_port ssl;#" \
  -e "s#listen 80;#listen unix:$work/http.sock;#" \
  -e '/listen \[::\]/d' -e '/options-ssl-nginx/d' -e '/ssl_dhparam/d' \
  -e "s#/var/lib/media/frontend-current#$document_root#" \
  -e "s#/var/www/letsencrypt#$work/acme#" \
  -e "s#/etc/letsencrypt/live/media.micutu.com/fullchain.pem#$work/cert.pem#" \
  -e "s#/etc/letsencrypt/live/media.micutu.com/privkey.pem#$work/key.pem#" \
  -e "s#/var/log/nginx/#$work/#" \
  "$source_directory/sites-available/media.micutu.com" > "$work/site.conf"
sed -i "s/127\.0\.0\.1:8083/127.0.0.1:$api_port/" "$work/site.conf" "$work/snippets/media-api-proxy.conf"
cat > "$work/nginx.conf" <<CONFIG
worker_processes 1;
pid $work/nginx.pid;
error_log stderr warn;
events { worker_connections 256; }
http {
    include /etc/nginx/mime.types;
    access_log off;
    client_body_temp_path $work/tmp/body;
    proxy_temp_path $work/tmp/proxy;
    fastcgi_temp_path $work/tmp/fastcgi;
    uwsgi_temp_path $work/tmp/uwsgi;
    scgi_temp_path $work/tmp/scgi;
    geo \$from_cloudflare_origin { default 0; 127.0.0.1 1; }
    include $source_directory/conf.d/media-rate-limit.conf;
    include $work/site.conf;
}
CONFIG

nginx -t -c "$work/nginx.conf" -p "$work"
if [ "$mode" = --serve ]; then
  nginx -c "$work/nginx.conf" -p "$work" -g 'daemon off;'
fi
