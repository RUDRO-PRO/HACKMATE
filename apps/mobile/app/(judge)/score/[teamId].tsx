import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import Slider from '@react-native-community/slider';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  CloudCheck,
  ExternalLink,
  MapPin,
  MessageSquarePlus,
  Mic,
  Plus,
  Users,
  X,
} from 'lucide-react-native';
import { NEGATIVE_CHIPS, POSITIVE_CHIPS } from '@hackmate/shared/constants';
import {
  mentorNoteSchema,
  request,
  scopeOf,
  useSession,
  type CheckpointStatus,
} from '../../../src/lib/api';
import {
  getBundleRounds,
  saveEvaluation,
  useOfflineData,
  type EvaluationDraft,
} from '../../../src/lib/offlineDb';
import { refreshHistory, syncNow } from '../../../src/lib/syncEngine';

const CHECKPOINT_OPTIONS: { value: CheckpointStatus; label: string; desc: string; bg: string; fg: string }[] = [
  { value: 'on_track', label: 'On Track', desc: 'Progressing well', bg: '#002113', fg: '#4EDEA3' },
  { value: 'needs_help', label: 'Needs Help', desc: 'Needs guidance', bg: '#2A1700', fg: '#F59E0B' },
  { value: 'blocked', label: 'Blocked', desc: 'Urgent blocker', bg: '#410004', fg: '#FFB3AD' },
];

