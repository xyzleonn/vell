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
