import { useState } from 'react';
import { Redirect } from 'expo-router';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowRight, CheckCircle2, ShieldCheck, Shield, LogOut } from 'lucide-react-native';
import type { Role } from '@hackmate/shared/types';
import { login, signOut, useSession } from '../src/lib/api';

const copy: Record<Role, { title: string; subtitle: string }> = {
  judge: { title: 'Judge Terminal Access', subtitle: 'Sign in with your event ID, assigned email and 6-character judge PIN to score tables.' },
  team: { title: 'Private Team Access', subtitle: 'Enter your assigned Team ID and 6-character table PIN to access your team account.' },
  organizer: { title: 'Organizer Command', subtitle: 'Sign in with your organizer email and password.' },
};

export default function LoginScreen() {
  const session = useSession();
  const [role, setRole] = useState<Role>('team');
  const [fields, setFields] = useState({ email: '', password: '', teamCode: '', pin: '', hackathonId: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = (key: keyof typeof fields, value: string): void => setFields((current) => ({ ...current, [key]: value }));
  const submit = async (): Promise<void> => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await login(role, fields); setFields((current) => ({ ...current, pin: '', password: '' })); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not sign in'); }
    finally { setBusy(false); }
  };
  if (session?.role === 'team') return <Redirect href="/(team)/scorecard" />;
  if (session) return <SafeAreaView className="flex-1 bg-surface"><View className="flex-1 justify-center gap-6 px-6">
    <CheckCircle2 size={40} color="#10B981" /><Text className="font-display text-3xl text-ink">Welcome, {session.name}</Text>
    <Text className="font-body text-base text-muted">Your {session.role} account is signed in.</Text>
    <Text className="font-body text-sm text-muted">Use the desktop organizer console to manage your event.</Text>
    <Pressable accessibilityRole="button" onPress={() => { void signOut().catch((reason: Error) => setError(reason.message)); }} className="flex-row items-center justify-center gap-3 rounded-control bg-amber p-4"><LogOut color="#09090B" size={20} /><Text className="font-label text-surface">Switch account</Text></Pressable>
    {error && <Text accessibilityRole="alert" className="font-body text-rose">{error}</Text>}
  </View></SafeAreaView>;
  return <SafeAreaView className="flex-1 bg-surface"><KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingVertical: 24, justifyContent: 'space-between' }}>
      <View className="gap-6">
        <View className="flex-row items-center justify-between gap-3">
          <View className="flex-row items-center gap-3"><View className="h-10 w-10 items-center justify-center rounded-control border border-outline bg-card"><Shield size={21} color="#F59E0B" /></View>
            <View><Text className="font-label text-xs text-muted">HACKATHON JUDGING</Text><Text className="font-title text-lg text-ink">Obsidian Judge</Text></View>
          </View><View className="rounded-full border border-outline bg-card px-3 py-1"><Text className="font-mono text-xs text-emerald">NATIVE</Text></View>
        </View>
        <View className="flex-row gap-1 rounded-control border border-outline bg-card p-1">
          {(['judge', 'team', 'organizer'] as const).map((item) => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: role === item }} disabled={busy} onPress={() => { setRole(item); setError(null); setFields((current) => ({ ...current, password: '', pin: '' })); }} className={`min-h-11 flex-1 items-center justify-center rounded-lg py-3 ${role === item ? 'bg-amber' : ''}`}><Text className={`font-label text-sm ${role === item ? 'text-surface' : 'text-muted'}`}>{item[0]!.toUpperCase() + item.slice(1)}</Text></Pressable>)}
        </View>
      </View>
      <View className="gap-6 pb-4 pt-12">
        <View className="gap-2"><Text className="font-display text-[28px] leading-9 text-ink">{copy[role].title}</Text><Text className="font-body text-sm leading-6 text-muted">{copy[role].subtitle}</Text></View>
        <View className="gap-4 rounded-card border border-outline bg-card p-4">
          {role === 'judge' && <View className="gap-2"><Text className="font-label text-xs text-muted">Hackathon ID</Text><TextInput accessibilityLabel="Hackathon ID" value={fields.hackathonId} onChangeText={(value) => field('hackathonId', value)} placeholder="Event ID from your organizer" placeholderTextColor="#71717A" autoCapitalize="none" autoCorrect={false} maxLength={24} className="min-h-12 rounded-control border border-outline bg-raised px-4 py-3 font-mono text-sm text-ink" /></View>}
          <View className="gap-2"><Text className="font-label text-xs text-muted">{role === 'team' ? 'Team ID' : 'Email address'}</Text>
            <TextInput accessibilityLabel={role === 'team' ? 'Team ID' : 'Email address'} value={role === 'team' ? fields.teamCode : fields.email} onChangeText={(value) => field(role === 'team' ? 'teamCode' : 'email', value)} placeholder={role === 'team' ? 'HACK-XXXXXXXX-T14' : 'you@example.com'} placeholderTextColor="#71717A" autoCapitalize={role === 'team' ? 'characters' : 'none'} autoCorrect={false} keyboardType={role === 'team' ? 'default' : 'email-address'} autoComplete={role === 'team' ? 'off' : 'email'} className="min-h-12 rounded-control border border-outline bg-raised px-4 py-3 font-mono text-sm text-ink" />
          </View>
          <View className="gap-2"><View className="flex-row justify-between"><Text className="font-label text-xs text-muted">{role === 'organizer' ? 'Password' : `6-Character ${role === 'team' ? 'Table' : 'Judge'} PIN`}</Text>{role !== 'organizer' && <Text className="font-mono text-xs text-muted">{fields.pin.length} / 6</Text>}</View>
            <TextInput accessibilityLabel={role === 'organizer' ? 'Password' : 'PIN'} value={role === 'organizer' ? fields.password : fields.pin} onChangeText={(value) => field(role === 'organizer' ? 'password' : 'pin', role === 'organizer' ? value : value.toUpperCase())} secureTextEntry placeholder="••••••" placeholderTextColor="#71717A" maxLength={role === 'organizer' ? 72 : 6} autoCapitalize={role === 'organizer' ? 'none' : 'characters'} autoCorrect={false} onSubmitEditing={() => { void submit(); }} className="min-h-12 rounded-control border border-outline bg-raised px-4 py-3 font-mono text-xl tracking-widest text-ink" />
          </View>
        </View>
        {error && <Text accessibilityRole="alert" className="font-body text-sm text-rose">{error}</Text>}
        <View className="gap-4"><Pressable accessibilityRole="button" accessibilityState={{ busy, disabled: busy }} disabled={busy} onPress={() => { void submit(); }} className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control bg-amber px-6 py-4 ${busy ? 'opacity-60' : 'active:opacity-80'}`}>
          {busy ? <ActivityIndicator color="#09090B" /> : <><Text className="font-label text-base text-surface">Enter Hackathon</Text><ArrowRight color="#09090B" size={20} /></>}
        </Pressable><View className="flex-row items-center justify-center gap-2"><ShieldCheck color="#10B981" size={16} /><Text className="font-label text-xs text-muted">Private, role-based access</Text></View></View>
      </View>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
}
