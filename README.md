# Media

A Romanian-language social platform for ideas, images and conversations, hosted
at [media.micutu.com](https://media.micutu.com). Rust API, SolidJS web app,
MariaDB, behind Cloudflare Tunnel and Nginx.

## What it does

- **Publishing:** text with mentions and hashtags, one image with a description,
  polls, quotes, content warnings, private drafts kept in the browser tab.
- **Conversation:** threaded comments, six reactions, direct messages with read
  marks, and a notification inbox. A live event stream only says *that* something
  changed; content is always read through the authorized endpoints.
- **Discovery:** chronological feed, following feed, Explore with active topics,
  search, suggested people, `/u/username` addresses.
- **Profiles:** optional details, a pinned post, private accounts with follow
  requests, private saved collections.
- **Control:** optional two-factor sign-in, session list, security activity, who
  may send messages, opt-in search indexing, JSON export, account deletion.
- **Safety:** block, mute, hide, private reports, moderation with warnings,
  content removal and temporary suspension, and one appeal per decision.

Behaviour worth knowing before changing code:

- Private accounts, blocks, mutes and hides are enforced on the server for posts,
  comments, search, notifications, messages **and** uploaded files.
- Profile name, bio, avatar and optional details stay public on private accounts.
- Content warnings are advisory. Releases older than schema `20261123001000` do
  not render them and must not be used once labelled posts exist.
- Direct messages are not end-to-end encrypted, and the interface says so.
- Account export is `format_version` 13.

## Architecture

```text
Browser
  -> Cloudflare edge -> Cloudflare Tunnel
  -> Nginx (TLS, static files, upload authorization, rate limits)
     |-> immutable web app release
     `-> Rust/Axum API -> MariaDB
                       `-> SMTP provider
```

Cloudflare is a deliberate, mandatory part of this design. Sessions are random
opaque tokens, stored hashed, in a `__Host-` HttpOnly `SameSite=Strict` cookie.
Passwords use Argon2id; older bcrypt hashes upgrade at the next sign-in. Posts
and profiles have server-rendered HTML for previews and search engines.

```text
backend/          API, embedded migrations, disposable test harness
frontend/app/     web app source        frontend/public/   static files
frontend/scripts/ public pages, release checks, browser checks
frontend/tests/   unit tests
deploy/           Nginx, systemd, release and backup scripts
docs/             audits, operations runbooks, release records
.github/          continuous integration
```

## Try it locally

`./start.sh` builds and starts the API with demo people and posts, then serves the
web app on `http://127.0.0.1:3005`. The database is temporary and deleted on exit.
It needs a MariaDB administrator and never reads `backend/.env`.

See [START.md](START.md) for a persistent development database.

## Checks

[CI](.github/workflows/ci.yml) runs all of these on every push and pull request,
and the dependency audits weekly:

| Command | Covers |
| --- | --- |
| `cargo fmt --check`, `cargo clippy --locked --all-targets -- -D warnings`, `cargo test --locked` | Rust, from `backend/` |
| `sudo python3 backend/tests/media_access.py` | Migrations, uploads, audiences, identity, export |
| `sudo python3 backend/tests/social_features.py [name…]` | Messages, threads, polls, limits, two-factor, moderation, lock order |
| `npm run build` | Unit tests, bundle, size budgets, public pages, sitemap |
| `node frontend/scripts/check-journeys.cjs [name…]` | Member journeys in a browser against the demo stack, 320–1440 px |
| `node frontend/scripts/check-*.cjs` | Failure, retry and race states with synthetic responses |
| `deploy/nginx/check-config.sh` | The tracked vhost, without touching the host |
| `cargo audit`, `npm audit` | Known advisories |

The Python suites use release binaries unless `MEDIA_TEST_BINARY_DIR` is set. The
browser checks need `npx vite preview`, plus `MEDIA_PLAYWRIGHT_MODULE` pointing to
an installed Playwright and `MEDIA_PREVIEW_URL=http://127.0.0.1:4173`. Set
`MEDIA_TEST_MIGRATION_RUNNER=true` for `media_access.py` to exercise the
production migration runner on a disposable database.

## Configuration

[`backend/.env.example`](backend/.env.example) lists every variable. Startup
rejects missing or unsafe values. `ACCOUNT_SECRET_KEY` encrypts two-factor
secrets; without it the option is reported as unavailable. Never commit `.env`
files, credentials, dumps, keys or real uploads, and never reuse production
values locally.

The Brevo account used earlier was retired by the operator. Email needs a working
SMTP provider; until one is configured, verification and password recovery cannot
be relied on.

## Operations

- [DEPLOYMENT.md](DEPLOYMENT.md): topology, release order, rollback
- [Release scripts](deploy/scripts/README.md) and [Nginx](deploy/nginx/README.md)
- [Moderation](docs/MODERATION_OPERATIONS.md) and [incident response](docs/INCIDENT_RESPONSE.md)
- [Latest audit](docs/audits/2026-12-24-security-and-product-audit.md) and [earlier audit history](docs/SECURITY_AUDIT.md)
- [Delivery plan](docs/DELIVERY_PLAN.md) and [roadmap](docs/ROADMAP.md)

Cargo's Git inspection can fail in the production checkout because the uploads
directory is protected. Keep those permissions and build from a clean checkout
when a source package is needed.

## Contributing

Keep each fix or feature in a focused commit with an imperative subject, for
example `fix: restrict API CORS policy`. Run the relevant checks first. Never
commit generated output, secrets, user data, logs or backups.

## Security

Do not disclose exploitable vulnerabilities in a public issue. Report them
privately to the repository owner with reproduction steps, affected components
and impact. An audit does not prove the absence of flaws.

## Production runtime identity

Run the backend as `svc-media`. The uploads directories are owned by `svc-media:www-data` with setgid mode 2750, and upload files are 0640. Nginx retains read-only group access for authorized media delivery.
