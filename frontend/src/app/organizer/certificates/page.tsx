'use client';
import { notify } from '@/lib/feedback';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ImageUp, UploadCloud, Check } from 'lucide-react';
import { useDraft } from '@/lib/organizerState';
import {
  api,
  API_BASE,
  ApiError,
  checkSession,
  eventPath,
  logout,
  apiErrorMessage,
  messageOf,
  useConsole,
  type CertificateField as Field,
  type CertificateTemplate,
  type Hackathon,
} from '@/lib/api';
import { CERTIFICATE_FIELD_LABELS as labels } from '@/lib/certificate';
import { defaultCertificateFields, printWarning } from '@hackmate/shared/constants';
import { asset } from '@/lib/certificateRenderer';
import { certificateError } from '@/lib/certificateAssets';
import { signatureKeys, type Signature, type SignatureKey } from '@hackmate/shared/certificateLayout';
import { Canvas, TestDownloads } from './Canvas';
import dynamic from 'next/dynamic';
import type { Manifest } from './Delivery';

const Signatures = dynamic(() => import('./Signatures').then(m=>m.Signatures), {ssr:false});
const ConfirmationDialog = dynamic(() => import('@/components/ConfirmationDialog'), { ssr: false });
const Properties = dynamic(() => import('./Properties').then(m => m.Properties), {
  ssr: false,
  loading: () => <div className="hm-skeleton" role="status" aria-label="Loading field properties" />,
});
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
    (f) => ({ ...f, ...(Array.isArray(t.fields) ? t.fields.find(v => v?.key === f.key) : undefined) }),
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

type Layout = { fields:Field[]; signatures: Signature[] };
type LayerKey = Field['key'] | SignatureKey;

