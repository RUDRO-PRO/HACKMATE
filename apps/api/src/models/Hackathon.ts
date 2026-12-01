import { Schema, model } from 'mongoose';

const rubricSchema = new Schema({
  id: { type: String, required: true },
  label: { type: String, required: true, trim: true },
  maxScore: { type: Number, required: true, min: Number.EPSILON, max: 100 },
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
        && Math.abs(items.reduce((sum, item) => sum + item.maxScore, 0) - 100) < 1e-8,
      message: 'Rubric IDs must be unique and maximum scores must total 100',
    },
  },
  status: { type: String, enum: ['draft', 'live', 'published'], default: 'draft', required: true },
  normalizationEnabled: { type: Boolean, default: false, required: true },
  autoEmailAt: { type: Date, default: null },
  teamSequence: { type: Number, default: 0, select: false },
  revision: { type: Number, default: 0, select: false },
}, { timestamps: true });

export const Hackathon = model('Hackathon', hackathonSchema);
