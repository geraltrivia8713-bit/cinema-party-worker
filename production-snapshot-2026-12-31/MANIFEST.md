# Cinema Party production snapshot

Created: 2026-12-31
Branch: production-backup-2026-12-31

This backup contains the deployed Cloudflare Worker bundles, the updated unified admin-panel HTML, a compressed copy of the website 2.6.8 script, and a baseline copy of the original GitHub repository. Secret values, tokens, credentials, signing keys, and private receipt data are excluded.

## Current Production Worker deployments
- cinema-party-bridge version: 6a1121af-4cab-436e-8e77-f63da7ef9c28
- cinema-party-bridge deployment: 001ba081-be25-4199-a600-a055335d3e06
- cinema-party-admin-api version: 9bb0070c-5f7e-4f40-af27-193a1c1cc879 (version 11)
- cinema-party-admin-api deployment: 78f081b6-6253-4411-a2fd-79e03c84566e
- Admin API additions: account license status, one-device registration/binding, admin device listing and device revoke.

## Current Production Pages deployments
- Main site project: cinema-party (project ID faa8b083-464b-45f4-b6f7-d996a4d0c4af)
- Main site deployment: 658f2521-949b-4b92-8ab1-c86f5104f62f
- Main site deployment URL: https://658f2521.cinema-party.pages.dev
- Admin panel project: cinema-party-admin (project ID 00760bd2-1a16-4004-8b5a-bd6244c65217)
- Admin panel deployment: fe73038e-3312-48a8-9fc7-30d7fbe4de58
- Admin panel URL: https://cinema-party-admin.pages.dev
- Admin panel includes D1 device management and legacy Creator order review/receipt access.

## Resources (identifiers only)
- D1 database: cinema-party-core-db (fc335ef6-9af7-449b-a9c0-b830d39aff0a)
- KV namespace: RECEIPTS (28404d51fdd64bccbf873b60c549c3a8)
- Durable Object namespace: LICENSE_CODES (b73bf58de94a424d8e2158ca40a905c4)

## Additional snapshots
- cinema-party-bridge deployed bundle: cinema-party-bridge.deployed.js
- cinema-party-admin-api deployed bundle: cinema-party-admin-api.deployed.js
- cinema-party-admin-api D1/device implementation source: cinema-party-admin-api.d1-device-license.js
- cinema-party-creator-center deployed Worker bundle: cinema-party-creator-center.deployed.js (bundle reports version 2.6.0).
- Updated unified admin panel source: admin-panel/cinema-party-admin.index.v2.html
- Website 2.6.8 script: website/script-2.6.8.js.gz.b64 (base64-encoded gzip; decode base64, then gunzip).
- Original repository files from main were preserved under source/main-2026-12-31/. The repository worker.js is an older source snapshot and is not the current production bundle.

## Safety state at last verification
- All four sellable plans exist but are inactive and have no prices.
- Bank transfer/payment is disabled.
- Sales are not enabled.
- No secrets or private user/receipt data are included.
- The script-patch Worker route used during migration was removed after the Pages script deployment.

## Scope and limitations
This is a production deployment snapshot and selected UI/source artifacts, not original source maps or a complete Pages build repository. The Android app source is delivered separately in the Cinema Party 2.6.8 release ZIP. No APK was built or signed in the preparation environment.
