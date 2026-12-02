# Part 1 backend contract

All endpoints return `{ success: true, data: ... }`; errors return `{ success: false, error: { message, issues? } }`. Send JSON with `Content-Type: application/json`. Protected endpoints require `Authorization: Bearer <token>`. IDs are MongoDB ID strings. Dates are ISO strings. No frontend changes are included in Part 1.

## Event configuration and lifecycle

Organizer prefix: `/api/organizer`.

| Method and path | Request | `data` |
| --- | --- | --- |
| `POST /hackathons` | `{ name, date, rounds?, rubric?, status?: "draft"|"live", targetJudgeCount?: 1..100, normalizationEnabled?, autoEmailAt? }` | Event |
| `GET /hackathons` | — | `{ hackathons: Event[], emailEnabled }` |
| `GET /hackathons/:id/overview` | — | Existing overview, with expanded `hackathon: Event` |
| `PATCH /hackathons/:id/rounds` | `{ rounds, targetJudgeCount? }` | `{ id, rounds, activeRound, rubric, targetJudgeCount }` |
| `PATCH /hackathons/:id/active-round` | `{ activeRound: 1..5 }` | `{ id, activeRound, rounds }` |
| `PATCH /hackathons/:id/go-live` | `{}` | Event; draft → live |
| `PATCH /hackathons/:id/publish-results` | `{}` | `{ id, status: "published" }`; live → published |

`/open` and `/publish` remain aliases for go-live and publish-results. Creating directly as live remains supported for legacy clients; new UIs should create draft, configure it, then go live. Published events cannot accept scores, notes, imports, invitations or round switches. Result publication generates/preserves private scorecard snapshots and keeps the existing scheduled-email behavior. Discovery/login allow live and published events; draft events are not discoverable.

Round input:

```json
{
  "roundNumber": 1,
  "name": "Pitch round",
  "criteria": [
    { "id": "pitch", "name": "Pitching", "maxScore": 25 },
    { "id": "tech", "name": "Technology", "maxScore": 75 }
  ],
  "weight": 1
}
```

Use 1–5 rounds ordered and numbered consecutively from 1; each has 1–50 unique criterion IDs. Each maximum is positive and at most 100000; custom positive totals are supported. The server adds `totalMaxScore` and derives `isActive` from `activeRound` (an optional input `isActive` is not authoritative). Weight defaults to 1 and must be positive. Round replacement is draft-only and prohibited when saved evaluations exist. Switching an active round is allowed in draft/live, including reopening a prior round; only that round accepts edits. `rubric` always mirrors Round 1 as `{ id, label, maxScore }[]`. Legacy rubric-only creation still requires a total of 100. If both fields are supplied, rounds are authoritative.

Event adds `rounds`, `activeRound` (default 1), and `targetJudgeCount` (default 1) to the existing fields. Old documents without rounds expose an active Round 1 synthesized from their rubric.

## Flexible team imports

`POST /api/organizer/hackathons/:id/teams/bulk` accepts any of:

- Raw `text/csv` or `application/csv`.
- JSON `{ csv: "...", columnMapping?: { canonicalField: "source header" } }`.
- JSON `{ rows: [sourceRowObjects], columnMapping?: { canonicalField: "source header" } }`.
- Legacy `{ teams: [canonicalTeamObjects] }` or a bare array.

Each `columnMapping` entry names a source header. An omitted key uses automatic aliases. Set an optional key to `null` to skip that field even if a matching header exists. Header matching ignores case, spaces, underscores and hyphens. If several headers match, specify the source header or explicitly skip the field.

| Canonical field | Aliases |
| --- | --- |
| `name` (required) | name, team, teamname, team_name, squad |
| `tableNumber` (required) | tablenumber, table, table_no, room, roomnumber, room_table, location, desk, booth |
| `leaderEmail` (required) | leaderemail, leader_email, email, teamemail, contact |
| `leaderName` | leadername, leader, contactname |
| `members` | members, teammembers |
| `projectTitle` | projecttitle, project, projectname |
| `problemStatement` | problem statement, problem_statement, problem, ps, challenge, statement, theme description |
| `track` | track, category |
| `githubUrl` | githuburl, github, repository, repo |
| `liveUrl` | liveurl, demo, demourl, website |

`tableNumber` is a trimmed 1–60 character string, e.g. `Room-204 / T-12`, `Lab-B / 05`, `T-01`, `12`. Numeric JSON values are converted to strings. Uniqueness uses a lowercase internal `tableKey` scoped to hackathon, enforced by a unique database index, including concurrent imports. `members` accepts a string split on `;` or `|`, or a string array; empty entries are removed. Unknown metadata columns are ignored. BOM, CRLF, quoted/multiline cells, blank lines and empty optional values are supported. Limits remain 1–500 teams and a 1 MB CSV/request limit.

Import returns each team's ID, name, table, team code, PIN, QR payload and supplied optional fields. The saved roster, leaderboard and published scorecard include only nonblank team metadata. Both judge bundle versions include a supplied problem statement. Bundle v2 also includes submitted member and leader names. Missing columns, blank cells and empty member lists leave the corresponding fields unset in MongoDB and omitted from JSON.

