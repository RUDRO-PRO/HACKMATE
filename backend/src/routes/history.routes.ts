import { Router, json } from 'express';
import mongoose from 'mongoose';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { Hackathon } from '../models/Hackathon.js';
import { Team, activeNames } from '../models/Team.js';
import { Evaluation } from '../models/Evaluation.js';
import { Judge } from '../models/Judge.js';
import { TeamReport } from '../models/TeamReport.js';
import { MentorNote } from '../models/MentorNote.js';
import { ApiError, jwtSecret, objectId } from '../middleware/auth.js';
import { withTransaction } from '../config/db.js';
import { issue } from '../services/issuance.service.js';

const router = Router();
const OID = mongoose.Types.ObjectId;
const { EJSON } = mongoose.mongo.BSON;
const models = [Team, Judge, Evaluation, MentorNote, TeamReport];
const tables = models.map((m) => m.collection.name);
const auditTables = ['scoreHistory', 'rosterAudit', 'certificateIssues', 'restoredCertificateHistory'];
const buckets = ['judgeAudio', 'certificateTemplates'];
const envelope = z
  .object({
    format: z.literal('HackMate'),
    version: z.literal(1),
    createdAt: z.iso.datetime(),
    nonce: z.base64(),
    tag: z.base64(),
    data: z.base64(),
  })
  .strict();
const db = () => mongoose.connection.db!;
const key = (owner: string) =>
  createHash('sha256')
    .update('hackmate/backup/v1/' + owner + ':' + (process.env.TEAM_CREDENTIALS_KEY ?? jwtSecret()))
    .digest();
type Row = mongoose.mongo.Document;
type Snapshot = { event: Row; records: Record<string, Row[]> };

router.get('/history', async (req, res) => {
  const events = await Hackathon.find({ organizerId: req.auth!.sub, archivedAt: { $ne: null } }).sort({
    archivedAt: -1,
  });
  const counts=new Map<string,{teams:number;participants:number}>();
  for await(const team of Team.find({hackathonId:{$in:events.map(e=>e._id)}}).select('hackathonId members leaderName participants').lean().cursor()){
    const id=String(team.hackathonId);
    const count=counts.get(id)??{teams:0,participants:0};
    count.teams++;
    count.participants+=activeNames(team).length;
    counts.set(id,count);
  }
  res.json({
    success: true,
    data: events.map((e) => ({
      id: e.id,
      name: e.name,
      date: e.date,
      archivedAt: e.archivedAt,
      teams: counts.get(e.id)?.teams ?? 0,
      participants: counts.get(e.id)?.participants ?? 0,
      certificates: !e.certificateTemplate ? 'No template' : e.certificatesReleased ? 'Released' : 'Held',
      status: e.status,
      normalizationEnabled: e.normalizationEnabled,
      tieBreakers: e.tieBreakers,
      rounds: e.rounds,
    })),
  });
});
router.post('/hackathons/:id/archive', async (req, res) => {
  const id = objectId.parse(req.params.id);
  const confirmation = z.string().min(1).parse(req.body?.confirmation);
  const actor = req.auth!.sub;
  await withTransaction(async (session) => {
    if (
      await db()
        .collection<Row & { _id: string }>('reportJobs')
        .findOne({ _id: id, 'status.running': true }, { session })
    )
      throw new ApiError(409, 'Wait for report generation to finish before archiving.');
    const event = await Hackathon.findOneAndUpdate(
      { _id: id, organizerId: actor, status: 'published', archivedAt: null, name: confirmation },
      { $set: { archivedAt: new Date(), autoEmailAt: null }, $inc: { revision: 1 } },
      { session },
    );
    if (!event) throw new ApiError(409, 'Publish results and confirm the exact event name first.');
    await Judge.updateMany({ hackathonId: event._id }, { $inc: { authVersion: 1 } }, { session });
    await db()
      .collection('rosterAudit')
      .insertOne({ eventId: id, actor, action: 'archive-event', at: new Date() }, { session });
  });
  res.json({ success: true, data: { archived: true } });
});

