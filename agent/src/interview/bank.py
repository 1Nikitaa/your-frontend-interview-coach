"""Question bank, interview plan and session state for the interview coach.

The language model interprets what the candidate says; this module owns the
facts: which questions exist, which one is current, what was scored, and the
summary the debrief reads from.
"""

from __future__ import annotations

import json
import random
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Literal

BANK_PATH = Path(__file__).with_name("question_bank.json")

RoundKey = Literal["javascript", "framework", "browser", "system_design", "behavioral"]
ROUND_ORDER: list[RoundKey] = [
    "javascript",
    "framework",
    "browser",
    "system_design",
    "behavioral",
]

# Questions asked per round for each interview length.
LENGTHS: dict[str, dict[str, int]] = {
    "quick": {
        "javascript": 1,
        "framework": 2,
        "browser": 1,
        "system_design": 1,
        "behavioral": 1,
    },
    "standard": {
        "javascript": 3,
        "framework": 3,
        "browser": 2,
        "system_design": 1,
        "behavioral": 2,
    },
}

PRIORITY_WEIGHT = {1: 3.0, 2: 2.0, 3: 1.0}
# Patterns the candidate actually met in their interviews come up more often.
YOUR_INTERVIEWS_WEIGHT = 2.5


def round_label(key: str, framework: str) -> str:
    return {
        "javascript": "JavaScript and TypeScript",
        "framework": "Vue" if framework == "vue" else "React",
        "browser": "Browser, performance and accessibility",
        "system_design": "Frontend system design",
        "behavioral": "Behavioral and leadership",
    }[key]


@dataclass(frozen=True)
class Question:
    id: str
    round: str
    framework: str | None
    topic: str
    kind: str
    prompt: str
    rubric: str
    priority: int
    difficulty: str
    from_your_interviews: bool
    snippet: str | None = None

    def public(self) -> dict[str, Any]:
        """Fields safe to show the candidate. Never includes the rubric."""
        return {
            "id": self.id,
            "prompt": self.prompt,
            "topic": self.topic,
            "kind": self.kind,
            "difficulty": self.difficulty,
            "snippet": self.snippet,
            "fromYourInterviews": self.from_your_interviews,
        }


def load_bank(path: Path = BANK_PATH) -> list[Question]:
    raw = json.loads(path.read_text())
    return [
        Question(
            id=q["id"],
            round=q["round"],
            framework=q.get("framework"),
            topic=q.get("topic", ""),
            kind=q.get("kind", "concept"),
            prompt=q["prompt"],
            rubric=q["rubric"],
            priority=int(q.get("priority", 2)),
            difficulty=q.get("difficulty", "Medium"),
            from_your_interviews=bool(q.get("from_your_interviews")),
            snippet=q.get("snippet"),
        )
        for q in raw
    ]


@dataclass(frozen=True)
class Setup:
    framework: Literal["react", "vue"] = "react"
    rounds: tuple[RoundKey, ...] = tuple(ROUND_ORDER)
    length: Literal["quick", "standard"] = "standard"
    feedback: Literal["coach", "realistic"] = "coach"

    @classmethod
    def from_metadata(cls, metadata: str | None) -> Setup:
        """Parse the setup the frontend sends as job metadata; fall back to defaults."""
        try:
            data = json.loads(metadata) if metadata else {}
        except json.JSONDecodeError:
            data = {}
        if not isinstance(data, dict):
            data = {}
        framework = (
            data.get("framework")
            if data.get("framework") in ("react", "vue")
            else "react"
        )
        requested = data.get("rounds")
        rounds = (
            tuple(r for r in ROUND_ORDER if r in requested)
            if isinstance(requested, list)
            else tuple(ROUND_ORDER)
        )
        length = data.get("length") if data.get("length") in LENGTHS else "standard"
        feedback = (
            data.get("feedback")
            if data.get("feedback") in ("coach", "realistic")
            else "coach"
        )
        return cls(
            framework=framework,
            rounds=rounds or tuple(ROUND_ORDER),
            length=length,
            feedback=feedback,
        )

    def questions_in(self, round_key: str) -> int:
        return LENGTHS[self.length][round_key]


@dataclass
class Result:
    question_id: str
    round: str
    prompt: str
    score: int  # 0 = skipped, 1 to 4 otherwise
    strengths: str
    gaps: str

    def public(self) -> dict[str, Any]:
        return {
            "id": self.question_id,
            "round": self.round,
            "prompt": self.prompt,
            "score": self.score,
            "strengths": self.strengths,
            "gaps": self.gaps,
        }


SCORE_MEANING = {
    0: "skipped",
    1: "well below the senior bar",
    2: "below the senior bar",
    3: "meets the senior bar",
    4: "strong, above the senior bar",
}


