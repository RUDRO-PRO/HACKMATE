import { transcribeAudioBuffer } from '../services/aiFeedback.service.js';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router, raw } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { POSITIVE_CHIPS, NEGATIVE_CHIPS } from '../../../packages/shared/src/constants.js';
import { withTransaction } from '../config/db.js';
import { ApiError, authenticate, httpUrl, objectId, requireRole, rubricId, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { teamMetadata } from '../../../packages/shared/src/teamMetadata.js';
import { Judge } from '../models/Judge.js';
import { discoverStaff, loginStaff } from '../services/staffAuth.service.js';
import { limitAuth } from './auth.routes.js';
import { getRounds, legacyRubric } from '../services/rounds.service.js';
import { evaluationTotal } from '../services/scoring.service.js';
import { publishFloorUpdate } from '../services/floorEvents.js';
import { MentorNote } from '../models/MentorNote.js';
import { Evaluation } from '../models/Evaluation.js';

const router = Router();
router.post('/discover', limitAuth, discoverStaff);
router.post('/login', limitAuth, loginStaff);
router.use(authenticate, requireRole('judge', 'mentor'));
router.use(async (req, res, next) => {
  if (req.auth?.role !== 'judge' && req.auth?.role !== 'mentor') throw new ApiError(403, 'Forbidden');
  const access = await Judge.findOne({ _id: req.auth.sub, hackathonId: req.auth.hackathonId, verified: true, revokedAt: null, $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, req.auth.staffVersion ?? 0] }, ...(req.auth.role === 'mentor' ? { role: 'mentor' } : { role: { $ne: 'mentor' } }) });
  if (!access) {
    res.set('X-Session-Invalid','1').set('Access-Control-Expose-Headers','X-Session-Invalid');
    throw new ApiError(403, 'Verified judge access required');
  }
  res.locals.access = access;
  const { assignedTeams, assignedRounds } = access;
  res.locals.scope = {
    ...(assignedTeams.length ? { teamId: { $in: assignedTeams } } : {}),
    ...(assignedRounds.length ? { roundNumber: { $in: assignedRounds } } : {}),
  };
  if (req.query.roundNumber && assignedRounds.length && !assignedRounds.includes(Number(req.query.roundNumber))) throw new ApiError(403, 'Round not assigned');
  next();
});
router.get('/session',(_req,res)=>res.json({success:true,data:{authVersion:res.locals.access.authVersion??0}}));

function detectAudioFormat(value: Buffer, headerType: string | undefined): { ext: string; contentType: string } | null {
  const normalized = String(headerType ?? '').split(';')[0]!.trim().toLowerCase();
  if (value.length >= 4 && value[0] === 0x1a && value[1] === 0x45 && value[2] === 0xdf && value[3] === 0xa3) {
    if (normalized && normalized !== 'audio/webm') return null;
    return { ext: 'webm', contentType: 'audio/webm' };
  }
  if (value.length >= 4 && value.toString('ascii', 0, 4) === 'OggS') {
    if (normalized && normalized !== 'audio/ogg') return null;
    return { ext: 'ogg', contentType: 'audio/ogg' };
  }
  if (value.length >= 12 && value.toString('ascii', 4, 8) === 'ftyp') {
    if (normalized && !['audio/mp4', 'audio/x-m4a'].includes(normalized)) return null;
    return { ext: 'm4a', contentType: normalized === 'audio/x-m4a' ? 'audio/x-m4a' : 'audio/mp4' };
  }
  return null;
}

router.post('/transcribe', raw({ type: ['audio/mp4', 'audio/x-m4a', 'audio/webm', 'audio/ogg'], limit: '8mb' }), async (req, res) => {
  const { body } = validateRequest(req, z.instanceof(Buffer));
  const format = detectAudioFormat(body, req.headers['content-type']);
  if (!format) throw new ApiError(400, 'A valid MP4, M4A, WebM, or Ogg audio file is required');
  if (req.auth?.role !== 'judge' && req.auth?.role !== 'mentor') throw new ApiError(403, 'Forbidden');
  if (!await Hackathon.exists({ _id: req.auth.hackathonId, status: 'live' })) throw new ApiError(409, 'Hackathon is not live');
  try { res.json({ success: true, data: { text: await transcribeAudioBuffer(body, format.contentType) } }); }
  catch (error) { throw new ApiError(503, error instanceof Error ? error.message : 'Transcription unavailable'); }
});

