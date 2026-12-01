import { Schema, model } from 'mongoose';

const evaluationSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true, index: true },
  teamId: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
  judgeId: { type: Schema.Types.ObjectId, ref: 'Judge', required: true },
  scores: { type: Map, of: { type: Number, min: 0, max: 100 }, required: true },
  quickTags: { type: [String], default: [] },
  rawComment: { type: String, default: '', maxlength: 5000 },
  voiceAudioUrl: { type: String, default: '' },
  clientUpdatedAt: { type: Date, required: true },
}, { timestamps: true });
evaluationSchema.index({ teamId: 1, judgeId: 1 }, { unique: true });

export const Evaluation = model('Evaluation', evaluationSchema);
