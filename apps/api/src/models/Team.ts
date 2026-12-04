import { Schema, model } from 'mongoose';
import { teamMembers, teamText } from '../../../../packages/shared/src/teamMetadata.js';

const optionalText = { type: String, trim: true, set: teamText };

const teamSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true, index: true },
  teamCode: { type: String, required: true, unique: true, uppercase: true },
  pinHash: { type: String, required: true, select: false },
  pinEncrypted: { type: String, select: false },
  leaderName: optionalText,
  members: { type: [String], default: undefined, set: (value: string[]) => teamMembers(value) },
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
teamSchema.pre('validate', function () { this.tableKey = this.tableNumber?.trim().toLowerCase(); });
teamSchema.index({ hackathonId: 1, tableKey: 1 }, { unique: true });
teamSchema.set('toJSON', { transform: (_doc, ret) => { Reflect.deleteProperty(ret, 'pinHash'); Reflect.deleteProperty(ret, 'pinEncrypted'); return ret; } });

export const Team = model('Team', teamSchema);
