'use client';

import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Volume2 } from 'lucide-react';
import { fetchAuthBlob, messageOf } from '@/lib/api';

export function savedAudioId(value: string): string | null {
  try { return /^\/api\/judge\/audio\/([a-f\d]{24})$/i.exec(new URL(value, 'https://audio.invalid').pathname)?.[1] ?? null; }
  catch { return null; }
}

export default function AuthAudioPlayer({ path, token, label = 'Play Voice Note' }: { path: string; token: string; label?: string }) {
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const objectUrl = useRef('');
  useEffect(() => {
    setUrl(''); setError(''); setBusy(false);
    return () => { controller.current?.abort(); if (objectUrl.current) URL.revokeObjectURL(objectUrl.current); objectUrl.current = ''; };
  }, [path, token]);
  async function play(): Promise<void> {
    if (busy) return;
    const request = new AbortController(); controller.current = request;
    setBusy(true); setError('');
    try {
      const blob = await fetchAuthBlob(path, token, request.signal);
      if (request.signal.aborted) return;
      const next = URL.createObjectURL(blob); objectUrl.current = next; setUrl(next);
    } catch (reason) { if (!request.signal.aborted) setError(messageOf(reason)); }
    finally { if (!request.signal.aborted) setBusy(false); }
  }
  return <div className="mt-3 space-y-2">
    {url ? <audio controls autoPlay src={url} className="h-9 w-full" aria-label={label} /> : <button type="button" className="btn min-h-9 text-xs" disabled={busy} onClick={() => { void play(); }}>{busy ? <LoaderCircle size={14} className="animate-spin" /> : <Volume2 size={14} />}{busy ? 'Loading audio…' : label}</button>}
    {error && <p role="alert" className="text-xs text-muted">{error}</p>}
  </div>;
}
