#!/usr/bin/env python3
"""Vell Terminal CLI — interactive coding-agent terminal (Claude Code / Codex style)."""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import platform
import re
import readline
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

# Catppuccin Mocha ANSI palette
USE_COLOR = sys.stdout.isatty() and not os.environ.get("NO_COLOR")


def _c(code: str, text: str) -> str:
    return f"\033[{code}m{text}\033[0m" if USE_COLOR else text


def bold(t: str) -> str:
    return _c("1", t)


def dim(t: str) -> str:
    return _c("38;2;147;153;178", t)


def mauve(t: str) -> str:
    return _c("38;2;203;166;247", t)


def blue(t: str) -> str:
    return _c("38;2;137;180;250", t)


def green(t: str) -> str:
    return _c("38;2;166;227;161", t)


def yellow(t: str) -> str:
    return _c("38;2;249;226;175", t)


def peach(t: str) -> str:
    return _c("38;2;250;179;135", t)


def red(t: str) -> str:
    return _c("38;2;243;139;168", t)


def pink(t: str) -> str:
    return _c("38;2;245;194;231", t)


def sky(t: str) -> str:
    return _c("38;2;137;220;235", t)


def surface(t: str) -> str:
    return _c("38;2;88;91;112", t)


AGENTS: dict[str, dict[str, str]] = {
    "claude": {"bin": "claude", "label": "Claude Code"},
    "codex": {"bin": "codex", "label": "Codex"},
    "gemini": {"bin": "gemini", "label": "Gemini CLI"},
    "opencode": {"bin": "opencode", "label": "OpenCode"},
    "grok": {"bin": "grok", "label": "Grok Build"},
    "antigravity": {"bin": "agy", "label": "Antigravity"},
    "agy": {"bin": "agy", "label": "Antigravity"},
}

CANONICAL_AGENTS = ("claude", "codex", "gemini", "opencode", "grok", "antigravity")

SLASH_COMMANDS = (
    "/help",
    "/agent",
    "/model",
    "/resume",
    "/chats",
    "/show",
    "/diff",
    "/usage",
    "/status",
    "/history",
    "/clear",
    "/quit",
    "/exit",
)

SUBCOMMANDS = {
    "chats",
    "show",
    "search",
    "find",
    "usage",
    "status",
    "doctor",
    "build",
    "update",
    "completion",
}


def repo_root() -> Path:
    env_home = os.environ.get("VELL_HOME")
    if env_home:
        p = Path(env_home).expanduser().resolve()
        if p.exists():
            return p
    script_repo = Path(__file__).resolve().parent.parent
    if (script_repo / ".git").exists() or (script_repo / "main.blood").exists():
        return script_repo
    env_bloodline = os.environ.get("BLOODLINE_HOME")
    if env_bloodline:
        p = Path(env_bloodline).expanduser().resolve()
        if p.exists():
            return p
    return script_repo


def state_dir() -> Path:
    env_state = os.environ.get("BLOOD_WORKSPACE_STATE")
    if env_state:
        return Path(env_state).expanduser()
    xdg = os.environ.get("XDG_STATE_HOME")
    base = Path(xdg).expanduser() if xdg else Path.home() / ".local" / "state"
    return base / "blood-workspace-2"


def workspace_file() -> Path:
    return state_dir() / "workspace.json"


def history_file() -> Path:
    return state_dir() / "cli_history"


def load_workspace() -> dict[str, Any]:
    path = workspace_file()
    if not path.exists():
        return {"projects": []}
    try:
        with path.open("r", encoding="utf-8") as f:
            data = json.load(f)
        return data if isinstance(data, dict) else {"projects": []}
    except (OSError, json.JSONDecodeError) as exc:
        print(red(f"Fehler beim Lesen von {path}: {exc}"), file=sys.stderr)
        return {"projects": []}


def find_vell_binary() -> Path | None:
    if platform.system() == "Darwin":
        for app in (
            Path.home() / "Applications" / "Vell.app" / "Contents" / "MacOS" / "Vell",
            Path("/Applications/Vell.app/Contents/MacOS/Vell"),
        ):
            if app.is_file() and os.access(app, os.X_OK):
                return app
    linux_bin = repo_root() / "build" / "blood-workspace"
    if linux_bin.is_file() and os.access(linux_bin, os.X_OK):
        return linux_bin
    return None


def normalize_provider(name: str | None) -> str:
    if not name:
        return ""
    low = name.strip().lower()
    if low == "agy":
        return "antigravity"
    if low == "cursor":
        return "grok" if shutil.which("grok") else "cursor"
    return low


def short_path(p: str) -> str:
    home = str(Path.home())
    return "~" + p[len(home):] if p.startswith(home) else p


def truncate(text: str, width: int) -> str:
    clean = " ".join(text.split())
    if len(clean) <= width:
        return clean
    return clean[: max(1, width - 1)] + "…"


def format_tokens(n: int) -> str:
    if n >= 1_000_000:
        return f"{n / 1_000_000:.2f}M"
    if n >= 1_000:
        return f"{n / 1_000:.1f}k"
    return str(n)


