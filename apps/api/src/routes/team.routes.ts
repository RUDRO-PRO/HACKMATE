import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ApiError, authenticate, requireRole, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { teamMetadata, teamTextFields } from '../../../../packages/shared/src/teamMetadata.js';
import { TeamReport } from '../models/TeamReport.js';
import { fallbackFeedback, readReportEnvelope } from '../services/normalization.service.js';
import { auditSchema } from '../services/githubAudit.service.js';
import { judgeRedactor } from '../services/aiFeedback.service.js';
import { CERTIFICATE_BUCKET } from '../services/certificate.service.js';

declare global { namespace Express { interface Request { user?: { teamId: string } } } }
const router = Router();
router.use(authenticate, requireRole('team'));
router.use((req, _res, next) => {
  if (req.auth?.role !== 'team') throw new ApiError(403, 'Forbidden');
  req.user = { teamId: req.auth.teamId };
  next();
});

router.get('/scorecard', async (req, res) => {
  validateRequest(req, z.object({}).strict());
  const team = await Team.findById(req.user!.teamId).select(['hackathonId', 'name', 'teamCode', 'members', ...teamTextFields]);
  if (!team) throw new ApiError(404, 'Team not found');
  const event = await Hackathon.findById(team.hackathonId).select('name date status normalizationEnabled certificateTemplate');
  if (!event) throw new ApiError(404, 'Hackathon not found');
  if (event.status !== 'published') {
    res.json({ success: true, data: { locked: true, message: 'Judging in progress. Results will unlock once published.' } });
    return;
  }
  const report = await TeamReport.findOne({ teamId: req.user!.teamId, hackathonId: team.hackathonId });
  const envelope = report ? readReportEnvelope(report.aiFeedback) : null;
  if (!report || !envelope) throw new ApiError(409, 'Your scorecard is being prepared. Please try again later.');
  let audit: z.infer<typeof auditSchema> | null = null;
  const legacyMissingContext = envelope.version === 1 && (!team.problemStatement?.trim() || !team.projectTitle?.trim());
  if (!legacyMissingContext && (team.githubUrl || team.liveUrl)) {
    try { audit = auditSchema.parse(JSON.parse(report.githubAudit)); } catch {}
  }
  const redact = await judgeRedactor(team.hackathonId.toString());
  const feedback = legacyMissingContext && envelope.feedbackStatus === 'generated'
    ? fallbackFeedback(envelope.winnerGap, envelope.evaluationCount > 0)
    : envelope.feedback;
  res.json({
    success: true,
    data: {
      locked: false,
      teamId: req.user!.teamId,
      team: {
        name: team.name,
        teamCode: team.teamCode,
        ...teamMetadata(team),
      },
      hackathon: {
        name: event.name,
        date: event.date.toISOString(),
      },
      certificateTemplate: event.certificateTemplate
        ? {
            width: event.certificateTemplate.width,
            height: event.certificateTemplate.height,
            fields: event.certificateTemplate.fields,
          }
        : null,
      categoryScores: envelope.categoryScores,
      totalScore: event.normalizationEnabled ? report.normalizedScore : report.rawAvgScore,
      rawAvgScore: report.rawAvgScore,
      normalizedScore: report.normalizedScore,
      rank: report.rank,
      totalTeams: envelope.totalTeams,
      percentile: report.percentile,
      evaluationCount: envelope.evaluationCount,
      winnerGap: Object.fromEntries(
        Object.entries(envelope.winnerGap).map(([key, value]) => [key, { ...value, label: redact(value.label) }]),
      ),
      aiFeedback: {
        workedWell: feedback.workedWell.map(redact),
        marksCut: feedback.marksCut.map(redact),
        nextSteps: feedback.nextSteps.map(redact),
        winningGapSummary: redact(feedback.winningGapSummary),
      },
      githubAudit: audit ? { ...audit, commitHealth: redact(audit.commitHealth), summary: audit.summary.map(redact) } : null,
    },
  });
});

router.get('/certificate-template/image', async (req, res, next) => {
  validateRequest(req, z.object({}).strict());
  const team = await Team.findById(req.user!.teamId).select('hackathonId');
  if (!team) throw new ApiError(404, 'Team not found');
  const event = await Hackathon.findById(team.hackathonId).select('status certificateTemplate');
  if (!event) throw new ApiError(404, 'Hackathon not found');
  if (event.status !== 'published') throw new ApiError(403, 'Certificates are locked until results are published');
  if (!event.certificateTemplate) throw new ApiError(404, 'No certificate template uploaded');

  const db = mongoose.connection.db;
  if (!db) throw new ApiError(503, 'Certificate template storage unavailable');
  const bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: CERTIFICATE_BUCKET });
  const file = await bucket.find({ _id: event.certificateTemplate.fileId }).next();
  if (!file) throw new ApiError(404, 'Certificate template image not found');

  res.setHeader('Content-Type', event.certificateTemplate.contentType);
  res.setHeader('Content-Length', file.length);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = bucket.openDownloadStream(file._id);
  res.on('close', () => stream.destroy());
  stream.on('error', (error: Error) => { if (res.headersSent) res.destroy(error); else next(error); });
  stream.pipe(res);
});

export default router;
