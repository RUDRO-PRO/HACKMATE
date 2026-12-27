'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Check, Circle, X } from 'lucide-react';
import { api, eventPath, type Overview, useConsole } from '@/lib/api';

const steps = [
  ['Configure the event', 'Set the date, rounds, weights and evaluation criteria.', 'setup'],
  ['Check the roster', 'Import the CSV and review the participant names in each team.', 'setup'],
  [
    'Separate the printouts',
    'Display public QR cards on tables. Hand the private PIN slips directly to each team.',
    'setup',
  ],
  ['Invite reviewers', 'Assign each judge to rooms and rounds. Mentor notes stay separate.', 'judges'],
  [
    'Go live',
    'Confirm scoring and tie-breakers before going live. These settings lock when judging starts.',
    'setup',
  ],
  ['Review coverage and finalize', 'Sync devices and review missing evaluations before locking results.', 'leaderboard'],
  [
    'Publish results',
    'Review coverage, finalize the rankings and publish. AI reports are optional.',
    'leaderboard',
  ],
  ['Release certificates', 'Check eligible names and preview the layout before release.', 'certificates'],
] as const;

export default function Readiness() {
  const { active, session } = useConsole();
  const path = usePathname();
  const key = 'hackmate.readiness:' + session.organizer.id + ':' + (active?.id ?? 'new');
  const [hidden, setHidden] = useState(false);
  const [printed, setPrinted] = useState(false);
  const [data, setData] = useState<Overview>();
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem(key) === 'hidden');
      setPrinted(localStorage.getItem(key + ':print') === 'yes');
    } catch {}
    setOpen(false);
  }, [key, path]);
  useEffect(() => {
    if (!active || (!open && hidden)) return;
    const c = new AbortController();
    const refresh = () =>
      void api<Overview>(eventPath(active.id) + '/overview', { signal: c.signal })
        .then((d) => {
          if (!c.signal.aborted) setData(d);
        })
        .catch(() => {});
    const roster = (event: Event) => {
      const overview = (event as CustomEvent<Overview>).detail;
      if (overview?.hackathon?.id === active.id) setData(overview);
    };
    if (open || !['/organizer/setup','/organizer/leaderboard','/organizer/judges'].includes(path)) refresh();
    window.addEventListener('hackmate:roster', roster);
    return () => {
      c.abort();
      window.removeEventListener('hackmate:roster', roster);
    };
  }, [active, path, open, hidden]);
  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus({ preventScroll: true });
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open]);
  const stats = data?.hackathon?.id === active?.id ? data : undefined;
  const checks = [
    !!active,
    !!stats?.totalTeams,
    printed,
    !!stats?.verifiedJudges,
    !!active && active.status !== 'draft',
    !!active?.finalizedAt || active?.status === 'published',
    active?.status === 'published',
    active?.status === 'published' && active.certificatesReleased && !!(active.hasCertificateTemplate ?? active.certificateTemplate),
  ];
  const optional = [2, 7];
  const next = checks.findIndex((done, i) => !done && !optional.includes(i));
  const stage = !active ? 'Create a hackathon' : active.status === 'published'
    ? active.certificatesReleased && (active.hasCertificateTemplate ?? active.certificateTemplate) ? 'Results published · Certificates released' : 'Results published'
    : active.finalizedAt ? 'Results finalized · Awaiting publication'
    : active.status === 'live' ? active.rounds.every(r => active.closedRounds.includes(r.roundNumber))
      ? 'Rounds closed · Review coverage' : stats?.evaluationCount ? 'Judging in progress' : 'Live · Awaiting evaluations'
    : 'Event setup';
  return (
    <>
      <div className="flex min-w-0 items-center gap-2 text-xs">
        <button
          className="btn min-h-8 px-3 py-1 text-xs"
          onClick={() => setOpen(true)}
          title="Open Quick-Start Guide"
        >
          {hidden ? 'Quick start' : 'Event readiness · ' + checks.filter(Boolean).length + '/' + steps.length}
        </button>
        {!hidden && (
          <button
            className="p-2"
            title="Dismiss readiness checklist"
            aria-label="Dismiss readiness checklist"
            onClick={() => {
              setHidden(true);
              try {
                localStorage.setItem(key, 'hidden');
              } catch {}
            }}
          >
            <X size={15} />
          </button>
        )}
      </div>
      {open && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/60"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            ref={dialog}
            role="dialog"
            aria-modal="true"
            aria-label="Quick-Start Guide"
            tabIndex={-1}
            className="h-dvh w-[min(94vw,26rem)] overflow-y-auto border-l-2 border-[#111111] bg-[#FFFFFF] p-5 text-[#111111] shadow-[-6px_0_0_#111111] outline-none"
          >
        <div className="mb-4 flex items-center justify-between gap-2">
          <h2 className="font-display text-xl">Quick-Start Guide</h2>
          <button className="btn" aria-label="Close guide" title="Close guide" onClick={() => setOpen(false)}>
            <X size={16} />
          </button>
        </div>
        <p className="mb-1 font-medium">{stage}</p>
        <p className="text-sm text-secondary">
          {stats
            ? stats.totalTeams +
              ' teams · ' +
              stats.totalParticipants +
              ' participants · ' +
              stats.verifiedJudges +
              ' judges'
            : 'Event Readiness Checklist'}
        </p>
        <ol className="mt-3 divide-y divide-outline">
          {steps.map(([label, body, route], i) => (
            <li key={label} className="flex gap-3 py-4">
              {checks[i] ? (
                <Check className="shrink-0" size={17} aria-label="Complete" />
              ) : (
                <Circle size={17} className="shrink-0 text-muted" aria-label="Pending" />
              )}
              <div>
                <Link
                  href={'/organizer/' + route}
                  onClick={() => setOpen(false)}
                  className="text-sm font-semibold underline underline-offset-4"
                >
                  {i + 1}. {label}{optional.includes(i) ? ' · Optional' : ''}
                </Link>
                <p className="mt-1 text-sm leading-5 text-secondary">{body}</p>
                {i === 2 && (
                  <label className="mt-2 block text-xs">
                    <input
                      type="checkbox"
                      checked={printed}
                      onChange={(e) => {
                        setPrinted(e.target.checked);
                        try {
                          localStorage.setItem(key + ':print', e.target.checked ? 'yes' : 'no');
                        } catch {}
                      }}
                    />{' '}
                    Both sets printed
                  </label>
                )}
                {i === 6 && (
                  <Link
                    href="/organizer/certificates"
                    className="text-xs underline"
                    onClick={() => setOpen(false)}
                  >
                    Open Certificate Studio
                  </Link>
                )}
              </div>
            </li>
          ))}
        </ol>
        {active?.status === 'published' && (
          <Link href="/organizer/history" onClick={() => setOpen(false)} className="btn w-full">Back up or archive this event</Link>
        )}
        {next >= 0 && active?.status !== 'published' && (
          <Link
            className="btn-primary w-full"
            href={'/organizer/' + steps[next]![2]}
            onClick={() => setOpen(false)}
          >
            Next · {steps[next]![0]}
          </Link>
        )}
          </div>
        </div>
      )}
    </>
  );
}
