import { Schema, model } from 'mongoose';

const judgeSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true },
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  pinHash: { type: String, required: true, select: false },
  verified: { type: Boolean, default: false, required: true },
}, { timestamps: true });
judgeSchema.index({ hackathonId: 1, email: 1 }, { unique: true });
judgeSchema.set('toJSON', { transform: (_doc, ret) => { Reflect.deleteProperty(ret, 'pinHash'); return ret; } });

export const Judge = model('Judge', judgeSchema);
