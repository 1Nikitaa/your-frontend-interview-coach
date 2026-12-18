"""Tests for the interview coach.

The first group checks the code-owned interview state and needs no network.
The second group drives real agent turns through LiveKit Inference, so it needs
the LiveKit credentials in .env.local. Run everything with `uv run pytest`.
"""

import json

import pytest
from livekit.agents import AgentSession, inference, llm

from agent import DebriefAgent, RoundAgent
from interview.bank import InterviewState, Setup, load_bank

# State and question bank -----------------------------------------------------


def test_setup_falls_back_to_defaults_on_bad_metadata() -> None:
    for metadata in (None, "", "not json", "[1, 2]", '{"framework": "angular"}'):
        setup = Setup.from_metadata(metadata)
        assert setup.framework == "react"
        assert setup.length == "standard"
        assert setup.feedback == "coach"
        assert setup.rounds[0] == "javascript"


def test_setup_keeps_round_order_and_drops_unknown_rounds() -> None:
    setup = Setup.from_metadata(
        json.dumps({"rounds": ["behavioral", "nope", "javascript"], "framework": "vue"})
    )
    assert setup.rounds == ("javascript", "behavioral")
    assert setup.framework == "vue"


def test_every_round_has_enough_questions_for_both_frameworks() -> None:
    for framework in ("react", "vue"):
        state = InterviewState(setup=Setup(framework=framework))
        for key in state.setup.rounds:
            pool = [
                q
                for q in state.bank
                if q.round == key and q.framework in (None, framework)
            ]
            assert len(pool) >= state.setup.questions_in(key) * 3, (framework, key)


def test_a_full_interview_never_repeats_or_mixes_frameworks() -> None:
    state = InterviewState(setup=Setup(framework="vue"))
    seen = []
    for index in range(len(state.setup.rounds)):
        state.round_index = index
        question = state.start_round()
        while question:
            assert question.framework in (None, "vue")
            seen.append(question.id)
            state.record(3, "good", "minor")
            question = state.advance()
    assert len(seen) == len(set(seen)) == 11


def test_only_questions_with_a_snippet_claim_code_is_on_screen() -> None:
    from interview.prompts import question_block

    bank = {q.id: q for q in load_bank()}
    state = InterviewState(setup=Setup())
    # Output prediction makes no sense without code: every one must show some.
    assert all(q.snippet for q in bank.values() if q.kind == "output")

    with_code = question_block(state, bank["js-030"])
    assert "Code on the candidate's screen:" in with_code
    assert bank["js-030"].snippet in with_code

    without_code = question_block(state, bank["js-044"])  # implement debounce
    assert bank["js-044"].snippet is None
    assert "No code is shown on screen" in without_code
    assert "Code on the candidate's screen" not in without_code


def test_public_question_never_exposes_the_rubric() -> None:
    for question in load_bank():
        assert "rubric" not in question.public()
        assert question.rubric not in json.dumps(question.public())


def test_summary_excludes_skipped_questions_from_the_average() -> None:
    state = InterviewState(setup=Setup(rounds=("javascript",)))
    state.start_round()
    state.record(4, "a", "b")
    state.advance()
    state.record(0, "", "Skipped by the candidate.")
    summary = state.summary()
    assert summary["average"] == 4.0
    assert summary["rounds"][0]["skipped"] == 1


# Agent behavior (LiveKit Inference) -------------------------------------------

# The event-loop question from the candidate's own interviews, with its snippet.
EVENT_LOOP_QUESTION = "js-030"


def _judge_llm() -> llm.LLM:
    return inference.LLM(model="openai/gpt-4.1-mini")


def _agent_llm() -> llm.LLM:
    return inference.LLM(model="google/gemma-4-31b-it")


def _state_with(question_id: str, **setup) -> InterviewState:
    """A one-round interview whose only possible question is question_id."""
    bank = [q for q in load_bank() if q.id == question_id]
    return InterviewState(
        setup=Setup(rounds=(bank[0].round,), length="quick", **setup), bank=bank
    )


@pytest.mark.asyncio
async def test_asks_the_question_without_giving_away_the_answer() -> None:
    state = _state_with(EVENT_LOOP_QUESTION)
    async with (
        _judge_llm() as judge,
        _agent_llm() as agent_llm,
        AgentSession[InterviewState](llm=agent_llm, userdata=state) as session,
    ):
        await session.start(RoundAgent(state))
        result = await session.run(user_input="Sorry, could you repeat the question?")
        await (
            result.expect.next_event()
            .is_message(role="assistant")
            .judge(
                judge,
                intent=(
                    "Asks the candidate to predict the console output of the code "
                    "snippet shown on their screen. Does not reveal the output order "
                    "(A, D, C, B) or explain microtasks versus macrotasks."
                ),
            )
        )


@pytest.mark.asyncio
async def test_records_a_strong_answer_and_moves_to_the_debrief() -> None:
    state = _state_with(EVENT_LOOP_QUESTION)
    async with (
        _agent_llm() as agent_llm,
        AgentSession[InterviewState](llm=agent_llm, userdata=state) as session,
    ):
        await session.start(RoundAgent(state))
        result = await session.run(
            user_input=(
                "It logs A, then D, then C, then B. A and D are synchronous. The then "
                "callback is a microtask, and the microtask queue drains completely "
                "after the current script, before the event loop picks the next "
                "macrotask, which is the timer callback, even with zero delay."
            )
        )
        call = result.expect.contains_function_call(name="record_evaluation").event()
        assert json.loads(call.item.arguments)["score"] >= 3
        result.expect.contains_agent_handoff(new_agent_type=DebriefAgent)
    assert state.results[0].question_id == EVENT_LOOP_QUESTION
    assert state.stage == "debrief"


@pytest.mark.asyncio
async def test_skips_when_the_candidate_asks() -> None:
    state = _state_with(EVENT_LOOP_QUESTION, feedback="realistic")
    async with (
        _agent_llm() as agent_llm,
        AgentSession[InterviewState](llm=agent_llm, userdata=state) as session,
    ):
        await session.start(RoundAgent(state))
        result = await session.run(
            user_input="Honestly I have no idea, can we skip this one?"
        )
        result.expect.contains_function_call(name="skip_question")
    assert state.results[0].score == 0
