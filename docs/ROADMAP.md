# Product, Security, Design, and SEO Roadmap

**2026-11-23 notification inbox:** all/unread/read and follow/like/comment filters
are stored in the URL and respect browser history. Read/unread toggles, retry,
refresh and direct post links are delivered. List and badge responses are scoped
to the current account and request. Shared server block/mute predicates now also
cover read-state mutations and bulk marking. Deleted/read-out rows refill from
the beginning; consumed offsets remain separate from deduplicated display rows.
Request controls fit 320 px and expose keyboard labels. No schema migration is
needed; export remains v12. Verification passes 86 Rust, 49 Node, 450 disposable
HTTP checks and eleven browser cases locally and on Cloudflare assets, plus ten
publishing regressions and four actual public browser checks. See the
[current release and rollback limits](RELEASE_2026-11-23_NOTIFICATIONS.md).
Multiple images, mentions/polls and notification quiet hours remain next;
SEO expansion and CI setup remain last.

**2026-11-23 profile details and content warnings:** profiles now support an
optional display name, pronouns, location and a validated public HTTPS website.
The editor discloses that these fields remain public on private accounts. Core
and detail edits are atomic, respect Unicode scalar limits and preserve details
when older JSON clients omit them. External links reject credentials, local/IP
hosts and custom ports; safe link attributes are applied without server fetches.

Posts accept an optional 100-character advisory label. Current client and public
HTML use native closed disclosures; declared previews omit warned text, image
URLs and image descriptions. Draft schema v2 retains labels and reads prior
text-only drafts. Export v12 includes metadata. Warnings do not change audiences
or prevent authorized API reads, and older readers do not implement disclosure.
The release record specifies the warning-aware rollback requirement.

Profile SQL construction and the observed bookmark assignment/unsave race are
fixed. The composer loads separately, with compose-navigation focus preserved
for empty editors and recoverable drafts. Validation passes 85 Rust, 46 Node and
377 real disposable HTTP checks. Browser checks cover both themes and
320/390/768/1440 px locally and on Cloudflare assets with API fixtures. See the
[current artifacts and limits](RELEASE_2026-11-23_PROFILES_WARNINGS.md).
Next: multiple images, responsive derivatives, mentions and notification quiet
hours. SEO expansion and CI setup remain in the final phase.

**2026-11-23 private collections:** saved posts can be organized into up to 30
owner-only collections, with 1–60 Unicode character names. Create, rename, delete,
move and all/collection/unfiled filters are delivered. A bookmark has one optional
collection; deleting a folder preserves its saves. Post access still follows
current audience, block, mute and hide policy. Export v10 includes names and
assignments, with both counted against the export record budget. Composite
foreign keys enforce ownership and remove assignments on unsave/hide/post/account
deletion, including unsave by the preceding production API after rollback.

The saved page rejects stale responses after filter or viewer changes, keeps
pagination offsets independent of deduplicated visible rows and refreshes the
visible prefix after removals. Rename retains native select state; modal focus,
pending guards, failure/retry and long names work on mobile. Validation passes
80 Rust, 42 Node and 254 disposable HTTP checks, eight viewport/theme workflows
and a viewer-switch race. The same UI checks pass on Cloudflare-delivered assets
with API fixtures, while separate real API canaries verify auth/origin/cache
boundaries. Canary-port conflicts are detected in dry runs and can use a validated
alternative without changing other listeners. See the
[current release](RELEASE_2026-11-23_COLLECTIONS.md) for artifacts and limitations.
Public profile details and content warnings followed in the next release.
Multiple images remain open; SEO and CI remain in the final phase.

**2026-11-22 pinned profiles:** a member can feature one owned post, replace it
atomically or remove that specific pin. The profile fetches it independently of
the first 50 posts and shows one copy. Feed ordering is unchanged. Private-account
approval, blocks and personal hides still govern every read; ownership is also
enforced by a composite database foreign key. Post/account deletion clears pins,
including through the preceding production API after rollback. Export v9 records
the profile's pin and timestamp. Keyboard focus survives reordering, pin controls
serialize requests within the tab, and long names fit the mobile header.

The additive migration and its restored backup were verified before production
application. All 79 Rust, 40 Node and 139 disposable HTTP checks pass; browser QA
covers eight pin viewport/theme cases, a stale pinned-post route response and
eight image-description regressions. Live origin/Cloudflare checks pass. See
[current production artifacts and remaining work](RELEASE_2026-11-22_PINS.md).
Named private bookmark collections followed in the 2026-11-23 release; SEO
expansion and CI setup remain in the final phase.

