import { loadEventContext, groupBy, type EventContext } from './eventContext.service.js';
import { ApiError } from '../middleware/auth.js';
import { getRounds } from './rounds.service.js';
import { evaluationTotal } from './scoring.service.js';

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
    return { teamId: team._id.toString(), name: team.name, tableNumber: team.tableNumber, judgeCount: judges.length,
      judgeNames: judges.map((id) => staffMap.get(id)?.name ?? 'Former judge'),
      mentorNoteCount: (notesByTeam.get(team._id.toString())?.length ?? 0),
      isUnderJudged: judges.length < (event.targetJudgeCount ?? 1) };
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
    summary: { totalTeams: teams.length, judgedTeams, unjudgedTeams: teams.length - judgedTeams, totalEvaluations: evaluations.length,
      totalJudges: staff.filter((s) => (s.role ?? 'judge') === 'judge' && s.verified && !s.revokedAt).length,
      totalMentors: staff.filter((s) => s.role === 'mentor' && s.verified && !s.revokedAt).length } };
}
