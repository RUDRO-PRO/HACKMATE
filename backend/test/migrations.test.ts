import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { migrateMultiRound } from '../src/services/migrations.service.js';
import { getRounds } from '../src/services/rounds.service.js';
import { Hackathon } from '../src/models/Hackathon.js';
import { Team } from '../src/models/Team.js';
import { Judge } from '../src/models/Judge.js';
import { Evaluation } from '../src/models/Evaluation.js';

test('legacy migration preserves documents, replaces obsolete unique indexes, and is repeatable', async () => {
  await mongoose.connect(process.env.TEST_MONGO_URI!, { dbName: `hackmate_migration_test_${new mongoose.Types.ObjectId()}` });
  const db = mongoose.connection.db!;
  try {
    const event = new mongoose.Types.ObjectId(), team = new mongoose.Types.ObjectId(), judge = new mongoose.Types.ObjectId();
    await db.collection('hackathons').insertOne({ _id: event, organizerId: new mongoose.Types.ObjectId(), name: 'Legacy', date: new Date(), rubric: [{ id: 'pitch', label: 'Pitch', maxScore: 100 }], status: 'live' });
    await db.collection('teams').insertOne({ _id: team, hackathonId: event, teamCode: 'OLD-T01', tableNumber: 12, members: 'Alice; Bob|Carol', name: 'Old Team', pinHash: 'unchanged-hash', pinEncrypted: 'unchanged-ciphertext', leaderEmail: 'old@example.com' });
    await db.collection('teams').insertOne({ hackathonId: event, teamCode: 'OLD-T02', tableNumber: '13', members: [], leaderName: '', projectTitle: '  ', track: null, githubUrl: '', liveUrl: '' });
    await db.collection('judges').insertOne({ _id: judge, hackathonId: event, email: 'old@example.com', name: 'Old Judge', pinHash: 'unchanged', verified: true });
    await db.collection('evaluations').insertOne({ hackathonId: event, teamId: team, judgeId: judge, scores: { pitch: 80 }, clientUpdatedAt: new Date() });
    await db.collection('teams').createIndex({ hackathonId: 1, tableNumber: 1 }, { unique: true });
    await db.collection('judges').createIndex({ hackathonId: 1, email: 1 }, { unique: true });
    await db.collection('evaluations').createIndex({ teamId: 1, judgeId: 1 }, { unique: true });
    await db.collection('teams').insertOne({ hackathonId: event, teamCode: 'OLD-T03', tableNumber: 14, members: ['Doe, John'] });
    await migrateMultiRound();
    const legacy = await db.collection('teams').findOne({ teamCode: 'OLD-T03' });
    assert.equal(legacy?.needsReview, true);
    assert.equal(legacy?.participants[0].fullName, 'Doe, John');
    await migrateMultiRound();
    assert.deepEqual((await db.collection('teams').findOne({ teamCode: 'OLD-T03' }))?.participants, legacy?.participants);
    assert.ok((await Judge.collection.indexes()).some((index) => index.key.email === 1 && Object.keys(index.key)[0] === 'email'));
    assert.ok((await Evaluation.collection.indexes()).some((index) => index.key.judgeId === 1 && index.key.updatedAt === -1));
    const saved = await db.collection('teams').findOne({ _id: team });
    assert.equal(saved!.tableNumber, '12'); assert.equal(saved!.tableKey, '12');
    assert.equal(saved!.pinEncrypted, 'unchanged-ciphertext'); assert.equal(saved!.pinHash, 'unchanged-hash');
    assert.deepEqual(saved!.members, ['Alice', 'Bob', 'Carol']);
    const sparse = await db.collection('teams').findOne({ teamCode: 'OLD-T02' });
    assert.ok(sparse);
    for (const key of ['members', 'leaderName', 'projectTitle', 'track', 'githubUrl', 'liveUrl', 'problemStatement']) assert.ok(!Object.hasOwn(sparse, key));
    assert.equal((await Judge.findById(judge))!.role, 'judge');
    assert.equal((await Evaluation.findOne({ teamId: team }))!.roundNumber, 1);
    assert.equal(getRounds((await Hackathon.findById(event))!)[0]!.criteria[0]!.id, 'pitch');
    await Judge.create({ hackathonId: event, email: 'old@example.com', role: 'mentor', name: 'Mentor', pinHash: 'hash', verified: true });
    await Evaluation.create({ hackathonId: event, teamId: team, judgeId: judge, roundNumber: 2, scores: { pitch: 90 }, clientUpdatedAt: new Date() });
    assert.equal(await Evaluation.countDocuments(), 2);
    await assert.rejects(Team.create({ hackathonId: event, teamCode: 'DUP', name: 'Duplicate', tableNumber: '12', leaderEmail: 'x@example.com', pinHash: 'hash' }), /duplicate key/);
    await db.collection('teams').insertMany([
      { hackathonId: event, teamCode: 'C1', tableNumber: 'Hall-A', tableKey: 'temporary1' },
      { hackathonId: event, teamCode: 'C2', tableNumber: 'hall-a', tableKey: 'temporary2' },
    ]);
    await assert.rejects(migrateMultiRound(), /duplicate room\/table/);
    assert.equal((await db.collection('teams').findOne({ teamCode: 'C1' }))!.tableKey, 'temporary1');
  } finally { await mongoose.connection.dropDatabase(); await mongoose.disconnect(); }
});
