'use client';

import { notify } from './feedback';
import { createContext, useContext } from 'react';
import type { RubricItem } from '@hackmate/shared/types';
import type { TeamMetadata } from '@hackmate/shared/teamMetadata';
import { type CERTIFICATE_FIELD_KEYS, NEGATIVE_CHIPS, POSITIVE_CHIPS } from '@hackmate/shared/constants';

export type { RubricItem };
export { POSITIVE_CHIPS, NEGATIVE_CHIPS };

export type StaffRole = 'judge' | 'mentor';
export type CheckpointStatus = 'on_track' | 'needs_help' | 'blocked';

export interface RoundCriterion {
  id: string;
  name: string;
  maxScore: number;
}

export interface Round {
  roundNumber: number;
  name: string;
  criteria: RoundCriterion[];
  isActive: boolean;
  totalMaxScore: number;
  weight: number;
}

export interface RoundInput {
  roundNumber: number;
  name: string;
  criteria: RoundCriterion[];
  weight: number;
}

export type CertificateFieldKey = typeof CERTIFICATE_FIELD_KEYS[number];

export interface CertificateField {
  key: CertificateFieldKey;
  id?: string;
  enabled: boolean;
  xPercent: number;
  yPercent: number;
  fontSize: number;
  color: string;
  verticalAlign?: 'top' | 'middle' | 'bottom';
  align: 'left' | 'center' | 'right';
  fontFamily?: string;
  fontWeight: 'normal' | 'bold' | '400' | '500' | '600' | '700';
  awardText?: string;
  widthPercent?: number; heightPercent?: number; maxFontSize?: number; minFontSize?: number;
  uppercase?: boolean; titlecase?: boolean; fontSizePct?: number; label?: string;
  italic?: boolean; lineHeight?: number; letterSpacing?: number;
}

export interface CertificateTemplate {
  signatures?: import('@hackmate/shared/certificateLayout').Signature[];
  layoutVersion?: string;
  contentType: 'image/png' | 'image/jpeg' | 'image/webp';
  originalName: string;
  width: number;
  height: number;
  fields: CertificateField[];
}

export interface Hackathon {
  tieBreakers: string[];
  finalizedAt?: string;
  closedRounds: number[];
  requireEvaluation: boolean;
  requireNamedMember: boolean;
  certificatesReleased?: boolean;
  id: string;
  organizerId: string;
  name: string;
  date: string;
  rubric: RubricItem[];
  rounds: Round[];
  activeRound: number;
  targetJudgeCount: number;
  status: 'draft' | 'live' | 'published';
  normalizationEnabled: boolean;
  autoEmailAt: string | null;
  hasCertificateTemplate?: boolean;
  certificateTemplate?: CertificateTemplate | null;
}

export interface Session {
  token: string;
  organizer: { id: string; name: string; email: string };
}

export interface StaffIdentity {
  authVersion?: number;
  id: string;
  hackathonId: string;
  name: string;
  email: string;
  role: StaffRole;
  verified: boolean;
}

export interface StaffSession {
  token: string;
  staff: StaffIdentity;
}

export interface TeamInput extends TeamMetadata {
  name: string;
  tableNumber: string;
  leaderEmail: string;
}

export interface SavedTeam extends TeamInput {
  rosterVersion?: string;
  participants?: import('@hackmate/shared/teamMetadata').Participant[];
  needsReview?: boolean;
  protected?: boolean;
  id: string;
  hackathonId: string;
  teamCode: string;
  pin: string | null;
}

export interface Credential extends TeamMetadata {
  id: string;
  name: string;
  tableNumber: string;
  teamCode: string;
  pin: string;
  qrPayload: string;
}

export interface StaffRoundStats {
  roundNumber: number;
  count: number;
  teamCount: number;
}

export interface StaffMember {
  status?: string;
  lastActiveAt?: string | null;
  lifecycle: string;
  organization?: string;
  pin?: string | null;
  assignedRounds: number[];
  assignedCriteria: string[];
  coverage: { id: string; name: string; table: string; synced: boolean }[];
  id: string;
  hackathonId: string;
  name: string;
  email: string;
  role: StaffRole;
  track: string;
  expertise: string[];
  verified: boolean;
  revokedAt: string | null;
  totalTeams: number;
  evaluationCount: number;
  rounds: StaffRoundStats[];
  lastActivityAt: string | null;
  lastSyncedAt: string | null;
}

