import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { z } from 'zod';
import { connectDB } from './config/db.js';
import { ApiError, jwtSecret } from './middleware/auth.js';
import authRoutes, { Organizer } from './routes/auth.routes.js';
import organizerRoutes, { emailEnabled } from './routes/organizer.routes.js';
import judgeRoutes from './routes/judge.routes.js';
import { Hackathon } from './models/Hackathon.js';
import { Team } from './models/Team.js';
import { Judge } from './models/Judge.js';
import { Evaluation } from './models/Evaluation.js';
import { TeamReport } from './models/TeamReport.js';

export const app = express();
app.disable('x-powered-by');
app.use(cors({ origin: '*', methods: ['GET', 'POST', 'PATCH', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'X-Upload-Key'] }));
app.use(express.json({ limit: '1mb' }));
app.use(express.text({ type: ['text/csv', 'application/csv'], limit: '1mb' }));
app.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.use('/api/auth', authRoutes);
app.use('/api/organizer', organizerRoutes);
app.use('/api/judge', judgeRoutes);
app.use((_req, _res, next) => next(new ApiError(404, 'Route not found')));

const errorHandler: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
  if (error instanceof z.ZodError) {
    res.status(400).json({ success: false, error: { message: 'Validation failed', issues: error.issues.map(({ path, message }) => ({ path, message })) } });
  } else if (error instanceof ApiError) {
    res.status(error.status).json({ success: false, error: { message: error.message } });
  } else if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    res.status(409).json({ success: false, error: { message: 'A record with these unique fields already exists' } });
  } else if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    res.status(400).json({ success: false, error: { message: 'Invalid record data' } });
  } else if (typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' && [400, 413, 415].includes(error.status)) {
    res.status(error.status).json({ success: false, error: { message: error.status === 413 ? 'Request body too large' : 'Invalid request body or encoding' } });
  } else {
    console.error('Unhandled API error:', error instanceof Error ? error.name : 'Unknown error');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};
app.use(errorHandler);

async function deliverScorecard(): Promise<void> {
  if (!emailEnabled()) return;
  const now = new Date();
  const events = await Hackathon.find({ status: 'published', autoEmailAt: { $ne: null, $lte: now } }).select('_id name normalizationEnabled');
  if (!events.length) return;
  const report = await TeamReport.findOneAndUpdate({
    hackathonId: { $in: events.map((event) => event._id) }, emailSentAt: null,
    $and: [
      { $or: [{ emailClaimUntil: null }, { emailClaimUntil: { $lte: now } }] },
      { $or: [{ emailFirstAttemptAt: null }, { emailFirstAttemptAt: { $gte: new Date(Date.now() - 23 * 60 * 60_000) } }] },
    ],
  }, [{ $set: { emailClaimUntil: new Date(Date.now() + 60_000), emailFirstAttemptAt: { $ifNull: ['$emailFirstAttemptAt', now] } } }], { new: true });
  if (!report) return;
  try {
    const team = await Team.findById(report.teamId);
    const event = events.find((entry) => entry.id === report.hackathonId.toString());
    if (!team || !event) throw new Error('Recipient not found');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `scorecard-${report.id}` },
      body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [team.leaderEmail], subject: `${event.name.replace(/[\r\n]/g, ' ')} — Your team scorecard`,
        text: `${team.name}\nTeam ID: ${team.teamCode}\nRank: ${report.rank}\nRaw average: ${report.rawAvgScore.toFixed(2)} / 100\n${event.normalizationEnabled ? `Z-score: ${report.zScore.toFixed(2)}\n` : ''}${report.aiFeedback ? `\nFeedback\n${report.aiFeedback}` : ''}` }),
    });
    if (!response.ok) throw new Error('Email provider rejected delivery');
    await TeamReport.updateOne({ _id: report._id }, { $set: { emailSentAt: new Date(), emailClaimUntil: null, emailError: null } });
  } catch {
    await TeamReport.updateOne({ _id: report._id }, { $set: { emailError: 'Delivery failed; retrying for up to 23 hours', emailClaimUntil: new Date(Date.now() + 60_000) } });
  }
}

async function start(): Promise<void> {
  jwtSecret();
  const port = z.coerce.number().int().min(1).max(65535).default(5000).parse(process.env.PORT);
  await connectDB();
  await mongoose.connection.db!.collection('judgeAudio.files').createIndex({ 'metadata.ownerId': 1, 'metadata.uploadKey': 1 }, { unique: true });
  await Promise.all([Organizer.init(), Hackathon.init(), Team.init(), Judge.init(), Evaluation.init(), TeamReport.init()]);
  const server = app.listen(port, () => console.info(`API listening on port ${port}`));
  let sending = false;
  const emailTimer = setInterval(() => {
    if (sending) return;
    sending = true;
    void deliverScorecard().catch(() => console.error('Scorecard delivery failed')).finally(() => { sending = false; });
  }, 1000).unref();
  server.on('error', () => { console.error('HTTP server failed'); void mongoose.disconnect().finally(() => process.exit(1)); });
  const shutdown = (): void => {
    clearInterval(emailTimer);
    const timeout = setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => { void mongoose.disconnect().finally(() => { clearTimeout(timeout); process.exit(0); }); });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start().catch(async () => {
    console.error('API startup failed; check PORT, MONGO_URI, JWT_SECRET and database availability');
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}
