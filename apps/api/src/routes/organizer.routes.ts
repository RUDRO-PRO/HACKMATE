import { randomInt } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express, { Router, raw } from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { parseTeamImport, teamInput } from '../services/teamImport.service.js';
import { encryptPin, decryptPin } from '../services/teamCredentials.service.js';
import { z } from 'zod';
import { ApiError, authenticate, objectId, requireRole, rubricId, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { Judge } from '../models/Judge.js';
import { Evaluation } from '../models/Evaluation.js';
import { MentorNote } from '../models/MentorNote.js';
import { TeamReport } from '../models/TeamReport.js';
import { normalizeHackathon, makeEnvelope, readReportEnvelope } from '../services/normalization.service.js';
import { generateFeedback, judgeRedactor } from '../services/aiFeedback.service.js';
import { auditGithub } from '../services/githubAudit.service.js';
import organizerRounds from './organizerRounds.routes.js';
import { roundsInput, getRounds, prepareRounds, legacyRubric, roundQuery } from '../services/rounds.service.js';
import { floorCoverage } from '../services/coverage.service.js';
import { emailEnabled } from '../services/email.service.js';
import { requireTransactions, withTransaction } from '../config/db.js';
import {
  CERTIFICATE_BUCKET,
  certificateFieldsSchema,
  defaultCertificateFields,
  inspectTemplateImage,
  serializeTemplateMetadata,
  type CertificateField,
} from '../services/certificate.service.js';

const router = Router();
router.use(authenticate, requireRole('organizer'));
router.use(organizerRounds);
const empty = z.object({}).strict();
const idParams = z.object({ id: objectId }).strict();
const rubric = z.array(z.object({ id: rubricId, label: z.string().trim().min(1).max(120), maxScore: z.number().positive().max(100) }).strict())
  .min(1).max(50)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Rubric IDs must be unique')
  .refine((items) => Math.abs(items.reduce((sum, item) => sum + item.maxScore, 0) - 100) < 1e-8, 'Rubric maximum scores must total 100');

function generatePin(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

router.post('/hackathons', async (req, res) => {
  const { body } = validateRequest(req, z.object({
    name: z.string().trim().min(1).max(120),
    date: z.union([z.iso.datetime({ offset: true }), z.iso.date()]).transform((value) => new Date(value)),
    rubric: rubric.optional(),
    rounds: roundsInput.optional(),
    targetJudgeCount: z.number().int().min(1).max(100).default(1),
    status: z.enum(['draft', 'live']).default('draft'),
    normalizationEnabled: z.boolean().default(false),
    autoEmailAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).nullable().default(null),
  }).strict());
  if (!body.rubric && !body.rounds) throw new ApiError(400, 'Provide rounds or a legacy rubric');
  const rounds = body.rounds ? prepareRounds(body.rounds) : getRounds({ rubric: body.rubric! });
  const hackathon = await Hackathon.create({ ...body, rounds, rubric: legacyRubric(rounds[0]!), activeRound: 1, organizerId: req.auth!.sub });
  res.status(201).json({ success: true, data: eventData(hackathon) });
});

router.post('/hackathons/:id/teams/bulk', async (req, res) => {
  if (!req.is(['application/json', 'text/csv', 'application/csv'])) {
    throw new ApiError(415, 'Use application/json with { teams: [...] } or text/csv with a CSV roster.');
  }
  const { params } = validateRequest(req, z.unknown(), idParams);
  const teams = parseTeamImport(req.body);
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' } })) {
    throw new ApiError(404, 'Editable hackathon not found');
  }
  await requireTransactions();
  const collision = await Team.findOne({ hackathonId: params.id, tableKey: { $in: teams.map((team) => team.tableNumber.toLowerCase()) } }).select('tableNumber');
  if (collision) throw new ApiError(409, `Table #${collision.tableNumber} already exists in this event. Reload saved teams before retrying.`);
  const credentials: (z.infer<typeof teamInput> & { pin: string; pinHash: string })[] = [];
  for (const team of teams) {
    const pin = generatePin();
    credentials.push({ ...team, pin, pinHash: await bcrypt.hash(pin, 12) });
  }
  const result = await withTransaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate(
      { _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' } },
      { $inc: { teamSequence: teams.length, revision: 1 } }, { new: true, session },
    ).select('+teamSequence');
    if (!hackathon) throw new ApiError(404, 'Editable hackathon not found');
    const start = hackathon.teamSequence - teams.length + 1;
    const prefix = hackathon.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'HACK';
    const created = await Team.insertMany(credentials.map(({ pin: _pin, ...team }, index) => ({
      ...team, pinEncrypted: encryptPin(_pin), hackathonId: hackathon._id,
      teamCode: `${prefix}-${hackathon.id.slice(-8).toUpperCase()}-T${String(start + index).padStart(2, '0')}`,
    })), { session });
    return created.map((team, index) => ({
      id: team.id, name: team.name, tableNumber: team.tableNumber, teamCode: team.teamCode,
      pin: credentials[index]!.pin,
      qrPayload: JSON.stringify({ hackathonId: params.id, teamId: team.id, teamCode: team.teamCode }),
    }));
  });
  res.status(201).json({ success: true, data: result });
});

