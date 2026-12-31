import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { app } from '../src/index.js';
import { registerOrganizer } from './registerOrganizer.js';
import { migrateMultiRound } from '../src/services/migrations.service.js';
import { Hackathon } from '../src/models/Hackathon.js';
import { Team } from '../src/models/Team.js';
import { Judge } from '../src/models/Judge.js';
import { Evaluation } from '../src/models/Evaluation.js';
import { MentorNote } from '../src/models/MentorNote.js';
import { TeamReport } from '../src/models/TeamReport.js';

test('multi-round HTTP lifecycle, discovery, partial scoring, mentors, coverage, revocation and private results', async () => {
  process.env.JWT_SECRET = 'multi-round-test-secret-at-least-32-characters';
  process.env.TEAM_CREDENTIALS_KEY = 'multi-round-credential-secret-at-least-32';
  process.env.SMTP_HOST = ''; process.env.GEMINI_API_KEY = ''; process.env.GROQ_API_KEY = '';
  await mongoose.connect(process.env.TEST_MONGO_URI!, { dbName: `hackmate_round_test_${new mongoose.Types.ObjectId()}` });
  await migrateMultiRound();
  await Promise.all([Hackathon.init(), MentorNote.init(), TeamReport.init()]);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address(); assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;
  const { id: ownerId, token: owner } = await registerOrganizer(base);
  const req = async (path: string, method = 'GET', body?: unknown, token = owner, contentType = 'application/json') => {
    const response = await fetch(base + path, { method, headers: { 'Content-Type': contentType, Authorization: `Bearer ${token}` }, ...(body === undefined ? {} : { body: contentType === 'application/json' ? JSON.stringify(body) : String(body) }) });
    return { statusCode: response.status, ...(await response.json()) };
  };
  const rounds = [
    { roundNumber: 1, name: 'Pitch', criteria: [{ id: 'pitch', name: 'Pitch', maxScore: 25 }, { id: 'tech', name: 'Tech', maxScore: 75 }], weight: 1 },
    { roundNumber: 2, name: 'Demo', criteria: [{ id: 'demo', name: 'Demo', maxScore: 200 }], weight: 3 },
  ];
  try {
    const created = await req('/api/organizer/hackathons', 'POST', { name: 'College Hack', date: '2026-12-02', rounds, targetJudgeCount: 2 });
    assert.equal(created.statusCode, 201, JSON.stringify(created));
    const eventId = created.data.id;
    const path = `/api/organizer/hackathons/${eventId}`;
    assert.equal(created.data.status, 'draft');
    assert.equal(created.data.rounds[1].totalMaxScore, 200);
    assert.deepEqual(created.data.rubric, [{ id: 'pitch', label: 'Pitch', maxScore: 25 }, { id: 'tech', label: 'Tech', maxScore: 75 }]);
    assert.equal((await req(`${path}/rounds`, 'PATCH', { rounds })).statusCode, 200);
    const imported = await req(`${path}/teams/bulk`, 'POST', '\uFEFFSquad,Room_Table,Contact,Members\r\nAlpha,Room-204 / T-12,a@example.com,Alice;Bob\r\nBeta,Lab-B / 05,b@example.com,Cat|Dog\r\nGamma,Hall A - 03,c@example.com,\r\nDelta,T-01,d@example.com,\r\n\r\n', owner, 'text/csv');
    assert.equal(imported.statusCode, 201, JSON.stringify(imported));
    const teams = imported.data;
    assert.equal((await req(`${path}/teams/bulk`, 'POST', { rows: [{ Squad: 'Collision', Location: 'room-204 / t-12', Email: 'x@example.com' }] })).statusCode, 409);
    const otherEvent = await req('/api/organizer/hackathons', 'POST', { name: 'Other', date: '2026-12-02', rounds });
    assert.equal((await req(`/api/organizer/hackathons/${otherEvent.data.id}/teams/bulk`, 'POST', { rows: [{ 'Our group': 'Other', 'Our place': 'room-204 / t-12', 'Our email': 'x@example.com' }], columnMapping: { name: 'Our group', tableNumber: 'Our place', leaderEmail: 'Our email' } })).statusCode, 201);
    const separate = '/api/organizer/hackathons/' + otherEvent.data.id;
    await req(separate + '/teams/bulk', 'POST', { teams: [{ name:'Next', tableNumber:'2' },{name:'Outside',tableNumber:'3'}] });
    const selected = (await req(separate + '/teams')).data;
    const subset = await req(separate + '/staff','POST',{ name:'Subset', email:'subset@example.org', assignedRounds:[1],
      assignedTeams:selected.slice(0,2).map((t: {id:string}) => t.id), assignedCriteria:['tech'] });
    const life = async () => (await req(separate + '/staff')).data[0].lifecycle;
    assert.equal(await life(), 'Invited');
    assert.equal((await req(separate + '/policy','PATCH',{normalizationEnabled:false,tieBreakers:['tech']})).statusCode,200);
    await req(separate + '/go-live','PATCH');
    assert.equal((await req(separate + '/policy','PATCH',{normalizationEnabled:true,tieBreakers:[]})).statusCode,409);
    const key = (await req('/api/judge/login','POST',{email:subset.data.email, hackathonId:otherEvent.data.id, pin:subset.data.pin})).data.token;
    assert.equal(await life(), 'Checked in');
    const bundleSubset = (await req('/api/judge/hackathon-bundle?version=2','GET',undefined,key)).data;
    assert.equal(bundleSubset.teams.length,2);
    assert.equal(bundleSubset.hackathon.rounds[0].criteria.length,1);
    const rev = Date.now();
    const sendScore = async (i:number, scores:Record<string,number>, version=rev) => req('/api/judge/evaluations/sync','POST',
      { evaluations:[{teamId:selected[i].id,roundNumber:1,scores,clientUpdatedAt:new Date(version).toISOString()}] },key);
    assert.equal((await sendScore(2,{tech:50})).statusCode,403);
    assert.equal((await sendScore(0,{pitch:10})).statusCode,403);
    assert.equal((await sendScore(0,{tech:50})).statusCode,200);
    assert.equal((await sendScore(0,{tech:50})).statusCode,200);
    assert.equal(await life(),'Evaluating');
    await sendScore(0,{tech:55},rev+1);
    const history = (await req(separate + '/score-history?teamId=' + selected[0].id)).data;
    assert.equal(history.length,2);
    assert.equal(history[0].previous.scores.tech,50);
    assert.equal(history[0].next.scores.tech,55);
    const close = (closed:boolean) => req(separate + '/round-state','PATCH',{round:1,closed,confirmation:'Other'});
    assert.equal((await close(true)).statusCode,200);
    assert.equal((await sendScore(1,{tech:45})).statusCode,409);
    await close(false);
    await sendScore(1,{tech:45});
    assert.equal(await life(),'Completed');
    assert.equal((await req(separate + '/staff/'+subset.data.id,'DELETE',{confirmation:'Wrong'})).statusCode,400);
    await req(separate + '/staff/'+subset.data.id,'DELETE',{confirmation:'Subset'});
    assert.equal(await life(),'Revoked');
    assert.equal((await sendScore(1,{tech:55})).statusCode,403);
    const guest = await req(separate + '/staff', 'POST', { name: 'Guest', role: 'MENTOR' });
    const secondPass = await req(separate + '/staff', 'POST', { name: 'Another Guest', role: 'MENTOR' });
    assert.equal(guest.statusCode, 201);
    assert.equal(secondPass.statusCode, 201);
    assert.equal(guest.data.emailSent, false);
    assert.equal(new URL(guest.data.inviteUrl).searchParams.get('pass'), guest.data.id);
    assert.notEqual(guest.data.pin, secondPass.data.pin);
    const credentials = { passId: guest.data.id, hackathonId: otherEvent.data.id, pin: guest.data.pin };
    assert.equal((await req('/api/judge/discover', 'POST', { passId: guest.data.id })).data.length, 1);
    assert.equal((await req('/api/judge/login', 'POST', credentials)).data.staff.role, 'mentor');
    const reset = await req(separate + '/staff/' + guest.data.id + '/reset-pin', 'POST', { confirmation: 'Guest' });
    assert.notEqual(reset.data.pin, guest.data.pin);
    assert.equal((await req('/api/judge/login', 'POST', credentials)).statusCode, 401);
    assert.equal((await req('/api/judge/login', 'POST', { ...credentials, pin: reset.data.pin })).statusCode, 200);
    await req(separate + '/staff/' + guest.data.id, 'DELETE', { confirmation: 'Guest' });
    assert.equal((await req('/api/judge/login', 'POST', { ...credentials, pin: reset.data.pin })).statusCode, 401);
    const a = await req(path + '/staff', 'POST', { name: 'Judge A', email: 'shared@example.com', role: 'judge', track: 'AI', expertise: ['pitch'] });
    const b = await req(`${path}/judges`, 'POST', { name: 'Judge B', email: 'judge-b@example.com' });
    const m = await req(`${path}/staff`, 'POST', { name: 'Mentor A', email: 'shared@example.com', role: 'mentor' });
    assert.equal(a.statusCode, 201); assert.equal(b.statusCode, 201); assert.equal(m.statusCode, 201);
    assert.equal(m.data.emailStatus, 'disabled');
    assert.equal(m.data.emailSent, false);
    assert.match(m.data.message, /email not configured/);
    assert.equal(new URL(m.data.inviteUrl).searchParams.get('email'), m.data.email);
    assert.deepEqual((await req('/api/judge/discover', 'POST', { email: 'shared@example.com' })).data, []);
    assert.equal((await req('/api/judge/login', 'POST', { email: 'shared@example.com', hackathonId: eventId, pin: a.data.pin })).statusCode, 401);
    assert.equal((await req(`${path}/publish-results`, 'PATCH')).statusCode, 409);
    assert.equal((await req(`${path}/go-live`, 'PATCH')).statusCode, 200);
    assert.equal((await req(`${path}/rounds`, 'PATCH', { rounds })).statusCode, 409);
    const discovered = (await req('/api/judge/discover', 'POST', { email: ' SHARED@example.com ' })).data;
    assert.equal(discovered.length, 2);
    assert.deepEqual(new Set(discovered.map((d: { role: string }) => d.role)), new Set(['judge', 'mentor']));
    assert.ok(discovered.every((d: object) => !('email' in d) && !('pin' in d) && !('pinHash' in d)));
    const login = async (staff: typeof a, role: string, legacy = false) => req(legacy ? '/api/auth/judge/login' : '/api/judge/login', 'POST', { email: staff.data.email, hackathonId: eventId, pin: staff.data.pin, role });
    const ja = (await login(a, 'judge', true)).data.token;
    assert.equal((await req('/api/judge/login','POST',{email:a.data.email,hackathonId:otherEvent.data.id,pin:a.data.pin,role:'judge'})).statusCode,401);
    const jb = (await login(b, 'judge')).data.token;
    const mentor = (await login(m, 'mentor')).data.token;
    const claims = jwt.decode(mentor) as jwt.JwtPayload;
    assert.equal(claims.role, 'mentor'); assert.equal(claims.judgeId, m.data.id); assert.equal(claims.name, 'Mentor A');
    await mongoose.connection.db!.collection('judgeAudio.files').createIndex({ 'metadata.ownerId': 1, 'metadata.uploadKey': 1 }, { unique: true });
    const audio = Buffer.alloc(12); audio.write('ftyp', 4, 'ascii');
    const uploadKey = `${teams[0].id}-${Date.now()}`;
    const uploaded = await fetch(base + '/api/judge/audio', { method: 'POST', headers: { Authorization: `Bearer ${ja}`, 'Content-Type': 'audio/mp4', 'X-Upload-Key': uploadKey }, body: audio });
    assert.equal(uploaded.status, 201);
    const audioPath = (await uploaded.json()).data.path;
    const downloaded = await fetch(base + audioPath, { headers: { Authorization: `Bearer ${ja}` } });
    assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()), audio);
    assert.equal((await fetch(base + audioPath, { headers: { Authorization: `Bearer ${jb}` } })).status, 404);
    // Reuse the existing format-validation fixture; no transcript or audio sample is generated.
    for (const token of [ja, mentor]) {
      const response = await fetch(base + '/api/judge/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'audio/mp4' }, body: audio });
      assert.equal(response.status, 503); // Providers deliberately disabled in integration tests.
    }
    assert.equal((await fetch(base + '/api/judge/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${ja}`, 'Content-Type': 'audio/ogg' }, body: audio })).status, 400);
    assert.equal((await fetch(base + '/api/judge/transcribe', { method: 'POST', headers: { Authorization: `Bearer ${owner}`, 'Content-Type': 'audio/mp4' }, body: audio })).status, 403);
    const audioId = audioPath.split('/').pop();
    const organizerAudio = await fetch(base + `${path}/audio/${audioId}`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(organizerAudio.status, 200);
    assert.deepEqual(Buffer.from(await organizerAudio.arrayBuffer()), audio);
    assert.equal((await fetch(base + `/api/organizer/hackathons/${otherEvent.data.id}/audio/${audioId}`, { headers: { Authorization: `Bearer ${owner}` } })).status, 404);
    const outsider = (await registerOrganizer(base)).token;
    assert.equal((await fetch(base + `${path}/audio/${audioId}`, { headers: { Authorization: `Bearer ${outsider}` } })).status, 404);
    const retried = await fetch(base + '/api/judge/audio', { method: 'POST', headers: { Authorization: `Bearer ${ja}`, 'Content-Type': 'audio/mp4', 'X-Upload-Key': uploadKey }, body: audio });
    assert.equal((await retried.json()).data.path, audioPath);
    assert.equal(await mongoose.connection.db!.collection('judgeAudio.files').countDocuments(), 1);
    const sync = (token: string, evaluations: unknown[]) => req('/api/judge/evaluations/sync', 'POST', { evaluations }, token);
    const timestamp = new Date().toISOString();
    assert.equal((await sync(mentor, [{ teamId: teams[0].id, scores: { pitch: 10 }, clientUpdatedAt: timestamp }])).statusCode, 403);
    assert.equal((await sync(ja, [{ teamId: teams[0].id, scores: { pitch: 26 }, clientUpdatedAt: timestamp }])).statusCode, 400);
    assert.equal((await sync(ja, [{ teamId: teams[0].id, scores: { pitch: null }, clientUpdatedAt: timestamp }])).statusCode, 400);
    assert.equal((await sync(ja, [{ teamId: teams[0].id, scores: { unknown: 5 }, clientUpdatedAt: timestamp }])).statusCode, 400);
    const ea = teams.slice(0, 3).map((t: { id: string }, i: number) => ({ teamId: t.id, scores: { pitch: 10 + i * 5, tech: null }, clientUpdatedAt: timestamp }));
    const eb = teams.slice(0, 3).map((t: { id: string }, i: number) => ({ teamId: t.id, roundNumber: 1, scores: { tech: 30 + i * 15 }, clientUpdatedAt: timestamp }));
    const [firstSync, retrySync] = await Promise.all([sync(ja, ea), sync(ja, ea)]);
    assert.equal(retrySync.statusCode, 200);
    assert.deepEqual(retrySync.data, firstSync.data);
    const submitted = ea.map((e:{teamId:string})=>e.teamId);
    assert.equal(await Evaluation.countDocuments({teamId:{$in:submitted},roundNumber:1}),3);
    assert.equal(await mongoose.connection.collection('scoreHistory').countDocuments({teamId:{$in:submitted},round:1}),3);
    assert.equal(firstSync.statusCode, 200);
    assert.deepEqual(firstSync.data.map((row: { teamId: string }) => row.teamId), ea.map((row: { teamId: string }) => row.teamId));
    const mixed = await sync(ja, [
      { ...ea[0], scores: { pitch: 0 }, clientUpdatedAt: new Date(Date.parse(timestamp) - 1000).toISOString() },
      { ...ea[1], clientUpdatedAt: new Date(Date.parse(timestamp) + 1).toISOString() },
    ]);
    assert.deepEqual(mixed.data.map((row: { status: string }) => row.status), ['ignored', 'synced']);
    assert.equal((await sync(jb, eb)).statusCode, 200);
    const stale = await sync(ja, [{ ...ea[0], scores: { pitch: 0 }, clientUpdatedAt: new Date(Date.now() - 60000).toISOString() }]);
    assert.equal(stale.data[0].status, 'ignored');
    const checklist = await req('/api/judge/my-evaluations?roundNumber=1', 'GET', undefined, ja);
    assert.equal(checklist.data.length, 3);
    assert.ok(checklist.data.some((e: { tableNumber: string; scoreGiven: number }) => e.tableNumber === 'Room-204 / T-12' && e.scoreGiven === 40));
    const note = { teamId: teams[0].id, roundNumber: 1, checkpointStatus: 'needs_help', note: 'Demo needs work', suggestions: ['Prepare a demo'] };
    assert.equal((await req('/api/judge/mentor-notes', 'POST', note, ja)).statusCode, 403);
    const retryable = { ...note, clientSubmissionId: 'first-check-in' };
    const [firstNote, retryNote] = await Promise.all([req('/api/judge/mentor-notes', 'POST', retryable, mentor), req('/api/judge/mentor-notes', 'POST', retryable, mentor)]);
    assert.equal(firstNote.statusCode, 201);
    assert.equal(retryNote.statusCode, 201);
    assert.equal(firstNote.data._id, retryNote.data._id);
    assert.ok(!('clientSubmissionId' in firstNote.data));
    assert.equal((await req('/api/judge/mentor-notes', 'POST', { ...retryable, teamId: teams[1].id }, mentor)).statusCode, 409);
    assert.equal((await req('/api/judge/my-mentor-notes', 'GET', undefined, mentor)).data.length, 1);
    assert.equal((await req(`${path}/mentor-notes`)).data.length, 1);
    const board = (await req(`${path}/leaderboard?roundNumber=1&ranking=raw`)).data;
    assert.deepEqual(board.leaderboard.map((r: { rawAvgScore: number }) => r.rawAvgScore), [80, 60, 40]);
    const page=(await req(path+'/leaderboard?roundNumber=1&ranking=raw&offset=1&limit=1')).data;
    assert.equal(page.leaderboard[0].teamId,board.leaderboard[1].teamId);
    assert.deepEqual(page.page,{offset:1,total:3,hasMore:true});
    assert.equal(board.summary.totalEvaluations, 6); assert.equal(board.summary.unjudgedTeams, 1);
    assert.equal(board.summary.totalJudges, 2); assert.equal(board.summary.totalMentors, 1);
    assert.equal(board.teamCoverage.find((t: { teamId: string }) => t.teamId === teams[0].id).mentorNoteCount, 1);
    assert.equal(board.teamCoverage.find((t: { teamId: string }) => t.teamId === teams[3].id).isUnderJudged, true);
    assert.ok(Array.isArray((await req(`${path}/leaderboard`)).data));
    assert.equal((await req(`${path}/active-round`, 'PATCH', { activeRound: 3 })).statusCode, 400);
    assert.equal((await req(`${path}/active-round`, 'PATCH', { activeRound: 2 })).statusCode, 200);
    const emptyFloor = (await req(path + '/floor')).data;
    assert.deepEqual([emptyFloor.totalTables, emptyFloor.needsJudge, emptyFloor.inProgress, emptyFloor.completed], [4,4,0,0]);
    assert.equal(emptyFloor.pin, null);
    assert.deepEqual(emptyFloor.summary, { totalTables: 4, waiting: 4, inProgress: 0, completed: 0 });
    for (const query of ['round=1','roundId=1','roundNumber=1']) {
      const selected = (await req(path + '/floor?' + query)).data;
      assert.equal(selected.roundNumber, 1);
      assert.equal(selected.activeRound, 2);
    }
    assert.equal((await req(path + '/floor?round=1&roundId=2')).statusCode, 400);
    assert.equal(emptyFloor.targetJudgesPerTeam, 2);
    const coverage = (await req(path + '/coverage')).data;
    assert.equal(coverage.roundNumber, 2);
    assert.equal(coverage.summary.judgedTeams, 0);
    const pass = await Judge.findById(a.data.id).select('+pinEncrypted').orFail();
    await Judge.updateOne({ _id: pass._id }, { $set: { pinEncrypted: 'unreadable' } });
    try {
      const degraded = await req(path + '/floor?staffId=' + a.data.id);
      assert.equal(degraded.statusCode, 200);
      assert.equal(degraded.data.pin, null);
      const list = await req(path + '/staff');
      assert.equal(list.statusCode, 200);
      assert.equal(list.data.find((s: {id:string}) => s.id === a.data.id).pin, null);
      assert.equal(degraded.data.totalTables, 4);
    } finally {
      await Judge.updateOne({ _id: pass._id }, { $set: { pinEncrypted: pass.pinEncrypted } });
    }
    const bundle = (await req('/api/judge/hackathon-bundle?version=2', 'GET', undefined, ja)).data;
    assert.equal(bundle.hackathon.rubric[0].id, 'demo');
    assert.deepEqual(bundle.teams.find((t: { id: string }) => t.id === teams[0].id).members, ['Alice', 'Bob']);
    assert.equal((await sync(ja, ea)).statusCode, 409);
    assert.equal((await sync(ja, [{ teamId: teams[0].id, roundNumber: 2, scores: { demo: 100 }, clientUpdatedAt: timestamp }])).statusCode, 200);
    const partial = (await req(path + '/floor?staffId=' + a.data.id)).data;
    assert.equal(partial.pin, a.data.pin);
    assert.equal(partial.deskCheckIn.pin, a.data.pin);
    assert.equal(partial.recentActivity[0].teamId, teams[0].id);
    assert.equal(partial.recentActivity[0].judgedCount, 1);
    assert.equal(partial.inProgress, 1);
    assert.equal(partial.staff.find((p: {id:string}) => p.id === a.data.id).count, 1);
    const table = partial.tables.find((t: {teamId:string}) => t.teamId === teams[0].id);
    assert.deepEqual(table.members, ['Alice','Bob']);
    assert.ok(Date.parse(table.judges[0].at));
    assert.equal((await sync(jb, [{ teamId: teams[0].id, roundNumber: 2, scores: { demo: 160 }, clientUpdatedAt: timestamp }])).statusCode, 200);
    assert.equal(await Evaluation.countDocuments({ hackathonId: eventId, teamId: teams[0].id, judgeId: a.data.id }), 2);
    const floor = (await req(path + '/floor')).data;
    assert.deepEqual([floor.needsJudge, floor.inProgress, floor.completed, floor.ready], [3,0,1,false]);
    const started = performance.now();
    const overall = (await req(`${path}/leaderboard?roundNumber=all&ranking=raw&limit=all`)).data;
    console.log('leaderboard latency (fixture)', Math.round(performance.now() - started), 'ms');
    assert.equal(overall.leaderboard.find((r: { teamId: string }) => r.teamId === teams[0].id).rawAvgScore, 58.75);
    assert.equal(overall.summary.totalEvaluations, 8);
    assert.equal((await req(`${path}/staff?role=mentor`)).data[0].totalTeams, 1);
    assert.equal((await req(`${path}/staff/${a.data.id}`, 'DELETE', { confirmation: 'Judge A' })).statusCode, 200);
    assert.equal((await sync(ja, ea)).statusCode,403);
    assert.equal((await req('/api/judge/hackathon-bundle', 'GET', undefined, ja)).statusCode, 403);
    const reinvited = await req(`${path}/staff`, 'POST', { name: 'Judge A', email: 'shared@example.com' });
    assert.equal(reinvited.statusCode, 201);
    assert.equal((await req('/api/judge/hackathon-bundle', 'GET', undefined, ja)).statusCode, 403);
    assert.equal((await login(reinvited, 'judge')).statusCode, 200);
    const alien = (await registerOrganizer(base)).token;
    assert.equal((await fetch(base + path + '/teams')).status,401);
    const expired = jwt.sign({role:'organizer',sub:ownerId}, process.env.JWT_SECRET!, {
      issuer:'hackmate-api', audience:'hackmate', expiresIn:-1,
    });
    assert.equal((await req(path+'/teams','GET',undefined,expired)).statusCode,401);
    assert.equal((await req(path+'/teams','GET',undefined,jb)).statusCode,403);
    const second = await req('/api/organizer/hackathons','POST',{name:'Second owner',date:'2026-12-02',rounds},alien);
    const secondPath='/api/organizer/hackathons/'+second.data.id;
    assert.equal((await req(secondPath+'/teams/bulk','POST',{teams:[{name:'Second',tableNumber:'B'}]},alien)).statusCode,201);
    for (const route of ['/teams','/staff','/leaderboard','/evaluations','/certificates','/certificate-template/image','/generate-reports/status','/backup']) {
      assert.equal((await req(secondPath+route)).statusCode,404,route);
    }
    assert.equal((await req(secondPath+'/teams','DELETE',{confirmation:'Second owner'})).statusCode,404);
    assert.equal((await req(secondPath+'/teams','GET',undefined,alien)).data.length,1);
    assert.equal((await req(secondPath+'/go-live','PATCH',{},alien)).statusCode,200);
    for (const role of ['mentor','judge']) {
      const profile = { name: 'Reviewer ' + role, email: role + '@example.org', role };
      const invitation = await req(secondPath+'/staff','POST',profile,alien);
      const staffPath = secondPath+'/staff/'+invitation.data.id;
      const credentials = (pin:string) => req('/api/judge/login','POST',{
        email:profile.email, role, hackathonId:second.data.id, pin,
      });
      const initial = await credentials(invitation.data.pin);
      assert.equal(initial.statusCode,200);
      assert.equal(Object.hasOwn(initial.data.staff,'pin'),false);
      const confirm = {confirmation:profile.name};
      assert.equal((await req(staffPath+'/reset-pin','POST',confirm,alien)).statusCode,200);
      assert.equal((await credentials(invitation.data.pin)).statusCode,401);
      assert.equal((await req('/api/judge/session','GET',undefined,initial.data.token)).statusCode,403);
      const replacement = (await req(secondPath+'/staff?role='+role,'GET',undefined,alien)).data[0];
      const current = await credentials(replacement.pin);
      assert.equal(current.statusCode,200);
      assert.equal((await req(staffPath,'DELETE',confirm,alien)).statusCode,200);
      assert.equal((await credentials(replacement.pin)).statusCode,401);
      assert.equal((await req('/api/judge/session','GET',undefined,current.data.token)).statusCode,403);
    }
    const denied = await fetch(base+path+'/teams',{headers:{Origin:'https://untrusted.invalid'}});
    assert.equal(denied.headers.get('access-control-allow-origin'),null);
    const allowed = await fetch(base+path+'/teams',{headers:{Origin:'http://localhost:3000'}});
    assert.equal(allowed.headers.get('access-control-allow-origin'),'http://localhost:3000');
    assert.equal((await req(path + '/floor?staffId=' + a.data.id, 'GET', undefined, alien)).statusCode, 404);
    assert.equal((await req(`${path}/coverage`, 'GET', undefined, alien)).statusCode, 404);
    assert.equal((await req(`${path}/evaluations?roundNumber=2`)).data.length, 2);
    assert.equal((await req(`${path}/evaluations`, 'GET', undefined, alien)).statusCode, 404);
    assert.equal((await req(`${path}/teams`, 'DELETE', { confirmation: 'College Hack' })).statusCode, 409);
    assert.equal((await req(`${path}/teams/${teams[0].id}`, 'DELETE', { confirmation: teams[0].name })).statusCode, 409);
    assert.equal((await req(`${path}/generate-reports/status`)).data.running, false);
    assert.equal((await req(`${path}/generate-reports/status`, 'GET', undefined, alien)).statusCode, 404);
    const teamPath = path + '/teams/' + teams[0].id;
    assert.equal((await req(teamPath + '/archive', 'POST', { confirmation: teams[0].name, reason: 'Withdrawn' })).statusCode, 200);
    const afterArchive = (await req(path + '/floor')).data;
    assert.deepEqual([afterArchive.totalTables, afterArchive.needsJudge, afterArchive.completed], [3,3,0]);
    assert.ok(afterArchive.staff.every((p: {count:number}) => p.count === 0));
    assert.equal((await req(teamPath + '/restore', 'POST', { confirmation: teams[0].name })).statusCode, 200);
    assert.equal((await req(path + '/floor')).data.completed, 1);
    const loginAfterRestore = await req('/api/auth/team/login', 'POST', { teamCode: teams[0].teamCode, pin: teams[0].pin });
    assert.equal(loginAfterRestore.statusCode, 200);
    const teamToken = loginAfterRestore.data.token;
    const privateCard = (await req('/api/team/scorecard', 'GET', undefined, teamToken)).data;
    assert.equal(privateCard.locked, true);
    assert.equal(privateCard.rank, undefined);
    const originalFetch = globalThis.fetch;
    let release!: () => void;
    const barrier = new Promise<void>((resolve) => { release = resolve; });
    process.env.GEMINI_API_KEY = 'test-only';
    globalThis.fetch = async (input, init) => {
      if (String(input).startsWith('https://generativelanguage.googleapis.com/')) { await barrier; return new Response('{}', { status: 503 }); }
      return originalFetch(input, init);
    };
    try {
      const started = await req(`${path}/generate-reports?async=1`, 'POST');
      assert.equal(started.statusCode, 202);
      assert.equal((await req(`${path}/generate-reports/status`)).data.running, true);
      assert.equal((await req(`${path}/generate-reports?async=1`, 'POST')).statusCode, 409);
      // An unrelated revision must not discard finished reports; changed own evidence must.
      assert.equal((await req('/api/judge/mentor-notes', 'POST', { ...note, roundNumber: 2 }, mentor)).statusCode, 201);
      assert.equal((await sync(jb, [{ teamId: teams[0].id, roundNumber: 2, scores: { demo: 160 }, rawComment: 'Updated evaluation', clientUpdatedAt: new Date(Date.now() + 1000).toISOString() }])).statusCode, 200);
      release();
      let status;
      for (let attempt = 0; attempt < 200; attempt++) {
        status = (await req(`${path}/generate-reports/status`)).data;
        if (!status.running) break;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(status.running, false);
      assert.equal(status.completed, 3);
      assert.deepEqual([status.generated, status.fallback, status.failed], [0, 3, 1]);
      assert.ok(status.finishedAt);
      assert.equal(await TeamReport.countDocuments({ hackathonId: eventId }), 3);
    } finally { release(); globalThis.fetch = originalFetch; process.env.GEMINI_API_KEY = ''; }
    const noProvider = await req(path + '/generate-reports?async=1', 'POST', { retryFailed: true });
    assert.equal(noProvider.statusCode, 503);
    assert.match(JSON.stringify(noProvider), /GEMINI_API_KEY/);
    process.env.GEMINI_API_KEY = 'test-only';
    globalThis.fetch = async (input, init) => String(input).startsWith('https://generativelanguage.googleapis.com/')
      ? new Response('{}', { status: 503 }) : originalFetch(input, init);
    const reads = { teams: 0, evaluations: 0 };
    mongoose.set('debug', (collection: string, operation: string) => {
      if (operation === 'find' && (collection === 'teams' || collection === 'evaluations')) reads[collection]++;
    });
    try {
      const reports = await req(`${path}/generate-reports`, 'POST', { retryFailed: true });
      assert.equal(reports.statusCode, 200, JSON.stringify(reports));
      assert.deepEqual([reports.data.generated, reports.data.fallback, reports.data.failed], [0, 4, 0]);
      const status = (await req(`${path}/generate-reports/status`)).data;
      assert.deepEqual([status.generated, status.fallback, status.failed], [0, 4, 0]);
      assert.deepEqual(reads, { teams: 1, evaluations: 1 });
    } finally { mongoose.set('debug', false); globalThis.fetch = originalFetch; process.env.GEMINI_API_KEY = ''; }
    assert.equal((await req(path + '/finalize', 'PATCH', { confirmation: 'College Hack' })).statusCode, 409);
    assert.equal((await req(path + '/finalize', 'PATCH', { confirmation: 'College Hack', acceptMissing: true })).statusCode, 200);
    assert.equal((await req(path + '/publish-results', 'PATCH', { confirmation: 'College Hack' })).statusCode, 200);
    assert.equal((await req('/api/judge/mentor-notes', 'POST', retryable, mentor)).data._id, firstNote.data._id);
    assert.equal((await req(`${path}/teams/${teams[3].id}`, 'DELETE', { confirmation: teams[3].name })).statusCode, 409);
    assert.equal((await req(`${path}/active-round`, 'PATCH', { activeRound: 1 })).statusCode, 409);
    assert.equal((await sync(jb, [{ teamId: teams[0].id, roundNumber: 2, scores: { demo: 160 }, clientUpdatedAt: timestamp }])).statusCode, 409);
    assert.equal((await req('/api/judge/mentor-notes', 'POST', { ...note, roundNumber: 2 }, mentor)).statusCode, 409);
    const scorecard = await req('/api/team/scorecard', 'GET', undefined, teamToken);
    assert.equal(scorecard.statusCode, 200); assert.equal(scorecard.data.locked, false); assert.equal(scorecard.data.rawAvgScore, 58.75);
    const judgeReportCount = await TeamReport.countDocuments({ hackathonId: eventId });
    assert.equal(judgeReportCount, 4);
    assert.equal(scorecard.data.roundScores.length,2);
    assert.equal(scorecard.data.roundScores[1].score,65);
    assert.equal((await req(path+'/archive','POST',{confirmation:'College Hack'})).statusCode,200);
    for (const token of [jb, mentor]) assert.equal((await req('/api/judge/session','GET',undefined,token)).statusCode,403);
    assert.equal((await req('/api/organizer/history','GET',undefined,alien)).data.length,0);
    const archive=(await req('/api/organizer/history')).data.find((e:{id:string})=>e.id===eventId);
    assert.deepEqual([archive.teams,archive.participants,archive.status],[4,4,'published']);
    assert.equal((await req('/api/team/scorecard','GET',undefined,teamToken)).data.roundScores[1].score,65);
    assert.equal((await Judge.findById(m.data.id))!.role, 'mentor');
    assert.equal(await Team.countDocuments({ hackathonId: eventId }), 4);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.connection.dropDatabase(); await mongoose.disconnect();
  }
});
