import { CERTIFICATE_FIELD_LABELS } from '../../../packages/shared/src/constants.js';
import { loadImage } from '@napi-rs/canvas';
import { signatureSize } from '../../../packages/shared/src/certificateLayout.js';
import { deleteSignatures, signaturesSchema, stageSignatures } from '../services/signature.service.js';
import certificates from './certificates.routes.js';
import history from './history.routes.js';
import { rankTeams } from '../services/scoring.service.js';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express, { Router, raw } from 'express';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { assignRosterTables, teamMembers, teamMetadata } from '../../../packages/shared/src/teamMetadata.js';
import { parseTeamImport } from '../services/teamImport.service.js';
import { encryptPin, revealPin } from '../services/teamCredentials.service.js';
import { z } from 'zod';
import { ApiError, authenticate, objectId, requireRole, rubricId, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team, makeParticipants, legacyParticipants, activeNames } from '../models/Team.js';
import { Judge } from '../models/Judge.js';
import { Evaluation } from '../models/Evaluation.js';
import { MentorNote } from '../models/MentorNote.js';
import { TeamReport } from '../models/TeamReport.js';
import { normalizeHackathon, makeEnvelope, readReportEnvelope, fallbackFeedback } from '../services/normalization.service.js';
import { startReportJob, reportJobStatus } from '../services/reportJobs.service.js';
import { loadEventContext, type EventContext } from '../services/eventContext.service.js';
import organizerRounds from './organizerRounds.routes.js';
import { roundsInput, getRounds, prepareRounds, legacyRubric, roundQuery } from '../services/rounds.service.js';
import { floorCoverage, liveFloor } from '../services/coverage.service.js';
import { subscribeFloorUpdates } from '../services/floorEvents.js';
import { emailEnabled, emailConfigurationError } from '../services/email.service.js';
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
const streamPath = '/hackathons/:id/floor/stream';
const floorTickets = new Map<string, { id: string; authorization: string; expires: number }>();

// Redeem a one-use EventSource ticket before the normal session and ownership checks.
router.get(streamPath, (req, _res, next) => {
  const token = req.query.token;
  if (!req.headers.authorization && typeof token === 'string') {
    const ticket = floorTickets.get(token);
    if (!ticket || ticket.id !== req.params.id || ticket.expires <= Date.now()) throw new ApiError(401, 'Invalid floor ticket');
    floorTickets.delete(token);
    req.headers.authorization = ticket.authorization;
  }
  next();
});
router.use(authenticate, requireRole('organizer'));
import { batches } from '../services/certificateBatch.js';
import { issue, issues, validName } from '../services/issuance.service.js';
router.use(['/hackathons/:id','/drafts/:id'],async(req,_res,next)=>{
  const writing = !['GET','HEAD'].includes(req.method);
  if (req.baseUrl.includes('/drafts/') && (!writing || req.params.id === 'new')) return next();
  const event = await Hackathon.findOne({ _id:objectId.parse(req.params.id), organizerId:req.auth!.sub })
    .select('archivedAt').lean();
  if (!event) throw new ApiError(404,'Hackathon not found');
  if (writing && event.archivedAt) throw new ApiError(409,'Archived events are read-only. Restore a backup to create an editable copy.');
  next();
});
router.use('/hackathons/:id/certificates', certificates);
router.use(history);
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
  const incoming = parseTeamImport(req.body, true);
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' }, finalizedAt: null })) {
    throw new ApiError(409, 'The roster is locked.');
  }
  await requireTransactions();
  const importKey = z.string().uuid().optional().parse(req.body?.importKey);
  const importFingerprint = importKey ? createHash('sha256').update(JSON.stringify(incoming)).digest('hex') : undefined;
  const batches = mongoose.connection.collection<{ _id: string; fingerprint: string; ids: string[] }>('rosterImports');
  const batchIndex = z.number().int().min(0).max(499).optional().parse(req.body?.batchIndex);
  const batchId = params.id + ':' + importKey + (batchIndex === undefined ? '' : ':' + batchIndex);
  const supplied = incoming.map(t => t.tableNumber.toLowerCase());
  const existing = await Team.find({ hackathonId: params.id, tableKey: { $in: supplied } }).select('+tableKey');
  const known = new Set(existing.map(t => t.tableKey));
  const credentials = new Map<number, { pinEncrypted: string; pinHash: string }>();
  for (const [index, key] of supplied.entries()) {
    if (known.has(key)) continue;
    const pin = generatePin();
    credentials.set(index, { pinEncrypted: encryptPin(pin), pinHash: await bcrypt.hash(pin, 10) });
  }
  const result = await withTransaction(async session => {
    const event = await Hackathon.findOneAndUpdate(
      { _id: params.id, organizerId: req.auth!.sub, status: { $ne: 'published' }, finalizedAt: null },
      { $inc: { revision: 1 } }, { new: true, session },
    ).select('+teamSequence');
    if (!event) throw new ApiError(409, 'The roster is locked.');
    const receipt = importKey ? await batches.findOne({ _id: batchId }, { session }) : null;
    const serialize = (t: InstanceType<typeof Team>) => ({
      id: t.id, teamCode: t.teamCode, name: t.name, tableNumber: t.tableNumber, ...teamMetadata(t),
      pin: revealPin(t.pinEncrypted),
      qrPayload: JSON.stringify({ hackathonId: params.id, teamId: t.id, teamCode: t.teamCode }),
    });
    if (receipt) {
      const saved = await Team.find({ hackathonId: params.id, _id: { $in: receipt.ids } }).select('+pinEncrypted').session(session);
      if (receipt.fingerprint !== importFingerprint || saved.length !== receipt.ids.length)
        throw new ApiError(409, 'Import already completed. Refresh the roster.');
      const byId = new Map(saved.map(t => [t.id, t]));
      return receipt.ids.map(id => serialize(byId.get(id)!));
    }
    // Allocate after locking the event so concurrent imports cannot reserve the same number.
    const reservations = supplied.includes('') ? await Team.collection.find(
      { hackathonId: event._id }, { projection: { tableNumber: 1, name: 1, archivedAt: 1 }, session }
    ).toArray() : [];
    const { teams } = assignRosterTables(incoming, reservations.map(t => ({
      name: t.name, tableNumber: t.tableNumber, archived: !!t.archivedAt,
    })));
    const keys = teams.map(t => t.tableNumber.toLowerCase());
    if (new Set(keys).size !== keys.length) throw new ApiError(409, 'Two teams resolve to the same table. Review the table mapping.');
    const archived = await Team.findOne({ hackathonId: params.id, tableKey: { $in: keys }, archivedAt: { $ne: null } }).session(session);
    if (archived) throw new ApiError(409, 'Table ' + archived.tableNumber + ' is archived. Restore it first.');
    const stored = await Team.find({ hackathonId: params.id, tableKey: { $in: keys } })
      .select('+tableKey +pinEncrypted').session(session);
    const byTable = new Map(stored.map(t => [t.tableKey, t]));
    const prefix = (event.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase() || 'HACK').padEnd(4, 'X');
    let sequence = event.teamSequence ?? 0;
    const confirmed = req.body?.reviewed === true || ['keep', 'single'].includes(req.body?.delimiter);
    const docs = teams.map((input, index) => {
      const key = keys[index]!;
      const old = byTable.get(key);
      if (old && old.name.toLowerCase() !== input.name.toLowerCase())
        throw new ApiError(409, 'Row ' + (index + 2) + ': table ' + input.tableNumber + ' is reserved by another or archived team.');
      if (!old && !credentials.has(index)) throw new ApiError(409, 'Tables changed. Review the roster and retry.');
      const prior = old?.participants?.length ? old.participants.map(p => p.toObject()) : old ? legacyParticipants(old) : [];
      const names = new Set(prior.map(p => p.fullName.toLowerCase()));
      const added = makeParticipants((input.members ?? []).filter(n => !names.has(n.toLowerCase())))
        .map(p => ({ ...p, confirmedName: confirmed && p.fullName.includes(',') }));
      const participants = [...prior, ...added];
      const members = participants.filter(p => p.status === 'active').map(p => p.fullName);
      if (old) {
        old.set({ ...teamMetadata(input), participants, members, ...(input.leaderEmail ? { leaderEmail: input.leaderEmail } : {}) });
        return old;
      }
      return new Team({ ...input, participants, ...(members.length ? { members } : {}), ...credentials.get(index), hackathonId: event._id,
        teamCode: prefix + '-' + event.id.slice(-8).toUpperCase() + '-T' + String(++sequence).padStart(2, '0') });
    });
    await Team.bulkSave(docs, { session });
    await event.updateOne({ $set: { teamSequence: sequence } }, { session });
    if (importFingerprint) await batches.insertOne({ _id: batchId, fingerprint: importFingerprint, ids: docs.map(t => t.id) }, { session });
    return docs.map(serialize);
  });
  res.status(201).json({ success: true, data: result });
});

