import { useEffect, useRef, useState } from 'react';
import { API_BASE, type CertificateField as Field, type CertificateTemplate } from '@/lib/api';
import { CERTIFICATE_FIELD_LABELS as labels } from '@/lib/certificate';

export const box = (f: Field) => {
  const w = f.widthPercent ?? 74,
    h = f.heightPercent ?? 12;
  return {
    w,
    h,
    x: Math.max(0, Math.min(100 - w, f.xPercent - w / 2)),
    y: Math.max(0, Math.min(100 - h, f.yPercent - h / 2)),
  };
};

export function Canvas({
  path,
  token,
  id,
  name,
  fields,
  template,
  image,
  selected,
  select,
  edit,
  dragState,
}: {
  path: string;
  token: string;
  id: string;
  name: string;
  fields: Field[];
  template: CertificateTemplate;
  image: string;
  selected: Field;
  select: (key: Field['key']) => void;
  dragState: (moving:boolean) => void;
  edit: (key: Field['key'], patch: Partial<Field>) => void;
}) {
  const [clean, setClean] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [guides, setGuides] = useState(true);
  const [preview, setPreview] = useState('');
  const [hint, setHint] = useState('');
  const [retry, refresh] = useState(0);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfError, setPdfError] = useState('');
  async function previewPdf() {
    if (!id || pdfBusy) return;
    setPdfBusy(true);
    setPdfError('');
    try {
      const response = await fetch(API_BASE + path + '/preview', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields, id, format: 'pdf' }),
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok || !response.headers.get('Content-Type')?.startsWith('application/pdf')) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = 'certificate-preview.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch {
      setPdfError('PDF preview failed. Check the connection and try again.');
    } finally { setPdfBusy(false); }
  }
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ f: Field; resize: boolean; x: number; y: number } | null>(null);
  useEffect(() => {
    const c = new AbortController();
    setPreview('');
    if (!id) {
      setHint('Choose an eligible participant to preview personalization.');
      return;
    }
    setHint('Rendering…');
    let url = '';
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(API_BASE + path + '/preview', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields, id }),
          signal: AbortSignal.any([c.signal, AbortSignal.timeout(60000)]),
        });
        if (!res.ok) throw new Error();
        const blob = await res.blob();
        if (c.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setPreview(url);
        setHint(res.headers.get('X-Fit-Warning') ?? '');
      } catch {
        if (!c.signal.aborted) setHint('Preview unavailable. Check the font and field values.');
      }
    }, 220);
    return () => {
      c.abort();
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [fields, id, path, token, image, retry]);
  return (
    <>
      <div className="hm-zoom my-3 flex flex-wrap items-center gap-x-2 gap-y-3 text-xs">
        {[0, 50, 75, 100, 150, 200].map((z) => (
          <button
            key={z}
            title={z ? 'Zoom to ' + z + '%' : 'Fit artwork to workspace'}
            aria-pressed={z === zoom}
            onClick={() => setZoom(z)}
            className={
              'min-h-10 min-w-10 rounded px-2 py-1.5 ' + (zoom === z ? 'border border-[#111111] bg-signal font-semibold text-[#111111]' : 'text-[#57534E] hover:bg-raised')
            }
          >
            {z ? z + '%' : 'Fit'}
          </button>
        ))}
        <button className="btn ml-auto px-2 text-xs" aria-pressed={clean} onClick={() => setClean(!clean)}>
          {clean ? 'Edit fields' : 'Preview'}
        </button>
        <button type="button" className="btn text-xs" disabled={!preview || !id || pdfBusy} onClick={() => void previewPdf()}>
          {pdfBusy ? 'Preparing…' : 'Preview PDF'}
        </button>
        {preview && !hint && (
          <a className="mr-auto underline" href={preview} download="preview.png">
            Save preview PNG
          </a>
        )}
        <label>
          <input
            type="checkbox"
            disabled={clean}
            checked={!clean && guides}
            onChange={(e) => setGuides(e.target.checked)}
          />{' '}
          Guides
        </label>
      </div>
      {pdfError && <p role="alert" className="error">{pdfError}</p>}
      <div role="region" aria-label="Certificate canvas" tabIndex={0} className={`hm-stage rounded-control border border-outline bg-raised ${zoom ? 'overflow-auto' : 'w-full aspect-[1.414/1] overflow-hidden lg:aspect-auto lg:overflow-auto'}`}>
        <div
          ref={stage}
          className="relative mx-auto select-none bg-white"
          style={{
            aspectRatio: template.width + '/' + template.height,
            width: zoom ? (template.width * zoom) / 100 : '100%',
            maxWidth: zoom ? 'none' : 'calc(var(--art-height, 63vh) * ' + template.width / template.height + ')',
          }}
        >
          {image && (
            <img
              alt="Certificate preview"
              draggable={false}
              src={preview || image}
              className="absolute inset-0 h-full w-full object-contain"
            />
          )}
          {guides && !clean && (
            <>
              <div className="pointer-events-none absolute inset-[5%] border border-dashed border-neutral-500/50" />
              {[false, true].map((v) => (
                <div
                  key={String(v)}
                  className={
                    'pointer-events-none absolute border-dashed border-neutral-500/60 ' +
                    (v ? 'left-1/2 h-full border-l' : 'top-1/2 w-full border-t')
                  }
                />
              ))}
            </>
          )}
          {!clean &&
            fields
              .filter((f) => f.enabled)
              .map((f) => {
                const { w, h, x, y } = box(f);
                const chosen = selected.key === f.key;
                return (
                  <button
                    key={f.key}
                    aria-label={f.key === 'participantName' && name ? name : labels[f.key]}
                    type="button"
                    style={{ left: x + '%', top: y + '%', width: w + '%', height: h + '%' }}
                    className={
                      'absolute touch-none cursor-move hover:ring-1 hover:ring-neutral-500 ' +
                      (chosen ? 'ring-2 ring-signal outline outline-1 outline-black' : '')
                    }
                    onKeyDown={(e) => {
                      if (!e.key.startsWith('Arrow')) return;
                      e.preventDefault();
                      select(f.key);
                      const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
                      const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
                      const step = e.shiftKey ? 1 : 0.1;
                      edit(f.key, {
                        xPercent: w / 2 + Math.max(0, Math.min(100 - w, x + dx * step)),
                        yPercent: h / 2 + Math.max(0, Math.min(100 - h, y + dy * step)),
                      });
                    }}
                    onPointerDown={(e) => {
                      select(f.key);
                      e.currentTarget.setPointerCapture(e.pointerId);
                      drag.current = { f, resize: e.target !== e.currentTarget, x: e.clientX, y: e.clientY };
                    }}
                    onLostPointerCapture={() => { drag.current = null; dragState(false); }}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (!d || d.f.key !== f.key || !stage.current) return;
                      const b = box(d.f);
                      const dx = ((e.clientX - d.x) * 100) / stage.current.clientWidth,
                        dy = ((e.clientY - d.y) * 100) / stage.current.clientHeight;
                      const snap = (v: number, limit: number) =>
                        Math.round(
                          Math.max(
                            0,
                            Math.min(
                              limit,
                              guides
                                ? ([5, limit / 2, limit - 5].find((t) => Math.abs(t - v) < 0.65) ?? v)
                                : v,
                            ),
                          ) * 100,
                        ) / 100;
                      if (d.resize) {
                        const widthPercent = Math.min(100 - b.x, Math.max(1, b.w + dx)),
                          heightPercent = Math.min(100 - b.y, Math.max(1, b.h + dy));
                        edit(f.key, {
                          widthPercent,
                          heightPercent,
                          xPercent: b.x + widthPercent / 2,
                          yPercent: b.y + heightPercent / 2,
                        });
                      } else
                        edit(f.key, {
                          xPercent: snap(b.x + dx, 100 - w) + w / 2,
                          yPercent: snap(b.y + dy, 100 - h) + h / 2,
                        });
                      dragState(true);
                    }}
                  >
                    {chosen && (
                      <span
                        title="Resize box"
                        className="absolute -bottom-2 -right-2 h-5 w-5 cursor-nwse-resize rounded-sm border border-black bg-white"
                      />
                    )}
                  </button>
                );
              })}
        </div>
      </div>
      <div className="mt-2 text-xs text-secondary" role="status">
        {hint}{' '}
        {hint.startsWith('Preview') && (
          <button className="underline" onClick={() => refresh((v) => v + 1)}>
            Retry
          </button>
        )}
      </div>
    </>
  );
}
