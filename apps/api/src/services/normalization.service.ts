import { createHash } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { Evaluation } from '../models/Evaluation.js';

export const feedbackSchema = z.object({
  workedWell: z.array(z.string().max(2000)).max(20),
  marksCut: z.array(z.string().max(2000)).max(20),
  nextSteps: z.array(z.string().max(2000)).max(20),
  winningGapSummary: z.string().max(4000),
}).strict();
export type Feedback = z.infer<typeof feedbackSchema>;
export const gapSchema = z.record(z.string(), z.object({
  label: z.string(), maxScore: z.number(), teamScore: z.number(), topThreeAverage: z.number(), gap: z.number(),
}).strict());
export type WinnerGap = z.infer<typeof gapSchema>;
export const reportEnvelopeSchema = z.object({
  version: z.literal(1), sourceHash: z.string(), totalTeams: z.number().int().nonnegative(),
  evaluationCount: z.number().int().nonnegative(), normalizationFallbackCount: z.number().int().nonnegative(),
  categoryScores: z.record(z.string(), z.number()), winnerGap: gapSchema,
  feedback: feedbackSchema, feedbackStatus: z.enum(['generated', 'fallback']),
}).strict();
export type ReportEnvelope = z.infer<typeof reportEnvelopeSchema>;

export function readReportEnvelope(value: string): ReportEnvelope | null {
  try { const result = reportEnvelopeSchema.safeParse(JSON.parse(value)); return result.success ? result.data : null; }
  catch { return null; }
}

export function fallbackFeedback(gap: WinnerGap, hasEvaluations: boolean): Feedback {
  const biggest = Object.values(gap).sort((a, b) => b.gap - a.gap)[0];
  return {
    workedWell: [], marksCut: [],
    nextSteps: [hasEvaluations ? 'Review the category scores with your team; AI feedback is not available yet.' : 'No evaluation was submitted for this team. Contact the organizer.'],
    winningGapSummary: biggest && biggest.gap > 0 ? `The largest gap to the anonymized top-three average is ${biggest.gap.toFixed(2)} points in ${biggest.label}.` : 'No positive category gap to the available top-three average was recorded.',
  };
}

