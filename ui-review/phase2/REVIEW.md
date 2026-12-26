# Phase 2 operational review

Local fixture review using [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop) (CC BY 4.0). Work continued from the existing partial Phase 2 tree. The in-progress repository move is still unstaged. Before images are the recorded Phase 1 results. After images come from production builds against temporary data. Fixture identifiers differ.

## Design and audit

HackMate helps organizers run judging, reviewers record evidence and teams collect results. The direction is restrained, precise and readable under time pressure. The organizer workspace follows the rhythm of an event desk. Standings and the actual certificate artwork take priority. Round-by-round counts travel with the team even on narrow screens.

- The leaderboard repeated coverage totals, used a tall summary and pushed details off the right edge on tablets. Smaller summary rows and a table that adapts to its container keep the work visible.
- Certificate Studio lost the bottom of the page on a short laptop. The desk now fits the artwork to the available height while the inspector scrolls separately. The earlier partial pass already had white paper for transparent artwork. A regression test verifies its backdrop, aspect ratio and height.
- The publication paragraph mixed consequences, rankings, coverage, AI readiness and certificate warnings. Separate lines and aligned scores make each check readable.
- Team downloads repeated the event and team in every group. The heading links to the issued count. Each row shows the name, type, availability, verification link and file actions.
- The pass retained Phase 1 spacing, graphite surfaces, dotted background, pixel headings, focus rings and landing animation. Text and icons are quieter in the results area. Detail expansion respects reduced motion. No generated imagery was used.

## Screenshot pairs

| Workflow | Phase 1 | Phase 2 |
|---|---|---|
| Roster | [Before](../phase1/after/1366-setup.png) | [After](after/1366-setup.png) |
| Staff | [Before](../phase1/after/1366-staff-cards.png) | [After](after/1366-staff-cards.png) |
| Standings | [Before](../phase1/after/1366-board.png) | [After](after/1366-board.png) · [Tablet](after/768-board.png) · [Publication](after/publication.png) |
| Editor | [Before](../phase1/after/1366-editor.png) | [After](after/1366-editor.png) · [1024 px](after/1024-editor.png) · [Fonts](after/1366-picker.png) |
| Release | [Before](../phase1/after/1366-release.png) | [After](after/1366-release.png) |
| Judge | [Before](../phase1/after/390-judge-form.png) | [After](after/390-judge-form.png) |
| Mentor | [Before](../phase1/after/390-mentor-form.png) | [After](after/390-mentor-form.png) |
| Team | [Before](../phase1/after/390-results.png) | [After](after/390-results.png) · [Four members](after/390-four-members.png) · [Desktop](after/1366-four-members.png) |
| History | [Before](../phase1/after/1366-history.png) | [After](after/1366-history.png) |

## Workflow changes and verification

**Organizer.** Event readiness distinguishes closing rounds from accepting coverage and finalizing. Printing remains a manual optional check. The CSV preview flags ambiguous comma lists and repeated entries, supports one name per line and preserves confirmed punctuation. Team search, staff activity and pending filters use event data. The member dialog checks the roster version on save and warns before removing participants or discarding edits. Team PINs reveal individually and hide after 30 seconds, a tab switch, search or roster refresh. Private exports remain available. QR decoding verified the public judge destination and private team login. Only private slips contained PINs.

**Judging and mentoring.** The existing queues retain submissions across interruptions. Rotation requires the same identity to sign in again and review held work. Browser checks cover score validation, microphone denial, written fallback, saved marks and replay. Mentor notes remain independent of rankings. The mobile SQLite check covers reviewed work and conflicts.

**Standings.** Overall and round controls, raw and adjusted views, combined status filters, search, counts, reset, missing evaluations and expandable details use existing server data. On a 1366 × 768 screen the fixture shows six full rows, up from four. A test publishes from the alternate Round 1 view, checks the overall raw leader and verifies the private published score. The server still applies the configured policy. No scoring, tie, locking or eligibility rule changed.

**Studio and team portal.** Fit, zoom, dragging, arrow keys, centering, undo and redo, participant selection, font search and PDF proofs share the saved layout and server renderer. The ten bundled families produced distinct outputs. Preflight groups roster, fitting, missing font and character-range warnings. Issued records drive individual downloads. The scorecard refreshes on visibility changes and checks pending release once a minute while visible. The ZIP collects authenticated PDFs with numbered names. The four-member fixture verified individual PDF identities, different embedded images, ZIP contents, preview pixels and denied cross-team PDF and PNG access. A simulated 503 produced a retryable error. No individual files from the temporary database are retained as real certificates.

