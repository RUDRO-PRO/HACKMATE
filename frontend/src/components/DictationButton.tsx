'use client';

import { useEffect, useRef, useState } from 'react';
import { LoaderCircle, Mic, Square } from 'lucide-react';
import { messageOf, transcribeStaffAudio } from '@/lib/api';

interface Recognition {
  continuous: boolean; interimResults: boolean; lang: string;
  onresult: ((event: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null; onend: (() => void) | null;
  start(): void; stop(): void; abort(): void;
}
type SpeechWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

export default function DictationButton({ value, onChange, disabled, onBusyChange }: { value: string; onChange: (value: string) => void; disabled?: boolean; onBusyChange?: (busy: boolean) => void }) {
  const [supported, setSupported] = useState(false);
  const [phase, setPhase] = useState<'idle' | 'listening' | 'transcribing'>('idle');
  const [error, setError] = useState('');
  const current = useRef({ value, onChange, onBusyChange }); current.current = { value, onChange, onBusyChange };
  const alive = useRef(true);
  const recognition = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const request = useRef<AbortController | null>(null);
  const active = useRef(false);

  function state(next: typeof phase): void {
    active.current = next !== 'idle';
    if (alive.current) { setPhase(next); current.current.onBusyChange?.(next !== 'idle'); }
  }
  function releaseMic(): void {
    if (timer.current) clearTimeout(timer.current);
    stream.current?.getTracks().forEach((track) => track.stop()); stream.current = null;
  }
  useEffect(() => {
    alive.current = true;
    const speech = window as SpeechWindow;
    setSupported(window.isSecureContext && Boolean(speech.SpeechRecognition || speech.webkitSpeechRecognition || (window.MediaRecorder && navigator.mediaDevices?.getUserMedia)));
    return () => {
      alive.current = false; request.current?.abort();
      if (recognition.current) { recognition.current.onend = null; recognition.current.onerror = null; recognition.current.onresult = null; recognition.current.abort(); }
      if (recorder.current) { recorder.current.onstop = null; if (recorder.current.state !== 'inactive') recorder.current.stop(); }
      releaseMic(); current.current.onBusyChange?.(false);
    };
  }, []);

  function append(base: string, text: string): void {
    if (!alive.current) return;
    const result = [base.trimEnd(), text.trim()].filter(Boolean).join(' ');
    current.current.onChange(result.slice(0, 5000));
    if (result.length > 5000) setError('The note reached its 5,000-character limit.');
  }
  async function recordFallback(): Promise<void> {
    if (!navigator.onLine) { setError('Server dictation requires a connection. You can still type offline.'); state('idle'); return; }
    if (!window.MediaRecorder || !navigator.mediaDevices?.getUserMedia) { setError('Voice input requires HTTPS microphone access'); state('idle'); return; }
    state('listening');
    try {
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current || !active.current) { microphone.getTracks().forEach((t) => t.stop()); return; }
      stream.current = microphone;
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/ogg', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      const recording = mime ? new MediaRecorder(microphone, { mimeType: mime }) : new MediaRecorder(microphone);
      recorder.current = recording;
      const chunks: Blob[] = [];
      recording.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recording.onerror = () => { recording.onstop = null; if (recording.state !== 'inactive') recording.stop(); releaseMic(); setError('Microphone recording failed. Please retry or type your note.'); state('idle'); };
      recording.onstop = () => {
        releaseMic(); recorder.current = null;
        if (!alive.current) return;
        state('transcribing');
        const controller = new AbortController(); request.current = controller;
        const blob = new Blob(chunks, { type: recording.mimeType || mime || 'audio/webm' });
        void transcribeStaffAudio(blob, controller.signal).then((text) => { if (!controller.signal.aborted) append(current.current.value, text); })
          .catch((reason: unknown) => { if (alive.current && !controller.signal.aborted) setError(messageOf(reason)); })
          .finally(() => { if (alive.current && !controller.signal.aborted) state('idle'); });
      };
      recording.start(); timer.current = setTimeout(() => { if (recording.state !== 'inactive') recording.stop(); }, 30000);
    } catch (reason) { releaseMic(); if (alive.current) { setError(messageOf(reason)); state('idle'); } }
  }
  function start(): void {
    if (active.current || disabled) return;
    setError('');
    const speech = window as SpeechWindow;
    const Constructor = speech.SpeechRecognition ?? speech.webkitSpeechRecognition;
    if (!Constructor) { void recordFallback(); return; }
    const listener = new Constructor(); recognition.current = listener;
    const base = current.current.value;
    listener.continuous = true; listener.interimResults = true; listener.lang = navigator.language || 'en-US';
    listener.onresult = (event) => append(base, Array.from(event.results).map((result) => result[0].transcript).join(' '));
    listener.onend = () => { recognition.current = null; state('idle'); };
    listener.onerror = (event) => {
      listener.onend = null; listener.onresult = null; listener.onerror = null; listener.abort(); recognition.current = null;
      if (['network', 'service-not-allowed', 'language-not-supported'].includes(event.error)) { void recordFallback(); }
      else { setError(event.error === 'not-allowed' ? 'Microphone access was denied. Enable it in browser settings or type your note.' : 'No speech could be captured. Please retry or type your note.'); state('idle'); }
    };
    try { state('listening'); listener.start(); }
    catch { listener.onend = null; recognition.current = null; void recordFallback(); }
  }
  function stop(): void {
    if (recognition.current) recognition.current.stop();
    else if (recorder.current?.state === 'recording') recorder.current.stop();
    else { active.current = false; state('idle'); }
  }
  if (!supported) return <span className="text-[11px] font-normal normal-case text-muted">Voice input requires HTTPS microphone access</span>;
  return <span className="inline-flex flex-col items-end gap-1">
    <button type="button" disabled={disabled || phase === 'transcribing'} onClick={phase === 'listening' ? stop : start} className={`inline-flex items-center gap-1.5 rounded-full bg-pill-dark px-3 py-1.5 text-xs font-medium normal-case text-white ${phase === 'listening' ? 'animate-pulse' : ''}`}>
      {phase === 'transcribing' ? <LoaderCircle size={13} className="animate-spin" /> : phase === 'listening' ? <Square size={12} /> : <Mic size={13} />}
      {phase === 'transcribing' ? 'Transcribing…' : phase === 'listening' ? 'Listening… Stop' : 'Dictate'}
    </button>
    {error && <span role="alert" className="max-w-72 text-right text-[11px] font-normal normal-case text-muted">{error}</span>}
  </span>;
}
