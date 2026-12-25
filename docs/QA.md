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

# ORDO 0.2.0 release

- The mobile menu hotfix uses a separate drawer and backdrop so Android WebView can display and receive taps on the drawer. Verified on the physical phone that Stock, Devis, and Settings appeared, and that selecting Stock closed the drawer and opened the inventory page.

- The browser and Android use the new public Worker at `https://ordo.yassdh544.workers.dev/`. The Windows build uses the same Firebase Auth and hosted Firestore project, `ordo-workspace-demo`. The older Worker continues to provide the protected account and notification API.
- Hosted sign-in loaded existing demo data and denied a cross-business catalog read. Firestore rules support a separate membership document for each account in each business, including several owner-role admins.
- The four-line devis conversion passed the Firestore rules suite. Retrying created no extra sale, stock movement or payment. Verified the hosted conversion form starts the actual amount received at zero.
- Windows installer ran successfully and the installed Tauri executable reported 0.2.0. Android APK installed over ADB and package metadata reported 0.2.0. The mobile drawer was verified at phone width in the deployed browser. The APK uses the existing debug signing key for this test release.

## Discounts, Delivery, and CSV import

- The 14-test Firestore emulator suite passed. It covers discounts on a four-item devis conversion, discounted TVA and profit, a fully discounted checkout without a payment entry, restricted delivery reads and status moves, and access revocation.
- Stock and Manufacturing CSV tests cover exact headers, UTF-8 text, quoted cells, Excel semicolon separators and decimal commas, physical row numbers, missing fields, import permissions, and retrying a previously imported row.
- TypeScript, both Vite builds, the Rust test, and the Android debug APK build passed. Delivery browser and Android system alerts depend on permission and an active app connection. The native Android notification and file picker were compiled without a device interaction test.


## 2026-12-17 · Stock CSV and barcodes

- TypeScript and Vite web/register production builds passed. All 14 emulator tests passed. Isolated release rules also tested missing name/price, owner correction, duplicate barcode rejection, worker import denial and first barcode assignment.
- Generated Code 128, Code 39 and EAN-13 symbols decoded with ZXing. A CSV text expression round-tripped a 20-digit barcode including leading zeros. Excel itself, signed-in visual layout, real cameras and physical printing were not exercised.
- Verified the published Cloudflare HTML, CSS, service worker and JS assets byte-for-byte at ordo.yassdh544.workers.dev. Native installers were not released in this web update.

## 2026-12-17 · Register discount controls
- TypeScript passed. The rendered discount input preserved 12.5 when toggling amount to percent and back in jsdom. All 14 emulator tests passed, including combined item and basket discounts, tax, quote conversion and profit.
- Local checks only. Physical device layout and hosted checkout remain unverified.

## 2026-12-23 · Hotfix: manager stock edits and larger baskets

- Manager job accounts now enter the owner workspace with store-scoped stock access. They can add items, edit item names and barcodes, adjust stock and archive items. Barcode edits create the new barcode mapping and remove the old mapping in the same transaction; the web barcode field is editable once set.
- The basket limit is raised from 4 to 5 distinct lines across the web/desktop UI, Rust draft validation, quotes and Firestore rules. Firestore's 1,000-expression request ceiling prevents a larger rules-only basket without a trusted server-side transaction.
- Firestore emulator rules tests, TypeScript and the production web build are rerun for this hotfix.
- 15 Firestore emulator tests passed. TypeScript, the production web build and Rust draft tests passed. Firestore rules and the web assets were deployed to ordo-workspace-demo and ordo.yassdh544.workers.dev; live HTML, service worker and JS matched the build, and the account API route responded.
- Hosted large-basket checkout: the Worker `/api/checkout` endpoint validates the Firebase user/member/store, products, stock, discounts, TVA, customers and quotes, then commits the sale, stock updates, payment and alerts atomically using privileged Firestore REST access. Hosted web baskets allow up to 500 distinct lines; the local emulator remains on the rules-only five-line path. Do not commit direct client basket writes for more than five lines.
- Hosted production smoke test: created a temporary business with 50 products, completed a 50-line cash checkout through `/api/checkout` (sale total 50.000 TND, payment 50.000 TND, all 50 stocks decremented from 5 to 4), verified idempotent retry returned the same sale, then deleted the temporary business, products, stocks, sale, payment and auth account.

## 2026-12-23 ? Labels, item images, bill studio and sales layout

