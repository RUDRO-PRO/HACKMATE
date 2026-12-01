import { useSyncExternalStore } from 'react';
import * as SecureStore from 'expo-secure-store';
import * as FileSystem from 'expo-file-system/legacy';
import { z } from 'zod';
import type { Role } from '@hackmate/shared/types';

export const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/$/, '');
const sessionSchema = z.object({
  token: z.string().min(1), role: z.enum(['judge', 'team', 'organizer']),
  id: z.string(), name: z.string(), hackathonId: z.string().optional(), apiBase: z.string(),
});
export type Session = z.infer<typeof sessionSchema>;
let session: Session | null = null;
const listeners = new Set<() => void>();
export const getSession = (): Session | null => session;
export const subscribeSession = (listener: () => void): (() => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useSession = (): Session | null => useSyncExternalStore(subscribeSession, getSession, getSession);
export const scopeOf = (value: Session): string => `${value.apiBase}|${value.hackathonId ?? ''}|${value.id}`;
const publish = (): void => { for (const listener of listeners) listener(); };

export async function restoreSession(): Promise<void> {
  const saved = await SecureStore.getItemAsync('hackmate.session');
  session = null;
  if (saved) {
    try {
      const parsed = sessionSchema.parse(JSON.parse(saved));
      session = parsed.apiBase === API_BASE ? parsed : null;
    } catch { await SecureStore.deleteItemAsync('hackmate.session'); }
  }
  publish();
}

export async function signOut(): Promise<void> {
  await SecureStore.deleteItemAsync('hackmate.session');
  session = null;
  publish();
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function parseResponse<T>(status: number, value: unknown, schema: z.ZodType<T>): T {
  const envelope = z.object({ success: z.boolean(), data: z.unknown().optional(), error: z.object({ message: z.string() }).optional() }).safeParse(value);
  if (!envelope.success) throw new ApiError(status, 'The server returned an invalid response');
  if (status < 200 || status >= 300 || !envelope.data.success) {
    throw new ApiError(status, envelope.data.error?.message ?? 'Request failed');
  }
  return schema.parse(envelope.data.data);
}

function apiUrl(path: string): string {
  if (!/^https?:\/\/[^/]+/.test(API_BASE)) throw new Error('Set EXPO_PUBLIC_API_URL to your API server address');
  if (!__DEV__ && !API_BASE.startsWith('https://')) throw new Error('The API address must use HTTPS');
  return `${API_BASE}${path}`;
}

export async function request<T>(path: string, schema: z.ZodType<T>, options: { body?: unknown; session?: Session | null; method?: string } = {}): Promise<T> {
  const auth = options.session === undefined ? session : options.session;
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 20_000);
  try {
    const response = await fetch(apiUrl(path), {
      method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
      headers: { Accept: 'application/json', ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(auth ? { Authorization: `Bearer ${auth.token}` } : {}) },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }), signal: abort.signal,
    });
    return parseResponse(response.status, await response.json(), schema);
  } finally { clearTimeout(timeout); }
}

export async function login(role: Role, fields: { email: string; password: string; teamCode: string; pin: string; hackathonId: string }): Promise<Session> {
  const body = role === 'judge' ? { email: fields.email.trim().toLowerCase(), pin: fields.pin.toUpperCase(), hackathonId: fields.hackathonId.trim() }
    : role === 'team' ? { teamCode: fields.teamCode.trim().toUpperCase(), pin: fields.pin.toUpperCase() }
      : { email: fields.email.trim().toLowerCase(), password: fields.password };
  const identity = z.object({ id: z.string(), name: z.string(), hackathonId: z.string().optional() });
  const response = await request(`/api/auth/${role}/login`, z.object({ token: z.string(), judge: identity.optional(), team: identity.optional(), organizer: identity.optional() }), { body, session: null });
  const user = response[role];
  if (!user || (role === 'judge' && !user.hackathonId)) throw new Error('Incomplete sign-in response');
  const next = sessionSchema.parse({ token: response.token, role, ...user, apiBase: API_BASE });
  await SecureStore.setItemAsync('hackmate.session', JSON.stringify(next));
  session = next;
  publish();
  return next;
}

export async function uploadAudio(auth: Session, uri: string, uploadKey: string): Promise<string> {
  const task = FileSystem.createUploadTask(apiUrl('/api/judge/audio'), uri, {
    httpMethod: 'POST', uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
    headers: { Authorization: `Bearer ${auth.token}`, 'Content-Type': 'audio/mp4', 'X-Upload-Key': uploadKey },
  });
  const timeout = setTimeout(() => { void task.cancelAsync().catch(() => undefined); }, 60_000);
  try {
    const response = await task.uploadAsync();
    if (!response) throw new Error('Audio upload was interrupted');
    const data = parseResponse(response.status, JSON.parse(response.body), z.object({ path: z.string().regex(/^\/api\/judge\/audio\/[a-f0-9]{24}$/) }));
    return apiUrl(data.path);
  } finally { clearTimeout(timeout); }
}