export default function ScoringSheet() {
  const params = useLocalSearchParams<{ teamId: string; roundNumber?: string }>();
  const teamId = typeof params.teamId === 'string' ? params.teamId : '';
  const session = useSession();
  const scope = session ? scopeOf(session) : '';
  const cache = useOfflineData(scope);
  const bundle = cache.data?.bundle;
  const team = bundle?.teams.find((candidate) => candidate.id === teamId);
  const isMentor = session?.role === 'mentor';

  const rounds = useMemo(() => (bundle ? getBundleRounds(bundle) : []), [bundle]);
  const initialRoundNum = Number(params.roundNumber) || bundle?.hackathon.activeRound || 1;
  const [selectedRound, setSelectedRound] = useState<number>(initialRoundNum);

  useEffect(() => {
    if (bundle) {
      const requested = Number(params.roundNumber);
      setSelectedRound(Number.isInteger(requested) && requested >= 1 ? requested : bundle.hackathon.activeRound || 1);
    }
  }, [bundle?.hackathon.id, params.roundNumber]);

  const roundObj = useMemo(
    () => rounds.find((r) => r.roundNumber === selectedRound) ?? rounds[0] ?? null,
    [rounds, selectedRound],
  );

  // Judge scoring state
  const [scores, setScores] = useState<Record<string, number | null>>({});
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [showComment, setShowComment] = useState(false);
  const [voiceUri, setVoiceUri] = useState<string | null>(null);
  const [voiceUrl, setVoiceUrl] = useState('');
  const [recording, setRecording] = useState(false);
  const [audioBusy, setAudioBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);

  // Mentor check-in state
  const [checkpointStatus, setCheckpointStatus] = useState<CheckpointStatus>('on_track');
  const [mentorNote, setMentorNote] = useState('');
  const [suggestionDraft, setSuggestionDraft] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);

  const [saving, setSaving] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hydrated = useRef('');
  const saveLock = useRef(false);
  const mounted = useRef(true);
  const held = useRef(false);
  const preparing = useRef(false);
  const recorder = useRef<Audio.Recording | null>(null);
  const stopping = useRef<Promise<void> | null>(null);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const lastHaptic = useRef(0);

  const editable =
    bundle?.hackathon.status === 'live' &&
    Boolean(roundObj && roundObj.roundNumber === (bundle.hackathon.activeRound || 1));

  // Hydrate judge scores per (scope, teamId, roundNumber) from SQLite outbox or cached server history
  useEffect(() => {
    if (!bundle || !roundObj || !cache.data || isMentor) return;
    const key = `${scope}/${teamId}/r${roundObj.roundNumber}`;
    if (hydrated.current === key) return;

    const queueRow = cache.data.evaluations.find(
      (entry) => entry.team_id === teamId && entry.round_number === roundObj.roundNumber,
    );
    const localDraft = queueRow ? (JSON.parse(queueRow.payload) as EvaluationDraft) : null;
    const serverEval = cache.data.myEvaluations.find(
      (entry) => entry.teamId === teamId && entry.roundNumber === roundObj.roundNumber,
    );

    const sourceScores = localDraft?.scores ?? serverEval?.scores ?? null;
    const nextScores: Record<string, number | null> = {};
    for (const item of roundObj.criteria) {
      if (sourceScores) {
        const val = sourceScores[item.id];
        nextScores[item.id] =
          typeof val === 'number' ? Math.min(item.maxScore, Math.max(0, val)) : null;
      } else {
        nextScores[item.id] = 0;
      }
    }

    setScores(nextScores);
    const nextTags = localDraft?.quickTags ?? serverEval?.quickTags ?? [];
    const nextComment = localDraft?.rawComment ?? serverEval?.rawComment ?? '';
    setTags(nextTags);
    setComment(nextComment);
    setShowComment(Boolean(nextComment));
    setVoiceUri(queueRow?.local_voice_uri ?? null);
    setVoiceUrl(queueRow?.uploaded_audio_url ?? localDraft?.voiceAudioUrl ?? serverEval?.voiceAudioUrl ?? '');
    setError(queueRow?.last_error ?? null);
    hydrated.current = key;
  }, [bundle, roundObj, cache.data, scope, teamId, isMentor]);

  const stopRecording = useCallback((): Promise<void> => {
    held.current = false;
    if (stopping.current) return stopping.current;
    const current = recorder.current;
    if (!current) return Promise.resolve();
    recorder.current = null;
    if (limit.current) {
      clearTimeout(limit.current);
      limit.current = null;
    }
    if (mounted.current) {
      setRecording(false);
      setAudioBusy(true);
    }
    stopping.current = (async () => {
      try {
        await current.stopAndUnloadAsync();
        const uri = current.getURI();
        if (!uri || !FileSystem.documentDirectory) throw new Error('No recording was captured. Hold a little longer.');
        const directory = `${FileSystem.documentDirectory}voice-notes/`;
        await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
        const target = `${directory}${teamId}-${Date.now()}.m4a`;
        await FileSystem.copyAsync({ from: uri, to: target });
        if (mounted.current) {
          setVoiceUri(target);
          setVoiceUrl('');
        }
      } catch (reason) {
        if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not save voice note');
      } finally {
        await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => undefined);
        if (mounted.current) setAudioBusy(false);
        stopping.current = null;
      }
    })();
    return stopping.current;
  }, [teamId]);
  stopRef.current = stopRecording;

  useEffect(() => {
    mounted.current = true;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next !== 'active') {
        held.current = false;
        void stopRef.current();
      }
    });
    return () => {
      mounted.current = false;
      held.current = false;
      subscription.remove();
      void stopRef.current();
    };
  }, []);

  const startRecording = async (): Promise<void> => {
    if (preparing.current || recorder.current || stopping.current || !editable || isMentor) return;
    held.current = true;
    preparing.current = true;
    setAudioBusy(true);
    setError(null);
    let created: Audio.Recording | null = null;
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) throw new Error('Microphone permission is required for voice notes');
      if (!held.current || !mounted.current) return;
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      created = new Audio.Recording();
      await created.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      if (!held.current || !mounted.current) {
        await created.stopAndUnloadAsync().catch(() => undefined);
        return;
      }
      recorder.current = created;
      created.setProgressUpdateInterval(100);
      created.setOnRecordingStatusUpdate((status) => {
        if (mounted.current) setSeconds(Math.min(30, Math.floor(status.durationMillis / 1000)));
        if (status.durationMillis >= 30_000) void stopRef.current();
      });
      await created.startAsync();
      if (!held.current || !mounted.current) {
        await stopRef.current();
        return;
      }
      setRecording(true);
      setSeconds(0);
      limit.current = setTimeout(() => { void stopRef.current(); }, 30_000);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => undefined);
    } catch (reason) {
      if (recorder.current === created) recorder.current = null;
      await created?.stopAndUnloadAsync().catch(() => undefined);
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Could not start recording');
    } finally {
      preparing.current = false;
      if (!recorder.current) await Audio.setAudioModeAsync({ allowsRecordingIOS: false }).catch(() => undefined);
      if (mounted.current && !stopping.current) setAudioBusy(false);
    }
  };

  const scoreStats = useMemo(() => {
    if (!roundObj) return { scoredCount: 0, earned: 0, max: 0, pct: null as number | null };
    let earned = 0;
    let max = 0;
    let scoredCount = 0;
    for (const item of roundObj.criteria) {
      const val = scores[item.id];
      if (typeof val === 'number' && Number.isFinite(val)) {
        scoredCount++;
        earned += val;
        max += item.maxScore;
      }
    }
    return {
      scoredCount,
      earned,
      max,
      pct: max > 0 ? (earned / max) * 100 : null,
    };
  }, [roundObj, scores]);

  const saveJudgeScore = async (): Promise<void> => {
    if (saveLock.current || !team || !bundle || !roundObj || !session || !editable || recording || audioBusy) return;
    if (scoreStats.scoredCount === 0) {
      setError('Score at least one criterion before saving.');
      return;
    }
    for (const item of roundObj.criteria) {
      const val = scores[item.id];
      if (val !== null && val !== undefined && (!Number.isFinite(val) || val < 0 || val > item.maxScore)) {
        setError(`Check score for ${item.name}`);
        return;
      }
    }

    saveLock.current = true;
    setSaving(true);
    setError(null);
    try {
      await saveEvaluation(
        scope,
        {
          teamId,
          roundNumber: roundObj.roundNumber,
          scores,
          quickTags: tags,
          rawComment: comment.trim(),
          voiceAudioUrl: voiceUrl,
        },
        voiceUri,
      );
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      void syncNow();
      router.replace('/(judge)/home');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not save this score on your device');
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  };

  const saveMentorCheckIn = async (): Promise<void> => {
    if (saveLock.current || !team || !bundle || !roundObj || !session || !editable) return;
    const pendingSuggestions = suggestionDraft.trim()
      ? [...suggestions, suggestionDraft.trim()]
      : suggestions;

    saveLock.current = true;
    setSaving(true);
    setColdStart(false);
    setError(null);
    try {
      await request('/api/judge/mentor-notes', mentorNoteSchema, {
        session,
        timeout: 90_000,
        onColdStart: () => setColdStart(true),
        body: {
          teamId,
          roundNumber: roundObj.roundNumber,
          checkpointStatus,
          note: mentorNote.trim(),
          suggestions: pendingSuggestions,
        },
      });
      await refreshHistory(session).catch(() => undefined);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      router.replace('/(judge)/home');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not submit mentor check-in');
    } finally {
      saveLock.current = false;
      setSaving(false);
      setColdStart(false);
    }
  };

  const toggleTag = (tag: string): void => {
    setTags((current) => (current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag]));
    void Haptics.selectionAsync().catch(() => undefined);
  };

  if (cache.isPending) {
    return (
      <SafeAreaView className="flex-1 items-center justify-center bg-surface">
        <ActivityIndicator color="#F59E0B" />
      </SafeAreaView>
    );
  }

  if (!team || !bundle || !roundObj) {
    return (
      <SafeAreaView className="flex-1 justify-center gap-5 bg-surface px-6">
        <Text className="font-title text-xl text-ink">Table unavailable offline</Text>
        <Text className="font-body text-muted">
          {cache.error?.message ?? 'Download your event from Home, then select a table.'}
        </Text>
        <Pressable onPress={() => router.replace('/(judge)/home')} className="rounded-control bg-amber p-4">
          <Text className="text-center font-label text-surface">Back to tables</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  const { githubUrl, liveUrl } = team;
  return (
    <SafeAreaView className="flex-1 bg-surface">
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Header Bar */}
        <View className="flex-row items-center gap-3 border-b border-outline px-4 py-3">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to tables"
            disabled={recording || audioBusy || saving}
            onPress={() => router.replace('/(judge)/home')}
            className="h-9 w-9 items-center justify-center rounded-full border border-outline bg-card"
          >
            <ArrowLeft color="#F4F4F5" size={18} />
          </Pressable>
          <View className="flex-1 gap-0.5">
            <View className="flex-row items-center gap-1.5">
              <MapPin size={11} color="#F59E0B" />
              <Text numberOfLines={1} className="font-mono text-[11px] text-amber">
                {team.tableNumber}
              </Text>
            </View>
            <Text numberOfLines={1} className="font-title text-base text-ink">
              {team.name}
            </Text>
            <Text numberOfLines={1} className="font-mono text-[9px] text-muted">
              {team.teamCode}
            </Text>
          </View>

          {!isMentor ? (
            <View accessibilityLiveRegion="polite" className="items-end rounded-control border border-amber bg-card px-3 py-2">
              <Text className="font-label text-[10px] text-muted">SCORE</Text>
              <Text className="font-mono text-lg text-amber">
                {scoreStats.pct !== null ? `${scoreStats.pct.toFixed(1)}%` : '—'}
              </Text>
            </View>
          ) : (
            <View className="rounded-control border border-sky-400/50 bg-card px-3 py-2">
              <Text className="font-mono text-[10px]" style={{ color: '#38BDF8' }}>
                MENTOR
              </Text>
              <Text className="font-label text-xs text-ink">Check-In</Text>
            </View>
          )}
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 28 }}>
          {/* Round Selector */}
          {rounds.length > 1 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {rounds.map((r) => {
                const active = r.roundNumber === roundObj.roundNumber;
                return (
                  <Pressable
                    key={r.roundNumber}
                    disabled={saving || recording}
                    onPress={() => setSelectedRound(r.roundNumber)}
                    className={`rounded-control border px-3 py-2 ${
                      active
                        ? isMentor
                          ? 'border-sky-400 bg-sky-400'
                          : 'border-amber bg-amber'
                        : 'border-outline bg-card'
                    }`}
                  >
                    <Text className={`font-label text-xs ${active ? 'text-surface' : 'text-muted'}`}>
                      R{r.roundNumber}: {r.name}
                      {r.isActive ? ' • Active' : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}

          {!editable && (
            <Text className="font-label text-sm text-amber">
              {bundle.hackathon.status === 'published'
                ? 'Results are published. Submissions are closed.'
                : bundle.hackathon.status === 'draft'
                  ? 'Judging has not opened yet.'
                  : `Viewing Round ${roundObj.roundNumber} (read-only). Switch to Active Round ${bundle.hackathon.activeRound} to submit.`}
            </Text>
          )}

          {/* Optional Uploaded Team Details (Strict CSV Rendering) */}
          {(Boolean(team.problemStatement) ||
            Boolean(team.projectTitle) ||
            Boolean(team.track) ||
            Boolean(team.leaderName) ||
            Boolean(team.members?.length) ||
            Boolean(githubUrl) ||
            Boolean(liveUrl)) && (
            <View className="gap-2.5 rounded-card border border-outline bg-card p-4">
              {(Boolean(team.projectTitle) || Boolean(team.track)) && (
                <View className="flex-row flex-wrap items-center justify-between gap-2">
                  {Boolean(team.projectTitle) && (
                    <Text className="flex-1 font-title text-sm text-ink">{team.projectTitle}</Text>
                  )}
                  {Boolean(team.track) && (
                    <Text className="rounded bg-raised px-2 py-0.5 font-mono text-[10px] text-muted">
                      {team.track}
                    </Text>
                  )}
                </View>
              )}

              {!!team.problemStatement && (
                <Text className="font-body text-xs text-muted">
                  <Text className="font-label">Problem Statement </Text>{team.problemStatement}
                </Text>
              )}
              {Boolean(team.leaderName) && (
                <Text className="font-body text-xs text-muted">Lead: {team.leaderName}</Text>
              )}

              {!!team.members?.length && (
                <View className="flex-row items-center gap-2">
                  <Users size={13} color="#F59E0B" />
                  <Text className="flex-1 font-body text-xs text-muted">{team.members.join(', ')}</Text>
                </View>
              )}

              {(!!githubUrl || !!liveUrl) && (
                <View className="flex-row flex-wrap gap-2 pt-1">
                  {!!githubUrl && (
                    <Pressable
                      onPress={() => { void Linking.openURL(githubUrl); }}
                      className="flex-row items-center gap-1.5 rounded-control border border-outline bg-raised px-3 py-2"
                    >
                      <Text className="font-label text-xs" style={{ color: '#38BDF8' }}>
                        GitHub Repo
                      </Text>
                      <ExternalLink size={12} color="#38BDF8" />
                    </Pressable>
                  )}
                  {!!liveUrl && (
                    <Pressable
                      onPress={() => { void Linking.openURL(liveUrl); }}
                      className="flex-row items-center gap-1.5 rounded-control border border-outline bg-raised px-3 py-2"
                    >
                      <Text className="font-label text-xs text-emerald">Live Demo</Text>
                      <ExternalLink size={12} color="#10B981" />
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          )}

          {!isMentor ? (
            /* JUDGE SCORING CONTROLS */
            <>
              <View className="gap-3">
                {roundObj.criteria.map((item) => {
                  const val = scores[item.id];
                  const skipped = val === null || val === undefined;
                  return (
                    <View
                      key={item.id}
                      className={`gap-3 rounded-card border border-outline bg-card p-4 ${skipped ? 'opacity-60' : ''}`}
                    >
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="flex-1 font-title text-base text-ink">{item.name}</Text>
                        <Text className="font-mono text-sm text-amber">
                          {skipped ? 'Skipped' : `${val} / ${item.maxScore}`}
                        </Text>
                        <Pressable
                          disabled={!editable || saving}
                          onPress={() =>
                            setScores((curr) => ({
                              ...curr,
                              [item.id]: skipped ? 0 : null,
                            }))
                          }
                          className={`rounded-lg border px-2.5 py-1.5 ${
                            skipped ? 'border-amber bg-amber/15' : 'border-outline bg-raised'
                          }`}
                        >
                          <Text className={`font-label text-[11px] ${skipped ? 'text-amber' : 'text-muted'}`}>
                            {skipped ? 'Skipped' : 'Skip'}
                          </Text>
                        </Pressable>
                      </View>

                      {!skipped ? (
                        <Slider
                          accessibilityLabel={`${item.name} score`}
                          accessibilityValue={{ min: 0, max: item.maxScore, now: val }}
                          disabled={!editable || saving}
                          value={val}
                          minimumValue={0}
                          maximumValue={item.maxScore}
                          step={Number.isInteger(item.maxScore) ? 1 : 0.01}
                          minimumTrackTintColor="#F59E0B"
                          maximumTrackTintColor="#1C1B1D"
                          thumbTintColor="#F59E0B"
                          style={{ width: '100%', height: 32 }}
                          onValueChange={(value) => {
                            const next = Math.min(item.maxScore, Number(value.toFixed(2)));
                            setScores((current) => ({ ...current, [item.id]: next }));
                            if (Date.now() - lastHaptic.current > 65) {
                              lastHaptic.current = Date.now();
                              void Haptics.selectionAsync().catch(() => undefined);
                            }
                          }}
                        />
                      ) : (
                        <Text className="font-body text-xs text-muted">
                          Omitted from your submission (will not count as 0).
                        </Text>
                      )}
                    </View>
                  );
                })}
              </View>

              <View className="gap-3">
                <Text className="font-label text-xs text-muted">QUICK FEEDBACK CHIPS</Text>
                <View className="flex-row flex-wrap gap-2">
                  {[...POSITIVE_CHIPS, ...NEGATIVE_CHIPS].map((tag) => {
                    const selected = tags.includes(tag);
                    const positive = (POSITIVE_CHIPS as readonly string[]).includes(tag);
                    return (
                      <Pressable
                        key={tag}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: selected, disabled: !editable }}
                        disabled={!editable || saving}
                        onPress={() => toggleTag(tag)}
                        className={`min-h-10 flex-row items-center gap-2 rounded-full border px-3 py-2 ${
                          selected
                            ? positive
                              ? 'border-emerald bg-emerald-dim'
                              : 'border-rose bg-rose-dim'
                            : 'border-outline bg-card'
                        }`}
                      >
                        {selected &&
                          (positive ? (
                            <CheckCircle2 size={14} color="#4EDEA3" />
                          ) : (
                            <CircleAlert size={14} color="#FFB3AD" />
                          ))}
                        <Text
                          className={`font-label text-xs ${
                            selected ? (positive ? 'text-emerald-ink' : 'text-rose-ink') : 'text-muted'
                          }`}
                        >
                          {tag}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              <View className="gap-3">
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    recording ? 'Release to save voice note' : 'Hold to record a voice note, maximum 30 seconds'
                  }
                  disabled={!editable || saving}
                  onPressIn={() => { void startRecording(); }}
                  onPressOut={() => {
                    held.current = false;
                    if (!preparing.current) void stopRecording();
                  }}
                  className={`min-h-16 flex-row items-center justify-between gap-3 rounded-card border bg-card p-4 ${
                    recording ? 'border-rose' : 'border-outline'
                  }`}
                >
                  <View
                    className={`h-9 w-9 items-center justify-center rounded-full ${
                      recording ? 'bg-rose' : 'bg-raised'
                    }`}
                  >
                    <Mic size={20} color={recording ? '#09090B' : '#F59E0B'} />
                  </View>
                  <Text className="flex-1 font-label text-xs text-ink">
                    {recording
                      ? `Recording… 0:${String(seconds).padStart(2, '0')} / 0:30`
                      : audioBusy
                        ? 'Preparing voice note…'
                        : voiceUri || voiceUrl
                          ? 'Hold to replace voice note'
                          : 'Hold to record 30s feedback'}
                  </Text>
                </Pressable>

                {(voiceUri || voiceUrl) && (
                  <View className="flex-row items-center justify-between px-2">
                    <Text className="font-label text-xs text-emerald">Voice note attached</Text>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Remove voice note"
                      disabled={recording || audioBusy || !editable}
                      onPress={() => {
                        setVoiceUri(null);
                        setVoiceUrl('');
                      }}
                      className="p-2"
                    >
                      <X size={18} color="#A1A1AA" />
                    </Pressable>
                  </View>
                )}

                <View className="rounded-card border border-outline bg-card p-4">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showComment }}
                    onPress={() => setShowComment((value) => !value)}
                    className="min-h-8 flex-row items-center justify-between"
                  >
                    <Text className="font-label text-xs text-muted">Add optional text comment</Text>
                    <ChevronDown size={18} color="#A1A1AA" />
                  </Pressable>
                  {showComment && (
                    <TextInput
                      accessibilityLabel="Optional feedback comment"
                      value={comment}
                      editable={editable && !saving}
                      onChangeText={setComment}
                      multiline
                      maxLength={5000}
                      placeholder="Short note for the team"
                      placeholderTextColor="#71717A"
                      textAlignVertical="top"
                      className="mt-3 min-h-24 rounded-control border border-outline bg-raised p-3 font-body text-sm text-ink"
                    />
                  )}
                </View>
              </View>
            </>
          ) : (
            /* MENTOR CHECK-IN CONTROLS */
            <View className="gap-4">
              <View className="gap-3 rounded-card border border-outline bg-card p-4">
                <Text className="font-label text-xs text-muted">CHECKPOINT STATUS (ROUND {roundObj.roundNumber})</Text>
                <View className="gap-2">
                  {CHECKPOINT_OPTIONS.map((opt) => {
                    const selected = checkpointStatus === opt.value;
                    return (
                      <Pressable
                        key={opt.value}
                        disabled={!editable || saving}
                        onPress={() => setCheckpointStatus(opt.value)}
                        className="rounded-control border p-3.5"
                        style={{
                          backgroundColor: selected ? opt.bg : '#1C1B1D',
                          borderColor: selected ? opt.fg : '#252529',
                        }}
                      >
                        <Text className="font-title text-sm" style={{ color: selected ? opt.fg : '#F4F4F5' }}>
                          {opt.label}
                        </Text>
                        <Text className="mt-0.5 font-body text-xs text-muted">{opt.desc}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text className="mt-2 font-label text-xs text-muted">MENTORSHIP NOTE</Text>
                <TextInput
                  accessibilityLabel="Mentorship note"
                  value={mentorNote}
                  editable={editable && !saving}
                  onChangeText={setMentorNote}
                  multiline
                  maxLength={5000}
                  placeholder="Observations, risks, or guidance"
                  placeholderTextColor="#71717A"
                  textAlignVertical="top"
                  className="min-h-24 rounded-control border border-outline bg-raised p-3 font-body text-sm text-ink"
                />

                <Text className="mt-2 font-label text-xs text-muted">ACTIONABLE SUGGESTIONS</Text>
                <View className="flex-row gap-2">
                  <TextInput
                    accessibilityLabel="Suggestion"
                    value={suggestionDraft}
                    editable={editable && !saving && suggestions.length < 20}
                    onChangeText={setSuggestionDraft}
                    placeholder="Add next step"
                    placeholderTextColor="#71717A"
                    onSubmitEditing={() => {
                      if (suggestionDraft.trim()) {
                        setSuggestions((curr) => [...curr, suggestionDraft.trim()]);
                        setSuggestionDraft('');
                      }
                    }}
                    className="min-h-11 flex-1 rounded-control border border-outline bg-raised px-3 py-2 font-body text-sm text-ink"
                  />
                  <Pressable
                    disabled={!editable || !suggestionDraft.trim() || suggestions.length >= 20}
                    onPress={() => {
                      setSuggestions((curr) => [...curr, suggestionDraft.trim()]);
                      setSuggestionDraft('');
                    }}
                    className="items-center justify-center rounded-control border border-outline bg-raised px-3"
                  >
                    <Plus size={18} color="#38BDF8" />
                  </Pressable>
                </View>

                {suggestions.length > 0 && (
                  <View className="gap-2 pt-1">
                    {suggestions.map((s, idx) => (
                      <View
                        key={idx}
                        className="flex-row items-center justify-between gap-2 rounded-control border border-outline bg-surface px-3 py-2"
                      >
                        <Text className="flex-1 font-body text-xs text-ink">{s}</Text>
                        <Pressable onPress={() => setSuggestions((curr) => curr.filter((_, i) => i !== idx))}>
                          <X size={15} color="#A1A1AA" />
                        </Pressable>
                      </View>
                    ))}
                  </View>
                )}
              </View>

              {coldStart && saving && (
                <View className="flex-row items-center gap-3 rounded-control border border-amber/40 bg-card p-3">
                  <ActivityIndicator size="small" color="#F59E0B" />
                  <Text className="flex-1 font-body text-xs text-amber">
                    Waking up Render API server (may take up to 60s)…
                  </Text>
                </View>
              )}
            </View>
          )}

          {error && (
            <Text accessibilityRole="alert" className="font-body text-sm text-rose">
              {error}
            </Text>
          )}
        </ScrollView>

        {/* Bottom Submit Action */}
        <View className="border-t border-outline bg-surface p-4">
          {!isMentor ? (
            <>
              <Pressable
                accessibilityRole="button"
                disabled={saving || recording || audioBusy || !editable || scoreStats.scoredCount === 0}
                onPress={() => { void saveJudgeScore(); }}
                className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control bg-amber px-6 py-4 ${
                  saving || recording || audioBusy || !editable || scoreStats.scoredCount === 0
                    ? 'opacity-40'
                    : 'active:opacity-80'
                }`}
              >
                {saving ? <ActivityIndicator color="#09090B" /> : <CloudCheck color="#09090B" size={22} />}
                <Text className="font-label text-base text-surface">
                  {saving ? 'Saving on device…' : 'Save & Sync Score'}
                </Text>
              </Pressable>
              <Text className="mt-2 text-center font-body text-[10px] text-muted">
                Saved on this device first • Syncs automatically when connected
              </Text>
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={saving || !editable}
              onPress={() => { void saveMentorCheckIn(); }}
              className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control px-6 py-4 ${
                saving || !editable ? 'opacity-40' : 'active:opacity-80'
              }`}
              style={{ backgroundColor: '#38BDF8' }}
            >
              {saving ? <ActivityIndicator color="#09090B" /> : <MessageSquarePlus color="#09090B" size={22} />}
              <Text className="font-label text-base text-surface">
                {saving ? 'Submitting Check-In…' : 'Submit Mentor Check-In'}
              </Text>
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