export async function normalizeHackathon(id: string, session?: mongoose.ClientSession) {
  const event = await Hackathon.findById(id).select('+revision').session(session ?? null);
  if (!event) throw new ApiError(404, 'Hackathon not found');
  const teams = await Team.find({ hackathonId: id }).sort({ _id: 1 }).session(session ?? null).lean();
  const evaluations = await Evaluation.find({ hackathonId: id }).sort({ _id: 1 }).session(session ?? null).lean();
  const teamIds = new Set(teams.map((team) => team._id.toString()));
  const valid = evaluations.filter((evaluation) => teamIds.has(evaluation.teamId.toString()));
  const totals = valid.map((evaluation) => ({ evaluation, total: event.rubric.reduce((sum, item) => sum + (evaluation.scores[item.id] ?? 0), 0) }));
  const judgeStats = new Map<string, { mean: number; varianceSum: number; count: number }>();
  for (const { evaluation, total } of totals) {
    const key = evaluation.judgeId.toString();
    const stats = judgeStats.get(key) ?? { mean: 0, varianceSum: 0, count: 0 };
    stats.count++;
    const delta = total - stats.mean;
    stats.mean += delta / stats.count;
    stats.varianceSum += delta * (total - stats.mean);
    judgeStats.set(key, stats);
  }
  const standardized = totals.map(({ evaluation, total }) => {
    const stats = judgeStats.get(evaluation.judgeId.toString())!;
    const deviation = Math.sqrt(Math.max(0, stats.varianceSum / stats.count));
    return { evaluation, total, z: stats.count >= 3 && deviation > 0 ? (total - stats.mean) / deviation : null };
  });
  const eligible = standardized.flatMap((row) => row.z === null ? [] : [row.z]);
  const minimum = eligible.reduce((min, value) => Math.min(min, value), Infinity);
  const maximum = eligible.reduce((max, value) => Math.max(max, value), -Infinity);
  const ranked = teams.map((team) => {
    const rows = standardized.filter((row) => row.evaluation.teamId.toString() === team._id.toString());
    const count = rows.length;
    const rawAvgScore = rows.reduce((sum, row) => sum + row.total, 0) / (count || 1);
    const normalizedScore = rows.reduce((sum, row) => sum + (row.z === null || maximum === minimum ? row.total : (row.z - minimum) / (maximum - minimum) * 100), 0) / (count || 1);
    const zValues = rows.flatMap((row) => row.z === null ? [] : [row.z]);
    return {
      teamId: team._id.toString(), teamCode: team.teamCode, name: team.name, tableNumber: team.tableNumber,
      githubUrl: team.githubUrl, liveUrl: team.liveUrl,
      rawAvgScore, normalizedScore: Math.min(100, Math.max(0, normalizedScore)),
      zScore: zValues.reduce((sum, value) => sum + value, 0) / (zValues.length || 1),
      evaluationCount: count, normalizationFallbackCount: count - zValues.length,
      categoryScores: Object.fromEntries(event.rubric.map((item) => [item.id, rows.reduce((sum, row) => sum + (row.evaluation.scores[item.id] ?? 0), 0) / (count || 1)])),
    };
  }).sort((a, b) => Number(b.evaluationCount > 0) - Number(a.evaluationCount > 0)
    || (event.normalizationEnabled ? b.normalizedScore - a.normalizedScore : b.rawAvgScore - a.rawAvgScore)
    || a.teamCode.localeCompare(b.teamCode));
  const winners = ranked.filter((team) => team.evaluationCount > 0).slice(0, 3);
  const sourceHash = createHash('sha256').update(JSON.stringify({
    rubric: event.rubric, normalizationEnabled: event.normalizationEnabled,
    teams: teams.map((team) => [team._id, team.teamCode, team.githubUrl, team.liveUrl]),
    evaluations: valid.map((evaluation) => [evaluation._id, evaluation.scores, evaluation.quickTags, evaluation.rawComment, evaluation.voiceAudioUrl, evaluation.clientUpdatedAt]),
  })).digest('hex');
  const reports = ranked.map((team, index) => {
    const winnerGap: WinnerGap = Object.fromEntries(event.rubric.map((item) => {
      const topThreeAverage = winners.reduce((sum, winner) => sum + (winner.categoryScores[item.id] ?? 0), 0) / (winners.length || 1);
      const teamScore = team.categoryScores[item.id] ?? 0;
      return [item.id, { label: item.label, maxScore: item.maxScore, teamScore, topThreeAverage, gap: Math.max(0, topThreeAverage - teamScore) }];
    }));
    return { ...team, rank: index + 1, totalTeams: teams.length,
      percentile: !team.evaluationCount ? 0 : teams.length === 1 ? 100 : (teams.length - index - 1) / Math.max(1, teams.length - 1) * 100,
      winnerGap, winnerGapTotal: Object.values(winnerGap).reduce((sum, category) => sum + category.gap, 0),
    };
  });
  return { event, sourceHash, reports, evaluations: valid };
}

export type NormalizedTeam = Awaited<ReturnType<typeof normalizeHackathon>>['reports'][number];
export function makeEnvelope(team: NormalizedTeam, sourceHash: string, feedback = fallbackFeedback(team.winnerGap, team.evaluationCount > 0), feedbackStatus: 'generated' | 'fallback' = 'fallback'): ReportEnvelope {
  return { version: 1, sourceHash, totalTeams: team.totalTeams, evaluationCount: team.evaluationCount,
    normalizationFallbackCount: team.normalizationFallbackCount, categoryScores: team.categoryScores, winnerGap: team.winnerGap, feedback, feedbackStatus };
}
