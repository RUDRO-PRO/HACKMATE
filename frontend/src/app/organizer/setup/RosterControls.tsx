import { Skeleton } from '@/components/Skeleton';
import { useEffect, useState } from 'react';
import { Copy, Eye, EyeOff, MoreHorizontal, RefreshCw, Trash2 } from 'lucide-react';
import TeamDetails from '@/components/TeamDetails';
import { ActionMenu } from './SetupControls';
import s from './setup.module.css';
import { api, copyText, eventPath, messageOf, type SavedTeam } from '@/lib/api';
import ConfirmationDialog, { Modal } from '@/components/ConfirmationDialog';
import type { Participant } from '@hackmate/shared/teamMetadata';

type Target = { id: string; name: string };
type Action = 'clear' | 'remove' | 'archive' | 'reset-pin' | 'restore';
export type Guard = { action: Action; target: Target };
const labels = {
  clear: ['Clear roster', 'All active teams will move to the archive. Their credentials and certificates will be unavailable until restored.'],
  remove: ['Remove team', 'The team will move to the archive. Login and certificate access will stop until restored.'],
  archive: ['Archive team', 'Scores or mentor notes exist. Ordinary deletion is blocked. This removes the team from active results and preserves the history. The reason will be recorded.'],
  'reset-pin': ['Reset PIN', 'The old PIN and printed private slips will stop working. Public QR cards remain valid.'],
  restore: ['Restore team', 'Restore this team with its original ID, PIN, participants and recorded work.'],
};

export function RosterGuard({ eventId, guard: { action, target }, close, reload }: {
  eventId: string; guard: Guard; close: () => void; reload: () => void;
}) {
  const endpoint = eventPath(eventId) + '/teams' + (action === 'clear' ? '' : '/' + target.id + (action === 'remove' ? '' : '/' + action));
  return <ConfirmationDialog title={labels[action][0]!} description={labels[action][1]!} exact={target.name}
    requireReason={action === 'archive'} close={close} confirm={async body => {
      await api(endpoint, { method: action === 'clear' || action === 'remove' ? 'DELETE' : 'POST', body });
      reload();
    }} />;
}


export function Archive({ eventId, locked, restore, revision }: {
  eventId: string; locked: boolean; restore: (target: Target) => void; revision: number;
}) {
  const [open, setOpen] = useState(false);
  const [retry, setRetry] = useState(0);
  const [rows, setRows] = useState<(Target & { reason: string; teamCode: string })[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    setError('');
    const controller = new AbortController();
    void api<NonNullable<typeof rows>>(eventPath(eventId) + '/archived-teams', { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setRows((data ?? []).filter(row => typeof row?.id === 'string' && typeof row.name === 'string')); })
      .catch(e => { if (!controller.signal.aborted) setError(messageOf(e)); });
    return () => controller.abort();
  }, [eventId, revision, retry]);
  return <>
    <button className={s.filter} aria-pressed={open} onClick={() => { setOpen(true); setRetry(n => n+1); }}>
      Archived ({error ? '?' : rows?.length ?? '…'})
    </button>
    {open && <Modal title="Removed / Archived Teams" close={() => setOpen(false)}>
      {rows && <p className="text-sm text-[#57534E]">Archived teams · {rows.length}</p>}
      {error ? <p className="error">{error} <button className="btn" onClick={() => setRetry(v => v + 1)}>Retry</button></p> : !rows ? <Skeleton label="Loading archived teams"/> : !rows.length ? 'No archived teams.' : rows.map(row =>
        <div key={row.id} className="flex items-center justify-between gap-3 border-t border-outline py-3">
          <div>
            <p className="font-bold text-[#111111]">{row.name}</p>
            <p className="font-mono text-xs text-[#57534E]">{row.teamCode} · {row.reason}</p>
          </div>
          <button type="button" className="btn" disabled={locked} onClick={() => { setOpen(false); restore(row); }}>Restore</button>
        </div>)}
      {locked && <p className="mt-2 text-xs text-[#57534E]">Published rosters are locked.</p>}
      <button type="button" className="btn mt-4" onClick={() => setOpen(false)}>Close</button>
    </Modal>}
  </>;
}

