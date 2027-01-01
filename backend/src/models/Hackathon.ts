import { Schema, model } from 'mongoose';
import { signatureKeys } from '../../../packages/shared/src/certificateLayout.js';
import { CERTIFICATE_FIELD_KEYS } from '../../../packages/shared/src/constants.js';

const rubricSchema = new Schema({
  id: { type: String, required: true },
  label: { type: String, required: true, trim: true },
  maxScore: { type: Number, required: true, min: Number.EPSILON, max: 100000 },
}, { _id: false });

const roundSchema = new Schema({
  roundNumber: { type: Number, required: true, min: 1, max: 5 },
  name: { type: String, required: true },
  criteria: { type: [new Schema({ id: { type: String, required: true }, name: { type: String, required: true }, maxScore: { type: Number, required: true, min: Number.EPSILON, max: 100000 } }, { _id: false })], required: true },
  totalMaxScore: { type: Number, required: true, min: Number.EPSILON },
  isActive: { type: Boolean, default: false },
  weight: { type: Number, default: 1, min: Number.EPSILON },
}, { _id: false });

const certificateFieldSchema = new Schema({
  key: { type: String, enum: CERTIFICATE_FIELD_KEYS, required: true },
  enabled: { type: Boolean, default: true, required: true },
  xPercent: { type: Number, required: true, min: 0, max: 100 },
  yPercent: { type: Number, required: true, min: 0, max: 100 },
  fontSize: { type: Number, required: true, min: 6, max: 400 },
  color: { type: String, required: true, match: /^#[0-9a-fA-F]{6}$/ },
  verticalAlign: { type: String, enum: ['top','middle','bottom'] },
  align: { type: String, enum: ['left', 'center', 'right'], default: 'center', required: true },
  awardText: String, fontFamily: String, widthPercent: Number, heightPercent: Number, maxFontSize: Number, minFontSize: Number,
  uppercase: Boolean, titlecase: Boolean, fontSizePct: Number, label: String, id: String,
  letterSpacing: Number, italic: Boolean, lineHeight: Number,
  fontWeight: { type: String, enum: ['normal', 'bold', '400','500','600','700'], default: 'bold', required: true },
}, { _id: false });

const signatureSchema = new Schema({
  key: { type: String, enum: signatureKeys, required: true },
  enabled: { type: Boolean, required: true },
  fileId: { type: Schema.Types.ObjectId, required: true },
  xPercent: { type: Number, min: 0, max: 100, required: true },
  yPercent: { type: Number, min: 0, max: 100, required: true },
  widthPercent: { type: Number, min: Number.EPSILON, max: 100, required: true },
  heightPercent: { type: Number, min: Number.EPSILON, max: 100, required: true },
}, { _id: false });

const certificateTemplateSchema = new Schema({
  signatures: { type: [signatureSchema], default: undefined,
    validate: (items: {key: string}[]) => items.length <= 2 && new Set(items.map(s=>s.key)).size === items.length },
  edition: String, layoutSavedAt: Date,
  fileId: { type: Schema.Types.ObjectId, required: true },
  contentType: { type: String, enum: ['image/png', 'image/jpeg', 'image/webp'], required: true },
  originalName: { type: String, required: true, maxlength: 255 },
  width: { type: Number, required: true, min: 1, max: 20000 },
  height: { type: Number, required: true, min: 1, max: 20000 },
  fields: { type: [certificateFieldSchema], default: [] },
}, { _id: false });

const hackathonSchema = new Schema({
  organizerId: { type: Schema.Types.ObjectId, required: true, ref: 'Organizer', index: true },
  name: { type: String, required: true, trim: true },
  date: { type: Date, required: true },
  rubric: {
    type: [rubricSchema], required: true,
    validate: {
      validator: (items: { id: string; maxScore: number }[]) => items.length > 0
        && new Set(items.map((item) => item.id)).size === items.length
        && items.reduce((sum, item) => sum + item.maxScore, 0) > 0,
      message: 'Rubric IDs must be unique and maximum scores must have a positive total',
    },
  },
  rounds: { type: [roundSchema], default: [] },
  activeRound: { type: Number, default: 1, min: 1, max: 5 },
  targetJudgeCount: { type: Number, default: 1, min: 1, max: 100 },
  status: { type: String, enum: ['draft', 'live', 'published'], default: 'draft', required: true },
  tieBreakers: { type: [String], default: ['technical implementation','innovation','problem solving'] },
  archivedAt: {type: Date, default:null},
  closedRounds: { type: [Number], default: [] },
  finalizedAt: Date,
  requireEvaluation: { type: Boolean, default: false },
  requireNamedMember: { type: Boolean, default: false },
  normalizationEnabled: { type: Boolean, default: false, required: true },
  autoEmailAt: { type: Date, default: null },
  releasedAt: Date,
  certificatesReleased: { type: Boolean, default: false },
  certificateTemplate: { type: certificateTemplateSchema, default: null },
  teamSequence: { type: Number, default: 0, select: false },
  revision: { type: Number, default: 0, select: false },
}, { timestamps: true });

hackathonSchema.pre('validate', function () {
  if (!this.rounds.length) return; // Legacy rubric-only documents remain valid.
  if (this.rounds.length > 5 || !this.rounds.some((r) => r.roundNumber === this.activeRound)) this.invalidate('rounds', 'Use 1-5 rounds and a valid activeRound');
  this.rounds.forEach((round, i) => {
    if (round.roundNumber !== i + 1 || !round.criteria.length || new Set(round.criteria.map((c) => c.id)).size !== round.criteria.length) this.invalidate('rounds', 'Rounds must be consecutive with unique, nonempty criteria');
    round.totalMaxScore = round.criteria.reduce((sum, c) => sum + c.maxScore, 0);
    round.isActive = round.roundNumber === this.activeRound;
  });
  this.set('rubric', this.rounds[0]!.criteria.map((c) => ({ id: c.id, label: c.name, maxScore: c.maxScore })));
});

hackathonSchema.index({ organizerId:1, archivedAt:1, createdAt:-1 });
export const Hackathon = model('Hackathon', hackathonSchema);
