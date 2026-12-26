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
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await web.close();
});

test('60 teams, 180 participants and safe recovery', { timeout: 420000 }, async (t) => {
  const apiRequire = require('node:module').createRequire(require.resolve('../../backend/package.json'));
  const { MongoMemoryReplSet } = apiRequire('mongodb-memory-server');
  const mongoose = apiRequire('mongoose');
  Object.assign(process.env, {
    JWT_SECRET: 'certificate-workflow-test-only-jwt-secret',
    TEAM_CREDENTIALS_KEY: 'certificate-workflow-test-only-team-secret',
    SMTP_HOST: '',
    GEMINI_API_KEY: '',
    GROQ_API_KEY: '',
  });
  const mongo = await MongoMemoryReplSet.create({ binary: { version: '7.0.14' }, replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  const { app: api } = await import('../../backend/dist/backend/src/index.js');
  const { signToken } = await import('../../backend/dist/backend/src/middleware/auth.js');
  const apiServer = api.listen(0, '127.0.0.1');
  await new Promise((resolve) => apiServer.once('listening', resolve));
  let browser;
  t.after(async () => {
    await browser?.close();
    await new Promise((resolve) => apiServer.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  });
  const base = `http://127.0.0.1:${apiServer.address().port}`;
  const organizer = { id: new mongoose.Types.ObjectId().toString(), name: 'Organizer', email: 'test@example.org' };
  const token = signToken({ role: 'organizer', sub: organizer.id });
  async function request(url, method = 'GET', body) {
    const response = await fetch(base + url, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    assert.ok(response.ok, JSON.stringify(result));
    return result.data;
  }
  const apiKey = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/$/, '');
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(
    ({ apiKey, organizer, token }) => {
      localStorage.setItem('hackmate.organizer:' + apiKey, JSON.stringify({ organizer, token }));
      window.stamps = [];
      const draw = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
        window.stamps.push(text);
        return draw.call(this, text, ...args);
      };
    },
    { apiKey, organizer, token },
  );
  let offlineBoard=false;
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if(offlineBoard && url.pathname.endsWith('/leaderboard'))return route.fulfill({status:503,json:{success:false,error:{message:'Test interruption'}}});
    await route.fulfill({
      response: await route.fetch({ url: base + url.pathname + url.search, timeout: 90000 }).catch(()=>{throw new Error('Local API request failed for '+url.pathname)}),
    });
  });
  const event = await request('/api/organizer/hackathons', 'POST', {
    name: 'Build Together',
    date: '2026-12-01',
    targetJudgeCount: 2,
    rounds: [1, 2].map((roundNumber) => ({
      roundNumber,
      name: 'Review ' + roundNumber,
      weight: roundNumber,
      criteria: [
        { id: 'technical', name: 'Technical Implementation', maxScore: 50 },
        { id: 'innovation', name: 'Innovation', maxScore: 30 },
        { id: 'solution', name: 'Problem Solving', maxScore: 20 },
      ],
    })),
  });
  const root = '/api/organizer/hackathons/' + event.id;
  const call = (path, method, body) => request(root + path, method, body);
  const confirmation = event.name;
  async function send(url, body, key = token, method = 'POST', expected) {
    const res = await fetch(base + url, {
      method,
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const result = await res.json();
    if (expected) {
      assert.equal(res.status, expected, JSON.stringify(result).slice(0, 200));
      return;
    }
    assert.ok(res.ok, url + JSON.stringify(result).slice(0, 200));
    return result.data;
  }
  const csv = ['team_id,team_name,members,team_lead_name,project_title'];
  const names = [
    'Aarav',
    'Shreya',
    'Rahul',
    'Dev',
    'Rina',
    'Jyoti',
    'Kabir',
    'Priya',
    'Veer',
    'Mira',
    'Neil',
    'Rohan',
  ];
  const surnames = [
    'Roy',
    'Iyer',
    'Nair',
    'Sen',
    'Sharma',
    'Das',
    'Rao',
    'Verma',
    'Shah',
    'Patel',
    'Bose',
    'Khan',
    'Chandra',
    'Singh',
    'Gupta',
  ];
  const member = (n) => names[n % 12] + ' ' + surnames[Math.floor(n / 12)];
  for (let i = 0; i < 60; i++) {
    const n = 3 * i;
    csv.push(
      [
        i + 1,
        'Studio ' + String(i + 1).padStart(2, '0'),
        '"' + [member(n), member(n + 1), i === 0 ? '' : member(n + 2)].join([';', ',', '|'][i % 3]) + '"',
        i % 2 ? '' : member(n),
        'City project ' + i,
      ].join(','),
    );
  }
  const firstPaint = performance.now();
  await page.goto(origin + '/organizer/setup', {waitUntil:'domcontentloaded'});
  await page.locator('input[aria-label="Upload CSV roster"]:enabled').waitFor({ state: 'attached' });
  console.log('setup load ms', Math.round(performance.now() - firstPaint));
  await page
    .getByLabel('Upload CSV roster')
    .setInputFiles({ name: 'sixty.csv', mimeType: 'text/csv', buffer: Buffer.from(csv.join('\n')) });
  const preview = page.getByLabel('Participants for Studio 01');
  await preview.waitFor();
  assert.equal(await preview.inputValue(), 'Aarav Roy\nShreya Roy');
  await preview.fill('Aarav Roy\nShreya Roy\nRahul Roy');
  await page.getByText(/60 teams · 180 participants · Review/).waitFor();
  await page.getByLabel(/I reviewed the comma-separated names/).check();
  await page.getByText('Import 60 Teams', { exact: true }).click();
  await page.getByText('Saved Team Roster (60)').waitFor({ timeout: 90000 });
  const teams = await call('/teams');
  assert.equal(teams.length, 60);
  assert.equal(teams.flatMap((t) => t.participants).length, 180);
  for (const team of teams) assert.equal(team.pin.length, 6);
  const row = page.getByRole('row').filter({ hasText: 'Studio 01' }).first();
  for (const priv of [false, true]) {
    await page.evaluate(() => {
      window.stamps = [];
    });
    await Promise.all([
      page.waitForEvent('download'),
      (priv ? row.getByTitle('Print private credential slip') : row.getByText('Reprint QR card')).click(),
    ]);
    assert.equal(
      (await page.evaluate(() => window.stamps.join(' '))).includes(teams.find((t) => t.name === 'Studio 01').pin),
      priv,
    );
  }
  await row.getByText('More actions').click();
  const dialog = page.getByRole('dialog');
  async function auditLayout(id){
    for (const [width, height] of require('./viewports.cjs')){
      await page.setViewportSize({width, height});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      assert.ok(overflow<=1,id+' overflow at '+width+': '+overflow);
      if(process.env.HM_REVIEW && (['board','editor'].includes(id) || [390,1280,1366,1920].includes(width)))
        await page.screenshot({path:process.env.HM_REVIEW+'/'+width+'-'+id+'.png'});
      if(width===1366 && id==='board'){
        const row=await page.locator('.hm-table tbody tr').first().boundingBox();
        assert.ok(row && row.y+row.height<768, 'First team row above the fold');
      }
      if(width===1366 && id==='editor'){
        const stage=page.getByRole('region',{name:'Certificate canvas'});
        const rect=await stage.boundingBox();
        const paper=await stage.locator(':scope > div').evaluate(el=>({
          background:getComputedStyle(el).backgroundColor,
          ratio:el.clientWidth/el.clientHeight,
          overflow:el.parentElement.scrollHeight-el.parentElement.clientHeight,
        }));
        assert.equal(paper.background,'rgb(255, 255, 255)','Transparent artwork needs a paper background');
        assert.ok(Math.abs(paper.ratio-800/553)<0.01 && paper.overflow<=1,JSON.stringify(paper));
        assert.ok(rect && rect.height>250 && rect.y+rect.height<=768,JSON.stringify(rect));
        const inspector=page.locator('.hm-inspector');
        await inspector.evaluate(el=>el.scrollTop=el.scrollHeight);
        assert.equal((await stage.boundingBox()).y,rect.y);
        await inspector.evaluate(el=>el.scrollTop=0);
      }
      if(id==='board' && width<=768){
        const details=await page.getByRole('button',{name:/Expand details for/}).first().boundingBox();
        assert.ok(details && details.x+details.width<=width,'Details visible at '+width);
      }
      if(width===390 && id==='board'){
        const scores=page.locator('.hm-table thead th').nth(4);
        const bounds=await scores.boundingBox();
        assert.ok(bounds && bounds.x+ bounds.width<=width,'Score column must fit on mobile');
        await page.getByRole('button',{name:'Filters',exact:true}).click();
        await page.getByLabel('Sort teams').selectOption('table');
        await page.getByLabel('Sort teams').press('Escape');
        assert.equal(await page.getByLabel('Sort teams').isVisible(),false);
      }
      if(width===390 && process.env.HM_CAPTURE && ['editor','board','picker'].includes(id)){
        await page.screenshot({path:'../mobile-'+id+'.png'});
      }
      if(width===1024 && process.env.HM_CAPTURE && ['board','editor'].includes(id)){
        await page.screenshot({path:'../after-'+id+'.png'});
      }
    }
    await page.setViewportSize({width:1440,height:900});
  }
  await auditLayout('setup');
  const region = page.getByRole('region', {name:'Saved teams'});
  await region.focus();
  await page.keyboard.press('PageDown');
  await page.waitForFunction(() => document.querySelector('.hm-roster').scrollTop > 0);
  await region.evaluate(el=>el.scrollTop = 0);
  const filterInput = page.getByLabel('Filter saved teams');
  await filterInput.fill('no such team xyz');
  await page.getByRole('button',{name:'Clear filter',exact:true}).click();
  assert.equal(await region.locator('tbody tr').count(),60);
  await row.getByText('More actions').click();
  await row.getByTitle('Delete team').waitFor();
  for (const [button, label] of [
    [row.getByTitle('Delete team'), 'Remove team'],
    [page.getByRole('button', { name: 'Clear Roster', exact: true }), 'Clear roster'],
  ]) {
    await button.click();
    await dialog.locator('input').fill('wrong');
    assert.ok(await dialog.getByRole('button', { name: label, exact: true }).isDisabled());
    await dialog.getByText('Cancel').click();
  }
  async function navigate(title) {
    const start = performance.now();
    await page.getByRole('link', { name: title, exact: true }).click();
    await page
      .getByRole('heading', { name: title === 'Certificates' ? 'Certificate Studio' : title, exact: true })
      .first()
      .waitFor();
    return Math.round(performance.now() - start);
  }
  for (const tab of ['Judges & Mentors', 'Live Leaderboard', 'Certificates', 'Setup & Teams']) {
    await navigate(tab);
    if(tab==='Judges & Mentors') await auditLayout('staff');
    if (tab === 'Live Leaderboard') {
      await page.getByText('No evaluations yet', { exact: true }).waitFor();
      await page.getByText('Studio 01', { exact: true }).first().waitFor();
      await auditLayout('board');
      await page.getByRole('button',{name:'Reset filters'}).click();
      assert.equal(await page.getByLabel('Sort teams').inputValue(),'rank');
      assert.equal(await page.getByLabel('Evaluation status').inputValue(),'all');
      offlineBoard=true;
      await page.getByTitle('Refresh leaderboard').click();
      const retryBoard=page.getByText(/Connection lost/);
      await retryBoard.waitFor();
      assert.equal(await page.locator('tbody tr').count(),60);
      offlineBoard=false;
      await retryBoard.click();
      await retryBoard.waitFor({state:'hidden'});
      await page.getByText(/View pending teams/).click();
      const search=page.getByLabel('Search teams or rooms');
      await search.fill('Studio 01');
      assert.equal(await page.locator('tbody tr').count(),1);
      await search.fill('');
      await page.getByLabel('Sort teams').selectOption('name');
      assert.equal(await page.locator('tbody strong').first().innerText(),'Studio 01');
      assert.equal(await page.locator('tbody tr').first().locator('td').first().innerText(),'—');
      await page.getByLabel('Sort teams').selectOption('rank');
      await page.getByLabel('Evaluation status').selectOption('complete');
      await page.getByText(/No matches/).click();
      await page.getByText('Judge-adjusted scores',{exact:true}).click();
      await page.getByText(/Alternative preview only/).waitFor();
      await page.getByText('Raw scores',{exact:true}).click();
    }
  }
  const cached = await navigate('Live Leaderboard');
  await navigate('Setup & Teams');
  await page.reload({ waitUntil: 'networkidle' });
  assert.deepEqual(await call('/teams'), teams);
  const staff = [];
  for (let i = 0; i < 8; i++) {
    const role = i < 6 ? 'judge' : 'mentor';
    const assignedTeams = teams.filter((_, k) => [i, (i + 3) % 6].includes(k % 6)).map((t) => t.id);
    staff.push(
      await call('/staff', 'POST', {
        name: 'Reviewer ' + i,
        role,
        email: 'staff' + i + '@example.org',
        assignedTeams: i < 6 ? assignedTeams : [],
        assignedRounds: [1, 2],
      }),
    );
  }
  assert.ok((await call('/staff')).every((s) => s.lifecycle === 'Invited'));
  await navigate('Judges & Mentors');
  const staffSearch=page.getByLabel('Search staff');
  await staffSearch.fill('Reviewer 2');
  await page.getByText('1 of 6 judges',{exact:true}).waitFor();
  await page.getByText('Clear search',{exact:true}).click();
  const pendingStaff=page.getByRole('button',{name:'Pending in round 1'});
  await pendingStaff.click();
  assert.equal(await pendingStaff.getAttribute('aria-pressed'),'true');
  await page.getByText('6 of 6 judges',{exact:true}).waitFor();
  await pendingStaff.click();
  await auditLayout('staff-cards');
  await page.getByRole('button',{name:/^Mentors/}).click();
  await page.getByText('2 of 2 mentors',{exact:true}).waitFor();
  await auditLayout('mentor-cards');
  await navigate('Setup & Teams');
  await call('/go-live', 'PATCH', {});
  for (const s of staff) {
    s.token = (
      await send('/api/judge/login', { hackathonId: event.id, role: s.role, email: s.email, pin: s.pin })
    ).token;
  }
  const judges = staff.slice(0, 6);
  assert.ok((await call('/staff')).every((s) => s.lifecycle === 'Checked in'));
  for(const person of [judges[0],staff[6]]){
    const login={hackathonId:event.id,email:person.email,role:person.role,pin:person.pin};
    const [,racing]=await Promise.all([
      call('/staff/'+person.id+'/reset-pin','POST',{confirmation:person.name}),
      fetch(base+'/api/judge/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(login)})
    ]);
    assert.ok([200,401].includes(racing.status));
    const stale=[person.token];
    if(racing.ok) stale.push((await racing.json()).data.token);
    for(const old of stale){
      await send('/api/judge/session',undefined,old,'GET',403);
      await send('/api/judge/evaluations/sync',{evaluations:[]},old,'POST',403);
    }
    for(const url of ['/api/judge/login','/api/auth/judge/login']) await send(url,login,token,'POST',401);
    person.pin=(await call('/staff')).find(s=>s.id===person.id).pin;
    assert.ok(person.pin!==login.pin);
    person.token=(await send('/api/judge/login',{...login,pin:person.pin})).token;
    assert.equal((await send('/api/judge/session',undefined,person.token,'GET')).authVersion,1);
  }
  const board = (mode) => call('/leaderboard?roundNumber=all&ranking=' + mode + '&limit=all');
  for (const roundNumber of [1, 2]) {
    if (roundNumber === 2) await call('/active-round', 'PATCH', { activeRound: 2 });
    const payload = judges.map((s, j) =>
      s.assignedTeams.map((teamId) => {
        const k = teams.findIndex((t) => t.id === teamId);
        const scores =
          k < 3
            ? {
                technical: k === 2 ? 48 : 49,
                innovation: k === 0 ? 29 : k === 1 ? 28 : 30,
                solution: k === 1 ? 20 : 19,
              }
            : { technical: 10 + ((k + j + roundNumber) % 32), innovation: 8 + (k % 14), solution: 10 + (k % 10) };
        return {
          teamId,
          roundNumber,
          scores,
          clientUpdatedAt: new Date().toISOString(),
          rawComment: 'Working prototype',
        };
      }),
    );
    const submit = (i, list) => send('/api/judge/evaluations/sync', { evaluations: list }, judges[i].token);
    await Promise.all(payload.map((p, i) => submit(i, p.slice(0, 1))));
    assert.ok((await call('/staff?role=judge')).every((s) => s.lifecycle === 'Evaluating'));
    assert.ok((await board('raw')).teamCoverage.some((t) => t.isUnderJudged));
    if(roundNumber===1){
      await navigate('Live Leaderboard');
      await page.getByLabel('Evaluation status').selectOption('partial');
      await page.locator('tbody').getByText('Partial',{exact:true}).first().waitFor();
      await navigate('Setup & Teams');
    }
    await Promise.all(payload.flatMap((p, i) => [submit(i, p), submit(i, p)]));
    assert.ok(
      (await call('/staff?role=judge')).every((s) => s.lifecycle === 'Completed' && s.coverage.length === 20),
    );
    const before = await board('raw');
    for (const s of staff.slice(6))
      await send(
        '/api/judge/mentor-notes',
        { teamId: teams[0].id, roundNumber, checkpointStatus: 'on_track', note: 'Review the demo' },
        s.token,
      );
    assert.deepEqual((await board('raw')).leaderboard, before.leaderboard);
    await call('/round-state', 'PATCH', { round: roundNumber, closed: true, confirmation });
  }
  const sample = teams[0],
    teamPath = '/teams/' + sample.id;
  await send(root + teamPath, { confirmation: sample.name }, token, 'DELETE', 409);
  await call(teamPath + '/archive', 'POST', { confirmation: sample.name, reason: 'Test archive' });
  assert.equal((await call('/teams')).length, 59);
  await call(teamPath + '/restore', 'POST', { confirmation: sample.name });
  const elapsed = performance.now();
  const raw = await board('raw');
  console.log('cached navigation ms', cached, 'board API ms', Math.round(performance.now() - elapsed));
  if (process.env.HM_BENCH) {
    const timings = [];
    for (let i=0;i<6;i++) {
      const start=performance.now();
      const result=await board('raw');
      assert.equal(result.summary.totalEvaluations,240);
      if(i) timings.push(Math.round(performance.now()-start));
    }
    console.log('board API samples ms', timings.join(','));
  }
  assert.equal(raw.summary.totalEvaluations, 240);
  assert.equal(raw.summary.fullyEvaluated, 60);
  assert.equal(await mongoose.connection.collection('scoreHistory').countDocuments({ eventId: event.id }), 240);
  assert.deepEqual(
    raw.leaderboard.slice(0, 3).map((t) => t.teamId),
    teams.slice(0, 3).map((t) => t.id),
  );
  assert.notDeepEqual(
    (await board('zscore')).leaderboard.map((t) => t.teamId),
    raw.leaderboard.map((t) => t.teamId),
  );

  const originalFetch = global.fetch;
  let calls = 0;
  process.env.GROQ_API_KEY = 'simulated';
  global.fetch = async (url, init) => {
    if (!String(url).startsWith('https://api.groq.com/')) return originalFetch(url, init);
    if (++calls % 10 === 0 || calls === 61) return new Response('{}', { status: 503 });
    return Response.json({
      choices: [
        {
          message: { content: JSON.stringify({ workedWell: ['Working prototype'], marksCut: [], nextSteps: [] }) },
        },
      ],
    });
  };
  try {
    await call('/generate-reports', 'POST', {});
    const first = await call('/generate-reports/status');
    assert.equal(first.failed, 6);
    await call('/generate-reports', 'POST', { retryFailed: true });
    assert.equal((await call('/generate-reports/status')).failed, 1);
  } finally {
    global.fetch = originalFetch;
    process.env.GROQ_API_KEY = '';
  }
  await call('/finalize', 'PATCH', { confirmation });
  await page.goto(origin + '/organizer/leaderboard',{waitUntil:'networkidle'});
  await page.getByRole('button',{name:'Round 1',exact:true}).click();
  await page.getByRole('button',{name:'Z-score · Judge-adjusted scores',exact:true}).click();
  await page.getByText(/Alternative preview only/).waitFor();
  await page.getByRole('button',{name:'Publish Results',exact:true}).click();
  await dialog.getByText('Official method · Raw scores',{exact:true}).waitFor();
  await dialog.getByText('60 teams · 240 submitted evaluations').waitFor();
  await dialog.getByText(raw.leaderboard[0].name,{exact:true}).waitFor();
  await dialog.getByText(raw.leaderboard[0].rawAvgScore.toFixed(2),{exact:true}).first().waitFor();
  if(process.env.HM_REVIEW) await page.screenshot({path:process.env.HM_REVIEW+'/publication.png'});
  await dialog.locator('input').fill(confirmation);
  await dialog.getByRole('button',{name:'Publish results',exact:true}).click();
  await page.getByText('Results Published',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Overall',exact:true}).click();
  await page.getByRole('button',{name:'Raw scores',exact:true}).click();
  await page.getByText('Published rankings',{exact:true}).waitFor();
  const { createCanvas } = apiRequire('@napi-rs/canvas');
  const png = createCanvas(800, 553).toBuffer('image/png');
  const template = await call('/certificate-template', 'POST', { imageBase64: png.toString('base64') });
  Object.assign(
    template.fields.find((f) => f.enabled),
    { fontFamily: 'Lora', widthPercent: 55, heightPercent: 12, minFontSize: 12, maxFontSize: 48 },
  );
  await call('/certificate-template/layout', 'PATCH', { fields: template.fields });
  await call('/certificate-release','PATCH',{released:false,requireNamedMember:true,requireEvaluation:true});
  const held=await call('/certificates');
  assert.equal(held.released,false);
  await call('/certificates/batch','POST',{});
  const teamLogin=await send('/api/auth/team/login',{teamCode:teams[0].teamCode,pin:teams[0].pin});
  const card=()=>send('/api/team/scorecard',undefined,teamLogin.token,'GET');
  const heldCard = await card();
  assert.equal(heldCard.certificateStatus.state,'held');
  assert.equal(heldCard.totalScore,raw.leaderboard.find(t=>t.teamId===teams[0].id).rawAvgScore);
  assert.equal(heldCard.partialCoverage,false);
  assert.ok(Object.values(heldCard.winnerGap).some(axis=>axis.observations===3));
  await call('/certificate-release','PATCH',{released:true});
  const list = await call('/certificates');
  assert.equal(new Set(list.rows.map((r) => r.id)).size, 180);
  assert.deepEqual((await card()).certificateTemplate.recipients.map(r=>r.name),teams[0].members);
  assert.ok(await call('/certificates/batch'));
  await page.goto(origin + '/organizer/certificates');
  await page.getByText(/Upscaling cannot/).waitFor();
  await page.getByRole('button',{name:/Typeface/}).click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-font^=hm]').length===10);
  const families=await page.locator('[data-font^=hm]').allTextContents();
  const renders=new Set();
  for(const fontFamily of families){
    const response=await fetch(base+root+'/certificates/preview',{method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({id:list.rows[0].id,fields:template.fields.map(f=>f.enabled?{...f,fontFamily,fontWeight:'400'}:f)})});
    assert.equal(response.status,200,fontFamily);
    renders.add(require('node:crypto').createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'));
  }
  assert.equal(renders.size,10,'All bundled families must produce unique renderings');
  await auditLayout('picker');
  await page.keyboard.press('Escape');
  await auditLayout('editor');
  await page.setViewportSize({width:1366,height:768});
  await page.getByRole('button',{name:'Expand editor'}).click();
  const expandedStage=await page.getByRole('region',{name:'Certificate canvas'}).boundingBox();
  assert.ok(expandedStage && expandedStage.height>450 && expandedStage.y+expandedStage.height<=768);
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Expand editor'}).waitFor();
  await page.getByText('Participants',{exact:true}).click();
  await page.getByLabel('Search participants').fill('Aarav Roy');
  await page.getByText(/1 eligible records/).waitFor();
  await auditLayout('participants');
  await page.getByRole('button',{name:'Preview',exact:true}).click();
  for (const which of ['Shortest', 'Longest']) {
    const button = page.getByText(which + ' Name', { exact: true });
    const member = page.getByLabel('Team Member');
    // Separate Playwright's wait for a stable target from click-to-frame latency.
    await button.evaluate((target, select) => {
      window.selectionFrame = new Promise(resolve => {
        target.addEventListener('click', event => {
          const previous = select.value;
          const check = () => {
            if (select.value !== previous || performance.now() - event.timeStamp > 2000) {
              resolve(Math.round(performance.now() - event.timeStamp));
            } else requestAnimationFrame(check);
          };
          requestAnimationFrame(check);
        }, { once: true, capture: true });
      });
    }, await member.elementHandle());
    const start = performance.now();
    await button.click();
    const value = await member.inputValue();
    assert.equal(value.length, Math[which === 'Shortest' ? 'min' : 'max'](...list.rows.map((r) => r.name.length)));
    console.log(which, 'automation ms', Math.round(performance.now() - start),
      'click to selected frame ms', await page.evaluate(() => window.selectionFrame));
  }
  await page.getByText('Generation & release',{exact:true}).click();
  await page.getByText(/180 eligible/).waitFor();
  await auditLayout('release');
  await navigate('Live Leaderboard');
  await page.getByLabel('Evaluation status').selectOption('complete');
  await page.locator('tbody').getByText('Complete',{exact:true}).last().waitFor();
  await page.getByRole('button',{name:'Expand details'}).first().click();
  await page.getByText('Working prototype').first().waitFor();
  await page.getByRole('button',{name:'Collapse details'}).click();
  await page.getByText('Round 1',{exact:true}).click();
  await page.getByText('Round score',{exact:true}).waitFor();
  await page.getByText('Overall',{exact:true}).click();
  await page.getByText('Final score',{exact:true}).waitFor();
  for (const ext of ['CSV', 'PDF']) {
    const [file] = await Promise.all([
      page.waitForEvent('download'),
      page.getByText('Final leaderboard ' + ext).click(),
    ]);
    const bytes = await readFile(await file.path());
    assert.ok(
      ext === 'CSV'
        ? teams.every((t) => bytes.toString().includes(t.name))
        : bytes.subarray(0, 4).toString() === '%PDF',
    );
  }
  const deadline = Date.now() + 150000;
  let job;
  do {
    await new Promise((r) => setTimeout(r, 800));
    job = await call('/certificates/batch');
  } while (job.state === 'running' && Date.now() < deadline);
  assert.equal(job.completed, 180);
  const zip = await fetch(base + root + '/certificates/batch?download=1', {
    headers: { Authorization: 'Bearer ' + token },
  });
  assert.equal(Object.keys(unzipSync(new Uint8Array(await zip.arrayBuffer()))).length, 180);
  const replacement = await call('/certificates/reissue', 'POST', { id: list.rows[0].id, name: 'Manisha Roy' });
  await page.goto(origin + '/verify/' + replacement.id);
  await page.getByText('Reissued — Latest Version').waitFor();
  await auditLayout('verification');
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(origin + '/organizer/history');
  await auditLayout('history');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download Full Event Backup (JSON)' }).click(),
  ]);
  const backupFile = await download.path();
  const backup = JSON.parse(await readFile(backupFile, 'utf8'));
  assert.equal(backup.version, 1);
  await send('/api/organizer/restore', { ...backup, data: backup.data.slice(4) }, token, 'POST', 400);
  await page.getByRole('button', { name: 'Archive event' }).click();
  await dialog.locator('input').fill(confirmation);
  await dialog.getByRole('button', { name: 'Archive event' }).click();
  await page.getByText('View standings').click();
  await page.getByRole('cell', { name: teams[0].name, exact: true }).waitFor();
  const archived = await request('/api/organizer/history');
  assert.equal(archived.length,1);
  assert.deepEqual([archived[0].teams,archived[0].participants,archived[0].certificates],[60,180,'Released']);
  await page.getByText(/60 teams · 180 participants · Certificates Released/).waitFor();
  await send(root + '/certificate-release', { released: false }, token, 'PATCH', 409);
  assert.equal((await board('raw')).leaderboard.length, 60);
  assert.equal((await request('/api/team/verify/' + replacement.id)).participant, 'Manisha Roy');
  await page
    .locator('input[type=file]')
    .setInputFiles({
      name: 'recovery.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(backup)),
    });
  await dialog.locator('input').fill('RESTORE');
  const [restoration] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/organizer/restore') && r.request().method() === 'POST'),
    dialog.getByRole('button', { name: 'Restore as new event' }).click(),
  ]);
  const copy = (await restoration.json()).data;
  await page.getByText('Saved Team Roster (60)').waitFor();
  assert.notEqual(copy.id, event.id);
  const restored = '/api/organizer/hackathons/' + copy.id;
  const restoredTeams = await request(restored + '/teams');
  assert.equal(restoredTeams.length, 60);
  assert.deepEqual(
    restoredTeams.map((t) => t.pin),
    teams.map((t) => t.pin),
  );
  assert.equal(new Set(restoredTeams.map((t) => t.teamCode).concat(teams.map((t) => t.teamCode))).size, 120);
  const restoredMember = (await request(restored + '/certificates')).rows.find((r) => r.name === 'Manisha Roy');
  assert.notEqual(restoredMember.id, replacement.id);
  assert.equal((await request('/api/team/verify/' + restoredMember.id)).participant, 'Manisha Roy');
  const rendered = await fetch(base + restored + '/certificates/download/' + restoredMember.id + '/png', {
    headers: { Authorization: 'Bearer ' + token },
  });
  assert.equal(rendered.status, 200);
  assert.equal(Buffer.from(await rendered.arrayBuffer()).readUInt32BE(16), 800);
  assert.equal((await request(restored + '/staff')).length, 8);
  assert.equal((await request(restored + '/certificates')).rows.length, 180);
  assert.equal((await request(restored + '/leaderboard?roundNumber=all')).summary.totalEvaluations, 240);
  assert.equal(await mongoose.connection.collection('scoreHistory').countDocuments({ eventId: copy.id }), 240);
  assert.equal((await request(restored + '/mentor-notes')).length, 4);
  const empty=await request('/api/organizer/hackathons','POST',{name:'Isolated roster',date:'2026-12-02',targetJudgeCount:2,rounds:event.rounds.map(({roundNumber,name,weight,criteria})=>({roundNumber,name,weight,criteria:criteria.map(({id,name,maxScore})=>({id,name,maxScore}))}))});
  await page.reload({waitUntil:'domcontentloaded'});
  const selector=page.locator('#active-event');
  await selector.selectOption(empty.id);
  await navigate('Live Leaderboard');
  await page.getByRole('link',{name:'Import teams',exact:true}).waitFor();
  assert.equal(await page.locator('tbody').getByText('Studio 01').count(),0);
  await selector.selectOption(copy.id);
  await page.locator('tbody').getByText('Studio 01',{exact:true}).waitFor();
  assert.equal(await page.locator('tbody tr').count(),60);
  assert.deepEqual(errors, []);
});
