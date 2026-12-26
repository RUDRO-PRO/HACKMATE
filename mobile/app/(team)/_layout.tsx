import { createContext, useContext, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Redirect, Tabs } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Award, BarChart3, LogOut } from 'lucide-react-native';
import { z } from 'zod';
import { ApiError, getSession, request, scopeOf, signOut, useSession, type Session } from '../../src/lib/api';

const score = z.number().min(0).max(100.01);
const publishedSchema = z.object({
  locked: z.literal(false), teamId: z.string(), totalScore: score, rawAvgScore: score, normalizedScore: score,
  team: z.object({ githubUrl: z.string().optional(), liveUrl: z.string().optional() }).optional(),
  rank: z.number().int().positive(), totalTeams: z.number().int().positive(), percentile: score, evaluationCount: z.number().int().nonnegative(),
  categoryScores: z.record(z.string(), z.number().nonnegative()),
  winnerGap: z.record(z.string(), z.object({ label: z.string(), maxScore: z.number().positive(), teamScore: z.number().nonnegative(), topThreeAverage: z.number().nonnegative(), gap: z.number().nonnegative() })),
  aiFeedback: z.object({ workedWell: z.array(z.string()), marksCut: z.array(z.string()), nextSteps: z.array(z.string()), winningGapSummary: z.string() }),
  githubAudit: z.object({ commitHealth: z.string(), readmeScore: score, deploymentStatus: z.enum(['live', 'down', 'missing']), summary: z.array(z.string()) }).nullable(),
}).refine((value) => value.rank <= value.totalTeams && Object.keys(value.categoryScores).every((key) => Boolean(value.winnerGap[key])), 'Invalid scorecard categories or rank');
const responseSchema = z.union([z.object({ locked: z.literal(true), message: z.string() }), publishedSchema]);
export type PublishedScorecard = z.infer<typeof publishedSchema>;
export const topPercentage = (report: PublishedScorecard): number => Math.max(1, Math.ceil(report.rank / report.totalTeams * 100));
export const formatScore = (value: number): string => Number(value.toFixed(1)).toString();
interface TeamContextValue {
  session: Session;
  data: z.infer<typeof responseSchema> | undefined;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  refresh: () => void;
}
const TeamContext = createContext<TeamContextValue | null>(null);
export function useTeamScorecard(): TeamContextValue {
  const context = useContext(TeamContext);
  if (!context) throw new Error('Team scorecard context is required');
  return context;
}

export default function TeamLayout() {
  const session = useSession();
  const client = useQueryClient();
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const query = useQuery({
    queryKey: ['team-scorecard', session ? scopeOf(session) : '', session?.token],
    enabled: session?.role === 'team', networkMode: 'always', staleTime: 0, gcTime: 0,
    retry: (count, error) => !(error instanceof ApiError && [401, 403, 409].includes(error.status)) && count < 1,
    queryFn: async () => {
      if (session?.role !== 'team') throw new Error('Team sign-in required');
      setColdStart(false);
      try {
        const data = await request('/api/team/scorecard', responseSchema, {
          session,
          timeout: 90_000,
          onColdStart: () => setColdStart(true),
        });
        if (!data.locked && data.teamId !== session.id) throw new Error('Scorecard does not match your team');
        return data;
      } finally {
        setColdStart(false);
      }
    },
  });
  useEffect(() => {
    if (query.error instanceof ApiError && query.error.status === 401 && getSession()?.token === session?.token) {
      void signOut().then(() => client.removeQueries({ queryKey: ['team-scorecard'] })).catch(() => setLogoutError('Session expired. Please retry signing out.'));
    }
  }, [query.error, session?.token, client]);
  const logout = async (): Promise<void> => {
    if (leaving) return;
    setLeaving(true); setLogoutError(null);
    try { await signOut(); client.removeQueries({ queryKey: ['team-scorecard'] }); }
    catch { setLogoutError('Could not sign out. Please try again.'); }
    finally { setLeaving(false); }
  };
  if (!session || session.role !== 'team') return <Redirect href={session?.role === 'judge' || session?.role === 'mentor' ? '/(judge)/home' : '/'} />;
  return <TeamContext.Provider value={{ session, data: query.data, loading: query.isPending, refreshing: query.isFetching, error: query.error ? query.error.message : null, refresh: () => { void query.refetch(); } }}>
    {coldStart && <View className="bg-amber/15 px-4 py-2"><Text className="text-center font-body text-xs text-amber">Waking up Render API server (may take up to 60s)…</Text></View>}
    {logoutError && <View className="bg-rose-dim p-3"><Text accessibilityRole="alert" className="font-body text-xs text-rose-ink">{logoutError}</Text></View>}
    <Tabs screenOptions={{
      headerStyle: { backgroundColor: '#09090B' }, headerTintColor: '#F4F4F5', headerShadowVisible: false,
      headerTitleStyle: { fontFamily: 'PlusJakartaSans_700Bold', fontSize: 17 },
      sceneStyle: { backgroundColor: '#09090B' }, tabBarStyle: { backgroundColor: '#121216', borderTopColor: '#252529' },
      tabBarActiveTintColor: '#F59E0B', tabBarInactiveTintColor: '#A1A1AA', tabBarLabelStyle: { fontFamily: 'PlusJakartaSans_600SemiBold', fontSize: 11 },
      headerRight: () => <Pressable accessibilityRole="button" accessibilityLabel="Log out of team account" disabled={leaving} onPress={() => { void logout(); }} className="mr-4 flex-row items-center gap-2 rounded-lg px-2 py-3">{leaving ? <ActivityIndicator size="small" color="#A1A1AA" /> : <LogOut size={17} color="#A1A1AA" />}<Text className="font-label text-xs text-muted">Logout</Text></Pressable>,
    }} initialRouteName="scorecard">
      <Tabs.Screen name="scorecard" options={{ title: 'Private Scorecard', tabBarLabel: 'Scorecard', tabBarIcon: ({ color, size }) => <BarChart3 size={size} color={color} /> }} />
      <Tabs.Screen name="compare" options={{ title: 'Comparison & Export', tabBarLabel: 'Compare & Export', tabBarIcon: ({ color, size }) => <Award size={size} color={color} /> }} />
    </Tabs>
  </TeamContext.Provider>;
}
