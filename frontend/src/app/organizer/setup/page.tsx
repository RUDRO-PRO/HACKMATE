'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Archive, MemberEditor, PinControls, TeamMenu, RosterGuard, type Guard } from './RosterControls';
import { useDebouncedValue, useDraft, usePreference, rosterRequest } from '@/lib/organizerState';
import { teamMembers, type Delimiter } from '@hackmate/shared/teamMetadata';
import Readiness from '@/components/Readiness';
import s from './setup.module.css';
import { Skeleton } from '@/components/Skeleton';
import { notify } from '@/lib/feedback';

const SetupDialog = dynamic(() => import('./SetupControls').then(m => m.SetupDialog), { ssr: false });
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Layers,
  LoaderCircle,
  LockKeyhole,
  CalendarDays,
  Users,
  RefreshCw,
  Plus,
  Radio,
  Search,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  api,
  copyText,
  eventPath,
  messageOf,
  useConsole,
  type Credential,
  type Hackathon,
  type Overview,
  type RoundInput,
  type SavedTeam,
  type TeamInput,
} from '@/lib/api';
import {
  CANONICAL_FIELDS, ROSTER_WARNING,
  populatedOptionalColumns,
  rosterCell,
  type CanonicalField,
  type ColumnMapping,
  inspectCsv, prepareMappedRoster, type InspectedCsv,
} from '@/lib/roster';