export async function buildLeaderboard(id: string, ranking: 'legacy' | 'raw' | 'zscore' = 'legacy', session?: mongoose.ClientSession, roundNumber: number | 'all' = 'all') {
  const snapshot = await normalizeHackathon(id, session, roundNumber);
  const reports = await TeamReport.find({ hackathonId: id }).session(session ?? null).select('teamId aiFeedback').lean();
  const ready = new Set(reports.filter((report) => {
    const envelope = readReportEnvelope(report.aiFeedback);
    return envelope?.sourceHash === snapshot.sourceHash && envelope.feedbackStatus === 'generated';
  }).map((report) => report.teamId.toString()));
  return snapshot.reports.filter((team) => team.evaluationCount > 0 || snapshot.event.status === 'published')
    .sort((a, b) => Number(b.evaluationCount > 0) - Number(a.evaluationCount > 0)
      || (ranking === 'raw' || (ranking === 'legacy' && !snapshot.event.normalizationEnabled) ? b.rawAvgScore - a.rawAvgScore : b.normalizedScore - a.normalizedScore)
      || a.teamCode.localeCompare(b.teamCode))
    .map((team, index) => ({ teamId: team.teamId, name: team.name, teamCode: team.teamCode, tableNumber: team.tableNumber,
      rank: index + 1, rawAvgScore: team.rawAvgScore, normalizedScore: team.normalizedScore, zScore: team.zScore,
      evaluationCount: team.evaluationCount, categoryScores: team.categoryScores, roundScores: team.roundScores,
      feedbackStatus: ready.has(team.teamId) ? 'ready' as const : 'pending' as const,
    }));
}

function eventData(event: mongoose.HydratedDocument<mongoose.InferSchemaType<typeof Hackathon.schema>>) {
  return {
    id: event.id as string,
    organizerId: event.organizerId.toString(),
    name: event.name,
    date: event.date.toISOString(),
    rubric: event.rubric,
    rounds: getRounds(event),
    activeRound: event.activeRound ?? 1,
    targetJudgeCount: event.targetJudgeCount ?? 1,
    status: event.status,
    normalizationEnabled: event.normalizationEnabled,
    autoEmailAt: event.autoEmailAt?.toISOString() ?? null,
    certificateTemplate: serializeTemplateMetadata(event.certificateTemplate),
  };
}

router.get('/hackathons', async (req, res) => {
  validateRequest(req, empty);
  const events = await Hackathon.find({ organizerId: req.auth!.sub }).sort({ createdAt: -1 });
  res.json({ success: true, data: { hackathons: events.map(eventData), emailEnabled: emailEnabled() } });
});

router.get('/hackathons/:id/overview', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  const hackathon = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub });
  if (!hackathon) throw new ApiError(404, 'Hackathon not found');
  const [totalTeams, verifiedJudges, evaluationCount, judgedTeams, emailed, emailErrors] = await Promise.all([
    Team.countDocuments({ hackathonId: params.id }), Judge.countDocuments({ hackathonId: params.id, verified: true, role: { $ne: 'mentor' } }),
    Evaluation.countDocuments({ hackathonId: params.id }), Evaluation.distinct('teamId', { hackathonId: params.id }),
    TeamReport.countDocuments({ hackathonId: params.id, emailSentAt: { $ne: null } }),
    TeamReport.countDocuments({ hackathonId: params.id, emailError: { $ne: null } }),
  ]);
  res.json({ success: true, data: { hackathon: eventData(hackathon), totalTeams, verifiedJudges, evaluationCount, judgedTeams: judgedTeams.length,
    judgingProgress: totalTeams && verifiedJudges ? Math.min(100, evaluationCount / (totalTeams * verifiedJudges) * 100) : 0,
    emailEnabled: emailEnabled(), emailed, emailErrors } });
});

