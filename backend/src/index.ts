import 'dotenv/config';
import { allowedOrigins } from './config/origins.js';
import { issue, issues } from './services/issuance.service.js';
import { recoverReports } from './services/reportJobs.service.js';
import dns from 'node:dns';
if (process.env.NODE_ENV !== 'production') dns.setServers(['8.8.8.8', '1.1.1.1']);
import { pathToFileURL } from 'node:url';
import compression from 'compression';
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
app.set('trust proxy', z.coerce.number().int().min(0).parse(process.env.TRUST_PROXY_HOPS ?? (process.env.NODE_ENV === 'production' || process.env.RENDER === 'true' ? 1 : 0)));
app.use(compression({threshold:1024}));
app.use(cors({
  credentials: true,
  exposedHeaders: ['X-Session-Invalid', 'X-Font-Variant', 'X-Fit-Warning'],
  origin(origin, done) {
    const local = process.env.NODE_ENV !== 'production' && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin ?? '');
    done(null, !!origin && (local || allowedOrigins.has(origin)));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Upload-Key', 'X-Template-Name'],
}));
app.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next(); });
app.get(['/health', '/api/health'], (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});
const jsonBody = express.json({ limit: '10mb' });
const importBody = express.json({ limit: '1mb' });
app.use((req, res, next) => {
  if (/^\/api\/organizer\/restore\/?$/i.test(req.path)) return next();
  if (/^\/api\/organizer\/hackathons\/[a-f0-9]{24}\/certificate-template$/i.test(req.path)) return next();
  if (/^\/api\/organizer\/hackathons\/[^/]+\/teams\/import\/?$/i.test(req.path)) return importBody(req, res, next);
  return jsonBody(req, res, next);
});
const csvTypes = ['text/csv', 'application/csv'];
app.use(express.text({ type: csvTypes, limit: '1mb' }));
app.get('/ready', async (_req,res)=>{
  const start=performance.now();
  let ok=false;
  if(mongoose.connection.readyState===1 && mongoose.connection.db){
    try {await mongoose.connection.db.command({ping:1},{timeoutMS:1500});ok=true;} catch { /* unavailable */ }
  }
  res.status(ok?200:503).json({ok,service:'hackmate-api',uptimeSeconds:Math.floor(process.uptime()),database:ok?'connected':'unavailable',latencyMs:Math.round(performance.now()-start)});
});
app.use('/api/auth', authRoutes);
app.use('/api/organizer', organizerRoutes);
app.use('/api/judge', judgeRoutes);
app.use('/api/team', teamRoutes);
app.use((_req, _res, next) => next(new ApiError(404, 'Route not found')));

const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  if(res.headersSent){res.destroy();return;}
  const fail = (status: number, message: string) => {
    res.status(status).json({ success: false, error: message });
  };
  if (error instanceof z.ZodError) {
    res.status(400).json({ success: false, error: 'Validation failed',
      issues: error.issues.map(({ path, message }) => ({ path, message })) });
  } else if (error instanceof ApiError) {
    fail(error.status, error.message);
  } else if (error instanceof mongoose.mongo.MongoServerError && error.code === 11000) {
    fail(409, 'A record with these unique fields already exists');
  } else if (error instanceof mongoose.Error.DocumentNotFoundError) {
    fail(404, 'Record not found');
  } else if (error instanceof mongoose.Error.VersionError) {
    fail(409, 'Record changed. Refresh and retry.');
  } else if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError ||
             error instanceof URIError || (error instanceof Error && error.name === 'BSONError')) {
    fail(400, 'Invalid record data or identifier');
  } else if (error instanceof mongoose.mongo.MongoNetworkError || error instanceof mongoose.mongo.MongoServerSelectionError ||
             error instanceof mongoose.Error.MongooseServerSelectionError ||
             (error instanceof mongoose.mongo.MongoError && (error.hasErrorLabel('TransientTransactionError') ||
               error.hasErrorLabel('RetryableWriteError') || error.code === 50))) {
    fail(503, 'Database temporarily unavailable. Please retry.');
  } else if (typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number' && [400, 413, 415].includes(error.status)) {
    if (error.status === 413 && req.is(csvTypes)) return fail(400, 'CSV must be smaller than 1 MB.');
    fail(error.status, error.status === 413 ? 'Request body too large' : 'Invalid request body or encoding');
  } else {
    console.error('Unhandled API error:', error instanceof Error ? (process.env.NODE_ENV === 'test' ? error.stack : error.name) : 'Unknown error');
    fail(500, 'Internal server error');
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
  await mongoose.connection.collection('scoreHistory').createIndex({ eventId: 1, teamId: 1, at: -1 });
  await mongoose.connection.collection('rosterAudit').createIndex({eventId:1,at:-1});
  await mongoose.connection.collection('judgeAudio.files').createIndex({'metadata.hackathonId':1});
  await mongoose.connection.collection('reportJobs').createIndex({'status.running':1,until:1});
  await mongoose.connection.collection('restoredCertificateHistory').createIndex({eventId:1});
  await issues().createIndex({eventId:1});
  for await (const event of Hackathon.find({status:'published',certificatesReleased:true,certificateTemplate:{$ne:null}})) {
    if (!await issues().findOne({eventId:String(event._id)})) await issue(event);
  }
  const server = app.listen(port, () => console.info(`API listening on port ${port}`));
  const reportTimer = recoverReports();
  const stopEmailScheduler = startEmailScheduler();
  server.on('error', () => { console.error('HTTP server failed'); void mongoose.disconnect().finally(() => process.exit(1)); });
  const shutdown = (): void => {
    clearInterval(reportTimer);
    stopEmailScheduler();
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