router.post('/audio', raw({ type: ['audio/mp4', 'audio/x-m4a', 'audio/webm', 'audio/ogg'], limit: '8mb' }), async (req, res) => {
  const { body } = validateRequest(req, z.instanceof(Buffer).refine((value) => value.length >= 4, 'An audio file is required'));
  const format = detectAudioFormat(body, req.headers['content-type']);
  if (!format) throw new ApiError(400, 'A valid MP4, M4A, WebM, or Ogg audio file is required');
  const uploadKey = z.string().regex(/^[a-f0-9]{24}-\d{13}$/).parse(req.headers['x-upload-key']);
  if (req.auth?.role !== 'judge') throw new ApiError(403, 'Forbidden');
  const db = mongoose.connection.db;
  if (!db) throw new ApiError(503, 'Audio storage unavailable');
  const hackathonId = new mongoose.Types.ObjectId(req.auth.hackathonId);
  const ownerId = new mongoose.Types.ObjectId(req.auth.sub);
  const live = await Hackathon.findOne({ _id: hackathonId, status: 'live', finalizedAt: null });
  if (!live || live.closedRounds.includes(live.activeRound)) throw new ApiError(409, 'Round is not live');
  if (res.locals.access.assignedRounds.length && !res.locals.access.assignedRounds.includes(live.activeRound)) throw new ApiError(403, 'Round not assigned');
  if (res.locals.access.assignedTeams.length && !res.locals.access.assignedTeams.includes(uploadKey.slice(0,24))) throw new ApiError(403, 'Team not assigned');
  if (!await Team.exists({ _id: uploadKey.slice(0, 24), hackathonId })) throw new ApiError(400, 'Team is not in this hackathon');
  const bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: 'judgeAudio' });
  const existing = await bucket.find({ 'metadata.ownerId': ownerId, 'metadata.uploadKey': uploadKey }).next();
  if (existing) {
    res.json({ success: true, data: { path: `/api/judge/audio/${existing._id.toString()}` } });
    return;
  }
  const upload = bucket.openUploadStream(`${uploadKey}.${format.ext}`, { metadata: { ownerId, hackathonId, uploadKey, contentType: format.contentType } });
  try { await pipeline(Readable.from(body), upload); }
  catch (error) {
    await upload.abort().catch(() => undefined);
    if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
      const duplicate = await bucket.find({ 'metadata.ownerId': ownerId, 'metadata.uploadKey': uploadKey }).next();
      if (duplicate) { res.json({ success: true, data: { path: `/api/judge/audio/${duplicate._id.toString()}` } }); return; }
    }
    throw error;
  }
  res.status(201).json({ success: true, data: { path: `/api/judge/audio/${upload.id.toString()}` } });
});

router.get('/audio/:id', async (req, res, next) => {
  const { params } = validateRequest(req, z.object({}).strict(), z.object({ id: objectId }).strict());
  if (req.auth?.role !== 'judge') throw new ApiError(403, 'Forbidden');
  const db = mongoose.connection.db;
  if (!db) throw new ApiError(503, 'Audio storage unavailable');
  const bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: 'judgeAudio' });
  const file = await bucket.find({ _id: new mongoose.Types.ObjectId(params.id), 'metadata.ownerId': new mongoose.Types.ObjectId(req.auth.sub), 'metadata.hackathonId': new mongoose.Types.ObjectId(req.auth.hackathonId) }).next();
  if (!file) throw new ApiError(404, 'Audio not found');
  if (res.locals.access.assignedTeams.length && !res.locals.access.assignedTeams.includes(String(file.metadata?.uploadKey).slice(0,24))) throw new ApiError(403, 'Team not assigned');
  const contentType = typeof file.metadata?.contentType === 'string' ? file.metadata.contentType : 'audio/mp4';
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Length', file.length);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = bucket.openDownloadStream(file._id);
  res.on('close', () => stream.destroy());
  stream.on('error', (error: Error) => { if (res.headersSent) res.destroy(error); else next(error); });
  stream.pipe(res);
});

