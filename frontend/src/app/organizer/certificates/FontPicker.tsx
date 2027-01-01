import { useEffect, useRef, useState } from 'react';
import { certificateFonts } from '@hackmate/shared/constants';
import { API_BASE, ApiError, apiErrorMessage, useConsole } from '@/lib/api';
import { certificateError, missingApi } from '@/lib/certificateAssets';

const fonts = new Map<string, Promise<string>>();
const registered = new Map<string, string>();
let serial = 0;

function fontKey(path: string, name: string, revision: string, weight: string, italic: boolean) {
  // Uploaded files contain one face. Bold and italic can be synthesized from it.
  return name === 'Custom' ? path + '/Custom/' + revision : [name, weight, italic].join('/');
}

// A picker closing or a drag frame being superseded must not cancel another consumer's request.
export function loadTypeface(path: string, token: string, name: string, revision = '', weight = '400', italic = false) {
  const key = fontKey(path, name, revision, weight, italic);
  const existing = fonts.get(key);
  if (existing) return existing;
  const task = (async () => {
    const query = name === 'Custom' ? '' : '?weight=' + weight + '&italic=' + Number(italic);
    const response = await fetch(API_BASE + path + '/typeface/' + encodeURIComponent(name) + query, {
      headers: { Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new ApiError(response.status, apiErrorMessage(body, 'Certificate request failed.'));
    }
    const [actual, style] = (response.headers.get('X-Font-Variant') || '400-normal').split('-');
    const family = 'HackMateCertificate' + ++serial;
    const face = new FontFace(family, await response.arrayBuffer(), { weight: actual, style });
    document.fonts.add(await face.load());
    registered.set(key, family);
    return family;
  })().catch(error => {
    fonts.delete(key);
    if (certificateError(error) === missingApi) throw new Error(missingApi);
    if (error instanceof ApiError) throw error;
    throw new Error('Could not load ' + name + '. Check your connection or choose another typeface.');
  });
  fonts.set(key, task);
  return task;
}

type Style = { path: string; revision: string; weight: string; italic: boolean };
function Sample({ name, label, style, retry }: { name: string; label: string; style: Style; retry: number }) {
  const { session } = useConsole();
  const { path, revision, weight, italic } = style;
  const key = fontKey(path, name, revision, weight, italic);
  const [result, setResult] = useState<{ key: string; face: string; error?: string }>();
  useEffect(() => {
    let active = true;
    loadTypeface(path, session.token, name, revision, weight, italic).then(
      face => { if (active) setResult({ key, face }); },
      error => { if (active) setResult({ key, face: 'failed', error: certificateError(error) }); },
    );
    return () => { active = false; };
  }, [path, session.token, name, key, revision, weight, italic, retry]);
  const face = registered.get(key) ?? (result?.key === key ? result.face : '');
  if (!face || face === 'failed') return (
    <span className="min-w-0 break-words text-sm font-medium" data-font={face} title={result?.error}>
      {label} · {face ? 'Preview unavailable' : 'Loading…'}
      {face && result?.error === missingApi && <small className="block">{missingApi}</small>}
    </span>
  );
  return <span className="min-w-0 truncate text-xl" data-font={face}
    style={{ fontFamily: face, fontWeight: weight, fontStyle: italic ? 'italic' : 'normal' }}>{label}</span>;
}

export function FontPicker({ value, custom, choose, ...style }: Style & {
  value: string; custom?: string; choose: (name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, highlight] = useState(0);
  const [retry, retryFonts] = useState(0);
  const groups = { ...certificateFonts, ...(custom ? { Uploaded: ['Custom'] } : {}) };
  const list = Object.entries(groups)
    .flatMap(([group, names]) => names.map((name: string) => ({ name, group, label: name === 'Custom' ? custom! : name })))
    .filter(item => (item.label + ' ' + item.group).toLowerCase().includes(query.trim().toLowerCase()));
  function select(name: string) {
    if (!registered.has(fontKey(style.path, name, style.revision, style.weight, style.italic))) return;
    dialog.current?.close();
    choose(name);
  }
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.showModal();
    search.current?.focus();
    return () => { document.body.style.overflow = prev; };
  }, [open]);
  useEffect(() => {
    dialog.current?.querySelector('[data-current=true]')?.scrollIntoView({ block: 'nearest' });
  }, [open, index, query]);
  return (
    <div className="mt-1">
      <button className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border-2 border-[#111111] bg-[#FBF5E6] px-3 shadow-[2px_2px_0_#111111]"
        type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={'Typeface · ' + value}
        onClick={() => {
          setQuery('');
          highlight(Math.max(0, Object.values(groups).flat().indexOf(value)));
          setOpen(true);
        }}>
        <Sample name={value} label={value === 'Custom' ? custom || 'Custom' : value} style={style} retry={retry}/>
        <span aria-hidden>▼</span>
      </button>
      {open && (
        <dialog ref={dialog} aria-label="Choose a typeface" onClose={() => setOpen(false)}
          onMouseDown={e => { if (e.target === e.currentTarget) dialog.current?.close(); }}
          className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl border-2 border-[#111111] bg-[#F5ECD7] p-0 text-[#111111] shadow-[6px_6px_0_#111111] backdrop:bg-black/60">
          <div className="p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <strong className="text-lg font-extrabold">Typeface</strong>
              <button className="ml-auto text-xs font-bold underline" onClick={() => retryFonts(v => v+1)}>Retry fonts</button>
              <button className="rounded-lg border-2 border-[#111111] bg-[#FBF5E6] px-3 py-2 text-xs font-bold" onClick={() => dialog.current?.close()}>Close</button>
            </div>
            <input ref={search} className="w-full rounded-lg border-2 border-[#111111] bg-[#FBF5E6] p-2 text-sm"
              role="combobox" aria-expanded="true" aria-controls="fonts" aria-label="Search typefaces"
              aria-activedescendant={list[index] ? 'font-' + index : undefined}
              placeholder="Search name or category" value={query}
              onChange={e => { setQuery(e.target.value); highlight(0); }}
              onKeyDown={e => {
                if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                  e.preventDefault();
                  highlight(Math.max(0, Math.min(list.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))));
                } else if (e.key === 'Enter' && list[index]) {
                  e.preventDefault();
                  select(list[index]!.name);
                }
              }}/>
            <div role="listbox" id="fonts" aria-label="Typefaces" className="mt-3 max-h-[55dvh] space-y-1 overflow-auto">
              {list.map(({ group, name, label }, i) => (
                <div role="option" id={'font-' + i} key={name} data-current={index === i}
                  aria-selected={name === value} onClick={() => select(name)}
                  className="flex min-h-12 cursor-pointer items-center justify-between gap-2 rounded-lg border-2 border-transparent bg-[#FBF5E6] px-3 py-2 hover:border-[#111111] aria-selected:bg-[#F15A14] data-[current=true]:border-[#111111]">
                  <Sample name={name} label={label} style={style} retry={retry}/>
                  <span className="shrink-0 rounded-full border border-[#111111] bg-[#F5ECD7] px-2 py-1 text-[11px] font-bold">{group}{value === name ? ' ✓' : ''}</span>
                </div>
              ))}
            </div>
            {!list.length && <p role="status">No matching fonts</p>}
          </div>
        </dialog>
      )}
    </div>
  );
}
