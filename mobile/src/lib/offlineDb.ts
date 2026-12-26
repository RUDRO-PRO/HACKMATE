import { heldWork, moveReviewedWork, type HeldWork } from './reviewQueue';
import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as SQLite from 'expo-sqlite';
import { z } from 'zod';
import { teamMetadata } from '@hackmate/shared/teamMetadata';
import { mentorNoteSchema, myEvaluationSchema, type MentorNote, type MyEvaluation } from './api';

const criterionSchema = z.object({
  id: z.string(),
  name: z.string(),
  maxScore: z.number().positive(),
});

const roundSchema = z.object({
  roundNumber: z.number().int().min(1).max(5),
  name: z.string(),
  criteria: z.array(criterionSchema).min(1),
  isActive: z.boolean(),
  totalMaxScore: z.number().positive(),
  weight: z.number().positive().default(1),
});

export type BundleRound = z.infer<typeof roundSchema>;

export const bundleSchema = z.object({
  hackathon: z.object({
    id: z.string(),
    name: z.string(),
    date: z.string(),
    roundClosed: z.boolean().optional(),
    status: z.enum(['draft', 'live', 'published']),
    normalizationEnabled: z.boolean(),
    rubric: z.array(z.object({ id: z.string(), label: z.string(), maxScore: z.number().positive() })).min(1),
    rounds: z.array(roundSchema).min(1).optional(),
    activeRound: z.number().int().min(1).max(5).default(1),
  }),
  teams: z.array(
    z.object({
      id: z.string(),
      hackathonId: z.string(),
      teamCode: z.string(),
      name: z.string(),
      tableNumber: z.union([z.string(), z.number().transform(String)]),
      githubUrl: z.string().nullish(),
      liveUrl: z.string().nullish(),
      track: z.string().nullish(),
      projectTitle: z.string().nullish(),
      problemStatement: z.string().nullish(),
      members: z.array(z.string()).nullish(),
      leaderName: z.string().nullish(),
    }).transform(({ id, hackathonId, teamCode, name, tableNumber, ...metadata }) => ({
      id, hackathonId, teamCode, name, tableNumber, ...teamMetadata(metadata),
    })),
  ),
});

export type Bundle = z.infer<typeof bundleSchema>;
export type BundleTeam = Bundle['teams'][number];

export function getBundleRounds(bundle: Bundle): BundleRound[] {
  if (bundle.hackathon.rounds?.length) return bundle.hackathon.rounds;
  return [
    {
      roundNumber: 1,
      name: 'Round 1',
      criteria: bundle.hackathon.rubric.map((c) => ({ id: c.id, name: c.label, maxScore: c.maxScore })),
      isActive: (bundle.hackathon.activeRound ?? 1) === 1,
      totalMaxScore: bundle.hackathon.rubric.reduce((sum, c) => sum + c.maxScore, 0),
      weight: 1,
    },
  ];
}

export interface EvaluationDraft {
  teamId: string;
  roundNumber: number;
  scores: Record<string, number | null>;
  quickTags: string[];
  rawComment: string;
  voiceAudioUrl: string;
  clientUpdatedAt: string;
}

