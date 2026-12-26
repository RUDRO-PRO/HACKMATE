import assert from 'node:assert/strict';
import { test } from 'node:test';
import { aggregateScores, evaluationTotal, rankTeams } from '../src/services/scoring.service.js';
import { prepareRounds, getRounds } from '../src/services/rounds.service.js';

const rounds = prepareRounds([
  { roundNumber: 1, name: 'Pitch', weight: 1, criteria: [{ id: 'pitch', name: 'Pitching', maxScore: 25 }, { id: 'tech', name: 'Technology', maxScore: 75 }] },
  { roundNumber: 2, name: 'Final', weight: 3, criteria: [{ id: 'demo', name: 'Demo', maxScore: 200 }] },
]);
test('partial criteria are averaged by criterion, not by evaluation or missing zeros', () => {
  const rows = [
    { teamId: 'a', judgeId: 'j1', roundNumber: 1, scores: { pitch: 10, tech: null } },
    { teamId: 'a', judgeId: 'j2', roundNumber: 1, scores: { pitch: 20, tech: 50 } },
  ];
  const result = aggregateScores(['a', 'b'], [rounds[0]!], rows);
  assert.equal(result[0]!.rawAvgScore, 65);
  assert.deepEqual(result[0]!.categoryScores, { pitch: 15, tech: 50 });
  assert.equal(evaluationTotal({ pitch: 10 }, rounds[0]!), 40);
  assert.equal(evaluationTotal({ pitch: null }, rounds[0]!), null);
  assert.equal(result[1]!.evaluationCount, 0);
});
test('weighted overall scores use custom totals and only rounds with scores', () => {
  const rows = [{ teamId: 'a', judgeId: 'j1', roundNumber: 1, scores: { pitch: 25 } }, { teamId: 'a', judgeId: 'j1', roundNumber: 2, scores: { demo: 100 } }];
  assert.equal(aggregateScores(['a'], rounds, rows)[0]!.rawAvgScore, 62.5);
  assert.equal(aggregateScores(['a'], rounds, rows.slice(0, 1))[0]!.rawAvgScore, 100);
});
test('non-finite stored scores stay unscored and cannot poison judge statistics', () => {
  const round = rounds[0]!;
  const entries = [NaN, Infinity, -Infinity].map((tech, index) => ({
    teamId: String(index), judgeId: 'j', scores: { pitch: 20, tech },
  }));
  for (const rows of [entries.slice(0, 1), entries]) {
    for (const result of aggregateScores(rows.map((r) => r.teamId), [round], rows)) {
      assert.equal(result.rawAvgScore, 80);
      assert.equal(result.normalizedScore, 80);
      assert.equal(result.zScore, 0);
      assert.equal(result.normalizationFallbackCount, 1);
      assert.deepEqual(result.categoryScores, { pitch: 20 });
    }
  }
  assert.equal(evaluationTotal({ pitch: NaN, tech: Infinity }, round), null);
});
test('z normalization is per judge per round and corrects equivalent strict/lenient panels', () => {
  const round = rounds[1]!;
  const rows = [20, 40, 60].map((demo, i) => ({ teamId: `strict${i}`, judgeId: 'strict', roundNumber: 2, scores: { demo } }))
    .concat([140, 160, 180].map((demo, i) => ({ teamId: `lenient${i}`, judgeId: 'lenient', roundNumber: 2, scores: { demo } })));
  const result = aggregateScores(rows.map((r) => r.teamId), [round], rows);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(result[i]!.normalizedScore - result[i + 3]!.normalizedScore) < 1e-8);
  const mixed = aggregateScores(['strict0'], rounds, [...rows, { teamId: 'strict0', judgeId: 'strict', roundNumber: 1, scores: { pitch: 25 } }]);
  assert.equal(mixed[0]!.roundScores[0]!.normalizationFallbackCount, 1);
  assert.equal(mixed[0]!.roundScores[1]!.normalizationFallbackCount, 0);
});
test('legacy events get an active Round 1 using their existing rubric', () => {
  const legacy = getRounds({ rubric: [{ id: 'a', label: 'A', maxScore: 100 }] });
  assert.equal(legacy[0]!.isActive, true);
  assert.equal(legacy[0]!.totalMaxScore, 100);
});

test('ordered tie criteria, joint competition ranks and adjusted preview', () => {
  const make = (teamCode: string, tech: number, pitch: number, normalizedScore: number) =>
    ({ teamCode, evaluationCount: 1, rawAvgScore: 80, normalizedScore, categoryScores: { tech, pitch } });
  const rows = [make('A',60,15,91),make('B',65,10,83),make('C',65,12,75),make('D',65,12,71)];
  const ranked = rankTeams(rows, [rounds[0]!], false, ['tech','pitch']);
  assert.deepEqual(ranked.map(r => [r.teamCode,r.rank]), [['C',1],['D',1],['B',3],['A',4]]);
  assert.equal(rankTeams(rows,[rounds[0]!],true,[])[0]?.teamCode, 'A');
});
