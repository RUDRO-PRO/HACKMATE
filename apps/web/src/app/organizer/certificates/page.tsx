'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Award,
  Check,
  ImageUp,
  LoaderCircle,
  Move,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  API_BASE,
  api,
  ApiError,
  eventPath,
  fetchAuthBlob,
  messageOf,
  useConsole,
  type CertificateField,
  type CertificateFieldKey,
  type CertificateTemplate,
  type LeaderboardResponse,
  type SavedTeam,
} from '@/lib/api';
import {
  ALL_CERTIFICATE_KEYS,
  CERTIFICATE_FIELD_LABELS,
  CERTIFICATE_STRUCTURAL_TAGS,
} from '@/lib/certificate';

function normalizeFieldList(existing: CertificateField[], width: number): CertificateField[] {
  const scale = Math.max(0.6, Math.min(2.5, width / 1600));
  const px = (v: number) => Math.round(v * scale);
  const defaults: Record<CertificateFieldKey, CertificateField> = {
    eventName: { key: 'eventName', enabled: false, xPercent: 50, yPercent: 28, fontSize: px(32), color: '#111111', align: 'center', fontWeight: 'bold' },
    participantName: { key: 'participantName', enabled: true, xPercent: 50, yPercent: 48, fontSize: px(64), color: '#111111', align: 'center', fontWeight: 'bold' },
    teamName: { key: 'teamName', enabled: true, xPercent: 50, yPercent: 58, fontSize: px(34), color: '#333333', align: 'center', fontWeight: 'normal' },
    projectTitle: { key: 'projectTitle', enabled: false, xPercent: 50, yPercent: 66, fontSize: px(28), color: '#444444', align: 'center', fontWeight: 'normal' },
    rank: { key: 'rank', enabled: false, xPercent: 50, yPercent: 74, fontSize: px(28), color: '#111111', align: 'center', fontWeight: 'bold' },
    date: { key: 'date', enabled: true, xPercent: 50, yPercent: 83, fontSize: px(24), color: '#555555', align: 'center', fontWeight: 'normal' },
  };
  const map = new Map(existing.map((f) => [f.key, f]));
  return ALL_CERTIFICATE_KEYS.map((key) => map.get(key) ?? defaults[key]);
}

