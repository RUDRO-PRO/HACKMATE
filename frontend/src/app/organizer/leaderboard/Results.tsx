import { useState } from 'react';
import { api, eventPath, messageOf, type Hackathon, type LeaderboardResponse } from '@/lib/api';
import ConfirmationDialog, { Modal } from '@/components/ConfirmationDialog';

export async function exportBoard(event: Hackathon, format: 'CSV' | 'PDF') {
  const data = await api<LeaderboardResponse>(eventPath(event.id) + '/leaderboard?roundNumber=all&ranking=legacy&limit=all');
  const policy = event.normalizationEnabled ? 'Judge-adjusted scores' : 'Raw scores';
  const ties = ['Overall', ...event.tieBreakers, 'Joint rank'].join(' > ');
  const rows = data.leaderboard.map(t => ({
    Rank: t.evaluationCount ? String(t.rank) : 'Not evaluated', Team: t.name, ID: t.teamCode, Method: policy,
    RawScore: t.evaluationCount ? t.rawAvgScore.toFixed(2) : '—',
    // Keep negative Z-scores numeric so CSV formula escaping doesn't prefix an apostrophe.
    ZScore: t.evaluationCount ? Number(t.zScore.toFixed(2)) : '—',
    NormalizedScore: t.evaluationCount ? t.normalizedScore.toFixed(2) : '—',
    Breakdown: t.roundScores.map(r => {
      const round = event.rounds?.find(v => v.roundNumber === r.roundNumber);
      return 'R' + r.roundNumber + ' (' + r.weight + 'x): ' +
        (r.evaluationCount ? `Raw ${r.rawAvgScore.toFixed(2)}, Z ${r.zScore.toFixed(2)}, Normalized ${r.normalizedScore.toFixed(2)}` : 'Not evaluated') +
        ' ' + Object.entries(r.categoryScores).map(([key,value]) => (round?.criteria.find(c => c.id === key)?.name ?? key) + ' ' + value.toFixed(2)).join(', ');
    }).join(' | '), TieBreakers: ties,
  }));
  if (format === 'CSV') {
    const { default: Papa } = await import('papaparse');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\uFEFF', Papa.unparse(rows,{ escapeFormulae:true })], { type:'text/csv' }));
    a.download = 'final-leaderboard.csv'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return;
  }
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF();
  let y = 16;
  function line(text: string, size = 10) {
    doc.setFontSize(size);
    for (const part of doc.splitTextToSize(text, 178)) {
      if (y > 280) { doc.addPage(); y = 16; }
      doc.text(part, 16, y); y += size * .5;
    }
  }
  line(event.name, 16); line(policy); line(ties); y += 6;
  for (const r of rows) {
    line('#' + r.Rank + '   ' + r.Team + '   ' + r.ID, 12);
    line(`Raw ${r.RawScore}   Z-score ${typeof r.ZScore === 'number' ? r.ZScore.toFixed(2) : '—'}   Normalized ${r.NormalizedScore}`);
    line(r.Breakdown); y += 5;
  }
  doc.save('final-leaderboard.pdf');
}

type History = { actorName: string; round: number; at: string; previous?: {scores: object}; next: {scores: object} };
export function HistoryButton({ eventId, teamId }: { eventId: string; teamId: string }) {
  const [rows, setRows] = useState<History[]>();
  const [error, setError] = useState('');
  return <>
    <button className="text-xs underline" onClick={async () => {
      try { setRows(await api<History[]>(eventPath(eventId) + '/score-history?teamId=' + teamId)); }
      catch (err) { setError(messageOf(err)); }
    }}>Score history</button>
    {error && <p role="alert">{error}</p>}
    {rows && <Modal title="Score history" close={() => setRows(undefined)}>
      {!rows.length && 'No recorded changes.'}
      {rows.map((r,i) => <div key={i} className="border-b border-outline py-3 text-sm">
        {r.actorName} · R{r.round} · {new Date(r.at).toLocaleString()}
        <p className="break-words font-mono">{JSON.stringify(r.previous?.scores ?? {})} → {JSON.stringify(r.next.scores)}</p>
      </div>)}
      <button className="btn mt-4" onClick={() => setRows(undefined)}>Close</button>
    </Modal>}
  </>;
}

export function Results({ event, board, refresh }: { event: Hackathon; board: LeaderboardResponse; refresh: () => Promise<void> }) {
  const [action, setAction] = useState('');
  const [error, setError] = useState('');
  const [acceptMissing, setAcceptMissing] = useState(false);
  const [working, setWorking] = useState(false);
  const missing = board.teamCoverage.filter(t => t.isUnderJudged);
  const closed = event.closedRounds.includes(event.activeRound);
  const locked = event.status === 'published' || !!event.finalizedAt;
  const all = board.roundNumber === 'all';
  async function run(job: () => Promise<void>) {
    setWorking(true); setError('');
    try { await job(); } catch (err) { setError(messageOf(err)); } finally { setWorking(false); }
  }
  return <section className="space-y-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>{board.summary.fullyEvaluated} / {board.summary.totalTeams} teams fully evaluated</strong>
      <span className="pill">{event.status === 'published' ? 'Published' : locked ? 'Finalized' : event.status === 'draft' ? 'Draft' : closed ? 'Round closed' : 'Live'}</span>
    </div>
    {event.status === 'live' && !locked && <>
      <button className="btn w-full min-h-[44px]" onClick={() => setAction(closed ? 'Reopen round' : 'Close round')}>{closed ? 'Reopen' : 'Close'} round {event.activeRound}</button>
      {!all ? <p>Select all rounds to finalize results.</p> : <>
        {!!missing.length && <label className="block"><input type="checkbox" checked={acceptMissing} onChange={e => setAcceptMissing(e.target.checked)} /> I reviewed the missing evaluations and accept incomplete coverage.</label>}
        <button className="btn-primary w-full min-h-[44px]" disabled={!board.summary.totalTeams || !!missing.length && !acceptMissing} onClick={() => setAction('Finalize results')}>Finalize results</button>
      </>}
    </>}
    {locked && <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{(['CSV','PDF'] as const).map(format =>
      <button key={format} disabled={working} className="btn w-full min-h-[44px] sm:w-auto" onClick={() => void run(() => exportBoard(event, format))}>Final leaderboard {format}</button>)}</div>}
    {error && <p className="error">{error}</p>}
    {action && <ConfirmationDialog title={action} exact={event.name} close={() => setAction('')}
      description={action === 'Finalize results' ? 'This permanently locks rankings and stops all score submissions. Sync offline devices first.' : 'This changes submission access for round ' + event.activeRound + '. Sync outstanding work first.'}
      confirm={async ({confirmation}) => {
        const finalize = action === 'Finalize results';
        await api(eventPath(event.id) + (finalize ? '/finalize' : '/round-state'), {method:'PATCH',successToast: finalize ? 'Rankings finalized.' : 'Round updated.',body: finalize ? { confirmation, acceptMissing } : { confirmation, round:event.activeRound, closed:!closed }});
        await refresh();
      }} />}
  </section>;
}
