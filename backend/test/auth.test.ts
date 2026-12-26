import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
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
