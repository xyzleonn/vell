# Vell release plan

Scope covers the installed Linux launcher and the shared Vell interface. Preserve the original Bloodline entry point and separate state. Ship only after both native hosts pass the checks below.

1. P0 • Launch integrity. Test the installed symlink and direct script with a disposable HOME. Confirm foreground workers return their exit code, arguments survive spaces, state overrides win and GUI startup detaches. Check installer conflicts and repeat installation.
2. P0 • Action integrity. Prevent late results from changing a deliberate keyboard selection. Keep approval shortcuts behind modal boundaries. Test delayed chats, skills, IME input and Escape.
3. P1 • Right panel. Keep dismissal and a full panel picker visible. Match arrow order to the screen, support Home and End, associate tabs and panels, constrain resizing and recover from cancelled drags. Exercise every destination, including switching away from unsaved notes and overlays over the native browser.
4. P1 • First use and everyday work. Make local, remote and GitHub entry points distinguishable. Verify keyboard hints, focus, sidebar, composer, search, settings and long content at narrow widths. Check dark, light, high contrast, larger type and reduced motion.
5. P0 • Release validation. Run the pinned toolchain, JS and Python suites, GTK build, both native smoke suites and macOS smoke. Use a disposable repository and provider fixtures. Check restore, failed update recovery and clean installation. Record platform gaps before tagging.

## Findings and changes

| Priority | Observed behavior | Change and regression coverage |
| --- | --- | --- |
| P0 | Installed `vell` prepended a view argument before worker dispatch. Automation could silently open a window. | Resolve the interface and state first. Forward native worker modes directly. The installer test checks exit status, spaced arguments, custom state, reinstall and conflict handling. |
| P0 | The task import function replaced the chat progress renderer in the global script scope. Ordinary state updates displayed a list-format warning. | Give import a separate name. Smoke tests exercise the progress view, notes import, GitHub tasks and parallel worktrees. |
| P0 | Delayed chat matches shifted a keyboard selection. Background shortcuts could run over dialogs. | Retain selection across insertions, refresh late skills and guard shortcuts during modal input and IME composition. |
| P1 | The initial GTK window could extend off the display. Start instructions appeared twice. | Bound the initial window to monitor work area. Consolidate entry actions and remove the duplicate notice. |
| P1 | Eleven tabs competed with Close in a scrolling strip. Review and Checkpoints were reversed on the keyboard. | Derive order from the DOM, show whole tabs, pin the picker and Close, and expose all tools through the picker. Test Home, End, arrows and direct selection. |
| P1 | The inspector reset during chat updates and the narrow panel left the covered composer focusable. | Reuse the current chat’s preview during refresh, clear it on switch and make the covered chat inert. |
| P1 | At larger text sizes the provider collapsed to a single letter and high-contrast switches lost their thumb. | Wrap composer controls, remeasure drafts and give off switches a contrasting outline and thumb. |

## Release procedure

- Run the commands in README and the Linux CI workflow on a clean checkout. Use a fresh state directory. Never point fixtures at real conversations.
- On both platforms, test a new project, a long project name and a restored draft. Move between all panels with mouse and keyboard. Resize across 980 px while editing, confirm the active tab stays visible and check that panel close returns focus to the composer.
- With a disposable Git repository, verify approval handling, interrupted turns, worktree isolation, diff scopes, commit, rollback and restart. Test a failed build during an update and confirm the previous checkout still starts.
- On macOS, build and run the installed app smoke test. Verify Command hints, native browser layering, window controls, bundle signing and Gatekeeper behavior using the actual release artifact.
- Test authenticated GitHub import, a remote SSH project and one real provider with test accounts. Keep credentials and prompts out of logs. Block publication on data loss, unintended execution, crashes, inaccessible actions or failed restore.
- Tag only a tested revision. Record the previous working revision and preserve a private backup of state before upgrading. If a regression appears, stop rollout, restore the previous app and verify opening a copy of the saved state before resuming.

## Publish a beta

1. Set the version in `updater.blood` and write `docs/releases/<version>.md`.
2. Push to `main` and wait for CI to pass on that commit.
3. Tag the same commit, push only that tag and create the prerelease from the notes.

```sh
git tag -a v0.1.0-beta.1 -m "Vell 0.1.0-beta.1" <commit>
git push origin v0.1.0-beta.1
gh release create v0.1.0-beta.1 --verify-tag --prerelease --title "Vell 0.1.0-beta.1" --notes-file docs/releases/0.1.0-beta.1.md
```

## Verification record for 0.1.0-beta.1

Code of `cb58a60`, built with Blood 0.0.26. All agents were fixtures.

| Check | Result |
| --- | --- |
| Linux CI on Ubuntu 24.04 | [Passed](https://github.com/xyzleonn/vell/actions/runs/52434658826): check, lint, engine, Python, JS and automation tests, GTK smoke of both interfaces |
| macOS on Apple Silicon: check, lint and engine tests | Passed, zero lint findings, 121 tests |
| macOS: Python tests, including the remote server and automations | 56 passed |
| macOS: remote JS and native smoke | 11 passed, smoke passed |
| macOS: three restarts with a new automation after each | All three automations kept |

**Not part of these checks:** real provider accounts, GitHub import with a real sign-in, a real SSH host, VoiceOver, macOS dictation with a real microphone, and notarization.

## Verification record before the beta

Tested on Linux x86-64 with Blood 0.0.23, a user-local GTK 3/WebKitGTK 4.1 toolchain and Xvfb. The local test setup used a private library search path, excluded loopback requests from the proxy, and added Zenity to the legacy fixture’s login PATH. No local dependency paths are required by the committed code.

| Check | Result |
| --- | --- |
| Release build, Blood check and lint | Passed, zero lint findings |
| Engine tests | 114 passed |
| Context import, updater and launcher | 13 passed |
| Remote JS and remote server | 11 and 19 passed |
| Overnight automation | 14 passed |
| GTK smoke, both interfaces | Launch and restore passed with fixture providers |
| Visual checks | Light desktop at 1280 × 800, empty state at 880 × 620, dark high contrast with reduced motion and 125% type at 820 × 610 |

No release was published from this state.
