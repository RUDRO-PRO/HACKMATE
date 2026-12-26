const assert = require('node:assert/strict');
const { test } = require('node:test');
const { createServer } = require('node:http');
const next = require('next');
const { chromium } = require('playwright');

const dev = process.env.HYDRATION_DEV === '1';
test('login hydration in clean and private profiles (' + (dev ? 'development' : 'production') + ')', async t => {
  let port=dev?Number(process.env.HYDRATION_PORT):0;
  if(!port){
    const server = createServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
    const web = next({dev, webpack:true, hostname:'127.0.0.1', port, httpServer:server});
    t.after(async () => {
      server.closeAllConnections();
      server.close();
      await web.close();
    });
    await web.prepare();
    server.on('request',web.getRequestHandler());
  }
  const options={channel:process.env.BROWSER_CHANNEL || undefined,args:['--disable-extensions']};
  const browser=await chromium.launch(options);
  t.after(()=>browser.close());
  for (const mode of ['clean','private']) {
    const context=mode==='clean' ? await chromium.launchPersistentContext('',options) : await browser.newContext();
    try {
      const page=await context.newPage();
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(/hydrat|didn't match|server rendered html|fdprocessedid/i.test(m.text())) errors.push(m.text());});
      page.on('response',r=>{if(r.status()>=400 && r.request().resourceType()==='script') errors.push(r.status()+' '+new URL(r.url()).pathname);});
      const response=await page.goto('http://'+(process.env.HYDRATION_PORT?'localhost':'127.0.0.1')+':'+port+'/login',{waitUntil:'networkidle',timeout:90000});
      assert.equal(response.status(),200);
      const html=await response.text();
      assert.match(html,/name="email"/);
      assert.doesNotMatch(html,/fdprocessedid/i);
      assert.equal(await page.locator('[fdprocessedid]').count(),0);
      await page.getByRole('button',{name:'Create account',exact:true}).click();
      await page.locator('[name=name]').waitFor({timeout:10000}).catch(error=>{throw new Error(errors.slice(0,3).join(' ')||error.message);});
      assert.deepEqual(errors,[],mode+' '+errors.join(' '));
    } finally { await context.close(); }
  }
});
