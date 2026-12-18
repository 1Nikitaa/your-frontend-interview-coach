'use client';

import { AnimatePresence, motion } from 'motion/react';
import {
  type CurrentQuestion,
  type InterviewProgress,
  type InterviewSummary,
  KIND_LABELS,
  type PlannedRound,
  type QuestionResult,
  SCORE_LABELS,
  useInterviewProgress,
} from '@/lib/interview';
import { cn } from '@/lib/shadcn/utils';

const SCORE_STYLES: Record<number, string> = {
  0: 'bg-muted text-muted-foreground',
  1: 'bg-red-500/15 text-red-700 dark:text-red-300',
  2: 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
  3: 'bg-sky-500/15 text-sky-800 dark:text-sky-300',
  4: 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300',
};

function ScoreChip({ score }: { score: number }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold',
        SCORE_STYLES[score] ?? SCORE_STYLES[0]
      )}
    >
      {score > 0 && <span className="tabular-nums">{score}/4</span>}
      {SCORE_LABELS[score] ?? 'Unscored'}
    </span>
  );
}

function RoundStepper({
  plan,
  roundIndex,
  stage,
  results,
}: {
  plan: PlannedRound[];
  roundIndex: number;
  stage: InterviewProgress['stage'];
  results: QuestionResult[];
}) {
  return (
    <nav aria-label="Interview rounds">
      <ol className="flex gap-1.5">
        {plan.map((round, index) => {
          const done = stage === 'debrief' || (stage === 'interview' && index < roundIndex);
          const active = stage === 'interview' && index === roundIndex;
          const answered = results.filter((r) => r.round === round.key).length;
          return (
            <li
              key={round.key}
              className="min-w-0 flex-1"
              aria-current={active ? 'step' : undefined}
            >
              <div
                className={cn(
                  'h-1.5 rounded-full transition-colors',
                  done ? 'bg-primary' : active ? 'bg-primary/50' : 'bg-muted'
                )}
              />
              <p
                className={cn(
                  'mt-2 truncate text-xs',
                  active ? 'text-foreground font-semibold' : 'text-muted-foreground'
                )}
              >
                {round.label}
              </p>
              <p className="text-muted-foreground text-[11px] tabular-nums">
                {answered}/{round.questions}
              </p>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function QuestionCard({ question, roundLabel }: { question: CurrentQuestion; roundLabel: string }) {
  return (
    <motion.article
      key={question.id}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      aria-live="polite"
      className="border-border bg-card rounded-2xl border p-6 md:p-8"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-primary font-mono font-bold tracking-wider uppercase">
          {roundLabel} · Question {question.number} of {question.total}
        </span>
      </div>
      <h2 className="mt-4 text-2xl leading-snug font-semibold text-balance md:text-3xl">
        {question.prompt}
      </h2>
      <div className="mt-5 flex flex-wrap gap-2 text-xs">
        <span className="bg-muted rounded-full px-2.5 py-1">
          {KIND_LABELS[question.kind] ?? question.kind}
        </span>
        {question.topic && (
          <span className="bg-muted rounded-full px-2.5 py-1">{question.topic}</span>
        )}
        <span className="bg-muted rounded-full px-2.5 py-1">{question.difficulty}</span>
        {question.fromYourInterviews && (
          <span className="bg-primary/10 text-primary rounded-full px-2.5 py-1 font-semibold">
            Asked in real interviews
          </span>
        )}
      </div>
      {question.snippet && (
        <pre className="bg-muted/60 border-border mt-6 overflow-x-auto rounded-xl border p-4 font-mono text-sm leading-6">
          <code>{question.snippet}</code>
        </pre>
      )}
      {(question.kind === 'coding' || question.kind === 'machine_coding') && (
        <p className="text-muted-foreground mt-5 text-sm">
          Talk through your approach out loud. Open the chat to type code.
        </p>
      )}
    </motion.article>
  );
}

function Scorecard({
  summary,
  results,
  plan,
}: {
  summary: InterviewSummary;
  results: QuestionResult[];
  plan: PlannedRound[];
}) {
  const labelFor = (key: string) => plan.find((r) => r.key === key)?.label ?? key;
  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      aria-labelledby="scorecard-heading"
      className="space-y-6"
    >
      <div className="border-border bg-card rounded-2xl border p-6 md:p-8">
        <p className="text-primary font-mono text-xs font-bold tracking-wider uppercase">Debrief</p>
        <h2 id="scorecard-heading" className="mt-3 text-3xl font-semibold capitalize">
          {summary.readiness}
        </h2>
        {summary.average !== null && (
          <p className="text-muted-foreground mt-1 text-sm">
            Average{' '}
            <span className="text-foreground font-semibold tabular-nums">
              {summary.average.toFixed(1)}
            </span>{' '}
            of 4 across {results.filter((r) => r.score > 0).length} answered questions
          </p>
        )}
        <ul className="mt-6 space-y-3">
          {summary.rounds.map((round) => (
            <li
              key={round.round}
              className="grid grid-cols-[10rem_1fr_3rem] items-center gap-3 text-sm"
            >
              <span className="truncate">{round.label}</span>
              <span className="bg-muted h-2 overflow-hidden rounded-full">
                <span
                  className="bg-primary block h-full rounded-full"
                  style={{ width: `${((round.average ?? 0) / 4) * 100}%` }}
                />
              </span>
              <span className="text-muted-foreground text-right tabular-nums">
                {round.average !== null ? round.average.toFixed(1) : '—'}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <ol className="space-y-3">
        {results.map((result, index) => (
          <li key={result.id} className="border-border rounded-xl border p-4">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-medium">
                <span className="text-muted-foreground mr-2 tabular-nums">{index + 1}.</span>
                {result.prompt}
              </p>
              <ScoreChip score={result.score} />
            </div>
            <p className="text-muted-foreground mt-1 text-xs">{labelFor(result.round)}</p>
            {result.score > 0 && (
              <dl className="mt-3 grid gap-2 text-sm md:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    Went well
                  </dt>
                  <dd>{result.strengths || '—'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                    To improve
                  </dt>
                  <dd>{result.gaps || '—'}</dd>
                </div>
              </dl>
            )}
          </li>
        ))}
      </ol>
    </motion.section>
  );
}

export function InterviewPanel({ className }: { className?: string }) {
  const progress = useInterviewProgress();
  const { stage, plan, roundIndex, question, results, summary } = progress;
  const roundLabel = plan[roundIndex]?.label ?? '';

  return (
    <div className={cn('flex flex-col gap-8', className)}>
      {plan.length > 0 && (
        <RoundStepper plan={plan} roundIndex={roundIndex} stage={stage} results={results} />
      )}

      <AnimatePresence mode="wait">
        {stage === 'debrief' && summary ? (
          <Scorecard key="scorecard" summary={summary} results={results} plan={plan} />
        ) : stage === 'interview' && question ? (
          <QuestionCard key={question.id} question={question} roundLabel={roundLabel} />
        ) : (
          <motion.div
            key="intro"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="border-border rounded-2xl border border-dashed p-8"
          >
            <p className="text-primary font-mono text-xs font-bold tracking-wider uppercase">
              {stage === 'intro' ? 'Warm-up' : 'Connecting'}
            </p>
            <h2 className="mt-3 text-2xl font-semibold">
              {stage === 'intro'
                ? 'Tell Maya about yourself and a frontend project you are proud of.'
                : 'Your interviewer is joining…'}
            </h2>
            <p className="text-muted-foreground mt-2 text-sm">
              Questions and code snippets will appear here as the interview moves through each
              round.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
