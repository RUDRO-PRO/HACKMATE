import { Schema, model } from 'mongoose';

const teamSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true, index: true },
  teamCode: { type: String, required: true, unique: true, uppercase: true },
  pinHash: { type: String, required: true, select: false },
  pinEncrypted: { type: String, select: false },
  leaderName: { type: String, default: '' },
  members: { type: [String], default: [] },
  track: { type: String, default: '' },
  tableKey: { type: String, required: true, select: false },
  projectTitle: { type: String, default: '' },
  name: { type: String, required: true, trim: true },
  tableNumber: { type: String, required: true, trim: true, minlength: 1, maxlength: 60 },
  githubUrl: { type: String, default: '' },
  liveUrl: { type: String, default: '' },
  leaderEmail: { type: String, required: true, lowercase: true, trim: true },
}, { timestamps: true, autoIndex: false });
teamSchema.pre('validate', function () { this.tableKey = this.tableNumber?.trim().toLowerCase(); });
teamSchema.index({ hackathonId: 1, tableKey: 1 }, { unique: true });
teamSchema.set('toJSON', { transform: (_doc, ret) => { Reflect.deleteProperty(ret, 'pinHash'); Reflect.deleteProperty(ret, 'pinEncrypted'); return ret; } });

export const Team = model('Team', teamSchema);