export interface QueueRow {
  scope: string;
  team_id: string;
  round_number: number;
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
export const subscribeDb = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const notify = (): void => { for (const listener of listeners) listener(); };

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!database) {
    database = (async () => {
      const db = await SQLite.openDatabaseAsync('obsidian-judge.db');
      await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 5000;
        CREATE TABLE IF NOT EXISTS cached_bundle (
          scope TEXT PRIMARY KEY NOT NULL,
          payload TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS outbox_queue_v2 (
          scope TEXT NOT NULL,
          team_id TEXT NOT NULL,
          round_number INTEGER NOT NULL DEFAULT 1,
          payload TEXT NOT NULL,
          local_voice_uri TEXT,
          uploaded_audio_url TEXT,
          version TEXT NOT NULL,
          status TEXT NOT NULL CHECK(status IN ('pending', 'synced')),
          last_error TEXT,
          server_version TEXT,
          PRIMARY KEY(scope, team_id, round_number)
        );
        CREATE INDEX IF NOT EXISTS outbox_v2_status ON outbox_queue_v2(scope, status);
        CREATE TABLE IF NOT EXISTS mentor_outbox (
          scope TEXT NOT NULL, id TEXT NOT NULL, payload TEXT NOT NULL, PRIMARY KEY(scope,id)
        );
        CREATE TABLE IF NOT EXISTS cached_history (
          scope TEXT PRIMARY KEY NOT NULL,
          evaluations_json TEXT,
          mentor_notes_json TEXT,
          updated_at TEXT NOT NULL
        );
      `);
      // Migrate legacy v1 outbox rows once if present
      const legacyExists = await db.getFirstAsync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'outbox_queue'",
      );
      if (legacyExists) {
        await db.execAsync(`
          INSERT OR IGNORE INTO outbox_queue_v2(scope, team_id, round_number, payload, local_voice_uri, uploaded_audio_url, version, status, last_error, server_version)
          SELECT scope, team_id, 1, payload, local_voice_uri, uploaded_audio_url, version, status, last_error, server_version FROM outbox_queue;
          DROP TABLE outbox_queue;
        `);
      }
      return db;
    })().catch((error: unknown) => {
      database = undefined;
      throw error;
    });
  }
  return database;
}

export async function cacheBundle(scope: string, bundle: Bundle): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'INSERT INTO cached_bundle(scope, payload, updated_at) VALUES (?, ?, ?) ON CONFLICT(scope) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at',
    scope,
    JSON.stringify(bundleSchema.parse(bundle)),
    new Date().toISOString(),
  );
  notify();
}

export async function readBundle(scope: string): Promise<Bundle | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM cached_bundle WHERE scope = ?', scope);
  return row ? bundleSchema.parse(JSON.parse(row.payload)) : null;
}

export async function cacheMyEvaluations(scope: string, evaluations: MyEvaluation[]): Promise<void> {
  const db = await getDb();
  const validated = z.array(myEvaluationSchema).parse(evaluations);
  await db.runAsync(
    'INSERT INTO cached_history(scope, evaluations_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(scope) DO UPDATE SET evaluations_json = excluded.evaluations_json, updated_at = excluded.updated_at',
    scope,
    JSON.stringify(validated),
    new Date().toISOString(),
  );
  notify();
}

export async function readMyEvaluations(scope: string): Promise<MyEvaluation[]> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ evaluations_json: string | null }>('SELECT evaluations_json FROM cached_history WHERE scope = ?', scope);
  if (!row?.evaluations_json) return [];
  try {
    return z.array(myEvaluationSchema).parse(JSON.parse(row.evaluations_json));
  } catch {
    return [];
  }
}

export async function cacheMyMentorNotes(scope: string, notes: MentorNote[]): Promise<void> {
  const db = await getDb();
  const validated = z.array(mentorNoteSchema).parse(notes);
  await db.runAsync(
    'INSERT INTO cached_history(scope, mentor_notes_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(scope) DO UPDATE SET mentor_notes_json = excluded.mentor_notes_json, updated_at = excluded.updated_at',
    scope,
    JSON.stringify(validated),
    new Date().toISOString(),
  );
  notify();
}

export async function readMyMentorNotes(scope: string): Promise<MentorNote[]> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ mentor_notes_json: string | null }>('SELECT mentor_notes_json FROM cached_history WHERE scope = ?', scope);
  if (!row?.mentor_notes_json) return [];
  try {
    return z.array(mentorNoteSchema).parse(JSON.parse(row.mentor_notes_json));
  } catch {
    return [];
  }
}

export async function listEvaluations(scope: string, pendingOnly = false): Promise<QueueRow[]> {
  const db = await getDb();
  return db.getAllAsync<QueueRow>(
    `SELECT * FROM outbox_queue_v2 WHERE scope = ? ${pendingOnly ? "AND status = 'pending'" : ''} ORDER BY version`,
    scope,
  );
}

export async function saveEvaluation(
  scope: string,
  draft: Omit<EvaluationDraft, 'clientUpdatedAt'>,
  localVoiceUri: string | null,
): Promise<void> {
  const db = await getDb();
  const roundNumber = draft.roundNumber || 1;
  await db.withExclusiveTransactionAsync(async (tx) => {
    const previous = await tx.getFirstAsync<QueueRow>(
      'SELECT * FROM outbox_queue_v2 WHERE scope = ? AND team_id = ? AND round_number = ?',
      scope,
      draft.teamId,
      roundNumber,
    );
    const version = new Date(
      Math.max(
        Date.now(),
        previous ? Date.parse(previous.version) + 1 : 0,
        previous?.server_version ? Date.parse(previous.server_version) + 1 : 0,
      ),
    ).toISOString();
    const sameAudio = previous?.local_voice_uri === localVoiceUri;
    const uploadedUrl = sameAudio ? previous?.uploaded_audio_url ?? draft.voiceAudioUrl : draft.voiceAudioUrl;
    await tx.runAsync(
      `INSERT INTO outbox_queue_v2(scope, team_id, round_number, payload, local_voice_uri, uploaded_audio_url, version, status, last_error)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', NULL)
       ON CONFLICT(scope, team_id, round_number) DO UPDATE SET payload = excluded.payload, local_voice_uri = excluded.local_voice_uri,
       uploaded_audio_url = excluded.uploaded_audio_url, version = excluded.version, status = 'pending', last_error = NULL, server_version = NULL`,
      scope,
      draft.teamId,
      roundNumber,
      JSON.stringify({ ...draft, roundNumber, voiceAudioUrl: uploadedUrl ?? '', clientUpdatedAt: version }),
      localVoiceUri,
      uploadedUrl || null,
      version,
    );
  });
  notify();
}

export async function rememberUpload(row: QueueRow, url: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE outbox_queue_v2 SET uploaded_audio_url = ? WHERE scope = ? AND team_id = ? AND round_number = ? AND version = ?',
    url,
    row.scope,
    row.team_id,
    row.round_number,
    row.version,
  );
}

export async function markSynced(row: QueueRow): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    "UPDATE outbox_queue_v2 SET status = 'synced', last_error = NULL WHERE scope = ? AND team_id = ? AND round_number = ? AND version = ?",
    row.scope,
    row.team_id,
    row.round_number,
    row.version,
  );
  notify();
}

export async function markError(row: QueueRow, message: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE outbox_queue_v2 SET last_error = ? WHERE scope = ? AND team_id = ? AND round_number = ? AND version = ?',
    message,
    row.scope,
    row.team_id,
    row.round_number,
    row.version,
  );
  notify();
}

export async function markConflict(row: QueueRow, serverVersion: string): Promise<void> {
  const db = await getDb();
  await db.runAsync(
    'UPDATE outbox_queue_v2 SET server_version = ? WHERE scope = ? AND team_id = ? AND round_number = ? AND version = ?',
    serverVersion,
    row.scope,
    row.team_id,
    row.round_number,
    row.version,
  );
}

export async function queueMentor(scope: string, id: string, body: object) {
  const db = await getDb();
  await db.runAsync('INSERT INTO mentor_outbox(scope,id,payload) VALUES(?,?,?)', scope, id, JSON.stringify({ ...body, clientSubmissionId:id }));
  notify();
}
export async function mentorQueue(scope: string) {
  const db = await getDb();
  return db.getAllAsync<{id:string; payload:string}>('SELECT id,payload FROM mentor_outbox WHERE scope=? ORDER BY rowid',scope);
}
export async function clearMentor(scope: string, id: string) {
  const db = await getDb();
  await db.runAsync('DELETE FROM mentor_outbox WHERE scope=? AND id=?',scope,id);
  notify();
}

export async function recoverReviewedWork(row:HeldWork,current:string) {
  await moveReviewedWork(await getDb(),row,current);
  notify();
}

export function useOfflineData(scope: string) {
  const client = useQueryClient();
  useEffect(() => subscribeDb(() => { void client.invalidateQueries({ queryKey: ['offline', scope] }); }), [client, scope]);
  return useQuery({
    queryKey: ['offline', scope],
    networkMode: 'always',
    queryFn: async () => ({
      bundle: await readBundle(scope),
      pendingNotes: await mentorQueue(scope),
      held: await heldWork(await getDb(),scope),
      evaluations: await listEvaluations(scope),
      myEvaluations: await readMyEvaluations(scope),
      myMentorNotes: await readMyMentorNotes(scope),
    }),
  });
}
