import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import * as FileSystem from 'expo-file-system/legacy';
import { z } from 'zod';

export type StaffRole = 'judge' | 'mentor';
export type MobileRole = 'staff' | 'team' | 'organizer';
export type CheckpointStatus = 'on_track' | 'needs_help' | 'blocked';

export const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');

const sessionSchema = z.object({
  authVersion:z.number().optional(),
  token: z.string().min(1),
  role: z.enum(['judge', 'mentor', 'team', 'organizer']),
  id: z.string(),
  name: z.string(),
  email: z.string().optional(),
  hackathonId: z.string().optional(),
  apiBase: z.string(),
});
export type Session = z.infer<typeof sessionSchema>;

const discoveredEventSchema = z.object({
  hackathonId: z.string(),
  hackathonName: z.string(),
  eventDate: z.string(),
  status: z.enum(['live', 'published']),
  activeRound: z.number().int().min(1).max(5),
  role: z.enum(['judge', 'mentor']),
  staffName: z.string(),
});
export type DiscoveredEvent = z.infer<typeof discoveredEventSchema>;

export const myEvaluationSchema = z.object({
  id: z.string(),
  serialNumber: z.number().int().positive(),
  teamId: z.string(),
  teamName: z.string().optional(),
  tableNumber: z.union([z.string(), z.number().transform(String)]).optional(),
  roundNumber: z.number().int().min(1).max(5).default(1),
  scores: z.record(z.string(), z.number().nullable()),
  scoreGiven: z.number().nullable(),
  quickTags: z.array(z.string()),
  note: z.string().default(''),
  rawComment: z.string().default(''),
  voiceAudioUrl: z.string().default(''),
  clientUpdatedAt: z.string(),
  updatedAt: z.string(),
});
export type MyEvaluation = z.infer<typeof myEvaluationSchema>;

