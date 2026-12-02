'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Award, Download, LockKeyhole, LogOut, RefreshCw, ShieldCheck } from 'lucide-react';

const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000').replace(/\/$/, '');
const storageKey = `hackmate.team:${base}`;
type Session = { token: string; team: { id: string; name: string; teamCode: string } };
type Axis = { label: string; maxScore: number; teamScore: number; topThreeAverage: number; gap: number };
type Report = { locked: false; teamId: string; totalScore: number; rawAvgScore: number; normalizedScore: number; rank: number; totalTeams: number; percentile: number; evaluationCount: number; categoryScores: Record<string, number>; winnerGap: Record<string, Axis>; aiFeedback: { workedWell: string[]; marksCut: string[]; nextSteps: string[]; winningGapSummary: string }; githubAudit: { commitHealth: string; readmeScore: number; deploymentStatus: 'live' | 'down' | 'missing'; summary: string[] } | null };
type Result = Report | { locked: true; message: string };
const f = (n: number) => Number(n.toFixed(1)).toString();
const top = (r: Report) => Math.max(1, Math.ceil(r.rank / r.totalTeams * 100));
const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
function parseReport(value: unknown): Result {
  if (!object(value)) throw new Error('Invalid scorecard response.');
  if (value.locked === true && typeof value.message === 'string') return { locked: true, message: value.message };
  const a = value.aiFeedback, audit = value.githubAudit;
  if (value.locked !== false || typeof value.teamId !== 'string' || !['totalScore', 'rawAvgScore', 'normalizedScore', 'rank', 'totalTeams', 'percentile', 'evaluationCount'].every(k => number(value[k])) || !object(value.categoryScores) || !Object.values(value.categoryScores).every(number) || !object(value.winnerGap) || !Object.values(value.winnerGap).every(x => object(x) && typeof x.label === 'string' && number(x.maxScore) && x.maxScore > 0 && number(x.teamScore) && number(x.topThreeAverage) && number(x.gap)) || !object(a) || !strings(a.workedWell) || !strings(a.marksCut) || !strings(a.nextSteps) || typeof a.winningGapSummary !== 'string' || !(audit === null || (object(audit) && typeof audit.commitHealth === 'string' && number(audit.readmeScore) && ['live', 'down', 'missing'].includes(String(audit.deploymentStatus)) && strings(audit.summary)))) throw new Error('Invalid scorecard response.');
  const result = value as unknown as Report;
  if (!Number.isInteger(result.rank) || !Number.isInteger(result.totalTeams) || result.rank < 1 || result.rank > result.totalTeams || result.totalScore > 100.01 || result.percentile > 100.01 || Object.keys(result.categoryScores).some(k => !result.winnerGap[k])) throw new Error('Invalid scorecard values.');
  return result;
}
function Radar({ report }: { report: Report }) {
  const axes = Object.entries(report.winnerGap);
  const point = (i: number, fraction: number): [number, number] => { const angle = i * Math.PI * 2 / Math.max(1, axes.length) - Math.PI / 2; return [200 + Math.cos(angle) * 135 * fraction, 180 + Math.sin(angle) * 135 * fraction]; };
  const points = (fraction: number) => axes.map((_, i) => point(i, fraction).join(',')).join(' ');
  return <><svg viewBox="0 0 400 360" className="mx-auto w-full max-w-md" role="img" aria-label="Team and top three winners radar chart. Exact scores are listed below.">{[.25, .5, .75, 1].map(r => axes.length >= 3 ? <polygon key={r} points={points(r)} fill="none" stroke="#303036" /> : <circle key={r} cx={200} cy={180} r={135 * r} fill="none" stroke="#303036" />)}{axes.map(([id], i) => { const [x, y] = point(i, 1); const [lx, ly] = point(i, 1.16); return <g key={id}><line x1={200} y1={180} x2={x} y2={y} stroke="#252529" /><text x={lx} y={ly + 4} textAnchor="middle" fill="#A1A1AA" fontSize={11}>{i + 1}</text></g>; })}{[true, false].map(winners => { const coordinates = axes.map(([id, axis], i) => point(i, Math.min(1, Math.max(0, (winners ? axis.topThreeAverage : report.categoryScores[id] ?? axis.teamScore) / axis.maxScore)))); const color = winners ? '#10B981' : '#F59E0B'; return axes.length >= 3 ? <polygon key={String(winners)} points={coordinates.map(p => p.join(',')).join(' ')} fill={color} fillOpacity={winners ? .12 : .22} stroke={color} strokeWidth={2} /> : coordinates.map(([x, y], i) => <circle key={`${winners}-${i}`} cx={x} cy={y} r={winners ? 6 : 3} fill={color} />); })}</svg><div className="flex justify-center gap-6 text-xs"><span className="text-amber">● Your team</span><span className="text-emerald">● Top 3 winners average</span></div><div className="mt-5 space-y-3">{axes.map(([id, a], i) => <div key={id} className="flex gap-3 text-xs"><span className="flex-1 text-muted">{i + 1}. {a.label}</span><span className="font-mono text-amber">{f(report.categoryScores[id] ?? a.teamScore)}</span><span className="font-mono text-emerald">{f(a.topThreeAverage)} / {f(a.maxScore)}</span></div>)}</div></>;
}

