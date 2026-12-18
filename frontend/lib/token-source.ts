import { TokenSourceConfigurable, type TokenSourceResponseObject } from 'livekit-client';
import type { InterviewSetup } from '@/lib/interview';

export class TokenRequestError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

/** Where a start attempt is: fetching the token, then connecting to the room. */
export type StartStage = 'token' | 'connecting';

const TOKEN_TIMEOUT_MS = 20_000;

/**
 * Fetches a token for one interview from /api/token, sending the Turnstile bot-check
 * token and the interview setup. Unlike LiveKit's built-in sources it never caches,
 * so every interview gets a new room and must pass a fresh bot check.
 */
export class InterviewTokenSource extends TokenSourceConfigurable {
  constructor(
    private readonly getTurnstileToken: () => string,
    private readonly getSetup: () => InterviewSetup,
    private readonly onStage: (stage: StartStage) => void = () => {}
  ) {
    super();
  }

  // LiveKit passes fetch options (agent name, metadata); the server decides those itself.
  async fetch(): Promise<TokenSourceResponseObject> {
    this.onStage('token');
    let response: Response;
    try {
      response = await fetch('/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          turnstileToken: this.getTurnstileToken(),
          setup: this.getSetup(),
        }),
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
    } catch {
      throw new TokenRequestError('The server did not respond. Please try again.', 0);
    }
    if (!response.ok) {
      const message = (await response.text()) || 'Could not start the interview.';
      throw new TokenRequestError(message, response.status);
    }
    const { serverUrl, participantToken } = await response.json();
    this.onStage('connecting');
    return { serverUrl, participantToken };
  }
}
