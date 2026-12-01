import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useLocalSearchParams } from 'expo-router';
import Slider from '@react-native-community/slider';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system/legacy';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, CheckCircle2, ChevronDown, CloudCheck, Mic, X, CircleAlert } from 'lucide-react-native';
import { POSITIVE_CHIPS, NEGATIVE_CHIPS } from '@hackmate/shared/constants';
import { scopeOf, useSession } from '../../../src/lib/api';
import { saveEvaluation, useOfflineData, type EvaluationDraft } from '../../../src/lib/offlineDb';
import { syncNow } from '../../../src/lib/syncEngine';

export default function ScoringSheet() {
  const params = useLocalSearchParams<{ teamId: string }>();
  const teamId = typeof params.teamId === 'string' ? params.teamId : '';
  const session = useSession();
  const scope = session ? scopeOf(session) : '';
  const cache = useOfflineData(scope);
  const bundle = cache.data?.bundle;
  const team = bundle?.teams.find((candidate) => candidate.id === teamId);
  const [scores, setScores] = useState<Record<string, number>>({});
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [showComment, setShowComment] = useState(false);
  const [voiceUri, setVoiceUri] = useState<string | null>(null);
  const [voiceUrl, setVoiceUrl] = useState('');
  const [recording, setRecording] = useState(false);
  const [audioBusy, setAudioBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [saving, setSaving] = useState(false);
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
  const editable = bundle?.hackathon.status === 'live';
  useEffect(() => {
    if (!bundle || !cache.data || hydrated.current === `${scope}/${teamId}`) return;
    const row = cache.data.evaluations.find((entry) => entry.team_id === teamId);
    const previous = row ? JSON.parse(row.payload) as EvaluationDraft : null;
    setScores(Object.fromEntries(bundle.hackathon.rubric.map((item) => [item.id, Math.min(item.maxScore, Math.max(0, previous?.scores[item.id] ?? 0))])));
    setTags(previous?.quickTags ?? []); setComment(previous?.rawComment ?? '');
    setShowComment(Boolean(previous?.rawComment)); setVoiceUri(row?.local_voice_uri ?? null);
    setVoiceUrl(row?.uploaded_audio_url ?? previous?.voiceAudioUrl ?? '');
    setError(row?.last_error ?? null);
    hydrated.current = `${scope}/${teamId}`;
  }, [bundle, cache.data, scope, teamId]);

  const stopRecording = useCallback((): Promise<void> => {
    held.current = false;
    if (stopping.current) return stopping.current;
    const current = recorder.current;
    if (!current) return Promise.resolve();
    recorder.current = null;
    if (limit.current) { clearTimeout(limit.current); limit.current = null; }
    if (mounted.current) { setRecording(false); setAudioBusy(true); }
    stopping.current = (async () => {
      try {
        await current.stopAndUnloadAsync();
        const uri = current.getURI();
        if (!uri || !FileSystem.documentDirectory) throw new Error('No recording was captured. Hold a little longer.');
        const directory = `${FileSystem.documentDirectory}voice-notes/`;
        await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
        const target = `${directory}${teamId}-${Date.now()}.m4a`;
        await FileSystem.copyAsync({ from: uri, to: target });
        if (mounted.current) { setVoiceUri(target); setVoiceUrl(''); }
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
    const subscription = AppState.addEventListener('change', (next) => { if (next !== 'active') { held.current = false; void stopRef.current(); } });
    return () => { mounted.current = false; held.current = false; subscription.remove(); void stopRef.current(); };
  }, []);

  const startRecording = async (): Promise<void> => {
    if (preparing.current || recorder.current || stopping.current || !editable) return;
    held.current = true; preparing.current = true; setAudioBusy(true); setError(null);
    let created: Audio.Recording | null = null;
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) throw new Error('Microphone permission is required for voice notes');
      if (!held.current || !mounted.current) return;
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      created = new Audio.Recording();
      await created.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
      if (!held.current || !mounted.current) { await created.stopAndUnloadAsync().catch(() => undefined); return; }
      recorder.current = created;
      created.setProgressUpdateInterval(100);
      created.setOnRecordingStatusUpdate((status) => {
        if (mounted.current) setSeconds(Math.min(30, Math.floor(status.durationMillis / 1000)));
        if (status.durationMillis >= 30_000) void stopRef.current();
      });
      await created.startAsync();
      if (!held.current || !mounted.current) { await stopRef.current(); return; }
      setRecording(true); setSeconds(0);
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

  const save = async (): Promise<void> => {
    if (saveLock.current || !team || !bundle || !session || !editable || recording || audioBusy) return;
    saveLock.current = true; setSaving(true); setError(null);
    try {
      if (bundle.hackathon.rubric.some((item) => !Number.isFinite(scores[item.id]) || scores[item.id]! < 0 || scores[item.id]! > item.maxScore)) throw new Error('Check each rubric score');
      await saveEvaluation(scope, { teamId, scores, quickTags: tags, rawComment: comment.trim(), voiceAudioUrl: voiceUrl }, voiceUri);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      void syncNow();
      router.replace('/(judge)/home');
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save this score on your device'); }
    finally { saveLock.current = false; setSaving(false); }
  };
  const total = Object.values(scores).reduce((sum, score) => sum + score, 0);
  const toggleTag = (tag: string): void => {
    setTags((current) => current.includes(tag) ? current.filter((value) => value !== tag) : [...current, tag]);
    void Haptics.selectionAsync().catch(() => undefined);
  };
  if (cache.isPending) return <SafeAreaView className="flex-1 items-center justify-center bg-surface"><ActivityIndicator color="#F59E0B" /></SafeAreaView>;
  if (!team || !bundle) return <SafeAreaView className="flex-1 justify-center gap-5 bg-surface px-6"><Text className="font-title text-xl text-ink">Table unavailable offline</Text><Text className="font-body text-muted">{cache.error?.message ?? 'Download your event from Home, then select a table.'}</Text><Pressable onPress={() => router.replace('/(judge)/home')} className="rounded-control bg-amber p-4"><Text className="text-center font-label text-surface">Back to tables</Text></Pressable></SafeAreaView>;
  return <SafeAreaView className="flex-1 bg-surface"><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <View className="flex-row items-center gap-3 border-b border-outline px-4 py-3">
      <Pressable accessibilityRole="button" accessibilityLabel="Back to tables" disabled={recording || audioBusy || saving} onPress={() => router.replace('/(judge)/home')} className="h-9 w-9 items-center justify-center rounded-full border border-outline bg-card"><ArrowLeft color="#F4F4F5" size={18} /></Pressable>
      <View className="flex-1 gap-1"><Text className="font-mono text-[10px] text-amber">TABLE #{String(team.tableNumber).padStart(2, '0')}</Text><Text numberOfLines={1} className="font-title text-base text-ink">{team.name}</Text><Text numberOfLines={1} className="font-mono text-[9px] text-muted">{team.teamCode}</Text></View>
      <View accessibilityLiveRegion="polite" className="items-end rounded-control border border-amber bg-card px-3 py-2"><Text className="font-label text-[10px] text-muted">TOTAL</Text><Text className="font-mono text-xl text-amber">{Number(total.toFixed(1))} / 100</Text></View>
    </View>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 20, paddingBottom: 24 }}>
      {!editable && <Text className="font-label text-sm text-amber">{bundle.hackathon.status === 'published' ? 'Results are published. Scoring is closed.' : 'Judging has not opened yet.'}</Text>}
      <View className="gap-3">{bundle.hackathon.rubric.map((item) => <View key={item.id} className="gap-3 rounded-card border border-outline bg-card p-4"><View className="flex-row items-center justify-between gap-3"><Text className="flex-1 font-title text-base text-ink">{item.label}</Text><Text className="font-mono text-sm text-amber">{scores[item.id] ?? 0} / {item.maxScore}</Text></View>
        <Slider accessibilityLabel={`${item.label} score`} accessibilityValue={{ min: 0, max: item.maxScore, now: scores[item.id] ?? 0 }} disabled={!editable || saving} value={scores[item.id] ?? 0} minimumValue={0} maximumValue={item.maxScore} step={Number.isInteger(item.maxScore) ? 1 : 0.01} minimumTrackTintColor="#F59E0B" maximumTrackTintColor="#1C1B1D" thumbTintColor="#F59E0B" style={{ width: '100%', height: 32 }} onValueChange={(value) => {
          const next = Math.min(item.maxScore, Number(value.toFixed(2)));
          setScores((current) => ({ ...current, [item.id]: next }));
          if (Date.now() - lastHaptic.current > 65) { lastHaptic.current = Date.now(); void Haptics.selectionAsync().catch(() => undefined); }
        }} />
      </View>)}</View>
      <View className="gap-3"><Text className="font-label text-xs text-muted">QUICK FEEDBACK CHIPS</Text><View className="flex-row flex-wrap gap-2">{[...POSITIVE_CHIPS, ...NEGATIVE_CHIPS].map((tag) => {
        const selected = tags.includes(tag); const positive = (POSITIVE_CHIPS as readonly string[]).includes(tag);
        return <Pressable key={tag} accessibilityRole="checkbox" accessibilityState={{ checked: selected, disabled: !editable }} disabled={!editable || saving} onPress={() => toggleTag(tag)} className={`min-h-10 flex-row items-center gap-2 rounded-full border px-3 py-2 ${selected ? positive ? 'border-emerald bg-emerald-dim' : 'border-rose bg-rose-dim' : 'border-outline bg-card'}`}>{selected && (positive ? <CheckCircle2 size={14} color="#4EDEA3" /> : <CircleAlert size={14} color="#FFB3AD" />)}<Text className={`font-label text-xs ${selected ? positive ? 'text-emerald-ink' : 'text-rose-ink' : 'text-muted'}`}>{tag}</Text></Pressable>;
      })}</View></View>
      <View className="gap-3"><Pressable accessibilityRole="button" accessibilityLabel={recording ? 'Release to save voice note' : 'Hold to record a voice note, maximum 30 seconds'} disabled={!editable || saving} onPressIn={() => { void startRecording(); }} onPressOut={() => { held.current = false; if (!preparing.current) void stopRecording(); }} className={`min-h-16 flex-row items-center justify-between gap-3 rounded-card border bg-card p-4 ${recording ? 'border-rose' : 'border-outline'}`}>
        <View className={`h-9 w-9 items-center justify-center rounded-full ${recording ? 'bg-rose' : 'bg-raised'}`}><Mic size={20} color={recording ? '#09090B' : '#F59E0B'} /></View>
        <Text className="flex-1 font-label text-xs text-ink">{recording ? `Recording… 0:${String(seconds).padStart(2, '0')} / 0:30` : audioBusy ? 'Preparing voice note…' : voiceUri || voiceUrl ? 'Hold to replace voice note' : 'Hold to record 30s feedback'}</Text>
        <View className="flex-row items-center gap-1">{[8, 16, 24, 12, 20, 8].map((height, index) => <View key={index} style={{ width: 3, height: recording ? Math.max(6, height - seconds % 3 * 3) : height, borderRadius: 4, backgroundColor: '#F59E0B' }} />)}</View>
      </Pressable>
        {(voiceUri || voiceUrl) && <View className="flex-row items-center justify-between px-2"><Text className="font-label text-xs text-emerald">Voice note attached</Text><Pressable accessibilityRole="button" accessibilityLabel="Remove voice note" disabled={recording || audioBusy || !editable} onPress={() => { setVoiceUri(null); setVoiceUrl(''); }} className="p-2"><X size={18} color="#A1A1AA" /></Pressable></View>}
        <View className="rounded-card border border-outline bg-card p-4"><Pressable accessibilityRole="button" accessibilityState={{ expanded: showComment }} onPress={() => setShowComment((value) => !value)} className="min-h-8 flex-row items-center justify-between"><Text className="font-label text-xs text-muted">Add optional text comment</Text><ChevronDown size={18} color="#A1A1AA" /></Pressable>{showComment && <TextInput accessibilityLabel="Optional feedback comment" value={comment} editable={editable && !saving} onChangeText={setComment} multiline maxLength={5000} placeholder="Quick note for the team…" placeholderTextColor="#71717A" textAlignVertical="top" className="mt-3 min-h-24 rounded-control border border-outline bg-raised p-3 font-body text-sm text-ink" />}</View>
      </View>
      {error && <Text accessibilityRole="alert" className="font-body text-sm text-rose">{error}</Text>}
    </ScrollView>
    <View className="border-t border-outline bg-surface p-4"><Pressable accessibilityRole="button" disabled={saving || recording || audioBusy || !editable} onPress={() => { void save(); }} className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control bg-amber px-6 py-4 ${saving || recording || audioBusy || !editable ? 'opacity-40' : 'active:opacity-80'}`}>{saving ? <ActivityIndicator color="#09090B" /> : <CloudCheck color="#09090B" size={22} />}<Text className="font-label text-base text-surface">{saving ? 'Saving on device…' : 'Save & Sync Score'}</Text></Pressable><Text className="mt-2 text-center font-body text-[10px] text-muted">Saved on this device first • Syncs when connected</Text></View>
  </KeyboardAvoidingView></SafeAreaView>;
}
