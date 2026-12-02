'use client';

import { createContext, useContext } from 'react';
import type { Hackathon, Judge, Team } from '@hackmate/shared/types';

export type { Hackathon, Judge, Team } from '@hackmate/shared/types';
export interface Session { token: string; organizer: { id: string; name: string; email: string } }
export interface TeamInput { name: string; tableNumber: number; githubUrl: string; liveUrl: string; leaderEmail: string; leaderName?: string; members?: string; projectTitle?: string }
export type SavedTeam = Team & { pin: string | null };
export interface Credential { id: string; name: string; teamCode: string; tableNumber: number; pin: string; qrPayload: string }
export interface JudgeProgress extends Judge { evaluationCount: number; lastSyncedAt: string | null }
export interface LeaderboardRow {
  teamId: string; name: string; teamCode: string; tableNumber: number; rank: number;
  rawAvgScore: number; normalizedScore: number; zScore: number; evaluationCount: number;
  categoryScores: Record<string, number>; feedbackStatus: 'ready' | 'pending';
}
export interface Overview {
  hackathon: Hackathon; totalTeams: number; verifiedJudges: number; evaluationCount: number;
  judgedTeams: number; judgingProgress: number; emailEnabled: boolean; emailed: number; emailErrors: number;
}
const base = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000').replace(/\/$/, '');
const sessionKey = `hackmate.organizer:${base}`;
export const activeKey = (id: string): string => `hackmate.active:${base}:${id}`;

export function readSession(): Session | null {
  if (typeof window === 'undefined') return null;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
    if (!value || typeof value !== 'object' || !('token' in value) || typeof value.token !== 'string' || !('organizer' in value)) return null;
    const organizer = value.organizer;
    if (!organizer || typeof organizer !== 'object' || !('id' in organizer) || typeof organizer.id !== 'string' || !('name' in organizer) || typeof organizer.name !== 'string' || !('email' in organizer) || typeof organizer.email !== 'string') return null;
    return { token: value.token, organizer: { id: organizer.id, name: organizer.name, email: organizer.email } };
  } catch { return null; }
}
export function storeSession(value: Session): void { localStorage.setItem(sessionKey, JSON.stringify(value)); }
export function logout(): void {
  try { localStorage.removeItem(sessionKey); } catch {} finally { window.location.replace('/login'); }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
export const messageOf = (error: unknown): string => error instanceof Error ? error.message : 'Something went wrong. Please try again.';

export async function api<T>(path: string, options: { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown; signal?: AbortSignal; public?: boolean; timeout?: number } = {}): Promise<T> {
  const session = options.public ? null : readSession();
  if (!options.public && !session) { logout(); throw new ApiError(401, 'Sign in to continue'); }
  const controller = new AbortController();
  const cancel = (): void => controller.abort();
  if (options.signal?.aborted) controller.abort();
  options.signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, options.timeout ?? 30_000);
  try {
    const response = await fetch(`${base}${path}`, {
      method: options.method ?? 'GET', signal: controller.signal, cache: 'no-store',
      headers: { Accept: 'application/json', ...(session ? { Authorization: `Bearer ${session.token}` } : {}), ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
    });
    if (response.status === 401 && !options.public && readSession()?.token === session?.token) logout();
    const result: unknown = await response.json().catch(() => null);
    if (!result || typeof result !== 'object' || !('success' in result)) throw new ApiError(response.status, 'The API returned an invalid response');
    if (!response.ok || !result.success) {
      const error = 'error' in result ? result.error : null;
      const detail = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : 'Request failed';
      const issues = error && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues) ? error.issues as { path?: (string | number)[]; message?: string }[] : [];
      throw new ApiError(response.status, issues.length ? `${detail}: ${issues.map((issue) => `${issue.path?.join('.') ?? ''} ${issue.message ?? ''}`).join('; ')}` : detail);
    }
    if (!('data' in result)) throw new ApiError(response.status, 'The API response is missing data');
    return result.data as T;
  } catch (error) {
    if (controller.signal.aborted && !options.signal?.aborted) throw new Error('Request timed out. Refresh the roster before retrying an import.');
    throw error;
  } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); }
}

export const eventPath = (id: string): string => `/api/organizer/hackathons/${encodeURIComponent(id)}`;
export interface ConsoleState {
  session: Session; events: Hackathon[]; active: Hackathon | null; emailEnabled: boolean;
  selectEvent: (id: string) => void; refreshEvents: (selectedId?: string) => Promise<void>;
}
export const ConsoleContext = createContext<ConsoleState | null>(null);
export function useConsole(): ConsoleState {
  const context = useContext(ConsoleContext);
  if (!context) throw new Error('Organizer shell is required');
  return context;
}

export async function copyText(value: string): Promise<void> {
  if (!navigator.clipboard) throw new Error('Copy requires HTTPS or localhost. Select and copy the value manually.');
  await navigator.clipboard.writeText(value);
}
