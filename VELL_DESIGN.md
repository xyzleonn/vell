# Vell design guide

Vell is a desktop workspace for working with coding agents. The conversation is the main surface. A user should be able to identify the active project, see what the agent is doing and find the next action without opening another panel.

This guide covers [View2](view2/index.html). Use [app.css](view2/app.css) for live token values and [DESIGN.md](DESIGN.md) for the legacy Bloodline interface. View2 adapts patterns from T3 Code under its [MIT license](view2/vendor/t3code-LICENSE). Keep Vell’s own name, icons and branding.

## Where things belong

| User intent | Surface | Design rule |
| --- | --- | --- |
| Identify the current chat | Title bar | Keep the project and chat together. Leave room to drag the window and operate the panel controls. |
| Move between projects and chats | Left sidebar | Make selection persistent and hover temporary. Keep the active row recognizable when the pointer leaves. |
| Read and respond | Conversation and composer | Align messages and input to the same inset. Keep the draft and send action reachable as content grows. |
| Check the working context | Row below the composer | Group branch, checkout, remaining usage and access. Keep detail in the control’s menu. |
| Inspect changes or browse | Right panel | Add a tab to the shared panel. Preserve the conversation’s reading position when the panel closes. |
| Change a preference | Settings | Use one dialog with navigation on the left. Give each choice one labeled row. |
| Find an occasional command | Search, Ctrl+P | Use a recognizable verb and object. Keep infrequent actions out of the title bar. |

Before adding a new surface, find the closest existing task. For example, put a new diff filter beside the diff controls. Put a preference that changes every diff in Settings.

## Visual language

Use neutral surfaces and readable text. Show hierarchy through alignment, spacing and type weight. Give the primary action the strongest contrast. Reserve color for meaning, project identity and charts.

### Color and elevation

Use semantic variables even where two surfaces currently share a color. The values below are the base palettes. Midnight, Forest, Plum and Paper override individual roles.

| Role | CSS token | Dark | Light |
| --- | --- | --- | --- |
| Workspace | `--bg` | `#000` | `#fcfcfc` |
| Sidebar | `--side` | `#000` | `#fafafa` |
| Raised surface | `--raised` | `#111` | `#fff` |
| Floating menu | `--pop` | `#111` | `#fff` |
| Message surface | `--message` | `#1e1e1e` | `#ececee` |
| Main text | `--text` | `#f5f5f5` | `#18181b` |
| Secondary text | `--muted` | `#a3a3a3` | `#5f5f68` |
| Hints and metadata | `--faint` | `#8f8f8f` | `#71717a` |
| Links and keyboard focus | `--accent` | `#60a5fa` | `#1d4ed8` |
| Needs attention | `--yellow` | `#fbbf24` | `#b45309` |
| Errors and destructive actions | `--red` | `#f87171` | `#b91c1c` |

- Use `--line` for dividers and `--strong` for stronger boundaries. Use `--hover` and `--on` for interactive surfaces. Preserve each component’s distinction between selection and keyboard highlight.
- Use `--shadow` for floating surfaces and `--veil` behind modal content. Keep ordinary rows flat.
- High contrast promotes secondary text to `--text`. Preserve distinctions with labels, icons and position when colors converge.

### Type, spacing and shape

| Element | Default | Application |
| --- | --- | --- |
| Interface text | `.875rem/1.6` in `--font` | Inter or the system sans face. Inherit the font in form controls. |
| Technical content | `--mono` | Code, paths and terminal output. OpenMono is bundled. |
| Spacing | `--s1` is `.125rem` | At a 16px root, `--s2`, `--s4`, `--s6` and `--s8` give 4, 8, 12 and 16px. |
| Panel padding | `--panel-padding` | Use the shared vertical and horizontal inset pair. |
| Chat inset | `--chat-inset` | Starts at `--s12` and contracts to `--s8` in narrow windows. |
| Standard button or text input | `2rem` high | Align neighboring controls by their centers. Keep icon artwork smaller than the hit area. |
| Line icon | `1rem`, 1.75 stroke | Reuse [icons.js](view2/icons.js) and inherit `currentColor`. |
| Corner radius | `--radius`, currently 10px | Use for controls and containers. Preserve existing compact menu-item corners and round switch or slider parts. |