router.get('/hackathon-bundle', async (req, res) => {
  const { query } = validateRequest(req, z.object({}).strict(), undefined, z.object({ version: z.enum(['1', '2']).default('1') }).strict());
  if (req.auth?.role !== 'judge' && req.auth?.role !== 'mentor') throw new ApiError(403, 'Forbidden');
  const hackathon = await Hackathon.findById(req.auth.hackathonId);
  if (!hackathon || hackathon.status === 'draft') throw new ApiError(409, 'Hackathon is not live');
  const { assignedTeams, assignedRounds, assignedCriteria } = res.locals.access;
  const rounds = getRounds(hackathon).filter(r => !assignedRounds.length || assignedRounds.includes(r.roundNumber)).map(r => {
    const criteria = r.criteria.filter(c => !assignedCriteria.length || assignedCriteria.includes(c.id));
    return { ...r, criteria, totalMaxScore: criteria.reduce((sum,c) => sum + c.maxScore, 0) };
  });
  if (!rounds.some(r => r.isActive)) throw new ApiError(403, 'You are not assigned to the current round.');

  const selected = query.version === '2' ? rounds.find((r) => r.isActive)! : rounds[0]!;
  const teams = await Team.find({ hackathonId: hackathon._id, ...(assignedTeams.length ? { _id: { $in: assignedTeams } } : {}) }).select(query.version === '1' ? '-members -leaderName' : '')
    .sort({ tableNumber: 1 }).collation({ locale: 'en', numericOrdering: true });
  res.json({ success: true, data: {
    hackathon: { id: hackathon.id, name: hackathon.name, date: hackathon.date.toISOString(), rubric: legacyRubric(selected), rounds, activeRound: hackathon.activeRound ?? 1, status: hackathon.status, roundClosed: !!hackathon.finalizedAt || hackathon.closedRounds.includes(hackathon.activeRound), normalizationEnabled: hackathon.normalizationEnabled },
    teams: teams.map((team) => ({ id: team.id, hackathonId: team.hackathonId.toString(), teamCode: team.teamCode, name: team.name,
      tableNumber: query.version === '1' && /^\d+$/.test(team.tableNumber) ? Number(team.tableNumber) : team.tableNumber,
      ...teamMetadata(team) })),
  } });
});

const evaluationInput = z.object({
  teamId: objectId,
  roundNumber: z.number().int().min(1).max(5).default(1),
  scores: z.record(rubricId, z.number().min(0).max(100000).nullable()),
  quickTags: z.array(z.enum([...POSITIVE_CHIPS, ...NEGATIVE_CHIPS])).max(6)
    .refine((tags) => new Set(tags).size === tags.length, 'Tags must be unique').default([]),
  rawComment: z.string().max(5000).default(''),
  voiceAudioUrl: httpUrl.or(z.literal('')).default(''),
  clientSubmissionId: z.string().max(512).optional(),
  clientUpdatedAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value))
    .refine((date) => date.getTime() <= Date.now() + 5 * 60_000, 'Timestamp is too far in the future'),
}).strict();
const evaluationArray = z.array(evaluationInput).min(1).max(500);

