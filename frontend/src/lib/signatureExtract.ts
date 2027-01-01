export type InkTint = 'Original' | 'Black' | 'Blue';
export type SignatureSource = { pixels: ImageData; brightness: Uint8Array };
const tints = { Black: [17,17,17], Blue: [29,78,216] } as const;
const clamp = (v: number, max: number) => Math.max(0, Math.min(max,v));

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cannot process this image in your browser.');
  return ctx;
}

// Estimate the paper locally so a shadow on one side of a phone photo doesn't become ink.
// Cache normalized brightness once, independently of slider and tint changes.
function analyze(pixels: ImageData): SignatureSource {
  const {data,width,height} = pixels;
  const brightness = new Uint8Array(width*height);
  const cols = Math.ceil(width/80), rows = Math.ceil(height/80);
  const paper = new Float32Array(cols*rows);
  const hist = new Uint32Array(256);
  for (let row=0;row<rows;row++) for (let col=0;col<cols;col++) {
    hist.fill(0);
    let count=0;
    for (let y=row*80;y<Math.min(height,(row+1)*80);y++) for (let x=col*80;x<Math.min(width,(col+1)*80);x++) {
      const p=y*width+x, i=p*4;
      const luma=Math.round(data[i]!*.299+data[i+1]!*.587+data[i+2]!*.114);
      brightness[p]=luma;
      if (data[i+3]!>200) { hist[luma]=hist[luma]!+1; count++; }
    }
    let bright=255;
    for (let n=count*.12;bright>0 && n>0;bright--) n-=hist[bright]!;
    paper[row*cols+col] = Math.min(255, Math.max(145,bright+1));
  }
  for (let y=0;y<height;y++) {
    const v=clamp(y/80-.5,rows-1), top=Math.floor(v), bottom=Math.min(top+1,rows-1);
    for (let x=0;x<width;x++) {
      const u=clamp(x/80-.5,cols-1), left=Math.floor(u), right=Math.min(left+1,cols-1);
      const a=paper[top*cols+left]!*(1-u+left)+paper[top*cols+right]!*(u-left);
      const b=paper[bottom*cols+left]!*(1-u+left)+paper[bottom*cols+right]!*(u-left);
      const p=y*width+x, light=a+(b-a)*(v-top);
      brightness[p]=Math.min(255,Math.round(brightness[p]!*255/light));
    }
  }
  return {pixels,brightness};
}

export async function decodeSignature(file: Blob): Promise<SignatureSource> {
  if (file.size>2*1024*1024) throw new Error('Choose a signature photo up to 2 MB.');
  const bytes = new Uint8Array(await file.slice(0,12).arrayBuffer());
  const header = String.fromCharCode(...bytes);
  const mime = header.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png' :
    header.startsWith('\xff\xd8\xff') ? 'image/jpeg' :
    header.startsWith('RIFF') && header.slice(8)==='WEBP' ? 'image/webp' : '';
  if (!mime || (file.type && file.type!==mime)) throw new Error('Choose a PNG, JPG or WebP signature photo.');
  const image = await createImageBitmap(file).catch(()=>{ throw new Error('Cannot read this image. Try another photo or scan.'); });
  try {
    const scale=Math.min(1,1200/Math.max(image.width,image.height));
    const w=Math.max(1,Math.round(image.width*scale)), h=Math.max(1,Math.round(image.height*scale));
    const ctx=surface(w,h);
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,w,h);
    return analyze(ctx.getImageData(0,0,w,h));
  } finally { image.close(); }
}

export function extractSignature(source: SignatureSource, threshold=210, tint: InkTint='Original') {
  const {pixels:{width,height,data}, brightness}=source;
  const result=new ImageData(width,height);
  const rgb=tint==='Original' ? null : tints[tint];
  let left=width, top=height, right=-1, bottom=-1;
  const cutoff=Math.max(140,Math.min(245,threshold));
  for (let p=0;p<brightness.length;p++) {
    const i=p*4;
    if (!data[i+3] || brightness[p]!>=cutoff) continue;
    const t=clamp((cutoff-brightness[p]!)/36,1);
    const alpha=Math.round(data[i+3]!*t*t*(3-2*t));
    if (alpha<4) continue;
    result.data[i]=rgb?.[0] ?? data[i]!;
    result.data[i+1]=rgb?.[1] ?? data[i+1]!;
    result.data[i+2]=rgb?.[2] ?? data[i+2]!;
    result.data[i+3]=alpha;
    const x=p%width, y=Math.floor(p/width);
    left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y);
  }
  if (right<0) throw new Error('No ink detected. Raise the sensitivity or choose a darker signature.');
  const w=right-left+1+16, h=bottom-top+1+16;
  const crop=surface(w,h);
  crop.putImageData(result,8-left,8-top);
  let scale=Math.min(1,1200/Math.max(w,h));
  for (;;) {
    const ctx=scale===1 ? crop : surface(Math.max(1,Math.floor(w*scale)),Math.max(1,Math.floor(h*scale)));
    if (ctx!==crop) {
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(crop.canvas,0,0,ctx.canvas.width,ctx.canvas.height);
    }
    const imageData=ctx.canvas.toDataURL('image/png');
    if (imageData.length-22<=Math.floor(500*1024/3)*4)
      return { imageData, ratio:ctx.canvas.width/ctx.canvas.height };
    scale*=.8;
  }
}
