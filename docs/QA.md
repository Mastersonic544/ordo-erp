# ORDO QA

## Shared web, Windows and Android register

- The hosted owner session survived a reload. In simple mode the Customers and Quotes tabs stayed hidden, and History remained available. At 390 × 844 the owner navigation stayed against the viewport bottom while History scrolled.
- Android uses the hosted checkout, with a native camera bridge and Android print and PDF dialogs. Windows uses the same hosted Firebase project. Receipt auto-print is a per-device, per-account setting.
- The hosted fixtures include nine synthetic customer scenarios and twelve quotes across three stores. Worker customer creation and financial actions are governed by Firebase rules and owner-assigned tasks.
- Background alerts are opt-in on native Android or a compatible installed web app. The cloud jobs report key stock and access events with generic lock-screen notifications. No physical receipt printer was connected for a paper-output check.

## Business branding, customer deposits and devis

- In the local in-app browser, enabled Advanced mode, created a customer with a phone number, saved a zero-deposit quote, and downloaded its PDF. The same customer appeared in checkout search. A TND 12.000 sale recorded TND 5.000 paid and TND 7.000 due. The receipt and Central Store customer dashboard showed the same outstanding balance.
- Uploaded a logo and selected 58 mm paper in the local demo. The receipt displayed the logo, business name and balance and used the narrow-layout setting. The original demo branding and settings were restored after the check. Physical 58 mm and 80 mm output remains untested because the Windows host only has virtual printers.
- Ten Firestore test groups passed, including duplicate customer names, owner-only private profile and supplier data, four-line deposits, zero deposits, exact balance collection and quote creation without changing stock. TypeScript, web, Rust and Android build checks passed.

## Item entry and TVA

- In the local web demo, added an item without a merchant-entered SKU, verified the required TND purchase price, set 19% TVA on the item, and finalized checkout. The receipt showed 12.000 TND TTC, 10.084 TND HT and 1.916 TND TVA. The owner sales accounting page showed the same recorded tax and counted historic lines with no rate separately.
- Nine Firestore emulator test groups passed, including a forged receipt amount rejection, a custom rate, historical rate preservation, private purchase prices and cashier isolation. Three TVA calculation tests passed. TypeScript, web, Windows release and Android debug builds passed. No physical Android device was attached.

## BI dashboard, unit costs and language

- Checked live owner dashboard totals in the Codex browser at desktop and phone widths. The hourly chart showed 24 hours without horizontal overflow. The December monthly view showed 31 days, and a previously selected day restored its hourly view. Verified the French switch and the unit-cost field in the stock form.
- Seeded the local Atlas demo with 120 sample products, three reporting stores, 467 sample receipts and 441 payments across seven business dates. Existing records were preserved.
- Firestore checks cover private cost reads, immutable historical cost references, forgery rejection, and cashier permission boundaries. Gross profit uses recorded item costs and indicates receipts with missing costs.


## Cart item picker and stock actions

- In the Codex in-app browser, signed in as the owner and verified catalog search by multiple words, add to cart, increase, typed quantity, decrease, remove, and out-of-stock availability. Verified the item edit, stock adjustment and archive controls on the stock details screen. The browser check left no cart item or stock change.
- The local Firestore emulator now listens on port 18080 because another app was using port 8080. The last available saved demo snapshot was restored. For a physical phone the existing app port 8080 is forwarded to laptop port 18080.
 
## Owner overview and Android notifications

- The owner starts on Overview. Store creation is available on the Stores page. The web and Windows release builds and Android debug build completed. The preview served the updated web build, and the Windows installer replaced the installed register.
- On the Android emulator, owner sign-in showed the notification permission prompt. After accepting it, the test stock notification appeared in the Android notification list. Forcing the scheduled job also posted the previous-day summary from Firebase. Delivery at the actual scheduled hour remains unverified.
- The Android build targets a morning delivery around 8:00 in the business time zone, subject to Android scheduling and a live connection to the laptop's Firebase emulators. The physical phone was absent from ADB during this update.
 
## Sales, stock, and stores update

- TypeScript and the production PWA build passed. The background preview serves the built page, manifest, and service worker on port 4173.
- Six Firestore test groups passed on isolated emulator ports. Coverage includes owner-only store and product writes, cashier stock and receipt isolation, four-line checkout, retry and concurrency, code-free payments, audited threshold changes, and owner checkout at a different store.
- The Android debug build passed with the native Stores screen and loopback routing for physical devices through ADB reverse.
- IAB attachment timed out. Responsive rendering, the system print dialog, and delivery of native stock notifications require UI or device verification. The local Firebase emulator setup provides stock notifications while the owner client is connected.

## Previous verification snapshot

The verification environment uses `demo-ordo` with deterministic accounts in two businesses and cashiers assigned to registers 01 and 02.

