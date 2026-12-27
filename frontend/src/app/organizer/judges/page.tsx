'use client';
import ConfirmationDialog from '@/components/ConfirmationDialog';
import HackMateLoader from '@/components/HackMateLoader';

import { usePreference, useDraft, useDebouncedValue } from '@/lib/organizerState';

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
  UserCheck,
  UserRound,
  X,
} from 'lucide-react';
import {
  api,
  cached,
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

const array = <T,>(value: T[] | undefined | null): T[] => Array.isArray(value) ? value.filter(Boolean) : [];
const str = (v: unknown) => typeof v === 'string' ? v : '';
const strings = (v: string[]) => array(v).map(str).filter(Boolean);
const date = (v: unknown) => typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null;
const count = (v: number) => Number.isFinite(v) ? v : 0;

function normalizeStaff(member: StaffMember): StaffMember {
  const revokedAt = date(member.revokedAt);
  return {
    ...member, name: str(member.name), email: str(member.email), lifecycle: str(member.lifecycle ?? member.status),
    role: str(member.role).toLowerCase() === 'mentor' ? 'mentor' : 'judge',
    revokedAt, pin: member.revokedAt || !member.verified ? null : str(member.pin),
    organization: str(member.organization), track: str(member.track), expertise: strings(member.expertise),
    assignedRounds: array(member.assignedRounds).filter(Number.isInteger), assignedCriteria: strings(member.assignedCriteria),
    coverage: array(member.coverage).filter(t => str(t.id)).map(t => ({ id: t.id, table: str(t.table), name: str(t.name), synced: !!t.synced })),
    rounds: array(member.rounds).filter(r => Number.isInteger(r.roundNumber)).map(r => ({ roundNumber: r.roundNumber, count: count(r.count), teamCount: count(r.teamCount) })),
    evaluationCount: count(member.evaluationCount), lastActivityAt: date(member.lastActiveAt ?? member.lastActivityAt),
  };
}

function loginUrl(origin: string, event: string, email: string, id: string) {
  const url = new URL('/judge/login', origin);
  url.searchParams.set('e', event);
  url.searchParams.set(email ? 'email' : 'pass', email || id);
  return url.href;
}

export default function JudgesPage() {
  const { active } = useConsole();
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [coverage, setCoverage] = useState<LeaderboardResponse | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [tab, setTab] = usePreference<StaffRole>('staff-role', 'judge');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [action, setAction] = useState<{ member: StaffMember; reset: boolean } | null>(null);
  const [visible, setVisible] = useState('');
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalError, setModalError] = useState('');
  const [inviteRole, setInviteRole] = useState<StaffRole>('judge');
  const blank = { organization: '', assignedRounds: [] as number[], assignedTeams: [] as string[], assignedCriteria: [] as string[], name: '', email: '', track: '', expertise: '' };
  const [invitation, setInvitation] = useState(blank);
  const invitationEdited = useRef(false);
  const inviteDraft = useDraft(active?.id ?? '', { invitation, inviteRole }, saved => {
    const v = saved?.invitation;
    if (!v || invitationEdited.current) return;
    setInvitation({ name: str(v.name), email: str(v.email), organization: str(v.organization), track: str(v.track),
      expertise: str(v.expertise), assignedTeams: strings(v.assignedTeams), assignedCriteria: strings(v.assignedCriteria),
      assignedRounds: array(v.assignedRounds).filter(Number.isInteger) });
    setInviteRole(saved.inviteRole === 'mentor' ? 'mentor' : 'judge');
  }, 'staff');
  const draftUnavailable = !inviteDraft.ready && inviteDraft.status !== 'failed';
  const [created, setCreated] = useState<CreatedStaff | null>(null);
  const [copied, setCopied] = useState(false);
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null);
  const [showDeskQr, setShowDeskQr] = useState(false);
  const [deskQrDataUrl, setDeskQrDataUrl] = useState('');
  const [origin, setOrigin] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [inviteOpen, setInviteOpen] = useState(false);
  const locked = useRef(false);

  useEffect(() => {
    if (!inviteOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        setInviteOpen(false);
        setCreated(null);
        setModalError('');
        setCopied(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [inviteOpen, busy]);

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
    const staffPath = `${eventPath(active.id)}/staff`;
    const overviewPath = `${eventPath(active.id)}/overview`;
    const covPath = `${eventPath(active.id)}/coverage?roundNumber=all`;
    const cachedStaff = cached<StaffMember[]>(staffPath);
    const cachedOverview = cached<Overview>(overviewPath);
    const cachedCov = cached<LeaderboardResponse>(covPath);
    if (cachedStaff?.data) {
      setStaff(array(cachedStaff.data).filter(m => str(m.id)).map(normalizeStaff));
      setLoading(false);
    }
    if (cachedOverview?.data?.hackathon) setOverview(cachedOverview.data);
    if (cachedCov?.data) setCoverage(cachedCov.data);
    const load = async (): Promise<void> => {
      try {
        if (document.visibilityState === 'visible') {
          const [list, stats, cov] = await Promise.allSettled([
            api<StaffMember[]>(staffPath, { signal: controller.signal }),
            api<Overview>(overviewPath, { signal: controller.signal }),
            api<LeaderboardResponse>(covPath, { signal: controller.signal }),
          ]);
          if (!controller.signal.aborted) {
            if (list.status === 'fulfilled') {
              setStaff(array(list.value).filter(m => str(m.id)).map(normalizeStaff));
            }
            if (stats.status === 'fulfilled' && stats.value?.hackathon) {
              setOverview(stats.value);
              window.dispatchEvent(new CustomEvent('hackmate:roster',{detail:stats.value}));
            }
            if (cov.status === 'fulfilled') setCoverage(cov.value ?? null);
            const failure = [list, stats, cov].find(item => item.status === 'rejected');
            setError(failure?.status === 'rejected' ? messageOf(failure.reason) : '');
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
    const refreshStaff = () => setRefresh(n => n+1);
    window.addEventListener("hm-refresh", refreshStaff);
    void load();
    return () => {
      window.removeEventListener("hm-refresh", refreshStaff);
      controller.abort();
      clearTimeout(timer);
    };
  }, [active?.id, refresh]);

  function openInvite(defaultRole: StaffRole): void {
    setCreated(null);
    setModalError('');
    setCopied(false);
    if (!Object.values(invitation).some(v => v.length)) setInviteRole(defaultRole);
    setInviteOpen(true);
  }

  function closeDialog(): void {
    if (busy) return;
    setInviteOpen(false);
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
    invitationEdited.current = true;
    setBusy(true);
    setModalError('');
    try {
      const result = await api<CreatedStaff>(`${eventPath(active.id)}/staff`, {
        successToast: 'Staff pass created.',
        method: 'POST',
        body: {
          name: String(values.get('name')).trim(),
          email: invitation.email.trim().toLowerCase(),
          role: inviteRole, organization: invitation.organization, assignedTeams: invitation.assignedTeams,
          assignedRounds: invitation.assignedRounds, assignedCriteria: inviteRole === 'mentor' ? [] : invitation.assignedCriteria,
          track: String(values.get('track') ?? '').trim(),
          expertise,
        },
      });
      if (!str(result?.id) || !str(result.pin)) throw new Error('Pass confirmation unavailable. Refresh the staff list.');
      const member = normalizeStaff({ ...result, lifecycle: 'Invited', organization: invitation.organization,
        assignedRounds: invitation.assignedRounds, assignedCriteria: invitation.assignedCriteria, coverage: [], rounds: [],
        revokedAt: null, totalTeams: 0, evaluationCount: 0, lastActivityAt: null, lastSyncedAt: null });
      setStaff(old => [...old.filter(m => m.id !== member.id), member]);
      setCreated({ ...result, email: member.email, role: member.role });
      setInvitation(blank);
      setTab(member.role);
      setRefresh((value) => value + 1);
    } catch (reason) {
      setModalError(messageOf(reason));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }

  async function slip(member: StaffMember) {
    if (!active || !member.pin) return;
    try {
      const { jsPDF } = await import('jspdf');
      const qr = await import('qrcode');
      const doc = new jsPDF({ format: 'a6' });
      doc.setFontSize(11);
      doc.text(['PRIVATE · ' + member.role.toUpperCase(), active.name, member.name, member.email || member.id, 'PIN  ' + member.pin],
        52, 14, { align: 'center', maxWidth: 94 });
      const url = loginUrl(window.location.origin, active.id, member.email, member.id);
      doc.addImage(await qr.toDataURL(url), 'PNG', 28, 80, 49, 49);
      doc.save('private-' + member.role + '.pdf');
    } catch (err) { setError(messageOf(err)); }
  }

  const copyLoginLink = (email: string, id: string, label?: string): void => {
    if (!active) return;
    const base = origin || window.location.origin;
    const link = loginUrl(base, active.id, email, id);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function' && window.matchMedia?.('(pointer: coarse)').matches) {
      void navigator.share({ title: `${active.name} staff invite`, text: label ? `Join ${active.name} as ${label}` : `Join ${active.name}`, url: link })
        .catch(() => {
          void copyText(link)
            .then(() => {
              setCopiedLinkId(id);
              setNotice(label ? `Direct login link copied for ${label}.` : 'Direct login link copied.');
              setTimeout(() => setCopiedLinkId((current) => (current === id ? null : current)), 2500);
            })
            .catch((reason: unknown) => setError(messageOf(reason)));
        });
      return;
    }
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
  const [pendingOnly, setPendingOnly] = useState(false);
  const [staffQuery, setStaffQuery] = useState('');
  const debouncedStaffQuery = useDebouncedValue(staffQuery, 120);
  const roleStaff = tab === 'judge' ? judges : mentors;
  const needle = debouncedStaffQuery.trim().toLowerCase();
  const visibleStaff = useMemo(() => roleStaff.filter(member =>
    (!pendingOnly || (!member.revokedAt && member.verified && member.coverage.some(t => !t.synced))) &&
    [member.name, member.email, member.organization, member.lifecycle].join(' ').toLowerCase().includes(needle)
  ), [roleStaff, pendingOnly, needle]);

  const judgeAvgMap = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const jc of array(coverage?.judgeCoverage)) {
      map.set(jc.judgeId, Number.isFinite(jc.averageRawScore) ? jc.averageRawScore : null);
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

  const isPublished = (overview?.hackathon?.status ?? active.status) === 'published' || !!active.finalizedAt;

  return (
    <div className="space-y-4">
      {/* Header Controls & Tabs */}
      <div className="panel flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <div className="hm-segment">
              <button
                type="button"
                onClick={() => {setStaffQuery('');setPendingOnly(false);setTab('judge')}}
                aria-pressed={tab === 'judge'}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
                  tab === 'judge' ? 'bg-signal text-[#111111]' : 'text-muted hover:text-[#111111]'
                }`}
              >
                <ClipboardCheck size={16} />
                Judges
                <span className={`tabular-num rounded-full px-2 py-0.5 font-mono text-xs ${tab === 'judge' ? 'bg-white/70 text-[#111111]' : 'bg-raised text-[#111111]'}`}>
                  {activeJudgesCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {setStaffQuery('');setPendingOnly(false);setTab('mentor')}}
                aria-pressed={tab === 'mentor'}
                className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold ${
                  tab === 'mentor' ? 'bg-signal text-[#111111]' : 'text-muted hover:text-[#111111]'
                }`}
              >
                <UserCheck size={16} />
                Mentors
                <span className={`tabular-num rounded-full px-2 py-0.5 font-mono text-xs ${tab === 'mentor' ? 'bg-white/70 text-[#111111]' : 'bg-raised text-[#111111]'}`}>
                  {activeMentorsCount}
                </span>
              </button>
            </div>
          </div>
          <p className="text-xs text-muted">
            Email or pass ID and 6-character PIN at{' '}
            <Link href="/judge/login" className="font-mono text-[#111111] underline underline-offset-4 hover:text-secondary">
              /judge/login
            </Link>{' '}
            · Updates every 15s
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
            title="Refresh staff list" aria-label="Refresh staff list"
            onClick={() => setRefresh((value) => value + 1)}
            className="btn"
          >
            <RefreshCw size={16} />
          </button>
          <button
            type="button"
            disabled={isPublished}
            title={isPublished ? "Invitations close when results are published" : undefined}
            className="neo-btn signal border-2 border-[#111111] bg-[#F15A14] text-[#111111]"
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
                <h2 className="mt-1 text-lg font-semibold text-[#111111]">Judge &amp; Mentor Desk QR</h2>
                <p className="mt-1 text-sm text-muted">
                  Display at the judging desk so staff can scan with their phone camera to open{' '}
                  <strong className="text-[#111111]">{active.name}</strong> check-in directly in Safari or Chrome.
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

      {error && <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border-2 border-[#111111] bg-[#FFF3EC] p-3 text-sm"><span>{error}</span><button className="btn" onClick={() => setRefresh(n => n+1)}>Retry</button></div>}
      {notice && <p role="status" className="notice border-emerald/35 text-emerald-ink">{notice}</p>}

      {!!roleStaff.length && <div className="flex flex-wrap items-center gap-3">
        <input type="search" className="max-w-md" aria-label="Search staff" placeholder="Search name, email, organization or status"
          value={staffQuery} onChange={e=>setStaffQuery(e.target.value)} />
        <button type="button" className="btn text-xs aria-pressed:bg-signal aria-pressed:text-[#111111]" aria-pressed={pendingOnly}
          onClick={() => setPendingOnly(value => !value)}>Pending in round {active.activeRound}</button>
        <span className="text-sm text-secondary" role="status">{visibleStaff.length} of {roleStaff.length} {tab==='judge'?'judges':'mentors'}</span>
        {!!needle && <button className="btn" onClick={()=>setStaffQuery('')}>Clear search</button>}
      </div>}
      {loading ? (
        <div className="panel grid min-h-56 place-items-center p-6">
          <HackMateLoader variant="inline" statusText="LOADING STAFF..." />
        </div>
      ) : error && !staff.length ? null : roleStaff.length === 0 ? (
        <div className="border-t border-outline py-6">
          <h2 className="text-xl font-semibold text-[#111111]">
            No {tab === 'mentor' ? 'mentors' : 'judges'} invited yet
          </h2>
          <p className="mt-2 text-sm text-muted">
            {isPublished ? 'Invitations closed when results were published.' : 'Use Invite ' + (tab === 'judge' ? 'Judge' : 'Mentor') + ' above to create a private access PIN.'}
          </p>
        </div>
      ) : !visibleStaff.length ? <p className="notice">No matching staff. <button className="underline" onClick={() => {setStaffQuery('');setPendingOnly(false);}}>Clear filters</button></p> : (
        <div className="grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr))]">
          {visibleStaff.map((member) => {
            const isRevoked = Boolean(member.revokedAt);
            const isInvited = !isRevoked && (member.lifecycle === 'Invited' || !member.verified);
            const done = member.coverage.filter(t => t.synced).length;
            const percentage = member.coverage.length ? Math.round(100 * done / member.coverage.length) : 0;
            const avgScore = member.role === 'judge' ? judgeAvgMap.get(member.id) ?? null : null;

            return (
              <article
                key={member.id}
                className={`panel hm-staff-card flex w-full flex-col justify-between p-4 ${isRevoked ? 'opacity-70' : ''}`}
              >
                <div>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`rounded-lg border border-outline bg-raised p-2 ${
                          isRevoked ? 'text-rose' : 'text-[#111111]'
                        }`}
                      >
                        <UserRound size={20} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="truncate font-semibold text-[#111111]">{member.name}</h2>
                          <span
                            className={`rounded px-2 py-0.5 font-mono text-xs font-semibold uppercase ${
                              member.role === 'mentor'
                                ? 'border border-[#111111] bg-elevated text-[#111111]'
                                : 'border border-[#111111] bg-signal text-[#111111]'
                            }`}
                          >
                            {member.role}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-xs text-muted" title={member.email}>
                          {member.email || 'Pass ID · ' + member.id}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`pill shrink-0 border-[1.5px] font-semibold ${
                        isRevoked
                          ? 'border-[#9f2412] bg-[#ffedea] text-[#9f2412]'
                          : isInvited
                            ? 'border-[#111111] bg-[#fff2d5] text-[#803600]'
                            : 'border-[#15803D] bg-[#edf9ef] text-[#116731]'
                      }`}
                    >
                      {isRevoked ? <ShieldAlert size={13} /> : <CheckCircle2 size={13} />}
                      {member.lifecycle}
                    </span>
                  </div>

                  <p className="mt-2 text-xs text-secondary">{member.organization && member.organization+' · '}Rounds {member.assignedRounds.join(', ') || 'all'}</p>
                  <details className="mt-3 text-sm"><summary className="cursor-pointer">Round {active.activeRound} · {member.coverage.length-done} remaining</summary>
                    <ul className="mt-2 max-h-48 overflow-auto">{member.coverage.map(t => <li key={t.id}>{t.table} · {t.name} — {t.synced ? 'Synced to server' : 'Awaiting submission'}</li>)}</ul>
                  </details>
                  {/* Track & Expertise */}
                  {(member.track || member.expertise.length > 0) && (
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {member.track && (
                        <span className="rounded-md border border-outline-strong bg-elevated px-2 py-0.5 text-[11px] font-medium text-[#111111]">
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
                  <div className="mt-3 grid grid-cols-3 gap-2 border-y border-outline py-3 text-center">
                    <div>
                      <p className="text-xs text-muted">
                        {member.role === 'mentor' ? 'Teams Mentored' : 'Teams Judged'}
                      </p>
                      <p className="tabular-num mt-1 text-base font-semibold text-[#111111]">
                        {done}
                        <span className="text-xs font-normal text-muted">/{member.coverage.length}</span>
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-muted">
                        {member.role === 'mentor' ? 'Check-ins' : 'Evaluations'}
                      </p>
                      <p className="tabular-num mt-1 text-base font-semibold text-[#111111]">{member.evaluationCount}</p>
                    </div>
                    <div>
                      <p className="text-xs text-muted">
                        {member.role === 'mentor' ? 'Rounds' : 'Avg Score'}
                      </p>
                      <p className="tabular-num mt-1 text-base font-semibold text-[#111111]">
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
                      <span>Assignment coverage</span>
                      <span className={`tabular-num ${percentage === 100 ? 'text-emerald-ink' : 'text-[#111111]'}`}>{percentage}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${member.name} floor coverage`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={percentage}
                      className="mt-2 h-1.5 overflow-hidden rounded-full border border-[#111111]/20 bg-raised"
                    >
                      <div
                        className={`h-full rounded-full ${percentage === 100 ? 'bg-emerald' : 'bg-signal'}`}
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
                          R{r.roundNumber}: <strong className="text-[#111111]">{r.teamCount}</strong>{' '}
                          {r.teamCount === 1 ? 'team' : 'teams'} ({r.count}{' '}
                          {member.role === 'mentor' ? 'notes' : 'evals'})
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Footer: Timestamp & Confirmable Revoke */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-outline pt-3">
                  <span className="text-xs text-muted">
                    {member.lastActivityAt
                      ? `Last active ${new Date(member.lastActivityAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                      : member.lifecycle==='Invited' ? 'Awaiting first check-in' : ''}
                  </span>

                  {!isRevoked && <div className="flex flex-wrap gap-2">
                    {member.pin && <>
                      <button className="btn" onClick={() => setVisible(visible === member.id ? '' : member.id)}>{visible === member.id ? 'Hide ' + member.pin : 'Reveal PIN'}</button>
                      <button className="btn" onClick={() => void copyText(member.pin!).then(() => setNotice(`PIN copied for ${member.name}.`)).catch(e => setError(messageOf(e)))}><Copy size={14}/> Copy PIN</button>
                      <button className="btn" onClick={() => void copyText([active.name,member.role,member.email || member.id,member.pin].join(' · ')).then(() => setNotice('Credentials copied.')).catch(e => setError(messageOf(e)))}>Copy credentials</button>
                      <button className="btn" onClick={() => void slip(member)}>Private slip</button>
                    </>}
                    <button className="btn" onClick={() => setAction({member,reset:true})}>Reset PIN</button>
                  </div>}
                  {!isRevoked ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => copyLoginLink(member.email, member.id, member.name)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-outline bg-raised px-3.5 py-1.5 text-xs font-medium text-[#111111] hover:border-outline-strong hover:bg-elevated md:min-h-0"
                        >
                          <Link2 size={13} />
                          {copiedLinkId === member.id ? 'Link Copied' : 'Copy / Share Invite'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAction({member, reset:false})}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-outline bg-raised px-3.5 py-1.5 text-xs font-medium text-muted hover:border-rose/45 hover:text-rose md:min-h-0"
                        >
                          <Ban size={13} />
                          Revoke
                        </button>
                      </div>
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
      {action && <ConfirmationDialog title={action.reset ? 'Reset PIN' : 'Revoke access'} exact={action.member.name}
        close={() => setAction(null)} description="Current sessions and the previous PIN will stop working. Saved scores and notes will be kept."
        confirm={async body => {
          const result = await api<{pin?: string}>(eventPath(active.id) + '/staff/' + action.member.id + (action.reset ? '/reset-pin' : ''), {method: action.reset ? 'POST' : 'DELETE', body});
          setStaff(old => old.map(m => m.id !== action.member.id ? m : action.reset
            ? { ...m, pin: str(result?.pin) || null } : { ...m, verified: false, revokedAt: new Date().toISOString(), lifecycle: 'Revoked', pin: null }));
          setVisible(''); setRefresh(v => v+1);
          setNotice(action.reset?'PIN reset. Previous PIN and sessions are invalid. Reveal the new PIN to share it privately.':'Access revoked. Saved work is preserved.');
        }} />}
      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/70 p-0 sm:items-center sm:p-4"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) closeDialog();
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="invite-title"
            className="fixed inset-x-0 bottom-0 flex w-full max-h-[92dvh] flex-col overflow-hidden rounded-t-2xl rounded-b-none border-2 border-b-0 border-[#111111] bg-[#FFFFFF] text-[#111111] shadow-[0_-4px_0px_#111111] sm:static sm:w-full sm:max-w-lg sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl sm:border-b-2 sm:shadow-[8px_8px_0px_#111111]"
          >
        <div className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-3 border-b-2 border-[#111111] bg-[#FFFFFF] px-4 py-3.5 sm:px-6 sm:py-4">
          <h2 id="invite-title" className="text-lg font-semibold text-[#111111]">
            Invite Staff &amp; Generate PIN
          </h2>
          <button
            type="button"
            disabled={busy}
            onClick={closeDialog}
            title="Close invitation" aria-label="Close invitation"
            className="grid min-h-[44px] min-w-[44px] place-items-center rounded-full border-2 border-[#111111] bg-raised text-[#111111] hover:bg-[#FFF3EC] sm:min-h-[36px] sm:min-w-[36px]"
          >
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6">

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
              <p className="font-semibold text-[#111111]">{created.name}</p>
              <p className="mt-1 text-sm text-muted">{created.email || 'Pass ID · ' + created.id}</p>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-control border border-outline-strong bg-raised p-4">
              <div>
                <p className="label">6-CHARACTER ACCESS PIN</p>
                <p className="select-all font-mono text-3xl tracking-widest text-[#111111]">{created.pin}</p>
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
              <strong className="text-[#111111]">Zero-friction login:</strong> Staff log in using only their{' '}
              <strong className="text-[#111111]">{created.email ? 'email' : 'pass ID'} + PIN</strong> at{' '}
              <span className="font-mono text-[#111111]">/judge/login</span> — no Event ID is required.
              {created.message && <span className="mt-1 block">{created.message}</span>}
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
          <>
          {inviteDraft.status === 'failed' ? <button className="btn" onClick={inviteDraft.retry}>Draft unavailable — retry</button>
            : <p role="status" className="mb-3 text-xs text-muted">Invitation draft · {inviteDraft.status === 'saved' ? 'All changes saved' : inviteDraft.status === 'conflict' ? 'Another version was saved' : 'Saving changes...'}</p>}
          <form onChange={() => { invitationEdited.current = true; }} onSubmit={(event) => { void invite(event); }} className="space-y-4">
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
                        ? 'bg-signal text-[#111111]'
                        : 'text-muted hover:text-[#111111]'
                    }`}
                  >
                    {roleOption}
                  </button>
                ))}
              </div>
            </div>

            <label className="block">Organization / designation<input maxLength={180} value={invitation.organization} onChange={e => setInvitation({...invitation,organization:e.target.value})} /></label>
            <details className="panel p-3 text-sm"><summary className="cursor-pointer">Assignments · {invitation.assignedTeams.length || 'All'} teams</summary>
              <p className="my-2 text-xs text-secondary">Leave each group empty to assign all. Search by team or room.</p>
              {array(active.rounds).map(r => <label className="block py-1" key={r.roundNumber}><input type="checkbox" checked={invitation.assignedRounds.includes(r.roundNumber)}
                onChange={e => setInvitation({...invitation,assignedCriteria:[],assignedRounds:e.target.checked ? [...invitation.assignedRounds,r.roundNumber] : invitation.assignedRounds.filter(n => n!==r.roundNumber)})} /> Round {r.roundNumber} · {r.name}</label>)}
              {inviteRole === 'judge' && <fieldset className="my-3"><legend>Criteria</legend>
                {Array.from(new Map(array(active.rounds).filter(r => !invitation.assignedRounds.length || invitation.assignedRounds.includes(r.roundNumber)).flatMap(r => array(r.criteria).map(c => [c.id,c.name] as const)))).map(([id,name]) =>
                  <label key={id} className="block py-1"><input type="checkbox" checked={invitation.assignedCriteria.includes(id)} onChange={e => setInvitation({...invitation,assignedCriteria:e.target.checked ? [...invitation.assignedCriteria,id] : invitation.assignedCriteria.filter(v => v!==id)})} /> {name}</label>)}
              </fieldset>}
              <input placeholder="Find team or room" aria-label="Find team or room" value={filter} onChange={e => setFilter(e.target.value)} />
              <div className="max-h-48 overflow-auto">{array(coverage?.teamCoverage).filter(t => (t.name+' '+t.tableNumber).toLowerCase().includes(filter.toLowerCase())).map(t =>
                <label key={t.teamId} className="block py-2"><input type="checkbox" checked={invitation.assignedTeams.includes(t.teamId)} onChange={e => setInvitation({...invitation,assignedTeams:e.target.checked ? [...invitation.assignedTeams,t.teamId] : invitation.assignedTeams.filter(v => v!==t.teamId)})} /> {t.tableNumber} · {t.name}</label>)}</div>
            </details>
            <label className="block">
              <span className="label">Full name</span>
              <input name="name" disabled={draftUnavailable} value={invitation.name} onChange={e => setInvitation({...invitation, name:e.target.value})} required maxLength={120} autoComplete="name" autoFocus placeholder="Full name" />
            </label>

            <label className="block">
              <span className="label">Email address (optional)</span>
              <input name="email" disabled={draftUnavailable} value={invitation.email} onChange={e => setInvitation({...invitation, email:e.target.value})} type="email" maxLength={254} autoComplete="email" placeholder="Email address" />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">Track (optional)</span>
                <input name="track" disabled={draftUnavailable} value={invitation.track} onChange={e => setInvitation({...invitation, track:e.target.value})} maxLength={120} placeholder="Track" />
              </label>
              <label className="block">
                <span className="label">Expertise (optional, comma-separated)</span>
                <input name="expertise" disabled={draftUnavailable} value={invitation.expertise} onChange={e => setInvitation({...invitation, expertise:e.target.value})} maxLength={300} placeholder="Comma-separated expertise" />
              </label>
            </div>

            <p className="text-xs leading-5 text-muted">
              Generates a 6-character PIN immediately. Staff sign in at <span className="font-mono text-[#111111]">/judge/login</span> using their email or pass ID and PIN.
            </p>

            <button type="submit" className="btn-primary w-full" disabled={busy || draftUnavailable}>
              {busy && <LoaderCircle className="animate-spin" size={17} />}
              Invite {inviteRole === 'mentor' ? 'Mentor' : 'Judge'} &amp; Generate PIN
            </button>
          </form>
          </>
        )}

        {modalError && <p role="alert" className="error mt-4">{modalError}</p>}
        </div>
          </div>
        </div>
      )}
    </div>
  );
}
