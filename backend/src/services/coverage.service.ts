import { Team, activeNames } from '../models/Team.js';
import { Evaluation } from '../models/Evaluation.js';
import { MentorNote } from '../models/MentorNote.js';
import { Judge } from '../models/Judge.js';
import { teamMetadata } from '../../../packages/shared/src/teamMetadata.js';
import { loadEventContext, groupBy, type EventContext } from './eventContext.service.js';
import { ApiError } from '../middleware/auth.js';
import { getRounds } from './rounds.service.js';
import { evaluationTotal } from './scoring.service.js';

// The organizer inspector needs score totals, never private comments or audio.
export async function liveFloor(hackathonId: string, event: Parameters<typeof getRounds>[0] & { activeRound?: number; targetJudgeCount?: number }, round = event.activeRound ?? 1) {
  const rounds = getRounds(event);
  const rubric = rounds.find(r => r.roundNumber === round);
  if (!rubric) throw new ApiError(400, 'Choose a round in this event.');
  const target = typeof event.targetJudgeCount === 'number' && Number.isInteger(event.targetJudgeCount) && event.targetJudgeCount > 0 ? event.targetJudgeCount : 1;
  const [teams, people, scores, notes] = await Promise.all([
    Team.find({ hackathonId, archivedAt: null }).select('name tableNumber teamCode members participants leaderName').lean(),
    Judge.find({ hackathonId }).select('name email role verified revokedAt checkedInAt').sort({ name: 1 }).lean(),
    Evaluation.find({ hackathonId }).select('teamId judgeId roundNumber scores updatedAt').lean(),
    MentorNote.find({ hackathonId, roundNumber: round }).select('teamId mentorId updatedAt').lean(),
  ]);
  const names = new Map(people.map(p => [String(p._id), p.name]));
  const active = new Set(teams.map(t => String(t._id)));
  const work = new Map<string, Set<string>>();
  const last = new Map<string, number>();
  function record(id: string, team: string, at: Date) {
    const seen = work.get(id) ?? new Set<string>();
    seen.add(team);
    work.set(id, seen);
    last.set(id, Math.max(last.get(id) ?? 0, at?.getTime() || 0));
  }
  for (const note of notes) if (active.has(String(note.teamId))) record(String(note.mentorId), String(note.teamId), note.updatedAt);
  const byTeam = groupBy(scores, s => String(s.teamId));
  const incomplete = new Set<number>();
  const tables = teams.map(team => {
    const teamId = String(team._id);
    const submitted = new Map<number, Set<string>>();
    const judges = new Map<string, { name: string; at: string | null; score: number | null }>();
    for (const score of byTeam.get(teamId) ?? []) {
      const number = score.roundNumber ?? 1;
      const id = String(score.judgeId);
      const ids = submitted.get(number) ?? new Set<string>();
      ids.add(id);
      submitted.set(number, ids);
      if (number !== round) continue;
      record(id, teamId, score.updatedAt);
      judges.set(id, { name: names.get(id) ?? 'Former judge', at: score.updatedAt?.toJSON() ?? null, score: evaluationTotal(score.scores, rubric) });
    }
    for (const r of rounds) if ((submitted.get(r.roundNumber)?.size ?? 0) < target) incomplete.add(r.roundNumber);
    const visits = [...judges.values()].sort((a,b) => (a.at ?? '').localeCompare(b.at ?? ''));
    const evaluations = visits.map(j => ({ judgeName: j.name, timestamp: j.at, score: j.score }));
    return { teamId, teamCode: team.teamCode, name: team.name, teamName: team.name, tableNumber: team.tableNumber,
      members: activeNames(team), judges: visits, judgeCount: judges.size, judgedCount: judges.size, evaluations,
      status: judges.size >= target ? 'done' : judges.size ? 'in_progress' : 'waiting', lastUpdatedAt: visits.at(-1)?.at ?? null };
  });
  const recentActivity = tables.flatMap(t => t.evaluations.map((e,i) => ({
    timestamp: e.timestamp, judgeName: e.judgeName, teamId: t.teamId, teamName: t.name, tableNumber: t.tableNumber, judgedCount: i + 1,
  }))).filter(e => e.timestamp).sort((a,b) => b.timestamp!.localeCompare(a.timestamp!)).slice(0,4);
  const staff = people.filter(p => p.verified && !p.revokedAt).map(p => {
    const id = String(p._id);
    const count = work.get(id)?.size ?? 0;
    const time = Math.max(last.get(id) ?? 0, p.checkedInAt?.getTime() || 0);
    return { id, name: p.name, email: p.email ?? '', role: p.role ?? 'judge', count, tablesScoredCount: count,
      lastActiveAt: time ? new Date(time).toISOString() : null };
  });
  const needsJudge = tables.filter(t => !t.judgeCount).length;
  const completed = tables.filter(t => t.judgeCount >= target).length;
  const incompleteRounds = rounds.map(r => r.roundNumber).filter(n => incomplete.has(n));
  const ready = teams.length > 0 && rounds.length > 0 && !incompleteRounds.length;
  const summary = { totalTables: tables.length, waiting: needsJudge, completed, inProgress: tables.length - needsJudge - completed };
  return { tables, staff, staffPulse: staff, recentActivity, activeRound: event.activeRound ?? 1, roundNumber: round, rounds,
    ready, incompleteRounds, summary, ...summary, needsJudge, targetJudgesPerTeam: target };
}