export async function buildLeaderboard(id: string, ranking: 'legacy' | 'raw' | 'zscore' = 'legacy', session?: mongoose.ClientSession, roundNumber: number | 'all' = 'all', preloaded?: EventContext) {
  const snapshot = await normalizeHackathon(id, session, roundNumber, preloaded);
  const reports = await TeamReport.find({ hackathonId: id }).session(session ?? null).select('teamId aiFeedback').lean();
  const teamHashes = new Map(snapshot.reports.map((t) => [t.teamId, t.sourceHash]));
  const ready = new Set(reports.filter((report) => {
    const envelope = readReportEnvelope(report.aiFeedback);
    return envelope && (envelope.sourceHash === teamHashes.get(report.teamId.toString()) || envelope.sourceHash === snapshot.sourceHash) && envelope.feedbackStatus === 'generated';
  }).map((report) => report.teamId.toString()));
  const rounds = getRounds(snapshot.event).filter(r => roundNumber === 'all' || r.roundNumber === roundNumber);
  return rankTeams(snapshot.reports.filter(team => team.evaluationCount > 0 || !!snapshot.event.finalizedAt || snapshot.event.status === 'published'), rounds,
    ranking === 'legacy' ? snapshot.event.normalizationEnabled : ranking === 'zscore', snapshot.event.tieBreakers)
    .map((team) => ({ teamId: team.teamId, name: team.name, teamCode: team.teamCode, tableNumber: team.tableNumber,
      ...teamMetadata(team), rank: team.rank, rawAvgScore: team.rawAvgScore, normalizedScore: team.normalizedScore, zScore: team.zScore,
      evaluationCount: team.evaluationCount, categoryScores: team.categoryScores, roundScores: team.roundScores,
      feedbackStatus: ready.has(team.teamId) ? 'ready' as const : 'pending' as const,
    }));
}

