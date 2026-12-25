# Ordo Site — Build Notes

## Status

**Phase 1 (coding) — complete.** All logic is implemented. No placeholder functions, no TODOs in code.
**Phase 2 (Firebase + deployment config) — pending your setup.** See handoff section below.

---

## What is fully implemented

### Worker (`worker.mjs`)
Every route is live:
- `GET /api/config` — returns Turnstile site key
- `POST /api/leads` — validates, Turnstile-verifies, rate-limits, writes to Website Firestore `leads/`
- `POST /api/events` — rate-limited event recording (`visit`, `unlock`, `cta_click`) in `events/`
- `GET/POST /admin/sign-in` — 6-digit PIN auth against Website Firebase Auth, sets HttpOnly session cookie
- `GET /admin` — Overview: visits, unique sessions, CTA unlocks/clicks, leads, conversion rate, date filter
- `GET /admin/leads` — searchable/filterable leads table
- `GET/POST /admin/leads/:id` — lead detail, status workflow (new→contacted→qualified→approved→rejected→provisioned), notes
- `GET /admin/customers` — provisioning table + new customer form
- `POST /admin/provision` — creates ERP Auth account + business + owner member atomically, idempotent retry with 2-min lease
- `GET /admin/audit` — immutable audit log
- `GET/POST /admin/pin` — PIN change with current PIN verification
- `POST /admin/logout` — clears session cookie
- `GET /docs/:slug` — 9 documentation articles with real steps derived from actual app
- `GET /terms`, `GET /policy` — served from static assets
- Security headers on every response (CSP, X-Frame-Options, Referrer-Policy, X-Content-Type-Options)
- Origin enforcement, same-origin check on mutations, `noindex` on all admin pages

### Firebase layer (`firebase.mjs`)
- `serviceToken()` — RS256 JWT minting via WebCrypto, exchanges for Google OAuth2 access token
- `websiteStore()` — Firestore REST client for the Website project: create, get, list (paginated), patch (optimistic concurrency), updateLead (batch commit with audit write)
- `adminAuth()` — Identity Toolkit REST wrapper (signInWithPassword, lookup, update)
- `verifyAdmin()` — decodes JWT claims, validates aud/iss/sub/exp, then live-verifies via accounts:lookup
- `changeAdminPin()` — sign in with current PIN, verify identity, update password
- `provisionCustomer()` — cross-project: deterministic UID, email uniqueness check, Auth account creation, Firestore batch write (business + member), idempotent on retry
- Full emulator support (loopback-only, demo project enforcement)

### Frontend (`public/site.js`)
- Session UUID in sessionStorage, fires `visit` event on load
- Paper-throw interaction: pointer drag, arc animation, bin drop detection, keyboard fallback, `prefers-reduced-motion` support
- CTA unlock + `unlock` event, `cta_click` event tracking
- Turnstile widget render from `/api/config`
- Lead form: UUID deduplication, JSON POST to `/api/leads`, pending/success/error states, button disabled during request

### Articles (`articles.mjs`)
All 9 articles with real steps derived from actual app UI:
- `sales`, `inventory`, `low-stock`, `approvals`, `mobile` — with genuine screenshots
- `customers`, `quotes`, `finances`, `manufacturing` — with screenshots captured from running demo app (marked pending until advanced-mode demo data is confirmed)

### Dev tooling
- `scripts/dev.mjs` — Node.js dev server wrapping the Worker, two emulator pairs (Website + ERP), serves static assets with extension fallback
- `scripts/seed-admin.mjs` — seeds Website Auth emulator admin account
- `scripts/smoke.mjs` — full end-to-end test: auth, PIN change, lead flow, ERP provisioning, retry, unauthorized access
- `firebase.json` — Website emulators (Auth 9199, Firestore 18180)
- `firebase-erp-test.json` — isolated ERP emulator for smoke tests (Auth 9299, Firestore 18280)
- `firebase-erp-test.rules` — all-deny rules for the test ERP emulator

---

## Phase 2 handoff — what you need to provide

After you set up the two Firebase projects and the Cloudflare account, send me these values and I'll wire up the final config:

### Website Firebase project (new project you create)
```
WEBSITE_FIREBASE_PROJECT_ID=      # e.g. ordo-site-prod
WEBSITE_FIREBASE_API_KEY=         # Web API key from Project Settings
WEBSITE_FIREBASE_SERVICE_ACCOUNT= # Full service account JSON (keep secret)
ADMIN_EMAIL=                      # Email of the admin Firebase Auth account
ADMIN_UID=                        # UID of that account
```

### ERP Firebase project (your existing production ERP)
```
ERP_FIREBASE_PROJECT_ID=          # Your existing ERP project ID
ERP_FIREBASE_API_KEY=             # ERP project Web API key
ERP_FIREBASE_SERVICE_ACCOUNT=     # Service account JSON with Firestore write + Auth admin (keep secret)
```

