import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { Hackathon } from '../src/models/Hackathon.js';
import { staffPinTag } from '../src/services/staffAuth.service.js';
import { Judge } from '../src/models/Judge.js';
import { registerOrganizer } from './registerOrganizer.js';
import bcrypt from 'bcryptjs';
import { app } from '../src/index.js';
import { Organizer } from '../src/routes/auth.routes.js';

test('organizer registration counts characters and bcrypt bytes, login accepts existing secrets', async t => {
  process.env.JWT_SECRET = 'isolated-auth-test-secret-at-least-32-bytes';
  assert.ok(process.env.TEST_MONGO_URI);
  await mongoose.connect(process.env.TEST_MONGO_URI, { dbName: 'auth_' + new mongoose.Types.ObjectId() });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    server.close();
    await mongoose.disconnect();
  });
  await new Promise<void>(resolve => server.once('listening', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const send = async (action: 'login' | 'register', password: string, email = 'test@example.org') => {
    const result = await fetch(`http://127.0.0.1:${addr.port}/api/auth/organizer/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, ...(action === 'register' && { name: 'Test' }) }),
    });
    await result.json();
    return result.status;
  };
  for (const invalid of ['short', '😀'.repeat(5), 'é'.repeat(37), 'a'.repeat(73)]) {
    assert.equal(await send('register', invalid), 400);
  }
  for (const [i, password] of ['abc123', ' longer password ', 'é'.repeat(36), 'a'.repeat(72)].entries()) {
    const email = 'user' + i + '@example.org';
    assert.equal(await send('register', password, ' ' + email.toUpperCase() + ' '), 201);
    assert.equal(await send('login', password, email), 200);
  }
  assert.equal(await send('login', 'a'.repeat(73), 'user3@example.org'), 400);
  const passwordHash = await bcrypt.hash('old!', 12);
  await Organizer.create({ email: 'test@example.org', name: 'Existing', passwordHash });
  assert.equal(await send('login', 'old!'), 200);
  assert.equal(await send('login', 'wrong'), 401);
  assert.equal((await Organizer.findOne({ email: 'test@example.org' }).select('+passwordHash'))?.passwordHash, passwordHash);
});

test('credential rotation invalidates previous logins and bearer tokens', async t => {
  process.env.JWT_SECRET = 'isolated-auth-test-secret-at-least-32-bytes';
  process.env.TEAM_CREDENTIALS_KEY = 'isolated-auth-test-credentials-at-least-32-bytes';
  assert.ok(process.env.TEST_MONGO_URI);
  await mongoose.connect(process.env.TEST_MONGO_URI, { dbName: 'rotation_' + new mongoose.Types.ObjectId() });
  const server = app.listen(0, '127.0.0.1');
  t.after(async () => {
    server.close();
    await mongoose.disconnect();
  });
  await new Promise<void>(resolve => server.once('listening', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const base = 'http://127.0.0.1:' + addr.port;
  const owner = await registerOrganizer(base);

  async function request(path: string, status: number, token?: string, body?: unknown, method = body ? 'POST' : 'GET') {
    const result = await fetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const json = await result.json();
    assert.equal(result.status, status, method + ' ' + path + ' ' + (json.error ?? ''));
    if (status === 403) {
      assert.equal(result.headers.get('X-Session-Invalid'), '1');
      assert.match(result.headers.get('Access-Control-Expose-Headers') ?? '', /X-Session-Invalid/i);
    }
    return json.data;
  }

  const event = await Hackathon.create({
    organizerId: owner.id, name: 'Auth', status: 'live', date: new Date(),
    rubric: [{ id: 'demo', label: 'Demo', maxScore: 100 }],
  });
  const staffPath = '/api/organizer/hackathons/' + event.id + '/staff';
  for (const role of ['judge', 'mentor']) {
    await t.test(role + ' reset, revoke and re-invite', async () => {
      const email = role + '@example.org';
      const invite = () => request(staffPath, 201, owner.token, { email, role, name: role });
      const login = (pin: string, status = 200) =>
        request('/api/judge/login', status, undefined, { email, role, pin, hackathonId: event.id });
      const first = await invite();
      const path = staffPath + '/' + first.id;
      const confirm = { confirmation: role };
      const record = () => Judge.findById(first.id).select('+pinHash').orFail();
      const original = await record();
      const before = await login(first.pin);
      await request('/api/judge/session', 200, before.token);

      const reset = await request(path + '/reset-pin', 200, owner.token, confirm);
      const updated = await record();
      assert.notEqual(reset.pin, first.pin);
      assert.notEqual(updated.pinHash, original.pinHash);
      assert.equal(updated.authVersion, original.authVersion + 1);
      await login(first.pin, 401);
      await request('/api/judge/session', 403, before.token);
      const after = await login(reset.pin);
      await request('/api/judge/session', 200, after.token);

      await request(path, 200, owner.token, confirm, 'DELETE');
      await request('/api/judge/session', 403, after.token);
      const revoked = await record();
      assert.equal(revoked.authVersion, updated.authVersion + 1);
      const next = await invite();
      const replacement = await record();
      assert.equal(next.id, first.id);
      assert.notEqual(next.pin, reset.pin);
      assert.notEqual(replacement.pinHash, updated.pinHash);
      assert.equal(replacement.authVersion, revoked.authVersion + 1);
      const history = await Judge.findById(first.id).select('+issuedPinTags').orFail();
      assert.deepEqual([...history.issuedPinTags], [first.pin, reset.pin, next.pin].map(pin => staffPinTag(first.id, pin)));
      assert.ok(!('issuedPinTags' in history.toJSON()));
      await login(first.pin, 401);
      await login(reset.pin, 401);
      await request('/api/judge/session', 403, before.token);
      await request('/api/judge/hackathon-bundle', 403, after.token);
      await request('/api/judge/session', 200, (await login(next.pin)).token);
    });
  }

  await t.test('organizer tokens without a version only work at version zero', async () => {
    const me = '/api/auth/organizer/me';
    const login = (password: string, status = 200) => request('/api/auth/organizer/login', status, undefined,
      { email: owner.credentials.email, password });
    const legacy = jwt.sign({ role: 'organizer', sub: owner.id }, process.env.JWT_SECRET!, {
      issuer: 'hackmate-api', audience: 'hackmate', expiresIn: '1h',
    });
    assert.equal((jwt.decode(owner.token) as jwt.JwtPayload).authVersion, 0);
    await request(me, 401, 'invalid');
    await Organizer.updateOne({ _id: owner.id }, { $unset: { authVersion: 1 } });
    await request(me, 200, legacy);
    await request(me, 200, owner.token);
    const old = await login(owner.credentials.password);
    await Organizer.updateOne({ _id: owner.id }, {
      $set: { passwordHash: await bcrypt.hash('changed-password', 12) }, $inc: { authVersion: 1 },
    });
    await login(owner.credentials.password, 401);
    await request(me, 403, legacy);
    await request('/api/organizer/hackathons', 403, old.token);
    const current = await login('changed-password');
    assert.equal((jwt.decode(current.token) as jwt.JwtPayload).authVersion, 1);
    await request(me, 200, current.token);
    await Organizer.deleteOne({ _id: owner.id });
    await request(me, 403, current.token);
  });
});