function eventData(event: { _id?: unknown; id?: string; organizerId: { toString(): string }; name: string; date?: Date | null; rubric: unknown; rounds?: unknown; activeRound?: number; targetJudgeCount?: number; status: string; normalizationEnabled: boolean; tieBreakers?: string[]; finalizedAt?: Date | null; closedRounds?: number[]; requireEvaluation?: boolean; requireNamedMember?: boolean; autoEmailAt?: Date | null; certificatesReleased?: boolean; certificateTemplate?: { fileId?: unknown } | null }) {
  return {
    id: String(event.id ?? event._id),
    organizerId: event.organizerId.toString(),
    name: event.name,
    date: event.date instanceof Date ? event.date.toJSON() : event.date ?? null,
    rubric: event.rubric,
    rounds: getRounds(event as Parameters<typeof getRounds>[0]),
    activeRound: event.activeRound ?? 1,
    targetJudgeCount: event.targetJudgeCount ?? 1,
    status: event.status,
    normalizationEnabled: event.normalizationEnabled, tieBreakers: event.tieBreakers ?? [],
    finalizedAt: event.finalizedAt, closedRounds: event.closedRounds ?? [],
    requireEvaluation: event.requireEvaluation, requireNamedMember: event.requireNamedMember,
    autoEmailAt: event.autoEmailAt instanceof Date ? event.autoEmailAt.toJSON() : event.autoEmailAt ?? null,
    certificatesReleased: !!event.certificatesReleased,
    hasCertificateTemplate: !!event.certificateTemplate?.fileId,
    certificateTemplate: null,
  };
}

router.get('/hackathons', async (req, res) => {
  validateRequest(req, empty);
  const events = await Hackathon.find({ organizerId: req.auth!.sub, archivedAt:null }).select('-certificateTemplate.fields').sort({ createdAt: -1 }).lean();
  res.json({ success: true, data: { hackathons: events.map(eventData), emailEnabled: emailEnabled() } });
});

router.get('/hackathons/:id/overview', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  const [hackathon, activeTeams, verifiedJudges] = await Promise.all([
    Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub }).select('-certificateTemplate.fields').lean(),
    Team.find({ hackathonId: params.id }).select('members leaderName participants').lean(),
    Judge.countDocuments({ hackathonId: params.id, verified: true, role: { $ne: 'mentor' } }),
  ]);
  if (!hackathon) throw new ApiError(404, 'Hackathon not found');
  const totalTeams = activeTeams.length;
  const activeIds = activeTeams.map(t => t._id);
  const [evaluationCount, judgedTeams, emailed, emailErrors] = await Promise.all([
    Evaluation.countDocuments({ hackathonId: params.id, teamId: { $in: activeIds } }), Evaluation.distinct('teamId', { hackathonId: params.id, teamId: { $in: activeIds } }),
    TeamReport.countDocuments({ hackathonId: params.id, teamId: { $in: activeIds }, emailSentAt: { $ne: null } }),
    TeamReport.countDocuments({ hackathonId: params.id, teamId: { $in: activeIds }, emailError: { $ne: null } }),
  ]);
  res.json({ success: true, data: { hackathon: eventData(hackathon), totalTeams, totalParticipants: activeTeams.reduce((n,t) => n + activeNames(t).length, 0), verifiedJudges, evaluationCount, judgedTeams: judgedTeams.length,
    judgingProgress: totalTeams && verifiedJudges ? Math.min(100, evaluationCount / (totalTeams * verifiedJudges) * 100) : 0,
    emailEnabled: emailEnabled(), emailed, emailErrors } });
});

router.get('/hackathons/:id/teams', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  // Ownership is checked by the parent router before any roster read.
  const [teams, scored, mentored] = await Promise.all([
    Team.find({ hackathonId: params.id }).select('+pinEncrypted').sort({ tableNumber: 1 }).collation({ locale: 'en', numericOrdering: true }).lean(),
    Evaluation.distinct('teamId', { hackathonId: params.id }),
    MentorNote.distinct('teamId', { hackathonId: params.id }),
  ]);
  const protectedIds = new Set([...scored, ...mentored].map(String));
  res.json({ success: true, data: teams.map((team) => ({
    protected: protectedIds.has(String(team._id)), needsReview: team.needsReview || activeNames(team).some(n=>!validName(n,team.participants?.find(p=>p.fullName===n)?.confirmedName)),
    rosterVersion: team.updatedAt?.toISOString() ?? 'legacy',
    participants: team.participants?.length ? team.participants : legacyParticipants(team),
    id: String(team._id), hackathonId: params.id, name: team.name, teamCode: team.teamCode, tableNumber: team.tableNumber,
    leaderEmail: team.leaderEmail, ...teamMetadata(team), members:activeNames(team).length ? activeNames(team) : undefined, pin: revealPin(team.pinEncrypted),
  })) });
});

// Store only organizer-authored drafts, never generated credentials or full roster responses.
const draftParams = z.object({ id: z.union([objectId, z.literal('new')]), scope: z.enum(['setup','staff','layout']) }).strict();
router.get('/drafts/:id/:scope', async (req, res) => {
  const { params } = validateRequest(req, empty, draftParams);
  const key = req.auth!.sub + ':' + params.id + ':' + params.scope;
  const draft = await mongoose.connection.collection<{ _id: string; value: string; revision: number }>('organizerDrafts').findOne({ _id: key });
  res.json({ success: true, data: draft ?? { value: '', revision: 0 } });
});
router.post('/drafts/:id/:scope', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ value: z.string().max(3500000), revision: z.number().int().nonnegative() }).strict(), draftParams);
  if (params.id !== 'new' && !await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const key = req.auth!.sub + ':' + params.id + ':' + params.scope;
  const result = await mongoose.connection.collection<{ _id: string; value: string; revision: number }>('organizerDrafts').updateOne(
    { _id: key, revision: body.revision }, { $set: { value: body.value }, $inc: { revision: 1 } }, { upsert: !body.revision });
  if (!result.matchedCount && !result.upsertedCount) throw new ApiError(409, 'Draft changed on another device. Reload before editing.');
  res.json({ success: true, data: { revision: body.revision + 1 } });
});

const teamParams = idParams.extend({ teamId: objectId });
const participantInput = z.object({
  confirmedName:z.boolean().optional(), memberId: z.string().uuid().optional(), fullName: z.string().trim().min(1).max(200),
  email: z.email().optional(), role: z.string().trim().max(80).optional(),
  status: z.enum(['active', 'withdrawn', 'absent']).default('active'), isEligible: z.boolean().default(true),
}).strict();

