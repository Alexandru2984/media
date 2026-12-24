# Security and product audit — 2026-12-24

- **Revision:** `3880895` (five commits ahead of `origin/main`)
- **Scope:** Rust API, SolidJS client, migrations, tracked Nginx/systemd
  configuration, dependency graphs, and non-mutating checks of the live service.
- **Method:** full manual read of the API and the main client flows, statement
  preparation against the production MariaDB version (nothing executed), locked
  test suites, the disposable HTTP/MariaDB harness, `cargo audit`, `npm audit`,
  and anonymous probes of the public site.
- **Limits:** no load testing, no third-party penetration test, no email was sent
  and no production row was read beyond aggregate counts. An audit does not prove
  the absence of flaws.

## Baseline

86 Rust tests, 49 Node tests and 450 disposable HTTP checks pass. Production is
healthy, but holds zero users and zero posts. Tracked Nginx and systemd files
match the deployed copies.

Existing strengths, confirmed in code: Argon2id with bounded workers, hashed
opaque sessions in a `__Host-` cookie, exact-origin enforcement on mutations,
bound SQL everywhere, decoded and re-encoded uploads, server-side audience checks
on content and media, a sandboxed service unit, and escaped server-rendered HTML.

## Confirmed findings

| ID | Severity | Finding | Location | Status |
| --- | --- | --- | --- | --- |
| MSG-01 | High (broken feature) | `UPDATE messages SET read = 1` uses an unquoted reserved word. MariaDB 11.8 rejects it (error 1064), so every conversation read returns 500. | `handlers.rs` `get_messages` | fixed (aec8102) |
| MOD-01 | High | Moderators can only resolve or dismiss reports. No action removes content or stops an abusive account. | `moderation.rs` | fixed (5d41755, 61c3283) |
| AUTH-01 | High | Login failures are limited only per IP at Nginx. A distributed attacker has no per-account limit. | `handlers.rs` `login` | fixed (260a08c) |
| OPS-01 | High (operational) | The live `SMTP_SERVER` still names the retired provider, so recovery and verification email cannot be relied on. Needs an operator credential. | live configuration | operator |
| MAIL-01 | Medium | Recovery, verification and email-change requests have no per-account budget, which allows mailbox flooding and token-row growth. | `handlers.rs` | fixed (260a08c) |
| DOS-01 | Medium | Comment and message lists have no `LIMIT`; posts, comments and messages have no per-account creation budget. | `handlers.rs` | fixed (260a08c, aec8102) |
| ID-01 | Medium | Usernames and display names accept zero-width, bidirectional and look-alike characters, enabling visual impersonation. | `validation.rs`, `profile_details.rs` | fixed (260a08c) |
| AUTH-02 | Medium | No second factor exists. | account flows | fixed (5d41755, 61c3283) |
| AUTH-03 | Medium | Twelve repeated characters, or a password containing the username, are accepted. | `validation.rs` | fixed (260a08c, 86147c2) |
| DEP-01 | Medium | Five `lettre` advisories (including SMTP command injection), three `serde_json` advisories, and six npm advisories in build tooling. | lockfiles | fixed (d412d88, 5d69b7a) |
| AUTHZ-01 | Low | Commenters can still edit a comment after losing access to its post; post authors cannot remove comments from their own posts. | `handlers.rs` | fixed (ff9437d) |
| PERF-01 | Low | Seven copies of the feed query each join an aggregate over the whole `posts` table. | `handlers.rs` | fixed (ff9437d) |
| DEV-01 | Low | The Vite development proxy is fixed to port 8083, which is the production API on this host. The seeder has a hard-coded SQLite URL and cannot run; `start.sh` prints wrong ports. | `vite.config.js`, `seed.rs`, `start.sh` | fixed (4e0de7b, 42391ab) |
| DB-01 | Low | The runtime database account holds `ALL PRIVILEGES` on its schema, including DDL. | database grants | operator |
| CONC-01 | Medium | Concurrent likes, saves and follows could deadlock on gap locks and return 500. Found while building the lock-order check. | transactions in `handlers.rs` | fixed (260a08c) |
| UI-01 | Low | Sign-out reported success even when the server had not confirmed it. | `AuthContext.jsx` | fixed (61c3283) |
| OPS-02 | Low | The production migration runner accepted only one pending migration, so this release could not be applied. | `apply-migrations.py` | fixed (52ea2bb) |
| CSP-01 | Accepted | `script-src` keeps `'unsafe-inline'` for the injected Cloudflare challenge. The operator requires Cloudflare. | Nginx snippet | accepted |

### Applicability notes

- `lettre` recipients are parsed as `Address` before use, which limits the SMTP
  injection path; the upgrade is still required.
- `libsqlite3-sys` is locked through an optional SQLx backend and is not compiled;
  the lockfile now names a patched version. `chrono` is unmaintained, with no
  known vulnerability, and stays visible as a warning.
- The npm findings affect build tooling, not shipped code. The critical Vite one
  needs a network-exposed dev server; this project binds it to loopback.

## Product gaps at the audited revision

Direct messages have an API but no interface. There are no mentions, comment
replies, polls, reactions, trends, suggested people or readable profile URLs.
Anonymous visitors see only the landing page. Search indexing is off for all
member content because no consent setting exists. No CI runs on the repository.

## Delivery order

1. Dependencies, messaging repair, account-aware limits, identity rules.
2. Threads, mentions, hashtags, polls, reactions, explore, messages interface.
3. Second factor, enforceable moderation.
4. Responsive polish, consent-based indexing, CI.

Each step is a separate commit with regression checks. Production deployment is a
separate operator decision.

## Remediation status

All repository findings above are fixed on `main` and **live since 2026-12-24**,
release `20261224T195712Z-1d25760`: four migrations after a restore-verified
backup, API, web app, then the Nginx site. Temporary members on the public
address confirmed live messages, posts, poll votes, comments, notifications,
turning two-factor on and off, refusal of a signed-out session and `noindex` by
default. Signing in with a second factor was checked on the demo stack only.
All temporary accounts were removed and every application table is empty again.

| Check on the remediated revision | Result |
| --- | --- |
| Rust formatting, Clippy with warnings denied, unit tests | pass; 101 tests |
| Media, identity and export harness, release build | pass, including the migration runner with two pending migrations |
| Feature harness, release build | pass; 821 checks in 11 isolated databases |
| Node unit tests, build, size budgets, public pages | pass; 52 tests |
| Browser journeys against the real API | pass; 11 journeys, 320–1440 px |
| Browser states with synthetic responses | pass; 5 scripts |
| Tracked Nginx site served locally in front of the demo API | pass; indexing headers, redirects, live stream |
| `cargo audit`, `npm audit` | no vulnerabilities; one maintenance warning (`chrono`) |

### Left to the operator

- **OPS-01:** configure a working SMTP provider. Without it, verification and
  password recovery cannot be relied on.
- **DB-01:** the API no longer runs DDL; give it an account without DDL rights and
  keep a separate one for migrations.
- `ACCOUNT_SECRET_KEY` was generated on the server during the release and is not
  part of the off-site backup. Keep a copy with the other recovery secrets.
- Privacy and terms text now describes messages, indexing and moderation, but has
  not had a legal review.

### Known limits

- The general API limit is 120 requests per minute per address, with a burst of
  60. A full page load uses 6–7, so several active members behind one shared
  address can reach it; the affected section then offers a retry.
- Failed sign-in counts per account are held in memory: a restart clears them,
  and they would not be shared between several API processes.
- Direct messages are readable by whoever administers the database.
- There is no breached-password lookup and no passkey support.
- No load test or third-party penetration test has been done.
