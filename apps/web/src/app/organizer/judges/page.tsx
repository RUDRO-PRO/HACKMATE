'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CheckCircle2, Copy, LoaderCircle, Plus, RefreshCw, ShieldCheck, UserRound, X } from 'lucide-react';
import { api, copyText, eventPath, messageOf, useConsole, type Judge, type JudgeProgress, type Overview } from '@/lib/api';

export default function JudgesPage() {
  const { active } = useConsole();
  const [judges, setJudges] = useState<JudgeProgress[]>([]);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [modalError, setModalError] = useState('');
  const [created, setCreated] = useState<(Judge & { pin: string }) | null>(null);
  const [copied, setCopied] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);
  useEffect(() => {
    if (!active) { setLoading(false); return; }
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const load = async (): Promise<void> => {
      try {
        if (document.visibilityState === 'visible') {
          const [list, stats] = await Promise.all([api<JudgeProgress[]>(`${eventPath(active.id)}/judges`, { signal: controller.signal }), api<Overview>(`${eventPath(active.id)}/overview`, { signal: controller.signal })]);
          if (!controller.signal.aborted) { setJudges(list); setOverview(stats); setError(''); }
        }
      } catch (reason) { if (!controller.signal.aborted) setError(messageOf(reason)); }
      finally { if (!controller.signal.aborted) { setLoading(false); timer = setTimeout(() => { void load(); }, 15_000); } }
    };
    void load(); return () => { controller.abort(); clearTimeout(timer); };
  }, [active?.id, refresh]);
  function close(): void { if (!busy) { dialog.current?.close(); setCreated(null); setModalError(''); setCopied(false); } }
  async function invite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault(); if (!active || locked.current) return;
    const values = new FormData(event.currentTarget); locked.current = true; setBusy(true); setModalError('');
    try {
      const result = await api<Judge & { pin: string }>(`${eventPath(active.id)}/judges`, { method: 'POST', body: { name: String(values.get('name')).trim(), email: String(values.get('email')).trim().toLowerCase() } });
      setCreated(result); setRefresh((value) => value + 1);
    } catch (reason) { setModalError(messageOf(reason)); } finally { locked.current = false; setBusy(false); }
  }
  if (!active) return <section className="panel p-8"><h2 className="text-xl font-bold">Create your first hackathon</h2><p className="mt-2 text-muted">Judges are assigned to an event.</p><Link href="/organizer/setup" className="btn-primary mt-5">Open Setup & Teams</Link></section>;
  const total = overview?.totalTeams ?? 0;
  return <div className="space-y-6"><div className="flex flex-wrap items-center justify-between gap-4"><div><p className="font-mono text-xs uppercase tracking-wider text-amber">{judges.filter((judge) => judge.verified).length} VERIFIED JUDGES • {total * judges.filter((judge) => judge.verified).length} POSSIBLE EVALUATIONS</p><p className="mt-2 text-sm text-muted">Every verified judge can score every team. Updates every 15 seconds.</p></div><div className="flex gap-3"><button aria-label="Refresh judges" onClick={() => setRefresh((value) => value + 1)} className="btn"><RefreshCw size={16} /></button><button disabled={(overview?.hackathon.status ?? active.status) === 'published'} className="btn-primary" onClick={() => { setCreated(null); setModalError(''); setCopied(false); dialog.current?.showModal(); }}><Plus size={17} />Invite Judge & Generate PIN</button></div></div>
    {error && <p role="alert" className="error">{error} Previously loaded data may be stale.</p>}
    {loading ? <div className="panel grid min-h-56 place-items-center"><LoaderCircle className="animate-spin text-amber" aria-label="Loading judges" /></div> : judges.length === 0 ? <div className="panel p-12 text-center"><ShieldCheck className="mx-auto mb-4 text-amber" size={32} /><h2 className="text-xl font-bold">Your judging panel starts here</h2><p className="mt-2 text-sm text-muted">Add a judge to create their verified account and one-time PIN.</p></div> : <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">{judges.map((judge) => {
      const percentage = total ? Math.min(100, Math.round(judge.evaluationCount / total * 100)) : 0;
      return <article key={judge.id} className="panel p-5"><div className="flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-3"><span className="rounded-full border border-outline bg-raised p-3 text-amber"><UserRound size={22} /></span><div className="min-w-0"><h2 className="truncate font-bold">{judge.name}</h2><p className="mt-1 truncate text-xs text-muted" title={judge.email}>{judge.email}</p></div></div><span className={`pill shrink-0 border-0 ${judge.verified ? 'bg-emerald-dim text-emerald-ink' : 'text-muted'}`}><CheckCircle2 size={13} />{judge.verified ? 'Verified' : 'Unverified'}</span></div>
        <div className="mt-6 flex items-center justify-between font-mono text-sm"><span>{judge.evaluationCount} / {total} <span className="text-xs text-muted">teams judged</span></span><span className={percentage === 100 ? 'text-emerald' : 'text-amber'}>{percentage}%</span></div><div role="progressbar" aria-label={`${judge.name} judging progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentage} className="mt-3 h-2 overflow-hidden rounded-full bg-raised"><div className={`h-full rounded-full ${percentage === 100 ? 'bg-emerald' : 'bg-amber'}`} style={{ width: `${percentage}%` }} /></div><div className="mt-5 flex items-center justify-between gap-3 border-t border-outline pt-4"><span className="font-mono text-xs text-muted">{judge.id.slice(-8).toUpperCase()}</span><span className="text-xs text-muted">{judge.lastSyncedAt ? `Synced ${new Date(judge.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Awaiting first evaluation'}</span></div>
      </article>;
    })}</div>}
    <dialog ref={dialog} onCancel={(event) => { if (busy) event.preventDefault(); else { setCreated(null); setModalError(''); } }} aria-labelledby="invite-title"><div className="mb-6 flex items-center justify-between gap-3"><h2 id="invite-title" className="text-lg font-bold">Invite Judge & Generate PIN</h2><button disabled={busy} onClick={close} aria-label="Close invitation" className="rounded-full border border-outline bg-raised p-2"><X size={18} /></button></div>
      {created ? <div className="space-y-5"><span className="pill bg-emerald-dim text-emerald-ink"><CheckCircle2 size={14} />Verified account created</span><div><p className="font-semibold">{created.name}</p><p className="mt-1 text-sm text-muted">{created.email}</p></div><div className="flex items-center justify-between gap-4 rounded-control border border-outline bg-surface p-4"><div><p className="label">6-CHARACTER JUDGE PIN</p><p className="select-all font-mono text-3xl tracking-widest text-amber">{created.pin}</p></div><button className="btn" onClick={() => { void copyText(created.pin).then(() => setCopied(true)).catch((reason: unknown) => setModalError(messageOf(reason))); }}><Copy size={16} />{copied ? 'Copied' : 'Copy'}</button></div><p className="text-sm leading-6 text-muted">Shown only once. Share the PIN, email, and event ID with this judge. No invitation email is sent automatically.</p><p className="break-all rounded-control bg-raised p-3 font-mono text-xs">Event ID: {active.id}</p><button className="btn-primary w-full" onClick={close}>Done</button></div> : <form onSubmit={(event) => { void invite(event); }} className="space-y-4"><label className="block"><span className="label">Judge full name</span><input name="name" required maxLength={120} autoComplete="name" autoFocus /></label><label className="block"><span className="label">Judge email</span><input name="email" type="email" required maxLength={254} autoComplete="email" /></label><p className="text-xs leading-5 text-muted">A secure PIN will be generated after the account is created.</p><button className="btn-primary w-full" disabled={busy}>{busy && <LoaderCircle className="animate-spin" size={17} />}Create Verified Judge</button></form>}
      {modalError && <p role="alert" className="error mt-4">{modalError}</p>}
    </dialog>
  </div>;
}
