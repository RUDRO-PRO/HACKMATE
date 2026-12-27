import { useEffect, useRef, useState } from 'react';
import { api, eventPath, onCacheInvalidate, readSession, useConsole, type SavedTeam, type Overview } from './api';

export function useDebouncedValue<T>(value: T, delayMs = 120): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

export function usePreference<T>(name: string, initial: T) {
  const { session, active } = useConsole();
  const key = 'hackmate.ui:' + session.organizer.id + ':' + active?.id + ':' + name;
  const [value, set] = useState<T>(() => {
    try { const stored = JSON.parse(sessionStorage.getItem(key) ?? 'null'); return typeof stored === typeof initial ? stored ?? initial : initial; } catch { return initial; }
  });
  useEffect(() => { try { sessionStorage.setItem(key, JSON.stringify(value)); } catch {} }, [key, value]);
  return [value, set] as const;
}

type Snapshot = [SavedTeam[], Overview];
const cache = new Map<string, { data?: Snapshot; pending?: Promise<Snapshot> }>();
onCacheInvalidate((eventId) => {
  if (!eventId) { cache.clear(); return; }
  for (const key of cache.keys()) {
    if (key.endsWith(':' + eventId)) cache.delete(key);
  }
});
export function rosterRequest(id: string, token: string, refresh = false) {
  const key = token + ':' + id;
  if (refresh) cache.delete(key);
  const entry = cache.get(key) ?? {};
  cache.set(key, entry);
  if (cache.size > 6) cache.delete(cache.keys().next().value!);
  const path = eventPath(id);
  const request = entry.pending ??= Promise.all([
    api<SavedTeam[]>(path + '/teams', { timeout: 120000 }),
    api<Overview>(path + '/overview', { timeout: 120000 }),
  ]).then(([rows, overview]): Snapshot => {
    if (!overview?.hackathon || overview.hackathon.id !== id || (rows != null && !Array.isArray(rows))) {
      throw new Error('Could not read the roster. Please retry.');
    }
    const teams = (rows ?? []).map(team => {
      if (!team?.id || team.hackathonId !== id || ![team.name, team.teamCode, team.tableNumber].every(v => typeof v === 'string')) {
        throw new Error('Incomplete team record. Refresh the roster.');
      }
      for (const key of ['track', 'leaderName', 'leaderEmail', 'projectTitle', 'problemStatement', 'githubUrl', 'liveUrl'] as const) {
        if (team[key] != null && typeof team[key] !== 'string') throw new Error('Invalid roster data. Please retry.');
      }
      return {
        ...team,
        members: Array.isArray(team.members) ? team.members.filter(name => typeof name === 'string') : [],
        participants: Array.isArray(team.participants) ? team.participants.filter(p => typeof p?.fullName === 'string') : [],
        pin: typeof team.pin === 'string' ? team.pin : null,
      };
    });
    return entry.data = [teams, overview];
  }).finally(() => { delete entry.pending; });
  return { cached: entry.data, request };
}

type Draft = { revision: number; value: string };
const queues = new Map<string, Promise<void>>();
export function useDraft<T>(id: string, value: T, restore: (draft: T) => void, scope = 'setup') {
  const { session } = useConsole();
  const path = '/api/organizer/drafts/' + id + '/' + scope;
  const key = session.organizer.id + path;
  const [status, setStatus] = useState<'loading' | 'saved' | 'saving' | 'failed' | 'conflict'>('loading');
  const [attempt, retry] = useState(0);
  const [ready, setReady] = useState(false);
  const lastFlush = useRef<(() => void) | null>(null);
  useEffect(() => () => lastFlush.current?.(), []);
  const server = useRef<Draft>({ value: '', revision: 0 });
  const initial = useRef(JSON.stringify(value));
  const serialized = JSON.stringify(value);
  const apply = useRef(restore);
  apply.current = restore;
  useEffect(() => {
    if (ready || !id) return;
    let ignore = false;
    async function load() {
      try {
        await queues.get(key);
        const saved = await api<Draft>(path);
        if (ignore) return;
        server.current = saved;
        let local: Draft | null = null;
        try { local = JSON.parse(sessionStorage.getItem(key) ?? 'null'); } catch {}
        const pending = local && local.revision === saved.revision ? local.value : saved.value;
        if (pending) apply.current(JSON.parse(pending));
        setReady(true);
        setStatus(local && local.revision !== saved.revision && local.value !== saved.value ? 'conflict' : 'saved');
      } catch { if (!ignore) setStatus('failed'); }
    }
    void load();
    return () => { ignore = true; };
  }, [key, path, ready, attempt]);

  useEffect(() => {
    if (!ready || !id) return;
    lastFlush.current = null;
    if (!queues.has(key) && serialized === (server.current.value || initial.current)) {
      setStatus(s => s === 'conflict' ? s : 'saved');
      try { sessionStorage.removeItem(key); } catch {}
      return;
    }
    setStatus('saving');
    try { sessionStorage.setItem(key, JSON.stringify({ value: serialized, revision: server.current.revision })); } catch {}
    let current = true;
    let started = false;
    const flush = () => {
      if (started) return;
      started = true;
      const task = (queues.get(key) ?? Promise.resolve()).then(async () => {
        if (readSession()?.token !== session.token) throw new Error('Session changed');
        if (server.current.value !== serialized) {
          const result = await api<{ revision: number }>(path, {
            method: 'POST', body: { revision: server.current.revision, value: serialized },
          });
          server.current = { revision: result.revision, value: serialized };
        }
        if (current) {
          try { sessionStorage.removeItem(key); } catch {}
          setStatus('saved');
        }
      }).catch(() => { if (current) setStatus('failed'); }).finally(() => {
        if (queues.get(key) === task) queues.delete(key);
      });
      queues.set(key, task);
    };
    lastFlush.current = flush;
    const timer = setTimeout(flush, 400);
    return () => { current = false; clearTimeout(timer); };
  }, [ready, serialized, attempt, key, path, id, session.token]);
  return { ready, status, retry: () => retry(n => n + 1) };
}
