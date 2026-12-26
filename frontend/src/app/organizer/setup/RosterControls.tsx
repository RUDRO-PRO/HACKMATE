import { useEffect, useRef, useState } from 'react';
import { Copy, Eye, EyeOff, MoreHorizontal, Plus, Printer, RefreshCw, Trash2 } from 'lucide-react';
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

export function Archive({
  eventId,
  locked,
  restore,
  open: controlledOpen,
  onOpenChange,
  hideTrigger = false,
}: {
  eventId: string;
  locked: boolean;
  restore: (target: Target) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen ?? internalOpen;
  const setOpen = (val: boolean) => {
    setInternalOpen(val);
    onOpenChange?.(val);
  };
  const [rows, setRows] = useState<(Target & { reason: string; teamCode: string })[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    setRows(undefined);
    setError('');
    void api<NonNullable<typeof rows>>(eventPath(eventId) + '/archived-teams').then(setRows).catch(e => setError(messageOf(e)));
  }, [eventId, open]);
  return <>
    {!hideTrigger && (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        Removed / Archived Teams
      </button>
    )}
    {open && <Modal title="Removed / Archived Teams" close={() => setOpen(false)}>
      {rows && <p className="text-sm text-[#57534E]">Archived teams · {rows.length}</p>}
      {error ? <p className="error">{error}</p> : !rows ? 'Loading…' : !rows.length ? 'No archived teams.' : rows.map(row =>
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
  const [version, setVersion] = useState(team.rosterVersion);
  const [rows, setRows] = useState<Participant[]>([]);
  const [confirmation, setConfirmation] = useState('');
  const split = (val: string) => val.split(/[,;|\n]/).map(n => n.trim()).filter(Boolean);
  const unresolved = rows.some(p => /[;|\n]/.test(p.fullName) || (p.fullName.includes(',') && !p.confirmedName));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const patch = (index: number, change: Partial<Participant>) => setRows(rows.map((row, i) => i === index ? { ...row, ...change } : row));
  function cancel() {
    const changed = name !== team.name || JSON.stringify(rows) !== JSON.stringify(team.participants ?? []);
    if (!changed || window.confirm('Discard unsaved member edits for ' + team.name + '?')) setOpen(false);
  }
  function openEditor() {
    setVersion(team.rosterVersion);
    setConfirmation('');
    setName(team.name);
    setRows(team.participants ?? []);
    setError('');
    setOpen(true);
  }

  const members = team.members ?? [];

  return <div className="min-w-[180px]">
    {members.length > 0 ? (
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {members.map((memberName, idx) => (
            <span
              key={`${memberName}-${idx}`}
              className="rounded border border-[#111111]/40 bg-[#FAF9F5] px-2 py-0.5 text-xs font-medium text-[#111111]"
            >
              {memberName}
            </span>
          ))}
        </div>
        {team.needsReview && (
          <span className="inline-block rounded border border-[#803600] bg-[#fff2d5] px-2 py-0.5 font-mono text-[10px] font-bold text-[#803600]">
            Review legacy names
          </span>
        )}
        <button
          type="button"
          title="Edit team and participants"
          onClick={openEditor}
          className="block text-xs font-bold text-[#111111] underline decoration-[#111111]/50 underline-offset-2 hover:text-[#F15A14] hover:decoration-[#F15A14]"
        >
          Edit members
        </button>
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-block rounded border border-[#803600] bg-[#fff2d5] px-2 py-0.5 font-mono text-[11px] font-bold text-[#803600]">
          No names
        </span>
        <button
          type="button"
          title="Edit team and participants"
          onClick={openEditor}
          className="inline-flex items-center gap-1 rounded-md border-2 border-[#111111] bg-[#FFFFFF] px-2.5 py-1 text-xs font-bold text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
        >
          <Plus size={12} strokeWidth={2.6} />
          Add members
        </button>
      </div>
    )}

    {open && <Modal title="Team & member editor" close={cancel} busy={busy}>
      <form className="space-y-4" onSubmit={async e => {
        e.preventDefault();
        if (busy) return;
        const removed = team.participants?.filter(p => !rows.some(row => row.memberId === p.memberId)) ?? [];
        if (removed.length && !window.confirm('Remove ' + removed.map(p => p.fullName).join(', ') + ' from ' + team.name + '? This also removes their certificate access.')) return;
        setBusy(true);
        try {
          await api(eventPath(team.hackathonId) + '/teams/' + team.id + '/members', { method: 'PATCH', retries: 0, body: { name, rosterVersion: version, confirmation: locked ? confirmation : undefined, participants: rows.map(row => team.participants?.some(old => old.memberId === row.memberId) ? row : { ...row, memberId: undefined }) } });
          reload(); setOpen(false);
        } catch (err) { setError(messageOf(err)); } finally { setBusy(false); }
      }}>
        <label className="block">Team name<input readOnly={locked} required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></label>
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
  </div>;
}

export function PinControls({ team, visible, toggle, print, guard, locked }: {
  team: SavedTeam; visible: boolean; toggle: () => void; print: () => void; guard: (g: Guard) => void; locked: boolean;
}) {
  const [notice, setNotice] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const EyeIcon = visible ? EyeOff : Eye;

  return <div className="min-w-[230px]">
    <div className="flex flex-wrap items-center gap-1.5">
      {team.pin ? (
        <span className="inline-flex min-w-[104px] items-center justify-center rounded-md border-2 border-[#111111] bg-[#FAF9F5] px-2.5 py-1 font-mono text-sm font-bold tracking-[0.18em] text-[#111111]">
          {visible ? team.pin : '••••••'}
        </span>
      ) : (
        <span className="inline-flex items-center rounded-md border border-[#111111]/30 bg-[#FAF9F5] px-2.5 py-1 font-mono text-xs font-semibold text-[#57534E]">
          PIN unavailable
        </span>
      )}

      {team.pin && (
        <>
          <button
            type="button"
            aria-label={visible ? 'Hide PIN' : 'Reveal PIN'}
            title={visible ? 'Hide PIN' : 'Reveal PIN'}
            onClick={toggle}
            className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-md border-2 border-[#111111] bg-[#FFFFFF] text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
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
            className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-md border-2 border-[#111111] bg-[#FFFFFF] text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
          >
            <Copy size={14} strokeWidth={2.2} />
          </button>
          <button
            type="button"
            aria-label="Print private credential slip"
            title="Print private credential slip"
            onClick={print}
            className="inline-grid h-8 w-8 shrink-0 place-items-center rounded-md border-2 border-[#111111] bg-[#FFFFFF] text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
          >
            <Printer size={14} strokeWidth={2.2} />
          </button>
        </>
      )}

      <div ref={menuRef} className="relative">
        <button
          type="button"
          aria-label={`More actions for ${team.name}`}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          title="More actions"
          onClick={() => setMenuOpen((curr) => !curr)}
          className={`inline-grid h-8 w-8 shrink-0 place-items-center rounded-md border-2 border-[#111111] transition-colors ${
            menuOpen
              ? 'bg-[#111111] text-[#FAF9F5]'
              : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#F15A14] hover:text-[#111111]'
          }`}
        >
          <MoreHorizontal size={15} strokeWidth={2.4} />
        </button>

        {menuOpen && (
          <div
            role="menu"
            className="absolute right-0 top-9 z-30 min-w-[164px] rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-1.5 shadow-[4px_4px_0px_#111111]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                guard({ action: 'reset-pin', target: team });
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-bold text-[#111111] transition-colors hover:bg-[#FAF9F5]"
            >
              <RefreshCw size={14} strokeWidth={2.2} />
              Reset PIN
            </button>
            {!locked && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  guard({ action: team.protected ? 'archive' : 'remove', target: team });
                }}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-bold text-[#9f2412] transition-colors hover:bg-[#ffedea]"
              >
                <Trash2 size={14} strokeWidth={2.2} />
                {team.protected ? 'Archive team' : 'Delete team'}
              </button>
            )}
          </div>
        )}
      </div>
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

    {team.protected && (
      <p className="mt-1 text-[11px] font-medium text-[#57534E]">
        Scores or notes saved · archive only
      </p>
    )}
  </div>;
}
