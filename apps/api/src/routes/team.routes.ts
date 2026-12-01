import { Router } from 'express';
import { z } from 'zod';
import { ApiError, authenticate, requireRole, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { TeamReport } from '../models/TeamReport.js';
import { readReportEnvelope } from '../services/normalization.service.js';
import { auditSchema } from '../services/githubAudit.service.js';
import { judgeRedactor } from '../services/aiFeedback.service.js';

declare global { namespace Express { interface Request { user?: { teamId: string } } } }
const router = Router();
router.use(authenticate, requireRole('team'));
router.use((req, _res, next) => {
  if (req.auth?.role !== 'team') throw new ApiError(403, 'Forbidden');
  req.user = { teamId: req.auth.teamId }; next();
});

router.get('/scorecard', async (req, res) => {
  validateRequest(req, z.object({}).strict());
  const team = await Team.findById(req.user!.teamId).select('hackathonId');
  if (!team) throw new ApiError(404, 'Team not found');
  const event = await Hackathon.findById(team.hackathonId).select('status normalizationEnabled');
  if (!event) throw new ApiError(404, 'Hackathon not found');
  if (event.status !== 'published') {
    res.json({ success: true, data: { locked: true, message: 'Judging in progress. Results will unlock once published.' } }); return;
  }
  const report = await TeamReport.findOne({ teamId: req.user!.teamId, hackathonId: team.hackathonId });
  const envelope = report ? readReportEnvelope(report.aiFeedback) : null;
  if (!report || !envelope) throw new ApiError(409, 'Your scorecard is being prepared. Please try again later.');
  let audit: z.infer<typeof auditSchema> | null = null;
  try { audit = auditSchema.parse(JSON.parse(report.githubAudit)); } catch {}
  const redact = await judgeRedactor(team.hackathonId.toString());
  const feedback = envelope.feedback;
  res.json({ success: true, data: {
    locked: false, teamId: req.user!.teamId,
    categoryScores: envelope.categoryScores, totalScore: event.normalizationEnabled ? report.normalizedScore : report.rawAvgScore,
    rawAvgScore: report.rawAvgScore, normalizedScore: report.normalizedScore, rank: report.rank,
    totalTeams: envelope.totalTeams, percentile: report.percentile, evaluationCount: envelope.evaluationCount,
    winnerGap: Object.fromEntries(Object.entries(envelope.winnerGap).map(([key, value]) => [key, { ...value, label: redact(value.label) }])),
    aiFeedback: { workedWell: feedback.workedWell.map(redact), marksCut: feedback.marksCut.map(redact), nextSteps: feedback.nextSteps.map(redact), winningGapSummary: redact(feedback.winningGapSummary) },
    githubAudit: audit ? { ...audit, commitHealth: redact(audit.commitHealth), summary: audit.summary.map(redact) } : null,
  } });
});

export default router;