function certificatePages(report: Report, session: Session): HTMLCanvasElement[] {
  const axes = Object.entries(report.winnerGap);
  const styles = getComputedStyle(document.body);
  const labelFont = styles.fontFamily || 'sans-serif';
  const monoFont = styles.getPropertyValue('--font-jetbrains').trim() || 'monospace';
  const chunks = Array.from({ length: Math.max(1, Math.ceil(axes.length / 12)) }, (_, i) => axes.slice(i * 12, (i + 1) * 12));
  return chunks.map((chunk, page) => {
    const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = 1697;
    const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas export is unavailable in this browser.');
    const text = (value: string, x: number, y: number, size: number, color = '#F4F4F5', mono = false, width = 1020) => { ctx.fillStyle = color; ctx.font = `${size}px ${mono ? monoFont : labelFont}`; ctx.fillText(value, x, y, width); };
    ctx.fillStyle = '#09090B'; ctx.fillRect(0, 0, 1200, 1697); ctx.fillStyle = '#121216'; ctx.fillRect(40, 40, 1120, 1617); ctx.strokeStyle = '#F59E0B'; ctx.strokeRect(40, 40, 1120, 1617);
    text('HACKMATE / PRIVATE TEAM SCORECARD', 90, 110, 24, '#F59E0B', true);
    text('Scorecard & Percentile Certificate', 90, 195, 42);
    text(session.team.name, 90, 285, 48); text(session.team.teamCode, 90, 335, 24, '#A1A1AA', true);
    text(`${f(report.totalScore)} / 100`, 90, 460, 76, '#F59E0B', true);
    text(`Rank #${report.rank} of ${report.totalTeams}  •  Top ${top(report)}%`, 90, 530, 30, '#10B981', true);
    text(`Percentile ${f(report.percentile)}  •  Published team results`, 90, 580, 24, '#A1A1AA');
    text('CATEGORY BREAKDOWN', 90, 670, 24, '#F4F4F5', true);
    text('Your score / maximum', 610, 715, 19, '#F59E0B'); text('Top 3 avg.', 940, 715, 19, '#10B981');
    chunk.forEach(([id, a], i) => { const y = 770 + i * 64; text(a.label, 90, y, 22, '#F4F4F5', false, 480); text(`${f(report.categoryScores[id] ?? a.teamScore)} / ${f(a.maxScore)}`, 650, y, 22, '#F59E0B', true, 240); text(f(a.topThreeAverage), 960, y, 22, '#10B981', true, 140); ctx.fillStyle = '#252529'; ctx.fillRect(90, y + 18, 1020, 2); });
    text('Winner comparisons are anonymous category averages.', 90, 1585, 20, '#A1A1AA'); text(`${page + 1} / ${chunks.length}`, 1010, 1625, 18, '#A1A1AA', true, 100);
    return canvas;
  });
}

