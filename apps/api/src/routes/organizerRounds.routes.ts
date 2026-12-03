import { Router } from 'express';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ApiError, email, objectId, validateRequest } from '../middleware/auth.js';
import { withTransaction } from '../config/db.js';
import { Hackathon } from '../models/Hackathon.js';
import { Judge } from '../models/Judge.js';
import { Evaluation } from '../models/Evaluation.js';
import { MentorNote } from '../models/MentorNote.js';
import { roundsInput, prepareRounds, getRounds, legacyRubric } from '../services/rounds.service.js';
import { staffRole } from '../services/staffAuth.service.js';
import { groupBy } from '../services/eventContext.service.js';
import { emailEnabled, emailStaffInvitation } from '../services/email.service.js';

const router = Router(); // Mounted inside the authenticated organizer router.
const empty = z.object({}).strict();
const paramsSchema = z.object({ id: objectId }).strict();

router.patch('/hackathons/:id/rounds', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ rounds: roundsInput, targetJudgeCount: z.number().int().min(1).max(100).optional() }).strict(), paramsSchema);
  const rounds = prepareRounds(body.rounds);
  const event = await withTransaction(async (session) => {
    const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'draft' }, { $set: { rounds, rubric: legacyRubric(rounds[0]!), activeRound: 1, ...(body.targetJudgeCount ? { targetJudgeCount: body.targetJudgeCount } : {}) }, $inc: { revision: 1 } }, { new: true, session, runValidators: true });
    if (!event) throw new ApiError(409, 'Rounds can only be edited in your draft event');
    if (await Evaluation.exists({ hackathonId: params.id }).session(session)) throw new ApiError(409, 'Rounds with saved evaluations cannot be replaced');
    return event;
  });
  res.json({ success: true, data: { id: event.id, rounds: getRounds(event), activeRound: event.activeRound, rubric: event.rubric, targetJudgeCount: event.targetJudgeCount } });
});

router.patch('/hackathons/:id/active-round', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ activeRound: z.number().int().min(1).max(5) }).strict(), paramsSchema);
  const event = await withTransaction(async (session) => {
    const current = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' } }, { $inc: { revision: 1 } }, { session });
    if (!current) throw new ApiError(409, 'Editable event not found');
    const rounds = getRounds(current);
    if (!rounds.some((r) => r.roundNumber === body.activeRound)) throw new ApiError(400, 'Round does not exist');
    current.activeRound = body.activeRound;
    current.set('rounds', rounds.map((r) => ({ ...r, isActive: r.roundNumber === body.activeRound })));
    await current.save({ session });
    return current;
  });
  res.json({ success: true, data: { id: event.id, activeRound: event.activeRound, rounds: getRounds(event) } });
});

router.post(['/hackathons/:id/staff', '/hackathons/:id/judges'], async (req, res) => {
  const { body, params } = validateRequest(req, z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().pipe(email), role: staffRole.default('judge'), track: z.string().trim().max(120).default(''), expertise: z.array(z.string().trim().min(1).max(120)).max(30).default([]) }).strict(), paramsSchema);
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const pin = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
  const pinHash = await bcrypt.hash(pin, 12);
  const result = await withTransaction(async (session) => {
    const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' } }, { $inc: { revision: 1 } }, { session });
    if (!event) throw new ApiError(404, 'Editable hackathon not found');
    const existing = await Judge.findOne({ hackathonId: params.id, email: body.email, role: body.role }).session(session);
    if (existing && existing.verified && !existing.revokedAt) throw new ApiError(409, 'This email already has an active invitation for that role');
    const staff = existing ?? new Judge({ hackathonId: params.id });
    staff.set({ ...body, pinHash, verified: true, revokedAt: null });
    await staff.save({ session });
    return { staff, event };
  });
  let emailStatus: 'sent' | 'failed' | 'disabled' = 'disabled';
  if (emailEnabled()) {
    try { await emailStaffInvitation({ email: body.email, name: body.name, role: body.role, eventName: result.event.name, pin }); emailStatus = 'sent'; }
    catch { emailStatus = 'failed'; }
  }
  res.status(201).json({ success: true, data: { id: result.staff.id, hackathonId: params.id, ...body, verified: true, pin, emailStatus } });
});

