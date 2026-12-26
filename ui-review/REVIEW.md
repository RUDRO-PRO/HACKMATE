# HackMate design review

I used [Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop) (CC BY 4.0) to review visual hierarchy, interactions and responsive layouts against real event tasks. The design keeps the pixel headings, logo, dark cards, white actions and landing animations. A shared CSS variable, `--hm-dots`, carries the landing page’s static 24px dot pattern through sign-in, event operations and private scorecards. It requires no new scripts or dependencies.

## What changed

- Organizers can distinguish publication from certificate release in the checklist. The sample CSV action wraps properly on phones. Staff cards separate access from activity and reuse roster data to avoid a duplicate overview fetch.
- The mobile leaderboard keeps scores on screen by stacking table and coverage details beneath team names. Missing scores display a dash.
- Judges start with empty scores instead of prefilled half marks. Validation, navigation warnings and separate queued and confirmed states reduce accidental submissions. Mentors see role-specific progress and guidance.
- Certificate Studio distinguishes saved artwork from unsaved layout edits and clarifies preview and release controls. Zoom targets are larger.
- Teams can jump to their certificates. Unevaluated teams see an explanation without empty charts or repeated feedback panels. Individual PNG, PDF and bulk ZIP downloads remain available when eligible.

## Visual comparison

Local test fixtures only. Each pair uses the same viewport width in CSS pixels. Generated test identifiers can differ between runs.

| View | Before | After |
|---|---|---|
| Team sign-in | [390 px](before/390-team-login.png) | [390 px](after/390-team-login.png) |
| Roster import | [390 px](before/390-setup.png) | [390 px](after/390-setup.png) |
| Staff | [1280 px](before/1280-staff-cards.png) | [1280 px](after/1280-staff-cards.png) |
| Mobile leaderboard | [390 px](before/390-board.png) | [390 px](after/390-board.png) |
| Scoring | [390 px](before/390-judge-form.png) | [390 px](after/390-judge-form.png) |
| Mentoring | [390 px](before/390-mentor-form.png) | [390 px](after/390-mentor-form.png) |
| Certificate editor | [1280 px](before/1280-editor.png) | [1280 px](after/1280-editor.png) |
| Release | [1280 px](before/1280-release.png) | [1280 px](after/1280-release.png) |
| Private results and downloads | [1280 px](before/1280-results.png) | [1280 px](after/1280-results.png) |
| History | [390 px](before/390-history.png) | [390 px](after/390-history.png) |

## Measurements and limits

Edge checks covered widths of 360, 390, 768, 1024, 1280, 1440 and 1920 px. Judge and mentor forms also received CSS zoom checks at 125% and 150%. Cached navigation measured 197 ms before and 262 ms in the final simulation. The leaderboard API measured 63 ms and 64 ms respectively. These are individual local samples, insufficient to establish a speed change.

Local API and web typechecks and production builds passed. Correctness lint and 28 backend tests passed. Browser coverage included authentication, keyboard navigation, reduced motion, offline recovery, mentor isolation, hydration, certificate downloads and a 60-team simulation with 180 participants, six judges, two mentors and two rounds. AI outages were simulated. Physical devices, native zoom, screen readers, camera and microphone hardware and live production were outside this verification.

## Changed source and test files

- [frontend/src/app/globals.css](../frontend/src/app/globals.css)
- [frontend/src/components/Sidebar.tsx](../frontend/src/components/Sidebar.tsx)
- [frontend/src/components/Readiness.tsx](../frontend/src/components/Readiness.tsx)
- [frontend/src/app/organizer/layout.tsx](../frontend/src/app/organizer/layout.tsx)
- [frontend/src/app/organizer/setup/page.tsx](../frontend/src/app/organizer/setup/page.tsx)
- [frontend/src/app/organizer/judges/page.tsx](../frontend/src/app/organizer/judges/page.tsx)
- [frontend/src/app/organizer/leaderboard/page.tsx](../frontend/src/app/organizer/leaderboard/page.tsx)
- [frontend/src/app/organizer/certificates/page.tsx](../frontend/src/app/organizer/certificates/page.tsx)
- [frontend/src/app/organizer/certificates/Canvas.tsx](../frontend/src/app/organizer/certificates/Canvas.tsx)
- [frontend/src/app/judge/page.tsx](../frontend/src/app/judge/page.tsx)
- [frontend/src/app/team/scorecard/page.tsx](../frontend/src/app/team/scorecard/page.tsx)
- [frontend/test/auth.test.cjs](../frontend/test/auth.test.cjs)
- [frontend/test/certificates.test.cjs](../frontend/test/certificates.test.cjs)
- [frontend/test/simulation.test.cjs](../frontend/test/simulation.test.cjs)

The report and screenshot evidence are under `ui-review/`. No backend or mobile source changes.
