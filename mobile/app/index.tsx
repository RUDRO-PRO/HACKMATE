import { useState, type ComponentProps } from 'react';
import { Redirect } from 'expo-router';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  EyeOff,
  LogOut,
  Mail,
  Radio,
  Shield,
  ShieldCheck,
  UserCheck,
} from 'lucide-react-native';
import {
  discoverStaff,
  login,
  loginStaff,
  signOut,
  useSession,
  type DiscoveredEvent,
  type MobileRole,
} from '../src/lib/api';

const copy: Record<MobileRole, { title: string; subtitle: string }> = {
  staff: {
    title: 'Judge & Mentor Access',
    subtitle: 'Enter your invited email to discover your live hackathons, then sign in with your 6-character PIN.',
  },
  team: {
    title: 'Private Team Access',
    subtitle: 'Enter your assigned Team ID and 6-character PIN to view your team scorecard.',
  },
  organizer: {
    title: 'Organizer Command',
    subtitle: 'Sign in with your organizer email and password.',
  },
};

function SecretField(props: ComponentProps<typeof TextInput>) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return (
    <View>
      <TextInput {...props} secureTextEntry={!visible} />
      <Pressable accessibilityRole="button"
        accessibilityLabel={`${visible ? 'Hide' : 'Show'} ${props.accessibilityLabel}`}
        onPress={() => setVisible(value => !value)}
        className="absolute right-0 top-0 bottom-0 w-12 items-center justify-center">
        <Icon size={19} color="#ccc" />
      </Pressable>
    </View>
  );
}

