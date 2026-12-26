import { Schema, model } from 'mongoose';

const teamReportSchema = new Schema({
  hackathonId: { type: Schema.Types.ObjectId, ref: 'Hackathon', required: true, index: true },
  teamId: { type: Schema.Types.ObjectId, ref: 'Team', required: true },
  rawAvgScore: { type: Number, required: true, min: 0, max: 100 },
  normalizedScore: { type: Number, required: true, min: 0, max: 100 },
  zScore: { type: Number, default: 0 },
  emailSentAt: { type: Date, default: null, select: false },
  emailClaimUntil: { type: Date, default: null, select: false },
  emailFirstAttemptAt: { type: Date, default: null, select: false },
  emailError: { type: String, default: null, select: false },
  rank: { type: Number, required: true, min: 1, validate: Number.isInteger },
  percentile: { type: Number, required: true, min: 0, max: 100 },
  aiFeedback: { type: String, default: '' },
  winnerGap: { type: Number, required: true, min: 0 },
  githubAudit: { type: String, default: '' },
}, { timestamps: true });
teamReportSchema.index({ hackathonId: 1, teamId: 1 }, { unique: true });

export const TeamReport = model('TeamReport', teamReportSchema);
