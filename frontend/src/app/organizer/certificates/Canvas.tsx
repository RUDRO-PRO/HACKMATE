import { useEffect, useRef, useState } from 'react';
import { certificateError } from '@/lib/certificateAssets';
import { type CertificateField as Field, type CertificateTemplate } from '@/lib/api';
import { CERTIFICATE_FIELD_LABELS as labels } from '@/lib/certificate';

import { box, renderCertificate, certificateFile, filename, saveFile } from '@/lib/certificateRenderer';
import type { Recipient } from './Delivery';
import type { Signature } from '@hackmate/shared/certificateLayout';
export { box };

type Layer = Field | Signature;
type Placement = Partial<Pick<Field,'enabled'|'xPercent'|'yPercent'|'widthPercent'|'heightPercent'>>;
const layerLabels = {...labels, signature1:'Signature 1', signature2:'Signature 2'};

type Format = 'png' | 'pdf';
export function TestDownloads({ download }: { download?: (format: Format) => void }) {
  const title = !download ? 'Upload a certificate template to download a test.' : undefined;
  return <div className="flex flex-wrap gap-2 p-3" title={title}>
    {(['png','pdf'] as const).map(format => <button key={format} className="btn text-xs disabled:opacity-50"
      disabled={!download} title={title} onClick={()=>download?.(format)}>Download Test {format.toUpperCase()}</button>)}
  </div>;
}

function resize(f: Layer, corner: string, dx: number, dy: number, bounds: DOMRect) {
  const { w, h, x, y } = box(f);
  const sx = corner.endsWith('e') ? 1 : -1, sy = corner.startsWith('s') ? 1 : -1;
  const anchorX = sx === 1 ? x : x+w, anchorY = sy === 1 ? y : y+h;
  const width = w * bounds.width/100, height = h * bounds.height/100;
  // Project the pointer onto the diagonal, keeping the opposite corner fixed.
  const scale = 1 + (sx*dx*width + sy*dy*height)/(width*width + height*height);
  const limit = Math.min((sx === 1 ? 100-anchorX : anchorX)/w, (sy === 1 ? 100-anchorY : anchorY)/h);
  const minScale = 'imageData' in f ? 1/Math.max(w,h) : Math.max(1/w,1/h);
  const factor = Math.min(limit,Math.max(minScale,scale));
  const widthPercent = Math.min(100,w*factor);
  const heightPercent = Math.min(100,h*factor);
  return { widthPercent, heightPercent, xPercent:anchorX+sx*widthPercent/2, yPercent:anchorY+sy*heightPercent/2 };
}

