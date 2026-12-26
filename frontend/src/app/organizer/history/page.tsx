'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Archive, Download, Upload } from 'lucide-react';
import ConfirmationDialog from '@/components/ConfirmationDialog';
import HackMateLoader from '@/components/HackMateLoader';
import {
  api,
  eventPath,
  fetchAuthBlob,
  messageOf,
  useConsole,
  type Hackathon,
  type LeaderboardResponse,
} from '@/lib/api';
import { exportBoard } from '../leaderboard/Results';

type Historical = Hackathon & { archivedAt: string; teams:number; participants:number; certificates:string };
export default function History() {
  const { active, session, refreshEvents } = useConsole();
  const router = useRouter();
  const [history, setHistory] = useState<Historical[]>();
  const [board, setBoard] = useState<{ id: string; rows: LeaderboardResponse['leaderboard'] }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [archive, setArchive] = useState(false);
  const [restore, setRestore] = useState<File>();
  const input = useRef<HTMLInputElement>(null);
  const load = async () => setHistory(await api<Historical[]>('/api/organizer/history'));
  useEffect(() => {
    void load().catch((e) => setError(messageOf(e)));
  }, []);
  async function run(label: string, fn: () => Promise<void>) {
    setBusy(label);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy('');
    }
  }
  function backup(event: Hackathon) {
    void run('Preparing backup…', async () => {
      const file = await fetchAuthBlob(eventPath(event.id) + '/backup', session.token);
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = 'hackmate-' + event.id + '.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    });
  }
  return (
    <fieldset disabled={!!busy} className="hm-history min-w-0 space-y-4">
      <section className="panel space-y-4 p-5">
        <h2 className="font-display text-xl">Backup & recovery</h2>
        <p className="text-sm text-secondary">
          The encrypted JSON includes private credentials, scoring history and certificate artwork. Maximum file
          size is 128 MB. Store it privately. Restore requires this organizer account and the original server
          encryption key.
        </p>
        <div className="flex flex-wrap gap-2">
          {active && (
            <button className="btn-primary" onClick={() => backup(active)}>
              <Download size={16} /> Download Full Event Backup (JSON)
            </button>
          )}
          <button className="btn" onClick={() => input.current?.click()}>
            <Upload size={16} /> Import / Restore Event Backup
          </button>
          <input
            ref={input}
            hidden
            type="file"
            accept=".json"
            onChange={(e) => {
              setRestore(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
        {active && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-outline pt-4">
            <p className="text-sm">
              Active workspace · {active.name} ·{' '}
              {active.status === 'published' ? 'Ready to archive' : 'Publish results to enable archiving'}
            </p>
            <button className="btn" disabled={active.status !== 'published'} onClick={() => setArchive(true)}>
              <Archive size={16} />
              Archive event
            </button>
          </div>
        )}
        {busy && <p role="status">{busy}</p>}
        {error && (
          <div className="error" role="alert">
            {error}{' '}
            <button className="underline" onClick={() => void run('Refreshing…', load)}>
              Refresh history
            </button>
          </div>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="font-display text-xl">Events archive</h2>
        {!history ? (
          error ? (
            <p className="notice">History unavailable. Refresh history to try again.</p>
          ) : (
            <div className="panel grid min-h-40 place-items-center p-5">
              <HackMateLoader variant="inline" statusText="LOADING ARCHIVE..." />
            </div>
          )
        ) : !history.length ? (
          <div className="panel space-y-3 p-5">
            <p>No archived events yet. Completed events will appear here with their final standings.</p>
            <Link className="btn-primary" href={active ? '/organizer/leaderboard' : '/organizer/setup'}>
              {active ? 'Review results' : 'Create event'}
            </Link>
          </div>
        ) : (
          history.map((event) => (
            <article key={event.id} className="panel space-y-4 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold">{event.name} <span className="pill">{event.status}</span></h3>
                  <p className="my-2 text-sm text-secondary">{String(event.date).slice(0,10)} · {event.teams} teams · {event.participants} participants · Certificates {event.certificates}</p>
                  <p className="text-xs text-muted">Read only · Archived {event.archivedAt.slice(0, 10)}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    className="btn"
                    onClick={() =>
                      void run('Loading standings…', async () => {
                        if (board?.id === event.id) {
                          setBoard(undefined);
                          return;
                        }
                        const data = await api<LeaderboardResponse>(
                          eventPath(event.id) + '/leaderboard?roundNumber=all&ranking=legacy&limit=all',
                        );
                        setBoard({ id: event.id, rows: data.leaderboard });
                      })
                    }
                  >
                    {board?.id === event.id ? 'Hide standings' : 'View standings'}
                  </button>
                  {(['CSV', 'PDF'] as const).map((ext) => (
                    <button
                      key={ext}
                      className="btn"
                      onClick={() => void run('Exporting…', () => exportBoard(event, ext))}
                    >
                      {ext}
                    </button>
                  ))}
                  <button className="btn" onClick={() => backup(event)}>
                    Backup
                  </button>
                </div>
              </div>
              {board?.id === event.id && (
                <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={event.name + " standings"}>
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th>Rank</th>
                        <th>Team</th>
                        <th className="text-right">Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {board.rows.map((r) => (
                        <tr key={r.teamId}>
                          <td>{r.evaluationCount ? r.rank : '—'}</td>
                          <td>{r.name}</td>
                          <td className="text-right">
                            {r.evaluationCount
                              ? (event.normalizationEnabled ? r.normalizedScore : r.rawAvgScore).toFixed(2)
                              : 'Not evaluated'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </article>
          ))
        )}
      </section>
      {active && archive && (
        <ConfirmationDialog
          title="Archive event"
          exact={active.name}
          close={() => setArchive(false)}
          description="This event will move to the read-only archive. Scheduled emails stop. Team scorecards, issued certificate links and final exports remain available."
          confirm={async ({ confirmation }) => {
            await api(eventPath(active.id) + '/archive', { method: 'POST', body: { confirmation } });
            await refreshEvents();
            await load();
          }}
        />
      )}
      {restore && (
        <ConfirmationDialog
          title="Restore as new event"
          exact="RESTORE"
          close={() => setRestore(undefined)}
          description={
            restore.name +
            ' will create a separate copy with new team codes and verification links. Email schedules will be off. The original event will remain unchanged.'
          }
          confirm={async () => {
            if (restore.size > 128 * 1024 * 1024) throw new Error('Backup exceeds 128 MB.');
            let body;
            try {
              body = JSON.parse(await restore.text());
            } catch {
              throw new Error('Choose a valid HackMate JSON backup.');
            }
            const copy = await api<{ id: string }>('/api/organizer/restore', {
              method: 'POST',
              body,
              timeout: 120000,
            });
            await refreshEvents(copy.id);
            router.push('/organizer/setup');
          }}
        />
      )}
    </fieldset>
  );
}