router.patch('/hackathons/:id/teams/:teamId/members', async (req, res) => {
  const { params, body } = validateRequest(req, z.union([
    z.object({ confirmation:z.string().optional(), members: z.array(z.string().trim().max(200)) }).strict(),
    z.object({ confirmation:z.string().optional(), rosterVersion:z.string().optional(), tableNumber: z.string().trim().min(1).max(60).optional(), name: z.string().trim().min(1).max(120), participants: z.array(participantInput) }).strict(),
  ]), teamParams);
  const data = await withTransaction(async session => {
    const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub }, { $inc: { revision: 1 } }, { session });
    if (!event) throw new ApiError(404, 'Hackathon not found');
    const team = await Team.findOne({ _id: params.teamId, hackathonId: params.id }).session(session);
    if (!team) throw new ApiError(404, 'Team not found');
    if ('rosterVersion' in body && body.rosterVersion !== (team.updatedAt?.toISOString() ?? 'legacy'))
      throw new ApiError(409, 'This team changed while you were editing. Copy your edits, refresh the roster and review the latest names.');
    const locked=event.status==='published'||!!event.finalizedAt;
    if(locked && (body.confirmation!==team.name || ('name' in body && team.name!==body.name)))
      throw new ApiError(409,'Confirm the existing team name to correct and reissue participant records.');
    if ('tableNumber' in body && body.tableNumber && body.tableNumber !== team.tableNumber) {
      if (locked) throw new ApiError(409, 'Published rosters are locked.');
      const tableKey = body.tableNumber.toLowerCase();
      if (await Team.collection.findOne({ hackathonId: event._id, _id: { $ne: team._id }, tableKey }, { session }))
        throw new ApiError(409, 'That table is already reserved by an active or archived team.');
      await team.updateOne({ $set: { tableNumber: body.tableNumber, tableKey } }, { session });
    }
    const previous = team.participants?.length ? team.participants.map(p=>p.toObject()) : legacyParticipants(team);
    const participants = 'participants' in body
      ? body.participants.map(p => {
          if (p.memberId && !previous.some(old => old.memberId === p.memberId)) throw new ApiError(409, 'Roster changed. Reload the team.');
          return { ...p, memberId: p.memberId ?? crypto.randomUUID() };
        })
      : makeParticipants(teamMembers(body.members, team.leaderName ?? undefined) ?? []).map(p =>
          previous.find(old => old.fullName.toLowerCase() === p.fullName.toLowerCase()) ?? p);
    if (new Set(participants.map(p => p.memberId)).size !== participants.length ||
        new Set(participants.map(p => p.fullName.toLowerCase())).size !== participants.length) throw new ApiError(400, 'Give each participant a distinct name.');
    const members = participants.filter(p => p.status === 'active').map(p => p.fullName);
    const lead = previous.find(p => p.fullName.toLowerCase() === team.leaderName?.toLowerCase());
    const leaderName = participants.find(p => p.memberId === lead?.memberId)?.fullName ?? null;
    await team.updateOne({ $set: { participants, members, leaderName, needsReview: false,
      ...('name' in body ? { name: body.name } : {}) } }, { session });
    if(locked) await mongoose.connection.collection('rosterAudit').insertOne({
      eventId:params.id,teamId:params.teamId,actor:req.auth!.sub,action:'participant-correction',at:new Date(),
      previous:previous.map(p=>[p.memberId,p.fullName,p.status,p.isEligible]),
      next:participants.map(p=>[p.memberId,p.fullName,p.status,p.isEligible])
    },{session});
    await issue(event,session,true);
    return { participants, members };
  });
  res.json({ success: true, data });
});

const audit = (session: mongoose.ClientSession, eventId: string, teamId: string, actor: string, action: string, reason: string) =>
  mongoose.connection.collection('rosterAudit').insertOne({ eventId, teamId, actor, action, reason, at: new Date() }, { session });

router.get('/hackathons/:id/archived-teams', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const rows = await Team.find({ hackathonId: params.id, archivedAt: { $ne: null } }).select('name tableNumber teamCode archivedAt archiveReason');
  res.json({ success: true, data: rows.map(t => ({ id: t.id, name: t.name, teamCode: t.teamCode, reason: t.archiveReason })) });
});

const confirmation = z.object({ confirmation: z.string().min(1), reason: z.string().trim().max(500).optional() }).strict();
router.delete('/hackathons/:id/teams', async (req, res) => {
  const { params, body } = validateRequest(req, confirmation, idParams);
  const actor = req.auth!.sub;
  const deletedCount = await withTransaction(async session => {
    const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: actor }, { $inc: { revision: 1 } }, { session });
    if (!event) throw new ApiError(404, 'Hackathon not found');
    if (event.name !== body.confirmation) throw new ApiError(400, 'Type the exact event name.');
    if (event.status !== 'draft') throw new ApiError(409, 'Only draft rosters can be cleared.');
    const teams = await Team.find({ hackathonId: params.id }).select('_id').session(session);
    const filter = { hackathonId: params.id, teamId: { $in: teams.map(t => t._id) } };
    if (await Evaluation.exists(filter).session(session) || await MentorNote.exists(filter).session(session)) throw new ApiError(409, 'Archive evaluated teams individually with a reason.');
    const result = await Team.updateMany({ hackathonId: params.id, archivedAt: null },
      { $set: { archivedAt: new Date(), archivedBy: actor, archiveReason: 'Roster cleared' }, $inc:{authVersion:1} }, { session });
    if (teams.length) await mongoose.connection.collection('rosterAudit').insertMany(teams.map(t => ({
      eventId: params.id, teamId: t.id, actor, action: 'clear', reason: 'Roster cleared', at: new Date(),
    })), { session });
    return result.modifiedCount;
  });
  res.json({ success: true, data: { deletedCount } });
});

