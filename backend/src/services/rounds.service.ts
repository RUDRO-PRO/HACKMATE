import { z } from 'zod';
import { rubricId } from '../middleware/auth.js';

export const roundsInput = z.array(z.object({
  roundNumber: z.number().int().min(1).max(5),
  name: z.string().trim().min(1).max(120),
  criteria: z.array(z.object({ id: rubricId, name: z.string().trim().min(1).max(120), maxScore: z.number().positive().max(100000) }).strict()).min(1).max(50)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Criterion IDs must be unique'),
  isActive: z.boolean().optional(),
  weight: z.number().positive().max(1000).default(1),
}).strict()).min(1).max(5).refine((rounds) => rounds.every((round, i) => round.roundNumber === i + 1), 'Rounds must be ordered and numbered consecutively from 1');

export interface Round {
  roundNumber: number; name: string; criteria: { id: string; name: string; maxScore: number }[];
  isActive: boolean; totalMaxScore: number; weight: number;
}
export function prepareRounds(rounds: z.infer<typeof roundsInput>, activeRound = 1): Round[] {
  return rounds.map((round) => ({ ...round, isActive: round.roundNumber === activeRound, totalMaxScore: round.criteria.reduce((sum, c) => sum + c.maxScore, 0) }));
}
export function getRounds(event: { rounds?: { roundNumber: number; name: string; criteria: { id: string; name: string; maxScore: number }[]; weight?: number }[]; activeRound?: number; rubric: { id: string; label: string; maxScore: number }[] }): Round[] {
  const rounds = event.rounds?.length ? event.rounds : [{ roundNumber: 1, name: 'Round 1', criteria: (event.rubric ?? []).filter(Boolean).map((c) => ({ id: c.id, name: c.label, maxScore: c.maxScore })), weight: 1 }];
  return rounds.filter(Boolean).map((round) => ({ roundNumber: round.roundNumber, name: round.name, criteria: (round.criteria ?? []).filter(Boolean).map((c) => ({ id: c.id, name: c.name, maxScore: c.maxScore })), weight: round.weight ?? 1, isActive: round.roundNumber === (event.activeRound ?? 1), totalMaxScore: (round.criteria ?? []).reduce((sum, c) => sum + (c?.maxScore ?? 0), 0) }));
}
export const legacyRubric = (round: Round) => round.criteria.map((c) => ({ id: c.id, label: c.name, maxScore: c.maxScore }));
export const roundQuery = z.union([z.literal('all'), z.coerce.number().int().min(1).max(5)]);