export default function CertificatesPage() {
  const { active, session, refreshEvents } = useConsole();
  const [template, setTemplate] = useState<CertificateTemplate | null>(active?.certificateTemplate ?? null);
  const [fields, setFields] = useState<CertificateField[]>(() =>
    active?.certificateTemplate ? normalizeFieldList(active.certificateTemplate.fields, active.certificateTemplate.width) : [],
  );
  const [selectedKey, setSelectedKey] = useState<CertificateFieldKey>('participantName');
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [loadingImage, setLoadingImage] = useState(false);

  const [teams, setTeams] = useState<SavedTeam[]>([]);
  const [rankMap, setRankMap] = useState<Map<string, { rank: number; total: number }>>(new Map());
  const [previewTeamId, setPreviewTeamId] = useState<string>('');
  const [previewMember, setPreviewMember] = useState<string>('');

  const [draggingFile, setDraggingFile] = useState(false);
  const [busy, setBusy] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const fileRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [stageWidth, setStageWidth] = useState(800);
  const dragState = useRef<{ key: CertificateFieldKey; rect: DOMRect } | null>(null);

  // Sync template metadata when active hackathon changes
  useEffect(() => {
    const tpl = active?.certificateTemplate ?? null;
    setTemplate(tpl);
    setFields(tpl ? normalizeFieldList(tpl.fields, tpl.width) : []);
    setConfirmDelete(false);
    setError('');
    setNotice('');
  }, [active?.id, active?.certificateTemplate]);

  // Measure preview stage width for proportional typography scaling
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = (): void => setStageWidth(el.clientWidth || 800);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [imageUrl, template?.width]);

  // Load real teams & ranks for preview dropdown
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    void Promise.all([
      api<SavedTeam[]>(`${eventPath(active.id)}/teams`, { signal: controller.signal }),
      api<LeaderboardResponse>(`${eventPath(active.id)}/leaderboard?roundNumber=all&limit=500`, { signal: controller.signal }).catch(() => null),
    ])
      .then(([savedTeams, board]) => {
        if (controller.signal.aborted) return;
        setTeams(savedTeams);
        setPreviewTeamId(savedTeams[0]?.id ?? '');
        const firstTeam = savedTeams[0];
        if (firstTeam) {
          setPreviewMember(firstTeam.members[0] ?? firstTeam.leaderName ?? '');
        } else {
          setPreviewMember('');
        }
        const map = new Map<string, { rank: number; total: number }>();
        if (board) {
          for (const row of board.leaderboard) {
            map.set(row.teamId, { rank: row.rank, total: board.summary.totalTeams });
          }
        }
        setRankMap(map);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(reason));
      });
    return () => controller.abort();
  }, [active?.id]);

  // Fetch authenticated template image blob
  const loadTemplateImage = useCallback(async (hackathonId: string, token: string, signal?: AbortSignal): Promise<void> => {
    setLoadingImage(true);
    try {
      const blob = await fetchAuthBlob(`${eventPath(hackathonId)}/certificate-template/image`, token, signal);
      if (signal?.aborted) return;
      const nextUrl = URL.createObjectURL(blob);
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return nextUrl;
      });
    } catch (reason) {
      if (signal?.aborted) return;
      if (reason instanceof ApiError && reason.status === 404) {
        setImageUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
      } else {
        setError(messageOf(reason));
      }
    } finally {
      if (!signal?.aborted) setLoadingImage(false);
    }
  }, []);

  useEffect(() => {
    if (!active || !template) {
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      return;
    }
    const controller = new AbortController();
    void loadTemplateImage(active.id, session.token, controller.signal);
    return () => controller.abort();
  }, [active?.id, Boolean(template), session.token, loadTemplateImage]);

  useEffect(() => {
    return () => {
      setImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  async function uploadTemplate(file?: File): Promise<void> {
    if (!file || !active || busy) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      setError('Upload a PNG or JPEG image.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Certificate template image must be 5 MB or smaller.');
      return;
    }
    setBusy('upload');
    setError('');
    setNotice('');
    try {
      const safeName = file.name.replace(/[^\x20-\x7E]/g, '_').slice(0, 255) || 'template';
      const response = await fetch(`${API_BASE}${eventPath(active.id)}/certificate-template`, {
        method: 'POST',
        signal: AbortSignal.timeout(90_000),
        headers: {
          Authorization: `Bearer ${session.token}`,
          'Content-Type': file.type,
          'X-Template-Name': safeName,
        },
        body: file,
      });
      const result = (await response.json().catch(() => null)) as {
        success?: boolean;
        data?: CertificateTemplate;
        error?: { message?: string };
      } | null;
      if (!response.ok || !result?.success || !result.data) {
        throw new Error(result?.error?.message ?? 'Could not upload certificate template.');
      }
      setTemplate(result.data);
      setFields(normalizeFieldList(result.data.fields, result.data.width));
      await refreshEvents(active.id);
      await loadTemplateImage(active.id, session.token);
      setNotice(`Uploaded "${result.data.originalName}" (${result.data.width}×${result.data.height}px). Position fields below and save layout.`);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  async function saveLayout(): Promise<void> {
    if (!active || !template || busy) return;
    setBusy('save');
    setError('');
    setNotice('');
    try {
      const updated = await api<CertificateTemplate>(`${eventPath(active.id)}/certificate-template/layout`, {
        method: 'PATCH',
        body: { fields },
      });
      setTemplate(updated);
      setFields(normalizeFieldList(updated.fields, updated.width));
      await refreshEvents(active.id);
      setNotice('Certificate layout saved.');
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  async function deleteTemplate(): Promise<void> {
    if (!active || !template || busy) return;
    setBusy('delete');
    setError('');
    setNotice('');
    try {
      await api(`${eventPath(active.id)}/certificate-template`, { method: 'DELETE' });
      setTemplate(null);
      setFields([]);
      setConfirmDelete(false);
      await refreshEvents(active.id);
      setNotice('Certificate template removed. Teams will not see certificates until a new template is uploaded.');
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setBusy('');
    }
  }

  const selectedTeam = useMemo(
    () => teams.find((t) => t.id === previewTeamId) ?? null,
    [teams, previewTeamId],
  );

  const previewValues = useMemo<Record<CertificateFieldKey, string>>(() => {
    if (!active || !selectedTeam) {
      return {
        ...CERTIFICATE_STRUCTURAL_TAGS,
        ...(active ? { eventName: active.name, date: new Date(active.date).toLocaleDateString() } : {}),
      };
    }
    const rankInfo = rankMap.get(selectedTeam.id);
    const participant = previewMember || selectedTeam.members[0] || selectedTeam.leaderName || CERTIFICATE_STRUCTURAL_TAGS.participantName;
    return {
      participantName: participant,
      teamName: selectedTeam.name,
      eventName: active.name,
      rank: rankInfo ? `Rank #${rankInfo.rank} of ${rankInfo.total}` : CERTIFICATE_STRUCTURAL_TAGS.rank,
      projectTitle: selectedTeam.projectTitle || CERTIFICATE_STRUCTURAL_TAGS.projectTitle,
      date: new Date(active.date).toLocaleDateString(),
    };
  }, [active, selectedTeam, previewMember, rankMap]);

  const activeField = fields.find((f) => f.key === selectedKey) ?? fields[0] ?? null;

  function updateField(key: CertificateFieldKey, patch: Partial<CertificateField>): void {
    setFields((curr) => curr.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  }

  if (!active) {
    return (
      <section className="panel p-8">
        <h2 className="text-xl font-bold">Select or create a hackathon</h2>
        <p className="mt-2 text-muted">Certificate templates are attached per event.</p>
        <Link href="/organizer/setup" className="btn-primary mt-5">
          Open Setup &amp; Teams
        </Link>
      </section>
    );
  }

  const scale = template ? stageWidth / template.width : 1;

  return (
    <div className="space-y-6">
      <section className="panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <div className="flex items-center gap-2.5">
            <Award size={19} className="text-white" />
            <h2 className="text-lg font-semibold text-white">Official Certificate Template Studio</h2>
          </div>
          <p className="mt-1 text-xs leading-5 text-muted">
            Upload your PNG or JPEG certificate design and position dynamic text fields. Teams only receive certificates when a template is uploaded here.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => fileRef.current?.click()}
            className="btn"
          >
            {busy === 'upload' ? <LoaderCircle size={16} className="animate-spin" /> : <ImageUp size={16} />}
            {template ? 'Replace Template' : 'Upload PNG / JPEG'}
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg"
            className="sr-only"
            onChange={(e) => {
              void uploadTemplate(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {template && (
            <>
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => { void saveLayout(); }}
                className="btn-primary"
              >
                {busy === 'save' ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}
                Save Certificate Layout
              </button>

              {confirmDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => { void deleteTemplate(); }}
                    className="rounded-full border border-rose/45 bg-rose-dim px-3.5 py-2 text-xs font-semibold text-rose"
                  >
                    {busy === 'delete' ? 'Removing…' : 'Confirm Delete'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => setConfirmDelete(false)}
                    className="btn min-h-9 px-3 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={Boolean(busy)}
                  onClick={() => setConfirmDelete(true)}
                  className="btn border-rose/35 text-rose hover:border-rose/60 hover:bg-rose-dim"
                >
                  <Trash2 size={15} />
                  Delete
                </button>
              )}
            </>
          )}
        </div>
      </section>

      {error && <p role="alert" className="error">{error}</p>}
      {notice && <p role="status" className="notice border-emerald/35 text-emerald-ink">{notice}</p>}

      {!template ? (
        <div
          onDragOver={(e) => { e.preventDefault(); setDraggingFile(true); }}
          onDragLeave={() => setDraggingFile(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingFile(false);
            void uploadTemplate(e.dataTransfer.files[0]);
          }}
          className={`panel flex flex-col items-center justify-center border-dashed px-6 py-16 text-center transition-colors ${
            draggingFile ? 'border-white bg-elevated' : 'border-outline-strong'
          }`}
        >
          <UploadCloud size={36} className="mb-3 text-white" />
          <h3 className="text-lg font-semibold text-white">Upload your official certificate template</h3>
          <p className="mt-2 max-w-md text-sm leading-6 text-muted">
            Drop a high-resolution PNG or JPEG image (up to 5 MB). No placeholder or default certificates are ever generated without an uploaded template.
          </p>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => fileRef.current?.click()}
            className="btn-primary mt-6"
          >
            {busy === 'upload' ? <LoaderCircle size={17} className="animate-spin" /> : <ImageUp size={17} />}
            Browse Template Image
          </button>
        </div>
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-12">
          {/* Interactive Visual Field Placer */}
          <section className="panel p-4 xl:col-span-8">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <Move size={14} className="text-white" />
                Drag any enabled field directly on the canvas to position it.
              </span>
              <span className="tabular-num font-mono">
                {template.originalName} • {template.width}×{template.height}px
              </span>
            </div>

            <div
              ref={stageRef}
              className="relative w-full select-none overflow-hidden rounded-control border border-outline bg-surface"
              style={{ aspectRatio: `${template.width} / ${template.height}` }}
            >
              {loadingImage || !imageUrl ? (
                <div className="grid h-full min-h-64 place-items-center">
                  <LoaderCircle className="animate-spin text-white" />
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imageUrl}
                  alt="Uploaded certificate template"
                  draggable={false}
                  className="h-full w-full object-contain"
                />
              )}

              {fields
                .filter((f) => f.enabled)
                .map((f) => {
                  const isSelected = f.key === selectedKey;
                  const translateX =
                    f.align === 'left' ? '0%' : f.align === 'right' ? '-100%' : '-50%';
                  return (
                    <div
                      key={f.key}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedKey(f.key)}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        setSelectedKey(f.key);
                        const rect = stageRef.current?.getBoundingClientRect();
                        if (!rect) return;
                        dragState.current = { key: f.key, rect };
                        e.currentTarget.setPointerCapture(e.pointerId);
                      }}
                      onPointerMove={(e) => {
                        const drag = dragState.current;
                        if (!drag || drag.key !== f.key) return;
                        const xPct = Math.min(100, Math.max(0, ((e.clientX - drag.rect.left) / drag.rect.width) * 100));
                        const yPct = Math.min(100, Math.max(0, ((e.clientY - drag.rect.top) / drag.rect.height) * 100));
                        updateField(f.key, {
                          xPercent: Number(xPct.toFixed(1)),
                          yPercent: Number(yPct.toFixed(1)),
                        });
                      }}
                      onPointerUp={() => { dragState.current = null; }}
                      onPointerCancel={() => { dragState.current = null; }}
                      style={{
                        position: 'absolute',
                        left: `${f.xPercent}%`,
                        top: `${f.yPercent}%`,
                        transform: `translate(${translateX}, -50%)`,
                        color: f.color,
                        fontSize: `${Math.max(8, f.fontSize * scale)}px`,
                        fontWeight: f.fontWeight === 'bold' ? 700 : 400,
                        textAlign: f.align,
                        lineHeight: 1.1,
                      }}
                      className={`cursor-grab whitespace-nowrap rounded px-1.5 py-0.5 active:cursor-grabbing ${
                        isSelected ? 'ring-2 ring-white ring-offset-1 ring-offset-black/40' : 'hover:ring-1 hover:ring-white/60'
                      }`}
                    >
                      {previewValues[f.key]}
                    </div>
                  );
                })}
            </div>
          </section>

          {/* Field Controls & Real Team Preview Selector */}
          <aside className="space-y-4 xl:col-span-4">
            <section className="panel space-y-3 p-4">
              <h3 className="text-sm font-semibold text-white">Preview Data Source</h3>
              {teams.length === 0 ? (
                <p className="notice text-xs">
                  No teams imported yet — previewing with structural bracket tags (<span className="font-mono">[Participant Name]</span>, <span className="font-mono">[Team Name]</span>).
                </p>
              ) : (
                <>
                  <label className="block">
                    <span className="label">Real Team from Roster</span>
                    <select
                      value={previewTeamId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setPreviewTeamId(nextId);
                        const nextTeam = teams.find((t) => t.id === nextId);
                        setPreviewMember(nextTeam ? (nextTeam.members[0] ?? nextTeam.leaderName ?? '') : '');
                      }}
                      className="py-2 text-xs"
                    >
                      <option value="">Structural Tags</option>
                      {teams.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({t.tableNumber})
                        </option>
                      ))}
                    </select>
                  </label>

                  {selectedTeam && selectedTeam.members.length > 0 && (
                    <label className="block">
                      <span className="label">Team Member</span>
                      <select
                        value={previewMember}
                        onChange={(e) => setPreviewMember(e.target.value)}
                        className="py-2 text-xs"
                      >
                        {selectedTeam.members.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
            </section>

            <section className="panel space-y-3 p-4">
              <h3 className="text-sm font-semibold text-white">Dynamic Fields</h3>
              <div className="space-y-1.5">
                {fields.map((f) => (
                  <div
                    key={f.key}
                    onClick={() => setSelectedKey(f.key)}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-control border px-3 py-2 transition-colors ${
                      f.key === selectedKey ? 'border-outline-strong bg-elevated' : 'border-outline bg-raised hover:bg-elevated'
                    }`}
                  >
                    <label className="flex cursor-pointer items-center gap-2.5 text-xs font-medium text-white">
                      <input
                        type="checkbox"
                        checked={f.enabled}
                        onChange={(e) => updateField(f.key, { enabled: e.target.checked })}
                      />
                      <span>{CERTIFICATE_FIELD_LABELS[f.key]}</span>
                    </label>
                    <span className="tabular-num font-mono text-[11px] text-muted">
                      {Math.round(f.xPercent)}%, {Math.round(f.yPercent)}%
                    </span>
                  </div>
                ))}
              </div>
            </section>

            {activeField && (
              <section className="panel space-y-3 p-4">
                <h3 className="text-sm font-semibold text-white">
                  Style &amp; Position · <span className="text-secondary">{CERTIFICATE_FIELD_LABELS[activeField.key]}</span>
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="label">X Position (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={activeField.xPercent}
                      onChange={(e) =>
                        updateField(activeField.key, {
                          xPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        })
                      }
                      className="py-2 font-mono text-xs"
                    />
                  </label>
                  <label>
                    <span className="label">Y Position (%)</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={0.5}
                      value={activeField.yPercent}
                      onChange={(e) =>
                        updateField(activeField.key, {
                          yPercent: Math.min(100, Math.max(0, Number(e.target.value) || 0)),
                        })
                      }
                      className="py-2 font-mono text-xs"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="label">Font Size (px)</span>
                    <input
                      type="number"
                      min={6}
                      max={400}
                      value={activeField.fontSize}
                      onChange={(e) =>
                        updateField(activeField.key, {
                          fontSize: Math.min(400, Math.max(6, Number(e.target.value) || 24)),
                        })
                      }
                      className="py-2 font-mono text-xs"
                    />
                  </label>

                  <label>
                    <span className="label">Text Color</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={activeField.color}
                        onChange={(e) => updateField(activeField.key, { color: e.target.value })}
                        className="h-9 w-11 cursor-pointer rounded border border-outline bg-raised p-1"
                      />
                      <input
                        type="text"
                        value={activeField.color}
                        maxLength={7}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (/^#[0-9a-fA-F]{0,6}$/.test(v)) updateField(activeField.key, { color: v });
                        }}
                        className="py-2 font-mono text-xs"
                      />
                    </div>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <label>
                    <span className="label">Alignment</span>
                    <select
                      value={activeField.align}
                      onChange={(e) => updateField(activeField.key, { align: e.target.value as 'left' | 'center' | 'right' })}
                      className="py-2 text-xs"
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                  <label>
                    <span className="label">Font Weight</span>
                    <select
                      value={activeField.fontWeight}
                      onChange={(e) => updateField(activeField.key, { fontWeight: e.target.value as 'normal' | 'bold' })}
                      className="py-2 text-xs"
                    >
                      <option value="bold">Bold</option>
                      <option value="normal">Normal</option>
                    </select>
                  </label>
                </div>
              </section>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