export const mentorNoteSchema = z.object({
  _id: z.string(),
  hackathonId: z.string(),
  teamId: z.string(),
  mentorId: z.string(),
  mentorName: z.string(),
  roundNumber: z.number().int().min(1).max(5),
  checkpointStatus: z.enum(['on_track', 'needs_help', 'blocked']),
  note: z.string().default(''),
  suggestions: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MentorNote = z.infer<typeof mentorNoteSchema>;

let session: Session | null = null;
const listeners = new Set<() => void>();
export const getSession = (): Session | null => session;
export const subscribeSession = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const useSession = (): Session | null => useSyncExternalStore(subscribeSession, getSession, getSession);
export const scopeOf = (value: Session): string => `${value.apiBase}|${value.hackathonId ?? ''}|${value.role}|${value.id}${value.authVersion ? "|v"+value.authVersion : ""}`;
const publish = (): void => { for (const listener of listeners) listener(); };

export async function restoreSession(): Promise<void> {
  const saved = await SecureStore.getItemAsync('hackmate.session');
  session = null;
  if (saved) {
    try {
      const parsed = sessionSchema.parse(JSON.parse(saved));
      session = parsed.apiBase === API_BASE ? parsed : null;
    } catch {
      await SecureStore.deleteItemAsync('hackmate.session');
    }
  }
  publish();
}

export async function signOut(): Promise<void> {
  await SecureStore.deleteItemAsync('hackmate.session');
  session = null;
  publish();
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function parseResponse<T>(status: number, value: unknown, schema: z.ZodType<T>): T {
  const envelope = z.object({
    success: z.boolean(),
    data: z.unknown().optional(),
    error: z.object({
      message: z.string(),
      issues: z.array(z.object({ path: z.array(z.union([z.string(), z.number()])).optional(), message: z.string().optional() })).optional(),
    }).optional(),
  }).safeParse(value);
  if (!envelope.success) throw new ApiError(status, 'The server returned an invalid response');
  if (status < 200 || status >= 300 || !envelope.data.success) {
    const err = envelope.data.error;
    const issues = err?.issues?.length
      ? `: ${err.issues.map((i) => `${i.path?.join('.') ?? ''} ${i.message ?? ''}`.trim()).join('; ')}`
      : '';
    throw new ApiError(status, `${err?.message ?? 'Request failed'}${issues}`);
  }
  return schema.parse(envelope.data.data);
}

function apiUrl(path: string): string {
  if (!/^https?:\/\/[^/]+/.test(API_BASE)) throw new Error('Set EXPO_PUBLIC_API_URL to your API server address');
  if (!__DEV__ && !API_BASE.startsWith('https://')) throw new Error('The API address must use HTTPS');
  return `${API_BASE}${path}`;
}

const TRANSIENT_STATUSES = new Set([502, 503, 504]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  options: {
    body?: unknown;
    session?: Session | null;
    method?: string;
    timeout?: number;
    retries?: number;
    onColdStart?: () => void;
  } = {},
): Promise<T> {
  const auth = options.session === undefined ? session : options.session;
  const method = options.method ?? (options.body === undefined ? 'GET' : 'POST');
  const maxRetries = options.retries ?? (method === 'GET' ? 2 : 0);
  const timeoutMs = options.timeout ?? 90_000;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), timeoutMs);
    const coldTimer = options.onColdStart ? setTimeout(() => options.onColdStart?.(), 3_500) : null;
    try {
      const response = await fetch(apiUrl(path), {
        method,
        headers: {
          Accept: 'application/json',
          ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(auth ? { Authorization: `Bearer ${auth.token}` } : {}),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal: abort.signal,
      });

      if (TRANSIENT_STATUSES.has(response.status) && attempt < maxRetries) {
        lastError = new ApiError(response.status, 'Server is waking up. Retrying…');
        await sleep(1_800 * (attempt + 1));
        continue;
      }

      const json: unknown = await response.json().catch(() => null);
      return parseResponse(response.status, json, schema);
    } catch (error) {
      if (abort.signal.aborted) {
        throw new Error('Request timed out while waiting for the API server. Please try again.');
      }
      if (error instanceof TypeError && attempt < maxRetries) {
        lastError = error;
        await sleep(1_800 * (attempt + 1));
        continue;
      }
      throw error;
    } finally {
      clearTimeout(timeout);
      if (coldTimer) clearTimeout(coldTimer);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Request failed');
}

export async function discoverStaff(
  email: string,
  options: { role?: StaffRole; onColdStart?: () => void } = {},
): Promise<DiscoveredEvent[]> {
  return request('/api/judge/discover', z.array(discoveredEventSchema), {
    method: 'POST',
    session: null,
    retries: 1,
    timeout: 90_000,
    onColdStart: options.onColdStart,
    body: {
      email: email.trim().toLowerCase(),
      ...(options.role ? { role: options.role } : {}),
    },
  });
}

export async function loginStaff(
  fields: { email: string; hackathonId: string; pin: string; role?: StaffRole },
  options: { onColdStart?: () => void } = {},
): Promise<Session> {
  const identity = z.object({
    authVersion:z.number().optional(),
    id: z.string(),
    name: z.string(),
    email: z.string().optional(),
    hackathonId: z.string(),
    role: z.enum(['judge', 'mentor']),
    verified: z.boolean().optional(),
  });
  const response = await request(
    '/api/judge/login',
    z.object({ token: z.string(), staff: identity.optional(), judge: identity.optional() }),
    {
      method: 'POST',
      session: null,
      timeout: 90_000,
      onColdStart: options.onColdStart,
      body: {
        email: fields.email.trim().toLowerCase(),
        hackathonId: fields.hackathonId.trim(),
        pin: fields.pin.trim().toUpperCase(),
        ...(fields.role ? { role: fields.role } : {}),
      },
    },
  );
  const user = response.staff ?? response.judge;
  if (!user) throw new Error('Incomplete sign-in response');
  const next = sessionSchema.parse({
    token: response.token,
    role: user.role,
    id: user.id, authVersion:user.authVersion??0,
    name: user.name,
    email: user.email,
    hackathonId: user.hackathonId,
    apiBase: API_BASE,
  });
  await SecureStore.setItemAsync('hackmate.session', JSON.stringify(next));
  session = next;
  publish();
  return next;
}

export async function login(
  role: 'team' | 'organizer',
  fields: { email: string; password: string; teamCode: string; pin: string },
  options: { onColdStart?: () => void } = {},
): Promise<Session> {
  const body =
    role === 'team'
      ? { teamCode: fields.teamCode.trim().toUpperCase(), pin: fields.pin.trim().toUpperCase() }
      : { email: fields.email.trim().toLowerCase(), password: fields.password };
  const identity = z.object({ id: z.string(), name: z.string(), hackathonId: z.string().optional() });
  const response = await request(
    `/api/auth/${role}/login`,
    z.object({ token: z.string(), team: identity.optional(), organizer: identity.optional() }),
    { body, session: null, timeout: 90_000, onColdStart: options.onColdStart },
  );
  const user = response[role];
  if (!user) throw new Error('Incomplete sign-in response');
  const next = sessionSchema.parse({ token: response.token, role, ...user, apiBase: API_BASE });
  await SecureStore.setItemAsync('hackmate.session', JSON.stringify(next));
  session = next;
  publish();
  return next;
}

export async function uploadAudio(auth: Session, uri: string, uploadKey: string): Promise<string> {
  const task = FileSystem.createUploadTask(apiUrl('/api/judge/audio'), uri, {
    httpMethod: 'POST',
    uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'audio/mp4', 'X-Upload-Key': uploadKey },
  });
  const timeout = setTimeout(() => { void task.cancelAsync().catch(() => undefined); }, 90_000);
  try {
    const response = await task.uploadAsync();
    if (!response) throw new Error('Audio upload was interrupted');
    const data = parseResponse(
      response.status,
      JSON.parse(response.body),
      z.object({ path: z.string().regex(/^\/api\/judge\/audio\/[a-f0-9]{24}$/) }),
    );
    return apiUrl(data.path);
  } finally {
    clearTimeout(timeout);
  }
}
