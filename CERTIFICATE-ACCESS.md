# HackMate certificate delivery and access review

## Diagnosing a published event

Publishing can leave certificates on hold. The old scorecard also showed the same message when every participant failed eligibility. A combined list stored as one member counted as a single record and punctuation checks could exclude even a genuine surname-first name. A separate PDF error occurred when concurrent font decodes shared the same temporary memory. Local tests reproduced these paths. The specific live event and screenshots were unavailable for inspection.

1. In **Setup & Teams**, compare the individual counts with the registration list. Use one line per person in the CSV preview. For ambiguous records use **Edit members** to preview a split or keep a complete comma-containing name. Confirm published corrections with the team name. The audit records the organizer and prior and new names. Rankings stay fixed.
2. In **Certificate Studio**, upload the artwork, position Participant Name, save the layout and inspect actual names. In **Participants**, check attendance and eligibility. An evaluation is optional unless enabled. A team-level fallback has an empty participant field and is excluded when named participants are required.
3. In **Generation & release**, check the preflight results. After results are published, generate a PDF ZIP for review if desired. The organizer can release independently or choose combined publication and release. Individual team downloads render on demand from the approved layout and issuance data. Bulk generation does not control individual access.
4. The private scorecard lists released certificates automatically. Use the certificate link beside the team name. Pending release refreshes when the tab becomes visible and once a minute while open. Only the authenticated team's eligible records are served. Pause access to suspend downloads and public verification. Confirming a layout or artwork replacement invalidates old links. Share the replacement certificates with participants. Check the new verification links after reissue.

## Offline recovery policy

A disconnected device can retain local data until it reconnects. The API rejects outdated credentials, including unexpired tokens. A rotated PIN or reinstated invitation requires a new login. Deep links identify the destination and still require authentication.

Keep the original device and browser profile. Do not clear storage or reinstall while submissions remain queued. Sign in to the same event, role and staff account with the current PIN. Compare each held entry with the organizer's score history before choosing **Submit reviewed work**. Leave disputed work held. A revoked account cannot submit. Closed rounds and changed assignments still apply. Review conflicts with the organizer before entering a replacement score. Mobile recovery preserves original submission IDs and refuses to overwrite a current local entry.

Use HTTPS for the deployed frontend and API. Keep the credential encryption key and signing secret stable. Login throttles are per API process. For multiple instances use a shared rate limiter at the ingress as well.

## Local verification

- Backend type check and production build passed. All 28 isolated unit and integration tests passed.
- Web type check and production build passed. Headless Edge covered role login, offline recovery, team PDF and PNG content, ZIP entries, verification, reissue and combined publication. The 60-team simulation checked 180 recipients, six judges, two mentors, two rounds, concurrent rotation and login, held generation, separate release and archive recovery.
- Login hydration passed in extension-disabled fresh and private profiles on the local development server and the production build. Neither SSR nor hydrated markup contained fdprocessedid. An injected attribute is plausible. The affected browser profile was unavailable. No hydration warnings were suppressed.
- Mobile type check and the in-memory SQLite recovery test passed. Native device interaction was not tested. Oxlint correctness checks passed.
- No live event data was accessed or changed. No deployment or push was performed.

## Files changed in this pass

- `backend/src/index.ts`
- `backend/src/middleware/auth.ts`
- `backend/src/models/Hackathon.ts`
- `backend/src/models/Team.ts`
- `backend/src/routes/auth.routes.ts`
- `backend/src/routes/certificates.routes.ts`
- `backend/src/routes/history.routes.ts`
- `backend/src/routes/judge.routes.ts`
- `backend/src/routes/organizer.routes.ts`
- `backend/src/routes/organizerRounds.routes.ts`
- `backend/src/routes/team.routes.ts`
- `backend/src/services/issuance.service.ts`
- `backend/src/services/migrations.service.ts`
- `backend/src/services/renderCertificate.ts`
- `backend/src/services/staffAuth.service.ts`
- `backend/test/certificatesAndMedia.test.ts`
- `backend/test/multiRound.test.ts`
- `backend/test/teamImport.test.ts`
- `backend/test/teamPersistence.test.ts`
- `frontend/src/app/judge/login/page.tsx`
- `frontend/src/app/judge/page.tsx`
- `frontend/src/app/organizer/certificates/Delivery.tsx`
- `frontend/src/app/organizer/certificates/page.tsx`
- `frontend/src/app/organizer/setup/RosterControls.tsx`
- `frontend/src/app/organizer/setup/page.tsx`
- `frontend/src/app/team/scorecard/page.tsx`
- `frontend/src/lib/api.ts`
- `frontend/src/lib/offlineJudge.ts`
- `frontend/test/auth.test.cjs`
- `frontend/test/certificates.test.cjs`
- `frontend/test/hydration.test.cjs`
- `frontend/test/simulation.test.cjs`
- `mobile/app/(judge)/home.tsx`
- `mobile/src/lib/api.ts`
- `mobile/src/lib/offlineDb.ts`
- `mobile/src/lib/reviewQueue.ts`
- `mobile/src/lib/syncEngine.ts`
- `mobile/test/reviewQueue.test.mjs`
- `packages/shared/src/teamMetadata.ts`
- `CERTIFICATE-ACCESS.md`
