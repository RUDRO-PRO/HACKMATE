import { certificateRecipients } from '../src/services/certificate.service.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import mongoose from 'mongoose';
import { app } from '../src/index.js';
import { signToken } from '../src/middleware/auth.js';
import { registerOrganizer } from './registerOrganizer.js';
import { migrateMultiRound } from '../src/services/migrations.service.js';
import { Hackathon } from '../src/models/Hackathon.js';
import { Team } from '../src/models/Team.js';
import { Judge } from '../src/models/Judge.js';
import { Evaluation } from '../src/models/Evaluation.js';
import { TeamReport } from '../src/models/TeamReport.js';

test('health, webm voice upload, certificate template upload/layout, and team published certificate access', async () => {
  process.env.JWT_SECRET = 'cert-media-test-secret-at-least-32-chars';
  process.env.TEAM_CREDENTIALS_KEY = 'cert-media-cred-secret-at-least-32-chars';
  process.env.SMTP_HOST = '';
  process.env.GEMINI_API_KEY = '';
  process.env.GROQ_API_KEY = '';

  await mongoose.connect(process.env.TEST_MONGO_URI!, { dbName: `hackmate_cert_test_${new mongoose.Types.ObjectId()}` });
  await migrateMultiRound();
  await Promise.all([Hackathon.init(), Team.init(), Judge.init(), Evaluation.init(), TeamReport.init()]);
  await mongoose.connection.db!.collection('judgeAudio.files').createIndex({ 'metadata.ownerId': 1, 'metadata.uploadKey': 1 }, { unique: true });

  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = `http://127.0.0.1:${address.port}`;

  const { token: owner } = await registerOrganizer(base);

  const req = async (path: string, method = 'GET', body?: unknown, token = owner, contentType = 'application/json', confirm = false) => {
    const response = await fetch(base + path, {
      method,
      headers: {
        ...(confirm ? {'X-Upload-Key':'Cert%20Event'}:{}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(contentType ? { 'Content-Type': contentType } : {}),
      },
      ...(body === undefined ? {} : { body: Buffer.isBuffer(body) ? new Uint8Array(body) : contentType === 'application/json' ? JSON.stringify(body) : String(body) }),
    });
    const text = await response.text();
    return { statusCode: response.status, headers: response.headers, body: text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
  };

  try {
    for (const path of ['/health', '/api/health']) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      const data = await response.json();
      assert.equal(data.status, 'ok');
      assert.ok(Number.isFinite(Date.parse(data.timestamp)));
    }
    const health = await fetch(base + '/ready');
    assert.equal(health.status, 200);
    const status=await health.json();
    assert.equal(status.ok,true);
    assert.equal(status.database,'connected');
    assert.ok(status.uptimeSeconds>=0 && status.latencyMs>=0);

    const created = await req('/api/organizer/hackathons', 'POST', {
      name: 'Cert Event',
      date: '2026-12-02',
      rounds: [{ roundNumber: 1, name: 'Finals', criteria: [{ id: 'demo', name: 'Demo', maxScore: 100 }], weight: 1 }],
    });
    assert.equal(created.statusCode, 201);
    const eventId = created.json.data.id as string;
    const eventPath = `/api/organizer/hackathons/${eventId}`;
    assert.equal(created.json.data.certificateTemplate, null);

    const teams = await req(`${eventPath}/teams/bulk`, 'POST', {
      teams: [{ name: 'Builders', tableNumber: 'Room-1 / T-1', leaderEmail: 'lead@example.org', leaderName: 'Pat', members: ['Pat', 'Sam'], projectTitle: 'Grid' }],
    });
    assert.equal(teams.statusCode, 201);
    const teamId = teams.json.data[0].id as string;
    const teamToken = signToken({ role: 'team', sub: teamId, teamId });

    const noMembers=await req(eventPath+'/teams/bulk','POST',{teams:[{name:'Without Names',tableNumber:'T-2'}]});
    assert.equal(noMembers.statusCode,201);
    for (const [suffix, status, error] of [
      ['/preflight', 409, 'Upload a template first.'],
      ['/typeface/Unknown', 404, 'Unknown typeface.'],
      ['/unknown', 404, 'Certificate route not found'],
    ] as const) {
      const response = await req(eventPath + '/certificates' + suffix);
      assert.equal(response.statusCode, status);
      assert.deepEqual(response.json, { success: false, error });
    }
    const preflight=await req(eventPath+'/certificates');
    assert.ok(preflight.json.data.flags.some((flag:string)=>flag.includes('No registered names')));
    const staff = await req(`${eventPath}/staff`, 'POST', { name: 'Judge One', email: 'j1@example.org', role: 'judge' });
    assert.equal(staff.statusCode, 201);
    assert.equal((await req(`${eventPath}/go-live`, 'PATCH', {})).statusCode, 200);

    const judgeLogin = await req('/api/judge/login', 'POST', { email: 'j1@example.org', hackathonId: eventId, pin: staff.json.data.pin, role: 'judge' }, '');
    assert.equal(judgeLogin.statusCode, 200);
    const judgeToken = judgeLogin.json.data.token as string;

    // WebM voice upload and stream
    const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01]);
    const uploadKey = `${teamId}-${Date.now()}`;
    const audioRes = await fetch(base + '/api/judge/audio', {
      method: 'POST',
      headers: { Authorization: `Bearer ${judgeToken}`, 'Content-Type': 'audio/webm;codecs=opus', 'X-Upload-Key': uploadKey },
      body: new Uint8Array(webm),
    });
    assert.equal(audioRes.status, 201);
    const audioPath = (await audioRes.json()).data.path as string;
    const audioGet = await fetch(base + audioPath, { headers: { Authorization: `Bearer ${judgeToken}` } });
    assert.equal(audioGet.status, 200);
    assert.equal(audioGet.headers.get('content-type'), 'audio/webm');
    assert.deepEqual(Buffer.from(await audioGet.arrayBuffer()), webm);

    // Reject invalid audio bytes
    const badAudio = await fetch(base + '/api/judge/audio', {
      method: 'POST',
      headers: { Authorization: `Bearer ${judgeToken}`, 'Content-Type': 'audio/webm', 'X-Upload-Key': `${teamId}-${Date.now() + 1}` },
      body: Buffer.from('not-webm-data'),
    });
    assert.equal(badAudio.status, 400);

    // Submit an evaluation and publish while NO template is uploaded -> certificateTemplate must be null
    const evalSync = await req('/api/judge/evaluations/sync', 'POST', {
      evaluations: [{ teamId, roundNumber: 1, scores: { demo: 88 }, quickTags: [], rawComment: 'Solid', clientUpdatedAt: new Date().toISOString() }],
    }, judgeToken);
    assert.equal(evalSync.statusCode, 200);

    // Team cannot fetch template image before publish (403)
    const packet = async () => (await req('/api/team/certificates','GET',undefined,teamToken)).json.data;
    assert.equal((await packet()).released,false);
    assert.equal((await packet()).config,null);
    const prePublishImg = await fetch(base + '/api/team/certificate-template/image', { headers: { Authorization: `Bearer ${teamToken}` } });
    assert.equal(prePublishImg.status, 403);

    assert.equal((await req(eventPath + '/finalize', 'PATCH', { confirmation: 'Cert Event', acceptMissing: true })).statusCode, 200);
    assert.equal((await req(`${eventPath}/publish-results`, 'PATCH', { confirmation: 'Cert Event', releaseCertificates: true })).statusCode, 200);
    const scorecardNoTpl = await req('/api/team/scorecard', 'GET', undefined, teamToken);
    assert.equal(scorecardNoTpl.statusCode, 200);
    assert.equal(scorecardNoTpl.json.data.certificateTemplate, null);
    assert.deepEqual(scorecardNoTpl.json.data.team.members, ['Pat', 'Sam']);
    assert.equal(scorecardNoTpl.json.data.hackathon.name, 'Cert Event');

    const publishedNoTplImg = await fetch(base + '/api/team/certificate-template/image', { headers: { Authorization: `Bearer ${teamToken}` } });
    assert.equal(publishedNoTplImg.status, 404);

    // Organizer uploads PNG template, replaces with JPEG, updates layout, team accesses image & metadata
    const beforeTemplates = (await Hackathon.findById(eventId).select('+revision'))!.revision;
    const png = createCanvas(1600,1200).toBuffer('image/png');
    const uploadPng = await fetch(base + `${eventPath}/certificate-template`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${owner}`, 'Content-Type': 'image/png', 'X-Template-Name': 'official.png' },
      body: new Uint8Array(png),
    });
    assert.equal(uploadPng.status, 201);
    const pngMeta = (await uploadPng.json()).data;
    assert.equal(pngMeta.width, 1600);
    assert.equal(pngMeta.height, 1200);
    assert.deepEqual(pngMeta.fields.filter((f: { enabled: boolean }) => f.enabled).map((f: { key: string }) => f.key), ['participantName']);
    assert.equal(pngMeta.contentType, 'image/png');

    const jpg = createCanvas(1200,800).toBuffer('image/jpeg');
    const blocked = await req(eventPath+'/certificate-template','POST',{imageBase64:jpg.toString('base64')});
    assert.equal(blocked.statusCode,409);
    const uploadJpg = await req(`${eventPath}/certificate-template`, 'POST', {
      imageBase64: jpg.toString('base64'),
      originalName: 'official.jpg',
    },owner,'application/json',true);
    assert.equal(uploadJpg.statusCode, 201);
    assert.equal(uploadJpg.json.data.contentType, 'image/jpeg');
    assert.equal(uploadJpg.json.data.width, 1200);
    assert.equal(uploadJpg.json.data.height, 800);

    assert.equal((await req(eventPath+'/certificate-template/layout','PATCH',{fields:pngMeta.fields})).statusCode,409);
    const teamImg = await fetch(base + '/api/team/certificate-template/image', { headers: { Authorization: `Bearer ${teamToken}` } });
    assert.equal(teamImg.status, 200);
    assert.equal(teamImg.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await teamImg.arrayBuffer()), jpg);

    const ink = createCanvas(240,60);
    const pen = ink.getContext('2d');
    pen.fillStyle='#1D4ED8';
    pen.fillRect(10,15,220,30);
    const signature = {key:'signature1',enabled:true,xPercent:25,yPercent:80,widthPercent:20,heightPercent:10,
      imageData:ink.toDataURL('image/png')};
    const hidden = {...signature,key:'signature2',xPercent:75,enabled:false};
    const save = (signatures: unknown[]) => req(eventPath+'/certificate-template/layout','PATCH',
      {confirmation:'Cert Event',fields:pngMeta.fields,signatures});
    for (const invalid of [
      [signature,hidden,signature], [signature,signature], [{...signature,key:'signature3'}],
      [{...signature,imageData:'data:image/png;base64,'+jpg.toString('base64')}],
      [{...signature,imageData:'data:image/png;base64,'+Buffer.alloc(500*1024+1).toString('base64')}],
      [signature,{...hidden,imageData:signature.imageData.slice(0,64)}],
    ]) assert.equal((await save(invalid)).statusCode,400);
    const countFiles=()=>mongoose.connection.collection('certificateTemplates.files').countDocuments();
    const stale=await req(eventPath+'/certificate-template/layout','PATCH',{
      layoutVersion:pngMeta.layoutVersion,fields:pngMeta.fields,signatures:[signature]});
    assert.equal(stale.statusCode,409);
    assert.equal(await countFiles(),1);
    async function checkInk(bytes:ArrayBuffer) {
      const ctx=createCanvas(1200,800).getContext('2d');
      ctx.drawImage(await loadImage(Buffer.from(bytes)),0,0);
      assert.deepEqual([...ctx.getImageData(300,640,1,1).data],[29,78,216,255]);
      assert.equal(ctx.getImageData(900,640,1,1).data[2],0,'Hidden ink remains private');
      assert.equal(ctx.getImageData(300,660,1,1).data[2],0,'Ink retains its source aspect ratio');
    }

    const updatedLayout = await req(`${eventPath}/certificate-template/layout`, 'PATCH', {
      confirmation:"Cert Event", signatures:[signature,hidden], fields: [
        { key: 'participantName', enabled: true, xPercent: 50, yPercent: 45, fontSize: 60, fontFamily: 'serif', color: '#111111', align: 'center', fontWeight: 'bold' },
        { key: 'teamName', enabled: true, xPercent: 50, yPercent: 60, fontSize: 32, color: '#222222', align: 'center', fontWeight: 'normal' },
        { key: 'problemStatement', enabled: true, xPercent: 50, yPercent: 68, fontSize: 24, color: '#222222', align: 'center', fontWeight: 'normal' },
      ],
    });
    assert.equal(updatedLayout.statusCode, 200);
    assert.equal(updatedLayout.json.data.fields.length, 3);
    const stored=(await Hackathon.findById(eventId).lean())!.certificateTemplate!.signatures!;
    assert.equal(stored.length,2);
    assert.ok(stored[0]?.fileId && !('imageData' in stored[0]));
    assert.equal(stored[0].heightPercent,7.5);
    const config=(await req(eventPath+'/certificates')).json.data.config;
    assert.equal(config.signatures[0].imageData,signature.imageData);
    assert.equal(config.signatures[1].enabled,false);
    assert.equal(updatedLayout.json.data.fields[0].fontFamily, 'serif');

    const orgImg = await fetch(base + `${eventPath}/certificate-template/image`, { headers: { Authorization: `Bearer ${owner}` } });
    assert.equal(orgImg.status, 200);
    assert.equal(orgImg.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await orgImg.arrayBuffer()), jpg);

    const teamScorecardWithTpl = await req('/api/team/scorecard', 'GET', undefined, teamToken);
    assert.equal(teamScorecardWithTpl.statusCode, 200);
    assert.equal(teamScorecardWithTpl.json.data.certificateTemplate.width, 1200);
    assert.deepEqual(teamScorecardWithTpl.json.data.certificateTemplate.fields, updatedLayout.json.data.fields);

    const recipients = teamScorecardWithTpl.json.data.certificateTemplate.recipients;
    assert.deepEqual(recipients.map((item: { name: string }) => item.name), ['Pat', 'Sam']);
    assert.notEqual(recipients[0].id, recipients[1].id);
    const live = await packet();
    assert.equal(live.released,true);
    assert.equal(live.config.signatures,undefined);
    const issuedPng=await fetch(base+'/api/team/certificates/'+recipients[0].id+'/png',
      {headers:{Authorization:'Bearer '+teamToken}});
    assert.equal(issuedPng.status,200);
    await checkInk(await issuedPng.arrayBuffer());
    assert.ok(live.releasedAt);
    assert.deepEqual(live.members.map(({name,certificateId}:{name:string;certificateId:string})=>({name,id:certificateId})),
      recipients.map(({name,id}:{name:string;id:string})=>({name,id})));
    assert.equal(live.config.fields[0].id,'participantName');
    assert.equal(live.config.fields[0].label,'Participant Name');
    const certificates = eventPath + '/certificates';
    const preview = await fetch(base + certificates + '/preview', {
      method:'POST', headers:{Authorization:'Bearer ' + owner,'Content-Type':'application/json'},
      body:JSON.stringify({id:recipients[0].id, fields:live.config.fields, format:'pdf'}),
    });
    assert.equal(preview.status,200);
    const proof = await PDFDocument.load(await preview.arrayBuffer());
    assert.ok(proof.getSubject()?.endsWith('/verify/' + recipients[0].id));
    const batch = await req(certificates + '/batch', 'POST', {});
    assert.equal(batch.statusCode,202);
    let job = batch.json.data;
    for (let attempt=0; job.state==='running' && attempt<100; attempt++) {
      await new Promise(resolve=>setTimeout(resolve,100));
      job = (await req(certificates + '/batch')).json.data;
    }
    assert.equal(job.state,'ready');
    assert.equal(job.completed,job.total);
    const zip = await fetch(base + certificates + '/batch?download=1', {headers:{Authorization:'Bearer ' + owner}});
    assert.equal(zip.status,200);
    const batchPdfs = Object.values(unzipSync(new Uint8Array(await zip.arrayBuffer())));
    assert.equal(batchPdfs.length,job.total);
    for (const doc of [proof,...await Promise.all(batchPdfs.map(bytes=>PDFDocument.load(bytes)))]) {
      const objects=doc.getPage(0).node.Resources()!.lookup(PDFName.of('XObject'));
      assert.ok(objects && 'keys' in objects && 'lookup' in objects);
      const embedded=objects.lookup(objects.keys()[0]!,PDFRawStream);
      const rgb=inflateSync(embedded.getContents());
      const pixel=(x:number,y:number)=>[...rgb.subarray(3*(y*1200+x),3*(y*1200+x+1))];
      assert.deepEqual(pixel(300,640),[29,78,216]);
      assert.deepEqual(pixel(900,640),[0,0,0]);
    }
    const verify = '/api/team/verify/' + recipients[1].id;
    assert.equal((await req('/api/team/verify/invalid','GET',undefined,'')).statusCode,404);
    const otherToken=signToken({role:'team',sub:noMembers.json.data[0].id,teamId:noMembers.json.data[0].id});
    assert.equal((await req('/api/team/certificates/'+recipients[0].id+'/png','GET',undefined,otherToken)).statusCode,404);
    assert.equal((await req(verify, 'GET', undefined, '')).json.data.participant, 'Sam');
    const pdf='/api/team/certificates/'+recipients[0].id+'/pdf';
    const download=await fetch(base+pdf,{headers:{Authorization:'Bearer '+teamToken}});
    assert.equal(download.status,200);
    assert.match(download.headers.get('content-type')??'',/application\/pdf/);
    assert.match(download.headers.get('content-disposition')??'',/\.pdf/);
    assert.equal(Buffer.from(await download.arrayBuffer()).subarray(0,5).toString(),'%PDF-');
    assert.equal((await req(eventPath + '/certificate-release', 'PATCH', { released: false })).statusCode, 200);
    assert.equal((await req(verify, 'GET', undefined, '')).statusCode, 404);
    assert.equal((await req('/api/team/scorecard', 'GET', undefined, teamToken)).json.data.certificateTemplate, null);
    assert.deepEqual((await packet()).members,[]);
    assert.equal((await packet()).releasedAt,null);
    assert.equal((await req(pdf,'GET',undefined,teamToken)).statusCode,403);
    assert.equal((await req('/api/team/scorecard','GET',undefined,teamToken)).json.data.certificateStatus.state,'held');
    const other=eventPath+'/teams/'+noMembers.json.data[0].id+'/members';
    const correction={confirmation:'Without Names',name:'Without Names',participants:[{fullName:'Nair, Priya'}]};
    assert.equal((await req(other,'PATCH',correction)).statusCode,200);
    await req(eventPath + '/certificate-release', 'PATCH', { released: true });
    const otherStatus=async()=> (await req('/api/team/scorecard','GET',undefined,otherToken)).json.data;
    assert.equal((await otherStatus()).certificateStatus.state,'correction');
    const existing=(await req(eventPath+'/teams')).json.data.find((t:{id:string})=>t.id===noMembers.json.data[0].id).participants[0];
    assert.equal((await req(other,'PATCH',{...correction,participants:[{...existing,confirmedName:true}]})).statusCode,200);
    assert.equal((await otherStatus()).certificateTemplate.recipients[0].name,'Nair, Priya');
    await req(eventPath+'/certificate-release','PATCH',{released:true,requireEvaluation:true});
    assert.equal((await otherStatus()).certificateStatus.state,'ineligible');
    await req(eventPath+'/certificate-release','PATCH',{released:true,requireEvaluation:false});
    const modify=eventPath + '/teams/' + teamId + '/members';
    assert.equal((await req(modify,'PATCH',{members:['Pat','Samuel']})).statusCode,409);
    assert.equal((await req(modify,'PATCH',{confirmation:'Builders',members:['Pat','Samuel']})).statusCode,200);
    assert.equal((await req(verify, 'GET', undefined, '')).statusCode, 404);

    const signed = await fetch(base+'/api/team/certificate-template/image',{headers:{Authorization:'Bearer '+teamToken}});
    assert.equal(signed.headers.get('content-type'),'image/png');
    await checkInk(await signed.arrayBuffer());

    await TeamReport.deleteOne({teamId});
    const pending=(await req('/api/team/scorecard','GET',undefined,teamToken)).json.data;
    assert.equal(pending.reportPending,true);
    assert.deepEqual(pending.certificateTemplate.recipients.map((r:{name:string})=>r.name),['Pat','Samuel']);
    // Delete template resets to null
    const deleted = await req(`${eventPath}/certificate-template`, 'DELETE');
    assert.equal(deleted.statusCode, 200);
    assert.equal(await countFiles(),0);
    assert.equal(deleted.json.data.certificateTemplate, null);
    assert.equal((await Hackathon.findById(eventId).select('+revision'))!.revision, beforeTemplates + 11);
    const scorecardAfterDelete = await req('/api/team/scorecard', 'GET', undefined, teamToken);
    assert.equal(scorecardAfterDelete.json.data.certificateTemplate, null);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
});

test('withdrawn and ineligible participants never receive fallback certificates', () => {
  const team = { _id: 'team', name: 'Test', leaderName: 'Former',
    participants: [{ fullName: 'Former', status: 'withdrawn', isEligible: true }, { fullName: 'Guest', status: 'active', isEligible: false }] };
  assert.deepEqual(certificateRecipients(team, 'template'), []);
});

import { createCanvas, loadImage } from '@napi-rs/canvas';
import { fit, renderer, outsideSubset, family } from '../src/services/renderCertificate.js';
import { defaultCertificateFields, printWarning, certificateFonts } from '../../packages/shared/src/constants.js';
import { PDFDocument, PDFName, PDFRawStream } from 'pdf-lib';
import { inflateSync } from 'node:zlib';
import { unzipSync } from 'fflate';

test('every studio font supports server preflight and rendering',async()=>{
  const field=defaultCertificateFields().find(f=>f.enabled)!;
  const widths=new Set<number>();
  const ctx=createCanvas(800,200).getContext('2d');
  for(const fontFamily of Object.values(certificateFonts).flat()){
    const selected={...field,fontFamily,italic:true};
    assert.deepEqual(outsideSubset(selected,[{id:'latin',name:'Ada'}]),[]);
    const face=await family(selected);
    assert.ok(face);
    widths.add(fit(ctx,selected,'Certificate Studio',800,200,face).width);
  }
  assert.equal(widths.size,Object.values(certificateFonts).flat().length);
});

test('print warning, actual ink fit and original PDF/PNG geometry',async()=>{
  assert.equal(printWarning(800,553),true);
  assert.equal(printWarning(1200,1800),false);
  const canvas=createCanvas(800,553);
  const field=defaultCertificateFields(800).find(f=>f.enabled)!;
  assert.deepEqual(outsideSubset({...field,fontFamily:'Lora'}, [
    {id:'latin',name:'Zoë Müller'}, {id:'bengali',name:'রুদ্র'}, {id:'han',name:'林明'},
  ]), ['bengali','han']);
  for(const name of ['Jo','Ananya Roy','Zoë Müller','A'.repeat(45)]) {
    const layout=fit(canvas.getContext('2d'),field,name,320,60,'sans-serif');
    assert.ok(layout.ok && layout.width<=320 && layout.height<=60 && layout.width>0);
  }
  const title=fit(canvas.getContext('2d'),{...field,titlecase:true},"o'NEIL-smITH",320,60,'sans-serif');
  assert.equal(title.runs[0]?.line, "O'Neil-Smith");
  const draw=await renderer({image:canvas.toBuffer('image/png'),origin:'https://example.test',fields:[field]});
  const row={name:'Ananya',id:'abc',team:'One',teamId:'t',code:'T',values:{participantName:'Ananya',date:'',teamName:'',eventName:'',projectTitle:'',problemStatement:'',track:'',verificationId:'abc',rank:'',award:'Participation'}};
  const tiny=fit(canvas.getContext('2d'),{...field,minFontSize:20,maxFontSize:25},'Longname'.repeat(8),40,26,'sans-serif');
  assert.equal(tiny.warning,true);
  const png=await loadImage((await draw(row)).bytes);
  assert.deepEqual([png.width,png.height],[800,553]);
  const page=(await PDFDocument.load((await draw(row,true)).bytes)).getPage(0);
  assert.equal(page.getWidth(),192);
  assert.equal(page.getHeight(),132.72);
});
