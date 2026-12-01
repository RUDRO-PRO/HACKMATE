import { useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { LogOut, ScanLine, Search, RefreshCw } from 'lucide-react-native';
import Svg, { Circle } from 'react-native-svg';
import { scopeOf, signOut, useSession } from '../../src/lib/api';
import { useOfflineData, type EvaluationDraft } from '../../src/lib/offlineDb';
import { refreshBundle, syncNow, useSyncState } from '../../src/lib/syncEngine';

export default function JudgeHome() {
  const session = useSession();
  const sync = useSyncState();
  const [search, setSearch] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cache = useOfflineData(session ? scopeOf(session) : '');
  const bundle = cache.data?.bundle;
  const rows = cache.data?.evaluations ?? [];
  const progress = new Map(rows.map((row) => [row.team_id, row]));
  const total = bundle?.teams.length ?? 0;
  const judged = bundle?.teams.filter((team) => progress.has(team.id)).length ?? 0;
  const pending = rows.filter((row) => row.status === 'pending').length;
  const percentage = total ? Math.round(judged / total * 100) : 0;
  const teams = bundle?.teams.filter((team) => `${team.name} ${team.teamCode} table ${team.tableNumber}`.toLowerCase().includes(search.trim().toLowerCase().replace('#', ''))) ?? [];
  const refresh = async (): Promise<void> => {
    if (!session || refreshing) return;
    setRefreshing(true); setError(null);
    try { await refreshBundle(session); await syncNow(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not refresh'); }
    finally { setRefreshing(false); }
  };
  const logout = (): void => Alert.alert('Switch account?', pending ? `${pending} saved evaluation(s) will stay on this device. Sign back into this judge account to sync them.` : 'Your saved scores will stay on this device.', [
    { text: 'Stay', style: 'cancel' }, { text: 'Sign out', onPress: () => { void signOut().catch((reason: Error) => setError(reason.message)); } },
  ]);
  const statusLabel = sync.needsLogin ? 'Sign-in required' : !sync.online ? `Offline • ${pending} Pending` : pending ? `Online • ${sync.running ? 'Syncing' : `${pending} Pending`}` : 'Online • Synced';
  return <SafeAreaView className="flex-1 bg-surface">
    <View className="flex-row items-center justify-between gap-2 border-b border-outline px-4 py-3">
      <View className="flex-1"><Text numberOfLines={1} className="font-mono text-[10px] text-muted">{session?.name.toUpperCase()} • JUDGE</Text><Text numberOfLines={1} className="font-title text-lg text-ink">{bundle?.hackathon.name ?? 'Judge Dashboard'}</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel={`${statusLabel}. Retry sync`} onPress={() => { void syncNow(); }} className={`flex-row items-center gap-2 rounded-full border border-outline px-3 py-2 ${sync.online && !pending ? 'bg-emerald-dim' : 'bg-rose-dim'}`}><View className={`h-2 w-2 rounded-full ${sync.online && !pending ? 'bg-emerald' : 'bg-rose'}`} /><Text className={`font-label text-[10px] ${sync.online && !pending ? 'text-emerald-ink' : 'text-rose-ink'}`}>{statusLabel}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={logout} hitSlop={10} className="p-2"><LogOut size={18} color="#A1A1AA" /></Pressable>
    </View>
    <FlatList data={teams} keyExtractor={(team) => team.id} contentContainerStyle={{ padding: 16, paddingBottom: 24, flexGrow: 1 }} keyboardShouldPersistTaps="handled" refreshing={refreshing} onRefresh={() => { void refresh(); }}
      ListHeaderComponent={<View className="gap-5 pb-3">
        <View className="flex-row items-center gap-5 rounded-card border border-outline bg-card p-4">
          <View className="h-24 w-24 items-center justify-center"><Svg width={96} height={96} style={{ position: 'absolute' }}><Circle cx={48} cy={48} r={40} stroke="#1C1B1D" strokeWidth={8} fill="none" /><Circle cx={48} cy={48} r={40} stroke="#F59E0B" strokeWidth={8} fill="none" strokeDasharray={`${2 * Math.PI * 40}`} strokeDashoffset={2 * Math.PI * 40 * (1 - percentage / 100)} strokeLinecap="round" rotation={-90} origin="48,48" /></Svg><Text className="font-mono text-sm text-ink">{percentage}%</Text></View>
          <View className="flex-1 gap-1"><Text className="font-label text-[10px] text-muted">JUDGING PROGRESS</Text><Text className="font-mono text-2xl text-ink">{judged} / {total}</Text><Text className="font-body text-xs leading-5 text-muted">Teams Judged • {Math.max(0, total - judged)} remaining</Text></View>
        </View>
        {(error || cache.error || sync.error) && <View className="gap-2 rounded-control border border-outline bg-rose-dim p-3"><Text accessibilityRole="alert" className="font-body text-xs text-rose-ink">{error ?? cache.error?.message ?? sync.error}</Text>{sync.needsLogin && <Pressable onPress={logout}><Text className="font-label text-sm text-amber">Sign in again to resume sync</Text></Pressable>}</View>}
        <View className="flex-row items-center justify-between"><Text className="font-title text-base text-ink">Assigned Tables</Text><Text className="font-mono text-xs text-muted">{teams.length} SHOWN</Text></View>
        <View className="flex-row items-center gap-3 rounded-control border border-outline bg-card px-4"><Search color="#A1A1AA" size={18} /><TextInput accessibilityLabel="Search tables" value={search} onChangeText={setSearch} placeholder="Search Table # or team name..." placeholderTextColor="#A1A1AA" className="min-h-12 flex-1 py-3 font-body text-sm text-ink" /></View>
      </View>}
      ListEmptyComponent={cache.isPending ? <ActivityIndicator className="mt-8" color="#F59E0B" /> : <View className="items-center gap-4 py-10"><Text className="text-center font-body text-sm text-muted">{bundle ? 'No tables match your search.' : 'Connect once to download your event and tables. They will then be available offline.'}</Text>{!bundle && <Pressable onPress={() => { void refresh(); }} className="flex-row items-center gap-2 rounded-control bg-card p-4"><RefreshCw color="#F59E0B" size={18} /><Text className="font-label text-amber">Download tables</Text></Pressable>}</View>}
      renderItem={({ item }) => {
        const row = progress.get(item.id);
        const evaluation = row ? JSON.parse(row.payload) as EvaluationDraft : null;
        const score = evaluation ? Object.values(evaluation.scores).reduce((sum, value) => sum + value, 0) : 0;
        return <Pressable accessibilityRole="button" accessibilityLabel={`Table ${item.tableNumber}, ${item.name}, ${row?.status ?? 'not judged'}`} onPress={() => router.push({ pathname: '/(judge)/score/[teamId]', params: { teamId: item.id } })} className="mb-2 flex-row items-center justify-between gap-3 rounded-card border border-outline bg-card p-4 active:bg-raised">
          <View className="flex-1 gap-1"><Text className={`font-mono text-xs ${row ? 'text-muted' : 'text-amber'}`}>TABLE #{String(item.tableNumber).padStart(2, '0')}</Text><Text numberOfLines={1} className="font-title text-base text-ink">{item.name}</Text><Text numberOfLines={1} className="font-mono text-[10px] text-muted">{item.teamCode}</Text></View>
          <View className={`rounded-full px-3 py-2 ${row?.status === 'synced' ? 'bg-emerald-dim' : row ? 'bg-rose-dim' : 'bg-raised'}`}><Text className={`font-mono text-[10px] ${row?.status === 'synced' ? 'text-emerald-ink' : row ? 'text-rose-ink' : 'text-muted'}`}>{row ? `${row.status === 'synced' ? 'Judged' : 'Queued'} ${Number(score.toFixed(1))}/100` : 'Pending'}</Text></View>
        </Pressable>;
      }} />
    <View className="border-t border-outline bg-surface px-4 py-4"><Pressable accessibilityRole="button" disabled={!bundle} onPress={() => router.push('/(judge)/scanner')} className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control bg-amber px-6 py-4 ${!bundle ? 'opacity-40' : 'active:opacity-80'}`}><ScanLine color="#09090B" size={22} /><Text className="font-label text-base text-surface">Scan Table QR</Text></Pressable></View>
  </SafeAreaView>;
}
