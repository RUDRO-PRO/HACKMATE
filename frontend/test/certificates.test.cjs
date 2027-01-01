const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const next = require('next');
const { chromium } = require('playwright');
const { unzipSync } = require('fflate');

// Build backend and frontend before running this production-browser suite.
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
  const recipients = ['Sam', 'Jo', 'Pat'];
  await page.route('**/api/team/certificates', route => route.fulfill({json:{success:true,data:{
    teamId:team.id, teamName:team.name, config:template, released:true,
    members: (report.team.members.length ? recipients : []).map((name,i)=>({name,certificateId:String(i),values:{}})),
  }}}));
  const inter = await readFile(require('node:module').createRequire(require.resolve('../../backend/package.json'))
    .resolve('@fontsource/inter/files/inter-latin-400-normal.woff2'));
  await page.route('**/api/team/certificates/typeface/**',route=>route.fulfill({contentType:'font/woff2',body:inter}));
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
  const section = page.getByRole('region',{name:'Team Certificates'});
  await section.getByText('Download PNG').first().waitFor();
  for (const format of ['PNG', 'PDF']) {
    const buttons = section.getByRole('button', { name: 'Download '+format, exact: true });
    assert.equal(await buttons.count(), recipients.length);
    for (const [index, name] of recipients.entries()) {
      await section.getByText(name, { exact: true }).waitFor();
      const [download] = await Promise.all([page.waitForEvent('download'), buttons.nth(index).click()]);
      assert.equal(download.suggestedFilename(), `HackMate_Builders_${name}.${format.toLowerCase()}`);
      assert.deepEqual(await page.evaluate(() => window.certificateText.splice(0)), [name]);
    }
  }
  const [archive] = await Promise.all([page.waitForEvent('download'), section.getByText('Download all PDFs (ZIP)').click()]);
  const files = unzipSync(await readFile(await archive.path()));
  assert.deepEqual(Object.keys(files), recipients.map((name, i) => `${i+1}-HackMate_Builders_${name}.pdf`));
  for (const file of Object.values(files)) assert.equal(Buffer.from(file.subarray(0, 4)).toString(), '%PDF');
  assert.deepEqual(await page.evaluate(() => window.certificateText.splice(0)), recipients);
  template.fields[0].enabled = false;
  await Promise.all([page.waitForEvent('download'), section.getByText('Download PNG').first().click()]);
  assert.deepEqual(await page.evaluate(() => window.certificateText.splice(0)), []);
  report.team.members = [];
  report.team.leaderName = '';
  await page.reload({ waitUntil: 'domcontentloaded' });
  await section.getByText(/No eligible names/).waitFor();
  assert.equal(await section.getByText('Download PNG').count(), 0);
  assert.equal(await section.getByText('Download all PDFs (ZIP)').count(), 0);
  await page.getByText(/Not evaluated · Unranked/).waitFor();
  assert.equal(await page.getByText('Winning Gap Analysis').count(),0);
  payload={...report,totalTeams:4,evaluationCount:1,totalScore:80,rawAvgScore:80,
    roundScores:[{roundNumber:1,weight:1,score:80},{roundNumber:2,weight:1,score:null}],
    categoryScores:{demo:80},winnerGap:{demo:{observations:3,label:'Demo',teamScore:80,maxScore:100,topThreeAverage:85,gap:5}},
    feedbackStatus:'generated',
    aiFeedback:{...report.aiFeedback,workedWell:['Clear live demonstration'],nextSteps:['Test on a phone'],
      sources:{workedWell:['Judge feedback'],marksCut:[],nextSteps:['Mentor guidance']}}};
  await page.reload();
  await page.getByText('Clear live demonstration').waitFor();
  await page.getByText('Judge feedback',{exact:true}).waitFor();
  await page.getByText('Mentor guidance',{exact:true}).waitFor();
  assert.equal(await page.getByText('Round scores',{exact:true}).count(),1);
  assert.equal(await page.getByText('Not evaluated',{exact:true}).count(),1);
  assert.equal(await page.getByText('Areas to improve').count(),0);
  await page.getByText('80% vs. 85%',{exact:true}).waitFor();
  payload.winnerGap.demo.observations = 2;
  payload.partialCoverage = true;
  await page.reload();
  await page.getByText(/Partial coverage/).waitFor();
  assert.equal(await page.getByText('Winning Gap Analysis').count(),0);
  assert.equal(await page.getByText('80% vs. 85%',{exact:true}).count(),0);
});
async function studioSession(t) {
  const apiRequire = require('node:module').createRequire(require.resolve('../../backend/package.json'));
  const { MongoMemoryReplSet } = apiRequire('mongodb-memory-server');
  const mongoose = apiRequire('mongoose');
  Object.assign(process.env, {
    JWT_SECRET: 'certificate-workflow-test-only-jwt-secret',
    TEAM_CREDENTIALS_KEY: 'certificate-workflow-test-only-team-secret',
    SMTP_HOST: '', GEMINI_API_KEY: '', GROQ_API_KEY: '',
  });
  const mongo = await MongoMemoryReplSet.create({ binary: { version: '7.0.14' }, replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  const { app: api } = await import('../../backend/dist/backend/src/index.js');
  const apiServer = api.listen(0, '127.0.0.1');
  await new Promise(resolve => apiServer.once('listening', resolve));
  let browser;
  t.after(async () => {
    await browser?.close();
    await new Promise(resolve => apiServer.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  });
  const base = `http://127.0.0.1:${apiServer.address().port}`;
  const registration = await fetch(base + '/api/auth/organizer/register', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({name:'Organizer', email:'test@example.org', password:crypto.randomUUID()}),
  });
  assert.equal(registration.status, 201);
  const {data:{organizer, token}} = await registration.json();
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
  const other = await request('/api/organizer/hackathons', 'POST', {
    name: 'Other event', date: '2026-12-03', rubric: [{ id: 'demo', label: 'Demo', maxScore: 100 }],
  });
  const eventPath = '/api/organizer/hackathons/' + event.id;
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  const page = await browser.newPage();
  const apiKey = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/$/, '');
  await page.addInitScript(({ apiKey, organizer, token, eventId }) => {
    localStorage.setItem('hackmate.organizer:' + apiKey, JSON.stringify({ organizer, token }));
    localStorage.setItem('hackmate.active:' + apiKey + ':' + organizer.id, eventId);
    window.stamps = [];
    const original = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (name, x, y, ...args) {
      const metrics = this.measureText(name);
      window.stamps.push({ name, fits: x - metrics.actualBoundingBoxLeft >= -1 && x + metrics.actualBoundingBoxRight <= this.canvas.width + 1 });
      return original.call(this, name, x, y, ...args);
    };
  }, { apiKey, organizer, token, eventId:event.id });
  // Forward the production bundle's configured API origin to this test's isolated API.
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: base + url.pathname + url.search }).catch(()=>{throw new Error('Local API request failed for '+url.pathname)}) });
  });
  return { page, browser, event, eventPath, other, apiKey, apiRequire, base, token, request };
}

