'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { LockKeyhole, ShieldCheck } from 'lucide-react';

const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000').replace(/\/$/, '');
export default function TeamLogin() {
  const router = useRouter();
  const [teamCode, setTeamCode] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy) return; setBusy(true); setError('');
    try {
      const response = await fetch(`${base}/api/auth/team/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ teamCode: teamCode.trim().toUpperCase(), pin: pin.trim().toUpperCase() }), signal: AbortSignal.timeout(20000), cache: 'no-store' });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(typeof result.error?.message === 'string' ? result.error.message : 'Sign-in failed. Check your Team ID and PIN.');
      const { token, team } = result.data ?? {};
      if (typeof token !== 'string' || !team || typeof team.id !== 'string' || typeof team.name !== 'string' || typeof team.teamCode !== 'string') throw new Error('The server returned an invalid session.');
      localStorage.setItem(`hackmate.team:${base}`, JSON.stringify({ token, team: { id: team.id, name: team.name, teamCode: team.teamCode } }));
      setPin(''); router.replace('/team/scorecard');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not sign in. Please retry.'); }
    finally { setBusy(false); }
  }
  return <main className="flex min-h-screen items-center justify-center px-5 py-12"><div className="w-full max-w-md"><Link href="/login" className="font-mono text-sm tracking-widest text-amber">HACKMATE</Link><section className="panel mt-6 p-8"><LockKeyhole className="mb-6 text-amber" size={32} /><h1 className="page-title">Your private scorecard</h1><p className="mt-3 text-sm leading-6 text-muted">Sign in with the credentials provided by your organizer.</p><form className="mt-8 space-y-5" onSubmit={submit}><label className="block"><span className="label">Team ID</span><input required autoComplete="username" maxLength={100} value={teamCode} onChange={e => setTeamCode(e.target.value.toUpperCase())} placeholder="HACK-T01" className="font-mono" /></label><label className="block"><span className="label">Private PIN</span><input required type="password" autoComplete="current-password" minLength={6} maxLength={6} pattern="[A-Za-z2-9]{6}" value={pin} onChange={e => setPin(e.target.value.toUpperCase())} className="font-mono tracking-widest" /></label>{error && <p role="alert" className="error">{error}</p>}<button disabled={busy} className="btn-primary w-full">{busy ? 'Signing in…' : 'Unlock my scorecard'}</button></form><p className="mt-6 flex items-center justify-center gap-2 text-xs text-emerald"><ShieldCheck size={15} />100% private • Team access only</p></section><p className="mt-6 text-center text-sm text-muted">Organizing an event? <Link href="/login" className="text-amber underline">Organizer Login</Link></p></div></main>;
}
