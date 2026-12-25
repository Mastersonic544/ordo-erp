# ORDO

ORDO is a Windows register with native Rust draft storage, a Kotlin Android owner app, and a responsive ERP PWA. This checkout targets the Firebase Emulator Suite and deterministic test accounts.

## Prerequisites

Node.js 24, npm, Java 21, Rust with the Windows MSVC toolchain and WebView2, and Android SDK 37 with an Android Virtual Device. For automated browser verification install Microsoft Edge. Android targets the emulator host at `10.0.2.2`.

## Run locally

From this folder, install the locked dependencies with `npm ci`. In a dedicated terminal run `npm run emulators` and wait for Auth and Firestore to report readiness. In a second terminal run `npm run seed`. The seed command expects an empty emulator. `npm run seed -- --reset` explicitly deletes the data and accounts in the loopback **demo-ordo** emulators before reseeding.

| Client | Command |
| --- | --- |
| Owner web | `npm run web` opens on `http://127.0.0.1:5173` |
| Tauri register | `npm run desktop` |
| Android | In `apps/android`, run `.\gradlew.bat :app:installDebug` while the AVD is running, then launch ORDO Owner |
| Register browser preview | `npx vite --config apps/desktop/vite.config.ts --host 127.0.0.1` opens on port 5174 |

All seed accounts use the development password `Ordo-demo-2026`.

| Business ID | Email | Role |
| --- | --- | --- |
| atlas | owner@ordo.test | Owner |
| atlas | cashier@ordo.test | Cashier, register 01 |
| atlas | cashier2@ordo.test | Cashier, register 02 |
| other | other@ordo.test | Isolated owner |

Sign in as the owner on Windows or web. **Sales** opens the register, **Stock** manages the catalog and per-store inventory, and **Stores** adds locations and assigns cashiers. **Overview** shows sales totals by store and date. Cashiers land in Sales and can open their own receipts. Add items to a basket, take cash or enter a customer name for a sale on account, and print from the completed receipt. Cash received later is recorded on the receipt without a code. Hosted checkouts support up to 500 distinct items through the Worker checkout endpoint, committed atomically server-side. The local emulator rules-only path stays at five distinct items. Managers assigned to a store can open the stock workspace to add items, edit names and barcodes, and adjust stock.
 
For a physical Android test device connected with ADB, forward the laptop's loopback emulators before launching the app:
 
```powershell
adb -s DEVICE reverse tcp:9099 tcp:9099
adb -s DEVICE reverse tcp:8080 tcp:18080
adb -s DEVICE install -r apps/android/app/build/outputs/apk/debug/app-debug.apk
```
 
The phone uses this connection while the laptop emulators are running. The Android emulator still uses `10.0.2.2`.

## Build and verify

- `npx tsc` checks the TypeScript clients.
- `npm test` starts its own emulators and runs Firestore Rules tests. Stop any existing process on the same emulator ports first.
- `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml` tests native draft persistence and validation. First build the frontend with `npm run build:register`.
- `npm run build:web` builds the installable web app. Serve the build with `npx vite preview --config apps/web/vite.config.ts --port 4173`; `node scripts/pwa-check.mjs` verifies the offline shell.
- `npm run build:desktop` builds the Windows NSIS bundle with a suitable local Tauri toolchain.
- `apps/android/gradlew.bat -p apps/android :app:assembleDebug :app:assembleRelease` builds Android variants. Release signing is external to this checkout.

On iPhone Safari, use Share → Add to Home Screen when serving the PWA through an approved HTTPS origin with a reachable Firebase environment. This checkout points to local emulators. On browsers without a supported camera barcode detector, use the stock search field to enter the barcode. The inbox updates while the app is open.

For the native smoke check, build the debug Tauri app and run `node scripts/native-check.mjs`. On a booted AVD, `python scripts/android-check.py` installs the debug APK and exercises the owner workflow. Run these against the seeded emulators.

See [architecture decisions](docs/DECISIONS.md) and [verification](docs/QA.md) for the checkout limit, deployment boundary and outstanding acceptance items.

## Offline selling

Sales made without a connection wait on the device (`packages/contracts/offline.tsx`) until the cashier presses Sync. They keep their time and price through `syncedAt`, which `firebase/firestore.rules` checks, and may take stock below zero.

## Self-hosted server

`apps/server` runs the same app and the same `firestore.rules` on a shop's own computer, with SQLite in place of Firebase.

- `node apps/server/build.mjs` builds it into `apps/server/dist`. Add `--pack` for the website downloads, and `node apps/server/check.mjs` to test the packed copy.
- `node --import ./apps/server/test-hooks.mjs --test firebase/rules.test.mjs` runs the security tests against it.
- `build-downloads.cmd` builds the server packages and the Android app. `publish-site.cmd` publishes the website to Vercel.
