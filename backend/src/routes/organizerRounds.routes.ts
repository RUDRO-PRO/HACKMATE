import { encryptPin, decryptPin } from '../services/teamCredentials.service.js';
import mongoose from 'mongoose';
import { Router } from 'express';
import { z } from 'zod';
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { ApiError, email, objectId, validateRequest } from '../middleware/auth.js';
import { withTransaction } from '../config/db.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { Judge } from '../models/Judge.js';
import { Evaluation } from '../models/Evaluation.js';
import { MentorNote } from '../models/MentorNote.js';
import { roundsInput, prepareRounds, getRounds, legacyRubric } from '../services/rounds.service.js';
import { staffRole } from '../services/staffAuth.service.js';
import { groupBy } from '../services/eventContext.service.js';
import { emailEnabled, emailStaffInvitation } from '../services/email.service.js';

async function freshPin(hashes:string[]){
  const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for(;;){
    const pin=Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('');
    if(!(await Promise.all(hashes.map(hash=>bcrypt.compare(pin,hash)))).some(Boolean))return pin;
  }
}
const router = Router(); // Mounted inside the authenticated organizer router.
const empty = z.object({}).strict();
const paramsSchema = z.object({ id: objectId }).strict();

router.patch('/hackathons/:id/rounds', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ rounds: roundsInput, targetJudgeCount: z.number().int().min(1).max(100).optional() }).strict(), paramsSchema);
  const rounds = prepareRounds(body.rounds);
  const event = await withTransaction(async (session) => {
    const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'draft' }, { $set: { rounds, rubric: legacyRubric(rounds[0]!), activeRound: 1, ...(body.targetJudgeCount ? { targetJudgeCount: body.targetJudgeCount } : {}) }, $inc: { revision: 1 } }, { new: true, session, runValidators: true });
    if (!event) throw new ApiError(409, 'Rounds can only be edited in your draft event');
    const assigned = await Judge.find({ hackathonId: params.id, verified: true, revokedAt: null }).select('assignedRounds assignedCriteria').session(session);
    if (assigned.some(s => s.assignedRounds.some(n => !rounds.some(r => r.roundNumber === n)) ||
      s.assignedCriteria.length && rounds.some(r => (!s.assignedRounds.length || s.assignedRounds.includes(r.roundNumber)) &&
        !r.criteria.some(c => s.assignedCriteria.includes(c.id))))) throw new ApiError(409, 'The new rounds conflict with existing staff assignments.');
    if (await Evaluation.exists({ hackathonId: params.id }).session(session)) throw new ApiError(409, 'Rounds with saved evaluations cannot be replaced');
    return event;
  });
  res.json({ success: true, data: { id: event.id, rounds: getRounds(event), activeRound: event.activeRound, rubric: event.rubric, targetJudgeCount: event.targetJudgeCount } });
});

router.patch('/hackathons/:id/active-round', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ activeRound: z.number().int().min(1).max(5) }).strict(), paramsSchema);
  const event = await withTransaction(async (session) => {
    const current = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' }, finalizedAt: null }, { $inc: { revision: 1 } }, { session });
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
  const { body, params } = validateRequest(req, z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().pipe(email), role: staffRole.default('judge'),
    organization: z.string().trim().max(180).default(''),
    assignedRounds: z.array(z.number().int().min(1).max(5)).max(5).default([]),
    assignedTeams: z.array(objectId).max(500).default([]),
    assignedCriteria: z.array(z.string().min(1).max(120)).max(250).default([]),
    track: z.string().trim().max(120).default(''), expertise: z.array(z.string().trim().min(1).max(120)).max(30).default([]) }).strict(), paramsSchema);
  let pin='';
  const result = await withTransaction(async (session) => {
    const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' }, finalizedAt: null }, { $inc: { revision: 1 } }, { session });
    if (!event) throw new ApiError(404, 'Editable hackathon not found');
    const rounds = getRounds(event);
    if (body.assignedRounds.some(n => !rounds.some(r => r.roundNumber === n)) ||
        body.assignedTeams.length && await Team.countDocuments({ hackathonId: params.id, _id: { $in: body.assignedTeams } }).session(session) !== body.assignedTeams.length)
      throw new ApiError(400, 'Select rounds and teams within this event.');
    const selected = rounds.filter(r => !body.assignedRounds.length || body.assignedRounds.includes(r.roundNumber));
    if (body.assignedCriteria.length && (body.role !== 'judge' ||
      body.assignedCriteria.some(id => !selected.some(r => r.criteria.some(c => c.id === id))) ||
      selected.some(r => !r.criteria.some(c => body.assignedCriteria.includes(c.id)))))
      throw new ApiError(400, 'Select at least one valid criterion in each assigned round.');
    const existing = await Judge.findOne({ hackathonId: params.id, email: body.email, role: body.role }).session(session);
    if (existing && existing.verified && !existing.revokedAt) throw new ApiError(409, 'This email already has an active invitation for that role');
    const sameEmail=await Judge.find({hackathonId:params.id,email:body.email}).select('+pinHash').session(session);
    pin=await freshPin(sameEmail.map(s=>s.pinHash));
    const pinHash=await bcrypt.hash(pin,12);
    if(existing)existing.authVersion=(existing.authVersion??0)+1;
    const staff = existing ?? new Judge({ hackathonId: params.id });
    staff.set({ ...body, pinHash, pinEncrypted: encryptPin(pin), checkedInAt: null, verified: true, revokedAt: null });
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
  const current = await Hackathon.findById(params.id).orFail();
  const activeTeams = await Team.find({ hackathonId: params.id }).select('name tableNumber');
  const [staff, evaluations, notes] = await Promise.all([
    Judge.find({ hackathonId: params.id }).select('+pinEncrypted').sort({ name: 1 }),
    Evaluation.find({ hackathonId: params.id, teamId: { $in: activeTeams.map(t => t._id) } }).select('judgeId teamId roundNumber updatedAt').lean(),
    MentorNote.find({ hackathonId: params.id, teamId: { $in: activeTeams.map(t => t._id) } }).select('mentorId teamId roundNumber updatedAt').lean(),
  ]);
  const notesByMentor = groupBy(notes, (note) => note.mentorId.toString());
  const evaluationsByJudge = groupBy(evaluations, (evaluation) => evaluation.judgeId.toString());
  res.json({ success: true, data: staff.filter((s) => !role || (s.role ?? 'judge') === role).map((s) => {
    const activity = (s.role === 'mentor' ? notesByMentor.get(s.id) : evaluationsByJudge.get(s.id)) ?? [];
    const roundNumbers = [...new Set(activity.map((a) => a.roundNumber ?? 1))].sort();
    const last = activity.map((a) => a.updatedAt).sort((a, b) => b.getTime() - a.getTime())[0];
    const round = current.activeRound ?? 1;
    const assigned = activeTeams.filter(t => (!s.assignedTeams.length || s.assignedTeams.includes(t.id)) &&
      (!s.assignedRounds.length || s.assignedRounds.includes(round)));
    const done = new Set(activity.filter(a => (a.roundNumber ?? 1) === round).map(a => a.teamId.toString()));
    const coverage = assigned.map(t => ({ id: t.id, name: t.name, table: t.tableNumber, synced: done.has(t.id) }));
    const lifecycle = !s.verified || s.revokedAt ? 'Revoked' : coverage.length && coverage.every(t => t.synced) ? 'Completed'
      : activity.length ? 'Evaluating' : s.checkedInAt ? 'Checked in' : 'Invited';
    return { lifecycle, coverage, organization: s.organization, assignedRounds: s.assignedRounds, assignedCriteria: s.assignedCriteria,
      pin: s.verified && !s.revokedAt && s.pinEncrypted ? decryptPin(s.pinEncrypted) : null, id: s.id, hackathonId: params.id, name: s.name, email: s.email, role: s.role ?? 'judge', track: s.track, expertise: s.expertise, verified: s.verified, revokedAt: s.revokedAt,
      totalTeams: new Set(activity.map((a) => a.teamId.toString())).size, evaluationCount: activity.length,
      rounds: roundNumbers.map((roundNumber) => { const rows = activity.filter((a) => (a.roundNumber ?? 1) === roundNumber); return { roundNumber, count: rows.length, teamCount: new Set(rows.map((r) => r.teamId.toString())).size }; }),
      lastActivityAt: last?.toISOString() ?? null, lastSyncedAt: last?.toISOString() ?? null };
  }) });
});

