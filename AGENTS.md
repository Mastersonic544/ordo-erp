# ORDO engineering constraints

Read docs/PRD.md before expanding the product. Preserve assets/brand/ordo-mark.png byte for byte. Use integer minor units and whole quantities, and keep committed financial records immutable. Every sensitive state transition needs a rule backed by emulator tests. Keep credentials, approval codes and customer data out of logs and screenshots. Keep development on demo-ordo and loopback emulators. Billing, production deployment, real accounts, external messages, Cloud Storage and privileged credentials require separate authorization.

Run TypeScript, Rust, Firestore and Android checks for changes that affect those surfaces. Use docs/QA.md to record actual platform coverage and limits.