function downloadSampleCsv() {
  const rows = [
    'team_id,team_name,project_title,track,team_lead_name,members',
    'T01,Orbit,Campus Atlas,Education,Aarav Sharma,"Aarav Sharma; Priya Nair; Rohan Verma; Ananya Roy"',
    'T02,Beacon,Open Trails,Environment,Meera Shah,"Meera Shah, Kabir Sen, Dev Patel"',
  ];
  const url = URL.createObjectURL(new Blob([rows.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'sample-teams.csv';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function eventDate(value: string) {
  return value && Number.isFinite(Date.parse(value))
    ? new Date(value).toLocaleDateString(undefined, { timeZone: 'UTC' }) : 'Date unavailable';
}

function validDraftRounds(list: RoundInput[]) {
  return Array.isArray(list) && list.length > 0 && list.length <= 5 && list.every(round =>
    typeof round?.name === 'string' && Array.isArray(round.criteria) && round.criteria.length > 0 &&
    round.criteria.every(item => typeof item?.id === 'string' && typeof item.name === 'string'));
}

function makeCriterionId(): string {
  return `crit_${Array.from(crypto.getRandomValues(new Uint8Array(6)), n => n.toString(16).padStart(2, '0')).join('')}`;
}

function emptyRoundDraft(roundNumber = 1): RoundInput {
  return {
    roundNumber,
    name: '',
    weight: 1,
    criteria: [{ id: makeCriterionId(), name: '', maxScore: Number.NaN }],
  };
}

function toRoundInputs(event: Hackathon | null): RoundInput[] {
  if (!event?.rounds?.length) return [emptyRoundDraft(1)];
  return event.rounds.map((round, idx) => ({
    roundNumber: idx + 1,
    name: round.name,
    weight: round.weight || 1,
    criteria: round.criteria.map((c) => ({ id: c.id, name: c.name, maxScore: c.maxScore })),
  }));
}

export default function SetupPage() {
  const { active, commitEvent, session } = useConsole();

  // Command bar & readiness state
  const [overview, setOverview] = useState<Overview | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [copiedEventId, setCopiedEventId] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Create New Hackathon form state
  const [createRounds, setCreateRounds] = useState<RoundInput[]>(() => [emptyRoundDraft(1)]);
  const [createError, setCreateError] = useState('');

  // Active Event Multi-Round Builder state
  const [rounds, updateRounds] = useState<RoundInput[]>(() => [emptyRoundDraft(1)]);
  const [targetJudgeCount, updateTarget] = useState(1);

  // Flexible CSV Importer state
  const [csv, setCsv] = useState('');
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({});

  // Saved Roster state
  const [roster, setRoster] = useState<SavedTeam[]>([]);
  const [rosterSearch, setRosterSearch] = usePreference('rosterSearch', '');
  const [rosterFilter, setRosterFilter] = useState<'active' | 'missing'>('active');
  const [copiedTeamId, setCopiedTeamId] = useState<string | null>(null);
  const teamCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rosterPage, setRosterPage] = useState(0);
  const [loadingRoster, setLoadingRoster] = useState(Boolean(active));
  const [rosterError, setRosterError] = useState('');
  const [reload, setReload] = useState(0);
  const [revealedId, setRevealedId] = useState<string | null>(null);
  useEffect(() => {
    if (!revealedId) return;
    const hide = () => setRevealedId(null);
    const timer = setTimeout(hide, 30000);
    document.addEventListener('visibilitychange', hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', hide);
    };
  }, [revealedId]);
  const [policyEdit, setPolicy] = useState<{ adjusted: boolean; order: string } | null>(null);
  const policy = policyEdit ?? { adjusted: active?.normalizationEnabled ?? false, order: active?.tieBreakers?.join(', ') ?? '' };
  const [guard, setGuard] = useState<Guard | null>(null);
  const [delimiter, setDelimiter] = useState<Delimiter>('auto');
  const [mapped, setMapped] = useState(false);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [importKey, setImportKey] = useState('');
  const [page, setPage] = useState(0);
  const [creation, setCreation] = useState({ name: '', date: new Date().toISOString().slice(0,10), status: 'draft', targetJudgeCount: '1', normalization: false });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);

  const mounted = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const csvTouched = useRef(false);
  const [progress, setProgress] = useState<{
    teams: TeamInput[]; key: string; done: number; auto: boolean; activity: string;
  } | null>(null);
  const importLock = useRef(false);

  const setRounds: typeof updateRounds = next => { setDirty(true); updateRounds(next); };
  const setTargetJudgeCount: typeof updateTarget = next => { setDirty(true); updateTarget(next); };
  const createDraft = useDraft('new', { creation, createRounds }, draft => {
    const form = draft?.creation;
    if (typeof form?.name === 'string' && typeof form.date === 'string' && typeof form.targetJudgeCount === 'string'
        && ['draft', 'live'].includes(form.status) && typeof form.normalization === 'boolean') setCreation(form);
    if (validDraftRounds(draft?.createRounds)) setCreateRounds(draft.createRounds.slice(0, 1));
  });
  const draft = useDraft(active?.id ?? '', {
    csv, columnMapping, mapped, delimiter, edits, importKey,
    config: dirty ? { rounds, targetJudgeCount } : null,
  }, saved => {
    if (!csvTouched.current && typeof saved?.csv === 'string') {
      setCsv(saved.csv);
      setColumnMapping(saved.columnMapping ?? {});
      setMapped(Boolean(saved.mapped));
      setDelimiter(['auto','comma','keep','single'].includes(saved.delimiter) ? saved.delimiter : 'auto');
      setEdits(saved.edits ?? {});
      setImportKey(saved.importKey || (saved.csv ? crypto.randomUUID() : ''));
    }
    if (active?.status === 'draft' && saved?.config && validDraftRounds(saved.config.rounds) && Number.isFinite(saved.config.targetJudgeCount)) {
      setDirty(true); setRounds(saved.config.rounds); setTargetJudgeCount(saved.config.targetJudgeCount);
    }
  });
  function statusBadge(state: typeof draft) {
    return <div role="status" className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">Workspace edits
      {state.status === 'failed' ? <button className="btn" onClick={state.retry} type="button">Not saved — retry</button>
        : state.status === 'conflict' ? 'Another version was saved. Review the recovered draft.'
        : <span className="pill">{state.status === 'saved' ? 'All changes saved' : state.status === 'loading' ? <Skeleton variant="inline" label="Loading draft"/> : 'Saving changes...'}</span>}
    </div>;
  }
  const reloadRoster = () => { setRevealedId(null); setReload(v => v + 1); };
  const withdrawnCount = useMemo(() => roster.reduce((n, team) =>
    n + (team.participants?.filter(p => p.status === 'withdrawn').length ?? 0), 0), [roster]);
  const participantCount = useMemo(() => roster.reduce((total, team) => total + (team.members?.length ?? 0), 0), [roster]);
  const withPins = useMemo(() => roster.filter((team) => team.pin), [roster]);

  useEffect(() => {
    mounted.current = true;
    window.addEventListener('hm-refresh', reloadRoster);
    return () => {
      window.removeEventListener('hm-refresh', reloadRoster);
      mounted.current = false;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (teamCopyTimerRef.current) clearTimeout(teamCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!createOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) setCreateOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [createOpen, busy]);

  useEffect(() => {
    if (dirty) return;
    updateRounds(toRoundInputs(active));
    updateTarget(active?.targetJudgeCount ?? 1);
  }, [active, dirty]);

  useEffect(() => {
    if (!active) return;
    let ignore = false;
    setRosterError('');
    const { cached, request } = rosterRequest(active.id, session.token, reload > 0);
    if (cached) { setRoster(cached[0]); setOverview(cached[1]); }
    setLoadingRoster(!cached);
    if (!cached) { setRoster([]); setOverview(null); }
    void request.then(([teams, ov]) => {
      if (!ignore) { setRoster(teams); setOverview(ov); window.dispatchEvent(new CustomEvent('hackmate:roster',{detail:ov})); }
    }).catch(reason => { if (!ignore) setRosterError(messageOf(reason)); })
      .finally(() => { if (!ignore) setLoadingRoster(false); });
    return () => { ignore = true; };
  }, [active?.id, reload, session.token]);

  const { inspected, parsed, generatedTables, csvError } = useMemo(() => {
    const empty = { parsed: [] as TeamInput[], generatedTables: [] as string[] };
    let inspected: InspectedCsv | null = null;
    if (!csv.trim()) return { ...empty, inspected, csvError: csv ? ROSTER_WARNING : '' };
    try {
      inspected = inspectCsv(csv);
      const { teams, generated } = prepareMappedRoster(inspected.headers, inspected.rows,
        mapped ? columnMapping : inspected.autoMapping, roster, delimiter);
      return { inspected, parsed: teams, generatedTables: generated, csvError: teams.length ? '' : ROSTER_WARNING };
    } catch (reason) {
      const detail = messageOf(reason);
      return { ...empty, inspected, csvError: detail === ROSTER_WARNING ? detail : ROSTER_WARNING + ' ' + detail };
    }
  }, [csv, mapped, columnMapping, roster, delimiter]);
  const effectiveMapping = mapped ? columnMapping : inspected?.autoMapping ?? {};

  function handleCsvChange(value: string) {
    csvTouched.current = true;
    setCsv(value); setPage(0); setMapped(false); setColumnMapping({}); setEdits({});
    setImportKey(value ? crypto.randomUUID() : '');
    setError(''); setNotice('');
  }

  function updateMapping(field: CanonicalField, header: string) {
    const next = { ...effectiveMapping };
    if (header) next[field] = header;
    else delete next[field];
    setPage(0); setEdits({}); setMapped(true); setColumnMapping(next);
  }

  const reviewed = useMemo(() => parsed.map(team => {
    const text = Object.hasOwn(edits,team.tableNumber) ? edits[team.tableNumber] : undefined;
    if (typeof text !== 'string') return team;
    const members = teamMembers(text.split('\n')) ?? [];
    return { ...team, members };
  }), [parsed, edits]);

  async function readFile(file?: File): Promise<void> {
    if (!file || busy || importLock.current) return;
    try {
      if (file.size === 0) throw new Error('This file is empty. Choose a CSV file with data.');
      if (file.size > 1_000_000) throw new Error('Choose a CSV file no larger than 1 MB (1,000,000 bytes).');
      const allowedTypes = ['', 'text/csv', 'application/csv', 'application/vnd.ms-excel', 'text/plain'];
      const invalidCsv = 'This file is not a plain-text CSV. Export your sheet as .csv and try again.';
      if (!file.name.toLowerCase().endsWith('.csv') || !allowedTypes.includes(file.type)) throw new Error(invalidCsv);

      const header = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
      const startsWith = (...bytes: number[]) => bytes.every((byte, i) => header[i] === byte);
      if (header.includes(0) ||
          startsWith(0x50, 0x4b, 0x03, 0x04) || // ZIP
          startsWith(0x25, 0x50, 0x44, 0x46) || // PDF
          startsWith(0x4d, 0x5a) ||             // EXE
          startsWith(0x7f, 0x45, 0x4c, 0x46) || // ELF
          startsWith(0x89, 0x50, 0x4e, 0x47)) { // PNG
        throw new Error(invalidCsv);
      }
      const value = await file.text();
      setDelimiter('auto');
      handleCsvChange(value || ' ');
      setCsvOpen(true);
    } catch (reason) {
      handleCsvChange(''); setCsvOpen(true); setError(messageOf(reason));
    }
  }

  function validateRoundsList(list: RoundInput[]): string | null {
    if (!list.length || list.length > 5) return 'Configure 1 to 5 rounds.';
    for (const round of list) {
      if (!round.name.trim() || round.name.trim().length > 120) return `Round ${round.roundNumber} needs a name of 1–120 characters.`;
      if (!Number.isFinite(round.weight) || round.weight <= 0 || round.weight > 1000) {
        return `Round ${round.roundNumber} weight must be greater than 0 (max 1000).`;
      }
      if (round.criteria.length > 50) return 'Use at most 50 criteria per round.';
      if (!round.criteria.length) return `Round ${round.roundNumber} must have at least 1 criterion.`;
      const ids = new Set<string>();
      for (const criterion of round.criteria) {
        if (!criterion.name.trim() || criterion.name.trim().length > 120) return `All criteria in Round ${round.roundNumber} need names of 1–120 characters.`;
        if (!Number.isFinite(criterion.maxScore) || criterion.maxScore <= 0 || criterion.maxScore > 100_000) {
          return `Enter max points (0.01–100000) for "${criterion.name.trim()}" in Round ${round.roundNumber}.`;
        }
        if (ids.has(criterion.id)) return `Duplicate criterion ID in Round ${round.roundNumber}.`;
        ids.add(criterion.id);
      }
    }
    return null;
  }

  function cleanRoundsPayload(list: RoundInput[]): RoundInput[] {
    return list.map((round, idx) => ({
      roundNumber: idx + 1,
      name: round.name.trim(),
      weight: Number(round.weight),
      criteria: round.criteria.map((c) => ({
        id: c.id,
        name: c.name.trim(),
        maxScore: Number(c.maxScore),
      })),
    }));
  }

  async function createHackathon(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (busy) return;
    const validationErr = validateRoundsList(createRounds);
    if (validationErr) {
      setCreateError(validationErr);
      return;
    }
    const form = new FormData(event.currentTarget);
    const targetCount = Number(form.get('targetJudgeCount'));
    if (!creation.name.trim()) return setCreateError('Enter a hackathon name.');
    if (!Number.isFinite(Date.parse(creation.date))) return setCreateError('Enter an event date.');
    if (!Number.isInteger(targetCount) || targetCount < 1 || targetCount > 100) return setCreateError('Enter 1–100 judges per team.');
    setBusy('create');
    setCreateError('');
    setError('');
    setNotice('');
    try {
      const created = await api<Hackathon>('/api/organizer/hackathons', {
        successToast: 'Event created.',
        method: 'POST',
        body: {
          name: String(form.get('name')).trim(),
          date: String(form.get('date')),
          rounds: cleanRoundsPayload(createRounds),
          targetJudgeCount: targetCount,
          status: String(form.get('status') || 'draft') as 'draft' | 'live',
          normalizationEnabled: form.get('normalization') === 'on',
          autoEmailAt: null,
        },
      });
      if (!mounted.current) return;
      commitEvent(created, true);
      setCreation({ name: '', date: new Date().toISOString().slice(0,10), status: 'draft', targetJudgeCount: '1', normalization: false });
      setCreateOpen(false);
      setCreateRounds([emptyRoundDraft(1)]);
      setNotice(`Created "${created.name}" (${created.status.toUpperCase()}).`);
    } catch (reason) {
      setCreateError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  async function saveRounds(): Promise<void> {
    if (!active || busy) return;
    if (roundsLocked) return;
    const validationErr = roundValidationError;
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setBusy('rounds');
    setError('');
    setNotice('');
    try {
      const updated = await api<Partial<Hackathon>>(`${eventPath(active.id)}/rounds`, {
        successToast: 'Rounds and criteria saved.',
        method: 'PATCH',
        body: {
          rounds: cleanRoundsPayload(rounds),
          targetJudgeCount: targetJudgeCount,
        },
      });
      commitEvent({ ...active, ...updated });
      setReload((v) => v + 1);
      setDirty(false);
      setNotice('Rounds, weights, and rubric criteria saved.');
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  async function switchActiveRound(nextRound: number): Promise<void> {
    if (!active || busy || nextRound === active.activeRound) return;
    const prevEvent = active;
    setBusy('active-round');
    setError('');
    setNotice('');
    commitEvent({
      ...active,
      activeRound: nextRound,
      rounds: active.rounds.map((r) => ({ ...r, isActive: r.roundNumber === nextRound })),
    });
    try {
      const updated = await api<Partial<Hackathon>>(`${eventPath(active.id)}/active-round`, {
        successToast: 'Active round updated.',
        method: 'PATCH',
        body: { activeRound: nextRound },
      });
      commitEvent({ ...prevEvent, ...updated });
      setNotice(`Active round switched to Round ${nextRound}. Judges & mentors now score Round ${nextRound}.`);
    } catch (reason) {
      commitEvent(prevEvent);
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  async function goLive(): Promise<void> {
    if (!active || busy) return;
    setBusy('go-live');
    setError('');
    setNotice('');
    try {
      const updated = await api<Hackathon>(`${eventPath(active.id)}/go-live`, {
        successToast: 'Event is live.',
        method: 'PATCH',
        body: {},
      });
      commitEvent({ ...active, ...updated });
      setReload((v) => v + 1);
      setNotice(`${active.name} is now LIVE! Judges and mentors can discover the event by email and begin scoring.`);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  function closeCsv() {
    if (importLock.current) return;
    setProgress(null);
    setCsvOpen(false);
  }

  async function importTeams(): Promise<void> {
    if (!active || busy || importLock.current || (!progress && !reviewed.length)) return;
    importLock.current = true;
    setBusy('import');
    setError('');
    setNotice('');
    try {
      // Freeze the reviewed payload across roster refreshes and retries.
      let plan = progress ?? {
        teams: reviewed, key: importKey || crypto.randomUUID(), done: 0,
        auto: !effectiveMapping.tableNumber, activity: 'Generating Team IDs & PINs…',
      };
      setProgress(plan);
      const size = plan.teams.length <= 20 ? 2 : 5;
      while (plan.done < plan.teams.length) {
        const batch = plan.teams.slice(plan.done, plan.done + size);
        const saved = await api<Credential[]>(eventPath(active.id) + '/teams/bulk', {
          method: 'POST',
          body: {
            teams: plan.auto ? batch.map(team => ({ ...team, tableNumber: undefined })) : batch,
            reviewed: true, importKey: plan.key, batchIndex: plan.done / size,
          },
          retries: 2, timeout: 30000,
        });
        if (!mounted.current) return;
        if (!Array.isArray(saved) || saved.length !== batch.length ||
            saved.some(t => !t?.id || !t.teamCode || !t.tableNumber) || new Set(saved.map(t => t.id)).size !== batch.length)
          throw new Error('The server did not confirm every team in this batch. Retry to verify the saved teams.');
        plan = { ...plan, done: plan.done + saved.length,
          activity: '✓ Saved ' + saved.map(t => t.tableNumber + ' ' + t.name).join(', ') };
        setProgress(plan);
      }
      notify('Team roster saved.');
      handleCsvChange('');
      resetFilters();
      reloadRoster();
    } catch (reason) {
      if (mounted.current) {
        notify('Team import interrupted.', 'error');
        setError(messageOf(reason));
        reloadRoster();
      }
    } finally {
      importLock.current = false;
      if (mounted.current) setBusy('');
    }
  }

  const totalImport = progress?.teams.length ?? 0;
  const importPercent = progress ? Math.floor(progress.done * 100 / totalImport) : 0;
  const importComplete = progress?.done === totalImport;

  async function downloadRoster() {
    const { default: Papa } = await import('papaparse');
    const rows = roster.map(team => ({
      team_code: team.teamCode, team_name: team.name, table_number: team.tableNumber, leader_email: team.leaderEmail,
      team_lead_name: team.leaderName, members: team.members?.join('; '), project_title: team.projectTitle,
      track: team.track, problem_statement: team.problemStatement, github_url: team.githubUrl, live_url: team.liveUrl,
    }));
    const file = new Blob([Papa.unparse(rows, { escapeFormulae: true })], { type: 'text/csv;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'team-roster.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function exportCredentials(): Promise<void> {
    if (withPins.length !== roster.length) return setError('Reset unavailable PINs before exporting credentials.');
    const { default: Papa } = await import('papaparse');
    const optionalColumns = populatedOptionalColumns(withPins).filter(column => column.key !== 'leaderEmail');

    const fields = [
      'Team Name',
      'Room / Table',
      'Team ID',
      'PIN',
      'Leader Email',
      ...optionalColumns.map((column) => column.label),
    ];

    const data = withPins.map((team) => [
      team.name,
      team.tableNumber,
      team.teamCode,
      team.pin ?? '',
      team.leaderEmail,
      ...optionalColumns.map(({ key }) => rosterCell(team, key, '; ')),
    ]);

    const content = Papa.unparse({ fields, data }, { escapeFormulae: true });
    const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(active?.name ?? 'hackmate').replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase()}-team-credentials.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportPdf(cards = roster, privateSlip = false): Promise<void> {
    if (!active || !roster.length) return;
    setBusy('pdf');
    setError('');
    try {
      const [{ jsPDF }, QRCode] = await Promise.all([import('jspdf'), import('qrcode')]);
      await document.fonts.ready;
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
      const width = 89;
      const height = (297 - 24 - 16) / 3;
      const scale = 12;
      const family = getComputedStyle(document.body).fontFamily || 'sans-serif';
      const mono = getComputedStyle(document.documentElement).getPropertyValue('--font-jetbrains').trim() || 'monospace';

      for (const [index, team] of cards.entries()) {
        if (index > 0 && index % 6 === 0) pdf.addPage();
        const canvas = document.createElement('canvas');
        canvas.width = width * scale;
        canvas.height = Math.ceil(height * scale);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Printable cards are unavailable in this browser.');

        context.fillStyle = '#FFFFFF';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.strokeStyle = '#D4D4D8';
        context.lineWidth = 2;
        context.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
        context.textAlign = 'center';

        const fitLine = (text: string, y: number, sizeMm: number, font: string, color: string, weight = 700): void => {
          let fontSize = sizeMm * scale;
          context.fillStyle = color;
          context.font = `${weight} ${fontSize}px ${font}`;
          while (context.measureText(text).width > (width - 10) * scale && fontSize > 2.4 * scale) {
            fontSize -= 0.25 * scale;
            context.font = `${weight} ${fontSize}px ${font}`;
          }
          let fitted = text;
          while (context.measureText(fitted).width > (width - 10) * scale && fitted.length > 1) {
            fitted = fitted.slice(0, -1);
          }
          context.fillText(fitted === text ? fitted : `${fitted.slice(0, -1)}…`, (width * scale) / 2, y * scale);
        };

        fitLine(active.name.toUpperCase(), 7.5, 2.7, mono, '#52525B', 600);

        const qrPayload = privateSlip ? window.location.origin + "/team/login?t=" + encodeURIComponent(team.teamCode) : `${window.location.origin}/judge?e=${encodeURIComponent(active.id)}&t=${encodeURIComponent(team.teamCode)}`;
        const qr = document.createElement('canvas');
        await QRCode.toCanvas(qr, qrPayload, { width: 480, margin: 4, errorCorrectionLevel: 'M' });
        const qrSize = 40 * scale;
        context.drawImage(qr, (width * scale - qrSize) / 2, 11 * scale, qrSize, qrSize);

        fitLine(team.name, 58.5, 4.1, family, '#09090B', 700);
        if (privateSlip && !team.pin) throw new Error('Reset unavailable PINs before printing private slips.');
        fitLine(privateSlip ? 'PRIVATE PIN  ' + team.pin : 'Room / Table  ' + team.tableNumber, 67.5, 4.6, mono, '#111111', 700);
        fitLine(team.teamCode, 76, 2.8, mono, '#52525B', 500);

        const position = index % 6;
        pdf.addImage(
          canvas.toDataURL('image/png'),
          'PNG',
          12 + (position % 2) * (width + 8),
          12 + Math.floor(position / 2) * (height + 8),
          width,
          height,
        );
      }
      setNotice(privateSlip?'Private credential PDF prepared. Share each slip only with its team.':'Public table cards prepared without PINs.');
      pdf.save(`${active.name.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase()}-${privateSlip ? "private-slips" : "room-qr-cards"}-a4.pdf`);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  const copyEventId = (value: string): void => {
    void copyText(value)
      .then(() => {
        setCopiedEventId(true);
        if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
        copyTimerRef.current = setTimeout(() => setCopiedEventId(false), 2000);
      })
      .catch((reason: unknown) => setError(messageOf(reason)));
  };

  const copyTeamCode = (teamId: string, code: string): void => {
    void copyText(code)
      .then(() => {
        setCopiedTeamId(teamId);
        if (teamCopyTimerRef.current) clearTimeout(teamCopyTimerRef.current);
        teamCopyTimerRef.current = setTimeout(() => setCopiedTeamId(null), 2000);
      })
      .catch((reason: unknown) => setError(messageOf(reason)));
  };

  const roundsLocked = !draft.ready || !active || active.status !== 'draft' || (overview?.evaluationCount ?? 0) > 0;
  const canClearRoster = Boolean(active && active.status === 'draft' && (overview?.evaluationCount ?? 0) === 0);
  const activeRoundList = active?.rounds?.length ? active.rounds : [];

  const missingMembersCount = useMemo(
    () => roster.filter((team) => !team.members?.length).length,
    [roster],
  );

  const debouncedRosterSearch = useDebouncedValue(rosterSearch, 120);
  const filteredRoster = useMemo(() => {
    const q = debouncedRosterSearch.trim().toLowerCase();
    return roster.filter((team) => {
      if (rosterFilter === 'missing' && (team.members?.length ?? 0) > 0) return false;
      if (!q) return true;
      return [
        team.name,
        ...(team.members ?? []),
        team.tableNumber,
        team.teamCode,
        team.track,
        team.projectTitle,
        team.problemStatement,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [roster, debouncedRosterSearch, rosterFilter]);

  const PAGE_SIZE = 10;
  const totalRosterPages = Math.max(1, Math.ceil(filteredRoster.length / PAGE_SIZE));
  const safeRosterPage = Math.min(rosterPage, totalRosterPages - 1);
  const visibleRoster = useMemo(
    () => (filteredRoster.length <= PAGE_SIZE
      ? filteredRoster
      : filteredRoster.slice(safeRosterPage * PAGE_SIZE, safeRosterPage * PAGE_SIZE + PAGE_SIZE)),
    [filteredRoster, safeRosterPage],
  );

  const memberCount = reviewed.reduce((sum, team) => sum + (team.members?.length ?? 0), 0);

  const roundValidationError = !Number.isInteger(targetJudgeCount) || targetJudgeCount < 1 || targetJudgeCount > 100
    ? 'Enter a whole number of judges from 1 to 100.' : validateRoundsList(rounds);

  const locked = !!active?.finalizedAt || active?.status === 'published';
  const first = safeRosterPage * PAGE_SIZE;
  const pageStart = Math.max(0, Math.min(safeRosterPage - 2, totalRosterPages - 5));
  const feedback = <>
    {error && <p role="alert" className="error">{error}</p>}
    {notice && <p role="status" className="notice">{notice}</p>}
    {rosterError && <div role="alert" className="error flex items-center justify-between gap-2">
      {rosterError}<button className={s.button} onClick={reloadRoster}>Retry</button>
    </div>}
  </>;
  const resetFilters = () => { setRosterSearch(''); setRosterFilter('active'); setRosterPage(0); };
  return (
    <div className={s.workspace + ' max-w-[1440px] mx-auto px-3 sm:px-4 lg:px-6 py-4 lg:py-5 grid grid-cols-1 lg:grid-cols-[330px_1fr] gap-5 lg:gap-6 items-start'}>
      {guard && active && <RosterGuard guard={guard} eventId={active.id} close={() => setGuard(null)} reload={reloadRoster} />}
      <aside className="contents lg:block lg:min-w-0 lg:sticky lg:top-4 lg:space-y-5">
        <section className={s.card + ' order-1 min-w-0 space-y-4 p-4 sm:p-5'}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={s.mono + ' text-xs font-bold uppercase tracking-wider text-[#F15A14]'}>Event Passport</span>
            <button className={s.button} onClick={() => { setCreateError(''); setCreateOpen(true); }}><Plus size={14}/> New Event</button>
          </div>
          {!active ? <>
            <h2 className="text-2xl font-extrabold">No event selected</h2>
            <p className="text-sm text-[#57534E]">Create a hackathon to configure rounds and import teams.</p>
            <Link href="/organizer/history" className={s.button}>Restore an event</Link>
          </> : <>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="min-w-0 text-2xl font-extrabold leading-tight [overflow-wrap:anywhere]">{active.name}</h2>
              <span className={s.badge} data-draft={active.status === 'draft'}>{active.status === 'draft' ? 'Draft' : 'Published'}</span>
            </div>
            <div className={s.meta}>
              <p><CalendarDays size={15}/> {eventDate(active.date)}</p>
              <p><Users size={15}/> {loadingRoster ? <Skeleton variant="inline" label="Loading roster"/> : rosterError ? 'Roster unavailable' :
                <span><b className={s.mono}>{roster.length}</b> {roster.length === 1 ? 'Team' : 'Teams'} Registered · <b className={s.mono}>{participantCount}</b> Participants</span>}</p>
              <p><Layers size={15}/> {activeRoundList.length} {activeRoundList.length === 1 ? 'Round' : 'Rounds'} · {active.normalizationEnabled ? 'Judge-adjusted' : 'Raw scores'}</p>
              <p>
                {draft.status === 'failed' ? <button className="underline" onClick={draft.retry}>Draft unavailable · Retry</button>
                  : draft.status === 'conflict' ? 'Draft changed on another device'
                  : dirty || policyEdit ? 'Settings pending · Review before publishing'
                  : draft.status === 'saved' ? <span className="inline-flex items-center gap-1 font-bold text-[#15803D]"><Check size={14}/> Saved</span>
                  : draft.status === 'loading' ? <Skeleton variant="inline" label="Loading draft"/> : 'Saving draft…'}
              </p>
            </div>
            <div className={s.idBox}>
              <span className="truncate" title={active.id}>ID: {active.id}</span>
              <button title="Copy Event ID" aria-label="Copy Event ID" onClick={() => copyEventId(active.id)}>
                {copiedEventId ? <><Check size={12}/> Copied</> : <><Copy size={12}/> Copy</>}
              </button>
            </div>
            <div className="space-y-2.5">
              {active.status === 'draft' ? <button className={s.live} disabled={!!busy || dirty || !!policyEdit || !draft.ready}
                onClick={() => void goLive()}><Radio size={15}/> Publish Event (Go Live)</button> :
                <select className={s.round} aria-label="Active Round" value={active.activeRound} disabled={locked || !!busy}
                  onChange={e => void switchActiveRound(Number(e.target.value))}>
                  {activeRoundList.map(round => <option key={round.roundNumber} value={round.roundNumber}>Round {round.roundNumber} · {round.name}</option>)}
                </select>}
              <button className={s.button + ' w-full'} aria-haspopup="dialog" onClick={() => setSettingsOpen(true)}>
                <SlidersHorizontal size={14}/> Settings &amp; Rounds Configuration <ChevronDown size={14}/>
              </button>
            </div>
          </>}
        </section>
        {active && <section className={s.upload + ' order-4 min-w-0'} data-drag={dragging}
          onDragOver={e => { e.preventDefault(); if (!locked) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={e => { e.preventDefault(); setDragging(false); if (!locked) void readFile(e.dataTransfer.files[0]); }}>
          <UploadCloud size={26} className="mx-auto"/>
          <h2 className="mt-2 text-sm font-extrabold uppercase">Import Teams CSV</h2>
          {locked ? <p className="mt-2 text-sm">Imports closed after finalization.</p> : <>
            <p className="mx-auto my-3 max-w-[230px] text-sm text-[#57534E]">Drag &amp; drop team roster CSV here, or browse files</p>
            <button className={s.button} disabled={!!busy} onClick={() => fileInput.current?.click()}>Browse File</button>
            <input ref={fileInput} aria-label="Upload CSV roster" type="file" accept=".csv,text/csv" className="sr-only"
              disabled={!!busy} onChange={e => { void readFile(e.target.files?.[0]); e.target.value = ''; }}/>
            <button className="mx-auto mt-4 flex items-center gap-1 text-xs font-bold text-[#F15A14] hover:underline" onClick={downloadSampleCsv}>
              <Download size={14}/> Download Sample CSV template
            </button>
            <button className="mt-3 text-xs font-semibold text-[#57534E] underline underline-offset-2" disabled={!!busy}
              onClick={() => setCsvOpen(true)}>{csv ? 'Review saved CSV' : 'Paste CSV instead'}</button>
            {csvError && !csvOpen && <p className="error mt-2 text-xs" role="alert">{csvError}</p>}
          </>}
        </section>}
      </aside>

      <div className="contents lg:block lg:min-w-0">
        <section className={s.card + ' order-2 min-w-0 overflow-hidden'}>
          <div className="space-y-3 border-b-2 border-[#111111] p-4 sm:p-5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-xl font-extrabold">Saved Team Roster <span className={s.mono}>({loadingRoster || rosterError ? '—' : roster.length})</span></h2>
              {active && <button aria-label="Refresh roster" title="Refresh roster" className={s.button} disabled={loadingRoster} onClick={reloadRoster}>
                <RefreshCw size={15} className={loadingRoster ? 'animate-spin' : ''}/>
              </button>}
              <div className="ml-auto"><Readiness/></div>
            </div>
            {active && <div className="flex flex-wrap items-center gap-2">
              <label className="relative min-w-0 flex-[1_1_240px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2" size={15}/>
                <input className={s.search} aria-label="Filter saved teams" type="search" placeholder="Search team name, ID, table, or member..."
                  value={rosterSearch} onChange={e => { setRosterSearch(e.target.value); setRosterPage(0); }}/>
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button className={s.filter} aria-pressed={rosterFilter === 'active'} onClick={() => { setRosterFilter('active'); setRosterPage(0); }}>Active ({roster.length})</button>
                <button className={s.filter} aria-pressed={rosterFilter === 'missing'} onClick={() => { setRosterFilter('missing'); setRosterPage(0); }}>Missing Members ({missingMembersCount})</button>
                <Archive eventId={active.id} locked={locked} revision={reload} restore={target => setGuard({ action: 'restore', target })}/>
              </div>
            </div>}
            {!csvOpen && !settingsOpen && feedback}
          </div>
          {loadingRoster ? <Skeleton label="Loading team roster"/> :
            !roster.length ? !rosterError && <p className="p-8 text-center text-sm text-[#57534E]">{!active ? 'Select or create an event to view its roster.' : locked ? 'No active teams.' : 'No teams yet. Import a CSV to get started.'}</p> :
            <>
              {/* Mobile Roster Cards (<md) */}
              <div className="space-y-3 p-3 md:hidden">
                {!visibleRoster.length && (
                  <p className="py-4 text-center text-sm text-[#57534E]">
                    No teams match. <button className="underline font-bold text-[#111111]" onClick={resetFilters}>Clear filter</button>
                  </p>
                )}
                {visibleRoster.map(team => {
                  const members = team.members ?? [];
                  const table = /^(?:T-?)?(\d+)$/i.exec(team.tableNumber);
                  const shortTable = table ? 'T-' + table[1]!.padStart(2, '0') : team.tableNumber;
                  const printQR = () => void exportPdf([team]);
                  return (
                    <article
                      key={team.id}
                      className="space-y-2.5 rounded-xl border-2 border-[#111111] bg-card p-3.5 shadow-[2px_2px_0px_#111111]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-2">
                          <span className={s.tableTag} title={team.tableNumber}>{shortTable}</span>
                          <strong className="min-w-0 truncate text-base font-extrabold text-[#111111]" title={team.name}>
                            {team.name}
                          </strong>
                        </div>
                        <span
                          className={
                            members.length
                              ? 'inline-flex h-7 min-w-[30px] shrink-0 items-center justify-center rounded-md border-2 border-[#111111] bg-[#F15A14] px-2 font-sans text-xs font-extrabold tabular-nums text-[#111111] shadow-[2px_2px_0px_#111111]'
                              : 'inline-flex h-7 min-w-[30px] shrink-0 items-center justify-center rounded-full border-2 border-[#111111]/40 bg-raised px-2 font-sans text-xs font-bold tabular-nums text-[#57534E]'
                          }
                        >
                          {members.length}
                        </span>
                      </div>

                      <div className="space-y-1">
                        <button
                          type="button"
                          className={s.code + ' min-h-[36px] !mt-0'}
                          title={'Copy Team ID ' + team.teamCode}
                          onClick={() => copyTeamCode(team.id, team.teamCode)}
                        >
                          {copiedTeamId === team.id ? <><Check size={12}/> Copied</> : <>{team.teamCode} <Copy size={11}/></>}
                        </button>
                        <p className="line-clamp-2 text-xs leading-5 text-[#57534E]">
                          {members.join(', ') || 'No names recorded'}
                        </p>
                        {team.needsReview && <span className="inline-block text-xs font-bold text-amber-800">Review names</span>}
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#111111]/15 pt-2.5">
                        <div className="min-w-0">
                          <PinControls team={team} visible={revealedId === team.id} toggle={() => setRevealedId(revealedId === team.id ? null : team.id)}/>
                        </div>
                        <div className={s.actions + ' shrink-0'}>
                          <button className={s.button} title="Reprint QR card" disabled={!!busy} onClick={printQR}>QR</button>
                          <MemberEditor team={team} locked={locked} reload={() => { reloadRoster(); setNotice('Team saved.'); }}/>
                          <TeamMenu team={team} locked={locked} guard={setGuard} reprint={printQR}/>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>

              {/* Desktop Table (md+) */}
              <div className="hidden overflow-x-auto md:block" role="region" aria-label="Saved teams" tabIndex={0}>
                <table className={s.table}>
                  <thead><tr>{['Team ID & Name','Members','Count','Team PIN','QR / Actions'].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                  <tbody>
                    {!visibleRoster.length && <tr><td colSpan={5}>No teams match. <button className="underline" onClick={resetFilters}>Clear filter</button></td></tr>}
                    {visibleRoster.map(team => {
                      const members = team.members ?? [];
                      const table = /^(?:T-?)?(\d+)$/i.exec(team.tableNumber);
                      const printQR = () => void exportPdf([team]);
                      return <tr key={team.id}>
                        <td>
                          <div className="flex items-center gap-2">
                            <span className={s.tableTag} title={team.tableNumber}>{table ? 'T-' + table[1]!.padStart(2,'0') : team.tableNumber}</span>
                            <strong className="truncate" title={team.name}>{team.name}</strong>
                          </div>
                          <button className={s.code} title={'Copy Team ID ' + team.teamCode} onClick={() => copyTeamCode(team.id, team.teamCode)}>
                            {copiedTeamId === team.id ? <><Check size={12}/> Copied</> : <>{team.teamCode} <Copy size={11}/></>}
                          </button>
                        </td>
                        <td>
                          <span className="line-clamp-2" title={members.join(', ')}>{members.join(', ') || <span className="text-[#57534E]">No names recorded</span>}</span>
                          {team.needsReview && <span className="text-xs text-amber-800">Review names</span>}
                        </td>
                        <td><span className={members.length
                          ? "inline-flex items-center justify-center min-w-[30px] h-7 px-2 rounded-md font-mono font-extrabold text-xs bg-[#F15A14] text-[#111111] border-2 border-[#111111] shadow-[2px_2px_0px_#111111] tabular-nums"
                          : "inline-flex items-center justify-center min-w-[30px] h-7 px-2 rounded-full bg-raised text-[#57534E] border-2 border-[#111111]/40 font-mono font-bold text-xs tabular-nums"}>{members.length}</span></td>
                        <td><PinControls team={team} visible={revealedId === team.id} toggle={() => setRevealedId(revealedId === team.id ? null : team.id)}/></td>
                        <td><div className={s.actions}>
                          <button className={s.button} title="Reprint QR card" disabled={!!busy} onClick={printQR}>QR</button>
                          <MemberEditor team={team} locked={locked} reload={() => { reloadRoster(); setNotice('Team saved.'); }}/>
                          <TeamMenu team={team} locked={locked} guard={setGuard} reprint={printQR}/>
                        </div></td>
                      </tr>;
                    })}
                  </tbody>
                </table>
              </div>
              <div className={s.footer}>
                <span className={s.mono}>Showing {visibleRoster.length ? first + 1 : 0}–{first + visibleRoster.length} of {filteredRoster.length} teams</span>
                <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Roster pages">
                  <button className={s.button} disabled={!safeRosterPage} onClick={() => setRosterPage(safeRosterPage - 1)}>Prev</button>
                  {Array.from({ length: Math.min(5,totalRosterPages) }, (_,i) => pageStart + i).map(n =>
                    <button className={s.button} key={n} aria-current={n === safeRosterPage ? 'page' : undefined} onClick={() => setRosterPage(n)}>{n+1}</button>)}
                  <button className={s.button} disabled={safeRosterPage + 1 >= totalRosterPages} onClick={() => setRosterPage(safeRosterPage + 1)}>Next</button>
                </div>
              </div>
            </>}
        </section>
        {active && !loadingRoster && !rosterError && (
          <section aria-label="Downloads and A4 print pack" className="order-3 min-w-0 rounded-xl border-2 border-[#111111] bg-card p-4 shadow-[3px_3px_0px_#111111] lg:mt-5 lg:shadow-[4px_4px_0px_#111111]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-mono text-sm font-extrabold tracking-wide">DOWNLOADS &amp; A4 PRINT PACK</h3>
              <span className="rounded-full border border-[#111111]/30 bg-raised px-2.5 py-1 font-mono text-xs font-bold tabular-nums text-[#57534E]">All {roster.length} Active Teams</span>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                { title: 'Public Table QR Cards (A4)', hint: 'All ' + roster.length + ' teams QR sheet', run: () => void exportPdf(),
                  style: 'bg-[#F15A14] text-[#111111] shadow-[3px_3px_0px_#111111]' },
                { title: 'Private PIN Slips (A4)', hint: 'Secret team login slips', run: () => void exportPdf(roster, true),
                  style: 'bg-[#111111] text-white shadow-[3px_3px_0px_#F15A14]' },
                { title: 'Credentials CSV', hint: 'Team IDs + Access PINs', run: () => void exportCredentials() },
                { title: 'Roster CSV', hint: 'Teams + member names', run: () => void downloadRoster() },
              ].map(({ title, hint, run, style }) => (
                <button key={title} type="button" disabled={!!busy || !roster.length} onClick={run}
                  className={'flex min-w-0 flex-col items-start gap-1 rounded-lg border-2 border-[#111111] p-3 text-left transition-transform enabled:hover:-translate-y-0.5 disabled:opacity-50 ' +
                    (style ?? 'bg-card text-[#111111] shadow-[3px_3px_0px_#111111]')}>
                  <span className="text-sm font-extrabold">{title}</span>
                  <span className="mt-auto text-xs font-medium">{hint}</span>
                </button>
              ))}
            </div>
            {busy === 'pdf' && <p className="mt-3 text-xs font-bold" role="status">Preparing A4 print pack…</p>}
          </section>
        )}
      </div>

      {active && settingsOpen && <SetupDialog title="Settings & Rounds Configuration" busy={!!busy} close={() => setSettingsOpen(false)}>
        {feedback}
                    <div className="grid min-w-0 grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
              <aside className="min-w-0 space-y-5 rounded-xl border-2 border-[#111111] bg-raised p-4">
                {/* 1. Active Round Switcher */}
                <div>
                  <span className="mb-2 block font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#57534E]">
                    Active Round
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {activeRoundList.map((round) => {
                      const isCurrent = round.roundNumber === active.activeRound;
                      return (
                        <button
                          key={round.roundNumber}
                          type="button"
                          disabled={Boolean(busy) || active.status === 'published' || Boolean(active.finalizedAt)}
                          onClick={() => { void switchActiveRound(round.roundNumber); }}
                          aria-pressed={isCurrent}
                          className={`rounded-lg border-2 border-[#111111] px-3 py-1.5 font-mono text-xs font-extrabold transition-colors disabled:cursor-not-allowed ${
                            isCurrent
                              ? 'bg-[#F15A14] text-[#111111] shadow-[2px_2px_0px_#111111] disabled:opacity-100'
                              : 'bg-card text-[#111111] hover:bg-[#111111] hover:text-surface disabled:opacity-60'
                          }`}
                        >
                          R{round.roundNumber}: {round.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Target Judges per Team (Compact Inline Stepper) */}
                <div className="border-t-2 border-[#111111]/15 pt-4">
                  <span className="block font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#57534E]">
                    Target Judges per Team
                  </span>
                  <p className="mt-1 text-xs leading-5 text-[#57534E]">
                    Triggers under-judged alerts below this count.
                  </p>
                  <div className="mt-2.5 flex w-full min-w-0 items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease target judges"
                      disabled={roundsLocked || Boolean(busy) || targetJudgeCount <= 1}
                      onClick={() => setTargetJudgeCount((curr) => Math.max(1, (Number.isFinite(curr) ? curr : 1) - 1))}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-card font-mono text-base font-extrabold text-[#111111] transition-colors hover:bg-[#F15A14] disabled:opacity-40"
                    >
                      −
                    </button>
                    <input
                      aria-label="Target judges per team"
                      type="number"
                      min={1}
                      max={100}
                      disabled={roundsLocked || Boolean(busy)}
                      value={targetJudgeCount}
                      onChange={(e) => setTargetJudgeCount(Number(e.target.value))}
                      className="h-10 !min-h-0 min-w-0 flex-1 rounded-lg border-2 border-[#111111] bg-card px-2 text-center font-mono !text-sm font-extrabold tabular-num text-[#111111]"
                    />
                    <button
                      type="button"
                      aria-label="Increase target judges"
                      disabled={roundsLocked || Boolean(busy) || targetJudgeCount >= 100}
                      onClick={() => setTargetJudgeCount((curr) => Math.min(100, (Number.isFinite(curr) ? curr : 1) + 1))}
                      className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-card font-mono text-base font-extrabold text-[#111111] transition-colors hover:bg-[#F15A14] disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* 3. Lock / Publish Status Box (Clean White Card) */}
                {roundsLocked && (
                  <div className="rounded-lg border-2 border-[#111111] bg-card p-3">
                    <span className="inline-flex items-center gap-1 rounded border border-[#111111] bg-[#F15A14] px-2 py-0.5 font-mono text-[10px] font-black uppercase text-[#111111]">
                      <LockKeyhole size={11} strokeWidth={2.5} />
                      {active.status !== 'draft' ? active.status.toUpperCase() : 'LOCKED'}
                    </span>
                    <p className="mt-2 text-xs leading-5 text-[#57534E]">
                      {active.status !== 'draft'
                        ? 'Rounds and criteria are locked while live or published. Active Round remains switchable during live judging.'
                        : 'Evaluations already exist for this draft, so rounds cannot be replaced.'}
                    </p>
                  </div>
                )}

                {/* 4. Event Basics Quick-Access & Scoring Policy */}
                <div className="space-y-3 border-t-2 border-[#111111]/15 pt-4">
                  <div className="space-y-1">
                    <span className="block font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#57534E]">
                      Event Summary
                    </span>
                    <p className="text-sm font-extrabold text-[#111111]">{active.name}</p>
                    <p className="font-mono text-xs text-[#57534E]">
                      {eventDate(active.date)} · {active.normalizationEnabled ? 'Judge-adjusted' : 'Raw scores'}
                    </p>
                  </div>

                  {active.status === 'draft' && (
                    <div className="space-y-2.5 rounded-lg border-2 border-[#111111] bg-card p-3">
                      <h4 className="font-mono text-[11px] font-extrabold uppercase tracking-[0.05em] text-[#111111]">
                        Scoring Policy
                      </h4>
                      <select
                        aria-label="Scoring method"
                        value={policy.adjusted ? 'adjusted' : 'raw'}
                        onChange={e => setPolicy({ ...policy, adjusted: e.target.value === 'adjusted' })}
                        className="w-full truncate !pr-8 rounded-lg border-2 border-[#111111] bg-card px-2.5 py-2 text-xs font-semibold text-[#111111]"
                      >
                        <option value="raw">Raw scores (recommended)</option>
                        <option value="adjusted">Judge-adjusted scores</option>
                      </select>
                      <label className="block text-[11px] font-bold text-[#57534E]">
                        Tie-breakers (comma-separated)
                        <input
                          value={policy.order}
                          onChange={e => setPolicy({ ...policy, order: e.target.value })}
                          className="mt-1 w-full rounded-lg border-2 border-[#111111] bg-card px-2.5 py-1.5 text-xs font-medium text-[#111111]"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={async () => {
                          setBusy('policy');
                          try {
                            const updated = await api<Hackathon>(eventPath(active.id) + '/policy', {
                              successToast: 'Scoring policy saved.',
                              method: 'PATCH',
                              body: {
                                normalizationEnabled: policy.adjusted,
                                tieBreakers: policy.order.split(',').map(s => s.trim()).filter(Boolean),
                              },
                            });
                            commitEvent(updated);
                            setPolicy(null);
                            setNotice('Official scoring policy saved.');
                          } catch (err) {
                            setError(messageOf(err));
                          } finally {
                            setBusy('');
                          }
                        }}
                        className="inline-flex whitespace-nowrap min-h-[36px] w-full items-center justify-center rounded-lg border-2 border-[#111111] bg-[#111111] px-3 py-1.5 font-mono text-xs font-extrabold uppercase text-surface transition-colors hover:bg-[#F15A14] hover:text-[#111111] disabled:opacity-50"
                      >
                        Save scoring policy
                      </button>
                    </div>
                  )}
                </div>
                  <div className="border-t-2 border-[#111111]/15 pt-4 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span>{active.normalizationEnabled ? 'Judge-adjusted' : 'Raw scores'} · {['Overall', ...active.tieBreakers, 'Joint Rank'].join(' → ')} · {withdrawnCount} withdrawn</span>
                    {canClearRoster && !!roster.length && <button className={s.button} disabled={!!busy}
                      onClick={() => { setSettingsOpen(false); setGuard({ action: 'clear', target: active }); }}>Clear Roster</button>}
                  </div>
              </aside>
              <div className="min-w-0 space-y-4">
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                    <span className="rounded-md border-2 border-[#111111] bg-raised px-2.5 py-1 font-mono text-xs font-bold tabular-num text-[#111111]">
                      {rounds.length} / 5 ROUNDS
                    </span>
                    {!roundsLocked && (
                      <button
                        type="button"
                        disabled={rounds.length >= 5 || Boolean(busy)}
                        onClick={() => setRounds((curr) => [...curr, emptyRoundDraft(curr.length + 1)])}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border-2 border-[#111111] bg-card px-3 py-1 text-xs font-extrabold text-[#111111] shadow-[2px_2px_0px_#111111] transition-colors hover:bg-[#F15A14] disabled:opacity-40"
                      >
                        <Plus size={13} strokeWidth={2.6} />
                        Add Round
                      </button>
                    )}
                  </div>

                {/* Round Cards */}
                <div className="space-y-4">
                  {rounds.map((round, rIdx) => {
                    const roundTotal = round.criteria.reduce((sum, c) => sum + (Number.isFinite(c.maxScore) ? c.maxScore : 0), 0);
                    return (
                      <div key={round.roundNumber} className="space-y-3 rounded-xl border-2 border-[#111111] bg-raised p-4">
                        {/* Compact Round Header Row */}
                        <div className="flex min-w-0 flex-wrap items-center gap-2.5 sm:flex-nowrap">
                            <span className="inline-flex shrink-0 items-center rounded-md border-2 border-[#111111] bg-[#F15A14] px-2.5 py-1 font-mono text-xs font-black text-[#111111]">
                              R{round.roundNumber}
                            </span>
                            <input
                              aria-label={`Round ${round.roundNumber} name`}
                              value={round.name}
                              disabled={roundsLocked || Boolean(busy)}
                              maxLength={120}
                              placeholder="Round name"
                              onChange={(e) =>
                                setRounds((curr) =>
                                  curr.map((item, idx) => (idx === rIdx ? { ...item, name: e.target.value } : item)),
                                )
                              }
                              className={s.roundName + ' min-w-[160px] flex-1 rounded-lg border-2 border-[#111111] bg-card px-3 py-1.5 text-sm font-bold text-[#111111]'}
                            />
                            <label className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs font-bold text-[#57534E]">
                              <span>Wt</span>
                              <input
                                aria-label={`Round ${round.roundNumber} weight`}
                                type="number"
                                min="0.1"
                                max="1000"
                                step="0.1"
                                disabled={roundsLocked || Boolean(busy)}
                                value={Number.isNaN(round.weight) ? '' : round.weight}
                                onChange={(e) =>
                                  setRounds((curr) =>
                                    curr.map((item, idx) => (idx === rIdx ? { ...item, weight: Number(e.target.value) } : item)),
                                  )
                                }
                                className="h-8 !min-h-0 !w-16 rounded-md border-2 border-[#111111] bg-card px-1.5 text-center font-mono !text-xs font-bold tabular-num text-[#111111]"
                              />
                            </label>
                            <span className="shrink-0 whitespace-nowrap rounded-md border-2 border-[#111111] bg-[#111111] px-2.5 py-1 font-mono text-xs font-bold tabular-num text-surface">
                              MAX: {Number(roundTotal.toFixed(2))} PTS
                            </span>
                            {!roundsLocked && (
                              <button
                                type="button"
                                title={`Remove Round ${round.roundNumber}`}
                                aria-label={`Remove Round ${round.roundNumber}`}
                                disabled={rounds.length <= 1 || Boolean(busy)}
                                onClick={() =>
                                  setRounds((curr) =>
                                    curr
                                      .filter((_, idx) => idx !== rIdx)
                                      .map((item, idx) => ({ ...item, roundNumber: idx + 1 })),
                                  )
                                }
                                className="grid shrink-0 h-8 w-8 place-items-center rounded-md border-2 border-[#111111] bg-card text-[#57534E] hover:bg-[#ffedea] hover:text-[#9f2412] disabled:opacity-40"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                        </div>
                        <div className="grid min-w-0 grid-cols-1 gap-2.5">
                          {round.criteria.map((criterion, cIdx) => (
                            <div
                              key={criterion.id}
                              className={s.criterion + ' grid min-w-0 grid-cols-[minmax(0,1fr)_96px_38px] items-center gap-2.5 rounded-lg border-2 border-[#111111] bg-card p-2'}
                            >
                              <input
                                aria-label={`Round ${round.roundNumber} criterion ${cIdx + 1} name`}
                                value={criterion.name}
                                disabled={roundsLocked || Boolean(busy)}
                                maxLength={120}
                                placeholder="Criterion name"
                                onChange={(e) =>
                                  setRounds((curr) =>
                                    curr.map((item, idx) =>
                                      idx === rIdx
                                        ? {
                                            ...item,
                                            criteria: item.criteria.map((c) =>
                                              c.id === criterion.id ? { ...c, name: e.target.value } : c,
                                            ),
                                          }
                                        : item,
                                    ),
                                  )
                                }
                                className="w-full min-w-0 border-0 bg-transparent px-1 py-1 text-sm font-medium text-[#111111] outline-none focus:bg-surface"
                              />
                              <div className="flex min-w-0 items-center gap-1">
                                <input
                                  aria-label={`Round ${round.roundNumber} criterion ${cIdx + 1} max points`}
                                  type="number"
                                  min="0.01"
                                  max="100000"
                                  step="0.01"
                                  placeholder="Pts"
                                  disabled={roundsLocked || Boolean(busy)}
                                  value={Number.isNaN(criterion.maxScore) ? '' : criterion.maxScore}
                                  onChange={(e) => {
                                    const val = e.target.value === '' ? Number.NaN : Number(e.target.value);
                                    setRounds((curr) =>
                                      curr.map((item, idx) =>
                                        idx === rIdx
                                          ? {
                                              ...item,
                                              criteria: item.criteria.map((c) =>
                                                c.id === criterion.id ? { ...c, maxScore: val } : c,
                                              ),
                                            }
                                          : item,
                                      ),
                                    );
                                  }}
                                  className="h-8 !min-h-0 min-w-0 flex-1 rounded border border-[#111111] bg-card px-1.5 text-center font-mono !text-xs font-bold tabular-num text-[#111111]"
                                />
                                <span className="font-mono text-[11px] font-bold text-[#57534E]">pts</span>
                              </div>
                              {!roundsLocked && (
                                <button
                                  type="button"
                                  title={`Remove criterion ${cIdx + 1}`}
                                  aria-label={`Remove criterion ${cIdx + 1}`}
                                  disabled={round.criteria.length <= 1 || Boolean(busy)}
                                  onClick={() =>
                                    setRounds((curr) =>
                                      curr.map((item, idx) =>
                                        idx === rIdx
                                          ? { ...item, criteria: item.criteria.filter((c) => c.id !== criterion.id) }
                                          : item,
                                      ),
                                    )
                                  }
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded text-[#57534E] hover:bg-[#ffedea] hover:text-[#9f2412] disabled:opacity-30"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          ))}

                          {!roundsLocked && (
                            <button
                              type="button"
                              disabled={round.criteria.length >= 50 || Boolean(busy)}
                              onClick={() =>
                                setRounds((curr) =>
                                  curr.map((item, idx) =>
                                    idx === rIdx
                                      ? {
                                          ...item,
                                          criteria: [...item.criteria, { id: makeCriterionId(), name: '', maxScore: Number.NaN }],
                                        }
                                      : item,
                                  ),
                                )
                              }
                              className="flex w-full items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-[#111111]/55 bg-card p-2.5 font-mono text-xs font-bold text-[#111111] transition-colors hover:border-[#111111] hover:bg-[#fff1e4] disabled:opacity-40"
                            >
                              <Plus size={14} strokeWidth={2.5} />
                              Add criterion
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {!roundsLocked && (
                  <div className="sticky -bottom-4 -mx-4 flex min-w-0 flex-wrap items-center justify-end gap-3 border-t-2 border-[#111111] bg-card px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:-bottom-6 sm:mx-0 sm:border-t sm:border-[#111111]/15 sm:px-0 sm:py-4">
                    {roundValidationError ? (
                      <p className="text-xs font-semibold text-[#9f2412]">{roundValidationError}</p>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      disabled={Boolean(roundValidationError) || Boolean(busy)}
                      onClick={() => { void saveRounds(); }}
                      className="inline-flex whitespace-nowrap min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-5 py-2 text-sm font-extrabold text-[#111111] shadow-[3px_3px_0px_#111111] transition-colors hover:bg-[#111111] hover:text-surface disabled:opacity-50"
                    >
                      {busy === 'rounds' ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} strokeWidth={2.6} />}
                      Save Rounds &amp; Criteria
                    </button>
                  </div>
                )}
              </div>
            </div>
      </SetupDialog>}
      {active && csvOpen && !locked && <SetupDialog title="Import Teams CSV" busy={!!busy} close={closeCsv}
        footer={progress ? <div className="flex justify-end gap-3 border-t-2 border-[#111111] bg-raised px-5 py-3.5">
          {importComplete ? <button className={s.button} onClick={closeCsv}>View Roster</button>
            : busy ? <span className="flex items-center gap-2 text-sm font-bold"><LoaderCircle size={16} className="animate-spin"/>Saving teams…</span>
            : <>
              <button className={s.button} onClick={() => { setProgress(null); setError(''); setImportKey(crypto.randomUUID()); }}>Back to CSV</button>
              <button className={s.button} onClick={() => void importTeams()}>Retry</button>
            </>}
        </div> : <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t-2 border-[#111111] bg-raised px-5 py-3.5">
          <button className="inline-flex items-center gap-1.5 text-xs font-bold text-[#111111] underline decoration-[#F15A14] decoration-2 underline-offset-4"
            onClick={downloadSampleCsv}><Download size={14}/> Download Sample CSV</button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button className={s.button} disabled={!!busy} onClick={() => setCsvOpen(false)}>Cancel</button>
            <button className="inline-flex min-h-10 items-center gap-2 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-4 text-sm font-extrabold text-[#111111] shadow-[2px_2px_0_#111111] disabled:opacity-50"
              disabled={!reviewed.length || !!busy}
              onClick={() => void importTeams()}>
              Import {reviewed.length} {reviewed.length === 1 ? 'Team' : 'Teams'}
            </button>
          </div>
        </div>}>
        {progress ? <section className="space-y-4 py-3" aria-live="polite">
          <div className="flex flex-wrap justify-between gap-2 font-mono text-lg font-bold tabular-nums">
            <span>Creating Teams: {progress.done} / {totalImport} completed</span>
            <span>{importPercent}%</span>
          </div>
          <div role="progressbar" aria-label="Teams saved" aria-valuenow={progress.done} aria-valuemin={0} aria-valuemax={totalImport}
            className="h-5 overflow-hidden rounded-lg border-2 border-[#111111] bg-raised">
            <div className="h-full transition-[width] duration-300 motion-reduce:transition-none"
              style={{width: importPercent + '%', backgroundColor: importComplete ? '#15803D' : '#F15A14'}}/>
          </div>
          <p className="break-words text-sm font-semibold text-[#57534E]">{progress.activity}
            {!!busy && progress.done > 0 && !importComplete && ' · Generating Team IDs & PINs…'}</p>
          {importComplete && <p className="font-bold text-[#15803D]">✓ All {totalImport} teams imported! Team IDs, PINs &amp; QR cards are ready.</p>}
          {error && <p role="alert" className="error">{error}</p>}
        </section> : <>
        <div className="space-y-2" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); void readFile(e.dataTransfer.files[0]); }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label htmlFor="csv-source" className="text-sm font-bold">Paste CSV or drop a file</label>
            <button className={s.button} disabled={!!busy} onClick={() => fileInput.current?.click()}><UploadCloud size={14}/> Browse File</button>
          </div>
          <textarea id="csv-source" aria-label="Paste CSV" value={csv} disabled={!!busy}
            onChange={e => handleCsvChange(e.target.value)} placeholder="team_name,members,track"
            className="block h-32 max-h-32 w-full resize-y rounded-lg border-2 border-[#111111] bg-card p-3 font-mono text-xs"/>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {rosterError && <div className="error" role="alert">{rosterError} <button className={s.button} onClick={reloadRoster}>Retry</button></div>}
        {csvError ? <div role="alert" className="rounded-lg border-2 border-[#111111] bg-[#FFF3EC] p-3 text-sm font-semibold text-[#9f2412]">{csvError}</div>
          : reviewed.length ? <div role="status" className="flex items-start gap-2 rounded-lg border-2 border-[#15803D] bg-[#EAF8EF] p-3 text-sm font-bold text-[#15803D]">
            <Check className="shrink-0" size={18}/>
            <span>Detected {reviewed.length} {reviewed.length === 1 ? 'team' : 'teams'} · {memberCount} {memberCount === 1 ? 'member' : 'members'}
              {generatedTables.length > 0 && <> · Auto-assigning {generatedTables.length === 1 ? 'table' : 'tables'} {generatedTables[0]}{generatedTables.length > 1 && '–' + generatedTables.at(-1)}</>}
            </span>
          </div> : <p role="status" className="text-sm text-[#57534E]">Upload or paste at least one team or participant to enable import. Tables are optional.</p>}
        {!!reviewed.length && <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold">Live preview</h3>
            {reviewed.length > 5 && <div className="flex items-center gap-2 text-xs">
              <button className={s.button} disabled={!page} onClick={() => setPage(page-1)}>Prev</button>
              <span className="font-mono">{page*5+1}–{Math.min(page*5+5,reviewed.length)} of {reviewed.length}</span>
              <button className={s.button} disabled={(page+1)*5 >= reviewed.length} onClick={() => setPage(page+1)}>Next</button>
            </div>}
          </div>
          <div role="region" aria-label="CSV preview" tabIndex={0} className="overflow-x-auto rounded-lg border-2 border-[#111111]">
            <table className={s.csvTable}>
              <thead><tr><th>Table</th><th>Team name</th><th>Count</th><th>Members</th></tr></thead>
              <tbody>{reviewed.slice(page*5,page*5+5).map(team =>
                <tr key={team.tableNumber}>
                  <td className="font-mono font-bold">{team.tableNumber}</td>
                  <td className="font-bold">{team.name}</td>
                  <td className="font-mono">{team.members?.length ?? 0}</td>
                  <td><details>
                    <summary className="cursor-pointer" title="Edit member names">{team.members?.join(', ') || 'No names recorded'}</summary>
                    <textarea aria-label={'Participants for ' + team.name} rows={3} className="mt-1 w-full rounded border p-1"
                      disabled={!!busy} value={Object.hasOwn(edits,team.tableNumber) ? edits[team.tableNumber] : team.members?.join('\n') ?? ''}
                      onChange={e => setEdits({ ...edits, [team.tableNumber]: e.target.value })}/>
                  </details></td>
                </tr>)}</tbody>
            </table>
          </div>
          <p className="text-xs text-[#57534E]">Select member names to edit, one per line. Matching teams keep their existing IDs and PINs.</p>
        </div>}
        {inspected && <details className={s.csvMapping} open={!!csvError || inspected.inferredName || undefined}>
          <summary>Adjust column mapping &amp; separators</summary>
          <fieldset disabled={!!busy} className="mt-3 grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            {CANONICAL_FIELDS.map(field => <label key={field.key}>{field.label}
              <select aria-label={field.label} value={effectiveMapping[field.key] ?? ''} onChange={e => updateMapping(field.key, e.target.value)}>
                <option value="">{field.key === 'tableNumber' ? 'Auto-generated (T-01…)' : field.required ? 'Choose a column' : 'Unmapped'}</option>
                {inspected.headers.map(h => <option value={h} key={h}>{h}</option>)}
              </select>
            </label>)}
            <label>Member separators
              <select value={delimiter} onChange={e => { setDelimiter(e.target.value as Delimiter); setEdits({}); setPage(0); }}>
                <option value="auto">Auto · split member lists</option>
                <option value="keep">Keep commas in names</option>
                <option value="comma">Split all commas</option>
                <option value="single">One name per cell</option>
              </select>
            </label>
          </fieldset>
          <p className="mt-3 font-normal">Numbered member columns merge automatically. Changing a mapping or separator resets preview edits.</p>
        </details>}
        </>}
      </SetupDialog>}
      {/* Separated Create New Hackathon Modal (Bottom sheet on <sm — Sword Cursor Stays on Top) */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[1000] flex items-end justify-center overflow-y-auto bg-black/70 p-0 sm:items-center sm:p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setCreateOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-event-title"
            className="fixed inset-x-0 bottom-0 flex w-full max-h-[92dvh] flex-col overflow-hidden rounded-t-2xl rounded-b-none border-2 border-b-0 border-[#111111] bg-card text-[#111111] shadow-[0_-4px_0px_#111111] sm:static sm:w-full sm:max-w-xl sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl sm:border-b-2 sm:shadow-[8px_8px_0px_#111111]"
          >
            {/* Sticky Header */}
            <div className="sticky top-0 z-10 flex shrink-0 items-start justify-between gap-3 border-b-2 border-[#111111] bg-card px-4 py-3.5 sm:px-6 sm:py-4">
              <div>
                <h2 id="create-event-title" className="text-lg font-extrabold text-[#111111] sm:text-xl">
                  Create New Hackathon
                </h2>
                <p className="mt-1 text-xs leading-5 text-[#57534E]">
                  Configure your event and initial Round 1 criteria. Additional rounds can be added after creation.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => setCreateOpen(false)}
                title="Close new event modal"
                aria-label="Close new event modal"
                className="grid min-h-[44px] min-w-[44px] shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-card text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111] disabled:opacity-40 sm:h-9 sm:w-9 sm:min-h-0 sm:min-w-0"
              >
                <X size={17} strokeWidth={2.5} />
              </button>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-4 pb-4 sm:px-6 sm:pt-5">
            {statusBadge(createDraft)}

            <fieldset disabled={!createDraft.ready}>
              <form id="create-hackathon-form" onSubmit={(e) => { void createHackathon(e); }} className="space-y-4">
                {/* Hackathon Name */}
                <label className="block">
                  <span className="mb-1.5 block font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#111111]">
                    Hackathon Name
                  </span>
                  <input
                    name="name"
                    value={creation.name}
                    onChange={e => setCreation({ ...creation, name: e.target.value })}
                    required
                    maxLength={120}
                    placeholder="Hackathon name"
                    className="w-full rounded-lg border-2 border-[#111111] bg-card px-3 py-2.5 text-sm font-medium text-[#111111] placeholder:text-[#57534E] focus:outline-none focus:shadow-[3px_3px_0px_#F15A14]"
                  />
                </label>

                {/* Event Date + Judges Per Team */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="block">
                    <span className="mb-1.5 block font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#111111]">
                      Event Date
                    </span>
                    <input
                      type="date"
                      name="date"
                      value={creation.date}
                      onChange={e => setCreation({ ...creation, date: e.target.value })}
                      required
                      className="w-full rounded-lg border-2 border-[#111111] bg-card px-3 py-2 font-mono text-sm font-semibold text-[#111111] focus:outline-none focus:shadow-[3px_3px_0px_#F15A14]"
                    />
                  </label>

                  <div>
                    <span className="mb-1.5 block font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#111111]">
                      Judges Per Team
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label="Decrease judges per team"
                        onClick={() =>
                          setCreation((c) => ({
                            ...c,
                            targetJudgeCount: String(Math.max(1, (Number(c.targetJudgeCount) || 1) - 1)),
                          }))
                        }
                        className="grid h-[42px] w-10 shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-raised font-mono text-base font-extrabold text-[#111111] transition-colors hover:bg-[#F15A14]"
                      >
                        −
                      </button>
                      <input
                        type="number"
                        name="targetJudgeCount"
                        value={creation.targetJudgeCount}
                        onChange={e => setCreation({ ...creation, targetJudgeCount: e.target.value })}
                        min={1}
                        max={100}
                        className="h-[42px] !min-h-0 flex-1 rounded-lg border-2 border-[#111111] bg-card px-2 text-center font-mono text-sm font-extrabold tabular-num text-[#111111] focus:outline-none focus:shadow-[3px_3px_0px_#F15A14]"
                      />
                      <button
                        type="button"
                        aria-label="Increase judges per team"
                        onClick={() =>
                          setCreation((c) => ({
                            ...c,
                            targetJudgeCount: String(Math.min(100, (Number(c.targetJudgeCount) || 1) + 1)),
                          }))
                        }
                        className="grid h-[42px] w-10 shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-raised font-mono text-base font-extrabold text-[#111111] transition-colors hover:bg-[#F15A14]"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                {/* Initial Status Segmented Toggle (Zero Truncation) */}
                <div>
                  <span className="mb-1.5 block font-mono text-[11px] font-bold uppercase tracking-[0.06em] text-[#111111]">
                    Initial Status
                  </span>
                  <input type="hidden" name="status" value={creation.status} />
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="Initial event status">
                    <button
                      type="button"
                      onClick={() => setCreation({ ...creation, status: 'draft' })}
                      className={`min-h-[42px] rounded-lg border-2 border-[#111111] px-3 py-2 font-mono text-xs font-extrabold transition-colors ${
                        creation.status === 'draft'
                          ? 'bg-[#F15A14] text-[#111111] shadow-[2px_2px_0px_#111111]'
                          : 'bg-card text-[#111111] hover:bg-surface'
                      }`}
                    >
                      Draft (Recommended)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreation({ ...creation, status: 'live' })}
                      className={`min-h-[42px] rounded-lg border-2 border-[#111111] px-3 py-2 font-mono text-xs font-extrabold transition-colors ${
                        creation.status === 'live'
                          ? 'bg-[#F15A14] text-[#111111] shadow-[2px_2px_0px_#111111]'
                          : 'bg-card text-[#111111] hover:bg-surface'
                      }`}
                    >
                      Published
                    </button>
                  </div>
                </div>

                {/* Round 1 Configuration Box (Warm Cream — Zero Black Box!) */}
                <div className="space-y-3 rounded-xl border-2 border-[#111111] bg-raised p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-[#111111]">Round 1 Configuration</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-[#111111] bg-card px-2 py-0.5 font-mono text-[10px] font-bold text-[#57534E]">
                        Editable while Draft
                      </span>
                      <span className="rounded border border-[#111111] bg-[#111111] px-2 py-0.5 font-mono text-[10px] font-bold tabular-num text-surface">
                        Total:{' '}
                        {Number(
                          createRounds[0]!.criteria
                            .reduce((sum, c) => sum + (Number.isFinite(c.maxScore) ? c.maxScore : 0), 0)
                            .toFixed(2),
                        )}{' '}
                        pts
                      </span>
                    </div>
                  </div>

                  <label className="block">
                    <span className="sr-only">Round 1 name</span>
                    <input
                      value={createRounds[0]!.name}
                      required
                      maxLength={120}
                      placeholder="e.g., Round 1 — Preliminary"
                      onChange={(e) =>
                        setCreateRounds((curr) => curr.map((r, idx) => (idx === 0 ? { ...r, name: e.target.value } : r)))
                      }
                      className="w-full rounded-lg border-2 border-[#111111] bg-card px-3 py-2 text-xs font-bold text-[#111111] placeholder:text-[#57534E] focus:outline-none focus:shadow-[3px_3px_0px_#F15A14]"
                    />
                  </label>

                  <div className="space-y-2">
                    {createRounds[0]!.criteria.map((item, idx) => (
                      <div key={item.id} className="flex items-center gap-2">
                        <input
                          aria-label={`Initial criterion ${idx + 1} name`}
                          value={item.name}
                          required
                          maxLength={120}
                          placeholder="e.g., Innovation"
                          onChange={(e) =>
                            setCreateRounds((curr) =>
                              curr.map((r, rI) =>
                                rI === 0
                                  ? { ...r, criteria: r.criteria.map((c) => (c.id === item.id ? { ...c, name: e.target.value } : c)) }
                                  : r,
                              ),
                            )
                          }
                          className="min-w-0 flex-1 rounded-lg border-2 border-[#111111] bg-card px-3 py-2 text-xs font-medium text-[#111111] placeholder:text-[#57534E] focus:outline-none focus:shadow-[2px_2px_0px_#F15A14]"
                        />
                        <input
                          aria-label={`Initial criterion ${idx + 1} max score`}
                          type="number"
                          min="0.01"
                          max="100000"
                          step="0.01"
                          required
                          placeholder="Pts"
                          value={Number.isNaN(item.maxScore) ? '' : item.maxScore}
                          onChange={(e) => {
                            const val = e.target.value === '' ? Number.NaN : Number(e.target.value);
                            setCreateRounds((curr) =>
                              curr.map((r, rI) =>
                                rI === 0
                                  ? {
                                      ...r,
                                      criteria: r.criteria.map((c) =>
                                        c.id === item.id ? { ...c, maxScore: val } : c,
                                      ),
                                    }
                                  : r,
                              ),
                            );
                          }}
                          className="h-[38px] !min-h-0 w-20 rounded-lg border-2 border-[#111111] bg-card px-2 text-center font-mono !text-xs font-bold tabular-num text-[#111111] placeholder:text-[#57534E] focus:outline-none focus:shadow-[2px_2px_0px_#F15A14]"
                        />
                        <button
                          type="button"
                          aria-label={`Remove criterion ${idx + 1}`}
                          disabled={createRounds[0]!.criteria.length <= 1}
                          onClick={() =>
                            setCreateRounds((curr) =>
                              curr.map((r, rI) =>
                                rI === 0 ? { ...r, criteria: r.criteria.filter((c) => c.id !== item.id) } : r,
                              ),
                            )
                          }
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[#111111]/30 bg-card text-[#111111] transition-colors hover:border-[#DC2626] hover:bg-[#ffedea] hover:text-[#DC2626] disabled:opacity-30"
                        >
                          <Trash2 size={14} strokeWidth={2.2} />
                        </button>
                      </div>
                    ))}
                  </div>

                  <button
                    type="button"
                    disabled={createRounds[0]!.criteria.length >= 50}
                    onClick={() =>
                      setCreateRounds((curr) =>
                        curr.map((r, rI) =>
                          rI === 0
                            ? { ...r, criteria: [...r.criteria, { id: makeCriterionId(), name: '', maxScore: Number.NaN }] }
                            : r,
                        ),
                      )
                    }
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-[#111111] bg-card px-3 py-2 text-xs font-bold text-[#111111] transition-colors hover:border-solid hover:bg-[#fff1e4]"
                  >
                    <Plus size={14} strokeWidth={2.5} />
                    Add Criterion
                  </button>
                </div>

                {/* Z-Score Checkbox */}
                <label className="flex items-start gap-2.5 text-xs font-semibold text-[#111111]">
                  <input
                    name="normalization"
                    checked={creation.normalization}
                    onChange={e => setCreation({ ...creation, normalization: e.target.checked })}
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0 rounded border-2 border-[#111111] accent-[#F15A14]"
                  />
                  <span>Use judge-adjusted scores (Z-Score) instead of raw scores</span>
                </label>

                {createError && <p role="alert" className="error text-xs">{createError}</p>}
              </form>
            </fieldset>
            </div>

            {/* Sticky Bottom Footer */}
            <div className="sticky bottom-0 z-10 flex shrink-0 flex-wrap justify-end gap-3 border-t-2 border-[#111111] bg-raised px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => setCreateOpen(false)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-lg border-2 border-[#111111] bg-card px-4 py-2 text-sm font-extrabold text-[#111111] shadow-[2px_2px_0px_#111111] transition-colors hover:bg-[#111111] hover:text-surface disabled:opacity-50 sm:flex-none sm:shadow-[3px_3px_0px_#111111]"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="create-hackathon-form"
                disabled={Boolean(busy)}
                className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-5 py-2 text-sm font-extrabold text-[#111111] shadow-[2px_2px_0px_#111111] transition-colors hover:bg-[#111111] hover:text-surface disabled:opacity-50 sm:flex-none sm:shadow-[3px_3px_0px_#111111]"
              >
                {busy === 'create' && <LoaderCircle size={15} className="animate-spin" />}
                Create Hackathon
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
