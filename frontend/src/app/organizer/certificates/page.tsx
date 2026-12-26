'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ImageUp, UploadCloud, Check } from 'lucide-react';
import { useDraft } from '@/lib/organizerState';
import {
  api,
  API_BASE,
  eventPath,
  fetchAuthBlob,
  messageOf,
  useConsole,
  type CertificateField as Field,
  type CertificateTemplate,
  type Hackathon,
} from '@/lib/api';
import { CERTIFICATE_FIELD_LABELS as labels } from '@/lib/certificate';
import { defaultCertificateFields, printWarning } from '@hackmate/shared/constants';
import ConfirmationDialog from '@/components/ConfirmationDialog';
import { Canvas } from './Canvas';
import { Properties } from './Properties';
import dynamic from 'next/dynamic';
import type { Manifest } from './Delivery';

const Delivery = dynamic(() => import('./Delivery').then(module => module.Delivery), {
  loading: () => <div className="hm-skeleton" role="status" aria-label="Loading certificate delivery" />,
});

async function rasterize(file: File) {
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) return file;
  const pdf = await import('pdfjs-dist');
  pdf.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString();
  const doc = await pdf.getDocument({ data: await file.arrayBuffer() }).promise;
  try {
    if (doc.numPages !== 1) throw new Error('Choose a single-page PDF.');
    const page = await doc.getPage(1);
    const viewport = page.getViewport({ scale: 300 / 72 });
    if (viewport.width * viewport.height > 40000000) throw new Error('PDF exceeds 40 megapixels at 300 DPI.');
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render PDF.'))), 'image/png'),
    );
    return new File([blob], file.name, { type: 'image/png' });
  } finally {
    await doc.destroy();
  }
}
function normalize(t?: CertificateTemplate | null): Field[] {
  if (!t) return [];
  return defaultCertificateFields(t.width).map(
    (f) => t.fields.find((v) => v.key === f.key) ?? { ...f, enabled: false },
  );
}
export default function CertificatesPage() {
  const { active } = useConsole();
  return active ? (
    <Studio key={active.id} event={active} />
  ) : (
    <Link href="/organizer/setup">Select or create an event in Setup &amp; Teams</Link>
  );
}

