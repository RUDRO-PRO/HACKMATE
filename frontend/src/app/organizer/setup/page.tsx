'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Archive, MemberEditor, PinControls, RosterGuard, type Guard } from './RosterControls';
import { useDraft, usePreference, rosterRequest } from '@/lib/organizerState';
import { teamMembers, type Delimiter } from '@hackmate/shared/teamMetadata';
import TeamDetails from '@/components/TeamDetails';
import Papa from 'papaparse';
import {
  Check,
  Copy,
  Download,
  Layers,
  LoaderCircle,
  MapPin,
  Plus,
  QrCode,
  Radio,
  Search,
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
  CANONICAL_FIELDS,
  populatedOptionalColumns,
  rosterCell,
  type CanonicalField,
  type ColumnMapping,
  type InspectedCsv,
} from '@/lib/roster';

function rosterSummary(teams: number, participants: number) {
  return teams + (teams === 1 ? ' team' : ' teams') + ' · ' + participants + (participants === 1 ? ' participant' : ' participants');
}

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

function makeCriterionId(): string {
  return `crit_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;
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
  const { active, refreshEvents, session } = useConsole();

  // Command bar & readiness state
  const [overview, setOverview] = useState<Overview | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  // Create New Hackathon form state
  const [createRounds, setCreateRounds] = useState<RoundInput[]>(() => [emptyRoundDraft(1)]);
  const [createError, setCreateError] = useState('');

  // Active Event Multi-Round Builder state
  const [rounds, updateRounds] = useState<RoundInput[]>(() => [emptyRoundDraft(1)]);
  const [targetJudgeCount, updateTarget] = useState(1);

  // Flexible CSV Importer state
  const [csv, setCsv] = useState('');
  const [inspected, setInspected] = useState<InspectedCsv | null>(null);
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({});
  const [parsed, setParsed] = useState<TeamInput[]>([]);
  const [csvError, setCsvError] = useState('');

  // Saved Roster state
  const [roster, setRoster] = useState<SavedTeam[]>([]);
  const [rosterSearch, setRosterSearch] = usePreference('rosterSearch', '');
  const [loadingRoster, setLoadingRoster] = useState(false);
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
  const [policy, setPolicy] = usePreference('policy', { adjusted: active?.normalizationEnabled ?? false, order: active?.tieBreakers.join(', ') ?? '' });
  const [guard, setGuard] = useState<Guard | null>(null);
  const [repeatedNames, setRepeatedNames] = useState(0);
  const [commaCells, setCommaCells] = useState(0);
  const [confirmedSplit, setConfirmedSplit] = useState(false);
  const needsReview = commaCells > 0 && !confirmedSplit;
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
  const importLock = useRef(false);
  const createDialog = useRef<HTMLDialogElement>(null);

  const setRounds: typeof updateRounds = next => { setDirty(true); updateRounds(next); };
  const setTargetJudgeCount: typeof updateTarget = next => { setDirty(true); updateTarget(next); };
  const createDraft = useDraft('new', { creation, createRounds }, draft => {
    setCreation(draft.creation); setCreateRounds(draft.createRounds);
  });
  const draft = useDraft(active?.id ?? '', {
    csv, columnMapping, mapped, delimiter, edits, importKey,
    config: dirty ? { rounds, targetJudgeCount } : null,
  }, saved => {
    setCsv(saved.csv); setColumnMapping(saved.columnMapping); setMapped(saved.mapped);
    setDelimiter(saved.delimiter); setEdits(saved.edits); setImportKey(saved.importKey);
    if (saved.config) {
      setDirty(true); setRounds(saved.config.rounds); setTargetJudgeCount(saved.config.targetJudgeCount);
    }
  });
  function statusBadge(state: typeof draft) {
    return <div role="status" className="mb-3 flex flex-wrap items-center gap-2 text-xs text-muted">Workspace edits
      {state.status === 'failed' ? <button className="btn" onClick={state.retry} type="button">Not saved — retry</button>
        : state.status === 'conflict' ? 'Another version was saved. Review the recovered draft.'
        : <span className="pill">{state.status === 'saved' ? 'All changes saved' : state.status === 'loading' ? 'Loading draft…' : 'Saving changes...'}</span>}
    </div>;
  }
  const reloadRoster = () => { setRevealedId(null); setReload(v => v + 1); };
  const withdrawnCount = useMemo(() => roster.reduce((n, team) =>
    n + (team.participants?.filter(p => p.status === 'withdrawn').length ?? 0), 0), [roster]);
  const participantCount = useMemo(() => roster.reduce((total, team) => total + (team.members?.length ?? 0), 0), [roster]);
  const withPins = useMemo(() => roster.filter((team) => team.pin), [roster]);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (createOpen) {
      setCreateError('');
      if (!createDialog.current?.open) createDialog.current?.showModal();
    } else if (createDialog.current?.open) {
      createDialog.current?.close();
    }
  }, [createOpen]);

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
    void request.then(([teams, ov]) => {
      if (!ignore) { setRoster(teams); setOverview(ov); window.dispatchEvent(new CustomEvent('hackmate:roster',{detail:ov})); }
    }).catch(reason => { if (!ignore) setRosterError(messageOf(reason)); })
      .finally(() => { if (!ignore) setLoadingRoster(false); });
    return () => { ignore = true; };
  }, [active?.id, reload, session.token]);

  const manualMapping = mapped ? columnMapping : undefined;
  useEffect(() => {
    setConfirmedSplit(false); setCommaCells(0);
    setParsed([]); setPage(0); setCsvError('');
    if (!csv.trim()) { setInspected(null); return; }
    const worker = new Worker(new URL('../../../lib/roster.worker.ts', import.meta.url));
    worker.onmessage = ({ data }) => {
      setInspected(data.info ?? null);
      if (!mapped && data.info) setColumnMapping(data.info.autoMapping);
      setRepeatedNames(data.repeatedNames ?? 0);
      setCommaCells(data.ambiguous ?? 0);
      setParsed(data.teams ?? []);
      setCsvError(data.error ?? '');
    };
    worker.onerror = () => setCsvError('Could not read the CSV. Reload and try again.');
    worker.postMessage({ csv, mapping: manualMapping, delimiter, tables: roster.map(t => t.tableNumber) });
    return () => worker.terminate();
  }, [csv, manualMapping, mapped, delimiter, roster]);

  function handleCsvChange(value: string) {
    setCsv(value); setMapped(false); setColumnMapping({}); setEdits({}); setParsed([]);
    setImportKey(value ? crypto.randomUUID() : '');
    setError(''); setNotice('');
  }

  function updateMapping(field: CanonicalField, header: string) {
    const next = { ...columnMapping };
    if (header) next[field] = header;
    else delete next[field];
    setEdits({}); setMapped(true); setColumnMapping(next);
  }

  const reviewed = useMemo(() => parsed.map(team => {
    const text = Object.hasOwn(edits,team.tableNumber) ? edits[team.tableNumber] : undefined;
    if (text === undefined) return team;
    const members = teamMembers(text.split('\n')) ?? [];
    return { ...team, members };
  }), [parsed, edits]);

  async function readFile(file?: File): Promise<void> {
    if (!file || !draft.ready || busy) return;
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > 1_000_000) {
      setCsvError('Choose a CSV file smaller than 1 MB.');
      return;
    }
    try {
      const value = await file.text();
      setDelimiter('auto');
      handleCsvChange(value);
    } catch (reason) {
      setCsvError(messageOf(reason));
    }
  }

  function validateRoundsList(list: RoundInput[]): string | null {
    if (!list.length || list.length > 5) return 'Configure 1 to 5 rounds.';
    for (const round of list) {
      if (!round.name.trim()) return `Round ${round.roundNumber} needs a name.`;
      if (!Number.isFinite(round.weight) || round.weight <= 0 || round.weight > 1000) {
        return `Round ${round.roundNumber} weight must be greater than 0 (max 1000).`;
      }
      if (!round.criteria.length) return `Round ${round.roundNumber} must have at least 1 criterion.`;
      const ids = new Set<string>();
      for (const criterion of round.criteria) {
        if (!criterion.name.trim()) return `All criteria in Round ${round.roundNumber} must have a name.`;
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
    const targetCount = Number(form.get('targetJudgeCount') || 1);
    setBusy('create');
    setCreateError('');
    setError('');
    setNotice('');
    try {
      const created = await api<Hackathon>('/api/organizer/hackathons', {
        method: 'POST',
        body: {
          name: String(form.get('name')).trim(),
          date: String(form.get('date')),
          rounds: cleanRoundsPayload(createRounds),
          targetJudgeCount: Number.isInteger(targetCount) && targetCount >= 1 && targetCount <= 100 ? targetCount : 1,
          status: String(form.get('status') || 'draft') as 'draft' | 'live',
          normalizationEnabled: form.get('normalization') === 'on',
          autoEmailAt: null,
        },
      });
      setCreation({ name: '', date: new Date().toISOString().slice(0,10), status: 'draft', targetJudgeCount: '1', normalization: false });
      setCreateOpen(false);
      setCreateRounds([emptyRoundDraft(1)]);
      await refreshEvents(created.id);
      setNotice(`Created "${created.name}" (${created.status.toUpperCase()}).`);
    } catch (reason) {
      setCreateError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  async function saveRounds(): Promise<void> {
    if (!active || busy) return;
    const validationErr = validateRoundsList(rounds);
    if (validationErr) {
      setError(validationErr);
      return;
    }
    setBusy('rounds');
    setError('');
    setNotice('');
    try {
      await api(`${eventPath(active.id)}/rounds`, {
        method: 'PATCH',
        body: {
          rounds: cleanRoundsPayload(rounds),
          targetJudgeCount: Math.max(1, Math.min(100, Math.round(targetJudgeCount || 1))),
        },
      });
      await refreshEvents();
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
    setBusy('active-round');
    setError('');
    setNotice('');
    try {
      await api(`${eventPath(active.id)}/active-round`, {
        method: 'PATCH',
        body: { activeRound: nextRound },
      });
      await refreshEvents();
      setNotice(`Active round switched to Round ${nextRound}. Judges & mentors now score Round ${nextRound}.`);
    } catch (reason) {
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
      await api<Hackathon>(`${eventPath(active.id)}/go-live`, {
        method: 'PATCH',
        body: {},
      });
      await refreshEvents();
      setReload((v) => v + 1);
      setNotice(`${active.name} is now LIVE! Judges and mentors can discover the event by email and begin scoring.`);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  async function importTeams(): Promise<void> {
    if (!active || !parsed.length || needsReview || importLock.current || loadingRoster || rosterError) return;
    importLock.current = true;
    setBusy('import');
    setError('');
    setNotice('');
    try {
      const generated = await api<Credential[]>(`${eventPath(active.id)}/teams/bulk`, {
        method: 'POST',
        body: { teams: reviewed, reviewed: true, importKey },
        timeout: 600_000,
      });
      if (!mounted.current) return;
      handleCsvChange('');
      reloadRoster();
      setNotice(`${generated.length} teams saved to ${active.name}. Encrypted PINs and QR cards are ready below.`);
    } catch (reason) {
      if (mounted.current) {
        setError(messageOf(reason));
        setReload((value) => value + 1);
      }
    } finally {
      importLock.current = false;
      if (mounted.current) setBusy('');
    }
  }

  function downloadRoster() {
    const rows = roster.map(team => ({
      team_name: team.name, table_number: team.tableNumber, leader_email: team.leaderEmail,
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

  function exportCredentials(): void {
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
        await QRCode.toCanvas(qr, qrPayload, { width: 480, margin: 1, errorCorrectionLevel: 'M' });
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

  const copy = (value: string): void => {
    void copyText(value)
      .then(() => setNotice('Copied to clipboard.'))
      .catch((reason: unknown) => setError(messageOf(reason)));
  };

  const roundsLocked = !draft.ready || !active || active.status !== 'draft' || (overview?.evaluationCount ?? 0) > 0;
  const canClearRoster = Boolean(active && active.status === 'draft' && (overview?.evaluationCount ?? 0) === 0);
  const activeRoundList = active?.rounds?.length ? active.rounds : [];

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return roster;
    return roster.filter((team) =>
      [team.name, ...(team.members ?? []), team.tableNumber, team.teamCode, team.track, team.projectTitle, team.problemStatement].join(' ').toLowerCase().includes(q),
    );
  }, [roster, rosterSearch]);

  const previewOptionalCols = useMemo(() => populatedOptionalColumns(parsed).filter(c => c.key !== 'members'), [parsed]);

  const roundValidationError = validateRoundsList(rounds);

  return (
    <div className="space-y-4">
      {active && active.status!=='published' && statusBadge(draft)}
      {guard && active && <RosterGuard guard={guard} eventId={active.id} close={() => setGuard(null)} reload={reloadRoster} />}
      {active && !draft.ready && draft.status === 'failed' && <p className="notice">Draft unavailable. Retry before editing.</p>}
      {/* Active Event Command Bar */}
      <section className="panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="label mb-0">Event Basics</span>
              <h2 className="text-xl font-semibold text-[#111111]">{active ? active.name : 'No Hackathon Selected'}</h2>
            </div>
            {active ? (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
                <span>{activeRoundList.length} {activeRoundList.length === 1 ? 'round' : 'rounds'}</span>
                <span>·</span>
                <span>{new Date(active.date).toLocaleDateString()}</span>
                <span>{rosterSummary(roster.length, participantCount)}</span>
                <span>•</span>
                <button
                  type="button"
                  onClick={() => copy(active.id)}
                  className="inline-flex items-center gap-1.5 rounded font-mono text-muted hover:text-[#111111]"
                  title="Copy Event ID"
                >
                  ID: {active.id}
                  <Copy size={12} />
                </button>
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted">Create a hackathon to configure rounds, import teams, and invite staff.</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={active?"btn":"btn-primary"} onClick={() => setCreateOpen(true)}>
              <Plus size={16} />
              New Event
            </button>
            {!active && <Link href="/organizer/history" className="btn">Restore an event</Link>}
            {active?.status === 'draft' && (
              <button
                type="button"
                className="btn-primary"
                disabled={Boolean(busy)}
                onClick={() => { void goLive(); }}
              >
                {busy === 'go-live' ? <LoaderCircle size={16} className="animate-spin" /> : <Radio size={16} />}
                Publish Event (Go Live)
              </button>
            )}
            {active?.status === 'live' && (
              <Link href="/organizer/leaderboard" className="btn-primary">
                Open Live Leaderboard
              </Link>
            )}
          </div>
        </div>

        {active && (
          <details className="mt-4 border-t border-outline pt-3">
            <summary className="cursor-pointer text-sm font-semibold">Advanced event settings</summary>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-outline pt-4">
            {/* Active Round Switcher */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs uppercase tracking-wider text-muted">Active Round:</span>
              <div className="flex flex-wrap gap-1 rounded-full border border-outline bg-surface p-1">
                {activeRoundList.map((round) => {
                  const isCurrent = round.roundNumber === active.activeRound;
                  return (
                    <button
                      key={round.roundNumber}
                      type="button"
                      disabled={Boolean(busy) || active.status === 'published'}
                      onClick={() => { void switchActiveRound(round.roundNumber); }}
                      aria-pressed={isCurrent}
                      className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                        isCurrent ? 'bg-signal text-[#111111] border border-[#111111]' : 'text-muted hover:bg-raised hover:text-[#111111]'
                      }`}
                    >
                      R{round.roundNumber}: {round.name}
                    </button>
                  );
                })}
              </div>
            </div>

          </div>
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Layers size={18} className="text-[#111111]" />
                  <h2 className="text-lg font-semibold text-[#111111]">Multi-Round Builder</h2>
                </div>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Configure 1–5 weighted rounds with custom criteria and point totals.
                </p>
              </div>
              <span className="pill tabular-num font-mono text-[#111111]">{rounds.length} / 5 ROUNDS</span>
            </div>

            {roundsLocked && (
              <p className="notice mb-4 text-xs">
                {active.status !== 'draft'
                  ? `Event is ${active.status.toUpperCase()}. Rounds and criteria are locked, though you can switch the Active Round above while live.`
                  : 'Evaluations already exist for this draft, so rounds cannot be replaced.'}
              </p>
            )}

            <div className="mb-4 rounded-control border border-outline bg-raised p-3">
              <label className="flex items-center justify-between gap-4">
                <div>
                  <span className="text-xs font-semibold text-[#111111]">Target Judges per Team</span>
                  <span className="mt-0.5 block text-[11px] text-muted">
                    Teams below this threshold trigger under-judged coverage alerts.
                  </span>
                </div>
                <input
                  type="number"
                  min={1}
                  max={100}
                  disabled={roundsLocked || Boolean(busy)}
                  value={targetJudgeCount}
                  onChange={(e) => setTargetJudgeCount(Number(e.target.value))}
                  className="tabular-num w-20 text-center font-mono text-[#111111]"
                />
              </label>
            </div>

            <div className="space-y-4">
              {rounds.map((round, rIdx) => {
                const roundTotal = round.criteria.reduce((sum, c) => sum + (Number.isFinite(c.maxScore) ? c.maxScore : 0), 0);
                return (
                  <div key={round.roundNumber} className="rounded-control border border-outline bg-raised p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-[#111111] bg-signal px-2.5 py-0.5 font-mono text-xs font-semibold text-[#111111]">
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
                        className="min-w-0 flex-1 bg-surface py-2 text-sm font-semibold"
                      />
                      <label className="flex items-center gap-1.5 text-xs text-muted">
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
                          className="tabular-num w-16 bg-surface py-2 text-center font-mono text-xs text-[#111111]"
                        />
                      </label>
                      {!roundsLocked && (
                        <button
                          type="button"
                          title={`Remove Round ${round.roundNumber}`} aria-label={`Remove Round ${round.roundNumber}`}
                          disabled={rounds.length <= 1 || Boolean(busy)}
                          onClick={() =>
                            setRounds((curr) =>
                              curr
                                .filter((_, idx) => idx !== rIdx)
                                .map((item, idx) => ({ ...item, roundNumber: idx + 1 })),
                            )
                          }
                          className="rounded-lg p-2 text-muted hover:text-rose"
                        >
                          <Trash2 size={15} />
                        </button>
                      )}
                    </div>

                    <div className="mt-3 space-y-2">
                      {round.criteria.map((criterion, cIdx) => (
                        <div key={criterion.id} className="flex items-center gap-2 rounded-lg border border-outline bg-surface px-2.5 py-2">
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
                            className="min-w-0 flex-1 border-0 bg-transparent px-1 py-1 text-sm"
                          />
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
                            className="tabular-num w-20 bg-raised py-1.5 text-center font-mono text-xs text-[#111111]"
                          />
                          <span className="text-[11px] text-muted">pts</span>
                          {!roundsLocked && (
                            <button
                              type="button"
                              title={`Remove criterion ${cIdx + 1}`} aria-label={`Remove criterion ${cIdx + 1}`}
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
                              className="rounded p-1.5 text-muted hover:text-rose"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="tabular-num font-mono text-xs text-muted">
                        Round Max: <strong className="text-[#111111]">{Number(roundTotal.toFixed(2))} pts</strong>
                      </span>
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
                          className="btn min-h-8 px-3 py-1 text-xs"
                        >
                          <Plus size={13} />
                          Add Criterion
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {!roundsLocked && (
              <div className="mt-4 space-y-3">
                <button
                  type="button"
                  className="btn w-full"
                  disabled={rounds.length >= 5 || Boolean(busy)}
                  onClick={() =>
                    setRounds((curr) => [...curr, emptyRoundDraft(curr.length + 1)])
                  }
                >
                  <Plus size={16} />
                  Add Round ({rounds.length}/5)
                </button>
                {roundValidationError && <p className="text-xs text-rose">{roundValidationError}</p>}
                <button
                  type="button"
                  disabled={Boolean(roundValidationError) || Boolean(busy)}
                  onClick={() => { void saveRounds(); }}
                  className="btn-primary w-full"
                >
                  {busy === 'rounds' ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}
                  Save Rounds &amp; Criteria
                </button>
              </div>
            )}
          </details>
        )}
      </section>

      {active && <section className="panel space-y-3 p-5">
        <h2 className="text-lg font-semibold">Official scoring policy · {active.status === 'draft' ? 'Editable until live' : 'Locked'}</h2>
        <p className="text-sm">Saved method · {active.normalizationEnabled ? 'Judge-adjusted scores' : 'Raw scores'} · Overall → {active.tieBreakers.join(' → ')} → joint rank</p>
        {active.status === 'draft' && <>
          <select aria-label="Scoring method" value={policy.adjusted ? 'adjusted' : 'raw'} onChange={e => setPolicy({...policy,adjusted:e.target.value==='adjusted'})}>
            <option value="raw">Raw scores (recommended)</option><option value="adjusted">Judge-adjusted scores</option>
          </select>
          <label className="block text-sm">Tie-breakers in order · comma-separated criterion names or IDs
            <input value={policy.order} onChange={e => setPolicy({...policy,order:e.target.value})} /></label>
          <p className="text-xs text-secondary">Unavailable criteria are skipped. Use the same score scale for comparable groups. Judge adjustment is less reliable with few teams.</p>
          <button className="btn" disabled={!!busy} onClick={async () => {
            setBusy('policy');
            try {
              await api(eventPath(active.id) + '/policy', {method:'PATCH', body:{normalizationEnabled:policy.adjusted,tieBreakers:policy.order.split(',').map(s => s.trim()).filter(Boolean)}});
              await refreshEvents(); setNotice('Official scoring policy saved.');
            } catch (err) { setError(messageOf(err)); } finally { setBusy(''); }
          }}>Save scoring policy</button>
        </>}
      </section>}
      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice border-emerald/35 text-emerald-ink">{notice}</p>}

      {active && (

          <section className="panel min-w-0 p-5">
            {rosterError && (
              <div role="alert" className="error mb-4 flex items-center justify-between gap-3">
                <span>{rosterError}</span>
                <button type="button" className="btn" onClick={() => setReload((value) => value + 1)}>
                  Reload teams
                </button>
              </div>
            )}

            <details open={!roster.length} className="mb-4">
              <summary className="font-extrabold">CSV import</summary>
            {active.status!=='published' && !active.finalizedAt && <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-[#111111]">Import Teams via CSV</h2>
                <p className="mt-1 text-sm leading-6 text-muted">
                  Upload your roster, check the member names, then import the teams.
                </p>
              </div>
              <button type="button" className="btn" onClick={downloadSampleCsv}><Download size={15} />Download Sample CSV</button>
            </div>}

            {active.status === 'published' || active.finalizedAt ? (
              <p className="text-sm text-secondary">Imports closed after finalization. You can still export the roster or correct participant names.</p>
            ) : (
              <>
                <div
                  onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    if (!busy) void readFile(e.dataTransfer.files[0]);
                  }}
                  className={`hm-import flex flex-col items-center rounded-control border border-dashed px-4 py-6 text-center transition-colors ${
                    dragging ? 'border-[#111111] bg-elevated' : 'border-outline-strong bg-raised'
                  }`}
                >
                  <UploadCloud className="mb-2 text-[#111111]" size={28} />
                  <p className="text-sm font-semibold text-[#111111]">Drop your CSV roster here</p>
                  <p className="mt-1 text-xs text-muted">1–500 teams • CSV up to 1 MB</p>
                  <button
                    type="button"
                    disabled={!draft.ready || Boolean(busy)}
                    onClick={() => fileInput.current?.click()}
                    className="btn mt-3"
                  >
                    Browse CSV File
                  </button>
                  <input
                    ref={fileInput}
                    disabled={!draft.ready || Boolean(busy)}
                    aria-label="Upload CSV roster"
                    type="file"
                    accept=".csv,text/csv"
                    className="sr-only"
                    onChange={(e) => {
                      void readFile(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>

                <details className="mt-4">
                  <summary className="cursor-pointer text-sm text-muted">Paste CSV instead</summary>
                <label className="mt-4 block">
                  <span className="label">Or paste CSV</span>
                  <textarea
                    value={csv}
                    disabled={Boolean(busy) || !draft.ready}
                    onChange={(e) => handleCsvChange(e.target.value)}
                    rows={4}
                    className="font-mono text-xs leading-6"
                  />
                </label>
                </details>
                {/* Compact Column Mapper */}
                {inspected && <label className="mt-4 block"><span className="label">Member separators</span>
                  <select value={delimiter} onChange={e => { setDelimiter(e.target.value as Delimiter); setEdits({}); }}>
                    <option value="auto">Auto · review commas before import</option>
                    <option value="keep">Keep commas in names · split semicolons, pipes and lines</option>
                    <option value="comma">Split commas, semicolons, pipes and lines</option>
                    <option value="single">One name per cell</option>
                  </select>
                  <small>Repeated team rows are grouped. Changing columns or separators resets preview edits.</small>
                </label>}
                {inspected && (
                  <details className="mt-4 rounded-control border border-outline bg-raised p-3">
                    <summary className="cursor-pointer text-sm text-muted">Adjust column mapping</summary>
                    {inspected.ambiguousFields.length > 0 && (
                      <p className="mb-3 rounded border border-outline-strong bg-surface px-3 py-2 text-xs text-secondary">
                        Multiple columns matched {inspected.ambiguousFields.join(', ')}. Choose the exact source column below.
                      </p>
                    )}

                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {CANONICAL_FIELDS.map((field) => {
                        const mapped = columnMapping[field.key] ?? '';
                        const missingRequired = field.required && !mapped;
                        return (
                          <label key={field.key} className="block">
                            <span className={`mb-1 block text-[11px] font-semibold ${missingRequired ? 'text-rose' : 'text-muted'}`}>
                              {field.label} {field.required ? '*' : ''}
                            </span>
                            <select
                              value={mapped}
                              onChange={(e) => updateMapping(field.key, e.target.value)}
                              className={`py-2 text-xs ${missingRequired ? 'border-rose/60' : ''}`}
                            >
                              <option value="">Unmapped</option>
                              {inspected.headers.map((header) => (
                                <option key={header} value={header}>
                                  {header}
                                </option>
                              ))}
                            </select>
                          </label>
                        );
                      })}
                    </div>
                  </details>
                )}

                <div aria-live="polite" className="mt-4 space-y-2">
                  {csvError && <p role="alert" className="error text-xs">{csvError}</p>}
                  {parsed.length > 0 && (
                    <p className="notice border-emerald/35 text-xs text-emerald-ink">
                      {rosterSummary(reviewed.length, reviewed.reduce((sum,t) => sum + (t.members?.length ?? 0),0))} · Review before import.
                      {reviewed.filter(team => !team.members?.length).length} teams without names. Use one line per participant.
                    </p>
                  )}
                  {busy === 'import' && (
                    <p role="status" className="notice text-xs text-secondary">
                      Saving teams and generating encrypted PINs. Large rosters can take a minute.
                    </p>
                  )}
                </div>

                {parsed.length > 0 && (
                  <>
                    {repeatedNames > 0 && <p className="notice mt-3">Repeated member entries in the CSV · {repeatedNames}. Matching names within a team are combined. Review the names before import.</p>}
                    {commaCells > 0 && <label className="notice mt-3 flex items-start gap-3">
                      <input className="mt-1 shrink-0" type="checkbox" checked={confirmedSplit}
                        onChange={event => setConfirmedSplit(event.target.checked)} />
                      <span>I reviewed the comma-separated names ({commaCells} cells). For names like “Doe, Jane”, select “Keep commas” above or put the full name on one line before importing.</span>
                    </label>}
                    {reviewed.length > 25 && <div className="mt-3 flex items-center gap-3">
                      <button className="btn" disabled={!page} onClick={() => setPage(page-1)}>Previous</button>
                      {page+1} / {Math.ceil(reviewed.length/25)}
                      <button className="btn" disabled={(page+1)*25 >= reviewed.length} onClick={() => setPage(page+1)}>Next</button>
                    </div>}
                    <div role="region" aria-label="CSV preview" tabIndex={0} className="mt-4 max-h-60 overflow-auto scroll-pt-12 rounded-control border border-outline">
                      <table className="w-full">
                        <thead className="sticky top-0 z-10 border-b-2 border-[#111111] bg-[#FAF9F5] text-[#111111] [&_th]:font-semibold [&_th]:text-[#111111]">
                          <tr>
                            <th>Room / Table</th>
                            <th>Team Name</th><th>Participants</th>
                            {previewOptionalCols.map(({ key, label }) => <th key={key}>{label}</th>)}
                          </tr>
                        </thead>
                        <tbody>
                          {reviewed.slice(page * 25, page * 25 + 25).map((team) => (
                            <tr key={team.tableNumber}>
                              <td className="whitespace-nowrap font-mono text-xs text-[#111111]">{team.tableNumber}</td>
                              <td className="font-semibold text-[#111111]">{team.name}</td>
                              <td className="min-w-60">
                                {!team.members?.length && <span className="pill">Missing names</span>}
                                <textarea aria-label={'Participants for ' + team.name} rows={3}
                                  value={edits[team.tableNumber] ?? team.members?.join('\n') ?? ''}
                                  onChange={e => setEdits({ ...edits, [team.tableNumber]: e.target.value })} />
                              </td>
                              {previewOptionalCols.map(({ key }) => (
                                <td key={key} className="max-w-xs whitespace-pre-line break-words text-xs text-muted">{key === 'members' ? `${team.members?.length ?? 0} members · ${rosterCell(team, key)}` : rosterCell(team, key)}</td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={!draft.ready || !parsed.length || needsReview || Boolean(busy) || loadingRoster || Boolean(rosterError)}
                        onClick={() => { void importTeams(); }}
                      >
                        {busy === 'import' ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} />}
                        {busy === 'import' ? 'Generating Credentials…' : `Import ${parsed.length} Teams`}
                      </button>
                    </div>
                  </>
                )}
              </>
            )}

            </details>
            <Archive eventId={active.id} locked={active.status === 'published'} restore={target => setGuard({action:'restore', target})} />
            {loadingRoster && !roster.length && <div className="hm-skeleton" role="status" aria-label="Loading roster"/>}
            {/* Saved Team Roster */}
            {roster.length > 0 && (
              <div className="mt-4 border-t border-outline pt-3">
                <div className="hm-toolbar mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-[#111111]">Saved Team Roster ({roster.length})</h3>
                  <p className="text-xs text-muted">{participantCount} {participantCount === 1 ? 'participant' : 'participants'} · {roster.filter(team => !team.members?.length).length} teams without names · {withdrawnCount} withdrawn · Keep exported PINs private.</p>
                </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="relative">
                      <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
                      <input
                        aria-label="Filter saved teams"
                        value={rosterSearch}
                        onChange={(e) => { setRevealedId(null); setRosterSearch(e.target.value); }}
                        placeholder="Team, ID or room"
                        className="w-40 py-1.5 pl-8 text-xs"
                      />
                    </label>
                    <button type="button" className="btn text-xs" disabled={loadingRoster} onClick={reloadRoster}>Refresh roster</button>

                    {canClearRoster && <button className="btn" onClick={() => setGuard({ action:'clear', target:active })}>Clear Roster</button>}
                  </div>
                </div>

                <div role="region" aria-label="Saved teams" tabIndex={0} className="hm-roster max-h-[65dvh] overflow-auto rounded-control border border-outline">
                  <table className="w-full">
                    <thead className="sticky top-0 z-10 border-b-2 border-[#111111] bg-[#FAF9F5] text-[#111111] [&_th]:font-semibold [&_th]:text-[#111111]">
                      <tr>
                        <th>Room / Table</th>
                        <th>Team</th>
                        <th>Team members</th>
                        <th>Access PIN</th>

                      </tr>
                    </thead>
                    <tbody>
                      {!filteredRoster.length && <tr><td colSpan={4}>No matching teams. <button className="underline" type="button" onClick={() => setRosterSearch('')}>Clear filter</button></td></tr>}
                      {filteredRoster.map((team) => {

                        return (
                          <tr key={team.id}>
                            <td className="whitespace-nowrap align-top">
                              <span className="inline-flex items-center gap-1.5 rounded-md border border-outline bg-raised px-2 py-1 font-mono text-xs font-medium text-[#111111]">
                                <MapPin size={12} />
                                {team.tableNumber}
                              </span>
                            </td>
                            <td>
                              <p className="font-semibold text-[#111111]">{team.name}</p>
                              <p className="mt-1 font-mono text-xs text-muted">{team.teamCode}</p>
                              <p className="mt-1 text-xs text-muted">{team.leaderEmail}</p>
                              <TeamDetails team={{ ...team, members: undefined }} />
                              <button type="button" className="mt-2 text-xs underline" disabled={Boolean(busy)} onClick={() => void exportPdf([team])}>Reprint QR card</button>
                            </td>
                            <td className="align-top">
                              <MemberEditor locked={active?.status==='published'||!!active?.finalizedAt} team={team} reload={()=>{reloadRoster();setNotice('Team members saved.')}} />
                            </td>
                            <td className="align-top">
                              <PinControls team={team} visible={revealedId === team.id} toggle={() => setRevealedId(revealedId === team.id ? null : team.id)} print={() => void exportPdf([team], true)}
                                guard={setGuard} locked={active.status === 'published'} />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-3">
                  <button type="button" className="btn" onClick={downloadRoster}>
                    <Download size={16} /> Download roster CSV
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={!withPins.length || Boolean(busy)}
                    onClick={exportCredentials}
                  >
                    <Download size={16} />
                    Download Credentials CSV ({withPins.length})
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={Boolean(busy)}
                    onClick={() => { void exportPdf(); }}
                  >
                    {busy === 'pdf' ? <LoaderCircle size={16} className="animate-spin" /> : <QrCode size={16} />}
                    Public table cards (A4)
                  </button>
                  <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => void exportPdf(roster,true)}>
                    Private credential slips (A4)
                  </button>
                </div>
              </div>
            )}

            <Link href="/organizer/judges" className="mt-5 block rounded p-2 text-center text-sm font-medium text-muted hover:text-[#111111]">
              Continue to Judges &amp; Mentors →
            </Link>
          </section>
      )}

      {/* Separated Create New Hackathon Dialog */}
      <dialog
        ref={createDialog}
        onCancel={(e) => {
          if (busy) e.preventDefault();
          else setCreateOpen(false);
        }}
        aria-labelledby="create-event-title"
        className="max-w-xl"
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <h2 id="create-event-title" className="text-lg font-semibold text-[#111111]">Create New Hackathon</h2>
            <p className="mt-1 text-xs text-muted">
              Configure your event and initial Round 1 criteria. Additional rounds can be added after creation.
            </p>
          </div>
          <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => setCreateOpen(false)}
              title="Close new event modal" aria-label="Close new event modal"
              className="rounded-full border border-outline bg-raised p-2 text-muted hover:text-[#111111]"
            >
              <X size={18} />
            </button>
        </div>

        {statusBadge(createDraft)}
        <fieldset disabled={!createDraft.ready}>
        <form onSubmit={(e) => { void createHackathon(e); }} className="space-y-4">
          <label className="block">
            <span className="label">Hackathon name</span>
            <input name="name" value={creation.name} onChange={e => setCreation({...creation, name:e.target.value})} required maxLength={120} placeholder="Hackathon name" />
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              <span className="label">Event date</span>
              <input type="date" name="date" value={creation.date} onChange={e => setCreation({...creation, date:e.target.value})} required />
            </label>
            <label>
              <span className="label">Initial status</span>
              <select name="status" value={creation.status} onChange={e => setCreation({...creation, status:e.target.value})}>
                <option value="draft">Draft (Recommended)</option>
                <option value="live">Live immediately</option>
              </select>
            </label>
            <label>
              <span className="label">Target judges / team</span>
              <input type="number" name="targetJudgeCount" value={creation.targetJudgeCount} onChange={e => setCreation({...creation, targetJudgeCount:e.target.value})} min={1} max={100} className="tabular-num font-mono" />
            </label>
          </div>

          <div className="rounded-control border border-outline bg-raised p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#111111]">Round 1 Configuration</span>
              <span className="font-mono text-xs text-muted">Editable while Draft</span>
            </div>

            <label className="mb-3 block">
              <span className="sr-only">Round 1 name</span>
              <input
                value={createRounds[0]!.name}
                required
                maxLength={120}
                placeholder="Round name"
                onChange={(e) =>
                  setCreateRounds((curr) => curr.map((r, idx) => (idx === 0 ? { ...r, name: e.target.value } : r)))
                }
                className="bg-surface py-2 text-xs font-semibold"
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
                    placeholder="Criterion name"
                    onChange={(e) =>
                      setCreateRounds((curr) =>
                        curr.map((r, rI) =>
                          rI === 0
                            ? { ...r, criteria: r.criteria.map((c) => (c.id === item.id ? { ...c, name: e.target.value } : c)) }
                            : r,
                        ),
                      )
                    }
                    className="flex-1 bg-surface py-2 text-xs"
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
                    className="tabular-num w-20 bg-surface py-2 text-center font-mono text-xs text-[#111111]"
                  />
                  <button
                    type="button"
                    disabled={createRounds[0]!.criteria.length <= 1}
                    onClick={() =>
                      setCreateRounds((curr) =>
                        curr.map((r, rI) =>
                          rI === 0 ? { ...r, criteria: r.criteria.filter((c) => c.id !== item.id) } : r,
                        ),
                      )
                    }
                    className="p-1.5 text-muted hover:text-rose"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                setCreateRounds((curr) =>
                  curr.map((r, rI) =>
                    rI === 0
                      ? { ...r, criteria: [...r.criteria, { id: makeCriterionId(), name: '', maxScore: Number.NaN }] }
                      : r,
                  ),
                )
              }
              className="btn mt-3 min-h-8 w-full py-1 text-xs"
            >
              <Plus size={13} />
              Add Criterion
            </button>
          </div>

          <label className="flex items-start gap-3 text-xs text-muted">
            <input name="normalization" checked={creation.normalization} onChange={e => setCreation({...creation, normalization:e.target.checked})} type="checkbox" className="mt-0.5" />
            <span>
              Use judge-adjusted scores instead of raw scores
            </span>
          </label>

          {createError && <p role="alert" className="error text-xs">{createError}</p>}

          <div className="flex justify-end gap-3 pt-2">
            <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
            <button type="submit" disabled={Boolean(busy)} className="btn-primary">
              {busy === 'create' && <LoaderCircle size={16} className="animate-spin" />}
              Create Hackathon
            </button>
          </div>
        </form>
        </fieldset>
      </dialog>
    </div>
  );
}
