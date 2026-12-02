import { transcribeAudioBuffer } from '../services/aiFeedback.service.js';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Router, raw } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { POSITIVE_CHIPS, NEGATIVE_CHIPS } from '../../../../packages/shared/src/constants.js';
import { withTransaction } from '../config/db.js';
import { ApiError, authenticate, httpUrl, objectId, requireRole, rubricId, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { Judge } from '../models/Judge.js';
import { discoverStaff, loginStaff } from '../services/staffAuth.service.js';
import { limitAuth } from './auth.routes.js';
import { getRounds, legacyRubric } from '../services/rounds.service.js';
import { evaluationTotal } from '../services/scoring.service.js';
import { MentorNote } from '../models/MentorNote.js';
import { Evaluation } from '../models/Evaluation.js';

const router = Router();
router.post('/discover', limitAuth, discoverStaff);
router.post('/login', limitAuth, loginStaff);
router.use(authenticate, requireRole('judge', 'mentor'));
router.use(async (req, _res, next) => {
  if (req.auth?.role !== 'judge' && req.auth?.role !== 'mentor') throw new ApiError(403, 'Forbidden');
  if (!await Judge.exists({ _id: req.auth.sub, hackathonId: req.auth.hackathonId, verified: true, revokedAt: null, $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, req.auth.staffVersion ?? 0] }, ...(req.auth.role === 'mentor' ? { role: 'mentor' } : { role: { $ne: 'mentor' } }) })) {
    throw new ApiError(403, 'Verified judge access required');
  }
  next();
});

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
  if (!await Hackathon.exists({ _id: hackathonId, status: 'live' })) throw new ApiError(409, 'Hackathon is not live');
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
  const rounds = getRounds(hackathon);
  const selected = query.version === '2' ? rounds.find((r) => r.isActive)! : rounds[0]!;
  const teams = await Team.find({ hackathonId: hackathon._id }).sort({ tableNumber: 1 }).collation({ locale: 'en', numericOrdering: true });
  res.json({ success: true, data: {
    hackathon: { id: hackathon.id, name: hackathon.name, date: hackathon.date.toISOString(), rubric: legacyRubric(selected), rounds, activeRound: hackathon.activeRound ?? 1, status: hackathon.status, normalizationEnabled: hackathon.normalizationEnabled },
    teams: teams.map((team) => ({ id: team.id, hackathonId: team.hackathonId.toString(), teamCode: team.teamCode, name: team.name,
      tableNumber: query.version === '1' && /^\d+$/.test(team.tableNumber) ? Number(team.tableNumber) : team.tableNumber,
      githubUrl: team.githubUrl, liveUrl: team.liveUrl, track: team.track, projectTitle: team.projectTitle,
      ...(query.version === '2' ? { members: team.members ?? [], leaderName: team.leaderName ?? '' } : {}) })),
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
  const result = await withTransaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate(
      { _id: hackathonId, status: 'live' }, { $inc: { revision: 1 } }, { session },
    );
    if (!hackathon) throw new ApiError(409, 'Hackathon is not live');
    const staff = await Judge.findOneAndUpdate({ _id: judgeId, hackathonId, verified: true, revokedAt: null, $expr: { $eq: [{ $ifNull: ['$authVersion', 0] }, staffVersion ?? 0] }, role: { $ne: 'mentor' } }, { $inc: { activityRevision: 1 } }, { session });
    if (!staff) throw new ApiError(403, 'Judge access revoked');
    const ids = [...new Set([...latest.values()].map((e) => e.teamId))];
    const teams = await Team.countDocuments({ hackathonId, _id: { $in: ids } }).session(session);
    if (teams !== ids.length) throw new ApiError(400, 'Every team must belong to this hackathon');
    for (const evaluation of latest.values()) {
      const round = getRounds(hackathon).find((r) => r.roundNumber === evaluation.roundNumber);
      if (!round || !round.isActive) throw new ApiError(409, 'Only the active round can be scored. Legacy submissions belong to Round 1.');
      if (evaluationTotal(evaluation.scores, round) === null || Object.entries(evaluation.scores).some(([id, score]) => {
        const criterion = round.criteria.find((c) => c.id === id);
        return !criterion || (score !== null && score > criterion.maxScore);
      })) throw new ApiError(400, 'Score at least one valid criterion; values must not exceed its maximum');
    }
    const synced = [];
    for (const evaluation of latest.values()) {
      const now = new Date();
      const isNewer = { $or: [
        { $eq: [{ $type: '$clientUpdatedAt' }, 'missing'] },
        { $lt: ['$clientUpdatedAt', evaluation.clientUpdatedAt] },
      ] };
      const fields: Record<string, unknown> = {
        hackathonId: new mongoose.Types.ObjectId(hackathonId), roundNumber: evaluation.roundNumber,
        scores: evaluation.scores, quickTags: evaluation.quickTags, rawComment: evaluation.rawComment,
        voiceAudioUrl: evaluation.voiceAudioUrl, clientUpdatedAt: evaluation.clientUpdatedAt, updatedAt: now,
      };
      const update = Object.fromEntries(Object.entries(fields).map(([key, value]) => [
        key, { $cond: [isNewer, { $literal: value }, `$${key}`] },
      ]));
      const saved = await Evaluation.findOneAndUpdate(
        { hackathonId: new mongoose.Types.ObjectId(hackathonId), teamId: new mongoose.Types.ObjectId(evaluation.teamId), judgeId: new mongoose.Types.ObjectId(judgeId), roundNumber: evaluation.roundNumber },
        [{ $set: { ...update, createdAt: { $ifNull: ['$createdAt', now] } } }],
        { upsert: true, new: true, session, timestamps: false },
      );
      if (!saved) throw new ApiError(500, 'Could not save evaluation');
      synced.push({
        teamId: evaluation.teamId, roundNumber: saved.roundNumber, clientUpdatedAt: saved.clientUpdatedAt.toISOString(),
        status: saved.clientUpdatedAt.getTime() === evaluation.clientUpdatedAt.getTime() ? 'synced' : 'ignored',
      });
    }
    return synced;
  });
  res.json({ success: true, data: result });
});

