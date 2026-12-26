import { Schema, model } from 'mongoose';

const evaluationSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true, index: true },
  teamId: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
  judgeId: { type: Schema.Types.ObjectId, ref: 'Judge', required: true },
  roundNumber: { type: Number, default: 1, required: true, min: 1, max: 5 },
  scores: { type: Map, of: { type: Number, min: 0, max: 100000 }, required: true },
  quickTags: { type: [String], default: [] },
  rawComment: { type: String, default: '', maxlength: 5000 },
  voiceAudioUrl: { type: String, default: '' },
  clientUpdatedAt: { type: Date, required: true },
}, { timestamps: true, autoIndex: false });
evaluationSchema.index({ hackathonId: 1, teamId: 1, judgeId: 1, roundNumber: 1 }, { unique: true });
evaluationSchema.index({ hackathonId: 1, judgeId: 1, updatedAt: -1 });

evaluationSchema.index({ hackathonId: 1, roundNumber: 1, teamId: 1 });
evaluationSchema.index({hackathonId:1, roundNumber:1, judgeId:1});
export const Evaluation = model('Evaluation', evaluationSchema);
