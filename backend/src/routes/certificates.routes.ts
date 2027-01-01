import type { Signature } from '../../../packages/shared/src/certificateLayout.js';
import { previewSignatures, readSignatures, signaturesSchema } from '../services/signature.service.js';
import { frontendOrigin } from '../config/origins.js';
import { Router, raw } from 'express';
import { pipeline } from 'node:stream/promises';
import { buffer } from 'node:stream/consumers';
import mongoose from 'mongoose';
import { z } from 'zod';
import { Hackathon } from '../models/Hackathon.js';
import { Team, activeNames, legacyParticipants } from '../models/Team.js';
import { withTransaction } from '../config/db.js';
import { ApiError, objectId } from '../middleware/auth.js';
import { CERTIFICATE_BUCKET, certificateFieldsSchema, serializeTemplateMetadata } from '../services/certificate.service.js';
import { randomUUID } from 'node:crypto';
import { certificateFonts } from '../../../packages/shared/src/constants.js';
import { bundledFile, register, renderer, checkNames, outsideSubset } from '../services/renderCertificate.js';
import { archives, batches, startBatch } from '../services/certificateBatch.js';
import { type EventDoc, customFonts, issues, released, roster, validName } from '../services/issuance.service.js';

const router = Router({ mergeParams: true });
async function artwork(event: EventDoc, preview?: Signature[]) {
  const t = event.certificateTemplate;
  if (!t) throw new ApiError(409, 'Upload a template first.');
  const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db!, { bucketName: CERTIFICATE_BUCKET });
  const font = await customFonts().findOne({ _id: String(event._id) }, { promoteBuffers: true });
  return {
    signatures: preview ? await previewSignatures(preview,t) : await readSignatures(t.signatures?.filter(s=>s.enabled)),
    image: await buffer(bucket.openDownloadStream(t.fileId)),
    fields: certificateFieldsSchema.parse(t.fields.map((f) => f.toObject())),
    origin: (process.env.CERTIFICATE_PUBLIC_ORIGIN?.trim() || frontendOrigin).replace(/\/$/, ''),
    custom: font?.data,
  };
}

router.use(async (req, res, next) => {
  const event = await Hackathon.findOne({
    _id: objectId.parse(Reflect.get(req.params, 'id')),
    organizerId: req.auth!.sub,
  }).select('+revision');
  if (!event) throw new ApiError(404, 'Event not found');
  res.locals.event = event;
  next();
});
router.get('/', async (_, res) => {
  const e: EventDoc = res.locals.event;
  const id = String(e._id);
  const [{ flags, rows, teams }, font, issued] = await Promise.all([
    roster(e),
    customFonts().findOne({ _id: id }, { projection: { name: 1, version: 1 } }),
    issues().findOne({ eventId: id }, { projection: { _id: 1 } }),
  ]);
  const config = serializeTemplateMetadata(e.certificateTemplate);
  const signatures = await readSignatures(e.certificateTemplate?.signatures);
  const rosterTeams = teams.map(t => ({ id:t.id, name:t.name, teamCode:t.teamCode, members:activeNames(t) }));
  res.json({
    success: true,
    data: {
      flags,
      rows: rows.map(({ id, name, teamId, team, code, values }) => ({ id, name, teamId, team, code, values })),
      teams: rosterTeams, missingMembers: rosterTeams.filter(t => !t.members.length).length,
      config: signatures.length ? {...config, signatures} : config, isReleased: released(e), releasedAt: e.releasedAt ?? null,
      font: font?.name, fontVersion: font?.version,
      layoutSaved: !!e.certificateTemplate?.layoutSavedAt,
      issued: !!issued,
      released: released(e),
    },
  });
});
router.post('/font', raw({ type: 'application/octet-stream', limit: '5mb' }), async (req, res) => {
  const e: EventDoc = res.locals.event;
  const name = req.get('X-Template-Name') ?? '';
  if (!Buffer.isBuffer(req.body) || !/\.(ttf|otf|woff2)$/i.test(name))
    throw new ApiError(400, 'Choose a TTF, OTF or WOFF2 font.');
  try {
    await register(req.body);
  } catch {
    throw new ApiError(400, 'This font could not be loaded.');
  }
  await withTransaction(async session=>{
    const current=await Hackathon.findOneAndUpdate({_id:e._id,revision:e.revision},{$inc:{revision:1}},{session});
    if(!current) throw new ApiError(409,'Refresh the studio before replacing the font.');
    if(current.certificateTemplate?.fields.some(f=>f.enabled && f.fontFamily==='Custom') &&
       await issues().findOne({eventId:String(e._id)},{session}))
      throw new ApiError(409,'Reissue with a built-in font before replacing an issued typeface.');
    await customFonts().updateOne({ _id: String(e._id) }, { $set: { name, data: req.body, version: randomUUID() } }, { upsert: true,session });
  });
  res.json({ success: true, data: { name } });
});
router.get('/typeface/:name', async (req,res) => sendTypeface(req,res,res.locals.event));
export async function sendTypeface(req: import('express').Request, res: import('express').Response, event: EventDoc) {
  const name = req.params.name;
  if (name === 'Custom') {
    const font = await customFonts().findOne({_id:String(event._id)}, {promoteBuffers:true});
    if (!font) throw new ApiError(404,'Upload a custom font first.');
    res.set('Cache-Control','private, no-store').type('application/octet-stream').send(font.data);
    return;
  }
  const face = Object.values(certificateFonts).flat().find(n=>n===name)?.toLowerCase().replaceAll(' ','-');
  if (!face) throw new ApiError(404, 'Unknown typeface.');
  const weight = z.enum(['400','500','600','700']).default('400').parse(req.query.weight);
  try {
    const { path, variant } = bundledFile(face, weight, req.query.italic === '1');
    res.set('Cache-Control','private, max-age=86400').set('X-Font-Variant',variant).sendFile(path);
  } catch {
    throw new ApiError(503,'This typeface is unavailable. Select another font.');
  }
}