| Acceptance | Evidence |
| --- | --- |
| A01, A04 | Firestore Rules tests deny cross-tenant access, membership escalation, foreign receipts, immutable record mutations and a tampered checkout batch. |
| A02, A03, A05 | Rules tests verify cash ledger totals, idempotent sale IDs, atomic rollback, two-register stock concurrency and a single low-stock crossing. Edge UI test records an unpaid sale and observes sale and low-stock events in the owner inbox. |
| A06–A08 | Rules tests verify denial, expiry, wrong code, wrong actor, wrong receipt, self-approval denial, concurrent use and replay rejection. The browser UI test denies one request and approves its successor. The cashier records the full payment. |
| A09 | Rust tests reopen SQLite and recover a pending checkout while isolating unrelated accounts and tenants. The real Tauri/WebView2 runtime was restarted with a basket, signed back in, recovered the draft, finalized it and displayed the resulting stock movement. PWA offline shell verified under a disabled network. |
| A10 | Rules/client test rejects a stale count after a competing sale and records a fresh adjustment. The Edge owner UI posts a reviewed count. |
| A11 | Chromium-family browser captures at 360, 390 and 430 CSS pixels and register captures at 1024, 1366 and 1920 CSS pixels. Android screenshots, physical devices and camera capture remain to be verified. |
| A12 | Rules test revokes membership and denies a new write. The clients scope auth sessions and mounted listeners by signed-in account, and the Rust test verifies draft isolation. A full cross-device token revocation exercise was outside this emulator run. |
| A13 | Foreground only. Owner inbox screens describe updates while ORDO is open. |
| A14 | TypeScript type check, both frontend builds and the built PWA service worker check passed. Native Windows development executable passed WebView2 sign-in, persistence and checkout. The 3.10 MiB x64 NSIS debug installer installed to a temporary target and its uninstaller completed successfully. |
| A15 | Emulator-only. A single-SKU unpaid checkout applies two documents; cash applies three. Client transactions read the prior receipt, product and stock on a first attempt. A correction applies two documents after the proposal and owner decision/grant. Initial owner listeners returned ten catalog/stock docs and the two workspace documents on the fresh seed before sales. Rules-dependent lookups, retries, empty queries and listeners affect billable reads at scale. Billing-equivalent profiling remains open. |

## Commands and measurements

- `npm test` invokes the Firebase CLI test runner. The passing run also used the services already running on local ports with `FIRESTORE_EMULATOR_HOST=127.0.0.1` and `node --test firebase/rules.test.mjs`. All five grouped tests passed.
- `npx tsc`, `npm run build:web` and `npm run build:register` passed. The measured PWA bundle was 255.97 kB gzip JavaScript and 1.81 kB gzip CSS including Firebase. Vite emitted its warning for the minified JavaScript chunk.
- `node scripts/ui-check.mjs` drove separate browser contexts for owner and cashier. Two Chromium runs measured 1.27 and 1.77 seconds from checkout click to the owner’s visible low-stock event on this host. `node scripts/pwa-check.mjs` verified install metadata, service worker control, and reload offline. `npm audit --omit=dev` reported zero runtime dependency advisories. Tooling dependencies still report moderate advisories as of this run.
- `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml` runs the Rust persistence test. `cargo build --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --features tauri/custom-protocol` and `node scripts/native-check.mjs` exercised the built local Windows app.
- [Screenshot evidence](screenshots/) includes the register, sign-in, owner home, inbox, stock, count and approval details. Captures exclude approval codes.

## Android validation

Gradle 9.3.1 and Android SDK 37 passed `:app:assembleDebug :app:assembleRelease :app:bundleRelease` with one Gradle worker and a 2 GiB heap. Release lint also passed. Measured local package sizes:

| Package | Bytes |
| --- | ---: |
| Debug APK | 19,515,141 |
| Unsigned release APK | 4,177,829 |
| Release AAB | 7,609,102 |

These are artifact sizes. Device download size remains unmeasured. The original Pixel 7a AVD stalled at system user boot and adb package installation returned “device is still booting.” A cold restart and a fresh QA AVD were also attempted. The fresh AVD remained offline to adb. End-to-end Android sign-in, stock/count, camera and approval behavior need a working emulator or a configured test device. The smoke check is `python scripts/android-check.py`.

## Open acceptance items

The limit is one SKU per sale. Secure onboarding, invitations, product and threshold editing, persistent owner inbox preferences, owner grant revocation, audit filters/export and broader inventory operations need further implementation. History and activity are bounded views. Offline finalization and OS background push remain disabled. Real device testing, Windows and Android performance benchmarks, Firebase quota profiling and production security review remain open. See [architecture decisions](DECISIONS.md).

# Advanced operations local preview

- The loopback demo has Advanced mode and Manufacturing enabled. Synthetic fixtures include raw sugar and printed paper, a customer with an MF, an overdue sale, and one supplier bill.
- Verified in Codex on desktop and at 390 px that Stock exposes the Inventory and Manufacturing tabs. Posted a batch against an existing item, then created a new finished item in a two-material batch. Checked that 1.250 kg of sugar and one unit of paper were deducted, 0.100 kg of scrap was recorded, and 230 packets appeared under Stock → Inventory.
- Issued a synthetic November invoice and triggered the PDF download. December remains available for the user to preview and issue. FODEC and stamp duty require explicit amounts. The PDF mirrors the requested field layout using demo issuer and client records.
- TypeScript and the web build passed. All 10 isolated Firestore tests passed, including repeat deposits, receipt version sequencing, cash change and closure. The Rust test and Android Kotlin compile passed.
- Local review limits include three raw materials per production run and 120 source sales per issued invoice. Payment instruments are recorded when the operator enters them. A separate pending-clearance ledger and live scheduled push delivery were not verified. Cloudflare, the installed Windows register and the phone were not updated.