## Staff invitations and activity

| Organizer endpoint | Request/query | `data` |
| --- | --- | --- |
| `POST /hackathons/:id/staff` | `{ name, email, role?: "judge"|"mentor", track?, expertise?: string[] }` | `{ id, hackathonId, name, email, role, track, expertise, verified, pin, emailStatus }` |
| `GET /hackathons/:id/staff` | `?role=judge|mentor` (optional) | Staff statistics array |
| `DELETE /hackathons/:id/staff/:staffId` | — | `{ id, revoked: true }` |
| `GET /hackathons/:id/mentor-notes` | Optional `roundNumber`, `teamId`, `mentorId` | MentorNote array |

`/judges` aliases staff creation/listing, and `/judges/:staffId` aliases revocation. `/judges` lists judges by default; `/staff` lists both roles by default. Both allow `?role=`. Role defaults to judge. One invitation exists per `(hackathonId, normalizedEmail, role)`, so one email may hold both roles. SMTP sends the invitation when configured; `emailStatus` is `sent`, `failed` or `disabled`. A delivery failure does not undo an invitation; the PIN is returned for manual delivery.

Staff statistics: `{ id, hackathonId, name, email, role, track, expertise, verified, revokedAt, totalTeams, evaluationCount, rounds: [{ roundNumber, count, teamCount }], lastActivityAt, lastSyncedAt }`. `totalTeams` counts distinct teams; `evaluationCount` counts evaluations or mentor check-ins. Both activity timestamps are nullable. Revoked staff remain visible for audit/history. Revocation blocks existing tokens immediately; re-invitation rotates the PIN without restoring old tokens. Historical scores/notes are retained.

## Email-first discovery and login

- `POST /api/judge/discover` with `{ email, role? }` returns `[{ hackathonId, hackathonName, eventDate, status, activeRound, role, staffName }]`. Returns `[]` for no accessible events. No PINs or other participants' emails are returned.
- `POST /api/judge/login` with `{ email, hackathonId, pin, role? }` returns `{ token, staff, judge }`, where `staff` and legacy `judge` contain `{ id, hackathonId, name, email, role, verified }`. Role is optional; the PIN identifies the invitation. Supply role when the user has both roles.
- Existing `POST /api/auth/judge/login` remains supported with the same shape, including the legacy request without role.

JWTs retain `sub` and `hackathonId`, and include `judgeId`, `role`, `name`, `email`, `staffVersion` and standard expiration/issuer/audience claims. Judge and mentor endpoints recheck active invitation and token version on every request. Old judge tokens without the new claims remain valid until expiry or revocation. Authentication endpoints share the existing per-IP rate limit.

`GET /api/judge/hackathon-bundle?version=2` works for judges and mentors and returns `{ hackathon, teams }`. Its rubric matches the active round, and `rounds`/`activeRound` are included. Locations are always strings. The default version preserves the Round 1 rubric and numeric values for numeric locations for existing mobile bundles. Existing mobile builds cannot parse new alphanumeric labels and need the Part 2 string-location update; do not use those labels with an unupgraded mobile build.

## Evaluations and mentor notes

Judge-only `POST /api/judge/evaluations/sync` accepts `{ evaluations: [...] }` or a bare array. Each entry:

```json
{
  "teamId": "<id>",
  "roundNumber": 1,
  "scores": { "pitch": 20, "tech": null },
  "quickTags": [],
  "rawComment": "Clear pitch",
  "voiceAudioUrl": "",
  "clientUpdatedAt": "2026-12-02T10:00:00.000Z"
}
```

At least one criterion must have a numeric score. Omitted/null criteria are unscored; unknown IDs and values outside `[0, criterion.maxScore]` fail validation. Optional feedback fields retain their existing defaults and chip vocabulary. Only the active round of a live event accepts scores. `roundNumber` defaults to **1**, not the currently active round: this prevents offline legacy submissions from entering the wrong round. New UIs must persist the round number with queued scores. Entries replace that judge's complete score map for that team/round; this is not a merge/patch. Newer `clientUpdatedAt` wins; older/equal updates do not overwrite. The entire batch is transactional.

Returns `[{ teamId, roundNumber, clientUpdatedAt, status: "synced"|"ignored" }]`. Existing GridFS audio upload/read endpoints remain judge-only and retain their ownership checks.

`GET /api/judge/my-evaluations?roundNumber=1` returns the caller's evaluations, newest first (omit query for all rounds): `[{ id, serialNumber, teamId, teamName, tableNumber, roundNumber, scores, scoreGiven, quickTags, note, rawComment, voiceAudioUrl, clientUpdatedAt, updatedAt }]`. `scoreGiven` is the 0–100 percentage across criteria that judge scored.

