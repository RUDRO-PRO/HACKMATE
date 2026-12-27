import { createCanvas, loadImage, GlobalFonts, type SKRSContext2D } from '@napi-rs/canvas';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PDFDocument } from 'pdf-lib';
import QRCode from 'qrcode';
import type { CertificateField } from './certificate.service.js';
import type { Recipient } from './issuance.service.js';

const require = createRequire(import.meta.url);
const fonts = new Map<string, Promise<string>>();
// wawoff2 returns a view into shared WASM memory. Copy it before another decode starts.
let decoding=Promise.resolve();
export function register(data: Buffer) {
  const task=decoding.then(()=>registerOne(data));
  decoding=task.then(()=>undefined,()=>undefined);
  return task;
}
async function registerOne(data:Buffer) {
  const id = 'hm' + createHash('sha256').update(data).digest('hex');
  if (!GlobalFonts.has(id)) {
    if (data.toString('ascii', 0, 4) === 'wOF2') {
      if (data.readUInt32BE(16) > 24000000) throw new Error('Font too large');
      data = Buffer.from(await require('wawoff2').decompress(data));
    }
    if (!GlobalFonts.register(data, id)) throw new Error('Invalid font');
  }
  return id;
}
function bundledFace(f: CertificateField) {
  if (f.fontFamily === 'serif') return 'lora';
  if (!f.fontFamily || f.fontFamily === 'sans-serif') return 'inter';
  return f.fontFamily.toLowerCase().replaceAll(' ', '-');
}

// The renderer loads the Latin subset. Its advertised range is a warning signal,
// not proof that the host has a fallback for every script.
export function outsideSubset(field: CertificateField, rows: Pick<Recipient, 'id' | 'name'>[]) {
  if (field.fontFamily === 'Custom' || field.fontFamily === 'monospace') return [];
  const { latin } = require('@fontsource/' + bundledFace(field) + '/unicode.json') as { latin: string };
  const ranges = latin.split(',').map(range => {
    const [start, end = start] = range.slice(2).split('-');
    return [parseInt(start!, 16), parseInt(end!, 16)] as const;
  });
  return rows.filter(row => Array.from(row.name).some(char => {
    const point = char.codePointAt(0)!;
    return !ranges.some(([start, end]) => point >= start && point <= end);
  })).map(row => row.id);
}

export async function family(f: CertificateField, custom?: Buffer) {
  if (f.fontFamily === 'Custom') {
    if (!custom) throw new Error('Upload a font first');
    return register(custom);
  }
  if (f.fontFamily === 'monospace') return 'monospace';
  const face = bundledFace(f);
  const weight = f.fontWeight === 'bold' ? '700' : f.fontWeight === 'normal' ? '400' : f.fontWeight;
  for (const variant of new Set([weight, f.fontWeight === '600' ? '700' : '400', '400'])) {
    for (const style of f.italic ? ['italic', 'normal'] : ['normal']) {
      const file = '@fontsource/' + face + '/files/' + face + '-latin-' + variant + '-' + style + '.woff2';
      let path;
      try {
        path = require.resolve(file);
      } catch {
        continue;
      }
      if (!fonts.has(file)) fonts.set(file, readFile(path).then(register).catch(error=>{fonts.delete(file);throw error;}));
      return fonts.get(file)!;
    }
  }
  throw new Error('Missing font file');
}

export function fit(ctx: SKRSContext2D, f: CertificateField, text: string, w: number, h: number, face: string) {
  if (f.uppercase) text = text.toUpperCase();
  const max = f.maxFontSize ?? f.fontSize;
  const min = Math.min(max, f.minFontSize ?? 6);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  function measure(lines: string[], size: number) {
    ctx.font = (f.italic ? 'italic ' : '') + size + 'px ' + face;
    ctx.letterSpacing = (f.letterSpacing ?? 0) * Math.min(1, size / min) + 'px';
    const runs = lines.map((line) => {
      const m = ctx.measureText(line);
      return {
        line,
        left: m.actualBoundingBoxLeft,
        width: m.actualBoundingBoxRight + m.actualBoundingBoxLeft,
        up: m.actualBoundingBoxAscent,
        down: m.actualBoundingBoxDescent,
      };
    });
    const width = Math.max(...runs.map((r) => r.width));
    const step = Math.max(size * (f.lineHeight ?? 1.15), ...runs.map((r) => r.up + r.down));
    const height = runs[0]!.up + runs[runs.length - 1]!.down + (runs.length - 1) * step;
    return { size, runs, step, width, height, ok: width <= w - 2 && height <= h - 2 };
  }
  let lines = [text];
  if (!measure(lines, min).ok && text.includes(' ')) {
    const words = text.split(/\s+/);
    const candidates = words
      .slice(1)
      .map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]);
    const best = candidates
      .map((pair) => measure(pair, min))
      .filter((m) => m.ok)
      .sort((a, b) => a.width - b.width)[0];
    if (best) lines = best.runs.map((r) => r.line);
  }
  let lo = 0,
    hi = max;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (measure(lines, mid).ok) lo = mid;
    else hi = mid;
  }
  const result = measure(lines, lo);
  return { ...result, warning: lo + 0.02 < min };
}


