# Media

Media is a social platform hosted at [media.micutu.com](https://media.micutu.com).
The 2026-11-22 release adds an editorial landing with interactive conversation
examples, Unicode hashtag links in posts/comments, people/post search filters,
topic entry points, cancelled stale searches and reliable feed continuation.
Application-level upload checks now enforce post audiences even on direct
backend reads; successful API responses prohibit caching independently of Nginx.
See the [current delivery plan](docs/DELIVERY_PLAN.md) for priorities and scope.
Follow-up releases add a local post preview, Ctrl/Cmd+Enter publishing, matching
Unicode character limits, profile sharing with manual-copy fallback, and native
accessible report/moderation dialogs. SMTP delivery now runs in a bounded blocking
pool. Cloudflare edge and Tunnel remain mandatory parts of the architecture.
Post images also accept optional plain-text descriptions of up to 300 Unicode
characters. Creation, editing, preview, image viewing, public post HTML and
account export preserve the description under the post's current audience.
Temporary drafts exclude images and their descriptions. Account exports use
format version 12, including post content-warning labels, optional public profile details, the pinned-post ID/timestamp and private
saved-collection names and assignments.
Profiles support optional display names, pronouns, location and a public HTTPS
website. The editor explicitly discloses that these details remain public even
on private accounts. Core profile changes and details save atomically; older
payloads that omit details preserve them. External links reject credentials,
local/IP hosts and nonstandard ports, open with safe link attributes, and are
never fetched by the server. Account export/deletion include this metadata.
Post authors can add a 100-character content warning. The current UI and public
HTML use a closed native disclosure; declared social previews use the label and
a generic image. Warnings are advisory and do not change access permissions.
Edits that omit the field preserve it; an empty string removes it. Temporary
drafts retain warning text, including safe migration of prior text-only drafts.
Older readers do not implement the disclosure or preview behavior; do not
downgrade to a pre-warning API once labeled posts exist.
Members can pin one of their own posts at the top of their profile, including
an older post outside the first page. Pinning preserves private-account,
block and personal-hide policies and does not reorder chronological feeds.
Replacing a pin is atomic; an older unpin request cannot remove a newer choice.
Saved posts can be organized into up to 30 private named collections, with one
optional collection per bookmark. Members can create/rename/delete collections,
move bookmarks and filter by a collection or unfiled items. Deleting a collection
preserves its saved posts. Names accept 1–60 Unicode characters; the database
rejects duplicate names within the same account using its name collation.
The saved feed rechecks current audiences, blocks, mutes and hides. Collection
names/assignments are owner-only, included in export v10 and removed on account
deletion. Unsave, hide and post deletion cascade assignment cleanup, including
through the preceding API after rollback.
The application currently provides account management, email verification and
password recovery, user profiles, avatars, posts, image uploads, likes, and
comments. It also includes a paginated feed, community search, responsive mobile
navigation, active-session controls, a private security-activity timeline,
public project/community/privacy/terms/help pages, real HTTP 404 handling, and
account-bound upload quotas with automatic cleanup of abandoned images. The
editorial routes ship crawlable build-time HTML in addition to route-specific
metadata. Mobile installation metadata includes deterministic standard,
maskable, and Apple touch icons without caching private API data. Every list
endpoint uses one strict pagination contract with bounded
collection-specific offsets instead of permitting deep database scans.
Authenticated members can
also keep a private, paginated collection of saved posts, download a
password-confirmed JSON copy of their account data, and permanently delete their
account through a double-confirmed flow with retryable media cleanup.
The API drains in-flight requests on `SIGTERM`/`SIGINT` during releases, while
systemd retains a 15-second hard stop as the final availability bound.
Members can follow or unfollow one another, browse bounded follower/following
lists, switch to a dedicated following feed, and block unwanted accounts.
Accounts can also be private: follow requests require explicit approval, and
post text, comments, relationship lists, saved results, search results, and post
media all enforce the current audience on the server. Block policy is enforced
across discovery, profiles, interactions, comments, and direct-message APIs
rather than only in the interface. A private, responsive notification inbox
groups follow requests, accepted requests, new followers, likes, and comments;
the navbar exposes a bounded unread counter without relying on SMTP delivery.
The inbox supports URL-backed all/unread/read and follow/like/comment filters,
read/unread toggles, refresh/retry and direct links to the relevant post.
Read-state writes and unread counts use the list's block/mute policy; bulk marking
covers all visible notifications, including outside the active filter. Listing
and badge requests discard superseded results and prior-account responses.
Pagination consumes server rows independently of duplicate rendering and reloads
up to 50 rows from the beginning after mutations. Concurrent insertions can still
shift later offset pages; refresh obtains the current ordering. No schema change
is required for these inbox additions.
Browser checks for this workflow:
`MEDIA_PLAYWRIGHT_MODULE=/path/to/playwright MEDIA_CHROMIUM_PATH=/path/to/chrome node frontend/scripts/check-notifications.cjs`.
Use `MEDIA_PREVIEW_URL` to target a local preview or the deployed assets; API
responses are fixtures and no production account is created.

Granular account settings let members independently disable future follow-request,
follow-acceptance, new-follower, like, or comment notifications without rewriting
their existing notification history.
Members can also silence accounts without notifying them, hide individual posts
from personal discovery surfaces, and submit private reports for accounts,
posts, or comments. A responsive, non-indexable safety center lets each member
review or withdraw open reports and reverse mute/hide choices.
Least-privilege moderators can triage those reports in a separate responsive,
non-indexable workspace. Grants remain offline-only; report mutations require a
fresh password confirmation, assignments and decisions are transactional, and
both moderation actions and role changes have durable audit histories. Reporter
identity and internal resolution notes are excluded from responses where they
are not required.

> [!IMPORTANT]
> The application source and its original history were recovered from the
> legacy `social_media` repository on 2026-10-28. Real user uploads were removed
> from the imported history. Both applications now have locked, tested release
> builds. Frontend source and build output are separated, and production Nginx
> serves an immutable release outside the repository.

## Current architecture

```text
Browser
  -> Cloudflare edge
  -> Cloudflare Tunnel (loopback transport)
  -> Nginx (TLS, static SPA, uploads, reverse proxy)
     |-> compiled frontend SPA
     `-> Rust/Axum API -> MySQL
                       `-> SMTP provider
```

- Frontend: Solid.js single-page application built with Vite
- API: Rust with Axum
- Data: MySQL
- Authentication: hashed, revocable server-side sessions in a `__Host-`
  HttpOnly cookie; new passwords use Argon2id and legacy bcrypt hashes upgrade
  after a valid login
- Email: SMTP for verification and password-reset messages
- Edge and origin: Cloudflare Tunnel, Nginx, and a systemd-managed API process

> [!NOTE]
> The operator confirmed on 2026-11-22 that Brevo was retired months ago.
> Earlier Brevo failures concern legacy configuration and are no longer an
> active incident or release blocker. Current email delivery has not been
> verified; provider changes are outside the current work scope.

## Repository layout

```text
backend/
  Cargo.toml / Cargo.lock # Rust manifest and locked dependency graph
  src/                  # Axum application source
  migrations/           # embedded, versioned MySQL migrations
  .env                  # local production secrets; never committed
  .env.example          # safe variable-name and development-value template
  social-media-backend  # generated executable; never committed
  uploads/              # user-generated content; never committed
frontend/
  package.json / package-lock.json # frontend manifest and lockfile
  app/
    src/                # Solid.js application source
    index.html          # SPA entry document and global metadata
  public/               # generated app icons, manifest, robots policy, and share image
  scripts/              # icon, public-page, sitemap, and release-gate automation
  dist/                 # generated release output; never committed
deploy/
  nginx/                # tracked vhost, snippets, and rate-limit zones
  scripts/              # fail-closed atomic release automation and runbook
  systemd/              # tracked hardened API service unit
docs/                   # living security audit and delivery roadmap
```

Generated artifacts and runtime data must stay out of Git.

## Development status

The next project goals are:

1. Add multiple-image publishing, responsive derivatives and notification quiet hours,
   preserving ownership, audience, pagination and export/deletion contracts.
2. Add login alerts, MFA/passkeys, breached-password screening, and stronger
   reauthentication for high-risk account changes.
3. Add responsive image derivatives, deduplication, decoder telemetry, and a
   separate cookieless media origin on top of the deployed decode/re-encode,
   quota, ownership, and abandoned-upload lifecycle.
4. Add metrics, alert ownership and retention policy around the deployed health
   endpoints, privacy-redacted request logs, backup checks and restore drills.
5. Extend the deployed least-privilege moderation workflow with appeals,
   transparent notices, approved retention/legal-hold policy, workload alerts,
   repeat-abuse signals, and carefully separated enforcement actions; continue
   with restrict controls, notification quiet hours/digests, cursor pagination,
   richer discovery, and granular audiences.
6. Complete the privacy program with a data inventory, retention schedule,
   asynchronous large-account exports, DPIA screening, processor records, and
   formal legal review, operator contact details, and approved policy text.
7. Add an explicit search-indexing preference and legal/privacy approval before
   allowing the existing server-rendered post permalinks and public-profile
   previews into sitemaps; then add Search Console integration, structured-data
   validation, authorization-regression alerts, and real-user Core Web Vitals
   monitoring.
8. Automate the existing disposable HTTP/database, browser, migration and release
   checks in CI, with dependency/secret checks and authorization regressions.
   SEO expansion and CI setup are the final phase, as requested by the operator.

See the [security audit](docs/SECURITY_AUDIT.md) and the
[implementation roadmap](docs/ROADMAP.md) for the current findings, priorities,
and planned product work. Operational security events use the
[incident-response runbook](docs/INCIDENT_RESPONSE.md). Privileged grants,
revocations, queue handling, and moderation retention use the
[moderation operations runbook](docs/MODERATION_OPERATIONS.md).

## Configuration

Runtime configuration is supplied through environment variables. The current
deployment uses values for the application URLs, allowed CORS origin, database,
SMTP, environment, and loopback server binding. Authentication tokens are random
opaque values; no signing secret or browser-readable credential is used.
Upload maintenance is enabled by default and in the live service; isolated
release candidates explicitly disable that background worker so read-only
health canaries cannot process production cleanup queues or files.

- Never commit `.env` files, credentials, tokens, database dumps, private keys,
  email-provider secrets, or real user uploads.
- Copy `backend/.env.example` for local development and replace every placeholder
  with environment-specific values; never reuse production credentials locally.
- Production secrets must be generated independently and rotated if exposure is
  suspected; examples and tests must use non-production values.

## Development and deployment

API startup validates migration history and checksums without applying schema
changes. Initialize a development database explicitly with the `migrate` binary
(`cargo run --locked --manifest-path backend/Cargo.toml --bin migrate -- apply
EXPECTED_DATABASE`) and its development `DATABASE_URL`. Production uses the
[backup-verified migration workflow](deploy/scripts/README.md#backend).
Create source packages from a sanitized checkout without production runtime
directories. Cargo's Git-status inspection can fail on the protected uploads
directory in this VPS checkout; keep those permissions intact. The source
allowlist includes code, tests and migrations, excluding uploads and secrets.

Backend checks and a release build can now be reproduced with Cargo:

```bash
cargo fmt --check --manifest-path backend/Cargo.toml
cargo clippy --locked --manifest-path backend/Cargo.toml --all-targets -- -D warnings
cargo test --locked --manifest-path backend/Cargo.toml
cargo build --release --locked --manifest-path backend/Cargo.toml
cargo audit --file backend/Cargo.lock
```

The 2026-11-22 patched graph resolves seven RustSec vulnerability reports.
The full lockfile audit still reports the optional, uncompiled SQLite binding
`libsqlite3-sys` and an unmaintained Chrono warning; these are documented in the
security audit and are not silently ignored. The active backend builds MySQL.

After building, a MariaDB socket administrator can run the disposable HTTP/media
authorization suite. It creates and removes its own randomly named database,
database user and temporary uploads, without reading the production `.env`:

```bash
sudo python3 backend/tests/media_access.py
```

Its 19 checks cover owner/follower/anonymous/outsider access, immediate follow
and privacy revocation, blocks in both directions, forged headers, conditional
and range requests, unsupported paths/methods, avatars and cache policy.
Another 13 HTTP checks verify credential-link revocation, password/email
changes, session rotation, expired links and a single winner for concurrent
resets using different links. No SMTP is sent by these fixtures.
Three publishing checks persist a full 500-emoji post and reject oversized and
control-character payloads, bringing the disposable HTTP suite to 35 checks.
Image-description checks cover real uploads, validation, all full-post reads,
escaping, replacement and export. Pin checks cover ownership, exact origins,
private/follower/block/hide policy, atomic replacement, stale unpin, concurrent
choices, posts outside the first page, export v10 and deletion cascades.
Collection checks add owner isolation, Unicode names, duplicates, the concurrent
30-collection cap, filtering, pagination, composite foreign keys, assignment/
unsave/delete races, privacy revocation, export and account cleanup.
To also verify the full migration runner and the preceding production binary,
set `MEDIA_TEST_MIGRATION_RUNNER=true` and `MEDIA_COMPATIBILITY_BINARY` to the
reviewed rollback binary when invoking the suite through `sudo env`. The current
collection rollback check expects the preceding API; all accounts are disposable
fixtures.

For responsive pin UI checks, start a built Vite preview on loopback port 18307
and run `node frontend/scripts/check-profile-pins.cjs` using an installed
Playwright/Chromium. External installations can be selected with
`MEDIA_PLAYWRIGHT_MODULE` and `MEDIA_CHROMIUM_PATH`; `MEDIA_PREVIEW_URL` overrides
the local preview URL. The script mocks API responses and checks both themes at
320/390/768/1440 px, keyboard focus, retry, audience controls and route races.
`node frontend/scripts/check-saved-collections.cjs` uses the same preview and
Playwright variables to check collection CRUD, modal focus, Unicode bounds,
failure/retry, filing, paging offsets, stale filter/viewer requests and quota UI.
`check-profile-details.cjs` covers public details, safe websites, Unicode bounds
and atomic-edit failure/retry UI. `check-content-warnings.cjs` covers native
disclosure, warning editing, draft restore, previews, metadata and delayed-editor
navigation focus. Both accept the same preview/Playwright environment variables.
The composer loads separately; the entry/CSS budgets remain 130,000/85,000 bytes.
The total optional-module budget is now 310,000 bytes for the added profile and
warning flows. Production builds remove handled console diagnostics; development
diagnostics, visible UI errors and server request logging remain available.

The complete local environment, frontend release flow, migrations, health
checks, and incident-response procedures still need consolidation. Production
changes must remain independently reversible and verified before reloads or
restarts.

Frontend checks and its production build run from the `frontend` directory:

```bash
npm ci
npm audit --audit-level=low
npm run build
```

Vite writes the generated application to `frontend/dist`; that directory must
never be used as a source directory or committed. Non-home routes are split into
lazy chunks with an accessible loading state and a global recovery screen for
failed chunks or render errors. A live offline indicator and keyboard skip link
cover every route. The production build also enforces entry-JavaScript,
stylesheet, and total-JavaScript budgets; rejects source maps; and verifies every
public page, canonical URL, sitemap entry, and global recovery marker.
The shared HTTP transport applies a 15-second request budget (45 seconds for
bounded image uploads), keeps browser-generated multipart boundaries intact,
distinguishes timeout/cancellation/network failures without exposing internal
details. Dynamic API segments, query values, and profile links use shared URL
encoders so untrusted values cannot create a second path or parameter. Node
contract tests cover both layers and run before every build.
Theme persistence and removal of obsolete browser-readable tokens are also
fail-safe: blocked or unavailable Web Storage cannot crash application startup,
and stored theme values are allowlisted before they reach the document.

## Git workflow

- Keep each security fix or feature in a focused, reviewable commit.
- Use imperative commit messages, preferably Conventional Commits such as
  `fix: restrict API CORS policy` or `feat: add responsive navigation`.
- Run the relevant checks before every commit.
- Never commit generated deployments, secrets, user data, logs, backups, or
  local audit output.

## Security

Please do not disclose exploitable vulnerabilities in a public issue. Report
them privately to the repository owner with reproduction steps, affected
components, impact, and a proposed mitigation. No security guarantee should be
inferred from the current snapshot; a full threat model and hardening pass are
in progress.