const checklistQuery = z.object({ roundNumber: z.coerce.number().int().min(1).max(5).optional() }).strict();
router.get('/my-evaluations', requireRole('judge'), async (req, res) => {
  const { query } = validateRequest(req, z.object({}).strict(), undefined, checklistQuery);
  if (req.auth?.role !== 'judge') throw new ApiError(403, 'Forbidden');
  const event = await Hackathon.findById(req.auth.hackathonId);
  if (!event) throw new ApiError(404, 'Hackathon not found');
  const rounds = getRounds(event);
  const evaluations = await Evaluation.find({ hackathonId: event.id, judgeId: req.auth.sub, ...(query.roundNumber ? { roundNumber: query.roundNumber } : {}) }).sort({ updatedAt: -1 }).lean();
  const teams = await Team.find({ hackathonId: event.id, _id: { $in: evaluations.map((e) => e.teamId) } });
  res.json({ success: true, data: evaluations.map((e, index) => {
    const team = teams.find((t) => t._id.equals(e.teamId));
    const round = rounds.find((r) => r.roundNumber === (e.roundNumber ?? 1))!;
    return { id: e._id, serialNumber: index + 1, teamId: e.teamId, teamName: team?.name, tableNumber: team?.tableNumber, roundNumber: e.roundNumber ?? 1,
      scores: e.scores, scoreGiven: evaluationTotal(e.scores, round), quickTags: e.quickTags, note: e.rawComment, rawComment: e.rawComment, voiceAudioUrl: e.voiceAudioUrl, clientUpdatedAt: e.clientUpdatedAt, updatedAt: e.updatedAt };
  }) });
});
router.post('/mentor-notes', requireRole('mentor'), async (req, res) => {
  const { body } = validateRequest(req, z.object({ teamId: objectId, roundNumber: z.number().int().min(1).max(5).default(1), checkpointStatus: z.enum(['on_track', 'needs_help', 'blocked']), note: z.string().trim().max(5000).default(''), suggestions: z.array(z.string().trim().min(1).max(2000)).max(20).default([]) }).strict());
  if (req.auth?.role !== 'mentor') throw new ApiError(403, 'Forbidden');
  const { sub: mentorId, hackathonId, staffVersion } = req.auth;
  const note = await withTransaction(async (session) => {
    const event = await Hackathon.findOneAndUpdate({ _id: hackathonId, status: 'live' }, { $inc: { revision: 1 } }, { session });
    if (!event || (event.activeRound ?? 1) !== body.roundNumber) throw new ApiError(409, 'Only the active round of a live event accepts mentor notes');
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
  const notes = await MentorNote.find({ hackathonId: req.auth.hackathonId, mentorId: req.auth.sub, ...(query.roundNumber ? { roundNumber: query.roundNumber } : {}) }).sort({ createdAt: -1 });
  res.json({ success: true, data: notes });
});

export default router;
