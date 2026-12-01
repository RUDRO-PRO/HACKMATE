import { Router, type RequestHandler } from 'express';
import { Schema, model } from 'mongoose';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { ApiError, email, objectId, signToken, validateRequest } from '../middleware/auth.js';
import { Judge } from '../models/Judge.js';
import { Team } from '../models/Team.js';

const organizerSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
}, { timestamps: true });
export const Organizer = model('Organizer', organizerSchema);

const password = z.string().min(12).max(72).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 UTF-8 bytes');
const pin = z.string().regex(/^[A-Z2-9]{6}$/);
const loginSchema = z.object({ email, password }).strict();
const attempts = new Map<string, { count: number; resetAt: number }>();
const limitAuth: RequestHandler = (req, _res, next) => {
  const now = Date.now();
  for (const [key, entry] of attempts) if (entry.resetAt <= now) attempts.delete(key);
  const key = req.ip ?? 'unknown';
  const entry = attempts.get(key) ?? { count: 0, resetAt: now + 15 * 60_000 };
  if ((!attempts.has(key) && attempts.size >= 10_000) || ++entry.count > 30) {
    throw new ApiError(429, 'Too many authentication attempts; retry in 15 minutes');
  }
  attempts.set(key, entry);
  next();
};
const router = Router();
router.use(limitAuth);

router.post('/organizer/register', async (req, res) => {
  const { body } = validateRequest(req, loginSchema.extend({ name: z.string().trim().min(1).max(120) }));
  const organizer = await Organizer.create({ name: body.name, email: body.email, passwordHash: await bcrypt.hash(body.password, 12) });
  res.status(201).json({ success: true, data: {
    token: signToken({ sub: organizer.id, role: 'organizer' }),
    organizer: { id: organizer.id, name: organizer.name, email: organizer.email },
  } });
});

router.post('/organizer/login', async (req, res) => {
  const { body } = validateRequest(req, loginSchema);
  const organizer = await Organizer.findOne({ email: body.email }).select('+passwordHash');
  if (!organizer || !await bcrypt.compare(body.password, organizer.passwordHash)) throw new ApiError(401, 'Invalid credentials');
  res.json({ success: true, data: {
    token: signToken({ sub: organizer.id, role: 'organizer' }),
    organizer: { id: organizer.id, name: organizer.name, email: organizer.email },
  } });
});

router.post('/judge/login', async (req, res) => {
  const { body } = validateRequest(req, z.object({ hackathonId: objectId, email, pin }).strict());
  const judge = await Judge.findOne({ hackathonId: body.hackathonId, email: body.email, verified: true }).select('+pinHash');
  if (!judge || !await bcrypt.compare(body.pin, judge.pinHash)) throw new ApiError(401, 'Invalid credentials');
  res.json({ success: true, data: {
    token: signToken({ sub: judge.id, role: 'judge', hackathonId: judge.hackathonId.toString() }),
    judge: { id: judge.id, hackathonId: judge.hackathonId.toString(), name: judge.name, email: judge.email, verified: judge.verified },
  } });
});

router.post('/team/login', async (req, res) => {
  const { body } = validateRequest(req, z.object({ teamCode: z.string().trim().min(1).max(100).toUpperCase(), pin }).strict());
  const team = await Team.findOne({ teamCode: body.teamCode }).select('+pinHash');
  if (!team || !await bcrypt.compare(body.pin, team.pinHash)) throw new ApiError(401, 'Invalid credentials');
  res.json({ success: true, data: {
    token: signToken({ sub: team.id, role: 'team', teamId: team.id }),
    team: {
      id: team.id, hackathonId: team.hackathonId.toString(), teamCode: team.teamCode,
      name: team.name, tableNumber: team.tableNumber, githubUrl: team.githubUrl,
      liveUrl: team.liveUrl, leaderEmail: team.leaderEmail,
    },
  } });
});

export default router;