// Measure with the export engine without decoding artwork or encoding a PNG per recipient.
export async function checkNames(field: CertificateField, width: number, height: number, rows: Recipient[], custom?: Buffer) {
  const face = await family(field, custom);
  const ctx = createCanvas(1,1).getContext('2d');
  const overflow: string[] = [];
  for (const [index,row] of rows.entries()) {
    if (index % 32 === 31) await new Promise<void>(done => setImmediate(done));
    if (row.name && fit(ctx, field, row.name, width*(field.widthPercent??74)/100,
      height*(field.heightPercent??12)/100, face).warning) overflow.push(row.id);
  }
  return overflow;
}

export type Art = {
  image: Uint8Array;
  fields: CertificateField[];
  origin: string;
  custom?: Uint8Array | undefined;
};
export async function renderer(art: Art) {
  const image = await loadImage(Buffer.from(art.image));
  const { width, height } = image;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const faces = await Promise.all(
    art.fields.map((f) => (f.enabled && f.key !== 'qr' ? family(f, art.custom && Buffer.from(art.custom)) : '')),
  );
  return async (row: Recipient, pdf = false) => {
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(image, 0, 0);
    const link = art.origin + '/verify/' + row.id;
    const warnings: string[] = [];
    for (const [i, f] of art.fields.entries()) {
      const text =
        f.key === 'qr'
          ? link
          : f.key === 'award'
            ? (f.awardText ?? row.values.award).trim()
            : row.values[f.key]?.trim();
      if (!f.enabled || !text) continue;
      const w = (width * (f.widthPercent ?? 74)) / 100,
        h = (height * (f.heightPercent ?? 12)) / 100;
      const x = Math.max(0, Math.min(width - w, (width * f.xPercent) / 100 - w / 2));
      const y = Math.max(0, Math.min(height - h, (height * f.yPercent) / 100 - h / 2));
      if (f.key === 'qr') {
        const qr = QRCode.create(text).modules;
        const unit = Math.min(w, h) / (qr.size + 8);
        const ox = x + (w - unit * (qr.size + 8)) / 2,
          oy = y + (h - unit * (qr.size + 8)) / 2;
        ctx.fillStyle = '#fff';
        ctx.fillRect(ox, oy, unit * (qr.size + 8), unit * (qr.size + 8));
        ctx.fillStyle = '#000';
        for (let a = 0; a < qr.size; a++)
          for (let b = 0; b < qr.size; b++)
            if (qr.get(a, b)) {
              const left = Math.round(ox + (b + 4) * unit),
                top = Math.round(oy + (a + 4) * unit);
              ctx.fillRect(
                left,
                top,
                Math.round(ox + (b + 5) * unit) - left,
                Math.round(oy + (a + 5) * unit) - top,
              );
            }
        if (unit < 2) warnings.push('Enlarge the QR box for reliable scanning.');
        continue;
      }
      ctx.save();
      const layout = fit(ctx, f, text, w, h, faces[i]!);
      if (layout.warning) warnings.push(f.key + ' shrank below the minimum. Enlarge its box.');
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      ctx.fillStyle = f.color;
      layout.runs.forEach((r, j) => {
        const dx = f.align === 'center' ? (w - r.width) / 2 : f.align === 'right' ? w - r.width - 1 : 1;
        ctx.fillText(r.line, x + dx + r.left, y + (f.verticalAlign === 'top' ? 1 : f.verticalAlign === 'bottom' ? h-layout.height-1 : (h-layout.height)/2) + layout.runs[0]!.up + j * layout.step);
      });
      ctx.restore();
    }
    const png = await canvas.encode('png');
    if (!pdf) return { bytes: png, warnings };
    const doc = await PDFDocument.create();
    doc.setSubject(link);
    const page = doc.addPage([(width * 72) / 300, (height * 72) / 300]);
    page.drawImage(await doc.embedPng(png), { ...page.getSize(), x: 0, y: 0 });
    return { bytes: Buffer.from(await doc.save()), warnings };
  };
}
