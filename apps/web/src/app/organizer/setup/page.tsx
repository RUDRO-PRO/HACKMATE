'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import Papa from 'papaparse';
import { parseRoster } from '@/lib/roster';
import { Check, Copy, Download, Eye, EyeOff, FileSpreadsheet, LoaderCircle, Plus, QrCode, Trash2, UploadCloud } from 'lucide-react';
import type { RubricItem } from '@hackmate/shared/types';
import { api, copyText, eventPath, messageOf, useConsole, type Credential, type Hackathon, type SavedTeam, type TeamInput } from '@/lib/api';

const initialRubric: RubricItem[] = [
  { id: 'pitching', label: 'Pitching', maxScore: 25 }, { id: 'deployment', label: 'Deployment', maxScore: 25 },
  { id: 'tech', label: 'Tech Stack', maxScore: 25 }, { id: 'innovation', label: 'Innovation', maxScore: 25 },
];

export default function SetupPage() {
  const { active, refreshEvents } = useConsole();
  const [rubric, setRubric] = useState<RubricItem[]>(initialRubric);
  const [csv, setCsv] = useState('');
  const [parsed, setParsed] = useState<TeamInput[]>([]);
  const [roster, setRoster] = useState<SavedTeam[]>([]);
  const credentials: Credential[] = roster.flatMap((team) => team.pin ? [{ ...team, pin: team.pin, qrPayload: team.teamCode }] : []);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [rosterError, setRosterError] = useState('');
  const [reload, setReload] = useState(0);
  const mounted = useRef(false);
  const draftKey = active ? `hackmate.roster-draft:${active.id}` : null;
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const importLock = useRef(false);
  const total = rubric.reduce((sum, item) => sum + item.maxScore, 0);
  const validRubric = Math.abs(total - 100) < 1e-8 && rubric.length > 0 && rubric.every((item) => item.label.trim() && item.maxScore > 0 && item.maxScore <= 100);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    setCsv(''); setParsed([]); setError(''); setNotice(''); setRevealed(false);
    if (!draftKey) return;
    try {
      const draft = JSON.parse(sessionStorage.getItem(draftKey) ?? 'null') as { csv?: unknown; validated?: boolean } | null;
      if (typeof draft?.csv === 'string') {
        setCsv(draft.csv);
        if (draft.validated) { try { setParsed(parseRoster(draft.csv)); } catch { /* Revalidate edited or obsolete drafts. */ } }
      }
    } catch { setError('Draft storage is unavailable in this browser. Keep a copy of your CSV.'); }
  }, [draftKey]);
  useEffect(() => {
    setRoster([]); setRosterError('');
    if (!active) return;
    const controller = new AbortController();
    setLoadingRoster(true);
    void api<SavedTeam[]>(`${eventPath(active.id)}/teams`, { signal: controller.signal, timeout: 120_000 })
      .then((teams) => { if (!controller.signal.aborted) setRoster(teams); })
      .catch((reason: unknown) => { if (!controller.signal.aborted) setRosterError(messageOf(reason)); })
      .finally(() => { if (!controller.signal.aborted) setLoadingRoster(false); });
    return () => controller.abort();
  }, [active?.id, reload]);

  function saveDraft(value: string, validated = false): void {
    setCsv(value);
    if (!draftKey) return;
    try {
      if (value) sessionStorage.setItem(draftKey, JSON.stringify({ csv: value, validated }));
      else sessionStorage.removeItem(draftKey);
    } catch { setError('Draft could not be saved in this browser. Keep a copy of your CSV.'); }
  }

  async function create(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault(); if (busy || !validRubric) return;
    const form = new FormData(event.currentTarget);
    setBusy('create'); setError('');
    try {
      const created = await api<Hackathon>('/api/organizer/hackathons', { method: 'POST', body: {
        name: String(form.get('name')).trim(), date: String(form.get('date')), rubric: rubric.map((item) => ({ ...item, label: item.label.trim() })),
        status: String(form.get('status')), normalizationEnabled: form.get('normalization') === 'on', autoEmailAt: null,
      } });
      await refreshEvents(created.id);
    } catch (reason) { setError(messageOf(reason)); } finally { setBusy(''); }
  }
  function preview(value: string): void {
    setError(''); setNotice(''); setParsed([]);
    try {
      const rows = parseRoster(value);
      const collision = rows.find((row) => roster.some((team) => team.tableNumber === row.tableNumber));
      if (collision) throw new Error(`Table #${collision.tableNumber} already exists in this event.`);
      setParsed(rows); saveDraft(value, true);
    } catch (reason) { setError(messageOf(reason)); }
  }
  async function readFile(file?: File): Promise<void> {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') || file.size > 1_000_000) { setError('Choose a CSV file smaller than 1 MB.'); return; }
    try { const value = await file.text(); saveDraft(value); preview(value); } catch (reason) { setError(messageOf(reason)); }
  }
  async function importTeams(): Promise<void> {
    if (!active || !parsed.length || importLock.current || loadingRoster || rosterError) return;
    importLock.current = true; setBusy('import'); setError(''); setNotice('');
    try {
      const generated = await api<Credential[]>(`${eventPath(active.id)}/teams/bulk`, { method: 'POST', body: { teams: parsed }, timeout: 600_000 });
      // The commit succeeded: clear only this event's draft, even if navigation occurred.
      try { if (draftKey) sessionStorage.removeItem(draftKey); } catch {}
      if (!mounted.current) return;
      setParsed([]); setCsv(''); setRevealed(true);
      setNotice(`${generated.length} teams saved to ${active.name}. Credentials and QR cards remain available after navigation.`);
      try {
        const saved = await api<SavedTeam[]>(`${eventPath(active.id)}/teams`, { timeout: 120_000 });
        if (mounted.current) setRoster(saved);
      } catch (reason) { if (mounted.current) setRosterError(`Import succeeded, but reloading teams failed: ${messageOf(reason)}`); }
    } catch (reason) { if (mounted.current) { setError(messageOf(reason)); setReload((value) => value + 1); } }
    finally { importLock.current = false; if (mounted.current) setBusy(''); }
  }

  function exportCredentials(): void {
    const content = Papa.unparse({ fields: ['Team Name', 'Table #', 'Team ID', 'PIN'], data: credentials.map((team) => [team.name, team.tableNumber, team.teamCode, team.pin]) }, { escapeFormulae: true });
    const url = URL.createObjectURL(new Blob(['\uFEFF', content], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a'); link.href = url; link.download = 'team-credentials.csv'; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function exportPdf(): Promise<void> {
    if (!active || !roster.length) return;
    setBusy('pdf'); setError('');
    try {
      const [{ jsPDF }, QRCode] = await Promise.all([import('jspdf'), import('qrcode')]);
      await document.fonts.ready;
      const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
      const width = 89; const height = (297 - 24 - 16) / 3; const scale = 12;
      const family = getComputedStyle(document.body).fontFamily;
      const mono = getComputedStyle(document.documentElement).getPropertyValue('--font-jetbrains') || 'monospace';
      for (const [index, team] of roster.entries()) {
        if (index > 0 && index % 6 === 0) pdf.addPage();
        const canvas = document.createElement('canvas'); canvas.width = width * scale; canvas.height = Math.ceil(height * scale);
        const context = canvas.getContext('2d'); if (!context) throw new Error('Printable cards are unavailable in this browser.');
        context.fillStyle = '#FFFFFF'; context.fillRect(0, 0, canvas.width, canvas.height);
        context.strokeStyle = '#A1A1AA'; context.lineWidth = 2; context.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);
        context.fillStyle = '#18181B'; context.textAlign = 'center';
        const line = (text: string, y: number, size: number, font: string): void => {
          context.font = `600 ${size * scale}px ${font}`;
          let fitted = text;
          while (context.measureText(fitted).width > (width - 10) * scale && fitted.length > 1) fitted = fitted.slice(0, -1);
          context.fillText(fitted === text ? fitted : `${fitted.slice(0, -1)}…`, width * scale / 2, y * scale);
        };
        line(active.name, 8, 3.2, family); line(team.name, 17, 4, family); line(`TABLE #${String(team.tableNumber).padStart(2, '0')}`, 27, 5, mono);
        const qr = document.createElement('canvas'); await QRCode.toCanvas(qr, team.teamCode, { width: 480, margin: 2, errorCorrectionLevel: 'M' });
        context.drawImage(qr, (width - 40) * scale / 2, 31 * scale, 40 * scale, 40 * scale);
        line(team.teamCode, 79, 3, mono);
        const position = index % 6;
        pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 12 + position % 2 * (width + 8), 12 + Math.floor(position / 2) * (height + 8), width, height);
      }
      pdf.save('table-qr-cards-a4.pdf');
    } catch (reason) { setError(messageOf(reason)); } finally { setBusy(''); }
  }
  const copy = (value: string): void => { void copyText(value).then(() => setNotice('Copied to clipboard.')).catch((reason: unknown) => setError(messageOf(reason))); };

  return <div className="space-y-5">
    {active && <div className="panel flex flex-wrap items-center justify-between gap-4 px-5 py-4"><div><p className="font-semibold">{active.name}</p><button onClick={() => copy(active.id)} className="mt-1 flex items-center gap-2 rounded text-xs text-muted"><span className="font-mono">{active.id}</span><Copy size={12} /><span>Event ID for judges</span></button></div><div className="flex items-center gap-3"><span className="pill font-mono uppercase">{active.status}</span>{active.status === 'draft' && <button className="btn-primary" disabled={Boolean(busy)} onClick={() => { setBusy('open'); void api(`${eventPath(active.id)}/open`, { method: 'PATCH' }).then(() => refreshEvents()).catch((reason: unknown) => setError(messageOf(reason))).finally(() => setBusy('')); }}>Open judging</button>}</div></div>}
    <div className="grid items-start gap-6 xl:grid-cols-12"><section className="panel p-5 xl:col-span-5"><div className="mb-6 flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold">Create Hackathon</h2><p className="mt-1 text-sm text-muted">{active ? 'Create another event only if needed. Imports use the active event shown above.' : 'Set up the event and its scoring rubric.'}</p></div><span className={`pill whitespace-nowrap font-mono ${validRubric ? 'bg-emerald-dim text-emerald-ink' : 'text-rose'}`}>{validRubric && <Check size={13} />}{Number(total.toFixed(2))} / 100</span></div>
      <form onSubmit={(event) => { void create(event); }} className="space-y-5"><label className="block"><span className="label">Hackathon name</span><input name="name" required maxLength={120} placeholder="e.g. XYZ Hackathon 2026" /></label><div className="grid grid-cols-2 gap-3"><label><span className="label">Event date</span><input type="date" name="date" required /></label><label><span className="label">Initial status</span><select name="status" defaultValue="live"><option value="live">Live • ready for judging</option><option value="draft">Draft • setup only</option></select></label></div>
        <div className="flex items-center justify-between"><h3 className="text-base font-semibold">Custom Rubric Builder</h3><span className="text-xs text-muted">100 points required</span></div>
        <div className="space-y-3">{rubric.map((item, index) => <div key={item.id} className="flex items-center gap-2 rounded-control border border-outline bg-surface p-3"><input aria-label={`Criterion ${index + 1} label`} value={item.label} required maxLength={120} onChange={(event) => setRubric((current) => current.map((row) => row.id === item.id ? { ...row, label: event.target.value } : row))} className="min-w-0 flex-1 border-0 bg-transparent px-1 font-semibold" /><input aria-label={`${item.label} maximum points`} type="number" min="0.01" max="100" step="0.01" required value={Number.isNaN(item.maxScore) ? '' : item.maxScore} onChange={(event) => setRubric((current) => current.map((row) => row.id === item.id ? { ...row, maxScore: Number(event.target.value) } : row))} className="w-20 text-center font-mono text-amber" /><span className="text-xs text-muted">pts</span><button type="button" aria-label={`Remove ${item.label}`} disabled={rubric.length === 1} onClick={() => setRubric((current) => current.filter((row) => row.id !== item.id))} className="rounded-lg p-2 text-muted hover:text-rose"><Trash2 size={16} /></button></div>)}</div>
        <button type="button" className="btn w-full" disabled={rubric.length >= 50} onClick={() => setRubric((current) => [...current, { id: `criterion_${crypto.randomUUID().replaceAll('-', '')}`, label: '', maxScore: 0 }])}><Plus size={16} />Add criterion</button>
        <label className="flex items-start gap-3 text-sm text-muted"><input name="normalization" type="checkbox" className="mt-1" /><span>Use judge Z-score normalization for published rankings<span className="mt-1 block text-xs">Judges with fewer than 3 scores or zero variance retain raw scores.</span></span></label>
        <button disabled={!validRubric || Boolean(busy)} className="btn-primary w-full">{busy === 'create' && <LoaderCircle size={17} className="animate-spin" />}Create Hackathon & Lock Rubric</button>
      </form></section>
      <section className="panel min-w-0 p-5 xl:col-span-7"><div className="mb-5 flex items-start justify-between gap-3"><div><h2 className="text-lg font-bold">Bulk Team Importer <span className="text-muted">(50+ Teams)</span></h2><p className="mt-2 text-sm leading-6 text-muted">Generate Team IDs, 6-character PINs, and printable table QRs.</p></div><span className="pill whitespace-nowrap font-mono text-amber">{loadingRoster ? 'LOADING…' : `${roster.length} TEAMS`}</span></div>
        {active && <p className="mb-3 text-sm text-muted">Importing into <strong>{active.name}</strong> · <span className="font-mono text-xs">{active.id}</span></p>}
        {rosterError && <div role="alert" className="error mb-3">{rosterError}<button className="btn mt-2" onClick={() => setReload((value) => value + 1)}>Reload saved teams</button></div>}
        {!active ? <p className="notice">Create a hackathon to import its roster.</p> : active.status === 'published' ? <p className="notice">This event is published. Team imports are closed.</p> : <><div onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); if (!busy) void readFile(event.dataTransfer.files[0]); }} className={`flex flex-col items-center rounded-control border border-dashed px-4 py-7 text-center ${dragging ? 'border-amber bg-amber-dim' : 'border-outline bg-surface'}`}><UploadCloud className="mb-3 text-amber" size={30} /><p className="text-sm font-semibold">Drop your CSV roster here</p><p className="mt-1 text-xs text-muted">1–500 teams per import • CSV up to 1 MB</p><button type="button" disabled={Boolean(busy)} onClick={() => fileInput.current?.click()} className="btn mt-4">Browse File</button><input ref={fileInput} aria-label="Upload CSV roster" type="file" accept=".csv,text/csv" className="sr-only" onChange={(event) => { void readFile(event.target.files?.[0]); event.target.value = ''; }} /></div>
          <label className="mt-4 block"><span className="label">Or paste CSV</span><textarea value={csv} disabled={Boolean(busy)} onChange={(event) => { saveDraft(event.target.value); setParsed([]); setError(''); setNotice(''); }} rows={4} placeholder="name,tableNumber,githubUrl,liveUrl,leaderEmail" className="font-mono text-xs leading-6" /></label><p className="mt-2 text-xs leading-5 text-muted">Required headers: name, tableNumber, leaderEmail. Optional: githubUrl, liveUrl, leaderName, members, projectTitle. Extra metadata columns are ignored.</p><div className="mt-4 flex flex-wrap gap-3"><button className="btn" disabled={!csv.trim() || Boolean(busy)} onClick={() => preview(csv)}><FileSpreadsheet size={16} />Validate & Preview</button><button className="btn-primary" disabled={!parsed.length || Boolean(busy) || loadingRoster || Boolean(rosterError)} onClick={() => { void importTeams(); }}>{busy === 'import' ? <LoaderCircle className="animate-spin" size={16} /> : <Plus size={16} />}{busy === 'import' ? 'Creating secure credentials…' : `+ Import ${parsed.length || ''} Teams`}</button></div></>}
        <div aria-live="polite" className="mt-4 space-y-3">
          {error && <p role="alert" className="error">{error}</p>}
          {notice && <p role="status" className="notice text-emerald">{notice}</p>}
          {parsed.length > 0 && <p className="notice text-emerald">{parsed.length} valid rows ready · Preview below</p>}
          {busy === 'import' && <p role="status" className="notice">Saving teams and generating secure PINs. A cold server or large roster may take several minutes. Keep this page open.</p>}
        </div>
        {parsed.length > 0 && <div className="mt-5 max-h-60 overflow-auto rounded-control border border-outline"><table className="w-full"><thead><tr><th>Table</th><th>Team</th><th>Leader email</th></tr></thead><tbody>{parsed.map((team) => <tr key={team.tableNumber}><td className="font-mono text-amber">#{team.tableNumber}</td><td>{team.name}</td><td className="text-muted">{team.leaderEmail}</td></tr>)}</tbody></table></div>}
        {roster.length > 0 && <><div className="mb-2 mt-6 flex items-center justify-between"><h3 className="font-semibold">Team roster</h3><button onClick={() => setRevealed((value) => !value)} disabled={!credentials.length} className="btn min-h-8 py-1 text-xs">{revealed ? <EyeOff size={14} /> : <Eye size={14} />}{revealed ? 'Hide PINs' : 'Reveal PINs'}</button></div>{credentials.length > 0 && <p className="mb-3 text-xs leading-5 text-amber">Saved PINs are available only to the event organizer. Keep exported credentials private.</p>}<div className="max-h-96 overflow-auto rounded-control border border-outline"><table className="w-full"><thead className="sticky top-0 bg-raised"><tr><th>Table</th><th>Team / Team ID</th><th>Access PIN</th></tr></thead><tbody>{roster.map((team) => { const credential = credentials.find((value) => value.id === team.id); return <tr key={team.id}><td className="font-mono text-amber">#{String(team.tableNumber).padStart(2, '0')}</td><td><p className="font-semibold">{team.name}</p><p className="mt-1 whitespace-nowrap font-mono text-xs text-muted">{team.teamCode}</p></td><td>{credential ? <button onClick={() => copy(credential.pin)} title="Copy PIN" aria-label={`Copy PIN for ${team.name}`} className="flex items-center gap-2 rounded font-mono text-amber"><span>{revealed ? credential.pin : '••••••'}</span><Copy size={13} /></button> : <span className="text-xs text-muted">Legacy PIN unavailable</span>}</td></tr>; })}</tbody></table></div>
          <div className="mt-5 flex flex-col gap-3"><button className="btn" disabled={!credentials.length || Boolean(busy)} onClick={exportCredentials}><Download size={16} />Download Credentials CSV ({credentials.length})</button><button className="btn-primary" disabled={Boolean(busy)} onClick={() => { void exportPdf(); }}>{busy === 'pdf' ? <LoaderCircle className="animate-spin" size={16} /> : <QrCode size={16} />}Download Printable Table QR PDF (A4)</button></div></>}
        {active && <Link href="/organizer/judges" className="mt-5 block rounded p-2 text-center text-sm font-semibold text-muted hover:text-amber">Continue to Verified Judges</Link>}
      </section></div>
  </div>;
}