## Component behavior

**Actions.** Use a plain button for routine actions, an outline for a secondary action needing a boundary and `button.primary` for the main commitment. Its fill is `--text` with `--bg` lettering. The `--primary` color fills a checked switch. Use the existing danger variant for destructive confirmation and name the consequence, such as “Delete chat”.

**Menus and dialogs.** Reuse [menu.js](view2/menu.js). Choose `dropdown()` for a selected value, `menu()` for commands and `ask()` for a confirmation or short input. Keep the popup within the window, scroll long lists internally and return focus on dismissal. Hide the native browser surface while an overlay is open. Restore it only if its tab remains active.

**Conversation.** Preserve selection, draft, caret and scroll position during updates. Follow new output when the reader is at the end. If they scroll up, let them read. Keep finished-turn actions such as Undo and Second opinion quiet. Present a low limit in one yellow-edged line above the composer.

**Feedback.** Give an in-progress action a state symbol, accessible name and elapsed time where useful. Write “Needs you” when the user must intervene. Explain an empty result in context. On failure, retain the input, say what failed and offer a specific recovery action. Prevent duplicate submissions while waiting.

## Window sizes and input

Apply these rules cumulatively at the existing CSS breakpoints.

| Maximum width | Adaptation |
| --- | --- |
| 980px | The right panel covers the conversation. Hide the diff splitter and keep a route back. |
| 720px | The sidebar narrows to 13rem and the conversation inset shrinks. |
| 700px | Settings navigation narrows to 9.5rem. Labels and control rows can wrap. |
| 620px | Usage results stack and summary metrics use two columns. |

Let long labels shrink before action buttons. Keep full paths discoverable. Allow horizontal scrolling inside code, diffs and terminal content. Avoid clipping the whole window to conceal a local sizing bug.

- Keep the skip link to the composer. Follow the visible reading order with Tab and Shift+Tab. Make hover-only actions visible on keyboard focus.
- Preserve the 2px accent focus ring in keyboard mode. Give icon buttons spoken names and expose selection, checked and expanded states.
- Use arrow keys within tab lists and menus. Keep modal focus inside the dialog. Escape should dismiss the topmost transient surface and restore an appropriate focus target.
- Keep splitters keyboard-adjustable. Pair color with a symbol or text and avoid announcing every streamed token.

## Motion and implementation

Use the shared `--pop-in` entrance of 160ms for menus and dialogs. Animate opacity and translation so placement measurements stay stable. Close immediately. Keep press feedback brief. Continuous thinking motion ends when work stops.

Honor both `data-still` and `prefers-reduced-motion: reduce`. Apply the final state immediately with motion disabled. Focus, cleanup and completion must work without an animation event.

Keep domain decisions in Blood. For example, use [chat_work in usage.blood](usage.blood) to determine activity consistently across surfaces. Let [app.js](view2/app.js) render the result. Patch only the affected nodes, defer hidden panel work and render untrusted text with safe DOM APIs. Keep the embedded browser isolated from desktop commands.

## Review a change

- [ ] Compare the changed control with a sibling in default, hover, keyboard focus, active and disabled states.
- [ ] Switch dark, light and system appearance with the surface open. Check a tinted theme, high contrast and reduced motion.
- [ ] Resize across the affected breakpoints with long names and enlarged text. Verify that controls remain reachable.
- [ ] Complete the flow by pointer and keyboard. Cancel, reopen and retry where applicable. Check focus, draft and scroll restoration.
- [ ] Exercise the relevant loading, empty, success and failure states with disposable data.
- [ ] Run the appropriate View2 smoke test and inspect the changed surface in the running app. See [the UI fixes skill](.agents/skills/blood-ui-fixes/SKILL.md) for platform commands.