router.get('/hackathons/:id/teams', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const teams = await Team.find({ hackathonId: params.id }).select('+pinEncrypted').sort({ tableNumber: 1 }).collation({ locale: 'en', numericOrdering: true });
  res.json({ success: true, data: teams.map((team) => ({ id: team.id, hackathonId: params.id, name: team.name, teamCode: team.teamCode, tableNumber: team.tableNumber, githubUrl: team.githubUrl, liveUrl: team.liveUrl, leaderEmail: team.leaderEmail, leaderName: team.leaderName, members: team.members, projectTitle: team.projectTitle, track: team.track, pin: team.pinEncrypted ? decryptPin(team.pinEncrypted) : null })) });
});

router.delete('/hackathons/:id/teams', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  await requireTransactions();
  const deletedCount = await withTransaction(async (session) => {
    const event = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub }).session(session);
    if (!event) throw new ApiError(404, 'Hackathon not found');
    if (event.status !== 'draft') throw new ApiError(409, 'Roster can only be cleared while the event is in draft');
    if (await Evaluation.exists({ hackathonId: params.id }).session(session) || await MentorNote.exists({ hackathonId: params.id }).session(session)) {
      throw new ApiError(409, 'Roster cannot be cleared once evaluations or mentor notes exist');
    }
    const deleted = await Team.deleteMany({ hackathonId: params.id }).session(session);
    await TeamReport.deleteMany({ hackathonId: params.id }).session(session);
    await Hackathon.updateOne({ _id: params.id }, { $inc: { revision: 1 } }, { session });
    return deleted.deletedCount ?? 0;
  });
  res.json({ success: true, data: { deletedCount, cleared: true } });
});

router.delete('/hackathons/:id/teams/:teamId', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams.extend({ teamId: objectId }));
  await requireTransactions();
  await withTransaction(async (session) => {
    const event = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub }).session(session);
    if (!event) throw new ApiError(404, 'Hackathon not found');
    if (event.status === 'published') throw new ApiError(409, 'Published events cannot delete teams');
    if (await Evaluation.exists({ hackathonId: params.id, teamId: params.teamId }).session(session)
      || await MentorNote.exists({ hackathonId: params.id, teamId: params.teamId }).session(session)) {
      throw new ApiError(409, 'Teams with saved evaluations or mentor notes cannot be deleted');
    }
    const team = await Team.findOneAndDelete({ _id: params.teamId, hackathonId: params.id }).session(session);
    if (!team) throw new ApiError(404, 'Team not found');
    await TeamReport.deleteMany({ hackathonId: params.id, teamId: params.teamId }).session(session);
    await Hackathon.updateOne({ _id: params.id }, { $inc: { revision: 1 } }, { session });
  });
  res.json({ success: true, data: { id: params.teamId, deleted: true } });
});

router.patch(['/hackathons/:id/open', '/hackathons/:id/go-live'], async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'draft' }, { $set: { status: 'live' }, $inc: { revision: 1 } }, { new: true });
  if (!event) throw new ApiError(409, 'Only a draft owned by you can be opened');
  res.json({ success: true, data: eventData(event) });
});

router.patch('/hackathons/:id/email-schedule', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ enabled: z.boolean() }).strict(), idParams);
  if (body.enabled && !emailEnabled()) throw new ApiError(503, 'Email delivery has not been configured');
  const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub }, { $set: { autoEmailAt: body.enabled ? new Date(Date.now() + 24 * 60 * 60_000) : null } }, { new: true });
  if (!event) throw new ApiError(404, 'Hackathon not found');
  res.json({ success: true, data: eventData(event) });
});