export function MemberEditor({ team, reload, locked }: { locked: boolean; team: SavedTeam; reload: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(team.name);
  const [tableNumber, setTableNumber] = useState(team.tableNumber);
  const [version, setVersion] = useState(team.rosterVersion);
  const [rows, setRows] = useState<Participant[]>([]);
  const [confirmation, setConfirmation] = useState('');
  const split = (val: string) => val.split(/[,;|\n]/).map(n => n.trim()).filter(Boolean);
  const unresolved = rows.some(p => /[;|\n]/.test(p.fullName) || (p.fullName.includes(',') && !p.confirmedName));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const patch = (index: number, change: Partial<Participant>) => setRows(rows.map((row, i) => i === index ? { ...row, ...change } : row));
  function cancel() {
    const changed = tableNumber !== team.tableNumber || name !== team.name || JSON.stringify(rows) !== JSON.stringify(team.participants ?? []);
    if (!changed || window.confirm('Discard unsaved member edits for ' + team.name + '?')) setOpen(false);
  }
  function openEditor() {
    setVersion(team.rosterVersion);
    setConfirmation('');
    setName(team.name);
    setTableNumber(team.tableNumber);
    setRows(team.participants ?? []);
    setError('');
    setOpen(true);
  }

  return <>
    <button className={s.button} title="Edit team and participants" onClick={openEditor}>Edit</button>
    {open && <Modal title="Team & member editor" close={cancel} busy={busy}>
      <TeamDetails team={{ ...team, members: undefined }}/>
      <form className="space-y-4" onSubmit={async e => {
        e.preventDefault();
        if (busy) return;
        const removed = team.participants?.filter(p => !rows.some(row => row.memberId === p.memberId)) ?? [];
        if (removed.length && !window.confirm('Remove ' + removed.map(p => p.fullName).join(', ') + ' from ' + team.name + '? This also removes their certificate access.')) return;
        setBusy(true);
        try {
          await api(eventPath(team.hackathonId) + '/teams/' + team.id + '/members', { successToast: 'Team members saved.', method: 'PATCH', retries: 0, body: { name, tableNumber, rosterVersion: version, confirmation: locked ? confirmation : undefined, participants: rows.map(row => team.participants?.some(old => old.memberId === row.memberId) ? row : { ...row, memberId: undefined }) } });
          reload(); setOpen(false);
        } catch (err) { setError(messageOf(err)); } finally { setBusy(false); }
      }}>
        <label className="block">Team name<input readOnly={locked} required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
        <label className="block">Room / Table<input readOnly={locked} required maxLength={60} value={tableNumber} onChange={e => setTableNumber(e.target.value)} /></label>
        {rows.map((row, i) => <fieldset className="panel space-y-2 p-3" key={row.memberId}>
          <label>Member {i + 1}<input required maxLength={200} value={row.fullName} onChange={e => patch(i, { fullName: e.target.value, confirmedName: false })} /></label>
          {split(row.fullName).length > 1 && <div className="space-y-2 text-sm">
            <p>Possible participants · {split(row.fullName).join(' · ')}</p>
            <button type="button" className="btn" onClick={() => setRows(rows.flatMap((p, j) => i !== j ? [p] :
              split(p.fullName).map((fullName, k) => k === 0 ? { ...p, fullName, confirmedName: false } :
                { memberId: crypto.randomUUID(), fullName, status: p.status, isEligible: p.isEligible })))}>
              Split into {split(row.fullName).length} members
            </button>
          </div>}
          {row.fullName.includes(',') && !/[;|\n]/.test(row.fullName) && <label className="block">
            <input type="checkbox" checked={!!row.confirmedName} onChange={e => patch(i, { confirmedName: e.target.checked })} /> Keep as one complete name
          </label>}
          <div className="flex flex-wrap items-center gap-3">
            <label><input type="checkbox" checked={row.isEligible} onChange={e => patch(i, { isEligible: e.target.checked })} /> Eligible</label>
            <select aria-label={'Attendance for ' + row.fullName} value={row.status}
              onChange={e => patch(i, { status: e.target.value as Participant['status'] })}>
              <option value="active">Active</option><option value="withdrawn">Withdrawn</option><option value="absent">Absent</option>
            </select>
            <button type="button" className="underline" onClick={() => setRows(rows.filter((_, j) => i !== j))}>Remove</button>
          </div>
        </fieldset>)}
        <button className="btn" type="button" onClick={() => setRows([...rows, { memberId: crypto.randomUUID(), fullName: '', status: 'active', isEligible: true }])}>Add member</button>
        {error && <p role="alert" className="error">{error}</p>}
        {unresolved && <p>Split combined names or confirm each name containing a comma.</p>}
        {locked && <label className="block">Type {team.name} to confirm this logged correction. Changed certificates will be replaced on release. Rankings stay fixed.
          <input value={confirmation} required onChange={e => setConfirmation(e.target.value)} /></label>}
        <div className="flex gap-2"><button className="btn-primary" disabled={busy || unresolved || (locked && confirmation !== team.name)}>Save members</button>
          <button className="btn" type="button" disabled={busy} onClick={cancel}>Cancel</button></div>
      </form>
    </Modal>}
  </>;
}

export function PinControls({ team, visible, toggle }: {
  team: SavedTeam; visible: boolean; toggle: () => void;
}) {
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2500);
    return () => clearTimeout(timer);
  }, [notice]);
  const EyeIcon = visible ? EyeOff : Eye;
  return <>
    <div className={s.pin}>
      <span>{team.pin ? visible ? team.pin : '••••••' : 'Unavailable'}</span>
      {team.pin && (
        <>
          <button
            type="button"
            aria-label={visible ? 'Hide PIN' : 'Reveal PIN'}
            title={visible ? 'Hide PIN' : 'Reveal PIN'}
            onClick={toggle}
            className={s.button}
          >
            <EyeIcon size={14} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            aria-label="Copy PIN"
            title="Copy PIN"
            onClick={() =>
              void copyText(team.pin!)
                .then(() => setNotice('Copied ✓'))
                .catch(e => setNotice(messageOf(e)))
            }
            className={s.button}
          >
            <Copy size={14} strokeWidth={2.2} />
          </button>
        </>
      )}
    </div>
    {notice && (
      <span
        role="status"
        className={`mt-1.5 inline-block rounded px-2 py-0.5 font-mono text-[11px] font-bold ${
          notice.includes('Copied')
            ? 'border border-[#111111] bg-[#15803D] text-[#FFFFFF]'
            : 'text-[#9f2412]'
        }`}
      >
        {notice}
      </span>
    )}
  </>;
}

export function TeamMenu({ team, locked, guard, reprint }: {
  team: SavedTeam; locked: boolean; guard: (value: Guard) => void; reprint: () => void;
}) {
  return <ActionMenu label={'More actions for ' + team.name} trigger={<MoreHorizontal size={16}/>}>
    <button onClick={reprint}>Reprint QR card</button>
    <button onClick={() => guard({ action: 'reset-pin', target: team })}><RefreshCw size={14}/> Reset PIN</button>
    {!locked && <button onClick={() => guard({ action: team.protected ? 'archive' : 'remove', target: team })}>
      <Trash2 size={14}/> Archive team
    </button>}
  </ActionMenu>;
}