const staffParams = paramsSchema.extend({ staffId: objectId });
router.get('/hackathons/:id/score-history', async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ teamId: objectId }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const data = await mongoose.connection.collection('scoreHistory').find({ eventId: params.id, teamId: query.teamId }).sort({ at: -1 }).toArray();
  res.json({ success: true, data });
});

for (const reset of [true, false]) {
  const paths = reset ? ['/hackathons/:id/staff/:staffId/reset-pin'] : ['/hackathons/:id/staff/:staffId', '/hackathons/:id/judges/:staffId'];
  router[reset ? 'post' : 'delete'](paths, async (req, res) => {
    const { params, body } = validateRequest(req, z.object({ confirmation: z.string(), reason: z.string().max(500).optional() }), staffParams);

    await withTransaction(async session => {
      const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub }, { $inc: { revision: 1 } }, { session });
      if (!event) throw new ApiError(404, 'Hackathon not found');
      const staff = await Judge.findOne({ _id: params.staffId, hackathonId: params.id, revokedAt: null }).session(session);
      if (!staff || staff.name !== body.confirmation) throw new ApiError(400, 'Enter the exact staff name.');
      const hashes = reset ? await Judge.find({hackathonId:params.id,email:staff.email}).select('+pinHash').session(session) : [];
      const pin = reset ? await freshPin(hashes.map(s=>s.pinHash)) : '';
      const change = reset ? { pinHash: await bcrypt.hash(pin, 12), pinEncrypted: encryptPin(pin), checkedInAt: null }
        : { verified: false, revokedAt: new Date(), pinEncrypted: null };
      await staff.updateOne({ $set: change, $inc: { authVersion: 1 } }, { session });
      await mongoose.connection.collection('rosterAudit').insertOne({ eventId: params.id, actor: req.auth!.sub,
        staffId: staff.id, action: reset ? 'reset-staff-pin' : 'revoke', at: new Date() }, { session });
    });
    res.json({ success: true, data: { id: params.staffId, revoked: !reset } });
  });
}

router.get('/hackathons/:id/mentor-notes', async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ roundNumber: z.coerce.number().int().min(1).max(5).optional(), teamId: objectId.optional(), mentorId: objectId.optional() }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const active = await Team.find({ hackathonId: params.id, ...(query.teamId ? { _id: query.teamId } : {}) }).select('_id');
  res.json({ success: true, data: await MentorNote.find({ hackathonId: params.id, ...query, teamId: { $in: active.map(t => t._id) } }).sort({ createdAt: -1 }) });
});

router.get('/hackathons/:id/evaluations', async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ roundNumber: z.coerce.number().int().min(1).max(5).optional(), teamId: objectId.optional() }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const filter: Record<string, unknown> = { hackathonId: params.id };
  if (query.roundNumber) filter.roundNumber = query.roundNumber;
  const active = await Team.find({ hackathonId: params.id, ...(query.teamId ? { _id: query.teamId } : {}) }).select('_id');
  filter.teamId = { $in: active.map(t => t._id) };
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
