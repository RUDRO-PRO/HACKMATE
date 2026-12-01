import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, getSession, request, scopeOf, uploadAudio, type Session } from './api';
import { bundleSchema, cacheBundle, listEvaluations, markConflict, markError, markSynced, rememberUpload, type EvaluationDraft } from './offlineDb';

interface SyncState { online: boolean; running: boolean; error: string | null; needsLogin: boolean }
let state: SyncState = { online: false, running: false, error: null, needsLogin: false };
const listeners = new Set<() => void>();
const publish = (next: Partial<SyncState>): void => { state = { ...state, ...next }; for (const listener of listeners) listener(); };
export const useSyncState = (): SyncState => useSyncExternalStore(
  (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => state, () => state,
);
let current: Promise<void> | null = null;
let requested = false;
const isCurrent = (auth: Session): boolean => getSession()?.token === auth.token;

export async function refreshBundle(auth: Session): Promise<void> {
  const bundle = await request('/api/judge/hackathon-bundle', bundleSchema, { session: auth });
  if (bundle.hackathon.id !== auth.hackathonId) throw new Error('The server returned a different event');
  await cacheBundle(scopeOf(auth), bundle);
}

const ackSchema = z.array(z.object({ teamId: z.string(), clientUpdatedAt: z.iso.datetime(), status: z.enum(['synced', 'ignored']) }));

async function drain(): Promise<void> {
  do {
    requested = false;
    const auth = getSession();
    if (auth?.role !== 'judge' || !state.online || AppState.currentState !== 'active') return;
    publish({ running: true, error: null });
    const rows = await listEvaluations(scopeOf(auth), true);
    for (const row of rows) {
      if (!isCurrent(auth) || !state.online || AppState.currentState !== 'active') return;
      try {
        let audioUrl = row.uploaded_audio_url;
        if (row.local_voice_uri && !audioUrl) {
          audioUrl = await uploadAudio(auth, row.local_voice_uri, `${row.team_id}-${Date.parse(row.version)}`);
          await rememberUpload(row, audioUrl);
        }
        if (!isCurrent(auth)) return;
        const payload = JSON.parse(row.payload) as EvaluationDraft;
        const results = await request('/api/judge/evaluations/sync', ackSchema, {
          session: auth, body: [{ ...payload, voiceAudioUrl: audioUrl ?? payload.voiceAudioUrl }],
        });
        const ack = results.find((result) => result.teamId === row.team_id);
        if (!ack || ack.status !== 'synced' || ack.clientUpdatedAt !== row.version) {
          if (ack?.status === 'ignored') await markConflict(row, ack.clientUpdatedAt);
          throw new Error('A newer score exists on the server. Review this team and save again.');
        }
        await markSynced(row);
        if (isCurrent(auth)) publish({ needsLogin: false });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Sync failed';
        await markError(row, message);
        if (isCurrent(auth)) publish({ error: message, needsLogin: error instanceof ApiError && error.status === 401 });
        if (error instanceof ApiError && [401, 403, 409].includes(error.status)) return;
      }
    }
  } while (requested);
}

export function syncNow(): Promise<void> {
  requested = true;
  if (!current) current = drain().catch((error: unknown) => {
    publish({ error: error instanceof Error ? error.message : 'Could not read the sync queue' });
  }).finally(() => { current = null; publish({ running: false }); });
  return current;
}

export function startSyncEngine(): () => void {
  publish({ error: null, needsLogin: false });
  let stopped = false;
  let refreshing = false;
  const refresh = async (): Promise<void> => {
    const auth = getSession();
    if (stopped || refreshing || !state.online || auth?.role !== 'judge' || AppState.currentState !== 'active') return;
    refreshing = true;
    try { await refreshBundle(auth); if (isCurrent(auth)) publish({ needsLogin: false }); }
    catch (error) {
      if (isCurrent(auth)) publish({ error: error instanceof Error ? error.message : 'Could not refresh tables', needsLogin: error instanceof ApiError && error.status === 401 });
      if (error instanceof ApiError && [401, 403].includes(error.status)) return;
    } finally { refreshing = false; }
    if (!stopped) void syncNow();
  };
  const unsubscribe = NetInfo.addEventListener((network) => {
    const online = network.isConnected === true && network.isInternetReachable !== false;
    publish({ online });
    onlineManager.setOnline(online);
    if (online) void refresh();
  });
  const appState = AppState.addEventListener('change', (next) => { if (next === 'active') void refresh(); });
  const retry = setInterval(() => { if (state.online && !state.needsLogin) void syncNow(); }, 30_000);
  return () => { stopped = true; unsubscribe(); appState.remove(); clearInterval(retry); };
}
