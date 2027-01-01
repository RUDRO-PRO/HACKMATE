import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import { ApiError, authenticate, requireRole, validateRequest } from '../middleware/auth.js';
import { Hackathon } from '../models/Hackathon.js';
import { Team, activeNames } from '../models/Team.js';
import { teamMetadata, teamTextFields } from '../../../packages/shared/src/teamMetadata.js';
import { TeamReport } from '../models/TeamReport.js';
import { fallbackFeedback, readReportEnvelope } from '../services/normalization.service.js';
import { auditSchema } from '../services/githubAudit.service.js';
import { judgeRedactor } from '../services/aiFeedback.service.js';
import { CERTIFICATE_BUCKET, serializeTemplateMetadata } from '../services/certificate.service.js';

declare global { namespace Express { interface Request { user?: { teamId: string } } } }
import { released, roster } from '../services/issuance.service.js';
import { buffer } from 'node:stream/consumers';
import { readSignatures } from '../services/signature.service.js';
import { signedArtwork } from '../services/renderCertificate.js';
import { sendFile, sendTypeface } from './certificates.routes.js';
const router = Router();
// Only a complete verification ID can resolve a single published recipient.
router.get('/verify/:id', async (req, res) => {
  const id = req.params.id;
  const invalid = new ApiError(404, 'This certificate is unavailable or has been replaced.');
  if (!/^[a-f0-9]{24}-[a-f0-9]{32}$/.test(id)) throw invalid;
  const team = await Team.findById(id.slice(0, 24)).select('name members participants leaderName hackathonId');
  if (!team) throw invalid;
  const event = await Hackathon.findById(team.hackathonId);
  if (!event?.certificateTemplate || !released(event)) throw invalid;
  const {rows,byId}=await roster(event,null,String(team._id));
  const recipient=rows.find(r=>r.id===id);
  const record=byId.get(id);
  if(!recipient || record?.teamId!==String(team._id)) throw invalid;
  res.json({ success:true,data:{event:event.name,date:event.date,team:team.name,participant:recipient.name,
    status:record.reissuedAt ? 'Reissued — Latest Version':'Verified',issuedAt:record.reissuedAt ?? record.issuedAt,award:event.certificateTemplate.fields.find(f=>f.key==='award' && f.enabled)?.awardText || 'Participation'} });
});

router.use(authenticate, requireRole('team'));
router.use(async (req, _res, next) => {
  if (req.auth?.role !== 'team') throw new ApiError(403, 'Forbidden');
  const scope = await Team.exists({_id:req.auth.teamId,archivedAt:null,
    $expr:{$eq:[{$ifNull:['$authVersion',0]},req.auth.teamVersion??0]}});
  if(!scope) throw new ApiError(401,'Sign in with your current team credentials.');
  req.user = { teamId: req.auth.teamId };
  next();
});

router.get('/certificates', async (req,res) => {
  const team = await Team.findById(req.user!.teamId).select('name hackathonId');
  if (!team) throw new ApiError(401,'Sign in again with your current team.');
  const event = await Hackathon.findById(team.hackathonId);
  if (!event) throw new ApiError(409,'This event is unavailable.');
  const live = released(event);
  const config = live ? serializeTemplateMetadata(event.certificateTemplate) : null;
  const delivery = live && event.certificateTemplate?.fields.some(f => f.key === 'participantName' && f.enabled)
    ? await roster(event,null,team.id) : null;
  const members = (delivery?.rows ?? []).filter(r => r.name && delivery?.byId.get(r.id)?.teamId === team.id)
    .map(r => ({ name:r.name, certificateId:r.id, values:r.values }));
  const award = event.certificateTemplate?.fields.find(f => f.enabled && f.key==='award')?.awardText || 'Participation';
  res.json({ success:true, data:{ released:live, releasedAt:live ? event.releasedAt ?? null : null,
    eventName:event.name, teamName:team.name, teamId:team.id, rank:members[0]?.values.rank ?? '',
    award:live ? award : '', config: members.length ? config : null, members } });
});

router.get('/certificates/typeface/:name', async (req,res) => {
  const team = await Team.findById(req.user!.teamId).select('hackathonId');
  const event = team && await Hackathon.findById(team.hackathonId);
  if (!event || !released(event)) throw new ApiError(403,'Certificates are not released.');
  const delivery = await roster(event,null,req.user!.teamId);
  if (!delivery.rows.some(r => delivery.byId.get(r.id)?.teamId === req.user!.teamId)) throw new ApiError(403,'No eligible participants.');
  await sendTypeface(req,res,event);
});