router.get('/preflight', async (_,res)=>{
  const event:EventDoc=res.locals.event;
  const template=event.certificateTemplate;
  if (!template) throw new ApiError(409,'Upload a template first.');
  const fields=certificateFieldsSchema.parse(template.fields.map(f=>f.toObject()));
  const name=fields.find(f=>f.key==='participantName' && f.enabled);
  const font=await customFonts().findOne({_id:String(event._id)}, {promoteBuffers:true});
  const missing=fields.filter(f=>f.enabled && f.fontFamily==='Custom' && !font).map(f=>f.key);
  const {rows}=await roster(event);
  const overflow=name && !missing.includes(name.key) ? await checkNames(name,template.width,template.height,rows,font?.data) : [];
  const glyphReview = name ? outsideSubset(name, rows) : [];
  res.json({success:true,data:{overflow,missing,glyphReview}});
});

router.post('/preview', async (req, res) => {
  const event: EventDoc = res.locals.event;
  const body = z.object({ id: z.string(), fields: certificateFieldsSchema, signatures: signaturesSchema.optional(), format: z.enum(['png','pdf']).default('png') }).parse(req.body);
  const teamId = objectId.parse(body.id.split('-')[0]);
  const { rows } = await roster(event, null, teamId);
  const row = rows.find((r) => r.id === body.id);
  if (!row) throw new ApiError(409, 'Select an eligible participant.');
  const art = await artwork(event,body.signatures);
  if (!art.custom && body.fields.some(f => f.enabled && f.fontFamily === 'Custom'))
    throw new ApiError(409, 'Upload the selected custom font before previewing.');
  const draw = await renderer({ ...art, fields: body.fields });
  const { bytes, warnings } = await draw(row, body.format === 'pdf');
  res
    .set('Access-Control-Expose-Headers', 'X-Fit-Warning')
    .set('X-Fit-Warning', warnings.join(' '))
    .type(body.format)
    .send(bytes);
});

