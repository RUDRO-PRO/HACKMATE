const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const { createServer } = require('node:http');
const path = require('node:path');
const next = require('next');
const { chromium } = require('playwright');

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

async function checkToggle(page, secret) {
  const field = page.locator('.hm-secret input');
  const button = page.locator('.hm-secret button');
  await field.fill(secret);
  assert.equal(await field.getAttribute('type'), 'password');
  await field.evaluate(el => el.setSelectionRange(1, 3));
  await button.click();
  assert.equal(await field.getAttribute('type'), 'text');
  assert.deepEqual(await field.evaluate(el => [el === document.activeElement, el.selectionStart, el.selectionEnd]), [true, 1, 3]);
  await button.press('Enter');
  assert.equal(await field.getAttribute('type'), 'password');
  assert.equal(await field.inputValue(), secret);
}

test('role logins, QR destinations and authentication layouts', async t => {
  const apiRequire = require('node:module').createRequire(require.resolve('../../backend/package.json'));
  const mongoose = apiRequire('mongoose');
  const { MongoMemoryReplSet } = apiRequire('mongodb-memory-server');
  const mongo = await MongoMemoryReplSet.create({ binary: { version: '7.0.14' } });
  let api, browser;
  t.after(async () => {
    await browser?.close();
    if (api) await new Promise(resolve => api.close(resolve));
    await mongoose.disconnect();
    await mongo.stop();
  });
  await mongoose.connect(mongo.getUri());
  Object.assign(process.env, { JWT_SECRET: 'local-only-auth-regression-test-secret', SMTP_HOST: '' });
  const { app } = await import('../../backend/dist/backend/src/index.js');
  api = app.listen(0, '127.0.0.1');
  await new Promise(resolve => api.once('listening', resolve));
  const base = 'http://127.0.0.1:' + api.address().port;
  browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
  const errors = [];
  const page = await browser.newPage({ serviceWorkers: 'block', reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await route.fetch({ url: base + url.pathname + url.search }) });
  });
  const visit = path => page.goto(origin + path, { waitUntil: path==='/'?'domcontentloaded':'networkidle' });
  const submit = page.locator('form .btn-primary');
  async function widths(auth = true) {
    for (const [width, height] of require('./viewports.cjs')) {
      await page.setViewportSize({width, height});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, page.url());
      if(process.env.HM_REVIEW && [390,1280,1366,1920].includes(width)){
        const route=new URL(page.url()).pathname.replaceAll('/','-').replace(/^-$/,'-landing');
        const role=route==='-judge' && await page.locator('header').getByText('mentor',{exact:true}).count() ? '-mentor':'';
        await page.screenshot({path:process.env.HM_REVIEW+'/'+width+route+role+'.png'});
      }
      if (auth) assert.ok(await submit.isVisible());
    }
  }
  await visit('/');
  await widths(false);
  const metrics=page.locator('[data-metric]');
  assert.deepEqual(await metrics.allTextContents(),['5 Rounds','500 Teams','30s','6-Char']);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await visit('/');
  await metrics.first().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>parseInt(document.querySelector('[data-metric]').textContent)<5);
  const invalid=await page.evaluate(async()=>{
    const start=performance.now(),invalid=[];
    while(performance.now()-start<2700){
      await new Promise(requestAnimationFrame);
      for(const el of document.querySelectorAll('[data-metric]')){
        const value=parseInt(el.textContent);
        if(!(value>0)||el.dataset.metric==='Team PIN'&&value!==6)invalid.push(el.textContent);
      }
    }
    return invalid;
  });
  assert.deepEqual(invalid,[]);
  await page.emulateMedia({reducedMotion:'reduce'});
  await visit('/login');
  await widths();
  assert.equal(await page.locator('.hm-auth .neo-card:not(.pass)').evaluate(el => getComputedStyle(el).animationName), 'none');
  await page.getByRole('button', { name: 'Create account', exact: true }).click();
  await widths();
  await page.setViewportSize({ width: 360, height: 440 });
  await page.locator('[name=name]').fill('Test organizer');
  await page.locator('[name=email]').fill('Owner@example.org');
  await page.locator('[name=password]').pressSequentially('short');
  assert.equal(await page.locator('[name=password]').evaluate(el => el.validity.tooShort), true);
  await checkToggle(page, 'abc123');
  await submit.click();
  await page.waitForURL('**/organizer/setup');
  await page.locator('.phase nav a[aria-current=page]').waitFor();
  await page.getByRole('navigation', { name: 'Organizer console' }).waitFor();
  assert.equal(await page.locator('.phase nav a').count(),4);
  await page.getByRole('button',{name:'Collapse navigation'}).press('Enter');
  assert.equal(await page.locator('.phase nav').isVisible(),false);
  await page.getByRole('button',{name:'Expand navigation'}).press('Enter');
  assert.equal(await page.locator('.phase nav').isVisible(),true);
  await page.getByTitle('Open Quick-Start Guide').click();
  await page.getByRole('dialog',{name:'Quick-Start Guide'}).waitFor();
  assert.ok(await page.getByRole('dialog',{name:'Quick-Start Guide'}).evaluate(el=>el.contains(document.activeElement)));
  await page.keyboard.press('Escape');
  await page.getByRole('dialog',{name:'Quick-Start Guide'}).waitFor({state:'hidden'});
  assert.ok(await page.getByTitle('Open Quick-Start Guide').evaluate(el=>el===document.activeElement));
  await widths(false);
  await page.getByRole('link',{name:'Live Floor',exact:true}).press('Enter');
  await page.waitForURL('**/organizer/floor');
  await page.getByText('Set up a hackathon',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Judges & Mentors', exact:true}).click();
  await page.waitForURL('**/organizer/judges');
  await page.reload();
  await page.locator('.console-tools a[aria-current=page]').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),2560);
  await page.getByRole('link',{name:'Setup & Teams',exact:true}).click();
  await page.waitForURL('**/organizer/setup');
  await page.reload();
  await page.waitForURL('**/organizer/setup');
  await page.evaluate(() => localStorage.clear());
  await visit('/login');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.locator('[name=email]').fill('owner@example.org');
  await checkToggle(page, 'incorrect');
  const loginPath = '**/api/auth/organizer/login';
  let attempts = 0;
  let release;
  const paused = new Promise(resolve => { release = resolve; });
  await page.route(loginPath, async route => {
    attempts++;
    await paused;
    await route.abort('failed');
  });
  await submit.click();
  await page.getByText('Signing in…').waitFor();
  assert.ok(await submit.isDisabled());
  await page.locator('form').evaluate(form => form.requestSubmit());
  release();
  await page.getByRole('alert').filter({ hasText: 'Cannot reach' }).waitFor();
  assert.equal(attempts, 1);
  await page.unroute(loginPath);
  await submit.click();
  await page.getByRole('alert').filter({ hasText: 'incorrect' }).waitFor();
  assert.ok(await submit.isEnabled());
  await page.locator('[name=password]').fill('abc123');
  await submit.click();
  await page.waitForURL('**/organizer/setup');

  const owner = await mongoose.model('Organizer').findOne();
  const event = await mongoose.model('Hackathon').create({
    organizerId: owner.id, name: 'Test event', status: 'live', date: new Date(),
    rubric: [{ id: 'demo', label: 'Demo', maxScore: 100 }],
  });
  const pinHash = await apiRequire('bcryptjs').hash('ABC234', 10);
  await mongoose.model('Team').create({ hackathonId: event.id, teamCode: 'TEAM42', name: 'Test team', tableNumber: '1', pinHash });
  for (const route of ['setup', 'floor', 'judges', 'leaderboard', 'certificates']) {
    await visit('/organizer/' + route);
    await page.getByRole('navigation', { name: 'Organizer console' }).waitFor();
    if(route==='floor'){
      await page.getByRole('button',{name:/Needs judge \(1\)/i}).click();
      await page.locator('.tile').click();
      await page.getByRole('dialog',{name:'Test team'}).waitFor();
      await page.keyboard.press('Escape');
    }
    await widths(false);
  }
  await visit('/team/login?t=TEAM42');
  assert.equal(await page.locator('[name=teamCode]').inputValue(),'TEAM42');
  await widths();
  await page.locator('[name=teamCode]').fill('team42');
  const keyField=page.locator('[name=pin]');
  await keyField.focus();
  await page.keyboard.insertText('abc234');
  assert.equal(await keyField.inputValue(),'ABC234');
  assert.equal(await page.locator('.keycaps span').count(),6);
  await keyField.press('Backspace');
  assert.equal(await keyField.inputValue(),'ABC23');
  await checkToggle(page, 'ABC234');
  await submit.click();
  await page.waitForURL('**/team/scorecard');
  await page.getByText(/Results haven.t been published/).waitFor();
  await widths(false);

  for (const role of ['judge', 'mentor']) {
    const email = role + '@example.org';
    await mongoose.model('Judge').create({ hackathonId: event.id, name: role, email, verified: true, role, pinHash });
    await page.evaluate(() => localStorage.clear());
    await visit('/judge/login?e=' + event.id + '&t=TEAM42');
    await widths();
    await page.locator('[name=email]').fill(email);
    await submit.click();
    await page.locator('[name=pin]').waitFor();
    await widths();
    await checkToggle(page, 'ABC234');
    await submit.click();
    await page.waitForURL('**/judge?e=' + event.id + '&t=TEAM42');
    await page.waitForLoadState('networkidle');
    await widths(false);
    const isJudge = role === 'judge';
    await page.locator(isJudge?'input[type=number]':'textarea').first().waitFor();
    for (const [width, height] of require('./viewports.cjs')){
      await page.setViewportSize({width, height});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
      if(process.env.HM_REVIEW && [390,1280,1366,1920].includes(width))
        await page.screenshot({path:process.env.HM_REVIEW+'/'+width+'-'+role+'-form.png'});
    }
    for(const zoom of ['125%','150%']){
      await page.evaluate(zoom=>document.body.style.zoom=zoom,zoom);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    await page.evaluate(()=>document.body.style.zoom='');
    if (isJudge) {
      const score=page.locator('input[type=number]').first();
      assert.equal(await score.inputValue(),'');
      const send=page.getByRole('button',{name:/Submit & scan next QR/i});
      assert.ok(await send.isDisabled());
      await page.getByRole('button',{name:'Start pitch timer'}).click();
      await page.getByRole('button',{name:'Pause pitch timer'}).click();
      await page.getByRole('button',{name:'Increase Demo'}).click();
      assert.equal(await score.inputValue(),'1');
      await page.getByRole('button',{name:'Decrease Demo'}).click();
      assert.equal(await score.inputValue(),'0');
      await score.fill('101');
      assert.ok(await send.isDisabled());
      await score.fill('77');
      assert.ok(await send.isEnabled());
      await page.getByText('Optional feedback',{exact:true}).click();
      await page.evaluate(() => {
        navigator.mediaDevices.getUserMedia = async () => {
          throw new DOMException('Permission denied', 'NotAllowedError');
        };
      });
      await page.getByRole('button',{name:/Hold to record 30s voice note/i}).click();
      await page.getByText(/Microphone permission was denied/).waitFor();
      assert.equal(await score.inputValue(),'77');
      await page.getByPlaceholder('What should the team keep or improve?').fill('Show the test results.');
      await page.getByText('Optional feedback',{exact:true}).click();
      await score.focus();
      assert.ok(await score.evaluate(el=>getComputedStyle(el).outlineStyle!=='none'||getComputedStyle(el).boxShadow!=='none'));
      page.once('dialog',dialog=>dialog.dismiss());
      await page.getByText('Back to teams').click();
      assert.equal(await score.inputValue(),'77');
    }
    else await page.locator('textarea').first().fill('Check the demo');
    await page.context().setOffline(true);
    await page.getByText(isJudge ? 'Save offline & scan next QR →' : 'Save Check-In to Offline Queue', { exact: true }).click();
    if(isJudge) await page.getByRole('button',{name:'Close QR scanner'}).click();
    await page.getByText(/device queue|queued check-in/i).first().waitFor();
    const model = mongoose.model(isJudge ? 'Evaluation' : 'MentorNote');
    assert.equal(await model.countDocuments(), 0);
    const waitForAck = () => page.waitForResponse(r => r.url().endsWith(isJudge ? '/evaluations/sync' : '/mentor-notes') && r.request().method() === 'POST');
    if(isJudge){
      await mongoose.model('Judge').updateOne({email},{$inc:{authVersion:1},$set:{pinHash:await apiRequire('bcryptjs').hash('DEF234',10)}});
    }
    let ack=isJudge?null:waitForAck();
    await page.context().setOffline(false);
    if(isJudge){
      await page.waitForURL('**/judge/login?reauth=1');
      await visit('/judge/login?e='+event.id);
      await page.locator('[name=email]').fill(email);
      await submit.click();
      await page.locator('[name=pin]').fill('DEF234');
      await submit.click();
      await page.getByText(/Review held submission/).click();
      await page.waitForLoadState('networkidle');
      assert.equal(await model.countDocuments(),0);
      ack=waitForAck();
      await page.getByText('Submit reviewed work').click();
    }
    assert.ok((await ack).ok());
    assert.equal(await model.countDocuments(), 1);
    if (isJudge) assert.equal((await model.findOne()).rawComment, 'Show the test results.');
    await page.reload({waitUntil:'networkidle'});
    assert.equal(await model.countDocuments(), 1);
  }
  assert.deepEqual(errors, []);
});