export interface CreatedStaff {
  id: string;
  hackathonId: string;
  name: string;
  email: string;
  role: StaffRole;
  track: string;
  expertise: string[];
  verified: boolean;
  pin: string;
  message?: string;
  emailStatus: 'sent' | 'failed' | 'disabled';
}

export interface RoundScore {
  teamId: string;
  roundNumber: number;
  weight: number;
  totalMaxScore: number;
  coveredMaxScore: number;
  roundScore: number;
  rawAvgScore: number;
  normalizedScore: number;
  zScore: number;
  evaluationCount: number;
  normalizationFallbackCount: number;
  categoryScores: Record<string, number>;
  criterionJudgeCounts: Record<string, number>;
}

export interface LeaderboardRow extends TeamMetadata {
  teamId: string;
  name: string;
  teamCode: string;
  tableNumber: string;
  rank: number;
  rawAvgScore: number;
  normalizedScore: number;
  zScore: number;
  evaluationCount: number;
  categoryScores: Record<string, number>;
  roundScores: RoundScore[];
  feedbackStatus: 'ready' | 'pending';
}

export interface TeamCoverage extends TeamMetadata {
  teamCode: string;
  checks: { round: number; submitted: number; assigned: number; pending: string[] }[];
  teamId: string;
  name: string;
  tableNumber: string;
  judgeCount: number;
  judgeNames: string[];
  mentorNoteCount: number;
  isUnderJudged: boolean;
}

export interface JudgeCoverage {
  judgeId: string;
  name: string;
  verified: boolean;
  evaluatedCount: number;
  teamCount: number;
  evaluationCount: number;
  roundsCovered: number[];
  averageRawScore: number | null;
}

export interface CoverageSummary {
  fullyEvaluated: number;
  totalTeams: number;
  judgedTeams: number;
  unjudgedTeams: number;
  totalEvaluations: number;
  totalJudges: number;
  totalMentors: number;
}

export interface LeaderboardResponse {
  leaderboard: LeaderboardRow[];
  roundNumber: number | 'all';
  targetJudgeCount: number;
  teamCoverage: TeamCoverage[];
  judgeCoverage: JudgeCoverage[];
  summary: CoverageSummary;
}

export interface MentorNote {
  _id: string;
  hackathonId: string;
  teamId: string;
  mentorId: string;
  mentorName: string;
  roundNumber: number;
  checkpointStatus: CheckpointStatus;
  note: string;
  suggestions: string[];
  createdAt: string;
  updatedAt: string;
}

export interface OrganizerEvaluation {
  id: string;
  hackathonId: string;
  teamId: string;
  judgeId: string;
  judgeName: string;
  roundNumber: number;
  scores: Record<string, number | null>;
  quickTags: string[];
  rawComment: string;
  voiceAudioUrl: string;
  clientUpdatedAt: string;
  updatedAt: string;
}

export interface Overview {
  totalParticipants: number;
  hackathon: Hackathon;
  totalTeams: number;
  verifiedJudges: number;
  evaluationCount: number;
  judgedTeams: number;
  judgingProgress: number;
  emailEnabled: boolean;
  emailed: number;
  emailErrors: number;
}

export interface DiscoveredEvent {
  hackathonId: string;
  hackathonName: string;
  eventDate: string;
  status: 'live' | 'published';
  activeRound: number;
  role: StaffRole;
  staffName: string;
}

export interface BundleTeam extends TeamMetadata {
  id: string;
  hackathonId: string;
  teamCode: string;
  name: string;
  tableNumber: string;
}

export interface JudgeBundle {
  hackathon: {
    id: string;
    name: string;
    date: string;
    rubric: RubricItem[];
    rounds: Round[];
    activeRound: number;
    roundClosed?: boolean;
    status: 'draft' | 'live' | 'published';
    normalizationEnabled: boolean;
  };
  teams: BundleTeam[];
}

export interface EvaluationSyncInput {
  teamId: string;
  roundNumber: number;
  scores: Record<string, number | null>;
  quickTags: string[];
  rawComment: string;
  voiceAudioUrl?: string;
  clientUpdatedAt: string;
}

export interface EvaluationSyncResult {
  teamId: string;
  roundNumber: number;
  clientUpdatedAt: string;
  status: 'synced' | 'ignored';
}

