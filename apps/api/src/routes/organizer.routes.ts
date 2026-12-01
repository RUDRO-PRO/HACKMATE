import { randomInt } from 'node:crypto';
import { Router } from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { parse } from 'csv-parse/sync';
import { z } from 'zod';
import { ApiError, authenticate, email, httpUrl, objectId, requireRole, rubricId, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { Judge } from '../models/Judge.js';
import { Evaluation } from '../models/Evaluation.js';
import { TeamReport } from '../models/TeamReport.js';

const router = Router();
router.use(authenticate, requireRole('organizer'));
const empty = z.object({}).strict();
const idParams = z.object({ id: objectId }).strict();
const rubric = z.array(z.object({ id: rubricId, label: z.string().trim().min(1).max(120), maxScore: z.number().positive().max(100) }).strict())
  .min(1).max(50)
  .refine((items) => new Set(items.map((item) => item.id)).size === items.length, 'Rubric IDs must be unique')
  .refine((items) => Math.abs(items.reduce((sum, item) => sum + item.maxScore, 0) - 100) < 1e-8, 'Rubric maximum scores must total 100');
const teamInput = z.object({
  name: z.string().trim().min(1).max(120),
  tableNumber: z.union([z.number(), z.string().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().positive().max(100_000)),
  githubUrl: httpUrl.or(z.literal('')).default(''),
  liveUrl: httpUrl.or(z.literal('')).default(''),
  leaderEmail: email,
}).strict();
const teamArray = z.array(teamInput).min(1).max(500)
  .refine((teams) => new Set(teams.map((team) => team.tableNumber)).size === teams.length, 'Table numbers must be unique');

function generatePin(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
}

router.post('/hackathons', async (req, res) => {
  const { body } = validateRequest(req, z.object({
    name: z.string().trim().min(1).max(120),
    date: z.union([z.iso.datetime({ offset: true }), z.iso.date()]).transform((value) => new Date(value)),
    rubric,
    status: z.enum(['draft', 'live']).default('draft'),
    normalizationEnabled: z.boolean().default(false),
    autoEmailAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value)).nullable().default(null),
  }).strict());
  const hackathon = await Hackathon.create({ ...body, organizerId: req.auth!.sub });
  res.status(201).json({ success: true, data: {
    id: hackathon.id, organizerId: hackathon.organizerId.toString(), name: hackathon.name,
    date: hackathon.date.toISOString(), rubric: hackathon.rubric, status: hackathon.status,
    normalizationEnabled: hackathon.normalizationEnabled, autoEmailAt: hackathon.autoEmailAt?.toISOString() ?? null,
  } });
});

