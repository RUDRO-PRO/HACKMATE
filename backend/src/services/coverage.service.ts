import { teamMetadata } from '../../../packages/shared/src/teamMetadata.js';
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
    const checks = rounds.filter(r => roundNumber === 'all' || r.roundNumber === roundNumber).map(r => {
      const assigned = staff.filter(s => s.verified && !s.revokedAt && s.role !== 'mentor'
        && (!s.assignedTeams.length || s.assignedTeams.includes(team._id.toString()))
        && (!s.assignedRounds.length || s.assignedRounds.includes(r.roundNumber)));
      const submitted = new Set(rows.filter(e => (e.roundNumber ?? 1) === r.roundNumber).map(e => String(e.judgeId)));
      return { round: r.roundNumber, submitted: submitted.size, assigned: assigned.length,
        pending: assigned.filter(s => !submitted.has(s.id)).map(s => s.name) };
    });
    return { checks, teamCode:team.teamCode, ...(!rows.length ? teamMetadata(team) : {}), teamId: team._id.toString(), name: team.name, tableNumber: team.tableNumber, judgeCount: judges.length,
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