export interface MyEvaluation {
  id: string;
  serialNumber: number;
  teamId: string;
  teamName?: string;
  tableNumber?: string;
  roundNumber: number;
  scores: Record<string, number | null>;
  scoreGiven: number | null;
  quickTags: string[];
  note: string;
  rawComment: string;
  voiceAudioUrl: string;
  clientUpdatedAt: string;
  updatedAt: string;
}

export const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:5000').trim().replace(/\/+$/, '').replace(/\/api$/i, '');
const sessionKey = `hackmate.organizer:${API_BASE}`;
const staffSessionKey = `hackmate.staff:${API_BASE}`;
export const activeKey = (id: string): string => `hackmate.active:${API_BASE}:${id}`;

export function readSession(): Session | null {
  if (typeof window === 'undefined') return null;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(sessionKey) ?? 'null');
    if (!value || typeof value !== 'object' || !('token' in value) || typeof value.token !== 'string' || !('organizer' in value)) return null;
    const organizer = value.organizer;
    if (!organizer || typeof organizer !== 'object' || !('id' in organizer) || typeof organizer.id !== 'string' || !('name' in organizer) || typeof organizer.name !== 'string' || !('email' in organizer) || typeof organizer.email !== 'string') return null;
    return { token: value.token, organizer: { id: organizer.id, name: organizer.name, email: organizer.email } };
  } catch {
    return null;
  }
}

// Session-scoped SWR snapshots are used for instant 0ms tab switching. Every read still revalidates.
const eventList = '/api/organizer/hackathons';
type Snapshot = { data: unknown; ts: number };
const snapshots = new Map<string, Snapshot>();
const invalidators = new Set<(eventId: string) => void>();
let owner = '';
let generation = 0;

export function onCacheInvalidate(listener: (eventId: string) => void): () => void {
  invalidators.add(listener);
  return () => { invalidators.delete(listener); };
}

function resetReads(token = '') {
  snapshots.clear();
  owner = token;
  generation++;
  for (const listener of invalidators) listener('');
}

export function cached<T>(path: string): { data: T; ts: number } | undefined {
  const current = readSession();
  if (!current) return;
  if (owner !== current.token) resetReads(current.token);
  const entry = snapshots.get(path);
  if (entry && Date.now() - entry.ts < 300_000) return entry as { data: T; ts: number };
}

export function invalidateEvent(path: string) {
  const id = path.slice(eventList.length + 1).split('/')[0] ?? '';
  generation++;
  for (const key of snapshots.keys()) {
    if (!id || key === eventList || key.startsWith(eventList + '/' + id + '/')) snapshots.delete(key);
  }
  for (const listener of invalidators) listener(id);
}

const reads = /^\/api\/organizer\/hackathons(?:\/[a-f0-9]{24}\/(?:teams|archived-teams|overview|staff|judges|floor|coverage|leaderboard|certificates))?(?:\?.*)?$/i;

export function storeSession(value: Session): void {
  resetReads(value.token);
  localStorage.setItem(sessionKey, JSON.stringify(value));
}

export function logout(): void {
  resetReads();
  try { localStorage.removeItem(sessionKey); } catch {} finally { window.location.replace('/login'); }
}

export function readStaffSession(): StaffSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(staffSessionKey) ?? 'null');
    if (!value || typeof value !== 'object' || !('token' in value) || typeof value.token !== 'string' || !('staff' in value)) return null;
    const staff = value.staff;
    if (!staff || typeof staff !== 'object' || !('id' in staff) || typeof staff.id !== 'string' || !('hackathonId' in staff) || typeof staff.hackathonId !== 'string' || !('name' in staff) || typeof staff.name !== 'string' || !('email' in staff) || typeof staff.email !== 'string' || !('role' in staff) || (staff.role !== 'judge' && staff.role !== 'mentor')) return null;
    return {
      token: value.token,
      staff: {
        authVersion:'authVersion' in staff && typeof staff.authVersion==='number' ? staff.authVersion : 0,
        id: staff.id,
        hackathonId: staff.hackathonId,
        name: staff.name,
        email: staff.email,
        role: staff.role,
        verified: 'verified' in staff ? Boolean(staff.verified) : true,
      },
    };
  } catch {
    return null;
  }
}

export function storeStaffSession(value: StaffSession): void {
  localStorage.setItem(staffSessionKey, JSON.stringify(value));
}

