---
name: blood-ui-fixes
description: Diagnose, implement and verify Vell and Bloodline UI/UX fixes in Blood and WebKit. Use for layout bugs, inconsistent components, keyboard and accessibility issues, motion, theme regressions, or UI state and performance problems spanning the Blood engine and renderer.
---

# Fix Vell UI and behavior

## Reproduce and locate the cause

1. Read the applicable project instructions, `DESIGN.md` and the relevant code. Check the working tree for changes to preserve. For an audit, report findings without editing.
2. Write a short acceptance case with the starting state, user action, observed failure and expected result. Record the window size, theme, text scale and input method when relevant. Reproduce in a disposable workspace. Capture before and after at the same size when possible.
3. Identify the running interface. Default to `view2/` for current Vell. Confirm the loaded entry point for older builds. Compare a working sibling with the failing control, including its event handlers, computed styles and keyboard behavior.
4. Trace the action from the control through the bridge to `main.blood`, the owning module, its emitted state and the render path. Find the first place the result diverges. Use `blood map --outline` and `blood show <symbol> --sig` to locate unfamiliar code.
5. Fix the smallest shared cause. Inspect every consumer before changing a shared token or helper. Keep local exceptions local. Preserve unrelated work, shortcuts, saved preferences and existing user flows.

## Match the active interface

### Current Vell in `view2/`

- Use the rebuilt-interface section of `DESIGN.md`. Check both theme definitions in `view2/app.css`. Reuse the existing spacing steps (`--s1` etc.), control heights, text sizes and `--radius`. Keep dots, spinners, switches and sliders round where established.
- Use sans for UI and mono for paths, code and terminal content. Reuse `view2/icons.js`. Match sibling icon size, baseline, hit area and label spacing.
- Keep controls grey. Use text color for the main action, `--primary` for enabled switch fill, `--accent` for links and keyboard focus, and `--yellow` for attention. Check dark, light and system theme changes while the control is visible.
- Reuse `dropdown()`, `menu()` and `ask()` from `view2/menu.js`. Avoid visible native selects and browser prompts. Keep settings in the existing dialog and secondary workspace views in the shared side panel. Preserve Ctrl+P discovery.
- Hide the separate browser surface while an overlay is open. Restore it only if its tab is still active. Keep browser content isolated from the desktop command bridge.

### Legacy Bloodline in `view/`

- Follow `view/style.css` and the legacy design tokens. Preserve square corners, hairline borders, the Nerd Font stack with OpenMono fallback and existing telemetry. Avoid blur and backdrop filters.
- Keep legacy high contrast, font scaling and terminal sizing in sync. Do not copy these visual defaults into View2.

## Repair the interaction

| Symptom | Inspect and fix | Prove it |
| --- | --- | --- |
| A long path pushes buttons away | Inspect flex or grid minimum sizes, the shrinkable label and the intended scroll container. Allow the label to shrink, preserve action targets and expose the full value. | Resize with both panels open, a long unbroken path and enlarged text. Keep actions reachable. |
| A menu clips or appears behind content | Check anchor bounds, scroll ancestors, stacking contexts and the native browser slot. Use the existing placement helper. | Open near each window edge, scroll, resize, dismiss and reopen. |
| Selection or focus jumps during streaming | Check stable identity and whether a parent rebuild replaces the focused node. Patch the changed region. | Type, select text and scroll up while updates arrive. Preserve draft, caret and reading position. |
| Status disagrees between panels | Trace the Blood state and event ordering. Reuse the same decision function, such as `chat_work` in `usage.blood` for chat activity. | Switch chats during a pending operation, then finish, cancel or fail it. Check both panels. |
| An action fires twice | Trace keyboard activation, click handling, repeated listener registration and pending state. | Activate once by mouse and once by keyboard in separate trials. Count one dispatch per trial. |

Avoid global overflow hiding, arbitrary stacking values, fixed delays and broad style overrides that conceal the failure. Keep intentional horizontal scrolling inside code, terminal or other dedicated surfaces.

### Accessibility and feedback

