import { ActivityIndicator, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle, Line, Polygon, Text as SvgText } from 'react-native-svg';
import { LockKeyhole, ShieldCheck } from 'lucide-react-native';
import { formatScore as f, topPercentage, useTeamScorecard, type PublishedScorecard } from './_layout';

export function ReportState() {
  const { data, loading, refreshing, error, refresh } = useTeamScorecard();
  return <View className="flex-1 items-center justify-center gap-5 bg-surface px-7">
    {loading ? <ActivityIndicator color="#F59E0B" /> : <LockKeyhole color="#F59E0B" size={36} />}
    <Text className="text-center font-title text-xl text-ink">{loading ? 'Loading your scorecard' : data?.locked ? 'Your results are private' : 'Scorecard unavailable'}</Text>
    <Text accessibilityRole="alert" className="text-center font-body text-sm leading-6 text-muted">{error ?? (data?.locked ? data.message : 'Please refresh to load your results.')}</Text>
    <Pressable disabled={refreshing} onPress={refresh} className="rounded-control bg-amber px-8 py-4"><Text className="font-title text-surface">{refreshing ? 'Refreshing…' : 'Refresh'}</Text></Pressable>
  </View>;
}

function Radar({ report }: { report: PublishedScorecard }) {
  const axes = Object.entries(report.winnerGap);
  const count = axes.length;
  const point = (i: number, fraction: number) => {
    const angle = i * Math.PI * 2 / Math.max(count, 1) - Math.PI / 2;
    return { x: 160 + Math.cos(angle) * 106 * fraction, y: 150 + Math.sin(angle) * 106 * fraction };
  };
  const polygon = (fraction: number) => axes.map((_, i) => { const p = point(i, fraction); return `${p.x},${p.y}`; }).join(' ');
  const series = (winners: boolean) => axes.map(([id, axis], i) => point(i, Math.min(1, Math.max(0, (winners ? axis.topThreeAverage : report.categoryScores[id] ?? axis.teamScore) / axis.maxScore))));
  return <View>
    <Svg width="100%" height={300} viewBox="0 0 320 300" accessibilityLabel="Radar chart. Exact category scores and winners averages follow below.">
      {[.25, .5, .75, 1].map((r) => count >= 3 ? <Polygon key={r} points={polygon(r)} fill="none" stroke="#303036" /> : <Circle key={r} cx={160} cy={150} r={106 * r} fill="none" stroke="#303036" />)}
      {axes.map(([id], i) => { const p = point(i, 1); const label = point(i, 1.2); return <ViewAxis key={id} x={p.x} y={p.y} lx={label.x} ly={label.y} label={`${i + 1}`} />; })}
      {[true, false].map((winners) => { const points = series(winners); const color = winners ? '#10B981' : '#F59E0B'; return count >= 3 ? <Polygon key={String(winners)} points={points.map(p => `${p.x},${p.y}`).join(' ')} stroke={color} strokeWidth={2} fill={color} fillOpacity={winners ? .12 : .22} /> : points.map((p, i) => <Circle key={`${winners}-${i}`} cx={p.x} cy={p.y} r={winners ? 6 : 3} fill={color} />); })}
    </Svg>
    <View className="flex-row justify-center gap-5"><Text className="font-label text-xs text-amber">● Your team</Text><Text className="font-label text-xs text-emerald">● Top 3 winners average</Text></View>
    {axes.map(([id, a], i) => <View key={id} className="mt-4 flex-row justify-between gap-3"><Text className="flex-1 font-body text-xs text-muted">{i + 1}. {a.label}</Text><Text className="font-mono text-xs text-amber">{f(report.categoryScores[id] ?? a.teamScore)}</Text><Text className="font-mono text-xs text-emerald">{f(a.topThreeAverage)} / {f(a.maxScore)}</Text></View>)}
  </View>;
}
function ViewAxis({ x, y, lx, ly, label }: { x: number; y: number; lx: number; ly: number; label: string }) {
  return <><Line x1={160} y1={150} x2={x} y2={y} stroke="#252529" /><SvgText x={lx} y={ly + 4} fill="#A1A1AA" fontSize={10} textAnchor="middle">{label}</SvgText></>;
}

export default function Scorecard() {
  const { data, session, error, refreshing, refresh } = useTeamScorecard();
  if (!data || data.locked || error) return <ReportState />;
  return <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ padding: 20, paddingBottom: 36, gap: 20 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#F59E0B" />}>
    <View className="flex-row items-center justify-center gap-2"><ShieldCheck color="#10B981" size={15} /><Text className="font-label text-xs text-emerald">100% Private • Only visible to your team</Text></View>
    <View className="rounded-card border border-outline bg-card p-6">
      <Text className="font-label text-xs uppercase tracking-widest text-muted">Your total score</Text>
      <View className="my-5 flex-row items-end gap-2"><Text className="font-mono text-5xl text-ink">{f(data.totalScore)}</Text><Text className="mb-1 font-mono text-lg text-muted">/ 100</Text></View>
      <Text className="font-label text-emerald">{data.evaluationCount ? `Top ${topPercentage(data)}% • ${f(data.percentile)} percentile` : 'Not evaluated'}</Text>
      <View className="mt-5 border-t border-outline pt-5"><Text className="font-title text-xl text-ink">{session.name}</Text><Text className="mt-2 font-mono text-sm text-amber">Rank #{data.rank} of {data.totalTeams}</Text></View>
      {Object.entries(data.winnerGap).map(([id, a]) => <View key={id} className="mt-5"><View className="mb-2 flex-row justify-between gap-3"><Text className="flex-1 font-body text-sm text-muted">{a.label}</Text><Text className="font-mono text-xs text-ink">{f(data.categoryScores[id] ?? a.teamScore)} / {f(a.maxScore)}</Text></View><View className="h-1.5 overflow-hidden rounded-full bg-raised"><View className="h-full rounded-full bg-amber" style={{ width: `${Math.min(100, (data.categoryScores[id] ?? a.teamScore) / a.maxScore * 100)}%` }} /></View></View>)}
    </View>
    <View className="rounded-card border border-outline bg-card p-5"><Text className="font-title text-lg text-ink">Winner vs. Your Team</Text><Text className="mt-2 font-body text-xs text-muted">Each axis is scaled to its rubric maximum.</Text><Radar report={data} /></View>
    {([{ title: 'What Worked Well', color: '#10B981', items: data.aiFeedback.workedWell }, { title: 'Where Marks Were Cut', color: '#EF4444', items: data.aiFeedback.marksCut }, { title: 'Next Steps to Improve', color: '#F59E0B', items: data.aiFeedback.nextSteps }]).map(card => <View key={card.title} className="rounded-card border border-outline bg-card p-5"><Text className="font-title text-base" style={{ color: card.color }}>{card.title}</Text><Text className="mt-1 font-body text-xs text-muted">Anonymous feedback</Text>{(card.items.length ? card.items : ['No feedback available yet.']).map((item, i) => <Text key={i} className="mt-3 font-body text-sm leading-6 text-ink">• {item}</Text>)}</View>)}
    <Pressable onPress={() => router.push('/(team)/compare')} className="rounded-control bg-amber p-4"><Text className="text-center font-title text-surface">Compare & Export →</Text></Pressable>
  </ScrollView>;
}
