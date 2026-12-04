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
    const json = await request(`${path}/bulk`, 'POST', { teams: [{ name: 'Second', tableNumber: 2, leaderEmail: 'b@example.com', liveUrl: '', extra: 'ignored' }] });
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
    assert.equal((await request(`${path}/${created.data[0].id}`, 'DELETE')).status, 200);
    assert.equal(await Team.countDocuments(), 1);
    const cleared = await request(path, 'DELETE');
    assert.equal(cleared.status, 200);
    assert.equal(cleared.data.deletedCount, 1);
    assert.equal(await Team.countDocuments(), 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
