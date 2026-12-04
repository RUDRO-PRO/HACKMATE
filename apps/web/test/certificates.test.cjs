const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const next = require('next');
const { chromium } = require('playwright');
const { unzipSync } = require('fflate');

// Build apps/api and apps/web before running this production-browser suite.
let origin;
let web;
let server;
before(async () => {
  web = next({ dir: path.resolve(__dirname, '..'), dev: false });
  await web.prepare();
  server = createServer(web.getRequestHandler());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise(resolve => server.close(resolve));
  await web.close();
});

test('the published team score portal exports one named certificate per member', async (t) => {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const team = { id: 'team-1', teamCode: 'T1', name: 'Builders', members: [' Sam ', 'Jo', 'sam'], leaderName: 'Pat' };
  const field = { enabled: true, xPercent: 50, yPercent: 50, fontSize: 12, align: 'center', color: '#111111', fontWeight: 'normal' };
  const template = { width: 100, height: 80, fields: [
    { ...field, key: 'participantName' }, { ...field, key: 'teamName', enabled: false },
    { ...field, key: 'projectTitle' }, { ...field, key: 'track' },
  ] };
  const report = {
    locked: false, teamId: team.id, team: { ...team, projectTitle: '   ' }, certificateTemplate: template,
    totalScore: 0, rawAvgScore: 0, normalizedScore: 0, rank: 1, totalTeams: 1, percentile: 100,
    evaluationCount: 0, categoryScores: {}, winnerGap: {}, githubAudit: null,
    aiFeedback: { workedWell: [], marksCut: [], nextSteps: [], winningGapSummary: '' },
  };
  let payload = { locked: true, message: 'Results are locked.' };
  await page.route('**/api/team/scorecard', route => route.fulfill({ json: { success: true, data: payload } }));
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  await page.route('**/api/team/certificate-template/image', route =>
    route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') }));
  await page.addInitScript(({ team, api }) => {
    localStorage.setItem('hackmate.team:' + api, JSON.stringify({ token: 'test', team }));
    window.certificateText = [];
    const draw = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      window.certificateText.push(text);
      return draw.call(this, text, ...args);
    };
  }, { team, api: (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/$/, '') });
  await page.goto(`http://127.0.0.1:${server.address().port}/team/score`, { waitUntil: 'domcontentloaded' });
  await page.getByText('Results are locked.').waitFor();
  assert.equal(await page.getByText('Download PNG').count(), 0);
  payload = report;
  await page.getByRole('button', { name: 'Refresh results' }).click();
  const section = page.locator('section').filter({ has: page.getByText('Your Team Certificates') });
  await section.waitFor();
  const recipients = ['Sam', 'Jo', 'Pat'];
  for (const format of ['PNG', 'PDF']) {
    const buttons = section.getByRole('button', { name: 'Download ' + format, exact: true });
    assert.equal(await buttons.count(), recipients.length);
    for (const [index, name] of recipients.entries()) {
      await section.getByText(name, { exact: true }).waitFor();
      const [download] = await Promise.all([page.waitForEvent('download'), buttons.nth(index).click()]);
      assert.equal(download.suggestedFilename(), `${name}-certificate.${format.toLowerCase()}`);
      assert.deepEqual(await page.evaluate(() => window.certificateText.splice(0)), [name]);
    }
  }
  const [archive] = await Promise.all([page.waitForEvent('download'), section.getByText('Download All Team Certificates (ZIP)').click()]);
  const files = unzipSync(await readFile(await archive.path()));
  assert.deepEqual(Object.keys(files), recipients.map((name, i) => `${i+1}-${name}-certificate.pdf`));
  for (const file of Object.values(files)) assert.equal(Buffer.from(file.subarray(0, 4)).toString(), '%PDF');
  assert.deepEqual(await page.evaluate(() => window.certificateText.splice(0)), recipients);
  template.fields[0].enabled = false;
  await Promise.all([page.waitForEvent('download'), section.getByText('Download PNG').first().click()]);
  assert.deepEqual(await page.evaluate(() => window.certificateText.splice(0)), []);
  report.team.members = [];
  report.team.leaderName = '';
  await page.reload({ waitUntil: 'domcontentloaded' });
  await section.waitFor();
  assert.equal(await section.getByText('Download PNG').count(), 1);
  assert.equal(await section.getByText('Download All Team Certificates (ZIP)').count(), 0);
});
test('sample CSV to published team PDFs through Setup, Studio, and the team portal', async (t) => {
  const apiRequire = require('node:module').createRequire(require.resolve('../../api/package.json'));
  const { MongoMemoryReplSet } = apiRequire('mongodb-memory-server');
  const mongoose = apiRequire('mongoose');
  Object.assign(process.env, {
    JWT_SECRET: 'certificate-workflow-test-only-jwt-secret',
    TEAM_CREDENTIALS_KEY: 'certificate-workflow-test-only-team-secret',
    SMTP_HOST: '', GEMINI_API_KEY: '', GROQ_API_KEY: '',
  });
  const mongo = await MongoMemoryReplSet.create({ binary: { version: '7.0.14' }, replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  const { app: api } = await import('../../api/dist/apps/api/src/index.js');
  const { signToken } = await import('../../api/dist/apps/api/src/middleware/auth.js');
  const apiServer = api.listen(0, '127.0.0.1');
  await new Promise(resolve => apiServer.once('listening', resolve));
  t.after(async () => {
    await new Promise(resolve => apiServer.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  });
  const base = `http://127.0.0.1:${apiServer.address().port}`;
  const organizer = { id: new mongoose.Types.ObjectId().toString(), name: 'Organizer', email: 'test@example.org' };
  const token = signToken({ role: 'organizer', sub: organizer.id });
  async function request(url, method = 'GET', body) {
    const response = await fetch(base + url, {
      method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.ok(response.ok, JSON.stringify(result));
    return result.data;
  }
  const event = await request('/api/organizer/hackathons', 'POST', {
    name: 'Roster test', date: '2026-12-01', rubric: [{ id: 'demo', label: 'Demo', maxScore: 100 }],
  });
  const eventPath = '/api/organizer/hackathons/' + event.id;
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const apiKey = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/$/, '');
  await page.addInitScript(({ apiKey, organizer, token }) => {
    localStorage.setItem('hackmate.organizer:' + apiKey, JSON.stringify({ organizer, token }));
    window.stamps = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (name, x, y, ...args) {
      const metrics = this.measureText(name);
      window.stamps.push({ name, fits: x - metrics.actualBoundingBoxLeft >= -1 && x + metrics.actualBoundingBoxRight <= this.canvas.width + 1 });
      return original.call(this, name, x, y, ...args);
    };
  }, { apiKey, organizer, token });
  // Forward the production bundle's configured API origin to this test's isolated API.
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: base + url.pathname + url.search }) });
  });
  await page.goto(origin + '/organizer/setup', { waitUntil: 'domcontentloaded' });
  await page.getByText('Download Sample CSV').waitFor({ timeout: 10000 }).catch(async error => {
    throw new Error(await page.locator('body').innerText(), { cause: error });
  });
  const [sample] = await Promise.all([page.waitForEvent('download'), page.getByText('Download Sample CSV').click()]);
  const rosterFile = { name: 'sample.csv', mimeType: 'text/csv', buffer: await readFile(await sample.path()) };
  await page.getByLabel('Upload CSV roster').setInputFiles(rosterFile);
  await page.getByRole('button', { name: 'Import 2 Teams', exact: true }).click();
  await page.getByText('Saved Team Roster (2)').waitFor();
  let teams = await request(eventPath + '/teams');
  assert.deepEqual(teams.map(team => team.members), [
    ['Aarav Sharma', 'Priya Nair', 'Rohan Verma', 'Ananya Roy'], ['Meera Shah', 'Kabir Sen', 'Dev Patel'],
  ]);
  const row = page.getByRole('row').filter({ hasText: 'Beacon' });
  await row.getByText('Edit members').click();
  const longName = 'Lakshmi Narayanan Subramanian';
  await row.getByLabel('Names, one per line').fill('Meera Shah\nKabir Sen\n' + longName + '\n MEERA SHAH ');
  await row.getByText('Save members').click();
  await row.getByText('3 members · Meera Shah, Kabir Sen, ' + longName).waitFor();
  teams = await request(eventPath + '/teams');
  assert.deepEqual(teams[1].members, ['Meera Shah', 'Kabir Sen', longName]);

  await page.goto(origin + '/organizer/certificates', { waitUntil: 'domcontentloaded' });
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  const uploaded = page.waitForResponse(response => response.url().endsWith('/certificate-template') && response.request().method() === 'POST');
  await page.locator('input[type=file]').setInputFiles({ name: 'template.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const metadata = (await (await uploaded).json()).data;
  assert.deepEqual(metadata.fields.filter(f => f.enabled).map(f => f.key), ['participantName']);
  await page.getByText(/2 teams · 7 member certificates/).waitFor();
  await page.getByLabel('Real Team from Roster').selectOption(teams[1].id);
  await page.getByLabel('Team Member').selectOption(longName);
  await page.getByRole('button', { name: longName, exact: true }).waitFor();
  assert.equal(await page.getByLabel('Team Name', { exact: true }).isVisible(), false);
  await page.getByText('Save Certificate Layout').click();
  await page.getByText('Certificate layout saved.').waitFor();
  await request(eventPath + '/go-live', 'PATCH', {});
  await request(eventPath + '/publish-results', 'PATCH', {});
  for (const team of teams) {
    const login = await request('/api/auth/team/login', 'POST', { teamCode: team.teamCode, pin: team.pin });
    await page.evaluate(({ apiKey, login }) => localStorage.setItem('hackmate.team:' + apiKey, JSON.stringify(login)), { apiKey, login });
    await page.goto(origin + '/team/score', { waitUntil: 'domcontentloaded' });
    const section = page.locator('section').filter({ has: page.getByText('Your Team Certificates') });
    await section.waitFor();
    assert.equal(await section.getByText('Download PDF', { exact: true }).count(), team.members.length);
    for (const name of team.members) await section.getByText(name, { exact: true }).waitFor();
    const [zip] = await Promise.all([page.waitForEvent('download'), section.getByText('Download All Team Certificates (ZIP)').click()]);
    const files = unzipSync(await readFile(await zip.path()));
    assert.deepEqual(Object.keys(files), team.members.map((name, i) => `${i + 1}-${name.replaceAll(' ', '-')}-certificate.pdf`));
    for (const pdf of Object.values(files)) assert.equal(Buffer.from(pdf.subarray(0, 4)).toString(), '%PDF');
    assert.deepEqual(await page.evaluate(() => window.stamps), team.members.map(name => ({ name, fits: true })));
  }
});
