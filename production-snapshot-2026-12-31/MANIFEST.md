# Cinema Party production snapshot

Created: 2026-12-31
Branch: production-backup-2026-12-31

This backup contains the deployed Worker bundles retrieved from Cloudflare production. It intentionally excludes all secret values, tokens, credentials, and private receipt data.

## Production deployments
- cinema-party-bridge version: 6a1121af-4cab-436e-8e77-f63da7ef9c28
- cinema-party-bridge deployment: 001ba081-be25-4199-a600-a055335d3e06
- cinema-party-admin-api version: be6f2ff6-6bc1-41d2-a1a3-1aca18ab6179
- cinema-party-admin-api deployment: 7e241911-b6a5-4aa6-848f-157b13725cbe

## Resources (identifiers only)
- D1 database: cinema-party-core-db (fc335ef6-9af7-449b-a9c0-b830d39aff0a)
- KV namespace: RECEIPTS (28404d51fdd64bccbf873b60c549c3a8)
- Durable Object namespace: LICENSE_CODES (b73bf58de94a424d8e2158ca40a905c4)

## Safety state at last verification
- Sales and license issuance remain disabled.
- Sellable plans: 0; bank transfer enabled: 0.
- No secrets or private user/receipt data are included.

Note: these are deployed bundles, not original source maps or a full Pages-site source backup.