router.get(['/hackathons/:id/leaderboard', '/hackathons/:id/coverage'], async (req, res) => {
  const { params, query } = validateRequest(req, empty, idParams, z.object({ limit: z.coerce.number().int().min(1).max(500).default(50), ranking: z.enum(['legacy', 'raw', 'zscore']).default('legacy'), roundNumber: roundQuery.optional() }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const roundNumber = query.roundNumber ?? 'all';
  const coverage = await floorCoverage(params.id, roundNumber);
  const leaderboard = (await buildLeaderboard(params.id, query.ranking, undefined, roundNumber)).slice(0, query.limit);
  // Preserve the array consumed by existing organizer clients unless the new query is used.
  res.json({ success: true, data: query.roundNumber !== undefined || req.path.endsWith('/coverage') ? { leaderboard, ...coverage } : leaderboard, ...coverage });
});

const generating = new Set<string>();
router.post('/hackathons/:id/generate-reports', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  if (generating.has(params.id)) throw new ApiError(409, 'Report generation is already running');
  await requireTransactions();
  generating.add(params.id);
  try {
    const snapshot = await normalizeHackathon(params.id);
    const redact = await judgeRedactor(params.id);
    const results: { team: typeof snapshot.reports[number]; envelope: ReturnType<typeof makeEnvelope>; audit: string; warnings: string[] }[] = [];
    let cursor = 0;
    await Promise.all(Array.from({ length: Math.min(3, snapshot.reports.length) }, async () => {
      while (cursor < snapshot.reports.length) {
        const team = snapshot.reports[cursor++]!;
        const observations = snapshot.evaluations.filter((item) => item.teamId.toString() === team.teamId).map((item) => ({ judgeId: item.judgeId.toString(), quickTags: item.quickTags, rawComment: item.rawComment, voiceAudioUrl: item.voiceAudioUrl }));
        const [feedback, audit] = await Promise.all([generateFeedback(params.id, observations, team.winnerGap, redact), auditGithub(team.githubUrl, team.liveUrl)]);
        const anonymousAudit = { ...audit.audit, commitHealth: redact(audit.audit.commitHealth), summary: audit.audit.summary.map(redact) };
        results.push({ team, envelope: makeEnvelope(team, snapshot.sourceHash, feedback.feedback, feedback.status), audit: JSON.stringify(anonymousAudit), warnings: [...feedback.warnings, ...audit.warnings] });
      }
    }));
    await withTransaction(async (session) => {
      const unchanged = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, revision: snapshot.event.revision }, { $inc: { revision: 1 } }, { session });
      if (!unchanged) throw new ApiError(409, 'Evaluations or event data changed during generation. Retry to use the latest scores.');
      if (results.length) await TeamReport.bulkWrite(results.map(({ team, envelope, audit }) => ({ updateOne: {
        filter: { hackathonId: snapshot.event._id, teamId: new mongoose.Types.ObjectId(team.teamId) },
        update: { $set: { rawAvgScore: team.rawAvgScore, normalizedScore: team.normalizedScore, zScore: team.zScore, rank: team.rank,
          percentile: team.percentile, winnerGap: team.winnerGapTotal, aiFeedback: JSON.stringify(envelope), githubAudit: audit } }, upsert: true,
      } })), { session });
    });
    res.json({ success: true, data: { generated: results.length, warnings: results.filter((result) => result.warnings.length).map((result) => ({ teamId: result.team.teamId, messages: [...new Set(result.warnings)] })) } });
  } finally { generating.delete(params.id); }
});

router.patch(['/hackathons/:id/publish', '/hackathons/:id/publish-results'], async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  const event = await withTransaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'live' }, { $set: { status: 'published' }, $inc: { revision: 1 } }, { new: true, session });
    if (!hackathon) throw new ApiError(409, 'Only a live event owned by you can publish results');
    const snapshot = await normalizeHackathon(params.id, session);
    const previous = await TeamReport.find({ hackathonId: params.id }).session(session);
    if (snapshot.reports.length) await TeamReport.bulkWrite(snapshot.reports.map((team) => {
      const old = previous.find((report) => report.teamId.toString() === team.teamId);
      const envelope = old ? readReportEnvelope(old.aiFeedback) : null;
      const unchanged = envelope?.sourceHash === snapshot.sourceHash;
      return { updateOne: {
        filter: { hackathonId: hackathon._id, teamId: new mongoose.Types.ObjectId(team.teamId) },
        update: { $set: { rawAvgScore: team.rawAvgScore, normalizedScore: team.normalizedScore, zScore: team.zScore, rank: team.rank,
          percentile: team.percentile, winnerGap: team.winnerGapTotal,
          aiFeedback: JSON.stringify(unchanged ? envelope : makeEnvelope(team, snapshot.sourceHash)), githubAudit: unchanged ? old!.githubAudit : '' } }, upsert: true,
      } };
    }), { session });
    return hackathon;
  });
  res.json({ success: true, data: { id: event.id, status: event.status } });
});

const templateJson = express.json({ limit: '8mb' });
const templateRaw = raw({ type: ['image/png', 'image/jpeg'], limit: '5mb' });
const templateJsonBody = z.object({
  imageBase64: z.string().min(1),
  originalName: z.string().trim().min(1).max(255).default('template.png'),
  width: z.number().int().min(1).max(20000).optional(),
  height: z.number().int().min(1).max(20000).optional(),
  fields: certificateFieldsSchema.optional(),
}).strict();