router.post('/hackathons/:id/teams/bulk', async (req, res) => {
  const { body, params } = validateRequest(req, z.union([
    teamArray, z.object({ teams: teamArray }).strict(),
    z.object({ csv: z.string().min(1).max(1_000_000) }).strict(), z.string().min(1).max(1_000_000),
  ]), idParams);
  let input: unknown;
  if (typeof body === 'string' || ('csv' in body)) {
    try {
      input = parse(typeof body === 'string' ? body : body.csv, {
        bom: true, columns: (headers: string[]) => {
          if (new Set(headers).size !== headers.length) throw new Error('Duplicate headers');
          return headers;
        }, trim: true, skip_empty_lines: true, max_record_size: 10_000, to: 501,
      });
    } catch {
      throw new ApiError(400, 'Invalid CSV; use name,tableNumber,githubUrl,liveUrl,leaderEmail headers');
    }
  } else input = Array.isArray(body) ? body : body.teams;
  const teams = teamArray.parse(input);
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' } })) {
    throw new ApiError(404, 'Editable hackathon not found');
  }
  const credentials: (z.infer<typeof teamInput> & { pin: string; pinHash: string })[] = [];
  for (const team of teams) {
    const pin = generatePin();
    credentials.push({ ...team, pin, pinHash: await bcrypt.hash(pin, 12) });
  }
  const result = await mongoose.connection.transaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate(
      { _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' } },
      { $inc: { teamSequence: teams.length, revision: 1 } }, { new: true, session },
    ).select('+teamSequence');
    if (!hackathon) throw new ApiError(404, 'Editable hackathon not found');
    const start = hackathon.teamSequence - teams.length + 1;
    const prefix = hackathon.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'HACK';
    const created = await Team.insertMany(credentials.map(({ pin: _pin, ...team }, index) => ({
      ...team, hackathonId: hackathon._id,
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

router.post('/hackathons/:id/judges', async (req, res) => {
  const { body, params } = validateRequest(req, z.object({ name: z.string().trim().min(1).max(120), email }).strict(), idParams);
  const pin = generatePin();
  const pinHash = await bcrypt.hash(pin, 12);
  const judge = await mongoose.connection.transaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate(
      { _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' } },
      { $inc: { revision: 1 } }, { session },
    );
    if (!hackathon) throw new ApiError(404, 'Editable hackathon not found');
    const [created] = await Judge.create([{ ...body, hackathonId: params.id, pinHash, verified: true }], { session });
    return created!;
  });
  res.status(201).json({ success: true, data: { id: judge.id, hackathonId: params.id, name: judge.name, email: judge.email, verified: true, pin } });
});

export async function buildLeaderboard(id: string, ranking: 'legacy' | 'raw' | 'zscore' = 'legacy', session?: mongoose.ClientSession) {
  const hackathon = await Hackathon.findById(id).session(session ?? null);
  if (!hackathon) throw new ApiError(404, 'Hackathon not found');
  const evaluations = await Evaluation.find({ hackathonId: id }).session(session ?? null).lean();
  const totals = evaluations.map((item) => ({ teamId: item.teamId.toString(), judgeId: item.judgeId.toString(), scores: item.scores, total: Object.values(item.scores).reduce((sum, value) => sum + value, 0) }));
  const globalMean = totals.reduce((sum, item) => sum + item.total, 0) / (totals.length || 1);
  const judges = new Map<string, { sum: number; squares: number; count: number }>();
  for (const item of totals) {
    const stats = judges.get(item.judgeId) ?? { sum: 0, squares: 0, count: 0 };
    stats.sum += item.total; stats.squares += item.total ** 2; stats.count++;
    judges.set(item.judgeId, stats);
  }
  const scores = new Map<string, { raw: number; adjusted: number; z: number; count: number; categories: Record<string, number> }>();
  for (const item of totals) {
    const judge = judges.get(item.judgeId)!;
    const mean = judge.sum / judge.count;
    const deviation = Math.sqrt(Math.max(0, judge.squares / judge.count - mean ** 2));
    const stats = scores.get(item.teamId) ?? { raw: 0, adjusted: 0, z: 0, count: 0, categories: {} };
    stats.raw += item.total;
    stats.adjusted += Math.min(100, Math.max(0, item.total + globalMean - mean));
    stats.z += deviation > 1e-8 ? (item.total - mean) / deviation : 0;
    stats.count++;
    for (const [key, value] of Object.entries(item.scores)) stats.categories[key] = (stats.categories[key] ?? 0) + value;
    scores.set(item.teamId, stats);
  }
  const teams = await Team.find({ hackathonId: id, _id: { $in: [...scores.keys()] } }).session(session ?? null).select('name teamCode tableNumber').lean();
  const reports = await TeamReport.find({ hackathonId: id }).session(session ?? null).select('teamId aiFeedback').lean();
  const ready = new Set(reports.filter((report) => report.aiFeedback.trim()).map((report) => report.teamId.toString()));
  return teams.map((team) => {
    const stats = scores.get(team._id.toString())!;
    return {
      teamId: team._id.toString(), name: team.name, teamCode: team.teamCode, tableNumber: team.tableNumber,
      rawAvgScore: stats.raw / stats.count,
      normalizedScore: hackathon.normalizationEnabled ? stats.adjusted / stats.count : stats.raw / stats.count,
      zScore: stats.z / stats.count, evaluationCount: stats.count,
      categoryScores: Object.fromEntries(Object.entries(stats.categories).map(([key, value]) => [key, value / stats.count])),
      feedbackStatus: ready.has(team._id.toString()) ? 'ready' as const : 'pending' as const,
    };
  }).sort((a, b) => (ranking === 'zscore' ? b.zScore - a.zScore : ranking === 'raw' ? b.rawAvgScore - a.rawAvgScore : b.normalizedScore - a.normalizedScore) || a.teamCode.localeCompare(b.teamCode))
    .map((team, index) => ({ ...team, rank: index + 1 }));
}

export const emailEnabled = (): boolean => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

function eventData(event: mongoose.HydratedDocument<mongoose.InferSchemaType<typeof Hackathon.schema>>) {
  return { id: event.id as string, organizerId: event.organizerId.toString(), name: event.name, date: event.date.toISOString(), rubric: event.rubric, status: event.status, normalizationEnabled: event.normalizationEnabled, autoEmailAt: event.autoEmailAt?.toISOString() ?? null };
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
    Team.countDocuments({ hackathonId: params.id }), Judge.countDocuments({ hackathonId: params.id, verified: true }),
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
  const teams = await Team.find({ hackathonId: params.id }).sort({ tableNumber: 1 });
  res.json({ success: true, data: teams.map((team) => ({ id: team.id, hackathonId: params.id, name: team.name, teamCode: team.teamCode, tableNumber: team.tableNumber, githubUrl: team.githubUrl, liveUrl: team.liveUrl, leaderEmail: team.leaderEmail })) });
});

router.get('/hackathons/:id/judges', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const judges = await Judge.find({ hackathonId: params.id }).sort({ name: 1 });
  const counts = await Evaluation.aggregate<{ _id: mongoose.Types.ObjectId; count: number; lastSyncedAt: Date }>([
    { $match: { hackathonId: new mongoose.Types.ObjectId(params.id) } },
    { $group: { _id: '$judgeId', count: { $sum: 1 }, lastSyncedAt: { $max: '$updatedAt' } } },
  ]);
  res.json({ success: true, data: judges.map((judge) => {
    const stats = counts.find((count) => count._id.toString() === judge.id);
    return { id: judge.id, hackathonId: params.id, name: judge.name, email: judge.email, verified: judge.verified, evaluationCount: stats?.count ?? 0, lastSyncedAt: stats?.lastSyncedAt?.toISOString() ?? null };
  }) });
});

router.patch('/hackathons/:id/open', async (req, res) => {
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

router.get('/hackathons/:id/leaderboard', async (req, res) => {
  const { params, query } = validateRequest(req, empty, idParams, z.object({ limit: z.coerce.number().int().min(1).max(50).default(50), ranking: z.enum(['legacy', 'raw', 'zscore']).default('legacy') }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  res.json({ success: true, data: (await buildLeaderboard(params.id, query.ranking)).slice(0, query.limit) });
});

router.patch('/hackathons/:id/publish', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  const event = await mongoose.connection.transaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub }, { $set: { status: 'published' }, $inc: { revision: 1 } }, { new: true, session });
    if (!hackathon) throw new ApiError(404, 'Hackathon not found');
    const ranked = await buildLeaderboard(params.id, hackathon.normalizationEnabled ? 'zscore' : 'raw', session);
    if (ranked.length) await TeamReport.bulkWrite(ranked.map((team) => ({ updateOne: {
      filter: { hackathonId: hackathon._id, teamId: new mongoose.Types.ObjectId(team.teamId) },
      update: { $set: { rawAvgScore: team.rawAvgScore, normalizedScore: team.normalizedScore, zScore: team.zScore, rank: team.rank,
        percentile: ranked.length === 1 ? 100 : (ranked.length - team.rank) / (ranked.length - 1) * 100,
        winnerGap: Math.max(0, hackathon.normalizationEnabled ? ranked[0]!.zScore - team.zScore : ranked[0]!.rawAvgScore - team.rawAvgScore) },
        $setOnInsert: { aiFeedback: '', githubAudit: '' } }, upsert: true,
    } })), { session });
    return hackathon;
  });
  res.json({ success: true, data: { id: event.id, status: event.status } });
});

export default router;
