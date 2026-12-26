import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import NetInfo from '@react-native-community/netinfo';
import { onlineManager } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, getSession, mentorNoteSchema, myEvaluationSchema, request, scopeOf, uploadAudio, type Session } from './api';
import {
  bundleSchema,
  cacheBundle,
  cacheMyEvaluations,
  cacheMyMentorNotes,
  clearMentor, mentorQueue, listEvaluations,
  markConflict,
  markError,
  markSynced,
  rememberUpload,
  type EvaluationDraft,
} from './offlineDb';

interface SyncState {
  online: boolean;
  running: boolean;
  coldStart: boolean;
  error: string | null;
  needsLogin: boolean;
}

let state: SyncState = { online: false, running: false, coldStart: false, error: null, needsLogin: false };
const listeners = new Set<() => void>();
const publish = (next: Partial<SyncState>): void => {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
};
export const useSyncState = (): SyncState =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    () => state,
    () => state,
  );

let current: Promise<void> | null = null;
let requested = false;
const isCurrent = (auth: Session): boolean => getSession()?.token === auth.token;
const isStaff = (auth: Session | null): auth is Session => auth?.role === 'judge' || auth?.role === 'mentor';

export async function refreshBundle(auth: Session): Promise<void> {
  publish({ coldStart: false });
  try {
    const bundle = await request('/api/judge/hackathon-bundle?version=2', bundleSchema, {
      session: auth,
      timeout: 90_000,
      onColdStart: () => { if (isCurrent(auth)) publish({ coldStart: true }); },
    });
    if (bundle.hackathon.id !== auth.hackathonId) throw new Error('The server returned a different event');
    await cacheBundle(scopeOf(auth), bundle);
  } finally {
    if (isCurrent(auth)) publish({ coldStart: false });
  }
}

export async function refreshHistory(auth: Session): Promise<void> {
  if (auth.role === 'judge') {
    const list = await request('/api/judge/my-evaluations', z.array(myEvaluationSchema), {
      session: auth,
      timeout: 90_000,
      onColdStart: () => { if (isCurrent(auth)) publish({ coldStart: true }); },
    });
    await cacheMyEvaluations(scopeOf(auth), list);
  } else if (auth.role === 'mentor') {
    const list = await request('/api/judge/my-mentor-notes', z.array(mentorNoteSchema), {
      session: auth,
      timeout: 90_000,
      onColdStart: () => { if (isCurrent(auth)) publish({ coldStart: true }); },
    });
    await cacheMyMentorNotes(scopeOf(auth), list);
  }
  if (isCurrent(auth)) publish({ coldStart: false });
}

const ackSchema = z.array(
  z.object({
    teamId: z.string(),
    roundNumber: z.number().int().min(1).max(5).optional(),
    clientUpdatedAt: z.iso.datetime(),
    status: z.enum(['synced', 'ignored']),
  }),
);

