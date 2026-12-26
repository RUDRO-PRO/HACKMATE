import { groupBy } from './eventContext.service.js';
import type { Round } from './rounds.service.js';

export interface ScoreRow { teamId: { toString(): string }; judgeId: { toString(): string }; roundNumber?: number; scores: Record<string, number | null | undefined> }
export function evaluationTotal(scores: ScoreRow['scores'], round: Round): number | null {
  const scored = round.criteria.filter((c) => Number.isFinite(scores[c.id]));
  const max = scored.reduce((sum, c) => sum + c.maxScore, 0);
  return max ? scored.reduce((sum, c) => sum + scores[c.id]!, 0) / max * 100 : null;
}

export function aggregateScores(teamIds: string[], rounds: Round[], evaluations: ScoreRow[]) {
  const evaluationsByRound = groupBy(evaluations, (e) => String(e.roundNumber ?? 1));
  const byRound = rounds.map((round) => {
    const rows = (evaluationsByRound.get(String(round.roundNumber)) ?? [])
      .map((evaluation) => ({ evaluation, total: evaluationTotal(evaluation.scores, round) })).filter((r): r is { evaluation: ScoreRow; total: number } => r.total !== null);
    const stats = new Map<string, { mean: number; m2: number; count: number }>();
    for (const row of rows) {
      const id = row.evaluation.judgeId.toString();
      const stat = stats.get(id) ?? { mean: 0, m2: 0, count: 0 };
      stat.count++; const delta = row.total - stat.mean; stat.mean += delta / stat.count; stat.m2 += delta * (row.total - stat.mean); stats.set(id, stat);
    }
    const standardized = rows.map((row) => {
      const stat = stats.get(row.evaluation.judgeId.toString())!;
      const deviation = Math.sqrt(Math.max(0, stat.m2 / stat.count));
      return { ...row, z: stat.count >= 3 && deviation > 1e-10 ? (row.total - stat.mean) / deviation : null };
    });
    const zs = standardized.flatMap((row) => row.z === null ? [] : [row.z]);
    const min = zs.reduce((a, b) => Math.min(a, b), Infinity), max = zs.reduce((a, b) => Math.max(a, b), -Infinity);
    const rowsByTeam = groupBy(standardized, (r) => r.evaluation.teamId.toString());
    return new Map(teamIds.map((teamId) => {
      const teamRows = rowsByTeam.get(teamId) ?? [];
      const categoryScores: Record<string, number> = {};
      const criterionJudgeCounts: Record<string, number> = {};
      let coveredMaxScore = 0, normalizedSum = 0;
      for (const criterion of round.criteria) {
        const scored = teamRows.filter((r) => Number.isFinite(r.evaluation.scores[criterion.id]));
        criterionJudgeCounts[criterion.id] = scored.length;
        if (!scored.length) continue;
        coveredMaxScore += criterion.maxScore;
        categoryScores[criterion.id] = scored.reduce((sum, r) => sum + r.evaluation.scores[criterion.id]!, 0) / scored.length;
        // Adjust only the criteria this judge actually scored, retaining criterion weighting.
        normalizedSum += scored.reduce((sum, r) => {
          if (r.z === null || max === min) return sum + r.evaluation.scores[criterion.id]!;
          const adjustedTotal = (r.z - min) / (max - min) * 100;
          return sum + Math.min(criterion.maxScore, Math.max(0, r.evaluation.scores[criterion.id]! + (adjustedTotal - r.total) / 100 * criterion.maxScore));
        }, 0) / scored.length;
      }
      const roundScore = Object.values(categoryScores).reduce((a, b) => a + b, 0);
      const zValues = teamRows.flatMap((r) => r.z === null ? [] : [r.z]);
      return [teamId, { teamId, roundNumber: round.roundNumber, weight: round.weight, totalMaxScore: round.totalMaxScore, coveredMaxScore,
        roundScore, rawAvgScore: coveredMaxScore ? roundScore / coveredMaxScore * 100 : 0,
        normalizedScore: coveredMaxScore ? normalizedSum / coveredMaxScore * 100 : 0,
        zScore: zValues.reduce((a, b) => a + b, 0) / (zValues.length || 1),
        evaluationCount: teamRows.length, normalizationFallbackCount: teamRows.length - zValues.length,
        categoryScores, criterionJudgeCounts,
      }] as const;
    }));
  });
  return teamIds.map((teamId) => {
    const roundScores = byRound.map((rows) => rows.get(teamId)!);
    const scored = roundScores.filter((r) => r.evaluationCount > 0);
    const weight = scored.reduce((sum, r) => sum + r.weight, 0) || 1;
    const average = (key: 'rawAvgScore' | 'normalizedScore' | 'zScore') => scored.reduce((sum, r) => sum + r[key] * r.weight, 0) / weight;
    return { teamId, rawAvgScore: average('rawAvgScore'), normalizedScore: average('normalizedScore'), zScore: average('zScore'),
      evaluationCount: scored.reduce((sum, r) => sum + r.evaluationCount, 0), normalizationFallbackCount: scored.reduce((sum, r) => sum + r.normalizationFallbackCount, 0),
      categoryScores: Object.fromEntries(roundScores.flatMap((r) => Object.entries(r.categoryScores).map(([id, value]) => [rounds.length === 1 ? id : `r${r.roundNumber}_${id}`, value]))),
      roundScores,
    };
  });
}

type RankRow = Pick<ReturnType<typeof aggregateScores>[number], 'evaluationCount' | 'rawAvgScore' | 'normalizedScore' | 'categoryScores'> & { teamCode: string };

export function rankTeams<T extends RankRow>(rows: T[], rounds: Round[], adjusted: boolean, order: string[]) {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  const keys = order.map(label => rounds.flatMap(r => r.criteria.filter(c => {
    const target = clean(label);
    const aliases = target === 'technicalimplementation' ? ['tech','technical','implementation'] : [];
    return [c.id, c.name].some(v => v === label || (target && (clean(v) === target || aliases.includes(clean(v)))));
  }).map(c => ({ key: rounds.length === 1 ? c.id : 'r' + r.roundNumber + '_' + c.id, weight: r.weight, max: c.maxScore }))));
  const vectors = rows.map(row => ({ row, vector: [
    Number(row.evaluationCount > 0), adjusted ? row.normalizedScore : row.rawAvgScore,
    ...keys.map(criteria => {
      const scored = criteria.filter(c => Number.isFinite(row.categoryScores[c.key]));
      return scored.reduce((sum,c) => sum + row.categoryScores[c.key]! / c.max * c.weight, 0) /
        (scored.reduce((sum,c) => sum + c.weight, 0) || 1);
    }),
  ].map(n => Number(n.toFixed(9))) }));
  const compare = (a: number[], b: number[]) => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return b[i]! - a[i]!;
    return 0;
  };
  vectors.sort((a,b) => compare(a.vector,b.vector) || a.row.teamCode.localeCompare(b.row.teamCode));
  let rank = 1;
  return vectors.map(({ row, vector }, i) => {
    if (i && compare(vector, vectors[i-1]!.vector)) rank = i+1;
    return { ...row, rank };
  });
}
