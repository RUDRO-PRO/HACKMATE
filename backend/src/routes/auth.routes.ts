import { Router, type RequestHandler } from 'express';
import { Schema, model } from 'mongoose';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { ApiError, authenticate, requireRole, email, signToken, validateRequest } from '../middleware/auth.js';
import { loginStaff } from '../services/staffAuth.service.js';
import { Team } from '../models/Team.js';
import { teamMetadata } from '../../../packages/shared/src/teamMetadata.js';

const organizerSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, unique: true },
  passwordHash: { type: String, required: true, select: false },
  authVersion: { type: Number, default: 0 },
}, { timestamps: true });
export const Organizer = model('Organizer', organizerSchema);

const password = z.string().min(1).refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'Password must be at most 72 UTF-8 bytes');
const pin = z.string().trim().toUpperCase().regex(/^[A-Z2-9]{6}$/);
const loginSchema = z.object({ email: z.string().trim().pipe(email), password }).strict();
const registrationSchema = loginSchema.extend({
  name: z.string().trim().min(1).max(120),
  password: password.refine(value => Array.from(value).length >= 6, 'Use at least 6 characters'),
});
const attempts = new Map<string, { count: number; resetAt: number }>();
export const limitAuth: RequestHandler = (req, _res, next) => {
  const now = Date.now();
  // All entries have the same lifetime and retain insertion order.
  for (const [key, entry] of attempts) {
    if (entry.resetAt > now) break;
    attempts.delete(key);
  }
  const ip = req.ip ?? 'unknown';
  const body: unknown = req.body;
  const candidate = body && typeof body === 'object' ? ('email' in body ? body.email : 'passId' in body ? body.passId : 'teamCode' in body ? body.teamCode : undefined) : undefined;
  const identifier = typeof candidate === 'string' ? candidate.trim().toLowerCase().slice(0, 254) : '';
  const limits: [string, number][] = [[`ip:${ip}`, 300]];
  if (identifier) limits.push([`acct:${ip}:${identifier}`, 30], [`identity:${identifier}`,60]);
  for (const [key, limit] of limits) {
    const entry = attempts.get(key) ?? { count: 0, resetAt: now + 15 * 60_000 };
    if ((!attempts.has(key) && attempts.size >= 100_000) || ++entry.count > limit) {
      throw new ApiError(429, 'Too many authentication attempts; retry in 15 minutes');
    }
    attempts.set(key, entry);
  }
  next();
};
const router = Router();
router.use(limitAuth);

router.post('/organizer/register', async (req, res) => {
  const { body } = validateRequest(req, registrationSchema);
  const organizer = await Organizer.create({ name: body.name, email: body.email, passwordHash: await bcrypt.hash(body.password, 12) });
  res.status(201).json({ success: true, data: {
    token: signToken({ sub: organizer.id, role: 'organizer', authVersion: organizer.authVersion ?? 0 }),
    organizer: { id: organizer.id, name: organizer.name, email: organizer.email },
  } });
});

router.get('/organizer/me', authenticate, requireRole('organizer'), async (req, res) => {
  const organizer = await Organizer.findById(req.auth!.sub);
  if (!organizer) throw new ApiError(401, 'Sign in again');
  res.json({ success: true, data: { id: organizer.id, name: organizer.name, email: organizer.email } });
});

router.post('/organizer/login', async (req, res) => {
  const { body } = validateRequest(req, loginSchema);
  const organizer = await Organizer.findOne({ email: body.email }).select('+passwordHash');
  if (!organizer || !await bcrypt.compare(body.password, organizer.passwordHash)) throw new ApiError(401, 'Invalid credentials');
  res.json({ success: true, data: {
    token: signToken({ sub: organizer.id, role: 'organizer', authVersion: organizer.authVersion ?? 0 }),
    organizer: { id: organizer.id, name: organizer.name, email: organizer.email },
  } });
});

router.post('/judge/login', loginStaff);

router.post('/team/login', async (req, res) => {
  const { body } = validateRequest(req, z.object({ teamCode: z.string().trim().min(1).max(100).toUpperCase(), pin }).strict());
  const team = await Team.findOne({ teamCode: body.teamCode }).select('+pinHash');
  if (!team || !await bcrypt.compare(body.pin, team.pinHash) || !await Team.exists({_id:team._id,pinHash:team.pinHash})) throw new ApiError(401, 'Invalid credentials');
  res.json({ success: true, data: {
    token: signToken({ sub: team.id, role: 'team', teamId: team.id, teamVersion:team.authVersion??0 }),
    team: {
      id: team.id, hackathonId: team.hackathonId.toString(), teamCode: team.teamCode,
      name: team.name, tableNumber: team.tableNumber, leaderEmail: team.leaderEmail,
      ...teamMetadata({ githubUrl: team.githubUrl, liveUrl: team.liveUrl }),
    },
  } });
});

export default router;