export default function TeamScorecard() {
  const router = useRouter();
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [format, setFormat] = useState<'PDF' | 'PNG'>('PDF');
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const request = useRef<AbortController | null>(null);
  const exportingRef = useRef(false);
  const logout = useCallback(() => { request.current?.abort(); request.current = null; setData(null); setSession(null); try { localStorage.removeItem(storageKey); } catch {} finally { router.replace('/team/login'); } }, [router]);
  const refresh = useCallback(async (current: Session) => {
    request.current?.abort(); const controller = new AbortController(); request.current = controller;
    const timer = setTimeout(() => controller.abort(), 90_000); setLoading(true); setError(''); setData(null);
    try {
      const response = await fetch(`${base}/api/team/scorecard`, { headers: { Authorization: `Bearer ${current.token}` }, signal: controller.signal, cache: 'no-store' });
      if (response.status === 401) { logout(); return; }
      const envelope = await response.json();
      if (!response.ok || !envelope.success) throw new Error(typeof envelope.error?.message === 'string' ? envelope.error.message : 'Your scorecard could not be loaded. Please retry.');
      const report = parseReport(envelope.data); if (!report.locked && report.teamId !== current.team.id) throw new Error('Scorecard does not match your team.');
      if (request.current === controller && !controller.signal.aborted) setData(report);
    } catch (cause) { if (request.current === controller) setError(controller.signal.aborted ? 'Request timed out. Please refresh.' : cause instanceof Error ? cause.message : 'Could not load results.'); }
    finally { clearTimeout(timer); if (request.current === controller) setLoading(false); }
  }, [logout]);
  useEffect(() => {
    try { const raw: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null'); if (!object(raw) || typeof raw.token !== 'string' || !object(raw.team) || typeof raw.team.id !== 'string' || typeof raw.team.name !== 'string' || typeof raw.team.teamCode !== 'string') { router.replace('/team/login'); return; } const current = raw as Session; setSession(current); void refresh(current); }
    catch { router.replace('/team/login'); }
    const changed = (event: StorageEvent) => { if (event.key === storageKey || event.key === null) { request.current?.abort(); setData(null); router.replace('/team/login'); } }; window.addEventListener('storage', changed);
    return () => { request.current?.abort(); request.current = null; window.removeEventListener('storage', changed); };
  }, [refresh, router]);
  async function download() {
    if (!session || !data || data.locked || !data.evaluationCount || exportingRef.current) return;
    exportingRef.current = true; setExporting(true); setExportError('');
    try {
      const pages = certificatePages(data, session);
      const filename = `HACKMATE-${session.team.teamCode.replace(/[^a-zA-Z0-9_-]/g, '')}-scorecard`;
      if (format === 'PDF') { const { jsPDF } = await import('jspdf'); const pdf = new jsPDF({ format: 'a4', unit: 'mm' }); pages.forEach((canvas, i) => { if (i) pdf.addPage(); pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 210, 297); }); pdf.save(`${filename}.pdf`); }
      else { const canvas = document.createElement('canvas'); canvas.width = 1200; canvas.height = pages.length * 1697; const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas export unavailable.'); pages.forEach((page, i) => ctx.drawImage(page, 0, i * 1697)); const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('PNG export failed.')), 'image/png')); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = `${filename}.png`; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
    } catch (cause) { setExportError(cause instanceof Error ? cause.message : 'Export failed. Please retry.'); }
    finally { exportingRef.current = false; setExporting(false); }
  }
  return <main className="mx-auto min-h-screen max-w-7xl px-5 py-8 sm:px-8"><header className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-outline pb-6"><div><p className="font-mono text-xs tracking-widest text-amber">HACKMATE / TEAM PORTAL</p><h1 className="mt-2 page-title">Private Scorecard</h1></div><div className="flex gap-3"><button className="btn" disabled={loading || !session} onClick={() => session && void refresh(session)}><RefreshCw size={16} />Refresh</button><button className="btn" onClick={logout}><LogOut size={16} />Logout</button></div></header>
    {loading ? <p role="status" className="panel p-12 text-center text-muted">Loading your private scorecard…</p> : error ? <div role="alert" className="error">{error}<button className="btn ml-4" onClick={() => session && void refresh(session)}>Retry</button></div> : data?.locked ? <section className="panel mx-auto max-w-lg p-10 text-center"><LockKeyhole size={40} className="mx-auto text-amber" /><h2 className="mt-5 text-xl font-bold">Your results are private</h2><p className="my-5 text-sm leading-6 text-muted">{data.message}</p><button className="btn-primary" onClick={() => session && void refresh(session)}>Refresh results</button></section> : data && session ? <>
      <p className="mb-6 flex items-center gap-2 text-xs text-emerald"><ShieldCheck size={16} />100% Private • Only visible to your team</p>
      <div className="grid items-start gap-6 lg:grid-cols-2"><section className="panel p-7"><p className="text-xs uppercase tracking-widest text-muted">Your total score</p><p className="my-6 font-mono text-6xl">{f(data.totalScore)}<span className="ml-3 text-xl text-muted">/ 100</span></p><span className="pill border-emerald/30 text-emerald">{data.evaluationCount ? `Top ${top(data)}% • Percentile ${f(data.percentile)}` : 'Not evaluated'}</span><div className="my-6 border-t border-outline pt-6"><h2 className="text-2xl font-bold">{session.team.name}</h2><p className="mt-2 font-mono text-sm text-amber">Rank #{data.rank} of {data.totalTeams} <span className="text-muted">· {session.team.teamCode}</span></p></div>{Object.entries(data.winnerGap).map(([id, a]) => <div key={id} className="mt-5"><div className="mb-2 flex justify-between gap-4 text-sm"><span className="text-muted">{a.label}</span><span className="font-mono">{f(data.categoryScores[id] ?? a.teamScore)} / {f(a.maxScore)}</span></div><div className="h-1.5 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-amber" style={{ width: `${Math.min(100, (data.categoryScores[id] ?? a.teamScore) / a.maxScore * 100)}%` }} /></div></div>)}</section><section className="panel p-7"><h2 className="text-lg font-bold">Winner vs. Your Team</h2><p className="mt-2 text-xs text-muted">Every axis is scaled to its rubric maximum.</p><Radar report={data} /></section></div>
      <div className="my-6 grid gap-6 md:grid-cols-3">{[{ title: 'What Worked Well', color: 'text-emerald', items: data.aiFeedback.workedWell }, { title: 'Where Marks Were Cut', color: 'text-rose', items: data.aiFeedback.marksCut }, { title: 'Next Steps to Improve', color: 'text-amber', items: data.aiFeedback.nextSteps }].map(card => <section key={card.title} className="panel p-6"><h2 className={`font-bold ${card.color}`}>{card.title}</h2><p className="mt-1 text-xs text-muted">Anonymous AI feedback</p><ul className="mt-4 list-disc space-y-3 pl-4 text-sm leading-6">{(card.items.length ? card.items : ['No feedback available yet.']).map((item, i) => <li key={i}>{item}</li>)}</ul></section>)}</div>
      <div className="grid gap-6 lg:grid-cols-2"><section className="panel p-7"><h2 className="text-lg font-bold">Winning Gap Analysis</h2><p className="mt-3 text-sm leading-6 text-muted">{data.aiFeedback.winningGapSummary || 'No gap summary available yet.'}</p>{Object.entries(data.winnerGap).map(([id, a]) => { const delta = a.teamScore - a.topThreeAverage; return <div key={id} className="mt-3 flex items-center justify-between gap-4 rounded-control bg-raised p-4 text-sm"><span>{a.label}</span><span className={`shrink-0 font-mono ${delta < 0 ? 'text-rose' : 'text-emerald'}`}>{Math.abs(delta) < .05 ? 'On par' : `${delta > 0 ? '+' : ''}${f(delta)} pts`}</span></div>; })}<p className="mt-4 text-xs text-muted">Your category score minus the top 3 winners average.</p></section><section className="panel p-7"><h2 className="text-lg font-bold">GitHub Repository Auto-Audit</h2>{data.githubAudit ? <><p className="mt-5 text-sm leading-6">{data.githubAudit.commitHealth}</p><div className="my-5 flex justify-between text-sm"><span className="text-muted">README score</span><span className="font-mono text-amber">{f(data.githubAudit.readmeScore)} / 100</span></div><span className={`pill ${data.githubAudit.deploymentStatus === 'live' ? 'text-emerald' : data.githubAudit.deploymentStatus === 'down' ? 'text-rose' : 'text-muted'}`}>Deployment: {data.githubAudit.deploymentStatus}</span><ul className="mt-5 list-disc space-y-3 pl-4 text-sm leading-6 text-muted">{data.githubAudit.summary.map((item, i) => <li key={i}>{item}</li>)}</ul></> : <p className="mt-4 text-sm text-muted">No repository audit available yet.</p>}</section></div>
      <section className="panel mt-6 border-amber/40 p-7"><div className="grid items-center gap-8 lg:grid-cols-2"><div className="rounded-card border border-outline bg-surface p-7 text-center"><Award className="mx-auto text-amber" size={42} /><h2 className="mt-4 text-xl font-bold">Scorecard & Percentile Certificate</h2><p className="mt-5 text-2xl font-bold">{session.team.name}</p><p className="my-5 font-mono text-4xl text-amber">{f(data.totalScore)} / 100</p><p className="font-mono text-sm">Rank #{data.rank} of {data.totalTeams}</p><p className="mt-3 text-emerald">{data.evaluationCount ? `Top ${top(data)}% · Percentile ${f(data.percentile)}` : 'Not evaluated'}</p><p className="mt-5 font-mono text-xs text-muted">HACKMATE • Published team results</p></div><div><h2 className="text-xl font-bold">Share your progress</h2><p className="my-4 text-sm leading-6 text-muted">Download your certificate and complete category breakdown. Winner averages stay anonymous; private credentials and feedback are excluded.</p><label className="label" htmlFor="export-format">Download format</label><select id="export-format" value={format} disabled={exporting} onChange={e => setFormat(e.target.value as 'PDF' | 'PNG')}><option value="PDF">PDF · Printable A4</option><option value="PNG">PNG · Shareable image</option></select><button className="btn-primary mt-4 w-full" disabled={exporting || !data.evaluationCount} onClick={() => { void download(); }}><Download size={18} />{exporting ? 'Preparing download…' : 'Download Certificate & Scorecard (PDF / PNG)'}</button>{!data.evaluationCount && <p className="mt-3 text-xs text-muted">A scored evaluation is required to export a performance certificate.</p>}{exportError && <p role="alert" className="error mt-3">{exportError}</p>}</div></div></section>
    </> : null}
  </main>;
}
