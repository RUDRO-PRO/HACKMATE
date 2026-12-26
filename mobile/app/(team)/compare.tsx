import { useRef, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import ViewShot, { releaseCapture } from 'react-native-view-shot';
import * as Sharing from 'expo-sharing';
import * as Print from 'expo-print';
import * as FileSystem from 'expo-file-system/legacy';
import { Award } from 'lucide-react-native';
import { formatScore as f, topPercentage, useTeamScorecard } from './_layout';
import { ReportState } from './scorecard';

export default function Compare() {
  const { data, session, error, refreshing, refresh } = useTeamScorecard();
  const shot = useRef<ViewShot>(null);
  const busyRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [format, setFormat] = useState<'PNG' | 'PDF'>('PNG');
  const [exportError, setExportError] = useState<string | null>(null);
  const share = async () => {
    if (busyRef.current || !ready || !data || data.locked || !data.evaluationCount || error) return;
    busyRef.current = true; setBusy(true); setExportError(null);
    let png: string | undefined; let pdf: string | undefined;
    try {
      if (!await Sharing.isAvailableAsync()) throw new Error('Sharing is unavailable on this device.');
      png = await shot.current?.capture?.();
      if (!png) throw new Error('Could not capture the certificate. Please try again.');
      if (format === 'PDF') {
        const base64 = await FileSystem.readAsStringAsync(png, { encoding: FileSystem.EncodingType.Base64 });
        pdf = (await Print.printToFileAsync({ html: `<html><head><meta name="viewport" content="width=device-width, initial-scale=1" /></head><body style="margin:0;background:#09090B"><img style="width:100%;height:auto" src="data:image/png;base64,${base64}" /></body></html>`, base64: false })).uri;
      }
      await Sharing.shareAsync(pdf ?? png, { mimeType: pdf ? 'application/pdf' : 'image/png', UTI: pdf ? 'com.adobe.pdf' : 'public.png', dialogTitle: 'Share your HACKMATE scorecard' });
    } catch (cause) { setExportError(cause instanceof Error ? cause.message : 'Export failed. Please retry.'); }
    finally { if (png) releaseCapture(png); if (pdf) await FileSystem.deleteAsync(pdf, { idempotent: true }).catch(() => undefined); busyRef.current = false; setBusy(false); }
  };
  if (!data || data.locked || error) return <ReportState />;
  const audit = data.githubAudit;
  return <ScrollView className="flex-1 bg-surface" contentContainerStyle={{ padding: 20, paddingBottom: 36, gap: 20 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor="#F59E0B" />}>
    <View className="rounded-card border border-outline bg-card p-5"><Text className="font-title text-lg text-ink">Winning Gap Analysis</Text><Text className="mt-3 font-body text-sm leading-6 text-muted">{data.aiFeedback.winningGapSummary || 'No gap summary available yet.'}</Text>{Object.entries(data.winnerGap).map(([id, a]) => { const delta = a.teamScore - a.topThreeAverage; return <View key={id} className="mt-3 flex-row items-center justify-between gap-3 rounded-control bg-raised p-3"><Text className="flex-1 font-label text-sm text-ink">{a.label}</Text><Text className="font-mono text-xs" style={{ color: delta < 0 ? '#EF4444' : '#10B981' }}>{Math.abs(delta) < .05 ? 'On par' : `${delta > 0 ? '+' : ''}${f(delta)} pts`}</Text></View>; })}<Text className="mt-3 font-body text-xs text-muted">Your category score minus the top 3 winners average.</Text></View>
    {audit && (data.team?.githubUrl || data.team?.liveUrl) ? (
      <View className="rounded-card border border-outline bg-card p-5">
        <Text className="font-title text-lg text-ink">{data.team.githubUrl ? 'GitHub Repository Auto-Audit' : 'Deployment Audit'}</Text>
        {!!data.team.githubUrl && (
          <>
            <Text className="mt-4 font-body text-sm leading-6 text-ink">{audit.commitHealth}</Text>
            <View className="my-4 flex-row justify-between">
              <Text className="font-label text-muted">README score</Text>
              <Text className="font-mono text-amber">{f(audit.readmeScore)} / 100</Text>
            </View>
          </>
        )}
        {!!data.team.liveUrl && (
          <Text className="self-start rounded-full bg-raised px-3 py-2 font-label text-xs" style={{ color: audit.deploymentStatus === 'live' ? '#10B981' : '#EF4444' }}>
            Deployment: {audit.deploymentStatus}
          </Text>
        )}
        {audit.summary.map((item, i) => <Text key={i} className="mt-3 font-body text-sm leading-6 text-muted">• {item}</Text>)}
      </View>
    ) : null}
    <ViewShot ref={shot} options={{ format: 'png', quality: 1, result: 'tmpfile' }} onLayout={() => setReady(true)} style={{ backgroundColor: '#09090B' }}>
      <View className="rounded-card border border-amber/50 bg-card p-6"><Text className="font-mono text-xs tracking-widest text-amber">HACKMATE / SCORECARD</Text><View className="my-5 items-center"><Award size={42} color="#F59E0B" /><Text className="mt-3 text-center font-title text-xl text-ink">Scorecard & Percentile Certificate</Text><Text className="mt-2 font-label text-emerald">{data.evaluationCount ? `Top ${topPercentage(data)}%` : 'Not evaluated'}</Text></View><View className="rounded-control bg-surface p-5"><Text className="text-center font-title text-2xl text-ink">{session.name}</Text><Text className="mt-5 text-center font-mono text-4xl text-amber">{f(data.totalScore)} / 100</Text><Text className="mt-4 text-center font-mono text-sm text-ink">Rank #{data.rank} of {data.totalTeams}</Text><Text className="mt-2 text-center font-mono text-xs text-muted">Percentile {f(data.percentile)}</Text></View><Text className="mt-4 text-center font-body text-xs text-muted">Published team results • HACKMATE</Text></View>
    </ViewShot>
    <View className="flex-row gap-3">{(['PNG', 'PDF'] as const).map(value => <Pressable key={value} disabled={busy} accessibilityRole="radio" accessibilityState={{ checked: format === value }} onPress={() => setFormat(value)} className={`flex-1 rounded-control border p-3 ${format === value ? 'border-amber bg-amber/10' : 'border-outline bg-card'}`}><Text className="text-center font-mono text-ink">{value}</Text></Pressable>)}</View>
    {exportError && <Text accessibilityRole="alert" className="font-body text-sm text-rose">{exportError}</Text>}
    {!data.evaluationCount && <Text className="font-body text-sm text-muted">A scored evaluation is required to export a performance certificate.</Text>}
    <Pressable disabled={busy || !ready || !data.evaluationCount} onPress={() => { void share(); }} className="rounded-control bg-amber p-4 disabled:opacity-40"><Text className="text-center font-title text-surface">{busy ? 'Preparing certificate…' : `Share / Save for LinkedIn · ${format}`}</Text></Pressable>
  </ScrollView>;
}
