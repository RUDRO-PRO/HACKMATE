import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import mongoose from 'mongoose';
import { app } from '../src/index.js';
import { signToken } from '../src/middleware/auth.js';
import { registerOrganizer } from './registerOrganizer.js';
import { Hackathon } from '../src/models/Hackathon.js';
import { Judge } from '../src/models/Judge.js';
import { Team } from '../src/models/Team.js';
import { TeamReport } from '../src/models/TeamReport.js';
import { parseTeamImport } from '../src/services/teamImport.service.js';
import { encryptPin, decryptPin } from '../src/services/teamCredentials.service.js';

process.env.TEAM_CREDENTIALS_KEY = 'test-only-credential-key-32-characters';
const csv = '\uFEFFname,tableNumber,leaderEmail,githubUrl,liveUrl,leaderName,members,projectTitle,extra\r\n"Team, One",1,LEAD@example.com,,,"A ""Leader""","A, B",Demo,ignored\r\n\r\n';

test('CSV and JSON import agree on BOM, CRLF, quotes, blanks and metadata', () => {
  const preview = parseTeamImport(csv);
  assert.deepEqual(parseTeamImport(csv), preview);
  assert.deepEqual(parseTeamImport({ csv }), preview);
  assert.deepEqual(parseTeamImport({ teams: preview }), preview);
  assert.equal(preview[0]?.leaderName, 'A "Leader"');
  assert.ok(!Object.hasOwn(preview[0]!, 'liveUrl'));
  assert.equal(preview[0]?.leaderEmail, 'lead@example.com');
});

test('imports reject NULs, binary headers and oversized CSV with 400', () => {
  assert.throws(() => parseTeamImport('name\nA\0B'), { status: 400, message: /binary/ });
  for (const magic of ['PK\x03\x04', '%PDF', '\x7fELF', 'MZ', '\x89PNG', '\uFFFDPNG']) {
    assert.throws(() => parseTeamImport({ csv: magic + ',name\nx,Team' }), { status: 400, message: /binary/ });
  }
  assert.throws(() => parseTeamImport('name\n' + 'x'.repeat(1_048_576)), { status: 400, message: /1 MB/ });
});

test('HTTP body limits reject oversized CSV and scope the smaller JSON limit to /teams/import', async () => {
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const base = 'http://127.0.0.1:' + address.port + '/api/organizer/hackathons/' + new mongoose.Types.ObjectId() + '/teams/';
    const body = JSON.stringify({ csv: 'x'.repeat(1_048_576) });
    const post = async (path: string, type: string) =>
      (await fetch(base + path, { method: 'POST', headers: { 'Content-Type': type }, body })).status;
    assert.equal(await post('bulk', 'text/csv'), 400);
    assert.equal(await post('bulk', 'application/csv'), 400);
    assert.equal(await post('import', 'application/json'), 413);
    assert.equal(await post('bulk', 'application/json'), 401); // Passed parsing and reached authentication.
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});

test('imports bound statements, columns, record size and rows before grouping', () => {
  const statement = 'x'.repeat(2000);
  assert.equal(parseTeamImport('name,problemStatement\nTeam, ' + statement + ' ')[0]?.problemStatement, statement);
  assert.throws(() => parseTeamImport('name,problemStatement\nTeam,' + statement + 'x'), { status: 400, message: /problemStatement/ });
  const extra = Array.from({ length: 30 }, (_, i) => 'extra' + i);
  assert.throws(() => parseTeamImport('name,' + extra.join(',') + '\nTeam' + ',x'.repeat(30)), { status: 400, message: /columns/ });
  assert.throws(() => parseTeamImport('name,extra\nTeam,' + 'x'.repeat(16_385)), { status: 400, message: /16384/ });
  const repeated = 'name\n' + 'Team\n'.repeat(2000);
  assert.equal(parseTeamImport(repeated).length, 1);
  assert.throws(() => parseTeamImport(repeated + 'Team'), { status: 400, message: /rows/ });
  assert.throws(() => parseTeamImport({ rows: Array(2001).fill({ name: 'Team' }) }), { status: 400, message: /rows/ });
});

