import { Schema, model } from 'mongoose';

const teamSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true, index: true },
  teamCode: { type: String, required: true, unique: true, uppercase: true },
  pinHash: { type: String, required: true, select: false },
  pinEncrypted: { type: String, select: false },
  leaderName: { type: String, default: '' },
  members: { type: String, default: '' },
  projectTitle: { type: String, default: '' },
  name: { type: String, required: true, trim: true },
  tableNumber: { type: Number, required: true, min: 1, validate: Number.isInteger },
  githubUrl: { type: String, default: '' },
  liveUrl: { type: String, default: '' },
  leaderEmail: { type: String, required: true, lowercase: true, trim: true },
}, { timestamps: true });
teamSchema.index({ hackathonId: 1, tableNumber: 1 }, { unique: true });
teamSchema.set('toJSON', { transform: (_doc, ret) => { Reflect.deleteProperty(ret, 'pinHash'); Reflect.deleteProperty(ret, 'pinEncrypted'); return ret; } });

export const Team = model('Team', teamSchema);
