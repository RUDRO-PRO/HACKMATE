import { Schema, model } from 'mongoose';

const schema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true, index: true },
  teamId: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
  mentorId: { type: Schema.Types.ObjectId, ref: 'Judge', required: true },
  mentorName: { type: String, required: true },
  clientSubmissionId: { type: String, select: false },
  roundNumber: { type: Number, required: true, default: 1, min: 1, max: 5 },
  checkpointStatus: { type: String, enum: ['on_track', 'needs_help', 'blocked'], required: true },
  note: { type: String, default: '', maxlength: 5000 },
  suggestions: { type: [String], default: [] },
}, { timestamps: true });
schema.index({ hackathonId: 1, mentorId: 1, roundNumber: 1 });
schema.index({ hackathonId: 1, mentorId: 1, clientSubmissionId: 1 }, {
  unique: true, partialFilterExpression: { clientSubmissionId: { $type: 'string' } },
});
schema.set('toJSON', { transform: (_doc, ret) => { Reflect.deleteProperty(ret, 'clientSubmissionId'); return ret; } });
schema.index({hackathonId:1, teamId:1, roundNumber:1});
schema.index({hackathonId:1, roundNumber:1, teamId:1});
export const MentorNote = model('MentorNote', schema);
