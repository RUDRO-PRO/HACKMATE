import type { CertificateField as Field, CertificateFieldKey } from './api';
import { fit, fontName, fontWeight, signatureRect, type Signature } from '@hackmate/shared/certificateLayout';
import { loadTypeface } from '@/app/organizer/certificates/FontPicker';
export { asset } from './certificateAssets';

export type Values = Partial<Record<CertificateFieldKey, string>>;

// A drag changes placement every frame, but the ink bitmap only changes during cleanup.
const inkCache = new Map<string, Promise<HTMLImageElement>>();
function inkImage(data: string) {
  const cached = inkCache.get(data);
  if (cached) return cached;
  if (!data.startsWith('data:image/png;base64,')) throw new Error('Invalid signature PNG.');
  const img = new Image();
  img.src = data;
  const pending = img.decode().then(()=>img).catch(()=>{
    inkCache.delete(data);
    throw new Error('Unable to decode the signature. Replace it with a new image.');
  });
  if (inkCache.size >= 4) inkCache.delete(inkCache.keys().next().value!);
  inkCache.set(data,pending);
  return pending;
}

export function box(f: Field | Signature) {
  const w = f.widthPercent ?? 74, h = f.heightPercent ?? 12;
  return { w, h, x: Math.max(0, Math.min(100-w, f.xPercent-w/2)), y: Math.max(0, Math.min(100-h, f.yPercent-h/2)) };
}

function drawText(ctx: CanvasRenderingContext2D, f: Field, value: string, face: string, w: number, h: number) {
  const sized = f.fontSizePct ? { ...f, maxFontSize: Math.max(6, Math.min(400,ctx.canvas.height*f.fontSizePct/100)) } : f;
  const layout = fit(ctx, sized, value, w, h, face);
  ctx.fillStyle = f.color;
  const y = f.verticalAlign === 'top' ? 1 : f.verticalAlign === 'bottom' ? h-layout.height-1 : (h-layout.height)/2;
  layout.runs.forEach((run,i) => {
    const x = f.align === 'center' ? (w-run.width)/2 : f.align === 'right' ? w-run.width-1 : 1;
    ctx.fillText(run.line,x+run.left,y+layout.runs[0]!.up+i*layout.step);
  });
}

// Resolve asynchronous assets first. A superseded drag frame never touches the visible canvas.
export async function renderCertificate(canvas: HTMLCanvasElement, image: HTMLImageElement, fields: Field[], values: Values,
  path: string, token: string, revision = '', signal?: AbortSignal, signatures: Signature[] = []) {
  const ink = await Promise.all(signatures.filter(s=>s.enabled).map(async slot=>({
    slot, image:await inkImage(slot.imageData),
  })));
  if (signal?.aborted) return;
  const layers = await Promise.all(fields.filter(f=>f?.enabled).map(async f => {
    const text = (f.key === 'award' ? f.awardText ?? values.award : values[f.key])?.trim();
    if (!text) return null;
    if (f.key === 'qr') return { f, text, qr: (await import('qrcode')).create(text).modules };
    return { f, text, font:await loadTypeface(path,token,fontName(f.fontFamily),revision,fontWeight(f.fontWeight),f.italic) };
  }));
  if (signal?.aborted) return;
  const width = image.naturalWidth, height = image.naturalHeight;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable. Try a smaller template.');
  ctx.clearRect(0,0,width,height);
  ctx.drawImage(image,0,0);
  for (const mark of ink) ctx.drawImage(mark.image,...signatureRect(mark.slot,width,height));
  for (const layer of layers) {
    if (!layer) continue;
    const { f,text } = layer;
    const b = box(f), w = width*b.w/100, h = height*b.h/100;
    ctx.save();
    const left = width*b.x/100, top = height*b.y/100;
    if (layer.qr) {
      const qr = layer.qr, size = Math.min(w,h), unit = size/(qr.size+8);
      ctx.translate(Math.round(left+(w-size)/2),Math.round(top+(h-size)/2));
      ctx.fillStyle='#FFFFFF'; ctx.fillRect(0,0,size,size); ctx.fillStyle='#000';
      for(let i=0;i<qr.size;i++) for(let j=0;j<qr.size;j++) if(qr.get(i,j)) {
        const x = Math.round((j+4)*unit), y = Math.round((i+4)*unit);
        ctx.fillRect(x,y,Math.round((j+5)*unit)-x,Math.round((i+5)*unit)-y);
      }
    } else {
      ctx.translate(left, top);
      ctx.beginPath(); ctx.rect(0,0,w,h); ctx.clip();
      drawText(ctx,f,text,layer.font!,w,h);
    }
    ctx.restore();
  }
}

export async function certificateFile(canvas: HTMLCanvasElement, format:'png'|'pdf') {
  if (format === 'png') return new Promise<Blob>((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG export failed.')),'image/png'));
  const { jsPDF } = await import('jspdf');
  const w = canvas.width*72/300, h = canvas.height*72/300;
  const pdf = new jsPDF({orientation:w>=h?'landscape':'portrait',unit:'pt',format:[w,h]});
  pdf.addImage(canvas,'PNG',0,0,w,h,undefined,'FAST');
  return pdf.output('blob');
}

export function filename(team:string, member:string) {
  return ('HackMate_'+team+'_'+member).replace(/[\\/:*?"<>|\x00-\x1f]/g,'_').slice(0,210);
}
export function saveFile(blob:Blob,name:string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
}
