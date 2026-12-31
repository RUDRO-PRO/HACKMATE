import type { RequestHandler } from 'express';
import { createHmac } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { ApiError, email, jwtSecret, objectId, signToken, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Judge } from '../models/Judge.js';
import { groupBy } from './eventContext.service.js';

// These per-pass tags only prevent reissue. Only pinHash can authenticate a PIN.
export function staffPinTag(staffId: string, pin: string): string {
  return createHmac('sha256', process.env.TEAM_CREDENTIALS_KEY ?? jwtSecret())
    .update('hackmate/staff-pin-history/v1/' + staffId + '/' + pin).digest('base64');
}

export const staffRole = z.string().trim().toLowerCase().pipe(z.enum(['judge', 'mentor']));
// Pass-only invitations use the staff record ID as a public identifier. The PIN stays private.
const identity = { email: z.string().trim().pipe(email).optional(), passId: objectId.optional() };
function lookup(body: { email?: string | undefined; passId?: string | undefined }) {
  if (!!body.email === !!body.passId) throw new ApiError(400, 'Enter an invited email or a pass ID.');
  return body.passId ? { _id: body.passId, email: '' } : { email: body.email! };
}

export const discoverStaff: RequestHandler = async (req, res) => {
  const { body } = validateRequest(req, z.object({ ...identity, role: staffRole.optional() }).strict());
  const staff = await Judge.find({ ...lookup(body), verified: true, revokedAt: null }).select('hackathonId name role').lean();
  const invited = groupBy(staff.filter((s) => !body.role || (s.role ?? 'judge') === body.role), (s) => s.hackathonId.toString());
  const events = await Hackathon.find({ _id: { $in: [...invited.keys()] }, archivedAt:null, status: { $in: ['live', 'published'] } }).select('name date status activeRound').sort({ date: -1 });
  res.json({ success: true, data: events.flatMap((event) => (invited.get(event.id) ?? []).map((s) => ({
    hackathonId: event.id, hackathonName: event.name, eventDate: event.date?.toJSON() ?? null, status: event.status,
    activeRound: event.activeRound ?? 1, role: s.role ?? 'judge', staffName: s.name,
  }))) });
};

export const loginStaff: RequestHandler = async (req, res) => {
  const { body } = validateRequest(req, z.object({ ...identity, hackathonId: objectId, pin: z.string().trim().toUpperCase().regex(/^[A-Z2-9]{6}$/), role: staffRole.optional() }).strict());
  const event = await Hackathon.exists({ _id: body.hackathonId, archivedAt:null, status: { $in: ['live', 'published'] } });
  if (!event) throw new ApiError(401, 'Invalid credentials or event is not live');
  const candidates = await Judge.find({ hackathonId: body.hackathonId, ...lookup(body), verified: true, revokedAt: null }).select('+pinHash');
  const matches = [];
  for (const staff of candidates) if ((!body.role || (staff.role ?? 'judge') === body.role) && await bcrypt.compare(body.pin, staff.pinHash)) matches.push(staff);
  if (matches.length !== 1) throw new ApiError(401, 'Invalid credentials');
  const staff = matches[0]!;
  // A slow bcrypt comparison must never check in a replacement invitation.
  const current = await Judge.findOneAndUpdate(
    {_id:staff._id, hackathonId:body.hackathonId, verified:true, revokedAt:null, pinHash:staff.pinHash,
      $expr:{$eq:[{$ifNull:['$authVersion',0]},staff.authVersion??0]}},
    {$set:{checkedInAt:staff.checkedInAt??new Date()}}, {new:true});
  if(!current) throw new ApiError(401,'Invalid credentials');
  const role = current.role ?? 'judge';
  const authVersion = current.authVersion ?? 0;
  const data = { authVersion, id: current.id, hackathonId: body.hackathonId, name: current.name, email: current.email, role, verified: true };
  const token = signToken({
    sub: current.id, judgeId: current.id, staffVersion: authVersion, hackathonId: body.hackathonId,
    role, name: current.name, ...(current.email ? { email: current.email } : {}),
  });
  res.json({ success: true, data: { token, judge: data, staff: data } });
};
