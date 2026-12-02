import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { Judge } from '../models/Judge.js';
import { Evaluation } from '../models/Evaluation.js';
import { MentorNote } from '../models/MentorNote.js';
import { ApiError } from '../middleware/auth.js';
import { getRounds } from './rounds.service.js';
import { evaluationTotal } from './scoring.service.js';

export async function floorCoverage(hackathonId: string, roundNumber: number | 'all') {
  const [event, teams, staff, allEvaluations, allNotes] = await Promise.all([
    Hackathon.findById(hackathonId), Team.find({ hackathonId }), Judge.find({ hackathonId }),
    Evaluation.find({ hackathonId }).lean(), MentorNote.find({ hackathonId }).lean(),
  ]);
  if (!event) throw new ApiError(404, 'Hackathon not found');
  const rounds = getRounds(event);
  if (roundNumber !== 'all' && !rounds.some((r) => r.roundNumber === roundNumber)) throw new ApiError(400, 'Round does not exist');
  const evaluations = allEvaluations.filter((e) => (roundNumber === 'all' || (e.roundNumber ?? 1) === roundNumber) && teams.some((t) => t._id.equals(e.teamId)));
  const notes = allNotes.filter((n) => roundNumber === 'all' || n.roundNumber === roundNumber);
  const teamCoverage = teams.map((team) => {
    const rows = evaluations.filter((e) => e.teamId.equals(team._id));
    const judges = [...new Set(rows.map((e) => e.judgeId.toString()))];
    return { teamId: team.id, name: team.name, tableNumber: team.tableNumber, judgeCount: judges.length,
      judgeNames: judges.map((id) => staff.find((s) => s.id === id)?.name ?? 'Former judge'),
      mentorNoteCount: notes.filter((n) => n.teamId.equals(team._id)).length,
      isUnderJudged: judges.length < (event.targetJudgeCount ?? 1) };
  });
  const judgeCoverage = staff.filter((s) => (s.role ?? 'judge') === 'judge').map((judge) => {
    const rows = evaluations.filter((e) => e.judgeId.equals(judge._id));
    const scores = rows.flatMap((e) => {
      const round = rounds.find((r) => r.roundNumber === (e.roundNumber ?? 1));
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
