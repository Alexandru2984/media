server {
    listen 443 ssl;
    listen [::]:443 ssl;
    http2 on;
    server_name media.micutu.com;

    # Reject traffic sent directly to the origin. The variable is derived from
    # the TCP peer before real-IP rewriting and allows Cloudflare plus loopback.
    if ($from_cloudflare_origin = 0) {
        return 403;
    }

    # Serve only an immutable build release. Keeping the repository itself out
    # of the document root prevents manifests, source files, and build config
    # from becoming public after a checkout or source recovery.
    root /var/lib/media/frontend-current;
    index index.html;

    access_log /var/log/nginx/media.access.log;
    error_log /var/log/nginx/media.error.log warn;
    server_tokens off;

    client_max_body_size 64k;
    client_body_timeout 30s;
    client_header_timeout 10s;
    send_timeout 30s;
    limit_conn media_conn 30;
    limit_conn_status 429;
    limit_req_status 429;

    include snippets/block-dotfiles.conf;

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/letsencrypt;
        default_type "text/plain";
        try_files $uri =404;
    }

    location ^~ /assets/ {
        try_files $uri =404;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        include snippets/media-security-headers.conf;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    # New links keep secrets in URL fragments and exchange them through POST.
    # Logging stays disabled so already-issued query-string links remain safe.
    location ~ ^/(reset-password|verify-email|verify-email-change)/?$ {
        access_log off;
        # Serve the SPA entry in this location instead of internally redirecting
        # to /index.html, which would replace this route's security policy.
        try_files /index.html =404;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "no-store" always;
        add_header X-Robots-Tag "noindex, nofollow, noarchive" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    # Public profile previews are rendered by the API, which also sends the
    # X-Robots-Tag matching the member's own indexing preference. Keep every
    # request uncached so privacy changes and blocks take effect without an
    # edge or browser retaining a previously authorized representation.
    location ~ "^/profile/([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-4[0-9A-Fa-f]{3}-[89AaBb][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12})/$" {
        return 308 /profile/$1;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "no-store" always;
        add_header X-Robots-Tag "noindex, nofollow, noarchive" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    location ~ "^/profile/[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-4[0-9A-Fa-f]{3}-[89AaBb][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12}$" {
        limit_req zone=media_api burst=60 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Readable profile addresses redirect to the canonical identifier.
    location ~ "^/u/[A-Za-z0-9_.]{3,32}$" {
        limit_req zone=media_api burst=60 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Private application routes must not enter a search index. Serve the SPA
    # directly so the route keeps this response policy. Profile connection
    # lists remain private even though the base profile has a public preview.
    location ~ ^/(login|register|forgot-password|search|mesaje(?:/[^/]+)?|salvate|cereri|notificari|siguranta|moderare|profile/[^/]+/(?:urmaritori|urmariri))/?$ {
        try_files /index.html =404;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "no-cache" always;
        add_header X-Robots-Tag "noindex, nofollow, noarchive" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    location = /sitemap.xml {
        try_files $uri =404;
        default_type application/xml;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "public, max-age=3600" always;
    }

    # Profiles and posts of members who allow indexing; rendered by the API.
    location = /sitemap-community.xml {
        limit_req zone=media_search burst=10 nodelay;
        include snippets/media-api-proxy.conf;
    }

    location = /manifest.webmanifest {
        try_files $uri =404;
        default_type application/manifest+json;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "public, max-age=3600" always;
    }

    location = /robots.txt {
        try_files $uri =404;
        access_log off;
        default_type text/plain;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "public, max-age=3600" always;
    }

    location = /og/media-social-preview.png {
        try_files $uri =404;
        default_type image/png;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "public, max-age=86400" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    # Post permalinks are rendered server-side for real share previews. The API
    # sends the X-Robots-Tag: only authors who opted in are indexable. Every
    # request reaches the API so privacy changes, blocks, hides, and deletions
    # take effect without a browser or Cloudflare cache retaining a response.
    location ~ "^/post/([0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-4[0-9A-Fa-f]{3}-[89AaBb][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12})/$" {
        return 308 /post/$1;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "no-store" always;
        add_header X-Robots-Tag "noindex, nofollow, noarchive" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    location ~ "^/post/[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-4[0-9A-Fa-f]{3}-[89AaBb][0-9A-Fa-f]{3}-[0-9A-Fa-f]{12}$" {
        limit_req zone=media_api burst=60 nodelay;
        include snippets/media-api-proxy.conf;
    }

    location = / {
        try_files /index.html =404;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "no-cache" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    location ~ ^/(explorare|despre|reguli|confidentialitate|termeni|ajutor)/?$ {
        try_files /$1/index.html =404;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "no-cache" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    # Unknown paths still boot the SPA so client-side navigation can render the
    # branded not-found page, but the HTTP status remains a real 404 for SEO.
    location / {
        try_files $uri $uri/ @spa_not_found;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "no-cache" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    location @spa_not_found {
        internal;
        error_page 418 =404 /_spa_not_found;
        return 418;
    }

    location = /_spa_not_found {
        internal;
        try_files /index.html =404;
        include snippets/media-security-headers.conf;
        add_header Cache-Control "no-store" always;
        add_header X-Robots-Tag "noindex, nofollow, noarchive" always;
        add_header Cross-Origin-Opener-Policy "same-origin" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    location ~ ^/api/auth/(login|register|session|logout|forgot-password|reset-password|send-verification)$ {
        limit_req zone=media_auth burst=5 nodelay;
        include snippets/media-api-proxy.conf;
    }

    location = /api/auth/verify-email {
        access_log off;
        limit_req zone=media_auth burst=5 nodelay;
        include snippets/media-api-proxy.conf;
    }

    location = /api/users/verify-email-change {
        access_log off;
        limit_req zone=media_auth burst=5 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Every two-factor change verifies the password with Argon2.
    location ~ ^/api/auth/two-factor(?:/.*)?$ {
        limit_req zone=media_api burst=60 nodelay;
        limit_req zone=media_step_up burst=5 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Live hints: one long response per tab. The API sends a comment every 20
    # seconds, inside the shared read timeout, and carries no private content.
    location = /api/events {
        limit_req zone=media_api burst=60 nodelay;
        proxy_buffering off;
        gzip off;
        include snippets/media-api-proxy.conf;
    }

    # Password-confirmed privacy actions are expensive and one is destructive.
    location ~ ^/api/users/me(?:/export)?$ {
        limit_req zone=media_auth burst=3 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Text search is intentionally stricter than ordinary read endpoints because
    # partial matches cannot always use a conventional database index.
    location = /api/search {
        limit_req zone=media_search burst=10 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Relationship mutations are cheap individually but can be abused for spam,
    # harassment, or high-cardinality database growth.
    location ~ ^/api/users/[^/]+/(follow|block|mute)$ {
        limit_req zone=media_api burst=60 nodelay;
        limit_req zone=media_social_write burst=8 nodelay;
        include snippets/media-api-proxy.conf;
    }

    location ~ ^/api/users/me/(privacy|mutes|follow-requests(?:/[^/]+)?)$ {
        limit_req zone=media_api burst=60 nodelay;
        limit_req zone=media_social_write burst=8 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Notification state is private and bounded, but write actions still share
    # the stricter social mutation budget to limit polling/write amplification.
    location ~ ^/api/notifications(?:/.*)?$ {
        limit_req zone=media_api burst=60 nodelay;
        limit_req zone=media_social_write burst=8 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Reporter-private safety controls. The application also applies durable
    # per-account cardinality and rolling report-submission limits.
    location ~ ^/api/(reports(?:/[^/]+)?|hidden-posts|posts/[^/]+/hide)$ {
        limit_req zone=media_api burst=60 nodelay;
        limit_req zone=media_social_write burst=8 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Moderator reads keep the ordinary API budget. Password-confirmed writes
    # also consume a narrow step-up budget because Argon2 verification is
    # deliberately expensive and the actions change privileged workflow state.
    location ~ ^/api/moderation(?:/.*)?$ {
        limit_req zone=media_api burst=60 nodelay;
        limit_req zone=media_social_write burst=8 nodelay;
        limit_req zone=media_step_up burst=3 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # This backend authorization probe is reachable only through the internal
    # subrequest below; public callers receive no media-existence oracle.
    location = /api/media/post-access {
        return 404;
    }

    location = /api/users/me/avatar {
        # Multipart framing must fit in addition to the 5 MiB file itself.
        client_max_body_size 6m;
        limit_req zone=media_upload burst=2 nodelay;
        include snippets/media-api-proxy.conf;
    }

    location = /api/posts/upload-image {
        client_max_body_size 11m;
        limit_req zone=media_upload burst=2 nodelay;
        include snippets/media-api-proxy.conf;
    }

    location /api/ {
        limit_req zone=media_api burst=60 nodelay;
        limit_req zone=media_write burst=15 nodelay;
        include snippets/media-api-proxy.conf;
    }

    # Post media inherits its author's current audience. Authorization is
    # re-evaluated on every request so a privacy toggle or removed follow takes
    # effect immediately; these responses must never enter browser/CDN caches.
    location ^~ /uploads/posts/ {
        set $media_original_path $uri;
        auth_request /_media_post_access;

        alias /var/www/media.micutu.com/backend/uploads/posts/;
        autoindex off;
        limit_except GET HEAD { deny all; }

        types {
            image/jpeg jpg jpeg;
            image/png png;
            image/webp webp;
        }
        default_type application/octet-stream;

        add_header Cache-Control "private, no-store" always;
        add_header Content-Security-Policy "default-src 'none'; sandbox" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
        add_header Referrer-Policy "no-referrer" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "DENY" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    location = /_media_post_access {
        internal;
        proxy_pass http://127.0.0.1:8083/api/media/post-access;
        proxy_pass_request_body off;
        proxy_set_header Content-Length "";
        proxy_set_header Cookie $http_cookie;
        proxy_set_header X-Media-Path $media_original_path;
        proxy_set_header X-Request-ID $request_id;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header CF-Connecting-IP $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Avatar URLs are unique per upload, but their lifetime is still controlled
    # by the account owner. Keeping them out of shared and browser caches makes
    # replacement or account deletion effective at the origin immediately.
    location ^~ /uploads/avatars/ {
        alias /var/www/media.micutu.com/backend/uploads/avatars/;
        autoindex off;
        limit_except GET HEAD { deny all; }

        types {
            image/jpeg jpg jpeg;
            image/png png;
            image/webp webp;
        }
        default_type application/octet-stream;

        add_header Cache-Control "private, no-store" always;
        add_header Content-Security-Policy "default-src 'none'; sandbox" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
        add_header Referrer-Policy "no-referrer" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "DENY" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    # Only the two managed upload classes above may ever be served. A file that
    # lands in another subtree must remain inaccessible until it is investigated.
    location ^~ /uploads/ {
        return 404;
        add_header Cache-Control "private, no-store" always;
        add_header Content-Security-Policy "default-src 'none'; sandbox" always;
        add_header Cross-Origin-Resource-Policy "same-origin" always;
        add_header Permissions-Policy "geolocation=(), microphone=(), camera=()" always;
        add_header Referrer-Policy "no-referrer" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "DENY" always;
        add_header X-Permitted-Cross-Domain-Policies "none" always;
    }

    ssl_certificate /etc/letsencrypt/live/media.micutu.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/media.micutu.com/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem;
}

server {
    listen 80;
    listen [::]:80;
    server_name media.micutu.com;

    if ($from_cloudflare_origin = 0) {
        return 403;
    }

    include snippets/block-dotfiles.conf;

    location ^~ /.well-known/acme-challenge/ {
        root /var/www/letsencrypt;
        default_type "text/plain";
        try_files $uri =404;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}