def git_branch(cwd: Path) -> str:
    try:
        return subprocess.check_output(
            ["git", "-C", str(cwd), "rev-parse", "--abbrev-ref", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
    except (OSError, subprocess.CalledProcessError):
        return ""


def list_entries(ws: dict[str, Any], include_archived: bool = False) -> list[dict[str, Any]]:
    items = ws.get("projects") or []
    result = []
    for item in items:
        if not isinstance(item, dict):
            continue
        if not include_archived and item.get("chat_archived"):
            continue
        result.append(item)
    return result


def resolve_chat(ws: dict[str, Any], ref: str) -> dict[str, Any] | None:
    entries = list_entries(ws, include_archived=True)
    if not entries:
        return None
    if ref.isdigit():
        idx = int(ref) - 1
        visible = list_entries(ws, include_archived=False)
        if 0 <= idx < len(visible):
            return visible[idx]
    for item in entries:
        if item.get("id") == ref:
            return item
    low = ref.lower()
    for item in entries:
        cid = str(item.get("id", "")).lower()
        title = str(item.get("title", "")).lower()
        if cid.endswith(low) or low in title or low in cid:
            return item
    return None


def match_project_for_dir(ws: dict[str, Any], cwd: Path) -> dict[str, Any] | None:
    target = str(cwd.resolve())
    best: dict[str, Any] | None = None
    best_len = -1
    for item in ws.get("projects") or []:
        if not isinstance(item, dict):
            continue
        root = str(item.get("root") or item.get("id") or "")
        if not root:
            continue
        if target == root or target.startswith(root + os.sep):
            if len(root) > best_len:
                best = item
                best_len = len(root)
    return best


def pick_default_agent(preferred: str | None = None) -> str | None:
    pref = normalize_provider(preferred)
    if pref in AGENTS and shutil.which(AGENTS[pref]["bin"]):
        return pref
    for name in CANONICAL_AGENTS:
        if shutil.which(AGENTS[name]["bin"]):
            return name
    return None


def expand_at_mentions(prompt: str, cwd: Path, max_bytes: int = 24_000) -> tuple[str, list[str]]:
    """Expand @path/to/file references into attached file context blocks (Claude/Codex style)."""
    attached: list[str] = []
    blocks: list[str] = []
    seen: set[Path] = set()

    for match in re.finditer(r"(?<!\S)@([A-Za-z0-9_./\-]+)", prompt):
        raw_rel = match.group(1).rstrip(".,:;!?)")
        candidate = (cwd / raw_rel).resolve()
        if candidate in seen or not candidate.is_file():
            continue
        try:
            content = candidate.read_text(encoding="utf-8", errors="replace")
        except OSError:
            continue
        seen.add(candidate)
        attached.append(raw_rel)
        if len(content) > max_bytes:
            content = content[:max_bytes] + "\n... [gekürzt]"
        blocks.append(f"--- Datei: {raw_rel} ---\n{content}")

    if not blocks:
        return prompt, []
    return prompt + "\n\n" + "\n\n".join(blocks), attached


def build_agent_command(
    agent: str,
    prompt: str,
    model: str | None = None,
    session_id: str | None = None,
    continue_turn: bool = False,
) -> list[str]:
    agent = normalize_provider(agent)
    if agent == "claude":
        cmd = ["claude", "-p"]
        if session_id:
            cmd += ["--resume", session_id]
        elif continue_turn:
            cmd.append("--continue")
        if model:
            cmd += ["--model", model]
        cmd.append(prompt)
        return cmd
    if agent == "codex":
        cmd = ["codex", "exec"]
        if model:
            cmd += ["-m", model]
        cmd.append(prompt)
        return cmd
    if agent == "gemini":
        cmd = ["gemini", "-p", prompt, "--output-format", "text"]
        if model:
            cmd += ["-m", model]
        return cmd
    if agent == "opencode":
        cmd = ["opencode", "run"]
        if model:
            cmd += ["-m", model]
        cmd.append(prompt)
        return cmd
    if agent == "grok":
        cmd = ["grok", "-p", prompt]
        if model:
            cmd += ["-m", model]
        return cmd
    if agent == "antigravity":
        cmd = ["agy", "chat", prompt]
        if model:
            cmd += ["--model", model]
        return cmd
    raise ValueError(f"Unbekannter Agent: {agent}")


def run_agent_turn(
    agent: str,
    prompt: str,
    cwd: Path,
    model: str | None = None,
    session_id: str | None = None,
    continue_turn: bool = False,
) -> tuple[int, float]:
    info = AGENTS.get(agent)
    if not info or not shutil.which(info["bin"]):
        print(red(f"Agent '{agent}' ist nicht installiert oder nicht im PATH."), file=sys.stderr)
        return 1, 0.0
    cmd = build_agent_command(agent, prompt, model=model, session_id=session_id, continue_turn=continue_turn)
    t0 = time.monotonic()
    try:
        proc = subprocess.run(cmd, cwd=str(cwd))
        return proc.returncode, time.monotonic() - t0
    except KeyboardInterrupt:
        print()
        print(yellow("Abgebrochen."))
        return 130, time.monotonic() - t0
    except OSError as exc:
        print(red(f"Konnte {cmd[0]} nicht starten: {exc}"), file=sys.stderr)
        return 1, time.monotonic() - t0


def _compose_prompt_with_history(prompt: str, history: list[tuple[str, str]], max_turns: int = 6) -> str:
    if not history:
        return prompt
    recent = history[-max_turns:]
    lines = ["Kontext aus dem bisherigen Chat:"]
    for role, text in recent:
        lines.append(f"{role}: {truncate(text, 400)}")
    lines.append("")
    lines.append(f"Aktuelle Anfrage:\n{prompt}")
    return "\n".join(lines)


# --- Terminal UI Helpers ---


def _term_width() -> int:
    return max(60, min(96, shutil.get_terminal_size((80, 24)).columns))


def print_banner(cwd: Path, agent: str, model: str | None, session_id: str | None, title: str | None) -> None:
    w = _term_width()
    inner = w - 2
    branch = git_branch(cwd)
    dir_line = short_path(str(cwd)) + (f" ({branch})" if branch else "")
    agent_label = AGENTS.get(agent, {}).get("label", agent)
    model_str = model or "default"
    sess_str = f" · session {session_id[:8]}…" if session_id else ""

    def pad_row(raw_len: int, styled: str) -> str:
        pad = max(0, inner - 2 - raw_len)
        return surface("│") + " " + styled + (" " * pad) + " " + surface("│")

    t_title = truncate(title, max(12, inner - 24)) if title else ""
    r1_raw = "◆ Vell Terminal" + (f"  ·  {t_title}" if t_title else "")
    r1_styled = bold(mauve("◆ Vell Terminal")) + (f"  {dim('·')}  {bold(t_title)}" if t_title else "")

    t_dir = truncate(dir_line, inner - 12)
    r2_raw = f"  dir:   {t_dir}"
    r2_styled = f"  {dim('dir:')}   {blue(t_dir)}"

    t_agent = truncate(f"{agent_label} / {model_str}{sess_str}", inner - 12)
    r3_raw = f"  agent: {t_agent}"
    r3_styled = f"  {dim('agent:')} {pink(t_agent)}"

    r4_raw = "  tips:  /agent · /model · /resume · /diff · !cmd · @file · /help"
    r4_styled = f"  {dim(r4_raw.strip())}"

    print(surface("╭" + "─" * inner + "╮"))
    print(pad_row(len(r1_raw), r1_styled))
    print(pad_row(len(r2_raw), r2_styled))
    print(pad_row(len(r3_raw), r3_styled))
    print(pad_row(len(r4_raw), "  " + r4_styled.lstrip()))
    print(surface("╰" + "─" * inner + "╯"))
    print()


def render_chat_bar_chrome(cwd: Path, agent: str, model: str | None, width: int | None = None) -> tuple[str, str, str]:
    """Return (top_border, bottom_border, status_line) for the interactive chat bar."""
    w = width if width is not None else _term_width()
    inner = w - 2
    model_str = model or "default"
    left_raw = "─ Chat "
    right_raw = f" {agent} · {model_str} ─"
    fill_len = max(1, inner - len(left_raw) - len(right_raw))

    top = (
        surface("╭─ ")
        + bold(mauve("Chat"))
        + surface(" " + "─" * fill_len + " ")
        + pink(agent)
        + dim(f" · {model_str}")
        + surface(" ─╮")
    )
    bottom = surface("╰" + "─" * inner + "╯")

    branch = git_branch(cwd)
    dir_txt = short_path(str(cwd)) + (f" ({branch})" if branch else "")
    status_raw = f"  {dir_txt} · /help · /agent · /diff · !cmd · @file"
    status = dim(truncate(status_raw, w))
    return top, bottom, status


def prompt_chat_bar(cwd: Path, agent: str, model: str | None) -> str:
    """Render a framed chat composer bar and read one line with readline."""
    if not (sys.stdout.isatty() and sys.stdin.isatty()):
        return input("❯ ").strip()

    top, bottom, status = render_chat_bar_chrome(cwd, agent, model)
    sys.stdout.write(f"{top}\n\n{bottom}\n{status}")
    # Move cursor up 2 lines onto the empty input line inside the chat bar
    sys.stdout.write("\033[2A\r")
    sys.stdout.flush()
    try:
        # Wrap ANSI sequences in \001/\002 so readline computes prompt width accurately
        rl_prompt = f"\001\033[1m\033[38;2;137;180;250m\002❯\001\033[0m\002 " if USE_COLOR else "❯ "
        text = input(rl_prompt).strip()
    finally:
        # Clear the bottom border + status bar so scrollback stays clean
        sys.stdout.write("\r\033[J")
        sys.stdout.flush()
    return text


def _setup_readline(cwd: Path) -> None:
    hist = history_file()
    try:
        hist.parent.mkdir(parents=True, exist_ok=True)
        if hist.exists():
            readline.read_history_file(str(hist))
        readline.set_history_length(1000)
    except OSError:
        pass

    def completer(text: str, state: int) -> str | None:
        buf = readline.get_line_buffer()
        matches: list[str] = []
        if buf.startswith("/agent "):
            prefix = buf[len("/agent ") :].strip()
            matches = [a for a in CANONICAL_AGENTS if a.startswith(prefix)]
        elif text.startswith("/"):
            matches = [c for c in SLASH_COMMANDS if c.startswith(text)]
        elif text.startswith("@"):
            rel = text[1:]
            base = (cwd / rel).parent if "/" in rel else cwd
            stem = Path(rel).name if "/" in rel else rel
            if base.is_dir():
                for entry in sorted(base.iterdir()):
                    if entry.name.startswith(".") and not stem.startswith("."):
                        continue
                    if entry.name.startswith(stem):
                        rel_path = str(entry.relative_to(cwd))
                        if entry.is_dir():
                            rel_path += "/"
                        matches.append("@" + rel_path)
        return matches[state] if state < len(matches) else None

    readline.set_completer(completer)
    readline.set_completer_delims(" \t\n")
    if "libedit" in (readline.__doc__ or ""):
        readline.parse_and_bind("bind ^I rl_complete")
    else:
        readline.parse_and_bind("tab: complete")


def _save_readline_history() -> None:
    try:
        readline.write_history_file(str(history_file()))
    except OSError:
        pass


def render_messages(messages: list[dict[str, Any]], last: int) -> None:
    subset = messages[-last:] if last > 0 else messages
    for msg in subset:
        if not isinstance(msg, dict):
            continue
        role = str(msg.get("role") or "unknown")
        text = str(msg.get("text") or "").strip()
        if not text:
            continue
        if role == "user":
            header = bold(blue("❯ You"))
        elif role == "assistant":
            model = msg.get("model") or msg.get("agent") or "Assistant"
            header = bold(mauve(f"◆ {model}"))
        else:
            header = dim(f"· {role}")
        print(header)
        print(text)
        print()


def print_diff_summary(cwd: Path) -> None:
    try:
        status = subprocess.check_output(["git", "-C", str(cwd), "status", "-s"], stderr=subprocess.DEVNULL, text=True).strip()
        diffstat = subprocess.check_output(["git", "-C", str(cwd), "diff", "--stat"], stderr=subprocess.DEVNULL, text=True).strip()
    except (OSError, subprocess.CalledProcessError):
        print(dim("Kein Git-Repository im aktuellen Ordner."))
        return
    if not status and not diffstat:
        print(green("✓ Working Tree ist sauber."))
        return
    if status:
        print(bold(mauve("Git Status")))
        print(status)
    if diffstat:
        print()
        print(bold(mauve("Diff Summary")))
        print(diffstat)


# --- Interactive Terminal Session (Claude Code / Codex style) ---


def run_interactive(
    cwd: Path,
    agent: str,
    model: str | None = None,
    chat: dict[str, Any] | None = None,
) -> int:
    session_id: str | None = None
    if chat and normalize_provider(chat.get("provider")) == agent and chat.get("session"):
        session_id = str(chat["session"])

    history: list[tuple[str, str]] = []
    if chat:
        for m in (chat.get("messages") or [])[-8:]:
            if isinstance(m, dict) and m.get("role") in ("user", "assistant") and m.get("text"):
                history.append((str(m["role"]), str(m["text"])))

    title = str(chat.get("title")) if (chat and chat.get("title")) else None
    print_banner(cwd, agent, model, session_id, title)

    if chat and chat.get("messages"):
        render_messages(chat["messages"], last=4)

    _setup_readline(cwd)
    turn_count = 0

    try:
        while True:
            agent_tag = pink(agent)
            try:
                raw = prompt_chat_bar(cwd, agent, model)
            except EOFError:
                print()
                break
            except KeyboardInterrupt:
                print()
                continue

            if not raw:
                continue

            # Shell escape: !git status, !ls, etc.
            if raw.startswith("!"):
                shell_cmd = raw[1:].strip()
                if shell_cmd:
                    subprocess.run(shell_cmd, shell=True, cwd=str(cwd))
                continue

            # Slash commands
            if raw.startswith("/"):
                parts = raw.split(maxsplit=1)
                cmd = parts[0].lower()
                arg = parts[1].strip() if len(parts) > 1 else ""

                if cmd in ("/q", "/quit", "/exit"):
                    break
                if cmd == "/help":
                    print(bold(mauve("Vell Terminal Befehle")))
                    print(f"  {blue('/agent [name]')}   Agent wechseln ({', '.join(CANONICAL_AGENTS)})")
                    print(f"  {blue('/model [name]')}   Modell setzen oder mit 'reset' zurücksetzen")
                    print(f"  {blue('/resume [nr]')}    Bestehenden Vell-Chat laden/fortsetzen")
                    print(f"  {blue('/chats [filter]')} Gespeicherte Vell-Chats anzeigen")
                    print(f"  {blue('/show <nr>')}      Chatverlauf anzeigen")
                    print(f"  {blue('/diff')}           Git-Status & Diff-Statistik anzeigen")
                    print(f"  {blue('/usage')}          Token-Verbrauch anzeigen")
                    print(f"  {blue('/status')}         Vell- & Agent-Status anzeigen")
                    print(f"  {blue('/history [n]')}    Letzte Turns dieser Session anzeigen")
                    print(f"  {blue('/clear')}          Session-Kontext zurücksetzen")
                    print(f"  {blue('!<befehl>')}       Shell-Befehl direkt ausführen (z. B. !git status)")
                    print(f"  {blue('@<datei>')}        Datei als Kontext anhängen (z. B. @README.md)")
                    print(f"  {blue('/quit')}           Beenden (oder Ctrl+D)")
                    print()
                    continue
                if cmd == "/agent":
                    if not arg:
                        print(bold("Verfügbare Agents:"))
                        for name in CANONICAL_AGENTS:
                            info = AGENTS[name]
                            avail = shutil.which(info["bin"])
                            marker = green("●") if name == agent else (green("○") if avail else dim("·"))
                            print(f"  {marker} {name:<12} {dim(info['label'])}")
                        continue
                    target = normalize_provider(arg)
                    if target not in AGENTS:
                        print(yellow(f"Verfügbar: {', '.join(CANONICAL_AGENTS)}"))
                    elif not shutil.which(AGENTS[target]["bin"]):
                        print(red(f"'{target}' ({AGENTS[target]['bin']}) nicht im PATH."))
                    else:
                        agent = target
                        session_id = None
                        turn_count = 0
                        print(green(f"✓ Agent: {agent}"))
                    continue
                if cmd == "/model":
                    if not arg or arg == "reset":
                        model = None
                        print(green("✓ Modell: default"))
                    else:
                        model = arg
                        print(green(f"✓ Modell: {model}"))
                    continue
                if cmd == "/resume":
                    ws_now = load_workspace()
                    if not arg:
                        cmd_chats(argparse.Namespace(filter=None, all=False, limit=15, json=False))
                        continue
                    target_chat = resolve_chat(ws_now, arg)
                    if not target_chat:
                        print(red(f"Chat '{arg}' nicht gefunden."))
                        continue
                    if target_chat.get("root"):
                        cwd = Path(str(target_chat["root"])).expanduser().resolve()
                    picked = pick_default_agent(target_chat.get("provider"))
                    if picked:
                        agent = picked
                    session_id = str(target_chat.get("session") or "") or None
                    history = [
                        (str(m["role"]), str(m["text"]))
                        for m in (target_chat.get("messages") or [])[-8:]
                        if isinstance(m, dict) and m.get("role") in ("user", "assistant") and m.get("text")
                    ]
                    turn_count = 0
                    print(green(f"✓ Chat geladen: {target_chat.get('title') or target_chat.get('id')}"))
                    render_messages(target_chat.get("messages") or [], last=4)
                    continue
                if cmd == "/chats":
                    cmd_chats(argparse.Namespace(filter=arg or None, all=False, limit=20, json=False))
                    continue
                if cmd == "/show":
                    if not arg:
                        print(yellow("Nutzung: /show <nr|id>"))
                    else:
                        cmd_show(argparse.Namespace(chat=arg, last=15, json=False))
                    continue
                if cmd == "/diff":
                    print_diff_summary(cwd)
                    continue
                if cmd == "/usage":
                    cmd_usage(argparse.Namespace(days=7, by_project=False, json=False))
                    continue
                if cmd == "/status":
                    cmd_status(argparse.Namespace(json=False))
                    continue
                if cmd == "/clear":
                    history.clear()
                    session_id = None
                    turn_count = 0
                    print(green("✓ Kontext geleert"))
                    continue
                if cmd == "/history":
                    n = int(arg) if arg.isdigit() else 6
                    if not history:
                        print(dim("Noch kein Verlauf."))
                    else:
                        for role, text in history[-n:]:
                            tag = blue("You") if role == "user" else mauve("Assistant")
                            print(f"{tag}: {truncate(text, 120)}")
                    continue

                print(yellow(f"Unbekannter Befehl: {cmd} (nutze /help)"))
                continue

            # Expand @file mentions
            expanded_prompt, attached = expand_at_mentions(raw, cwd)
            if attached:
                print(dim(f"  📎 Kontext angehängt: {', '.join(attached)}"))

            use_continue = agent == "claude" and not session_id and turn_count > 0
            effective_prompt = (
                expanded_prompt
                if (session_id or use_continue)
                else _compose_prompt_with_history(expanded_prompt, history)
            )
            print(dim(f"◆ {agent_tag}" + (f" ({model})" if model else "")))
            rc, elapsed = run_agent_turn(
                agent,
                effective_prompt,
                cwd=cwd,
                model=model,
                session_id=session_id,
                continue_turn=use_continue,
            )
            status_mark = green("✓") if rc == 0 else red(f"✗ ({rc})")
            print(dim(f"  {status_mark} {elapsed:.1f}s"))
            print()
            if rc == 0:
                history.append(("user", raw))
                turn_count += 1
    finally:
        _save_readline_history()
    return 0


# --- Utility Subcommands ---


def cmd_status(args: argparse.Namespace) -> int:
    root = repo_root()
    commit = "unbekannt"
    try:
        out = subprocess.check_output(
            ["git", "-C", str(root), "rev-parse", "--short", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        branch = subprocess.check_output(
            ["git", "-C", str(root), "rev-parse", "--abbrev-ref", "HEAD"],
            stderr=subprocess.DEVNULL,
            text=True,
        ).strip()
        commit = f"{branch} @ {out}"
    except (OSError, subprocess.CalledProcessError):
        pass

    ws = load_workspace()
    all_entries = ws.get("projects") or []
    roots = {str(p.get("parent") or p.get("root") or p.get("id")) for p in all_entries if isinstance(p, dict)}
    active = sum(1 for p in all_entries if isinstance(p, dict) and p.get("running"))
    archived = sum(1 for p in all_entries if isinstance(p, dict) and p.get("chat_archived"))
    vell_bin = find_vell_binary()
    blood_bin = shutil.which("blood")

    if args.json:
        payload = {
            "repo": str(root),
            "git": commit,
            "binary": str(vell_bin) if vell_bin else None,
            "state_file": str(workspace_file()),
            "projects": len(roots),
            "chats": len(all_entries),
            "archived": archived,
            "running": active,
            "blood": blood_bin,
            "agents": {name: shutil.which(AGENTS[name]["bin"]) for name in CANONICAL_AGENTS},
        }
        print(json.dumps(payload, indent=2))
        return 0

    print(bold(mauve("Vell Terminal Status")))
    print(f"  Repo:      {blue(short_path(str(root)))} {dim(f'({commit})')}")
    print(f"  State:     {short_path(str(workspace_file()))}")
    print(
        f"  Workspace: {bold(str(len(roots)))} Projekte · "
        f"{bold(str(len(all_entries)))} Chats "
        f"{dim(f'({archived} archiviert, {active} aktiv)')}"
    )
    print(f"  Blood:     {green(blood_bin) if blood_bin else yellow('nicht im PATH')}")
    print()
    print(bold("Agents"))
    for name in CANONICAL_AGENTS:
        info = AGENTS[name]
        path = shutil.which(info["bin"])
        mark = green("✓") if path else dim("·")
        detail = dim(path) if path else dim("nicht installiert")
        print(f"  {mark} {info['label']:<13} {detail}")
    return 0


def cmd_chats(args: argparse.Namespace) -> int:
    ws = load_workspace()
    entries = list_entries(ws, include_archived=args.all)
    if args.filter:
        q = args.filter.lower()
        entries = [
            e
            for e in entries
            if q in str(e.get("id", "")).lower()
            or q in str(e.get("root", "")).lower()
            or q in str(e.get("title", "")).lower()
        ]
    if args.limit and args.limit > 0:
        entries = entries[: args.limit]

    if args.json:
        out = [
            {
                "index": i + 1,
                "id": e.get("id"),
                "root": e.get("root"),
                "title": e.get("title"),
                "provider": e.get("provider"),
                "model": e.get("model"),
                "messages": len(e.get("messages") or []),
                "has_session": bool(e.get("session")),
                "archived": bool(e.get("chat_archived")),
            }
            for i, e in enumerate(entries)
        ]
        print(json.dumps(out, indent=2))
        return 0

    if not entries:
        print(dim("Keine passenden Chats gefunden."))
        return 0

    print(bold(mauve(f"Vell Chats ({len(entries)})")))
    for i, e in enumerate(entries, start=1):
        proj_name = Path(str(e.get("root") or e.get("id") or "")).name
        title = truncate(str(e.get("title") or "(ohne Titel)"), 54)
        model = str(e.get("active_model") or e.get("model") or e.get("provider") or "–")
        msgs = len(e.get("messages") or [])
        sess = green("●") if e.get("session") else dim("○")
        pin = yellow("★") if e.get("chat_pinned") else " "
        idx_str = f"{i:>2}"
        print(
            f" {dim(idx_str)} {sess}{pin} {bold(title):<56} "
            f"{blue(proj_name):<14} {dim(f'{msgs:>3} msg · {model}')}"
        )
    print()
    print(dim("Tipp: `vell --resume <nr>` zum Weiterchatten · `vell show <nr>` zum Lesen"))
    return 0


def cmd_show(args: argparse.Namespace) -> int:
    ws = load_workspace()
    chat = resolve_chat(ws, args.chat)
    if not chat:
        print(red(f"Chat '{args.chat}' nicht gefunden. Nutze `vell chats`."), file=sys.stderr)
        return 1

    msgs = chat.get("messages") or []
    if args.json:
        print(json.dumps({"id": chat.get("id"), "title": chat.get("title"), "messages": msgs[-args.last :]}, indent=2))
        return 0

    title = chat.get("title") or chat.get("id")
    print(bold(mauve(str(title))))
    print(
        dim(
            f"{short_path(str(chat.get('root') or ''))} · "
            f"{chat.get('provider') or 'agent'} / {chat.get('model') or 'default'} · "
            f"{len(msgs)} Nachrichten"
        )
    )
    print(dim("─" * 60))
    render_messages(msgs, args.last)
    return 0


def cmd_search(args: argparse.Namespace) -> int:
    ws = load_workspace()
    q = args.query.lower()
    hits: list[dict[str, Any]] = []
    for idx, entry in enumerate(list_entries(ws, include_archived=args.all), start=1):
        title = str(entry.get("title") or "")
        matched_snippet = ""
        if q in title.lower():
            matched_snippet = title
        else:
            for msg in reversed(entry.get("messages") or []):
                txt = str(msg.get("text") or "")
                pos = txt.lower().find(q)
                if pos != -1:
                    start = max(0, pos - 40)
                    end = min(len(txt), pos + len(q) + 80)
                    matched_snippet = ("…" if start > 0 else "") + txt[start:end].replace("\n", " ") + ("…" if end < len(txt) else "")
                    break
        if matched_snippet:
            hits.append(
                {
                    "index": idx,
                    "id": entry.get("id"),
                    "root": entry.get("root"),
                    "title": title or "(ohne Titel)",
                    "snippet": matched_snippet,
                }
            )
    if args.json:
        print(json.dumps(hits, indent=2))
        return 0
    if not hits:
        print(dim(f"Keine Treffer für '{args.query}'."))
        return 0

    print(bold(mauve(f"Treffer für '{args.query}' ({len(hits)})")))
    for h in hits[: args.limit]:
        proj = Path(str(h["root"] or "")).name
        idx_str = f"{h['index']:>2}"
        print(f" {dim(idx_str)} {bold(truncate(h['title'], 50))} {blue(f'[{proj}]')}")
        print(f"    {dim(truncate(h['snippet'], 96))}")
    return 0


def cmd_usage(args: argparse.Namespace) -> int:
    vell_bin = find_vell_binary()
    if not vell_bin:
        print(red("Vell-Binary nicht gefunden (`vell build`)."), file=sys.stderr)
        return 1
    try:
        raw = subprocess.check_output(
            [str(vell_bin), "--usage", str(Path.home())],
            stderr=subprocess.DEVNULL,
            text=True,
        )
        rows = json.loads(raw) if raw.strip() else []
    except (OSError, subprocess.CalledProcessError, json.JSONDecodeError) as exc:
        print(red(f"Usage konnte nicht gelesen werden: {exc}"), file=sys.stderr)
        return 1

    if args.days > 0 and rows:
        today_day = int(dt.datetime.now().timestamp() // 86400)
        cutoff = today_day - (args.days - 1)
        rows = [r for r in rows if int(r.get("day", 0)) >= cutoff]

    if args.json:
        print(json.dumps(rows, indent=2))
        return 0
    if not rows:
        print(dim(f"Keine Token-Usage-Daten in den letzten {args.days} Tagen."))
        return 0

    key_field = "project" if args.by_project else "model"
    totals: dict[str, dict[str, int]] = {}
    grand = {"input": 0, "cached": 0, "output": 0}
    for r in rows:
        label = str(r.get(key_field) or r.get("agent") or "unbekannt")
        if key_field == "project" and label:
            label = Path(label).name or label
        elif key_field == "model":
            agent = r.get("agent") or ""
            label = f"{agent}:{label}" if agent else label
        bucket = totals.setdefault(label, {"input": 0, "cached": 0, "output": 0})
        for k in ("input", "cached", "output"):
            val = int(r.get(k, 0) or 0)
            bucket[k] += val
            grand[k] += val

    print(bold(mauve(f"Vell Token Usage (letzte {args.days} Tage)")))
    print(f"  {dim('Ziel'):<38} {dim('Input'):>10} {dim('Cached'):>10} {dim('Output'):>10} {dim('Gesamt'):>10}")
    print(dim("  " + "─" * 78))
    sorted_items = sorted(
        totals.items(),
        key=lambda kv: kv[1]["input"] + kv[1]["cached"] + kv[1]["output"],
        reverse=True,
    )
    for label, b in sorted_items:
        total = b["input"] + b["cached"] + b["output"]
        print(
            f"  {truncate(label, 36):<38} "
            f"{format_tokens(b['input']):>10} "
            f"{format_tokens(b['cached']):>10} "
            f"{format_tokens(b['output']):>10} "
            f"{bold(format_tokens(total)):>10}"
        )
    print(dim("  " + "─" * 78))
    g_total = grand["input"] + grand["cached"] + grand["output"]
    print(
        f"  {bold('Gesamt'):<38} "
        f"{bold(format_tokens(grand['input'])):>10} "
        f"{bold(format_tokens(grand['cached'])):>10} "
        f"{bold(format_tokens(grand['output'])):>10} "
        f"{bold(green(format_tokens(g_total))):>10}"
    )
    return 0


def cmd_build(_args: argparse.Namespace) -> int:
    root = repo_root()
    if platform.system() == "Darwin":
        script = root / "macos" / "build.sh"
        cmd = [str(script), "view2"]
    else:
        script = root / "build.sh"
        cmd = [str(script)]
    if not script.exists():
        print(red(f"{script} nicht gefunden."), file=sys.stderr)
        return 1
    return subprocess.run(cmd, cwd=str(root)).returncode


def cmd_update(_args: argparse.Namespace) -> int:
    root = repo_root()
    script = root / ("macos" if platform.system() == "Darwin" else "") / "update.sh"
    if not script.exists():
        print(red(f"{script} nicht gefunden."), file=sys.stderr)
        return 1
    return subprocess.run([str(script)], cwd=str(root)).returncode


ZSH_COMPLETION = r"""#compdef vell

_vell() {
  local -a commands
  commands=(
    'chats:Gespeicherte Vell-Chats auflisten'
    'show:Nachrichtenverlauf eines Chats anzeigen'
    'search:In allen Vell-Chats suchen'
    'usage:Token-Verbrauch anzeigen'
    'status:Vell-Status und verfügbare Agents prüfen'
    'build:Vell aus dem Repo neu bauen'
    'update:Repo pullen und Vell aktualisieren'
    'completion:Shell-Completion ausgeben'
  )

  _arguments -C \
    '-a[Agent wählen]:agent:(claude codex gemini opencode grok antigravity)' \
    '--agent[Agent wählen]:agent:(claude codex gemini opencode grok antigravity)' \
    '-m[Modell wählen]:model:' \
    '--model[Modell wählen]:model:' \
    '-r[Bestehenden Chat fortsetzen]:chat:' \
    '--resume[Bestehenden Chat fortsetzen]:chat:' \
    '-p[Einmaliger Prompt]:prompt:' \
    '--prompt[Einmaliger Prompt]:prompt:' \
    '-C[Arbeitsverzeichnis]:dir:_files -/' \
    '--dir[Arbeitsverzeichnis]:dir:_files -/' \
    '1: :->cmd' \
    '*::arg:->args'

  case "$state" in
    cmd)
      _describe -t commands 'vell command' commands
      ;;
    args)
      case "$words[1]" in
        chats)
          _arguments '--all[Auch archivierte Chats]' '--json[JSON-Ausgabe]' '-n[Limit]:count:'
          ;;
        usage)
          _arguments '--days[Zeitraum in Tagen]:days:(1 7 14 30)' '--by-project[Nach Projekt gruppieren]' '--json[JSON-Ausgabe]'
          ;;
        completion)
          _values 'shell' zsh fish
          ;;
      esac
      ;;
  esac
}

compdef _vell vell
"""


FISH_COMPLETION = r"""complete -c vell -f
complete -c vell -n "__fish_use_subcommand" -a "chats" -d "Gespeicherte Vell-Chats auflisten"
complete -c vell -n "__fish_use_subcommand" -a "show" -d "Nachrichtenverlauf eines Chats anzeigen"
complete -c vell -n "__fish_use_subcommand" -a "search" -d "In allen Vell-Chats suchen"
complete -c vell -n "__fish_use_subcommand" -a "usage" -d "Token-Verbrauch anzeigen"
complete -c vell -n "__fish_use_subcommand" -a "status" -d "Vell-Status und verfügbare Agents prüfen"
complete -c vell -n "__fish_use_subcommand" -a "build" -d "Vell aus dem Repo neu bauen"
complete -c vell -n "__fish_use_subcommand" -a "update" -d "Repo pullen und Vell aktualisieren"
complete -c vell -n "__fish_use_subcommand" -a "completion" -d "Shell-Completion ausgeben"
complete -c vell -s a -l agent -xa "claude codex gemini opencode grok antigravity" -d "Agent wählen"
complete -c vell -s m -l model -r -d "Modell wählen"
complete -c vell -s r -l resume -r -d "Bestehenden Chat fortsetzen"
complete -c vell -s p -l prompt -r -d "Einmaliger Prompt"
complete -c vell -s C -l dir -xa "(__fish_complete_directories)" -d "Arbeitsverzeichnis"
complete -c vell -n "__fish_seen_subcommand_from chats" -l all -d "Auch archivierte Chats"
complete -c vell -n "__fish_seen_subcommand_from chats" -l json -d "JSON-Ausgabe"
complete -c vell -n "__fish_seen_subcommand_from chats" -s n -l limit -r -d "Max. Anzahl"
complete -c vell -n "__fish_seen_subcommand_from usage" -l days -xa "1 7 14 30" -d "Zeitraum in Tagen"
complete -c vell -n "__fish_seen_subcommand_from usage" -l by-project -d "Nach Projekt gruppieren"
complete -c vell -n "__fish_seen_subcommand_from usage" -l json -d "JSON-Ausgabe"
complete -c vell -n "__fish_seen_subcommand_from completion" -xa "zsh fish" -d "Ziel-Shell"
"""


def cmd_completion(args: argparse.Namespace) -> int:
    if args.shell == "zsh":
        print(ZSH_COMPLETION.strip())
        return 0
    if args.shell == "fish":
        print(FISH_COMPLETION.strip())
        return 0
    print(red(f"Nicht unterstützte Shell: {args.shell}"), file=sys.stderr)
    return 2


def build_subcommand_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="vell")
    sub = parser.add_subparsers(dest="command")

    p_status = sub.add_parser("status", aliases=["doctor"], help="Status von Vell & installierten Agents")
    p_status.add_argument("--json", action="store_true", help="Als JSON ausgeben")
    p_status.set_defaults(func=cmd_status)

    p_chats = sub.add_parser("chats", help="Gespeicherte Vell-Chats auflisten")
    p_chats.add_argument("filter", nargs="?", help="Nach Projekt, Titel oder ID filtern")
    p_chats.add_argument("--all", action="store_true", help="Auch archivierte Chats anzeigen")
    p_chats.add_argument("-n", "--limit", type=int, default=25, help="Max. Anzahl (Standard: 25)")
    p_chats.add_argument("--json", action="store_true", help="Als JSON ausgeben")
    p_chats.set_defaults(func=cmd_chats)

    p_show = sub.add_parser("show", help="Nachrichtenverlauf eines Chats anzeigen")
    p_show.add_argument("chat", help="Chat-Nummer (aus `vell chats`), ID oder Titel-Ausschnitt")
    p_show.add_argument("-n", "--last", type=int, default=20, help="Letzte N Nachrichten")
    p_show.add_argument("--json", action="store_true", help="Als JSON ausgeben")
    p_show.set_defaults(func=cmd_show)

    p_search = sub.add_parser("search", aliases=["find"], help="In allen Vell-Chats suchen")
    p_search.add_argument("query", help="Suchbegriff")
    p_search.add_argument("--all", action="store_true", help="Auch archivierte Chats durchsuchen")
    p_search.add_argument("-n", "--limit", type=int, default=20, help="Max. Treffer")
    p_search.add_argument("--json", action="store_true", help="Als JSON ausgeben")
    p_search.set_defaults(func=cmd_search)

    p_usage = sub.add_parser("usage", help="Token-Verbrauch anzeigen")
    p_usage.add_argument("--days", type=int, default=30, help="Zeitraum in Tagen (Standard: 30)")
    p_usage.add_argument("--by-project", action="store_true", help="Nach Projekt statt Modell gruppieren")
    p_usage.add_argument("--json", action="store_true", help="Als JSON ausgeben")
    p_usage.set_defaults(func=cmd_usage)

    p_build = sub.add_parser("build", help="Vell aus dem Repository neu bauen")
    p_build.set_defaults(func=cmd_build)

    p_update = sub.add_parser("update", help="Neueste Commits pullen und Vell aktualisieren")
    p_update.set_defaults(func=cmd_update)

    p_comp = sub.add_parser("completion", help="Shell-Completion ausgeben")
    p_comp.add_argument("shell", choices=["zsh", "fish"], help="Ziel-Shell")
    p_comp.set_defaults(func=cmd_completion)

    return parser


def build_agent_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="vell",
        description=(
            "Vell Terminal — interaktiver Coding-Agent im Terminal (wie Claude Code / Codex).\n"
            "  vell                    Interaktive Terminal-Session im aktuellen Ordner starten\n"
            "  vell \"fix the tests\"    Direkten Prompt an den Agent senden\n"
            "  vell -r [nr]            Bestehenden Vell-Chat im Terminal fortsetzen\n\n"
            "Subcommands: chats, show, search, usage, status, build, update, completion"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("-a", "--agent", help="Agent (claude, codex, gemini, opencode, grok, antigravity)")
    parser.add_argument("-m", "--model", help="Modellname überschreiben")
    parser.add_argument("-r", "--resume", nargs="?", const="1", help="Vell-Chat fortsetzen (Nummer, ID oder Titel)")
    parser.add_argument("-p", "--prompt", help="Einmaligen Prompt senden (nicht-interaktiv)")
    parser.add_argument("-C", "--dir", help="Arbeitsverzeichnis")
    parser.add_argument("prompt_args", nargs="*", help="Optionaler direkter Prompt (One-Shot)")
    return parser


def main(argv: list[str] | None = None) -> int:
    args_list = list(sys.argv[1:] if argv is None else argv)

    # Dispatch utility subcommands when first token matches
    if args_list and args_list[0] in SUBCOMMANDS:
        sub_parser = build_subcommand_parser()
        parsed = sub_parser.parse_args(args_list)
        return int(parsed.func(parsed))

    # Default mode: interactive Vell Terminal (or one-shot prompt), just like `claude` / `codex`
    parser = build_agent_parser()
    parsed = parser.parse_args(args_list)

    ws = load_workspace()
    chat: dict[str, Any] | None = None
    if parsed.resume:
        chat = resolve_chat(ws, parsed.resume)
        if not chat:
            print(red(f"Chat '{parsed.resume}' nicht gefunden. Nutze `vell chats`."), file=sys.stderr)
            return 1

    if parsed.dir:
        cwd = Path(parsed.dir).expanduser().resolve()
    elif chat and chat.get("root"):
        cwd = Path(str(chat["root"])).expanduser().resolve()
    else:
        cwd = Path.cwd()

    proj = chat or match_project_for_dir(ws, cwd)
    agent = pick_default_agent(parsed.agent or (proj.get("provider") if proj else None))
    if not agent:
        print(red("Kein unterstützter Agent-CLI gefunden. Prüfe mit `vell status`."), file=sys.stderr)
        return 1

    # One-shot prompt via -p, positional args, or piped stdin
    positional_prompt = " ".join(parsed.prompt_args).strip()
    one_shot = (parsed.prompt or positional_prompt).strip()
    piped = ""
    if not sys.stdin.isatty():
        piped = sys.stdin.read().strip()
    if piped:
        one_shot = f"{one_shot}\n\n{piped}" if one_shot else piped

    if one_shot:
        expanded, _ = expand_at_mentions(one_shot, cwd)
        session_id = str(chat["session"]) if (chat and normalize_provider(chat.get("provider")) == agent and chat.get("session")) else None
        rc, _ = run_agent_turn(agent, expanded, cwd=cwd, model=parsed.model, session_id=session_id)
        return rc

    return run_interactive(cwd=cwd, agent=agent, model=parsed.model, chat=chat)


if __name__ == "__main__":
    raise SystemExit(main())