export async function floorCoverage(hackathonId: string, roundNumber: number | 'all', preloaded?: EventContext) {
  const { event, teams, staff, evaluations: allEvaluations, notes: allNotes } = preloaded ?? await loadEventContext(hackathonId);
  const rounds = getRounds(event);
  if (roundNumber !== 'all' && !rounds.some((r) => r.roundNumber === roundNumber)) throw new ApiError(400, 'Round does not exist');
  const teamIds = new Set(teams.map((t) => t._id.toString()));
  const staffMap = new Map(staff.map((s) => [s.id, s]));
  const roundMap = new Map(rounds.map((r) => [r.roundNumber, r]));
  const evaluations = allEvaluations.filter((e) => (roundNumber === 'all' || (e.roundNumber ?? 1) === roundNumber) && teamIds.has(e.teamId.toString()));
  const notes = allNotes.filter((n) => roundNumber === 'all' || n.roundNumber === roundNumber);
  const byTeam = groupBy(evaluations, (e) => e.teamId.toString());
  const byJudge = groupBy(evaluations, (e) => e.judgeId.toString());
  const notesByTeam = groupBy(notes, (n) => n.teamId.toString());
  const teamCoverage = teams.map((team) => {
    const rows = byTeam.get(team._id.toString()) ?? [];
    const judges = [...new Set(rows.map((e) => e.judgeId.toString()))];
    const checks = rounds.filter(r => roundNumber === 'all' || r.roundNumber === roundNumber).map(r => {
      const assigned = staff.filter(s => s.verified && !s.revokedAt && s.role !== 'mentor'
        && (!s.assignedTeams?.length || s.assignedTeams.includes(team._id.toString()))
        && (!s.assignedRounds?.length || s.assignedRounds.includes(r.roundNumber)));
      const submitted = new Set(rows.filter(e => (e.roundNumber ?? 1) === r.roundNumber).map(e => String(e.judgeId)));
      return { round: r.roundNumber, submitted: submitted.size, assigned: assigned.length,
        pending: assigned.filter(s => !submitted.has(s.id)).map(s => s.name) };
    });
    return { checks, teamCode:team.teamCode, ...teamMetadata(team), teamId: team._id.toString(), name: team.name, tableNumber: team.tableNumber, judgeCount: judges.length,
      judgeNames: judges.map((id) => staffMap.get(id)?.name ?? 'Former judge'),
      mentorNoteCount: (notesByTeam.get(team._id.toString())?.length ?? 0),
      isUnderJudged: checks.some(c => c.submitted < (event.targetJudgeCount ?? 1)) };
  });
  const judgeCoverage = staff.filter((s) => (s.role ?? 'judge') === 'judge').map((judge) => {
    const rows = byJudge.get(judge.id) ?? [];
    const scores = rows.flatMap((e) => {
      const round = roundMap.get(e.roundNumber ?? 1);
      const score = round ? evaluationTotal(e.scores, round) : null;
      return score === null ? [] : [score];
    });
    return { judgeId: judge.id, name: judge.name, verified: judge.verified, evaluationCount: rows.length, evaluatedCount: new Set(rows.map((e) => e.teamId.toString())).size, teamCount: new Set(rows.map((e) => e.teamId.toString())).size,
      roundsCovered: [...new Set(rows.map((e) => e.roundNumber ?? 1))].sort(), averageRawScore: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null };
  });
  const judgedTeams = teamCoverage.filter((t) => t.judgeCount > 0).length;
  return { roundNumber, targetJudgeCount: event.targetJudgeCount ?? 1, teamCoverage, judgeCoverage,
    summary: { fullyEvaluated: teamCoverage.filter(t => !t.isUnderJudged).length, totalTeams: teams.length, judgedTeams, unjudgedTeams: teams.length - judgedTeams, totalEvaluations: evaluations.length,
      totalJudges: staff.filter((s) => (s.role ?? 'judge') === 'judge' && s.verified && !s.revokedAt).length,
      totalMentors: staff.filter((s) => s.role === 'mentor' && s.verified && !s.revokedAt).length } };
}
