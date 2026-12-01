import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ArrowLeft, ScanLine } from 'lucide-react-native';
import { z } from 'zod';
import { scopeOf, useSession } from '../../src/lib/api';
import { useOfflineData } from '../../src/lib/offlineDb';

export default function Scanner() {
  const [permission, requestPermission] = useCameraPermissions();
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  const session = useSession();
  const { data } = useOfflineData(session ? scopeOf(session) : '');
  useEffect(() => { const subscription = AppState.addEventListener('change', (next) => setActive(next === 'active')); return () => subscription.remove(); }, []);
  const scan = (value: string): void => {
    if (locked.current || !data?.bundle) return;
    locked.current = true;
    try {
      if (value.length > 2048) throw new Error('This QR code is not a table code');
      let teamCode = value.trim().toUpperCase();
      if (value.trim().startsWith('{')) {
        const qr = z.object({ teamCode: z.string(), hackathonId: z.string().optional() }).parse(JSON.parse(value));
        if (qr.hackathonId && qr.hackathonId !== data.bundle.hackathon.id) throw new Error('This table belongs to another event');
        teamCode = qr.teamCode.trim().toUpperCase();
      }
      const team = data.bundle.teams.find((candidate) => candidate.teamCode.toUpperCase() === teamCode);
      if (!team) throw new Error('Table not found in your downloaded event');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      router.replace({ pathname: '/(judge)/score/[teamId]', params: { teamId: team.id } });
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not read this code'); }
  };
  return <View className="flex-1 bg-surface">
    {permission?.granted && active && !error && <CameraView style={{ position: 'absolute', width: '100%', height: '100%' }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={({ data: value }) => scan(value)} onMountError={() => setError('Camera could not start. Check permission or choose a table from Home.')} />}
    <SafeAreaView className="flex-1"><View className="flex-row items-center gap-4 bg-surface/80 p-4"><Pressable accessibilityRole="button" accessibilityLabel="Back to tables" onPress={() => router.replace('/(judge)/home')} className="rounded-full bg-card p-3"><ArrowLeft color="#F4F4F5" size={22} /></Pressable><Text className="font-title text-lg text-ink">Scan Table QR</Text></View>
      <View className="flex-1 items-center justify-center px-8">
        {!permission?.granted ? <View className="w-full gap-5 rounded-card border border-outline bg-card p-6"><ScanLine color="#F59E0B" size={32} /><Text className="font-title text-xl text-ink">Camera access</Text><Text className="font-body text-sm leading-6 text-muted">Point your camera at a table QR to open its scoring sheet. Matching works offline.</Text><Pressable onPress={() => { void (permission?.canAskAgain === false ? Linking.openSettings() : requestPermission()).catch(() => setError('Could not open camera permission settings')); }} className="rounded-control bg-amber p-4"><Text className="text-center font-label text-surface">{permission?.canAskAgain === false ? 'Open settings' : 'Allow camera'}</Text></Pressable></View>
          : <View pointerEvents="none" className="h-64 w-64 items-center justify-center rounded-3xl border-2 border-amber"><ScanLine size={36} color="#F59E0B" /></View>}
      </View>
      <View className="gap-4 bg-surface/90 p-6"><Text className="text-center font-body text-sm text-ink">{error ?? (data?.bundle ? 'Align the table QR inside the frame' : 'Download your event from Home before scanning')}</Text>{error && <Pressable onPress={() => { locked.current = false; setError(null); }} className="rounded-control bg-amber p-4"><Text className="text-center font-label text-surface">Scan again</Text></Pressable>}<Text className="text-center font-label text-xs text-muted">Matches your downloaded tables • No connection needed</Text></View>
    </SafeAreaView>
  </View>;
}
