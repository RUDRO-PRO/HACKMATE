const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const next = require('next');
const { chromium } = require('playwright');
const { unzipSync } = require('fflate');

// Run against the production build with Playwright available on the module path.
test('the published team score portal exports one named certificate per member', async (t) => {
  const app = next({ dir: path.resolve(__dirname, '..'), dev: false });
  await app.prepare();
  const server = createServer(app.getRequestHandler());
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await app.close(); });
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
  const section = page.locator('section').filter({ has: page.getByText('Official Event Certificates') });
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
  const [archive] = await Promise.all([page.waitForEvent('download'), section.getByText('Download All (ZIP)').click()]);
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
  assert.equal(await section.getByText('Download All (ZIP)').count(), 0);
});