### Cloudflare
```
account_id=                       # Your Cloudflare account ID (goes in wrangler.jsonc)
SITE_ORIGIN=                      # Full origin, e.g. https://ordo.example.com
TURNSTILE_SITE_KEY=               # From Cloudflare Turnstile dashboard
TURNSTILE_SECRET=                 # From Cloudflare Turnstile dashboard (keep secret)
```

### Cloudflare secrets (set via dashboard, never in git)
All `*_SERVICE_ACCOUNT` values and `TURNSTILE_SECRET` must be set as **Worker secrets** in the Cloudflare dashboard (Settings → Variables → Add secret), not as plain vars.

---

## How to run locally (all 5 terminals)

```sh
# 1 — ERP emulators (main, for the web app)
npm run emulators

# 2 — Website emulators
npm run site:emulators

# 3 — Isolated ERP emulator (for smoke tests only)
npm run site:emulators-erp

# 4 — Seed the ERP and Website admin accounts
npm run seed
node apps/site/scripts/seed-admin.mjs

# 5 — Site dev server → http://127.0.0.1:8789
npm run site:dev

# Optional: run smoke tests after all 5 are up
npm run site:smoke
```

---

## Remaining blockers before public launch

| # | Item | Owner |
|---|------|-------|
| B1 | `salesman.png` — licensed stock photo | You (obtain commercial license) |
| B2 | Terms & Conditions text | Legal review |
| B3 | Company Policy / Privacy Policy text | Legal review |
| B4 | Website Firebase project created + service account | You → Phase 2 |
| B5 | ERP Firebase service account with provisioning scope | You → Phase 2 |
| B6 | Cloudflare account ID + `wrangler.jsonc` populated | You → Phase 2 |
| B7 | Turnstile widget registered | You → Phase 2 |
| B8 | Download binaries (`ORDO-Windows-0.2.1-x64-setup.exe`, `ORDO-Android-0.2.1.apk`) | You (build from desktop/android apps) |
| B9 | Advanced-mode demo screenshots (customers, quotes, finances, manufacturing) | Re-capture after enabling `advanced:true` on demo business |

---

## Firebase Firestore schema (Website project — phase 2 setup)

You'll need to create these collections in the Website Firebase project. No indexes needed beyond defaults.

### `leads/{uuid}`
```
name:      string   (max 120)
email:     string   (max 254, lowercase)
phone:     string   (max 40)
business:  string   (max 120)
message:   string   (max 1000, optional)
consent:   boolean  (always true)
status:    string   ("new"|"contacted"|"qualified"|"approved"|"rejected"|"provisioned")
notes:     string   (max 2000, admin-only)
createdAt: string   (ISO 8601)
updatedAt: string   (ISO 8601, set on status change)
erpUid:    string   (set after provisioning)
erpBusinessId: string (set after provisioning)
```

### `events/{uuid}`
```
name:      string   ("visit"|"unlock"|"cta_click")
session:   string   (UUID, one per browser tab)
createdAt: string   (ISO 8601)
```

### `operations/{uuid}`
```
name:       string  (owner name)
email:      string  (lowercase)
business:   string  (business display name)
businessId: string  (ERP business ID, [a-z0-9_-]{3,80})
storeName:  string  (store display name)
mode:       string  ("regular"|"advanced")
lead:       string  (lead UUID, may be empty)
state:      string  ("pending"|"running"|"succeeded"|"failed")
leaseUntil: string  (ISO 8601, set while running)
error:      string  (set on failure)
erpUid:     string  (set on success)
finishedAt: string  (ISO 8601, set on success or failure)
actor:      string  (admin UID who triggered it)
createdAt:  string  (ISO 8601)
```

### `audit/{uuid}`
```
actor:     string   (admin UID)
action:    string   ("lead.update"|"customer.provision")
target:    string   (lead or operation UUID)
result:    string   ("succeeded")
createdAt: string   (ISO 8601)
```

### Firestore security rules (Website project)
The Worker uses a service account that bypasses client rules entirely. Set these all-deny rules so no client can ever reach the Website database directly:

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```
(This is already in `firebase.rules` — just deploy it to the Website project.)

---

## Asset provenance

| Asset | Source | License |
|-------|--------|---------|
| `ordo-mark.png` | Original Ordo brand mark | Proprietary |
| Hardware PNGs (monitor, terminal, phone, etc.) | AI-generated hardware-only images | **Verify license before launch** |
| `register-native-checkout.png` | Genuine Ordo app capture, demo data | Proprietary |
| `register-checkout-1366.png` | Genuine Ordo app capture, demo data | Proprietary |
| `owner-home-390.png` | Genuine Ordo app capture, demo data | Proprietary |
| `owner-count-390.png` | Genuine Ordo app capture, demo data | Proprietary |
| `owner-approval-390.png` | Genuine Ordo app capture, demo data | Proprietary |
| `owner-customers-390.png` | Captured from running demo app | Proprietary |
| `owner-quotes-390.png` | Captured from running demo app | Proprietary |
| `owner-finances-390.png` | Captured from running demo app | Proprietary |
| `owner-manufacturing-390.png` | Captured from running demo app | Proprietary |
| `salesman.png` | **MISSING** — licensed stock photo required | Requires commercial license |

