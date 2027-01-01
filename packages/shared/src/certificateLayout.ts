// The editor, team downloads, preflight and server batches use the same ink bounds.
type TextField = {
  uppercase?: boolean | undefined; titlecase?: boolean | undefined; fontWeight: string; italic?: boolean | undefined;
  fontSize: number; maxFontSize?: number | undefined; minFontSize?: number | undefined;
  letterSpacing?: number | undefined; lineHeight?: number | undefined;
};
type TextContext = {
  font: string; letterSpacing: string; textBaseline: string; textAlign: string;
  measureText: (text: string) => {
    actualBoundingBoxLeft: number; actualBoundingBoxRight: number;
    actualBoundingBoxAscent: number; actualBoundingBoxDescent: number;
  };
};

export function fontName(name?: string | null) {
  if (!name || name === 'sans-serif') return 'Inter';
  if (name === 'serif') return 'Lora';
  if (name === 'monospace') return 'IBM Plex Mono';
  return name;
}

export function fontWeight(weight: string) {
  return weight === 'bold' ? '700' : weight === 'normal' ? '400' : weight;
}

export function fit(ctx: TextContext, f: TextField, text: string, w: number, h: number, face: string) {
  if (f.uppercase) text = text.toUpperCase();
  else if (f.titlecase) text = text.toLowerCase().replace(/(^|[^\p{L}\p{M}])(\p{L})/gu, match => match.toUpperCase());
  const max = f.maxFontSize ?? f.fontSize;
  const min = Math.min(max, f.minFontSize ?? 6);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  function measure(lines: string[], size: number) {
    ctx.font = (f.italic ? 'italic ' : '') + fontWeight(f.fontWeight) + ' ' + size + 'px ' + face;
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
  const result = measure(lines, Math.max(0.1, lo));
  return { ...result, warning: lo + 0.02 < min };
}

export const signatureKeys = ['signature1', 'signature2'] as const;
export type SignatureKey = typeof signatureKeys[number];
export type Signature = {
  key: SignatureKey;
  enabled: boolean;
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  imageData: string;
};

// Positions are box centers. A 20% wide mark needs a different height on portrait artwork.
export function signatureSize(widthPercent: number, ratio: number, template: {width: number; height: number}) {
  const factor = template.width / (template.height * ratio);
  const width = Math.min(widthPercent, 100, 100 / factor);
  return { widthPercent: width, heightPercent: Math.min(100, width * factor) };
}

export function signatureRect(s: Signature, width: number, height: number) {
  const w = width * s.widthPercent / 100, h = height * s.heightPercent / 100;
  const x = Math.max(0, Math.min(width - w, width * s.xPercent / 100 - w / 2));
  const y = Math.max(0, Math.min(height - h, height * s.yPercent / 100 - h / 2));
  return [Math.round(x), Math.round(y), Math.max(1,Math.round(w)), Math.max(1,Math.round(h))] as const;
}
