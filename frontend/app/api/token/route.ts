import { NextResponse } from 'next/server';
import {
  AccessToken,
  RoomAgentDispatch,
  RoomConfiguration,
  type VideoGrant,
} from 'livekit-server-sdk';

// Issues a LiveKit token for one interview. Every call costs real money (speech, the
// language model and the Simli avatar), so this route:
//   1. requires a fresh Cloudflare Turnstile token, verified server-side;
//   2. rate limits by client IP (best effort, per server instance);
//   3. builds the room and agent dispatch itself from a validated setup, instead of
//      accepting an arbitrary room configuration from the browser.
// Secrets (LiveKit API key and secret, Turnstile secret) only ever live here, on the
// server. Nothing in this file is sent to the browser.

const API_KEY = process.env.LIVEKIT_API_KEY;
const API_SECRET = process.env.LIVEKIT_API_SECRET;
const LIVEKIT_URL = process.env.LIVEKIT_URL;
const AGENT_NAME = process.env.AGENT_NAME || 'agent';
const TURNSTILE_SECRET = process.env.TURNSTILE_SECRET;
const TURNSTILE_ACTION = 'start_interview';
const IS_DEVELOPMENT = process.env.NODE_ENV === 'development';

// Frontend hostnames the Turnstile widget may be solved on, e.g. "coach.example.com".
// Production values must never include localhost.
const EXPECTED_HOSTNAMES = new Set(
  (process.env.TURNSTILE_HOSTNAMES ?? '')
    .split(',')
    .map((hostname) => hostname.trim())
    .filter(Boolean)
);

const RATE_LIMIT = Number(process.env.INTERVIEWS_PER_IP_PER_HOUR ?? 6);
const HOUR_MS = 60 * 60 * 1000;
const recentRequests = new Map<string, number[]>();

export const revalidate = 0;

type ConnectionDetails = {
  serverUrl: string;
  roomName: string;
  participantName: string;
  participantToken: string;
};

const ROUND_KEYS = ['javascript', 'framework', 'browser', 'system_design', 'behavioral'];

/** Keep only known setup values, so the agent never receives arbitrary input. */
function sanitizeSetup(input: unknown) {
  const setup = (typeof input === 'object' && input !== null ? input : {}) as Record<
    string,
    unknown
  >;
  const rounds = Array.isArray(setup.rounds)
    ? ROUND_KEYS.filter((key) => (setup.rounds as unknown[]).includes(key))
    : ROUND_KEYS;
  return {
    framework: setup.framework === 'vue' ? 'vue' : 'react',
    length: setup.length === 'quick' ? 'quick' : 'standard',
    feedback: setup.feedback === 'realistic' ? 'realistic' : 'coach',
    rounds: rounds.length > 0 ? rounds : ROUND_KEYS,
  };
}

function clientIp(req: Request): string | undefined {
  return (
    req.headers.get('cf-connecting-ip') ??
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    undefined
  );
}

function isRateLimited(ip: string | undefined): boolean {
  if (!ip || RATE_LIMIT <= 0) return false;
  const now = Date.now();
  const recent = (recentRequests.get(ip) ?? []).filter((t) => now - t < HOUR_MS);
  if (recent.length >= RATE_LIMIT) {
    recentRequests.set(ip, recent);
    return true;
  }
  recent.push(now);
  recentRequests.set(ip, recent);
  return false;
}

async function verifyTurnstile(token: unknown, remoteip: string | undefined): Promise<boolean> {
  if (!TURNSTILE_SECRET) return false;
  if (typeof token !== 'string' || token.length === 0 || token.length > 2048) return false;

  let result: {
    success?: boolean;
    action?: string;
    hostname?: string;
    'error-codes'?: string[];
    metadata?: { result_with_testing_key?: boolean };
  };
  try {
    const response = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      signal: AbortSignal.timeout(10_000),
      body: new URLSearchParams({
        secret: TURNSTILE_SECRET,
        response: token,
        ...(remoteip ? { remoteip } : {}),
      }),
    });
    if (!response.ok) {
      console.warn('token refused: siteverify returned HTTP', response.status);
      return false;
    }
    result = await response.json();
  } catch (error) {
    console.warn('token refused: siteverify unreachable', error);
    return false; // Network error or bad response: fail closed.
  }

  // Logged fields are Cloudflare's verdict only: never the token or the secret.
  if (result.success !== true) {
    console.warn('token refused: check failed', result['error-codes']);
    return false;
  }
  // Cloudflare's test keys report hostname "example.com" and no action. Accept them
  // only on a local development server, never in a deployed build.
  if (result.metadata?.result_with_testing_key) return IS_DEVELOPMENT;
  if (result.action !== TURNSTILE_ACTION || !EXPECTED_HOSTNAMES.has(result.hostname ?? '')) {
    console.warn('token refused: unexpected action or hostname', {
      action: result.action,
      hostname: result.hostname,
    });
    return false;
  }
  return true;
}

export async function POST(req: Request) {
  if (!LIVEKIT_URL || !API_KEY || !API_SECRET) {
    console.error('LiveKit environment variables are not configured');
    return new NextResponse('Server is not configured', { status: 500 });
  }

  let body: { turnstileToken?: unknown; setup?: unknown };
  try {
    body = await req.json();
  } catch {
    return new NextResponse('Bad request', { status: 400 });
  }

  const ip = clientIp(req);
  if (!(await verifyTurnstile(body.turnstileToken, ip))) {
    return new NextResponse('Verification failed. Please try again.', { status: 403 });
  }
  if (isRateLimited(ip)) {
    return new NextResponse('Too many interviews started. Please try again later.', {
      status: 429,
    });
  }

  const setup = sanitizeSetup(body.setup);
  const suffix = crypto.randomUUID().slice(0, 8);
  const roomName = `interview_${suffix}`;
  const participantIdentity = `candidate_${suffix}`;

  const token = new AccessToken(API_KEY, API_SECRET, {
    identity: participantIdentity,
    name: 'Candidate',
    ttl: '15m',
  });
  const grant: VideoGrant = {
    room: roomName,
    roomJoin: true,
    canPublish: true,
    canPublishData: true,
    canSubscribe: true,
  };
  token.addGrant(grant);
  token.roomConfig = new RoomConfiguration({
    agents: [new RoomAgentDispatch({ agentName: AGENT_NAME, metadata: JSON.stringify(setup) })],
  });

  console.info('token issued', { room: roomName, agent: AGENT_NAME, setup });
  const data: ConnectionDetails = {
    serverUrl: LIVEKIT_URL,
    roomName,
    participantName: 'Candidate',
    participantToken: await token.toJwt(),
  };
  return NextResponse.json(data, { headers: { 'Cache-Control': 'no-store' } });
}
