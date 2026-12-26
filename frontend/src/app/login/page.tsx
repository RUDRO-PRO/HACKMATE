'use client';

import { useEffect, useState, type FormEvent } from 'react';
import VenueLogin from '@/components/VenueLogin';
import SecretInput from '@/components/SecretInput';
import { useRouter } from 'next/navigation';
import { LoaderCircle } from 'lucide-react';
import { ApiError, api, messageOf, readSession, storeSession, type Session } from '@/lib/api';

export default function LoginPage() {
  const router = useRouter();
  const [register, setRegister] = useState(false);
  const [validation, setValidation] = useState('');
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
    if (register && Array.from(password).length < 6) {
      setError('Use at least 6 characters for your password.');
      return;
    }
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
      setError(reason instanceof ApiError && reason.status === 401
        ? 'The email or password is incorrect. Check both and try again.'
        : reason instanceof ApiError && reason.status === 409
          ? 'An account with this email already exists. Try signing in.'
          : messageOf(reason));
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  }

  return (
    <VenueLogin>
          <div role="group" aria-label="Organizer access" data-register={register} className="hm-tabs mb-5 grid grid-cols-2 gap-1 rounded-full border border-outline bg-surface p-1">
            {[false, true].map((value) => (
              <button
                key={String(value)}
                type="button"
                disabled={busy}
                onClick={() => { setValidation(''); setRegister(value); setError(''); }}
                aria-pressed={register === value}
                className={`rounded-full py-2.5 text-sm font-semibold transition-colors ${register === value ? 'text-[#111111]' : 'text-[#57534E] hover:text-[#111111]'}`}
              >
                {value ? 'Create account' : 'Sign in'}
              </button>
            ))}
          </div>

          <h2 className="text-xl font-semibold tracking-tight text-[#111111]">{register ? 'Create an organizer account' : 'Organizer sign-in'}</h2>
          <p className="mt-2 text-sm leading-6 text-muted">
            {register ? 'Set up your event, invite staff and import teams.' : 'Sign in to manage judging rounds, staff and results.'}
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
              <input name="email" type="email" required maxLength={254} autoComplete="username" />
            </label>
            <SecretInput key={String(register)} label="Organizer password" name="password" required
              minLength={register ? 6 : undefined} autoComplete={register ? 'new-password' : 'current-password'}
              onChange={e=>{
                const password=e.target.value;
                const length=Array.from(password).length;
                setValidation(new TextEncoder().encode(password).length>72?'Use at most 72 UTF-8 bytes.':register&&length>0&&length<6?'Add '+(6-length)+' more characters.':'');
              }} aria-describedby={register ? 'password-help' : undefined} />
            {validation && <p aria-live="polite" className="text-xs">{validation}</p>}
            {register && <p id="password-help" className="text-xs leading-5 text-muted">
              Use at least 6 characters. A longer, unique passphrase is safer. Maximum 72 UTF-8 bytes.
            </p>}
            {coldStart && busy && <span className="sr-only" role="status">Still connecting…</span>}
            {error && <p role="alert" className="error">{error}</p>}
            <button disabled={busy} className="btn-primary w-full">
              {busy && <LoaderCircle size={17} className="animate-spin" />}
              {busy ? (register ? 'Creating account…' : 'Signing in…') : register ? 'Create organizer account' : 'Enter organizer console'}
            </button>
          </form>
    </VenueLogin>
  );
}
