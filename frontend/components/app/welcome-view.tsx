'use client';

import { type TurnstileHandle, TurnstileWidget } from '@/components/app/turnstile-widget';
import { Button } from '@/components/ui/button';
import { BRAND } from '@/lib/brand';
import { DEFAULT_SETUP, type InterviewSetup, ROUNDS, type RoundKey } from '@/lib/interview';
import { cn } from '@/lib/shadcn/utils';

interface Option<T extends string> {
  value: T;
  label: string;
  hint: string;
}

const FRAMEWORKS: Option<InterviewSetup['framework']>[] = [
  { value: 'react', label: 'React', hint: 'Hooks, React 19, Next.js' },
  { value: 'vue', label: 'Vue', hint: 'Composition API, Pinia, Nuxt' },
];

const LENGTHS: Option<InterviewSetup['length']>[] = [
  { value: 'quick', label: 'Quick round', hint: 'About 20 minutes, 6 questions' },
  { value: 'standard', label: 'Full loop', hint: 'About 45–60 minutes, 11 questions' },
];

const FEEDBACK: Option<InterviewSetup['feedback']>[] = [
  { value: 'coach', label: 'Coach me', hint: 'Short feedback after every answer' },
  { value: 'realistic', label: 'Real interview', hint: 'No feedback until the debrief' },
];

