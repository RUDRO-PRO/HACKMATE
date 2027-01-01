import { useEffect, useRef, useState } from 'react';
import { certificateError } from '@/lib/certificateAssets';
import { API_BASE, ApiError, api, apiErrorMessage, fetchAuthBlob, useConsole, type CertificateTemplate } from '@/lib/api';
import { saveFile } from '@/lib/certificateRenderer';
import ConfirmationDialog from '@/components/ConfirmationDialog';

export type Recipient = { values?: import('@/lib/certificateRenderer').Values; id: string; name: string; team: string; teamId: string; code: string };
export type Manifest = { config?: CertificateTemplate | null; teams?: {id:string; name:string; members:string[]}[]; missingMembers?:number; releasedAt?:string; rows: Recipient[]; flags: string[]; layoutSaved?: boolean; issued: boolean; released: boolean; font?: string; fontVersion?: string };
type Batch = { completed: number; total: number; state: 'running' | 'failed' | 'ready' };

export function Delivery({
  path,
  fields,
  signatures,
  manifest,
  current,
  dirty,
  refresh,
}: {
  path: string;
  fields: CertificateTemplate['fields'];
  signatures: CertificateTemplate['signatures'];
  manifest: Manifest;
  current?: Recipient | undefined;
  dirty: boolean;
  refresh: (id?: string) => Promise<void>;
}) {
  const { session } = useConsole();
  const [batch, setBatch] = useState<Batch | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const retryAction = useRef<(() => Promise<void>) | null>(null);
  const [retry, retryPoll] = useState(0);
  const [name, setName] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    setName(current?.name ?? '');
    if (retryAction.current) { retryAction.current = null; setError(''); }
  }, [current?.id]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const c = new AbortController();
    async function poll() {
      try {
        const result = await api<Batch | null>(path + '/batch', { signal: c.signal, retries: 0, timeout: 20000 });
        if (c.signal.aborted) return;
        setBatch(result);
        if (result?.state === 'running') timer = setTimeout(poll, 1500);
      } catch (e) {
        if (!c.signal.aborted) {
          retryAction.current = null;
          setBatch(null);
          setError(certificateError(e));
        }
      }
    }
    void poll();
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [path, manifest, retry]);
  async function run(action: () => Promise<void>) {
    setError('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      retryAction.current = action;
      setError(certificateError(e));
    } finally {
      setBusy(false);
    }
  }
  async function download(suffix: string, filename: string) {
    const blob = await fetchAuthBlob(path + suffix, session.token, AbortSignal.timeout(90000));
    saveFile(blob, filename);
  }
  async function proof(id: string) {
    const response = await fetch(API_BASE + path + '/preview', {
      method:'POST', signal:AbortSignal.timeout(30000),
      headers:{Authorization:'Bearer ' + session.token, 'Content-Type':'application/json'},
      body:JSON.stringify({id, fields, signatures, format:'png'}),
    });
    if (!response.ok) {
      const body = await response.json().catch(()=>null);
      throw new ApiError(response.status, apiErrorMessage(body,'Certificate request failed.'));
    }
    saveFile(await response.blob(), 'batch-preview.png');
  }
  return (
    <section className="panel space-y-3 p-4 text-sm">
      <h3 className="font-semibold">{manifest.released?'Issued certificates':'Generate for review'}</h3>
      <p role="status">{batch?.state==='running'?'Generating PDFs…':batch?.state==='ready'?'Generated':batch?.state==='failed'?'Generation failed':dirty?'Check the layout':manifest.rows.length?'Ready for generation':'No eligible participants'}</p>
      {dirty && <p>Save the layout to export your changes.</p>}
      {current && <button className="btn" disabled={busy}
        onClick={()=>void run(()=>proof(current.id))}>Preview server rendering (PNG)</button>}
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
                retryPoll(v=>v+1);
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
      {error && <p role="alert">{error}{' '}
        <button className="font-bold underline" disabled={busy} onClick={()=>{
          if (retryAction.current) void run(retryAction.current);
          else { setError(''); retryPoll(v=>v+1); }
        }}>Retry</button>
      </p>}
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
            }).catch(error => { throw new Error(certificateError(error)); });
            await refresh(next.id);
          }}
        />
      )}
    </section>
  );
}
