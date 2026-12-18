"""Interview coach: a voice agent that runs mock Senior Frontend Engineer interviews.

The interview is a chain of agents, one per phase, so each phase carries only its
own instructions and tools:

    IntakeAgent (introduction and warm-up)
      -> RoundAgent for each selected round (JavaScript and TypeScript, React or Vue,
         browser and performance, frontend system design, behavioral)
      -> DebriefAgent (scorecard and coaching)

Code owns the interview state (interview/bank.py): which question is current,
what was scored, and the summary. The model asks, probes and evaluates. Progress is
published as participant attributes (keys starting with "coach.") for the frontend.
"""

import asyncio
import logging
import os

from dotenv import load_dotenv
from livekit.agents import (
    Agent,
    AgentServer,
    AgentSession,
    ChatContext,
    JobContext,
    RunContext,
    STTContextOptions,
    ToolError,
    TurnHandlingOptions,
    cli,
    function_tool,
    get_job_context,
    inference,
    room_io,
)
from livekit.plugins import ai_coustics, simli

from interview import prompts
from interview.bank import InterviewState, Result, Setup

logger = logging.getLogger("agent")

load_dotenv(".env.local")

# Jargon the speech-to-text model would otherwise misspell.
FRONTEND_KEYTERMS = [
    "React",
    "Vue",
    "Nuxt",
    "Next.js",
    "Pinia",
    "TypeScript",
    "useEffect",
    "useState",
    "useMemo",
    "useCallback",
    "useRef",
    "useTransition",
    "useOptimistic",
    "useActionState",
    "AbortController",
    "IntersectionObserver",
    "requestAnimationFrame",
    "WebSocket",
    "debounce",
    "throttle",
    "memoization",
    "hydration",
    "Suspense",
    "Lighthouse",
    "Webpack",
    "Vite",
    "Babel",
    "ARIA",
    "WCAG",
    "LCP",
    "INP",
    "CLS",
    "TTFB",
    "CORS",
    "CSRF",
    "XSS",
    "IndexedDB",
    "microtask",
    "macrotask",
]


def build_avatar() -> simli.AvatarSession | None:
    """The Simli video avatar for the interviewer, or None to run voice-only.

    Needs SIMLI_API_KEY and SIMLI_FACE_ID (optionally SIMLI_EMOTION_ID) in .env.local.
    """
    api_key = os.getenv("SIMLI_API_KEY")
    face_id = os.getenv("SIMLI_FACE_ID")
    if not api_key or not face_id:
        logger.info("SIMLI_API_KEY or SIMLI_FACE_ID not set; running voice-only")
        return None
    return simli.AvatarSession(
        simli_config=simli.SimliConfig(
            api_key=api_key,
            face_id=face_id,
            emotion_id=os.getenv("SIMLI_EMOTION_ID") or None,
            # The plugin defaults (10 minute sessions, leave after 30 seconds without
            # speaking) would drop the avatar mid-interview: a full loop runs up to an
            # hour, and a system design answer can run for minutes while it listens.
            max_session_length=3600,
            max_idle_time=600,
        ),
        avatar_participant_name="Maya",
    )


async def publish(state: InterviewState) -> None:
    """Share interview progress with the frontend. A no-op outside a live room (tests)."""
    ctx = get_job_context(required=False)
    if ctx is None or not ctx.room.isconnected():
        return
    try:
        await ctx.room.local_participant.set_attributes(state.attributes())
    except Exception:
        logger.exception("failed to publish interview progress")


def next_phase(state: InterviewState) -> Agent:
    """The agent that follows the current round: the next round, or the debrief."""
    if state.has_next_round():
        state.round_index += 1
        return RoundAgent(state)
    return DebriefAgent(state)