def readiness(average: float | None) -> str:
    if average is None:
        return "not enough answers to judge"
    if average >= 3.3:
        return "strong hire signal for a senior role"
    if average >= 2.7:
        return "meets the senior bar"
    if average >= 2.0:
        return "borderline for a senior role"
    return "not yet at the senior bar"


@dataclass
class InterviewState:
    setup: Setup = field(default_factory=Setup)
    bank: list[Question] = field(default_factory=load_bank)
    rng: random.Random = field(default_factory=random.Random)
    background: str = ""
    stage: Literal["intro", "interview", "debrief"] = "intro"
    round_index: int = 0
    asked_in_round: int = 0
    current: Question | None = None
    asked: set[str] = field(default_factory=set)
    results: list[Result] = field(default_factory=list)
    # Feedback on the last answer of a round, spoken by the next agent in coach mode.
    carryover_feedback: Result | None = None

    @property
    def round_key(self) -> str:
        return self.setup.rounds[self.round_index]

    @property
    def round_total(self) -> int:
        return self.setup.questions_in(self.round_key)

    def round_label(self, key: str | None = None) -> str:
        return round_label(key or self.round_key, self.setup.framework)

    def pick_question(self, round_key: str) -> Question | None:
        """Choose the next unasked question for a round, weighted toward the
        candidate's own interview patterns and higher priorities, and away from
        topics already covered in this round."""
        candidates = [
            q
            for q in self.bank
            if q.round == round_key
            and q.framework in (None, self.setup.framework)
            and q.id not in self.asked
        ]
        if not candidates:
            return None
        covered = {
            q.topic for q in self.bank if q.id in self.asked and q.round == round_key
        }
        weights = []
        for q in candidates:
            weight = PRIORITY_WEIGHT.get(q.priority, 1.0)
            if q.from_your_interviews:
                weight *= YOUR_INTERVIEWS_WEIGHT
            if q.topic in covered:
                weight *= 0.2
            weights.append(weight)
        return self.rng.choices(candidates, weights=weights, k=1)[0]

    def start_round(self) -> Question | None:
        self.stage = "interview"
        self.asked_in_round = 0
        return self.advance()

    def advance(self) -> Question | None:
        """Make the next question of the current round current. None when the round is done."""
        if self.asked_in_round >= self.round_total:
            self.current = None
            return None
        question = self.pick_question(self.round_key)
        self.current = question
        if question:
            self.asked.add(question.id)
            self.asked_in_round += 1
        return question

    def record(self, score: int, strengths: str, gaps: str) -> Result:
        if self.current is None:
            raise ValueError("There is no current question to evaluate.")
        result = Result(
            question_id=self.current.id,
            round=self.round_key,
            prompt=self.current.prompt,
            score=score,
            strengths=strengths.strip(),
            gaps=gaps.strip(),
        )
        self.results.append(result)
        return result

    def has_next_round(self) -> bool:
        return self.round_index + 1 < len(self.setup.rounds)

    def summary(self) -> dict[str, Any]:
        by_round = []
        for key in self.setup.rounds:
            results = [r for r in self.results if r.round == key]
            if not results:
                continue
            scored = [r.score for r in results if r.score > 0]
            by_round.append(
                {
                    "round": key,
                    "label": self.round_label(key),
                    "average": round(sum(scored) / len(scored), 2) if scored else None,
                    "answered": len(scored),
                    "skipped": len(results) - len(scored),
                }
            )
        scored_all = [r.score for r in self.results if r.score > 0]
        average = round(sum(scored_all) / len(scored_all), 2) if scored_all else None
        return {
            "average": average,
            "readiness": readiness(average),
            "rounds": by_round,
        }

    def plan(self) -> list[dict[str, Any]]:
        return [
            {
                "key": key,
                "label": self.round_label(key),
                "questions": self.setup.questions_in(key),
            }
            for key in self.setup.rounds
        ]

    def attributes(self) -> dict[str, str]:
        """Participant attributes the frontend reads to render progress."""
        question = None
        if self.current and self.stage == "interview":
            question = {
                **self.current.public(),
                "number": self.asked_in_round,
                "total": self.round_total,
            }
        return {
            "coach.stage": self.stage,
            "coach.setup": json.dumps(
                {
                    "framework": self.setup.framework,
                    "length": self.setup.length,
                    "feedback": self.setup.feedback,
                }
            ),
            "coach.plan": json.dumps(self.plan()),
            "coach.round_index": str(self.round_index),
            "coach.question": json.dumps(question),
            "coach.results": json.dumps([r.public() for r in self.results]),
            "coach.summary": json.dumps(
                self.summary() if self.stage == "debrief" else None
            ),
        }
