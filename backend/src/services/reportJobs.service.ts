import mongoose from 'mongoose';
import { MentorNote } from '../models/MentorNote.js';
import { Hackathon } from '../models/Hackathon.js';
import { TeamReport } from '../models/TeamReport.js';
import { withTransaction } from '../config/db.js';
import { ApiError } from '../middleware/auth.js';
import { normalizeHackathon, makeEnvelope, fallbackFeedback, type NormalizedTeam } from './normalization.service.js';
import { generateFeedback, judgeRedactor } from './aiFeedback.service.js';
import { auditGithub } from './githubAudit.service.js';
import { groupBy } from './eventContext.service.js';

export interface ReportJobStatus {
  running: boolean; total: number; completed: number; failed: number;
  startedAt: string | null; finishedAt: string | null;
  warnings: { teamId: string; messages: string[] }[]; error: string | null;
}
interface Run {
  _id: string; organizerId: string; lease: string; until: Date; status: ReportJobStatus;
  pending: string[]; failed: string[];
}
const runs = () => mongoose.connection.collection<Run>('reportJobs');
export async function reportJobStatus(id: string): Promise<ReportJobStatus> {
  const run = await runs().findOne({ _id: id });
  return run?.status ?? { running: false, total: 0, completed: 0, failed: 0, startedAt: null, finishedAt: null, warnings: [], error: null };
}

export function recoverReports() {
  const recover = async () => {
    for await (const run of runs().find({ 'status.running': true, until: { $lt: new Date() } })) {
      await startReportJob(run._id, run.organizerId, {}, run).catch(() => {});
    }
  };
  const tick = () => void recover().catch(() => console.error('Report recovery unavailable'));
  tick();
  return setInterval(tick, 30000);
}

function indexReports(reports: NormalizedTeam[]) {
  return new Map(reports.map((team) => [team.teamId, team]));
}