class IntakeAgent(Agent):
    """Introduces the interview and asks the warm-up question."""

    def __init__(self, state: InterviewState, chat_ctx: ChatContext | None = None):
        super().__init__(
            instructions=prompts.intake_instructions(state), chat_ctx=chat_ctx
        )

    @function_tool()
    async def start_technical_rounds(
        self, context: RunContext[InterviewState], candidate_background: str
    ):
        """Begin the technical rounds. Call this once the warm-up question and at most one
        follow-up are done, or right away if the candidate asks to skip the introduction.

        Args:
            candidate_background: A short factual summary of what the candidate said about
                their experience, role, tech stack and the project they described. Use an
                empty string if they skipped the warm-up.
        """
        context.userdata.background = candidate_background.strip()
        return RoundAgent(context.userdata), "Starting the first technical round."


class RoundAgent(Agent):
    """Runs one interview round: asks the questions code picks, probes, and evaluates."""

    def __init__(self, state: InterviewState, chat_ctx: ChatContext | None = None):
        super().__init__(
            instructions=prompts.round_instructions(state, None), chat_ctx=chat_ctx
        )

    async def on_enter(self) -> None:
        state: InterviewState = self.session.userdata
        question = state.start_round()
        if question is None:
            # The bank has nothing left for this round; move on rather than stall.
            logger.warning("no questions left for round %s", state.round_key)
            self.session.update_agent(next_phase(state))
            return

        await self.update_instructions(prompts.round_instructions(state, question))
        await publish(state)

        intro = (
            f"Move into the {state.round_label()} round with one short transition "
            "sentence, then ask the current question."
        )
        carryover, state.carryover_feedback = state.carryover_feedback, None
        if carryover and state.setup.feedback == "coach":
            intro = (
                "First give one or two sentences of coaching feedback on the candidate's "
                f"last answer from the previous round. Strengths: {carryover.strengths or 'none noted'}. "
                f"Gaps: {carryover.gaps or 'none noted'}. Then {intro[0].lower()}{intro[1:]}"
            )
        await self.session.generate_reply(instructions=intro)

    async def _advance(self, state: InterviewState, result: Result):
        question = state.advance()
        if question is not None:
            await self.update_instructions(prompts.round_instructions(state, question))
            await publish(state)
            return (
                f"Recorded. Question {state.asked_in_round} of {state.round_total} is now "
                "the current question in your instructions. Respond as your feedback style "
                "says, then ask it."
            )
        # Round complete. The next agent delivers coach feedback on this last answer.
        state.carryover_feedback = result
        return next_phase(state), "Round complete."

    @function_tool()
    async def record_evaluation(
        self,
        context: RunContext[InterviewState],
        score: int,
        strengths: str,
        gaps: str,
    ):
        """Record your evaluation of the candidate's answer to the current question and move
        to the next one. Call it once the candidate has finished answering, including your
        follow-up questions.

        Args:
            score: An integer from 1 to 4 against the senior bar: 1 well below, 2 below,
                3 meets, 4 strong.
            strengths: What the answer did well, in one short sentence.
            gaps: What was missing or wrong compared with the rubric, in one short sentence.
        """
        state = context.userdata
        if state.current is None:
            raise ToolError("There is no current question to evaluate.")
        if not 1 <= score <= 4:
            raise ToolError("score must be an integer from 1 to 4.")
        result = state.record(score, strengths, gaps)
        return await self._advance(state, result)

    @function_tool()
    async def skip_question(self, context: RunContext[InterviewState]):
        """Skip the current question. Call it when the candidate asks to skip, or says they
        don't know the answer and don't want to attempt it."""
        state = context.userdata
        if state.current is None:
            raise ToolError("There is no current question to skip.")
        result = state.record(0, "", "Skipped by the candidate.")
        return await self._advance(state, result)

    @function_tool()
    async def end_interview(self, context: RunContext[InterviewState]):
        """End the interview early and go to the debrief. Call it only when the candidate
        clearly says they want to stop the whole interview, not just skip a question."""
        return DebriefAgent(context.userdata), "Ending the interview early."