router.post('/evaluations/sync', async (req, res) => {
  const { body } = validateRequest(req, z.union([evaluationArray, z.object({ evaluations: evaluationArray }).strict()]));
  if (req.auth?.role !== 'judge') throw new ApiError(403, 'Forbidden');
  const { sub: judgeId, hackathonId, staffVersion } = req.auth;
  const latest = new Map<string, z.infer<typeof evaluationInput>>();
  for (const evaluation of Array.isArray(body) ? body : body.evaluations) {
    const previous = latest.get(`${evaluation.roundNumber}:${evaluation.teamId}`);
    if (!previous || previous.clientUpdatedAt < evaluation.clientUpdatedAt) latest.set(`${evaluation.roundNumber}:${evaluation.teamId}`, evaluation);
  }
  const { result, updatedRound } = await withTransaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate(
      { _id: hackathonId, status: 'live' }, { $inc: { revision: 1 } }, { session },
    );
    if (!hackathon) throw new ApiError(409, 'Hackathon is not live');
    const staff = await Judge.findOneAndUpdate({ _id: judgeId, hackathonId, verified: true, revokedAt: null, $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, staffVersion ?? 0] }, role: { $ne: 'mentor' } }, { $inc: { activityRevision: 1 } }, { session });
    if (!staff) throw new ApiError(403, 'Judge access revoked');
    if (hackathon.finalizedAt || hackathon.closedRounds.includes(hackathon.activeRound)) throw new ApiError(409, 'Round closed or results finalized');
    for (const row of latest.values()) {
      if ((staff.assignedTeams.length && !staff.assignedTeams.includes(row.teamId)) ||
          (staff.assignedRounds.length && !staff.assignedRounds.includes(row.roundNumber)) ||
          (staff.assignedCriteria.length && Object.keys(row.scores).some(k => !staff.assignedCriteria.includes(k))))
        throw new ApiError(403, 'Score outside assigned teams, rounds or criteria');
    }
    const ids = [...new Set([...latest.values()].map((e) => e.teamId))];
    const teams = await Team.countDocuments({ hackathonId, _id: { $in: ids } }).session(session);
    if (teams !== ids.length) throw new ApiError(400, 'Every team must belong to this hackathon');
    const round = getRounds(hackathon).find((r) => r.isActive);
    const submissions = [...latest.values()];
    if (!round || submissions.some((entry) => entry.roundNumber !== round.roundNumber)) throw new ApiError(409, 'Only the active round can be scored. Legacy submissions belong to Round 1.');
    for (const evaluation of submissions) {
      if (evaluationTotal(evaluation.scores, round) === null || Object.entries(evaluation.scores).some(([id, score]) => {
        const criterion = round.criteria.find((c) => c.id === id);
        return !criterion || (score !== null && score > criterion.maxScore);
      })) throw new ApiError(400, 'Score at least one valid criterion; values must not exceed its maximum');
    }
    // The event write above serializes score updates and publication for this transaction.
    const scope = { hackathonId: new mongoose.Types.ObjectId(hackathonId), judgeId: new mongoose.Types.ObjectId(judgeId), roundNumber: round.roundNumber };
    const existing = await Evaluation.find({ ...scope, teamId: { $in: ids } }).select('teamId scores quickTags rawComment voiceAudioUrl clientUpdatedAt').session(session).lean();
    for (const row of existing) {
      const incoming = submissions.find(entry => entry.teamId === row.teamId.toString());
      if (incoming && incoming.clientUpdatedAt.getTime() === row.clientUpdatedAt.getTime() &&
         (JSON.stringify(Object.entries(row.scores).sort()) !== JSON.stringify(Object.entries(incoming.scores).sort()) ||
          incoming.rawComment !== row.rawComment || incoming.voiceAudioUrl !== row.voiceAudioUrl ||
          JSON.stringify(incoming.quickTags) !== JSON.stringify(row.quickTags)))
        throw new ApiError(409, 'A different score already uses this revision. Review and submit a new edit.');
    }
    const timestamps = new Map(existing.map((row) => [row.teamId.toString(), row.clientUpdatedAt]));
    const writes = submissions.filter((entry) => {
      const saved = timestamps.get(entry.teamId);
      return !saved || saved < entry.clientUpdatedAt;
    }).map(({ teamId, scores, quickTags, rawComment, voiceAudioUrl, clientUpdatedAt }) => ({
      updateOne: {
        filter: { ...scope, teamId: new mongoose.Types.ObjectId(teamId) }, upsert: true, timestamps: false,
        update: [{ $set: {
          scores: { $literal: scores }, quickTags: { $literal: quickTags }, rawComment: { $literal: rawComment },
          voiceAudioUrl: { $literal: voiceAudioUrl }, clientUpdatedAt, updatedAt: '$$NOW', createdAt: { $ifNull: ['$createdAt', '$$NOW'] },
        } }],
      },
    }));
    if (writes.length) {
      const prior = new Map(existing.map(row => [String(row.teamId), row]));
      const history = submissions.filter(row => !prior.has(row.teamId) || prior.get(row.teamId)!.clientUpdatedAt < row.clientUpdatedAt)
        .map(row => ({
          _id: [hackathonId, row.roundNumber, judgeId, row.teamId, row.clientUpdatedAt.toISOString()].join(':'),
          eventId: hackathonId, actor: judgeId, actorName: staff.name, at: new Date(), teamId: row.teamId, round: row.roundNumber,
          previous: prior.get(row.teamId) ?? null, next: row,
        }));
      await mongoose.connection.collection<(typeof history)[number]>('scoreHistory').insertMany(history, { session });
      await Evaluation.bulkWrite(writes, { session });
    }
    const result = submissions.map((entry) => {
      const saved = timestamps.get(entry.teamId);
      const ignored = saved && saved > entry.clientUpdatedAt;
      return { teamId: entry.teamId, roundNumber: entry.roundNumber, clientUpdatedAt: (ignored ? saved : entry.clientUpdatedAt).toISOString(),
        status: ignored ? 'ignored' : 'synced' };
    });
    // A sync only accepts submissions for the active round.
    return { result, updatedRound: writes.length ? round.roundNumber : null };
  });
  if (updatedRound !== null) publishFloorUpdate(hackathonId, updatedRound);
  res.json({ success: true, data: result });
});

