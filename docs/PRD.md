# ORDO
## Product requirements document · v0.1 · 5 December 2026

**Product:** modular business management, point of sale and remote owner control  
**Positioning:** Everything in order.  
**Status:** kickoff specification; implementation and security validation pending.  
**Approved visual asset:** `assets/ordo-mark.png` (original transparent 604 × 604 PNG; black #000000, teal #13B690).

## 1. Vision and scope
ORDO gives a small business a fast register for everyday work and a compact management app for the owner. The owner can see sales and inventory changes from anywhere and approve exceptional transactions without visiting the register. The desktop is a modular operational shell, not a full administrative clone of the phone. Android is native; the mobile web app is the equivalent for iPhone. The same account and tenant data follow the user across all three.

User-confirmed requirements: Rust desktop, Kotlin Android, same-layout web alternative for iPhone, phone-first inventory tools and more admin capabilities on mobile, sale/low-stock alerts, cashier request-code workflow, owner accept/deny, code share through external messaging or cross-app requests, Firebase free NoSQL and Auth, no stored pictures. Other choices below are proposed MVP defaults and should be documented if changed.

### Targets
- Cashier can complete an ordinary sale without owner intervention or leaving the register.
- Owner can inspect a sale and approve/deny a correction from mobile; no silent mutation of finalized orders.
- Stock is traceable to movements rather than arbitrary quantity edits.
- One coherent product across three clients, easy to extend with new modules.
- No mandatory recurring infrastructure bill during development; minimize Firestore reads/writes.

### Initial customer and boundaries
Start with a single-location general retail shop; support multiple tenants in the schema and roles from day one. One owner and multiple cashiers, one or more registers. TND and French/Arabic/English are sensible design targets, not confirmed market restrictions. Default development fixtures use TND and English; localize labels through resource files. Multiple branches, complex tax/fiscal certification, payroll, general ledger, manufacturing, purchasing automation, full customer credit management and e-commerce integrations are later modules. Do not present ORDO as certified accounting or tax software.

## 2. Product surfaces
| Surface | Main user | MVP responsibilities |
|---|---|---|
| ORDO Desktop | Cashier / authorized worker | Sign-in, register, catalog, basket, checkout, receipts, sales history, inventory viewing, requests and code entry |
| ORDO Android | Owner / authorized inventory worker | Dashboard, notifications, approvals, stock counts, barcode scanning, product and threshold management, business settings |
| ORDO Web | Owner / authorized inventory worker | Same owner screens, routes, hierarchy and functionality as Android where browser capabilities permit; installable mobile-first PWA |
| Firebase | All clients | Auth, Firestore, rules, indexes, sync, event inbox; optional trusted sender for actual background push |

### Roles and permission matrix
| Action | Owner | Cashier | Stock worker (optional role) |
|---|---|---|---|
| View own store catalog and stock availability | Yes | Yes | Yes |
| Create and finalize ordinary sale | Yes | Yes | No by default |
| Read sales history | All store | Authorized register/own sales by default | No |
| Request correction | Yes | Yes, authorized order | No |
| Approve/deny and issue code | Yes | No | No |
| Apply correction | Authorized exact grant; owner direct path also audited | Exact approved grant only | No |
| Manage catalog / thresholds | Yes | No | Read only by default |
| Submit stock count | Yes | No by default | Yes |
| Post count adjustment | Yes | No | Request only |
| Invite/revoke roles and devices | Yes | No | No |
| View revenue, audit, alerts | Yes | Limited own activity | Relevant inventory events only |

Roles are per business, not self-selected or inferred from client UI. Membership creation must prevent self-escalation; protect last owner from accidental removal. No access to other businesses even if IDs are known. Device IDs are useful audit context but not cryptographic device identity by themselves.

## 3. Functional requirements

### FR-01 — Onboarding and access (P0)
Firebase email/password authentication; reset password; sign out; role-based routing. Owner creates a business and first location via a narrowly scoped bootstrap flow. Invite a worker by an owner-controlled, expiring invitation; bind invitation to verified email/UID and consume once. For today's emulator demo, seed memberships if secure invitation implementation is not ready; never enable open membership writes. Show authenticated store, user, role and sync state. Logout clears sensitive local data or securely isolates it by account/tenant. Revoked members cannot make new cloud writes. Sensitive owner actions require recent authentication where feasible, and owner re-auth is a separate UX from cashier authorization codes.

### FR-02 — Desktop shell (P0)
A fixed compact navigation rail/sidebar for enabled modules, top bar with store/register, connectivity and account, main workspace. Initial modules: Sales, Inventory, History, Requests. Settings/sign-out in bottom area. Each module defines ID, label, icon, route, capabilities and permissions; compile-time module registration initially, no untrusted dynamic plugin loading. Disabled modules are absent rather than decorative dead links. Use native window controls where practical. Support 1366×768 and resize to 1024×600 without losing checkout controls. Prefer Windows first, portable Rust core. Keyboard shortcuts with visible labels: F2 product search, F4 checkout, Esc back/cancel, Enter context-specific confirmation; do not override system/browser accessibility shortcuts. Barcode scanner keyboard-wedge input should work without special hardware integration.

### FR-03 — Catalog (P0)
Text only: name, SKU, optional barcode, category, unit, current selling price, optional cost (owner-only read), threshold, active status, tax configuration later. Search by name/SKU/barcode, filter category, archive rather than hard-delete referenced products. Duplicate SKU/barcode prevention within business via transactional reservation documents or a verified trusted path; do not promise uniqueness from UI queries. Historical sales retain name, quantity, price and currency snapshots so catalog edits cannot rewrite history. Separate confidential fields into owner-only docs; Firestore rules cannot hide selected fields of a readable doc.

### FR-04 — Sales and checkout (P0)
Search/scanner adds a product; quantity editable before finalization. Cart table: item, quantity, unit price, line total and remove. A fixed checkout summary shows subtotal, discount (owner permission; defer if rules not ready), total, method, amount received and change. MVP methods: cash and unpaid/on-account; add card as a recorded method only, not payment processing, if required. Finalize with stable client-generated idempotency key, atomic sale and stock movement(s), payment ledger entry where applicable, and owner event (or deterministic event derived from committed sale). Check product active/price/version, nonnegative stock, positive quantities, exact totals. Do not mark sale complete until authoritative commit confirms. Use server time for committed records. Printable text receipt with business, register, order reference, timestamp, items, total and payment status; browser/system print adapter acceptable for MVP, receipt printers later. Never claim fiscal receipt compliance.

### FR-05 — Inventory (P0)
Stock by business/location/product. Desktop: read stock, filter low/out, view movement history. Mobile/PWA: search/scan item, enter physical count, review discrepancy, submit count, owner confirms adjustment with reason. Receiving stock, damage/loss and manual corrections use explicit movement records with signed quantity deltas, actor, reason, reference, timestamp. Stock worker proposes; owner posts. No direct arbitrary overwrite. Use versioning to detect a count made against stale stock; prompt recount/review rather than overwrite concurrent sales. Low stock when quantity <= configured threshold; out when <=0. Alert on crossing threshold, suppress duplicates until recovered, keep dashboard status current. Camera barcode scanning only on device, no upload or persistence of frames; PWA scanner supported where available with manual barcode entry fallback.

### FR-06 — Sales history and payment correction (P0)
Finalized sales and original payment/movement events are immutable; later events append. UI shows effective current state and chronological history. A cashier selects an order and requests exact operation, such as recording an unpaid sale as paid. Show before/after, amount, reason and expected order version. P0 correction: unpaid → paid, one full outstanding payment recorded with method and reason; other changes (void/refund, quantity, discount, paid → unpaid, partial payment) require their own validated operations and corresponding compensating ledger movements; defer if not implemented. A paid status must correspond to actual payment record, not an editable Boolean. No deletion of orders. Owner direct correction follows an equivalent audited policy.

### FR-07 — Remote approvals and codes (P0)
1. Cashier opens a finalized order, chooses correction, enters reason, hits Request code. Request has immutable tenant/store/order/actor, before/after payload, expected version, expiry and unique ID. Limit open requests per operation/order; expose pending status and cancellation. Never reserve stock or alter payment at request time.
2. Owner receives an inbox event (background push only when trusted sender configured). Detail shows requester, register, order, amount, existing and requested state, reason, and request age. Approve or deny, no accidental swipe approval. Owner may choose to create a scoped grant directly for an exact existing order/operation if supported; same validation and audit apply, not a universal code.
3. On approval generate a cryptographically secure single-use code; suggested MVP format 12–16 random unambiguous Base32 characters grouped for readability (>=60 bits), not a guessable six-digit code when no trusted rate limiter exists. Expiry default five minutes, configurable within policy; request expiry suggested 15 minutes. Rules validate server request time and scope. Owner can copy/share code via OS share sheet to WhatsApp or other messaging apps, or use the in-app delivery option to the specifically requesting cashier. No WhatsApp integration/API or sending on behalf of owner required. Never send a code in a lock-screen push. If in-app delivery enabled, use a separate recipient-scoped doc; don't expose owner-only grants, unrelated requests or reusable credentials. Cashier pastes/enters code, sees requested action again, and confirms.
4. Authoritative transaction/batch checks active membership, request state, exact operation, order version, expiry, code proof and unconsumed grant; simultaneously consumes grant, appends immutable correction/payment and audit, advances effective order version, and records status. The grant cannot be replayed, transferred, extended or used for a different order or action. If order changes in the interim, reject and request a new approval. Denial/expiry/revocation fail closed.
5. No plaintext secrets in application logs, public collections, analytics, push payload or audit. In strict Spark mode, a rules-only proof may require a tightly access-restricted Firestore grant/redemption record containing the code; document this residual exposure, restrict all reads/listing, and do not claim hashed verification or server rate limiting. Prefer trusted backend hashing and attempt limiting when authorized. If rules cannot prove a secure atomic redemption path, disable production redemption instead of substituting UI security.

Request states: pending → approved / denied / cancelled / expired; approved → consumed / revoked / expired. Expiry may be derived from server time; no scheduled cleanup needed for MVP. Audit all actual transitions. Owner and cashier see status updates while connected. On connection failure, show pending/failed and allow safe retry with same IDs; no local bypass. Use a distinct short nonsecret request reference in UI and messages.

### FR-08 — Owner dashboard & notification inbox (P0)
Default mobile home: today's sales amount/count (separate collected vs unpaid), actionable approvals, low stock, recent activity. Show as-of time and offline indicator. No fictitious trends. Inbox tabs All / Approvals / Stock / Sales, unread state, time, deep-link to detail; per-user preference for sale notifications (all vs muted), critical requests always visible. Firestore event docs are the durable source; in-app foreground listeners deliver updates. Actual OS background notifications require trusted server sending via FCM or Web Push; see architecture constraints. Do not market listeners as background notifications. Push payload should be minimal (event ID and neutral label), open detail after auth. Register tokens per user/device, revoke on logout, handle expired tokens and denied permissions. iPhone PWA install/permission/support detection, in-app fallback when unsupported. No guarantee of instant delivery.

### FR-09 — Mobile/PWA layout parity (P0)
Bottom navigation: Home, Stock, Approvals, More. Inbox accessible from top bar with unread count. Stock list and detail, count flow, approval detail, sales/event detail, settings. Same route names, order, fields, icons, colors, density and status semantics on both. Native conventions where beneficial (Android back, iOS safe areas and system share). Mobile screens first; web gracefully expands at tablet width with a centered content region, no desktop admin redesign. Deep links and refresh preserve route. Offline read/cache labeled; privileged modifications require online commit. No feature masquerades as available when browser lacks capability.

### FR-10 — Settings and audit (P0/P1)
Business name, currency, store/register names, timezone, member roles (secure invitation P1 if blocked), notification preferences, language, sign out. Owner sees audit feed filtered by actor/order/action/date. Audit records immutable via client rules, include before/after or event references, no secrets. Export CSV of sales and movements (P1), locale-independent raw values and spreadsheet formula-injection protection. No claim of tamper-proof logs against Firebase project administrators; client-level immutability and restricted cloud access only.

## 4. Visual system — no slop
Use the approved mark unchanged: exactly four separated corner modules, teal bottom-right. No recoloring, rotation, rounding, redrawing or changing geometry. The original is a PNG, not vector source. Use packaged logo assets only; don't upload them to Firestore/Storage. For the wordmark, approximate the earlier bold geometric uppercase ORDO typography with a properly licensed, locally bundled font (e.g. a geometric sans); tune kerning, don't distort type or substitute a new logo mark. Final wordmark font/lockup requires founder approval. Keep original asset untouched; derivatives for app icons may add safe-area padding without modifying shape. On dark surfaces put mark on a light tile to preserve black portions; monochrome/inverted mark requires separate approval.

### Tokens
| Token | Light default | Use |
|---|---|---|
| brand | #13B690 | Mark, accent, selection highlights |
| action | #087A64 | Primary button with white text; validate contrast |
| ink | #111715 | Primary text |
| muted | #58645F | Secondary text |
| canvas | #F6F8F7 | App background |
| surface | #FFFFFF | Panels |
| border | #DCE3E0 | Dividers |
| danger | #B42318 | Denied/error/destructive |
| warning | #875400 | Low stock / caution |

Black logo + teal are fixed from supplied asset; other colors are proposed. Use 4/8px spacing grid, 6–10px control radii (not every element rounded), restrained elevation only for dialogs, thin separators, no gradients. System UI font or Inter-like properly licensed font; tabular numerals for money; 13–14px dense desktop body, 14–16sp mobile body, 20–24px section titles, no huge decorative headings. Desktop 32–40px compact controls where appropriate; mobile touch targets >=48dp (web >=44 CSS px), focus rings, WCAG AA contrast, readable state labels not color alone. Use one line-icon family and consistent stroke. Respect reduced motion, 100–180ms simple transitions, no unnecessary animations. Light theme first, optional dark mode after design parity.

### Screen composition
**Register desktop:** ~200px module sidebar, central catalog/search and cart workspace, right checkout pane (~320–380px) with persistent total/action. At narrow widths use a structured split or drawer; don't hide total. Dense rows with aligned quantities/currency, minimal panels, no huge welcome heading. Empty cart gives one instruction and focus to search. Errors inline, destructive changes confirmed.

**Mobile home:** compact header with business, inbox and status; single summary for collected/unpaid, approval queue as prioritized list, low-stock preview, recent sales. Do not scatter every metric in cards. **Stock:** search/scanner on top, list rows with quantity and threshold; bottom action for count. **Approval:** explicit before/after, reason, amount, requester, expiry, approve/deny buttons; code screen with copy/share, countdown and status. **PWA:** visually match all these screens at 360–430px widths, account for safe areas and keyboard. Test desktop, Android and mobile web with realistic long names, Arabic RTL readiness, empty/error/loading/offline and dense stock lists.

## 5. Technical architecture
- Monorepo, Windows-first desktop Tauri 2/Rust with React/TypeScript/Vite as proposed thin UI. Native Rust domain layer owns cart invariants, secure local storage/outbox and OS adapters; use typed IPC, minimal allowlisted capabilities, CSP, no untrusted remote navigation. Firebase JS SDK in webview for Auth/Firestore is a practical initial approach; verify target webview compatibility. No assumption of official native Rust Firebase SDK. Use separate adapter interfaces and test contracts rather than replicate security in client code. Alternative Rust REST adapter only if justified and uses end-user ID token, never Admin credentials.
- Android Kotlin + Jetpack Compose, Firebase Android SDK, coroutines/Flow, small dependency footprint; Room only if additional local persistence is needed. Web React/TypeScript/Vite, Firebase JS SDK, PWA manifest + service worker, static Firebase Hosting within quota (or existing approved hosting). Cache app shell/static assets, not privileged data across sessions. Use CSS tokens equivalent to Compose Material theme, not forced pixel identity across platforms.
- Firebase Authentication email/password, Cloud Firestore Standard edition, Security Rules, composite indexes, Emulator Suite. No Cloud Storage, media bucket, image upload, SQL cloud database or mandatory paid service. Firebase config identifiers are not authorization; keep rules secure. Separate development and production projects and env templates. All money integer minor units (e.g. TND millimes, not floating point); currency and exponent per business; safe integer range enforced in every client; quantities integer in MVP (fractional units later with fixed scale).
- SQLite locally on desktop is permitted only as a cache/draft/outbox, not a replacement cloud DB. Persist drafts across app restarts, identify by tenant/user/register, clear or isolate at logout. Online checkout commits atomically. Offline draft creation is P0; offline finalization is P1 only after conflict strategy, authority and overselling policy tested. Do not queue sensitive approvals for offline application. When offline, label cached stock stale and avoid pretending a finalized sale exists. Firestore transactions fail offline; do not silently turn an online transaction into unvalidated writes.

### Spark-first, security-first decision
Firestore's published Standard free quota includes 50k reads/day, 20k writes/day, 20k deletes/day and 1 GiB stored data (subject to current terms); it is not unlimited. Listeners, rules lookups, retries and indexes affect cost. Cloud Functions deployment needs Blaze (billing linked). FCM can deliver messages at no cost, but automatic sends need a trusted environment. Strict Spark mode: use Firestore events/listeners for foreground inbox; develop optional sender in emulator, disabled in production. If true background alerts are required on day one, explicitly choose an approved trusted external server with protected credentials or authorize Blaze; don't enable either unilaterally. Web Push on iPhone needs supported Home Screen web app, permission, service worker and device verification. No fake push.

Rules-only P0 is acceptable only for proven operations. Use transactions/batches, deterministic IDs, `getAfter()`, exact field/type/range validations, membership reads and invariants for both sides of relationships. Firestore rules have limited document access calls and no general-purpose loops; do not assume arbitrarily large baskets or complex totals can be validated. Establish a bounded basket shape/maximum distinct SKUs via emulator tests and enforce the same limit in UI and rules, or use an explicitly authorized trusted transaction processor. Verify each line against its corresponding stock/movement and payment totals; prohibit orphan movements, orphan sales, duplicate references and extra changes. If a robust multi-line implementation cannot fit within rule limits, ship only the securely verified bounded path in the demo and mark broader retail checkout blocked for production. Never weaken rules or claim a production-ready ERP based on emulator demo alone.

### Firestore proposed model (tenant-scoped)
```
users/{uid}                                  # own profile; no authoritative global role
businesses/{bid}                              # metadata, currency, timezone
  members/{uid}                               # role, active, permissions
  invites/{inviteId}                          # owner-controlled, expiry, recipient
  stores/{sid}                                # location metadata
  registers/{rid}                             # store, label, active
  products/{pid}                              # public-to-member catalog fields
  productPrivate/{pid}                        # confidential cost/supplier data
  skuKeys/{normalizedKey}                     # transactional uniqueness reservation
  stocks/{sid_pid}                            # quantity, threshold, version
  stockMovements/{movementId}                 # immutable delta, reason, reference
  stockCounts/{countId}                       # submitted count/version/status
  sales/{saleId}                              # original immutable receipt snapshot
  saleStates/{saleId}                         # effective state/version, verified transitions
  payments/{paymentId}                        # immutable payment/reversal record
  corrections/{correctionId}                  # immutable authorized event
  approvalRequests/{requestId}                # scoped proposal + state
  approvalGrants/{requestId}                  # private, expiry, scope, consumed status
  approvalDeliveries/{requestId}              # optional recipient-specific code channel
  redemptions/{grantId}                        # restricted proof + immutable reference
  events/{eventId}                            # durable deduplicated business events
  inboxState/{uid}/items/{eventId}              # user's read/mute state
  audit/{auditId}                             # immutable client audit
  devices/{deviceId}                          # owner/uid-scoped push registration
  dailySummaries/{sid_date}                    # optional verified projection, not source of truth
```
All docs use schemaVersion where appropriate, createdAt/updatedAt server times and actor UID when meaningful. Redundant business/store IDs must match path. Define explicit JSON schemas and fixtures; don't blindly implement all collections on day one. Original sale doc immutable; saleStates may change only in authorized atomic transition. Optional daily summary must be maintained with provable invariants or computed from bounded authoritative queries; never permit cashier arbitrary revenue increments. Pagination by time + stable ID, cursor not offsets, limited listener queries for active screens, release listeners when screen closes; avoid per-product read loops and unbounded history subscriptions. Indexes committed to source. Maintain request expiration based on server time, not client clock; manual archival/cleanup later under authorized process.

### Threat model and required tests
Assume a malicious authenticated cashier can modify client JS, call Firestore REST directly, guess IDs, tamper with clocks, replay requests and submit arbitrary batches. No trust in UI visibility, local DB or submitted role. Rules default deny; allow only explicit fields and operation-specific writes; owner role checks from protected membership. Server SDK bypasses rules so optional backend must repeat authorization, tenant isolation, validation and audit. Use owner-only read grants and minimize code persistence; backend version uses salted/HMAC-protected verifier as appropriate, secure RNG and throttling. Secrets via OS credential store / environment secrets where applicable; do not log ID tokens, codes or confidential fields. No sensitive data in lock screen notifications. Avoid plaintext local token files; rely on appropriate secure storage / SDK session mechanisms and document platform limitations. Real customer data only after permission and security review.

## 6. Performance and quality gates
These are targets, not measured claims. On representative 8 GB Windows laptop, desktop cold start <=2s target, input response p95 <=100ms on cached catalog, idle memory <=150MB target (measure webview inclusive), no UI blocking for network/print. Android release download <=15MB target, cold start <=2s, smooth list scrolling with 1,000 products; measure APK/AAB sizes separately. PWA initial compressed JS/CSS <=300KB aspirational excluding lazy Firebase/browser-specific chunks; report actual total and justify deviations. Cache catalog/index locally, debounce search, virtualize only large lists, load modules lazily, avoid unnecessary background work. Target sale owner foreground inbox within 2 seconds on healthy connection (measure, not SLA). Ensure keyboard-only full checkout, TalkBack/web accessibility, contrast and focus. Error states include retry without duplicate mutation; no destructive action hidden under ambiguous icon. Log structured diagnostics without secrets.

## 7. Acceptance tests and definition of done
| ID | Scenario | Pass condition |
|---|---|---|
| A01 | Cross-business read/write and role escalation | Denied by emulator rules, including direct SDK/REST-equivalent calls |
| A02 | Ordinary checkout | Sale, stock movement, payment and state consistent; failed atomic commit leaves no partial writes |
| A03 | Retry / simultaneous checkout | Same idempotency ID not duplicated; competing sale cannot drive stock negative |
| A04 | Alter price, total, quantity, stock, ledger or audit directly | Rejected; original sale remains unchanged |
| A05 | Sale/low-stock event | Owner inbox shows real event; crossing threshold deduplicated |
| A06 | Owner approves scoped correction | Authorized cashier applies exact operation once; payment and audit agree |
| A07 | Denied, expired, wrong code, wrong actor/order/tenant/version, replay | All fail without mutation; no cashier can self-approve |
| A08 | Concurrent code use | Exactly one commit; duplicate retry yields stable outcome |
| A09 | Offline/restart | Draft survives restart; stale stock marked; offline privileged operation blocked; sync failure explicit |
| A10 | Stock count against changed version | Conflict surfaced; no silent overwrite; adjustment produces movement |
| A11 | Android/PWA parity | Same fields/actions/routes at phone widths; share/camera fallback; no overflow; actual screenshots |
| A12 | Auth revoked/logout | New writes denied, prior tenant data not exposed to next account; tokens/inbox handled |
| A13 | Push | If trusted sender disabled, UI explicitly says foreground/inbox only; if enabled, device receipt tested and permission failure handled |
| A14 | Real build | Desktop build/install, Android debug/release as available, web build + manifest/service worker; record exact commands/outcomes |
| A15 | Budget | No paid deployment or storage; estimated reads/writes per sale and active user, measured on test workload |

Do not mark complete without working feature, automated core/rules tests, error states, real screenshot review, documentation and actual run evidence. Test both owner and cashier with separate accounts, two businesses and two concurrent registers. Document any untested physical Android/iPhone hardware. Test responsive widths 360, 390, 430 and desktop 1024/1366/1920; not all hardware availability is assumed.

## 8. Repository structure and deliverables
```
ordo/
  AGENTS.md
  README.md
  apps/desktop/              # Tauri + Rust + React
  apps/android/              # Kotlin + Compose + Gradle wrapper
  apps/web/                  # React PWA
  packages/contracts/        # JSON schemas, fixtures, shared TypeScript types
  packages/design-tokens/    # JSON + platform mappings
  firebase/                  # firestore.rules, indexes, emulator test suite
  assets/brand/ordo-mark.png # exact supplied file
  docs/PRD.md
  docs/DECISIONS.md
  docs/QA.md
  docs/screenshots/
  scripts/                   # setup, seed/reset, test commands
  firebase.json
  .env.example
```
Prefer existing repo conventions if already present; no destructive restructure. `README.md` includes prerequisites, emulator boot, seed accounts (development only), how to run each client, build commands, env config, platform limitations, data reset and optional deployment instructions. `AGENTS.md` captures non-negotiables. `QA.md` records tested commands, results, screenshots, security proof and blockers. `.gitignore` for secrets, signing files, local caches and build outputs. No fake commits or claims of deployment.

## 9. Implementation roadmap
**P0 today:** contracts + emulator/rules, login/seeded owner+cashier, desktop shell/catalog/cart/online checkout/history, mobile + web owner dashboard/inbox/stock/approval, scoped correction, screenshot QA and test evidence. Use one end-to-end vertical slice before polishing additional screens.
**P1:** robust onboarding/invites, fuller basket security path if restricted, background push trusted sender with authorization, stock receiving, exports, printer integrations, shift opening/closing, refunds/voids/partial payments with compensating records, offline-finalization conflict policy, improved accessibility and FR/AR translations.
**P2:** suppliers/purchases, customers/credit, multi-location transfers, advanced analytics, finance integration, configurable modules and business-specific workflows. Avoid feature creep until P0 security and reliability are proven.

## 10. Open decisions and risks
- Founder has not selected exact desktop UI framework, hosting, operating region, languages, shop segment, tax treatment, or wordmark font. PRD defaults above are proposals; no cloud deployment or fiscal claims implied.
- Spark-only vs actual background alerts: explicit decision required before live notification sender deployment. Security rules complexity can limit basket size and correction code verification; trusted transaction path may become necessary. No insecure shortcut is acceptable.
- Cashier code flow requires owner connectivity; owner can copy/share manually but redemption still requires online validation. A six-digit code is not a safe default without effective trusted rate limiting.
- Firestore does not offer guaranteed free unlimited operations or client-proof global uniqueness by query; verify usage and rules against realistic workflows. Billing budget alerts are not a hard cost cap if Blaze is ever selected.
- Logo PNG is supplied; vector/wordmark artwork and final icon exports remain future brand work. Preserve the original file.

## 11. Technical reference links (verified at kickoff)
- Firestore quotas: https://firebase.google.com/docs/firestore/quotas
- Standard edition operations: https://firebase.google.com/docs/firestore/standard-edition
- Rules conditions and getAfter: https://firebase.google.com/docs/firestore/security/rules-conditions
- Rule evaluation limits: https://firebase.google.com/docs/rules/rules-behavior
- Transactions: https://firebase.google.com/docs/firestore/manage-data/transactions
- Cloud Functions deployment: https://firebase.google.com/docs/functions/
- Trusted FCM sender: https://firebase.google.com/docs/cloud-messaging/server-environment
- Web messaging: https://firebase.google.com/docs/cloud-messaging/web/get-started
- Supported JS environments: https://firebase.google.com/docs/web/environments-js-sdk
- Pricing plans: https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