for (const action of ['remove', 'archive', 'restore', 'reset-pin'] as const) {
  const route = '/hackathons/:id/teams/:teamId' + (action === 'remove' ? '' : '/' + action);
  router[action === 'remove' ? 'delete' : 'post'](route, async (req, res) => {
    const { params, body } = validateRequest(req, confirmation, teamParams);
    const actor = req.auth!.sub;
    await withTransaction(async session => {
      const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: actor }, { $inc: { revision: 1 } }, { session });
      if (!event) throw new ApiError(404, 'Hackathon not found');
      if ((event.status === 'published' || event.finalizedAt) && action !== 'reset-pin') throw new ApiError(409, 'Published rosters are locked.');
      const team = await Team.findOne({ _id: params.teamId, hackathonId: params.id,
        archivedAt: action === 'restore' ? { $ne: null } : null }).select('+pinHash').session(session);
      if (!team) throw new ApiError(404, 'Team not found');
      if (body.confirmation !== team.name) throw new ApiError(400, 'Type the exact team name.');
      if (action === 'reset-pin') {
        let pin = generatePin();
        while (await bcrypt.compare(pin, team.pinHash)) pin = generatePin();
        await team.updateOne({ $set: { pinHash: await bcrypt.hash(pin, 10), pinEncrypted: encryptPin(pin) }, $inc:{authVersion:1} }, { session });
      } else if (action === 'restore') {
        await team.updateOne({ $unset: { archivedAt: 1, archivedBy: 1, archiveReason: 1 } }, { session });
      } else {
        const filter = { hackathonId: params.id, teamId: params.teamId };
        if (action === 'remove' && (await Evaluation.exists(filter).session(session) || await MentorNote.exists(filter).session(session)))
          throw new ApiError(409, 'Scores or notes exist. Use controlled archive with a reason.');
        if (action === 'archive' && !body.reason) throw new ApiError(400, 'An archive reason is required.');
        await team.updateOne({ $set: { archivedAt: new Date(), archivedBy: actor, archiveReason: body.reason || 'Removed by organizer' }, $inc:{authVersion:1} }, { session });
      }
      await audit(session, params.id, team.id, actor, action, body.reason ?? '');
    });
    res.json({ success: true, data: { id: params.teamId } });
  });
}

router.patch(['/hackathons/:id/open', '/hackathons/:id/go-live'], async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'draft' }, { $set: { status: 'live' }, $inc: { revision: 1 } }, { new: true });
  if (!event) throw new ApiError(409, 'Only a draft owned by you can be opened');
  res.json({ success: true, data: eventData(event) });
});

router.patch('/hackathons/:id/email-schedule', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ enabled: z.boolean() }).strict(), idParams);
  const owner = { _id: params.id, organizerId: req.auth!.sub, archivedAt: null };
  if (body.enabled) {
    if (!await Hackathon.exists(owner)) throw new ApiError(404, 'Hackathon not found');
    const issue = emailConfigurationError();
    if (issue) throw new ApiError(503, issue);
    const teams = await Team.find({ hackathonId: params.id, archivedAt: null }).select('leaderEmail').lean();
    if (!teams.some(team => z.email().safeParse(team.leaderEmail).success))
      throw new ApiError(409, 'Add a valid team leader email before scheduling scorecards.');
  }
  // A replay of the enable request must not postpone delivery.
  const event = await Hackathon.findOneAndUpdate(owner,
    [{ $set: { autoEmailAt: body.enabled ? { $ifNull: ['$autoEmailAt', new Date(Date.now() + 86_400_000)] } : null } }],
    { new: true, updatePipeline: true });
  if (!event) throw new ApiError(404, 'Hackathon not found');
  res.json({ success: true, data: eventData(event) });
});

router.get('/hackathons/:id/floor/stream-token', (req, res) => {
  const token = randomUUID();
  floorTickets.set(token, { id: req.params.id, authorization: req.headers.authorization!, expires: Date.now() + 30_000 });
  setTimeout(() => floorTickets.delete(token), 30_000).unref();
  res.json({ success: true, data: { token } });
});

router.get(streamPath, (req, res) => {
  if (req.destroyed || res.destroyed) return;
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  const unsubscribe = subscribeFloorUpdates(req.params.id, roundNumber => {
    if (!res.write('data: ' + JSON.stringify({ roundNumber }) + '\n\n')) res.destroy();
  });
  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
  const expiry = setTimeout(() => res.end(), req.auth!.exp * 1000 - Date.now());
  req.once('close', () => {
    unsubscribe();
    clearInterval(heartbeat);
    clearTimeout(expiry);
  });
});

router.get('/hackathons/:id/floor', async (req, res) => {
  const round = z.coerce.number().int().min(1).max(5).optional();
  const { params, query } = validateRequest(req, empty, idParams, z.object({ staffId: objectId.optional(), round, roundId: round, roundNumber: round }).strict());
  const selected = [query.round, query.roundId, query.roundNumber].filter(n => n !== undefined);
  if (new Set(selected).size > 1) throw new ApiError(400, 'Choose a single round.');
  const event = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub, archivedAt: null }).select('-certificateTemplate.fields').lean();
  if (!event) throw new ApiError(404, 'Hackathon not found');
  const [floor, person] = await Promise.all([
    liveFloor(params.id, event, selected[0]),
    query.staffId ? Judge.findOne({ _id: query.staffId, hackathonId: params.id, verified: true, revokedAt: null }).select('pinEncrypted').lean() : null,
  ]);
  const pin = revealPin(person?.pinEncrypted);
  res.set('Cache-Control', 'private, no-store').json({ success: true, data: { ...floor, event: eventData(event), pin,
    deskCheckIn: { staffId: query.staffId ?? null, pin, path: '/judge/login?e=' + params.id } } });
});