- Production deployment to `ordo.yassdh544.workers.dev` and Firestore rules `ordo-workspace-demo` completed. Live HTML/CSS/JS assets matched the build; sign-in screen loaded without console errors. Cloudinary Worker secrets were added and signed/unsigned upload credentials were exercised directly against Cloudinary; temporary test assets were deleted. No existing production business data was modified during verification.
- Item labels now include the barcode, item reference and price for creation and stock detail views. Web and Android scanners keep scanning continuously, ignore unrecognized labels and debounce repeated reads. The Edit item control has an animated dashed border.
- Added item image upload through the Cloudinary Worker route, placeholder fallback for legacy items, optional cash customer name, Small/Medium/Large print format selection, and a drag-and-drop bill creation studio with element CRUD and theme presets.
- Sales layout now gives items their own scrollable main column with Payment and Cart in a scrollable right column. Physical label printing, camera scanning and a signed-in live production checkout were not exercised from this environment.
- Barcode field update: manual barcode entry now swaps the camera icon button for a print-label button; label canvas is prepared even while the tools panel is closed, with a tools toggle for format/rescan/PDF. Deployed to production.
- Added item Reference (SKU) display as its own column in stock listings, in item details, item edit form, and on register catalog cards. Deployed to production.
- Sales page header now places Sales/Devis tabs beside the Selling at selector and removes the Checkout heading; payment card spacing/height reduced; advanced checkout blank amount defaults to full payment so customer name is optional for paid sales; exact typed/scanned code auto-adds without pressing Search; barcode field scanner auto-starts when opened.
- Item image uploads now convert client-side to WebP and the upload Worker also requests Cloudinary format=webp for signed uploads. Verified Cloudinary signed webp conversion and deleted the test asset.
- Barcode labels are now template-driven like bills: global barcodeTemplates/label Firestore doc (owner/manager writable, active members read), 40x30mm default dimensions, drag/drop Barcode creation studio with add/delete/duplicate elements, dimensions, theme and print/PDF via template renderer; pen button on hover over every label opens the studio; product reference is now a user-entered field shown on labels/listings instead of generated SKU. Worker and Firestore rules deployed. Real label printing, drag interactions and production sign-in not exercised.
- Reference fallback: stock list, item detail, Register catalog/search and barcode labels now show the user-entered reference; when absent they fall back to the item barcode, then internal SKU, so references always appear. Deployed to production.


## 2026-12-25 · Barcode studio repair, manager screens and speed

- One shared editor (`apps/web/src/TemplateStudio.tsx`) now drives the bill and barcode studios. Labels gained logo, business name, store line, wrapped custom text, bar color and the `{business}` and `{store}` tokens. Labels saved before this update still open.
- Fixed in the studios: typed sizes were clamped at the first digit (60 became 150), "Drag" was printed over every label element, elements could not move sideways, and shrinking a label removed the blank space scanners need.
- Fixed elsewhere: the barcode stayed in the form after adding an item, portrait label PDFs were cropped, A4 bills printed from Sales started with a blank page, a label printed on Android would have replaced later receipts, and managers could not load Overview, History or customer payments.
- With 900 items, idle work on Sales and Stock fell from about 340 ms per second to 1 ms, and search from 289 ms to 109 ms per key.
- Website: Create ERP account returned 503 because a conditional update was rejected. `start-website.cmd` runs the site, admin and demo databases.
- 15 Firestore rules tests, 4 unit tests, TypeScript, both Vite builds and `site:smoke` passed. The customer-name test was updated to the rule released on 2026-12-23. Every owner, manager and cashier screen was opened in Chrome without errors, and saved 60×45, 30×50 and 40×30 mm label PDFs decoded at 203 dpi.
- Not exercised: a real label printer, a real camera, the Android and Windows apps, and the hosted database.
- Stock CSV: the template, import and export now include a `reference` column at the end. Files from both older templates still import, and leading zeros survive a round trip.

## 2026-12-25 · Finances recap, scanning and register settings