function ChoiceGroup<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
}: {
  name: string;
  legend: string;
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-muted-foreground mb-2 font-mono text-[11px] font-bold tracking-wider uppercase">
        {legend}
      </legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((option) => (
          <label
            key={option.value}
            className={cn(
              'border-border bg-card relative cursor-pointer rounded-xl border p-3 text-left transition-colors',
              'hover:border-foreground/40 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-2',
              value === option.value && 'border-primary bg-primary/5 hover:border-primary'
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={value === option.value}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            <span className="block text-sm font-semibold">{option.label}</span>
            <span className="text-muted-foreground block text-xs leading-5">{option.hint}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

interface WelcomeViewProps {
  setup: InterviewSetup;
  onSetupChange: (setup: InterviewSetup) => void;
  onStartCall: () => void;
  isStarting: boolean;
  turnstileRef: React.Ref<TurnstileHandle>;
  turnstileSiteKey: string;
  turnstileToken: string;
  onTurnstileToken: (token: string) => void;
}

export const WelcomeView = ({
  setup,
  onSetupChange,
  onStartCall,
  isStarting,
  turnstileRef,
  turnstileSiteKey,
  turnstileToken,
  onTurnstileToken,
  ref,
}: React.ComponentProps<'div'> & WelcomeViewProps) => {
  const update = (patch: Partial<InterviewSetup>) => onSetupChange({ ...setup, ...patch });

  const toggleRound = (key: RoundKey) => {
    const rounds = setup.rounds.includes(key)
      ? setup.rounds.filter((r) => r !== key)
      : ROUNDS.map((r) => r.key).filter((r) => r === key || setup.rounds.includes(r));
    update({ rounds });
  };

  const hasRounds = setup.rounds.length > 0;
  const canStart = hasRounds && turnstileToken !== '' && !isStarting;

  return (
    <div ref={ref} className="h-svh overflow-y-auto">
      <div className="mx-auto grid min-h-full max-w-6xl items-center gap-12 px-6 py-24 lg:grid-cols-[1.1fr_1fr]">
        {/* Pitch */}
        <section>
          <p className="text-primary font-mono text-xs font-bold tracking-wider uppercase">
            {BRAND.name} · Senior Frontend mock interviews
          </p>
          <h1 className="mt-4 text-4xl leading-tight font-semibold tracking-tight text-balance md:text-5xl">
            Practice the interview out loud, with a coach that pushes like a real interviewer.
          </h1>
          <p className="text-muted-foreground mt-5 max-w-xl text-base leading-7 text-pretty">
            {BRAND.interviewer}, an AI interviewer on video, runs a spoken interview built from
            questions asked in real senior frontend interviews plus current trends: React 19 and
            server components, Core Web Vitals, accessibility and frontend system design. She probes
            with follow-ups, scores each answer against the senior bar and debriefs you at the end.
          </p>

          <dl className="mt-10 grid max-w-lg grid-cols-3 gap-6">
            {[
              ['369', 'questions in the bank'],
              ['5', 'interview rounds'],
              ['4-point', 'senior-bar scoring'],
            ].map(([value, label]) => (
              <div key={label}>
                <dt className="sr-only">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
                <dd className="text-muted-foreground text-xs leading-5">{label}</dd>
              </div>
            ))}
          </dl>

          <p className="text-muted-foreground mt-10 text-sm">
            Designed and built by{' '}
            <a
              href={BRAND.author.linkedin}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground font-semibold underline-offset-4 hover:underline"
            >
              {BRAND.author.name}
            </a>
            {' · '}
            <a
              href={BRAND.author.github}
              target="_blank"
              rel="noopener noreferrer"
              className="underline-offset-4 hover:underline"
            >
              GitHub
            </a>
          </p>
        </section>

        {/* Setup */}
        <section
          aria-labelledby="setup-heading"
          className="border-border bg-background rounded-2xl border p-6 shadow-sm md:p-8"
        >
          <h2 id="setup-heading" className="text-lg font-semibold">
            Set up your interview
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Speak your answers. You can type code in the chat during the call.
          </p>

          <div className="mt-6 space-y-6">
            <ChoiceGroup
              name="framework"
              legend="Framework"
              options={FRAMEWORKS}
              value={setup.framework}
              onChange={(framework) => update({ framework })}
            />
            <ChoiceGroup
              name="length"
              legend="Length"
              options={LENGTHS}
              value={setup.length}
              onChange={(length) => update({ length })}
            />
            <ChoiceGroup
              name="feedback"
              legend="Feedback"
              options={FEEDBACK}
              value={setup.feedback}
              onChange={(feedback) => update({ feedback })}
            />

            <fieldset>
              <legend className="text-muted-foreground mb-2 font-mono text-[11px] font-bold tracking-wider uppercase">
                Rounds
              </legend>
              <ul className="space-y-1.5">
                {ROUNDS.map((round) => {
                  const checked = setup.rounds.includes(round.key);
                  const label =
                    round.key === 'framework'
                      ? setup.framework === 'vue'
                        ? 'Vue'
                        : 'React'
                      : round.label;
                  return (
                    <li key={round.key}>
                      <label className="hover:bg-muted flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 has-[:focus-visible]:ring-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRound(round.key)}
                          className="accent-primary size-4"
                        />
                        <span className="text-sm font-medium">{label}</span>
                        <span className="text-muted-foreground ml-auto hidden text-xs sm:inline">
                          {round.blurb}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          </div>

          <TurnstileWidget
            ref={turnstileRef}
            siteKey={turnstileSiteKey}
            action="start_interview"
            onToken={onTurnstileToken}
            className="mt-8 flex min-h-[65px] justify-center"
          />

          <Button
            size="lg"
            onClick={onStartCall}
            disabled={!canStart}
            className="mt-4 w-full rounded-full font-mono text-xs font-bold tracking-wider uppercase"
          >
            {isStarting
              ? 'Starting…'
              : turnstileToken
                ? 'Start interview'
                : 'Complete the check above'}
          </Button>
          {!hasRounds && (
            <p role="alert" className="text-destructive mt-2 text-center text-xs">
              Choose at least one round.
            </p>
          )}
          <p className="text-muted-foreground mt-4 text-center text-xs leading-5">
            Uses your microphone. Speech is processed by AI services to run the interview.
          </p>
          {setup !== DEFAULT_SETUP && (
            <button
              type="button"
              onClick={() => onSetupChange(DEFAULT_SETUP)}
              className="text-muted-foreground hover:text-foreground mx-auto mt-3 block text-xs underline underline-offset-4"
            >
              Reset to defaults
            </button>
          )}
        </section>
      </div>
    </div>
  );
};
