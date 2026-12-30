# Vell audit and implementation plan

Use blood-coding for engine checks, blood-ui-fixes for reproduction, blood-ui-accessibility for keyboard and theme checks, and blood-animations for reduced motion.

1. Establish a clean baseline with blood check, blood lint, BLOOD_CC="$PWD/gtk-cc" blood test and ./build.sh. Record existing changes separately. Use disposable provider fixtures throughout.
2. Debug common paths in tests/smoke_view2.sh. Exercise chat switching, drafts, pins, archives, provider changes, cancellation, approvals, terminal, browser and restart. For each failure isolate the input, engine event and rendered state. Add a failing case before correcting the responsible layer.
3. Check dead code with Blood lint and a reference scan of View2 functions. Check apparent orphans against HTML, bridge callbacks, tests, dynamic selectors and both desktop hosts before deletion. Keep legacy View1 and vendored code separate.
4. Measure drawSide through synchronous layout at 1180×760, 100% text, 300 projects with four chats each. Changing selection currently replaces every row. Preserve row identity and focus, update only selection, and group children once per structural redraw. Repeat nine switches per run.
5. Adapt the reference sidebar with collapsible groups, counts and branch guides. Verify pin and filter behavior, including empty results. Add model search by name or ID, keyboard selection and a responsive agent column. Keep Vell themes, icons, effort slider and existing motion.
6. Verify syntax, smoke fixtures, theme changes, narrow layouts, enlarged text, keyboard focus and reduced motion. Review the diff and run git diff --check. Track remaining work separately.

## Follow-up coverage

- Profile startup, idle memory, streaming a long transcript and terminal resize separately on a release build. Compare CPU, peak RSS and wall time over repeated runs before prioritizing further changes.
- Exercise offline provider recovery, interrupted updates, SSH reconnect and remote clients in isolated environments. Include tests/test_remote_js.js and tests/test_web.py for remote changes.
- Repeat on macOS with macos/smoke.sh and review focus order with a screen reader. Check legacy UI separately for shared engine changes.

## Results for this pass

Blood 0.0.26 passed check, lint (0 findings), all 146 tests and the release build. Both Linux smoke suites passed including restore. A project-switch test failed once with a positional menu lookup. The fixture now picks the unchecked project explicitly and passed twice. Removed a repeated dictation sequence, retaining the stronger cancellation check. Reference scanning found no single-reference named function declarations in View2's top-level JS and HTML. This does not establish reachability of dynamic handlers or CSS.

The sidebar now indexes children once per redraw, skips offscreen layout when supported and updates selection in place. Project groups fold until the filter changes or Vell closes. Settled excludes archived, running and queued chats. Search matches model labels and IDs. Arrow keys enter results and Enter picks the first match. Verified offscreen focus, idle versus queued/running visibility and narrow/light layout at 150% with synthetic data. The widest layout keeps the agent and model lists side by side.

### Repeating the measurement

Open view2/index.html in an isolated Chromium page at 1180×760, default text size. Run this in the page context with no desktop bridge. Repeat on three fresh pages per version.

```js
(() => {
  model.projects = Array.from({length: 1200}, (_, i) => ({
    id: String(i + 1), root: "/demo/" + (i % 300), parent: i < 300 ? "" : String(i % 300 + 1),
    category: "", categories: [], title: "Update interface " + i, project_pinned: false
  }));
  const times = [];
  for (let i = 1; i <= 9; ++i) {
    const start = performance.now();
    model.selected = String(i);
    drawSide();
    void $("chats").scrollHeight;
    times.push(performance.now() - start);
  }
  console.assert(document.querySelectorAll("#chats .pick").length === 1200);
  return times;
})();
```

| Median | Original | Updated |
| --- | ---: | ---: |
| Initial sidebar layout, 3 samples | 124.7 ms | 55.3 ms |
| Selection change, 24 samples | 104.25 ms | 1.0 ms |
| Whole browser harness wall time | 1.42 s | 0.53 s |
| Harness CPU reported by wait4 | 0.72 s | 0.72 s |
| Largest process peak RSS reported by wait4 | 205.8 MiB | 205.6 MiB |

Timing ends at synchronous layout. Painting, IPC and transcript rendering are outside this measurement. Process statistics include launch overhead and do not capture all Chromium subprocesses. No desktop CPU or memory improvement is established.

## Second pass against 7cdb6f2

