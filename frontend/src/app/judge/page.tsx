'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import HackMateLoader from '@/components/HackMateLoader';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ClipboardCheck,
  ListChecks,
  LoaderCircle,
  LogOut,
  MapPin,
  MessageSquarePlus,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Trash2,
  UploadCloud,
  UserCheck,
  Volume2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import DictationButton from '@/components/DictationButton';
import HackMateLogo from '@/components/HackMateLogo';
import AuthAudioPlayer, { savedAudioId } from '@/components/AuthAudioPlayer';
import {Mark, PitchClock, Recorder} from './ClipboardTools';
import QrScannerModal from '@/components/QrScannerModal';
import TeamDetails from '@/components/TeamDetails';
import {
  logoutStaff,
  messageOf,
  NEGATIVE_CHIPS,
  POSITIVE_CHIPS,
  readStaffSession,
  staffApi,
  uploadStaffAudio,
  type BundleTeam,
  type CheckpointStatus,
  type EvaluationSyncInput,
  type EvaluationSyncResult,
  type JudgeBundle,
  type MentorNote,
  type MyEvaluation,
  type Round,
  type StaffSession,
} from '@/lib/api';
import {
  enqueueMentorOutboxItem,
  listOfflineOutbox,
  loadJudgeSnapshot,
  removeOfflineOutboxItem,
  saveEvaluationOutboxItem,
  saveJudgeSnapshot,
  staffScopeKey,
  type OfflineOutboxItem,
} from '@/lib/offlineJudge';

type WorkspaceTab = 'finder' | 'checklist';

const MAX_VOICE_SECONDS = 30;

const CHECKPOINT_OPTIONS: { value: CheckpointStatus; label: string; desc: string; activeCls: string }[] = [
  { value: 'on_track', label: 'On Track', desc: 'Healthy progress', activeCls: 'border-emerald/50 bg-emerald-dim text-emerald-ink' },
  { value: 'needs_help', label: 'Needs Help', desc: 'Unblocking guidance', activeCls: 'border-[#111111] bg-[#fff2d5] text-[#803600]' },
  { value: 'blocked', label: 'Blocked', desc: 'Urgent attention', activeCls: 'border-rose/50 bg-rose-dim text-rose' },
];

function buildJudgeLoginRedirect(eventId?: string | null, teamCode?: string | null): string {
  const qs = new URLSearchParams();
  if (eventId) qs.set('e', eventId);
  if (teamCode) qs.set('t', teamCode);
  const query = qs.toString();
  return query ? `/judge/login?${query}` : '/judge/login';
}

function isNetworkFailure(reason: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (reason instanceof TypeError) return true;
  const msg = reason instanceof Error ? reason.message : String(reason);
  return /failed to fetch|networkerror|network request failed|timed out|abort|err_internet_disconnected/i.test(msg);
}

function resolveTeamQuery(raw: string, teams: BundleTeam[]): BundleTeam | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  const upper = value.toUpperCase();
  const lower = value.toLowerCase();
  return (
    teams.find((t) => t.teamCode.toUpperCase() === upper) ??
    teams.find((t) => t.id === value) ??
    teams.find((t) => t.tableNumber.trim().toLowerCase() === lower)
  );
}

function JudgeWorkspaceContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const targetEventId = searchParams.get('e')?.trim() || '';
  const targetTeamParam = searchParams.get('t')?.trim() || '';

  const [session, setSession] = useState<StaffSession | null>(null);
  const [bundle, setBundle] = useState<JudgeBundle | null>(null);
  const [myEvaluations, setMyEvaluations] = useState<MyEvaluation[]>([]);
  const [myNotes, setMyNotes] = useState<MentorNote[]>([]);
  const [loading, setLoading] = useState(true);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  // Network & IndexedDB offline queue state
  const [isOnline, setIsOnline] = useState(true);
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [outbox, setOutbox] = useState<OfflineOutboxItem[]>([]);
  const [failedIds, setFailedIds] = useState<string[]>([]);
  const [syncingOutbox, setSyncingOutbox] = useState(false);

  // Navigation & filter state
  const [tab, setTab] = useState<WorkspaceTab>('finder');
  const [selectedRoundNum, setSelectedRoundNum] = useState<number>(1);
  const [search, setSearch] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [selectedTeam, setSelectedTeam] = useState<BundleTeam | null>(null);

  // Judge Scoring form state
  const [scores, setScores] = useState<Record<string, number | null>>({});
  const [quickTags, setQuickTags] = useState<string[]>([]);
  const [rawComment, setRawComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [dictating, setDictating] = useState(false);
  const voiceUploadKey = useRef<string | undefined>(undefined);

  // Optional Voice Note (MediaRecorder) state
  const [canRecordVoice, setCanRecordVoice] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [voicePreviewUrl, setVoicePreviewUrl] = useState('');
  const [voiceError, setVoiceError] = useState('');

  // Mentor Check-in form state
  const [checkpointStatus, setCheckpointStatus] = useState<CheckpointStatus>('on_track');
  const [mentorNote, setMentorNote] = useState('');
  const [suggestionDraft, setSuggestionDraft] = useState('');
  const [edited,setEdited]=useState(false);
  const leaveForm=()=>!recording && !submitting && !dictating &&
    (!edited || window.confirm('Discard your unsaved changes for this team?'));
  useEffect(()=>{
    if(!selectedTeam || !(edited || recording || submitting))return;
    const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=true;};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[selectedTeam,edited,recording,submitting]);
  const [suggestions, setSuggestions] = useState<string[]>([]);

  const consumedTeamParamRef = useRef<string>('');
  const syncingRef = useRef(false);
  const workspaceRequest = useRef<AbortController | null>(null);
  const recordingAttempt = useRef(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopRecordingHardware = useCallback((): void => {
    recordingAttempt.current++;
    if (recordIntervalRef.current) {
      clearInterval(recordIntervalRef.current);
      recordIntervalRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder) {
      recorder.onerror = null;
      recorder.onstop = null;
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        // Ignore stop race
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }
    setRecording(false);
  }, []);

  const clearVoiceRecording = useCallback((): void => {
    stopRecordingHardware();
    setVoiceBlob(null);
    voiceUploadKey.current = undefined;
    setRecordSeconds(0);
    setVoiceError('');
    setVoicePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return '';
    });
  }, [stopRecordingHardware]);

  useEffect(() => {
    setIsOnline(typeof navigator !== 'undefined' ? navigator.onLine : true);
    setCanRecordVoice(
      typeof window !== 'undefined' &&
        typeof MediaRecorder !== 'undefined' &&
        Boolean(navigator.mediaDevices?.getUserMedia),
    );
    return () => {
      stopRecordingHardware();
    };
  }, [stopRecordingHardware]);

  useEffect(() => {
    return () => {
      if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
    };
  }, [voicePreviewUrl]);

  const loadWorkspace = useCallback(async (currentSession: StaffSession, preserveRound = false): Promise<void> => {
    workspaceRequest.current?.abort();
    const controller = new AbortController();
    workspaceRequest.current = controller;
    const { signal } = controller;
    const scope = staffScopeKey(currentSession.staff);
    const snapshotScope=scope+':'+currentSession.staff.id+':'+(currentSession.staff.authVersion??0);
    setColdStart(false);
    setError('');
    try {
      const queued = await listOfflineOutbox(scope,currentSession.staff.id);
      if (signal.aborted) return;
      setOutbox(queued);

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = await loadJudgeSnapshot(snapshotScope);
        if (signal.aborted) return;
        if (cached) {
          setBundle(cached.bundle);
          setMyEvaluations(cached.myEvaluations);
          setMyNotes(cached.myMentorNotes);
          if (!preserveRound) {
            setSelectedRoundNum(cached.bundle.hackathon.activeRound || 1);
          }
          setUsingOfflineCache(true);
          return;
        }
        throw new Error('You are offline and no cached hackathon data is stored on this device yet.');
      }

      const [bundleRes, historyRes] = await Promise.all([
        staffApi<JudgeBundle>('/api/judge/hackathon-bundle?version=2', {
          signal,
          timeout: 120_000,
          onColdStart: () => setColdStart(true),
        }),
        currentSession.staff.role === 'judge'
          ? staffApi<MyEvaluation[]>('/api/judge/my-evaluations', { timeout: 60_000, signal })
          : staffApi<MentorNote[]>('/api/judge/my-mentor-notes', { timeout: 60_000, signal }),
      ]);
      if (signal.aborted) return;
      const nextEvaluations = currentSession.staff.role === 'judge' ? (historyRes as MyEvaluation[]) : [];
      const nextNotes = currentSession.staff.role === 'mentor' ? (historyRes as MentorNote[]) : [];
      setBundle(bundleRes);
      if (!preserveRound) {
        setSelectedRoundNum(bundleRes.hackathon.activeRound || 1);
      }
      if (currentSession.staff.role === 'judge') {
        setMyEvaluations(nextEvaluations);
      } else {
        setMyNotes(nextNotes);
      }
      setUsingOfflineCache(false);
      await saveJudgeSnapshot(snapshotScope, {
        bundle: bundleRes,
        myEvaluations: nextEvaluations,
        myMentorNotes: nextNotes,
      });
    } catch (reason) {
      if (signal.aborted) return;
      if (isNetworkFailure(reason)) {
        const cached = await loadJudgeSnapshot(snapshotScope);
        if (signal.aborted) return;
        if (cached) {
          setBundle(cached.bundle);
          setMyEvaluations(cached.myEvaluations);
          setMyNotes(cached.myMentorNotes);
          if (!preserveRound) {
            setSelectedRoundNum(cached.bundle.hackathon.activeRound || 1);
          }
          setUsingOfflineCache(true);
          return;
        }
      }
      setError(messageOf(reason));
    } finally {
      if (!signal.aborted) { setLoading(false); setColdStart(false); }
    }
  }, []);

  const flushOutbox = useCallback(
    async (currentSession: StaffSession, silent = false, refreshWhenEmpty = false, reviewedId?:string): Promise<void> => {
      if (syncingRef.current) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!silent) setError('Still offline — queued submissions will sync automatically once connected.');
        return;
      }
      const scope = staffScopeKey(currentSession.staff);
      syncingRef.current = true;
      let syncedCount = 0;
      let failedCount = 0;

      try {
        const pending = await listOfflineOutbox(scope,currentSession.staff.id);
        setOutbox(pending);
        if (!pending.length) {
          if (refreshWhenEmpty) await loadWorkspace(currentSession, true);
          return;
        }
        if(readStaffSession()?.token!==currentSession.token)return;
        const validated=await staffApi<{authVersion:number}>('/api/judge/session');
        if(validated.authVersion!==(currentSession.staff.authVersion??0))return;
        setSyncingOutbox(true);
        setFailedIds([]);
        for (const item of pending) {
          if(readStaffSession()?.token!==currentSession.token)break;
          if(item.staffId && item.staffId!==currentSession.staff.id) continue;
          if((item.authVersion??0)!==validated.authVersion && item.id!==reviewedId)continue;
          try {
            if (item.kind === 'evaluation') {
              let voiceAudioUrl = item.payload.voiceAudioUrl ?? '';
              if (item.audioBlob) {
                const uploadKey = item.audioUploadKey ?? `${item.teamId}-${Date.parse(item.payload.clientUpdatedAt)}`;
                voiceAudioUrl = await uploadStaffAudio(item.audioBlob, item.teamId, uploadKey);
              }
              const ack = await staffApi<EvaluationSyncResult[]>('/api/judge/evaluations/sync', {
                method: 'POST',
                body: {
                  evaluations: [{ ...item.payload, voiceAudioUrl, clientSubmissionId: [item.hackathonId,item.roundNumber,currentSession.staff.id,item.teamId,item.payload.clientUpdatedAt].join(':') }],
                },
              });
              if (ack[0]?.status !== 'synced' || ack[0].teamId !== item.teamId || ack[0].clientUpdatedAt !== item.payload.clientUpdatedAt)
                throw new Error('A newer score exists. Review the saved local revision.');
              // A denied channel must never turn a confirmed score into an outbox failure.
              try {
                const channel = new BroadcastChannel('hackmate-floor-sync');
                try { channel.postMessage({ hackathonId: item.hackathonId, roundNumber: item.roundNumber }); }
                finally { channel.close(); }
              } catch { /* The floor also polls for confirmed scores. */ }
            } else {
              await staffApi<MentorNote>('/api/judge/mentor-notes', {
                method: 'POST',
                body: { ...item.payload, clientSubmissionId: item.payload.clientSubmissionId ?? item.id },
              });
            }
            await removeOfflineOutboxItem(item);
            syncedCount++;
          } catch (reason) {
            setFailedIds(ids => [...ids, item.id]);
            failedCount++;
            if (isNetworkFailure(reason)) break;
          }
        }
        const remaining = await listOfflineOutbox(scope,currentSession.staff.id);
        setOutbox(remaining);
        if (syncedCount > 0) {
          setToast(`${syncedCount} submission${syncedCount === 1 ? '' : 's'} confirmed by server. Select the next team.`);
          await loadWorkspace(currentSession, true);
        }
        if (failedCount > 0) {
          setError('Sync incomplete. Your work is saved on this device. Check the queue before retrying.');
        }
      } catch(reason) {
        setError(messageOf(reason));
      } finally {
        syncingRef.current = false;
        setSyncingOutbox(false);
      }
    },
    [loadWorkspace],
  );

  useEffect(() => {
    const saved = readStaffSession();
    if (!saved || (targetEventId && saved.staff.hackathonId !== targetEventId)) {
      router.replace(buildJudgeLoginRedirect(targetEventId || null, targetTeamParam || null));
      return;
    }
    setSession(saved);
    let cancelled = false;
    void loadWorkspace(saved).then(() => {
      if (!cancelled && navigator.onLine) {
        void flushOutbox(saved, true);
      }
    });

    const onOnline = (): void => {
      setIsOnline(true);
      void flushOutbox(saved, true, true);
    };
    const onOffline = (): void => {
      setIsOnline(false);
    };
    const onStorage = (): void => {
      const current = readStaffSession();
      if (!current || current.token !== saved.token) {
        window.location.replace(buildJudgeLoginRedirect(targetEventId || null, targetTeamParam || null));
      }
    };
    const retryTimer = setInterval(() => { if (navigator.onLine) void flushOutbox(saved, true); }, 30000);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('storage', onStorage);
    return () => {
      cancelled = true;
      workspaceRequest.current?.abort();
      clearInterval(retryTimer);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('storage', onStorage);
    };
  }, [flushOutbox, loadWorkspace, router, targetEventId, targetTeamParam]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const activeRound: Round | null = useMemo(() => {
    if (!bundle?.hackathon.rounds?.length) return null;
    return (
      bundle.hackathon.rounds.find((r) => r.roundNumber === selectedRoundNum) ??
      bundle.hackathon.rounds.find((r) => r.isActive) ??
      bundle.hackathon.rounds[0] ??
      null
    );
  }, [bundle, selectedRoundNum]);

  const hydrateJudgeForm = useCallback(
    (team: BundleTeam, roundObj: Round): void => {
      clearVoiceRecording();
      const queuedItem = [...outbox].reverse().find(
        (item) => (item.authVersion??0)===(session?.staff.authVersion??0) && item.kind === 'evaluation' && item.teamId === team.id && item.roundNumber === roundObj.roundNumber,
      );
      const existing = myEvaluations.find(
        (ev) => ev.teamId === team.id && ev.roundNumber === roundObj.roundNumber,
      );
      const sourceScores = queuedItem?.kind === 'evaluation' ? queuedItem.payload.scores : existing?.scores;
      const sourceTags = queuedItem?.kind === 'evaluation' ? queuedItem.payload.quickTags : existing?.quickTags;
      const sourceComment = queuedItem?.kind === 'evaluation' ? queuedItem.payload.rawComment : existing?.rawComment;
      const hasSource = Boolean(queuedItem || existing);

      const initialScores: Record<string, number | null> = {};
      for (const crit of roundObj.criteria) {
        const savedVal = sourceScores?.[crit.id];
        if (hasSource) {
          initialScores[crit.id] =
            typeof savedVal === 'number'
              ? Math.min(crit.maxScore, Math.max(0, savedVal))
              : null;
        }
      }
      setScores(initialScores);
      setQuickTags(sourceTags ?? []);
      setRawComment(sourceComment ?? '');

      if (queuedItem?.kind === 'evaluation' && queuedItem.audioBlob) {
        const preview = URL.createObjectURL(queuedItem.audioBlob);
        setVoiceBlob(queuedItem.audioBlob);
        voiceUploadKey.current = queuedItem.audioUploadKey;
        setVoicePreviewUrl(preview);
      }
    },
    [clearVoiceRecording, myEvaluations, outbox, session?.staff.authVersion],
  );

  const openTeamForScoring = useCallback(
    (team: BundleTeam, targetRound?: number): void => {
      if (!bundle || !session) return;
      const roundNumber = targetRound ?? selectedRoundNum;
      if (targetRound !== undefined) setSelectedRoundNum(targetRound);
      const roundObj =
        bundle.hackathon.rounds.find((r) => r.roundNumber === roundNumber) ??
        bundle.hackathon.rounds[0];

      setEdited(false);
      setSelectedTeam(team);
      window.scrollTo(0,0);
      setError('');

      if (session.staff.role === 'judge' && roundObj) {
        hydrateJudgeForm(team, roundObj);
      } else {
        clearVoiceRecording();
        setCheckpointStatus('on_track');
        setMentorNote('');
        setSuggestionDraft('');
        setSuggestions([]);
      }
      setTab('finder');
    },
    [bundle, clearVoiceRecording, hydrateJudgeForm, selectedRoundNum, session],
  );

  // Automatically open team scanned via Smart Table QR (?e=...&t=...)
  useEffect(() => {
    if (!bundle || !session || !targetTeamParam) return;
    if (consumedTeamParamRef.current === targetTeamParam) return;
    consumedTeamParamRef.current = targetTeamParam;
    const matched = resolveTeamQuery(targetTeamParam, bundle.teams);
    if (matched) {
      openTeamForScoring(matched);
      if (typeof window !== 'undefined') {
        window.history.replaceState(null, '', '/judge');
      }
    } else {
      setError(`No team matched "${targetTeamParam}" in this event.`);
    }
  }, [bundle, openTeamForScoring, session, targetTeamParam]);

  // Sync scoring inputs if judge switches round while a team is open
  useEffect(() => {
    if (!selectedTeam || !activeRound || session?.staff.role !== 'judge') return;
    hydrateJudgeForm(selectedTeam, activeRound);
  }, [activeRound?.roundNumber, selectedTeam?.id]);

  async function startVoiceRecording(): Promise<void> {
    if (!canRecordVoice || recording || submitting || dictating) return;
    setEdited(true);
    clearVoiceRecording();
    setVoiceError('');
    const attempt = recordingAttempt.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (attempt !== recordingAttempt.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      const preferred = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/ogg;codecs=opus',
        'audio/ogg',
        'audio/mp4',
      ];
      const chosenType = preferred.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = chosenType ? new MediaRecorder(stream, { mimeType: chosenType }) : new MediaRecorder(stream);
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunks.push(event.data);
        }
      };

      recorder.onerror = () => {
        if (mediaRecorderRef.current !== recorder) return;
        stopRecordingHardware();
        setVoiceError('Recording failed. Your marks are unchanged. Try again or leave a written comment.');
      };
      recorder.onstop = () => {
        const mime = recorder.mimeType || chosenType || 'audio/webm';
        const recorded = new Blob(chunks, { type: mime });
        stream.getTracks().forEach((track) => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        if (recordIntervalRef.current) {
          clearInterval(recordIntervalRef.current);
          recordIntervalRef.current = null;
        }
        setRecording(false);
        if (!recorded.size) setVoiceError('No audio captured. Record again or leave a written comment.');
        if (recorded.size > 0) {
          const preview = URL.createObjectURL(recorded);
          setVoiceBlob(recorded);
          setVoicePreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return preview;
          });
        }
      };

      mediaRecorderRef.current = recorder;
      setRecordSeconds(0);
      setRecording(true);
      recorder.start();

      let elapsed = 0;
      recordIntervalRef.current = setInterval(() => {
        elapsed += 1;
        setRecordSeconds(elapsed);
        if (elapsed >= MAX_VOICE_SECONDS && recorder.state !== 'inactive') {
          recorder.stop();
        }
      }, 1000);
    } catch (reason) {
      if (attempt !== recordingAttempt.current) return;
      stopRecordingHardware();
      setVoiceError(
        reason instanceof Error && /permission|notallowed/i.test(reason.message)
          ? 'Microphone permission was denied. Enable mic access in browser settings or type notes below.'
          : messageOf(reason),
      );
    }
  }

  function stopVoiceRecording(): void {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    } else {
      stopRecordingHardware();
    }
  }

  const filteredTeams = useMemo(() => {
    const teams = bundle?.teams ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter((t) =>
      [t.tableNumber, t.name, t.teamCode, t.projectTitle, t.track, t.problemStatement].join(' ').toLowerCase().includes(q),
    );
  }, [bundle, search]);
  const roundEvaluations = useMemo(() => new Map(myEvaluations.filter((e) => e.roundNumber === selectedRoundNum)
    .map((e) => [e.teamId, e])), [myEvaluations, selectedRoundNum]);
  const roundMentorCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of myNotes) {
      if (note.roundNumber === selectedRoundNum) counts.set(note.teamId, (counts.get(note.teamId) ?? 0) + 1);
    }
    return counts;
  }, [myNotes, selectedRoundNum]);

  const teamMap = useMemo(() => {
    return new Map((bundle?.teams ?? []).map((t) => [t.id, t]));
  }, [bundle]);

  const scoredStats = useMemo(() => {
    if (!activeRound) return { scoredCount: 0, earned: 0, max: 0, pct: null as number | null };
    let earned = 0;
    let max = 0;
    let scoredCount = 0;
    for (const crit of activeRound.criteria) {
      const val = scores[crit.id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        scoredCount++;
        earned += val;
        max += crit.maxScore;
      }
    }
    return {
      scoredCount,
      earned,
      max,
      pct: max > 0 ? (earned / max) * 100 : null,
    };
  }, [activeRound, scores]);

  const isRoundEditable =
    bundle?.hackathon.status === 'live' && !bundle.hackathon.roundClosed &&
    activeRound?.roundNumber === bundle?.hackathon.activeRound;

  const unanswered=activeRound?.criteria.filter(crit=>scores[crit.id]===undefined).length??0;
  const outOfRange=activeRound?.criteria.some(crit=>(scores[crit.id]??0)<0 || (scores[crit.id]??0)>crit.maxScore);
  async function submitEvaluation(): Promise<void> {
    if (!selectedTeam || !activeRound || !session || submitting || dictating) return;
    if(unanswered || outOfRange)return;
    if (scoredStats.scoredCount === 0) {
      setError('Score at least one criterion (or un-skip one) before submitting.');
      return;
    }
    if (recording) {
      setError('Stop the active voice recording before saving this evaluation.');
      return;
    }
    setSubmitting(true);
    setError('');
    const scope = staffScopeKey(session.staff);
    const existing = myEvaluations.find(
      (ev) => ev.teamId === selectedTeam.id && ev.roundNumber === activeRound.roundNumber,
    );
    const basePayload: EvaluationSyncInput = {
      teamId: selectedTeam.id,
      roundNumber: activeRound.roundNumber,
      scores,
      quickTags,
      rawComment: rawComment.trim(),
      voiceAudioUrl: existing?.voiceAudioUrl ?? '',
      clientUpdatedAt: new Date().toISOString(),
    };

    const audioUploadKey = voiceBlob ? (voiceUploadKey.current ??= `${selectedTeam.id}-${Date.now()}`) : undefined;
    const queueOffline = async (): Promise<void> => {
      const stored = await saveEvaluationOutboxItem({
        scopeKey: scope,
        hackathonId: session.staff.hackathonId,
        staffEmail: session.staff.email, authVersion: session.staff.authVersion??0, staffId:session.staff.id,
        teamId: selectedTeam.id,
        teamName: selectedTeam.name,
        tableNumber: selectedTeam.tableNumber,
        roundNumber: activeRound.roundNumber,
        createdAt: basePayload.clientUpdatedAt,
        payload: basePayload,
        audioBlob: voiceBlob ?? undefined,
        audioUploadKey,
      });
      if (!stored) throw new Error('Could not save offline. Keep this form open and retry.');
      const updatedQueue = await listOfflineOutbox(scope,session.staff.id);
      setOutbox(updatedQueue);
      clearVoiceRecording();
      setToast(`Saved score for ${selectedTeam.name} (${selectedTeam.tableNumber}) to device queue.`);
      setEdited(false);
      setSelectedTeam(null);
      setScannerOpen(true);
      window.scrollTo(0,0);
    };

    try {
      await queueOffline();
      if (navigator.onLine) await flushOutbox(session);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setSubmitting(false);
    }
  }

  async function submitMentorNote(): Promise<void> {
    if (!selectedTeam || !activeRound || !session || submitting || dictating) return;
    const pendingSuggestions = suggestionDraft.trim()
      ? [...suggestions, suggestionDraft.trim()]
      : suggestions;
    setSubmitting(true);
    setError('');
    const scope = staffScopeKey(session.staff);
    const payload = {
      clientSubmissionId: [session.staff.hackathonId,activeRound.roundNumber,session.staff.id,selectedTeam.id,new Date().toISOString()].join(':'),
      teamId: selectedTeam.id,
      roundNumber: activeRound.roundNumber,
      checkpointStatus,
      note: mentorNote.trim(),
      suggestions: pendingSuggestions,
    };

    const queueOffline = async (): Promise<void> => {
      const stored = await enqueueMentorOutboxItem({
        scopeKey: scope,
        hackathonId: session.staff.hackathonId,
        staffEmail: session.staff.email, authVersion: session.staff.authVersion??0, staffId:session.staff.id,
        teamId: selectedTeam.id,
        teamName: selectedTeam.name,
        tableNumber: selectedTeam.tableNumber,
        roundNumber: activeRound.roundNumber,
        createdAt: new Date().toISOString(),
        payload,
      });
      if (!stored) throw new Error('Could not save offline. Keep this form open and retry.');
      const updatedQueue = await listOfflineOutbox(scope,session.staff.id);
      setOutbox(updatedQueue);
      setToast(`Queued check-in for ${selectedTeam.name} (${selectedTeam.tableNumber}).`);
      setEdited(false);
      setSelectedTeam(null);
      window.scrollTo(0,0);
    };

    try {
      await queueOffline();
      if (navigator.onLine) await flushOutbox(session);
    } catch (reason) {
      setError(messageOf(reason));
    } finally {
      setSubmitting(false);
    }
  }

  const queuedEvalKeys = useMemo(
    () =>
      new Set(
        outbox
          .filter((item) => item.kind === 'evaluation')
          .map((item) => `${item.teamId}:${item.roundNumber}`),
      ),
    [outbox],
  );

  if (!session || loading) {
    return (
      <HackMateLoader
        variant="fullscreen"
        statusText={coldStart ? 'WAKING LIVE SERVER · ALMOST READY...' : 'LOADING STAFF WORKSPACE...'}
      />
    );
  }

  const isMentor = session.staff.role === 'mentor';
  const checklistCount = (isMentor ? myNotes.length : myEvaluations.length) + outbox.length;
  const existingTeamEval = selectedTeam && activeRound
    ? myEvaluations.find((ev) => ev.teamId === selectedTeam.id && ev.roundNumber === activeRound.roundNumber)
    : undefined;

  return (
    <div className={`min-h-dvh hm-operations hm-evaluation ${selectedTeam ? 'pb-32' : 'pb-16'}`}>
      {/* Sticky Mobile-First Header */}
      <header className="sticky top-0 z-20 border-b-2 border-[#111111] bg-[#FAF9F5] px-3 py-2">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <HackMateLogo size={34} className="shrink-0" />
            <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                  isMentor ? 'border-[#111111] bg-elevated text-[#111111]' : 'border-[#111111] bg-signal text-[#111111]'
                }`}
              >
                {session.staff.role}
              </span>
              <span className="truncate text-xs text-muted">{session.staff.name}</span>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                  !isOnline
                    ? 'border-[#111111] bg-[#fff2d5] text-[#803600]'
                    : outbox.length > 0
                      ? 'border-[#111111] bg-[#fff2d5] text-[#803600]'
                      : 'border-emerald/35 bg-emerald-dim text-emerald-ink'
                }`}
              >
                {!isOnline ? <WifiOff size={10} /> : <Wifi size={10} />}
                {!isOnline
                  ? `Offline${outbox.length > 0 ? ` · ${outbox.length} queued` : ''}`
                  : outbox.length > 0
                    ? `Online · ${outbox.length} queued`
                    : 'Online'}
              </span>
            </div>
            <h1 className="mt-1 truncate text-base font-semibold text-[#111111]">
              {bundle?.hackathon.name ?? 'HackMate Staff Workspace'}
            </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {outbox.length > 0 && (
              <button
                type="button"
                aria-label="Sync saved work" title="Sync saved work" disabled={syncingOutbox || !isOnline}
                onClick={() => { void flushOutbox(session, false); }}
                className="btn min-h-9 border-[#111111] bg-elevated px-3 py-1.5 text-xs text-[#111111]"
              >
                {syncingOutbox ? <LoaderCircle size={14} className="animate-spin" /> : <UploadCloud size={14} />}
                <span className="hidden sm:inline">{syncingOutbox ? 'Syncing…' : 'Sync Now'}</span>
              </button>
            )}
            <button
              type="button"
              title="Refresh workspace" aria-label="Refresh workspace"
              disabled={recording||submitting||dictating} onClick={() => { void loadWorkspace(session, true); }}
              className="btn min-h-9 px-2.5 py-1.5"
            >
              <RefreshCw size={15} />
            </button>
            <button
              type="button"
              onClick={() => {
                if(selectedTeam && !leaveForm())return;
                clearVoiceRecording();
                logoutStaff();
              }}
              title="Log out" aria-label="Log out"
              className="btn min-h-9 px-3 py-1.5 text-xs"
            >
              <LogOut size={15} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
        {selectedTeam && <PitchClock key={selectedTeam.id+':'+selectedRoundNum} table={selectedTeam.tableNumber} teamName={selectedTeam.name} isOnline={isOnline} queued={outbox.length}/>}
      </header>

      <main className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        {outbox.filter(item=>(item.authVersion??0)!==(session.staff.authVersion??0)).map(item=>
          <details key={item.id} className="notice">
            <summary>Review held submission · {item.teamName} · Round {item.roundNumber}</summary>
            <p>Access changed. Confirm this work with the organizer before resubmitting. It will not sync automatically.</p>
            <pre className="my-2 whitespace-pre-wrap break-words text-xs">{JSON.stringify(item.kind==='evaluation'?{scores:item.payload.scores,comments:item.payload.rawComment,tags:item.payload.quickTags}:item.payload,null,2)}</pre>
            <button className="btn" disabled={!isOnline||syncingOutbox||!!item.staffId&&item.staffId!==session.staff.id}
              onClick={()=>void flushOutbox(session,false,false,item.id)}>Submit reviewed work</button>
          </details>)}
        {/* Toast & Error Alerts */}
        {usingOfflineCache && (
          <div role="status" className="notice flex items-center gap-2 border-[#111111] bg-[#fff2d5] text-xs text-[#111111]">
            <WifiOff size={15} className="shrink-0" />
            <span>
              Viewing cached event data offline. Any new scores or check-ins save to this device and sync automatically once connected.
            </span>
          </div>
        )}
        {toast && (
          <div role="status" className="notice flex items-center gap-2 border-emerald/40 bg-emerald-dim text-sm text-emerald-ink">
            <CheckCircle2 size={16} className="shrink-0" />
            <span>{toast}</span>
          </div>
        )}
        {error && <p role="alert" className="error text-sm">{error}</p>}

        {/* Round Selector & Workspace Tabs */}
        {bundle && (
          <div className="space-y-3">
            {/* Round Switcher (defaults to activeRound) */}
            <div className="panel hm-eval-round flex flex-wrap items-center justify-between gap-2 p-3">
              <span className="font-mono text-[11px] uppercase tracking-wider text-muted">Round</span>
              <div className="flex flex-wrap gap-1.5">
                {bundle.hackathon.rounds.map((r) => {
                  const selected = r.roundNumber === selectedRoundNum;
                  return (
                    <button
                      key={r.roundNumber}
                      type="button"
                      aria-pressed={selected}
                      disabled={recording||submitting||dictating}
                      onClick={()=>{
                        if(selected || (selectedTeam && !leaveForm()))return;
                        setEdited(false);
                        setSelectedRoundNum(r.roundNumber);
                        if(isMentor){setMentorNote('');setCheckpointStatus('on_track');setSuggestions([]);setSuggestionDraft('');}
                      }}
                      className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold ${
                        selected
                          ? 'border-[#111111] bg-signal text-[#111111]'
                          : 'border-outline bg-raised text-[#57534E] hover:text-[#111111]'
                      }`}
                    >
                      {r.name.toLowerCase()==='round '+r.roundNumber ? r.name : 'R'+r.roundNumber+' · '+r.name}
                      {r.isActive ? ' • Active' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {!isRoundEditable && (
              <p className="notice flex items-center gap-2 border-outline-strong bg-elevated text-xs text-secondary">
                <AlertTriangle size={15} className="shrink-0 text-[#111111]" />
                {bundle.hackathon.status !== 'live'
                  ? `Event status is ${bundle.hackathon.status.toUpperCase()}. New submissions are closed.`
                  : bundle.hackathon.roundClosed ? 'This round is closed. Saved local submissions remain queued.' : `Viewing Round ${selectedRoundNum} (read-only). Switch to Active Round ${bundle.hackathon.activeRound} to submit.`}
              </p>
            )}

            {/* Mode Tabs (Team Finder vs Checklist) */}
            {!selectedTeam && (
              <div className="grid grid-cols-2 gap-1 rounded-full border border-outline bg-card p-1">
                <button
                  type="button"
                  onClick={() => setTab('finder')}
                  className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold ${
                    tab === 'finder'
                      ? 'border border-[#111111] bg-signal text-[#111111]'
                      : 'text-[#57534E] hover:text-[#111111]'
                  }`}
                >
                  <Search size={15} />
                  Find Team / Scan QR
                </button>
                <button
                  type="button"
                  onClick={() => setTab('checklist')}
                  className={`flex items-center justify-center gap-2 rounded-full py-2.5 text-xs font-semibold ${
                    tab === 'checklist'
                      ? 'border border-[#111111] bg-signal text-[#111111]'
                      : 'text-[#57534E] hover:text-[#111111]'
                  }`}
                >
                  <ListChecks size={15} />
                  {isMentor ? `My Mentored Teams (${checklistCount})` : `My Scored Teams (${checklistCount})`}
                </button>
              </div>
            )}
          </div>
        )}

        {/* SELECTED TEAM: JUDGE SCORING OR MENTOR CHECK-IN */}
        {selectedTeam && activeRound ? (
          <section className="space-y-3" onInputCapture={()=>setEdited(true)} onClickCapture={e=>{
            if((e.target as Element).closest('button[aria-pressed],button[title*="Record"]'))setEdited(true);
          }}>
            <button
              type="button"
              disabled={recording||submitting||dictating}
              onClick={() => {
                if(!leaveForm())return;
                setEdited(false);
                clearVoiceRecording();
                setSelectedTeam(null);
                setError('');
              }}
              className="inline-flex items-center gap-2 text-sm font-medium text-[#57534E] hover:text-[#111111]"
            >
              <ArrowLeft size={16} />
              Back to teams
            </button>

            {/* Team Details Header Card */}
            <div className="border-b-2 border-ink py-2">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl uppercase">{selectedTeam.name}</h2>
                </div>
                <span className="text-right font-mono text-xs text-muted">{selectedTeam.teamCode}
                  <span role="status" className="mt-2 block">
                    {edited ? 'Unsaved changes' : outbox.some(item => item.teamId === selectedTeam.id && item.roundNumber === activeRound.roundNumber)
                      ? syncingOutbox ? 'Synchronizing…' : 'Saved on device · awaiting sync'
                      : isMentor ? 'Mentor guidance · does not affect scores' : existingTeamEval ? 'Submitted' : 'Not scored'}
                  </span>
                </span>
              </div>
              <TeamDetails team={selectedTeam} />
            </div>

            {!isMentor ? (
              /* JUDGE SCORING CARD */
              <div className="space-y-4">
                {/* Live Percentage Summary */}
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-muted">
                      Round {activeRound.roundNumber} · Running total
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      {scoredStats.scoredCount} of {activeRound.criteria.length} scored
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-mono text-xl font-semibold">
                      {scoredStats.pct !== null ? `${scoredStats.pct.toFixed(1)}%` : '—'}
                    </p>
                    {scoredStats.max > 0 && (
                      <p className="tabular-num font-mono text-[11px] text-muted">
                        {Number(scoredStats.earned.toFixed(2))} / {scoredStats.max} pts
                      </p>
                    )}
                  </div>
                </div>

                {/* Per-Criterion Sliders + Skip Toggle */}
                <div className="space-y-3">
                  {activeRound.criteria.map((crit,index) => {
                    const value = scores[crit.id];
                    const skipped = value === null;
                    function adjust(delta:number){
                      setEdited(true);
                      setScores(curr=>({...curr,[crit.id]:Math.max(0,Math.min(crit.maxScore,Number(((curr[crit.id]??0)+delta).toFixed(2))))}));
                    }
                    const step = Number.isInteger(crit.maxScore) && crit.maxScore >= 5 ? 1 : 0.5;
                    return (
                      <div
                        key={crit.id}
                        className="neo-card criterion p-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <Mark index={index}/>
                          <div className="min-w-0 flex-1">
                            <p className="font-semibold text-[#111111]">{crit.name}</p>
                            <p className="tabular-num font-mono text-xs text-muted">Max {crit.maxScore} pts</p>
                          </div>

                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={!isRoundEditable || submitting || dictating}
                              aria-pressed={skipped}
                              onClick={()=>setScores(curr=>{
                                const next={...curr};
                                if(skipped)delete next[crit.id];else next[crit.id]=null;
                                return next;
                              })}
                              className={`min-h-[44px] rounded-full border-2 px-3.5 py-1.5 text-xs font-bold touch-manipulation sm:min-h-[36px] ${
                                skipped
                                  ? 'border-[#111111] bg-signal text-[#111111]'
                                  : 'border-outline bg-raised text-[#57534E] hover:text-[#111111]'
                              }`}
                            >
                              {skipped ? 'Undo skip' : 'Skip'}
                            </button>
                          </div>
                        </div>

                        {!skipped ? (
                          <div className="score-inputs">
                            <label><input
                              type="number"
                              aria-label={`${crit.name} numeric score`}
                              min={0}
                              max={crit.maxScore}
                              step="0.01"
                              disabled={!isRoundEditable || submitting || dictating}
                              inputMode="decimal"
                              placeholder="—"
                              value={value ?? ''}
                              aria-invalid={value!==undefined && (value<0||value>crit.maxScore)}
                              onChange={e=>{
                                const parsed=e.currentTarget.valueAsNumber;
                                setScores(curr=>{
                                  const next={...curr};
                                  if(Number.isFinite(parsed))next[crit.id]=parsed;else delete next[crit.id];
                                  return next;
                                });
                              }}
                              className="tabular-num w-20 bg-raised py-2 text-center font-mono text-sm font-semibold text-[#111111]"
                            /> / {crit.maxScore}</label>
                            <button type="button" className="neo-btn" aria-label={"Decrease "+crit.name} disabled={!isRoundEditable || submitting || dictating} onClick={()=>adjust(-step)}>-</button>
                            <input
                              type="range"
                              aria-label={`${crit.name} slider`}
                              min={0}
                              max={crit.maxScore}
                              step={step}
                              disabled={!isRoundEditable || submitting || dictating}
                              value={value ?? 0}
                              aria-valuetext={value===undefined?'Unscored':String(value)}
                              onChange={(e) =>
                                setScores((curr) => ({
                                  ...curr,
                                  [crit.id]: Math.min(crit.maxScore, Math.max(0, Number(e.target.value))),
                                }))
                              }
                              className="h-11 flex-1 cursor-pointer border-0 bg-transparent p-0 accent-signal"
                            />
                            <button type="button" className="neo-btn" aria-label={"Increase "+crit.name} disabled={!isRoundEditable || submitting || dictating} onClick={()=>adjust(+step)}>+</button>
                          </div>
                        ) : (
                          <p className="mt-3 text-xs text-muted">
                            Excluded from the total
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* 1-Tap Quick Feedback Chips */}
                <details className="neo-card-flat px-4 py-1">
                  <summary className="text-sm font-medium">Optional feedback</summary>
                  <div className="flex flex-wrap gap-2">
                    {[...POSITIVE_CHIPS, ...NEGATIVE_CHIPS].map((chip) => {
                      const active = quickTags.includes(chip);
                      const isPositive = (POSITIVE_CHIPS as readonly string[]).includes(chip);
                      return (
                        <button
                          key={chip}
                          type="button"
                          disabled={!isRoundEditable || submitting || dictating}
                          aria-pressed={active}
                          onClick={() =>
                            setQuickTags((curr) =>
                              curr.includes(chip) ? curr.filter((t) => t !== chip) : [...curr, chip],
                            )
                          }
                          className={`rounded-full border px-3.5 py-2 text-xs font-medium transition-colors ${
                            active
                              ? isPositive
                                ? 'border-emerald/50 bg-emerald-dim text-emerald-ink'
                                : 'border-rose/50 bg-rose-dim text-rose'
                              : 'border-outline bg-raised text-[#57534E] hover:text-[#111111]'
                          }`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>

                  <label className="mt-4 block">
                    <span className="label flex items-center justify-between gap-2"><span>Judge Comment (optional)</span><DictationButton key={`judge:${selectedTeam.id}:${activeRound.roundNumber}`} value={rawComment} onChange={setRawComment} onBusyChange={setDictating} disabled={!isRoundEditable || submitting || recording} /></span>
                    <textarea
                      rows={3}
                      maxLength={5000}
                      disabled={!isRoundEditable || submitting || dictating}
                      value={rawComment}
                      onChange={(e) => setRawComment(e.target.value)}
                      placeholder="What should the team keep or improve?"
                      className="text-sm"
                    />
                  </label>

                </details>
                  {(canRecordVoice || Boolean(existingTeamEval?.voiceAudioUrl)) && (
                    <div className="mt-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        {existingTeamEval?.voiceAudioUrl && !voiceBlob && !recording && (
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-emerald-ink">
                            <Volume2 size={12} />
                            Voice note attached
                          </span>
                        )}
                      </div>

                      {canRecordVoice && (
                        <div className="mt-2.5 flex flex-wrap items-center gap-2">
                          <Recorder stream={recording?mediaStreamRef.current:null} seconds={recordSeconds}
                            disabled={!isRoundEditable || submitting || dictating}
                            hasAudio={Boolean(voiceBlob || existingTeamEval?.voiceAudioUrl)}
                            begin={startVoiceRecording} stop={stopVoiceRecording}/>
                          {voiceBlob && !recording && (
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={clearVoiceRecording}
                              className="inline-flex items-center gap-1 rounded-lg border border-outline bg-raised px-2.5 py-1.5 text-xs text-muted hover:text-rose"
                            >
                              <Trash2 size={13} />
                              Discard
                            </button>
                          )}
                        </div>
                      )}

                      {existingTeamEval?.voiceAudioUrl && !voiceBlob && !recording && savedAudioId(existingTeamEval.voiceAudioUrl) && <AuthAudioPlayer key={`${selectedTeam.id}:${activeRound.roundNumber}`} path={`/api/judge/audio/${savedAudioId(existingTeamEval.voiceAudioUrl)}`} token={session.token} label="Play Saved Voice Note" />}

                      {voicePreviewUrl && !recording && (
                        <div className="mt-3">
                          <audio controls src={voicePreviewUrl} className="h-9 w-full" />
                        </div>
                      )}

                      {voiceError && <p className="mt-2 text-xs text-rose">{voiceError}</p>}
                    </div>
                  )}
                {isRoundEditable && <p role="status" className="text-sm text-secondary">
                  {outOfRange?'Enter a value from zero to the maximum shown.':unanswered?'Score or skip each remaining criterion.':!scoredStats.scoredCount?'Enter at least one score.':''}
                </p>}
                <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-[#111111] bg-[#FAF9F5] px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                  <div className="mx-auto max-w-3xl">
                    <button
                      type="button"
                      disabled={!isRoundEditable || submitting || dictating || recording || scoredStats.scoredCount === 0 || !!unanswered || outOfRange}
                      onClick={() => { void submitEvaluation(); }}
                      className="btn-primary hm-action min-h-[52px] w-full text-base font-extrabold touch-manipulation active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                    >
                      {submitting ? <LoaderCircle size={18} className="animate-spin" /> : <Send size={18} />}
                      {submitting
                        ? 'Saving evaluation…'
                        : isOnline
                          ? 'Submit score →'
                          : 'Save offline & scan next →'}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* MENTOR CHECK-IN CARD */
              <div className="space-y-4">
                <div className="panel p-4">
                  <p className="label">Progress · Round {activeRound.roundNumber}</p>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {CHECKPOINT_OPTIONS.map((opt) => {
                      const selected = checkpointStatus === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          disabled={!isRoundEditable || submitting || dictating}
                          aria-pressed={selected} onClick={() => setCheckpointStatus(opt.value)}
                          className={`rounded-control border p-3 text-left transition-colors ${
                            selected ? opt.activeCls : 'border-outline bg-surface text-muted hover:text-ink'
                          }`}
                        >
                          <p className="text-sm font-bold">{opt.label}</p>
                          <p className="mt-0.5 text-[11px] opacity-80">{opt.desc}</p>
                        </button>
                      );
                    })}
                  </div>

                  <label className="mt-4 block">
                    <span className="label flex items-center justify-between gap-2"><span>Mentorship Notes</span><DictationButton key={`mentor:${selectedTeam.id}:${activeRound.roundNumber}`} value={mentorNote} onChange={setMentorNote} onBusyChange={setDictating} disabled={!isRoundEditable || submitting} /></span>
                    <textarea
                      rows={4}
                      maxLength={5000}
                      disabled={!isRoundEditable || submitting || dictating}
                      value={mentorNote}
                      onChange={(e) => setMentorNote(e.target.value)}
                      placeholder="What did you review, what risks exist, and how is the team progressing?"
                      className="text-sm"
                    />
                  </label>

                  <div className="mt-4">
                    <span className="label">Actionable Suggestions</span>
                    <div className="flex gap-2">
                      <input
                        value={suggestionDraft}
                        disabled={!isRoundEditable || submitting || suggestions.length >= 20}
                        onChange={(e) => setSuggestionDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && suggestionDraft.trim()) {
                            e.preventDefault();
                            setSuggestions((curr) => [...curr, suggestionDraft.trim()]);
                            setSuggestionDraft('');
                          }
                        }}
                        placeholder="Add a concrete next step and press Add…"
                        className="flex-1 py-2.5 text-sm"
                      />
                      <button
                        type="button"
                        disabled={!isRoundEditable || !suggestionDraft.trim() || suggestions.length >= 20}
                        onClick={() => {
                          setSuggestions((curr) => [...curr, suggestionDraft.trim()]);
                          setSuggestionDraft('');
                        }}
                        className="btn min-h-10 px-3"
                      >
                        <Plus size={16} />
                        Add
                      </button>
                    </div>

                    {suggestions.length > 0 && (
                      <ul className="mt-3 space-y-2">
                        {suggestions.map((s, idx) => (
                          <li
                            key={idx}
                            className="flex items-center justify-between gap-2 rounded-lg border border-outline bg-surface px-3 py-2 text-xs"
                          >
                            <span>{s}</span>
                            <button
                              type="button"
                              title="Remove suggestion" aria-label="Remove suggestion"
                              onClick={() => setSuggestions((curr) => curr.filter((_, i) => i !== idx))}
                              className="text-muted hover:text-rose"
                            >
                              <X size={14} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                <div className="fixed inset-x-0 bottom-0 z-30 border-t-2 border-[#111111] bg-[#FAF9F5] px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                  <div className="mx-auto max-w-3xl">
                    <button
                      type="button"
                      disabled={!isRoundEditable || submitting || dictating}
                      onClick={() => { void submitMentorNote(); }}
                      className="btn-primary hm-action min-h-[52px] w-full text-base font-extrabold touch-manipulation active:translate-x-[2px] active:translate-y-[2px] active:shadow-none"
                    >
                      {submitting ? <LoaderCircle size={18} className="animate-spin" /> : <MessageSquarePlus size={18} />}
                      {submitting
                        ? 'Saving Check-In…'
                        : isOnline
                          ? 'Submit check-in →'
                          : 'Save check-in offline →'}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </section>
        ) : tab === 'finder' ? (
          /* TEAM FINDER TAB */
          <section className="space-y-4">
            <div className="panel space-y-3 p-4">
              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="btn-primary w-full py-3.5 text-sm"
              >
                <QrCode size={18} />
                Scan Table QR
              </button>

              <label className="relative block">
                <Search size={16} className="pointer-events-none absolute left-3.5 top-3 text-muted" />
                <input
                  aria-label="Search by Room, Table, or Team Name"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by Room / Table or Team Name"
                  className="pl-10"
                />
              </label>
            </div>

            <div className="space-y-2.5">
              {filteredTeams.length === 0 ? (
                <div className="panel p-8 text-center text-sm text-muted">
                  No teams matched your search.
                </div>
              ) : (
                filteredTeams.map((team) => {
                  const roundEval = roundEvaluations.get(team.id);
                  const hasQueuedOffline = !isMentor && queuedEvalKeys.has(`${team.id}:${selectedRoundNum}`);
                  const teamMentorNotesCount = roundMentorCounts.get(team.id) ?? 0;

                  return (
                    <div
                      key={team.id}
                      className="panel relative flex w-full items-center justify-between gap-4 p-4 text-left transition-colors hover:border-outline-strong hover:bg-raised"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded border border-outline bg-raised px-2 py-0.5 font-mono text-xs font-medium text-[#111111]">
                            <MapPin size={11} />
                            {team.tableNumber}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openTeamForScoring(team)}
                          className="mt-2 block max-w-full truncate text-left text-base font-semibold text-[#111111] after:absolute after:inset-0 after:rounded-[inherit]"
                        >
                          {team.name}
                        </button>
                        <TeamDetails team={team} />
                      </div>

                      <div className="shrink-0 text-right">
                        {!isMentor ? (
                          hasQueuedOffline ? (
                            <span className="pill border-[#111111] bg-[#fff2d5] font-mono text-xs text-[#803600]">
                              <UploadCloud size={12} />
                              {syncingOutbox ? 'Syncing...' : 'Saved offline — queued'}
                            </span>
                          ) : roundEval ? (
                            <span className="pill border-emerald/35 bg-emerald-dim font-mono text-xs text-emerald-ink">
                              <CheckCircle2 size={12} />
                              Synced to server · {roundEval.scoreGiven !== null ? `${roundEval.scoreGiven.toFixed(1)}%` : 'Scored'}
                            </span>
                          ) : (
                            <span className="pill font-mono text-xs text-muted">Score →</span>
                          )
                        ) : teamMentorNotesCount > 0 ? (
                          <span className="pill border-[#111111] bg-elevated font-mono text-xs text-[#111111]">
                            <UserCheck size={12} />
                            {teamMentorNotesCount} logged
                          </span>
                        ) : (
                          <span className="pill font-mono text-xs text-muted">Check in →</span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        ) : (
          /* MY CHECKLIST TAB */
          <section className="space-y-3">
            {outbox.length > 0 && (
              <div className="panel border-outline-strong bg-raised p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#111111]">
                      Pending Offline Queue ({outbox.length})
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Stored on this device. Auto-syncs when your connection restores.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={syncingOutbox || !isOnline}
                    onClick={() => { void flushOutbox(session, false); }}
                    className="btn text-xs"
                  >
                    {syncingOutbox ? <LoaderCircle size={13} className="animate-spin" /> : <UploadCloud size={13} />}
                    Sync Now
                  </button>
                </div>
                <ul className="mt-3 space-y-2">
                  {outbox.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-outline bg-card px-3 py-2 text-xs"
                    >
                      <span className="truncate font-semibold text-[#111111]">
                        {item.teamName} ({item.tableNumber}) • R{item.roundNumber}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] text-secondary">
                        {(item.authVersion??0)!==(session.staff.authVersion??0)?'Held for review':failedIds.includes(item.id) ? 'Sync failed — retry' : syncingOutbox ? 'Syncing...' : 'Saved offline — queued'}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {!isMentor ? (
              myEvaluations.length === 0 ? (
                <div className="panel p-10 text-center">
                  <ClipboardCheck className="mx-auto mb-3 text-[#111111]" size={30} />
                  <h2 className="text-lg font-semibold text-[#111111]">No teams scored yet</h2>
                  <p className="mt-2 text-sm text-muted">
                    Scan a table QR or pick a team to submit your first evaluation.
                  </p><button className="btn-primary mt-4" onClick={()=>setTab('finder')}>Find a team</button>
                </div>
              ) : (
                myEvaluations.map((ev) => {
                  const team = teamMap.get(ev.teamId);
                  const canEdit =
                    bundle?.hackathon.status === 'live' && !bundle.hackathon.roundClosed &&
                    ev.roundNumber === bundle.hackathon.activeRound;
                  return (
                    <article key={ev.id} className="panel p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-sm font-semibold text-[#111111]">
                              #{ev.serialNumber}
                            </span>
                            {(ev.tableNumber ?? team?.tableNumber) && (
                              <span className="rounded border border-outline bg-raised px-2 py-0.5 font-mono text-xs text-[#111111]">
                                {ev.tableNumber ?? team?.tableNumber}
                              </span>
                            )}
                            <span className="rounded border border-outline bg-elevated px-2 py-0.5 font-mono text-[11px] text-secondary">
                              Round {ev.roundNumber}
                            </span>
                          </div>
                          <h3 className="mt-2 font-semibold text-[#111111]">{ev.teamName ?? team?.name ?? 'Team'}</h3>
                        </div>

                        <div className="text-right">
                          <p className="tabular-num font-mono text-xl font-semibold text-emerald-ink">
                            {ev.scoreGiven !== null ? `${ev.scoreGiven.toFixed(1)}%` : '—'}
                          </p>
                          <p className="text-[11px] text-muted">
                            {new Date(ev.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>

                      {ev.quickTags.length > 0 && (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {ev.quickTags.map((tag) => (
                            <span key={tag} className="rounded-full border border-outline bg-raised px-2.5 py-0.5 text-[11px] text-secondary">
                              {tag}
                            </span>
                          ))}
                        </div>
                      )}

                      {ev.rawComment && (
                        <p className="mt-2 text-xs leading-5 text-muted">“{ev.rawComment}”</p>
                      )}

                      {ev.voiceAudioUrl && (
                        <p className="mt-2 inline-flex items-center gap-1.5 font-mono text-[11px] text-emerald-ink">
                          <Volume2 size={12} />
                          Voice note attached
                        </p>
                      )}

                      {team && (
                        <div className="mt-3 flex justify-end border-t border-outline pt-3">
                          <button
                            type="button"
                            onClick={() => openTeamForScoring(team, ev.roundNumber)}
                            className="btn min-h-9 px-3 py-1.5 text-xs"
                          >
                            <SlidersHorizontal size={13} />
                            {canEdit ? 'Edit Score' : 'View Score'}
                          </button>
                        </div>
                      )}
                    </article>
                  );
                })
              )
            ) : myNotes.length === 0 ? (
              <div className="panel p-10 text-center">
                <UserCheck className="mx-auto mb-3 text-[#111111]" size={30} />
                <h2 className="text-lg font-semibold text-[#111111]">No mentor check-ins yet</h2>
                <p className="mt-2 text-sm text-muted">
                  Scan a table QR or choose a team to log your first mentorship check-in.
                </p><button className="btn-primary mt-4" onClick={()=>setTab('finder')}>Find a team</button>
              </div>
            ) : (
              myNotes.map((mn, index) => {
                const team = teamMap.get(mn.teamId);
                const statusInfo = CHECKPOINT_OPTIONS.find((o) => o.value === mn.checkpointStatus)!;
                return (
                  <article key={mn._id} className="panel p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-sm font-semibold text-[#111111]">#{index + 1}</span>
                          {team && (
                            <span className="rounded border border-outline bg-raised px-2 py-0.5 font-mono text-xs text-[#111111]">
                              {team.tableNumber}
                            </span>
                          )}
                          <span className="rounded border border-outline bg-elevated px-2 py-0.5 font-mono text-[11px] text-secondary">
                            Round {mn.roundNumber}
                          </span>
                        </div>
                        <h3 className="mt-2 font-semibold text-[#111111]">{team?.name ?? 'Team'}</h3>
                      </div>
                      <span className={`pill border text-[11px] font-semibold ${statusInfo.activeCls}`}>
                        {statusInfo.label}
                      </span>
                    </div>

                    {mn.note && <p className="mt-3 text-xs leading-5 text-secondary">{mn.note}</p>}
                    {mn.suggestions.length > 0 && (
                      <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-muted">
                        {mn.suggestions.map((s, idx) => (
                          <li key={idx}>{s}</li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-3 flex items-center justify-between border-t border-outline pt-3">
                      <span className="font-mono text-[10px] text-muted">
                        {new Date(mn.createdAt).toLocaleString()}
                      </span>
                      {team && (
                        <button
                          type="button"
                          onClick={() => openTeamForScoring(team, mn.roundNumber)}
                          className="btn min-h-8 px-3 py-1 text-xs"
                        >
                          Log Follow-up
                        </button>
                      )}
                    </div>
                  </article>
                );
              })
            )}
          </section>
        )}
      </main>

      {bundle && (
        <QrScannerModal
          open={scannerOpen}
          hackathonId={bundle.hackathon.id}
          teams={bundle.teams}
          onClose={() => setScannerOpen(false)}
          onDetected={(team) => {
            setScannerOpen(false);
            openTeamForScoring(team);
          }}
        />
      )}
    </div>
  );
}

export default function JudgeWorkspacePage() {
  return (
    <Suspense
      fallback={<HackMateLoader variant="fullscreen" statusText="LOADING STAFF WORKSPACE..." />}
    >
      <JudgeWorkspaceContent />
    </Suspense>
  );
}
