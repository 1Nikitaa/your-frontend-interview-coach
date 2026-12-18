'use client';

import { type RefObject, useRef, useState } from 'react';
import { useTheme } from 'next-themes';
import { ConnectionState } from 'livekit-client';
import { AnimatePresence, motion } from 'motion/react';
import { toast } from 'sonner';
import { useAgent, useSessionContext } from '@livekit/components-react';
import { AgentSessionView_01 } from '@/components/agents-ui/blocks/agent-session-view-01';
import { InterviewPanel } from '@/components/app/interview-panel';
import type { TurnstileHandle } from '@/components/app/turnstile-widget';
import { WelcomeView } from '@/components/app/welcome-view';
import type { InterviewSetup } from '@/lib/interview';
import type { StartStage } from '@/lib/token-source';

const VIEW_MOTION_PROPS = {
  variants: {
    visible: { opacity: 1 },
    hidden: { opacity: 0 },
  },
  initial: 'hidden',
  animate: 'visible',
  exit: 'hidden',
  transition: { duration: 0.5, ease: 'linear' },
} as const;

// The token, the room connection and the interviewer joining normally take a few seconds.
const START_TIMEOUT_MS = 45_000;

const STALL_MESSAGES: Record<StartStage | 'agent', string> = {
  token: 'The server did not respond. Please try again in a minute.',
  connecting:
    'Could not connect to the interview room. Check that your browser allowed the microphone, then try again.',
  agent: 'Maya could not join right now. Please try again in a minute.',
};

interface ViewControllerProps {
  setup: InterviewSetup;
  onSetupChange: (setup: InterviewSetup) => void;
  turnstileSiteKey: string;
  turnstileToken: string;
  onTurnstileToken: (token: string) => void;
  startStage: RefObject<StartStage>;
}

export function ViewController({
  setup,
  onSetupChange,
  turnstileSiteKey,
  turnstileToken,
  onTurnstileToken,
  startStage,
}: ViewControllerProps) {
  const { isConnected, start, end, room } = useSessionContext();
  const agent = useAgent();
  const { resolvedTheme } = useTheme();
  const turnstile = useRef<TurnstileHandle>(null);
  const [isStarting, setIsStarting] = useState(false);

  const handleStart = async () => {
    setIsStarting(true);
    startStage.current = 'token';
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timedOut = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), START_TIMEOUT_MS);
    });
    try {
      // start() resolves only once the interviewer has joined; never let it spin forever.
      const outcome = await Promise.race([
        start({ signal: controller.signal }).then(() => 'started' as const),
        timedOut,
      ]);
      if (outcome === 'timeout') {
        const stage = room.state === ConnectionState.Connected ? 'agent' : startStage.current;
        console.warn('Interview start timed out at stage:', stage);
        controller.abort();
        void end().catch(() => {});
        toast.error('Could not start the interview', { description: STALL_MESSAGES[stage] });
      }
    } catch (error) {
      toast.error('Could not start the interview', {
        description: error instanceof Error ? error.message : 'Please try again.',
      });
    } finally {
      clearTimeout(timer);
      // Each bot-check token works once; get a fresh one for the next attempt.
      turnstile.current?.reset();
      setIsStarting(false);
    }
  };

  return (
    <AnimatePresence mode="wait">
      {!isConnected && (
        <motion.div key="welcome" {...VIEW_MOTION_PROPS}>
          <WelcomeView
            setup={setup}
            onSetupChange={onSetupChange}
            onStartCall={handleStart}
            isStarting={isStarting}
            turnstileRef={turnstile}
            turnstileSiteKey={turnstileSiteKey}
            turnstileToken={turnstileToken}
            onTurnstileToken={onTurnstileToken}
          />
        </motion.div>
      )}

      {isConnected && (
        <motion.div
          key="session-view"
          {...VIEW_MOTION_PROPS}
          className="fixed inset-0 flex flex-col lg:flex-row"
        >
          {/* Interview: round progress, the current question, then the scorecard */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-20 pb-8 md:px-10 lg:px-14">
            <InterviewPanel className="mx-auto max-w-3xl" />
          </div>

          {/* Interviewer: Simli avatar video (or a voice visualizer), transcript and call controls.
              The starter block shows the avatar automatically when it publishes video. */}
          <aside
            aria-label="Interviewer"
            className="border-border h-[48svh] shrink-0 border-t lg:h-auto lg:w-[32rem] lg:border-t-0 lg:border-l"
          >
            <AgentSessionView_01
              preConnectMessage={
                agent.isConnected ? 'Maya is listening' : 'Waiting for your interviewer'
              }
              controls={{
                leave: true,
                microphone: true,
                chat: true,
                // The interviewer only listens, so the candidate's camera isn't used.
                camera: false,
                screenShare: false,
              }}
              isPreConnectBufferEnabled={true}
              themeMode={resolvedTheme === 'dark' ? 'dark' : 'light'}
              className="h-full"
            />
          </aside>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
