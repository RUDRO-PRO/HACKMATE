import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { app } from '../src/index.js';
import { signToken } from '../src/middleware/auth.js';
import { Hackathon } from '../src/models/Hackathon.js';
import { migrateMultiRound } from '../src/services/migrations.service.js';
import { Team } from '../src/models/Team.js';

test('authenticated imports persist credentials, reject duplicates atomically, and isolate event owners', { skip: !process.env.TEST_MONGO_URI }, async () => {
  process.env.JWT_SECRET = 'test-only-jwt-secret-at-least-32-characters';
  process.env.TEAM_CREDENTIALS_KEY = 'test-only-credential-key-32-characters';
  // Always use a fresh database; never modify an existing application's database.
  await mongoose.connect(process.env.TEST_MONGO_URI!, { dbName: `hackmate_import_test_${new mongoose.Types.ObjectId()}` });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const owner = new mongoose.Types.ObjectId().toString();
  const token = signToken({ role: 'organizer', sub: owner });
  const request = async (path: string, method = 'GET', body?: unknown, contentType = 'application/json', auth = token) => {
    const response = await fetch(`${base}/api/organizer${path}`, { method, headers: { Authorization: `Bearer ${auth}`, 'Content-Type': contentType }, ...(body === undefined ? {} : { body: contentType === 'application/json' ? JSON.stringify(body) : String(body) }) });
    return { status: response.status, ...(await response.json()) };
  };
  try {
    await migrateMultiRound();
    await Promise.all([Hackathon.init(), Team.init()]);
    const event = await request('/hackathons', 'POST', { name: 'Test', date: '2026-12-02', rubric: [{ id: 'demo', label: 'Demo', maxScore: 100 }] });
    assert.equal(event.status, 201);
    const path = `/hackathons/${event.data.id}/teams`;
    const csv = '\uFEFFname,tableNumber,leaderEmail,liveUrl,leaderName,members,projectTitle\r\n"Team, One",1,a@example.com,,Alice,"A, B",Demo\r\n\r\n';
    const created = await request(`${path}/bulk`, 'POST', csv, 'text/csv');
    assert.equal(created.status, 201, JSON.stringify(created));
    assert.match(created.data[0].pin, /^[A-Z2-9]{6}$/);
    const batch = { importKey: crypto.randomUUID(), teams: [{ name: 'Second', tableNumber: 2, leaderEmail: 'b@example.com', liveUrl: '', extra: 'ignored' }] };
    const json = await request(`${path}/bulk`, 'POST', batch);
    const replay = await request(`${path}/bulk`, 'POST', batch);
    assert.equal(replay.data[0].id, json.data[0].id);
    assert.equal(replay.data[0].pin, json.data[0].pin);
    assert.equal((await request(path + '/bulk', 'POST', { ...batch, teams: [{ ...batch.teams[0], members: ['Changed'] }] })).status, 409);
    const merge = await request(path + '/bulk', 'POST', { ...batch, importKey: crypto.randomUUID() });
    assert.equal(merge.status, 201, JSON.stringify(merge.error));
    assert.equal(merge.data[0].teamCode, json.data[0].teamCode);
    assert.equal(merge.data[0].pin, json.data[0].pin);
    const draft = '/drafts/' + event.data.id + '/setup';
    const state = { revision: 0, value: JSON.stringify({ csv }) };
    assert.equal((await request(draft, 'POST', state)).status, 200);
    assert.equal((await request(draft)).data.value, state.value);
    assert.equal((await request(draft, 'POST', state)).status, 409);
    assert.equal((await request(draft, 'GET', undefined, 'application/json', signToken({ role: 'organizer', sub: new mongoose.Types.ObjectId().toString() }))).data.value, '');
    assert.equal(json.status, 201);
    for (let i = 0; i < 2; i++) {
      const saved = await request(path);
      assert.equal(saved.data.length, 2);
      assert.equal(saved.data[0].pin, created.data[0].pin);
      assert.equal(saved.data[0].teamCode, created.data[0].teamCode);
      assert.deepEqual(saved.data[0].members, ['A', 'B', 'Alice']);
      assert.ok(!('pinHash' in saved.data[0]) && !('pinEncrypted' in saved.data[0]));
    }
    assert.equal((await request(path, 'GET', undefined, 'application/json', signToken({ role: 'organizer', sub: new mongoose.Types.ObjectId().toString() }))).status, 404);
    assert.equal((await request(path, 'GET', undefined, 'application/json', signToken({ role: 'team', sub: created.data[0].id, teamId: created.data[0].id }))).status, 403);
    assert.equal((await request(`${path}/bulk`, 'POST', csv, 'text/plain')).status, 415);
    assert.equal((await request(`${path}/bulk`, 'POST', { teams: [{ name: 'Third', tableNumber: 3, leaderEmail: 'c@example.com' }, { name: 'Duplicate', tableNumber: 1, leaderEmail: 'd@example.com' }] })).status, 409);
    assert.equal(await Team.countDocuments(), 2);
    const hidden = await Team.findOne().lean();
    assert.ok(hidden && !('pinEncrypted' in hidden) && !('pinHash' in hidden));
    const login = await fetch(`${base}/api/auth/team/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teamCode: created.data[0].teamCode, pin: created.data[0].pin }) });
    assert.equal(login.status, 200);
    const previousToken=(await login.json()).data.token;
    const first = created.data[0];
    const endpoint = path + '/' + first.id;
    const confirm = { confirmation: first.name };
    assert.equal((await request(endpoint, 'DELETE')).status, 400);
    assert.equal((await request(endpoint, 'DELETE', { confirmation: 'wrong' })).status, 400);
    assert.equal((await request(endpoint + '/reset-pin', 'POST', confirm)).status, 200);
    const reset = (await request(path)).data[0];
    assert.notEqual(reset.pin, first.pin);
    assert.equal(reset.participants.length, 3);
    assert.equal((await fetch(base+'/api/team/scorecard',{headers:{Authorization:'Bearer '+previousToken}})).status,401);
    const oldLogin = await fetch(base + '/api/auth/team/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teamCode: first.teamCode, pin: first.pin }) });
    assert.equal(oldLogin.status, 401);
    const currentLogin = () => fetch(base + '/api/auth/team/login', {
      method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify({teamCode:reset.teamCode,pin:reset.pin}),
    });
    const renewed = await currentLogin();
    assert.equal(renewed.status,200);
    const currentToken = (await renewed.json()).data.token;
    assert.equal((await request(endpoint, 'DELETE', confirm)).status, 200);
    assert.equal((await currentLogin()).status,401);
    const readCard = () => fetch(base+'/api/team/scorecard',{headers:{Authorization:'Bearer '+currentToken}});
    assert.equal((await readCard()).status,401);
    assert.equal(await Team.countDocuments(), 1);
    assert.equal((await request(endpoint + '/restore', 'POST', confirm)).status, 200);
    assert.equal((await readCard()).status,401);
    const restored = (await request(path)).data[0];
    assert.deepEqual(restored.participants, reset.participants);
    assert.equal(restored.pin, reset.pin);
    assert.equal(restored.id, first.id);
    assert.ok(restored.rosterVersion);
    const updated = await request(endpoint + '/members', 'PATCH', { name: first.name, tableNumber: '01', rosterVersion: restored.rosterVersion,
      participants: restored.participants.map((p: { memberId: string }) => ({ ...p, status: 'withdrawn' })) });
    assert.equal(updated.status, 200);
    assert.equal((await request(path)).data.find((t: { id: string }) => t.id === first.id).tableNumber, '01');
    const staleEdit = await request(endpoint + '/members', 'PATCH', {
      name: first.name, rosterVersion: restored.rosterVersion, participants: restored.participants,
    });
    assert.equal(staleEdit.status, 409);
    assert.equal((await request(path)).data[0].members?.length ?? 0, 0);
    assert.equal((await request('/hackathons/' + event.data.id + '/overview')).data.totalParticipants, 0);
    const db = mongoose.connection.db!;
    await db.collection('evaluations').insertOne({ teamId: new mongoose.Types.ObjectId(first.id), hackathonId: new mongoose.Types.ObjectId(event.data.id), judgeId: new mongoose.Types.ObjectId() });
    assert.equal((await request(endpoint, 'DELETE', confirm)).status, 409);
    assert.equal((await request(endpoint + '/archive', 'POST', confirm)).status, 400);
    assert.equal((await request(endpoint + '/archive', 'POST', { ...confirm, reason: 'Withdrawn' })).status, 200);
    assert.ok(await db.collection('rosterAudit').findOne({ teamId: first.id, action: 'archive', reason: 'Withdrawn' }));
    assert.equal((await request(path, 'DELETE', { confirmation: 'test' })).status, 400);
    await Team.updateOne({ _id: json.data[0].id }, { $set: { pinEncrypted: 'unreadable' } });
    const repair = await request(path);
    assert.equal(repair.status, 200);
    assert.equal(repair.data[0].pin, null);
    const cleared = await request(path, 'DELETE', { confirmation: 'Test' });
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.deletedCount, 1);
    assert.equal(await Team.countDocuments(), 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
