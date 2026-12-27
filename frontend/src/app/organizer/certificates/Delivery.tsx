import { useEffect, useState } from 'react';
import { api, fetchAuthBlob, messageOf, useConsole } from '@/lib/api';
import ConfirmationDialog from '@/components/ConfirmationDialog';

export type Recipient = { values?: import('@/lib/certificateRenderer').Values; id: string; name: string; team: string; teamId: string; code: string };
export type Manifest = { teams?: {id:string; name:string; members:string[]}[]; missingMembers?:number; releasedAt?:string; rows: Recipient[]; flags: string[]; layoutSaved?: boolean; issued: boolean; released: boolean; font?: string };
type Batch = { completed: number; total: number; state: 'running' | 'failed' | 'ready' };

export function Delivery({
  path,
  manifest,
  current,
  dirty,
  refresh,
}: {
  path: string;
  manifest: Manifest;
  current?: Recipient | undefined;
  dirty: boolean;
  refresh: (id?: string) => Promise<void>;
}) {
  const { session } = useConsole();
  const [batch, setBatch] = useState<Batch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    setName(current?.name ?? '');
  }, [current?.id]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const c = new AbortController();
    async function poll() {
      try {
        const result = await api<Batch | null>(path + '/batch', { signal: c.signal });
        if (c.signal.aborted) return;
        setBatch(result);
        if (result?.state === 'running') timer = setTimeout(poll, 1500);
      } catch (e) {
        if (!c.signal.aborted) setError(messageOf(e));
      }
    }
    void poll();
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [path, batch?.state, manifest]);
  async function run(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  async function download(suffix: string, filename: string) {
    const blob = await fetchAuthBlob(path + suffix, session.token);
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }
  return (
    <section className="panel space-y-3 p-4 text-sm">
      <h3 className="font-semibold">{manifest.released?'Issued certificates':'Generate for review'}</h3>
      <p role="status">{batch?.state==='running'?'Generating PDFs…':batch?.state==='ready'?'Generated':batch?.state==='failed'?'Generation failed':dirty?'Check the layout':manifest.rows.length?'Ready for generation':'No eligible participants'}</p>
      {dirty && <p>Save the layout to export your changes.</p>}
      <fieldset disabled={dirty || busy} className="space-y-3">
        {manifest.released && current && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <a href={'/verify/' + current.id} className="mr-auto underline">
                {current.name || current.team} · Verify
              </a>
              {['PNG', 'PDF'].map((ext) => (
                <button
                  key={ext}
                  className="btn"
                  onClick={() =>
                    void run(() =>
                      download(
                        '/download/' + current.id + '/' + ext.toLowerCase(),
                        (current.code + '_' + (current.name || current.team)).replace(/[^\p{L}\p{N}_-]/gu, '_') +
                          '.' +
                          ext.toLowerCase(),
                      ),
                    )
                  }
                >
                  Download {ext}
                </button>
              ))}
            </div>
            {current.name && (
              <div className="flex flex-wrap items-end gap-2">
                <label className="min-w-0 flex-1 text-xs">
                  Correct participant name
                  <input value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <button className="btn" disabled={!name.trim()} onClick={() => setConfirm(true)}>
                  Reissue
                </button>
              </div>
            )}
          </>
        )}
        <div className="flex flex-wrap items-center gap-3 border-t border-outline pt-3">
          <button
            className="btn-primary"
            disabled={!manifest.rows.length || batch?.state === 'running'}
            onClick={() =>
              void run(async () => {
                setBatch(await api<Batch>(path + '/batch', { method: 'POST', body: {} }));
              })
            }
          >
            Generate PDF ZIP
          </button>
          {batch && (
            <>
              <progress max={batch.total} value={batch.completed} className="accent-signal" />
              {batch.completed} / {batch.total}
              {batch.state === 'ready' && (
                <button
                  className="btn"
                  onClick={() => void run(() => download('/batch?download=1', 'certificates.zip'))}
                >
                  Download ZIP
                </button>
              )}
              {batch.state === 'failed' && <span>Generation failed. Try again.</span>}
            </>
          )}
        </div>
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {current && confirm && (
        <ConfirmationDialog
          title="Reissue certificate"
          exact={current.name}
          close={() => setConfirm(false)}
          description={
            'Update the roster and issue a certificate for ' +
            name +
            '. A name change invalidates the previous link.'
          }
          confirm={async () => {
            const next = await api<Recipient>(path + '/reissue', {
              method: 'POST',
              body: { id: current.id, name },
            });
            await refresh(next.id);
          }}
        />
      )}
    </section>
  );
}