const checklistQuery = z.object({ roundNumber: z.coerce.number().int().min(1).max(5).optional() }).strict();
router.get('/my-evaluations', requireRole('judge'), async (req, res) => {
  const { query } = validateRequest(req, z.object({}).strict(), undefined, checklistQuery);
  if (req.auth?.role !== 'judge') throw new ApiError(403, 'Forbidden');
  const event = await Hackathon.findById(req.auth.hackathonId);
  if (!event) throw new ApiError(404, 'Hackathon not found');
  const rounds = getRounds(event);
  const evaluations = await Evaluation.find({ hackathonId: event.id, judgeId: req.auth.sub, ...res.locals.scope, ...(query.roundNumber ? { roundNumber: query.roundNumber } : {}) }).sort({ updatedAt: -1 }).lean();
  const teams = await Team.find({ hackathonId: event.id, _id: { $in: evaluations.map((e) => e.teamId) } }).select('name tableNumber').lean();
  const teamsById = new Map(teams.map((team) => [team._id.toString(), team]));
  res.json({ success: true, data: evaluations.map((e, index) => {
    const team = teamsById.get(e.teamId.toString());
    const round = rounds.find((r) => r.roundNumber === (e.roundNumber ?? 1))!;
    return { id: e._id, serialNumber: index + 1, teamId: e.teamId, teamName: team?.name, tableNumber: team?.tableNumber, roundNumber: e.roundNumber ?? 1,
      scores: e.scores, scoreGiven: evaluationTotal(e.scores, round), quickTags: e.quickTags, note: e.rawComment, rawComment: e.rawComment, voiceAudioUrl: e.voiceAudioUrl, clientUpdatedAt: e.clientUpdatedAt, updatedAt: e.updatedAt };
  }) });
});
router.post('/mentor-notes', requireRole('mentor'), async (req, res) => {
  const { body } = validateRequest(req, z.object({ teamId: objectId, roundNumber: z.number().int().min(1).max(5).default(1), checkpointStatus: z.enum(['on_track', 'needs_help', 'blocked']), note: z.string().trim().max(5000).default(''), suggestions: z.array(z.string().trim().min(1).max(2000)).max(20).default([]), clientSubmissionId: z.string().min(1).max(512).optional() }).strict());
  if (req.auth?.role !== 'mentor') throw new ApiError(403, 'Forbidden');
  const { sub: mentorId, hackathonId, staffVersion } = req.auth;
  const assigned = res.locals.access;
  if ((assigned.assignedTeams.length && !assigned.assignedTeams.includes(body.teamId)) ||
      (assigned.assignedRounds.length && !assigned.assignedRounds.includes(body.roundNumber))) throw new ApiError(403, 'Not assigned to this team or round');
  const note = await withTransaction(async (session) => {
    if (body.clientSubmissionId) {
      const saved = await MentorNote.findOne({ hackathonId, mentorId, clientSubmissionId: body.clientSubmissionId }).session(session);
      if (saved) {
        if (!saved.teamId.equals(body.teamId) || saved.roundNumber !== body.roundNumber || saved.checkpointStatus !== body.checkpointStatus
          || saved.note !== body.note || JSON.stringify(saved.suggestions) !== JSON.stringify(body.suggestions)) {
          throw new ApiError(409, 'This check-in was already saved with different details');
        }
        return saved;
      }
    }
    const event = await Hackathon.findOneAndUpdate({ _id: hackathonId, status: 'live' }, { $inc: { revision: 1 } }, { session });
    if (!event || event.finalizedAt || event.closedRounds.includes(body.roundNumber) || (event.activeRound ?? 1) !== body.roundNumber) throw new ApiError(409, 'Only the active round of a live event accepts mentor notes');
    const mentor = await Judge.findOneAndUpdate({ _id: mentorId, hackathonId, role: 'mentor', verified: true, revokedAt: null, $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, staffVersion ?? 0] } }, { $inc: { activityRevision: 1 } }, { session });
    if (!mentor) throw new ApiError(403, 'Mentor access revoked');
    if (!await Team.exists({ _id: body.teamId, hackathonId }).session(session)) throw new ApiError(400, 'Team is not in this hackathon');
    const [created] = await MentorNote.create([{ ...body, mentorId, hackathonId, mentorName: mentor.name }], { session });
    return created;
  });
  res.status(201).json({ success: true, data: note });
});
router.get('/my-mentor-notes', requireRole('mentor'), async (req, res) => {
  const { query } = validateRequest(req, z.object({}).strict(), undefined, checklistQuery);
  if (req.auth?.role !== 'mentor') throw new ApiError(403, 'Forbidden');
  const notes = await MentorNote.find({ hackathonId: req.auth.hackathonId, mentorId: req.auth.sub, ...res.locals.scope, ...(query.roundNumber ? { roundNumber: query.roundNumber } : {}) }).sort({ createdAt: -1 });
  res.json({ success: true, data: notes });
});

export default router;
