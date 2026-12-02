import mongoose from 'mongoose';
import { Team } from '../models/Team.js';
import { Judge } from '../models/Judge.js';
import { Evaluation } from '../models/Evaluation.js';

// Run before listening, with previous API writers stopped during deployment.
// Backfill first, build replacement indexes, then remove only known legacy indexes.
export async function migrateMultiRound(): Promise<void> {
  const db = mongoose.connection.db!;
  const teams = db.collection('teams');
  const keys = new Set<string>();
  for await (const team of teams.find({}, { projection: { hackathonId: 1, tableNumber: 1 } })) {
    const label = String(team.tableNumber).trim();
    const key = `${team.hackathonId}:${label.toLowerCase()}`;
    if (!label || label.length > 60) throw new Error('Migration blocked: a room/table label is outside the 1-60 character limit');
    if (keys.has(key)) throw new Error('Migration blocked: resolve case-insensitive duplicate room/table labels within a hackathon first. No teams were changed.');
    keys.add(key);
  }
  for await (const team of teams.find({})) {
    const tableNumber = String(team.tableNumber).trim();
    const tableKey = tableNumber.toLowerCase();
    const members = typeof team.members === 'string' ? team.members.split(/[;|]/).map((s) => s.trim()).filter(Boolean) : team.members ?? [];
    if (team.tableNumber !== tableNumber || team.tableKey !== tableKey || typeof team.members === 'string' || team.members === undefined) {
      await teams.updateOne({ _id: team._id }, { $set: { tableNumber, tableKey, members } });
    }
  }
  await db.collection('judges').updateMany({ role: { $exists: false } }, { $set: { role: 'judge' } });
  await db.collection('evaluations').updateMany({ roundNumber: { $exists: false } }, { $set: { roundNumber: 1 } });
  await Promise.all([Team.createIndexes(), Judge.createIndexes(), Evaluation.createIndexes()]);
  for (const [collection, name] of [['teams', 'hackathonId_1_tableNumber_1'], ['judges', 'hackathonId_1_email_1'], ['evaluations', 'teamId_1_judgeId_1']] as const) {
    try { await db.collection(collection).dropIndex(name); }
    catch (error) { if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 27) throw error; }
  }
}