async function assertTestDownloads(page,apiRequire) {
  const button = name => page.getByRole('button',{name,exact:true});
  const image=apiRequire('@napi-rs/canvas').createCanvas(800,553);
  const canvas = page.getByLabel('Certificate preview', {exact:true});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const expected = await canvas.evaluate(c=>c.toDataURL().split(',')[1]);
  for (const format of ['PNG','PDF']) {
    const [file] = await Promise.all([page.waitForEvent('download'),button('Download Test '+format).click()]);
    const bytes = await readFile(await file.path());
    if (format === 'PNG') assert.ok(bytes.equals(Buffer.from(expected,'base64')));
    else {
      const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
      const doc = await pdfjs.getDocument({data:Uint8Array.from(bytes)}).promise;
      try {
        const sheet = await doc.getPage(1);
        assert.ok(Math.abs(sheet.view[2]-192)<0.01);
        const ops = await sheet.getOperatorList();
        const [key] = ops.argsArray[ops.fnArray.indexOf(pdfjs.OPS.paintImageXObject)];
        const raster = await new Promise(resolve=>sheet.objs.get(key,resolve));
        assert.deepEqual([raster.width,raster.height],[800,553]);
        const ctx = image.getContext('2d');
        ctx.drawImage(await apiRequire('@napi-rs/canvas').loadImage(Buffer.from(expected,'base64')),0,0);
        const original = ctx.getImageData(0,0,800,553).data.filter((_,i)=>i%4!==3);
        assert.ok(Buffer.from(raster.data).equals(Buffer.from(original)), 'The PDF contains the live RGB pixels');
      } finally { await doc.destroy(); }
    }
  }
}

