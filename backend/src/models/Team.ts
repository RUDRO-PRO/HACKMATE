import { createHash } from 'node:crypto';
import { Schema, model } from 'mongoose';
import { teamMembers, teamText } from '../../../packages/shared/src/teamMetadata.js';

const optionalText = { type: String, trim: true, set: teamText };

export function makeParticipants(names: readonly string[]) {
  return names.map(fullName => ({ memberId: crypto.randomUUID(), fullName, status: 'active' as const, isEligible: true }));
}

// Give read-only legacy rows a repeatable ID until an organizer confirms them.
export function legacyParticipants(team:{_id:unknown; members?:readonly string[]|null|undefined; leaderName?:string|null|undefined}) {
  return (teamMembers(team.members,team.leaderName ?? undefined)??[]).map(fullName=>{
    const key=createHash('sha256').update(JSON.stringify([String(team._id),fullName])).digest('hex');
    const memberId=[key.slice(0,8),key.slice(8,12),'8'+key.slice(13,16),'a'+key.slice(17,20),key.slice(20,32)].join('-');
    return {memberId,fullName,status:'active' as const,isEligible:true};
  });
}
export function activeNames(team:Parameters<typeof legacyParticipants>[0] & {participants?:readonly {fullName:string;status:string}[]|null|undefined}){
  return (team.participants?.length?team.participants:legacyParticipants(team)).filter(p=>p.status==='active').map(p=>p.fullName);
}

const participant = new Schema({
  memberId: { type: String, required: true },
  fullName: { type: String, trim: true, required: true },
  email: String, role: String,
  status: { type: String, enum: ['active', 'withdrawn', 'absent'], default: 'active', required: true },
  confirmedName: Boolean,
  isEligible: { type: Boolean, default: true, required: true },
}, { _id: false });

const teamSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true, index: true },
  teamCode: { type: String, required: true, unique: true, uppercase: true },
  authVersion: { type: Number, default: 0 },
  pinHash: { type: String, required: true, select: false },
  pinEncrypted: { type: String, select: false },
  leaderName: optionalText,
  participants: { type: [participant], default: undefined },
  needsReview: Boolean,
  archivedAt: Date,
  archivedBy: Schema.Types.ObjectId,
  archiveReason: String,
  importKey: String,
  importFingerprint: { type: String, select: false },
  members: { type: [String], default: undefined, set: (value: string[]) => teamMembers(value) ?? [] },
  track: optionalText,
  tableKey: { type: String, required: true, select: false },
  projectTitle: optionalText,
  problemStatement: optionalText,
  name: { type: String, required: true, trim: true },
  tableNumber: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
  githubUrl: optionalText,
  liveUrl: optionalText,
  leaderEmail: { type: String, default: '', lowercase: true, trim: true },
}, { timestamps: true, autoIndex: false });
// Archived records remain reserved for restore. Explicit archive queries opt in.
teamSchema.pre(['find', 'findOne', 'countDocuments', 'findOneAndUpdate'], function () {
  if (!Object.hasOwn(this.getFilter(), 'archivedAt')) this.where({ archivedAt: null });
});
teamSchema.pre('validate', function () { this.tableKey = this.tableNumber?.trim().toLowerCase(); });
teamSchema.index({ hackathonId: 1, tableKey: 1 }, { unique: true });
teamSchema.set('toJSON', { transform: (_doc, ret) => { Reflect.deleteProperty(ret, 'pinHash'); Reflect.deleteProperty(ret, 'pinEncrypted'); return ret; } });

teamSchema.index({hackathonId:1, archivedAt:1, tableNumber:1});
export const Team = model('Team', teamSchema);
