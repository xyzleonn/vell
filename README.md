<h1 align="center">
  <img src="assets/vell-night.webp" width="100%" alt="Vell">
</h1>

<p align="center">
  <strong>A desktop workspace for coding with agents on macOS and Linux.</strong><br>
  Ask a question, inspect the diff and run your tests alongside the conversation.
</p>

<p align="center">
  <a href="#macos">Build for macOS</a> · <a href="#linux">Build for Linux</a> · <a href="#first-project">First project</a> · <a href="#interactive-previews">Previews</a> · <a href="#usage">Usage</a> · <a href="#development">Development</a>
</p>

> **[Source-only beta](#beta)** · Requires Apple Silicon or Linux. Bring your own agent CLI or API credentials.

![Vell on macOS with the command palette open over the Atlas sample project](assets/vell-search.png)

## First project

![Ask an agent, review the diff and run tests](assets/vell-workflow.svg)

1. **Open a folder.** Choose a local checkout, [import a GitHub repository](#import-from-github) or [connect over SSH](#ssh-workspaces).
2. **Choose an agent** below the composer. Sign in through the agent’s CLI first, or configure an API binding in **Settings → Providers**. Vell supports Codex, Claude Code, Grok Build, OpenCode, Antigravity and Gemini CLI.
3. **Start with a question.** Try “Where does this project validate input? Show me the relevant tests before changing anything.”
4. **Check the result.** After an edit, open **Show changes** from search. Run tests in **Terminal** or open a local preview in **Browser**.

<details>
<summary>Connect Grok Build or continue a Cursor chat</summary>

Install the [Grok CLI](https://docs.grok.com/build/cli/headless-scripting) on your PATH and run `grok login`. Select **Grok Build** to load the model list before your first message. To check which models your account can access, run `grok models`.

If `grok` is absent, Vell uses the legacy `cursor-agent` CLI. Sign in with `cursor-agent login`. Existing Cursor chats keep their provider selection. If Grok cannot load an old session, start a new one.

</details>

<details>
<summary>Keyboard shortcuts and panel navigation</summary>

| Action | macOS | Linux |
| --- | --- | --- |
| Open a project | ⌘O | Ctrl+O |
| Start a chat | ⌘N | Ctrl+N |
| Search chats, commands and skills | ⌘P | Ctrl+P |
| Toggle the sidebar | ⌘B | Ctrl+B |
| Toggle the side panel | ⌘⇧B | Ctrl+Shift+B |
| Change agent or model | ⌃M | Ctrl+M |
| Toggle terminal | ⌃` | Ctrl+` |
| Settings | ⌘, | Ctrl+, |
| Review changes | ⌘D | Ctrl+D |
| Allow or deny a request | ⌥⌘Y, ⌥⌘N | Alt+Y, Alt+N |

Search works with the sidebar closed. Scroll or use ↑ and ↓ to browse, press Enter to select, or Esc to return to the conversation.

In the side panel, use the down arrow beside Close to see all tools. With a tab focused, use ← and → to switch tools, Home for Changes or End for Checkpoints. Drag the divider or focus it and use ← and → to resize. In narrow windows the panel covers the chat until you close it.

</details>

### Interactive previews

> Show me two dashboard layouts and add a switch so I can compare them.

Choose **Preview** in the reply to try the controls or **Code** to inspect the source. View2 automatically includes the `vell-artifacts` skill for preview requests in CLI and API chats.

The agent can return a self-contained HTML or SVG block or link a project file such as `[Demo](demo.html)`. The isolated preview supports inline CSS, JavaScript, Canvas and embedded assets. It blocks external scripts and project-relative resources. Open multi-file sites in **Browser**.

Click **Expand** for a window-sized view, **Reload** to read an edited file again, or **Save** to export a copy. Saved HTML and SVG can run outside Vell’s sandbox when opened elsewhere. Review unfamiliar code first.

Project files are limited to 8 MiB each. Images support PNG, JPEG, GIF and WebP. Audio and video use the system WebKit codecs for WAV, MP3, M4A, OGG, MP4, MOV and WebM.

### Working across chats

- **Branch a conversation** from a message to try another approach. Choose a separate Git worktree when you need isolated file changes.
- **Split the workspace** to follow two conversations. Open **Approvals** to see which agents need a decision.
- **Review a checkpoint** before restoring tracked files. Checkpoints exclude untracked files.
- **Compare browser snapshots** at the same viewport size to see what changed after an edit.

## SSH workspaces

Choose **Open SSH workspace** in search or the project menu to use a remote folder in a separate Vell window. Install the matching helper on the host first. The [SSH guide](docs/ssh.md) covers setup, file editing, loopback development ports and reconnecting to a running session.

## Import from GitHub

1. Run `gh auth login` or connect in **Settings → GitHub** with a token scoped to `repo` and `read:org`. The GitHub CLI stores the token.
2. Choose **Import from GitHub** on the start screen, in the project menu or in search.
3. Pick a repository. Vell clones it into `~/Projects` and opens it. Vell only reuses an existing folder if it already contains a clone of that repository. It never overwrites the folder.

<p align="center">
  <img src="assets/vell-github.png" width="640" alt="GitHub settings with the sample octocat account connected and Import a repository available">
</p>

## Search and handoffs

Press **Ctrl+P** or **Cmd+P** to find chats, commands and skills. With two or more characters, Vell also searches the current checkout (up to 400 readable text files), project notes and memory, recent decisions and buffered terminal output. Select a code match to open its line.

Choose **Hand off to another agent** in the same menu after active and queued work finishes. Vell opens a linked chat in the same checkout with an editable brief from recent messages, reviewed files and decisions. Review the draft and send it when ready.

Vell masks recognized credentials in prompts, saved chat drafts, context previews, handoffs and Markdown exports. Detection covers common token prefixes, bearer tokens, private key blocks and credential assignments. It can miss secrets or mask harmless text. Keep credentials out of prompts and files accessible to agents. Agents can read files and run tools independently.

## Usage

<img src="assets/vell-activity.svg" width="100%" alt="Token activity over 7 or 30 days, illustrated with sample data">

Open **Usage** in the sidebar to see what Claude Code and Codex used over the last 7 or 30 days, counted from their logs on this computer.

| Tab | Shows |
| --- | --- |
| Overview | Totals, daily tokens per agent, active days and cache read share |
| Tokens | New input, cached input and output, with daily totals |
| Models | Each model’s share and token breakdown |
| Projects | Tokens per project folder |
| Costs | A calculator with prices per million tokens that you can change, and a chart of daily cost |
| Live | Active and up to 40 recent turns per open chat, refreshed every three seconds. Estimates use saved or listed rates. Unpriced turns are excluded from the total. |
| Limits | The limits your providers report and when they reset |

**Export CSV** saves the daily counts of the selected period to your Downloads folder. Vell warns you once when a limit window drops under 10%.

Costs are estimates, not bills, and exclude subscription fees. Vell knows the API list prices of some Claude and OpenAI models. Prices you enter replace them and are saved on this computer.

<p align="center">
  <img src="assets/vell-usage.png" width="640" alt="Usage overview with sample data: token totals and a daily chart split by agent">
</p>

## macOS

Vell uses AppKit and WKWebView on Apple Silicon. You’ll need Xcode Command Line Tools, Homebrew and [Blood 0.0.26 for macOS arm64](https://github.com/anomalyco/blood/releases/tag/v0.0.26). Extract the compiler outside the checkout and put its executable on your PATH.

```sh
git clone https://github.com/xyzleonn/vell.git
cd vell
brew install pkgconf json-glib libsoup
export BLOOD="$(command -v blood)"
./macos/build.sh view2
open "$HOME/Applications/Vell.app"
```

To update an installed Vell, choose **Settings → General → Updates → Check now**, or run `./macos/update.sh` in the checkout. Both pull the latest commits, rebuild and replace the app; the old one goes to the Trash. Keep the checkout where it is.

The build creates a locally signed app and leaves Homebrew libraries in place. To run it on a Mac without Homebrew, build with `BUNDLE_LIBS=1 ./macos/build.sh view2`, which copies the libraries into the app. That app needs the macOS version the libraries were built for (the build prints it), because Homebrew builds them for the Mac you are on. It is not notarized, so another Mac asks before opening it. It stops if the destination already exists. To test an update alongside the installed bundle, build into a temporary directory with `DESTDIR="$(mktemp -d)" ./macos/build.sh view2`. Quit the running copy before opening another against the same workspace.

<details>
<summary>Optional local dictation</summary>

Install Whisper and its multilingual base model. The macOS host expects the executable at `/opt/homebrew/bin/whisper-cli`.

```sh
brew install whisper-cpp
mkdir -p "$HOME/.local/share/whisper"
(
  set -e
  cd "$HOME/.local/share/whisper"
  curl -fL https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin -o ggml-base.bin.part
  echo '60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe  ggml-base.bin.part' | shasum -a 256 -c -
  mv -n ggml-base.bin.part ggml-base.bin
)
```

Click the microphone in a chat and grant microphone access when macOS asks. Click again to transcribe locally into your draft. Press Esc during recording to discard it.

</details>

## Linux

Install Blood 0.0.26, Git, Clang, pkg-config and the development packages for GTK 3, WebKitGTK 4.1, libsoup 3 and JSON-GLib. From the repository root, run the following commands.

```sh
./build.sh
./run.sh --new
```

The `--new` flag selects Vell. Plain `./run.sh` opens the original Bloodline interface. To add Vell to your app menu with its own icon, run `./install.sh view2`; it installs the `vell` command next to any Bloodline launcher. Keep the checkout where it is, because the entry points into it.

To update, choose **Settings → General → Updates → Check now**, or run `./update.sh`. It builds the latest commits first and only then switches the checkout, so a failed build changes nothing. Commit or stash your own changes before you update.

The [Linux guide](docs/linux.md) covers project settings, tasks, skills and provider tools.

## Workspace and access

Vell keeps its state in `~/.local/state/blood-workspace-2` by default. Older View2 and Rill installations use this same directory. The original interface uses `blood-workspace` separately. Set `BLOOD_WORKSPACE_STATE` to choose another directory.

**Agent browsing** is controlled under **Settings → Chat**. On macOS, the agent has its own temporary browser session, separate from your preview. The Browser panel lets you watch or stop its actions.

**Remote control** starts off. Enable it under **Settings → General** to serve the companion interface on `127.0.0.1:8787`. For another device, use a private HTTPS tunnel such as Tailscale Serve and the password shown in Settings. Keep the service off the public internet. Signed-in clients can read chats, submit prompts and approve actions. Quitting Vell stops the server.

## Beta

The version is under **Settings → General → Updates**. This beta is for people who build Vell from source. Updates follow the `main` branch, so clone the repository instead of downloading an archive or checking out a tag. The [release notes](docs/releases/0.1.0-beta.1.md) list what is in it.

- **Platforms:** Macs with Apple Silicon, and Linux. There is no Intel Mac or Windows version and no app to download.
- **Tested:** CI builds Vell on Linux and runs the engine, automation and interface tests there. There is no CI for the Mac app yet; its tests are run by hand. All automated tests use stand-ins for the agents, not real accounts.
- **Not tested yet:** VoiceOver, and dictation with a real microphone on macOS.
- **Agents act on your files.** Use Git, review changes and start with **Ask before everything** in projects you care about.

**Back up your chats and settings** before you update. Quit Vell first, then copy its folder:

```sh
cp -R "$HOME/.local/state/blood-workspace-2" "$HOME/vell-backup-$(date +%Y-%m-%d-%H%M%S)"
```

The copy holds your chats and any API keys you saved in Vell, so do not share it. To go back, quit Vell and put the copy in place of the original folder.

**Found a bug?** [Report it](https://github.com/xyzleonn/vell/issues/new?template=bug_report.yml), and remove API keys, private code and personal paths from logs and screenshots first. For a security problem, follow the [security policy](SECURITY.md).

## Development

The [Blood entry point](main.blood) dispatches events from the [View2 interface](view2/). The [shared host](host.c) handles processes and files. [AppKit](macos/desktop.inc) and GTK provide the platform windows. The [remote server](web.c) serves the companion client.

Run these checks from the repository root with Blood 0.0.26 and Node.js on PATH.

```sh
blood pkg fetch
blood check
blood lint
node tests/test_remote_js.js
python3 -m unittest tests.context_import_test tests.update_test tests.launcher_test
python3 -I tests/test_web.py
```

For macOS, run the engine tests and exercise a staged app with a disposable project and loopback provider.

```sh
BLOOD_CC="$PWD/macos/cc" blood test
DESTDIR="$(mktemp -d)"
DESTDIR="$DESTDIR" ./macos/build.sh view2
./macos/smoke.sh "$DESTDIR/Vell.app/Contents/MacOS/Vell" view2
python3 -I macos/test_agent_chat.py "$DESTDIR/Vell.app"
```

The [Linux CI workflow](.github/workflows/ci.yml) builds the GTK host and exercises both interfaces under Xvfb.

## License and credits

[MIT](LICENSE). Vell incorporates design and code from [T3 Code](https://github.com/pingdotgg/t3code) under its [MIT license](view2/vendor/t3code-LICENSE). Vell is independent of T3 Tools. Bundled components include [xterm.js](view2/vendor/xterm-LICENSE), [FitAddon](view2/vendor/addon-fit-LICENSE) and [Open Mono](view2/OpenMono-OFL.txt).
