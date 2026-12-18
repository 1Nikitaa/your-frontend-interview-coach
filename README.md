# Your Frontend Interview Coach

Practice senior frontend interviews out loud with Maya, an AI interviewer on video.

**Live demo:** https://your-frontend-interview-coach.vercel.app

Designed and built by [Nikita Chauhan](https://www.linkedin.com/in/nikita-chauhan-developer/).

## What it does

You pick a framework (React or Vue), the rounds you want, a length, and a feedback style. Maya then
runs a spoken mock interview for a senior frontend role (about five years of experience):

1. **Warm-up:** your background and a project you are proud of.
2. **JavaScript and TypeScript:** concepts, output prediction and coding utilities.
3. **Framework:** React or Vue concepts, live coding and debugging.
4. **Browser and performance:** Core Web Vitals, rendering, accessibility and security.
5. **Frontend system design:** news feeds, autocomplete, chat streaming, offline-first apps.
6. **Behavioral:** ownership, conflict, mentoring and AI-assisted engineering.

While you talk, the page shows the current question, any code snippet it refers to, and your
progress through the rounds. Each answer is scored from 1 to 4 against a private rubric. At the end you
get a scorecard with a readiness level, per-round scores, and strengths and gaps for every
question. In coach mode Maya gives feedback after each answer; in realistic mode she saves it for
the end.

The question bank has 369 questions. They come from real senior frontend interviews and from
research into 2026 interview trends (React 19 and Server Components, the React Compiler, AI
features in frontend system design).

## How it is built

```
Browser (Next.js on Vercel)            LiveKit Cloud (Mumbai)
┌───────────────────────────┐          ┌──────────────────────────────────┐
│ Setup form + Turnstile    │  token   │ Python agent (LiveKit Agents)    │
│ /api/token verifies the   ├─────────►│  Intake → Round × N → Debrief    │
│ bot check, then issues a  │          │  speech-to-text, LLM, voice,     │
│ room token with the setup │◄────────►│  turn detection                  │
│ Question card, scorecard  │  audio,  │ Simli avatar (video of Maya)     │
└───────────────────────────┘  video,  └──────────────────────────────────┘
                               progress
```

- **Agent** ([`agent/`](agent/)): Python, [LiveKit Agents](https://docs.livekit.io/agents/).
  - Each phase is its own agent: intake, one per round, and a debrief. Each one carries only the
    instructions and tools that phase needs, which keeps replies fast.
  - The code, not the model, picks the questions. It weights topics from real interviews higher
    and avoids repeating a topic.
  - The model scores each answer through a tool call. Rubrics are never sent to the browser.
  - Progress reaches the page through LiveKit participant attributes.
  - Models run through LiveKit Inference. The video avatar comes from
    [Simli](https://www.simli.com/).
- **Frontend** ([`frontend/`](frontend/)): Next.js, React, Tailwind and LiveKit's React components.
  - A Cloudflare Turnstile check is verified on the server before any room token is issued.
  - Each visitor can start a limited number of interviews per hour.
  - The interview setup travels to the agent inside the token's dispatch metadata.

## Run it locally

You need a [LiveKit Cloud](https://cloud.livekit.io/) project, [uv](https://docs.astral.sh/uv/),
Node.js and pnpm. A [Simli](https://www.simli.com/) key is optional; without one the interview is
voice only.

```bash
# Agent
cd agent
cp .env.example .env.local    # add your LiveKit keys (and Simli, optionally)
uv sync
uv run --module livekit.agents download-files
uv run python src/agent.py dev

# Frontend, in a second terminal
cd frontend
cp .env.example .env.local    # add the same LiveKit keys
pnpm install
pnpm dev                      # http://localhost:3000
```

For local development the frontend can use Cloudflare's
[Turnstile test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/).

Run the agent tests with `cd agent && uv run pytest`.

## Security

No keys are stored in this repository. Each app reads its keys from a local `.env.local` file, which
git ignores. In production the keys live in Vercel's and LiveKit Cloud's secret settings. The
browser only ever receives a short-lived room token and the public Turnstile site key.

## Credits

Built on LiveKit's [agent-starter-python](https://github.com/livekit-examples/agent-starter-python)
and [agent-starter-react](https://github.com/livekit-examples/agent-starter-react). The frontend
keeps the starter's Apache 2.0 license in [`frontend/LICENSE`](frontend/LICENSE).