export function logoutStaff(invalid=false): void {
  try { localStorage.removeItem(staffSessionKey); } catch {} finally { window.location.replace(invalid?'/judge/login?reauth=1':'/judge/login'); }
}

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

// Accept both envelopes during a rolling deployment.
export function apiErrorMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== 'object' || !('error' in payload)) return fallback;
  const error = payload.error;
  const details = error && typeof error === 'object' ? error : payload;
  const message = typeof error === 'string' ? error :
    'message' in details && typeof details.message === 'string' ? details.message : fallback;
  if (!('issues' in details) || !Array.isArray(details.issues)) return message;
  const issues = details.issues.filter(issue => typeof issue?.message === 'string')
    .map(issue => ((Array.isArray(issue.path) ? issue.path.join('.') : '') + ' ' + issue.message).trim());
  return issues.length ? message + ': ' + issues.join('; ') : message;
}

export const messageOf = (error: unknown): string => error instanceof Error ? error.message : 'Something went wrong. Please try again.';

export interface RequestOptions {
  method?: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  public?: boolean;
  timeout?: number;
  retries?: number;
  successToast?: string;
  onColdStart?: () => void;
}

const TRANSIENT_STATUSES = new Set([502, 503, 504]);

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    const onAbort = (): void => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function sessionInvalid(response: Response): boolean {
  return response.status === 401 ||
    (response.status === 403 && response.headers.get('X-Session-Invalid') === '1');
}

export function checkSession(response: Response, token: string | null): void {
  if (!token || !sessionInvalid(response)) return;
  // A late response must not sign out a newly authenticated session.
  if (readSession()?.token === token) logout();
  else if (readStaffSession()?.token === token) logoutStaff(true);
}

async function executeRequest<T>(path: string, token: string | null, options: RequestOptions = {}): Promise<T> {
  const method = options.method ?? 'GET';
  const maxRetries = options.retries ?? (method === 'GET' || path === '/api/auth/organizer/login' ? 2 : 0);
  const timeoutMs = options.timeout ?? 60_000;
  let lastError: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (options.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const controller = new AbortController();
    const cancel = (): void => controller.abort();
    options.signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, timeoutMs);
    const coldTimer = options.onColdStart ? setTimeout(() => { options.onColdStart?.(); }, 3_500) : null;

    try {
      const response = await fetch(`${API_BASE}${path}`, {
        method,
        signal: controller.signal,
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });

      checkSession(response, token);

      if (TRANSIENT_STATUSES.has(response.status) && attempt < maxRetries) {
        lastError = new ApiError(response.status, 'Server is waking up. Retrying…');
        await sleep(1_800 * (attempt + 1), options.signal);
        continue;
      }

      const result: unknown = await response.json().catch(error => { if (error instanceof SyntaxError) return null; throw error; });
      if (!result || typeof result !== 'object' || !('success' in result)) {
        throw new ApiError(response.status, 'The API returned an invalid response');
      }
      if (!response.ok || !result.success) {
        throw new ApiError(response.status, apiErrorMessage(result, 'Request failed'));
      }
      if (!('data' in result)) throw new ApiError(response.status, 'The API response is missing data');
      return result.data as T;
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (controller.signal.aborted && attempt >= maxRetries) {
        throw new Error('Request timed out while waiting for the API server. Refresh and try again.');
      }
      const isNetworkError = controller.signal.aborted || error instanceof TypeError;
      if (isNetworkError && attempt < maxRetries) {
        lastError = error;
        await sleep(1_800 * (attempt + 1), options.signal);
        continue;
      }
      if (isNetworkError) throw new Error('Cannot reach HackMate. Check your connection and try again.');
      throw error;
    } finally {
      clearTimeout(timer);
      if (coldTimer) clearTimeout(coldTimer);
      options.signal?.removeEventListener('abort', cancel);
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Request failed after retries.');
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const session = options.public ? null : readSession();
  if (!options.public && !session) {
    logout();
    throw new ApiError(401, 'Sign in to continue');
  }
  if (session && owner !== session.token) resetReads(session.token);
  const version = generation;
  const request = executeRequest<T>(path, session?.token ?? null, options);
  try {
    const data = await request;
    if (session && owner === session.token && !options.signal?.aborted) {
      if (options.method && options.method !== 'GET') {
        if (path.startsWith(eventList) || path === '/api/organizer/restore') invalidateEvent(path);
      } else if (version === generation && reads.test(path)) {
        snapshots.set(path, { data, ts: Date.now() });
        if (snapshots.size > 40) snapshots.delete(snapshots.keys().next().value!);
      }
    }
    if (options.successToast) notify(options.successToast);
    return data;
  } catch (error) {
    if (options.successToast && !options.signal?.aborted) notify('Changes could not be saved.', 'error');
    throw error;
  }
}

export async function staffApi<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const session = options.public ? null : readStaffSession();
  if (!options.public && !session) {
    logoutStaff();
    throw new ApiError(401, 'Sign in to continue');
  }
  return executeRequest<T>(path, session?.token ?? null, options);
}

