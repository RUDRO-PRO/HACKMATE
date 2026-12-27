import { useEffect, useRef, useState } from 'react';
import { messageOf, type CertificateField as Field, type CertificateTemplate } from '@/lib/api';
import { CERTIFICATE_FIELD_LABELS as labels } from '@/lib/certificate';

import { box, renderCertificate, certificateFile, filename, saveFile } from '@/lib/certificateRenderer';
import type { Recipient } from './Delivery';
export { box };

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
  dragState, recipient, reset, revision,
}: {
  recipient: Recipient | undefined; reset: () => void; revision: string;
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
  const [hint, setHint] = useState('');
  const [retry, refresh] = useState(0);
  const [ready, setReady] = useState(false);
  const [source, setSource] = useState<HTMLImageElement>();
  const output = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ f: Field; resize: boolean; x: number; y: number } | null>(null);
  useEffect(() => {
    setSource(undefined);
    if (!image) return;
    const img = new Image();
    img.onload = () => setSource(img);
    img.onerror = () => setHint('The uploaded image could not be decoded.');
    img.src = image;
    return () => { img.onload = img.onerror = null; };
  },[image,retry]);
  useEffect(() => {
    const controller = new AbortController();
    setReady(false);
    if (!source || source.src !== image) return;
    const frame = requestAnimationFrame(() => {
      if (!output.current) return;
      const values = recipient ? { ...recipient.values, participantName: name, teamName: recipient.team,
        verificationId:id, qr:window.location.origin + '/verify/' + id } : {};
      void renderCertificate(output.current,source,fields,values,path,token,revision,controller.signal)
        .then(() => { if (!controller.signal.aborted) { setHint(''); setReady(true); } })
        .catch(e => { if (!controller.signal.aborted) setHint(messageOf(e)); });
    });
    return () => { cancelAnimationFrame(frame); controller.abort(); };
  },[source,image,recipient,fields,path,token,revision,id,name,retry]);
  async function download(format:'png'|'pdf') {
    if (!output.current || !recipient || !ready) return;
    try { saveFile(await certificateFile(output.current,format),filename(recipient.team,name)+'.'+format); }
    catch(e) { setHint(messageOf(e)); }
  }
  return <>
    <div className="flex flex-wrap items-center gap-2 border-b-2 border-[#111111] px-4 py-2 text-xs font-bold">
      {[0,75,100,150].map(z => <button key={z} className="rounded-md px-2 py-1 aria-pressed:bg-[#111111] aria-pressed:text-white"
        onClick={()=>setZoom(z)} aria-pressed={zoom===z}>{z ? z+'%' : 'Fit'}</button>)}
      <label className="ml-auto flex items-center gap-1"><input type="checkbox" checked={guides} onChange={()=>setGuides(!guides)}/> Guides</label>
      <button className="rounded-md border-2 border-[#111111] px-2 py-1" onClick={()=>setClean(!clean)}>{clean?'Edit fields':'Preview'}</button>
    </div>
    <div role="region" aria-label="Certificate canvas" tabIndex={0}
      className="max-h-[70vh] overflow-auto bg-[#FAF9F5] p-4 sm:p-7"
      style={{backgroundImage:'url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22%3E%3Ccircle cx=%228%22 cy=%228%22 r=%221%22 fill=%22%23D6D3D1%22/%3E%3C/svg%3E")'}}>
      <div ref={stage} className="relative mx-auto select-none bg-white shadow-[0_0_0_1px_#111111,4px_4px_0_#111111]"
        style={{ aspectRatio:template.width+'/'+template.height,width:zoom ? template.width*zoom/100 : '100%',
          maxWidth:zoom?'none':(62*template.width/template.height)+'vh' }}>
        <canvas ref={output} aria-label="Certificate preview" className="absolute inset-0 size-full"/>
        {guides && !clean && Math.abs(selected.xPercent-50)<0.1 &&
          <div className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-[#F15A14]"/>}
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
                      (chosen ? 'z-10 ring-2 ring-[#F15A14] outline outline-1 outline-black' : '')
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
    <div className="flex flex-wrap items-center gap-2 border-t-2 border-[#111111] p-3">
      {(['png','pdf'] as const).map(format => <button key={format} className="btn text-xs" disabled={!ready || !name}
        onClick={()=>void download(format)}>Download Test {format.toUpperCase()}</button>)}
      <button className="ml-auto text-xs font-bold underline underline-offset-4" onClick={reset}>Reset Positions</button>
    </div>
    {hint && <p role="alert" className="error m-3">{hint} <button className="underline" onClick={()=>refresh(v=>v+1)}>Retry</button></p>}
  </>;
}
