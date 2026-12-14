"""Model providers. Each one keeps its own message history and returns a
normalised Reply so the loop never cares which model is behind it.

  anthropic : Claude via the official SDK (pip install anthropic)
  ollama    : local models via Ollama's /api/chat (no extra packages)
  mock      : plays the scripted 'demo' steps from agent.json - no model needed
"""
import json, os, time, urllib.request, uuid

# USD per 1M tokens (input, output). Local models cost nothing.
PRICES = {
    "claude-opus-5-5": (4.0, 20.0),
    "claude-sonnet-5-5": (2.0, 10.0),
    "claude-haiku-5-5": (0.10, 0.50),
    "claude-fable-5-2": (8.0, 40.0),
}
# Models that accept server-side refusal fallbacks.
FALLBACK_MODELS = {"claude-opus-5-5", "claude-sonnet-5-5", "claude-fable-5-2"}


class Reply:
    def __init__(self, text="", tool_calls=None, stop="end", in_tok=0, out_tok=0, model=""):
        self.text = text
        self.tool_calls = tool_calls or []   # [{"id","name","input"}]
        self.stop = stop
        self.in_tok = in_tok
        self.out_tok = out_tok
        self.model = model

    def cost(self):
        p_in, p_out = PRICES.get(self.model, (0.0, 0.0))
        return (self.in_tok * p_in + self.out_tok * p_out) / 1_000_000


def make(cfg):
    p = cfg["model"].get("provider", "mock")
    if p == "anthropic":
        return AnthropicProvider(cfg)
    if p == "ollama":
        return OllamaProvider(cfg)
    return MockProvider(cfg)


def tool_specs(cfg):
    return [t for t in cfg.get("tools", []) if t.get("permission") != "off"]


# ---------------------------------------------------------------- Claude
class AnthropicProvider:
    def __init__(self, cfg):
        try:
            import anthropic
        except ImportError:
            raise SystemExit("The anthropic package is missing: run  pip install anthropic")
        # Zero-arg client: uses `ant auth login` or the ANTHROPIC_API_KEY env var.
        self.client = anthropic.Anthropic()
        m = cfg["model"]
        self.model = m.get("id") or "claude-opus-5-5"
        self.effort = m.get("effort", "medium")
        self.max_tokens = int(m.get("max_tokens", 8000))
        self.fallback = bool(m.get("fallback", True)) and self.model in FALLBACK_MODELS
        self.tools = [{"name": t["name"], "description": t["description"],
                       "input_schema": t["schema"]} for t in tool_specs(cfg)]
        self.messages = []

    def start(self, task):
        self.messages = [{"role": "user", "content": task}]

    def call(self, system):
        kw = dict(model=self.model, max_tokens=self.max_tokens, system=system,
                  messages=self.messages, tools=self.tools,
                  output_config={"effort": self.effort})
        if self.fallback:
            resp = self.client.beta.messages.create(
                betas=["server-side-fallback-2026-07-01"], fallbacks="default", **kw)
        else:
            resp = self.client.messages.create(**kw)
        # Keep the full content (thinking blocks included) - required for the next turn.
        self.messages.append({"role": "assistant", "content": resp.content})
        text = "".join(b.text for b in resp.content if b.type == "text")
        calls = [{"id": b.id, "name": b.name, "input": b.input}
                 for b in resp.content if b.type == "tool_use"]
        stop = resp.stop_reason
        if stop == "refusal":
            cat = getattr(getattr(resp, "stop_details", None), "category", None)
            text = (text + f"\n[model declined this request: {cat}]").strip()
            calls = []
        return Reply(text, calls, stop, resp.usage.input_tokens, resp.usage.output_tokens,
                     model=self.model)

    def add_results(self, results):
        self.messages.append({"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": r["id"], "content": r["content"],
             "is_error": r["is_error"]} for r in results]})


# ---------------------------------------------------------------- Ollama
class OllamaProvider:
    def __init__(self, cfg):
        m = cfg["model"]
        self.host = os.environ.get("OLLAMA_HOST", "http://127.0.0.1:11434").rstrip("/")
        if not self.host.startswith("http"):
            self.host = "http://" + self.host
        self.model = m.get("id") or "qwen2.5:7b"
        self.max_tokens = int(m.get("max_tokens", 4000))
        self.num_ctx = int(m.get("num_ctx") or 0)   # Ollama's default context is small - raise it here
        self.think = m.get("think")                 # None = model default; False turns off hidden reasoning (qwen3 etc.) for speed
        self.tools = [{"type": "function", "function": {
            "name": t["name"], "description": t["description"], "parameters": t["schema"]}}
            for t in tool_specs(cfg)]
        self.messages = []
        self.system = ""

    def start(self, task):
        self.messages = [{"role": "user", "content": task}]

    def call(self, system):
        body = {"model": self.model, "stream": False, "tools": self.tools,
                "messages": [{"role": "system", "content": system}] + self.messages,
                "options": dict({"num_predict": self.max_tokens}, **({"num_ctx": self.num_ctx} if self.num_ctx else {}))}
        if self.think is not None:
            body["think"] = bool(self.think)
        req = urllib.request.Request(self.host + "/api/chat", data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=600) as r:
                data = json.loads(r.read())
        except OSError as e:
            raise SystemExit(f"Cannot reach Ollama at {self.host} ({e}). Start Ollama, then try again.")
        msg = data.get("message", {})
        self.messages.append(msg)
        calls = []
        for tc in msg.get("tool_calls") or []:
            fn = tc.get("function", {})
            args = fn.get("arguments", {})
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except ValueError:
                    args = {"_raw": args}
            calls.append({"id": "call_" + uuid.uuid4().hex[:8], "name": fn.get("name"), "input": args})
        return Reply(msg.get("content", ""), calls, "tool_use" if calls else "end_turn",
                     data.get("prompt_eval_count", 0), data.get("eval_count", 0), model=self.model)

    def add_results(self, results):
        for r in results:
            self.messages.append({"role": "tool", "content": r["content"], "tool_name": r["name"]})


# ---------------------------------------------------------------- Mock
class MockProvider:
    """Replays the template's demo script. Lets you test permissions, guards,
    hooks and the trace viewer with no model and no cost."""

    def __init__(self, cfg):
        self.steps = list(cfg.get("demo") or [{"say": "Mock run finished. Add demo steps to agent.json."}])
        self.i = 0
        self.turn = 0
        self.blocked = []
        self.model = "mock"

    def start(self, task):
        self.task = task
        self.i = 0

    def call(self, system):
        time.sleep(0.35)
        self.turn += 1
        in_tok = len(system) // 4 + 180 * self.turn + 60
        if self.i >= len(self.steps):
            return Reply("Done.", [], "end_turn", in_tok, 40, "mock")
        step = self.steps[self.i]
        self.i += 1
        if "tool" in step:
            call = {"id": "mock_" + uuid.uuid4().hex[:6], "name": step["tool"], "input": step.get("input", {})}
            return Reply(step.get("think", ""), [call], "tool_use", in_tok, 70 + 15 * self.turn, "mock")
        say = step.get("say", "")
        if self.blocked:
            say += f"\n\n(Mock note: {', '.join(sorted(set(self.blocked)))} did not run - it was declined or blocked.)"
        return Reply(say, [], "end_turn", in_tok, 120 + len(say) // 4, "mock")

    def add_results(self, results):
        self.blocked += [r["name"] for r in results if r["is_error"]]