router.get(['/hackathons/:id/staff', '/hackathons/:id/judges'], async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ role: staffRole.optional() }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const role = query.role ?? (req.path.endsWith('/judges') ? 'judge' : undefined);
  const [staff, evaluations, notes] = await Promise.all([
    Judge.find({ hackathonId: params.id }).sort({ name: 1 }),
    Evaluation.find({ hackathonId: params.id }).select('judgeId teamId roundNumber updatedAt').lean(),
    MentorNote.find({ hackathonId: params.id }).select('mentorId teamId roundNumber updatedAt').lean(),
  ]);
  const notesByMentor = groupBy(notes, (note) => note.mentorId.toString());
  const evaluationsByJudge = groupBy(evaluations, (evaluation) => evaluation.judgeId.toString());
  res.json({ success: true, data: staff.filter((s) => !role || (s.role ?? 'judge') === role).map((s) => {
    const activity = (s.role === 'mentor' ? notesByMentor.get(s.id) : evaluationsByJudge.get(s.id)) ?? [];
    const roundNumbers = [...new Set(activity.map((a) => a.roundNumber ?? 1))].sort();
    const last = activity.map((a) => a.updatedAt).sort((a, b) => b.getTime() - a.getTime())[0];
    return { id: s.id, hackathonId: params.id, name: s.name, email: s.email, role: s.role ?? 'judge', track: s.track, expertise: s.expertise, verified: s.verified, revokedAt: s.revokedAt,
      totalTeams: new Set(activity.map((a) => a.teamId.toString())).size, evaluationCount: activity.length,
      rounds: roundNumbers.map((roundNumber) => { const rows = activity.filter((a) => (a.roundNumber ?? 1) === roundNumber); return { roundNumber, count: rows.length, teamCount: new Set(rows.map((r) => r.teamId.toString())).size }; }),
      lastActivityAt: last?.toISOString() ?? null, lastSyncedAt: last?.toISOString() ?? null };
  }) });
});

router.delete(['/hackathons/:id/staff/:staffId', '/hackathons/:id/judges/:staffId'], async (req, res) => {
  const { params } = validateRequest(req, empty, paramsSchema.extend({ staffId: objectId }));
  await withTransaction(async (session) => {
    const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub }, { $inc: { revision: 1 } }, { session });
    if (!event) throw new ApiError(404, 'Hackathon not found');
    const staff = await Judge.findOneAndUpdate({ _id: params.staffId, hackathonId: params.id }, { $set: { verified: false, revokedAt: new Date() }, $inc: { authVersion: 1 } }, { session });
    if (!staff) throw new ApiError(404, 'Staff member not found');
  });
  res.json({ success: true, data: { id: params.staffId, revoked: true } });
});

router.get('/hackathons/:id/mentor-notes', async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ roundNumber: z.coerce.number().int().min(1).max(5).optional(), teamId: objectId.optional(), mentorId: objectId.optional() }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  res.json({ success: true, data: await MentorNote.find({ hackathonId: params.id, ...query }).sort({ createdAt: -1 }) });
});

router.get('/hackathons/:id/evaluations', async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ roundNumber: z.coerce.number().int().min(1).max(5).optional(), teamId: objectId.optional() }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const filter: Record<string, unknown> = { hackathonId: params.id };
  if (query.roundNumber) filter.roundNumber = query.roundNumber;
  if (query.teamId) filter.teamId = query.teamId;
  const [evaluations, staff] = await Promise.all([
    Evaluation.find(filter).sort({ updatedAt: -1 }).lean(),
    Judge.find({ hackathonId: params.id }).select('name email role verified revokedAt').lean(),
  ]);
  const staffMap = new Map(staff.map((s) => [s._id.toString(), s]));
  res.json({ success: true, data: evaluations.map((e) => ({
    id: e._id.toString(),
    hackathonId: e.hackathonId.toString(),
    teamId: e.teamId.toString(),
    judgeId: e.judgeId.toString(),
    judgeName: staffMap.get(e.judgeId.toString())?.name ?? 'Former judge',
    roundNumber: e.roundNumber ?? 1,
    scores: e.scores,
    quickTags: e.quickTags ?? [],
    rawComment: e.rawComment ?? '',
    voiceAudioUrl: e.voiceAudioUrl ?? '',
    clientUpdatedAt: e.clientUpdatedAt instanceof Date ? e.clientUpdatedAt.toISOString() : e.clientUpdatedAt,
    updatedAt: e.updatedAt instanceof Date ? e.updatedAt.toISOString() : e.updatedAt,
  })) });
});
export default router;
