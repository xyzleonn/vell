# Vell on Linux

Run `./run.sh --new` from the repository root to use Vell. This guide covers the Linux host and its command-line tools. See the [README](../README.md) for installation and macOS differences.

## Projects and conversations

- Use the pin beside a project or chat to keep it at the top of its list. Right-click or use `Ctrl+P` to pin or unpin, too. **All chats** filters the sidebar by pinned items, active work or chats that need your input. A pinned project includes all its chats in the pinned view.
- **Pinned** is a collapsible section above Projects. Right-click a project to create a folder, then right-click a chat to move it or add a color label. Unpin a chat to return it to its folder.
- **Split** opens a second live conversation with its own text composer. Choose another chat from the dropdown or right-click a chat and choose **Open in split**. **Swap** exchanges panes.
- **Approvals** gathers requests across projects. Each chat shows its next pending decision and queue count. **Settings → General** controls notifications and sound. Vell shows alerts in the app while focused and uses `notify-send` in the background. Sound uses the freedesktop message tone and `paplay` or `pw-play`.
- **Checkpoints** lists the ten most recent successful pre-turn Git snapshots for the chat. Tracked edits are saved under `refs/vein/checkpoints/<commit>` without changing the branch, working files or stash list. Local refs remain after entries leave the list. Untracked files are excluded. Copy an ID to inspect with `git show`. The existing Undo command still previews file-level changes.
- **Chat chapters** beside the title lets you jump to or name a message. The default groups every five prompts. Change the interval or choose manual chapters in **Settings → Chat**. Chapter names are saved with their messages in the rolling 260-message history.
- **Auto-compact context** requests compaction after a successful turn at 400k tokens (or 85% for smaller windows) for running Codex, Claude and Antigravity sessions. Change the threshold or disable it under **Chat**. Local agents retain their own limit handling. **Queue follow-ups** sends new prompts after the current turn finishes.
- **Settings** has search, terminal scrollback and a reading width control. **Appearance** previews Midnight, Forest, Plum and Paper alongside System, Dark and Light.

## Search and workspace tools

- **Search** (`Ctrl+P`) opens a centered dialog with chats, commands and skills. Use the arrow keys to browse, Enter to open and Esc to dismiss.
- The **side panel** (`Ctrl+Shift+B`) has Changes, Terminal, Browser, Context, Notes and Tasks.
- Under the message box you pick the checkout or a new worktree, the branch, and what the agent may do.
- `Ctrl+B` or the button at the top left folds the sidebar away.
- A request you make a third time is offered as a skill. A yes puts the request for writing it into the box; you send it.
- New sessions are told to check their skills before a task and to ask you before using one (Settings → Chat).
- **Fun** (Settings → Appearance) swaps in sillier working words and splashes a few drops when a turn is done.
- **Browser** keeps My tab and Agent separate, with shared website logins. Bookmarks persist across restarts. Choose **Point at it**, then click a page element to add its selector, label and size to your draft. Escape cancels.

## Tasks and review

- Agent browsing opens the panel and highlights click and typing targets. Agents can request viewport screenshots and recent console output, including page errors. **Stop** closes the agent tab and blocks further browser calls until **Resume**. Disable browser access for new sessions in **Settings → Chat**.
- **Tasks** starts up to six chats from a Notes list or open GitHub issues fetched with `gh`. Review the prompts before starting. Multiple tasks default to separate Git worktrees at the repository root. Each starts from HEAD and stays on disk for review. Choose the shared checkout to include uncommitted changes. Select a task to follow its progress or respond to an approval request.
- Right-click a message to **branch** into a new chat through that message. Choose a worktree for separate files. The **Timeline** shows messages, commands, approvals, changes and available token counts. Use its conversation tree to switch among open branches created with this version.
- Open **Context → Preview context** to inspect the instructions, imported text and draft for a new turn. Provider history and images are excluded.
- Under **Review & QA**, enter a trusted shell command to run in the current checkout. Optionally run it after successful turns when the chat becomes idle. Changing the command disables automation. Commands and automation are scoped to one chat for the current session.
- The **Merge center** in that panel previews committed changes from open worktrees. Both checkouts must be clean and idle. Confirm a fast-forward to the project’s local checkout, or resolve divergent branches manually. Worktrees stay on disk.
- **Project memory** in Context adds shared instructions to new requests across the project’s chats. Claude Code, Codex and agentic API chats receive it once per session, and again after you edit it, after their context is compacted or after a failed turn. Other providers receive it with every request. The book button in the composer opens built-in and saved prompt templates.
- In **Browser**, take a **Baseline**, then **Compare** at the same viewport size. Vell keeps one baseline in memory and highlights changed pixels.
- Automatic routing can favor lower-cost models within a provider for simple tasks or low remaining quota. Explicit model choices take priority.
- After an interrupted turn, review the recovered prompt before resending. Resume queued requests separately.
- **Pull requests** lists the open ones through `gh` and can open one from the current branch.

## Settings and providers

Vell follows the system theme unless you pick one under **Settings** → Appearance (`Ctrl+,`), along with accent color, text size and density.

- **Mode** next to the agent has **Plan** and **Fast**. Fast is only offered for models that support it, and it uses up more of your limit.
- **Issues** reads the open GitHub issues through `gh`. **Work on this** puts one into the message box; **New issue** creates one.
- **Notes** is a scratchpad per project, saved as Markdown under the state folder. **Ask AI** starts one read-only run of Claude Code or Codex.
- **Skills** (or `/`) lists what the agent reports itself, including plugins.
- **Dictionary** (in Settings or the search) explains your slang to the agent. When you use a word it cannot place, it asks, and then offers to save your explanation. Nothing is saved until you say yes.
- The bar at the bottom of the message box shows how full the context is. Click it for the numbers.
- The current effort sits beside the agent. Click it for the slider.
- The microphone dictates into the message box with `pw-record` and `whisper-cli`, all on your computer. `Escape` cancels. It needs a model in `~/.local/share/whisper`; a `.en` model understands English only.
- After a turn that changed files, **Undo** puts them back and **Second opinion** lets the other agent read the changes in plan mode. Undo works until the app is closed.
- **Tasks** in the notes turns ticked list lines into chats, at most six at a time.
- A warning appears above the message box when a Claude Code or Codex limit has 15% or less left.
- **While you were away** (`Ctrl+R`) lists what every chat did in the last two days.
- **Settings** has tabs for `context.md`, `design.md` and `soul.md`. `context.md` and `design.md` live in `~/.config/bloodline/`; a project can add its own design from `~/.config/bloodline/designs/` under **Edit project**. New sessions read them.
- Only a short list of skills is offered (the Blood ones and a few everyday ones). The rest sit under **Hidden** in Skills, one click from coming back. Nothing is uninstalled.

Its look and parts of its code come from [T3 Code](https://github.com/pingdotgg/t3code) (MIT, [license](../view2/vendor/t3code-LICENSE)); it is not affiliated with or endorsed by T3 Tools.

**Usage** (`Ctrl+U`) shows what is left of your limits and the tokens per day and model. The tokens are read from the logs Claude Code and Codex keep on your computer; other agents are not counted. A running chat says how long it has been working.
