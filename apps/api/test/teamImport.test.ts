import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTeamImport } from '../src/services/teamImport.service.js';
import { encryptPin, decryptPin } from '../src/services/teamCredentials.service.js';
import { parseRoster } from '../../web/src/lib/roster.js';

process.env.TEAM_CREDENTIALS_KEY = 'test-only-credential-key-32-characters';
const csv = '\uFEFFname,tableNumber,leaderEmail,githubUrl,liveUrl,leaderName,members,projectTitle,extra\r\n"Team, One",1,LEAD@example.com,,,"A ""Leader""","A, B",Demo,ignored\r\n\r\n';

test('frontend preview and backend CSV/JSON agree on BOM, CRLF, quotes, blanks and metadata', () => {
  const preview = parseRoster(csv);
  assert.deepEqual(parseTeamImport(csv), preview);
  assert.deepEqual(parseTeamImport({ csv }), preview);
  assert.deepEqual(parseTeamImport({ teams: preview }), preview);
  assert.equal(preview[0]?.leaderName, 'A "Leader"');
  assert.equal(preview[0]?.liveUrl, '');
  assert.equal(preview[0]?.leaderEmail, 'lead@example.com');
});

test('both parsers accept required columns alone and quoted multiline cells', () => {
  for (const input of ['name,tableNumber,leaderEmail\nTeam,2,a@example.com\n', 'name,tableNumber,leaderEmail\n"Team\r\nTwo",2,a@example.com\n']) {
    assert.deepEqual(parseTeamImport(input), parseRoster(input));
  }
});

test('both parsers reject malformed rows, duplicate tables/headers, missing headers and invalid URLs', () => {
  for (const input of [
    'name,tableNumber,leaderEmail\nTeam,0,a@example.com',
    'name,tableNumber,leaderEmail\nTeam,1,bad',
    'name,tableNumber,leaderEmail\nTeam,1,a@example.com\nOther,1,b@example.com',
    'name,tableNumber,leaderEmail\nTeam,1',
    'name,name,tableNumber,leaderEmail\nA,B,1,a@example.com',
    'name,tableNumber\nA,1',
    'name,tableNumber,leaderEmail,liveUrl\nA,1,a@example.com,javascript:alert(1)',
    'name,tableNumber,leaderEmail\n"unclosed,1,a@example.com',
  ]) {
    assert.throws(() => parseRoster(input));
    assert.throws(() => parseTeamImport(input));
  }
  assert.throws(() => parseTeamImport('name,tableNumber,leaderEmail\nTeam,0,a@example.com'), /Row 2.*tableNumber/);
});

test('both parsers enforce 500 rows without truncating larger imports', () => {
  const input = (count: number) => 'name,tableNumber,leaderEmail\n' + Array.from({ length: count }, (_, i) => `Team ${i},${i + 1},a@example.com`).join('\n');
  assert.equal(parseRoster(input(500)).length, 500);
  assert.equal(parseTeamImport(input(500)).length, 500);
  assert.throws(() => parseRoster(input(501)));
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