test('signature cleanup, placement, export, save, replace and removal', async t=>{
  const {page,apiRequire,request,eventPath} = await studioSession(t);
  page.setDefaultTimeout(12000);
  const {createCanvas,loadImage}=apiRequire('@napi-rs/canvas');
  const canvas=createCanvas(800,553);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#FBF5E6';
  ctx.fillRect(0,0,800,553);
  await request(eventPath+'/certificate-template','POST',{imageBase64:canvas.toBuffer('image/png').toString('base64')});
  await page.goto(origin+'/organizer/certificates');
  const button = name => page.getByRole('button',{name,exact:true});
  const first=page.getByRole('group',{name:'Signature 1',exact:true});
  const second=page.getByRole('group',{name:'Signature 2',exact:true});
  const input=first.locator('input[type=file]');
  await input.setInputFiles({name:'broken.png',mimeType:'image/png',buffer:Buffer.from('no pixels')});
  await first.getByRole('alert').waitFor();
  await input.setInputFiles({name:'large.jpg',mimeType:'image/jpeg',buffer:Buffer.alloc(2097153)});
  await first.getByText(/up to 2 MB/).waitFor();
  const paper=createCanvas(1800,900);
  const pen=paper.getContext('2d');
  const shade=pen.createLinearGradient(0,0,1800,0);
  shade.addColorStop(0,'#bcbcbc');
  shade.addColorStop(1,'#ffffff');
  pen.fillStyle=shade;
  pen.fillRect(0,0,1800,900);
  pen.strokeStyle='#253343';
  pen.lineWidth=22;
  pen.beginPath();pen.moveTo(500,450);pen.bezierCurveTo(850,50,800,750,1300,450);pen.stroke();
  const photo={name:'ink.jpg',mimeType:'image/jpeg',buffer:paper.toBuffer('image/jpeg')};
  await input.setInputFiles(photo);
  const preview=first.getByRole('img');
  await preview.waitFor();
  const before=await preview.getAttribute('src');
  const png=await loadImage(Buffer.from(before.split(',')[1],'base64'));
  assert.ok(png.width<600 && png.height<320 && png.width>500);
  const check=createCanvas(png.width,png.height).getContext('2d');
  check.drawImage(png,0,0);
  assert.equal(check.getImageData(2,2,1,1).data[3],0);
  await first.getByRole('slider',{name:'Paper removal sensitivity'}).fill('230');
  assert.notEqual(await preview.getAttribute('src'),before);
  await first.getByRole('button',{name:'Blue'}).click();
  const ink=await loadImage(Buffer.from((await preview.getAttribute('src')).split(',')[1],'base64'));
  check.clearRect(0,0,png.width,png.height);
  check.drawImage(ink,0,0);
  const pixels=check.getImageData(0,0,png.width,png.height).data;
  const point=pixels.findIndex((v,i)=>i%4===3 && v===255);
  assert.ok(point>0);
  assert.deepEqual([...pixels.slice(point-3,point)],[29,78,216]);
  const layer=button('Signature 1');
  await layer.hover();
  const initial=await layer.boundingBox();
  await page.mouse.down();
  await page.mouse.move(initial.x+initial.width/2+22,initial.y+initial.height/2-30,{steps:4});
  await page.mouse.up();
  const moved=await layer.boundingBox();
  assert.ok(Math.abs(moved.x-initial.x-22)<1);
  await layer.press('Shift+ArrowRight');
  assert.ok((await layer.boundingBox()).x>moved.x);
  await layer.getByTitle('Resize box').hover();
  const grip=await layer.getByTitle('Resize box').boundingBox();
  await page.mouse.down();
  await page.mouse.move(grip.x+34,grip.y+15,{steps:3});
  await page.mouse.up();
  const resized=await layer.boundingBox();
  assert.ok(resized.width>moved.width);
  assert.ok(Math.abs(resized.width/resized.height-ink.width/ink.height)<.02);
  await second.locator('input[type=file]').setInputFiles({name:'second.webp',mimeType:'image/webp',buffer:paper.toBuffer('image/webp')});
  await second.getByRole('button',{name:'Black'}).click();
  await button('Signature 2').waitFor();
  await second.getByRole('button',{name:'Hide'}).click();
  assert.equal(await button('Signature 2').count(),0);
  await assertTestDownloads(page,apiRequire);
  const save=async()=>{
    const done=page.waitForResponse(r=>r.url().endsWith('/certificate-template/layout'));
    await button('Save Layout').click();
    assert.equal((await done).status(),200);
    await page.getByText('0 overflow warnings').waitFor();
  };
  await save();
  const config=(await request(eventPath+'/certificates')).config;
  assert.equal(config.signatures.length,2);
  assert.equal(config.signatures[1].enabled,false);
  assert.equal(config.signatures[0].imageData,await preview.getAttribute('src'));
  assert.ok(config.signatures[0].xPercent>28);
  await page.reload();
  await preview.waitFor();
  assert.equal(await preview.getAttribute('src'),config.signatures[0].imageData);
  await second.getByRole('button',{name:'Show'}).click();
  await button('Signature 2').waitFor();
  await input.setInputFiles({name:'new.png',mimeType:'image/png',buffer:paper.toBuffer('image/png')});
  await page.waitForFunction(old=>document.querySelector('img[alt="Signature 1 cleaned preview"]')?.src!==old,config.signatures[0].imageData);
  await first.getByRole('button',{name:'Remove'}).click();
  await save();
  assert.deepEqual((await request(eventPath+'/certificates')).config.signatures.map(s=>s.key),['signature2']);
});

test('studio recovers from missing routes, caches typefaces and exports the live artwork without a roster', async t => {
  const { page, eventPath, apiRequire } = await studioSession(t);
  page.setDefaultTimeout(12000);
  const missing = route => route.fulfill({status:404,json:{success:false,error:'Route not found'}});
  await page.route('**' + eventPath + '/certificates', missing, { times:1 });
  await page.goto(origin + '/organizer/certificates');
  const button = name => page.getByRole('button',{name,exact:true});
  await page.getByText(/Certificate API not found on the active server/).waitFor();
  assert.equal(await page.getByText(/Loading roster|Loading eligibility/).count(), 0);
  assert.ok(await button('Download Test PNG').isDisabled());
  await button('Retry').click();
  await page.getByText(/0 eligible participants/).waitFor();
  await page.route('**' + eventPath + '/certificates/preflight', missing, { times:1 });
  const image=apiRequire('@napi-rs/canvas').createCanvas(800,553);
  image.getContext('2d').fillStyle = '#ffffff';
  image.getContext('2d').fillRect(0,0,800,553);
  await page.getByLabel('Upload certificate template').setInputFiles({
    name:'test.png',mimeType:'image/png',buffer:image.toBuffer('image/png'),
  });
  await page.getByText('Preflight unavailable.').waitFor();
  await button('Retry').click();
  await page.getByText('0 overflow warnings').waitFor();
  assert.ok(await button('Finalize & Release Certificates').isDisabled());
  await page.route('**' + eventPath + '/certificates/batch', missing, { times:1 });
  await page.getByText('Batch downloads & reissue').click();
  await page.getByText(/Certificate API not found on the active server/).waitFor();
  await button('Retry').click();
  await page.getByText(/Certificate API not found on the active server/).waitFor({state:'hidden'});
  await page.getByRole('checkbox',{name:'Event Name'}).check();
  await page.route('**/typeface/Roboto?*', route=>route.abort(), {times:1});
  const requests=[];
  page.on('request', req => { if (req.url().includes('/typeface/')) requests.push(req.url()); });
  await button('Typeface · Inter').click();
  const samples=page.locator('[role=option] [data-font^=HackMate]');
  await page.getByText('Roboto · Preview unavailable').waitFor();
  await button('Retry fonts').click();
  await samples.nth(12).waitFor();
  assert.equal(new Set(await samples.evaluateAll(nodes => nodes.map(n => getComputedStyle(n).fontFamily))).size,13);
  await page.getByRole('option',{name:/Great Vibes/}).click();
  const trigger=button('Typeface · Great Vibes');
  await trigger.click();
  await samples.nth(12).waitFor();
  await button('Close').click();
  assert.equal(requests.filter(url=>url.includes('/Roboto?')).length,2);
  assert.equal(new Set(requests).size, requests.length-1);
  await button('Uppercase').click();
  await page.getByLabel('Hex value').fill('#C43500');
  const field = page.locator('button[aria-label="Event Name"]');
  await field.getByTitle('Resize box').hover();
  const start = await field.boundingBox();
  const grip = await field.getByTitle('Resize box').boundingBox();
  await page.mouse.move(grip.x+8,grip.y+8);
  await page.mouse.down();
  await page.mouse.move(grip.x+40,grip.y+12,{steps:3});
  await page.mouse.up();
  const resized = await field.boundingBox();
  assert.ok(resized.width>start.width);
  assert.ok(Math.abs(resized.width/resized.height-start.width/start.height)<0.02);
  await field.press('Shift+ArrowDown');
  await button('Center Y').click();
  await page.waitForFunction(() => window.stamps.at(-1)?.name === 'ROSTER TEST');
  await assertTestDownloads(page,apiRequire);
  await field.press('Delete');
  assert.ok(!await page.getByRole('checkbox',{name:'Event Name'}).isChecked());
  await button('Undo').click();
  await field.waitFor();
  const font = await readFile(apiRequire.resolve('@fontsource/lora/files/lora-latin-400-normal.woff2'));
  await page.getByLabel('Custom font').setInputFiles({name:'custom.woff2',mimeType:'font/woff2',buffer:font});
  await button('Typeface · Custom').locator('[data-font^=HackMate]').waitFor();
  assert.equal(requests.filter(url=>url.endsWith('/Custom')).length,1);
  await button('Title case').click();
  await button('Save Layout').click();
  await page.getByText('Certificate layout saved.',{exact:true}).first().waitFor();
  await page.reload();
  await page.locator('button[aria-pressed]').filter({hasText:'Event Name'}).click();
  await button('Typeface · Custom').locator('[data-font^=HackMate]').waitFor();
  assert.equal(await button('Title case').getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByLabel('Hex value').inputValue(),'#C43500');
});

