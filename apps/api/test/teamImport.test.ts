import assert from 'node:assert/strict';
import { test } from 'node:test';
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
  assert.equal(preview[0]?.liveUrl, '');
  assert.equal(preview[0]?.leaderEmail, 'lead@example.com');
});

test('CSV imports accept required columns alone and quoted multiline cells', () => {
  for (const input of ['name,tableNumber,leaderEmail\nTeam,2,a@example.com\n', 'name,tableNumber,leaderEmail\n"Team\r\nTwo",2,a@example.com\n']) {
    assert.equal(parseTeamImport(input)[0]?.tableNumber, '2');
  }
});

test('imports reject malformed rows, duplicate tables/headers, missing headers and invalid URLs', () => {
  for (const input of [
    'name,tableNumber,leaderEmail\nTeam,,a@example.com',
    'name,tableNumber,leaderEmail\nTeam,1,bad',
    'name,tableNumber,leaderEmail\nTeam,1,a@example.com\nOther,1,b@example.com',
    'name,tableNumber,leaderEmail\nTeam,1',
    'name,name,tableNumber,leaderEmail\nA,B,1,a@example.com',
    'name,tableNumber\nA,1',
    'name,tableNumber,leaderEmail,liveUrl\nA,1,a@example.com,javascript:alert(1)',
    'name,tableNumber,leaderEmail\n"unclosed,1,a@example.com',
  ]) {
    assert.throws(() => parseTeamImport(input));
  }
  assert.throws(() => parseTeamImport('name,tableNumber,leaderEmail\nTeam,,a@example.com'), /Row 2.*tableNumber/);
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
  assert.throws(() => parseTeamImport({ rows: [{ team: 'A', name: 'B', room: 'Lab', email: 'a@example.com' }] }), /ambiguous/);
  assert.throws(() => parseTeamImport({ rows: [{ name: 'A', room: 'x'.repeat(61), email: 'a@example.com' }] }));
});
