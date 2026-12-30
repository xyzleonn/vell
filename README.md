<h1 align="center"><img src="assets/vell-hero.svg" width="100%" alt="Vell"></h1>

<p align="center">
  <strong>A desktop workspace for coding agents on Linux and macOS.</strong><br>
  Follow a conversation, review the patch and run the tests in the same window.
</p>

<p align="center">
  <a href="#build-from-source">Build from source</a> ·
  <a href="docs/guide.md">User guide</a> ·
  <a href="docs/ssh.md">SSH</a> ·
  <a href="#development">Development</a> ·
  <a href="docs/releases/0.1.0-beta.1.md">Release notes</a>
</p>

![Vell on macOS with the command palette open over the Atlas sample project](assets/vell-search.png)

## First project

Open a folder or [import a GitHub repository](docs/guide.md#import-from-github). Pick an agent below the composer. Vell works with **Codex, Claude Code, Gemini CLI, OpenCode, Grok Build and Antigravity**. Sign in through the CLI or add an API binding in **Settings → Providers**.

Start with a question you can verify against the code.

> Where does the importer reject an empty file? Find the test that covers it. If there isn’t one, add a failing test and show me the diff before fixing it.

<img src="assets/vell-review.svg" width="100%" alt="Ask for a fix, review the diff and run tests">

Open **Show changes** with ⌘D or Ctrl+D. Run the test in **Terminal**, then ask the agent to fix the failure. Choose **Ask before everything** to review requests as you go.

## Working across chats

<img src="assets/vell-worktrees.svg" width="100%" alt="Branch a chat into two conversations with separate Git worktrees">

**Try two fixes side by side.** Branch from a message and give each approach its own Git worktree. Split the workspace to follow both chats and open **Approvals** when an agent needs a decision.

**[Try a design in the chat](docs/guide.md#interactive-previews).** Ask for two layouts with a switch between them. Choose **Preview** to try the controls or **Code** to read the source. Open multi-file sites in **Browser**.

<img src="assets/vell-preview.svg" width="100%" alt="Inspect generated code and try a switch in the interactive preview">

**[Hand off a task](docs/guide.md#search-and-handoffs).** Press ⌘P or Ctrl+P and choose **Hand off to another agent**. Edit the brief before sending it to a linked chat in the same checkout.

**[Check usage](docs/guide.md#usage).** Compare Claude Code and Codex token counts from local logs, inspect estimates by day or export a CSV.

<img src="assets/vell-terminal.png" width="100%" alt="">

## Build from source

Vell is a **[source-only beta](docs/guide.md#beta)** for Linux and Apple Silicon Macs. Install Blood 0.0.26 and Git, then clone the repository. Keep the checkout for updates.

```sh
git clone https://github.com/xyzleonn/vell.git
cd vell
```

### Linux

Install Clang, pkg-config and the development packages for GTK 3, WebKitGTK 4.1, libsoup 3 and JSON-GLib.

```sh
./build.sh
./run.sh --new
```

Use `--new` to launch Vell. Plain `./run.sh` opens Bloodline. Run `./install.sh view2` to add Vell to your app menu. [Linux setup](docs/linux.md) · [Updates](docs/guide.md#linux)

### macOS

Install Xcode Command Line Tools and Homebrew. Put [Blood for macOS arm64](https://github.com/anomalyco/blood/releases/tag/v0.0.26) on your PATH.

```sh
brew install pkgconf json-glib libsoup
export BLOOD="$(command -v blood)"
./macos/build.sh view2
open "$HOME/Applications/Vell.app"
```

[App bundles, updates and local dictation](docs/guide.md#macos)

## Workspace and access

Agents can read files and run commands. Keep credentials outside their reach and review changes before committing. Remote control is off by default. See [workspace access](docs/guide.md#workspace-and-access) before connecting another device.

[Back up chats and settings](docs/guide.md#beta) before updating. Backups can contain API keys. Follow the [security policy](SECURITY.md) for private reports.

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
