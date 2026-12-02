import { createHash } from 'node:crypto';
import { teamMetadata } from '../../../../packages/shared/src/teamMetadata.js';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ApiError } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { getRounds } from './rounds.service.js';
import { aggregateScores } from './scoring.service.js';
import { groupBy, type EventContext } from './eventContext.service.js';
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
  version: z.union([z.literal(1), z.literal(2)]), sourceHash: z.string(), totalTeams: z.number().int().nonnegative(),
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

export function teamSourceHash(event: EventContext['event'], team: EventContext['teams'][number], evaluations: EventContext['evaluations']): string {
  return createHash('sha256').update(JSON.stringify({
    rounds: getRounds(event).map(({ isActive: _active, ...round }) => round),
    normalizationEnabled: event.normalizationEnabled,
    team: [team._id, team.teamCode, team.githubUrl, team.liveUrl, team.projectTitle, team.problemStatement],
    evaluations: [...evaluations].sort((a, b) => a._id.toString().localeCompare(b._id.toString())).map((e) => [e._id, e.judgeId, e.roundNumber ?? 1, Object.entries(e.scores).sort(([a], [b]) => a.localeCompare(b)), e.quickTags, e.rawComment, e.voiceAudioUrl, e.clientUpdatedAt]),
  })).digest('hex');
}

export async function normalizeHackathon(id: string, session?: mongoose.ClientSession, roundNumber: number | 'all' = 'all', preloaded?: Pick<EventContext, 'event' | 'teams' | 'evaluations'>) {
  const event = preloaded?.event ?? await Hackathon.findById(id).select('+revision').session(session ?? null);
  if (!event) throw new ApiError(404, 'Hackathon not found');
  const teams = preloaded?.teams ?? await Team.find({ hackathonId: id }).sort({ _id: 1 }).session(session ?? null).lean();
  const evaluations = preloaded?.evaluations ?? await Evaluation.find({ hackathonId: id }).sort({ _id: 1 }).session(session ?? null).lean();
  const teamIds = new Set(teams.map((team) => team._id.toString()));
  const valid = evaluations.filter((evaluation) => teamIds.has(evaluation.teamId.toString()));
  const allRounds = getRounds(event);
  const rounds = roundNumber === 'all' ? allRounds : allRounds.filter((r) => r.roundNumber === roundNumber);
  if (!rounds.length) throw new ApiError(400, 'Round does not exist');
  const selected = valid.filter((e) => rounds.some((r) => r.roundNumber === (e.roundNumber ?? 1)));
  const aggregates = aggregateScores(teams.map((t) => t._id.toString()), rounds, selected);
  const aggregateMap = new Map(aggregates.map((r) => [r.teamId, r]));
  const evidenceByTeam = groupBy(valid, (e) => e.teamId.toString());
  const ranked = teams.map((team) => ({
    ...aggregateMap.get(team._id.toString())!,
    sourceHash: teamSourceHash(event, team, evidenceByTeam.get(team._id.toString()) ?? []),
    teamCode: team.teamCode, name: team.name, tableNumber: team.tableNumber,
    ...teamMetadata(team),
  })).sort((a, b) => Number(b.evaluationCount > 0) - Number(a.evaluationCount > 0)
    || (event.normalizationEnabled ? b.normalizedScore - a.normalizedScore : b.rawAvgScore - a.rawAvgScore)
    || a.teamCode.localeCompare(b.teamCode));
  const categories = rounds.flatMap((r) => r.criteria.map((c) => ({ id: rounds.length === 1 ? c.id : `r${r.roundNumber}_${c.id}`, label: rounds.length === 1 ? c.name : `${r.name}: ${c.name}`, maxScore: c.maxScore })));
  const winners = ranked.filter((team) => team.evaluationCount > 0).slice(0, 3);
  const sourceHash = createHash('sha256').update(JSON.stringify({
    rounds, normalizationEnabled: event.normalizationEnabled,
    teams: teams.map((team) => [team._id, team.teamCode, team.githubUrl, team.liveUrl, team.projectTitle, team.problemStatement]),
    evaluations: valid.map((evaluation) => [evaluation._id, evaluation.roundNumber ?? 1, evaluation.scores, evaluation.quickTags, evaluation.rawComment, evaluation.voiceAudioUrl, evaluation.clientUpdatedAt]),
  })).digest('hex');
  const reports = ranked.map((team, index) => {
    const winnerGap: WinnerGap = Object.fromEntries(categories.filter((item) => team.categoryScores[item.id] !== undefined).map((item) => {
      const observed = winners.filter((winner) => winner.categoryScores[item.id] !== undefined);
      const topThreeAverage = observed.reduce((sum, winner) => sum + winner.categoryScores[item.id]!, 0) / (observed.length || 1);
      const teamScore = team.categoryScores[item.id] ?? 0;
      return [item.id, { label: item.label, maxScore: item.maxScore, teamScore, topThreeAverage, gap: Math.max(0, topThreeAverage - teamScore) }];
    }));
    return { ...team, rank: index + 1, totalTeams: teams.length,
      percentile: !team.evaluationCount ? 0 : teams.length === 1 ? 100 : (teams.length - index - 1) / Math.max(1, teams.length - 1) * 100,
      winnerGap, winnerGapTotal: Object.values(winnerGap).reduce((sum, category) => sum + category.gap, 0),
    };
  });
  return { event, sourceHash, reports, evaluations: selected };
}

export type NormalizedTeam = Awaited<ReturnType<typeof normalizeHackathon>>['reports'][number];
export function makeEnvelope(team: NormalizedTeam, sourceHash: string, feedback = fallbackFeedback(team.winnerGap, team.evaluationCount > 0), feedbackStatus: 'generated' | 'fallback' = 'fallback'): ReportEnvelope {
  return { version: 2, sourceHash, totalTeams: team.totalTeams, evaluationCount: team.evaluationCount,
    normalizationFallbackCount: team.normalizationFallbackCount, categoryScores: team.categoryScores, winnerGap: team.winnerGap, feedback, feedbackStatus };
}