class DebriefAgent(Agent):
    """Delivers the scorecard and answers coaching questions."""

    def __init__(self, state: InterviewState, chat_ctx: ChatContext | None = None):
        state.stage = "debrief"
        state.current = None
        super().__init__(
            instructions=prompts.debrief_instructions(state), chat_ctx=chat_ctx
        )

    async def on_enter(self) -> None:
        state: InterviewState = self.session.userdata
        await publish(state)
        if not state.results:
            await self.session.generate_reply(
                instructions=(
                    "The candidate stopped before answering any technical questions. Say so "
                    "kindly in one sentence, and offer to start again whenever they are ready "
                    "or to answer questions about preparing for senior frontend interviews."
                )
            )
            return
        await self.session.generate_reply(instructions="Give the spoken debrief now.")


server = AgentServer()


@server.rtc_session(agent_name="agent")
async def my_agent(ctx: JobContext):
    ctx.log_context_fields = {"room": ctx.room.name}

    # The frontend sends the candidate's choices (framework, rounds, length, feedback
    # style) as dispatch metadata. Anything missing or invalid falls back to defaults.
    state = InterviewState(setup=Setup.from_metadata(ctx.job.metadata))
    logger.info("interview setup: %s", state.setup)

    session = AgentSession[InterviewState](
        userdata=state,
        # Speech-to-text: see https://docs.livekit.io/agents/models/stt/
        stt=inference.STT(model="assemblyai/assemblyai-stt-3-7-realtime-agent"),
        # Keyterms bias the STT toward frontend jargon it would otherwise misspell.
        # See https://docs.livekit.io/agents/models/stt/keyterms/
        stt_context_options=STTContextOptions(
            keyterms=FRONTEND_KEYTERMS,
            keyterm_detection={"enabled": True},
        ),
        # Text-to-speech: see https://docs.livekit.io/agents/models/tts/
        tts=inference.TTS(
            model="fishaudio/s3-pro", voice="fa4c9eb3dccc4806b382b40d61c6b10a"
        ),
        # LLM: see https://docs.livekit.io/agents/models/llm/
        llm=inference.LLM(model="google/gemma-4-31b-it"),
        turn_handling=TurnHandlingOptions(
            turn_detection=inference.TurnDetector(version="v1"),
            # Candidates pause to think mid-answer. Dynamic endpointing learns their
            # rhythm, and the longer ceiling keeps the agent from cutting them off.
            endpointing={"mode": "dynamic", "min_delay": 0.6, "max_delay": 4.0},
            preemptive_generation={"enabled": True},
        ),
        # Expressive mode lets the TTS carry emotion and pacing.
        # See https://docs.livekit.io/agents/models/tts/expressive/
        expressive=True,
    )

    await session.start(
        agent=IntakeAgent(state),
        room=ctx.room,
        room_options=room_io.RoomOptions(
            audio_input=room_io.AudioInputOptions(
                noise_cancellation=ai_coustics.audio_enhancement(
                    model=ai_coustics.EnhancerModel.QUAIL_VF_S
                ),
            ),
        ),
    )

    await ctx.connect()

    # Video avatar for the interviewer. It starts after connect because the plugin
    # builds the avatar's room token from the room name, which is only known once
    # connected. If Simli can't start, the plugin logs why and the agent keeps
    # speaking through its own audio track, so the interview still runs voice-only.
    # See https://docs.livekit.io/agents/models/avatar/plugins/simli/
    avatar = build_avatar()
    if avatar is not None:
        await avatar.start(session, room=ctx.room)
        try:
            # Wait for the video so the greeting isn't heard before Maya appears.
            await avatar.wait_for_join(timeout=20)
        except asyncio.TimeoutError:
            logger.error("Simli avatar did not join within 20 seconds")

    await publish(state)

    await session.generate_reply(
        instructions=(
            "Greet the candidate, introduce yourself and the format, then ask the "
            "warm-up question."
        )
    )


if __name__ == "__main__":
    cli.run_app(server)