export async function startReportJob(id: string, organizerId: string, options: { teamId?: string | undefined; retryFailed?: boolean | undefined } = {}, resume?: Run) {
  const previous = await runs().findOne({ _id: id });
  if (previous?.status.running && !resume) throw new ApiError(409, 'Report generation is already running');
  const snapshot = await withTransaction(session => normalizeHackathon(id, session));
  const targets = resume?.pending ?? (options.teamId ? [options.teamId] : options.retryFailed ? previous?.failed ?? [] : snapshot.reports.map(t => t.teamId));
  const selected = snapshot.reports.filter(t => targets.includes(t.teamId));
  if (!selected.length && !resume) throw new ApiError(400, 'No matching teams for report generation');
  const job: ReportJobStatus = resume?.status ?? { running: true, total: selected.length, completed: 0, failed: 0, startedAt: new Date().toISOString(), finishedAt: null, warnings: [], error: null };
  const lease = crypto.randomUUID();
  const until = () => new Date(Date.now() + 120000);
  const run: Run = { _id: id, organizerId, lease, until: until(), status: job, pending: [...targets], failed: resume?.failed ?? [] };
  try {
    const result = await runs().replaceOne({ _id: id, ...(resume ? { lease: resume.lease, until: { $lt: new Date() } } : { 'status.running': false }) }, run, { upsert: !previous });
    if (!result.matchedCount && !result.upsertedCount) throw new ApiError(409, 'Another job owns this event');
  } catch (err) {
    if (err instanceof mongoose.mongo.MongoServerError && err.code === 11000) throw new ApiError(409, 'Report generation is already running');
    throw err;
  }
  const heartbeat = setInterval(() => void runs().updateOne({ _id: id, lease }, { $set: { until: until() } }).catch(() => {}), 30000);
  const checkpoint = async () => {
    const result = await runs().replaceOne({ _id: id, lease }, { ...run, until: until() });
    if (!result.matchedCount) throw new Error('Report job ownership changed');
  };
  const completion = (async () => {
    try {
      const notes = await MentorNote.find({ hackathonId: id }).lean();
      const suggestions = groupBy(notes, n => String(n.teamId));
      const redact = await judgeRedactor(id);
      const byTeam = groupBy(snapshot.evaluations, (e) => e.teamId.toString());
      let cached = { revision: snapshot.event.revision ?? 0, reports: indexReports(snapshot.reports) };

      for (const teamId of targets) {
          const team = snapshot.reports.find(t => t.teamId === teamId);
          let success = false;
          try {
            if (!team) throw new Error('Team archived');
            const observations = (byTeam.get(team.teamId) ?? []).map((e) => ({
              judgeId: e.judgeId.toString(), roundNumber: e.roundNumber ?? 1, scores: e.scores,
              quickTags: e.quickTags, rawComment: e.rawComment, voiceAudioUrl: e.voiceAudioUrl,
            }));
            const [feedback, audit] = await Promise.all([generateFeedback(id, observations, team, redact, (suggestions.get(team.teamId) ?? []).flatMap(n => n.suggestions)), auditGithub(team)]);
            const saved = await withTransaction(async (session) => {
              // Take a document write lock against scoring and publication. Report writes
              // advance the document version without changing the event evidence revision.
              if (!await runs().findOne({ _id: id, lease }, { session, projection: { _id: 1 } })) return false;
              const event = await Hackathon.findOneAndUpdate({ _id: id, organizerId }, { $inc: { __v: 1 } }, { session }).select('revision');
              if (!event) return false;
              const revision = event.revision ?? 0;
              let current = cached;
              if (revision !== current.revision) {
                const refreshed = await normalizeHackathon(id, session);
                current = { revision, reports: indexReports(refreshed.reports) };
                if (revision > cached.revision) cached = current;
              }
              const latest = current.reports.get(team.teamId);
              if (!latest || latest.sourceHash !== team.sourceHash) return false;
              const updatedFeedback = { ...feedback.feedback, winningGapSummary: JSON.stringify(latest.winnerGap) === JSON.stringify(team.winnerGap) ? feedback.feedback.winningGapSummary : fallbackFeedback(latest.winnerGap, latest.evaluationCount > 0).winningGapSummary };
              const envelope = makeEnvelope(latest, latest.sourceHash, updatedFeedback, feedback.status);
              const anonymousAudit = audit.audit && { ...audit.audit, commitHealth: redact(audit.audit.commitHealth), summary: audit.audit.summary.map(redact) };
              await TeamReport.updateOne({ hackathonId: id, teamId: team.teamId }, { $set: {
                rawAvgScore: latest.rawAvgScore, normalizedScore: latest.normalizedScore, zScore: latest.zScore,
                rank: latest.rank, percentile: latest.percentile, winnerGap: latest.winnerGapTotal,
                aiFeedback: JSON.stringify(envelope), githubAudit: JSON.stringify(anonymousAudit),
              } }, { upsert: true, session });
              return true;
            });
            const messages = saved ? [...feedback.warnings, ...audit.warnings] : ['Team evaluation evidence changed; retry generation for this team.'];
            success = saved && feedback.status === 'generated';
            if (messages.length) job.warnings.push({ teamId: team.teamId, messages: [...new Set(messages)] });
          } catch {
            job.warnings.push({ teamId, messages: ['Could not save this report. Retry this team.'] });
          }
          if (success) job.completed++;
          else { job.failed++; run.failed.push(teamId); }
          run.pending.shift();
          await checkpoint();
      }
    } catch {
      job.error = 'Report generation stopped. Retry unfinished teams.';
      run.failed.push(...run.pending);
      job.failed = job.total - job.completed;
    } finally {
      clearInterval(heartbeat);
      job.running = false;
      job.finishedAt = new Date().toISOString();
      await checkpoint();
    }
    return { generated: job.completed, warnings: structuredClone(job.warnings) };
  })();
  void completion.catch(() => console.error('Report checkpoint unavailable. Recovery will retry.'));
  return { status: job, completion };
}
