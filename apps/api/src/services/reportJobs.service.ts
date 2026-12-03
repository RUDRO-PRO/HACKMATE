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
const jobs = new Map<string, ReportJobStatus>();
export function reportJobStatus(id: string): ReportJobStatus {
  const job = jobs.get(id);
  return job ? structuredClone(job) : { running: false, total: 0, completed: 0, failed: 0, startedAt: null, finishedAt: null, warnings: [], error: null };
}

function indexReports(reports: NormalizedTeam[]) {
  return new Map(reports.map((team) => [team.teamId, team]));
}

export async function startReportJob(id: string, organizerId: string) {
  if (jobs.get(id)?.running) throw new ApiError(409, 'Report generation is already running');
  for (const [key, job] of jobs) if (!job.running && job.finishedAt && Date.now() - Date.parse(job.finishedAt) > 86400000) jobs.delete(key);
  const job: ReportJobStatus = { running: true, total: 0, completed: 0, failed: 0, startedAt: new Date().toISOString(), finishedAt: null, warnings: [], error: null };
  jobs.set(id, job);
  let snapshot: Awaited<ReturnType<typeof normalizeHackathon>>;
  try { snapshot = await withTransaction((session) => normalizeHackathon(id, session)); job.total = snapshot.reports.length; }
  catch (error) { job.running = false; job.finishedAt = new Date().toISOString(); job.error = 'Could not load report evidence'; throw error; }

  const completion = (async () => {
    try {
      const redact = await judgeRedactor(id);
      const byTeam = groupBy(snapshot.evaluations, (e) => e.teamId.toString());
      let cached = { revision: snapshot.event.revision ?? 0, reports: indexReports(snapshot.reports) };
      let cursor = 0;
      await Promise.all(Array.from({ length: Math.min(3, job.total) }, async () => {
        while (cursor < job.total) {
          const team = snapshot.reports[cursor++]!;
          try {
            const observations = (byTeam.get(team.teamId) ?? []).map((e) => ({
              judgeId: e.judgeId.toString(), roundNumber: e.roundNumber ?? 1, scores: e.scores,
              quickTags: e.quickTags, rawComment: e.rawComment, voiceAudioUrl: e.voiceAudioUrl,
            }));
            const [feedback, audit] = await Promise.all([generateFeedback(id, observations, team, redact), auditGithub(team)]);
            const saved = await withTransaction(async (session) => {
              // Take a document write lock against scoring and publication. Report writes
              // advance the document version without changing the event evidence revision.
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
            if (saved) job.completed++; else job.failed++;
            if (messages.length) job.warnings.push({ teamId: team.teamId, messages: [...new Set(messages)] });
          } catch {
            job.failed++;
            job.warnings.push({ teamId: team.teamId, messages: ['Could not save this report; other completed reports were retained.'] });
          }
        }
      }));
    } catch { job.error = 'Report generation stopped; completed reports were retained.'; job.failed = job.total - job.completed; }
    finally { job.running = false; job.finishedAt = new Date().toISOString(); }
    return { generated: job.completed, warnings: structuredClone(job.warnings) };
  })();
  return { status: reportJobStatus(id), completion };
}