test('formula prefixes are neutralized in mapped text and individual member names', () => {
  const formula = "=CMD|' /C calc'!A0";
  assert.equal(parseTeamImport('name\n' + formula)[0]?.name, "'" + formula);
  const [team] = parseTeamImport([{ name: 'Team', room: '-12', leaderName: '@Lead', projectTitle: '\t+Title',
    problemStatement: '\r=Text', track: '-Track', members: 'Sam; =Member; -123-456-7890' }]);
  assert.deepEqual(team, { name: 'Team', tableNumber: '-12', leaderEmail: '', leaderName: "'@Lead",
    projectTitle: "'+Title", problemStatement: "'=Text", track: "'-Track", members: ['Sam', "'=Member", '-123-456-7890', "'@Lead"] });
  assert.equal(parseTeamImport('name,tableNumber\nTeam,=1+2')[0]?.tableNumber, "'=1+2");
});

test('member columns merge across CSV formats and include the leader once', () => {
  const csv = 'team,room,email,team_lead_name,members,member_names,participants,member_1,member_6\n' +
    'Builders,1,lead@example.org, Pat ,"Sam; Jo",sam;Tao,Bo|Jo, Lee ,Kim';
  assert.deepEqual(parseTeamImport(csv)[0]?.members, ['Sam', 'Jo', 'Tao', 'Bo', 'Lee', 'Kim', 'Pat']);
  assert.deepEqual(parseTeamImport({ csv, columnMapping: { members: 'members' } }), parseTeamImport(csv));
  const team = { name: 'Builders', tableNumber: 1, leaderEmail: 'lead@example.org', leader_name: 'pat' };
  assert.deepEqual(parseTeamImport([ { ...team, members: [' Pat ', 'Pat', ''] } ])[0]?.members, ['Pat']);
  assert.deepEqual(parseTeamImport([team])[0]?.members, ['pat']);
});

test('CSV imports accept required columns alone and quoted multiline cells', () => {
  for (const input of ['name,tableNumber,leaderEmail\nTeam,2,a@example.com\n', 'name,tableNumber,leaderEmail\n"Team\r\nTwo",2,a@example.com\n']) {
    assert.equal(parseTeamImport(input)[0]?.tableNumber, '2');
  }
});

test('omitted columns and blank optional cells produce only the required fields', () => {
  const required = { name: 'Team', tableNumber: '1', leaderEmail: 'lead@example.org' };
  const headers = 'name,tableNumber,leaderEmail';
  const values = 'Team,1,lead@example.org';
  assert.deepEqual(parseTeamImport(`${headers}\n${values}`), [required]);
  assert.deepEqual(parseTeamImport(`${headers},problemStatement,projectTitle,track,leaderName,members,githubUrl,liveUrl\n${values},"  ", , , , " ; | ", ,`), [required]);
  assert.deepEqual(parseTeamImport({ teams: [{ ...required, members: [' ', ''] }] }), [required]);
});

test('problem statement aliases, custom headers, and explicit unmapping agree with the CSV mapper', () => {
  const statement = 'Which routes, including "express", need better coverage?\r\nMeasure the wait at each stop.';
  const quoted = `"  ${statement.replaceAll('"', '""')}  "`;
  const csv = (header: string) => `name,tableNumber,leaderEmail,${header}\r\nTeam,1,lead@example.org,${quoted}`;
  for (const header of ['Problem Statement', 'problem_statement', 'problem', 'PS', 'challenge', 'statement', 'Theme Description']) {
    assert.equal(parseTeamImport(csv(header))[0]?.problemStatement, statement);
  }
  assert.equal(parseTeamImport({ csv: csv('Brief'), columnMapping: { problemStatement: 'Brief' } })[0]?.problemStatement, statement);
  assert.ok(!Object.hasOwn(parseTeamImport({ csv: csv('PS'), columnMapping: { problemStatement: null } })[0]!, 'problemStatement'));
});