export function Canvas({
  path,
  token,
  eventName,
  fields,
  signatures,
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
  eventName: string;
  fields: Field[];
  signatures: Signature[];
  template: CertificateTemplate;
  image: string;
  selected: Layer;
  select: (key: Layer['key']) => void;
  dragState: (moving:boolean) => void;
  edit: (key: Layer['key'], patch: Placement) => void;
}) {
  const [clean, setClean] = useState(false);
  const [zoom, setZoom] = useState(0);
  const [guides, setGuides] = useState(true);
  const [hint, setHint] = useState('');
  const [retry, refresh] = useState(0);
  const name = recipient?.name ?? '';
  function values() {
    if (!recipient) return { eventName };
    return { participantName: name, teamName: recipient.team, ...recipient.values,
      verificationId: recipient.id, qr: window.location.origin + '/verify/' + recipient.id };
  }
  const [source, setSource] = useState<HTMLImageElement>();
  const output = useRef<HTMLCanvasElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{ f: Layer; corner: string; pointerId: number; x: number; y: number } | null>(null);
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
    setHint('');
    if (!source || source.src !== image) return;
    const frame = requestAnimationFrame(() => {
      if (!output.current) return;
      void renderCertificate(output.current,source,fields,values(),path,token,revision,controller.signal,signatures)
        .catch(e => {
          if (!controller.signal.aborted) {
            // Never leave the previous recipient visible after a failed render.
            output.current?.getContext('2d')?.drawImage(source,0,0,output.current.width,output.current.height);
            setHint(certificateError(e));
          }
        });
    });
    return () => { cancelAnimationFrame(frame); controller.abort(); };
  },[source,image,recipient,fields,signatures,path,token,revision,eventName,retry]);
  async function download(format: Format) {
    if (!source || source.src !== image) {
      setHint('Artwork unavailable. Wait for the template to load or retry.');
      return;
    }
    try {
      // Snapshot this exact selection, even if another frame is pending or the user keeps editing.
      const canvas = document.createElement('canvas');
      await renderCertificate(canvas, source, fields, values(), path, token, revision, undefined, signatures);
      saveFile(await certificateFile(canvas,format),filename(recipient?.team ?? eventName,name || 'template')+'.'+format);
    } catch(e) { setHint(certificateError(e)); }
  }
  return <>
    <div className="flex flex-wrap items-center gap-2 border-b-2 border-[#111111] px-4 py-2 text-xs font-bold">
      {[0,50,75,100,150].map(z => <button key={z} title={z ? 'Zoom to '+z+'%' : 'Fit artwork to workspace'} className="rounded-md px-2 py-1 aria-pressed:bg-[#111111] aria-pressed:text-white"
        onClick={()=>setZoom(z)} aria-pressed={zoom===z}>{z ? z+'%' : 'Fit'}</button>)}
      <label className="ml-auto flex items-center gap-1"><input type="checkbox" checked={guides} onChange={()=>setGuides(!guides)}/> Guides</label>
      <button className="rounded-md border-2 border-[#111111] px-2 py-1" onClick={()=>setClean(!clean)}>{clean?'Edit fields':'Preview'}</button>
    </div>
    <div role="region" aria-label="Certificate canvas" tabIndex={0}
      className="max-h-[70vh] overflow-auto bg-surface p-4 sm:p-7"
      style={{backgroundImage:'url("data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2216%22 height=%2216%22%3E%3Ccircle cx=%228%22 cy=%228%22 r=%221%22 fill=%22%23D6D3D1%22/%3E%3C/svg%3E")'}}>
      <div ref={stage} className="relative mx-auto select-none bg-white shadow-[0_0_0_1px_#111111,4px_4px_0_#111111]"
        style={{ aspectRatio:template.width+'/'+template.height,width:zoom ? template.width*zoom/100 : '100%',
          maxWidth:zoom?'none':(62*template.width/template.height)+'vh' }}>
        <canvas ref={output} aria-label="Certificate preview" className="absolute inset-0 size-full"/>
        {guides && !clean && selected.enabled && Math.abs(selected.yPercent-50)<0.1 &&
          <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed border-[#F15A14]"/>}
        {guides && !clean && selected.enabled && Math.abs(selected.xPercent-50)<0.1 &&
          <div className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-[#F15A14]"/>}
          {!clean &&
            [...fields,...signatures]
              .filter((f) => f.enabled)
              .map((f) => {
                const { w, h, x, y } = box(f);
                const chosen = selected.key === f.key;
                return (
                  <button
                    key={f.key}
                    aria-label={f.key === 'participantName' && name ? name : layerLabels[f.key]}
                    type="button"
                    style={{ left: x + '%', top: y + '%', width: w + '%', height: h + '%' }}
                    className={
                      'absolute touch-none cursor-move hover:ring-1 hover:ring-neutral-500 ' +
                      (chosen ? 'z-10 ring-2 ring-[#F15A14] outline outline-1 outline-black' : '')
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Delete') {
                        e.preventDefault();
                        edit(f.key, {enabled:false});
                        return;
                      }
                      if (!e.key.startsWith('Arrow')) return;
                      e.preventDefault();
                      select(f.key);
                      const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
                      const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp');
                      const step = e.shiftKey ? 1 : 0.2;
                      edit(f.key, {
                        xPercent: w / 2 + Math.max(0, Math.min(100 - w, x + dx * step)),
                        yPercent: h / 2 + Math.max(0, Math.min(100 - h, y + dy * step)),
                      });
                    }}
                    onPointerDown={(e) => {
                      if (!e.isPrimary || e.button !== 0) return;
                      select(f.key);
                      e.currentTarget.focus({preventScroll:true});
                      e.currentTarget.setPointerCapture(e.pointerId);
                      drag.current = { f, pointerId:e.pointerId, corner:(e.target as HTMLElement).dataset.corner ?? '', x: e.clientX, y: e.clientY };
                    }}
                    onLostPointerCapture={() => { drag.current = null; dragState(false); }}
                    onPointerMove={(e) => {
                      const d = drag.current;
                      if (!d || d.pointerId !== e.pointerId || d.f.key !== f.key || !stage.current) return;
                      const bounds = stage.current.getBoundingClientRect();
                      const dx = e.clientX - d.x, dy = e.clientY - d.y;
                      if (d.corner) {
                        edit(f.key, resize(d.f,d.corner,dx,dy,bounds));
                      } else {
                        const b = box(d.f);
                        const center = (value:number, size:number) => guides && Math.abs(value-50)<0.65
                          ? 50 : Math.max(size/2,Math.min(100-size/2,value));
                        edit(f.key, {
                          xPercent:center(b.x+b.w/2+dx*100/bounds.width,b.w),
                          yPercent:center(b.y+b.h/2+dy*100/bounds.height,b.h),
                        });
                      }
                      dragState(true);
                    }}
                  >
                    {chosen && Object.entries({
                      nw:'-top-2 -left-2 cursor-nwse-resize', ne:'-top-2 -right-2 cursor-nesw-resize',
                      sw:'-bottom-2 -left-2 cursor-nesw-resize', se:'-bottom-2 -right-2 cursor-nwse-resize',
                    }).map(([corner,position]) => <span key={corner} data-corner={corner}
                      title={corner==='se'?'Resize box':'Resize '+corner.toUpperCase()+' corner'}
                      className={'absolute size-4 rounded-sm border border-black bg-white '+position}/>)}
                  </button>
                );
              })}
      </div>
    </div>
    {!recipient && <p className="px-3 py-2 text-xs">Template preview · Recipient fields are blank.</p>}
    <div className="flex flex-wrap items-center gap-2 border-t-2 border-[#111111] pr-3">
      <TestDownloads download={download}/>
      <button className="ml-auto text-xs font-bold underline underline-offset-4" onClick={reset}>Reset Positions</button>
    </div>
    {hint && <p role="alert" className="error m-3">{hint} <button className="underline" onClick={()=>refresh(v=>v+1)}>Retry</button></p>}
  </>;
}
