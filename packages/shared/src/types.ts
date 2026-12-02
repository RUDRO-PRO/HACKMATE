import type { TeamMetadata } from './teamMetadata.js';

export type Role = 'organizer' | 'judge' | 'mentor' | 'team';

export interface RubricItem {
  id: string;
  label: string;
  maxScore: number;
}

export interface Hackathon {
  id: string;
  organizerId: string;
  name: string;
  date: string;
  rubric: RubricItem[];
  status: 'draft' | 'live' | 'published';
  normalizationEnabled: boolean;
  autoEmailAt: string | null;
}

export interface Team extends TeamMetadata {
  id: string;
  hackathonId: string;
  teamCode: string;
  name: string;
  tableNumber: string;
  leaderEmail: string;
}

export interface Judge {
  id: string;
  hackathonId: string;
  name: string;
  email: string;
  verified: boolean;
}

export interface Evaluation {
  id: string;
  hackathonId: string;
  teamId: string;
  judgeId: string;
  scores: Record<string, number>;
  quickTags: string[];
  rawComment: string;
  voiceAudioUrl: string;
  clientUpdatedAt: string;
}

export interface TeamReport {
  id: string;
  hackathonId: string;
  teamId: string;
  rawAvgScore: number;
  normalizedScore: number;
  rank: number;
  percentile: number;
  aiFeedback: string;
  winnerGap: number;
  githubAudit: string;
}
