import { useEffect, useState } from 'react';
import { FontPicker } from './FontPicker';
import { type CertificateField as Field } from '@/lib/api';
import { CERTIFICATE_FIELD_LABELS as labels } from '@/lib/certificate';
import { box } from './Canvas';

function luminance(r: number, g: number, b: number) {
  const [red, green, blue] = [r, g, b].map((c) =>
    c / 255 <= 0.04045 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}
export function Properties({
  path,
  preview,
  suggestion,
  image,
  height,
  field: f,
  edit,
  font,
  upload,
}: {
  path: string;
  preview: (patch?: Partial<Field>) => void;
  suggestion?: Partial<Field>;
  image: string;
  height: number;
  field: Field;
  edit: (patch: Partial<Field>) => void;
  font?: string;
  upload: (file: File) => void;
}) {
  const [previous, setPrevious] = useState<Field>();
  const [light, setLight] = useState<number>();
  const [suggest, setSuggest] = useState(false);
  const { x, y, w, h } = box(f);
  useEffect(() => {
    if (!image) {setLight(undefined);return;}
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 48;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 48, 48);
      ctx.drawImage(
        img,
        (img.width * x) / 100,
        (img.height * y) / 100,
        (img.width * w) / 100,
        (img.height * h) / 100,
        0,
        0,
        48,
        48,
      );
      const data = ctx.getImageData(0, 0, 48, 48).data;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += luminance(data[i]!, data[i + 1]!, data[i + 2]!);
      setLight(sum / 2304);
    };
    img.onerror=()=>setLight(undefined);
    const timer=setTimeout(()=>{img.src=image},80);
    return () => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
    };
  }, [image, x, y, w, h]);
  const color = parseInt(f.color.slice(1), 16);
  const ink = luminance(color >> 16, (color >> 8) & 255, color & 255);
  const contrast = light === undefined ? 0 : (Math.max(light, ink) + 0.05) / (Math.min(light, ink) + 0.05);
  const max = Math.max(6, Math.min(1000, Math.round(height * h * 0.0075)));
  const min = Math.max(1, Math.round(max * 0.45));
  const suggested = (light ?? 1) > 0.18 ? '#000000' : '#ffffff';
  const numeric = (label: string, key: keyof Field, value: number, a: number, b: number) => (
    <label className="block">
      {label}
      <input
        type="number"
        step="any"
        min={a}
        max={b}
        key={key + value}
        defaultValue={Number(value.toFixed(2))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const n = Math.min(b, Math.max(a, Number(e.target.value)));
          e.target.value = String(n);
          if (n !== Number(value.toFixed(2))) edit({ [key]: n });
        }}
      />
    </label>
  );
  const script = ['Great Vibes', 'Allura'].includes(f.fontFamily ?? '');
  return (
    <section className="panel space-y-3 p-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{labels[f.key]}</h3>
        <button type="button" className="underline" onClick={() => edit({ xPercent:50, yPercent:50 })}>Center field</button>
      </div>

      <details open>
        <summary>Position &amp; box size</summary>
        <div className="mt-2 space-y-2.5 lg:hidden">
          <label className="block">
            <span className="flex justify-between font-sans font-bold tabular-nums text-[#111111]">
              <span>Position X</span>
              <span>{Number(f.xPercent.toFixed(1))}%</span>
            </span>
            <input
              type="range"
              aria-label="Position X slider"
              min={0}
              max={100}
              step={0.5}
              value={f.xPercent}
              onChange={(e) => edit({ xPercent: Number(e.target.value) })}
              className="mt-1 min-h-[44px] w-full accent-[#F15A14]"
            />
          </label>
          <label className="block">
            <span className="flex justify-between font-sans font-bold tabular-nums text-[#111111]">
              <span>Position Y</span>
              <span>{Number(f.yPercent.toFixed(1))}%</span>
            </span>
            <input
              type="range"
              aria-label="Position Y slider"
              min={0}
              max={100}
              step={0.5}
              value={f.yPercent}
              onChange={(e) => edit({ yPercent: Number(e.target.value) })}
              className="mt-1 min-h-[44px] w-full accent-[#F15A14]"
            />
          </label>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-3">
          {numeric('Center X (%)', 'xPercent', f.xPercent, 0, 100)}
          {numeric('Center Y (%)', 'yPercent', f.yPercent, 0, 100)}
          {numeric('Width (%)', 'widthPercent', w, 1, 100)}
          {numeric('Height (%)', 'heightPercent', h, 1, 100)}
        </div>
      </details>
      {f.key === 'award' && (
        <label className="block">
          Award or category
          <input
            maxLength={120}
            value={f.awardText ?? 'Participation'}
            onChange={(e) => edit({ awardText: e.target.value })}
          />
        </label>
      )}
      {f.key !== 'qr' && (
        <>
          <FontPicker
            path={path}
            custom={font}
            value={f.fontFamily ?? 'Inter'}
            choose={(fontFamily) => edit({ fontFamily, fontWeight: '400', italic: false })}
          />
          <button
            className="btn w-full"
            disabled={light === undefined}
            aria-expanded={suggest}
            onClick={() => {
              setSuggest(!suggest);
              preview();
            }}
          >
            Suggested Text Style
          </button>
          {suggest && (
            <div className="space-y-2 border-y border-outline py-3">
              <p>
                Local contrast and box fit · {min}–{max} px. Select a style to preview on the canvas.
              </p>
              {(suggested === '#000000'
                ? ['Lora', 'Montserrat', 'Cormorant Garamond']
                : ['Playfair Display', 'Inter', 'Cinzel']
              ).map((family, i) => (
                <button
                  key={family}
                  className="btn w-full justify-start aria-pressed:border-[#111111] aria-pressed:bg-signal aria-pressed:text-[#111111]"
                  aria-pressed={suggestion?.fontFamily === family}
                  onClick={() =>
                    preview({
                      fontFamily: family,
                      fontWeight: i === 1 ? '600' : '400',
                      italic: false,
                      align: 'center',
                      verticalAlign: 'middle',
                      color: suggested,
                      minFontSize: min,
                      maxFontSize: max,
                      letterSpacing: i === 2 ? max * 0.03 : 0,
                    })
                  }
                >
                  {['Formal', 'Modern', 'Decorative'][i]} · {family}
                </button>
              ))}
              {suggestion && (
                <div className="flex flex-wrap gap-2">
                  <button
                    className="btn-primary"
                    onClick={() => {
                      setPrevious(f);
                      edit(suggestion);
                    }}
                  >
                    Apply style
                  </button>
                  <button className="btn" onClick={() => preview()}>
                    Cancel
                  </button>
                </div>
              )}
              {previous && (
                <button
                  className="btn"
                  onClick={() => {
                    const {fontFamily,fontWeight,italic,align,verticalAlign,color,minFontSize,maxFontSize,letterSpacing}=previous;
                    edit({fontFamily,fontWeight,italic,align,verticalAlign,color,minFontSize,maxFontSize,letterSpacing});
                    setPrevious(undefined);
                  }}
                >
                  Revert style
                </button>
              )}
            </div>
          )}
          <details>
            <summary className="cursor-pointer">Upload custom typeface</summary>
            <p className="my-2 text-secondary">
              Only use fonts licensed for these certificates. Uploading replaces this event’s custom font.
            </p>
            <input
              type="file"
              aria-label="Custom font"
              accept=".ttf,.otf,.woff2"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) upload(file);
                e.target.value = '';
              }}
            />
          </details>
          <div className="grid grid-cols-2 items-end gap-3">
            <label>
              Weight
              <select
                disabled={script || f.fontFamily === 'Custom'}
                value={f.fontWeight === 'bold' ? '700' : f.fontWeight === 'normal' ? '400' : f.fontWeight}
                onChange={(e) => edit({ fontWeight: e.target.value as Field['fontWeight'] })}
              >
                {['400', '500', '600', '700'].map((n) => (
                  <option key={n}>{n}</option>
                ))}
              </select>
            </label>
            <label className="pb-3">
              <input
                type="checkbox"
                disabled={script || f.fontFamily === 'Cinzel' || f.fontFamily === 'Custom'}
                checked={!!f.italic}
                onChange={(e) => edit({ italic: e.target.checked })}
              />{' '}
              Italic
            </label>
            {numeric('Min size (px)', 'minFontSize', f.minFontSize ?? 6, 1, f.maxFontSize ?? f.fontSize)}
            {numeric(
              'Auto-fit max (px)',
              'maxFontSize',
              f.maxFontSize ?? f.fontSize,
              Math.max(6, f.minFontSize ?? 1),
              1000,
            )}
            {numeric('Spacing (px)', 'letterSpacing', f.letterSpacing ?? 0, -10, 100)}
            {numeric('Line height', 'lineHeight', f.lineHeight ?? 1.15, 1, 3)}
          </div>
          <div className="flex gap-1">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button
                key={a}
                className={
                  'flex-1 rounded border border-outline py-2 capitalize ' +
                  (f.align === a ? 'bg-signal border-[#111111] text-[#111111] font-semibold' : 'bg-white text-[#111111]')
                }
                aria-pressed={f.align===a} onClick={() => edit({ align: a })}
              >
                {a}
              </button>
            ))}
          </div>
          <div className="hm-segment" aria-label="Vertical alignment">
            {(['top', 'middle', 'bottom'] as const).map((verticalAlign) => (
              <button
                key={verticalAlign}
                className="flex-1 capitalize"
                aria-pressed={(f.verticalAlign ?? 'middle') === verticalAlign}
                onClick={() => edit({ verticalAlign })}
              >
                {verticalAlign}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              aria-label="Text color"
              className="h-9 w-10 p-1"
              type="color"
              value={f.color}
              onChange={(e) => edit({ color: e.target.value })}
            />
            <input
              aria-label="Hex value"
              key={f.color}
              defaultValue={f.color}
              className="min-w-0 flex-1 basis-28 font-mono"
              onBlur={(e) => {
                if (/^#[0-9a-f]{6}$/i.test(e.target.value)) edit({ color: e.target.value });
                else e.target.value = f.color;
              }}
            />
            {['#111111', '#ffffff', '#cba75c', '#17345c'].map((color) => (
              <button
                key={color}
                title={color}
                aria-label={color}
                className="h-5 w-5 shrink-0 rounded-full border border-neutral-500"
                style={{ background: color }}
                onClick={() => edit({ color })}
              />
            ))}
          </div>
          {!!contrast && (
            <p className="text-secondary">
              Average contrast {contrast.toFixed(2)}∶1 {contrast < 4.5 && ' · Low contrast'}
            </p>
          )}
        </>
      )}
    </section>
  );
}
