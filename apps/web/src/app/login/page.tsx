'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldCheck, LoaderCircle, Smartphone } from 'lucide-react';
import { api, messageOf, readSession, storeSession, type Session } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (readSession()) router.replace('/organizer/setup'); }, [router]);
  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault(); if (busy) return;
    const form = new FormData(event.currentTarget);
    const password = String(form.get('password'));
    if (new TextEncoder().encode(password).length > 72) { setError('Password must be at most 72 UTF-8 bytes.'); return; }
    setBusy(true); setError('');
    try {
      const data = await api<Session>(`/api/auth/organizer/${register ? 'register' : 'login'}`, { method: 'POST', public: true,
        body: { email: String(form.get('email')).trim().toLowerCase(), password, ...(register ? { name: String(form.get('name')).trim() } : {}) } });
      storeSession(data); router.replace('/organizer/setup');
    } catch (reason) { setError(messageOf(reason)); } finally { setBusy(false); }
  }
  return <main className="grid min-h-screen place-items-center px-4 py-12"><div className="w-full max-w-md"><div className="mb-8 flex items-center gap-3"><span className="rounded-control border border-outline bg-card p-3 text-amber"><ShieldCheck size={26} /></span><div><p className="text-xs font-semibold tracking-widest text-muted">OBSIDIAN JUDGE</p><h1 className="text-xl font-bold">Organizer Command</h1></div></div>
    <section className="panel p-6 md:p-8"><div className="mb-7 grid grid-cols-2 gap-1 rounded-control border border-outline bg-surface p-1">{[false, true].map((value) => <button key={String(value)} disabled={busy} onClick={() => { setRegister(value); setError(''); }} aria-pressed={register === value} className={`rounded-lg py-3 text-sm font-semibold ${register === value ? 'bg-amber text-surface' : 'text-muted'}`}>{value ? 'Create account' : 'Sign in'}</button>)}</div>
      <h2 className="text-2xl font-bold">{register ? 'Your event starts here.' : 'Welcome back.'}</h2><p className="mt-2 text-sm leading-6 text-muted">Manage teams, verify judges, and publish results from one private console.</p>
      <form onSubmit={(event) => { void submit(event); }} className="mt-6 space-y-4">{register && <label className="block"><span className="label">Full name</span><input name="name" required maxLength={120} autoComplete="name" /></label>}<label className="block"><span className="label">Organizer email</span><input name="email" type="email" required maxLength={254} autoComplete="email" /></label><label className="block"><span className="label">Password</span><input name="password" type="password" required minLength={12} maxLength={72} autoComplete={register ? 'new-password' : 'current-password'} /><span className="mt-2 block text-xs text-muted">12–72 characters</span></label>{error && <p role="alert" className="error">{error}</p>}<button disabled={busy} className="btn-primary w-full">{busy && <LoaderCircle size={17} className="animate-spin" />}{register ? 'Create organizer account' : 'Enter organizer console'}</button></form>
    </section><a href="obsidianjudge://" className="mt-6 flex items-center justify-center gap-2 rounded-control p-3 text-sm font-semibold text-muted hover:text-amber"><Smartphone size={17} />Open Team Portal in the mobile app</a></div></main>;
}
