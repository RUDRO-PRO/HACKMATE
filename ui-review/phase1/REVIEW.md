# HackMate · Phase 1 visual review

[Unslop by Damir Sokolovsky](https://github.com/heydamir/unslop) (CC BY 4.0) informed the audit and final review. The design treats HackMate as the control desk for a live hackathon. The event stays visible, and standings and artwork get the most space.

## Screenshot pairs

The before and after folders contain local Edge captures with synthetic data. These links compare the same widths. Test-generated identifiers and scroll positions can vary. Setup shows the CSV area with a small fixture and the populated roster with 60 teams.

| Screen | Desktop 1280 px | Phone 390 px |
|---|---|---|
| Landing | [Before](before/1280-landing.png) · [After](after/1280-landing.png) | [Before](before/390-landing.png) · [After](after/390-landing.png) |
| Organizer login | [Before](before/1280-login.png) · [After](after/1280-login.png) | [Before](before/390-login.png) · [After](after/390-login.png) |
| Staff login | [Before](before/1280-judge-login.png) · [After](after/1280-judge-login.png) | [Before](before/390-judge-login.png) · [After](after/390-judge-login.png) |
| Team login | [Before](before/1280-team-login.png) · [After](after/1280-team-login.png) | [Before](before/390-team-login.png) · [After](after/390-team-login.png) |
| Setup | [Before](before/1280-organizer-setup.png) · [After](after/1280-organizer-setup.png) | [Before](before/390-organizer-setup.png) · [After](after/390-organizer-setup.png) |
| Saved roster | [Before](before/1280-setup.png) · [After](after/1280-setup.png) | [Before](before/390-setup.png) · [After](after/390-setup.png) |
| Judges | [Before](before/1280-staff-cards.png) · [After](after/1280-staff-cards.png) | [Before](before/390-staff-cards.png) · [After](after/390-staff-cards.png) |
| Mentors | [Before](before/1280-mentor-cards.png) · [After](after/1280-mentor-cards.png) | [Before](before/390-mentor-cards.png) · [After](after/390-mentor-cards.png) |
| Leaderboard | [Before](before/1280-board.png) · [After](after/1280-board.png) | [Before](before/390-board.png) · [After](after/390-board.png) |
| Certificate Studio | [Before](before/1280-editor.png) · [After](after/1280-editor.png) | [Before](before/390-editor.png) · [After](after/390-editor.png) |
| Release | [Before](before/1280-release.png) · [After](after/1280-release.png) | [Before](before/390-release.png) · [After](after/390-release.png) |
| History | [Before](before/1280-history.png) · [After](after/1280-history.png) | [Before](before/390-history.png) · [After](after/390-history.png) |
| Judge scoring | [Before](before/1280-judge-form.png) · [After](after/1280-judge-form.png) | [Before](before/390-judge-form.png) · [After](after/390-judge-form.png) |
| Mentor notes | [Before](before/1280-mentor-form.png) · [After](after/1280-mentor-form.png) | [Before](before/390-mentor-form.png) · [After](after/390-mentor-form.png) |
| Scorecard and downloads | [Before](before/1280-results.png) · [After](after/1280-results.png) | [Before](before/390-results.png) · [After](after/390-results.png) |

## Review findings and changes

1. **Spacing**. The tall CSV target consumed laptop space. On desktop the upload instructions, limits and browse action now share a compact row. The phone layout still stacks.
2. **Color**. The original landing page's 24 px dots were already in use. One shared background value now covers the portals and console loading state. Print styles omit it. Opaque panels and high-contrast text keep dense work legible.
3. **Icons**. Sidebar icons align on a common axis. Credential controls have explicit accessible names and titles.
4. **Copy**. Account creation and sign-in name the task. Empty staff lists point to one invitation control. Failed history loads no longer show an endless skeleton. Empty roster searches have a clear-filter action.
5. **Type**. Pixel headings remain. Event names retain their original casing. Tables use sentence case, tabular numerals and aligned numeric scores.
6. **Layout**. Desktop navigation spans 240–264 px and can collapse to 76 px. Only its display preference is saved. The event switcher stays available. Backup and archive content sit side by side on wide screens.
7. **Details**. Focus returns after confirmation dialogs. Scrollable regions have keyboard access. The roster toolbar only sticks when space allows. Empty staff lists no longer repeat an invitation button.
8. **Visuals**. The real leaderboard, roster and certificate canvas provide the visual detail. No generated images or new fonts.
9. **Motion**. Subtle opacity and drawer transitions respond to reduced motion. The landing animation remains intact.

## Performance and scope

The production Certificate Studio page chunk fell from 52,163 to 45,222 bytes uncompressed. The delivery panel loads when its published-event view is needed. This shifts code out of the initial chunk. The full workflow can still load that code. Empty status messages no longer schedule a timer per roster row. Participant totals are reused while editing filters.

No change to official scoring, authentication, backend contracts or event lifecycle. No production writes or deployment.

## Changed code and tests

- [frontend/tailwind.config.ts](../../frontend/tailwind.config.ts)
- [frontend/src/app/globals.css](../../frontend/src/app/globals.css)
- [frontend/src/components/Sidebar.tsx](../../frontend/src/components/Sidebar.tsx)
- [frontend/src/components/ConfirmationDialog.tsx](../../frontend/src/components/ConfirmationDialog.tsx)
- [frontend/src/app/login/page.tsx](../../frontend/src/app/login/page.tsx)
- [frontend/src/app/organizer/layout.tsx](../../frontend/src/app/organizer/layout.tsx)
- [frontend/src/app/organizer/setup/RosterControls.tsx](../../frontend/src/app/organizer/setup/RosterControls.tsx)
- [frontend/src/app/organizer/setup/page.tsx](../../frontend/src/app/organizer/setup/page.tsx)
- [frontend/src/app/organizer/judges/page.tsx](../../frontend/src/app/organizer/judges/page.tsx)
- [frontend/src/app/organizer/leaderboard/page.tsx](../../frontend/src/app/organizer/leaderboard/page.tsx)
- [frontend/src/app/organizer/certificates/page.tsx](../../frontend/src/app/organizer/certificates/page.tsx)
- [frontend/src/app/organizer/history/page.tsx](../../frontend/src/app/organizer/history/page.tsx)
- [frontend/test/auth.test.cjs](../../frontend/test/auth.test.cjs)
- [frontend/test/certificates.test.cjs](../../frontend/test/certificates.test.cjs)
- [frontend/test/simulation.test.cjs](../../frontend/test/simulation.test.cjs)
- [frontend/test/viewports.cjs](../../frontend/test/viewports.cjs)

See [progress and verification](PROGRESS.md) for results.