**2026-11-22 image descriptions:** optional 300-character Unicode image
descriptions now flow through create/edit, previews, thumbnails, the image viewer,
public post HTML/social metadata, full-post responses and export v8. They are
validated as single-line text, escaped in HTML/metadata and excluded from
temporary drafts. Removing/replacing an image clears its previous description;
an additive database trigger preserves that behavior for the preceding API
binary during rollback. Missing fields from older clients preserve a description
only when its image remains the same; an explicit empty string clears it.

API startup now validates migrations without running DDL. A separate compiled
migration command and backup/restore-verified production runner support reviewed
additive changes. The runtime DB account still has legacy DDL privileges;
separating account grants remains open. Source packaging excludes runtime data,
and build tracking includes newly added migration files. The isolated suite
checks full migration application and previous-binary reads/writes on the new
schema. Eight viewport/theme cases pass for image description workflows.

**2026-11-22 sharing and dialogs follow-up:** profiles now have native share,
clipboard copy and an accessible manual-copy fallback. Post links use the same
flow; only the canonical link and title are passed to native sharing. URL
queries, fragments, foreign destinations and credentials are rejected. Cancelling
native sharing performs no clipboard write. Profile and post requests are
scoped to the current route and viewer, with stale responses discarded.

Report, manual-copy and privileged moderation dialogs use a shared native modal
with focus containment/restoration, background scroll lock and dismissal guards
during submission. Report inputs stay stable while a request is pending;
moderation password fields clear after cancellation and every submitted attempt.
Eight viewport/theme cases pass for sharing/reporting, another eight for
moderation, and explicit same-component profile/post route races pass. Four
sharing contract tests bring the Node suite to 38 passing tests.

