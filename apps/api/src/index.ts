import dns from 'node:dns';
if (process.env.NODE_ENV !== 'production') dns.setServers(['8.8.8.8', '1.1.1.1']);
import 'dotenv/config';
import { pathToFileURL } from 'node:url';
import express, { type ErrorRequestHandler } from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { z } from 'zod';
import { connectDB } from './config/db.js';
import { ApiError, jwtSecret } from './middleware/auth.js';
import authRoutes, { Organizer } from './routes/auth.routes.js';
import organizerRoutes from './routes/organizer.routes.js';
import teamRoutes from './routes/team.routes.js';
import { startEmailScheduler } from './services/email.service.js';
import judgeRoutes from './routes/judge.routes.js';
import { Hackathon } from './models/Hackathon.js';
import { Team } from './models/Team.js';
import { Judge } from './models/Judge.js';
import { Evaluation } from './models/Evaluation.js';
import { MentorNote } from './models/MentorNote.js';
import { migrateMultiRound } from './services/migrations.service.js';
import { TeamReport } from './models/TeamReport.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', z.coerce.number().int().min(0).parse(process.env.TRUST_PROXY_HOPS ?? (process.env.RENDER === 'true' ? 1 : 0)));
app.use(cors({ origin: '*', methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowedHeaders: ['Content-Type', 'Authorization', 'X-Upload-Key', 'X-Template-Name'] }));
const json1mb = express.json({ limit: '1mb' });
app.use((req, res, next) => {
  if (/^\/api\/organizer\/hackathons\/[a-f0-9]{24}\/certificate-template$/i.test(req.path)) return next();
  return json1mb(req, res, next);
});
app.use(express.text({ type: ['text/csv', 'application/csv'], limit: '1mb' }));
app.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
app.get('/health', (_req, res) => { res.status(200).json({ ok: true, service: 'hackmate-api' }); });
app.use('/api/auth', authRoutes);
app.use('/api/organizer', organizerRoutes);
app.use('/api/judge', judgeRoutes);
app.use('/api/team', teamRoutes);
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
    console.error('Unhandled API error:', error instanceof Error ? (process.env.NODE_ENV === 'test' ? error.stack : error.name) : 'Unknown error');
    res.status(500).json({ success: false, error: { message: 'Internal server error' } });
  }
};
app.use(errorHandler);

async function start(): Promise<void> {
  jwtSecret();
  const port = z.coerce.number().int().min(1).max(65535).default(5000).parse(process.env.PORT);
  await connectDB();
  await migrateMultiRound();
  await mongoose.connection.db!.collection('judgeAudio.files').createIndex({ 'metadata.ownerId': 1, 'metadata.uploadKey': 1 }, { unique: true });
  await Promise.all([Organizer.init(), Hackathon.init(), Team.init(), Judge.init(), Evaluation.init(), MentorNote.init(), TeamReport.init()]);
  const server = app.listen(port, () => console.info(`API listening on port ${port}`));
  const stopEmailScheduler = startEmailScheduler();
  server.on('error', () => { console.error('HTTP server failed'); void mongoose.disconnect().finally(() => process.exit(1)); });
  const shutdown = (): void => {
    stopEmailScheduler();
    const timeout = setTimeout(() => process.exit(1), 10_000).unref();
    server.close(() => { void mongoose.disconnect().finally(() => { clearTimeout(timeout); process.exit(0); }); });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  start().catch(async (err) => { console.error("EXACT ERROR:", err);
    console.error('API startup failed; check PORT, MONGO_URI, JWT_SECRET and database availability');
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}
