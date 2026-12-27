'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Download, LockKeyhole, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';
import {
  API_BASE,
  ApiError,
  fetchAuthBlob,
  type CertificateField,
  type CertificateFieldKey,
} from '@/lib/api';
import { loadImageFromBlob, renderOfficialCertificateCanvas } from '@/lib/certificate';
import TeamDetails from '@/components/TeamDetails';
import HackMateLoader from '@/components/HackMateLoader';
import { teamMembers, type TeamMetadata } from '@hackmate/shared/teamMetadata';

const storageKey = `hackmate.team:${API_BASE}`;

type Session = { token: string; team: { id: string; name: string; teamCode: string } };
type Axis = { observations?: number; label: string; maxScore: number; teamScore: number; topThreeAverage: number; gap: number };
type TeamMeta = TeamMetadata & { name: string; teamCode: string };
type HackathonMeta = { name: string; date: string };
type TemplateMeta = { recipients?: { name: string; id: string; type?:string }[]; width: number; height: number; fields: CertificateField[] };

type Report = {
  locked: false;
  teamId: string;
  team?: TeamMeta;
  hackathon?: HackathonMeta;
  certificateStatus?: {state:string;message:string};
  certificateTemplate?: TemplateMeta | null;
  totalScore: number;
  rawAvgScore: number;
  normalizedScore: number;
  partialCoverage?: boolean;
  rank: number;
  totalTeams: number;
  percentile: number;
  evaluationCount: number;
  roundScores?: {roundNumber:number; weight:number; score:number|null}[];
  categoryScores: Record<string, number>;
  winnerGap: Record<string, Axis>;
  feedbackStatus?: 'fallback' | 'generated';
  aiFeedback: {
    workedWell: string[]; marksCut: string[]; nextSteps: string[]; winningGapSummary: string;
    sources?: Record<'workedWell' | 'marksCut' | 'nextSteps', string[]>;
  };
  githubAudit: { commitHealth: string; readmeScore: number; deploymentStatus: 'live' | 'down' | 'missing'; summary: string[] } | null;
};
type PendingReport = Pick<Report,'locked'|'teamId'|'team'|'hackathon'|'certificateStatus'|'certificateTemplate'> & {reportPending:true};
type Result = Report | PendingReport | { locked: true; message: string };

const f = (n: number) => Number(n.toFixed(1)).toString();
const top = (r: Report) => Math.max(1, Math.ceil((r.rank / r.totalTeams) * 100));
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string');

function saveCertificateBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function parseReport(value: unknown): Result {
  if (!object(value)) throw new Error('Invalid scorecard response.');
  if (value.locked === true && typeof value.message === 'string') return { locked: true, message: value.message };
  if(value.locked===false && typeof value.teamId==='string' && value.reportPending===true)
    return value as unknown as PendingReport;
  const a = value.aiFeedback;
  const audit = value.githubAudit;
  if (
    value.locked !== false ||
    typeof value.teamId !== 'string' ||
    !['totalScore', 'rawAvgScore', 'normalizedScore', 'rank', 'totalTeams', 'percentile', 'evaluationCount'].every((k) =>
      number(value[k]),
    ) ||
    (value.roundScores !== undefined && (!Array.isArray(value.roundScores) || !value.roundScores.every(r=>
      object(r) && number(r.roundNumber) && number(r.weight) && (r.score===null || number(r.score))))) ||
    !object(value.categoryScores) ||
    !Object.values(value.categoryScores).every(number) ||
    !object(value.winnerGap) ||
    !Object.values(value.winnerGap).every(
      (x) =>
        object(x) &&
        typeof x.label === 'string' &&
        number(x.maxScore) &&
        x.maxScore > 0 &&
        number(x.teamScore) &&
        number(x.topThreeAverage) &&
        number(x.gap),
    ) ||
    !object(a) ||
    (a.sources !== undefined && (!object(a.sources) || !strings(a.sources.workedWell) ||
      !strings(a.sources.marksCut) || !strings(a.sources.nextSteps))) ||
    !strings(a.workedWell) ||
    !strings(a.marksCut) ||
    !strings(a.nextSteps) ||
    typeof a.winningGapSummary !== 'string' ||
    !(
      audit === null ||
      (object(audit) &&
        typeof audit.commitHealth === 'string' &&
        number(audit.readmeScore) &&
        ['live', 'down', 'missing'].includes(String(audit.deploymentStatus)) &&
        strings(audit.summary))
    )
  ) {
    throw new Error('Invalid scorecard response.');
  }
  const result = value as unknown as Report;
  if (
    !Number.isInteger(result.rank) ||
    !Number.isInteger(result.totalTeams) ||
    result.rank < 1 ||
    result.rank > result.totalTeams ||
    result.totalScore > 100.01 ||
    result.percentile > 100.01 ||
    Object.keys(result.categoryScores).some((k) => !result.winnerGap[k])
  ) {
    throw new Error('Invalid scorecard values.');
  }
  return result;
}