router.get(['/hackathons/:id/leaderboard', '/hackathons/:id/coverage'], async (req, res) => {
  const { params, query } = validateRequest(req, empty, idParams, z.object({ offset:z.coerce.number().int().nonnegative().default(0), limit: z.union([z.literal('all'), z.coerce.number().int().min(1).max(500)]).default(50), ranking: z.enum(['legacy', 'raw', 'zscore']).default('legacy'), roundNumber: roundQuery.optional() }).strict());
  const context = await loadEventContext(params.id, undefined, req.auth!.sub);
  const roundNumber = query.roundNumber ?? (req.path.endsWith('/coverage') ? context.event.activeRound ?? 1 : 'all');
  const [coverage, ranked] = await Promise.all([
    floorCoverage(params.id, roundNumber, context),
    buildLeaderboard(params.id, query.ranking, undefined, roundNumber, context),
  ]);
  const leaderboard = ranked.slice(query.offset, query.limit === 'all' ? undefined : query.offset + query.limit);
  const page = {offset:query.offset,total:ranked.length,hasMore:query.offset + leaderboard.length < ranked.length};
  // Keep legacy array responses. Structured requests receive coverage exactly once.
  if (query.roundNumber !== undefined || req.path.endsWith('/coverage')) {
    res.json({ success:true, data:{leaderboard,...coverage,page} });
  } else res.json({success:true,data:leaderboard,...coverage,page});
});

router.get('/hackathons/:id/generate-reports/status', async (req, res) => {
  const { params } = validateRequest(req, empty, idParams);
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  res.json({ success: true, data: await reportJobStatus(params.id) });
});
router.post('/hackathons/:id/generate-reports', async (req, res) => {
  const { params, query, body } = validateRequest(req, z.object({ retryFailed: z.boolean().optional(), teamId: objectId.optional() }).strict(), idParams, z.object({ async: z.literal('1').optional() }).strict());
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  if (body.teamId && body.retryFailed) throw new ApiError(400, 'Choose one team or retry failed reports, not both.');
  await requireTransactions();
  const job = await startReportJob(params.id, req.auth!.sub, body);
  if (query.async === '1') {
    res.status(202).json({ success: true, data: { started: true, total: job.status.total, status: job.status } });
  } else res.json({ success: true, data: await job.completion });
});

router.get('/hackathons/:id/audio/:audioId', async (req, res, next) => {
  const { params } = validateRequest(req, empty, idParams.extend({ audioId: objectId }));
  if (!await Hackathon.exists({ _id: params.id, organizerId: req.auth!.sub })) throw new ApiError(404, 'Hackathon not found');
  const db = mongoose.connection.db;
  if (!db) throw new ApiError(503, 'Audio storage unavailable');
  const bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: 'judgeAudio' });
  const file = await bucket.find({ _id: new mongoose.Types.ObjectId(params.audioId), 'metadata.hackathonId': new mongoose.Types.ObjectId(params.id) }).next();
  if (!file) throw new ApiError(404, 'Audio not found');
  res.setHeader('Content-Type', typeof file.metadata?.contentType === 'string' ? file.metadata.contentType : 'audio/mp4');
  res.setHeader('Content-Length', file.length);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = bucket.openDownloadStream(file._id);
  res.on('close', () => stream.destroy());
  stream.on('error', (error: Error) => { if (res.headersSent) res.destroy(error); else next(error); });
  stream.pipe(res);
});

router.patch('/hackathons/:id/policy', async (req, res) => {
  const { body, params } = validateRequest(req, z.object({
    normalizationEnabled: z.boolean(), tieBreakers: z.array(z.string().trim().min(1).max(120)).max(50)
      .refine(v => new Set(v).size === v.length, 'Remove duplicate criteria'),
  }).strict(), idParams);
  const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'draft' },
    { $set: body, $inc: { revision: 1 } }, { new: true });
  if (!event) throw new ApiError(409, 'Scoring policy locks when judging starts.');
  res.json({ success: true, data: eventData(event) });
});

router.patch('/hackathons/:id/round-state', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ round: z.number().int().min(1).max(5), closed: z.boolean(), confirmation: z.string() }), idParams);
  const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'live',
    name: body.confirmation, finalizedAt: null, 'rounds.roundNumber': body.round },
    { ...(body.closed ? { $addToSet: { closedRounds: body.round } } : { $pull: { closedRounds: body.round } }), $inc: { revision: 1 } }, { new: true });
  if (!event) throw new ApiError(409, 'Check event name and round. Finalized rounds cannot be changed.');
  res.json({ success: true, data: eventData(event) });
});

router.patch('/hackathons/:id/finalize', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ confirmation: z.string(), acceptMissing: z.boolean().default(false) }), idParams);
  const data = await withTransaction(async session => {
    const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'live', finalizedAt: null, name: body.confirmation },
      { $set: { finalizedAt: new Date() }, $inc: { revision: 1 } }, { session, new: true });
    if (!event) throw new ApiError(409, 'Confirm the live event name before finalizing.');
    const context = await loadEventContext(params.id, session);
    const coverage = await floorCoverage(params.id, 'all', context);
    const missing = coverage.teamCoverage.filter(t => t.isUnderJudged);
    if (!context.teams.length) throw new ApiError(409, 'Import teams before finalizing.');
    if (missing.length && !body.acceptMissing) throw new ApiError(409, missing.length + ' teams have missing evaluations. Review and acknowledge them before finalizing.');
    await mongoose.connection.collection('rosterAudit').insertOne({ eventId: params.id, actor: req.auth!.sub, action: 'finalize', at: new Date(), missing: missing.map(t => t.teamId) }, { session });
    return eventData(event);
  });
  res.json({ success: true, data });
});

