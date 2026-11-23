# Notification inbox — 2026-11-23

Cloudflare edge and Tunnel are retained. Brevo remains excluded. SEO expansion
and CI setup remain last. Release IDs use UTC.

## Delivered

The private inbox supports URL-backed all/unread/read and follow/like/comment
filters, browser history, individual read/unread toggles, refresh/retry, useful
empty states and links to the specific liked/commented post. Follow requests
continue opening the request manager. Bulk marking covers all visible unread
notifications, including outside the current filter; the interface explains it.
Controls have accessible labels, keyboard navigation and 44 px action targets.
Mobile request controls now fit at 320 px. Public help describes the feature in
both the client and generated HTML.

List and badge responses are scoped to the account, auth state, component and
request version. Prior-viewer and superseded responses cannot overwrite current
state. Mutations serialize within the inbox; failures retain the row for retry.
After mutation, the page reloads a prefix of up to 50 rows. Pagination advances
by rows consumed and deduplicates rendered rows independently. Concurrent new
events can still shift later offset pages; refresh obtains the current ordering.
This is not snapshot/cursor pagination.

The API accepts only three status and four category values. Invalid values return
400; existing defaults and JSON list shape remain compatible. Page size remains
at most 50, offset at most 500, retention at most 500 notifications per account.
Authenticated recipient bindings remain mandatory. Listing, unread count and
individual/bulk read-state writes share block/mute predicates. Foreign, missing
and hidden IDs return 404 for read-state writes. Owner-scoped deletion remains
possible for hidden items. Existing ownership checks were already present; this
is not a claim of a former server IDOR vulnerability.

No schema migration is needed. Read/unread uses the existing `read_at` column,
and export stays v12. Notification preferences, audiences and email are unchanged.

## Verification

- Rust: 80 application, five seed and one migration-command tests pass (86 total),
  together with format, strict Clippy and the locked release build.
- Frontend: 49 Node tests and artifact checks pass. Final output is 123,270 entry
  JS bytes, 84,833 main CSS bytes and 307,521 total JS bytes across 30 chunks.
  Existing 130,000/85,000/310,000 budgets remain unchanged; no source maps ship.
- Disposable HTTP/MariaDB: 450 checks pass (377 existing plus 73 inbox checks).
  Inbox cases exercise filters, pagination/bounds, authentication, hostile origins,
  foreign IDs, idempotence, both block directions, mutes, bulk-write scope,
  deletion and real like/unlike notification generation. The full harness also
  checks migration manifests/idempotence/target mismatch and older-binary storage
  compatibility. The pre-warning compatibility fixture is not a recommended
  production rollback target.
- Chromium inbox workflows pass at 320/390/768/1440 px in light/dark themes,
  locally and on Cloudflare-delivered assets with synthetic API responses.
  Three additional cases cover overlapping pages, reordered badge responses and
  delayed account-A data after logout/login as B: eleven cases per environment.
  No production accounts are created or modified by the browser fixtures.
- Ten local publishing regressions pass, including delayed composer loading,
  empty and recoverable drafts, disclosure/edit/retry and navigation focus.
  The scroll fixture now stages its starting position immediately instead of
  racing smooth scrolling. Warning-preview checks now deterministically select
  an attached managed image rather than an arbitrary legacy fixture.
- Four real public browser cases pass through Cloudflare (390/1440 px, both
  themes), checking help, anonymous inbox-to-login navigation, noindex and layout.
  No uncaught JS/CSP errors or horizontal overflow were observed in these cases.
- Four critical JS/CSS assets match built bytes at origin and Cloudflare, including
  the entry and inbox modules/styles. Fourteen real API rejection/cache checks
  pass: seven each at loopback and Cloudflare. Public help HTML includes the new
  copy. API responses prohibit storage; no cache hit or `Age` was observed.
- At final verification: API, Nginx, cloudflared and MariaDB active; four Media
  health/backup/restore timers active; unexpected API restarts zero. Database:
  27 tables, 17 successful migrations (latest `20261123001000`), no failed
  migrations and zero users, posts or notifications. Production test data was
  not introduced.

Fresh npm audit reports zero vulnerabilities. RustSec still reports optional
uncompiled SQLite finding `RUSTSEC-2026-0459` and Chrono maintenance warning
`RUSTSEC-2026-0543`. Dependencies and suppression settings are unchanged; the full
RustSec audit is not clean.

## Artifacts and rollback

Commits use the existing repository owner identity, without coauthor attribution:

- `2e47512`: deterministic attached-image warning fixture.
- `23c98b5`: deterministic composer scroll fixture.
- `a9a91c6`: inbox filters/read-state workflows and guarded list/badge state.
- `fe0dcbd`: generated public help copy and its artifact check.

Active API candidate:
`/var/lib/media/backend-candidates/social-media-backend-20261123T202112Z-a9a91c6`.
SHA-256: `e3a791699147ee5f57c8454ce3aa744d610bb905c1225a53cfce0bc54f66b0ff`.

Retained preceding warning-aware API:
`/var/backups/media-binary-pre-backend-20261123T202112Z-a9a91c6`.
SHA-256: `7a002cdf58a2e342913c6164a009442fe63a1e45891fdd7071e4411b1c1c6798`.

Active frontend:
`/var/lib/media/frontend-releases/20261123T202350Z-fe0dcbd`.
Its immediate rollback is the inbox frontend
`/var/lib/media/frontend-releases/20261123T202112Z-a9a91c6`.
The generated-help follow-up changes public HTML only; JS/CSS bytes are identical
to the inbox release checked through Cloudflare.

For a complete inbox rollback, activate the retained pre-inbox frontend
`/var/lib/media/frontend-releases/20261123T133918Z-3c0d421` before reverting the
API. New frontend filters/unread toggles depend on the new API; an older API would
ignore the filter parameters and lack the unread endpoint. Retain a warning-aware
API/frontend for existing warned posts. No schema downgrade or live database
restore is needed for this release.

Both deployers passed dry runs and origin/Cloudflare canaries. Backend promotion
preceded frontend activation; automatic rollback was not needed. The shared
release lock and free loopback canary port 18085 were used. Nginx's 18084 listener
and Cloudflare routing/policy were preserved.

## Remaining work

Multiple images/derivatives, mentions/polls and notification quiet hours remain
planned. The broader security backlog still includes runtime DB DDL grants,
account-aware auth limits, MFA/passkeys, edge-compatible CSP tightening,
moderation appeals, privacy/operational ownership and exact-URL cache-purge
follow-up. SEO expansion and CI automation remain the final phase. This verified
increment does not complete every product or security item.
