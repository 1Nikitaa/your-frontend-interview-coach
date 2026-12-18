"""Build the interview coach's question bank from the preparation spreadsheet.

Reads files/Frontend_Interview_Preparation_December_2026.xlsx, merges in the
curated research-based questions from src/interview/curated_questions.json, and
writes src/interview/question_bank.json, which the agent loads at startup.

Re-run it whenever the spreadsheet or the curated file changes:

    cd agent
    uv run --with openpyxl python scripts/build_question_bank.py

Pass a different spreadsheet path as the first argument if it moves.
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

import openpyxl

AGENT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_XLSX = (
    AGENT_DIR.parent / "files" / "Frontend_Interview_Preparation_December_2026.xlsx"
)
INTERVIEW_DIR = AGENT_DIR / "src" / "interview"
CURATED = INTERVIEW_DIR / "curated_questions.json"
OUTPUT = INTERVIEW_DIR / "question_bank.json"

# Which interview round each "React Core & Production" section belongs to.
REACT_CORE_SECTION_ROUND = {
    "React fundamentals": "framework",
    "API integration and HTTP communication": "framework",
    "React testing": "framework",
    "Error handling and React Error Boundaries": "framework",
    "WebSockets and real-time applications": "framework",
    "Practical coding and debugging – stock dashboard": "framework",  # noqa: RUF001 (matches the spreadsheet)
    "Performance optimisation and Lighthouse": "browser",
    "Bundling and build process": "browser",
    "Caching and frontend performance": "browser",
    "Deployment and CI/CD": "browser",
}

# Code snippets shown on screen for questions that need one. Keyed by question id.
# Expected answers live in the rubric, which only the interviewer sees.
SNIPPETS: dict[str, dict[str, str]] = {
    "js-003": {
        "snippet": "for (var i = 0; i < 3; i++) {\n  setTimeout(() => console.log(i), 0);\n}",
        "answer": "Logs 3, 3, 3. All callbacks share one function-scoped var i, which is 3 when they run. Fix with let (a new binding per iteration) or an IIFE or closure capturing i.",
    },
    "js-010": {
        "snippet": "console.log([] == ![]);",
        "answer": "true. ![] is false (objects are truthy). [] == false: false becomes 0, [] becomes '' via ToPrimitive, then 0. 0 == 0 is true.",
    },
    "js-030": {
        "snippet": "console.log('A');\nsetTimeout(() => console.log('B'), 0);\nPromise.resolve().then(() => console.log('C'));\nconsole.log('D');",
        "answer": "A, D, C, B. Synchronous logs first; the promise callback is a microtask that drains before the next macrotask (the timer).",
    },
    "js-031": {
        "snippet": "Promise.resolve()\n  .then(() => {\n    console.log('1');\n    Promise.resolve().then(() => console.log('2'));\n  })\n  .then(() => console.log('3'));\nsetTimeout(() => console.log('4'), 0);\nconsole.log('5');",
        "answer": "5, 1, 2, 3, 4. While the first then runs it queues the inner microtask (2); only when it returns is the chained then (3) queued, so 2 runs before 3. The timer runs last.",
    },
    "js-032": {
        "snippet": "async function foo() {\n  console.log('foo start');\n  await bar();\n  console.log('foo end');\n}\nasync function bar() {\n  console.log('bar');\n}\nconsole.log('script start');\nsetTimeout(() => console.log('timeout'), 0);\nfoo();\nPromise.resolve().then(() => console.log('promise'));\nconsole.log('script end');",
        "answer": "script start, foo start, bar, script end, foo end, promise, timeout. Code before the first await runs synchronously; the continuation after await is a microtask queued before the later .then; the timer is a macrotask.",
    },
    "js-083": {
        "snippet": "GET /user          200 ms\nGET /orders (needs user)     300 ms\nGET /recommendations (needs user)  500 ms\nGET /summary (needs orders + recommendations)  100 ms",
        "answer": "800 ms minimum: 200 for user, then orders and recommendations in parallel (the slower is 500), then summary 100. The critical path is user, recommendations, summary. Running them sequentially would take 1100 ms.",
    },
    "react-debug-01": {
        "snippet": "function Todos() {\n  const [items, setItems] = useState([]);\n  const add = (text) => {\n    items.push({ id: crypto.randomUUID(), text });\n    setItems(items);\n  };\n  // ...\n}",
        "answer": "push mutates the existing array and setItems receives the same reference, so React bails out (Object.is equal) and does not re-render. Fix: setItems(prev => [...prev, newItem]).",
    },
    "react-debug-02": {
        "snippet": "const [count, setCount] = useState(0);\nconst incrementThrice = () => {\n  setCount(count + 1);\n  setCount(count + 1);\n  setCount(count + 1);\n};",
        "answer": "count only goes up by 1: each call closes over the same count value, and the updates are batched. Fix with the functional updater setCount(c => c + 1).",
    },
    "react-debug-12": {
        "snippet": "const [seconds, setSeconds] = useState(0);\nuseEffect(() => {\n  const id = setInterval(() => setSeconds(seconds + 1), 1000);\n  return () => clearInterval(id);\n}, []);",
        "answer": "Stuck at 1: the interval callback captured seconds = 0 from the first render (stale closure). Fix with setSeconds(s => s + 1), or a ref; better still, derive elapsed time from a start timestamp so it does not drift.",
    },
    "js-004": {
        "snippet": "console.log(a);\nvar a = 1;\nconsole.log(b);\nlet b = 2;",
        "answer": "Logs undefined, then throws ReferenceError: Cannot access 'b' before initialization. var a is hoisted and initialised to undefined; let b is hoisted but sits in the temporal dead zone until its declaration runs. const behaves like let here.",
    },
    "js-024": {
        "snippet": "const counter = {\n  count: 0,\n  increment() {\n    this.count++;\n    return this.count;\n  },\n};\nconst inc = counter.increment;\nconsole.log(counter.increment());\nconsole.log(inc());",
        "answer": "Logs 1, then NaN in a sloppy-mode script (this is globalThis, undefined++ is NaN), or throws a TypeError in strict mode or an ES module (this is undefined). Extracting the method loses its receiver. Fix with counter.increment.bind(counter), an arrow wrapper () => counter.increment(), or by not relying on this.",
    },
    "js-041": {
        "snippet": "fetchUser()\n  .then((user) => {\n    fetchOrders(user.id);\n  })\n  .then((orders) => {\n    console.log(orders.length);\n  });",
        "answer": "Throws TypeError: Cannot read properties of undefined (reading 'length'). The first then does not return the fetchOrders promise, so it resolves with undefined immediately; the second then runs before the orders arrive, and a rejection from fetchOrders is unhandled. Fix: return fetchOrders(user.id), or use async/await, and add a catch.",
    },
    "react-debug-03": {
        "snippet": "function Profile({ userId }) {\n  const [user, setUser] = useState(null);\n  const options = { headers: { Accept: 'application/json' } };\n\n  useEffect(() => {\n    fetch(`/api/users/${userId}`, options)\n      .then((r) => r.json())\n      .then(setUser);\n  }, [userId, options]);\n\n  return <ProfileCard user={user} />;\n}",
        "answer": "options is a new object on every render, so the dependency changes every time: fetch, setUser, re-render, new options, fetch again, forever. Fix: move options outside the component or inside the effect, and depend only on userId. Also add an AbortController cleanup.",
    },
    "react-debug-04": {
        "snippet": "function Search({ query }) {\n  const [results, setResults] = useState([]);\n\n  useEffect(() => {\n    fetch(`/api/search?q=${query}`)\n      .then((r) => r.json())\n      .then(setResults);\n  }, [query]);\n\n  return <ResultList items={results} />;\n}",
        "answer": "Race condition: responses can arrive out of order, so a slow request for an old query resolves last and overwrites newer results. Fix: an AbortController aborted in the effect cleanup, or an ignore flag set in cleanup; optionally debounce, or use a data library such as TanStack Query that keys by query.",
    },
    "react-debug-05": {
        "snippet": "function Ticker({ symbol }) {\n  const [price, setPrice] = useState(null);\n\n  useEffect(() => {\n    const socket = new WebSocket(`wss://prices.example.com/${symbol}`);\n    socket.onmessage = (e) => setPrice(JSON.parse(e.data).price);\n  }, [symbol]);\n\n  return <span>{price}</span>;\n}",
        "answer": "The effect has no cleanup, so the socket stays open after unmount or a symbol change: it leaks connections, keeps calling setPrice, and an old symbol's prices can show for the new one. Fix: return () => socket.close() from the effect; consider one shared connection with subscribe and unsubscribe per symbol.",
    },
    "react-debug-06": {
        "snippet": "{todos.map((todo, index) => (\n  <TodoItem\n    key={index}\n    todo={todo}\n    onDelete={() => remove(todo.id)}\n  />\n))}\n\n// TodoItem keeps local state (isEditing) and renders\n// <input defaultValue={todo.text} />",
        "answer": "Using the array index as key: after deleting an item, the items below shift to new indexes, so React reuses the wrong component instances and their local state and uncontrolled input values stay attached to the wrong rows. Fix: key={todo.id}, a stable unique id.",
    },
    "react-debug-07": {
        "snippet": "const Chart = React.memo(function Chart({ data, options, onSelect }) {\n  // expensive rendering\n});\n\nfunction Dashboard({ prices }) {\n  return (\n    <Chart\n      data={prices}\n      options={{ theme: 'dark' }}\n      onSelect={(point) => console.log(point)}\n    />\n  );\n}",
        "answer": "React.memo compares props shallowly, and options and onSelect are new object and function references on every Dashboard render, so the memo never hits. Fix: hoist the constant options outside the component, wrap onSelect in useCallback (or let the React Compiler memoise), and confirm with the Profiler that data itself is stable.",
    },
    "react-debug-11": {
        "snippet": "let items = [];\n\nexport function useCart() {\n  const [, rerender] = useState(0);\n  const add = (item) => {\n    items.push(item);\n    rerender((n) => n + 1);\n  };\n  return { items, add };\n}",
        "answer": "items lives at module level, so every component calling useCart shares one array, and it is mutated rather than set through state, so other users of the hook do not re-render. Hooks share logic, not state. Fix: keep items in useState inside the hook for per-component state, or use context or a store (useSyncExternalStore) when sharing is intended.",
    },
    "react-debug-16": {
        "snippet": "function EmailField() {\n  const [user, setUser] = useState({});\n\n  useEffect(() => {\n    fetchUser().then(setUser);\n  }, []);\n\n  return (\n    <input\n      value={user.email}\n      onChange={(e) => setUser({ ...user, email: e.target.value })}\n    />\n  );\n}",
        "answer": "user.email is undefined on the first render, so the input starts uncontrolled; when the data arrives it gets a string and React warns that it switched from uncontrolled to controlled. Fix: initialise with an empty string, for example value={user.email ?? ''}, or an initial state with email: ''.",
    },
    "vue-debug-01": {
        "snippet": '<script setup>\nimport { reactive, onMounted } from \'vue\';\n\nlet todos = reactive([]);\n\nonMounted(async () => {\n  todos = await fetchTodos();\n});\n</script>\n\n<template>\n  <li v-for="todo in todos" :key="todo.id">{{ todo.text }}</li>\n</template>',
        "answer": "Reassigning the variable replaces the reactive proxy with a plain array, so the template keeps the original, empty reactive array and never updates. Fix: use const todos = ref([]) and set todos.value = await fetchTodos(), or mutate in place with todos.splice(0, todos.length, ...data).",
    },
    "vue-debug-02": {
        "snippet": '<script setup>\nimport { ref, computed } from \'vue\';\n\nconst count = ref(0);\nconst isLarge = computed(() => count > 5);\n</script>\n\n<template>\n  <button @click="count++">{{ count }}</button>\n  <p v-if="isLarge">That is a lot!</p>\n</template>',
        "answer": "In script, count is the ref object, not its number: count > 5 compares an object and is always false, so isLarge never becomes true. Templates unwrap refs automatically, script code does not. Fix: count.value > 5.",
    },
    "vue-debug-03": {
        "snippet": "<script setup>\nimport { ref, computed } from 'vue';\n\nconst todos = ref([]);\nlet filter = 'all';\n\nconst visible = computed(() =>\n  todos.value.filter((t) => filter === 'all' || t.done),\n);\n\nfunction showDone() {\n  filter = 'done';\n}\n</script>",
        "answer": "filter is a plain variable, so the computed does not track it and keeps its cached result when showDone changes it. Fix: const filter = ref('all') and read filter.value inside the computed.",
    },
    "vue-debug-06": {
        "snippet": "export default {\n  props: { count: Number },\n  setup(props) {\n    const { count } = props;\n    const doubled = computed(() => count * 2);\n    return { doubled };\n  },\n};",
        "answer": "Destructuring props inside setup() copies the current value once, so doubled never updates when the parent changes count. Fix: read props.count inside the computed, or use toRefs(props) or toRef(props, 'count'). (Vue 3.5 script setup with defineProps destructuring is compiled to stay reactive; plain setup() is not.)",
    },
}


def priority_of(value: str | None) -> int:
    match = re.match(r"P(\d)", str(value or ""))
    return int(match.group(1)) if match else 2


def rows(ws):
    """Yield data rows as dicts keyed by the header in row 2."""
    header = [str(c.value).strip() if c.value else "" for c in ws[2]]
    for row in ws.iter_rows(min_row=3, values_only=True):
        if row[0] is None:
            continue
        yield dict(zip(header, row))


def from_your_interviews(source: str | None) -> bool:
    return "your interview" in str(source or "").lower()


def standard_sheet(ws, *, id_prefix, round_key, framework, kind_for):
    out = []
    for r in rows(ws):
        number = int(r["No."])
        category = str(r.get("Category") or "")
        out.append(
            {
                "id": f"{id_prefix}-{number:03d}"
                if id_prefix == "js"
                else f"{id_prefix}-{number:02d}",
                "round": round_key,
                "framework": framework,
                "topic": category,
                "kind": kind_for(category),
                "prompt": str(r["Question / task"]).strip(),
                "rubric": str(r["What to cover / acceptance criteria"]).strip(),
                "priority": priority_of(r.get("Priority")),
                "difficulty": str(r.get("Difficulty") or "Medium"),
                "from_your_interviews": from_your_interviews(
                    r.get("Source / relevance")
                ),
                "source": "spreadsheet",
            }
        )
    return out


def js_kind(category: str) -> str:
    if category == "Output prediction":
        return "output"
    if category in ("Coding", "Problem solving"):
        return "coding"
    return "concept"


def build(xlsx_path: Path) -> list[dict]:
    wb = openpyxl.load_workbook(xlsx_path, data_only=True)
    questions: list[dict] = []

    questions += standard_sheet(
        wb["JavaScript"],
        id_prefix="js",
        round_key="javascript",
        framework=None,
        kind_for=js_kind,
    )
    for sheet, prefix, framework, kind in [
        ("React Live Coding", "react-code", "react", "machine_coding"),
        ("React Debugging", "react-debug", "react", "debugging"),
        ("Vue Live Coding", "vue-code", "vue", "machine_coding"),
        ("Vue Debugging", "vue-debug", "vue", "debugging"),
    ]:
        questions += standard_sheet(
            wb[sheet],
            id_prefix=prefix,
            round_key="framework",
            framework=framework,
            kind_for=lambda _c, k=kind: k,
        )
    questions += standard_sheet(
        wb["Performance"],
        id_prefix="perf",
        round_key="browser",
        framework=None,
        kind_for=lambda _c: "scenario",
    )
    questions += standard_sheet(
        wb["HLD"],
        id_prefix="hld",
        round_key="system_design",
        framework=None,
        kind_for=lambda _c: "design",
    )

    # The 125 React questions the user collected from their own interviews.
    for r in rows(wb["React Core & Production"]):
        section = str(r["Section"]).strip()
        round_key = REACT_CORE_SECTION_ROUND.get(section, "framework")
        stock = section.startswith("Practical coding")
        questions.append(
            {
                "id": f"react-core-{int(r['No.']):03d}",
                "round": round_key,
                # Performance, bundling, caching and deployment apply to Vue too.
                "framework": "react" if round_key == "framework" else None,
                "topic": section,
                "kind": "debugging" if stock else "concept",
                "prompt": str(r["Question"]).strip(),
                "rubric": str(r["What to prepare / answer checklist"]).strip(),
                "priority": priority_of(r.get("Priority")),
                "difficulty": "Medium",
                "from_your_interviews": True,
                "source": "spreadsheet",
            }
        )

    for q in questions:
        extra = SNIPPETS.get(q["id"])
        if extra:
            q["snippet"] = extra["snippet"]
            q["rubric"] = f"{q['rubric']} Expected answer: {extra['answer']}"

    curated = json.loads(CURATED.read_text())
    for q in curated:
        q.setdefault("framework", None)
        q.setdefault("priority", 1)
        q.setdefault("difficulty", "Hard")
        q.setdefault("from_your_interviews", False)
        q.setdefault("source", "research-2026")
    questions += curated

    ids = [q["id"] for q in questions]
    duplicates = {i for i in ids if ids.count(i) > 1}
    if duplicates:
        raise SystemExit(f"Duplicate question ids: {sorted(duplicates)}")
    missing = [i for i in SNIPPETS if i not in set(ids)]
    if missing:
        raise SystemExit(f"Snippets for unknown question ids: {missing}")
    return questions


def main() -> None:
    xlsx_path = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_XLSX
    questions = build(xlsx_path)
    OUTPUT.write_text(json.dumps(questions, indent=2, ensure_ascii=False) + "\n")

    counts: dict[str, int] = {}
    for q in questions:
        key = f"{q['round']}/{q['framework'] or 'any'}"
        counts[key] = counts.get(key, 0) + 1
    print(f"Wrote {len(questions)} questions to {OUTPUT.relative_to(AGENT_DIR)}")
    for key in sorted(counts):
        print(f"  {key}: {counts[key]}")


if __name__ == "__main__":
    main()
