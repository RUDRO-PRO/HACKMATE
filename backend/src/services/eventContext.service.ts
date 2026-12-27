import type mongoose from 'mongoose';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { Evaluation } from '../models/Evaluation.js';
import { Judge } from '../models/Judge.js';
import { MentorNote } from '../models/MentorNote.js';
import { ApiError } from '../middleware/auth.js';

export async function loadEventContext(id: string, session?: mongoose.ClientSession, organizerId?: string) {
  const event = await Hackathon.findOne({ _id: id, ...(organizerId ? { organizerId } : {}) }).select(organizerId ? '+revision -certificateTemplate' : '+revision').session(session ?? null);
  if (!event) throw new ApiError(404, 'Hackathon not found');
  const [teams, evaluations, staff, notes] = await Promise.all([
    Team.find({ hackathonId: id }).sort({ _id: 1 }).session(session ?? null).lean(),
    Evaluation.find({ hackathonId: id }).sort({ _id: 1 }).session(session ?? null).lean(),
    Judge.find({ hackathonId: id }).session(session ?? null),
    MentorNote.find({ hackathonId: id }).session(session ?? null).lean(),
  ]);
  const active = new Set(teams.map(t => String(t._id)));
  return { event, teams, evaluations: evaluations.filter(e => active.has(String(e.teamId))),
    staff, notes: notes.filter(n => active.has(String(n.teamId))) };
}
export type EventContext = Awaited<ReturnType<typeof loadEventContext>>;
export function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
  const result = new Map<string, T[]>();
  for (const row of rows) { const id = key(row); const group = result.get(id) ?? []; group.push(row); result.set(id, group); }
  return result;
}