test('sample CSV to published team PDFs through Setup, Studio, and the team portal', async (t) => {
  const { page, browser, event, eventPath, other, apiKey, apiRequire, base, token, request } = await studioSession(t);
  await page.goto(origin + '/organizer/setup', { waitUntil: 'domcontentloaded' });
  await page.getByText('Download Sample CSV').waitFor({ timeout: 10000 }).catch(async error => {
    throw new Error(await page.locator('body').innerText(), { cause: error });
  });
  page.setDefaultTimeout(12000);
  const choose = id => page.locator('#active-event').selectOption(id);
  await choose(event.id);
  await page.getByText('All changes saved').first().waitFor();
  const upload = page.getByLabel('Upload CSV roster');
  await upload.setInputFiles({ name: 'names.csv', mimeType: 'text/csv', buffer: Buffer.from('team_id,team_name,members\n42,Test,"rudro, riya, rittik"') });
  const preview = page.getByLabel('Participants for Test');
  await preview.waitFor();
  assert.equal(await preview.inputValue(), 'rudro\nriya\nrittik');
  await page.getByLabel('Member separators').selectOption('keep');
  await page.waitForFunction(() => document.querySelector('textarea[aria-label="Participants for Test"]')?.value === 'rudro, riya, rittik');
  await preview.fill('Doe, John\nriya');
  await page.getByText(/1 team · 2 participants/).waitFor();
  await page.getByText('All changes saved').first().waitFor();
  await choose(other.id);
  await page.getByText('All changes saved').first().waitFor();
  assert.equal(await preview.count(), 0);
  await choose(event.id);
  await preview.waitFor();
  assert.equal(await preview.inputValue(), 'Doe, John\nriya');
  await page.reload({ waitUntil: 'networkidle' });
  assert.equal(await preview.inputValue(), 'Doe, John\nriya');
  const [sample] = await Promise.all([page.waitForEvent('download'), page.getByText('Download Sample CSV').click()]);
  const rosterFile = { name: 'sample.csv', mimeType: 'text/csv', buffer: await readFile(await sample.path()) };
  await page.getByLabel('Upload CSV roster').setInputFiles(rosterFile);
  const splitReview = page.getByLabel(/I reviewed the comma-separated names/);
  await splitReview.waitFor();
  assert.ok(await page.getByRole('button', {name:'Import 2 Teams'}).isDisabled());
  await splitReview.check();
  await page.getByRole('button', { name: 'Import 2 Teams', exact: true }).click();
  await page.getByText('Saved Team Roster (2)').waitFor();
  let teams = await request(eventPath + '/teams');
  assert.deepEqual(teams.map(team => team.members), [
    ['Aarav Sharma', 'Priya Nair', 'Rohan Verma', 'Ananya Roy'], ['Meera Shah', 'Kabir Sen', 'Dev Patel'],
  ]);
  const row = page.getByRole('row').filter({ hasText: 'Beacon' });
  const firstTeam = page.getByRole('row').filter({hasText:teams[0].name});
  await firstTeam.getByTitle('Reveal PIN').click();
  await firstTeam.getByText(teams[0].pin,{exact:true}).waitFor();
  await row.getByTitle('Reveal PIN').click();
  assert.equal(await firstTeam.getByText(teams[0].pin,{exact:true}).count(),0);
  await row.getByTitle('Hide PIN').click();
  await page.addScriptTag({ path: require.resolve('jsqr') });
  await page.evaluate(() => {
    window.stamps = [];
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (src, ...args) {
      if (src.width === 480) {
        const { data } = src.getContext('2d').getImageData(0, 0, 480, 480);
        window.printedQR = window.jsQR(data, 480, 480)?.data;
      }
      return draw.call(this, src, ...args);
    };
  });
  const [qr] = await Promise.all([page.waitForEvent('download'), row.getByText('Reprint QR card').click()]);
  assert.equal((await readFile(await qr.path())).subarray(0, 4).toString(), '%PDF');
  const printed = () => page.evaluate(() => ({ qr: window.printedQR, text: window.stamps.map(s => s.name).join(' ') }));
  const card = await printed();
  assert.equal(card.qr, origin + '/judge?e=' + event.id + '&t=' + teams[1].teamCode);
  assert.ok(!card.text.includes(teams[1].pin));
  await page.evaluate(() => { window.stamps = []; window.printedQR = ''; });
  await Promise.all([page.waitForEvent('download'), row.getByTitle('Print private credential slip').click()]);
  const slip = await printed();
  assert.equal(slip.qr, origin + '/team/login?t='+teams[1].teamCode);
  assert.ok(slip.text.includes(teams[1].pin));
  await page.reload({ waitUntil: 'networkidle' });
  assert.deepEqual((await request(eventPath + '/teams')).map(t => t.pin), teams.map(t => t.pin));
  await row.getByText('More actions').click();
  await row.getByTitle('Delete team').click();
  const dialog = page.getByRole('dialog');
  const remove = dialog.getByRole('button', { name: 'Remove team' });
  await dialog.locator('input').fill('wrong');
  assert.ok(await remove.isDisabled());
  await dialog.locator('input').fill(teams[1].name);
  await remove.click();
  await page.getByText('Saved Team Roster (1)').waitFor();
  await page.getByText('Removed / Archived Teams').click();
  await dialog.getByRole('button', { name: 'Restore', exact: true }).click();
  await dialog.locator('input').fill(teams[1].name);
  await dialog.getByRole('button', { name: 'Restore team' }).click();
  await page.getByText('Saved Team Roster (2)').waitFor();
  assert.equal((await request(eventPath + '/teams'))[1].pin, teams[1].pin);
  await page.getByRole('button', { name: 'Clear Roster', exact: true }).click();
  const clear = dialog.getByRole('button', { name: 'Clear roster', exact: true });
  await dialog.locator('input').fill('wrong');
  assert.ok(await clear.isDisabled());
  await dialog.locator('input').fill(event.name);
  assert.ok(await clear.isEnabled());
  await dialog.getByText('Cancel').click();
  const [roster] = await Promise.all([page.waitForEvent('download'), page.getByText('Download roster CSV', { exact: true }).click()]);
  const rows = await readFile(await roster.path(), 'utf8');
  assert.ok(rows.includes('Priya Nair'));
  assert.ok(!rows.includes(teams[0].pin));
  await row.getByText('Edit members').click();
  await dialog.getByRole('button',{name:'Remove',exact:true}).last().click();
  let removalMessage = '';
  page.once('dialog', async message => { removalMessage = message.message(); await message.dismiss(); });
  await dialog.getByText('Save members',{exact:true}).click();
  assert.match(removalMessage,/Dev Patel.*Beacon/);
  page.once('dialog',message => message.accept());
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await row.getByText('Edit members').click();
  assert.equal(await page.getByLabel('Member 3',{exact:true}).inputValue(),'Dev Patel');
  const longName = 'Lakshmi Narayanan Subramanian';
  await page.getByLabel('Member 3', { exact: true }).fill(longName);
  await page.getByText('Save members').click();
  await row.getByText('3 members · Meera Shah, Kabir Sen, ' + longName).waitFor();
  teams = await request(eventPath + '/teams');
  assert.deepEqual(teams[1].members, ['Meera Shah', 'Kabir Sen', longName]);

  await page.goto(origin + '/organizer/certificates', { waitUntil: 'domcontentloaded' });
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width=800;canvas.height=553;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,800,553);
    return canvas.toDataURL().split(',')[1];
  });
  const invalid=page.waitForResponse(r=>r.url().endsWith('/certificate-template')&&r.request().method()==='POST');
  await page.getByLabel('Certificate artwork').setInputFiles({name:'invalid.png',mimeType:'image/png',buffer:Buffer.from('unreadable')});
  assert.equal((await invalid).status(),400);
  await page.getByRole('alert').filter({hasText:/valid PNG or JPEG/}).waitFor();
  const uploaded = page.waitForResponse(response => response.url().endsWith('/certificate-template') && response.request().method() === 'POST');
  await page.locator('input[type=file]').setInputFiles({ name: 'template.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  const metadata = (await (await uploaded).json()).data;
  assert.deepEqual(metadata.fields.filter(f => f.enabled).map(f => f.key), ['participantName']);
  await page.getByText(/2 teams · 7 member certificates/).waitFor();
  const tooSmall=metadata.fields.map(f=>f.enabled?{...f,widthPercent:2,minFontSize:30,maxFontSize:35}:f);
  await request(eventPath+'/certificate-template/layout','PATCH',{fields:tooSmall});
  assert.equal((await request(eventPath+'/certificates/preflight')).overflow.length,7);
  const stale = await fetch(base+eventPath+'/certificate-template/layout', {
    method:'PATCH', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({fields:metadata.fields,layoutVersion:metadata.layoutVersion}),
  });
  assert.equal(stale.status,409);
  await request(eventPath+'/certificate-template/layout','PATCH',{fields:metadata.fields});
  await page.reload({waitUntil:'networkidle'});
  await page.getByText(/Upscaling cannot restore/).waitFor();
  await page.getByRole('button',{name:'Longest Name'}).click();
  await page.getByLabel('Preview team').selectOption(teams[1].id);
  await page.getByLabel('Team Member').selectOption(longName);
  await page.getByRole('button', { name: longName, exact: true }).waitFor();
  assert.equal(await page.getByLabel('Team Name', { exact: true }).isVisible(), false);
  const box=page.getByRole('button',{name:longName,exact:true});
  await page.getByTitle('Zoom to 50%').click();
  const boxBefore=await box.boundingBox();
  assert.ok(Math.abs(boxBefore.width-296)<1);
  await page.mouse.move(boxBefore.x+30,boxBefore.y+10);
  await page.mouse.down();
  await page.mouse.move(boxBefore.x+50,boxBefore.y+10,{steps:4});
  await page.mouse.up();
  assert.ok(Math.abs((await box.boundingBox()).x-boxBefore.x-20)<1);
  await box.press('ArrowRight');
  const moved = (await box.boundingBox()).x;
  await page.getByRole('button',{name:'Center field'}).click();
  assert.ok(Math.abs((await box.boundingBox()).x - moved)>10);
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.ok(Math.abs((await box.boundingBox()).x - moved)<1);
  await page.getByRole('button',{name:'Redo',exact:true}).click();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  const [proof] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Preview PDF',exact:true}).click()]);
  const proofDoc = await apiRequire('pdf-lib').PDFDocument.load(await readFile(await proof.path()));
  assert.ok(Math.abs(proofDoc.getPage(0).getWidth() - 800*72/300)<0.01);
  await page.getByTitle('Fit artwork to workspace').click();
  await page.getByRole('button',{name:'Preview',exact:true}).click();
  assert.equal(await box.count(),0);
  await page.getByRole('button',{name:'Edit fields',exact:true}).click();
  const handle=box.getByTitle('Resize box');
  const bounds=await handle.boundingBox();
  await page.mouse.move(bounds.x+8,bounds.y+8);
  await page.mouse.down();
  await page.mouse.move(bounds.x+18,bounds.y+14,{steps:3});
  await page.mouse.up();
  await page.getByText('Suggested Text Style',{exact:true}).click();
  await page.getByText(/Formal · Lora/).click();
  await page.getByText('Apply style',{exact:true}).click();
  await page.getByText('Revert style').click();
  await page.getByRole('button',{name:'Typeface · Inter'}).waitFor();
  await page.getByText(/Formal · Lora/).click();
  await page.getByText('Apply style',{exact:true}).click();
  await page.getByRole('button',{name:'Typeface · Lora'}).click();
  const fontSearch=page.getByLabel('Search typefaces');
  const trigger=page.getByRole('button',{name:/^Typeface ·/});
  const closedPicker=async()=>{
    await page.locator('dialog[open]').waitFor({state:'detached'});
    assert.ok(await trigger.evaluate(el=>el===document.activeElement));
  };
  await fontSearch.press('Shift+Tab');
  assert.ok(await page.getByRole('button',{name:'Close',exact:true}).evaluate(el=>el===document.activeElement));
  await page.keyboard.press('Tab');
  assert.ok(await fontSearch.evaluate(el=>el===document.activeElement));
  await fontSearch.press('Escape');
  await closedPicker();
  await trigger.click();
  await fontSearch.waitFor();
  await page.mouse.click(5,5);
  await closedPicker();
  await trigger.click();
  await page.getByRole('option',{name:/Roboto/}).click();
  await closedPicker();
  await page.getByRole('button',{name:'Typeface · Roboto'}).click();
  await fontSearch.fill('modern');
  await fontSearch.press('ArrowDown');
  await fontSearch.press('ArrowUp');
  await fontSearch.press('ArrowDown');
  await fontSearch.press('Enter');
  await closedPicker();
  await page.getByRole('button',{name:'Typeface · Montserrat'}).waitFor();
  await page.getByRole('button',{name:/^bottom$/i}).click();
  await page.getByRole('button',{name:/^left$/i}).click();
  await page.getByRole('combobox',{name:/Weight/i}).selectOption('600');
  await page.getByLabel('Spacing (px)').fill('1.2');
  await page.getByLabel('Auto-fit max (px)').fill('43');
  await page.getByLabel('Hex value').fill('#333333');
  await page.getByLabel('Hex value').press('Tab');
  const saving=page.waitForResponse(r=>r.url().endsWith('/certificate-template/layout'));
  await page.getByText('Save Certificate Layout').click();
  const original=metadata.fields.find(f=>f.enabled);
  metadata.fields=(await (await saving).json()).data.fields;
  const changed=metadata.fields.find(f=>f.enabled);
  assert.ok(changed.widthPercent>original.widthPercent && changed.xPercent>original.xPercent);
  assert.equal(changed.verticalAlign,'bottom');
  assert.deepEqual([changed.align,changed.color,changed.fontWeight,changed.letterSpacing,changed.maxFontSize],['left','#333333','600',1.2,43]);
  await page.getByText('Certificate layout saved.').waitFor();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.getByRole('button',{name:'Typeface · Montserrat'}).waitFor();
  assert.equal(await page.getByRole('button',{name:/^bottom$/i}).getAttribute('aria-pressed'),'true');
  await request(eventPath + '/go-live', 'PATCH', {});
  await page.goto(origin + '/organizer/leaderboard', { waitUntil:'networkidle' });
  await page.getByLabel(/I reviewed the missing evaluations/).check();
  await page.getByRole('button', { name: 'Finalize results', exact: true }).click();
  await dialog.locator('input').fill(event.name);
  await dialog.getByRole('button', { name: 'Finalize results' }).click();
  await page.getByLabel(/Publish results & release certificates together/).check();
  await page.getByRole('button', { name: 'Publish Results', exact: true }).click();
  await dialog.locator('input').fill(event.name);
  await dialog.getByRole('button', { name: 'Publish results', exact: true }).click();
  await page.getByText('Results Published', { exact: true }).waitFor();
  for (const format of ['CSV','PDF']) {
    const [file] = await Promise.all([page.waitForEvent('download'),page.getByText('Final leaderboard ' + format).click()]);
    const content = await readFile(await file.path());
    if (format === 'CSV') {
      assert.match(content.toString(), /TieBreakers/);
      assert.ok(content.toString().includes(teams[0].name));
    } else assert.equal(content.subarray(0,4).toString(),'%PDF');
  }
  let otherId;
  for (const team of teams) {
    const login = await request('/api/auth/team/login', 'POST', { teamCode: team.teamCode, pin: team.pin });
    await page.evaluate(({ apiKey, login }) => localStorage.setItem('hackmate.team:' + apiKey, JSON.stringify(login)), { apiKey, login });
    await page.goto(origin + '/team/score', { waitUntil: 'domcontentloaded' });
    const section = page.locator('section').filter({ has: page.getByText('Your Team Certificates') });
    await section.waitFor();
    assert.ok(await page.getByText('Round scores',{exact:true}).count()<=1);
    if(await page.getByText(/Not evaluated · Unranked/).count()){
      assert.equal(await page.getByText('Your team vs. the top three').count(),0);
      assert.equal(await page.getByText('Winning Gap Analysis').count(),0);
    }
    assert.equal(await section.getByText('Download official certificate (PDF)', { exact: true }).count(), team.members.length);
    for (const name of team.members) await section.getByText(name, { exact: true }).waitFor();
    const verification = await section.getByText(/Verify certificate/).first().getAttribute('href');
    if (otherId) {
      for(const format of ['png','pdf']) {
        const denied=await fetch(base+'/api/team/certificates/'+otherId+'/'+format,{headers:{Authorization:'Bearer '+login.token}});
        assert.equal(denied.status,404);
      }
    }
    if (!otherId) {
      await page.route('**/api/team/certificates/*/pdf', route => route.fulfill({
        status:503,json:{success:false,error:{message:'PDF temporarily unavailable'}}
      }), {times:1});
      await section.getByText('Download All Team Certificates (ZIP)').click();
      await section.getByRole('alert').filter({hasText:'temporarily unavailable'}).waitFor();
      assert.ok(await section.getByText('Download All Team Certificates (ZIP)').isEnabled());
    }
    otherId = verification.split('/').pop();
    for (const member of team.members.slice(1)) {
      const group = section.getByRole('group',{name:member,exact:true});
      const [file] = await Promise.all([page.waitForEvent('download'),group.getByText('Download official certificate (PDF)',{exact:true}).click()]);
      const doc = await apiRequire('pdf-lib').PDFDocument.load(await readFile(await file.path()));
      assert.ok(doc.getSubject().endsWith(await group.getByText(/Verify certificate/).getAttribute('href')));
    }
    const [single] = await Promise.all([page.waitForEvent('download'),section.getByText('Download official certificate (PDF)',{exact:true}).first().click()]);
    const personalDoc=await apiRequire('pdf-lib').PDFDocument.load(await readFile(await single.path()));
    assert.ok(personalDoc.getSubject().endsWith(verification));
    assert.match(verification, /^\/verify\/[a-f0-9]{24}-[a-f0-9]{32}$/);
    const [zip] = await Promise.all([page.waitForEvent('download'), section.getByText('Download All Team Certificates (ZIP)').click()]);
    const files = unzipSync(await readFile(await zip.path()));
    assert.deepEqual(Object.keys(files), team.members.map((name, i) => `${i + 1}-${name.replaceAll(' ', '-')}-certificate.pdf`));
    for (const pdf of Object.values(files)) assert.equal(Buffer.from(pdf.subarray(0, 4)).toString(), '%PDF');
    const [pngFile]=await Promise.all([page.waitForEvent('download'),section.getByText('Download PNG',{exact:true}).first().click()]);
    const bytes=await readFile(await pngFile.path());
    assert.equal(bytes.readUInt32BE(16),800);
    assert.equal(bytes.readUInt32BE(20),553);
    const preview=await fetch(base+eventPath+'/certificates/preview',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({fields:metadata.fields,id:verification.split('/').pop()})});
    assert.deepEqual(Buffer.from(await preview.arrayBuffer()),bytes);
    const {PDFDocument:Doc,PDFName}=apiRequire('pdf-lib');
    const rasterImages=new Set();
    for(const [i,entry] of Object.values(files).entries()){
      const personal=await Doc.load(entry);
      const id=personal.getSubject().split('/verify/').pop();
      assert.equal((await request('/api/team/verify/'+id)).participant,team.members[i]);
      const objects=personal.getPage(0).node.Resources().lookup(PDFName.of('XObject'));
      rasterImages.add(require('node:crypto').createHash('sha256').update(objects.lookup(objects.keys()[0]).getContents()).digest('hex'));
    }
    assert.equal(rasterImages.size,team.members.length);
    const [individual]=await Promise.all([page.waitForEvent('download'),section.getByText('Download official certificate (PDF)',{exact:true}).first().click()]);
    assert.match(individual.suggestedFilename(),/-certificate\.pdf$/);
    const pdf=await Doc.load(await readFile(await individual.path()));
    assert.ok(pdf.getSubject().endsWith(verification));
    const resources=pdf.getPage(0).node.Resources().lookup(PDFName.of('XObject'));
    const embedded=resources.lookup(resources.keys()[0]);
    const rgb=require('node:zlib').inflateSync(embedded.getContents());
    const raster=apiRequire('@napi-rs/canvas');
    const ctx=raster.createCanvas(800,553).getContext('2d');
    ctx.drawImage(await raster.loadImage(bytes),0,0);
    const expected=Buffer.from(ctx.getImageData(0,0,800,553).data.filter((_,i)=>i%4!==3));
    assert.ok(expected.equals(rgb),'The PDF embeds the same RGB pixels as the server preview');
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    for (const [width, height] of require('./viewports.cjs')){
      await page.setViewportSize({width, height});
      if(process.env.HM_REVIEW && [390,1280,1366,1920].includes(width))
        await page.screenshot({path:process.env.HM_REVIEW+'/'+width+(team.members.length===4?'-four-members':'-results')+'.png',fullPage:true});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'published team scorecard overflow at '+width);
    }
    await page.setViewportSize({width:1440,height:900});
    await page.goto(origin + verification, { waitUntil: 'domcontentloaded' });
    await page.getByText('Verified',{exact:true}).waitFor();
    await page.getByText(team.members[0], { exact: true }).waitFor();
  }
  const manifest=await request(eventPath+'/certificates');
  assert.equal(new Set(manifest.rows.map(r=>r.id)).size,7);
  await page.goto(origin+'/organizer/certificates',{waitUntil:'domcontentloaded'});
  await page.getByText('Generation & release',{exact:true}).click();
  await page.getByText('Generate PDF ZIP').click();
  const [archive]=await Promise.all([page.waitForEvent('download'),page.getByText('Download ZIP',{exact:true}).click()]);
  const batch=unzipSync(await readFile(await archive.path()));
  assert.equal(Object.keys(batch).length,7);
  for(const file of Object.values(batch))assert.equal(Buffer.from(file.subarray(0,4)).toString(),'%PDF');
  const old=manifest.rows[0];
  const updated=await request(eventPath+'/certificates/reissue','POST',{id:old.id,name:'Corrected Name'});
  assert.notEqual(updated.id,old.id);
  assert.equal((await fetch(base+'/api/team/verify/'+old.id)).status,404);
  const invalidPage=await browser.newPage();
  await invalidPage.route('**/api/**',async route=>route.fulfill({response:await route.fetch({url:base+new URL(route.request().url()).pathname})}));
  await invalidPage.goto(origin+'/verify/'+old.id);
  await invalidPage.getByText('Revoked / Invalid').waitFor({timeout:8000});
  await invalidPage.goto(origin+'/verify/'+updated.id);
  await invalidPage.getByText('Reissued — Latest Version').waitFor({timeout:8000});
  await invalidPage.close();
  const verified=await request('/api/team/verify/'+updated.id);
  assert.equal(verified.status,'Reissued — Latest Version');
  assert.equal(verified.participant,'Corrected Name');

  // Import a portrait PDF, confirm replacement, and exercise custom WOFF2 and a scannable code.
  const { PDFDocument } = apiRequire('pdf-lib');
  await page.getByText('Editor',{exact:true}).click();
  const portrait=await PDFDocument.create();
  portrait.addPage([288,432]);
  const replacement=page.waitForResponse(r=>r.url().endsWith('/certificate-template')&&r.request().method()==='POST');
  await page.locator('input[accept*=pdf]').setInputFiles({name:'portrait.pdf',mimeType:'application/pdf',buffer:Buffer.from(await portrait.save())});
  await dialog.locator('input').fill(event.name);
  await dialog.getByRole('button',{name:'Replace and reissue'}).click();
  const response=await replacement.catch(async error=>{throw new Error(await page.locator('body').innerText(),{cause:error});});
  const meta=(await response.json()).data;
  assert.deepEqual([meta.width,meta.height],[1200,1800]);
  await page.getByText(/portrait.pdf · 1200×1800/).waitFor();
  assert.equal((await fetch(base+'/api/team/verify/'+updated.id)).status,404);
  const font=await readFile(apiRequire.resolve('@fontsource/lora/files/lora-latin-400-normal.woff2'));
  const loaded=page.waitForResponse(r=>r.url().endsWith('/certificates/font'));
  await page.getByLabel('Custom font').setInputFiles({name:'custom.woff2',mimeType:'font/woff2',buffer:font});
  assert.equal((await loaded).status(),200);
  await page.getByText('Advanced Fields (Optional)').click();
  await page.getByLabel('Verification QR Code',{exact:true}).check();
  await page.getByText('Save Certificate Layout').click();
  await dialog.locator('input').fill(event.name);
  await dialog.getByRole('button',{name:'Save and reissue'}).click();
  await page.getByText('Certificate layout saved.').waitFor();
  await page.getByText('Generation & release',{exact:true}).click();
  const [download]=await Promise.all([page.waitForEvent('download'),page.getByText('Download PNG',{exact:true}).click()]);
  const {loadImage,createCanvas}=apiRequire('@napi-rs/canvas');
  const img=await loadImage(await readFile(await download.path()));
  const ctx=createCanvas(1200,1800).getContext('2d');
  ctx.drawImage(img,0,0);
  const code=require('jsqr')(ctx.getImageData(0,0,1200,1800).data,1200,1800);
  assert.ok(code);
  const current=await request(eventPath+'/certificates');
  assert.equal(new URL(code.data).pathname,'/verify/'+current.rows[0].id);
  const latest=await request('/api/team/verify/'+current.rows[0].id);
  assert.equal(latest.status,'Reissued — Latest Version');
  await page.getByText('Editor',{exact:true}).click();
  await page.getByRole('button',{name:'Delete',exact:true}).click();
  await dialog.locator('input').fill('wrong');
  const removeTemplate=dialog.getByRole('button',{name:'Delete template',exact:true});
  assert.ok(await removeTemplate.isDisabled());
  await dialog.locator('input').fill(event.name);
  await removeTemplate.click();
  await page.getByText(/Drop your blank certificate/).waitFor();
});
