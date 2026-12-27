import { frontendOrigin } from '../config/origins.js';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { Hackathon } from '../models/Hackathon.js';
import { Team } from '../models/Team.js';
import { TeamReport } from '../models/TeamReport.js';
import { readReportEnvelope } from './normalization.service.js';

const configSchema = z.object({
  SMTP_HOST: z.string().trim().min(1), SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: z.enum(['true', 'false']).default('false'), SMTP_USER: z.string().trim().min(1), SMTP_PASS: z.string().refine(v => !!v.trim()),
  EMAIL_FROM: z.email(), TEAM_PORTAL_URL: z.url({ protocol: /^(https|obsidianjudge)$/ }),
});
function config() {
  const smtpUser = process.env.SMTP_USER?.trim() || undefined;
  return configSchema.safeParse({
    ...process.env,
    SMTP_PORT: process.env.SMTP_PORT?.trim() || undefined,
    SMTP_SECURE: process.env.SMTP_SECURE?.trim().toLowerCase() || undefined,
    EMAIL_FROM: process.env.EMAIL_FROM?.trim() || smtpUser,
    TEAM_PORTAL_URL: process.env.TEAM_PORTAL_URL?.trim() || frontendOrigin + '/team/login',
  });
}
export function emailConfigurationError() {
  const parsed = config();
  if (parsed.success) return null;
  const fields = [...new Set(parsed.error.issues.map(issue => issue.path[0]))];
  return 'Email delivery is unavailable. Check these server settings: ' + fields.join(', ') + '.';
}
export const emailEnabled = (): boolean => config().success;

export async function emailScorecard(input: { email: string; teamCode: string; eventName: string; reportId: string }): Promise<void> {
  const parsed = config();
  if (!parsed.success) throw new Error('SMTP configuration is incomplete');
  const settings = parsed.data;
  const portal = new URL(settings.TEAM_PORTAL_URL); portal.searchParams.set('teamCode', input.teamCode);
  const transport = nodemailer.createTransport({ host: settings.SMTP_HOST, port: settings.SMTP_PORT, secure: settings.SMTP_SECURE === 'true', requireTLS: settings.SMTP_SECURE !== 'true',
    auth: { user: settings.SMTP_USER, pass: settings.SMTP_PASS }, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
    tls: { rejectUnauthorized: true }, disableFileAccess: true, disableUrlAccess: true,
  });
  try {
    const result = await transport.sendMail({ from: settings.EMAIL_FROM, to: z.email().parse(input.email),
      messageId: `<scorecard-${input.reportId}@${settings.EMAIL_FROM.split('@')[1]}>`,
      subject: `${input.eventName.replace(/[\r\n]/g, ' ')} — Your private scorecard is ready`,
      text: `Your hackathon results are available.\n\nTeam ID: ${input.teamCode}\nPrivate portal: ${portal.href}\n\nSign in with your assigned team PIN. Your PIN cannot be recovered from storage; contact the organizer if you no longer have it.\n\nOnly your team can access its scorecard.`,
    });
    if (!result.accepted.length) throw new Error('SMTP did not accept the recipient');
  } finally { transport.close(); }
}

export async function sendDueScorecards(shouldStop: () => boolean = () => false): Promise<void> {
  if (!emailEnabled()) return;
  const events = await Hackathon.find({ status: 'published', archivedAt:null, autoEmailAt: { $ne: null, $lte: new Date() } }).select('_id name');
  for (const event of events) {
    const recipients = await Team.find({ hackathonId: event._id, archivedAt: null }).select('leaderEmail').lean();
    const eligible = recipients.filter(t => z.email().safeParse(t.leaderEmail).success).map(t => t._id);
    if (!eligible.length) continue;
    for (let count = 0; count < 500 && !shouldStop(); count++) {
      const now = new Date();
      const report = await TeamReport.findOneAndUpdate({ hackathonId: event._id, teamId: { $in: eligible }, emailSentAt: null,
        $or: [{ emailClaimUntil: null }, { emailClaimUntil: { $lte: now } }],
      }, [{ $set: { emailClaimUntil: new Date(Date.now() + 5 * 60_000), emailFirstAttemptAt: { $ifNull: ['$emailFirstAttemptAt', now] } } }], { new: true });
      if (!report) break;
      try {
        if (!await Hackathon.exists({ _id: event._id, status: 'published', archivedAt:null, autoEmailAt: { $ne: null, $lte: new Date() } })) {
          await TeamReport.updateOne({ _id: report._id }, { $set: { emailClaimUntil: null } }); break;
        }
        if (!readReportEnvelope(report.aiFeedback)) throw new Error('Report has not been generated');
        const team = await Team.findOne({ _id: report.teamId, hackathonId: event._id, archivedAt: null }).select('leaderEmail teamCode');
        if (!team) throw new Error('Team is unavailable');
        await emailScorecard({ email: team.leaderEmail, teamCode: team.teamCode, eventName: event.name, reportId: report.id });
        await TeamReport.updateOne({ _id: report._id }, { $set: { emailSentAt: new Date(), emailClaimUntil: null, emailError: null } });
      } catch {
        await TeamReport.updateOne({ _id: report._id }, { $set: { emailClaimUntil: new Date(Date.now() + 15 * 60_000), emailError: 'Delivery or report preparation failed; retry scheduled' } });
      }
    }
  }
}

export function startEmailScheduler(): () => void {
  let running = false; let stopped = false;
  const tick = (): void => {
    if (running || stopped) return;
    running = true;
    void sendDueScorecards(() => stopped).catch(() => console.error('Scorecard email worker failed')).finally(() => { running = false; });
  };
  const timer = setInterval(tick, 15 * 60_000).unref();
  tick();
  return () => { stopped = true; clearInterval(timer); };
}

export async function emailStaffInvitation(input: { email: string; name: string; role: 'judge' | 'mentor'; eventName: string; pin: string; inviteUrl: string }): Promise<void> {
  const parsed = config();
  if (!parsed.success) throw new Error('SMTP configuration is incomplete');
  const settings = parsed.data;
  const transport = nodemailer.createTransport({ host: settings.SMTP_HOST, port: settings.SMTP_PORT, secure: settings.SMTP_SECURE === 'true', requireTLS: settings.SMTP_SECURE !== 'true', auth: { user: settings.SMTP_USER, pass: settings.SMTP_PASS }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 30000, tls: { rejectUnauthorized: true }, disableFileAccess: true, disableUrlAccess: true });
  try {
    const result = await transport.sendMail({ from: settings.EMAIL_FROM, to: input.email, subject: `${input.eventName.replace(/[\r\n]/g, ' ')} - ${input.role} invitation`, text: `Hello ${input.name},\nYou are invited as a ${input.role} to ${input.eventName}.\nSign in once the event goes live: ${input.inviteUrl}\nYour PIN: ${input.pin}\nKeep this PIN private.` });
    if (!result.accepted.length) throw new Error('SMTP did not accept the recipient');
  } finally { transport.close(); }
}
