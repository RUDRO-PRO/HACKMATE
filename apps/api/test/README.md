# Team import regression checks

Run `npm test` from `apps/api`. Parser tests exercise both the web preview and API parser, including BOM, CRLF, quoted/multiline fields, empty optional values, metadata, invalid rows and the 500-team limit. Credential tests check authenticated encryption and tampering.

Set `TEST_MONGO_URI` to a disposable MongoDB replica set to enable the HTTP persistence test. It creates a uniquely named database and drops only that database afterward. The test covers both JSON and CSV requests, stable credentials on repeated reads, team login, owner/role isolation, content-type errors and duplicate rejection. Without this variable, the database test is explicitly skipped.

## Production credential storage

New imports store a bcrypt login hash and an AES-256-GCM encrypted PIN. Only the authenticated event owner's roster endpoint decrypts PINs; neither hashes nor ciphertext are returned to clients. Existing teams that contain only `pinHash` return `pin: null`: the original PIN cannot be recovered from a bcrypt hash, and this change does not reset existing logins.

Set a stable, random `TEAM_CREDENTIALS_KEY` of at least 32 characters on the API **before importing teams**. If omitted, the existing `JWT_SECRET` is used with domain separation for compatibility. Keep the effective key stable and backed up. Changing the key (including switching from the fallback to a dedicated key) requires re-encrypting existing ciphertext first. Do not expose this server secret through `NEXT_PUBLIC_*` variables.

The web client sends `{ teams: [...] }` as `application/json` with the organizer's Bearer token. Direct API clients may also send raw `text/csv` / `application/csv` or JSON `{ csv: "..." }`. Imports require MongoDB transactions and an editable event. Draft CSV and validation state live in per-event session storage; saved teams and credentials are loaded from MongoDB.
