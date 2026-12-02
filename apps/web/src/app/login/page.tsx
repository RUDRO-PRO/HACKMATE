'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ClipboardCheck, LoaderCircle, ShieldCheck } from 'lucide-react';
import { api, messageOf, readSession, storeSession, type Session } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (readSession()) router.replace('/organizer/setup');
  }, [router]);

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (new TextEncoder().encode(password).length > 72) {
      setError('Password must be at most 72 UTF-8 bytes.');
      return;
    }
    setBusy(true);
    setColdStart(false);
    setError('');
    try {
      const data = await api<Session>(`/api/auth/organizer/${register ? 'register' : 'login'}`, {
        method: 'POST',
        public: true,
        timeout: 90_000,
        onColdStart: () => setColdStart(true),
        body: {
          email: String(form.get('email')).trim().toLowerCase(),
          password,
          ...(register ? { name: String(form.get('name')).trim() } : {}),
        },
      });
      storeSession(data);
      router.replace('/organizer/setup');
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-surface px-4 py-12">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-between">
          <Link href="/" className="inline-flex items-center gap-2 text-xs font-medium text-muted hover:text-white">
            <ArrowLeft size={14} />
            Home
          </Link>
          <Link href="/judge/login" className="inline-flex items-center gap-1.5 text-xs font-medium text-secondary hover:text-white">
            <ClipboardCheck size={14} />
            Judge &amp; Mentor Login
          </Link>
        </div>

        <div className="mb-8 flex items-center gap-3.5">
          <span className="grid size-11 place-items-center rounded-full border border-outline-strong bg-white text-black shadow-nav">
            <ShieldCheck size={22} />
          </span>
          <div>
            <p className="font-mono text-[11px] font-medium uppercase tracking-[0.18em] text-muted">HACKMATE</p>
            <h1 className="font-display text-2xl text-white">Organizer Console</h1>
          </div>
        </div>

        <section className="panel p-6 md:p-8">
          <div className="mb-7 grid grid-cols-2 gap-1 rounded-full border border-outline bg-surface p-1">
            {[false, true].map((value) => (
              <button
                key={String(value)}
                type="button"
                disabled={busy}
                onClick={() => { setRegister(value); setError(''); }}
                aria-pressed={register === value}
                className={`rounded-full py-2.5 text-sm font-semibold transition-colors ${register === value ? 'bg-white text-black' : 'text-muted hover:text-white'}`}
              >
                {value ? 'Create account' : 'Sign in'}
              </button>
            ))}
          </div>

          <h2 className="text-xl font-semibold tracking-tight text-white">{register ? 'Your event starts here.' : 'Welcome back.'}</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Configure multi-round rubrics, verify staff, and publish results from one private console.
          </p>

          <form onSubmit={(event) => { void submit(event); }} className="mt-6 space-y-4">
            {register && (
              <label className="block">
                <span className="label">Full name</span>
                <input name="name" required maxLength={120} autoComplete="name" />
              </label>
            )}
            <label className="block">
              <span className="label">Organizer email</span>
              <input name="email" type="email" required maxLength={254} autoComplete="email" />
            </label>
            <label className="block">
              <span className="label">Password</span>
              <input
                name="password"
                type="password"
                required
                minLength={12}
                maxLength={72}
                autoComplete={register ? 'new-password' : 'current-password'}
              />
              <span className="mt-2 block text-xs text-muted">12–72 characters</span>
            </label>
            {coldStart && busy && (
              <p role="status" className="notice text-xs text-secondary">
                Waking up the API server — free-tier cold starts can take up to 60 seconds…
              </p>
            )}
            {error && <p role="alert" className="error">{error}</p>}
            <button disabled={busy} className="btn-primary w-full">
              {busy && <LoaderCircle size={17} className="animate-spin" />}
              {register ? 'Create organizer account' : 'Enter organizer console'}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
