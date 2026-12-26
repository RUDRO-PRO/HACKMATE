'use client';

import { useEffect, useState, type FormEvent } from 'react';
import VenueLogin from '@/components/VenueLogin';
import SecretInput from '@/components/SecretInput';
import { useRouter } from 'next/navigation';
import { LoaderCircle, LockKeyhole, ShieldCheck } from 'lucide-react';
import { API_BASE, api, ApiError, messageOf } from '@/lib/api';

export default function TeamLogin() {
  const router = useRouter();
  const [teamCode, setTeamCode] = useState('');
  useEffect(()=>{
    const params=new URLSearchParams(window.location.search);
    const code=params.get('t')??params.get('teamCode');
    if(code && /^[a-z0-9_-]{1,80}$/i.test(code)) setTeamCode(code.toUpperCase());
  },[]);
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setColdStart(false);
    setError('');
    try {
      const { token, team } = await api<{ token: string; team: { id: string; name: string; teamCode: string } }>('/api/auth/team/login', {
        method: 'POST', public: true, timeout: 90_000, onColdStart: () => setColdStart(true),
        body: { teamCode: teamCode.trim().toUpperCase(), pin: pin.trim().toUpperCase() },
      });
      if (typeof token !== 'string' || !team || typeof team.id !== 'string' || typeof team.name !== 'string' || typeof team.teamCode !== 'string') {
        throw new Error('The server returned an invalid session.');
      }
      localStorage.setItem(`hackmate.team:${API_BASE}`, JSON.stringify({ token, team: { id: team.id, name: team.name, teamCode: team.teamCode } }));
      setPin('');
      router.replace('/team/scorecard');
    } catch (cause) {
      setError(cause instanceof ApiError && cause.status === 401
        ? 'Check your Team ID and PIN against the credentials from your organizer.' : messageOf(cause));
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  }

  return (
    <VenueLogin>
          <span className="mb-5 grid size-11 place-items-center rounded-full border border-outline-strong bg-white text-black shadow-nav">
            <LockKeyhole size={20} />
          </span>
          <h2 className="page-title">Private Scorecard</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            Sign in with the Team ID and 6-character PIN provided by your organizer.
          </p>

          <form className="mt-7 space-y-5" onSubmit={submit}>
            <label className="block">
              <span className="label">Team ID</span>
              <input
                required
                name="teamCode" autoComplete="username"
                maxLength={100}
                value={teamCode}
                onChange={(e) => setTeamCode(e.target.value.toUpperCase())}
                placeholder="Team ID"
                className="font-mono"
              />
            </label>
            <SecretInput label="Team access PIN" name="pin" required autoComplete="current-password"
              minLength={6} maxLength={6} pattern="[A-Za-z2-9]{6}" title="6 letters or digits 2–9"
              value={pin} onChange={e => setPin(e.target.value.toUpperCase())}
              className="font-mono tracking-widest" />
            {coldStart && busy && <span className="sr-only" role="status">Still connecting…</span>}
            {error && <p role="alert" className="error">{error}</p>}
            <button disabled={busy} className="btn-primary w-full">
              {busy && <LoaderCircle size={17} className="animate-spin" />}
              {busy ? 'Signing in…' : 'Unlock scorecard'}
            </button>
          </form>
          <p className="mt-6 flex items-center justify-center gap-2 text-xs text-muted">
            <ShieldCheck size={14} className="text-[#111111]" />
            Private to your team
          </p>
    </VenueLogin>
  );
}
