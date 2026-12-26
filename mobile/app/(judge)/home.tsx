import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import {
  ClipboardCheck,
  ListChecks,
  LogOut,
  MapPin,
  RefreshCw,
  ScanLine,
  Search,
  UserCheck,
} from 'lucide-react-native';
import Svg, { Circle } from 'react-native-svg';
import { getSession, scopeOf, signOut, useSession, type CheckpointStatus } from '../../src/lib/api';
import { getBundleRounds, recoverReviewedWork, useOfflineData, type EvaluationDraft } from '../../src/lib/offlineDb';
import { refreshBundle, refreshHistory, syncNow, useSyncState } from '../../src/lib/syncEngine';

const CHECKPOINT_COLORS: Record<CheckpointStatus, { label: string; bg: string; fg: string }> = {
  on_track: { label: 'On Track', bg: '#002113', fg: '#4EDEA3' },
  needs_help: { label: 'Needs Help', bg: '#2A1700', fg: '#F59E0B' },
  blocked: { label: 'Blocked', bg: '#410004', fg: '#FFB3AD' },
};

function draftPercentage(draft: EvaluationDraft, criteria: { id: string; maxScore: number }[]): number | null {
  let earned = 0;
  let max = 0;
  for (const c of criteria) {
    const val = draft.scores[c.id];
    if (typeof val === 'number' && Number.isFinite(val)) {
      earned += val;
      max += c.maxScore;
    }
  }
  return max > 0 ? (earned / max) * 100 : null;
}