router.patch(['/hackathons/:id/publish', '/hackathons/:id/publish-results'], async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ confirmation: z.string().optional(), releaseCertificates: z.boolean().default(false) }).strict(), idParams);
  if (!body.confirmation) throw new ApiError(409, 'Confirm the event name to publish.');
  const event = await withTransaction(async (session) => {
    const hackathon = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub, status: 'live', archivedAt: null, finalizedAt: { $ne: null }, name: body.confirmation },
      { $set: { status: 'published', certificatesReleased: body.releaseCertificates, releasedAt: body.releaseCertificates ? new Date() : null }, $inc: { revision: 1 } }, { new: true, session });
    if (!hackathon) {
      const owned = await Hackathon.findOne({ _id: params.id, organizerId: req.auth!.sub, archivedAt: null }).session(session);
      if (!owned) throw new ApiError(404, 'Hackathon not found.');
      if (owned.status === 'published') throw new ApiError(409, 'Results are already published.');
      if (owned.name !== body.confirmation) throw new ApiError(409, 'Enter the exact event name to publish results.');
      throw new ApiError(409, 'Finalize the live rankings before publishing results.');
    }
    const snapshot = await normalizeHackathon(params.id, session);
    if (!snapshot.reports.length) throw new ApiError(409, 'Import teams before publishing results.');
    const previous = await TeamReport.find({ hackathonId: params.id }).session(session);
    if (snapshot.reports.length) await TeamReport.bulkWrite(snapshot.reports.map((team) => {
      const old = previous.find((report) => report.teamId.toString() === team.teamId);
      const envelope = old ? readReportEnvelope(old.aiFeedback) : null;
      const unchanged = envelope && (envelope.sourceHash === team.sourceHash || envelope.sourceHash === snapshot.sourceHash);
      return { updateOne: {
        filter: { hackathonId: hackathon._id, teamId: new mongoose.Types.ObjectId(team.teamId) },
        update: { $set: { rawAvgScore: team.rawAvgScore, normalizedScore: team.normalizedScore, zScore: team.zScore, rank: team.rank,
          percentile: team.percentile, winnerGap: team.winnerGapTotal,
          aiFeedback: JSON.stringify(unchanged ? makeEnvelope(team, team.sourceHash, { ...envelope.feedback, winningGapSummary: JSON.stringify(envelope.winnerGap) === JSON.stringify(team.winnerGap) ? envelope.feedback.winningGapSummary : fallbackFeedback(team.winnerGap, team.evaluationCount > 0).winningGapSummary }, envelope.feedbackStatus) : makeEnvelope(team, team.sourceHash)), githubAudit: unchanged ? old!.githubAudit : '' } }, upsert: true,
      } };
    }), { session });
    await issue(hackathon,session);
    return hackathon;
  });
  res.json({ success: true, data: { id: event.id, status: event.status } });
});

router.patch('/hackathons/:id/certificate-release', async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ released: z.boolean(), requireEvaluation: z.boolean().optional(), requireNamedMember: z.boolean().optional() }).strict(), idParams);
  const event = await withTransaction(async session => {
    const previous=await Hackathon.findOne({_id:params.id,organizerId:req.auth!.sub}).select('+revision').session(session);
    const updated = await Hackathon.findOneAndUpdate(
      { _id: params.id, organizerId: req.auth!.sub, certificateTemplate: { $ne: null } },
      { $set: { certificatesReleased: body.released, releasedAt: body.released ? previous?.releasedAt ?? new Date() : null, requireEvaluation: body.requireEvaluation, requireNamedMember: body.requireNamedMember }, $inc: { revision: 1 } }, { new: true, session },
    );
    if (!updated) throw new ApiError(409, 'Upload a certificate template first.');
    if(body.released && updated.status!=='published') throw new ApiError(409,'Publish results before releasing certificates.');
    await issue(updated,session);
    // Access changes alone do not affect generated pixels or verification IDs.
    if(previous && updated.requireEvaluation===previous.requireEvaluation && updated.requireNamedMember===previous.requireNamedMember)
      await batches().updateOne({_id:params.id,revision:previous.revision},{$inc:{revision:1}},{session});
    return updated;
  });
  res.json({ success: true, data: { released: event.certificatesReleased, releasedAt: event.releasedAt ?? null } });
});

function sizedFields(fields: CertificateField[], height: number) {
  return fields.map(field => {
    const px = field.fontSizePct ? Math.min(400, Math.max(6, height * field.fontSizePct / 100)) : field.maxFontSize ?? field.fontSize;
    return { ...field, id: field.key, label: field.label || CERTIFICATE_FIELD_LABELS[field.key], uppercase: field.uppercase ?? false,
      fontSize: Math.min(400, px), maxFontSize: px, fontSizePct: Math.min(100, px / height * 100) };
  });
}
const templateJson = express.json({ limit: '10mb' });
const templateRaw = raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '32mb' });
const templateJsonBody = z.object({
  imageBase64: z.string().min(1),
  originalName: z.string().trim().min(1).max(255).default('template.png'),
  width: z.number().int().min(1).max(20000).optional(),
  height: z.number().int().min(1).max(20000).optional(),
  fields: certificateFieldsSchema.optional(),
}).strict();

