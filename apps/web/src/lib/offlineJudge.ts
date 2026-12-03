'use client';

import { teamMetadata } from '@hackmate/shared/teamMetadata';
import type {
  CheckpointStatus,
  EvaluationSyncInput,
  JudgeBundle,
  MentorNote,
  MyEvaluation,
  StaffIdentity,
} from './api';

const DB_NAME = 'hackmate_offline_v2';
const DB_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
const OUTBOX_STORE = 'outbox';

export interface JudgeSnapshot {
  scopeKey: string;
  bundle: JudgeBundle;
  myEvaluations: MyEvaluation[];
  myMentorNotes: MentorNote[];
  updatedAt: number;
}

function cleanBundle(bundle: JudgeBundle): JudgeBundle {
  return {
    ...bundle,
    teams: bundle.teams.map(({ id, hackathonId, teamCode, name, tableNumber, ...metadata }) => ({
      id, hackathonId, teamCode, name, tableNumber, ...teamMetadata(metadata),
    })),
  };
}

export interface OfflineEvaluationOutboxItem {
  id: string;
  kind: 'evaluation';
  scopeKey: string;
  hackathonId: string;
  staffEmail: string;
  teamId: string;
  teamName: string;
  tableNumber: string;
  roundNumber: number;
  createdAt: string;
  payload: EvaluationSyncInput;
  audioBlob?: Blob;
  audioUploadKey?: string;
}

export interface OfflineMentorOutboxItem {
  id: string;
  kind: 'mentor_note';
  scopeKey: string;
  hackathonId: string;
  staffEmail: string;
  teamId: string;
  teamName: string;
  tableNumber: string;
  roundNumber: number;
  createdAt: string;
  payload: {
    clientSubmissionId?: string;
    teamId: string;
    roundNumber: number;
    checkpointStatus: CheckpointStatus;
    note: string;
    suggestions: string[];
  };
}

export type OfflineOutboxItem = OfflineEvaluationOutboxItem | OfflineMentorOutboxItem;

export function staffScopeKey(staff: Pick<StaffIdentity, 'hackathonId' | 'email' | 'role'>): string {
  return `${staff.hackathonId}:${staff.email.trim().toLowerCase()}:${staff.role}`;
}

function openOfflineDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
          db.createObjectStore(SNAPSHOT_STORE, { keyPath: 'scopeKey' });
        }
        if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
          const store = db.createObjectStore(OUTBOX_STORE, { keyPath: 'id' });
          store.createIndex('byScope', 'scopeKey', { unique: false });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export async function saveJudgeSnapshot(
  scopeKey: string,
  snapshot: {
    bundle: JudgeBundle;
    myEvaluations: MyEvaluation[];
    myMentorNotes: MentorNote[];
  },
): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
    const store = tx.objectStore(SNAPSHOT_STORE);
    const record: JudgeSnapshot = {
      scopeKey,
      bundle: cleanBundle(snapshot.bundle),
      myEvaluations: snapshot.myEvaluations,
      myMentorNotes: snapshot.myMentorNotes,
      updatedAt: Date.now(),
    };
    store.put(record);
    await txDone(tx);
  } catch {
    // Best-effort offline cache
  } finally {
    db.close();
  }
}

export async function loadJudgeSnapshot(scopeKey: string): Promise<JudgeSnapshot | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  try {
    return await new Promise<JudgeSnapshot | null>((resolve) => {
      const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
      const request = tx.objectStore(SNAPSHOT_STORE).get(scopeKey);
      request.onsuccess = () => {
        const snapshot = request.result as JudgeSnapshot | undefined;
        resolve(snapshot ? { ...snapshot, bundle: cleanBundle(snapshot.bundle) } : null);
      };
      request.onerror = () => resolve(null);
    });
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function listOfflineOutbox(scopeKey: string): Promise<OfflineOutboxItem[]> {
  const db = await openOfflineDb();
  if (!db) return [];
  try {
    return await new Promise<OfflineOutboxItem[]>((resolve) => {
      const tx = db.transaction(OUTBOX_STORE, 'readonly');
      const store = tx.objectStore(OUTBOX_STORE);
      const index = store.index('byScope');
      const request = index.getAll(scopeKey);
      request.onsuccess = () => {
        const items = ((request.result as OfflineOutboxItem[] | undefined) ?? []).slice();
        items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        resolve(items);
      };
      request.onerror = () => resolve([]);
    });
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function saveEvaluationOutboxItem(
  item: Omit<OfflineEvaluationOutboxItem, 'id' | 'kind'>,
): Promise<OfflineEvaluationOutboxItem | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  const id = `eval:${item.scopeKey}:${item.teamId}:${item.roundNumber}`;
  const fullItem: OfflineEvaluationOutboxItem = {
    ...item,
    id,
    kind: 'evaluation',
    ...(item.audioBlob ? { audioUploadKey: item.audioUploadKey ?? `${item.teamId}-${Date.now()}` } : {}),
  };
  try {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    tx.objectStore(OUTBOX_STORE).put(fullItem);
    await txDone(tx);
    return fullItem;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function enqueueMentorOutboxItem(
  item: Omit<OfflineMentorOutboxItem, 'id' | 'kind'>,
): Promise<OfflineMentorOutboxItem | null> {
  const db = await openOfflineDb();
  if (!db) return null;
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const id = `mentor:${item.scopeKey}:${item.teamId}:${Date.now()}:${randomSuffix}`;
  const fullItem: OfflineMentorOutboxItem = {
    ...item,
    id,
    kind: 'mentor_note',
  };
  try {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    tx.objectStore(OUTBOX_STORE).put(fullItem);
    await txDone(tx);
    return fullItem;
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function removeOfflineOutboxItem(item: OfflineOutboxItem): Promise<void> {
  const db = await openOfflineDb();
  if (!db) return;
  try {
    const tx = db.transaction(OUTBOX_STORE, 'readwrite');
    const store = tx.objectStore(OUTBOX_STORE);
    const request = store.get(item.id);
    request.onsuccess = () => {
      const current = request.result as OfflineOutboxItem | undefined;
      if (current?.createdAt === item.createdAt) store.delete(item.id);
    };
    await txDone(tx);
  } catch {
    // Ignore storage cleanup error
  } finally {
    db.close();
  }
}
