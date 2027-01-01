import mongoose, { type ClientSession } from 'mongoose';
import { ApiError } from '../middleware/auth.js';
import { Team, legacyParticipants } from '../models/Team.js';
import { Hackathon } from '../models/Hackathon.js';
import { TeamReport } from '../models/TeamReport.js';
import { Evaluation } from '../models/Evaluation.js';
import { certificateRecipients } from './certificate.service.js';

export type EventDoc = InstanceType<typeof Hackathon>;
export type Issue = {
  _id: string;
  eventId: string;
  teamId: string;
  name: string;
  memberId?: string;
  issuedAt: Date;
  values?: { participantName:string;teamName:string;projectTitle:string;problemStatement:string;track:string;date:string;eventName:string;verificationId:string;rank:string;award:string };
  reissuedAt?: Date;
};
export const issues = () => mongoose.connection.collection<Issue>('certificateIssues');
export const customFonts = () =>
  mongoose.connection.collection<{ _id: string; data: Buffer; name: string; version?: string }>('certificateFonts');
export const released = (e: EventDoc) =>
  e.status === 'published' && !!e.certificatesReleased && !!e.certificateTemplate;
export const validName = (s: string, confirmed: boolean|null = false) =>
  !!s.trim() &&
  /\p{L}/u.test(s) &&
  !/[;|\r\n]/.test(s) &&
  (confirmed || !s.includes(',') || /,\s*(jr|sr|ii|iii|iv)\.?$/i.test(s)) &&
  !/^(n\/?a|none|null|undefined)$/i.test(s.trim());
export async function roster(event: EventDoc, session: ClientSession | null = null, teamId?: string) {
  const scope = { hackathonId: event._id };
  const teams = await Team.find({ ...scope, archivedAt: null, ...(teamId ? { _id: teamId } : {}) }).session(session);
  const evaluated = await Evaluation.distinct('teamId', { ...scope, ...(teamId ? { teamId } : {}) }).session(
    session,
  );
  const reports = await TeamReport.find(scope).select('teamId rank').session(session).lean();
  const judged = new Set(evaluated.map(String));
  const ranks = new Map(reports.map((r) => [String(r.teamId), r.rank]));
  const flags: string[] = [];
  const rows = teams.flatMap((t) => {
    const tid = String(t._id);
    const people=t.participants?.length?t.participants:legacyParticipants(t);
    const ids=new Map(people.map(p=>[p.fullName,p.memberId]));
    const list = certificateRecipients(t, String(event.certificateTemplate?.fileId)+(event.certificateTemplate?.edition ?? ''));
    if (!t.participants?.length && !list.some((r) => r.name)) flags.push(t.name + ' · No registered names');
    for (const p of t.participants ?? []) {
      if (!p.isEligible || p.status !== 'active')
        flags.push(t.name + ' · ' + p.fullName + ' · ' + (!p.isEligible ? 'Ineligible' : p.status));
    }
    if (!judged.has(tid) && event.requireEvaluation) {
      flags.push(t.name + ' · Evaluation required');
      return [];
    }
    return list
      .filter((r) => {
        if (!r.name && !t.participants?.length) return !event.requireNamedMember;
        if (validName(r.name, t.participants?.find(p=>p.fullName===r.name)?.confirmedName)) return true;
        flags.push(t.name + ' · Invalid participant name');
        return false;
      })
      .map((r) => ({
        ...r,
        ...(ids.has(r.name)?{memberId:ids.get(r.name)!}:{}),
        teamId: tid,
        team: t.name,
        code: t.teamCode,
        values: {
          participantName: r.name,
          teamName: t.name,
          projectTitle: t.projectTitle ?? '',
          problemStatement: t.problemStatement ?? '',
          track: t.track ?? '',
          date: event.date?.toJSON()?.slice(0,10) ?? '',
          eventName: event.name,
          verificationId: r.id,
          rank: judged.has(tid) && ranks.get(tid) ? 'Rank #' + ranks.get(tid) + ' of ' + reports.length : '',
          award: 'Participation',
        },
      }));
  });
  // Reuse the issued field values even if later report metadata changes.
  const records = rows.length ? await issues().find({eventId:String(event._id),_id:{$in:rows.map(r=>r.id)}},session?{session}:{}).toArray() : [];
  const byId = new Map(records.map(record=>[record._id,record]));
  for(const row of rows){
    const record=byId.get(row.id);
    if(record?.values && record.teamId===row.teamId) row.values=record.values;
  }
  return { flags, rows, byId, teams };
}
export type Recipient = Awaited<ReturnType<typeof roster>>['rows'][number];

export async function issue(event: EventDoc, session: ClientSession | null = null, replacement = false) {
  if (!released(event)) return;
  const { rows } = await roster(event, session);
  if(session && rows.some(r=>r.name) && !event.certificateTemplate?.fields.some(f=>f.key==='participantName' && f.enabled))
    throw new ApiError(409,'Enable Participant Name to issue individual certificates.');
  if(session && event.certificateTemplate?.fields.some(f=>f.enabled && f.fontFamily==='Custom') &&
     !await customFonts().findOne({_id:String(event._id)},{session,projection:{_id:1}}))
    throw new ApiError(409,'Upload the selected custom font before release.');
  const now = new Date();
  if (rows.length)
    await issues().bulkWrite(
      rows.map((r) => ({
        updateOne: {
          filter: { _id: r.id },
          upsert: true,
          update: {
            $setOnInsert: {
              eventId: String(event._id),
              teamId: r.teamId,
              name: r.name, values:r.values, ...(r.memberId?{memberId:r.memberId}:{}),
              issuedAt: now,
              ...(replacement ? { reissuedAt: now } : {}),
            },
          },
        },
      })),
      session ? { session } : {},
    );
}
