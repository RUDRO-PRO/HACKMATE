'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Archive, MemberEditor, PinControls, RosterGuard, type Guard } from './RosterControls';
import { useDraft, usePreference, rosterRequest } from '@/lib/organizerState';
import { teamMembers, type Delimiter } from '@hackmate/shared/teamMetadata';
import TeamDetails from '@/components/TeamDetails';
import HackMateLoader from '@/components/HackMateLoader';
import Papa from 'papaparse';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Layers,
  LoaderCircle,
  LockKeyhole,
  MapPin,
  Plus,
  QrCode,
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
  const [csvOpen, setCsvOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [copiedEventId, setCopiedEventId] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoCsvInitRef = useRef('');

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
  const [rosterFilter, setRosterFilter] = useState<'active' | 'missing'>('active');
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [copiedTeamId, setCopiedTeamId] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement>(null);
  const teamCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [rosterPage, setRosterPage] = useState(0);
  const [showAllRoster, setShowAllRoster] = useState(false);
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
    return () => {
      mounted.current = false;
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (teamCopyTimerRef.current) clearTimeout(teamCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!exportMenuRef.current?.contains(e.target as Node)) setExportMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [exportMenuOpen]);

  // Auto-open CSV panel only on initial load of an event with zero teams (or a saved CSV draft)
  useEffect(() => {
    if (!active) {
      autoCsvInitRef.current = '';
      setCsvOpen(false);
      setSettingsOpen(false);
      return;
    }
    if (!loadingRoster && !rosterError && autoCsvInitRef.current !== active.id) {
      autoCsvInitRef.current = active.id;
      setCsvOpen(
        Boolean(csv.trim()) ||
          (roster.length === 0 && active.status !== 'published' && !active.finalizedAt),
      );
    }
  }, [active, loadingRoster, rosterError, roster.length, csv]);

  useEffect(() => {
    if (!createOpen) return;
    setCreateError('');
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

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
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
  }, [roster, rosterSearch, rosterFilter]);

  const PAGE_SIZE = 50;
  const totalRosterPages = Math.max(1, Math.ceil(filteredRoster.length / PAGE_SIZE));
  const safeRosterPage = Math.min(rosterPage, totalRosterPages - 1);
  const visibleRoster = showAllRoster || filteredRoster.length <= PAGE_SIZE
    ? filteredRoster
    : filteredRoster.slice(safeRosterPage * PAGE_SIZE, safeRosterPage * PAGE_SIZE + PAGE_SIZE);

  const previewOptionalCols = useMemo(() => populatedOptionalColumns(parsed).filter(c => c.key !== 'members'), [parsed]);

  const roundValidationError = validateRoundsList(rounds);

  return (
    <div className="space-y-4">
      {active && active.status!=='published' && statusBadge(draft)}
      {guard && active && <RosterGuard guard={guard} eventId={active.id} close={() => setGuard(null)} reload={reloadRoster} />}
      {active && !draft.ready && draft.status === 'failed' && <p className="notice">Draft unavailable. Retry before editing.</p>}
      {/* Unified Event Command Card */}
      <section className="rounded-xl border-2 border-[#111111] bg-[#FFFFFF] p-5 shadow-[4px_4px_0px_#111111]">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <span className="inline-block rounded border border-[#111111] bg-[#F15A14] px-2 py-0.5 font-mono text-[10px] font-black uppercase tracking-[0.08em] text-[#111111]">
              Active Event
            </span>
            <h2 className="mt-1.5 text-2xl font-extrabold leading-tight tracking-tight text-[#111111]">
              {active ? active.name : 'No Hackathon Selected'}
            </h2>
            {active ? (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-xs font-bold text-[#111111]">
                <span className="rounded-md border border-[#111111] bg-[#FAF9F5] px-2.5 py-1 tabular-num">
                  {activeRoundList.length} {activeRoundList.length === 1 ? 'Round' : 'Rounds'}
                </span>
                <span className="rounded-md border border-[#111111] bg-[#FAF9F5] px-2.5 py-1 tabular-num">
                  {new Date(active.date).toLocaleDateString()}
                </span>
                <span className="rounded-md border border-[#111111] bg-[#FAF9F5] px-2.5 py-1 tabular-num">
                  {roster.length} {roster.length === 1 ? 'Team' : 'Teams'}
                </span>
                <span className="rounded-md border border-[#111111] bg-[#FAF9F5] px-2.5 py-1 tabular-num">
                  {participantCount} {participantCount === 1 ? 'Participant' : 'Participants'}
                </span>
                <button
                  type="button"
                  onClick={() => copyEventId(active.id)}
                  title="Copy Event ID"
                  className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs font-bold transition-colors ${
                    copiedEventId
                      ? 'border-[#111111] bg-[#15803D] text-[#FFFFFF]'
                      : 'border-[#111111] bg-[#FFFFFF] text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5]'
                  }`}
                >
                  {copiedEventId ? (
                    <span>Copied ✓</span>
                  ) : (
                    <>
                      <span className="max-w-[160px] truncate sm:max-w-none">ID: {active.id}</span>
                      <Copy size={12} />
                    </>
                  )}
                </button>
              </div>
            ) : (
              <p className="mt-2 text-sm text-[#57534E]">
                Create a hackathon to configure rounds, import teams, and invite staff.
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-4 py-2 text-sm font-extrabold text-[#111111] shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#111111] hover:text-[#FAF9F5] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111]"
            >
              <Plus size={16} strokeWidth={2.5} />
              New Event
            </button>
            {!active && (
              <Link href="/organizer/history" className="btn">
                Restore an event
              </Link>
            )}
            {active && (
              <>
                <button
                  type="button"
                  aria-expanded={csvOpen}
                  aria-controls="setup-csv-drawer"
                  onClick={() => setCsvOpen((curr) => !curr)}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] px-4 py-2 text-sm font-extrabold shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111] ${
                    csvOpen
                      ? 'bg-[#111111] text-[#FAF9F5] hover:bg-[#F15A14] hover:text-[#111111]'
                      : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5]'
                  }`}
                >
                  <UploadCloud size={15} strokeWidth={2.3} />
                  Import CSV
                </button>
                <button
                  type="button"
                  aria-expanded={settingsOpen}
                  aria-controls="setup-settings-drawer"
                  onClick={() => setSettingsOpen((curr) => !curr)}
                  className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] px-4 py-2 text-sm font-extrabold shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111] ${
                    settingsOpen
                      ? 'bg-[#111111] text-[#FAF9F5] hover:bg-[#F15A14] hover:text-[#111111]'
                      : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5]'
                  }`}
                >
                  <SlidersHorizontal size={15} strokeWidth={2.3} />
                  Settings &amp; Rounds
                </button>
              </>
            )}
          </div>
        </div>

        {/* Bottom Slim Scoring Policy & Lifecycle Strip */}
        {active && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t-2 border-[#111111] pt-3">
            <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-[#57534E]">
              <span className="inline-flex items-center gap-1 font-mono font-extrabold text-[#111111]">
                {active.status === 'draft' ? (
                  <SlidersHorizontal size={12} strokeWidth={2.4} />
                ) : (
                  <LockKeyhole size={12} strokeWidth={2.4} />
                )}
                {active.status === 'draft' ? 'Editable until live' : 'Locked'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-semibold text-[#111111]">
                {active.normalizationEnabled ? 'Judge-adjusted scores' : 'Raw scores'}
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Overall
                {active.tieBreakers.length > 0 ? ` → ${active.tieBreakers.join(' → ')}` : ''} → Joint Rank
              </span>
            </p>

            <div className="flex shrink-0 items-center gap-2">
              {active.status === 'draft' && (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => { void goLive(); }}
                  className="inline-flex items-center gap-1.5 rounded-md border-2 border-[#111111] bg-[#15803D] px-3 py-1.5 font-mono text-xs font-extrabold uppercase text-[#FFFFFF] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5] disabled:opacity-50"
                >
                  {busy === 'go-live' ? <LoaderCircle size={13} className="animate-spin" /> : <Radio size={13} />}
                  Publish Event (Go Live)
                </button>
              )}
              {active.status === 'live' && (
                <Link
                  href="/organizer/leaderboard"
                  className="inline-flex items-center gap-1 rounded-md border-2 border-[#111111] bg-[#111111] px-3 py-1.5 font-mono text-xs font-extrabold uppercase text-[#FAF9F5] transition-colors hover:bg-[#F15A14] hover:text-[#111111]"
                >
                  Open Live Leaderboard →
                </Link>
              )}
            </div>
          </div>
        )}

        {/* Slide-down Settings & Rounds 2-Column Workspace */}
        {active && settingsOpen && (
          <div id="setup-settings-drawer" className="mt-4 border-t-2 border-[#111111] pt-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left Column (lg:col-span-4) — Compact Event & Live Controls */}
              <aside className="space-y-4 rounded-xl border-2 border-[#111111] bg-[#FAF9F5] p-4 lg:col-span-4">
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
                          disabled={Boolean(busy) || active.status === 'published'}
                          onClick={() => { void switchActiveRound(round.roundNumber); }}
                          aria-pressed={isCurrent}
                          className={`rounded-lg border-2 border-[#111111] px-3 py-1.5 font-mono text-xs font-extrabold transition-colors disabled:cursor-not-allowed ${
                            isCurrent
                              ? 'bg-[#F15A14] text-[#111111] shadow-[2px_2px_0px_#111111] disabled:opacity-100'
                              : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5] disabled:opacity-60'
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
                  <div className="mt-2.5 inline-flex items-center gap-2">
                    <button
                      type="button"
                      aria-label="Decrease target judges"
                      disabled={roundsLocked || Boolean(busy) || targetJudgeCount <= 1}
                      onClick={() => setTargetJudgeCount((curr) => Math.max(1, (Number.isFinite(curr) ? curr : 1) - 1))}
                      className="grid h-9 w-9 place-items-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] font-mono text-base font-extrabold text-[#111111] transition-colors hover:bg-[#F15A14] disabled:opacity-40"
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
                      className="h-9 !min-h-0 w-16 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-2 text-center font-mono !text-sm font-extrabold tabular-num text-[#111111]"
                    />
                    <button
                      type="button"
                      aria-label="Increase target judges"
                      disabled={roundsLocked || Boolean(busy) || targetJudgeCount >= 100}
                      onClick={() => setTargetJudgeCount((curr) => Math.min(100, (Number.isFinite(curr) ? curr : 1) + 1))}
                      className="grid h-9 w-9 place-items-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] font-mono text-base font-extrabold text-[#111111] transition-colors hover:bg-[#F15A14] disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* 3. Lock / Publish Status Box (Clean White Card) */}
                {roundsLocked && (
                  <div className="rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-3">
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
                      {new Date(active.date).toLocaleDateString()} · {active.normalizationEnabled ? 'Judge-adjusted' : 'Raw scores'}
                    </p>
                  </div>

                  {active.status === 'draft' && (
                    <div className="space-y-2.5 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-3">
                      <h4 className="font-mono text-[11px] font-extrabold uppercase tracking-[0.05em] text-[#111111]">
                        Scoring Policy
                      </h4>
                      <select
                        aria-label="Scoring method"
                        value={policy.adjusted ? 'adjusted' : 'raw'}
                        onChange={e => setPolicy({ ...policy, adjusted: e.target.value === 'adjusted' })}
                        className="rounded-lg border-2 border-[#111111] bg-[#FAF9F5] px-2.5 py-2 text-xs font-semibold text-[#111111]"
                      >
                        <option value="raw">Raw scores (recommended)</option>
                        <option value="adjusted">Judge-adjusted scores</option>
                      </select>
                      <label className="block text-[11px] font-bold text-[#57534E]">
                        Tie-breakers (comma-separated)
                        <input
                          value={policy.order}
                          onChange={e => setPolicy({ ...policy, order: e.target.value })}
                          className="mt-1 rounded-lg border-2 border-[#111111] bg-[#FAF9F5] px-2.5 py-1.5 text-xs font-medium text-[#111111]"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={async () => {
                          setBusy('policy');
                          try {
                            await api(eventPath(active.id) + '/policy', {
                              method: 'PATCH',
                              body: {
                                normalizationEnabled: policy.adjusted,
                                tieBreakers: policy.order.split(',').map(s => s.trim()).filter(Boolean),
                              },
                            });
                            await refreshEvents();
                            setNotice('Official scoring policy saved.');
                          } catch (err) {
                            setError(messageOf(err));
                          } finally {
                            setBusy('');
                          }
                        }}
                        className="inline-flex min-h-[36px] w-full items-center justify-center rounded-lg border-2 border-[#111111] bg-[#111111] px-3 py-1.5 font-mono text-xs font-extrabold uppercase text-[#FAF9F5] transition-colors hover:bg-[#F15A14] hover:text-[#111111] disabled:opacity-50"
                      >
                        Save scoring policy
                      </button>
                    </div>
                  )}
                </div>
              </aside>

              {/* Right Column (lg:col-span-8) — Compact Multi-Round Builder Cards */}
              <div className="space-y-4 lg:col-span-8">
                {/* Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Layers size={18} className="text-[#111111]" />
                      <h3 className="text-lg font-extrabold text-[#111111]">Multi-Round Builder</h3>
                    </div>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      Configure 1–5 weighted rounds with custom criteria and point totals.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border-2 border-[#111111] bg-[#FAF9F5] px-2.5 py-1 font-mono text-xs font-bold tabular-num text-[#111111]">
                      {rounds.length} / 5 ROUNDS
                    </span>
                    {!roundsLocked && (
                      <button
                        type="button"
                        disabled={rounds.length >= 5 || Boolean(busy)}
                        onClick={() => setRounds((curr) => [...curr, emptyRoundDraft(curr.length + 1)])}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-1 text-xs font-extrabold text-[#111111] shadow-[2px_2px_0px_#111111] transition-colors hover:bg-[#F15A14] disabled:opacity-40"
                      >
                        <Plus size={13} strokeWidth={2.6} />
                        Add Round
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setSettingsOpen(false)}
                      className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-1 text-xs font-extrabold text-[#111111] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5]"
                    >
                      <X size={13} strokeWidth={2.5} />
                      Close
                    </button>
                  </div>
                </div>

                {/* Round Cards */}
                <div className="space-y-4">
                  {rounds.map((round, rIdx) => {
                    const roundTotal = round.criteria.reduce((sum, c) => sum + (Number.isFinite(c.maxScore) ? c.maxScore : 0), 0);
                    return (
                      <div key={round.roundNumber} className="space-y-3 rounded-xl border-2 border-[#111111] bg-[#FAF9F5] p-4">
                        {/* Compact Round Header Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2.5">
                          <div className="flex min-w-0 flex-1 items-center gap-2">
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
                              className="min-w-[160px] max-w-sm flex-1 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-1.5 text-sm font-bold text-[#111111]"
                            />
                          </div>

                          <div className="flex shrink-0 flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-[#57534E]">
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
                                className="h-8 !min-h-0 w-16 rounded-md border-2 border-[#111111] bg-[#FFFFFF] px-1.5 text-center font-mono !text-xs font-bold tabular-num text-[#111111]"
                              />
                            </label>
                            <span className="rounded-md border-2 border-[#111111] bg-[#111111] px-2.5 py-1 font-mono text-xs font-bold tabular-num text-[#FAF9F5]">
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
                                className="grid h-8 w-8 place-items-center rounded-md border-2 border-[#111111] bg-[#FFFFFF] text-[#57534E] hover:bg-[#ffedea] hover:text-[#9f2412] disabled:opacity-40"
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </div>

                        {/* 2-Column White Neo-Brutalist Criterion Cards */}
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          {round.criteria.map((criterion, cIdx) => (
                            <div
                              key={criterion.id}
                              className="flex items-center gap-2 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-2.5 shadow-[2px_2px_0px_#111111]"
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
                                className="min-w-0 flex-1 border-0 bg-transparent px-1 py-1 text-sm font-medium text-[#111111] outline-none focus:bg-[#FAF9F5]"
                              />
                              <div className="flex shrink-0 items-center gap-1">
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
                                  className="h-8 !min-h-0 w-14 rounded border border-[#111111] bg-[#FAF9F5] px-1.5 text-center font-mono !text-xs font-bold tabular-num text-[#111111]"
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
                                  className="grid h-7 w-7 shrink-0 place-items-center rounded text-[#57534E] hover:bg-[#ffedea] hover:text-[#9f2412] disabled:opacity-30"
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
                              className="flex min-h-[54px] items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-[#111111]/55 bg-[#FFFFFF] p-2.5 font-mono text-xs font-bold text-[#111111] transition-colors hover:border-[#111111] hover:bg-[#fff1e4] disabled:opacity-40"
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
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    {roundValidationError ? (
                      <p className="text-xs font-semibold text-[#9f2412]">{roundValidationError}</p>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      disabled={Boolean(roundValidationError) || Boolean(busy)}
                      onClick={() => { void saveRounds(); }}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-5 py-2 text-sm font-extrabold text-[#111111] shadow-[3px_3px_0px_#111111] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5] disabled:opacity-50"
                    >
                      {busy === 'rounds' ? <LoaderCircle size={15} className="animate-spin" /> : <Check size={15} strokeWidth={2.6} />}
                      Save Rounds &amp; Criteria
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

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

            {csvOpen && (
              <div id="setup-csv-drawer" className="mb-5 rounded-xl border-2 border-[#111111] bg-[#FAF9F5] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-[#111111]">Import Teams via CSV</h2>
                    {active.status !== 'published' && !active.finalizedAt && (
                      <p className="mt-0.5 text-sm leading-6 text-[#57534E]">
                        Upload your roster, check the member names, then import the teams.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {active.status !== 'published' && !active.finalizedAt && (
                      <button type="button" className="btn" onClick={downloadSampleCsv}>
                        <Download size={15} />
                        Download Sample CSV
                      </button>
                    )}
                    <button type="button" className="btn min-h-8 px-3 py-1 text-xs" onClick={() => setCsvOpen(false)}>
                      <X size={13} />
                      Close
                    </button>
                  </div>
                </div>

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

            </div>
            )}
            <Archive
              eventId={active.id}
              locked={active.status === 'published'}
              open={archiveOpen}
              onOpenChange={setArchiveOpen}
              hideTrigger
              restore={target => setGuard({ action: 'restore', target })}
            />
            {loadingRoster && !roster.length && (
              <div className="grid min-h-40 place-items-center py-6">
                <HackMateLoader variant="inline" statusText="LOADING TEAM ROSTER..." />
              </div>
            )}
            {/* Saved Team Roster */}
            {roster.length === 0 && !loadingRoster && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 border-[#111111]/20 bg-[#FAF9F5] px-4 py-3">
                <p className="text-sm font-medium text-[#57534E]">No active teams imported yet.</p>
                <button
                  type="button"
                  onClick={() => setArchiveOpen(true)}
                  className="inline-flex items-center rounded-md border-2 border-[#111111] bg-[#FFFFFF] px-3 py-1.5 font-mono text-xs font-bold text-[#111111] hover:bg-[#F15A14]"
                >
                  Archived / Removed
                </button>
              </div>
            )}

            {roster.length > 0 && (
              <div className={csvOpen ? 'mt-5 border-t-2 border-[#111111] pt-5' : ''}>
                {/* Roster Toolbar */}
                <div className="mb-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-extrabold text-[#111111]">
                        Saved Team Roster ({roster.length})
                      </h3>
                      <p className="mt-0.5 text-xs font-medium text-[#57534E]">
                        <span className="font-semibold text-[#111111]">{participantCount}</span>{' '}
                        {participantCount === 1 ? 'participant' : 'participants'} ·{' '}
                        <span className={missingMembersCount > 0 ? 'font-bold text-[#803600]' : 'font-semibold text-[#111111]'}>
                          {missingMembersCount} {missingMembersCount === 1 ? 'team' : 'teams'} without names
                        </span>{' '}
                        · {withdrawnCount} withdrawn · Keep exported PINs private.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <label className="relative">
                        <Search
                          size={14}
                          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#57534E]"
                        />
                        <input
                          aria-label="Filter saved teams"
                          value={rosterSearch}
                          onChange={(e) => {
                            setRevealedId(null);
                            setRosterPage(0);
                            setRosterSearch(e.target.value);
                          }}
                          placeholder="Search team, ID, table, or member..."
                          className="w-60 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] py-1.5 pl-8 pr-3 text-xs font-medium text-[#111111] placeholder:text-[#57534E] focus:shadow-[2px_2px_0px_#F15A14] sm:w-64"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={loadingRoster}
                        onClick={reloadRoster}
                        className="inline-flex min-h-[36px] items-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold text-[#111111] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5] disabled:opacity-50"
                      >
                        Refresh
                      </button>
                      {canClearRoster && (
                        <button
                          type="button"
                          onClick={() => setGuard({ action: 'clear', target: active })}
                          className="inline-flex min-h-[36px] items-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-1.5 text-xs font-bold text-[#9f2412] transition-colors hover:bg-[#ffedea]"
                        >
                          Clear Roster
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline Filter Pill Bar */}
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRosterFilter('active');
                        setRosterPage(0);
                      }}
                      className={`rounded-full border-2 border-[#111111] px-3 py-1 font-mono text-xs font-bold transition-colors ${
                        rosterFilter === 'active'
                          ? 'bg-[#111111] text-[#FAF9F5]'
                          : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#FAF9F5]'
                      }`}
                    >
                      Active Teams ({roster.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRosterFilter('missing');
                        setRosterPage(0);
                      }}
                      className={`rounded-full border-2 border-[#111111] px-3 py-1 font-mono text-xs font-bold transition-colors ${
                        rosterFilter === 'missing'
                          ? 'bg-[#F15A14] text-[#111111]'
                          : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#fff1e4]'
                      }`}
                    >
                      Missing Members ({missingMembersCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => setArchiveOpen(true)}
                      className="rounded-full border-2 border-[#111111] bg-[#FFFFFF] px-3 py-1 font-mono text-xs font-bold text-[#111111] transition-colors hover:bg-[#FAF9F5]"
                    >
                      Archived / Removed
                    </button>
                  </div>
                </div>

                {/* Natural-Flow Roster Table (Zero Double Scrolling) */}
                <div
                  role="region"
                  aria-label="Saved teams"
                  tabIndex={0}
                  className="hm-roster overflow-x-auto rounded-lg border-2 border-[#111111] bg-[#FFFFFF]"
                >
                  <table className="w-full min-w-[740px] border-collapse">
                    <thead className="hm-roster-head sticky top-0 z-10 border-y-2 border-[#111111] bg-[#FAF9F5]">
                      <tr>
                        <th>Room / Table</th>
                        <th>Team &amp; ID</th>
                        <th>Team Members</th>
                        <th>Access PIN &amp; Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {!visibleRoster.length && (
                        <tr>
                          <td colSpan={4} className="py-6 text-center text-sm font-medium text-[#57534E]">
                            No matching teams.{' '}
                            <button
                              type="button"
                              onClick={() => {
                                setRosterSearch('');
                                setRosterFilter('active');
                              }}
                              className="font-bold text-[#111111] underline hover:text-[#F15A14]"
                            >
                              Clear filter
                            </button>
                          </td>
                        </tr>
                      )}
                      {visibleRoster.map((team) => {
                        const isCopied = copiedTeamId === team.id;
                        return (
                          <tr key={team.id} className="border-t border-[#111111]/15 bg-[#FFFFFF] transition-colors hover:bg-[#fff8f1]">
                            <td className="whitespace-nowrap align-top">
                              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#111111] !bg-[#111111] px-2.5 py-1.5 font-mono text-xs font-bold !text-[#FAF9F5]">
                                <MapPin size={13} strokeWidth={2.4} className="shrink-0 text-[#F15A14]" aria-hidden="true" />
                                <span className="!text-[#FAF9F5]">{team.tableNumber}</span>
                              </span>
                            </td>
                            <td className="align-top">
                              <p className="text-base font-extrabold leading-snug text-[#111111]">
                                {team.name}
                              </p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                <button
                                  type="button"
                                  title={`Copy Team ID ${team.teamCode}`}
                                  onClick={() => copyTeamCode(team.id, team.teamCode)}
                                  className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-xs font-semibold transition-colors ${
                                    isCopied
                                      ? 'border-[#111111] bg-[#15803D] text-[#FFFFFF]'
                                      : 'border-[#111111]/30 bg-[#FAF9F5] text-[#111111] hover:border-[#111111]'
                                  }`}
                                >
                                  <span>{isCopied ? 'Copied ✓' : team.teamCode}</span>
                                  {!isCopied && <Copy size={11} strokeWidth={2.2} />}
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(busy)}
                                  onClick={() => void exportPdf([team])}
                                  className="inline-flex items-center gap-1 rounded border border-[#111111] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[11px] font-bold text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111] disabled:opacity-40"
                                >
                                  <QrCode size={11} strokeWidth={2.2} />
                                  QR Card
                                </button>
                              </div>
                              {team.leaderEmail && (
                                <p className="mt-1.5 text-xs font-medium text-[#57534E]">
                                  {team.leaderEmail}
                                </p>
                              )}
                              <TeamDetails team={{ ...team, members: undefined }} />
                            </td>
                            <td className="align-top">
                              <MemberEditor
                                locked={active?.status === 'published' || Boolean(active?.finalizedAt)}
                                team={team}
                                reload={() => {
                                  reloadRoster();
                                  setNotice('Team members saved.');
                                }}
                              />
                            </td>
                            <td className="align-top">
                              <PinControls
                                team={team}
                                visible={revealedId === team.id}
                                toggle={() => setRevealedId(revealedId === team.id ? null : team.id)}
                                print={() => void exportPdf([team], true)}
                                guard={setGuard}
                                locked={active.status === 'published'}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Pagination Bar (>50 teams) */}
                {filteredRoster.length > PAGE_SIZE && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs text-[#57534E]">
                    <span>
                      {showAllRoster
                        ? `Showing all ${filteredRoster.length} teams`
                        : `Showing ${safeRosterPage * PAGE_SIZE + 1}–${Math.min(
                            (safeRosterPage + 1) * PAGE_SIZE,
                            filteredRoster.length,
                          )} of ${filteredRoster.length} teams`}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {!showAllRoster && (
                        <>
                          <button
                            type="button"
                            disabled={safeRosterPage === 0}
                            onClick={() => setRosterPage(safeRosterPage - 1)}
                            className="rounded border-2 border-[#111111] bg-[#FFFFFF] px-2.5 py-1 font-bold text-[#111111] hover:bg-[#FAF9F5] disabled:opacity-40"
                          >
                            Prev
                          </button>
                          <button
                            type="button"
                            disabled={safeRosterPage + 1 >= totalRosterPages}
                            onClick={() => setRosterPage(safeRosterPage + 1)}
                            className="rounded border-2 border-[#111111] bg-[#FFFFFF] px-2.5 py-1 font-bold text-[#111111] hover:bg-[#FAF9F5] disabled:opacity-40"
                          >
                            Next
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowAllRoster((curr) => !curr)}
                        className="rounded border-2 border-[#111111] bg-[#FAF9F5] px-2.5 py-1 font-bold text-[#111111] hover:bg-[#F15A14]"
                      >
                        {showAllRoster ? `Paginate (${PAGE_SIZE}/page)` : `Show all (${filteredRoster.length})`}
                      </button>
                    </div>
                  </div>
                )}

                {/* Clean Single-Row Print & Export Action Bar */}
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t-2 border-[#111111] pt-4">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => {
                        void exportPdf();
                      }}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-4 py-2 text-sm font-extrabold text-[#111111] shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#111111] hover:text-[#FAF9F5] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111] disabled:opacity-50"
                    >
                      {busy === 'pdf' ? <LoaderCircle size={15} className="animate-spin" /> : <QrCode size={15} />}
                      Public Table QR Cards (A4)
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(busy)}
                      onClick={() => void exportPdf(roster, true)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-4 py-2 text-sm font-extrabold text-[#111111] shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#111111] hover:text-[#FAF9F5] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111] disabled:opacity-50"
                    >
                      Private Credential Slips (A4)
                    </button>

                    <div ref={exportMenuRef} className="relative">
                      <button
                        type="button"
                        aria-expanded={exportMenuOpen}
                        aria-haspopup="menu"
                        onClick={() => setExportMenuOpen((curr) => !curr)}
                        className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] px-4 py-2 text-sm font-extrabold shadow-[3px_3px_0px_#111111] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:shadow-[4px_4px_0px_#111111] ${
                          exportMenuOpen
                            ? 'bg-[#111111] text-[#FAF9F5]'
                            : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#111111] hover:text-[#FAF9F5]'
                        }`}
                      >
                        <Download size={15} />
                        Export CSV
                        <ChevronDown size={14} className={exportMenuOpen ? 'rotate-180 transition-transform' : 'transition-transform'} />
                      </button>

                      {exportMenuOpen && (
                        <div
                          role="menu"
                          className="absolute bottom-12 left-0 z-30 min-w-[210px] rounded-lg border-2 border-[#111111] bg-[#FFFFFF] p-1.5 shadow-[4px_4px_0px_#111111]"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => {
                              setExportMenuOpen(false);
                              downloadRoster();
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-bold text-[#111111] hover:bg-[#FAF9F5]"
                          >
                            <Download size={14} />
                            Roster CSV
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={!withPins.length || Boolean(busy)}
                            onClick={() => {
                              setExportMenuOpen(false);
                              exportCredentials();
                            }}
                            className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-xs font-bold text-[#111111] hover:bg-[#FAF9F5] disabled:opacity-40"
                          >
                            <Download size={14} />
                            Credentials CSV ({withPins.length})
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <Link
                    href="/organizer/judges"
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] bg-[#111111] px-4 py-2 text-sm font-extrabold text-[#FAF9F5] shadow-[3px_3px_0px_#F15A14] transition-[transform,background-color,color,box-shadow] duration-150 hover:-translate-x-[1px] hover:-translate-y-[1px] hover:bg-[#F15A14] hover:text-[#111111] hover:shadow-[4px_4px_0px_#111111] active:translate-x-[2px] active:translate-y-[2px] active:shadow-[1px_1px_0px_#111111]"
                  >
                    Next: Judges &amp; Live Floor →
                  </Link>
                </div>
              </div>
            )}
          </section>
      )}

      {/* Separated Create New Hackathon Modal (Standard z-50 Overlay — Sword Cursor Stays on Top) */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/70 p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) setCreateOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-event-title"
            className="w-full max-w-xl max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border-2 border-[#111111] bg-[#FFFFFF] p-6 text-[#111111] shadow-[8px_8px_0px_#111111]"
          >
            {/* Header */}
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 id="create-event-title" className="text-xl font-extrabold text-[#111111]">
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
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] text-[#111111] transition-colors hover:bg-[#F15A14] hover:text-[#111111] disabled:opacity-40"
              >
                <X size={17} strokeWidth={2.5} />
              </button>
            </div>

            {statusBadge(createDraft)}

            <fieldset disabled={!createDraft.ready}>
              <form onSubmit={(e) => { void createHackathon(e); }} className="space-y-4">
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
                    className="w-full rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2.5 text-sm font-medium text-[#111111] placeholder:text-[#57534E] focus:outline-none focus:shadow-[3px_3px_0px_#F15A14]"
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
                      className="w-full rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 font-mono text-sm font-semibold text-[#111111] focus:outline-none focus:shadow-[3px_3px_0px_#F15A14]"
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
                        className="grid h-[42px] w-10 shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-[#FAF9F5] font-mono text-base font-extrabold text-[#111111] transition-colors hover:bg-[#F15A14]"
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
                        className="h-[42px] !min-h-0 flex-1 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-2 text-center font-mono text-sm font-extrabold tabular-num text-[#111111] focus:outline-none focus:shadow-[3px_3px_0px_#F15A14]"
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
                        className="grid h-[42px] w-10 shrink-0 place-items-center rounded-lg border-2 border-[#111111] bg-[#FAF9F5] font-mono text-base font-extrabold text-[#111111] transition-colors hover:bg-[#F15A14]"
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
                          : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#FAF9F5]'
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
                          : 'bg-[#FFFFFF] text-[#111111] hover:bg-[#FAF9F5]'
                      }`}
                    >
                      Published
                    </button>
                  </div>
                </div>

                {/* Round 1 Configuration Box (Warm Cream — Zero Black Box!) */}
                <div className="space-y-3 rounded-xl border-2 border-[#111111] bg-[#FAF9F5] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-[#111111]">Round 1 Configuration</span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded border border-[#111111] bg-[#FFFFFF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#57534E]">
                        Editable while Draft
                      </span>
                      <span className="rounded border border-[#111111] bg-[#111111] px-2 py-0.5 font-mono text-[10px] font-bold tabular-num text-[#FAF9F5]">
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
                      className="w-full rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#111111] placeholder:text-[#57534E] focus:outline-none focus:shadow-[3px_3px_0px_#F15A14]"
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
                          className="min-w-0 flex-1 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#111111] placeholder:text-[#57534E] focus:outline-none focus:shadow-[2px_2px_0px_#F15A14]"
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
                          className="h-[38px] !min-h-0 w-20 rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-2 text-center font-mono !text-xs font-bold tabular-num text-[#111111] placeholder:text-[#57534E] focus:outline-none focus:shadow-[2px_2px_0px_#F15A14]"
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
                          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-[#111111]/30 bg-[#FFFFFF] text-[#111111] transition-colors hover:border-[#DC2626] hover:bg-[#ffedea] hover:text-[#DC2626] disabled:opacity-30"
                        >
                          <Trash2 size={14} strokeWidth={2.2} />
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
                    className="inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border-2 border-dashed border-[#111111] bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#111111] transition-colors hover:border-solid hover:bg-[#fff1e4]"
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

                {/* Footer */}
                <div className="flex justify-end gap-3 border-t-2 border-[#111111]/10 pt-4">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => setCreateOpen(false)}
                    className="inline-flex min-h-[42px] items-center justify-center rounded-lg border-2 border-[#111111] bg-[#FFFFFF] px-4 py-2 text-sm font-extrabold text-[#111111] shadow-[3px_3px_0px_#111111] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5] disabled:opacity-50"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(busy)}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border-2 border-[#111111] bg-[#F15A14] px-5 py-2 text-sm font-extrabold text-[#111111] shadow-[3px_3px_0px_#111111] transition-colors hover:bg-[#111111] hover:text-[#FAF9F5] disabled:opacity-50"
                  >
                    {busy === 'create' && <LoaderCircle size={15} className="animate-spin" />}
                    Create Hackathon
                  </button>
                </div>
              </form>
            </fieldset>
          </div>
        </div>
      )}
    </div>
  );
}
