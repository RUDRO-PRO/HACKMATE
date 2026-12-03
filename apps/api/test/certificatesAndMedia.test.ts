import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { app } from '../src/index.js';
import { signToken } from '../src/middleware/auth.js';
import { migrateMultiRound } from '../src/services/migrations.service.js';
import { Hackathon } from '../src/models/Hackathon.js';
import { Team } from '../src/models/Team.js';
import { Judge } from '../src/models/Judge.js';
import { Evaluation } from '../src/models/Evaluation.js';
import { TeamReport } from '../src/models/TeamReport.js';

function makePng(width = 1600, height = 1200): Buffer {
  const buf = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

function makeJpeg(width = 1200, height = 800): Buffer {
  return Buffer.from([
    0xff, 0xd8,
    0xff, 0xc0, 0x00, 0x0b, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00,
    0xff, 0xd9,
  ]);
}

test('health, webm voice upload, certificate template upload/layout, and team published certificate access', async () => {
  process.env.JWT_SECRET = 'cert-media-test-secret-at-least-32-chars';
  process.env.TEAM_CREDENTIALS_KEY = 'cert-media-cred-secret-at-least-32-chars';
  process.env.SMTP_HOST = '';
  process.env.GEMINI_API_KEY = '';
  process.env.GROQ_API_KEY = '';

  await mongoose.connect(process.env.TEST_MONGO_URI!, { dbName: `hackmate_cert_test_${new mongoose.Types.ObjectId()}` });
  await migrateMultiRound();
  await Promise.all([Hackathon.init(), Team.init(), Judge.init(), Evaluation.init(), TeamReport.init()]);
  await mongoose.connection.db!.collection('judgeAudio.files').createIndex({ 'metadata.ownerId': 1, 'metadata.uploadKey': 1 }, { unique: true });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const ownerId = new mongoose.Types.ObjectId().toString();
  const owner = signToken({ role: 'organizer', sub: ownerId });

  const req = async (path: string, method = 'GET', body?: unknown, token = owner, contentType = 'application/json') => {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(contentType ? { 'Content-Type': contentType } : {}),
      },
      ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? new Uint8Array(body) : contentType === 'application/json' ? JSON.stringify(body) : String(body) }),
    });
    const text = await response.text();
    return { statusCode: response.status, headers: response.headers, body: text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  };

  try {
    const health = await fetch(base + '/health');
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { ok: true, service: 'hackmate-api' });

    const created = await req('/api/organizer/hackathons', 'POST', {
      name: 'Cert Event',
      date: '2026-12-02',
      rounds: [{ roundNumber: 1, name: 'Finals', criteria: [{ id: 'demo', name: 'Demo', maxScore: 100 }], weight: 1 }],
    });
    assert.equal(created.statusCode, 201);
    const eventId = created.json.data.id as string;
    const eventPath = `/api/organizer/hackathons/${eventId}`;
    assert.equal(created.json.data.certificateTemplate, null);

    const teams = await req(`${eventPath}/teams/bulk`, 'POST', {
      teams: [{ name: 'Builders', tableNumber: 'Room-1 / T-1', leaderEmail: 'lead@example.org', leaderName: 'Pat', members: ['Pat', 'Sam'], projectTitle: 'Grid' }],
    });
    assert.equal(teams.statusCode, 201);
    const teamId = teams.json.data[0].id as string;
    const teamToken = signToken({ role: 'team', sub: teamId, teamId });

    const staff = await req(`${eventPath}/staff`, 'POST', { name: 'Judge One', email: 'j1@example.org', role: 'judge' });
    assert.equal(staff.statusCode, 201);
    assert.equal((await req(`${eventPath}/go-live`, 'PATCH', {})).statusCode, 200);

    const judgeLogin = await req('/api/judge/login', 'POST', { email: 'j1@example.org', hackathonId: eventId, pin: staff.json.data.pin, role: 'judge' }, '');
    assert.equal(judgeLogin.statusCode, 200);
    const judgeToken = judgeLogin.json.data.token as string;

    // WebM voice upload and stream
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
    const uploadKey = `${teamId}-${Date.now()}`;
    const audioRes = await fetch(base + '/api/judge/audio', {
      method: 'POST',
      headers: { Authorization: `Bearer ${judgeToken}`, 'Content-Type': 'audio/webm;codecs=opus', 'X-Upload-Key': uploadKey },
      body: new Uint8Array(webm),
    });
    assert.equal(audioRes.status, 201);
    const audioPath = (await audioRes.json()).data.path as string;
    const audioGet = await fetch(base + audioPath, { headers: { Authorization: `Bearer ${judgeToken}` } });
    assert.equal(audioGet.status, 200);
    assert.equal(audioGet.headers.get('content-type'), 'audio/webm');
    assert.deepEqual(Buffer.from(await audioGet.arrayBuffer()), webm);

    // Reject invalid audio bytes
    const badAudio = await fetch(base + '/api/judge/audio', {
      method: 'POST',
      headers: { Authorization: `Bearer ${judgeToken}`, 'Content-Type': 'audio/webm', 'X-Upload-Key': `${teamId}-${Date.now() + 1}` },
      body: Buffer.from('not-webm-data'),
    });
    assert.equal(badAudio.status, 400);

    // Submit an evaluation and publish while NO template is uploaded -> certificateTemplate must be null
    const evalSync = await req('/api/judge/evaluations/sync', 'POST', {
      evaluations: [{ teamId, roundNumber: 1, scores: { demo: 88 }, quickTags: [], rawComment: 'Solid', clientUpdatedAt: new Date().toISOString() }],
    }, judgeToken);
    assert.equal(evalSync.statusCode, 200);

    // Team cannot fetch template image before publish (403)
    const prePublishImg = await fetch(base + '/api/team/certificate-template/image', { headers: { Authorization: `Bearer ${teamToken}` } });
    assert.equal(prePublishImg.status, 403);

    assert.equal((await req(`${eventPath}/publish-results`, 'PATCH', {})).statusCode, 200);
    const scorecardNoTpl = await req('/api/team/scorecard', 'GET', undefined, teamToken);
    assert.equal(scorecardNoTpl.statusCode, 200);
    assert.equal(scorecardNoTpl.json.data.certificateTemplate, null);
    assert.deepEqual(scorecardNoTpl.json.data.team.members, ['Pat', 'Sam']);
    assert.equal(scorecardNoTpl.json.data.hackathon.name, 'Cert Event');

    const publishedNoTplImg = await fetch(base + '/api/team/certificate-template/image', { headers: { Authorization: `Bearer ${teamToken}` } });
    assert.equal(publishedNoTplImg.status, 404);

    // Organizer uploads PNG template, replaces with JPEG, updates layout, team accesses image & metadata
    const beforeTemplates = (await Hackathon.findById(eventId).select('+revision'))!.revision;
    const png = makePng(1600, 1200);
    const uploadPng = await fetch(base + `${eventPath}/certificate-template`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${owner}`, 'Content-Type': 'image/png', 'X-Template-Name': 'official.png' },
      body: new Uint8Array(png),
    });
    assert.equal(uploadPng.status, 201);
    const pngMeta = (await uploadPng.json()).data;
    assert.equal(pngMeta.width, 1600);
    assert.equal(pngMeta.height, 1200);
    assert.deepEqual(pngMeta.fields.filter((f: { key: string }) => ['problemStatement', 'track'].includes(f.key)).map((f: { enabled: boolean }) => f.enabled), [false, false]);
    assert.equal(pngMeta.contentType, 'image/png');

    const jpg = makeJpeg(1200, 800);
    const uploadJpg = await req(`${eventPath}/certificate-template`, 'POST', {
      imageBase64: jpg.toString('base64'),
      originalName: 'official.jpg',
    });
    assert.equal(uploadJpg.statusCode, 201);
    assert.equal(uploadJpg.json.data.contentType, 'image/jpeg');
    assert.equal(uploadJpg.json.data.width, 1200);
    assert.equal(uploadJpg.json.data.height, 800);

    const updatedLayout = await req(`${eventPath}/certificate-template/layout`, 'PATCH', {
      fields: [
        { key: 'participantName', enabled: true, xPercent: 50, yPercent: 45, fontSize: 60, color: '#111111', align: 'center', fontWeight: 'bold' },
        { key: 'teamName', enabled: true, xPercent: 50, yPercent: 60, fontSize: 32, color: '#222222', align: 'center', fontWeight: 'normal' },
        { key: 'problemStatement', enabled: true, xPercent: 50, yPercent: 68, fontSize: 24, color: '#222222', align: 'center', fontWeight: 'normal' },
      ],
    });
    assert.equal(updatedLayout.statusCode, 200);
    assert.equal(updatedLayout.json.data.fields.length, 3);

    const orgImg = await fetch(base + `${eventPath}/certificate-template/image`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(orgImg.status, 200);
    assert.equal(orgImg.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await orgImg.arrayBuffer()), jpg);

    const teamScorecardWithTpl = await req('/api/team/scorecard', 'GET', undefined, teamToken);
    assert.equal(teamScorecardWithTpl.statusCode, 200);
    assert.equal(teamScorecardWithTpl.json.data.certificateTemplate.width, 1200);
    assert.deepEqual(teamScorecardWithTpl.json.data.certificateTemplate.fields, updatedLayout.json.data.fields);

    const teamImg = await fetch(base + '/api/team/certificate-template/image', { headers: { Authorization: `Bearer ${teamToken}` } });
    assert.equal(teamImg.status, 200);
    assert.equal(teamImg.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await teamImg.arrayBuffer()), jpg);

    // Delete template resets to null
    const deleted = await req(`${eventPath}/certificate-template`, 'DELETE');
    assert.equal(deleted.statusCode, 200);
    assert.equal(deleted.json.data.certificateTemplate, null);
    assert.equal((await Hackathon.findById(eventId).select('+revision'))!.revision, beforeTemplates + 4);
    const scorecardAfterDelete = await req('/api/team/scorecard', 'GET', undefined, teamToken);
    assert.equal(scorecardAfterDelete.json.data.certificateTemplate, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});
