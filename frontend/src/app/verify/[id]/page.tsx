'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { api, ApiError, messageOf } from '@/lib/api';

type Certificate = { status:string; issuedAt:string; award:string; event: string; date: string; team: string; participant: string };

export default function Verification() {
  const { id } = useParams<{ id: string }>();
  const [record, setRecord] = useState<Certificate>();
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setRecord(undefined);
    setError('');
    api<Certificate>('/api/team/verify/' + encodeURIComponent(id), { public: true, signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setRecord(result); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof ApiError && reason.status === 404 ? 'Revoked / Invalid' : messageOf(reason)); });
    return () => controller.abort();
  }, [id]);
  return (
    <main className="mx-auto max-w-xl px-5 py-20">
      <section className="panel space-y-5 break-words p-8">
        <a href="/">HackMate</a>
        <h1 className="font-display text-2xl">Certificate verification</h1>
        {error ? <p role="alert">{error}</p> : !record ? <p>Checking certificate…</p> : (
          <>
            <p className="font-mono text-[#111111]">{record.status}</p>
            <p>{record.award} · Issued {record.issuedAt.slice(0,10)}</p>
            <h2 className="text-3xl">{record.participant || record.team}</h2>
            {record.participant && <p>{record.team}</p>}
            <p>{record.event} · {record.date.slice(0, 10)}</p>
            <p className="break-all font-mono text-xs text-muted">{id}</p>
          </>
        )}
      </section>
    </main>
  );
}
