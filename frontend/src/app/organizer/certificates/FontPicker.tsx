import { useEffect, useRef, useState } from 'react';
import { certificateFonts } from '@hackmate/shared/constants';
import { fetchAuthBlob, useConsole } from '@/lib/api';

function Sample({ name, path, label }: { name: string; path: string; label: string }) {
  const { session } = useConsole();
  const [face, setFace] = useState('');
  useEffect(() => {
    const abort = new AbortController();
    let loaded: FontFace | undefined;
    fetchAuthBlob(path + '/typeface/' + encodeURIComponent(name), session.token, abort.signal)
      .then((blob) => blob.arrayBuffer())
      .then((bytes) => new FontFace('hm' + crypto.randomUUID(), bytes).load())
      .then((font) => {
        if (abort.signal.aborted) return;
        document.fonts.add(font);
        loaded = font;
        setFace(font.family);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFace('failed');
      });
    return () => {
      abort.abort();
      if (loaded) document.fonts.delete(loaded);
    };
  }, [name, path, session.token, label]);
  return (
    <span className="text-lg" data-font={face} style={{ fontFamily: face }}>
      {label}
      {face === 'failed' ? ' · preview unavailable' : ''}
    </span>
  );
}

export function FontPicker({
  value,
  custom,
  path,
  choose,
}: {
  value: string;
  custom?: string;
  path: string;
  choose: (name: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [index, highlight] = useState(0);
  const groups = { ...certificateFonts, ...(custom ? { Uploaded: ['Custom'] } : {}) };
  const list = Object.entries(groups)
    .flatMap(([group, names]) =>
      names.map((name: string) => ({ name, group, label: name === 'Custom' ? custom! : name })),
    )
    .filter((item) => (item.label + ' ' + item.group).toLowerCase().includes(query.toLowerCase()));
  function select(name: string) {
    const option = dialog.current?.querySelector('#font-' + list.findIndex(item => item.name === name));
    if (option?.querySelector('[data-font="failed"]')) return;
    setOpen(false);
    dialog.current?.close();
    choose(name);
  }
  useEffect(() => {
    if (!open) return;
    if (!dialog.current?.open) dialog.current?.showModal();
    search.current?.focus();
  }, [open]);
  useEffect(() => {
    dialog.current?.querySelector('[data-current=true]')?.scrollIntoView({ block: 'nearest' });
  }, [open, index]);
  return (
    <div>
      <button
        className="btn w-full justify-between"
        aria-haspopup="dialog"
        aria-label={'Typeface · ' + value}
        onClick={() => {
          setQuery('');
          highlight(Math.max(0, Object.values(groups).flat().indexOf(value)));
          setOpen(true);
        }}
      >
        {value === 'Custom' ? custom : value}
        <span aria-hidden>⌄</span>
      </button>
      <dialog
        aria-label="Choose a typeface"
        ref={dialog}
        className="p-0"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        {open && (
          <div className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <strong>Typeface</strong>
              <button className="btn" onClick={() => dialog.current?.close()}>
                Close
              </button>
            </div>
            <input
              ref={search}
              role="combobox"
              aria-expanded="true"
              aria-controls="fonts"
              aria-label="Search typefaces"
              aria-activedescendant={list[index] ? 'font-' + index : undefined}
              placeholder="Search name or category"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                highlight(0);
              }}
              onKeyDown={(e) => {
                if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
                  e.preventDefault();
                  highlight(Math.max(0, Math.min(list.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1))));
                } else if (e.key === 'Enter' && list[index]) {
                  e.preventDefault();
                  select(list[index]!.name);
                }
              }}
            />
            <div
              role="listbox"
              id="fonts"
              aria-label="Typefaces"
              className="mt-2 max-h-[55dvh] overflow-auto"
            >
              {list.map(({ group, name, label }, i) => (
                <div
                  role="option"
                  id={'font-' + i}
                  key={name}
                  data-current={index === i}
                  aria-selected={name === value}
                  onClick={() => select(name)}
                  className="flex cursor-pointer flex-wrap items-center justify-between gap-2 rounded-control border border-transparent px-3 py-2 text-[#111111] hover:bg-elevated aria-selected:bg-elevated aria-selected:font-semibold data-[current=true]:border-[#111111]"
                >
                  <Sample path={path} name={name} label={label} />
                  <span className="text-xs text-secondary">
                    {group}
                    {value === name ? ' ✓' : ''}
                  </span>
                </div>
              ))}
            </div>
            {!list.length && <p role="status">No matching fonts</p>}
          </div>
        )}
      </dialog>
    </div>
  );
}
