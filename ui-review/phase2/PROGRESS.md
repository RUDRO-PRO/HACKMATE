# HackMate Phase 2 verification

Finished the local implementation and browser review on 26 December 2026. See [review, screenshots, limits and Phase 3 handoff](REVIEW.md). Kept the existing move from apps to frontend, backend and mobile. No staging, push or deployment.

- Web and API typechecks and production builds passed. Backend tests passed 28/28, including stale participant updates, feedback attribution, font-range warnings and PDF geometry.
- Mobile typecheck and SQLite queue test passed 1/1. Cached Oxlint correctness checks passed.
- Production Edge passed 5/5 sequentially. Production Chrome passed the same five tests in groups of three and two. Both used temporary databases. One earlier concurrent Edge run timed out reloading setup. The unchanged login test passed independently and in the final sequential run.
- Development Edge login hydration passed 1/1 in clean and private profiles. Next kept its watcher alive after the first successful assertion run. The worker was stopped, then the test passed with node --test --test-force-exit test/hydration.test.cjs and HYDRATION_DEV=1.
- Both browsers completed the 60-team, 180-participant, 240-evaluation, six-judge, two-mentor simulation, including 180 PDF entries, simulated AI outages, official raw publication from an alternate round view, archive and restore. The separate four-person test downloaded individual PDFs and a ZIP, verified identities and checked cross-team denial.
- Final Edge board API samples were 62, 70, 60, 67 and 58 ms (median 62 ms). Cached navigation took 222 ms. Chrome ran concurrently. Use the separate serial samples in REVIEW.md for the quieter baseline.
- All nine viewport checks passed. The tablet table switches by available space. Final screenshots are under after. Physical devices, Safari, Firefox, assistive technologies, live providers and production-scale testing remain open.

## Repeat from the repository root in PowerShell

```powershell
npm --prefix backend run typecheck
npm --prefix backend run build
npm --prefix backend test
npm --prefix mobile run typecheck
node --test mobile/test/reviewQueue.test.mjs
npm --prefix frontend run typecheck
npm --prefix frontend run build
Set-Location frontend
$env:BROWSER_CHANNEL='msedge'
$env:HM_REVIEW='../ui-review/phase2/after'
$env:HM_BENCH='1'
node --test --test-concurrency=1 test/auth.test.cjs test/certificates.test.cjs test/hydration.test.cjs test/simulation.test.cjs
```

For Chrome set BROWSER_CHANNEL to chrome and clear HM_REVIEW to keep the Edge captures. Use local test fixtures only.
