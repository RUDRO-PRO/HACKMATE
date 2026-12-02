# Team import regression checks

Run `npm test` from `apps/api`. It starts a disposable single-node MongoDB replica set and runs all unit and integration tests without skips. The first run downloads a MongoDB test binary. Set `TEST_MONGO_URI` to use an existing test replica set instead; every integration test creates a uniquely named database and drops only its own database afterward. SMTP and external AI credentials are disabled in the test runner.

Coverage includes flexible CSV aliases/mapping, partial scoring and per-round normalization, legacy migrations and index replacement, encrypted PIN persistence, email discovery and both staff roles, lifecycle restrictions, revocation, floor coverage, owner/role isolation, private results, AI fallback reports, and audio upload/read isolation.

See [the Part 1 API contract](../API_PART1.md) for request/response shapes and migration notes.

## Production credential storage

New imports store a bcrypt login hash and an AES-256-GCM encrypted PIN. Only the authenticated event owner's roster endpoint decrypts PINs; neither hashes nor ciphertext are returned to clients. Existing teams that contain only `pinHash` return `pin: null`: the original PIN cannot be recovered from a bcrypt hash, and this change does not reset existing logins.

Set a stable, random `TEAM_CREDENTIALS_KEY` of at least 32 characters on the API **before importing teams**. If omitted, the existing `JWT_SECRET` is used with domain separation for compatibility. Keep the effective key stable and backed up. Changing the key (including switching from the fallback to a dedicated key) requires re-encrypting existing ciphertext first. Do not expose this server secret through `NEXT_PUBLIC_*` variables.

The web client sends `{ teams: [...] }` as `application/json` with the organizer's Bearer token. Direct API clients may also send raw `text/csv` / `application/csv` or JSON `{ csv: "..." }`. Imports require MongoDB transactions and an editable event. Draft CSV and validation state live in per-event session storage; saved teams and credentials are loaded from MongoDB.