The landing now loads independently from the authenticated feed. The final
build has 124,285 entry JavaScript bytes, 84,278 CSS bytes and 278,684 total
JavaScript bytes, below the unchanged budgets. Modal implementation follows the
[HTML dialog contract](https://html.spec.whatwg.org/multipage/interactive-elements.html#the-dialog-element).

**2026-11-22 publishing follow-up:** the composer has an on-demand preview of
text, hashtags, selected image and the account's current public/private state.
Previewing never uploads or publishes, and its hashtags cannot navigate away.
Ctrl/Cmd+Enter publishes with composition/repeat and duplicate-submit guards;
the text and image controls stay stable during submission. Failed submissions
preserve the draft and preview for retry; successful publication clears them.
Composer, post editor and temporary drafts now use Unicode scalar counts matching
the Rust API, so 500 emoji are accepted without treating them as 1,000 characters.
Forbidden controls are rejected consistently. Eight Chromium viewport/theme
cases cover limits, escaping, previews, draft restore, local images, shortcuts,
duplicate requests, failure/retry and clearing. All 34 Node tests and unchanged
artifact budgets pass; the preview loads in its own lazy chunk.

See [the current delivery plan](DELIVERY_PLAN.md) for the 2026-11-22 re-audit,
remaining dependency findings and the next concrete releases.

**2026-11-22 design update:** the public landing replaces gradient orbs, floating
fake social cards and repeated feature panels with an editorial composition,
original inline vector artwork, a clear invitation, concise product explanations
and four interactive, explicitly labeled conversation examples. Existing brand,
authentication and private-account controls remain in place. Chromium verified
320/390/768/1440 px in light and dark mode, topic switching, 44 px topic controls,
no horizontal overflow and no uncaught JavaScript errors. Frontend tests and the
production artifact gate pass (123,721 entry JS bytes, 81,567 CSS bytes).

**2026-11-22 discovery update:** posts and comments render bounded Unicode
hashtags as safe internal search links, retaining all other content as text.
Search has URL-backed people/post/all filters, counts, topic entry points,
cancelled superseded requests, stale-response protection and login return URLs.
Feed continuation tracks the number of server rows consumed independently of
deduplicated visible posts; outdated requests cannot replace a later feed.
Chromium checked filters, hashtag navigation, literal markup rendering, racing
queries, failures, topics and overlapping pagination at 320/390/768/1440 px.
The frontend passes 31 contract tests and the production artifact gate.

**2026-11-22 reading update:** post images open in a responsive native dialog
with keyboard focus containment/restoration, Escape and backdrop dismissal,
background scroll lock and an unavailable-image state. Eight Chromium viewport /
theme combinations passed. The feed replaces generic advice cards with useful
topic and account shortcuts, and labels its community ordering explicitly.
Buttons, branding and the page shell use a flatter visual treatment. The final
reading build remains within existing budgets (126,980 entry JS bytes and
83,876 stylesheet bytes); no budget increase was needed.

This roadmap is deliberately security-first. A polished interface on top of an
unpatchable or weakly isolated service only increases the blast radius.

## Delivery rules

- One focused fix or coherent feature per commit; no generated-by or co-author
  attribution.
- Build and test outside the live document root, then release atomically.
- Every production change needs a health check and an explicit rollback.
- Security controls require regression tests, not only configuration comments.
- Public content may be indexable; account, settings, message, recovery, and
  private-content routes must be `noindex` and `no-store`.
- Accessibility target: WCAG 2.2 AA; mobile target starts at 320 CSS px.

## Phase 0 — Contain production risk

**Progress (2026-10-29):** the tracked Nginx/systemd configuration, direct-origin
enforcement, layered rate limits, strict CORS and mutation-origin checks, upload ownership, systemd sandbox,
secret-route logging policy, immutable static releases, security headers, and
rollback artifacts are deployed. Uploads also have account-aware storage and
pending-count limits. Broader application-aware throttling, automated restore
drills, owned alert routing, and scripted release/rollback remain open.

1. Version the active Nginx vhost, rate-limit zones, and systemd unit.
2. Add Cloudflare-only origin enforcement while preserving ACME and loopback.
3. Add real-client-IP rate and connection limits:
   - tight auth/register/recovery limits;
   - separate upload/write/read budgets;
   - request body and timeout limits;
   - application/account-aware limits in the later source rebuild.
4. Remove wildcard CORS; default to same-origin.
5. Fix upload ownership and isolate the writable directory from releases.
6. Add systemd sandboxing and resource ceilings incrementally.
7. Stop logging secret-bearing query strings; disable analytics on recovery and
   verification routes.
8. Define HTML/API/upload cache policies and proxy timeouts.
9. Add smoke checks for homepage, API, auth rejection, static assets, upload
   serving, headers, direct-origin rejection, and service restart.
10. Document rollback, backup, restore, secret rotation, and incident contacts.

## Phase 1 — Recover a maintainable application

Progress on 2026-10-30: the sanitized legacy history, backend and frontend
source, manifests, lockfiles, and recovered migrations are present. The backend
has a locked SQLx 0.9 build, zero known RustSec findings, strict linting, 55 API
binary unit tests plus 5 seed-binary tests, embedded versioned MySQL migrations,
a validated canary flow, and deployed
rollback artifacts. The frontend has
a locked dependency graph with zero npm audit findings and builds from a source
directory into an ignored release output served outside the repository. Broader
integration/browser tests, CI, staging, a separate least-privilege migration job,
provenance, and release automation remain open.

1. Recover the original Git history or reconstruct the backend and frontend.
2. Restore Rust manifests and lockfile; use a supported Rust toolchain.
3. Restore the frontend manifest and lockfile with a documented framework.
4. Replace startup DDL with reviewed SQL migrations. ✅ Separate migration
   execution into a least-privilege role/job.
5. Add unit, integration, contract, browser, accessibility, and security tests.
6. Add CI gates: format, lint, test, migration check, dependency audit, secret
   scan, SAST, SBOM, license policy, and reproducible release build.
7. Produce signed/checksummed artifacts, separated debug symbols, provenance,
   and a rollback package.
8. Add a staging/canary environment with sanitized seed data.

## Phase 2 — Application security rebuild

### Identity and sessions

**Progress (2026-10-28):** browser sessions are random opaque values whose hashes
are stored server-side with absolute expiry, activity timestamps, and revocation.
They use a hardened `__Host-` HttpOnly cookie; JWT and browser-readable credential
support have been removed. Logout revokes the current session, while password
reset/change and verified email changes revoke every session. Unsafe methods
enforce the exact configured origin. Recovery links use non-transmitted URL
fragments, scrub browser history, and exchange through POST. An active-session
dashboard supports scoped remote logout without collecting IP or User-Agent data;
sessions have a 24-hour idle timeout, a seven-day absolute timeout, and a limit of
20 per account. A responsive private timeline now exposes data-minimized login,
logout, session, password, and email events; storage is capped at 100 records per
account and 90 days. MFA, login alerts, and explicit synchronizer CSRF tokens
remain open.

New and changed passwords use an explicit Argon2id v19 profile. Legacy bcrypt
and outdated Argon2id credentials upgrade atomically after successful
authentication; password jobs are blocking-pool isolated, concurrency-bounded,
and protected against attacker-sized stored parameters.

- Opaque server-side sessions in `__Host-` HttpOnly cookies. ✅
- Origin checks, absolute timeout, password-change rotation, and revocation on
  password reset or verified email change. ✅
- Idle expiry and a session dashboard with scoped remote logout. ✅
- Data-minimized security event history with bounded retention. ✅ Add a
  tamper-evident operational audit sink and explicit synchronizer CSRF tokens.
- Passkeys/WebAuthn, optional TOTP, hashed recovery codes, and login alerts.
- Strong password policy and Argon2id migration. ✅ Add breached-password
  screening and stronger reauthentication for high-risk changes.
- Generic login/recovery responses and layered IP/account/device throttling.
- Hashed one-time tokens with single use, short expiry, and audit events.

### Authorization and data protection

**Progress (2026-10-29):** user response DTOs exclude password hashes, content
and identity inputs have server-side limits, image paths are owner-bound,
like/comment counters are transactional and nonnegative, pagination is bounded
and strictly validated through one shared parser, all dynamic client URL segments
and query values are encoded through shared builders, and major N+1 query paths
were replaced with indexed joins. A password-confirmed
JSON export now covers profile data, content, interactions, messages, session
metadata, security events, pending-action metadata, and upload metadata without
credential or token material. Double-confirmed account deletion cascades private
records, reconciles engagement counters on surviving posts, and queues owned
media before the account FK cascade. Central policy, broad IDOR/concurrency
tests, asynchronous large-account exports, retention, and legal-hold policy
remain open.

Follow/unfollow and block/unblock now use transactional, FK-backed records with
self-relation checks, bounded lists, a per-account cap, and edge throttling.
Blocking removes follow edges in both directions and is applied server-side to
authenticated feeds, search, profiles/posts, comments, interactions, and message
reads/writes. Private accounts and bounded follow requests are also deployed.
Audience checks cover anonymous/authenticated feeds, profile posts, search,
saved results, connection lists, comments, likes, saves, and post media; removing
a follow revokes access immediately. Account exports include accepted and pending
relationship data. Central policy tests and more granular audiences remain open.

- Central authorization policy for every object and action.
- IDOR/BOLA tests for profiles, posts, comments, messages, uploads, and admin APIs.
- Offline-granted `user`, `moderator`, and `admin` roles, database-enforced role
  audit, per-request authorization, and password step-up for moderator writes. ✅
  Add support-specific scopes, dual-control grants, and periodic access review.
- Transactions for likes/comments/counters and idempotency keys for writes.
- Input schemas with Unicode normalization, length caps, safe rendering, and
  consistent RFC 9457-style errors.
- Field-level response DTOs so hashes, internal flags, and tokens cannot leak.
- Data export and account deletion. ✅ Add asynchronous large-account exports,
  retention enforcement, legal holds, consent/lawful-basis records, and a
  separately protected privacy audit trail.

### Uploads and content

**Progress (2026-10-29):** JPEG/PNG/WebP signatures, MIME, extension, structure,
dimensions, byte limits, generated names, owner-bound paths, async writes, and
replacement/deletion cleanup are deployed. New files are fully decoded and
re-encoded from pixels, which removes EXIF/comments/XMP/ICC data; EXIF orientation
is applied first. Decoder work runs outside the async executor with a two-job
limit, 16 MP/8192 px input ceilings, a 96 MiB per-job decode budget, strict
encoded-output caps, and the existing 512 MiB systemd ceiling. Avatars are reduced
to at most 1024 px. A database registry now gives every new file an owner, byte
size, purpose, and lifecycle state. Each account has a 100 MiB active-upload
budget and at most five unattached post images. Post-image claim/replacement and
post writes are transactional; stale pending files expire after 24 hours,
interrupted writes after one hour, and a bounded worker plus upload-time cleanup
retries deletions every 15 minutes. Historical files are deliberately not
bulk-deleted. Nginx now authorizes every post-media read against the author's
current audience and returns `private, no-store`; avatars remain public profile
metadata. Responsive post derivatives, deduplication, orphan reconciliation,
and a cookieless media origin remain open.

- JPEG/PNG/WebP allowlist; magic-byte and decoder validation; re-encoding. ✅
- Byte, pixel, frame, compression-ratio, CPU, memory, and account quota limits. ✅
- EXIF/metadata removal, generated filenames, and bounded abandoned-upload
  cleanup and retryable account-deletion integration. ✅ Add deduplication.
- Thumbnail/responsive-image pipeline and separate cookieless media origin.
- Malware scanning where useful; quarantine and moderation workflow.
- Strict CSP without `unsafe-inline`, Trusted Types where supported, and no
  third-party scripts on sensitive routes.

## Phase 3 — Massive design and responsive rebuild

**Progress (2026-10-29):** a light/dark token system, responsive public landing,
authenticated three-column feed, navigation, composer, post/comment cards,
profiles, account settings, recovery/verification flows, skeletons, empty/error
states, accessible SVG controls, reduced-motion handling, and mobile layouts are
deployed. The mobile bottom navigation, responsive search, expanded landing,
public about/community pages, footer, and branded 404 state are also live. The
landing now explains the real product flow and exposes session, security-history,
and upload controls without promising unimplemented relationship features. Its
light desktop, light mobile, dark mobile, and 320 px layouts were visually checked
in Chromium. Responsive feed tabs, profile relationship controls, and paginated
connection pages are now deployed and build-checked; this host no longer has a
headless browser, so automated visual regression for the new screens remains
open alongside toasts, dialogs, and accessibility CI. A global error boundary
now replaces blank screens after lazy-chunk or render failures with an
auto-focused recovery view, while every route exposes a keyboard skip link and
a responsive live offline indicator. Theme persistence and legacy-token cleanup
now tolerate unavailable, policy-blocked, or quota-failing Web Storage instead
of aborting application bootstrap. The 2026-11-02 release adds a global,
responsive command palette with a visible header trigger, `Ctrl`/`Cmd`+`K`,
diacritic-insensitive search, arrow/Enter navigation, Escape dismissal, focus
trapping/restoration, and mobile sheet presentation. Public, authenticated, and
moderation commands are separated by session and role; global shortcuts never
intercept editable fields. The authenticated mobile header now hides its
duplicated profile avatar because profile navigation is already present in the
bottom bar, preserving the 320 px layout even for moderator controls.

### Design system

- Product name, logo, icon set, color/spacing/type/elevation tokens.
- Light, dark, and system themes with contrast-tested semantic colors.
- Reusable buttons, fields, cards, dialogs, menus, toasts, tabs, avatars,
  skeletons, empty states, errors, and loading states.
- Consistent motion with `prefers-reduced-motion` support.
- Clear Romanian copy, validation, recovery guidance, and destructive-action
  confirmations; prepare the content model for i18n.

### Responsive information architecture

- Mobile bottom navigation and compose action with safe-area support.
- Tablet two-column and desktop three-column layouts with a readable feed width.
- Sticky desktop navigation, contextual sidebars, and responsive drawers/sheets.
- Touch targets of at least 44×44 px, no horizontal overflow, robust zoom, and
  layouts tested at 320/375/768/1024/1440 px.
- Virtualized/incremental lists, preserved scroll position, and route transitions.

### Accessibility

- Semantic landmarks and headings, skip link ✅, keyboard-visible focus, logical
  tab order, labeled controls, status announcements, and dialog focus trapping.
- Image alt-text workflow ✅; captions/transcripts for media, reduced motion, contrast,
  error summaries, and screen-reader regression tests.
- Replace decorative emoji controls with accessible SVG icons and text labels.

## Phase 4 — Core social product features

**Progress (2026-10-30):** private saved posts are deployed with an authenticated
paginated API, per-session `is_saved` state across feed/profile/search results,
transactional toggles, foreign-key cleanup, and a dedicated responsive page.
The collection is explicitly `noindex`, is not exposed to other accounts, and
was visually checked at 1440, 390, and 320 px. Follow/unfollow, bounded
followers/following lists, a chronological following feed, and bidirectional
blocking are also deployed with responsive controls and private-route `noindex`
headers. Private accounts, approval/cancellation flows, protected post media,
and a responsive request inbox are deployed. A private in-app notification
inbox is also implemented for follow requests/acceptances, new followers, likes,
and comments, with grouping, read state, a navbar badge, block cleanup, and
bounded retention. Private report intake for accounts, posts, and comments,
discreet account mute, personal post hide, and a responsive safety center are
also deployed. A responsive, non-indexable moderation workspace now provides
role-gated queues, evidence snapshots, assignment, release, resolution/dismissal,
internal notes, password step-up, reporter pseudonymity, action audit, and an
administrator-only role-change history. Role grants are offline-only and
resolving a report deliberately performs no automatic enforcement. Granular
future-notification preferences are also deployed and enforced server-side;
quiet hours/digests, appeals, user notices, richer publishing, and multiple named
collections remain open.

**Progress (2026-11-02):** the post composer now autosaves a text-only temporary
draft per account and browser tab, offers explicit restore/delete after refresh,
reports unavailable storage, and clears the copy on publication, logout, empty
text, or user deletion. Drafts are schema/size validated, limited to 500
characters, excluded from network requests and image storage, and expire both on
read and actively after 24 hours in an open tab. The crawlable and interactive
privacy pages disclose this behavior; the release gate now rejects a missing
static disclosure or stale sitemap/structured-data date. Durable opt-in drafts,
cross-device sync, and a deliberately safe offline shell remain open.
The owner's profile also has a responsive four-step completion checklist for
avatar, a meaningful bio, first post, and first followed account. Progress is
derived from existing profile counters with no new tracking record; incomplete
steps link directly to the avatar setting, bio editor, composer, or people
search. It disappears at 100% instead of becoming permanent dashboard clutter.

### Profiles and relationships

- Unique handles, optional profile display names/pronouns/location/HTTPS links,
  bio and avatars ✅. Add custom covers and carefully defined badges.
- Follow/unfollow, followers/following lists, private accounts, and bounded
  follow-request approval/cancellation. ✅ Add close-friends/custom audiences.
- Account-level block across authenticated surfaces plus discreet mute, private
  report intake, and personal post hide. ✅ Add restrict, moderator-visible
  aggregates, and more granular audience controls.
- Four-step profile completion checklist, canonical profile sharing and one
  pinned owned post ✅. Add QR/share cards, richer profile fields and expanded
  profile search.

### Publishing

- Text posts with bounded per-tab temporary drafts, autosave and Unicode hashtag
  links ✅. Add opt-in durable drafts, mentions, link previews and polls.
- Image alt text ✅. Add multi-image carousel, cropping, captions and later short video.
- Advisory content warnings ✅. Add edit history, a delete/restore window,
  scheduling and more granular audiences.
- Private bookmarks, named private collections, a saved feed and canonical post
  sharing ✅. Add reposts, quote posts and richer reactions.
- Threaded comments, mentions, sorting, pagination, editing, and moderation.
- Optimistic updates with correct rollback and offline draft recovery. Temporary
  refresh/crash recovery is deployed; true offline publication remains open.

### Feed and discovery

- Private saved and chronological following feeds. ✅ Add recommendations and
  user-selectable ranking controls.
- Cursor pagination, relevance signals, deduplication, and explainable suggestions.
- Search across people/posts/hashtags; trends and explore topics.
- User controls for recommendations, muted words, language, and sensitive media.

### Messaging and notifications

- Real-time one-to-one conversations, unread counts, typing/read state, and
  attachment safety; groups only after abuse controls are ready.
- In-app and optional email/push notifications with granular preferences,
  quiet hours, digests, grouping, and per-event unsubscribe. ✅ The bounded
  in-app foundation, grouping, read state, responsive inbox, and five independent
  future-event preferences are complete; quiet hours, digests, per-event
  unsubscribe, and external delivery remain open.

### Trust and safety

- Private report intake, an allowlisted reason taxonomy, duplicate prevention,
  rolling submission limits, owner-only withdrawal, account mute, and personal
  post hide. ✅
- Least-privilege moderation queues, evidence snapshots, assignment ownership,
  moderator notes, step-up authentication, durable action/role audit, and
  self-moderation prevention. ✅ Add appeals, repeat-abuse signals, transparent
  user notices, and separately authorized enforcement actions.
- Spam controls, link/domain reputation, new-account limits, and content quotas.
- Moderation workspace with least privilege, step-up authentication, and audit
  logs. ✅ Add operational metrics/alerts and a broader admin surface only after
  defining narrower scopes and dual-control high-risk actions.

## Phase 5 — SEO and shareability

**Progress (2026-10-30):** the public shell has Romanian language metadata,
canonical and social tags, route-appropriate JSON-LD, manifest, favicon, crawler
policy, and a valid XML sitemap. The production build emits distinct initial HTML
for the landing, about, community-rules, privacy, terms, and help routes,
including unique titles, descriptions, canonical/hreflang URLs, Open
Graph/Twitter cards, a dedicated 1200×630 share image, and crawlable editorial
content rather than an empty application root. Client-side navigation keeps that
metadata synchronized.
The 2026-11-01 build adds deterministic 192 px and 512 px PNG icons, a dedicated
opaque maskable icon, a 180 px Apple touch icon, and matching iOS/mobile shell
metadata. The release gate validates manifest scope, display mode, colors,
purposes, PNG signatures, and exact dimensions. No service worker is registered,
so offline behavior cannot cache authenticated API responses by accident.
The pre-render generator also owns sitemap output and each route's modification
date; the release gate rejects missing/duplicate URLs, malformed dates or change
frequencies, and any difference between sitemap and JSON-LD metadata.
Nginx serves the pre-rendered route documents, returns real `X-Robots-Tag:
noindex` headers for private and token-bearing routes, and keeps unknown paths at
HTTP 404. The new privacy disclosure explicitly records the current technical
controls and unfinished governance instead of claiming legal compliance. Public
profile/post rendering, formal legal/operator details, Search Console, and
real-user Core Web Vitals monitoring remain open.

Route-level code splitting now keeps the homepage in the entry bundle and loads
the other screens on demand behind an accessible Suspense state. The entry
JavaScript fell from 219,850 to 102,600 bytes (61.77 to 32.70 KiB gzip). A build
gate caps entry JavaScript at 130 KB, CSS at 85 KB, and total JavaScript at
300 KB, while also rejecting source maps and missing public-page SEO artifacts.

A mobile Lighthouse snapshot against the Cloudflare-served production page
scored SEO 100, accessibility 100, performance 80, and best practices 77, with
2.0 s LCP and 0.005 CLS. Most measured blocking time and both deprecation notices
came from Cloudflare Challenge/RUM code injected at the edge; the remaining
console finding is the expected anonymous `401` from `/api/auth/me`. Review the
Cloudflare bot/challenge and analytics settings before treating those two scores
as application-bundle regressions.

1. Render public profiles/posts on the server or pre-render them; keep private and
   application-only routes out of the index.
2. Use `lang="ro"`, route-specific title/description, canonical URL, robots,
   Open Graph, Twitter cards, and high-quality share images. ✅ for all stable
   editorial routes.
3. Add appropriate JSON-LD for the site, breadcrumbs, people, and public posts;
   validate against current Google guidance rather than emitting unsupported data.
4. Keep sitemap timestamps and XML/content types valid; add deliberate `410`
   responses for permanently removed public content alongside the live 404 flow.
5. Add a valid web manifest, icons, favicon, and theme colors. ✅ Standard,
   maskable, and Apple assets are build-validated. A deliberately designed
   offline shell that never caches private API data remains open.
6. Create indexable landing/about/privacy/terms/help pages with useful copy. ✅
   Keep the authenticated safety center private and `noindex` by design.
7. Add clean public URLs, redirect policy, lowercase/normalization rules, and
   `hreflang` only when real localized content exists.
8. Improve Core Web Vitals: route/code splitting and bundle budgets are now
   enforced. ✅ Continue with critical CSS, responsive images, broader lazy
   loading, and real-user validation of the font/rendering strategy.
9. Monitor Search Console, crawl/index coverage, rich-result validity, 404s,
   sitemap freshness, and real-user CWV.

The original urgent metadata, MIME-routing, public-route metadata, share-image,
and soft-404 defects are closed. Profiles and posts now have server-rendered
previews with current-audience enforcement. They remain deliberately noindex;
the remaining indexing constraint is explicit account consent and privacy/legal
review. The build-time route list is limited to stable editorial content.

## Phase 6 — Reliability, observability, and operations

**Progress (2026-11-01):** public liveness and dependency-aware readiness routes
are deployed and used after each release. Privacy-redacted JSON request logs
carry request IDs, methods, paths, status codes, and latency; query strings and
bodies are excluded. Strict pagination budgets now reject malformed inputs and
deep scans consistently, with a production Tunnel boundary canary and root-only
binary rollback artifact. Browser requests now use one tested transport with
bounded 15-second normal and 45-second upload timeouts, caller cancellation,
generic network errors, and correct body-specific headers. Metrics, broad
application SLO alerts, realistic-volume RPO/RTO measurement, offline crypt-key
escrow, and migration-job automation remain open. Daily client-side encrypted DB/upload
backups now use a fixed Google Drive crypt prefix, remote-download verification,
strict 35-day retention, root-owned runtime artifacts, and a folder-pinned
dedicated config. A weekly drill restores the newest off-host bundle into an
isolated database, verifies schema/SQLx/`mariadb-check` plus media extraction,
and removes all staging. Both production exercises passed across 23 tables.
Backup/restore failures now route to the existing Telegram/email notifier, while
an hourly freshness watchdog detects a verified backup older than 30 hours or a
restore drill older than nine days. It also reconciles every physical upload with
DB references and alerts without deleting on drift or unsafe entries. A legacy
orphan is quarantined and future avatar responses are `private, no-store`, but
its exact pre-existing Cloudflare cache key still requires a P1 per-URL purge and
documented access/content/GDPR assessment. A root-owned exact-URL purge tool is
installed and fail-closed; provisioning its separately scoped `Cache Purge` zone
token and proving repeated public 404/non-HIT responses remain open. A separate
five-minute service-health timer now checks four services and seven
direct/origin/Tunnel boundaries, both certificate-expiry windows, and root
filesystem block/inode/free-space thresholds; its
controlled initial failure successfully delivered through the shared Telegram
notifier. Backup-unit-specific injection, email fallback, and independent
notifier monitoring remain open.
The frontend now has a fail-closed deployer with strict release IDs, artifact
integrity checks, immutable staging, atomic activation, direct-origin and Tunnel
canaries, and automatic rollback. Its first live activation plus exact-target
rollback-and-restore drill passed. The API now drains in-flight work after
`SIGTERM`/`SIGINT`, bounded by
systemd's 15-second stop timeout. Backend release candidates can disable only
their background upload-maintenance worker through a strict boolean setting,
preventing health canaries from processing production cleanup state. The older
Brevo incident is archived: the operator confirmed on 2026-11-22 that the provider
was retired months ago. Its restoration and credential rotation are excluded
from the roadmap. Current email delivery has not been verified.

- `/health/live`, `/health/ready`, and dependency-specific readiness checks.
- Structured JSON logs with request IDs and privacy redaction; define and enforce
  retention limits.
- Metrics for traffic, latency, errors, saturation, auth, email, DB pool, uploads,
  moderation, queues, and product funnels.
- SLOs and burn-rate alerts; restart/crash, 5xx, abuse, egress, disk, certificate,
  backup, and queue alerts routed to an owned on-call path.
- Automated encrypted backups with restore drills and retention. ✅ Add private
  Google OAuth credentials, offline crypt-key escrow, backup-specific failure and
  email-fallback validation, and realistic-volume RPO/RTO measurement.
- Atomic releases, canary/blue-green rollout, feature flags, migration guards,
  rollback automation, capacity/load testing, and chaos/tabletop exercises.
- Secrets manager or protected credentials, rotation schedule, and least-privilege
  service/database identities.

## Phase 7 — Growth and quality-of-life backlog

- Guided onboarding, interest selection, suggested follows, and profile checklist.
- PWA install prompt, push notifications, offline drafts, and share target.
- Keyboard shortcuts and role-aware command palette ✅. Add saved searches,
  content filters, additional shortcut discovery, and accessibility preferences.
- Creator analytics, post insights, scheduled content calendar, and export tools.
- API keys/OAuth only after scopes, consent, quotas, revocation, audit, and public
  developer documentation are complete.
- Optional federation/import/export exploration after privacy and moderation
  requirements are defined.

## Definition of done for every feature

- Threat model and privacy impact reviewed.
- Authorization, validation, rate limits, abuse cases, and audit events covered.
- Unit/integration/browser tests pass; accessibility and responsive states tested.
- Loading, empty, error, offline, and retry behavior designed.
- Metrics, logs, alert implications, migration, rollback, and documentation exist.
- No unaccepted dependency or secret-scanning finding; release is reproducible.

## Suggested execution order

`P0 containment → source/build recovery → session/auth/upload security → design
system and responsive shell → core social features → public rendering/SEO →
messaging/notifications → trust & safety → growth features`

This order can run some design exploration in parallel, but production feature
rollout remains gated by the P0 exit criteria in the security audit.
