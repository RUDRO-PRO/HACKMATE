import { Schema, model } from 'mongoose';

const judgeSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, default: '', lowercase: true, trim: true },
  organization: String,
  pinEncrypted: { type: String, select: false },
  issuedPinTags: { type: [String], select: false, default: [] },
  checkedInAt: Date,
  assignedRounds: { type: [Number], default: [] },
  assignedTeams: { type: [String], default: [] },
  assignedCriteria: { type: [String], default: [] },
  pinHash: { type: String, required: true, select: false },
  role: { type: String, enum: ['judge', 'mentor'], default: 'judge', required: true },
  track: { type: String, default: '' },
  expertise: { type: [String], default: [] },
  authVersion: { type: Number, default: 0 },
  activityRevision: { type: Number, default: 0, select: false },
  revokedAt: { type: Date, default: null },
  verified: { type: Boolean, default: false, required: true },
}, { timestamps: true, autoIndex: false });
judgeSchema.index({ hackathonId: 1, email: 1, role: 1 }, { name: 'unique_staff_email_role', unique: true, partialFilterExpression: { email: { $gt: '' } } });
judgeSchema.index({ hackathonId: 1, verified: 1, revokedAt: 1 });
judgeSchema.index({ email: 1, verified: 1, revokedAt: 1 });
judgeSchema.set('toJSON', { transform: (_doc, ret) => { Reflect.deleteProperty(ret, 'pinHash'); Reflect.deleteProperty(ret, 'pinEncrypted'); Reflect.deleteProperty(ret, 'issuedPinTags'); return ret; } });

export const Judge = model('Judge', judgeSchema);
