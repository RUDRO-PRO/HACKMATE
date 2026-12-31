import { allowedOrigins, frontendOrigin } from '../config/origins.js';
import { encryptPin, revealPin } from '../services/teamCredentials.service.js';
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
import { staffPinTag, staffRole } from '../services/staffAuth.service.js';
import { groupBy } from '../services/eventContext.service.js';
import { emailEnabled, emailStaffInvitation } from '../services/email.service.js';

type StaffPass = InstanceType<typeof Judge>;

function pinHistory(staff: StaffPass) {
  const history = new Set(staff.issuedPinTags);
  // Include the current PIN on passes issued before history was tracked.
  const current = revealPin(staff.pinEncrypted);
  if (current) history.add(staffPinTag(staff.id, current));
  return history;
}

// The event write lock serializes allocation, including concurrent resets.
async function freshPin(eventId: string, session: mongoose.ClientSession, staff: StaffPass) {
  const passes = await Judge.find({ hackathonId: eventId, $or: [
    { verified: true, revokedAt: null }, { _id: staff.id },
  ] }).select('+pinHash +pinEncrypted').session(session);
  const used = new Set<string>();
  const history = pinHistory(staff);
  const hashes: string[] = [];
  for (const pass of passes) {
    const pin = revealPin(pass.pinEncrypted);
    if (pin) used.add(pin);
    if (pass.pinHash && (!pin || pass.id === staff.id)) hashes.push(pass.pinHash);
  }
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    const pin = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
    const tag = staffPinTag(staff.id, pin);
    if (used.has(pin) || history.has(tag)) continue;
    if ((await Promise.all(hashes.map(hash => bcrypt.compare(pin, hash)))).some(Boolean)) continue;
    history.add(tag);
    const credentials = {
      pinHash: await bcrypt.hash(pin, 12), pinEncrypted: protectPin(pin),
      issuedPinTags: [...history], checkedInAt: null,
    };
    return { pin, credentials };
  }
}
function protectPin(pin: string) {
  try { return encryptPin(pin); }
  catch { throw new ApiError(503, 'Staff PIN storage is unavailable. Check the server credential key.'); }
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
      s.assignedCriteria.length && rounds.some(r => (!s.assignedRounds?.length || s.assignedRounds.includes(r.roundNumber)) &&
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
  const { body, params } = validateRequest(req, z.object({ name: z.string().trim().min(1).max(120), email: z.string().trim().pipe(z.union([email, z.literal('')])).default(''), role: staffRole.default('judge'),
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
    const existing = body.email ? await Judge.findOne({ hackathonId: params.id, email: body.email, role: body.role }).select('+issuedPinTags +pinEncrypted').session(session) : null;
    if (existing && existing.verified && !existing.revokedAt) throw new ApiError(409, 'This email already has an active invitation for that role');
    const staff = existing ?? new Judge({ hackathonId: params.id });
    const fresh = await freshPin(params.id, session, staff);
    pin = fresh.pin;
    if (existing) staff.authVersion = (staff.authVersion ?? 0) + 1;
    staff.set({ ...body, ...fresh.credentials, verified: true, revokedAt: null });
    await staff.save({ session });
    return { staff, event };
  });
  const origin = req.get('origin');
  const url = new URL('/judge/login', origin && allowedOrigins.has(origin) ? origin : frontendOrigin);
  url.searchParams.set('e', params.id);
  url.searchParams.set(body.email ? 'email' : 'pass', body.email || result.staff.id);
  const inviteUrl = url.href;
  let emailStatus: 'sent' | 'failed' | 'disabled' = 'disabled';
  if (body.email && emailEnabled()) {
    try {
      await emailStaffInvitation({ email: body.email, name: body.name, role: body.role, eventName: result.event.name, pin, inviteUrl });
      emailStatus = 'sent';
    } catch { emailStatus = 'failed'; }
  }
  const message = !body.email ? 'Pass created — share the invite link and PIN privately.'
    : emailStatus === 'sent' ? 'Pass created and invitation emailed.'
    : emailStatus === 'failed' ? 'Pass created — email delivery failed, share PIN/link manually'
    : 'Pass created — email not configured, share PIN/link manually';
  res.status(201).json({ success: true, data: { id: result.staff.id, hackathonId: params.id, ...body,
    verified: true, pin, emailStatus, emailSent: emailStatus === 'sent', inviteUrl, message,
    status: 'Invited', tablesScoredCount: 0, lastActiveAt: null } });
});

router.get(['/hackathons/:id/staff', '/hackathons/:id/judges'], async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ role: staffRole.optional() }).strict());
  const role = query.role ?? (req.path.endsWith('/judges') ? 'judge' : undefined);
  const [current, activeTeams, staff, allEvaluations, allNotes] = await Promise.all([
    Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub }).select('activeRound organizerId').lean(),
    Team.find({ hackathonId: params.id, archivedAt: null }).select('name tableNumber').lean(),
    Judge.find({ hackathonId: params.id }).select('+pinEncrypted').sort({ name: 1 }).lean(),
    Evaluation.find({ hackathonId: params.id }).select('judgeId teamId roundNumber updatedAt').lean(),
    MentorNote.find({ hackathonId: params.id }).select('mentorId teamId roundNumber updatedAt').lean(),
  ]);
  if (!current) throw new ApiError(404, 'Hackathon not found');
  const activeIds = new Set(activeTeams.map(t => String(t._id)));
  const evaluations = allEvaluations.filter(e => activeIds.has(String(e.teamId)));
  const notes = allNotes.filter(n => activeIds.has(String(n.teamId)));
  const notesByMentor = groupBy(notes, (note) => note.mentorId.toString());
  const evaluationsByJudge = groupBy(evaluations, (evaluation) => evaluation.judgeId.toString());
  res.json({ success: true, data: staff.filter((s) => !role || (s.role ?? 'judge') === role).map((s) => {
    const sid = String(s._id);
    const activity = (s.role === 'mentor' ? notesByMentor.get(sid) : evaluationsByJudge.get(sid)) ?? [];
    const roundNumbers = [...new Set(activity.map((a) => a.roundNumber ?? 1))].sort();
    const last = activity.map(a => a.updatedAt).filter(d => Number.isFinite(d?.getTime())).sort((a,b) => b.getTime() - a.getTime())[0];
    const round = current.activeRound ?? 1;
    const assigned = activeTeams.filter(t => {
      const tid = String(t._id);
      return (!s.assignedTeams?.length || s.assignedTeams.includes(tid)) &&
        (!s.assignedRounds?.length || s.assignedRounds.includes(round));
    });
    const done = new Set(activity.filter(a => (a.roundNumber ?? 1) === round).map(a => a.teamId.toString()));
    const coverage = assigned.map(t => { const tid = String(t._id); return { id: tid, name: t.name, table: t.tableNumber, synced: done.has(tid) }; });
    const lifecycle = !s.verified || s.revokedAt ? 'Revoked' : coverage.length && coverage.every(t => t.synced) ? 'Completed'
      : activity.length ? 'Evaluating' : s.checkedInAt ? 'Checked in' : 'Invited';
    return { lifecycle, status: lifecycle, tablesScoredCount: done.size, lastActiveAt: last?.toJSON() ?? s.checkedInAt?.toJSON() ?? null,
      coverage, organization: s.organization ?? '', assignedRounds: s.assignedRounds ?? [], assignedCriteria: s.assignedCriteria ?? [],
      pin: s.verified && !s.revokedAt && s.pinEncrypted ? revealPin(s.pinEncrypted) : null, id: sid, hackathonId: params.id, name: s.name, email: s.email, role: (s.role ?? 'judge').toUpperCase(), track: s.track ?? '', expertise: s.expertise ?? [], verified: s.verified, revokedAt: s.revokedAt,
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

    const replacement = await withTransaction(async session => {
      const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub }, { $inc: { revision: 1 } }, { session });
      if (!event) throw new ApiError(404, 'Hackathon not found');
      const staff = await Judge.findOne({ _id: params.staffId, hackathonId: params.id, revokedAt: null }).select('+issuedPinTags +pinEncrypted').session(session);
      if (!staff || staff.name !== body.confirmation) throw new ApiError(400, 'Enter the exact staff name.');
      const fresh = reset ? await freshPin(params.id, session, staff) : null;
      const change = fresh?.credentials ?? {
        verified: false, revokedAt: new Date(), pinEncrypted: null, issuedPinTags: [...pinHistory(staff)],
      };
      await staff.updateOne({ $set: change, $inc: { authVersion: 1 } }, { session });
      await mongoose.connection.collection('rosterAudit').insertOne({ eventId: params.id, actor: req.auth!.sub,
        staffId: staff.id, action: reset ? 'reset-staff-pin' : 'revoke', at: new Date() }, { session });
      return fresh?.pin ?? null;
    });
    res.json({ success: true, data: { id: params.staffId, revoked: !reset, pin: replacement } });
  });
}