router.post('/hackathons/:id/certificate-template', templateRaw, templateJson, async (req, res) => {
  if (!req.is(['application/json', 'image/png', 'image/jpeg'])) {
    throw new ApiError(415, 'Upload a PNG/JPEG binary image or JSON with imageBase64');
  }
  const { params } = validateRequest(req, z.unknown(), idParams);
  const event = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub });
  if (!event) throw new ApiError(404, 'Hackathon not found');

  const db = mongoose.connection.db;
  if (!db) throw new ApiError(503, 'Certificate template storage unavailable');

  let buffer: Buffer;
  let originalName: string;
  let fieldsInput: CertificateField[] | undefined;

  if (Buffer.isBuffer(req.body)) {
    buffer = req.body;
    const rawHeader = typeof req.headers['x-template-name'] === 'string' ? req.headers['x-template-name'].trim() : '';
    originalName = rawHeader.slice(0, 255) || 'certificate-template';
  } else {
    const parsed = templateJsonBody.parse(req.body ?? {});
    const cleaned = parsed.imageBase64.replace(/^data:image\/(?:png|jpeg|jpg);base64,/i, '');
    buffer = Buffer.from(cleaned, 'base64');
    originalName = parsed.originalName;
    fieldsInput = parsed.fields;
  }

  const info = inspectTemplateImage(buffer);
  const bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: CERTIFICATE_BUCKET });
  const upload = bucket.openUploadStream(
    `${event.id}-${Date.now()}.${info.contentType === 'image/png' ? 'png' : 'jpg'}`,
    { metadata: { hackathonId: event._id, contentType: info.contentType, originalName } },
  );

  try {
    await pipeline(Readable.from(buffer), upload);
  } catch (error) {
    await upload.abort().catch(() => undefined);
    throw error;
  }

  const oldFileId = event.certificateTemplate?.fileId;
  const fields = fieldsInput ?? defaultCertificateFields(info.width);
  event.set('certificateTemplate', {
    fileId: upload.id,
    contentType: info.contentType,
    originalName,
    width: info.width,
    height: info.height,
    fields,
  });
  event.revision = (event.revision ?? 0) + 1;

  try {
    await event.save();
  } catch (error) {
    await bucket.delete(upload.id).catch(() => undefined);
    throw error;
  }

  if (oldFileId) {
    await bucket.delete(oldFileId).catch(() => undefined);
  }

  res.status(201).json({ success: true, data: serializeTemplateMetadata(event.certificateTemplate) });
});

router.patch('/hackathons/:id/certificate-template/layout', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ fields: certificateFieldsSchema }).strict(), idParams);
  const event = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub });
  if (!event) throw new ApiError(404, 'Hackathon not found');
  if (!event.certificateTemplate) throw new ApiError(404, 'Upload a certificate template first');

  event.set('certificateTemplate.fields', body.fields);
  event.revision = (event.revision ?? 0) + 1;
  await event.save();

  res.json({ success: true, data: serializeTemplateMetadata(event.certificateTemplate) });
});

router.get('/hackathons/:id/certificate-template/image', async (req, res, next) => {
  const { params } = validateRequest(req, empty, idParams);
  const event = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub }).select('certificateTemplate');
  if (!event) throw new ApiError(404, 'Hackathon not found');
  if (!event.certificateTemplate) throw new ApiError(404, 'Certificate template not found');

  const db = mongoose.connection.db;
  if (!db) throw new ApiError(503, 'Certificate template storage unavailable');
  const bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: CERTIFICATE_BUCKET });
  const file = await bucket.find({ _id: event.certificateTemplate.fileId }).next();
  if (!file) throw new ApiError(404, 'Certificate template image not found');

  res.setHeader('Content-Type', event.certificateTemplate.contentType);
  res.setHeader('Content-Length', file.length);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = bucket.openDownloadStream(file._id);
  res.on('close', () => stream.destroy());
  stream.on('error', (error: Error) => { if (res.headersSent) res.destroy(error); else next(error); });
  stream.pipe(res);
});

router.delete('/hackathons/:id/certificate-template', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  const event = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub });
  if (!event) throw new ApiError(404, 'Hackathon not found');

  const oldFileId = event.certificateTemplate?.fileId;
  event.set('certificateTemplate', null);
  event.revision = (event.revision ?? 0) + 1;
  await event.save();

  if (oldFileId && mongoose.connection.db) {
    const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: CERTIFICATE_BUCKET });
    await bucket.delete(oldFileId).catch(() => undefined);
  }

  res.json({ success: true, data: { deleted: true, certificateTemplate: null } });
});

export default router;