function Studio({ event }: { event: Hackathon }) {
  const { session, refreshEvents } = useConsole();
  const root = eventPath(event.id);
  const path = root + '/certificates';
  // The event list only includes hasCertificateTemplate. The certificate manifest owns the layout.
  const [template, setTemplate] = useState(event.certificateTemplate);
  const layoutVersion = useRef(template?.layoutVersion);
  const [fields, setFields] = useState<Field[]>(() => normalize(template));
  const [signatures, setSignatures] = useState<Signature[]>(()=>template?.signatures ?? []);
  const [processingInk, setProcessingInk] = useState(false);
  // Omit unchanged PNGs on text-only edits. An explicit empty list removes the saved signatures.
  const changedInk = signatures === template?.signatures || (!signatures.length && !template?.signatures?.length)
    ? undefined : signatures;
  const [undo, setUndo] = useState<Layout[]>([]);
  const [redo, setRedo] = useState<Layout[]>([]);
  const dragging = useRef(false);
  const [dirty, setDirty] = useState(false);
  const [selected, setSelected] = useState<LayerKey>('participantName');
  const [image, setImage] = useState('');
  const [manifest, setManifest] = useState<Manifest>();
  const [fontInfo, setFontInfo] = useState({ name:'', revision:'' });
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [rosterError, setRosterError] = useState('');
  const [artError, setArtError] = useState('');
  const [recipient, setRecipient] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [replace, setReplace] = useState<File>();
  const [remove, setRemove] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [version, bump] = useState(0);
  const base = template?.signatures?.length ? template.layoutVersion : JSON.stringify(template);
  const draft = useDraft(
    template ? event.id : '',
    { base: dirty ? base : '', fields: dirty ? fields : null, signatures:dirty ? changedInk : null },
    (saved) => {
      if (!dirty && template && saved.base === base && Array.isArray(saved.fields)) {
        setFields(normalize({...template,fields:saved.fields}));
        setSignatures(saved.signatures ?? template.signatures ?? []);
        setDirty(true);
      }
    },
    'layout',
  );
  const request = useRef<AbortController | null>(null);
  async function refresh(id?: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setRosterError('');
    setCheck(undefined);
    setFailure('');
    setManifest(undefined);
    setDeliveryOpen(false);
    setNotice('');
    try {
      const next = await api<Manifest>(path, { signal: controller.signal, retries: 0, timeout: 20000 });
      if (controller.signal.aborted) return;
      if (!Array.isArray(next?.rows)) throw new Error('The certificate roster is unavailable. Check the API deployment.');
      next.rows = next.rows.filter(r=>r?.id && typeof r.name==='string' && r.name.trim() && typeof r.team==='string');
      next.flags = Array.isArray(next.flags) ? next.flags.filter(f=>typeof f==='string') : [];
      next.teams = Array.isArray(next.teams) ? next.teams.filter(t=>t?.id && typeof t.name==='string').map(t=>({
        ...t,members:Array.isArray(t.members)?t.members.filter(n=>typeof n==='string'):[],
      })) : [];
      if (next.config !== undefined && !dirty &&
          (!!next.config !== !!template || next.config?.layoutVersion !== layoutVersion.current)) {
        if (template && next.config) bump(v=>v+1);
        layoutVersion.current = next.config?.layoutVersion;
        setTemplate(next.config);
        setSignatures(next.config?.signatures ?? []);
        setFields(normalize(next.config));
        resetHistory();
      }
      setFontInfo({name:next.font ?? '', revision:next.fontVersion ?? next.font ?? ''});
      setManifest(next);
      setRecipient((prev) => next.rows.find((r) => r.id === (id ?? prev))?.id ?? next.rows[0]?.id ?? '');
    } catch (error) {
      if (!controller.signal.aborted) setRosterError(certificateError(error));
    }
  }
  useEffect(() => {
    void refresh();
    return () => request.current?.abort();
  }, [path, event.certificatesReleased, event.requireEvaluation, event.requireNamedMember]);
  useEffect(() => {
    setArtError('');
    setImage('');
    if (!template) return;
    const c = new AbortController();
    let url = '';
    void asset(root + '/certificate-template/image', session.token, c.signal).then(r=>r.blob())
      .then((blob) => {
        if (!c.signal.aborted) {
          url = URL.createObjectURL(blob);
          setImage(url);
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) { if (e?.status===401) logout(); else setArtError(messageOf(e)); }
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
      setError(certificateError(e));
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
    (back ? setRedo : setUndo)(stack => [...stack, {fields,signatures}]);
    setFields(next.fields);
    setSignatures(next.signatures);
    if (![...next.fields,...next.signatures].some(f => f.key === selected && f.enabled)) setSelected('participantName');
    setDirty(JSON.stringify(next) !== JSON.stringify({fields:normalize(template), signatures:template?.signatures ?? []}));
    setCheck(undefined);
    setNotice('');
  }
  useEffect(() => {
    if (!dirty || draft.status === 'saved') return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty, draft.status]);

  function beginEdit() {
    setNotice('');
    setCheck(undefined);
    setDirty(true);
    if (!dragging.current) setUndo(stack => [...stack.slice(-39), {fields,signatures}]);
    setRedo([]);
  }
  function updateSignature(key:SignatureKey, slot?:Signature) {
    beginEdit();
    setSelected(slot ? key : 'participantName');
    setSignatures(prev=>signatureKeys.flatMap(k=>{
      const item = k===key ? slot : prev.find(s=>s.key===k);
      return item ? [item] : [];
    }));
  }
  function edit(key: LayerKey, patch: Partial<Field>) {
    const slot=signatures.find(s=>s.key===key);
    if (slot) {
      updateSignature(slot.key,{...slot,...patch,key:slot.key});
      return;
    }
    beginEdit();
    setFields((prev) => prev.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  }
  async function send(file: File, font = false, confirmation = '') {
    const result = await fetch(API_BASE + (font ? path + '/font' : root + '/certificate-template'), {
      method: 'POST',
      body: file, signal: AbortSignal.timeout(90000),
      headers: {
        Authorization: 'Bearer ' + session.token,
        'Content-Type': font ? 'application/octet-stream' : file.type,
        'X-Template-Name': file.name.replace(/[^\x20-\x7e]/g, '_').slice(0, 255),
        'X-Upload-Key': encodeURIComponent(confirmation),
      },
    });
    checkSession(result, session.token);
    const json = await result.json().catch(()=>({error:{message:'Upload failed. Check your connection and retry.'}}));
    if (!result.ok || !json?.success) throw new ApiError(result.status, apiErrorMessage(json, 'Upload failed.'));
    notify(font ? 'Typeface saved.' : 'Certificate template saved.');
    return json.data;
  }
  async function upload(file: File, confirmation = '') {
    if (file.size > 5 * 1024 * 1024) throw new Error('Choose a file up to 5 MB.');
    const artwork = await rasterize(file);
    if (artwork.size > 32 * 1024 * 1024) throw new Error('Rendered artwork exceeds the 32 MB limit.');
    const saved: CertificateTemplate = await send(artwork, false, confirmation);
    layoutVersion.current = saved.layoutVersion;
    setTemplate(saved);
    setSignatures([]);
    resetHistory();
    setFields(normalize(saved));
    setDirty(false);
    setSelected('participantName');
    bump((v) => v + 1);
    await Promise.all([refresh(), refreshEvents(event.id)]);
  }
  async function uploadFont(file: File, key: Field['key']) {
    if (!/\.(ttf|otf|woff2)$/i.test(file.name) || !file.size || file.size > 5 * 1024 * 1024)
      throw new Error('Choose a TTF, OTF or WOFF2 font up to 5 MB.');
    await send(file, true);
    await refresh();
    edit(key, { fontFamily: 'Custom' });
  }
  function choose(file?: File) {
    if (!file || busy) return;
    if (template && (dirty || manifest?.issued)) setReplace(file);
    else void run(() => upload(file));
  }

  type Preflight = { missing: string[]; overflow: string[]; glyphReview?: string[] };
  const [check, setCheck] = useState<Preflight>();
  const [failure, setFailure] = useState('');
  useEffect(() => {
    setFailure('');
    if (!template || dirty || !manifest) return;
    const ctrl = new AbortController();
    setCheck(undefined);
    api<Preflight>(path + '/preflight', { signal: ctrl.signal, retries: 0, timeout: 30000 })
      .then((result) => {
        if (!Array.isArray(result?.missing) || result.missing.some(k=>typeof k!=='string') || !Array.isArray(result.overflow) || result.overflow.some(id=>typeof id!=='string')) throw new Error('Could not verify this layout.');
        if (!ctrl.signal.aborted) setCheck(result);
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setFailure(certificateError(e));
      });
    return () => ctrl.abort();
  }, [manifest, path, dirty, template?.layoutVersion]);
  const [reissueLayout,setReissueLayout]=useState(false);
  async function saveLayout(confirmation?:string){
    const saved=await api<CertificateTemplate>(root+'/certificate-template/layout',{
      successToast:'Certificate layout saved.',method:'PATCH',
      body:{fields,signatures:changedInk,confirmation,layoutVersion:layoutVersion.current},
    });
    setTemplate(signatures.length ? {...saved,signatures} : saved);
    setDirty(false);
    layoutVersion.current = saved.layoutVersion;
    resetHistory();
    setFields(normalize(saved));
    setReissueLayout(false);
    await Promise.all([refresh(), refreshEvents(event.id)]);
    setNotice('Certificate layout saved.');
  }
  async function policy(patch: Partial<Hackathon>) {
    const result = await api<{released:boolean}>(root + '/certificate-release', {
      method: 'PATCH',
      body: {
        released: patch.certificatesReleased ?? event.certificatesReleased,
        requireNamedMember: patch.requireNamedMember ?? event.requireNamedMember,
        requireEvaluation: patch.requireEvaluation ?? event.requireEvaluation,
      },
    }).catch(error => {
      notify('Could not update certificate settings.', 'error');
      throw error;
    });
    if (patch.certificatesReleased === true && result.released) notify('Certificates released.', 'success', true);
    else if (patch.certificatesReleased === false && !result.released) notify('Certificate access withdrawn.', 'info');
    else notify('Certificate settings saved.');
    await Promise.all([refresh(), refreshEvents(event.id)]);
  }
  const rows = manifest?.rows ?? [];
  const current = rows.find(row=>row.id===recipient) ?? rows[0];
  const index = current ? rows.indexOf(current) : -1;
  const longest = rows.reduce<typeof current>((best, row) =>
    !best || row.name.length > best.name.length ? row : best, undefined);
  const revision = fontInfo.revision;
  const field = fields.find(f=>f.key===selected);
  const layer = field ?? signatures.find(s=>s.key===selected) ?? fields[0];
  const released = manifest?.released ?? !!event.certificatesReleased;
  const teams = manifest?.teams?.length ?? new Set(rows.map(row=>row.teamId)).size;
  const missingNames = manifest?.missingMembers ?? manifest?.teams?.filter(t=>!t.members.length).length ?? 0;
  const hasName = fields.some(f=>f.enabled && f.key==='participantName');
  const blocked = !template || !manifest || dirty || !rows.length || !check || !!check.missing.length ||
    !hasName || !!failure || !!artError || event.status!=='published';
  const card = 'min-w-0 rounded-xl border-2 border-[#111111] bg-card shadow-[4px_4px_0px_#111111]';
  const button = 'inline-flex items-center justify-center gap-2 rounded-lg border-2 border-[#111111] px-3 py-2 text-xs font-extrabold shadow-[2px_2px_0_#111111] disabled:opacity-50';
  const reset = () => {
    const defaults = defaultCertificateFields(template?.width);
    setUndo(prev=>[...prev.slice(-39),{fields,signatures}]);
    setSignatures(prev=>prev.map(s=>({...s,xPercent:s.key==='signature1'?27:73,yPercent:82})));
    setRedo([]); setDirty(true); setCheck(undefined);
    setFields(fields.map(f=>{
      const original=defaults.find(d=>d.key===f.key);
      return original ? {...f,xPercent:original.xPercent,yPercent:original.yPercent} : f;
    }));
  };
  const problem = rosterError || failure || artError || error;
  const reload = () => void run(async () => {
    if (artError) bump(v=>v+1);
    await refresh();
  });
  return (
    <div className="mx-auto grid max-w-[1440px] grid-cols-1 items-start gap-6 bg-surface px-4 py-5 font-sans tabular-nums text-[#111111] lg:grid-cols-[1fr_360px] lg:px-6" style={{fontFeatureSettings:'"zero" 0'}}>
      <section className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><p className="text-[11px] font-bold uppercase tracking-widest text-[#57534E]">05 / Awards &amp; Certs</p>
            <h1 className="text-2xl font-extrabold tracking-tight">Certificate Studio</h1></div>
          {template && <div className="flex gap-2">
            <button className={button+' bg-card'} disabled={!undo.length||busy} onClick={()=>moveHistory(true)}>Undo</button>
            <button className={button+' bg-card'} disabled={!redo.length||busy} onClick={()=>moveHistory(false)}>Redo</button>
          </div>}
        </div>
        {problem && <div role="alert" className={card+' flex items-center justify-between gap-2 p-3 text-sm'}>
          <span>{problem}</span><button className={button} disabled={busy} onClick={reload}>Retry</button></div>}
        {notice && <p role="status" className="text-sm font-bold text-[#15803D]">{notice}</p>}
        <input ref={input} type="file" className="hidden" aria-label="Upload certificate template" accept="image/png,image/jpeg,image/webp,application/pdf"
          onChange={e=>{choose(e.target.files?.[0]);e.target.value='';}}/>
        <div className={card+' overflow-hidden'} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();choose(e.dataTransfer.files[0]);}}>
          <div className="flex flex-wrap items-end gap-3 border-b-2 border-[#111111] p-4">
            <label className="min-w-0 flex-1 basis-56 text-xs font-bold">Preview as
              <select className="mt-1 block w-full truncate rounded-lg border-2 border-[#111111] bg-card p-2 text-sm"
                value={current?.id ?? ''} disabled={!rows.length} onChange={e=>setRecipient(e.target.value)}>
                {!rows.length && <option value="">{rosterError?'Roster unavailable':manifest?'No eligible named participants':'Loading roster…'}</option>}
                {rows.map(row=><option value={row.id} key={row.id}>{row.team} — {row.name}</option>)}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={index<=0} onClick={()=>setRecipient(rows[index-1]!.id)}>◀ Prev</button>
              <button className={button} disabled={index<0 || index>=rows.length-1} onClick={()=>setRecipient(rows[index+1]!.id)}>Next ▶</button>
              <button className={button} disabled={!longest} onClick={()=>longest && setRecipient(longest.id)}>Longest Name</button>
            </div>
            <button className={button+' min-h-10 bg-[#F15A14]'} disabled={busy} onClick={()=>input.current?.click()}>
              <ImageUp size={16}/>{template?'Replace Template':'Upload Template'}</button>
          </div>
          {!template && event.hasCertificateTemplate && !manifest
            ? <p className="p-5 text-sm">{rosterError?'Saved layout unavailable. Retry to load the template.':'Loading saved layout…'}</p>
            : !template ? <><button className="m-5 flex min-h-72 w-[calc(100%-2.5rem)] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#111111] bg-raised p-6 text-center"
              disabled={busy} onClick={()=>input.current?.click()}>
            <UploadCloud size={36}/><strong className="text-lg">{busy?'Uploading…':'Drop certificate artwork here'}</strong>
            <span className="text-sm text-[#57534E]">PNG, JPEG, WebP or a single-page PDF · up to 5 MB</span></button>
              <TestDownloads/></>
            : layer ? <Canvas path={path} token={session.token} recipient={current} eventName={event.name}
              revision={revision} fields={fields} signatures={signatures} template={template} image={image} selected={layer}
              select={setSelected} edit={edit} reset={reset} dragState={moving=>{dragging.current=moving;}}/>
            : <p className="p-6 text-sm">Artwork unavailable.</p>}
        </div>
        {template && <div className="flex flex-wrap items-center gap-3 text-xs text-[#57534E]">
          <span className="min-w-0 truncate">{template.originalName} · {template.width} × {template.height} px</span>
          {printWarning(template.width,template.height) && <span>Low resolution for print</span>}
          <button className="ml-auto font-bold underline" onClick={()=>setRemove(true)}>Delete template</button>
        </div>}
        {manifest && <details className={card+' p-4 text-sm'}>
          <summary className="cursor-pointer font-bold">Roster &amp; eligibility · {missingNames} teams missing names</summary>
          <div className="my-3 max-h-60 space-y-2 overflow-auto">
            {manifest.teams?.map(t=><p key={t.id}><strong>{t.name}</strong> · {t.members.join(', ') || 'No names recorded'}</p>)}
            {manifest.flags.map((flag,i)=><p key={i} className="text-[#57534E]">{flag}</p>)}
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" disabled={busy||!template} checked={!!event.requireEvaluation}
            onChange={e=>void run(()=>policy({requireEvaluation:e.target.checked}))}/> Require an evaluation</label>
        </details>}
        {manifest && template && <details className={card+' p-4 text-sm'} onToggle={e=>setDeliveryOpen(e.currentTarget.open)}>
          <summary className="cursor-pointer font-bold">Batch downloads &amp; reissue</summary>
          {deliveryOpen && <Delivery signatures={signatures} fields={fields} path={path} manifest={manifest} current={current} dirty={dirty} refresh={refresh}/> }
        </details>}
      </section>
      <aside className="min-w-0 space-y-5 lg:sticky lg:top-4">
        <section className={card+' space-y-3 p-4'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-extrabold">Finalize &amp; Release</h2>
            <span className={'rounded-full border border-[#111111] px-2 py-1 text-[10px] font-bold '+(released?'bg-[#F0FDF4] text-[#15803D]':'bg-raised')}>
              {released?'RELEASED TO TEAMS':'DRAFT'}</span>
          </div>
          {manifest ? <div className="space-y-1 text-sm font-semibold" aria-live="polite">
            <p>{rows.length} eligible participants · {teams} teams</p>
            <p>{missingNames} teams missing names</p>
            <p>{!template ? 'Upload a template to check text fit.' : dirty ? 'Save to check text fit.' :
              failure ? 'Preflight unavailable.' : check ? check.overflow.length+' overflow warnings' : 'Checking text fit…'}</p>
          </div> : <p className="text-sm font-semibold">{rosterError?'Eligibility unavailable.':'Loading eligibility…'}</p>}
          <button className={button+' w-full bg-[#F15A14]'} disabled={!template||busy||processingInk||!manifest||(!dirty&&!!manifest?.layoutSaved)}
            onClick={()=>manifest?.issued ? setReissueLayout(true) : void run(()=>saveLayout())}><Check size={15}/>Save Layout</button>
          <button className={button+' min-h-11 w-full '+(released?'bg-card':'bg-[#15803D] text-white')}
            disabled={busy||processingInk||(!released && blocked)} onClick={()=>void run(()=>policy({certificatesReleased:!released}))}>
            {released?'Released · Unrelease':'Finalize & Release Certificates'}</button>
          <div className="space-y-1 text-xs leading-5 text-[#57534E]">
            {!released && event.status!=='published' && <Link className="block font-bold underline" href="/organizer/leaderboard">Publish results in 04 Ranking before release →</Link>}
            {!rows.length && manifest && <Link href="/organizer/setup" className="block underline">Add participant names to the roster →</Link>}
            {template && !hasName && <p>Enable Participant Name to release individual certificates.</p>}
            {dirty && <p>Save your layout to apply these changes. {draft.status==='saved'?'Draft backed up.':''}</p>}
            {!!check?.missing.length && <p>Upload the missing custom font or select another typeface.</p>}
            {!!check?.overflow.length && <p>{check.overflow.length} names need smaller text to fit. Review the preview before release.</p>}
            {!!check?.glyphReview?.length && <p>Review special characters in {check.glyphReview.length} names.</p>}
          </div>
        </section>
        <section className={card+' space-y-3 p-4'}>
          <h2 className="font-extrabold">Fields &amp; Text Formatting</h2>
          {!template && <p className="text-sm text-[#57534E]">Upload artwork to place names and awards.</p>}
          <fieldset disabled={busy || processingInk} className="min-w-0 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {fields.map(f=><div key={f.key} className={'inline-flex items-center gap-1.5 rounded-full border-2 border-[#111111] px-2.5 py-1 text-xs font-bold '+(selected===f.key?'bg-[#F15A14]':'bg-card')}>
                <input type="checkbox" aria-label={labels[f.key]} className="accent-[#111111]" checked={f.enabled}
                  onChange={e=>{setSelected(f.key);edit(f.key,{enabled:e.target.checked});}}/>
                <button aria-pressed={selected===f.key} onClick={()=>{setSelected(f.key);if(!f.enabled)edit(f.key,{enabled:true});}}>{labels[f.key]}</button>
              </div>)}
            </div>
            {template && <Signatures template={template} signatures={signatures} selected={selected}
              select={setSelected} update={updateSignature} setProcessing={setProcessingInk}/>}
            {field && template && <Properties key={field.key} path={path} height={template.height} field={field} edit={patch=>edit(field.key,patch)}
              font={fontInfo.name} revision={revision} upload={file=>void run(()=>uploadFont(file,field.key))}/>}
          </fieldset>
        </section>
      </aside>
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
            setTemplate(null);
            layoutVersion.current = undefined;
            resetHistory();
            setFields([]);
            setSignatures([]);
            await Promise.all([refresh(), refreshEvents(event.id)]);
          }}
        />
      )}
    </div>
  );
}
