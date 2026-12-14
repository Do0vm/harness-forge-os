"""Guards are the circuit breakers. They stop a run that is too long, too
expensive, stuck in a loop, or told to stop by a human (kill switch)."""
import json, os, re, time


class GuardTrip(Exception):
    def __init__(self, name, detail):
        super().__init__(detail)
        self.name = name
        self.detail = detail


class Guards:
    def __init__(self, cfg, project_dir):
        self.g = cfg.get("guards", {})
        self.dir = project_dir
        self.t0 = time.time()
        self.seen = {}

    def before_turn(self, turn, tokens, cost):
        g = self.g
        if g.get("kill_switch", True) and os.path.exists(os.path.join(self.dir, "STOP")):
            raise GuardTrip("kill_switch", "STOP file found - a human pulled the kill switch")
        if turn > int(g.get("max_turns", 15)):
            raise GuardTrip("max_turns", f"reached {g.get('max_turns')} turns")
        if tokens > int(g.get("max_tokens_total", 300000)):
            raise GuardTrip("max_tokens_total", f"used {tokens} tokens")
        if cost > float(g.get("max_cost_usd", 1.0)):
            raise GuardTrip("max_cost_usd", f"spent ${cost:.4f}")
        if time.time() - self.t0 > float(g.get("max_seconds", 300)):
            raise GuardTrip("max_seconds", f"ran longer than {g.get('max_seconds')} s")

    def repeat_check(self, name, args):
        self.per_tool = getattr(self, "per_tool", {})
        self.per_tool[name] = self.per_tool.get(name, 0) + 1
        mt = int(self.g.get("max_tool_calls", 0) or 0)
        if mt and sum(self.per_tool.values()) > mt:
            raise GuardTrip("max_tool_calls", f"more than {mt} tool calls in one run")
        rl = int(self.g.get("tool_rate_limit", 0) or 0)
        if rl and self.per_tool[name] > rl:
            raise GuardTrip("tool_rate_limit", f"'{name}' called more than {rl} times in one run")
        key = name + json.dumps(args, sort_keys=True, default=str)
        self.seen[key] = self.seen.get(key, 0) + 1
        limit = int(self.g.get("repeat_limit", 3))
        if self.seen[key] > limit:
            raise GuardTrip("repeat_limit", f"'{name}' called with the same input {self.seen[key]} times - looks stuck")

    def calls(self, name):
        return getattr(self, "per_tool", {}).get(name, 0)

    def dry_run(self, tool):
        """off | risky (tools that need approval or are high risk are simulated) | all. A tool can also set dry_run itself."""
        mode = self.g.get("dry_run", "off")
        if tool.get("dry_run"):
            return True
        if mode == "all":
            return True
        return mode == "risky" and (tool.get("permission") == "ask" or tool.get("risk") == "high")

    def filter_output(self, text):
        """Redact anything matching the block patterns before it reaches a user."""
        hits = []
        for pat in self.g.get("block_patterns", []):
            try:
                if re.search(pat, text):
                    hits.append(pat)
                    text = re.sub(pat, "[BLOCKED]", text)
            except re.error:
                pass
        return text, hits