router.get('/hackathons/:id/backup', async (req, res) => {
  const id = objectId.parse(req.params.id),
    owner = req.auth!.sub;
  const snapshot = await withTransaction(async (session) => {
    const hackathonId = new OID(id);
    const event = await db()
      .collection(Hackathon.collection.name)
      .findOne({ _id: hackathonId, organizerId: new OID(owner) }, { session });
    if (!event) throw new ApiError(404, 'Event not found');
    const records: Record<string, Row[]> = {};
    async function collect(name: string, filter: Row) {
      records[name] = await db().collection<Row>(name).find(filter, { session }).toArray();
      return records[name]!;
    }
    for (const name of tables) await collect(name, { hackathonId });
    for (const name of auditTables) await collect(name, { eventId: id });
    await collect('certificateFonts', { _id: id });
    await collect('organizerDrafts', {
      _id: { $in: ['setup', 'staff', 'layout'].map((s) => owner + ':' + id + ':' + s) },
    });
    for (const name of buckets) {
      const files = await collect(
        name + '.files',
        name === 'judgeAudio'
          ? { 'metadata.hackathonId': hackathonId }
          : { _id: { $in: event.certificateTemplate ? [
              event.certificateTemplate.fileId,
              ...(event.certificateTemplate.signatures ?? []).map((s:Row)=>s.fileId),
            ] : [] } },
      );
      await collect(name + '.chunks', { files_id: { $in: files.map((f) => f._id) } });
    }
    return { event, records };
  });
  const createdAt = new Date().toISOString();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(owner), iv);
  cipher.setAAD(Buffer.from(createdAt));
  const data = Buffer.concat([cipher.update(EJSON.stringify(snapshot), 'utf8'), cipher.final()]).toString(
    'base64',
  );
  if (data.length > 127 * 1024 * 1024) throw new ApiError(413, 'Event media exceeds the portable backup limit.');
  res
    .attachment('hackmate-' + id + '.json')
    .json({
      format: 'HackMate',
      version: 1,
      createdAt,
      nonce: iv.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
      data,
    });
});

function decode(body: unknown, owner: string): Snapshot {
  try {
    const doc = envelope.parse(body);
    const decipher = createDecipheriv('aes-256-gcm', key(owner), Buffer.from(doc.nonce, 'base64'));
    decipher.setAAD(Buffer.from(doc.createdAt));
    decipher.setAuthTag(Buffer.from(doc.tag, 'base64'));
    const text = Buffer.concat([decipher.update(doc.data, 'base64'), decipher.final()]).toString('utf8');
    const result = EJSON.parse(text) as Snapshot;
    if (
      String(result.event.organizerId) !== owner ||
      !result.event._id ||
      !tables.every((t) => Array.isArray(result.records[t]))
    )
      throw new Error();
    return result;
  } catch {
    throw new ApiError(
      400,
      'Invalid, modified or incompatible backup. Use the original file and organizer account.',
    );
  }
}

