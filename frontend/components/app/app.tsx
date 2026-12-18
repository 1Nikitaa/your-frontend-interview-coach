'use client';

import { useRef, useState } from 'react';
import { useSession } from '@livekit/components-react';
import { WarningIcon } from '@phosphor-icons/react/dist/ssr';
import { AgentSessionProvider } from '@/components/agents-ui/agent-session-provider';
import { StartAudioButton } from '@/components/agents-ui/start-audio-button';
import { ViewController } from '@/components/app/view-controller';
import { Toaster } from '@/components/ui/sonner';
import { useAgentErrors } from '@/hooks/useAgentErrors';
import { useDebugMode } from '@/hooks/useDebug';
import { DEFAULT_SETUP, type InterviewSetup } from '@/lib/interview';
import { InterviewTokenSource, type StartStage } from '@/lib/token-source';

const IN_DEVELOPMENT = process.env.NODE_ENV !== 'production';

function AppSetup() {
  useDebugMode({ enabled: IN_DEVELOPMENT });
  useAgentErrors();

  return null;
}

interface AppProps {
  turnstileSiteKey: string;
}

export function App({ turnstileSiteKey }: AppProps) {
  const [setup, setSetup] = useState<InterviewSetup>(DEFAULT_SETUP);
  const [turnstileToken, setTurnstileToken] = useState('');

  // Refs let the token source read the latest values at the moment "Start" is clicked.
  const setupRef = useRef(setup);
  setupRef.current = setup;
  const turnstileRef = useRef(turnstileToken);
  turnstileRef.current = turnstileToken;

  // How far the current start attempt got, so a stalled start can say where it stalled.
  const startStage = useRef<StartStage>('token');

  const [tokenSource] = useState(
    () =>
      new InterviewTokenSource(
        () => turnstileRef.current,
        () => setupRef.current,
        (stage) => {
          startStage.current = stage;
        }
      )
  );
  // The server builds the agent dispatch itself; nothing about the agent comes from here.
  const session = useSession(tokenSource, {});

  return (
    <AgentSessionProvider session={session}>
      <AppSetup />
      <main className="h-svh">
        <ViewController
          setup={setup}
          onSetupChange={setSetup}
          turnstileSiteKey={turnstileSiteKey}
          turnstileToken={turnstileToken}
          onTurnstileToken={setTurnstileToken}
          startStage={startStage}
        />
      </main>
      <StartAudioButton label="Start Audio" />
      <Toaster
        icons={{
          warning: <WarningIcon weight="bold" />,
        }}
        position="top-center"
        className="toaster group"
        style={
          {
            '--normal-bg': 'var(--popover)',
            '--normal-text': 'var(--popover-foreground)',
            '--normal-border': 'var(--border)',
          } as React.CSSProperties
        }
      />
    </AgentSessionProvider>
  );
}
