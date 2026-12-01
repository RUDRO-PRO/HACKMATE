import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as SQLite from 'expo-sqlite';
import { z } from 'zod';

export const bundleSchema = z.object({
  hackathon: z.object({
    id: z.string(), name: z.string(), date: z.string(), status: z.enum(['draft', 'live', 'published']),
    normalizationEnabled: z.boolean(),
    rubric: z.array(z.object({ id: z.string(), label: z.string(), maxScore: z.number().positive() })).min(1),
  }),
  teams: z.array(z.object({ id: z.string(), hackathonId: z.string(), teamCode: z.string(), name: z.string(), tableNumber: z.number(), githubUrl: z.string(), liveUrl: z.string() })),
});
export type Bundle = z.infer<typeof bundleSchema>;
export interface EvaluationDraft {
  teamId: string;
  scores: Record<string, number>;
  quickTags: string[];
  rawComment: string;
  voiceAudioUrl: string;
  clientUpdatedAt: string;
}
export interface QueueRow {
  scope: string;
  team_id: string;
  payload: string;
  local_voice_uri: string | null;
  uploaded_audio_url: string | null;
  version: string;
  status: 'pending' | 'synced';
  last_error: string | null;
  server_version: string | null;
}
let database: Promise<SQLite.SQLiteDatabase> | undefined;
const listeners = new Set<() => void>();
export const subscribeDb = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const notify = (): void => { for (const listener of listeners) listener(); };

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!database) database = (async () => {
    const db = await SQLite.openDatabaseAsync('obsidian-judge.db');
    await db.execAsync(`
      PRAGMA journal_mode = WAL;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS cached_bundle (
        scope TEXT PRIMARY KEY NOT NULL,
        payload TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS outbox_queue (
        scope TEXT NOT NULL,
        team_id TEXT NOT NULL,
        payload TEXT NOT NULL,
        local_voice_uri TEXT,
        uploaded_audio_url TEXT,
        version TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('pending', 'synced')),
        last_error TEXT,
        server_version TEXT,
        PRIMARY KEY(scope, team_id)
      );
      CREATE INDEX IF NOT EXISTS outbox_status ON outbox_queue(scope, status);
    `);
    return db;
  })().catch((error: unknown) => { database = undefined; throw error; });
  return database;
}

export async function cacheBundle(scope: string, bundle: Bundle): Promise<void> {
  const db = await getDb();
  await db.runAsync('INSERT INTO cached_bundle(scope, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(scope) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at', scope, JSON.stringify(bundleSchema.parse(bundle)), new Date().toISOString());
  notify();
}

export async function readBundle(scope: string): Promise<Bundle | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM cached_bundle WHERE scope = ?', scope);
  return row ? bundleSchema.parse(JSON.parse(row.payload)) : null;
}

export async function listEvaluations(scope: string, pendingOnly = false): Promise<QueueRow[]> {
  const db = await getDb();
  return db.getAllAsync<QueueRow>(`SELECT * FROM outbox_queue WHERE scope = ? ${pendingOnly ? "AND status = 'pending'" : ''} ORDER BY version`, scope);
}

export async function saveEvaluation(scope: string, draft: Omit<EvaluationDraft, 'clientUpdatedAt'>, localVoiceUri: string | null): Promise<void> {
  const db = await getDb();
  await db.withExclusiveTransactionAsync(async (tx) => {
    const previous = await tx.getFirstAsync<QueueRow>('SELECT * FROM outbox_queue WHERE scope = ? AND team_id = ?', scope, draft.teamId);
    const version = new Date(Math.max(Date.now(), previous ? Date.parse(previous.version) + 1 : 0, previous?.server_version ? Date.parse(previous.server_version) + 1 : 0)).toISOString();
    const sameAudio = previous?.local_voice_uri === localVoiceUri;
    const uploadedUrl = sameAudio ? previous?.uploaded_audio_url ?? draft.voiceAudioUrl : draft.voiceAudioUrl;
    await tx.runAsync(`INSERT INTO outbox_queue(scope, team_id, payload, local_voice_uri, uploaded_audio_url, version, status, last_error)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL)
      ON CONFLICT(scope, team_id) DO UPDATE SET payload = excluded.payload, local_voice_uri = excluded.local_voice_uri,
      uploaded_audio_url = excluded.uploaded_audio_url, version = excluded.version, status = 'pending', last_error = NULL, server_version = NULL`,
    scope, draft.teamId, JSON.stringify({ ...draft, voiceAudioUrl: uploadedUrl ?? '', clientUpdatedAt: version }), localVoiceUri, uploadedUrl || null, version);
  });
  notify();
}

export async function rememberUpload(row: QueueRow, url: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE outbox_queue SET uploaded_audio_url = ? WHERE scope = ? AND team_id = ? AND version = ?', url, row.scope, row.team_id, row.version);
}

export async function markSynced(row: QueueRow): Promise<void> {
  const db = await getDb();
  await db.runAsync("UPDATE outbox_queue SET status = 'synced', last_error = NULL WHERE scope = ? AND team_id = ? AND version = ?", row.scope, row.team_id, row.version);
  notify();
}

export async function markError(row: QueueRow, message: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE outbox_queue SET last_error = ? WHERE scope = ? AND team_id = ? AND version = ?', message, row.scope, row.team_id, row.version);
  notify();
}

export async function markConflict(row: QueueRow, serverVersion: string): Promise<void> {
  const db = await getDb();
  await db.runAsync('UPDATE outbox_queue SET server_version = ? WHERE scope = ? AND team_id = ? AND version = ?', serverVersion, row.scope, row.team_id, row.version);
}

export function useOfflineData(scope: string) {
  const client = useQueryClient();
  useEffect(() => subscribeDb(() => { void client.invalidateQueries({ queryKey: ['offline', scope] }); }), [client, scope]);
  return useQuery({
    queryKey: ['offline', scope], networkMode: 'always',
    queryFn: async () => ({ bundle: await readBundle(scope), evaluations: await listEvaluations(scope) }),
  });
}
