import { API_BASE, ApiError, apiErrorMessage, type CertificateField as Field, type CertificateFieldKey } from './api';

export type Values = Partial<Record<CertificateFieldKey, string>>;
const fonts = new Map<string,Promise<string>>();
let serial = 0;

export async function asset(path: string, token: string, signal?: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    try {
      const timeout = AbortSignal.timeout(30000);
      const response = await fetch(API_BASE + path, { headers: { Authorization: 'Bearer ' + token },
        cache:'no-store', signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
      if (response.ok) return response;
      const body = await response.json().catch(() => null);
      throw new ApiError(response.status, apiErrorMessage(body, 'Certificate request failed.'));
    } catch (error) {
      if (signal?.aborted || attempt >= 2 || (error instanceof ApiError && ![502,503,504].includes(error.status))) throw error;
      await new Promise(resolve => setTimeout(resolve, 650 * (attempt + 1)));
    }
  }
}

export function box(f: Field) {
  const w = f.widthPercent ?? 74, h = f.heightPercent ?? 12;
  return { w, h, x: Math.max(0, Math.min(100-w, f.xPercent-w/2)), y: Math.max(0, Math.min(100-h, f.yPercent-h/2)) };
}

async function typeface(f: Field, path: string, token: string, revision: string) {
  const name = f.fontFamily === 'serif' ? 'Lora' : f.fontFamily === 'monospace' ? 'IBM Plex Mono'
    : !f.fontFamily || f.fontFamily === 'sans-serif' ? 'Inter' : f.fontFamily;
  const weight = f.fontWeight === 'bold' ? '700' : f.fontWeight === 'normal' ? '400' : f.fontWeight;
  const url = path + '/typeface/' + encodeURIComponent(name) + '?weight=' + weight + '&italic=' + Number(!!f.italic);
  const key = url + (name === 'Custom' ? revision : '');
  let task = fonts.get(key);
  if (!task) {
    task = (async () => {
      const response = await asset(url,token);
      const [actual, style] = (response.headers.get('X-Font-Variant') || '400-normal').split('-');
      const family = 'HackMateCertificate' + ++serial;
      const face = new FontFace(family,await response.arrayBuffer(),{weight:actual || '400',style:style || 'normal'});
      document.fonts.add(await face.load());
      return family;
    })().catch(e => { fonts.delete(key); throw e; });
    fonts.set(key, task);
  }
  return (f.italic ? 'italic ' : '') + weight + ' SIZEpx "' + await task + '", sans-serif';
}

function drawText(ctx: CanvasRenderingContext2D, f: Field, value: string, font: string, w: number, h: number) {
  const text = f.uppercase ? value.toUpperCase() : value;
  const max = f.fontSizePct ? ctx.canvas.height * f.fontSizePct / 100 : f.maxFontSize ?? f.fontSize;
  const min = Math.min(max,f.minFontSize ?? 6);
  ctx.letterSpacing = (f.letterSpacing ?? 0) + 'px';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  function measure(size: number, lines: string[]) {
    ctx.font = font.replace('SIZE',String(size));
    const runs = lines.map(line => {
      const m = ctx.measureText(line);
      return { line, width:m.actualBoundingBoxRight+m.actualBoundingBoxLeft, left:m.actualBoundingBoxLeft,
        up:m.actualBoundingBoxAscent, down:m.actualBoundingBoxDescent };
    });
    const step = Math.max(size*(f.lineHeight ?? 1.15), ...runs.map(r => r.up+r.down));
    const height = runs[0]!.up + runs.at(-1)!.down + (runs.length-1)*step;
    const width = Math.max(...runs.map(r => r.width));
    return { runs, step, height, width, fits:width <= w-2 && height <= h-2 };
  }
  let lines = [text];
  if (!measure(min,lines).fits && text.includes(' ')) {
    const words = text.split(/\s+/);
    const best = words.slice(1).map((_,i) => measure(min,[words.slice(0,i+1).join(' '),words.slice(i+1).join(' ')]))
      .filter(m=>m.fits).sort((a,b)=>a.width-b.width)[0];
    if (best) lines = best.runs.map(r=>r.line);
  }
  let lo = 0, hi = max;
  for (let i=0;i<14;i++) {
    const mid = (lo+hi)/2;
    if (measure(mid,lines).fits) lo=mid; else hi=mid;
  }
  const layout = measure(Math.max(0.1,lo),lines);
  ctx.fillStyle = f.color;
  const y = f.verticalAlign === 'top' ? 1 : f.verticalAlign === 'bottom' ? h-layout.height-1 : (h-layout.height)/2;
  layout.runs.forEach((run,i) => {
    const x = f.align === 'center' ? (w-run.width)/2 : f.align === 'right' ? w-run.width-1 : 1;
    ctx.fillText(run.line,x+run.left,y+layout.runs[0]!.up+i*layout.step);
  });
}

// Resolve asynchronous assets first. A superseded drag frame never touches the visible canvas.
export async function renderCertificate(canvas: HTMLCanvasElement, image: HTMLImageElement, fields: Field[], values: Values,
  path: string, token: string, revision = '', signal?: AbortSignal) {
  const layers = await Promise.all(fields.filter(f=>f?.enabled).map(async f => {
    const text = (f.key === 'award' ? f.awardText || values.award : values[f.key])?.trim();
    if (!text) return null;
    if (f.key === 'qr') return { f, text, qr: (await import('qrcode')).create(text).modules };
    return { f, text, font:await typeface(f,path,token,revision) };
  }));
  await document.fonts.ready;
  if (signal?.aborted) return;
  const width = canvas.width = image.naturalWidth, height = canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable. Try a smaller template.');
  ctx.drawImage(image,0,0);
  for (const layer of layers) {
    if (!layer) continue;
    const { f,text } = layer;
    const b = box(f), w = width*b.w/100, h = height*b.h/100;
    ctx.save();
    ctx.translate(width*b.x/100,height*b.y/100);
    ctx.beginPath(); ctx.rect(0,0,w,h); ctx.clip();
    if (layer.qr) {
      const qr = layer.qr, size = Math.min(w,h), unit = size/(qr.size+8);
      ctx.translate((w-size)/2,(h-size)/2);
      ctx.fillStyle='#fff'; ctx.fillRect(0,0,size,size); ctx.fillStyle='#000';
      for(let i=0;i<qr.size;i++) for(let j=0;j<qr.size;j++) if(qr.get(i,j)) {
        const x = Math.round((j+4)*unit), y = Math.round((i+4)*unit);
        ctx.fillRect(x,y,Math.round((j+5)*unit)-x,Math.round((i+5)*unit)-y);
      }
    } else drawText(ctx,f,text,layer.font!,w,h);
    ctx.restore();
  }
}

export async function certificateFile(canvas: HTMLCanvasElement, format:'png'|'pdf') {
  if (format === 'png') return new Promise<Blob>((resolve,reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('PNG export failed.')),'image/png'));
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({orientation:canvas.width>=canvas.height?'landscape':'portrait',unit:'mm',format:'a4'});
  const {width,height} = pdf.internal.pageSize;
  const scale = Math.min(width/canvas.width,height/canvas.height);
  const w = canvas.width*scale,h = canvas.height*scale;
  pdf.addImage(canvas,'PNG',(width-w)/2,(height-h)/2,w,h,undefined,'FAST');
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