export async function uploadStaffAudio(blob: Blob, teamId: string, uploadKey = `${teamId}-${Date.now()}`): Promise<string> {
  const session = readStaffSession();
  if (!session) {
    logoutStaff();
    throw new ApiError(401, 'Sign in to continue');
  }
  const baseMime = (blob.type || 'audio/webm').split(';')[0]!.trim().toLowerCase();
  const response = await fetch(`${API_BASE}/api/judge/audio`, {
    method: 'POST',
    signal: AbortSignal.timeout(90_000),
    headers: {
      Authorization: `Bearer ${session.token}`,
      'Content-Type': baseMime,
      'X-Upload-Key': uploadKey,
    },
    body: blob,
  });
  checkSession(response, session.token);
  const result = (await response.json().catch(() => null)) as { success?: boolean; data?: { path?: string }; error?: unknown } | null;
  if (!response.ok || !result?.success || !result.data?.path) {
    throw new ApiError(response.status, apiErrorMessage(result, 'Audio upload failed'));
  }
  return `${API_BASE}${result.data.path}`;
}

export async function transcribeStaffAudio(blob: Blob, signal?: AbortSignal): Promise<string> {
  const session = readStaffSession();
  if (!session) throw new ApiError(401, 'Sign in to continue');
  if (!blob.size || blob.size > 8 * 1024 * 1024) throw new Error('Record a clip of at most 8 MB.');
  const controller = new AbortController();
  const cancel = (): void => controller.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 120000);
  try {
    const response = await fetch(`${API_BASE}/api/judge/transcribe`, { method: 'POST', signal: controller.signal, headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': (blob.type || 'audio/webm').split(';')[0]! }, body: blob });
    checkSession(response, session.token);
    const result = await response.json().catch(() => null) as { success?: boolean; data?: { text?: string }; error?: unknown } | null;
    if (!response.ok || !result?.success || typeof result.data?.text !== 'string') throw new ApiError(response.status, apiErrorMessage(result, 'Could not transcribe recording'));
    return result.data.text;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}

export interface ReportJobStatus {
  running: boolean; total: number; completed: number; generated: number; fallback: number; failed: number;
  startedAt: string | null; finishedAt: string | null;
  warnings: { teamId: string; messages: string[] }[]; error: string | null;
}

export async function fetchAuthBlob(path: string, token: string, signal?: AbortSignal): Promise<Blob> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal,
    cache: 'no-store',
  });
  checkSession(response, token);
  if (!response.ok) {
    const err = (await response.json().catch(() => null)) as { error?: unknown } | null;
    throw new ApiError(response.status, apiErrorMessage(err, 'Could not download file'));
  }
  return response.blob();
}

export const eventPath = (id: string): string => `/api/organizer/hackathons/${encodeURIComponent(id)}`;

export interface ConsoleState {
  session: Session;
  events: Hackathon[];
  active: Hackathon | null;
  emailEnabled: boolean;
  commitEvent: (event: Hackathon, select?: boolean) => void;
  selectEvent: (id: string) => void;
  refreshEvents: (selectedId?: string) => Promise<void>;
}

export const ConsoleContext = createContext<ConsoleState | null>(null);

export function useConsole(): ConsoleState {
  const context = useContext(ConsoleContext);
  if (!context) throw new Error('Organizer shell is required');
  return context;
}

export async function copyText(value: string): Promise<void> {
  try {
    if (!navigator.clipboard) throw new Error('Copy requires HTTPS or localhost. Select and copy the value manually.');
    await navigator.clipboard.writeText(value);
    notify('Copied to clipboard.');
  } catch (error) {
    notify('Could not copy to clipboard.', 'error');
    throw error;
  }
}