**Feedback.** Scorecards omit empty charts and incomplete comparisons. New AI-selected excerpts carry source labels derived from anonymized judge evidence, mentor suggestions or rubric scores. Ambiguous matches use a shared source label. Historical reports retain their existing evidence. Private raw notes and audio permissions are unchanged.

**Archive.** The simulation checks published status, history, read-only access, verification after archival, encrypted backup and restore into a separate event with new identifiers. Merely viewing history leaves the active workspace intact.

[Narrow standings comparison](inspection.png) shows the 768, 1024 and 390 px layouts side by side.

## Evidence and limitations

The test matrix covers 360 × 800, 390 × 844, 768 × 1024, 1024 × 768, 1280 × 850, 1366 × 768, 1440 × 900, 1920 × 1080 and 2560 × 1440 CSS pixels. See [run results](PROGRESS.md). The suite measures page overflow. It separately checks detail access on small screens, laptop row visibility, fit proportions and inspector scrolling. Screenshots are synthetic. No live accounts were used.

Five warm local requests for the overall raw leaderboard with 60 teams and 240 evaluations took 72, 60, 58, 58 and 46 ms in the first sequential run, a median of 58 ms. The cached navigation sample took 201 ms. These calls used a temporary local replica set and simulated AI outages. There is no comparable controlled Phase 1 distribution or production latency claim.

The default Latin fonts have declared Unicode ranges. Preflight flags names outside these ranges without changing their spelling. This is not a glyph-by-glyph guarantee for custom fonts or system fallbacks. Inspect real PDF proofs for the scripts in use. Existing fitting may shrink text past the minimum with a warning. That warning remains advisory. The browser importer requires review of ambiguous comma lists. Older direct API clients should use structured member arrays or explicit delimiters. The roster version is optional for compatibility with older clients. An earlier client that omits it does not have stale edit protection.

## Phase 3 handoff

1. Test real cameras and microphones on iOS and Android, including permission denial, a 30-second recording, losing the connection during upload, app termination and reauthentication. Verify queued data on a physical device. Test keyboard and screen-reader navigation with NVDA and VoiceOver and run Safari and Firefox.
2. Exercise 500 teams on a staging replica set. Measure navigation, combined filters, expanded detail loading, generation memory and download latency across repeated runs. Confirm production domain and certificate verification links with a non-production event.
3. Run the wider authorization review separately. Review client session storage, offline retention, credential rotation, concurrent editors and backup handling. Test production provider behavior in an authorized staging configuration. Keep the repository move separate from unrelated cleanup.
4. Confirm with organizers before changing any existing rules about participation without a score, team-only fallback for unnamed teams, name-fit warnings blocking release or sharing additional private reviewer notes. No such policy changes were made.

## Source map

- [Checklist](../../frontend/src/components/Readiness.tsx), [confirmation](../../frontend/src/components/ConfirmationDialog.tsx), [styles](../../frontend/src/app/globals.css), [roster](../../frontend/src/app/organizer/setup/RosterControls.tsx), [setup](../../frontend/src/app/organizer/setup/page.tsx), [staff](../../frontend/src/app/organizer/judges/page.tsx), [leaderboard](../../frontend/src/app/organizer/leaderboard/page.tsx), [judge and mentor](../../frontend/src/app/judge/page.tsx).
- [Studio](../../frontend/src/app/organizer/certificates/page.tsx), [canvas](../../frontend/src/app/organizer/certificates/Canvas.tsx), [font picker](../../frontend/src/app/organizer/certificates/FontPicker.tsx), [team scorecard](../../frontend/src/app/team/scorecard/page.tsx).
- [Team API](../../backend/src/routes/team.routes.ts), [organizer API](../../backend/src/routes/organizer.routes.ts), [certificate endpoints](../../backend/src/routes/certificates.routes.ts), [renderer](../../backend/src/services/renderCertificate.ts), [feedback](../../backend/src/services/aiFeedback.service.ts), [report schema](../../backend/src/services/normalization.service.ts).
- [Simulation](../../frontend/test/simulation.test.cjs), [downloads](../../frontend/test/certificates.test.cjs), [roles and offline replay](../../frontend/test/auth.test.cjs), [backend tests](../../backend/test).