async function fetchTeamScorecard(current: Session, signal?: AbortSignal): Promise<Result> {
  const response = await fetch(`${API_BASE}/api/team/scorecard`, {
    headers: { Authorization: `Bearer ${current.token}` }, signal, cache: 'no-store',
  });
  const envelope = await response.json();
  if (!response.ok || !envelope.success) {
    throw new ApiError(response.status, envelope.error?.message ?? 'Could not load the team scorecard.');
  }
  const report = parseReport(envelope.data);
  if (!report.locked && report.teamId !== current.team.id) throw new Error('Scorecard does not match your team.');
  return report;
}

function Radar({ report }: { report: Report }) {
  const axes = Object.entries(report.winnerGap);
  const point = (i: number, fraction: number): [number, number] => {
    const angle = (i * Math.PI * 2) / Math.max(1, axes.length) - Math.PI / 2;
    return [200 + Math.cos(angle) * 135 * fraction, 180 + Math.sin(angle) * 135 * fraction];
  };
  const points = (fraction: number) => axes.map((_, i) => point(i, fraction).join(',')).join(' ');
  return (
    <>
      <svg viewBox="0 0 400 360" className="mx-auto w-full max-w-md" role="img" aria-label="Team and top three winners radar chart. Exact scores are listed below.">
        {[0.25, 0.5, 0.75, 1].map((r) =>
          axes.length >= 3 ? (
            <polygon key={r} points={points(r)} fill="none" stroke="#bcb6ab" />
          ) : (
            <circle key={r} cx={200} cy={180} r={135 * r} fill="none" stroke="#bcb6ab" />
          ),
        )}
        {axes.map(([id], i) => {
          const [x, y] = point(i, 1);
          const [lx, ly] = point(i, 1.16);
          return (
            <g key={id}>
              <line x1={200} y1={180} x2={x} y2={y} stroke="#bcb6ab" />
              <text x={lx} y={ly + 4} textAnchor="middle" fill="#57534e" fontSize={11}>
                {i + 1}
              </text>
            </g>
          );
        })}
        {[true, false].map((winners) => {
          const coordinates = axes.map(([id, axis], i) =>
            point(
              i,
              Math.min(
                1,
                Math.max(0, (winners ? axis.topThreeAverage : report.categoryScores[id] ?? axis.teamScore) / axis.maxScore),
              ),
            ),
          );
          const color = winners ? '#111111' : '#b53a00';
          return axes.length >= 3 ? (
            <polygon
              key={String(winners)}
              points={coordinates.map((p) => p.join(',')).join(' ')}
              fill={color}
              fillOpacity={winners ? 0.1 : 0.18}
              stroke={color}
              strokeWidth={2}
            />
          ) : (
            coordinates.map(([x, y], i) => <circle key={`${winners}-${i}`} cx={x} cy={y} r={winners ? 6 : 3} fill={color} />)
          );
        })}
      </svg>
      <div className="flex justify-center gap-6 text-xs">
        <span className="text-[#111111]">● Your team</span>
        <span className="text-emerald-ink">● Top 3 winners average</span>
      </div>
      <div className="mt-5 space-y-3">
        {axes.map(([id, a], i) => (
          <div key={id} className="flex gap-3 text-xs">
            <span className="flex-1 text-muted">
              {i + 1}. {a.label}
            </span>
            <span className="tabular-num font-mono text-[#111111]">{f(report.categoryScores[id] ?? a.teamScore)}</span>
            <span className="tabular-num font-mono text-emerald-ink">
              {f(a.topThreeAverage)} / {f(a.maxScore)}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function scorecardSummaryPages(report: Report, session: Session): HTMLCanvasElement[] {
  const axes = Object.entries(report.winnerGap);
  const styles = getComputedStyle(document.body);
  const labelFont = styles.fontFamily || 'sans-serif';
  const monoFont = styles.getPropertyValue('--font-jetbrains').trim() || 'monospace';
  const chunks = Array.from({ length: Math.max(1, Math.ceil(axes.length / 12)) }, (_, i) => axes.slice(i * 12, (i + 1) * 12));
  return chunks.map((chunk, page) => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 1697;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas export is unavailable in this browser.');
    const text = (value: string, x: number, y: number, size: number, color = '#ffffff', mono = false, width = 1020) => {
      ctx.fillStyle = color;
      ctx.font = `${size}px ${mono ? monoFont : labelFont}`;
      ctx.fillText(value, x, y, width);
    };
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, 1200, 1697);
    ctx.fillStyle = '#0b0b0c';
    ctx.fillRect(40, 40, 1120, 1617);
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.strokeRect(40, 40, 1120, 1617);
    text('HACKMATE / PRIVATE TEAM SCORECARD SUMMARY', 90, 110, 22, '#d0d0d0', true);
    text('Scorecard & Performance Breakdown', 90, 195, 42, '#ffffff');
    text(session.team.name, 90, 285, 48, '#ffffff');
    text(session.team.teamCode, 90, 335, 24, '#8e8e8e', true);
    text(`${f(report.totalScore)} / 100`, 90, 460, 76, '#ffffff', true);
    text(`Rank #${report.rank} of ${report.totalTeams}  •  Top ${top(report)}%`, 90, 530, 30, '#e5e5e5', true);
    text(`Percentile ${f(report.percentile)}  •  Published team results`, 90, 580, 24, '#8e8e8e');
    text('CATEGORY BREAKDOWN', 90, 670, 22, '#ffffff', true);
    text('Your score / maximum', 610, 715, 19, '#d0d0d0');
    text('Top 3 avg.', 940, 715, 19, '#e5e5e5');
    chunk.forEach(([id, a], i) => {
      const y = 770 + i * 64;
      text(a.label, 90, y, 22, '#ffffff', false, 480);
      text(`${f(report.categoryScores[id] ?? a.teamScore)} / ${f(a.maxScore)}`, 650, y, 22, '#ffffff', true, 240);
      text(a.observations === 3 ? f(a.topThreeAverage) : '—', 960, y, 22, '#e5e5e5', true, 140);
      ctx.fillStyle = '#1c1c1f';
      ctx.fillRect(90, y + 18, 1020, 2);
    });
    text('A dash means fewer than three confirmed comparison scores are available.', 90, 1585, 20, '#8e8e8e');
    text(`${page + 1} / ${chunks.length}`, 1010, 1625, 18, '#8e8e8e', true, 100);
    return canvas;
  });
}

export default function TeamScorecard() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [exportingSummary, setExportingSummary] = useState(false);
  const [certBusyKey, setCertBusyKey] = useState<string | null>(null);
  const [exportError, setExportError] = useState('');
  const [certError, setCertError] = useState('');
  const download = useRef<AbortController | null>(null);
  const request = useRef<AbortController | null>(null);

  const logout = useCallback(() => {
    request.current?.abort();
    download.current?.abort();
    request.current = null;
    setData(null);
    setSession(null);
    try { localStorage.removeItem(storageKey); } catch {} finally { router.replace('/team/login'); }
  }, [router]);

  const refresh = useCallback(
    async (current: Session) => {
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      const timer = setTimeout(() => controller.abort(), 90_000);
      setLoading(true);
      setError('');
      try {
        const report = await fetchTeamScorecard(current, controller.signal);
        if (request.current === controller && !controller.signal.aborted) setData(report);
      } catch (cause) {
        if (request.current === controller && cause instanceof ApiError && cause.status === 401) {
          logout();
          return;
        }
        if (request.current === controller) {
          setError(controller.signal.aborted ? 'Request timed out. Please refresh.' : cause instanceof Error ? cause.message : 'Could not load results.');
        }
      } finally {
        clearTimeout(timer);
        if (request.current === controller) { request.current = null; setLoading(false); }
      }
    },
    [logout],
  );

  useEffect(() => {
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
      if (
        !object(raw) ||
        typeof raw.token !== 'string' ||
        !object(raw.team) ||
        typeof raw.team.id !== 'string' ||
        typeof raw.team.name !== 'string' ||
        typeof raw.team.teamCode !== 'string'
      ) {
        router.replace('/team/login');
        return;
      }
      const current = raw as Session;
      setSession(current);
      void refresh(current);
    } catch {
      router.replace('/team/login');
    }
    const changed = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) {
        request.current?.abort();
        download.current?.abort();
        request.current = null;
        setSession(null);
        setData(null);
        router.replace('/team/login');
      }
    };
    window.addEventListener('storage', changed);
    return () => {
      request.current?.abort();
      download.current?.abort();
      request.current = null;
      window.removeEventListener('storage', changed);
    };
  }, [refresh, router]);

  async function downloadScorecardSummaryPdf(): Promise<void> {
    if (!session || !data || data.locked || 'reportPending' in data || !data.evaluationCount || exportingSummary) return;
    setExportingSummary(true);
    setExportError('');
    try {
      const pages = scorecardSummaryPages(data, session);
      const filename = `HACKMATE-${session.team.teamCode.replace(/[^a-zA-Z0-9_-]/g, '')}-scorecard-summary.pdf`;
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF({ format: 'a4', unit: 'mm' });
      pages.forEach((canvas, i) => {
        if (i) pdf.addPage();
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297);
      });
      pdf.save(filename);
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : 'Export failed. Please retry.');
    } finally {
      setExportingSummary(false);
    }
  }

  // Refresh pending publication and release without blanking an open scorecard.
  useEffect(() => {
    if (!session || !data) return;
    const update = () => {
      if (!document.hidden && !request.current && !download.current) void refresh(session);
    };
    const pending = data.locked || 'reportPending' in data || !data.certificateTemplate;
    const timer = pending ? window.setInterval(update, 60000) : undefined;
    document.addEventListener('visibilitychange', update);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [session, data, refresh]);

  async function downloadOfficialCertificate(memberName: string, format: 'PNG' | 'PDF' | 'ZIP', recipientId?: string): Promise<void> {
    if (!session || !data || data.locked || !data.certificateTemplate || certBusyKey) return;
    if (download.current) return;
    const controller = new AbortController();
    download.current = controller;
    request.current?.abort();
    request.current = null;
    setLoading(false);
    const busyId = (recipientId ?? memberName) + ':' + format;
    setCertBusyKey(busyId);
    setCertError('');
    try {
      const latest = await fetchTeamScorecard(session, controller.signal);
      controller.signal.throwIfAborted();
      setError('');
      setData(latest);
      if (latest.locked) throw new Error(latest.message);
      if (!latest.certificateTemplate) throw new Error(latest.certificateStatus?.message ?? 'Check certificate availability again.');
      const recipients = latest.certificateTemplate.recipients?.map(r => r.name) ?? teamMembers(latest.team?.members, latest.team?.leaderName) ?? [''];
      if (format !== 'ZIP' && !recipients.includes(memberName)) throw new Error('The roster changed. Select a certificate from the updated list.');
      const template = latest.certificateTemplate;
      if (recipientId && !template.recipients?.some(row => row.id === recipientId && row.name === memberName))
        throw new Error('This certificate changed. Select the updated certificate below.');
      if (template.recipients) {
        const get = async (id:string, ext:string) => {
          const file=await fetchAuthBlob('/api/team/certificates/'+encodeURIComponent(id)+'/'+ext,session.token,controller.signal);
          const pdf=ext==='pdf';
          const signature=pdf?[37,80,68,70,45]:[137,80,78,71,13,10,26,10];
          const header=new Uint8Array(await file.slice(0,signature.length).arrayBuffer());
          if(file.type.split(';')[0] !== (pdf?'application/pdf':'image/png') || signature.some((byte,i)=>header[i]!==byte))
            throw new Error('The downloaded file was invalid. Refresh and try again.');
          controller.signal.throwIfAborted();
          return file;
        };
        const safe = (name:string) => name.replace(/[^\p{L}\p{M}\p{N}_-]+/gu,'-') || session.team.teamCode;
        if (format === 'ZIP') {
          const {zipSync}=await import('fflate');
          const files:Record<string,Uint8Array>={};
          for (const [index,row] of template.recipients.entries()) {
            files[(index+1)+'-'+safe(row.name)+'-certificate.pdf']=new Uint8Array(await (await get(row.id,'pdf')).arrayBuffer());
          }
          saveCertificateBlob(new Blob([Uint8Array.from(zipSync(files,{level:0}))],{type:'application/zip'}),session.team.teamCode+'-certificates.zip');
        } else {
          const row=template.recipients.find(r=>r.id===recipientId);
          if (!row) throw new Error('Certificates have changed. Choose a participant again.');
          saveCertificateBlob(await get(row.id,format.toLowerCase()),safe(memberName)+'-certificate.'+format.toLowerCase());
        }
        return;
      }
      await document.fonts.ready;
      const blob = await fetchAuthBlob('/api/team/certificate-template/image', session.token, controller.signal);
      const { image, revoke } = await loadImageFromBlob(blob);
      try {
        const values: Omit<Record<CertificateFieldKey, string>, 'participantName'> = {
          verificationId:'', qr:'',award:'',
          teamName: latest.team?.name ?? session.team.name,
          eventName: latest.hackathon?.name ?? '',
          rank: !('reportPending' in latest) && latest.evaluationCount ? `Rank #${latest.rank} of ${latest.totalTeams} (Top ${top(latest)}%)` : '',
          projectTitle: latest.team?.projectTitle ?? '',
          problemStatement: latest.team?.problemStatement ?? '',
          track: latest.team?.track ?? '',
          date: latest.hackathon?.date ? new Date(latest.hackathon.date).toLocaleDateString() : '',
        };
        const render = (name: string) => renderOfficialCertificateCanvas(image, template, { ...values, participantName: name });
        const safeMember = memberName.trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '') || session.team.teamCode;

        if (format === 'PNG') {
          const canvas = render(memberName);
          const outBlob = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((val) => (val ? resolve(val) : reject(new Error('PNG export failed.'))), 'image/png'),
          );
          saveCertificateBlob(outBlob, `${safeMember}-certificate.png`);
        } else {
          const { jsPDF } = await import('jspdf');
          const makePdf = (name: string) => {
            const canvas = render(name);
            const pxToMm = 25.4 / 300;
            const wMm = canvas.width * pxToMm;
            const hMm = canvas.height * pxToMm;
            const pdf = new jsPDF({
              orientation: wMm >= hMm ? 'landscape' : 'portrait',
              unit: 'mm',
              format: [wMm, hMm],
              compress: true,
            });
            pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, wMm, hMm);
            return pdf;
          };
          if (format === 'ZIP') {
            const { zipSync } = await import('fflate');
            const files: Record<string, Uint8Array> = {};
            recipients.forEach((name, index) => {
              const safeName = name.replace(/[^\p{L}\p{M}\p{N}_-]+/gu, '-') || session.team.teamCode;
              files[`${index + 1}-${safeName}-certificate.pdf`] = new Uint8Array(makePdf(name).output('arraybuffer'));
            });
            const zip = new Blob([Uint8Array.from(zipSync(files, { level: 0 }))], { type: 'application/zip' });
            saveCertificateBlob(zip, `${session.team.teamCode}-certificates.zip`);
          } else {
            makePdf(memberName).save(`${safeMember}-certificate.pdf`);
          }
        }
      } finally {
        revoke();
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof ApiError && cause.status === 401) { logout(); return; }
      if (cause instanceof ApiError && [403,404,409].includes(cause.status)) void refresh(session);
      setCertError(cause instanceof TypeError ? 'Download interrupted. Check your connection and try again.' : cause instanceof Error ? cause.message : 'Certificate download failed. Please retry.');
    } finally {
      download.current = null;
      setCertBusyKey(null);
    }
  }

  const report=data && !data.locked && !('reportPending' in data) ? data : null;
  const comparisons = Object.fromEntries(Object.entries(report?.winnerGap ?? {}).filter(([,axis]) => axis.observations === 3));
  const benchmark = !!report?.evaluationCount && report.totalTeams >= 3 && Object.keys(comparisons).length > 0;
  const feedback=report?.evaluationCount ? [
    {title:'Strengths',items:report.aiFeedback.workedWell, sources:report.aiFeedback.sources?.workedWell},
    {title:'Areas to improve',items:report.aiFeedback.marksCut, sources:report.aiFeedback.sources?.marksCut},
    {title:'Next steps',items:report.aiFeedback.nextSteps, sources:report.aiFeedback.sources?.nextSteps},
  ].filter(card=>card.items.some(item=>item.trim())) : [];
  const certificateRecipients =
    data && !data.locked && data.certificateTemplate
      ? data.certificateTemplate.recipients?.map(r => r.name) ?? teamMembers(data.team?.members, data.team?.leaderName) ?? ['']
      : [];

  return (
    <main className="hm-scorecard mx-auto min-h-dvh max-w-7xl px-3.5 pb-[max(2rem,env(safe-area-inset-bottom))] sm:px-8">
      <header className="sticky top-0 z-20 mb-4 flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#111111] bg-[#FAF9F5] py-3 sm:mb-5">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted">HACKMATE / TEAM PORTAL</p>
          <h1 className="mt-2 page-title">Private Scorecard</h1>
        </div>
        <div className="flex gap-3">
          <button className="btn" disabled={loading || !session} onClick={() => session && void refresh(session)}>
            <RefreshCw size={16} />
            Refresh
          </button>
          <button className="btn" onClick={logout}>
            <LogOut size={16} />
            Logout
          </button>
        </div>
      </header>

      {error && data && <p role="alert" className="error">Refresh failed. Showing the last loaded results. {error}</p>}
      {loading && !data ? (
        <div className="panel grid min-h-48 place-items-center p-6">
          <HackMateLoader variant="inline" statusText="LOADING YOUR PRIVATE SCORECARD..." />
        </div>
      ) : error && !data ? (
        <div role="alert" className="error">
          {error}
          <button className="btn ml-4" onClick={() => session && void refresh(session)}>
            Retry
          </button>
        </div>
      ) : data?.locked ? (
        <section className="panel mx-auto max-w-lg p-10 text-center">
          <LockKeyhole size={36} className="mx-auto text-[#111111]" />
          <h2 className="mt-5 text-xl font-semibold text-[#111111]">Results haven’t been published yet</h2>
          <p className="my-5 text-sm leading-6 text-muted">{data.message}</p>
          <button className="btn-primary" onClick={() => session && void refresh(session)}>
            Refresh results
          </button>
        </section>
      ) : data && session ? (
        <>
          <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-secondary">
            <ShieldCheck size={15} className="text-emerald" />
            {data.hackathon?.name} · {data.team?.name ?? session.team.name}
            <a href="#certificates" className="ml-auto underline">{certificateRecipients.length ? 'Certificates (' + certificateRecipients.length + ')' : 'Certificates'}</a>
          </p>

          {'reportPending' in data ? <div className="notice">Your scorecard is being prepared. <button className="underline" onClick={()=>void refresh(session)}>Refresh results</button></div> :
          <><div className={data.evaluationCount ? "grid items-start gap-4 lg:grid-cols-2" : ""}>
            {data.evaluationCount===0 ? <section className="panel p-5">
              <h2 className="text-xl font-semibold">{session.team.name}</h2>
              <p className="mt-2 text-sm text-secondary">Not evaluated · Unranked · {session.team.teamCode}</p>
              <p className="mt-2 text-sm text-muted">No evaluation was recorded. Scores, comparisons and feedback are unavailable.</p>
              {data.team && <TeamDetails team={data.team}/>}
            </section> : <>
            <section className="panel p-7">
              <div className="result-banner rays">
              <b className="burst w-20 float-right font-mono text-xl">#{data.rank}</b>
              {data.team?.track && <span className="neo-sticker mb-3">{data.team.track}</span>}
              <p className="font-bold">Published score</p>
              <p className="tabular-num my-4 font-semibold text-5xl text-[#111111] sm:text-6xl">
                {data.evaluationCount ? f(data.totalScore) : '—'}
                <span className="ml-3 font-sans text-lg font-normal text-muted">/ 100</span>
              </p>
              <span className="pill border-emerald/35 bg-emerald-dim text-emerald-ink">
                {data.evaluationCount ? `Top ${top(data)}% • Percentile ${f(data.percentile)}` : 'Not evaluated'}
              </span>
              <div className="my-6 border-t border-outline pt-6">
                <h2 className="text-2xl font-semibold text-[#111111]">{session.team.name}</h2>
                {data.team && <TeamDetails team={{...data.team,track:undefined}} />}
                <p className="tabular-num mt-2 font-mono text-sm text-secondary">
                  {data.evaluationCount ? `Rank #${data.rank} of ${data.totalTeams}` : 'Unranked'} <span className="text-muted">· {session.team.teamCode}</span>
                </p>
              </div>
              </div>
              {data.partialCoverage && <p className="notice mt-3">Partial coverage · At least one round had fewer evaluations than planned. Your published rank uses the recorded scores.</p>}
              {!!data.roundScores?.length && <section className="mb-5 border-b border-outline pb-4">
                <h2 className="mb-3 font-semibold">Round scores</h2>
                {data.roundScores.map(r=><div key={r.roundNumber} className="flex flex-wrap justify-between gap-2 py-1 text-sm tabular-num">
                  <span className="text-secondary">Round {r.roundNumber} · Weight {r.weight}</span>
                  <strong>{r.score===null?'Not evaluated':f(r.score)+' / 100'}</strong>
                </div>)}
              </section>}
              {data.evaluationCount > 0 && Object.entries(data.winnerGap).map(([id, a]) => (
                <div key={id} className="mt-5">
                  <div className="mb-2 flex justify-between gap-4 text-sm">
                    <span className="text-muted">{a.label}</span>
                    <span className="tabular-num font-mono text-[#111111]">
                      {f(data.categoryScores[id] ?? a.teamScore)} / {f(a.maxScore)}
                    </span>
                  </div>
                  <div className="hm-track">
                    <div
                      className="h-full rounded-full bg-signal"
                      style={{ width: `${Math.min(100, ((data.categoryScores[id] ?? a.teamScore) / a.maxScore) * 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </section>

            <section className="panel p-7">
              {benchmark ? <>
              <h2 className="text-lg font-semibold text-[#111111]">Your team vs. the top three</h2>
              <p className="mt-2 text-xs text-muted">Every axis is scaled to its rubric maximum.</p>
              {Object.keys(comparisons).length >= 3 && <Radar report={{...data, winnerGap:comparisons}} />}
              {Object.entries(comparisons).map(([key, axis]) => (
                <p key={key} className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
                  <span>{axis.label}</span>
                  <span className="tabular-num">{f(axis.teamScore / axis.maxScore * 100)}% vs. {f(axis.topThreeAverage / axis.maxScore * 100)}%</span>
                </p>
              ))}
              </> : <p className="text-secondary">There is not enough data for a top-three comparison.</p>}
            </section></>}
          </div>

          {feedback.length ? (
            <details className="panel my-4 overflow-hidden" open>
              <summary className="flex min-h-[48px] cursor-pointer items-center justify-between gap-2 px-4 py-3 text-base font-extrabold text-[#111111] sm:px-6">
                <span>Feedback &amp; Next Steps</span>
                <span className="rounded-full border border-[#111111] bg-[#FAF9F5] px-2 py-0.5 font-sans text-xs font-bold tabular-nums text-[#57534E]">
                  {feedback.length} sections
                </span>
              </summary>
              <div className="grid gap-3 border-t-2 border-[#111111]/10 p-4 sm:gap-4 sm:p-6 md:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
                {feedback.map((card) => (
                  <section key={card.title} className="rounded-xl border-2 border-[#111111] bg-[#FAF9F5] p-4 sm:p-5">
                    <h2 className="font-extrabold text-[#111111]">{card.title}</h2>
                    <p className="mt-1 text-xs text-muted">{data.feedbackStatus === 'generated' ? 'AI-selected excerpts' : 'Score-based guidance'}</p>
                    <ul className="mt-3 space-y-2.5 text-sm leading-6 text-secondary">
                      {card.items.map((item, i) => item.trim() && (
                        <li key={i}>
                          {card.sources?.[i] && <span className="block text-xs font-bold text-[#111111]">{card.sources[i]}</span>}
                          {item}
                        </li>
                      ))}
                    </ul>
                  </section>
                ))}
              </div>
            </details>
          ) : data.evaluationCount>0 && <p className="my-4 text-sm text-muted">No written feedback is available.</p>}

          <div className="grid gap-4 lg:grid-cols-2">
            {benchmark && <section className="panel p-7">
              <h2 className="text-lg font-semibold text-[#111111]">Winning Gap Analysis</h2>
              <p className="mt-3 text-sm leading-6 text-muted">
                {data.aiFeedback.winningGapSummary || ''}
              </p>
              {Object.entries(comparisons).map(([id, a]) => {
                const delta = a.teamScore - a.topThreeAverage;
                return (
                  <div key={id} className="mt-3 flex items-center justify-between gap-4 rounded-control border border-outline bg-raised p-4 text-sm">
                    <span className="text-[#111111]">{a.label}</span>
                    <span className={`tabular-num shrink-0 font-mono ${delta < 0 ? 'text-rose' : 'text-emerald-ink'}`}>
                      {Math.abs(delta) < 0.05 ? 'On par' : `${delta > 0 ? '+' : ''}${f(delta)} pts`}
                    </span>
                  </div>
                );
              })}
              <p className="mt-4 text-xs text-muted">Difference from the top three teams’ average.</p>
            </section>}

            {data.githubAudit && (data.team?.githubUrl || data.team?.liveUrl) && (
              <section className="panel p-7">
                <h2 className="text-lg font-semibold text-[#111111]">{data.team?.githubUrl ? 'GitHub Repository Auto-Audit' : 'Deployment Audit'}</h2>
                {data.team?.githubUrl && (
                  <>
                    <p className="mt-5 text-sm leading-6 text-secondary">{data.githubAudit.commitHealth}</p>
                    <div className="my-5 flex justify-between text-sm">
                      <span className="text-muted">README score</span>
                      <span className="tabular-num font-mono text-[#111111]">{f(data.githubAudit.readmeScore)} / 100</span>
                    </div>
                  </>
                )}
                {data.team?.liveUrl && (
                  <span
                    className={`pill ${
                      data.githubAudit.deploymentStatus === 'live'
                        ? 'border-emerald/35 bg-emerald-dim text-emerald-ink'
                        : data.githubAudit.deploymentStatus === 'down'
                          ? 'border-rose/35 bg-rose-dim text-rose'
                          : 'text-muted'
                    }`}
                  >
                    Deployment: {data.githubAudit.deploymentStatus}
                  </span>
                )}
                {!!data.githubAudit.summary.length && (
                  <ul className="mt-5 list-disc space-y-3 pl-4 text-sm leading-6 text-muted">
                    {data.githubAudit.summary.map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </div></>}

          <div id="certificates" className="scroll-mt-36" />
          {(!data.certificateTemplate || !certificateRecipients.length)&&<div className="panel mt-5 p-4 text-sm">
            <h2 className="font-semibold">Your Team Certificates</h2>
            <p role="status">{data.certificateStatus?.message ?? 'Check with your organizer about certificate availability.'}</p>
            <button className="btn mt-3" onClick={()=>session&&void refresh(session)} disabled={loading}>{loading ? 'Refreshing…' : 'Refresh certificates'}</button>
          </div>}
          {data.certificateTemplate && certificateRecipients.length > 0 && (
            <section className="panel mt-6 border-outline-strong p-7">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <Award className="text-[#111111]" size={20} />
                    <h2 className="text-xl font-semibold text-[#111111]">Your Team Certificates</h2>
                  </div>
                  {!certificateRecipients.some(Boolean) && <p className="mt-1 text-sm text-muted">
                    No individual names are recorded. A team-level certificate is available below.
                  </p>}
                </div>
                {data.certificateStatus?.state==='correction' && <p>{data.certificateStatus.message}</p>}
                {certificateRecipients.length>1 && (
                  <button type="button" className="btn-primary min-h-[44px] w-full sm:w-auto" disabled={Boolean(certBusyKey)}
                    onClick={() => { void downloadOfficialCertificate('', 'ZIP'); }}>
                    <Download size={14} />
                    {certBusyKey === ':ZIP' ? 'Preparing…' : 'Download All Team Certificates (ZIP)'}
                  </button>
                )}
                {data.hackathon?.name && (
                  <span className="text-xs text-muted" role="status">{certBusyKey ? 'Preparing download…' : certificateRecipients.length + ' available'}</span>
                )}
              </div>

              <div className="mt-5 divide-y divide-outline rounded-control border border-outline bg-raised">
                {certificateRecipients.map((member, index) => {
                  const certificate = data.certificateTemplate?.recipients?.[index];
                  const key = certificate?.id ?? member;
                  return (
                  <div key={key} role="group" aria-label={member || session.team.name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                    <div>
                      {member && <p className="font-semibold text-[#111111]">{member}</p>}
                      <p className="text-xs text-secondary">{certificate?.type || 'Participation'} · Available</p>
                      {certificate && <a className="text-xs underline"  href={'/verify/' + certificate.id} target="_blank" rel="noreferrer">Verify certificate · {certificate.id.slice(-10)}</a>}
                    </div>
                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
                      <button
                        type="button"
                        disabled={Boolean(certBusyKey)}
                        onClick={() => { void downloadOfficialCertificate(member, 'PNG', certificate?.id); }}
                        className="btn min-h-[44px] w-full px-3.5 py-2 text-xs sm:min-h-9 sm:w-auto sm:py-1.5"
                      >
                        <Download size={14} />
                        {certBusyKey === `${key}:PNG` ? 'Preparing…' : 'Download PNG'}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(certBusyKey)}
                        onClick={() => { void downloadOfficialCertificate(member, 'PDF', certificate?.id); }}
                        className="btn-primary min-h-[44px] w-full px-4 py-2 text-xs sm:min-h-9 sm:w-auto sm:py-1.5"
                      >
                        <Download size={14} />
                        {certBusyKey === `${key}:PDF` ? 'Preparing…' : 'Download official certificate (PDF)'}
                      </button>
                    </div>
                  </div>
                ); })}
              </div>
              {certError && <p role="alert" className="error mt-4">{certError}</p>}
            </section>
          )}

          {/* Scorecard Summary Export (never labeled as a certificate) */}
          {!('reportPending' in data) && data.evaluationCount>0 && <section className="panel mt-6 p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#111111]">Scorecard Summary Export</h2>
                <p className="mt-1 text-sm text-muted">
                  Export your private score breakdown and category rankings as a printable summary PDF.
                </p>
              </div>
              <button
                type="button"
                className="btn min-h-[44px] w-full sm:w-auto"
                disabled={exportingSummary || !data.evaluationCount}
                onClick={() => { void downloadScorecardSummaryPdf(); }}
              >
                <Download size={16} />
                {exportingSummary ? 'Preparing PDF…' : 'Download Scorecard Summary (PDF)'}
              </button>
            </div>
            {!data.evaluationCount && (
              <p className="mt-3 text-xs text-muted">A scored evaluation is required to export a scorecard summary.</p>
            )}
            {exportError && <p role="alert" className="error mt-3">{exportError}</p>}
          </section>}
        </>
      ) : null}
    </main>
  );
}