function Studio({ event }: { event: Hackathon }) {
  const { session, refreshEvents } = useConsole();
  const root = eventPath(event.id);
  const path = root + '/certificates';
  const template = event.certificateTemplate;
  const layoutVersion = useRef(template?.layoutVersion);
  const [fields, setFields] = useState<Field[]>(() => normalize(template));
  const [undo, setUndo] = useState<Field[][]>([]);
  const [redo, setRedo] = useState<Field[][]>([]);
  const dragging = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<Field['key']>('participantName');
  const [image, setImage] = useState('');
  const [manifest, setManifest] = useState<Manifest>();
  const [recipient, setRecipient] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [replace, setReplace] = useState<File>();
  const [remove, setRemove] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [version, bump] = useState(0);
  const draft = useDraft(
    event.id,
    { base: dirty ? JSON.stringify(template) : '', fields: dirty ? fields : null },
    (saved) => {
      if (template && saved.base === JSON.stringify(template) && saved.fields) {
        setFields(saved.fields);
        setDirty(true);
      }
    },
    'layout',
  );
  const requestId = useRef(0);
  async function refresh(id?: string) {
    const idAtStart = ++requestId.current;
    const next = await api<Manifest>(path);
    if (requestId.current !== idAtStart) return;
    setManifest(next);
    setRecipient((prev) => next.rows.find((r) => r.id === (id ?? prev))?.id ?? next.rows[0]?.id ?? '');
  }
  useEffect(() => {
    void refresh().catch((e) => setError(messageOf(e)));
  }, [path, event.certificatesReleased, event.requireEvaluation, event.requireNamedMember]);
  useEffect(() => {
    if (!template) return;
    const c = new AbortController();
    let url = '';
    setImage('');
    void fetchAuthBlob(root + '/certificate-template/image', session.token, c.signal)
      .then((blob) => {
        if (!c.signal.aborted) {
          url = URL.createObjectURL(blob);
          setImage(url);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(messageOf(e));
      });
    return () => {
      c.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [root, !!template, version, session.token]);
  async function run(action: () => Promise<void>) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  }
  function resetHistory() {
    setUndo([]);
    setRedo([]);
  }
  function moveHistory(back: boolean) {
    const source = back ? undo : redo;
    const next = source.at(-1);
    if (!next) return;
    (back ? setUndo : setRedo)(source.slice(0, -1));
    (back ? setRedo : setUndo)(stack => [...stack, fields]);
    setFields(next);
    if (!next.some(f => f.key === selected && f.enabled)) setSelected('participantName');
    setDirty(JSON.stringify(next) !== JSON.stringify(normalize(template)));
    setCheck(undefined);
    setNotice('');
    preview(undefined);
  }
  useEffect(() => {
    if (!dirty || draft.status === 'saved') return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, draft.status]);

  function edit(key: Field['key'], patch: Partial<Field>) {
    preview(undefined);
    setNotice('');
    setCheck(undefined);
    setDirty(true);
    if (!dragging.current) setUndo(stack => [...stack.slice(-39), fields]);
    setRedo([]);
    setFields((prev) => prev.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  }
  async function send(file: File, font = false, confirmation = '') {
    const result = await fetch(API_BASE + (font ? path + '/font' : root + '/certificate-template'), {
      method: 'POST',
      body: file,
      headers: {
        Authorization: 'Bearer ' + session.token,
        'Content-Type': font ? 'application/octet-stream' : file.type,
        'X-Template-Name': file.name.replace(/[^\x20-\x7e]/g, '_').slice(0, 255),
        'X-Upload-Key': encodeURIComponent(confirmation),
      },
    });
    const json = await result.json();
    if (!result.ok) throw new Error(json.error?.message ?? 'Upload failed.');
    return json.data;
  }
  async function upload(file: File, confirmation = '') {
    if (file.size > 32 * 1024 * 1024) throw new Error('Choose a file up to 32 MB.');
    const artwork = await rasterize(file);
    if (artwork.size > 32 * 1024 * 1024) throw new Error('Rendered artwork exceeds the 32 MB limit.');
    const saved: CertificateTemplate = await send(artwork, false, confirmation);
    preview(undefined);
    layoutVersion.current = saved.layoutVersion;
    resetHistory();
    setFields(normalize(saved));
    setDirty(false);
    setSelected('participantName');
    bump((v) => v + 1);
    await refreshEvents(event.id);
    await refresh();
  }
  function choose(file?: File) {
    if (!file || busy) return;
    if (template && (dirty || manifest?.issued)) setReplace(file);
    else void run(() => upload(file));
  }

  const [tab, setTab] = useState('Editor');
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!expanded) return;
    function restore(e: KeyboardEvent) {
      if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setExpanded(false);
    }
    document.addEventListener('keydown', restore);
    return () => document.removeEventListener('keydown', restore);
  }, [expanded]);
  const [suggestion, preview] = useState<Partial<Field>>();
  const [query, setQuery] = useState('');
  type Preflight = { missing: string[]; overflow: string[]; glyphReview?: string[] };
  const [check, setCheck] = useState<Preflight>();
  const [failure, setFailure] = useState('');
  const [retry, recheck] = useState(0);
  useEffect(() => {
    if (tab !== 'Generation & release' || !template || dirty || !manifest) return;
    const ctrl = new AbortController();
    setCheck(undefined);
    setFailure('');
    api<Preflight>(path + '/preflight', { signal: ctrl.signal })
      .then((result) => {
        if (!ctrl.signal.aborted) setCheck(result);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setFailure(messageOf(e));
      });
    return () => ctrl.abort();
  }, [tab, manifest, path, dirty, template, retry]);
  const [reissueLayout,setReissueLayout]=useState(false);
  async function saveLayout(confirmation?:string){
    const saved=await api<CertificateTemplate>(root+'/certificate-template/layout',{method:'PATCH',body:{fields,confirmation,layoutVersion:layoutVersion.current}});
    setDirty(false);
    layoutVersion.current = saved.layoutVersion;
    resetHistory();
    setFields(normalize(saved));
    setReissueLayout(false);
    await refreshEvents(event.id);
    await refresh();
    setNotice('Certificate layout saved.');
  }
  async function policy(patch: Partial<Hackathon>) {
    await api(root + '/certificate-release', {
      method: 'PATCH',
      body: {
        released: patch.certificatesReleased ?? event.certificatesReleased,
        requireNamedMember: patch.requireNamedMember ?? event.requireNamedMember,
        requireEvaluation: patch.requireEvaluation ?? event.requireEvaluation,
      },
    });
    await refreshEvents(event.id);
  }
  const rows = useMemo(()=>manifest?.rows ?? [],[manifest]);
  const teams = useMemo(()=>[...new Map(rows.map((r) => [r.teamId, r])).values()],[rows]);
  const current = rows.find((r) => r.id === recipient);
  const named = useMemo(()=>rows
    .filter((r) => r.name)
    .sort((a, b) => Array.from(a.name).length - Array.from(b.name).length),[rows]);
  const field = fields.find((f) => f.key === selected);

  const shown = useMemo(()=>rows.filter((row) =>
    (row.name + ' ' + row.team + ' ' + row.code).toLowerCase().includes(query.toLowerCase()),
  ),[rows,query]);
  const flags = manifest?.flags ?? [];
  const overflow = new Set(check?.overflow);
  const glyphReview = new Set(check?.glyphReview);
  const groups = [
    {
      label: 'Missing or invalid names',
      items: flags.filter((s) => / · (No registered names|Invalid participant name)$/.test(s)),
      route: 'setup',
      hint: 'Check roster names and team fallback eligibility.',
    },
    {
      label: 'Evaluation required',
      items: flags.filter((s) => s.endsWith(' · Evaluation required')),
      route: 'leaderboard',
      hint: 'Review coverage or change eligibility in Participants.',
    },
    {
      label: 'Excluded participants',
      items: flags.filter(
        (s) => !/ · (No registered names|Invalid participant name|Evaluation required)$/.test(s),
      ),
      route: 'setup',
      hint: 'Check attendance and participant eligibility.',
    },
    {
      label: 'Below minimum size',
      items: rows.filter((row) => overflow.has(row.id)).map((r) => r.team + ' · ' + r.name),
      hint: 'Enlarge the name box or adjust the minimum.',
    },
    {
      label: 'Check lettering',
      items: rows.filter(row => glyphReview.has(row.id)).map(r => r.team + ' · ' + r.name),
      hint: 'These names contain characters outside the bundled font range. Check the PDF preview or upload a font that supports them.',
    },
    {
      label: 'Missing typeface',
      items: check?.missing ?? [],
      hint: 'Upload the custom font or select a bundled family.',
    },
  ];
  const blocked = dirty || !check || !!check.missing.length || !rows.length;
  const source = (
    <section className="hm-preview-source grid gap-3 text-sm sm:grid-cols-2">
      {current ? (
        <>
          <label className="block">
            Preview team
            <select
              value={current.teamId}
              onChange={(e) => setRecipient(rows.find((r) => r.teamId === e.target.value)!.id)}
            >
              {teams.map((r) => (
                <option key={r.teamId} value={r.teamId}>
                  {r.team}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            Team Member
            <select
              value={current.name}
              onChange={(e) =>
                setRecipient(rows.find((r) => r.teamId === current.teamId && r.name === e.target.value)!.id)
              }
            >
              {rows
                .filter((r) => r.teamId === current.teamId)
                .map((r) => (
                  <option key={r.id} value={r.name}>
                    {r.name || 'Team only'}
                  </option>
                ))}
            </select>
          </label>
          {!!named.length && (
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <button className="btn flex-1" onClick={() => setRecipient(named[0]!.id)}>
                Shortest Name
              </button>
              <button className="btn flex-1" onClick={() => setRecipient(named[named.length - 1]!.id)}>
                Longest Name
              </button>
            </div>
          )}
        </>
      ) : (
        <Link href="/organizer/setup">Check the eligible roster in Setup &amp; Teams</Link>
      )}
    </section>
  );
  const artwork=(
        <section className="hm-artwork panel flex flex-wrap items-center gap-2 p-3">
          {template && image && (
            <img
              className="h-14 w-20 rounded border border-outline bg-white object-contain"
              alt=""
              src={image}
            />
          )}
          <div className="min-w-0 flex-1 basis-56 text-xs">
            {template ? (
              <>
                <p className="font-semibold text-[#111111]">
                  {template.originalName} · {template.width}×{template.height} px
                </p>
                <p className="mt-1 text-[#57534E]">
                  {template.contentType.slice(6).toUpperCase()} ·{' '}
                  {template.width === template.height
                    ? 'Square'
                    : template.width > template.height
                      ? 'Landscape'
                      : 'Portrait'}{' '}
                  ·{' '}
                  {printWarning(template.width, template.height)
                    ? 'Low resolution. Upscaling cannot restore missing detail.'
                    : 'Standard print resolution'}
                </p>
              </>
            ) : (
              <>
                <h2 className="font-display text-lg">1 · Upload a blank certificate template</h2>
                <p className="mt-1 text-xs text-secondary">
                  PNG, JPEG or single-page PDF · Up to 32 MB · PDFs import at 300 DPI
                </p>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              aria-label="Certificate artwork"
              className="sr-only"
              type="file"
              accept="image/png,image/jpeg,application/pdf"
              onChange={(e) => {
                choose(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <button disabled={busy} className="btn" onClick={() => input.current?.click()}>
              <ImageUp size={16} />
              {template ? 'Replace Template' : 'Upload template'}
            </button>
            {template && (
              <button disabled={busy} className="btn" onClick={() => setRemove(true)}>
                Delete
              </button>
            )}
          </div>
        </section>
  );
  return (
    <div className="hm-studio space-y-4 bg-[#FAF9F5] text-[#111111]" data-expanded={expanded && !!template && tab === 'Editor'}>
      {template && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="hm-segment">
            {['Editor', 'Participants', 'Generation & release'].map((t) => (
              <button
                key={t}
                aria-pressed={t === tab}
                onClick={() => {
                  setCheck(undefined);
                  setExpanded(false);
                  setTab(t);
                  setQuery('');
                  preview(undefined);
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <span className="text-xs text-secondary">
            {manifest
              ? 'Eligible · ' + teams.length +
                ' teams · ' +
                named.length +
                ' member certificates' +
                (rows.length > named.length ? ' · ' + (rows.length - named.length) + ' team fallbacks' : '')
              : 'Checking eligibility…'}
          </span>
          {tab === 'Editor' && (
            <button type="button" className="btn expand-editor" aria-expanded={expanded}
              onClick={() => setExpanded(value => !value)}>
              {expanded ? 'Exit full view' : 'Expand editor'}
            </button>
          )}
        </div>
      )}
      {(!template || (tab==='Editor' && !image)) && (
        artwork
      )}
      {reissueLayout && <ConfirmationDialog title="Save and reissue" exact={event.name}
        description="This layout replaces issued certificates. Existing verification links will stop working and participants will receive new IDs."
        close={()=>setReissueLayout(false)} confirm={({confirmation})=>saveLayout(confirmation)}/>}
      {replace && (
        <ConfirmationDialog
          title={manifest?.issued?'Replace and reissue':'Replace template'}
          exact={event.name}
          close={() => setReplace(undefined)}
          description={manifest?.issued?'Replacing the artwork resets the layout and invalidates old verification links. Released certificates will be reissued with new IDs.':'Replacing this artwork discards unsaved layout changes.'}
          confirm={({ confirmation }) => upload(replace, confirmation)}
        />
      )}
      {remove && (
        <ConfirmationDialog
          title="Delete template"
          exact={event.name}
          close={() => setRemove(false)}
          description="Downloads and existing verification links will stop working."
          confirm={async () => {
            await api(root + '/certificate-template', { method: 'DELETE' });
            setDirty(false);
            setFields([]);
            await refreshEvents(event.id);
            await refresh();
          }}
        />
      )}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {!template ? (
        <button
          className="panel flex w-full flex-col items-center gap-3 border-dashed py-20"
          disabled={busy}
          onClick={() => input.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            choose(e.dataTransfer.files[0]);
          }}
        >
          <UploadCloud size={38} />
          {busy ? 'Importing artwork…' : 'Drop your blank certificate here or browse'}
        </button>
      ) : (
        <>
          {tab === 'Editor' ? (
            <fieldset
              disabled={busy}
              className="hm-editor grid min-w-0 items-start gap-3 lg:grid-cols-[minmax(0,1fr)_300px]"
            >
              <div className="min-w-0 space-y-3">
                <section className="hm-desk panel p-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <div role="status" className="mr-auto text-xs text-secondary">
                      {busy ? 'Saving…' : dirty ? 'Unsaved layout · draft ' : manifest?.layoutSaved ? 'Layout saved' : 'Template uploaded · Default layout'}
                      {dirty &&
                        (draft.status === 'failed' ? (
                          <button onClick={draft.retry}>Not saved — retry</button>
                        ) : draft.status === 'conflict' ? (
                          'Draft changed on another device'
                        ) : draft.status === 'saved' ? (
                          'saved'
                        ) : (
                          'saving…'
                        ))}
                      {dirty && <p>Save the layout to apply edits to downloads.</p>}
                    </div>
                    <button className="btn text-xs" disabled={!undo.length || !!suggestion} onClick={() => moveHistory(true)}>Undo</button>
                    <button className="btn text-xs" disabled={!redo.length || !!suggestion} onClick={() => moveHistory(false)}>Redo</button>
                    <button
                      className="btn-primary"
                      disabled={!!suggestion || busy || draft.status === 'conflict'}
                      onClick={() => manifest?.issued ? setReissueLayout(true) : void run(()=>saveLayout())}
                    >
                      <Check size={16} /> Save Certificate Layout
                    </button>
                  </div>

                  {suggestion && (
                    <p className="mt-2 text-xs">
                      Style preview only · Apply or cancel in Suggested Text Style.
                    </p>
                  )}
                  {field && (
                    <Canvas
                      path={path}
                      token={session.token}
                      id={recipient}
                      name={current?.name ?? ''}
                      fields={
                        suggestion
                          ? fields.map((f) => (f.key === selected ? { ...f, ...suggestion } : f))
                          : fields
                      }
                      template={template}
                      image={image}
                      selected={field}
                      select={(key) => {
                        preview(undefined);
                        setSelected(key);
                      }}
                      edit={edit}
                    dragState={(moving) => { dragging.current = moving; }}
                    />
                  )}

                  <p className="mb-3 text-xs text-muted">
                    Drag to move · Resize from the corner · Arrow keys for precise changes
                  </p>
                </section>
              </div>
              <aside className="hm-inspector neo-card-flat min-w-0 space-y-3" aria-label="Certificate settings" tabIndex={0}>
                {image && artwork}
                <button type="button" className="btn-primary w-full" onClick={()=>{setCheck(undefined);preview(undefined);setQuery('');setTab('Generation & release')}}>Generation &amp; release →</button>
                <div className="panel p-3">{source}</div>
                {field && (
                  <Properties
                    key={field.key + version}
                    path={path}
                    suggestion={suggestion}
                    preview={preview}
                    image={image}
                    height={template.height}
                    field={field}
                    edit={(patch) => edit(field.key, patch)}
                    font={manifest?.font}
                    upload={(file) =>
                      void run(async () => {
                        await send(file, true);
                        await refresh();
                        edit(field.key, { fontFamily: 'Custom', fontWeight: '400', italic:false });
                      })
                    }
                  />
                )}
                <details className="panel p-4 text-xs">
                  <summary className="cursor-pointer text-sm font-semibold">
                    Advanced Fields (Optional)
                  </summary>
                  {fields.map((f) => (
                    <div className="mt-2 flex items-center gap-2" key={f.key}>
                      <input
                        aria-label={labels[f.key]}
                        type="checkbox"
                        checked={f.enabled}
                        onChange={(e) => {
                          edit(f.key, { enabled: e.target.checked });
                          setSelected(f.key);
                        }}
                      />
                      <button
                        className={
                          'flex-1 py-1 text-left ' +
                          (selected === f.key ? 'font-bold text-[#111111]' : 'text-[#57534E]')
                        }
                        onClick={() => {
                          preview(undefined);
                          setSelected(f.key);
                        }}
                      >
                        {labels[f.key]}
                      </button>
                    </div>
                  ))}
                </details>
              </aside>
            </fieldset>
          ) : tab === 'Participants' ? (
            <section className="panel space-y-4 p-4 text-sm">
              <h2 className="font-semibold">Eligibility &amp; roster</h2>
              <fieldset disabled={busy} className="flex flex-wrap gap-4">
                <label>
                  <input
                    type="checkbox"
                    checked={event.requireNamedMember}
                    onChange={(e) => void run(() => policy({ requireNamedMember: e.target.checked }))}
                  />{' '}
                  Named participants only
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={event.requireEvaluation}
                    onChange={(e) => void run(() => policy({ requireEvaluation: e.target.checked }))}
                  />{' '}
                  Require an evaluated team
                </label>
              </fieldset>
              <p className="text-secondary">
                Absent, withdrawn and ineligible members are excluded. Changes apply immediately, including to
                released certificates.
              </p>
              <Link className="btn" href="/organizer/setup">
                Review missing names and edit roster
              </Link>
              <input
                type="search"
                aria-label="Search participants"
                placeholder="Find a participant or team"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <p>
                {shown.length} eligible records · {flags.length} roster issues in Generation &amp; release
              </p>
              {shown.map((row) => (
                <div key={row.id} className="flex flex-wrap items-center gap-3 border-t border-outline pt-2">
                  <span className="min-w-0 flex-1 break-words">
                    {row.name || 'Team fallback'} · {row.team}
                  </span>
                  <button
                    className="btn"
                    onClick={() => {
                      window.scrollTo({top:0});
                      setRecipient(row.id);
                      setTab('Editor');
                    }}
                  >
                    Preview
                  </button>
                  {manifest?.released && row.name && (
                    <button
                      className="btn"
                      onClick={() => {
                        window.scrollTo({top:0});
                      setRecipient(row.id);
                        setQuery('');
                        setTab('Generation & release');
                      }}
                    >
                      Correct &amp; reissue
                    </button>
                  )}
                </div>
              ))}
            </section>
          ) : (
            <div className="space-y-3">
              <section className="panel space-y-3 p-4 text-sm">
                <h2 className="font-semibold">
                  {manifest?.layoutSaved?'Layout configured':'Template uploaded · default layout'} · {manifest?.released ? 'Released' : 'Not released'}
                </h2>
                {dirty ? (
                  <button className="btn" onClick={() => setTab('Editor')}>
                    Return to editor and save your layout
                  </button>
                ) : failure ? (
                  <button className="btn" onClick={() => recheck((n) => n + 1)}>
                    {failure} · Retry
                  </button>
                ) : !check ? (
                  <p role="status">Measuring names…</p>
                ) : (
                  <p>
                    {rows.length} eligible · {check.overflow.length} below minimum · {check.missing.length}{' '}
                    missing fonts
                  </p>
                )}
                {!rows.length && (
                  <button className="btn" onClick={() => setTab('Participants')}>
                    Review participant eligibility
                  </button>
                )}
                {flags.length > 0 || glyphReview.size || check?.overflow.length || check?.missing.length ? (
                  <input
                    type="search"
                    aria-label="Filter issues"
                    placeholder="Filter affected teams or names"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                ) : null}
                {groups
                  .filter((g) => g.items.length)
                  .map((g) => (
                    <details key={g.label} className="border-t border-outline pt-2">
                      <summary>
                        {g.label} · {g.items.length} ·{' '}
                        {g.label === 'Missing typeface' ? 'Blocking' : g.route ? 'Roster' : 'Warning'}
                      </summary>
                      <p className="my-2 text-secondary">{g.hint}</p>
                      {g.route ? (
                        <Link className="underline" href={'/organizer/' + g.route}>
                          Review {g.route}
                        </Link>
                      ) : (
                        <button className="btn" onClick={() => setTab('Editor')}>
                          Edit layout
                        </button>
                      )}
                      <ul>
                        {g.items
                          .filter((x) => x.toLowerCase().includes(query.toLowerCase()))
                          .map((item, i) => (
                            <li className="mt-2 break-words" key={i}>
                              {item}
                            </li>
                          ))}
                      </ul>
                    </details>
                  ))}
                {event.status === 'published' ? (
                  <button
                    className="btn-primary"
                    disabled={busy || (!manifest?.released && blocked)}
                    onClick={() => void run(() => policy({ certificatesReleased: !manifest?.released }))}
                  >
                    {manifest?.released ? 'Pause certificate access' : 'Release certificates'}
                  </button>
                ) : (
                  <Link className="underline" href="/organizer/leaderboard#publication">
                    Publish results to enable release
                  </Link>
                )}
                <p className="text-secondary">
                  {manifest?.released ? 'Teams can download their issued certificates. Pausing also suspends public verification.' : 'Review a PDF ZIP before release. Releasing enables team downloads and public verification.'}
                </p>
              </section>
              {manifest?.released && <section className="panel p-4">{source}</section>}
              {event.status==='published' && manifest && (
                <Delivery
                  path={path}
                  manifest={manifest}
                  current={current}
                  dirty={dirty || !!check?.missing.length}
                  refresh={refresh}
                />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