async function drain(): Promise<void> {
  do {
    requested = false;
    const auth = getSession();
    if (!isStaff(auth) || !state.online || AppState.currentState !== 'active') return;
    publish({ running: true, error: null });
    try {
      const access=await request('/api/judge/session',z.object({authVersion:z.number()}),{session:auth});
      if(!isCurrent(auth)) return;
      if(access.authVersion!==(auth.authVersion??0)){
        publish({needsLogin:true,error:'Access changed. Sign in again to continue.'});
        return;
      }
    } catch(error) {
      if(isCurrent(auth)) publish({needsLogin:error instanceof ApiError && [401,403].includes(error.status),
        error:error instanceof Error ? error.message : 'Could not verify access. Your queue is saved.'});
      return;
    }
    if (auth.role === 'mentor') {
      const scope = scopeOf(auth);
      const notes = await mentorQueue(scope);
      for (const note of notes) {
        if (!isCurrent(auth) || !state.online) return;
        await request('/api/judge/mentor-notes', mentorNoteSchema, {session:auth, body:JSON.parse(note.payload), timeout:90000});
        await clearMentor(scope, note.id);
      }
      if (notes.length && isCurrent(auth)) await refreshHistory(auth);
      continue;
    }
    const rows = await listEvaluations(scopeOf(auth), true);
    let syncedAny = false;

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
        const roundNumber = payload.roundNumber ?? row.round_number ?? 1;
        const results = await request('/api/judge/evaluations/sync', ackSchema, {
          session: auth,
          timeout: 90_000,
          onColdStart: () => { if (isCurrent(auth)) publish({ coldStart: true }); },
          body: {
            evaluations: [
              {
                teamId: payload.teamId,
                roundNumber,
                scores: payload.scores,
                quickTags: payload.quickTags,
                rawComment: payload.rawComment,
                voiceAudioUrl: audioUrl ?? payload.voiceAudioUrl ?? '',
                clientSubmissionId: [auth.hackathonId,roundNumber,auth.id,payload.teamId,payload.clientUpdatedAt].join(':'),
                clientUpdatedAt: payload.clientUpdatedAt,
              },
            ],
          },
        });
        if (isCurrent(auth)) publish({ coldStart: false });
        const ack = results.find(
          (result) => result.teamId === row.team_id && (result.roundNumber ?? 1) === row.round_number,
        );
        if (!ack || ack.status !== 'synced' || ack.clientUpdatedAt !== row.version) {
          if (ack?.status === 'ignored') await markConflict(row, ack.clientUpdatedAt);
          throw new Error('A newer score exists on the server. Review this team and save again.');
        }
        await markSynced(row);
        syncedAny = true;
        if (isCurrent(auth)) publish({ needsLogin: false });
      } catch (error) {
        if (isCurrent(auth)) publish({ coldStart: false });
        const message = error instanceof Error ? error.message : 'Sync failed';
        await markError(row, message);
        if (isCurrent(auth)) publish({ error: message, needsLogin: error instanceof ApiError && [401,403].includes(error.status) });
        if (error instanceof ApiError && [401, 403, 409].includes(error.status)) return;
      }
    }

    if (syncedAny && isCurrent(auth)) {
      await refreshHistory(auth).catch(() => undefined);
    }
  } while (requested);
}

export function syncNow(): Promise<void> {
  requested = true;
  if (!current) {
    current = drain()
      .catch((error: unknown) => {
        publish({ error: error instanceof Error ? error.message : 'Could not read the sync queue' });
      })
      .finally(() => {
        current = null;
        publish({ running: false, coldStart: false });
      });
  }
  return current;
}

export function startSyncEngine(): () => void {
  publish({ error: null, needsLogin: false, coldStart: false });
  let stopped = false;
  let refreshing = false;

  const refresh = async (): Promise<void> => {
    const auth = getSession();
    if (stopped || refreshing || !state.online || !isStaff(auth) || AppState.currentState !== 'active') return;
    refreshing = true;
    try {
      await refreshBundle(auth);
      await refreshHistory(auth);
      if (isCurrent(auth)) publish({ needsLogin: false });
    } catch (error) {
      if (isCurrent(auth)) {
        publish({
          error: error instanceof Error ? error.message : 'Could not refresh event data',
          needsLogin: error instanceof ApiError && (error.status === 401 || error.status === 403),
        });
      }
      if (error instanceof ApiError && [401, 403].includes(error.status)) return;
    } finally {
      refreshing = false;
    }
    if (!stopped && isStaff(auth)) void syncNow();
  };

  const unsubscribe = NetInfo.addEventListener((network) => {
    const online = network.isConnected === true && network.isInternetReachable !== false;
    publish({ online });
    onlineManager.setOnline(online);
    if (online) void refresh();
  });
  const appState = AppState.addEventListener('change', (next) => { if (next === 'active') void refresh(); });
  const retry = setInterval(() => {
    const auth = getSession();
    if (state.online && !state.needsLogin && isStaff(auth)) void syncNow();
  }, 30_000);
  return () => {
    stopped = true;
    unsubscribe();
    appState.remove();
    clearInterval(retry);
  };
}