router.get('/hackathons/:id/mentor-notes', async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ roundNumber: z.coerce.number().int().min(1).max(5).optional(), teamId: objectId.optional(), mentorId: objectId.optional() }).strict());
  const [exists, active] = await Promise.all([
    Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub }),
    Team.find({ hackathonId: params.id, ...(query.teamId ? { _id: query.teamId } : {}) }).select('_id').lean(),
  ]);
  if (!exists) throw new ApiError(404, 'Hackathon not found');
  res.json({ success: true, data: await MentorNote.find({ hackathonId: params.id, ...query, teamId: { $in: active.map(t => t._id) } }).sort({ createdAt: -1 }).lean() });
});

router.get('/hackathons/:id/evaluations', async (req, res) => {
  const { params, query } = validateRequest(req, empty, paramsSchema, z.object({ roundNumber: z.coerce.number().int().min(1).max(5).optional(), teamId: objectId.optional() }).strict());
  const filter: Record<string, unknown> = { hackathonId: params.id };
  if (query.roundNumber) filter.roundNumber = query.roundNumber;
  const [exists, active, staff] = await Promise.all([
    Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub }),
    Team.find({ hackathonId: params.id, ...(query.teamId ? { _id: query.teamId } : {}) }).select('_id').lean(),
    Judge.find({ hackathonId: params.id }).select('name email role verified revokedAt').lean(),
  ]);
  if (!exists) throw new ApiError(404, 'Hackathon not found');
  filter.teamId = { $in: active.map(t => t._id) };
  const evaluations = await Evaluation.find(filter).sort({ updatedAt: -1 }).lean();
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