Mentor-only `POST /api/judge/mentor-notes` accepts `{ teamId, roundNumber?: 1, checkpointStatus: "on_track"|"needs_help"|"blocked", note?: string, suggestions?: string[] }`. It appends a check-in and returns the saved MentorNote. `GET /api/judge/my-mentor-notes?roundNumber=1` lists the caller's check-ins (omit query for all rounds). MentorNote fields are `{ _id, hackathonId, teamId, mentorId, mentorName, roundNumber, checkpointStatus, note, suggestions, createdAt, updatedAt }`. Notes never enter scoring or AI judge observations.

## Leaderboard and coverage

`GET /api/organizer/hackathons/:id/leaderboard?roundNumber=1|2|3|4|5|all&ranking=raw|zscore|legacy&limit=50` returns:

```text
{
  leaderboard: [{ teamId, name, teamCode, tableNumber, rank,
    rawAvgScore, normalizedScore, zScore, evaluationCount,
    categoryScores, roundScores, feedbackStatus }],
  roundNumber, targetJudgeCount,
  teamCoverage: [{ teamId, name, tableNumber, judgeCount, judgeNames,
    mentorNoteCount, isUnderJudged }],
  judgeCoverage: [{ judgeId, name, verified, evaluatedCount, teamCount,
    evaluationCount, roundsCovered, averageRawScore }],
  summary: { totalTeams, judgedTeams, unjudgedTeams, totalEvaluations,
    totalJudges, totalMentors }
}
```

`GET /.../:id/coverage` returns that object too; round defaults to `all`. Coverage is never truncated by leaderboard limit. Limit is 1–500, default 50. Judge names are organizer-only. Counts filter to the requested round; `all` uses distinct judges/teams across rounds. `evaluatedCount`/`teamCount` are distinct teams, `evaluationCount` counts team-round evaluations. Staff totals count active invitations; historical activity from revoked staff remains included. Under-judged means distinct judge count is below the target (default 1). Mentor-only visits never mark a team judged.

For backward compatibility, omitting `roundNumber` on `/leaderboard` leaves `data` as the legacy leaderboard array; coverage fields are also available beside `data` in the response envelope. New clients should supply `roundNumber` explicitly. Unjudged teams appear in coverage always and in the leaderboard once results are published.

Scoring rules:

1. Each criterion is averaged over only the judges who supplied a numeric score for it. `roundScore` is the sum of these criterion averages in native points. `coveredMaxScore` is the sum of maxima for observed criteria; `rawAvgScore = roundScore / coveredMaxScore * 100`. No observations means no score, represented by zero plus `evaluationCount: 0` for legacy compatibility.
2. Z-scores use each judge's coverage-normalized evaluation percentages **within each round**. Fewer than 3 observations or zero variance uses raw-score fallback. Eligible z-scores map to 0–100 using that round's observed min/max. The adjustment shifts the judge's scored criteria proportionally to their maxima, clamped to each criterion's bounds; unscored criteria remain absent. Criterion contributions are then averaged using the same coverage rules.
3. Overall scores average the covered rounds' 0–100 scores with configured weights (default equal weights), excluding rounds without evaluations for that team. This accommodates custom round totals. `roundScores` exposes `{ roundNumber, weight, totalMaxScore, coveredMaxScore, roundScore, rawAvgScore, normalizedScore, zScore, evaluationCount, normalizationFallbackCount, categoryScores, criterionJudgeCounts }` plus teamId.
4. Multi-round `categoryScores` keys use `r1_pitch`, `r2_demo`, etc.; a single selected round keeps original IDs. Missing criteria are omitted from report comparisons as well. `ranking=legacy` honors event `normalizationEnabled`; raw/zscore override ranking for that request. Private reports always use the event's configured ranking policy and all rounds.

## Schema and deployment compatibility

- Team: string location, hidden lowercase `tableKey`, `members: string[]`, `track`; unique `(hackathonId, tableKey)`. Team IDs, PIN hashes and encrypted PINs are unchanged.
- Hackathon: rounds, activeRound, targetJudgeCount; Round 1 rubric mirror and legacy fallback.
- Judge collection doubles as staff: role (legacy default judge), track, expertise, revokedAt, authVersion, activityRevision; unique `(hackathonId, email, role)`.
- Evaluation: roundNumber (legacy default 1), nullable/omitted scores; unique `(hackathonId, teamId, judgeId, roundNumber)`.
- New MentorNote collection, separate from Evaluation. Multiple check-ins per mentor/team/round are allowed.
- Existing TeamReport, private login, AI provider/GitHub audit integrations, audio storage and email scheduling remain in place.

Startup runs an idempotent migration **before accepting traffic**: numeric table values become strings, legacy member strings become arrays, missing staff roles/round numbers are backfilled, replacement unique indexes are built, then only the known obsolete indexes are removed. Case-insensitive table collisions stop startup with an actionable error before team changes. Stop old API writers while deploying this schema/index change; use a maintenance window rather than mixed-version rolling writes. Migration never resets credentials or deletes scores. MongoDB replica-set/Atlas transactions remain required for writes.

Run `npm run build` and `npm test` inside `apps/api`. Tests automatically provision a disposable MongoDB replica set; first run may download the test binary. `TEST_MONGO_URI` can point to an existing test replica set. No production database, SMTP, or external AI calls are used by the default test run.
