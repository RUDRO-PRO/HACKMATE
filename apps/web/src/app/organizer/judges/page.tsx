'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  Ban,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Link2,
  LoaderCircle,
  Mail,
  Plus,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserRound,
  X,
} from 'lucide-react';
import {
  api,
  copyText,
  eventPath,
  messageOf,
  useConsole,
  type CreatedStaff,
  type LeaderboardResponse,
  type Overview,
  type StaffMember,
  type StaffRole,
} from '@/lib/api';

export default function JudgesPage() {
  const { active } = useConsole();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [coverage, setCoverage] = useState<LeaderboardResponse | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tab, setTab] = useState<StaffRole>('judge');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalError, setModalError] = useState('');
  const [inviteRole, setInviteRole] = useState<StaffRole>('judge');
  const [created, setCreated] = useState<CreatedStaff | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [showDeskQr, setShowDeskQr] = useState(false);
  const [deskQrDataUrl, setDeskQrDataUrl] = useState('');
  const [origin, setOrigin] = useState('');
  const [refresh, setRefresh] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const locked = useRef(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const deskCheckInUrl = active && origin ? `${origin}/judge/login?e=${encodeURIComponent(active.id)}` : '';

  useEffect(() => {
    if (!showDeskQr || !deskCheckInUrl) {
      setDeskQrDataUrl('');
      return;
    }
    let cancelled = false;
    void import('qrcode')
      .then((QRCode) => QRCode.toDataURL(deskCheckInUrl, { width: 320, margin: 1, errorCorrectionLevel: 'M' }))
      .then((url) => {
        if (!cancelled) setDeskQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDeskQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [showDeskQr, deskCheckInUrl]);

  useEffect(() => {
    if (!active) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async (): Promise<void> => {
      try {
        if (document.visibilityState === 'visible') {
          const [list, stats, cov] = await Promise.all([
            api<StaffMember[]>(`${eventPath(active.id)}/staff`, { signal: controller.signal }),
            api<Overview>(`${eventPath(active.id)}/overview`, { signal: controller.signal }),
            api<LeaderboardResponse>(`${eventPath(active.id)}/coverage?roundNumber=all`, { signal: controller.signal }),
          ]);
          if (!controller.signal.aborted) {
            setStaff(list);
            setOverview(stats);
            setCoverage(cov);
            setError('');
          }
        }
      } catch (reason) {
        if (!controller.signal.aborted) setError(messageOf(reason));
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = setTimeout(() => { void load(); }, 15_000);
        }
      }
    };
    void load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [active?.id, refresh]);

  function openInvite(defaultRole: StaffRole): void {
    setCreated(null);
    setModalError('');
    setCopied(false);
    setInviteRole(defaultRole);
    dialog.current?.showModal();
  }

  function closeDialog(): void {
    if (busy) return;
    dialog.current?.close();
    setCreated(null);
    setModalError('');
    setCopied(false);
  }

  async function invite(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!active || locked.current) return;
    const values = new FormData(event.currentTarget);
    const expertiseRaw = String(values.get('expertise') ?? '').trim();
    const expertise = expertiseRaw
      ? expertiseRaw.split(',').map((item) => item.trim()).filter(Boolean).slice(0, 30)
      : [];
    locked.current = true;
    setBusy(true);
    setModalError('');
    try {
      const result = await api<CreatedStaff>(`${eventPath(active.id)}/staff`, {
        method: 'POST',
        body: {
          name: String(values.get('name')).trim(),
          email: String(values.get('email')).trim().toLowerCase(),
          role: inviteRole,
          track: String(values.get('track') ?? '').trim(),
          expertise,
        },
      });
      setCreated(result);
      setTab(result.role);
      setRefresh((value) => value + 1);
    } catch (reason) {
      setModalError(messageOf(reason));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function revokeStaff(member: StaffMember): Promise<void> {
    if (!active || revokingId) return;
    setRevokingId(member.id);
    setError('');
    setNotice('');
    try {
      await api<{ id: string; revoked: true }>(`${eventPath(active.id)}/staff/${encodeURIComponent(member.id)}`, {
        method: 'DELETE',
      });
      setConfirmRevokeId(null);
      setNotice(`Revoked ${member.role} access for ${member.name}. Active tokens are blocked immediately; historical notes and scores remain intact.`);
      setRefresh((value) => value + 1);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setRevokingId(null);
    }
  }

  const copyLoginLink = (email: string, id: string, label?: string): void => {
    if (!active) return;
    const base = origin || window.location.origin;
    const link = `${base}/judge/login?email=${encodeURIComponent(email)}&e=${encodeURIComponent(active.id)}`;
    void copyText(link)
      .then(() => {
        setCopiedLinkId(id);
        setNotice(label ? `Direct login link copied for ${label}.` : 'Direct login link copied.');
        setTimeout(() => setCopiedLinkId((current) => (current === id ? null : current)), 2500);
      })
      .catch((reason: unknown) => setError(messageOf(reason)));
  };

  const judges = useMemo(() => staff.filter((s) => s.role === 'judge'), [staff]);
  const mentors = useMemo(() => staff.filter((s) => s.role === 'mentor'), [staff]);
  const activeJudgesCount = judges.filter((s) => s.verified && !s.revokedAt).length;
  const activeMentorsCount = mentors.filter((s) => s.verified && !s.revokedAt).length;
  const visibleStaff = tab === 'judge' ? judges : mentors;

  const judgeAvgMap = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const jc of coverage?.judgeCoverage ?? []) {
      map.set(jc.judgeId, jc.averageRawScore);
    }
    return map;
  }, [coverage]);

  if (!active) {
    return (
      <section className="panel p-8">
        <h2 className="text-xl font-bold">Create your first hackathon</h2>
        <p className="mt-2 text-muted">Judges and mentors are assigned to an active event.</p>
        <Link href="/organizer/setup" className="btn-primary mt-5">
          Open Setup &amp; Teams
        </Link>
      </section>
    );
  }

  const totalTeams = coverage?.summary.totalTeams ?? overview?.totalTeams ?? 0;
  const isPublished = (overview?.hackathon.status ?? active.status) === 'published';

  return (
    <div className="space-y-6">
      {/* Header Controls & Tabs */}
      <div className="panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-full border border-outline bg-surface p-1">
              <button
                type="button"
                onClick={() => setTab('judge')}
                aria-pressed={tab === 'judge'}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
                  tab === 'judge' ? 'bg-white text-black' : 'text-muted hover:text-white'
                }`}
              >
                <ClipboardCheck size={16} />
                Judges
                <span className={`tabular-num rounded-full px-2 py-0.5 font-mono text-xs ${tab === 'judge' ? 'bg-black/10 text-black' : 'bg-raised text-white'}`}>
                  {activeJudgesCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab('mentor')}
                aria-pressed={tab === 'mentor'}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
                  tab === 'mentor' ? 'bg-white text-black' : 'text-muted hover:text-white'
                }`}
              >
                <UserCheck size={16} />
                Mentors
                <span className={`tabular-num rounded-full px-2 py-0.5 font-mono text-xs ${tab === 'mentor' ? 'bg-black/10 text-black' : 'bg-raised text-white'}`}>
                  {activeMentorsCount}
                </span>
              </button>
            </div>
          </div>
          <p className="text-xs text-muted">
            Staff sign in with only their email + 6-character PIN at{' '}
            <Link href="/judge/login" className="font-mono text-white underline underline-offset-4 hover:text-secondary">
              /judge/login
            </Link>{' '}
            (no Event ID required). Updates every 15s.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            aria-expanded={showDeskQr}
            onClick={() => setShowDeskQr((prev) => !prev)}
            className="btn"
          >
            <QrCode size={16} />
            Judge Desk Check-In QR
            {showDeskQr ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>
          <button
            type="button"
            aria-label="Refresh staff list"
            onClick={() => setRefresh((value) => value + 1)}
            className="btn"
          >
            <RefreshCw size={16} />
          </button>
          <button
            type="button"
            disabled={isPublished}
            className="btn-primary"
            onClick={() => openInvite(tab)}
          >
            <Plus size={17} />
            Invite {tab === 'mentor' ? 'Mentor' : 'Judge'}
          </button>
        </div>
      </div>

      {showDeskQr && (
        <section className="panel border-outline-strong p-5">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <div className="grid size-40 shrink-0 place-items-center rounded-xl border border-outline bg-white p-2">
              {deskQrDataUrl ? (
                <img src={deskQrDataUrl} alt={`Check-in QR code for ${active.name}`} className="h-full w-full object-contain" />
              ) : (
                <LoaderCircle className="animate-spin text-zinc-500" size={24} />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-secondary">Zero-Install Check-In Desk QR</p>
                <h2 className="mt-1 text-lg font-semibold text-white">Judge &amp; Mentor Desk QR</h2>
                <p className="mt-1 text-sm text-muted">
                  Display at the judging desk so staff can scan with their phone camera to open{' '}
                  <strong className="text-white">{active.name}</strong> check-in directly in Safari or Chrome.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="max-w-full truncate rounded-lg border border-outline bg-raised px-3 py-2 font-mono text-xs text-secondary">
                  {deskCheckInUrl}
                </code>
                <button
                  type="button"
                  disabled={!deskCheckInUrl}
                  onClick={() => {
                    if (!deskCheckInUrl) return;
                    void copyText(deskCheckInUrl)
                      .then(() => setNotice('Desk check-in URL copied to clipboard.'))
                      .catch((reason: unknown) => setError(messageOf(reason)));
                  }}
                  className="btn"
                >
                  <Copy size={15} />
                  Copy URL
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice border-emerald/35 text-emerald-ink">{notice}</p>}

      {loading ? (
        <div className="panel grid min-h-56 place-items-center">
          <LoaderCircle className="animate-spin text-white" aria-label="Loading staff" />
        </div>
      ) : visibleStaff.length === 0 ? (
        <div className="panel p-12 text-center">
          <ShieldCheck className="mx-auto mb-4 text-white" size={32} />
          <h2 className="text-xl font-semibold text-white">
            No {tab === 'mentor' ? 'mentors' : 'judges'} invited yet
          </h2>
          <p className="mt-2 text-sm text-muted">
            Invite a {tab} by email to generate their 6-character access PIN and track floor coverage.
          </p>
          {!isPublished && (
            <button type="button" onClick={() => openInvite(tab)} className="btn-primary mt-5">
              <Plus size={16} />
              Invite {tab === 'mentor' ? 'Mentor' : 'Judge'}
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2 2xl:grid-cols-3">
          {visibleStaff.map((member) => {
            const isRevoked = Boolean(member.revokedAt) || !member.verified;
            const percentage = totalTeams ? Math.min(100, Math.round((member.totalTeams / totalTeams) * 100)) : 0;
            const avgScore = member.role === 'judge' ? judgeAvgMap.get(member.id) ?? null : null;

            return (
              <article
                key={member.id}
                className={`panel flex flex-col justify-between p-5 ${isRevoked ? 'opacity-65' : ''}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`rounded-full border border-outline bg-raised p-3 ${
                          isRevoked ? 'text-rose' : 'text-white'
                        }`}
                      >
                        <UserRound size={20} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="truncate font-semibold text-white">{member.name}</h2>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                              member.role === 'mentor'
                                ? 'border border-outline-strong bg-elevated text-secondary'
                                : 'bg-white text-black'
                            }`}
                          >
                            {member.role}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs text-muted" title={member.email}>
                          {member.email}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`pill shrink-0 ${
                        isRevoked
                          ? 'border-rose/35 bg-rose-dim text-rose'
                          : 'border-emerald/35 bg-emerald-dim text-emerald-ink'
                      }`}
                    >
                      {isRevoked ? <ShieldAlert size={13} /> : <CheckCircle2 size={13} />}
                      {isRevoked ? 'Revoked' : 'Active'}
                    </span>
                  </div>

                  {/* Track & Expertise */}
                  {(member.track || member.expertise.length > 0) && (
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {member.track && (
                        <span className="rounded-md border border-outline-strong bg-elevated px-2 py-0.5 text-[11px] font-medium text-white">
                          Track: {member.track}
                        </span>
                      )}
                      {member.expertise.map((skill) => (
                        <span key={skill} className="rounded-md border border-outline bg-raised px-2 py-0.5 text-[11px] text-muted">
                          {skill}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Activity Stats */}
                  <div className="mt-5 grid grid-cols-3 gap-2 rounded-control border border-outline bg-raised p-3 text-center">
                    <div>
                      <p className="font-mono text-[10px] uppercase text-muted">
                        {member.role === 'mentor' ? 'Teams Mentored' : 'Teams Judged'}
                      </p>
                      <p className="tabular-num mt-1 text-base font-semibold text-white">
                        {member.totalTeams}
                        <span className="text-xs font-normal text-muted">/{totalTeams}</span>
                      </p>
                    </div>
                    <div>
                      <p className="font-mono text-[10px] uppercase text-muted">
                        {member.role === 'mentor' ? 'Check-ins' : 'Evaluations'}
                      </p>
                      <p className="tabular-num mt-1 text-base font-semibold text-white">{member.evaluationCount}</p>
                    </div>
                    <div>
                      <p className="font-mono text-[10px] uppercase text-muted">
                        {member.role === 'mentor' ? 'Rounds' : 'Avg Score'}
                      </p>
                      <p className="tabular-num mt-1 text-base font-semibold text-white">
                        {member.role === 'mentor'
                          ? member.rounds.length
                          : avgScore !== null
                            ? avgScore.toFixed(1)
                            : '—'}
                      </p>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="mt-4">
                    <div className="flex items-center justify-between font-mono text-xs text-muted">
                      <span>Floor Coverage</span>
                      <span className={`tabular-num ${percentage === 100 ? 'text-emerald-ink' : 'text-white'}`}>{percentage}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${member.name} floor coverage`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percentage}
                      className="mt-2 h-1.5 overflow-hidden rounded-full bg-raised"
                    >
                      <div
                        className={`h-full rounded-full ${percentage === 100 ? 'bg-emerald' : 'bg-white'}`}
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </div>

                  {/* Per-Round Breakdown */}
                  {member.rounds.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {member.rounds.map((r) => (
                        <span
                          key={r.roundNumber}
                          className="tabular-num rounded border border-outline bg-raised px-2 py-1 font-mono text-[11px] text-muted"
                        >
                          R{r.roundNumber}: <strong className="text-white">{r.teamCount}</strong>{' '}
                          {r.teamCount === 1 ? 'team' : 'teams'} ({r.count}{' '}
                          {member.role === 'mentor' ? 'notes' : 'evals'})
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Footer: Timestamp & Confirmable Revoke */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-outline pt-4">
                  <span className="text-xs text-muted">
                    {member.lastActivityAt
                      ? `Last active ${new Date(member.lastActivityAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : 'Awaiting first check-in'}
                  </span>

                  {!isRevoked ? (
                    confirmRevokeId === member.id ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={revokingId === member.id}
                          onClick={() => { void revokeStaff(member); }}
                          className="rounded-full border border-rose/50 bg-rose-dim px-3 py-1.5 text-xs font-semibold text-rose hover:bg-rose/20"
                        >
                          {revokingId === member.id ? 'Revoking…' : 'Confirm Revoke'}
                        </button>
                        <button
                          type="button"
                          disabled={revokingId === member.id}
                          onClick={() => setConfirmRevokeId(null)}
                          className="rounded-full border border-outline bg-pill-dark px-3 py-1.5 text-xs text-muted hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyLoginLink(member.email, member.id, member.name)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-outline bg-pill-dark px-3 py-1.5 text-xs font-medium text-white hover:border-outline-strong hover:bg-pill-hover"
                        >
                          <Link2 size={13} />
                          {copiedLinkId === member.id ? 'Link Copied' : 'Copy Login Link'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeId(member.id)}
                          className="inline-flex items-center gap-1.5 rounded-full border border-outline bg-pill-dark px-3 py-1.5 text-xs font-medium text-muted hover:border-rose/45 hover:text-rose"
                        >
                          <Ban size={13} />
                          Revoke
                        </button>
                      </div>
                    )
                  ) : (
                    <span className="font-mono text-[11px] text-rose">
                      Revoked {member.revokedAt ? new Date(member.revokedAt).toLocaleDateString() : ''}
                    </span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Invite Judge / Mentor Modal */}
      <dialog
        ref={dialog}
        onCancel={(event) => {
          if (busy) event.preventDefault();
          else closeDialog();
        }}
        aria-labelledby="invite-title"
      >
        <div className="mb-6 flex items-center justify-between gap-3">
          <h2 id="invite-title" className="text-lg font-semibold text-white">
            Invite Staff &amp; Generate PIN
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={closeDialog}
            aria-label="Close invitation"
            className="rounded-full border border-outline bg-pill-dark p-2 text-muted hover:text-white"
          >
            <X size={18} />
          </button>
        </div>

        {created ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="pill border-emerald/35 bg-emerald-dim text-emerald-ink">
                <CheckCircle2 size={14} />
                {created.role === 'mentor' ? 'Mentor' : 'Judge'} invitation active
              </span>
              <span className="pill font-mono text-xs text-muted">
                <Mail size={13} />
                Email: {created.emailStatus}
              </span>
            </div>

            <div>
              <p className="font-semibold text-white">{created.name}</p>
              <p className="mt-1 text-sm text-muted">{created.email}</p>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-control border border-outline-strong bg-raised p-4">
              <div>
                <p className="label">6-CHARACTER ACCESS PIN</p>
                <p className="select-all font-mono text-3xl tracking-widest text-white">{created.pin}</p>
              </div>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  void copyText(created.pin)
                    .then(() => setCopied(true))
                    .catch((reason: unknown) => setModalError(messageOf(reason)));
                }}
              >
                <Copy size={16} />
                {copied ? 'Copied' : 'Copy PIN'}
              </button>
            </div>

            <div className="notice text-xs leading-6">
              <strong className="text-white">Zero-friction login:</strong> Staff log in using only their{' '}
              <strong className="text-white">email + PIN</strong> at{' '}
              <span className="font-mono text-white">/judge/login</span> — no Event ID is required.
              {created.emailStatus !== 'sent' && ' SMTP email delivery is inactive or failed; share this PIN directly.'}
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                className="btn flex-1"
                onClick={() => copyLoginLink(created.email, created.id, created.name)}
              >
                <Link2 size={16} />
                {copiedLinkId === created.id ? 'Login Link Copied' : 'Copy Login Link'}
              </button>
              <button type="button" className="btn-primary flex-1" onClick={closeDialog}>
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(event) => { void invite(event); }} className="space-y-4">
            <div>
              <span className="label">Staff Role</span>
              <div className="grid grid-cols-2 gap-1 rounded-full border border-outline bg-surface p-1">
                {(['judge', 'mentor'] as const).map((roleOption) => (
                  <button
                    key={roleOption}
                    type="button"
                    disabled={busy}
                    onClick={() => setInviteRole(roleOption)}
                    className={`rounded-full py-2 text-xs font-semibold uppercase tracking-wider ${
                      inviteRole === roleOption
                        ? 'bg-white text-black'
                        : 'text-muted hover:text-white'
                    }`}
                  >
                    {roleOption}
                  </button>
                ))}
              </div>
            </div>

            <label className="block">
              <span className="label">Full name</span>
              <input name="name" required maxLength={120} autoComplete="name" autoFocus placeholder="Full name" />
            </label>

            <label className="block">
              <span className="label">Email address</span>
              <input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="Email address" />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">Track (optional)</span>
                <input name="track" maxLength={120} placeholder="Track" />
              </label>
              <label className="block">
                <span className="label">Expertise (optional, comma-separated)</span>
                <input name="expertise" maxLength={300} placeholder="Comma-separated expertise" />
              </label>
            </div>

            <p className="text-xs leading-5 text-muted">
              Generates a 6-character PIN immediately. Staff sign in at <span className="font-mono text-white">/judge/login</span> using only their email and PIN.
            </p>

            <button type="submit" className="btn-primary w-full" disabled={busy}>
              {busy && <LoaderCircle className="animate-spin" size={17} />}
              Invite {inviteRole === 'mentor' ? 'Mentor' : 'Judge'} &amp; Generate PIN
            </button>
          </form>
        )}

        {modalError && <p role="alert" className="error mt-4">{modalError}</p>}
      </dialog>
    </div>
  );
}