- Scanned 129 tracked, non-vendored source and markup files for references to named Blood, C, Python and JavaScript functions. Removed the unreferenced legacy scheduleConversation and its private frame state. The actual streamChunkFrame path remains. This scan does not establish that every selector, export or dynamic callback is reachable.
- Main and split views now reuse the rendered answer while chunks append to the same message object. New messages, changed roles and replaced snapshots still reconcile the transcript. In three Chromium runs with 1,001 existing messages and 60 individually flushed chunks, drawGroup calls fell from 60,120 to 1,002. Median synchronous time per chunk went from 0.9 to 0.7 ms.
- Twelve requests to show the same terminal in a single frame plus the initial resize produced 13 fit calls before and one after. Checked resizing, hiding and reopening separately.
- The model picker offers the current model’s reasoning levels through the existing effort handler. It uses a third column on wide layouts and wraps below on smaller ones. Collapsed project headers indicate running work and pending input.
- The launcher signal test now compares the directory entries before and after interruption. Linux desktop database caches from setup are legitimate preexisting entries.

### Linux desktop samples

Three runs per version with a fresh temporary home and empty project using the release binary. Readiness is the second animation frame after the first chat appears. Sample the live process tree again two seconds later. Values below are medians. Summing RSS counts shared pages multiple times. CPU includes live child processes only.

| Metric | First pass | Second pass |
|---|---:|---:|
| Launch to ready | 300 ms | 277 ms |
| CPU time by readiness | 0.47 s | 0.43 s |
| Summed RSS at readiness | 673.1 MiB | 667.0 MiB |
| Summed RSS after 2 seconds | 612.5 MiB | 603.6 MiB |

These short samples describe startup variation. They cannot establish a lasting RAM or CPU reduction.

### Verification status

Linux View2 and legacy smoke and restore passed. Remote JavaScript passed 11 tests, web passed 19, launcher/context import/updater passed 16 and autopilot passed 15. Loopback SSH passed reconnect, fixture agents and the desktop window test. Chromium checks covered folded input indicators, split streaming, role changes, switching mid-stream, terminal resize and reopening. macOS, screen reader review, live provider outages and long-session memory profiling remain open.

## Release verification on Linux, 2026-12-30

Candidate built from a fresh local Git clone at `7cdb6f2` plus the working diff. The archive-only run lacked the updater's Git metadata. The checkout generated `build/source.txt` and passed the updater UI check. The base commit alone does not include these fixes.

### Blocking defects fixed

- Stop during delegation left the parent running in three isolated reproductions. The matching child exit now finishes the cancelled turn, skips stale exits, and uses the normal status and persistence path. A subsequent prompt completes.
- Disabling agent browsing previously left the Linux native service accepting reads. The engine now supplies the saved permission at startup and on preference changes. Revocation invalidates outstanding requests and discards the agent view. The browser test checks denial, remote shutdown and socket cleanup. The same permission setter replaces macOS state reparsing.

### Measurements and coverage

- The GTK/WebKit workload used 400 messages, 3,600 synthetic stream events and 180 picker openings over about three minutes. The 12 samples each showed 400 transcript groups and 2,205 DOM elements. Summed process-tree PSS ranged from 227.6 to 254.5 MiB. A separate faster run of 6,000 events and 300 picker openings ended at 259.4 MiB with the same element counts. This short stress check cannot rule out multi-hour leaks.
- The Linux AT-SPI tree exposed the Settled toggle, the focused Search models entry, the Reasoning effort group and radio buttons. Chromium checks exercised keyboard selection, narrow layout, 150% text, split streaming, chat switching and hidden terminal resize.
- Authenticated GitHub import cloned the Vell repository under a disposable home. The installed Codex CLI ran over loopback SSH against a local Responses endpoint. An injected HTTP 503 produced a failed turn, then a retry against HTTP 200 succeeded. No production model service was contacted for that test.
- The release build, Blood check, zero-finding lint, 146 engine tests, 59 Python tests and 11 remote JS tests passed. Both desktop interfaces passed smoke and restore. The six-turn API scenario and Grok and legacy Cursor fixtures passed using the Linux binary. JS and shell syntax, CI YAML and diff checks passed.
- All 15 agent recovery cases, remote browser permission revocation, SSH resume, SSH desktop and Codex CLI transport passed. Linux CI now runs the recovery and browser tests with the smoke suites.

### Release decision

Hold publication under [the release plan](release-plan.md). Verify the signed macOS bundle, native smoke, Gatekeeper and VoiceOver on macOS. Run a spoken screen reader walkthrough, a longer memory soak and a hosted provider turn using a designated test account. Run hosted CI on the exact candidate revision before tagging.