test('CSV statements survive MongoDB storage and all roster, bundle, leaderboard and scorecard responses', { skip: !process.env.TEST_MONGO_URI }, async () => {
  process.env.JWT_SECRET = 'test-only-jwt-secret-at-least-32-characters';
  await mongoose.connect(process.env.TEST_MONGO_URI!, { dbName: `hackmate_metadata_test_${new mongoose.Types.ObjectId()}` });
  const server = app.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const { id: owner, token: organizer } = await registerOrganizer('http://127.0.0.1:' + address.port);
    const event = await Hackathon.create({ name: 'Roster', organizerId: owner, date: new Date(), status: 'live', rubric: [{ id: 'demo', label: 'Demo', maxScore: 100 }] });
    const staff = await Judge.create({ hackathonId: event._id, name: 'Judge', email: 'judge@example.org', pinHash: 'hash', verified: true });
    const judge = signToken({ role: 'judge', sub: staff.id, hackathonId: event.id });
    const path = `/api/organizer/hackathons/${event.id}`;
    const request = async (path: string, token = organizer, options: RequestInit = {}) => {
      const res = await fetch(`http://127.0.0.1:${address.port}${path}`, { ...options, headers: { Authorization: `Bearer ${token}`, ...options.headers } });
      const body = await res.json();
      assert.ok(res.ok, JSON.stringify(body));
      return body.data;
    };
    const upload = (csv: string) => request(`${path}/teams/bulk`, organizer, { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: csv });
    const headers = 'name,tableNumber,leaderEmail';
    const statement = 'Which stops need lighting, signage, or both?';
    const [bare] = await upload(`${headers}\nBare,1,bare@example.org`);
    const [provided, blank] = await upload(`${headers},Problem Statement\nProvided,2,lead@example.org,"  ${statement}  "\nBlank,3,blank@example.org,"  "`);
    const [listTeam] = await upload('team_name,members\nAlpha,"Sam,Jo;Pat"');
    const registrations = 'student_id,student_name,email,team_name,role,track,college\n1,Kim,k@example.org,Beta,leader,AI,X\n2,Alex,a@example.org,Beta,member,AI,X\n3,kim,k@example.org,Beta,member,AI,X';
    const [studentTeam] = await upload(registrations);
    assert.equal(listTeam.tableNumber, 'T-04');
    assert.equal(studentTeam.tableNumber, 'T-05');
    assert.deepEqual(listTeam.members, ['Sam','Jo','Pat']);
    assert.deepEqual(studentTeam.members, ['Kim','Alex']);
    assert.notEqual(listTeam.teamCode, studentTeam.teamCode);
    assert.equal(studentTeam.pin.length, 6);
    assert.equal((await upload(registrations))[0].id, studentTeam.id);
    const check = (rows: { teamCode: string; problemStatement?: string }[]) => {
      const byCode = new Map(rows.map((row) => [row.teamCode, row]));
      assert.equal(byCode.get(provided.teamCode)?.problemStatement, statement);
      for (const team of [bare, blank]) {
        const row = byCode.get(team.teamCode);
        assert.ok(row);
        for (const key of ['problemStatement', 'projectTitle', 'track', 'leaderName', 'members', 'githubUrl', 'liveUrl']) {
          assert.ok(!Object.hasOwn(row, key), `${team.teamCode} unexpectedly contains ${key}`);
        }
      }
    };
    check([bare, provided, blank]);
    check(await Team.collection.find({ hackathonId: event._id }).toArray());
    check(await request(`${path}/teams`));
    for (const version of [1, 2]) check((await request(`/api/judge/hackathon-bundle?version=${version}`, judge)).teams);
    for (const step of ['finalize','publish-results']) await request(path + '/' + step, organizer, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation: 'Roster', ...(step === 'finalize' && { acceptMissing: true }) }),
    });
    check(await request(`${path}/leaderboard`));
    check((await request(`${path}/leaderboard?roundNumber=all`)).leaderboard);
    const scorecards = await Promise.all([bare, provided, blank].map((team) =>
      request('/api/team/scorecard', signToken({ role: 'team', sub: team.id, teamId: team.id }))));
    check(scorecards.map((card) => card.team));
    const report = await TeamReport.findOne({ teamId: bare.id }).orFail();
    const legacy = JSON.parse(report.aiFeedback);
    legacy.version = 1;
    legacy.feedbackStatus = 'generated';
    legacy.feedback.workedWell = ['Previously generated project premise'];
    await report.updateOne({ aiFeedback: JSON.stringify(legacy) });
    const oldScorecard = await request('/api/team/scorecard', signToken({ role: 'team', sub: bare.id, teamId: bare.id }));
    assert.deepEqual(oldScorecard.aiFeedback.workedWell, []);
    assert.equal(oldScorecard.githubAudit, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test('imports reject malformed rows, duplicate tables/headers, missing headers and invalid URLs', () => {
  for (const input of [
    'name,tableNumber,leaderEmail\nTeam,1,bad',
    'name,tableNumber,leaderEmail\nTeam,1,a@example.com\nOther,1,b@example.com',
    'name,tableNumber,leaderEmail\nTeam,1',
    'name,name,tableNumber,leaderEmail\nA,B,1,a@example.com',
    'name,tableNumber,leaderEmail,liveUrl\nA,1,a@example.com,javascript:alert(1)',
    'name,tableNumber,leaderEmail\n"unclosed,1,a@example.com',
  ]) {
    assert.throws(() => parseTeamImport(input));
  }
  assert.equal(parseTeamImport('name,tableNumber,leaderEmail\nTeam,,a@example.com')[0]?.tableNumber, 'T-01');
});

test('imports enforce 500 rows without truncating larger imports', () => {
  const input = (count: number) => 'name,tableNumber,leaderEmail\n' + Array.from({ length: count }, (_, i) => `Team ${i},${i + 1},a@example.com`).join('\n');
  assert.equal(parseTeamImport(input(500)).length, 500);
  assert.throws(() => parseTeamImport(input(501)));
});

test('PIN ciphertext is randomized, recoverable, and authenticated', () => {
  const encrypted = encryptPin('ABC234');
  assert.equal(decryptPin(encrypted), 'ABC234');
  assert.notEqual(encryptPin('ABC234'), encrypted);
  assert.ok(!encrypted.includes('ABC234'));
  const parts = encrypted.split('.');
  parts[2] = Buffer.from('tamper').toString('base64');
  assert.throws(() => decryptPin(parts.join('.')));
});

test('arbitrary headers map explicitly and aliases support flexible room labels and member arrays', () => {
  const csv = 'Our Team,Where,Mail,People,Category\nOne, Room-204 / T-12 ,one@example.com,Alice; Bob|Carol,AI';
  const result = parseTeamImport({ csv, columnMapping: { name: 'Our Team', tableNumber: 'Where', leaderEmail: 'Mail', members: 'People' } });
  assert.equal(result[0]?.tableNumber, 'Room-204 / T-12');
  assert.deepEqual(result[0]?.members, ['Alice', 'Bob', 'Carol']);
  assert.equal(result[0]?.track, 'AI');
  assert.throws(() => parseTeamImport({ rows: [{ team: 'A', room: 'Lab-B', email: 'a@example.com' }, { team: 'B', room: 'lab-b', email: 'b@example.com' }] }), /case-insensitive/);
  assert.deepEqual(parseTeamImport({ rows: [{ team: 'A', name: 'B', room: 'Lab', email: 'a@example.com' }] })[0]?.members, ['B']);
  assert.throws(() => parseTeamImport({ rows: [{ name: 'A', room: 'x'.repeat(61), email: 'a@example.com' }] }));
});

test('reviewed participant delimiters and repeated team rows', () => {
  assert.deepEqual(parseTeamImport('team_id,member_1_name,member_2_name,leader_name\nT2,"Roy, Ananya",Sam,sam')[0]?.members,['Roy, Ananya','Sam']);
  const csv = 'team_name,members\nAlpha,"rudro, riya, rittik"';
  assert.deepEqual(parseTeamImport(csv)[0]?.members, ['rudro', 'riya', 'rittik']);
  assert.deepEqual(parseTeamImport({ csv: 'team_id,members\nT1,"Doe, John"', delimiter: 'keep' })[0]?.members, ['Doe, John']);
  assert.deepEqual(parseTeamImport('Team Name,Participant Name\nAlpha,Sam\nAlpha,Jo')[0]?.members, ['Sam', 'Jo']);
  assert.deepEqual(parseTeamImport('Team ID,Team Leader,Additional Members,Member 7\nT1,Sam,Jo|Kit,Pat')[0]?.members, ['Jo', 'Kit', 'Pat', 'Sam']);
});

test('table-free team and student rosters group before assigning labels', () => {
  const teams = parseTeamImport('team_name,members\nAlpha,"Sam, Jo; Pat|Alex"\nBeta,Kim');
  assert.deepEqual(teams.map(t => t.tableNumber), ['T-01','T-02']);
  assert.deepEqual(teams[0]?.members, ['Sam','Jo','Pat','Alex']);
  const students = parseTeamImport('student_id,student_name,email,team_name,role,track,college\n1,Sam,s@example.org,Alpha,member,AI,X\n2,Jo,j@example.org,Alpha,leader,AI,X\n3,sam,s@example.org,Alpha,member,AI,X');
  assert.equal(students.length,1);
  assert.deepEqual(students[0]?.members,['Sam','Jo']);
  assert.equal(students[0]?.leaderEmail,'j@example.org');
  assert.equal(students[0]?.tableNumber,'T-01');
  assert.equal(parseTeamImport('team_name\nAlpha')[0]?.tableNumber,'T-01');
  assert.deepEqual(parseTeamImport('Group,member_1,member_2,captain\nAlpha,Sam,Pat,Jo')[0]?.members,['Sam','Pat','Jo']);
  assert.throws(() => parseTeamImport('date,amount,balance\n2026,1,2'), /hackathon/);
});
