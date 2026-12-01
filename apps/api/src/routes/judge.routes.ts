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
import { Evaluation } from '../models/Evaluation.js';

const router = Router();
router.use(authenticate, requireRole('judge'));
router.use(async (req, _res, next) => {
  if (req.auth?.role !== 'judge') throw new ApiError(403, 'Forbidden');
  if (!await Judge.exists({ _id: req.auth.sub, hackathonId: req.auth.hackathonId, verified: true })) {
    throw new ApiError(403, 'Verified judge access required');
  }
  next();
});

router.post('/audio', raw({ type: ['audio/mp4', 'audio/x-m4a'], limit: '8mb' }), async (req, res) => {
  const { body } = validateRequest(req, z.instanceof(Buffer).refine((value) => value.length >= 12 && value.toString('ascii', 4, 8) === 'ftyp', 'An M4A audio file is required'));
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
  const upload = bucket.openUploadStream(`${uploadKey}.m4a`, { metadata: { ownerId, hackathonId, uploadKey, contentType: 'audio/mp4' } });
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
  res.setHeader('Content-Type', 'audio/mp4');
  res.setHeader('Content-Length', file.length);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = bucket.openDownloadStream(file._id);
  res.on('close', () => stream.destroy());
  stream.on('error', (error: Error) => { if (res.headersSent) res.destroy(error); else next(error); });
  stream.pipe(res);
});

router.get('/hackathon-bundle', async (req, res) => {
  validateRequest(req, z.object({}).strict());
  if (req.auth?.role !== 'judge') throw new ApiError(403, 'Forbidden');
  const hackathon = await Hackathon.findById(req.auth.hackathonId);
  if (!hackathon) throw new ApiError(404, 'Hackathon not found');
  const teams = await Team.find({ hackathonId: hackathon._id }).sort({ tableNumber: 1 }).lean();
  res.json({ success: true, data: {
    hackathon: {
      id: hackathon.id, name: hackathon.name, date: hackathon.date.toISOString(),
      rubric: hackathon.rubric, status: hackathon.status, normalizationEnabled: hackathon.normalizationEnabled,
    },
    teams: teams.map((team) => ({
      id: team._id.toString(), hackathonId: team.hackathonId.toString(), teamCode: team.teamCode,
      name: team.name, tableNumber: team.tableNumber, githubUrl: team.githubUrl, liveUrl: team.liveUrl,
    })),
  } });
});

const evaluationInput = z.object({
  teamId: objectId,
  scores: z.record(rubricId, z.number().min(0).max(100)),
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
  const { sub: judgeId, hackathonId } = req.auth;
  const latest = new Map<string, z.infer<typeof evaluationInput>>();
  for (const evaluation of Array.isArray(body) ? body : body.evaluations) {
    const previous = latest.get(evaluation.teamId);
    if (!previous || previous.clientUpdatedAt < evaluation.clientUpdatedAt) latest.set(evaluation.teamId, evaluation);
  }
  const result = await withTransaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate(
      { _id: hackathonId, status: 'live' }, { $inc: { revision: 1 } }, { session },
    );
    if (!hackathon) throw new ApiError(409, 'Hackathon is not live');
    const teams = await Team.countDocuments({ hackathonId, _id: { $in: [...latest.keys()] } }).session(session);
    if (teams !== latest.size) throw new ApiError(400, 'Every team must belong to this hackathon');
    for (const evaluation of latest.values()) {
      if (Object.keys(evaluation.scores).length !== hackathon.rubric.length
        || hackathon.rubric.some((item) => evaluation.scores[item.id] === undefined || evaluation.scores[item.id]! > item.maxScore)) {
        throw new ApiError(400, 'Scores must match every rubric item and its maximum score');
      }
    }
    const synced = [];
    for (const evaluation of latest.values()) {
      const now = new Date();
      const isNewer = { $or: [
        { $eq: [{ $type: '$clientUpdatedAt' }, 'missing'] },
        { $lt: ['$clientUpdatedAt', evaluation.clientUpdatedAt] },
      ] };
      const fields: Record<string, unknown> = {
        hackathonId: new mongoose.Types.ObjectId(hackathonId),
        scores: evaluation.scores, quickTags: evaluation.quickTags, rawComment: evaluation.rawComment,
        voiceAudioUrl: evaluation.voiceAudioUrl, clientUpdatedAt: evaluation.clientUpdatedAt, updatedAt: now,
      };
      const update = Object.fromEntries(Object.entries(fields).map(([key, value]) => [
        key, { $cond: [isNewer, { $literal: value }, `$${key}`] },
      ]));
      const saved = await Evaluation.findOneAndUpdate(
        { teamId: new mongoose.Types.ObjectId(evaluation.teamId), judgeId: new mongoose.Types.ObjectId(judgeId) },
        [{ $set: { ...update, createdAt: { $ifNull: ['$createdAt', now] } } }],
        { upsert: true, new: true, session, timestamps: false },
      );
      if (!saved) throw new ApiError(500, 'Could not save evaluation');
      synced.push({
        teamId: evaluation.teamId, clientUpdatedAt: saved.clientUpdatedAt.toISOString(),
        status: saved.clientUpdatedAt.getTime() === evaluation.clientUpdatedAt.getTime() ? 'synced' : 'ignored',
      });
    }
    return synced;
  });
  res.json({ success: true, data: result });
});

export default router;