- Finances has Daily, Monthly and All dates, a cashier filter, sales and collections per cashier, payments by method, best sellers, sales by hour, day or month, sales by store, and a printed A4 recap of the filtered period.
- A sale counts for the account that made it and a payment for the account that recorded it. Test sales by an owner, a cashier and a manager added up to the total, and one day matched the Overview page.
- A barcode reader works from anywhere on Sales and Stock unless a text field is focused. A scanned code is added 80 ms after its last character, so a short barcode no longer matches the start of a longer one. The cart shows the newest item first; receipts keep the order of the sale.
- Bill format and automatic printing moved to Settings, or to the side menu for cashiers, who have no Settings page.
- Tested with simulated reader keystrokes. A physical reader and printer were not exercised.
- Checkout shows the cash back under the amount paid in every mode, updated while typing, or what is still to pay. It stays visible after the sale. It is hidden for cheque, draft and transfer.
- Finances also has a Weekly filter and recap. Weeks run Monday to Sunday.

## 2026-12-25 · Card payments

- Checkout accepts Carte bancaire in simple and advanced mode, for the whole bill or for the part left after cash. The cash part is stored once on the sale and once on its payment, and the rules refuse a mismatch. Receipts, History and Finances show the split.
- "Start card payment" is an on-screen step: the cashier types the amount on the terminal. ORDO does not talk to the terminal.
- Cheque, draft and transfer sales no longer need a customer name.
- Checked with the rules tests, the register's Rust basket test, the hosted checkout against stubbed Firestore answers, and Chrome in both modes. No physical terminal was used, and the Windows app needs a new build.

## 2026-12-25 · References, next codes and item images

- Reference is the first CSV column and the first field of an item, and every item needs its own. The `references` collection reserves it, so two devices cannot save the same one. Items saved earlier keep theirs, or their barcode when they had none, and reserve it on their next edit.
- A CSV row whose reference is already in stock is skipped and shown in the preview; it never changes the existing item. Files with the reference as last column still import.
- Add item suggests the reference and barcode after the latest item's. `createdAt` on new items decides which is latest; before that, the highest code does.
- The image is its own upload button in the item form and on the item page, with a remove button on its corner.
- Receipt format and the print-after-sale checkbox moved to the top of Settings.
- Checked with the rules tests and in Chrome, desktop and phone, with a stubbed image upload.

## 2026-12-25 · Stock reset and duplicate checks

- Settings has a danger zone for owners. It downloads a CSV per store, then removes every item with its stock, barcode, reference and supplier link in all stores, after the business name is typed. Sales, payments, customers, purchase costs, stock adjustments and raw materials stay, and `deletedItems` keeps the names History needs.
- Items are deleted whole, in batches, so an interrupted reset can be run again. The backup of the main store lists every item; importing it does not restore images or the quantities of other stores.
- Batch import refuses, before saving anything, a barcode that belongs to another item, and marks rows that share a name with another item.
- Checked with the rules tests and in Chrome: 125 items in three stores deleted in about 7 seconds, dashboard figures unchanged, and the backup imported again.

## 2026-12-25 · Screens, sales views and clock-in

- Pages use the full width beside a separate, collapsible sidebar. Stock shows three white cards per row with a red or yellow light and a tooltip. Quotes are cards, four per row. Settings is a grid, with receipt printing inside Business and receipts, and the logo is its own upload button.
- The owner picks the sales screen for the whole business: Compact, Detailed or Photo. `credit` off hides balances, overdue alerts and the unpaid option, and refuses a payment below the total in the interface. The rules still accept credit sales, so existing debts can be collected.
- Finances shows a line for time, a donut for payment methods and bars for comparisons. Secondary figures are folded.
- Workers clock in, take breaks and clock out from the header. Punches live in `members/{uid}/clock`, carry the server's time, and cannot be edited or deleted, by the owner either. A period over 16 hours counts as a missed clock-out.
- Suppliers have their own tab, and an owner typing a new name on an item adds it to the directory.
- An open web tab offers to reload when a new version is published.
- The Windows app is built and installed with `build-windows.cmd`, which reads the Firebase settings of the repository root.
- Checked with 21 rules tests and in Chrome at 1600 and 390 pixels, in English and French.

## 25 December 2026: offline selling, own server, guides

- 26 tests pass on the Firestore emulator, and the 22 security tests also pass on the self-hosted server.
- Browser checks on the emulators: owner and cashier sell offline, reload offline, sync, and sign out with sales waiting. On the self-hosted server: setup, worker, sales on two devices, server stopped and restarted, both devices synced, item below zero flagged.
- Website: every guide and link opens, no overflow at 390 px, scroll lock at five sizes, admin sign-in, lead, account creation and sign-out on emulators.
- Not checked yet: the Windows installer scripts, the Android 0.3.0 build, Cloudflare Tunnel, and a real Vercel deployment.