router.post('/hackathons/:id/certificate-template', templateRaw, templateJson, async (req, res) => {
  if (!req.is(['application/json', 'image/png', 'image/jpeg', 'image/webp'])) {
    throw new ApiError(415, 'Upload a PNG, JPEG or WebP image or JSON with imageBase64');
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
    const cleaned = parsed.imageBase64.replace(/^data:image\/(?:png|jpeg|jpg|webp);base64,/i, '');
    buffer = Buffer.from(cleaned, 'base64');
    originalName = parsed.originalName;
    fieldsInput = parsed.fields;
  }

  const replacing = !!event.certificateTemplate && !!await issues().findOne({eventId:params.id});
  if (replacing && req.get('X-Upload-Key') !== encodeURIComponent(event.name)) throw new ApiError(409,'Confirm reissue with the event name.');
  const info = inspectTemplateImage(buffer);
  if (info.width*info.height>40000000) throw new ApiError(400,'Use artwork up to 40 megapixels.');
  try {
    const decoded = await loadImage(buffer);
    if (!decoded.width || !decoded.height || decoded.width * decoded.height > 40000000) throw new Error('Invalid dimensions');
    info.width = decoded.width;
    info.height = decoded.height;
  } catch { throw new ApiError(400,'Cannot decode the uploaded artwork.'); }
  const bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: CERTIFICATE_BUCKET });
  const upload = bucket.openUploadStream(
    `${event.id}-${Date.now()}.${info.contentType.split('/')[1]}`,
    { metadata: { hackathonId: event._id, contentType: info.contentType, originalName } },
  );

  try {
    await pipeline(Readable.from(buffer), upload);
  } catch (error) {
    await upload.abort().catch(() => undefined);
    throw error;
  }

  const fields = sizedFields(fieldsInput ?? defaultCertificateFields(info.width), info.height);
  const template = {
    fileId: upload.id,
    contentType: info.contentType,
    originalName,
    width: info.width,
    height: info.height,
    fields,
  };

  let oldFileId;
  try {
    oldFileId = event.certificateTemplate?.fileId;
    await withTransaction(async session=>{
      const updated = await Hackathon.findOneAndUpdate({ _id: event._id, organizerId: req.auth!.sub,
        'certificateTemplate.fileId':event.certificateTemplate?.fileId ?? null,
        'certificateTemplate.layoutSavedAt':event.certificateTemplate?.layoutSavedAt ?? null, status:event.status, certificatesReleased:event.certificatesReleased },
        { $set: { certificateTemplate: template }, $inc: { revision: 1 } }, { runValidators:true,new:true,session });
      if (!updated) throw new ApiError(409,'The event changed. Refresh before uploading.');
      await issue(updated,session,replacing);
      if (replacing) await audit(session,params.id,'',req.auth!.sub,'certificate-replacement','Replaced artwork and rotated certificate IDs');
    });
  } catch (error) {
    await bucket.delete(upload.id).catch(() => undefined);
    throw error;
  }

  if (oldFileId) {
    await bucket.delete(oldFileId).catch(() => undefined);
    await deleteSignatures(event.certificateTemplate?.signatures);
  }


  res.status(201).json({ success: true, data: serializeTemplateMetadata(template) });
});

const saveCertificateLayout: express.RequestHandler = async (req, res) => {
  const { params, body } = validateRequest(req, z.object({ fields: certificateFieldsSchema, signatures: signaturesSchema.optional(), layoutVersion:z.string().length(64).optional(), confirmation:z.string().optional() }).strict(), idParams);
  const staged = body.signatures && await stageSignatures(params.id,body.signatures);
  const {updated,retired}=await withTransaction(async session=>{
    const event=await Hackathon.findOneAndUpdate({_id:params.id,organizerId:req.auth!.sub},
      {$inc:{revision:1}},{new:true,session});
    if(!event?.certificateTemplate) throw new ApiError(404,'Upload a certificate template first');
    if (body.layoutVersion && body.layoutVersion !== serializeTemplateMetadata(event.certificateTemplate)?.layoutVersion) {
      throw new ApiError(409, 'The artwork or layout has changed. Reload the latest version before editing again.');
    }
    const issued=await issues().findOne({eventId:params.id},{session});
    if(issued && body.confirmation!==event.name) throw new ApiError(409,'Confirm layout reissue with the event name.');
    const template = event.certificateTemplate;
    const retired = staged ? template.signatures?.map(s=>({fileId:s.fileId})) : undefined;
    if (staged) event.set('certificateTemplate.signatures', staged.map(({ratio,...s})=>({
      ...s, ...signatureSize(s.widthPercent,ratio,template),
    })));
    event.set('certificateTemplate.fields',sizedFields(body.fields,event.certificateTemplate.height));
    event.certificateTemplate.layoutSavedAt=new Date();
    if(issued){
      event.certificateTemplate.edition=crypto.randomUUID();
      await audit(session,params.id,'',req.auth!.sub,'certificate-layout-reissue','Changed layout and rotated certificate IDs');
    }
    await event.save({session});
    await issue(event,session,!!issued);
    return {updated:event, retired};
  }).catch(async error=>{
    await deleteSignatures(staged);
    throw error;
  });
  await deleteSignatures(retired);
  res.json({ success: true, data: serializeTemplateMetadata(updated.certificateTemplate) });
};
router.patch('/hackathons/:id/certificate-template/layout', saveCertificateLayout);
router.post('/hackathons/:id/certificate-template/layout', saveCertificateLayout);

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
  const event = await Hackathon.findOneAndUpdate({ _id: params.id, organizerId: req.auth!.sub },
    { $set: { certificateTemplate: null, certificatesReleased: false, releasedAt: null }, $inc: { revision: 1 } }).select('certificateTemplate.fileId certificateTemplate.signatures');
  if (!event) throw new ApiError(404, 'Hackathon not found');

  const oldFileId = event.certificateTemplate?.fileId;
  await deleteSignatures(event.certificateTemplate?.signatures);

  if (oldFileId && mongoose.connection.db) {
    const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: CERTIFICATE_BUCKET });
    await bucket.delete(oldFileId).catch(() => undefined);
  }

  res.json({ success: true, data: { deleted: true, certificateTemplate: null } });
});

export default router;
