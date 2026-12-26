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
  authVersion?:number;
  staffId?:string;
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
  authVersion?:number;
  staffId?:string;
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
  if (!db) {
    try { localStorage.setItem('hackmate.snapshot:' + scopeKey, JSON.stringify({ ...snapshot, scopeKey, updatedAt: Date.now() })); } catch {}
    return;
  }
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
  if (!db) {
    try { return JSON.parse(localStorage.getItem('hackmate.snapshot:' + scopeKey) ?? 'null'); } catch { return null; }
  }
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

const fallbackKey = (id: string) => 'hackmate.queue:' + id;
function localRows(scope: string): OfflineOutboxItem[] {
  try {
    return Object.keys(localStorage).filter(key => key.startsWith('hackmate.queue:')).flatMap(key => {
      const row = JSON.parse(localStorage.getItem(key) ?? 'null');
      if (row?.scopeKey !== scope) return [];
      if (row.audioData) {
        const bytes = Uint8Array.from(atob(row.audioData.split(',')[1]), c => c.charCodeAt(0));
        row.audioBlob = new Blob([bytes], { type: row.audioType });
      }
      return [row];
    });
  } catch { return []; }
}
async function persist<T extends OfflineOutboxItem>(item: T): Promise<T | null> {
  const db = await openOfflineDb();
  if (db) {
    try {
      const tx = db.transaction(OUTBOX_STORE, 'readwrite');
      tx.objectStore(OUTBOX_STORE).put(item);
      await txDone(tx);
      return item;
    } catch { /* Try browser storage if IndexedDB is unavailable. */ }
    finally { db.close(); }
  }
  try {
    const audio = item.kind === 'evaluation' ? item.audioBlob : undefined;
    const audioData = audio && await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(audio);
    });
    localStorage.setItem(fallbackKey(item.id), JSON.stringify({ ...item, audioBlob: undefined, audioData, audioType: audio?.type }));
    return item;
  } catch { return null; }
}

export async function listOfflineOutbox(scopeKey: string, staffId: string): Promise<OfflineOutboxItem[]> {
  const rows = localRows(scopeKey);
  const db = await openOfflineDb();
  if (db) {
    try {
      const request = db.transaction(OUTBOX_STORE, 'readonly').objectStore(OUTBOX_STORE).index('byScope').getAll(scopeKey);
      rows.push(...await new Promise<OfflineOutboxItem[]>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = reject;
      }));
    } finally { db.close(); }
  }
  return rows.filter(item=>!item.staffId || item.staffId===staffId).sort((a,b) => a.createdAt.localeCompare(b.createdAt));
}

export function saveEvaluationOutboxItem(item: Omit<OfflineEvaluationOutboxItem, 'id' | 'kind'>) {
  return persist<OfflineEvaluationOutboxItem>({ ...item, kind:'evaluation',
    id: ['eval',item.scopeKey,item.roundNumber,item.teamId,item.createdAt].join(':') });
}

export function enqueueMentorOutboxItem(item: Omit<OfflineMentorOutboxItem, 'id' | 'kind'>) {
  return persist<OfflineMentorOutboxItem>({ ...item, kind:'mentor_note',
    id: item.payload.clientSubmissionId ?? ['mentor',item.scopeKey,item.roundNumber,item.teamId,item.createdAt].join(':') });
}

export async function removeOfflineOutboxItem(item: OfflineOutboxItem): Promise<void> {
  try { localStorage.removeItem(fallbackKey(item.id)); } catch {}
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