router.get('/certificates/:id/:format',async(req,res)=>{
  const team=await Team.findById(req.user!.teamId).orFail();
  const event=await Hackathon.findById(team.hackathonId).orFail();
  await sendFile(event,req.params.id,req.params.format,res,req.user!.teamId);
});
router.get('/scorecard', async (req, res) => {
  validateRequest(req, z.object({}).strict());
  const team = await Team.findById(req.user!.teamId).select(['hackathonId', 'name', 'teamCode', 'members', 'participants', ...teamTextFields]);
  if (!team) throw new ApiError(404, 'Team not found');
  const event = await Hackathon.findById(team.hackathonId).select('name date status normalizationEnabled targetJudgeCount certificateTemplate certificatesReleased requireNamedMember requireEvaluation');
  if (!event) throw new ApiError(404, 'Hackathon not found');
  if (event.status !== 'published') {
    res.json({ success: true, data: { locked: true, message: 'Your scorecard will open when the organizer publishes results.' } });
    return;
  }
  const delivery=await roster(event,null,req.user!.teamId);
  const missingNameField=delivery.rows.some(r=>r.name) && !event.certificateTemplate?.fields.some(f=>f.enabled && f.key==='participantName');
  const recipients=delivery.rows.filter(r=>!missingNameField && delivery.byId.get(r.id)?.teamId===req.user!.teamId)
    .map(({id,name})=>({id,name,type:event.certificateTemplate?.fields.find(f=>f.enabled && f.key==='award')?.awardText || 'Participation'}));
  const certificateStatus = !event.certificateTemplate
    ? {state:'missing',message:'Your organizer has not configured a certificate template yet.'}
    : !released(event)
    ? {state:'held',message:'Your organizer has not released certificates yet.'}
    : delivery.flags.some(f=>f.endsWith('Evaluation required'))
    ? {state:'ineligible',message:'Your event requires a scored evaluation for certificates.'}
    : missingNameField
    ? {state:'layout',message:'Your organizer needs to enable participant names in the certificate layout.'}
    : !recipients.length && delivery.rows.length
    ? {state:'pending',message:'Certificates have not been issued yet. Ask your organizer to check generation.'}
    : delivery.flags.some(f=>f.endsWith('Invalid participant name') || (event.requireNamedMember && f.endsWith('No registered names')))
    ? {state:'correction',message:'A participant record requires correction. Contact your organizer to verify the names.'}
    : !recipients.length
    ? {state:'ineligible',message:'No participants meet the configured attendance and eligibility requirements.'}
    : {state:'released',message:'Available'};
  const report = await TeamReport.findOne({ teamId: req.user!.teamId, hackathonId: team.hackathonId });
  const envelope = report ? readReportEnvelope(report.aiFeedback) : null;
  const members=activeNames(team);
  const deliveryData={
      locked: false,
      teamId: req.user!.teamId,
      team: {
        name: team.name,
        teamCode: team.teamCode,
        ...teamMetadata(team), members:members.length ? members : undefined,
      },
      hackathon: {
        name: event.name,
        date: event.date?.toJSON() ?? '',
      },
      certificateStatus,
      certificateTemplate: event.certificateTemplate && released(event) && recipients.length
        ? {
            recipients,
            width: event.certificateTemplate.width,
            height: event.certificateTemplate.height,
            fields: event.certificateTemplate.fields,
          }
        : null,
  };
  if (!report || !envelope) {
    res.json({success:true,data:{...deliveryData,reportPending:true}});
    return;
  }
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
      ...deliveryData,
      partialCoverage: envelope.roundScores?.some(round => round.evaluationCount < (event.targetJudgeCount ?? 1)),
      roundScores: envelope.roundScores?.map(r=>({
        roundNumber:r.roundNumber, weight:r.weight,
        score:r.evaluationCount ? (event.normalizationEnabled ? r.normalizedScore : r.rawAvgScore) : null,
      })),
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
      feedbackStatus: legacyMissingContext ? 'fallback' : envelope.feedbackStatus,
      aiFeedback: {
        sources: feedback.sources,
        workedWell: feedback.workedWell.map(redact),
        marksCut: feedback.marksCut.map(redact),
        nextSteps: feedback.nextSteps.map(redact),
        winningGapSummary: Object.values(envelope.winnerGap).every(axis => axis.observations === 3)
          ? redact(feedback.winningGapSummary) : '',
      },
      githubAudit: audit ? { ...audit, commitHealth: redact(audit.commitHealth), summary: audit.summary.map(redact) } : null,
    },
  });
});

router.get('/certificate-template/image', async (req, res, next) => {
  validateRequest(req, z.object({}).strict());
  const team = await Team.findById(req.user!.teamId).select('hackathonId members participants name leaderName');
  if (!team) throw new ApiError(404, 'Team not found');
  const event = await Hackathon.findById(team.hackathonId).select('name date status certificateTemplate certificatesReleased requireNamedMember requireEvaluation');
  if (!event) throw new ApiError(404, 'Hackathon not found');
  if (event.status !== 'published') throw new ApiError(403, 'Certificates are locked until results are published');
  if (!released(event) || !event.certificateTemplate) throw new ApiError(404, 'No certificate template uploaded');

  const {rows,byId}=await roster(event,null,req.user!.teamId);
  if (!rows.some(r=>byId.get(r.id)?.teamId===req.user!.teamId))
    throw new ApiError(403, 'No eligible participants');
  const db = mongoose.connection.db;
  if (!db) throw new ApiError(503, 'Certificate template storage unavailable');
  const bucket = new mongoose.mongo.GridFSBucket(db, { bucketName: CERTIFICATE_BUCKET });
  const file = await bucket.find({ _id: event.certificateTemplate.fileId }).next();
  if (!file) throw new ApiError(404, 'Certificate template image not found');

  const slots = event.certificateTemplate.signatures?.filter(s=>s.enabled);
  if (slots?.length) {
    const artwork = await signedArtwork(await buffer(bucket.openDownloadStream(file._id)), await readSignatures(slots));
    res.set('X-Content-Type-Options','nosniff').type('png').send(await artwork.encode('png'));
    return;
  }
  res.setHeader('Content-Type', event.certificateTemplate.contentType);
  res.setHeader('Content-Length', file.length);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = bucket.openDownloadStream(file._id);
  res.on('close', () => stream.destroy());
  stream.on('error', (error: Error) => { if (res.headersSent) res.destroy(error); else next(error); });
  stream.pipe(res);
});

export default router;