export default function LoginScreen() {
  const session = useSession();
  const [role, setRole] = useState<MobileRole>('staff');
  const [staffStep, setStaffStep] = useState<'email' | 'pin'>('email');
  const [discovered, setDiscovered] = useState<DiscoveredEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<DiscoveredEvent | null>(null);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const [fields, setFields] = useState({ email: '', password: '', teamCode: '', pin: '' });
  const [busy, setBusy] = useState(false);
  const [coldStart, setColdStart] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const field = (key: keyof typeof fields, value: string): void =>
    setFields((current) => ({ ...current, [key]: value }));

  const resetStaffDiscovery = (): void => {
    setStaffStep('email');
    setSelectedEvent(null);
    setDiscovered([]);
    setSearchedOnce(false);
    setFields((curr) => ({ ...curr, pin: '' }));
  };

  const discover = async (): Promise<void> => {
    if (busy) return;
    const normalized = fields.email.trim().toLowerCase();
    if (!normalized) {
      setError('Enter your invited email address.');
      return;
    }
    setBusy(true);
    setColdStart(false);
    setError(null);
    try {
      const events = await discoverStaff(normalized, { onColdStart: () => setColdStart(true) });
      setDiscovered(events);
      setSearchedOnce(true);
      if (events.length === 0) {
        setError('No live hackathons found for this email. Draft events remain hidden until the organizer goes live.');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not discover hackathons');
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  };

  const submitStaffPin = async (): Promise<void> => {
    if (busy || !selectedEvent) return;
    setBusy(true);
    setColdStart(false);
    setError(null);
    try {
      await loginStaff(
        {
          email: fields.email,
          hackathonId: selectedEvent.hackathonId,
          pin: fields.pin,
          role: selectedEvent.role,
        },
        { onColdStart: () => setColdStart(true) },
      );
      setFields((current) => ({ ...current, pin: '' }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in');
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  };

  const submitTeamOrOrganizer = async (): Promise<void> => {
    if (busy || role === 'staff') return;
    setBusy(true);
    setColdStart(false);
    setError(null);
    try {
      await login(role, fields, { onColdStart: () => setColdStart(true) });
      setFields((current) => ({ ...current, pin: '', password: '' }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not sign in');
    } finally {
      setBusy(false);
      setColdStart(false);
    }
  };

  if (session?.role === 'team') return <Redirect href="/(team)/scorecard" />;
  if (session?.role === 'judge' || session?.role === 'mentor') return <Redirect href="/(judge)/home" />;

  if (session) {
    return (
      <SafeAreaView className="flex-1 bg-surface">
        <View className="flex-1 justify-center gap-6 px-6">
          <CheckCircle2 size={40} color="#10B981" />
          <Text className="font-display text-3xl text-ink">Welcome, {session.name}</Text>
          <Text className="font-body text-base text-muted">Your {session.role} account is signed in.</Text>
          <Text className="font-body text-sm text-muted">
            Use the web organizer console to configure rounds, import teams, and manage staff.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              void signOut().catch((reason: Error) => setError(reason.message));
            }}
            className="flex-row items-center justify-center gap-3 rounded-control bg-amber p-4"
          >
            <LogOut color="#09090B" size={20} />
            <Text className="font-label text-surface">Switch account</Text>
          </Pressable>
          {error && (
            <Text accessibilityRole="alert" className="font-body text-rose">
              {error}
            </Text>
          )}
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-surface">
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 16, paddingVertical: 24, justifyContent: 'space-between' }}
        >
          <View className="gap-6">
            <View className="flex-row items-center justify-between gap-3">
              <View className="flex-row items-center gap-3">
                <View className="h-10 w-10 items-center justify-center rounded-control border border-outline bg-card">
                  <Shield size={21} color="#F59E0B" />
                </View>
                <View>
                  <Text className="font-label text-xs text-muted">HACKMATE 2.0</Text>
                  <Text className="font-title text-lg text-ink">Obsidian Judge</Text>
                </View>
              </View>
              <View className="rounded-full border border-outline bg-card px-3 py-1">
                <Text className="font-mono text-xs text-emerald">NATIVE</Text>
              </View>
            </View>

            <View className="flex-row gap-1 rounded-control border border-outline bg-card p-1">
              {(
                [
                  { key: 'staff', label: 'Judge / Mentor' },
                  { key: 'team', label: 'Team' },
                  { key: 'organizer', label: 'Organizer' },
                ] as const
              ).map(({ key, label }) => (
                <Pressable
                  key={key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: role === key }}
                  disabled={busy}
                  onPress={() => {
                    setRole(key);
                    setError(null);
                    setColdStart(false);
                    setFields((current) => ({ ...current, password: '', pin: '' }));
                    resetStaffDiscovery();
                  }}
                  className={`min-h-11 flex-1 items-center justify-center rounded-lg px-2 py-3 ${role === key ? 'bg-amber' : ''}`}
                >
                  <Text className={`font-label text-xs ${role === key ? 'text-surface' : 'text-muted'}`}>{label}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          <View className="gap-5 pb-4 pt-8">
            <View className="gap-2">
              <Text className="font-display text-[28px] leading-9 text-ink">{copy[role].title}</Text>
              <Text className="font-body text-sm leading-6 text-muted">{copy[role].subtitle}</Text>
            </View>

            {role === 'staff' ? (
              staffStep === 'email' ? (
                <View className="gap-4">
                  <View className="gap-4 rounded-card border border-outline bg-card p-4">
                    <View className="flex-row items-center justify-between">
                      <Text className="font-mono text-xs text-amber">STEP 1 OF 2</Text>
                      <Text className="font-body text-xs text-muted">Email Discovery</Text>
                    </View>
                    <View className="gap-2">
                      <Text className="font-label text-xs text-muted">Invited email address</Text>
                      <View className="flex-row items-center gap-2 rounded-control border border-outline bg-raised px-3">
                        <Mail size={16} color="#A1A1AA" />
                        <TextInput
                          accessibilityLabel="Invited email address"
                          value={fields.email}
                          onChangeText={(value) => {
                            field('email', value);
                            if (searchedOnce) {
                              setDiscovered([]);
                              setSearchedOnce(false);
                            }
                            setError(null);
                          }}
                          placeholder="Email address"
                          placeholderTextColor="#71717A"
                          autoCapitalize="none"
                          autoCorrect={false}
                          keyboardType="email-address"
                          autoComplete="email"
                          onSubmitEditing={() => { void discover(); }}
                          className="min-h-12 flex-1 py-3 font-mono text-sm text-ink"
                        />
                      </View>
                    </View>
                  </View>

                  {coldStart && busy && (
                    <View className="flex-row items-center gap-3 rounded-control border border-amber/40 bg-card p-3">
                      <ActivityIndicator size="small" color="#F59E0B" />
                      <Text className="flex-1 font-body text-xs text-amber">
                        Waking up the Render API server — free-tier cold starts can take up to 60 seconds…
                      </Text>
                    </View>
                  )}

                  {error && (
                    <Text accessibilityRole="alert" className="font-body text-sm text-rose">
                      {error}
                    </Text>
                  )}

                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() => { void discover(); }}
                    className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control bg-amber px-6 py-4 ${busy ? 'opacity-60' : 'active:opacity-80'}`}
                  >
                    {busy ? (
                      <ActivityIndicator color="#09090B" />
                    ) : (
                      <>
                        <Text className="font-label text-base text-surface">Find Live Hackathons</Text>
                        <ArrowRight color="#09090B" size={20} />
                      </>
                    )}
                  </Pressable>

                  {discovered.length > 0 && (
                    <View className="gap-3 pt-2">
                      <Text className="font-mono text-xs uppercase tracking-wider text-muted">
                        Select an invited event ({discovered.length})
                      </Text>
                      {discovered.map((ev) => {
                        const isMentor = ev.role === 'mentor';
                        return (
                          <Pressable
                            key={`${ev.hackathonId}:${ev.role}`}
                            accessibilityRole="button"
                            onPress={() => {
                              setSelectedEvent(ev);
                              setStaffStep('pin');
                              setError(null);
                              field('pin', '');
                            }}
                            className="gap-3 rounded-card border border-outline bg-card p-4 active:bg-raised"
                          >
                            <View className="flex-row items-start justify-between gap-2">
                              <View className="flex-1 gap-1">
                                <Text className="font-title text-base text-ink">{ev.hackathonName}</Text>
                                <View className="flex-row items-center gap-1.5">
                                  <Calendar size={12} color="#A1A1AA" />
                                  <Text className="font-body text-xs text-muted">
                                    {new Date(ev.eventDate).toLocaleDateString()} • {ev.staffName}
                                  </Text>
                                </View>
                              </View>
                              <View
                                className={`flex-row items-center gap-1 rounded-full px-2.5 py-1 ${
                                  isMentor ? 'bg-sky-500/15' : 'bg-amber/15'
                                }`}
                              >
                                {isMentor ? (
                                  <UserCheck size={12} color="#38BDF8" />
                                ) : (
                                  <ClipboardCheck size={12} color="#F59E0B" />
                                )}
                                <Text
                                  className="font-mono text-[10px] font-bold uppercase"
                                  style={{ color: isMentor ? '#38BDF8' : '#F59E0B' }}
                                >
                                  {ev.role.toUpperCase()}
                                </Text>
                              </View>
                            </View>
                            <View className="flex-row items-center justify-between border-t border-outline pt-2.5">
                              <View className="flex-row items-center gap-1.5">
                                <Radio size={12} color="#4EDEA3" />
                                <Text className="font-mono text-xs text-emerald-ink">
                                  {ev.status.toUpperCase()} • ROUND {ev.activeRound}
                                </Text>
                              </View>
                              <Text className="font-label text-xs text-amber">Enter PIN →</Text>
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  )}
                </View>
              ) : (
                selectedEvent && (
                  <View className="gap-4">
                    <Pressable
                      accessibilityRole="button"
                      disabled={busy}
                      onPress={() => {
                        setStaffStep('email');
                        setError(null);
                      }}
                      className="flex-row items-center gap-2 self-start py-1"
                    >
                      <ArrowLeft size={16} color="#A1A1AA" />
                      <Text className="font-label text-xs text-muted">Change event or email</Text>
                    </Pressable>

                    <View className="gap-2 rounded-card border border-outline bg-card p-4">
                      <View className="flex-row items-center justify-between gap-2">
                        <Text className="flex-1 font-title text-base text-ink">{selectedEvent.hackathonName}</Text>
                        <Text
                          className="rounded-full px-2.5 py-1 font-mono text-[10px] font-bold uppercase"
                          style={{
                            backgroundColor: selectedEvent.role === 'mentor' ? 'rgba(56,189,248,0.15)' : 'rgba(245,158,11,0.15)',
                            color: selectedEvent.role === 'mentor' ? '#38BDF8' : '#F59E0B',
                          }}
                        >
                          {selectedEvent.role.toUpperCase()}
                        </Text>
                      </View>
                      <Text className="font-body text-xs text-muted">
                        {fields.email.trim().toLowerCase()} • Active Round {selectedEvent.activeRound}
                      </Text>
                    </View>

                    <View className="gap-2 rounded-card border border-outline bg-card p-4">
                      <View className="flex-row justify-between">
                        <Text className="font-label text-xs text-muted">6-Character PIN</Text>
                        <Text className="font-mono text-xs text-muted">{fields.pin.length} / 6</Text>
                      </View>
                      <SecretField
                        accessibilityLabel="6-character PIN"
                        value={fields.pin}
                        onChangeText={(value) => field('pin', value.toUpperCase())}
                        autoComplete="current-password"
                        placeholder="••••••"
                        placeholderTextColor="#71717A"
                        maxLength={6}
                        autoCapitalize="characters"
                        autoCorrect={false}
                        autoFocus
                        onSubmitEditing={() => { void submitStaffPin(); }}
                        className="min-h-12 rounded-control border border-outline bg-raised pl-4 pr-12 py-3 text-center font-mono text-xl tracking-widest text-ink"
                      />
                    </View>

                    {coldStart && busy && (
                      <View className="flex-row items-center gap-3 rounded-control border border-amber/40 bg-card p-3">
                        <ActivityIndicator size="small" color="#F59E0B" />
                        <Text className="flex-1 font-body text-xs text-amber">
                          Signing in — Render cold starts may take up to 60 seconds…
                        </Text>
                      </View>
                    )}

                    {error && (
                      <Text accessibilityRole="alert" className="font-body text-sm text-rose">
                        {error}
                      </Text>
                    )}

                    <Pressable
                      accessibilityRole="button"
                      disabled={busy || fields.pin.trim().length !== 6}
                      onPress={() => { void submitStaffPin(); }}
                      className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control bg-amber px-6 py-4 ${
                        busy || fields.pin.trim().length !== 6 ? 'opacity-50' : 'active:opacity-80'
                      }`}
                    >
                      {busy ? (
                        <ActivityIndicator color="#09090B" />
                      ) : (
                        <>
                          <Text className="font-label text-base text-surface">
                            Enter {selectedEvent.role === 'mentor' ? 'Mentor' : 'Judge'} Workspace
                          </Text>
                          <ArrowRight color="#09090B" size={20} />
                        </>
                      )}
                    </Pressable>
                  </View>
                )
              )
            ) : (
              <View className="gap-4">
                <View className="gap-4 rounded-card border border-outline bg-card p-4">
                  <View className="gap-2">
                    <Text className="font-label text-xs text-muted">
                      {role === 'team' ? 'Team ID' : 'Email address'}
                    </Text>
                    <TextInput
                      accessibilityLabel={role === 'team' ? 'Team ID' : 'Email address'}
                      value={role === 'team' ? fields.teamCode : fields.email}
                      onChangeText={(value) => field(role === 'team' ? 'teamCode' : 'email', value)}
                      placeholder={role === 'team' ? 'Team ID' : 'Email address'}
                      placeholderTextColor="#71717A"
                      autoCapitalize={role === 'team' ? 'characters' : 'none'}
                      autoCorrect={false}
                      keyboardType={role === 'team' ? 'default' : 'email-address'}
                      autoComplete={role === 'team' ? 'off' : 'email'}
                      className="min-h-12 rounded-control border border-outline bg-raised px-4 py-3 font-mono text-sm text-ink"
                    />
                  </View>

                  <View className="gap-2">
                    <View className="flex-row justify-between">
                      <Text className="font-label text-xs text-muted">
                        {role === 'organizer' ? 'Password' : '6-Character Team PIN'}
                      </Text>
                      {role !== 'organizer' && (
                        <Text className="font-mono text-xs text-muted">{fields.pin.length} / 6</Text>
                      )}
                    </View>
                    <SecretField key={role}
                      accessibilityLabel={role === 'organizer' ? 'Password' : 'PIN'}
                      value={role === 'organizer' ? fields.password : fields.pin}
                      onChangeText={(value) =>
                        field(role === 'organizer' ? 'password' : 'pin', role === 'organizer' ? value : value.toUpperCase())
                      }
                      autoComplete="current-password"
                      placeholder="••••••"
                      placeholderTextColor="#71717A"
                      maxLength={role === 'organizer' ? undefined : 6}
                      autoCapitalize={role === 'organizer' ? 'none' : 'characters'}
                      autoCorrect={false}
                      onSubmitEditing={() => { void submitTeamOrOrganizer(); }}
                      className="min-h-12 rounded-control border border-outline bg-raised pl-4 pr-12 py-3 font-mono text-xl tracking-widest text-ink"
                    />
                  </View>
                </View>

                {coldStart && busy && (
                  <View className="flex-row items-center gap-3 rounded-control border border-amber/40 bg-card p-3">
                    <ActivityIndicator size="small" color="#F59E0B" />
                    <Text className="flex-1 font-body text-xs text-amber">
                      Waking up the Render API server (may take up to 60 seconds)…
                    </Text>
                  </View>
                )}

                {error && (
                  <Text accessibilityRole="alert" className="font-body text-sm text-rose">
                    {error}
                  </Text>
                )}

                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => { void submitTeamOrOrganizer(); }}
                  className={`min-h-14 flex-row items-center justify-center gap-3 rounded-control bg-amber px-6 py-4 ${busy ? 'opacity-60' : 'active:opacity-80'}`}
                >
                  {busy ? (
                    <ActivityIndicator color="#09090B" />
                  ) : (
                    <>
                      <Text className="font-label text-base text-surface">Enter Hackathon</Text>
                      <ArrowRight color="#09090B" size={20} />
                    </>
                  )}
                </Pressable>
              </View>
            )}

            <View className="flex-row items-center justify-center gap-2 pt-2">
              <ShieldCheck color="#10B981" size={16} />
              <Text className="font-label text-xs text-muted">Private, role-based access</Text>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
