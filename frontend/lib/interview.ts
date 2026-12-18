'use client';

import { useMemo } from 'react';
import { useAgent } from '@livekit/components-react';

/** Rounds in interview order. Keys match the agent's interview/bank.py. */
export const ROUNDS = [
  {
    key: 'javascript',
    label: 'JavaScript & TypeScript',
    blurb: 'Event loop, closures, async, utilities',
  },
  { key: 'framework', label: 'Framework', blurb: 'Hooks, rendering, debugging, live coding' },
  {
    key: 'browser',
    label: 'Browser & performance',
    blurb: 'Web Vitals, caching, CSS, accessibility',
  },
  { key: 'system_design', label: 'System design', blurb: 'Frontend architecture with RADIO' },
  { key: 'behavioral', label: 'Behavioral', blurb: 'Leadership, mentoring, incidents' },
] as const;

export type RoundKey = (typeof ROUNDS)[number]['key'];

export interface InterviewSetup {
  framework: 'react' | 'vue';
  length: 'quick' | 'standard';
  feedback: 'coach' | 'realistic';
  rounds: RoundKey[];
}

export const DEFAULT_SETUP: InterviewSetup = {
  framework: 'react',
  length: 'standard',
  feedback: 'coach',
  rounds: ROUNDS.map((r) => r.key),
};

export interface PlannedRound {
  key: RoundKey;
  label: string;
  questions: number;
}

export interface CurrentQuestion {
  id: string;
  prompt: string;
  topic: string;
  kind: string;
  difficulty: string;
  snippet: string | null;
  fromYourInterviews: boolean;
  number: number;
  total: number;
}

export interface QuestionResult {
  id: string;
  round: RoundKey;
  prompt: string;
  /** 0 = skipped, otherwise 1 to 4 against the senior bar. */
  score: number;
  strengths: string;
  gaps: string;
}

export interface InterviewSummary {
  average: number | null;
  readiness: string;
  rounds: {
    round: RoundKey;
    label: string;
    average: number | null;
    answered: number;
    skipped: number;
  }[];
}

export interface InterviewProgress {
  stage: 'intro' | 'interview' | 'debrief' | null;
  plan: PlannedRound[];
  roundIndex: number;
  question: CurrentQuestion | null;
  results: QuestionResult[];
  summary: InterviewSummary | null;
}

function parse<T>(value: string | undefined, fallback: T): T {
  if (!value) return fallback;
  try {
    return (JSON.parse(value) as T) ?? fallback;
  } catch {
    return fallback;
  }
}

/** Interview progress, published by the agent as participant attributes ("coach.*"). */
export function useInterviewProgress(): InterviewProgress {
  const { attributes } = useAgent();

  return useMemo(() => {
    const stage = attributes?.['coach.stage'];
    return {
      stage: stage === 'intro' || stage === 'interview' || stage === 'debrief' ? stage : null,
      plan: parse<PlannedRound[]>(attributes?.['coach.plan'], []),
      roundIndex: Number(attributes?.['coach.round_index'] ?? 0),
      question: parse<CurrentQuestion | null>(attributes?.['coach.question'], null),
      results: parse<QuestionResult[]>(attributes?.['coach.results'], []),
      summary: parse<InterviewSummary | null>(attributes?.['coach.summary'], null),
    };
  }, [attributes]);
}

export const SCORE_LABELS: Record<number, string> = {
  0: 'Skipped',
  1: 'Well below bar',
  2: 'Below bar',
  3: 'Meets senior bar',
  4: 'Strong',
};

export const KIND_LABELS: Record<string, string> = {
  output: 'Predict the output',
  coding: 'Coding',
  machine_coding: 'Build a component',
  debugging: 'Debugging',
  scenario: 'Investigation',
  design: 'System design',
  behavioral: 'Behavioral',
  concept: 'Concept',
};
