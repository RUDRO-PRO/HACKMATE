'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import Papa from 'papaparse';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Layers,
  LoaderCircle,
  MapPin,
  Plus,
  QrCode,
  Radio,
  Search,
  Sparkles,
  Trash2,
  UploadCloud,
  Users,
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
  type StaffMember,
  type TeamInput,
} from '@/lib/api';
import {
  CANONICAL_FIELDS,
  inspectCsv,
  serializeColumnMapping,
  validateMappedRoster,
  type CanonicalField,
  type ColumnMapping,
  type InspectedCsv,
} from '@/lib/roster';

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
  const { active, events, refreshEvents } = useConsole();

  // Command bar & readiness state
  const [overview, setOverview] = useState<Overview | null>(null);
  const [staffCount, setStaffCount] = useState(0);
  const [createOpen, setCreateOpen] = useState(false);

  // Create New Hackathon form state
  const [createRounds, setCreateRounds] = useState<RoundInput[]>(() => [emptyRoundDraft(1)]);
  const [createError, setCreateError] = useState('');

  // Active Event Multi-Round Builder state
  const [rounds, setRounds] = useState<RoundInput[]>(() => [emptyRoundDraft(1)]);
  const [targetJudgeCount, setTargetJudgeCount] = useState(1);

  // Flexible CSV Importer state
  const [csv, setCsv] = useState('');
  const [inspected, setInspected] = useState<InspectedCsv | null>(null);
  const [columnMapping, setColumnMapping] = useState<ColumnMapping>({});
  const [parsed, setParsed] = useState<TeamInput[]>([]);
  const [csvError, setCsvError] = useState('');

  // Saved Roster state
  const [roster, setRoster] = useState<SavedTeam[]>([]);
  const [rosterSearch, setRosterSearch] = useState('');
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState('');
  const [reload, setReload] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [confirmClearRoster, setConfirmClearRoster] = useState(false);
  const [confirmDeleteTeamId, setConfirmDeleteTeamId] = useState<string | null>(null);
  const [deletingTeamId, setDeletingTeamId] = useState<string | null>(null);

  // Global action feedback
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);

  const mounted = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const importLock = useRef(false);
  const createDialog = useRef<HTMLDialogElement>(null);

  const draftKey = active ? `hackmate.roster-draft:${active.id}` : null;
  const credentials: Credential[] = roster.flatMap((team) =>
    team.pin
      ? [{ id: team.id, name: team.name, tableNumber: team.tableNumber, teamCode: team.teamCode, pin: team.pin, qrPayload: JSON.stringify({ hackathonId: team.hackathonId, teamId: team.id, teamCode: team.teamCode }) }]
      : [],
  );

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (events.length === 0) setCreateOpen(true);
  }, [events.length]);

  useEffect(() => {
    if (createOpen) {
      setCreateError('');
      if (!createDialog.current?.open) createDialog.current?.showModal();
    } else if (createDialog.current?.open) {
      createDialog.current?.close();
    }
  }, [createOpen]);

  useEffect(() => {
    setRounds(toRoundInputs(active));
    setTargetJudgeCount(active?.targetJudgeCount ?? 1);
  }, [active]);

  useEffect(() => {
    setCsv('');
    setInspected(null);
    setColumnMapping({});
    setParsed([]);
    setCsvError('');
    setError('');
    setNotice('');
    setRevealed(false);
    setRosterSearch('');
    setConfirmClearRoster(false);
    setConfirmDeleteTeamId(null);
    if (!draftKey) return;
    try {
      const raw = sessionStorage.getItem(draftKey);
      if (!raw) return;
      const draft = JSON.parse(raw) as { csv?: unknown; columnMapping?: unknown } | null;
      if (typeof draft?.csv === 'string' && draft.csv.trim()) {
        setCsv(draft.csv);
        try {
          const info = inspectCsv(draft.csv);
          setInspected(info);
          const restoredMap =
            draft.columnMapping && typeof draft.columnMapping === 'object' && !Array.isArray(draft.columnMapping)
              ? (draft.columnMapping as ColumnMapping)
              : info.autoMapping;
          setColumnMapping(restoredMap);
        } catch (reason) {
          setCsvError(messageOf(reason));
        }
      }
    } catch {
      setError('Draft storage is unavailable in this browser. Keep a copy of your CSV.');
    }
  }, [draftKey]);

  useEffect(() => {
    setRoster([]);
    setRosterError('');
    setOverview(null);
    setStaffCount(0);
    if (!active) return;
    const controller = new AbortController();
    setLoadingRoster(true);
    void Promise.all([
      api<SavedTeam[]>(`${eventPath(active.id)}/teams`, { signal: controller.signal, timeout: 120_000 }),
      api<Overview>(`${eventPath(active.id)}/overview`, { signal: controller.signal, timeout: 120_000 }),
      api<StaffMember[]>(`${eventPath(active.id)}/staff`, { signal: controller.signal, timeout: 120_000 }),
    ])
      .then(([teams, ov, staff]) => {
        if (controller.signal.aborted) return;
        setRoster(teams);
        setOverview(ov);
        setStaffCount(staff.filter((s) => s.verified && !s.revokedAt).length);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setRosterError(messageOf(reason));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingRoster(false);
      });
    return () => controller.abort();
  }, [active?.id, reload]);

  useEffect(() => {
    if (!inspected) {
      setParsed([]);
      return;
    }
    try {
      const validated = validateMappedRoster(
        inspected.headers,
        inspected.rows,
        columnMapping,
        roster.map((team) => team.tableNumber),
      );
      setParsed(validated);
      setCsvError('');
    } catch (reason) {
      setParsed([]);
      setCsvError(messageOf(reason));
    }
  }, [inspected, columnMapping, roster]);

  function saveDraft(nextCsv: string, nextMapping: ColumnMapping): void {
    if (!draftKey) return;
    try {
      if (nextCsv) {
        sessionStorage.setItem(draftKey, JSON.stringify({ csv: nextCsv, columnMapping: nextMapping }));
      } else {
        sessionStorage.removeItem(draftKey);
      }
    } catch {
      setError('Draft could not be saved in this browser. Keep a copy of your CSV.');
    }
  }

  function handleCsvChange(value: string, overrideMapping?: ColumnMapping): void {
    setCsv(value);
    setError('');
    setNotice('');
    if (!value.trim()) {
      setInspected(null);
      setColumnMapping({});
      setParsed([]);
      setCsvError('');
      saveDraft('', {});
      return;
    }
    try {
      const info = inspectCsv(value);
      const nextMapping = overrideMapping ?? info.autoMapping;
      setInspected(info);
      setColumnMapping(nextMapping);
      saveDraft(value, nextMapping);
    } catch (reason) {
      setInspected(null);
      setParsed([]);
      setCsvError(messageOf(reason));
      saveDraft(value, overrideMapping ?? columnMapping);
    }
  }

  function updateMapping(field: CanonicalField, header: string): void {
    const next: ColumnMapping = { ...columnMapping };
    if (header) next[field] = header;
    else delete next[field];
    setColumnMapping(next);
    saveDraft(csv, next);
  }

  async function readFile(file?: File): Promise<void> {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > 1_000_000) {
      setCsvError('Choose a CSV file smaller than 1 MB.');
      return;
    }
    try {
      const value = await file.text();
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
      await refreshEvents(active.id);
      setReload((v) => v + 1);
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
      await refreshEvents(active.id);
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
      await refreshEvents(active.id);
      setReload((v) => v + 1);
      setNotice(`${active.name} is now LIVE! Judges and mentors can discover the event by email and begin scoring.`);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  async function importTeams(): Promise<void> {
    if (!active || !parsed.length || importLock.current || loadingRoster || rosterError) return;
    importLock.current = true;
    setBusy('import');
    setError('');
    setNotice('');
    try {
      const mappingPayload = serializeColumnMapping(columnMapping);
      const generated = await api<Credential[]>(`${eventPath(active.id)}/teams/bulk`, {
        method: 'POST',
        body: { csv, ...(mappingPayload ? { columnMapping: mappingPayload } : {}) },
        timeout: 600_000,
      });
      try {
        if (draftKey) sessionStorage.removeItem(draftKey);
      } catch {}
      if (!mounted.current) return;
      setParsed([]);
      setCsv('');
      setInspected(null);
      setColumnMapping({});
      setRevealed(true);
      setNotice(`${generated.length} teams saved to ${active.name}. Encrypted PINs and QR cards are ready below.`);
      try {
        const saved = await api<SavedTeam[]>(`${eventPath(active.id)}/teams`, { timeout: 120_000 });
        if (mounted.current) setRoster(saved);
      } catch (reason) {
        if (mounted.current) setRosterError(`Import succeeded, but reloading teams failed: ${messageOf(reason)}`);
      }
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

  async function deleteTeam(team: SavedTeam): Promise<void> {
    if (!active || deletingTeamId || busy) return;
    setDeletingTeamId(team.id);
    setError('');
    setNotice('');
    try {
      await api<{ id: string; deleted: true }>(`${eventPath(active.id)}/teams/${encodeURIComponent(team.id)}`, {
        method: 'DELETE',
      });
      setConfirmDeleteTeamId(null);
      setRoster((curr) => curr.filter((t) => t.id !== team.id));
      setNotice(`Deleted "${team.name}" (${team.tableNumber}) from the roster.`);
      setReload((v) => v + 1);
    } catch (reason) {
      setError(messageOf(reason));
      setConfirmDeleteTeamId(null);
    } finally {
      setDeletingTeamId(null);
    }
  }

  async function clearRoster(): Promise<void> {
    if (!active || busy) return;
    setBusy('clear-roster');
    setError('');
    setNotice('');
    try {
      const res = await api<{ deletedCount: number; cleared: true }>(`${eventPath(active.id)}/teams`, {
        method: 'DELETE',
      });
      setConfirmClearRoster(false);
      setRoster([]);
      setNotice(`Cleared ${res.deletedCount} teams from ${active.name}.`);
      setReload((v) => v + 1);
    } catch (reason) {
      setError(messageOf(reason));
      setConfirmClearRoster(false);
    } finally {
      setBusy('');
    }
  }

  function exportCredentials(): void {
    const withPins = roster.filter((team) => team.pin);
    const hasLeaderName = withPins.some((t) => Boolean(t.leaderName));
    const hasMembers = withPins.some((t) => t.members.length > 0);
    const hasProject = withPins.some((t) => Boolean(t.projectTitle));
    const hasTrack = withPins.some((t) => Boolean(t.track));
    const hasGithub = withPins.some((t) => Boolean(t.githubUrl));
    const hasLive = withPins.some((t) => Boolean(t.liveUrl));

    const fields = [
      'Team Name',
      'Room / Table',
      'Team ID',
      'PIN',
      'Leader Email',
      ...(hasLeaderName ? ['Leader Name'] : []),
      ...(hasMembers ? ['Members'] : []),
      ...(hasProject ? ['Project Title'] : []),
      ...(hasTrack ? ['Track'] : []),
      ...(hasGithub ? ['GitHub URL'] : []),
      ...(hasLive ? ['Live URL'] : []),
    ];

    const data = withPins.map((team) => [
      team.name,
      team.tableNumber,
      team.teamCode,
      team.pin ?? '',
      team.leaderEmail,
      ...(hasLeaderName ? [team.leaderName] : []),
      ...(hasMembers ? [team.members.join('; ')] : []),
      ...(hasProject ? [team.projectTitle] : []),
      ...(hasTrack ? [team.track] : []),
      ...(hasGithub ? [team.githubUrl] : []),
      ...(hasLive ? [team.liveUrl] : []),
    ]);

    const content = Papa.unparse({ fields, data }, { escapeFormulae: true });
    const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${(active?.name ?? 'hackmate').replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase()}-team-credentials.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportPdf(): Promise<void> {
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

      for (const [index, team] of roster.entries()) {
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

        const qrPayload = `${window.location.origin}/judge?e=${encodeURIComponent(active.id)}&t=${encodeURIComponent(team.teamCode)}`;
        const qr = document.createElement('canvas');
        await QRCode.toCanvas(qr, qrPayload, { width: 480, margin: 1, errorCorrectionLevel: 'M' });
        const qrSize = 40 * scale;
        context.drawImage(qr, (width * scale - qrSize) / 2, 11 * scale, qrSize, qrSize);

        fitLine(team.name, 58.5, 4.1, family, '#09090B', 700);
        fitLine(team.tableNumber, 67.5, 4.6, mono, '#B45309', 700);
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
      pdf.save(`${active.name.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase()}-room-qr-cards-a4.pdf`);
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

  const roundsLocked = !active || active.status !== 'draft' || (overview?.evaluationCount ?? 0) > 0;
  const canClearRoster = Boolean(active && active.status === 'draft' && (overview?.evaluationCount ?? 0) === 0);
  const activeRoundList = active?.rounds?.length ? active.rounds : [];

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return roster;
    return roster.filter((team) =>
      `${team.name} ${team.tableNumber} ${team.teamCode} ${team.track} ${team.projectTitle}`.toLowerCase().includes(q),
    );
  }, [roster, rosterSearch]);

  // Determine which optional preview columns exist in the parsed CSV rows
  const previewOptionalCols = useMemo(() => ({
    leaderName: Boolean(columnMapping.leaderName) && parsed.some((t) => Boolean(t.leaderName)),
    members: Boolean(columnMapping.members) && parsed.some((t) => t.members.length > 0),
    projectTitle: Boolean(columnMapping.projectTitle) && parsed.some((t) => Boolean(t.projectTitle)),
    track: Boolean(columnMapping.track) && parsed.some((t) => Boolean(t.track)),
    githubUrl: Boolean(columnMapping.githubUrl) && parsed.some((t) => Boolean(t.githubUrl)),
    liveUrl: Boolean(columnMapping.liveUrl) && parsed.some((t) => Boolean(t.liveUrl)),
  }), [columnMapping, parsed]);

  const roundValidationError = validateRoundsList(rounds);

  return (
    <div className="space-y-6">
      {/* Active Event Command Bar */}
      <section className="panel p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-xl font-semibold text-white">{active ? active.name : 'No Hackathon Selected'}</h2>
              {active && (
                <span
                  className={`pill font-mono text-[11px] font-semibold uppercase ${
                    active.status === 'published'
                      ? 'border-emerald/35 bg-emerald-dim text-emerald-ink'
                      : active.status === 'live'
                        ? 'border-white/30 bg-white text-black'
                        : 'text-muted'
                  }`}
                >
                  {active.status === 'live' && <Radio size={12} />}
                  {active.status}
                </span>
              )}
            </div>
            {active ? (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
                <span>Event date: {new Date(active.date).toLocaleDateString()}</span>
                <span>•</span>
                <button
                  type="button"
                  onClick={() => copy(active.id)}
                  className="inline-flex items-center gap-1.5 rounded font-mono text-muted hover:text-white"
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
            <button type="button" className="btn" onClick={() => setCreateOpen(true)}>
              <Plus size={16} />
              New Event
            </button>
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
                        isCurrent ? 'bg-white text-black' : 'text-muted hover:bg-raised hover:text-white'
                      }`}
                    >
                      R{round.roundNumber}: {round.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Readiness Indicator */}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className={`pill tabular-num ${activeRoundList.length > 0 ? 'border-emerald/35 text-emerald-ink' : 'text-muted'}`}>
                <CheckCircle2 size={13} />
                {activeRoundList.length} {activeRoundList.length === 1 ? 'Round' : 'Rounds'} saved
              </span>
              <span className={`pill tabular-num ${roster.length > 0 ? 'border-emerald/35 text-emerald-ink' : 'text-secondary'}`}>
                <Users size={13} />
                {loadingRoster ? 'Loading teams…' : `${roster.length} Teams imported`}
              </span>
              <span className={`pill tabular-num ${staffCount > 0 ? 'border-emerald/35 text-emerald-ink' : 'text-secondary'}`}>
                <Sparkles size={13} />
                {staffCount} Staff invited
              </span>
            </div>
          </div>
        )}
      </section>

      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice border-emerald/35 text-emerald-ink">{notice}</p>}

      {active && (
        <div className="grid items-start gap-6 xl:grid-cols-12">
          {/* Left Column: Multi-Round Builder */}
          <section className="panel p-5 xl:col-span-5">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Layers size={18} className="text-white" />
                  <h2 className="text-lg font-semibold text-white">Multi-Round Builder</h2>
                </div>
                <p className="mt-1 text-xs leading-5 text-muted">
                  Configure 1–5 weighted rounds with custom criteria and point totals.
                </p>
              </div>
              <span className="pill tabular-num font-mono text-white">{rounds.length} / 5 ROUNDS</span>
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
                  <span className="text-xs font-semibold text-white">Target Judges per Team</span>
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
                  className="tabular-num w-20 text-center font-mono text-white"
                />
              </label>
            </div>

            <div className="space-y-4">
              {rounds.map((round, rIdx) => {
                const roundTotal = round.criteria.reduce((sum, c) => sum + (Number.isFinite(c.maxScore) ? c.maxScore : 0), 0);
                return (
                  <div key={round.roundNumber} className="rounded-control border border-outline bg-raised p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-black">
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
                          className="tabular-num w-16 bg-surface py-2 text-center font-mono text-xs text-white"
                        />
                      </label>
                      {!roundsLocked && (
                        <button
                          type="button"
                          aria-label={`Remove Round ${round.roundNumber}`}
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
                            className="tabular-num w-20 bg-raised py-1.5 text-center font-mono text-xs text-white"
                          />
                          <span className="text-[11px] text-muted">pts</span>
                          {!roundsLocked && (
                            <button
                              type="button"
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
                        Round Max: <strong className="text-white">{Number(roundTotal.toFixed(2))} pts</strong>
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
          </section>

          {/* Right Column: Flexible Room/Table CSV Importer & Saved Roster */}
          <section className="panel min-w-0 p-5 xl:col-span-7">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">Flexible Room / Table CSV Importer</h2>
                <p className="mt-1 text-sm leading-6 text-muted">
                  Upload or paste any CSV roster with custom headers and room/table labels.
                </p>
              </div>
              <span className="pill tabular-num whitespace-nowrap font-mono text-white">
                {loadingRoster ? 'LOADING…' : `${roster.length} TEAMS`}
              </span>
            </div>

            {rosterError && (
              <div role="alert" className="error mb-4 flex items-center justify-between gap-3">
                <span>{rosterError}</span>
                <button type="button" className="btn" onClick={() => setReload((value) => value + 1)}>
                  Reload teams
                </button>
              </div>
            )}

            {active.status === 'published' ? (
              <p className="notice">This event is published. Team imports are closed.</p>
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
                  className={`flex flex-col items-center rounded-control border border-dashed px-4 py-6 text-center transition-colors ${
                    dragging ? 'border-white bg-elevated' : 'border-outline-strong bg-raised'
                  }`}
                >
                  <UploadCloud className="mb-2 text-white" size={28} />
                  <p className="text-sm font-semibold text-white">Drop your CSV roster here</p>
                  <p className="mt-1 text-xs text-muted">1–500 teams • CSV up to 1 MB</p>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => fileInput.current?.click()}
                    className="btn mt-3"
                  >
                    Browse CSV File
                  </button>
                  <input
                    ref={fileInput}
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

                <label className="mt-4 block">
                  <span className="label">Or paste CSV</span>
                  <textarea
                    value={csv}
                    disabled={Boolean(busy)}
                    onChange={(e) => handleCsvChange(e.target.value)}
                    rows={4}
                    placeholder=""
                    className="font-mono text-xs leading-6"
                  />
                </label>
                <p className="mt-2 text-xs leading-5 text-muted">
                  Required columns: <strong className="text-white">Team Name</strong>,{' '}
                  <strong className="text-white">Room / Table</strong>,{' '}
                  <strong className="text-white">Leader Email</strong>. Optional: Leader Name, Members (separated by{' '}
                  <span className="font-mono">;</span> or <span className="font-mono">|</span>), Project Title, Track, GitHub URL, Live URL.
                </p>

                {/* Compact Column Mapper */}
                {inspected && (
                  <div className="mt-4 rounded-control border border-outline bg-raised p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileSpreadsheet size={16} className="text-white" />
                        <h3 className="text-sm font-semibold text-white">Column Mapper</h3>
                      </div>
                      <span className="tabular-num font-mono text-xs text-muted">
                        {inspected.headers.length} headers • {inspected.rows.length} rows detected
                      </span>
                    </div>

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
                              <option value="">-- Not mapped --</option>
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
                  </div>
                )}

                <div aria-live="polite" className="mt-4 space-y-2">
                  {csvError && <p role="alert" className="error text-xs">{csvError}</p>}
                  {parsed.length > 0 && (
                    <p className="notice border-emerald/35 text-xs text-emerald-ink">
                      {parsed.length} valid teams mapped &amp; ready for import • Preview below
                    </p>
                  )}
                  {busy === 'import' && (
                    <p role="status" className="notice text-xs text-secondary">
                      Saving teams and generating encrypted PINs. Free-tier cold starts or large rosters can take a minute.
                    </p>
                  )}
                </div>

                {parsed.length > 0 && (
                  <>
                    <div className="mt-4 max-h-60 overflow-auto rounded-control border border-outline">
                      <table className="w-full">
                        <thead className="sticky top-0 bg-raised">
                          <tr>
                            <th>Room / Table</th>
                            <th>Team Name</th>
                            <th>Leader Email</th>
                            {previewOptionalCols.leaderName && <th>Leader Name</th>}
                            {previewOptionalCols.members && <th>Members</th>}
                            {previewOptionalCols.projectTitle && <th>Project Title</th>}
                            {previewOptionalCols.track && <th>Track</th>}
                            {previewOptionalCols.githubUrl && <th>GitHub</th>}
                            {previewOptionalCols.liveUrl && <th>Live URL</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {parsed.map((team) => (
                            <tr key={team.tableNumber}>
                              <td className="whitespace-nowrap font-mono text-xs text-white">{team.tableNumber}</td>
                              <td className="font-semibold text-white">{team.name}</td>
                              <td className="text-xs text-muted">{team.leaderEmail}</td>
                              {previewOptionalCols.leaderName && <td className="text-xs text-muted">{team.leaderName}</td>}
                              {previewOptionalCols.members && <td className="text-xs text-muted">{team.members.join(', ')}</td>}
                              {previewOptionalCols.projectTitle && <td className="text-xs text-muted">{team.projectTitle}</td>}
                              {previewOptionalCols.track && <td className="text-xs text-muted">{team.track}</td>}
                              {previewOptionalCols.githubUrl && <td className="max-w-36 truncate text-xs text-secondary">{team.githubUrl}</td>}
                              {previewOptionalCols.liveUrl && <td className="max-w-36 truncate text-xs text-secondary">{team.liveUrl}</td>}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3">
                      <button
                        type="button"
                        className="btn-primary"
                        disabled={!parsed.length || Boolean(busy) || loadingRoster || Boolean(rosterError)}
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

            {/* Saved Team Roster */}
            {roster.length > 0 && (
              <div className="mt-7 border-t border-outline pt-6">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-white">Saved Team Roster ({roster.length})</h3>
                  <p className="text-xs text-muted">Keep exported team PINs private. Only organizers can view decrypted PINs.</p>
                </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="relative">
                      <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-muted" />
                      <input
                        aria-label="Filter saved teams"
                        value={rosterSearch}
                        onChange={(e) => setRosterSearch(e.target.value)}
                        placeholder="Filter team or room"
                        className="w-40 py-1.5 pl-8 text-xs"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => setRevealed((value) => !value)}
                      disabled={!credentials.length}
                      className="btn min-h-8 py-1 text-xs"
                    >
                      {revealed ? <EyeOff size={14} /> : <Eye size={14} />}
                      {revealed ? 'Hide PINs' : 'Reveal PINs'}
                    </button>

                    {canClearRoster && (
                      confirmClearRoster ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => { void clearRoster(); }}
                            className="rounded-full border border-rose/50 bg-rose-dim px-3 py-1.5 text-xs font-semibold text-rose hover:bg-rose/20"
                          >
                            {busy === 'clear-roster' ? 'Clearing…' : 'Confirm Clear'}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busy)}
                            onClick={() => setConfirmClearRoster(false)}
                            className="rounded-full border border-outline bg-pill-dark px-2.5 py-1.5 text-xs text-muted hover:text-white"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(busy)}
                          onClick={() => setConfirmClearRoster(true)}
                          className="btn min-h-8 border-rose/35 py-1 text-xs text-rose hover:border-rose/60 hover:bg-rose-dim"
                        >
                          <Trash2 size={14} />
                          Clear Roster
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="max-h-96 overflow-auto rounded-control border border-outline">
                  <table className="w-full">
                    <thead className="sticky top-0 bg-raised">
                      <tr>
                        <th>Room / Table</th>
                        <th>Team</th>
                        <th>Access PIN</th>
                        {active.status !== 'published' && <th className="w-20 text-right">Actions</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRoster.map((team) => {
                        const credential = credentials.find((value) => value.id === team.id);
                        const isConfirming = confirmDeleteTeamId === team.id;
                        const isDeleting = deletingTeamId === team.id;
                        return (
                          <tr key={team.id}>
                            <td className="whitespace-nowrap align-top">
                              <span className="inline-flex items-center gap-1.5 rounded-md border border-outline bg-raised px-2 py-1 font-mono text-xs font-medium text-white">
                                <MapPin size={12} />
                                {team.tableNumber}
                              </span>
                            </td>
                            <td>
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="font-semibold text-white">{team.name}</p>
                                {team.track && (
                                  <span className="rounded bg-raised px-2 py-0.5 text-[11px] text-secondary">
                                    {team.track}
                                  </span>
                                )}
                              </div>
                              <p className="mt-1 font-mono text-xs text-muted">{team.teamCode}</p>
                              {team.leaderEmail && (
                                <p className="mt-1 text-xs text-muted">{team.leaderEmail}</p>
                              )}
                              {team.leaderName && (
                                <p className="mt-1 text-xs text-muted">Lead: {team.leaderName}</p>
                              )}
                              {team.projectTitle && (
                                <p className="mt-1 text-xs text-secondary">{team.projectTitle}</p>
                              )}
                              {team.members.length > 0 && (
                                <p className="mt-1 text-xs text-muted">Members: {team.members.join(', ')}</p>
                              )}
                              {(team.githubUrl || team.liveUrl) && (
                                <div className="mt-1.5 flex gap-3 text-xs">
                                  {team.githubUrl && (
                                    <a href={team.githubUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-secondary hover:text-white hover:underline">
                                      GitHub <ExternalLink size={11} />
                                    </a>
                                  )}
                                  {team.liveUrl && (
                                    <a href={team.liveUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-secondary hover:text-white hover:underline">
                                      Live Demo <ExternalLink size={11} />
                                    </a>
                                  )}
                                </div>
                              )}
                            </td>
                            <td className="align-top">
                              {credential ? (
                                <button
                                  type="button"
                                  onClick={() => copy(credential.pin)}
                                  title="Copy PIN"
                                  aria-label={`Copy PIN for ${team.name}`}
                                  className="flex items-center gap-2 rounded font-mono text-white hover:underline"
                                >
                                  <span>{revealed ? credential.pin : '••••••'}</span>
                                  <Copy size={13} />
                                </button>
                              ) : (
                                <span className="text-xs text-muted">PIN unavailable</span>
                              )}
                            </td>
                            {active.status !== 'published' && (
                              <td className="align-top text-right">
                                {isConfirming ? (
                                  <div className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={isDeleting}
                                      onClick={() => { void deleteTeam(team); }}
                                      className="rounded border border-rose/50 bg-rose-dim px-2 py-1 text-[11px] font-semibold text-rose"
                                    >
                                      {isDeleting ? '…' : 'Delete'}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isDeleting}
                                      onClick={() => setConfirmDeleteTeamId(null)}
                                      className="rounded border border-outline bg-raised px-2 py-1 text-[11px] text-muted"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    aria-label={`Delete ${team.name}`}
                                    disabled={Boolean(busy) || Boolean(deletingTeamId)}
                                    onClick={() => setConfirmDeleteTeamId(team.id)}
                                    className="rounded-lg p-2 text-muted hover:text-rose"
                                  >
                                    <Trash2 size={15} />
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    className="btn"
                    disabled={!credentials.length || Boolean(busy)}
                    onClick={exportCredentials}
                  >
                    <Download size={16} />
                    Download Credentials CSV ({credentials.length})
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={Boolean(busy)}
                    onClick={() => { void exportPdf(); }}
                  >
                    {busy === 'pdf' ? <LoaderCircle size={16} className="animate-spin" /> : <QrCode size={16} />}
                    Printable Room / Table QR PDF (A4)
                  </button>
                </div>
              </div>
            )}

            <Link href="/organizer/judges" className="mt-5 block rounded p-2 text-center text-sm font-medium text-muted hover:text-white">
              Continue to Judges &amp; Mentors →
            </Link>
          </section>
        </div>
      )}

      {/* Separated Create New Hackathon Dialog */}
      <dialog
        ref={createDialog}
        onCancel={(e) => {
          if (busy || events.length === 0) e.preventDefault();
          else setCreateOpen(false);
        }}
        aria-labelledby="create-event-title"
        className="max-w-xl"
      >
        <div className="mb-5 flex items-center justify-between gap-3">
          <div>
            <h2 id="create-event-title" className="text-lg font-semibold text-white">Create New Hackathon</h2>
            <p className="mt-1 text-xs text-muted">
              Configure your event and initial Round 1 criteria. Additional rounds can be added after creation.
            </p>
          </div>
          {events.length > 0 && (
            <button
              type="button"
              disabled={Boolean(busy)}
              onClick={() => setCreateOpen(false)}
              aria-label="Close new event modal"
              className="rounded-full border border-outline bg-pill-dark p-2 text-muted hover:text-white"
            >
              <X size={18} />
            </button>
          )}
        </div>

        <form onSubmit={(e) => { void createHackathon(e); }} className="space-y-4">
          <label className="block">
            <span className="label">Hackathon name</span>
            <input name="name" required maxLength={120} placeholder="Hackathon name" />
          </label>

          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              <span className="label">Event date</span>
              <input type="date" name="date" required defaultValue={new Date().toISOString().slice(0, 10)} />
            </label>
            <label>
              <span className="label">Initial status</span>
              <select name="status" defaultValue="draft">
                <option value="draft">Draft (Recommended)</option>
                <option value="live">Live immediately</option>
              </select>
            </label>
            <label>
              <span className="label">Target judges / team</span>
              <input type="number" name="targetJudgeCount" min={1} max={100} defaultValue={1} className="tabular-num font-mono" />
            </label>
          </div>

          <div className="rounded-control border border-outline bg-raised p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white">Round 1 Configuration</span>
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
                    className="tabular-num w-20 bg-surface py-2 text-center font-mono text-xs text-white"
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
            <input name="normalization" type="checkbox" className="mt-0.5" />
            <span>
              Enable per-judge Z-score normalization by default for published rankings
            </span>
          </label>

          {createError && <p role="alert" className="error text-xs">{createError}</p>}

          <div className="flex justify-end gap-3 pt-2">
            {events.length > 0 && (
              <button type="button" className="btn" disabled={Boolean(busy)} onClick={() => setCreateOpen(false)}>
                Cancel
              </button>
            )}
            <button type="submit" disabled={Boolean(busy)} className="btn-primary">
              {busy === 'create' && <LoaderCircle size={16} className="animate-spin" />}
              Create Hackathon
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