- Use semantic controls with accessible names. Keep visual and tab order aligned. Provide visible focus, meaningful labels for icon buttons and a non-color cue for state. Match hover, pressed, selected, disabled and pending behavior across siblings.
- Test Tab and Shift+Tab, Enter or Space, Escape and arrow keys as appropriate. Scope shortcuts away from editable fields. Keep focus inside modal dialogs and return it to the opener or a logical surviving control on dismissal.
- Connect tabs to panels, keep one tab in the tab sequence and support arrow navigation. Give adjustable splitters a name, orientation, current value and keyboard controls.
- Check empty, loading, success, failure and retry states where applicable. Preserve user input on failure. Explain what failed and what the user can do. Announce meaningful state changes without reading every streamed token.
- Check narrow and wide windows, long labels, empty collections, dense content, 80%, 100% and 150% text where supported, and high contrast where available. Check both foreground and focus visibility against the actual background.

### Motion and rendering

- In View2, keep opening feedback within 160 ms and closing instant. Follow existing press feedback. Reserve continuous activity for the thinking row while work is running. Honor both the app setting and system reduced motion. Complete state changes even when no animation event fires.
- For Blood-driven motion, reuse `motion.blood`. Derive frames from deterministic progress, land exactly on the target and preserve signed scroll totals. Test zero, short, reverse and interrupted moves. Reduced motion should reach the result in one step.
- Send small typed updates for frequent changes. Render expensive hidden panels on demand. Skip unchanged preference writes and redundant terminal refits. Measure before claiming a speedup.

## Keep logic in Blood

- Put state transitions, validation, search, parsing, aggregation and routing in Blood. Keep JavaScript focused on DOM, input, layout and bridge calls. Restrict C to necessary platform bindings. Reuse existing dependencies.
- Check the pinned toolchain and nearby idioms. Use `blood guide` or `blood guide std` for uncertain APIs. Prefix private helpers in shared namespaces. Group easily confused string arguments in a named struct.
- Interpolate strings or append with `.push()`. Type empty collections explicitly, e.g. `let rows: Vec<str> = []`. Convert numeric types explicitly and guard unsigned subtraction, especially for empty lists and previous-item navigation.
- Match options with `if value is .Some(x)` or use `??` for a deliberate fallback. Pattern bindings are read-only. Use mutable iteration for in-place updates. Track moves across assignment and collection insertion. Clone only when both owners need the value.
- Declare required `needs` effects through the call chain. Propagate errors with `?` or handle them visibly. Keep persisted JSON structs compatible with old saves by defaulting new fields and testing an older fixture.
- Validate bridge inputs in Blood. Render untrusted strings with text nodes or `textContent`. Preserve CSP and permission boundaries. Keep credentials and real workspace data out of fixtures, screenshots and logs.

## Verify the fix

Add a regression case at the failing layer. Use `*_tests.blood` for engine behavior and the matching smoke fixture for interaction bugs. Confirm the original failure before the fix when feasible. Repeat the acceptance case after the fix and check a neighboring unaffected control.

From the repository root, select checks for the changed layers. Use the repository toolchain and fetch packages with `blood pkg fetch` when needed.

- For Blood changes run `blood check`, then `blood lint`. Resolve new findings. On Linux run `BLOOD_CC="$PWD/gtk-cc" blood test` and `./build.sh`.
- Check each changed JavaScript file with `node --check path/to/file.js`. Exercise CSS and DOM changes in the running interface.
- On Linux use `./tests/smoke_view2.sh` for View2 or `./tests/smoke.sh` for legacy. Run both for shared changes affecting both interfaces.
- On macOS use `BLOOD_CC="$PWD/macos/cc" blood test` for Blood changes. Build View2 with `DESTDIR="$(mktemp -d)"` saved in the shell, then run `DESTDIR="$DESTDIR" ./macos/build.sh view2` and `./macos/smoke.sh "$DESTDIR/Vell.app/Contents/MacOS/Vell" view2`.
- For remote client changes include `node tests/test_remote_js.js` and `python3 -I tests/test_web.py`.
- Review the diff, run `git diff --check` and run `/usr/bin/python3 ~/.codex/verification/verify.py check` where applicable.

Report the cause, changed paths, observed workflow result and checks run. Identify untested platforms or states and the exact blocker for skipped or failed checks. Distinguish a passing build from a verified interaction.
