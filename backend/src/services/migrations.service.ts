import mongoose from 'mongoose';
import { isDeepStrictEqual } from 'node:util';
import { teamMetadata, teamTextFields, type TeamMetadataInput } from '../../../packages/shared/src/teamMetadata.js';
import { Team, makeParticipants } from '../models/Team.js';
import { Judge } from '../models/Judge.js';
import { Evaluation } from '../models/Evaluation.js';

// Run before listening, with previous API writers stopped during deployment.
// Backfill first, build replacement indexes, then remove only known legacy indexes.
export async function migrateMultiRound(): Promise<void> {
  const db = mongoose.connection.db!;
  const teams = db.collection<mongoose.mongo.Document & TeamMetadataInput>('teams');
  const keys = new Set<string>();
  for await (const team of teams.find({}, { projection: { hackathonId: 1, tableNumber: 1 } })) {
    const label = String(team.tableNumber).trim();
    const key = `${team.hackathonId}:${label.toLowerCase()}`;
    if (!label || label.length > 60) throw new Error('Migration blocked: a room/table label is outside the 1-60 character limit');
    if (keys.has(key)) throw new Error('Migration blocked: resolve case-insensitive duplicate room/table labels within a hackathon first. No teams were changed.');
    keys.add(key);
  }
  const locked=new Set((await db.collection('hackathons').distinct('_id',{$or:[{status:'published'},{finalizedAt:{$ne:null}}]})).map(String));
  for await (const team of teams.find({})) {
    const tableNumber = String(team.tableNumber).trim();
    const tableKey = tableNumber.toLowerCase();
    if(locked.has(String(team.hackathonId))){
      if(team.tableKey!==tableKey) await teams.updateOne({_id:team._id},{$set:{tableKey}});
      continue;
    }
    const metadata = teamMetadata(team);
    const legacy = !Array.isArray(team.participants);
    const names = [...(metadata.members ?? [])];
    if (legacy && metadata.leaderName && !names.some(n => n.toLowerCase() === metadata.leaderName!.toLowerCase())) names.push(metadata.leaderName);
    // Maintain the compatibility projection for older clients and scorecards.
    if (legacy && names.length) metadata.members = names;
    if (!legacy) {
      const active = team.participants.filter((p: {status: string}) => p.status === 'active')
        .map((p: {fullName: string}) => p.fullName);
      if (active.length) metadata.members = active;
      else delete metadata.members;
    }
    const values = { tableNumber, tableKey, ...metadata, ...(legacy ? {
      participants: makeParticipants(names),
      needsReview: names.some(n => /[,;|\n]/.test(n)) || (typeof team.members === 'string' && /[,;|\n]/.test(team.members)),
    } : {}) };
    const set = Object.fromEntries(Object.entries(values).filter(([key, value]) => !isDeepStrictEqual(team[key], value)));
    const unset = Object.fromEntries([...teamTextFields, 'members']
      .filter((key) => Object.hasOwn(team, key) && !Object.hasOwn(metadata, key))
      .map((key) => [key, '']));
    if (Object.keys(set).length || Object.keys(unset).length) {
      await teams.updateOne({ _id: team._id }, { $set: set, $unset: unset });
    }
  }
  await db.collection('judges').updateMany({ role: { $exists: false } }, { $set: { role: 'judge' } });
  await db.collection('evaluations').updateMany({ roundNumber: { $exists: false } }, { $set: { roundNumber: 1 } });
  await Promise.all([Team.createIndexes(), Judge.createIndexes(), Evaluation.createIndexes()]);
  for (const [collection, name] of [['teams', 'hackathonId_1_tableNumber_1'], ['judges', 'hackathonId_1_email_1'], ['judges', 'hackathonId_1_email_1_role_1'], ['evaluations', 'teamId_1_judgeId_1']] as const) {
    try { await db.collection(collection).dropIndex(name); }
    catch (error) { if (!(error instanceof mongoose.mongo.MongoServerError) || error.code !== 27) throw error; }
  }
}