export async function sendFile(
  event: EventDoc,
  id: string,
  format: string,
  res: import('express').Response,
  teamId?: string,
) {
  if (!released(event)) throw new ApiError(403, 'Certificates have not been released.');
  const {rows,byId}=await roster(event,null,teamId);
  const row = rows.find(r=>r.id===id);
  if (!row || (teamId && row.teamId !== teamId) || byId.get(id)?.teamId!==row.teamId || !['png', 'pdf'].includes(format)) throw new ApiError(404, 'Certificate unavailable');
  if(row.name && !event.certificateTemplate?.fields.some(f=>f.key==='participantName' && f.enabled))
    throw new ApiError(409,'The organizer needs to enable participant names in this layout.');
  const draw = await renderer(await artwork(event));
  res.attachment('certificate-'+id+'.'+format).type(format).send((await draw(row, format === 'pdf')).bytes);
}
router.get('/download/:id/:format', async (req, res) =>
  sendFile(res.locals.event, req.params.id, req.params.format, res),
);

router.post('/reissue', async (req, res) => {
  const { id, name } = z
    .object({ id: z.string(), name: z.string().trim().max(160).refine(validName) })
    .parse(req.body);
  const prior: EventDoc = res.locals.event;
  const result = await withTransaction(async (session) => {
    const event = await Hackathon.findOneAndUpdate(
      { _id: prior._id, revision: prior.revision },
      { $inc: { revision: 1 } },
      { session },
    );
    if (!event || !released(event)) throw new ApiError(409, 'Refresh and check certificate release.');
    const row = (await roster(event, session)).rows.find((r) => r.id === id);
    if (!row || !row.name) throw new ApiError(404, 'Member not found');
    const team = await Team.findById(row.teamId).session(session).orFail();
    if(!team.participants?.length) team.set('participants',legacyParticipants(team));
    const person = team.participants?.find((p) => p.fullName === row.name);
    if (
      team.participants?.some((p) => p !== person && p.fullName.toLowerCase() === name.toLowerCase()) ||
      team.members?.some((n) => n !== row.name && n.toLowerCase() === name.toLowerCase())
    )
      throw new ApiError(409, 'Name already present');
    if (person) person.fullName = name;
    if (team.members) team.members = team.members.map((n) => (n === row.name ? name : n));
    if (team.leaderName === row.name) team.leaderName = name;
    await team.save({ session });
    const next = (await roster(event, session, row.teamId)).rows.find((r) => r.name === name);
    if (!next) throw new ApiError(409, 'Check member eligibility');
    const now = new Date();
    await issues().updateOne(
      { _id: next.id },
      {
        $set: { reissuedAt: now, name, values:next.values, ...(next.memberId?{memberId:next.memberId}:{}), eventId: String(event._id), teamId: row.teamId },
        $setOnInsert: { issuedAt: now },
      },
      { upsert: true, session },
    );
    await mongoose.connection
      .collection('rosterAudit')
      .insertOne(
        {
          eventId: String(event._id),
          actor: req.auth!.sub,
          action: 'certificate-reissue',
          at: now,
          previous: id,
          next: next.id,
          oldName: row.name,
          name,
          teamId: row.teamId,
        },
        { session },
      );
    return next;
  });
  res.json({ success: true, data: result });
});
router.post('/batch', async (_, res) => {
  const e: EventDoc = res.locals.event;
  if (e.status!=='published'|| !e.certificateTemplate) throw new ApiError(409, 'Publish results and upload a template first.');
  const { rows } = await roster(e);
  if (!rows.length) throw new ApiError(409, 'No eligible participants');
  if(rows.some(r=>r.name) && !e.certificateTemplate.fields.some(f=>f.key==='participantName' && f.enabled))
    throw new ApiError(409,'Enable Participant Name to generate individual certificates.');
  const job = await startBatch(String(e._id), e.revision, { art: await artwork(e), rows });
  res.status(202).json({ success: true, data: job });
});
router.get('/batch', async (req, res) => {
  const e: EventDoc = res.locals.event;
  const job = e.status==='published' && e.certificateTemplate ? await batches().findOne({ _id: String(e._id), revision: e.revision }) : null;
  if (req.query.download) {
    if (!job?.file || job.state !== 'ready') throw new ApiError(409, 'Generate a current archive.');
    res.type('zip');
    await pipeline(archives().openDownloadStream(job.file), res);
  } else res.json({ success: true, data: job });
});
router.use(() => { throw new ApiError(404, 'Certificate route not found'); });
export default router;