router.post('/restore', json({ limit: '128mb' }), async (req, res) => {
  const owner = req.auth!.sub;
  const { event, records } = decode(req.body, owner);
  const id = new OID(),
    original = String(event._id);
  const ids = new Map<string, mongoose.Types.ObjectId>([[original, id]]);
  for (const table of [...tables, ...buckets.map((b) => b + '.files')]) {
    for (const row of records[table]!) ids.set(String(row._id), new OID());
  }
  const ref = (v: unknown) => {
    const replacement = ids.get(String(v));
    if (!replacement) throw new ApiError(400, 'A backup reference is missing.');
    return replacement;
  };
  const remap = (s: string) =>
    s.replace(/(?<![a-f0-9])[a-f0-9]{24}(?![a-f0-9])/gi, (v) => ids.get(v)?.toHexString() ?? v);
  event._id = id;
  event.name = event.name + ' (restored)';
  event.archivedAt = null;
  event.autoEmailAt = null;
  event.createdAt = event.updatedAt = new Date();
  if (event.certificateTemplate) {
    event.certificateTemplate.fileId = ref(event.certificateTemplate.fileId);
    for (const slot of event.certificateTemplate.signatures ?? []) slot.fileId = ref(slot.fileId);
  }
  await new Hackathon(event).validate();
  for (const table of tables) {
    for (const [index, row] of records[table]!.entries()) {
      row._id = ref(row._id);
      row.hackathonId = id;
      for (const field of ['teamId', 'judgeId', 'mentorId']) if (row[field]) row[field] = ref(row[field]);
      if (table === Team.collection.name) {
        row.teamCode = 'REST-' + id.toHexString().slice(-10).toUpperCase() + '-T' + (index + 1);
        delete row.importKey;
      }
      if (row.assignedTeams) row.assignedTeams = row.assignedTeams.map((v: string) => String(ref(v)));
      if (row.voiceAudioUrl) row.voiceAudioUrl = remap(row.voiceAudioUrl);
      if (row.clientSubmissionId) row.clientSubmissionId = remap(row.clientSubmissionId);
      if (row.aiFeedback) row.aiFeedback = remap(row.aiFeedback);
      delete row.emailClaimUntil;
    }
  }
  for (const name of buckets) {
    for (const file of records[name + '.files']!) {
      file._id = ref(file._id);
      file.metadata.hackathonId = id;
      if (file.metadata.ownerId) file.metadata.ownerId = ref(file.metadata.ownerId);
      if (file.metadata.uploadKey) file.metadata.uploadKey = remap(file.metadata.uploadKey);
    }
    for (const chunk of records[name + '.chunks']!) {
      chunk._id = new OID();
      chunk.files_id = ref(chunk.files_id);
    }
  }
  for (const font of records.certificateFonts!) font._id = String(id);
  for (const draft of records.organizerDrafts!) {
    draft._id = remap(draft._id);
    draft.value = remap(draft.value);
  }
  for (const table of ['scoreHistory', 'rosterAudit']) {
    for (const row of records[table]!) {
      row._id = table === 'scoreHistory' ? remap(row._id) : new OID();
      row.eventId = String(id);
      if (row.teamId) row.teamId = remap(String(row.teamId));
      if (row.actor) row.actor = remap(String(row.actor));
      if (row.staffId) row.staffId = remap(String(row.staffId));
      for (const item of [row.previous, row.next]) {
        if (item && typeof item === 'object') {
          if (item.teamId) item.teamId = ref(item.teamId);
          if (item.voiceAudioUrl) item.voiceAudioUrl = remap(item.voiceAudioUrl);
        }
      }
    }
  }
  // Preserve historical issuance evidence without allowing restored IDs to replace originals.
  const history = records.certificateIssues!.map((row) => ({
    ...row,
    originalId: row._id,
    _id: new OID(),
    eventId: String(id),
    teamId: String(ref(row.teamId)),
  }));
  delete records.certificateIssues;
  for (const record of records.restoredCertificateHistory!) {
    record._id = new OID();
    record.eventId = String(id);
    record.teamId = String(ref(record.teamId));
  }
  await withTransaction(async (session) => {
    await db().collection(Hackathon.collection.name).insertOne(event, { session });
    for (const [name, rows] of Object.entries(records))
      if (rows.length) await db().collection(name).insertMany(rows, { session });
    if (history.length) await db().collection('restoredCertificateHistory').insertMany(history, { session });
    await db()
      .collection('rosterAudit')
      .insertOne(
        { eventId: String(id), actor: owner, action: 'restore-event', source: original, at: new Date() },
        { session },
      );
    await issue(Hackathon.hydrate(event), session, true);
  });
  res.status(201).json({ success: true, data: { id: String(id), name: event.name } });
});
export default router;