export default function JudgeHome() {
  const session = useSession();
  const sync = useSyncState();
  const [tab, setTab] = useState<'teams' | 'checklist'>('teams');
  const [selectedRound, setSelectedRound] = useState<number>(1);
  const [roundInitialized, setRoundInitialized] = useState(false);
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cache = useOfflineData(session ? scopeOf(session) : '');
  const bundle = cache.data?.bundle ?? null;
  const rows = cache.data?.evaluations ?? [];
  const myEvaluations = cache.data?.myEvaluations ?? [];
  const myMentorNotes = cache.data?.myMentorNotes ?? [];

  const isMentor = session?.role === 'mentor';
  const rounds = useMemo(() => (bundle ? getBundleRounds(bundle) : []), [bundle]);

  useEffect(() => {
    if (bundle && !roundInitialized) {
      setSelectedRound(bundle.hackathon.activeRound || 1);
      setRoundInitialized(true);
    }
  }, [bundle, roundInitialized]);

  const currentRoundObj = useMemo(
    () => rounds.find((r) => r.roundNumber === selectedRound) ?? rounds[0] ?? null,
    [rounds, selectedRound],
  );

  // Per-round progress map for Judge (combines local outbox + server myEvaluations)
  const roundQueueMap = useMemo(() => {
    const map = new Map<string, { status: 'pending' | 'synced'; failed?: boolean; pct: number | null }>();
    for (const ev of myEvaluations) {
      if (ev.roundNumber === selectedRound) {
        map.set(ev.teamId, { status: 'synced', pct: ev.scoreGiven });
      }
    }
    for (const row of rows) {
      if (row.round_number === selectedRound) {
        const draft = JSON.parse(row.payload) as EvaluationDraft;
        const pct = currentRoundObj ? draftPercentage(draft, currentRoundObj.criteria) : null;
        map.set(row.team_id, { status: row.status, failed: !!row.last_error, pct });
      }
    }
    return map;
  }, [myEvaluations, rows, selectedRound, currentRoundObj]);

  // Per-round mentor check-in count map
  const mentorCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const note of myMentorNotes) {
      if (note.roundNumber === selectedRound) {
        map.set(note.teamId, (map.get(note.teamId) ?? 0) + 1);
      }
    }
    return map;
  }, [myMentorNotes, selectedRound]);

  const teamLookup = useMemo(() => new Map((bundle?.teams ?? []).map((t) => [t.id, t])), [bundle]);

  const totalTeams = bundle?.teams.length ?? 0;
  const completedCount = isMentor
    ? new Set(myMentorNotes.filter((n) => n.roundNumber === selectedRound).map((n) => n.teamId)).size
    : (bundle?.teams.filter((t) => roundQueueMap.has(t.id)).length ?? 0);
  const pending = isMentor ? (cache.data?.pendingNotes.length ?? 0) : rows.filter((row) => row.status === 'pending').length;
  const percentage = totalTeams ? Math.round((completedCount / totalTeams) * 100) : 0;

  const filteredTeams = useMemo(() => {
    const list = bundle?.teams ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter((team) =>
      [team.tableNumber, team.name, team.teamCode, team.projectTitle, team.track, team.problemStatement].join(' ').toLowerCase().includes(q),
    );
  }, [bundle, search]);

  // Combined Judge checklist (server myEvaluations + any local pending outbox items not yet on server)
  const judgeChecklist = useMemo(() => {
    const seen = new Set(myEvaluations.map((ev) => `${ev.teamId}:${ev.roundNumber}`));
    const pendingItems = rows
      .filter((r) => r.status === 'pending' && !seen.has(`${r.team_id}:${r.round_number}`))
      .map((r, idx) => {
        const draft = JSON.parse(r.payload) as EvaluationDraft;
        const t = teamLookup.get(r.team_id);
        const rObj = rounds.find((rd) => rd.roundNumber === r.round_number);
        return {
          id: `pending-${r.team_id}-${r.round_number}`,
          serialNumber: idx + 1,
          teamId: r.team_id,
          teamName: t?.name ?? 'Team',
          tableNumber: t?.tableNumber ?? '',
          roundNumber: r.round_number,
          scoreGiven: rObj ? draftPercentage(draft, rObj.criteria) : null,
          quickTags: draft.quickTags,
          rawComment: draft.rawComment,
          updatedAt: draft.clientUpdatedAt,
          isPendingLocal: true,
        };
      });

    const serverItems = myEvaluations.map((ev, idx) => ({
      ...ev,
      serialNumber: pendingItems.length + idx + 1,
      isPendingLocal: rows.some(
        (r) => r.team_id === ev.teamId && r.round_number === ev.roundNumber && r.status === 'pending',
      ),
    }));

    return [...pendingItems, ...serverItems];
  }, [myEvaluations, rows, teamLookup, rounds]);

  const refresh = async (): Promise<void> => {
    if (!session || refreshing) return;
    setRefreshing(true);
    setError(null);
    try {
      await refreshBundle(session);
      await refreshHistory(session);
      await syncNow();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not refresh');
    } finally {
      setRefreshing(false);
    }
  };

  const logout = (): void =>
    Alert.alert(
      'Switch account?',
      pending
        ? `${pending} saved evaluation(s) are queued on this device. Sign back into this account to sync them.`
        : 'Sign out of this workspace?',
      [
        { text: 'Stay', style: 'cancel' },
        {
          text: 'Sign out',
          onPress: () => {
            void signOut().catch((reason: Error) => setError(reason.message));
          },
        },
      ],
    );

  const statusLabel = sync.needsLogin
    ? 'Sign-in required'
    : !sync.online
      ? `Offline • ${pending} Pending`
      : pending
        ? `Online • ${sync.running ? 'Syncing' : `${pending} · Sync Now`}`
        : 'Online • Synced';

  const checklistCount = isMentor ? myMentorNotes.length : judgeChecklist.length;

  return (
    <SafeAreaView className="flex-1 bg-surface">
      {/* Top Header */}
      <View className="flex-row items-center justify-between gap-2 border-b border-outline px-4 py-3">
        <View className="flex-1">
          <Text numberOfLines={1} className="font-mono text-[10px] text-muted">
            {session?.name.toUpperCase()} • {isMentor ? 'MENTOR' : 'JUDGE'}
          </Text>
          <Text numberOfLines={1} className="font-title text-lg text-ink">
            {bundle?.hackathon.name ?? 'Staff Workspace'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${statusLabel}. Tap to sync`}
          onPress={() => {
            void syncNow();

          }}
          className={`flex-row items-center gap-2 rounded-full border border-outline px-3 py-2 ${
            sync.online && !pending ? 'bg-emerald-dim' : 'bg-rose-dim'
          }`}
        >
          <View className={`h-2 w-2 rounded-full ${sync.online && !pending ? 'bg-emerald' : 'bg-rose'}`} />
          <Text className={`font-label text-[10px] ${sync.online && !pending ? 'text-emerald-ink' : 'text-rose-ink'}`}>
            {statusLabel}
          </Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={logout} hitSlop={10} className="p-2">
          <LogOut size={18} color="#A1A1AA" />
        </Pressable>
      </View>

      {sync.coldStart && (
        <View className="flex-row items-center gap-2 border-b border-amber/30 bg-card px-4 py-2">
          <ActivityIndicator size="small" color="#F59E0B" />
          <Text className="font-body text-xs text-amber">
            Waking up Render API server (may take up to 60s)…
          </Text>
        </View>
      )}

      {!!cache.data?.held.length && !!session && (
        <ScrollView style={{maxHeight:110}} className="bg-card px-4 py-2">
          <Text className="text-sm text-ink">Access changed. Review held work with your organizer.</Text>
          {cache.data.held.map((row,index)=>{
            const draft=JSON.parse(row.payload);
            const label=bundle?.teams.find(team=>team.id===draft.teamId)?.name ?? draft.teamId;
            return <Pressable key={index} disabled={sync.needsLogin || !sync.online} className="py-3"
              onPress={()=>Alert.alert('Review held work',JSON.stringify(draft,null,2),[
                {text:'Keep on device',style:'cancel'},
                {text:'Submit reviewed work',onPress:()=>{
                  if(getSession()?.token!==session.token)return;
                  void recoverReviewedWork(row,scopeOf(session)).then(()=>syncNow()).catch(e=>setError(e.message));
                }}
              ])}>
              <Text className="text-sm text-ink underline">{label} · Round {draft.roundNumber ?? 1} · {sync.online?'Review':'Connect to review'}</Text>
            </Pressable>;
          })}
        </ScrollView>
      )}
      {/* Mode Tabs */}
      <View className="px-4 pt-3">
        <View className="flex-row gap-1 rounded-control border border-outline bg-card p-1">
          <Pressable
            onPress={() => setTab('teams')}
            className={`flex-1 flex-row items-center justify-center gap-2 rounded-lg py-2.5 ${
              tab === 'teams' ? (isMentor ? 'bg-sky-400' : 'bg-amber') : ''
            }`}
          >
            <Search size={15} color={tab === 'teams' ? '#09090B' : '#A1A1AA'} />
            <Text className={`font-label text-xs ${tab === 'teams' ? 'text-surface' : 'text-muted'}`}>
              Teams &amp; QR
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setTab('checklist')}
            className={`flex-1 flex-row items-center justify-center gap-2 rounded-lg py-2.5 ${
              tab === 'checklist' ? (isMentor ? 'bg-sky-400' : 'bg-amber') : ''
            }`}
          >
            <ListChecks size={15} color={tab === 'checklist' ? '#09090B' : '#A1A1AA'} />
            <Text className={`font-label text-xs ${tab === 'checklist' ? 'text-surface' : 'text-muted'}`}>
              {isMentor ? `My Mentored (${checklistCount})` : `My Scored (${checklistCount})`}
            </Text>
          </Pressable>
        </View>
      </View>

      {tab === 'teams' ? (
        <FlatList
          data={filteredTeams}
          keyExtractor={(team) => team.id}
          contentContainerStyle={{ padding: 16, paddingBottom: 24, flexGrow: 1 }}
          keyboardShouldPersistTaps="handled"
          refreshing={refreshing}
          onRefresh={() => { void refresh(); }}
          ListHeaderComponent={
            <View className="gap-4 pb-3">
              {/* Round Selector */}
              {rounds.length > 0 && (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {rounds.map((r) => {
                    const active = r.roundNumber === selectedRound;
                    return (
                      <Pressable
                        key={r.roundNumber}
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

              {/* Progress Card */}
              <View className="flex-row items-center gap-5 rounded-card border border-outline bg-card p-4">
                <View className="h-24 w-24 items-center justify-center">
                  <Svg width={96} height={96} style={{ position: 'absolute' }}>
                    <Circle cx={48} cy={48} r={40} stroke="#1C1B1D" strokeWidth={8} fill="none" />
                    <Circle
                      cx={48}
                      cy={48}
                      r={40}
                      stroke={isMentor ? '#38BDF8' : '#F59E0B'}
                      strokeWidth={8}
                      fill="none"
                      strokeDasharray={`${2 * Math.PI * 40}`}
                      strokeDashoffset={2 * Math.PI * 40 * (1 - percentage / 100)}
                      strokeLinecap="round"
                      rotation={-90}
                      origin="48,48"
                    />
                  </Svg>
                  <Text className="font-mono text-sm text-ink">{percentage}%</Text>
                </View>
                <View className="flex-1 gap-1">
                  <Text className="font-label text-[10px] text-muted">
                    ROUND {selectedRound} • {isMentor ? 'MENTOR COVERAGE' : 'JUDGING PROGRESS'}
                  </Text>
                  <Text className="font-mono text-2xl text-ink">
                    {completedCount} / {totalTeams}
                  </Text>
                  <Text className="font-body text-xs leading-5 text-muted">
                    {isMentor ? 'Teams Mentored' : 'Teams Judged'} • {Math.max(0, totalTeams - completedCount)} remaining
                  </Text>
                </View>
              </View>

              {(error || cache.error || sync.error) && (
                <View className="gap-2 rounded-control border border-outline bg-rose-dim p-3">
                  <Text accessibilityRole="alert" className="font-body text-xs text-rose-ink">
                    {error ?? cache.error?.message ?? sync.error}
                  </Text>
                  {sync.needsLogin && (
                    <Pressable onPress={logout}>
                      <Text className="font-label text-sm text-amber">Sign in again to resume sync</Text>
                    </Pressable>
                  )}
                </View>
              )}

              <View className="flex-row items-center justify-between">
                <Text className="font-title text-base text-ink">Rooms &amp; Teams</Text>
                <Text className="font-mono text-xs text-muted">{filteredTeams.length} SHOWN</Text>
              </View>

              <View className="flex-row items-center gap-3 rounded-control border border-outline bg-card px-4">
                <Search color="#A1A1AA" size={18} />
                <TextInput
                  accessibilityLabel="Search rooms or teams"
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search Room / Table or team name"
                  placeholderTextColor="#71717A"
                  className="min-h-12 flex-1 py-3 font-body text-sm text-ink"
                />
              </View>
            </View>
          }
          ListEmptyComponent={
            cache.isPending ? (
              <ActivityIndicator className="mt-8" color="#F59E0B" />
            ) : (
              <View className="items-center gap-4 py-10">
                <Text className="text-center font-body text-sm text-muted">
                  {bundle
                    ? 'No teams match your search.'
                    : 'Connect once to download your event and room roster for offline use.'}
                </Text>
                {!bundle && (
                  <Pressable
                    onPress={() => { void refresh(); }}
                    className="flex-row items-center gap-2 rounded-control bg-card p-4"
                  >
                    <RefreshCw color="#F59E0B" size={18} />
                    <Text className="font-label text-amber">Download event bundle</Text>
                  </Pressable>
                )}
              </View>
            )
          }
          renderItem={({ item }) => {
            const evalState = roundQueueMap.get(item.id);
            const mentorCount = mentorCountMap.get(item.id) ?? 0;

            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${item.tableNumber}, ${item.name}`}
                onPress={() =>
                  router.push({
                    pathname: '/(judge)/score/[teamId]',
                    params: { teamId: item.id, roundNumber: String(selectedRound) },
                  })
                }
                className="mb-2.5 flex-row items-center justify-between gap-3 rounded-card border border-outline bg-card p-4 active:bg-raised"
              >
                <View className="flex-1 gap-1">
                  <View className="flex-row flex-wrap items-center gap-2">
                    <View className="flex-row items-center gap-1 rounded bg-amber/15 px-2 py-0.5">
                      <MapPin size={11} color="#F59E0B" />
                      <Text className="font-mono text-xs text-amber">{item.tableNumber}</Text>
                    </View>
                    {Boolean(item.track) && (
                      <Text className="rounded bg-raised px-2 py-0.5 font-body text-[10px] text-muted">
                        {item.track}
                      </Text>
                    )}
                  </View>
                  <Text numberOfLines={1} className="mt-1 font-title text-base text-ink">
                    {item.name}
                  </Text>
                  {Boolean(item.projectTitle) && (
                    <Text numberOfLines={1} className="font-body text-xs text-muted">
                      {item.projectTitle}
                    </Text>
                  )}
                  {!!item.problemStatement && (
                    <Text numberOfLines={2} className="font-body text-xs text-muted">
                      <Text className="font-label">Problem Statement </Text>{item.problemStatement}
                    </Text>
                  )}
                  <Text numberOfLines={1} className="font-mono text-[10px] text-muted">
                    {item.teamCode}
                  </Text>
                </View>

                {!isMentor ? (
                  <View
                    className={`rounded-full px-3 py-2 ${
                      evalState?.status === 'synced'
                        ? 'bg-emerald-dim'
                        : evalState
                          ? 'bg-rose-dim'
                          : 'bg-raised'
                    }`}
                  >
                    <Text
                      className={`font-mono text-[10px] ${
                        evalState?.status === 'synced'
                          ? 'text-emerald-ink'
                          : evalState
                            ? 'text-rose-ink'
                            : 'text-muted'
                      }`}
                    >
                      {evalState
                        ? `${evalState.status === 'synced' ? 'Synced to server' : sync.running ? 'Syncing...' : evalState.failed ? 'Sync failed — retry' : 'Saved offline — queued'}${
                            evalState.pct !== null ? ` ${Number(evalState.pct.toFixed(1))}%` : ''
                          }`
                        : 'Pending'}
                    </Text>
                  </View>
                ) : (
                  <View
                    className="rounded-full px-3 py-2"
                    style={{ backgroundColor: mentorCount > 0 ? 'rgba(56,189,248,0.15)' : '#1C1B1D' }}
                  >
                    <Text
                      className="font-mono text-[10px]"
                      style={{ color: mentorCount > 0 ? '#38BDF8' : '#A1A1AA' }}
                    >
                      {cache.data?.pendingNotes.some(note => { const entry = JSON.parse(note.payload); return entry.teamId === item.id && entry.roundNumber === selectedRound; }) ? (sync.running ? 'Syncing...' : sync.error ? 'Sync failed — retry' : 'Saved offline — queued') : mentorCount > 0 ? `${mentorCount} synced` : 'Check in'}
                    </Text>
                  </View>
                )}
              </Pressable>
            );
          }}
        />
      ) : !isMentor ? (
        /* MY SCORED TEAMS CHECKLIST (JUDGE) */
        <FlatList
          data={judgeChecklist}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ padding: 16, paddingBottom: 24, flexGrow: 1, gap: 10 }}
          refreshing={refreshing}
          onRefresh={() => { void refresh(); }}
          ListEmptyComponent={
            <View className="items-center gap-3 py-14">
              <ClipboardCheck size={32} color="#F59E0B" />
              <Text className="font-title text-lg text-ink">No teams scored yet</Text>
              <Text className="text-center font-body text-sm text-muted">
                Scan a table QR or open a team to submit your first evaluation.
              </Text>
            </View>
          }
          renderItem={({ item }) => {
            const team = teamLookup.get(item.teamId);
            const tableLabel = item.tableNumber || team?.tableNumber || '';
            const teamName = item.teamName || team?.name || 'Team';
            return (
              <View className="gap-3 rounded-card border border-outline bg-card p-4">
                <View className="flex-row items-start justify-between gap-2">
                  <View className="flex-1 gap-1">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="font-mono text-sm text-amber">#{item.serialNumber}</Text>
                      {Boolean(tableLabel) && (
                        <Text className="rounded border border-outline bg-surface px-2 py-0.5 font-mono text-xs text-ink">
                          {tableLabel}
                        </Text>
                      )}
                      <Text className="rounded bg-amber/15 px-2 py-0.5 font-mono text-[10px] text-amber">
                        Round {item.roundNumber}
                      </Text>
                      {item.isPendingLocal && (
                        <Text className="rounded bg-rose-dim px-2 py-0.5 font-mono text-[10px] text-rose-ink">
                          Queued
                        </Text>
                      )}
                    </View>
                    <Text className="mt-1 font-title text-base text-ink">{teamName}</Text>
                  </View>
                  <Text className="font-mono text-xl text-emerald">
                    {item.scoreGiven !== null ? `${item.scoreGiven.toFixed(1)}%` : '—'}
                  </Text>
                </View>

                {item.quickTags.length > 0 && (
                  <View className="flex-row flex-wrap gap-1.5">
                    {item.quickTags.map((tag) => (
                      <Text
                        key={tag}
                        className="rounded-full border border-outline bg-surface px-2.5 py-0.5 font-body text-[11px] text-muted"
                      >
                        {tag}
                      </Text>
                    ))}
                  </View>
                )}

                {Boolean(item.rawComment) && (
                  <Text className="font-body text-xs leading-5 text-muted">“{item.rawComment}”</Text>
                )}

                <View className="flex-row items-center justify-between border-t border-outline pt-3">
                  <Text className="font-mono text-[10px] text-muted">
                    {new Date(item.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </Text>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/(judge)/score/[teamId]',
                        params: { teamId: item.teamId, roundNumber: String(item.roundNumber) },
                      })
                    }
                    className="rounded-control border border-outline bg-raised px-3 py-2"
                  >
                    <Text className="font-label text-xs text-amber">
                      {bundle?.hackathon.status === 'live' && item.roundNumber === bundle.hackathon.activeRound
                        ? 'Edit Score'
                        : 'View Score'}
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
      ) : (
        /* MY MENTORED TEAMS CHECKLIST (MENTOR) */
        <FlatList
          data={myMentorNotes}
          keyExtractor={(item) => item._id}
          contentContainerStyle={{ padding: 16, paddingBottom: 24, flexGrow: 1, gap: 10 }}
          refreshing={refreshing}
          onRefresh={() => { void refresh(); }}
          ListEmptyComponent={
            <View className="items-center gap-3 py-14">
              <UserCheck size={32} color="#38BDF8" />
              <Text className="font-title text-lg text-ink">No mentor check-ins yet</Text>
              <Text className="text-center font-body text-sm text-muted">
                Scan a table QR or tap a team to log your first mentorship check-in.
              </Text>
            </View>
          }
          renderItem={({ item, index }) => {
            const team = teamLookup.get(item.teamId);
            const badge = CHECKPOINT_COLORS[item.checkpointStatus];
            return (
              <View className="gap-3 rounded-card border border-outline bg-card p-4">
                <View className="flex-row items-start justify-between gap-2">
                  <View className="flex-1 gap-1">
                    <View className="flex-row flex-wrap items-center gap-2">
                      <Text className="font-mono text-sm" style={{ color: '#38BDF8' }}>
                        #{index + 1}
                      </Text>
                      {Boolean(team?.tableNumber) && (
                        <Text className="rounded border border-outline bg-surface px-2 py-0.5 font-mono text-xs text-ink">
                          {team!.tableNumber}
                        </Text>
                      )}
                      <Text className="rounded bg-raised px-2 py-0.5 font-mono text-[10px] text-muted">
                        Round {item.roundNumber}
                      </Text>
                    </View>
                    <Text className="mt-1 font-title text-base text-ink">{team?.name ?? 'Team'}</Text>
                  </View>
                  <View className="rounded-full px-3 py-1" style={{ backgroundColor: badge.bg }}>
                    <Text className="font-label text-[11px]" style={{ color: badge.fg }}>
                      {badge.label}
                    </Text>
                  </View>
                </View>

                {Boolean(item.note) && <Text className="font-body text-xs leading-5 text-ink">{item.note}</Text>}

                {item.suggestions.length > 0 && (
                  <View className="gap-1 pl-2">
                    {item.suggestions.map((s, idx) => (
                      <Text key={idx} className="font-body text-xs text-muted">
                        • {s}
                      </Text>
                    ))}
                  </View>
                )}

                <View className="flex-row items-center justify-between border-t border-outline pt-3">
                  <Text className="font-mono text-[10px] text-muted">
                    {new Date(item.createdAt).toLocaleString()}
                  </Text>
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/(judge)/score/[teamId]',
                        params: { teamId: item.teamId, roundNumber: String(item.roundNumber) },
                      })
                    }
                    className="rounded-control border border-outline bg-raised px-3 py-2"
                  >
                    <Text className="font-label text-xs" style={{ color: '#38BDF8' }}>
                      Follow Up
                    </Text>
                  </Pressable>
                </View>
              </View>
            );
          }}
        />
      )}

      {/* Scan Table QR Bar */}
      <View className="border-t border-outline bg-surface px-4 py-4">
        <Pressable
          accessibilityRole="button"
          disabled={!bundle}
          onPress={() =>
            router.push({ pathname: '/(judge)/scanner', params: { roundNumber: String(selectedRound) } })
          }
          className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control px-6 py-4 ${
            !bundle ? 'opacity-40' : 'active:opacity-80'
          }`}
          style={{ backgroundColor: isMentor ? '#38BDF8' : '#F59E0B' }}
        >
          <ScanLine color="#09090B" size={22} />
          <Text className="font-label text-base text-surface">Scan Table QR</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
