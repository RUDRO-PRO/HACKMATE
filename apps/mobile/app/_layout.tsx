import '../global.css';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import { JetBrainsMono_600SemiBold } from '@expo-google-fonts/jetbrains-mono';
import { restoreSession, useSession } from '../src/lib/api';
import { getDb } from '../src/lib/offlineDb';
import { startSyncEngine } from '../src/lib/syncEngine';

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15_000 } } });

export default function RootLayout() {
  const session = useSession();
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [fonts, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    JetBrainsMono_600SemiBold,
  });

  useEffect(() => {
    let active = true;
    setError(null);
    void Promise.all([restoreSession(), getDb()])
      .then(() => { if (active) setReady(true); })
      .catch((reason: unknown) => {
        if (active) setError(reason instanceof Error ? reason.message : 'Could not open local storage');
      });
    return () => { active = false; };
  }, [attempt]);

  const isStaff = session?.role === 'judge' || session?.role === 'mentor';

  useEffect(() => {
    queryClient.clear();
    if (ready && isStaff) return startSyncEngine();
  }, [ready, isStaff, session?.token]);

  if (error || fontError) {
    return (
      <View className="flex-1 items-center justify-center bg-surface px-8">
        <Text className="text-ink">{error ?? fontError?.message}</Text>
        <Pressable onPress={() => setAttempt((value) => value + 1)} className="mt-6 rounded-control bg-amber p-4">
          <Text className="font-label text-surface">Try again</Text>
        </Pressable>
      </View>
    );
  }

  if (!ready || !fonts) {
    return (
      <View className="flex-1 items-center justify-center bg-surface">
        <ActivityIndicator color="#F59E0B" />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style="light" />
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: '#09090B' } }}>
          <Stack.Protected guard={!session}>
            <Stack.Screen name="index" />
          </Stack.Protected>
          <Stack.Protected guard={isStaff}>
            <Stack.Screen name="(judge)/home" />
            <Stack.Screen name="(judge)/scanner" />
            <Stack.Screen name="(judge)/score/[teamId]" />
          </Stack.Protected>
          <Stack.Protected guard={session?.role === 'team'}>
            <Stack.Screen name="(team)" />
          </Stack.Protected>
        </Stack>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
