"use strict";
const faults = [];
window.addEventListener("error", event => faults.push(event.message));
const wait = (test, what) => new Promise((done, fail) => {
  const started = Date.now();
  const timer = setInterval(() => {
    if (test()) { clearInterval(timer); done(); }
    else if (Date.now() - started > 9000) { clearInterval(timer); fail(new Error(`${what} | notice: ${$("notice").textContent}`)); }
  }, 40);
});
const check = (ok, what) => { if (!ok) throw new Error(what); };
const type = text => { $("input").focus(); $("input").value = text; $("input").setSelectionRange(text.length, text.length); $("input").dispatchEvent(new Event("input", { bubbles: true })); };
const press = (node, key, more = {}) => node.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...more }));
const findFor = text => {
  press(document.body, "p", { ctrlKey: true });
  $("find").value = text;
  $("find").dispatchEvent(new Event("input"));
};
const command = text => { findFor(text); press($("find"), "Enter"); };
const approve = async (text, button) => {
  await wait(() => $("approval").textContent.includes(text), `No approval for ${text}`);
  [...$("approval").querySelectorAll("div button")].at(button).click();
};

async function smoke() {
  check(innerHeight > 300 && innerWidth > 300, `The display has no usable size: ${innerWidth}x${innerHeight}`);
  await wait(() => model.projects.length, "Projects did not open");
  check(!$("notice").textContent.includes("Write the tasks"), "Opening a project triggered a task import");
  drawTasks({ ...chat(), tasks: [{ text: "Verify launch", status: "in_progress" }] });
  check(!$("tasks").hidden && $("tasks").textContent.includes("Verify launch") && !$("tasklist").open, "Missing chat task progress");
  drawTasks(chat());
  for (const icon of document.querySelectorAll("svg.line")) {
    check(Object.hasOwn(lines, icon.dataset.symbol) && icon.childElementCount, "Unknown icon " + icon.dataset.symbol);
    check(getComputedStyle(icon).fill === "none", "Unexpected solid icon " + icon.dataset.symbol);
  }
  if (model.projects.some(p => p.messages.length)) {
    const old = model.projects.find(p => p.messages.length);
    select(idOf(old));
    await wait(() => $("log").textContent.includes("Codex completed."), "The conversation did not come back");
    check(model.prefs.font_scale === 110 && document.documentElement.style.fontSize === "110%", "Text size did not come back");
    check(model.projects[1].project_pinned && !model.projects[1].chat_pinned && model.projects[0].chat_pinned, "Independent pins did not survive restart");
    check(model.prefs.queue_by_default && model.prefs.chapter_size === 10 && model.prefs.auto_compact === 0 && model.prefs.chat_width === 60 && model.prefs.terminal_history === 1000, "Reading and context settings did not persist");
    check(old.memory === "fixture memory" && old.templates.some(t => t.name === "Check"), "Project library did not persist");
    check(old.recovery === "resume fixture" && old.queue_paused && !busy(old), "Interrupted session ran unexpectedly");
    [...$("recovery").querySelectorAll("button")].find(b => b.textContent === "Restore prompt").click();
    await wait(() => $("input").value === "resume fixture", "Recovery did not restore the message");
    showPanel("review");
    $("qa-command").value = "printf auto-verified";
    $("qa-command").dispatchEvent(new Event("input"));
    $("qa-auto").click();
    submit();
    await wait(() => !busy(chat()) && !chat().recovery && chat().messages.some(m => m.text === "Workflow verified."), "Interrupted task did not resume");
    await wait(() => $("qa-status").textContent === "Passed" && $("qa-log").textContent.includes("auto-verified"), "Automatic QA did not run");
    $("panel-close").click();
    check(chat().queue_paused, "Waiting prompts ran before confirmation");
    check(old.messages.some(m => m.chapter === "First review"), "Chapter did not persist");
    check(old.git_points.length && old.category === "Review" && old.chat_color === "green", "Checkpoint or folder settings did not persist");
    check(model.bookmarks.some(url => url.endsWith("/start.html")), "Bookmark did not survive restart");
    check(model.prefs.theme === "dark", "The theme did not come back");
    check($("diff").hidden && $("term").hidden, "Panels should start closed");
    check(model.projects.some(p => p.icon === "rocket") && !$("context").hidden, "The project look or context bar did not come back");
    check(!faults.length, faults.join("; "));
    send("testResult", { data: "VIEW2_RESTORE_OK" });
    send("quit");
    return;
  }
  await wait(() => model.projects.length === 2, "Two projects did not open");
  const [a, b] = model.projects.map(idOf);
  [...$("chats").querySelectorAll(".pick")].find(node => node.dataset.key === a).click();
  await wait(() => shown === a, "Sidebar did not switch chats");
  check($("diff").hidden && $("term").hidden && $("picker").hidden, "Panels should start closed");

  const pin = (kind, key) => [...$("chats").querySelectorAll(".pin")].find(node => node.dataset.kind === kind && node.dataset.key === key).click();
  const filterChats = async label => {
    await wait(() => { if (!openMenu) $("chat-filter").click(); return openMenu; }, "No chat filters");
    [...openMenu.querySelectorAll(".item")].find(row => row.textContent === label).click();
    await wait(() => !openMenu, "Chat filter menu stayed open");
  };
  const projectToggle = () => $("chats").querySelector(".project-toggle");
  projectToggle().focus();
  projectToggle().click();
  check(projectToggle().getAttribute("aria-expanded") === "false" && $("chats").querySelectorAll(".pick").length === 1, "Project did not fold independently");
  check(document.activeElement === projectToggle(), "Folding lost keyboard focus");
  projectToggle().click();
  check($("chats").querySelectorAll(".pick").length === 2, "Project did not reopen");
  // Picker
  await wait(() => catalogs.get("codex")?.options.some(o => o.id === "fixture-codex-deep"), "Models did not load");
  press(document.body, "m", { ctrlKey: true });
  const choose = async (id, label) => {
    const find = () => [...$(id + "-choices").children].find(node => node.textContent.startsWith(label) || node.textContent.slice(1).startsWith(label));
    await wait(() => find() && !find().disabled, `${label} is not offered for ${id}`);
    find().click();
    check(!$("picker").hidden, `Choosing in ${id} closed the picker`);
  };
  const pickIn = async (id, label, inPicker = true) => {
    const button = $(id).previousElementSibling;
    // Right after a menu closed, a click on its own button only means "close".
    await wait(() => { if (!openMenu) button.click(); return openMenu; }, `The ${id} menu did not open`);
    const row = [...openMenu.querySelectorAll(".item")].findIndex(node => node.textContent.startsWith(label));
    check(row >= 0, `${label} is not in the ${id} menu`);
    openMenu.querySelectorAll(".item")[row].click();
    await wait(() => !openMenu, `The ${id} menu stayed open`);
    if (inPicker) check(!$("picker").hidden, `Choosing in ${id} closed the picker`);
  };
  check(!$("picker").hidden && document.activeElement === $("agent-choices").querySelector('[aria-checked="true"]'), "The picker did not open on the agent");
  const search = $("model-search");
  search.focus();
  search.value = "missing-model";
  search.dispatchEvent(new Event("input"));
  check(!$("model-empty").hidden && !$("model-choices").childElementCount, "Missing empty search feedback");
  search.value = "CODEX-DEEP";
  check(getComputedStyle($("picker")).backgroundColor.startsWith("rgb("), "The model picker background should be opaque");
  search.dispatchEvent(new Event("input"));
  check($("model-empty").hidden && $("model-choices").childElementCount === 1, "Model ID search failed");
  press(search, "ArrowDown");
  check(document.activeElement === $("model-choices").firstElementChild, "Cannot enter model results");
  search.focus();
  press(search, "Enter");
  search.value = "";
  search.dispatchEvent(new Event("input"));
  await wait(() => chat().model === "fixture-codex-deep", "Model was not set");
  const slide = async at => {
    await wait(() => !$("effort").disabled && steps.length === 3, "The slider has the wrong stops: " + steps);
    $("effort").value = at;
    $("effort").dispatchEvent(new Event("input"));
    $("effort").dispatchEvent(new Event("change"));
  };
  await choose("reasoning", "High");
  await wait(() => chat().effort === "high" && $("effort-name").value === "High", "The slider does not show the effort");
  await choose("agent", "Claude Code");
  await wait(() => chat().provider === "claude" && $("picker-toggle").textContent.startsWith("Claude Code"), "The agent did not change");
  await choose("agent", "Codex");
  await wait(() => chat().provider === "codex", "The agent did not change back");
  await choose("model", "Other");
  check(!$("custom-row").hidden && document.activeElement === $("custom"), "Other did not ask for a model");
  $("custom").value = "fixture-codex-deep";
  press($("custom"), "Enter");
  await wait(() => chat().model === "fixture-codex-deep" && $("custom-row").hidden, "The typed model was not set");
  await slide(2);
  await wait(() => chat().effort === "high", "Effort was not set");
  press(document.body, "Escape");
  check($("picker").hidden, "Escape did not close the picker");
  check($("under").contains($("access")) && !$("picker").contains($("access")), "Access is not under the box");
  await pickIn("access", "Full access", false);
  await wait(() => chat().access_mode === "full" && $("access").previousElementSibling.classList.contains("hot"), "Access was not set from the menu");
  await pickIn("access", "Ask before everything", false);
  await wait(() => chat().access_mode === "ask-all", "Access was not set back");

  check($("attach").nextElementSibling === $("voice") && $("voice").nextElementSibling === $("stop") && $("attach").querySelector("svg"), "Attach and microphone are not on the right");

  // Dictation, against a recorder and a model that only pretend
  type("Say:");
  $("voice").click();
  await wait(() => voice === "recording" && $("voice").ariaPressed === "true", "Recording did not start");
  await new Promise(done => setTimeout(done, 300));
  $("voice").click();
  await wait(() => voice === "idle" && $("input").value === "Say: hello from the microphone", "No dictated text: " + $("input").value);
  $("voice").click();
  await wait(() => voice === "recording", "Recording did not start again");
  press(document.body, "Escape");
  await wait(() => voice === "idle", "Escape did not cancel the recording");
  await new Promise(done => setTimeout(done, 300));
  check($("input").value === "Say: hello from the microphone", "A cancelled recording added text");
  type("");

  // Mode
  const modeRow = async label => { await wait(() => { if (!openMenu) $("mode").click(); return openMenu; }, "Mode did not open"); [...openMenu.querySelectorAll(".item")].find(n => n.textContent.startsWith(label)).click(); await wait(() => !openMenu, "Mode stayed open"); };
  await modeRow("Fast");
  await wait(() => chat().fast && $("mode").textContent === "Fast", "Fast was not set");
  await modeRow("Plan");
  await wait(() => $("mode").textContent === "Plan + Fast", "Plan was not set");
  await modeRow("Plan");
  await wait(() => $("mode").textContent === "Fast", "Plan was not unset");

  // Project name, icon and the way to another project
  editLook(homeOf(chat()));
  $("look-icons").querySelector("[data-value=rocket]").click();
  $("look-tints").querySelector("[data-value=green]").click();
  $("look-name").value = "Moonbase";
  $("look").querySelector("[type=submit]").click();
  await wait(() => $("hello-project").textContent === "Moonbase" && $("chats").querySelector("svg[data-tint=green]"), "The project look did not change");
  $("hello-project").click();
  check(openMenu.textContent.includes("Moonbase") && openMenu.textContent.includes("Open folder"), "The project name opens no list");
  const otherProject = [...openMenu.querySelectorAll(".item")].find(node => node.getAttribute("aria-checked") === "false");
  check(otherProject, "No other project offered");
  otherProject.click();
  await wait(() => shown === b, "The project list did not switch");
  select(a);
  await wait(() => shown === a, "Could not go back to the first project");
  pin("project", b);
  await wait(() => $("chats").querySelector(".pick").dataset.key === b, "Pinned project did not move up");
  check(!model.projects[1].chat_pinned && shown === a, "Pinning a project changed its chat or selection");
  const togglePins = () => $("chats").querySelector("button.section-label").click();
  togglePins();
  check($("chats").querySelectorAll(".pick").length === 1, "Pinned section did not collapse");
  togglePins();
  send("addCategory", { key: a, data: "Review" });
  send("moveChat", { key: a, data: "Review" });
  send("chatColor", { key: a, data: "green" });
  await wait(() => $("chats").querySelector(".chat-folder")?.textContent.includes("Review") && $("chats").querySelector(".label-dot[data-tint=green]"), "Folder or chat label missing");
  $("settled").click();
  check($("settled").getAttribute("aria-pressed") === "true" && $("chats").querySelectorAll(".pick").length === 2, "Settled missed idle chats");
  await filterChats("Pinned");
  check($("chats").querySelectorAll(".pick").length === 1, "Pinned filter included an unpinned project");
  await filterChats("Needs you");
  $("chats").querySelector(".reset-filter").click();
  check($("chats").querySelectorAll(".pick").length === 2, "Reset did not restore chats");

  // Skills the agent reports itself
  await wait(() => commands.some(c => c.cmd === "/fixture:codex-skill"), "The agent's own skills are missing");
  check(commands.find(c => c.cmd === "/fixture:codex-skill").hidden, "A skill outside the keep list is offered");
  $("open-skills").click();
  check(!$("skill-rows").textContent.includes("codex-skill"), "A hidden skill is listed");
  $("skills-hidden").click();
  [...$("skill-rows").querySelectorAll(".skill")].find(row => row.textContent.startsWith("fixture:codex-skill")).querySelector(".only").click();
  await wait(() => commands.find(c => c.cmd === "/fixture:codex-skill")?.hidden === false, "The skill cannot be brought back");
  $("skills-hidden").click();
  $("skills-find").value = "codex-skill";
  $("skills-find").dispatchEvent(new Event("input"));
  press($("skills-find"), "Enter");
  check($("input").value.startsWith("/fixture:codex-skill"), "The skill was not put into the box");

  // Dictionary
  type("yoink it, my zorblax");
  await wait(() => !$("caught").hidden && $("caught").textContent === "1", "yoink was not caught");
  openWords();
  $("word-form").elements.say.value = "zorblax";
  $("word-form").elements.means.value = "a round thing";
  $("word-form").requestSubmit();
  await wait(() => $("word-rows").firstChild?.textContent === "zorblaxa round thing", "The word was not written down");
  $("words").close();
  askWords();
  await wait(() => $("caught").textContent === "2", "The new word is not caught");
  type("");

  // Issues
  $("open-issues").click();
  await wait(() => $("issue-list").querySelector(".number")?.textContent === "#7", "No issues: " + $("issue-list").textContent);
  $("issue-list").querySelector(".primary").click();
  check($("input").value.startsWith("Work on GitHub issue #7: Drafts vanish"), "The issue is not in the box");
  type("");

  // Scratchpad: the helper runs only when called, its answer waits beside the notes
  $("open-notes").click();
  await wait(() => notesChat === a, "Notes did not open");
  $("notes-text").value = "Idea one";
  $("notes-text").dispatchEvent(new Event("input"));
  $("notes-go").click();
  await wait(() => $("notes-reply").querySelectorAll("li").length === 2, "The helper did not answer: " + $("notes-state").textContent);
  check($("notes-text").value === "Idea one", "The helper changed the notes by itself");
  $("notes-add").click();
  await wait(() => $("notes-reply").hidden && $("notes-text").value.includes("- Second step"), "The answer was not added");
  $("panel-close").click();
  check($("rpanel").hidden && $("diff-split").hidden, "Notes did not close");

  // Drafts belong to their chat
  type("Half a thought");
  select(b);
  await wait(() => shown === b, "Could not switch");
  check($("input").value === "", "A draft leaked into another chat: " + JSON.stringify([$("input").value, drafts.get(b), chat().draft, shown, model.selected]));
  select(a);
  await wait(() => shown === a && $("input").value === "Half a thought", "The draft was lost");

  window.receive({ kind: "promptRejected", key: a, data: "Earlier prompt" });
  check($("input").value === "Earlier prompt\nHalf a thought", "A rejected prompt or newer draft disappeared");

  // Mentions, attachments, sending, approvals
  type("Fix @mai");
  await wait(() => suggestions.some(s => s.file === "main.txt"), "@ did not find the file");
  press($("input"), "Tab");
  check($("input").value === "Fix @main.txt ", "The file was not inserted: " + $("input").value);
  await attach([new File(["fixture attachment contents"], "fixture.txt", { type: "text/plain" })]);
  check($("chips").textContent.includes("fixture.txt"), "No chip for the attachment");
  send("focus", { data: "0" });
  type("Fix @main.txt Keep drafts open, and check");
  hideSuggest();
  press($("input"), "Enter");
  await wait(() => !$("think").hidden || chat().waiting, "Nothing says the agent works");
  await wait(() => $("chats").querySelector(".mark.input")?.textContent === "Needs you", "The sidebar does not say the chat needs you");
  check(works.get(a).timed, "The turn has no start time");
  await new Promise(done => setTimeout(done, 1100));
  check(chat().git_points.length === 1, "No pre-turn Git checkpoint");
  send("focus", { data: "1" });
  $("open-inbox").click();
  await wait(() => $("inbox").textContent.includes("Fixture command 101"), "Approval not in inbox");
  $("inbox").querySelector(".decisions button").click();
  $("panel-close").click();
  check(nearEnd(), "The approval covered the newest message");
  check(!$("stop").hidden && $("log").querySelector(".you"), "A running turn is not visible");
  await approve("Fixture command 102", 0);
  await wait(() => !busy(chat()) && $("log").querySelector(".agent")?.textContent.includes("fixture-codex-deep/high priority"), "The turn did not finish");
  $("chapters-open").click();
  check($("chapter-rows").textContent.includes("Fix @main.txt"), "Chapter prompt missing");
  $("chapter-rows").querySelector(".only").click();
  await wait(() => document.querySelector(".ask[open] input"), "Chapter naming did not open");
  document.querySelector(".ask input").value = "First review";
  document.querySelector(".ask [type=submit]").click();
  await wait(() => $("chapter-rows").textContent.includes("First review"), "Chapter name not saved");
  $("chapter-rows").querySelector(".chapter-jump").click();
  check(!$("chapters").open && $("log").querySelector('[data-chapter="First review"]'), "Chapter jump failed");
  const long = { messages: Array.from({ length: 11 }, (_, i) => ({ role: "you", text: "Prompt " + i })) };
  check(chapterEntries(long, 5).filter(e => e.start).length === 3 && chapterEntries(long, 0).filter(e => e.start).length === 1, "Wrong chapter boundaries");
  check($("stop").hidden && $("approval").hidden && $("think").hidden, "The finished turn left controls behind");

  check(/^Worked for \d+s$/.test($("busy")?.firstElementChild.textContent), "The finished turn does not say how long it took: " + $("busy")?.textContent);
  check(!$("chats").querySelector(".time"), "A finished chat still counts");

  await wait(() => !$("context").hidden, "No context bar after the first turn");
  $("meter").click();
  check($("meter-more").querySelectorAll("dd").length === 6 && !$("meter-more").hidden, "The context bar did not open");
  press(document.body, "Escape");
  check($("meter-more").hidden, "Escape did not close the context numbers");
  $("meter").click();
  $("effort-toggle").click();
  check($("meter-more").hidden, "Opening effort left the context numbers open");
  press(document.body, "Escape");
  $("meter").click();
  $("log").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  check($("meter-more").hidden, "A click elsewhere left the context numbers open");

  // Scrolling up is respected, everything else follows the newest message
  for (let i = 0; i < 40; i++) stream(a, "agent", "\n\nLine " + i, "");
  await wait(() => $("log").scrollHeight > $("log").clientHeight + 300 && nearEnd(), "The log did not follow the stream");
  $("log").dispatchEvent(new WheelEvent("wheel", { deltaY: -900 }));
  $("log").scrollTop = 0;
  await wait(() => !$("latest").hidden, "Scrolling up was ignored");
  const answer = groups.at(-1);
  stream(a, "agent", " more", "");
  await wait(() => answer.node.textContent.includes("Line 39 more"), "The current answer did not stream in place");
  await new Promise(done => setTimeout(done, 100));
  check($("log").scrollTop === 0, "The stream pulled the reader down");
  $("latest").click();
  await wait(nearEnd, "Jump to latest did not work");

  check($("context").closest("#composer .row"), "The context bar is not in the row of the message box");
  window.receive({ kind: "learned", key: model.selected, data: JSON.stringify({ say: "flibbery", means: "light and quick" }) });
  check(!$("learn").hidden && $("learn").textContent.includes("light and quick"), "A proposed word is not asked about");
  $("learn-no").click();
  check($("learn").hidden, "A declined word stayed");
  openSettings("appearance");
  $("s-theme").closest("label").querySelector("b").click();
  await new Promise(done => setTimeout(done, 100));
  check(!openMenu, "A click on the row opened the dropdown");
  $("s-theme").previousElementSibling.click();
  check(openMenu, "The dropdown does not open on its own button");
  press(openMenu, "Escape");
  await wait(() => !openMenu, "The dropdown did not close");
  $("settings-close").click();

  // Effort sits beside the agent, outside its panel
  check($("effort").closest("#composer .row") && !$("picker").contains($("effort")), "Effort is still inside the picker");
  check($("effort-pop").hidden, "The slider shows without being asked for");
  $("effort-toggle").click();
  check(!$("effort-pop").hidden && $("effort-toggle").textContent === "High", "Effort did not drop down: " + $("effort-toggle").textContent);
  press(document.body, "Escape");
  check($("effort-pop").hidden, "Escape did not close effort");

  // Undo puts the files back, after asking
  await wait(() => $("undo") && $("second"), "No undo after a turn that changed files");
  $("undo").click();
  await wait(() => document.querySelector(".ask[open]"), "Undo did not ask");
  check(document.querySelector(".ask p").textContent.includes("main.txt"), "Undo does not name the files");
  document.querySelector(".ask [type=submit]").click();
  await wait(() => $("busy").textContent.includes("Changes undone"), "Undo did not happen");
  act("gitDiff", { scope: "uncommitted" });
  await wait(() => !chat().files.length, "Files are still changed after undo: " + chat().files);

  // A second opinion opens its own chat with the other agent, planning only
  press(document.body, "d", { ctrlKey: true });
  await wait(() => $("diff-files").textContent.includes("No changes here."), "Changes were not empty after undo");
  press(document.body, "d", { ctrlKey: true });
  command("second opinion");
  await wait(() => chat().provider === "claude" && chat().title === "Second opinion" && chat().plan_mode, "No second opinion chat");
  await approve("echo fixture", 0);
  await wait(() => !busy(chat()) && $("log").textContent.includes("Claude completed."), "The second opinion did not finish");
  command("close chat");
  await wait(() => document.querySelector(".ask[open]"), "Close did not ask");
  document.querySelector(".ask [type=submit]").click();
  await wait(() => model.projects.length === 2, "The second opinion chat did not close");
  select(a);
  await wait(() => shown === a, "Could not go back");

  // While you were away
  press(document.body, "r", { ctrlKey: true });
  await wait(() => $("recap-rows").querySelector(".recap")?.textContent.includes("Codex completed."), "The recap is empty: " + $("recap-rows").textContent);
  $("recap").close();

  // context.md, design.md with a project design, soul.md
  command("context.md");
  await wait(() => $("settings").open && !$("doc-text").disabled, "context.md did not open");
  $("doc-text").value = "We ship on Fridays.";
  $("doc-text").dispatchEvent(new Event("input"));
  $("doc-save").click();
  $("tabs").querySelector("[data-tab=design]").click();
  await wait(() => !$("doc-text").disabled && $("design-list").children.length === 1, "design.md did not open");
  $("design-new").elements.name.value = "Game UI";
  $("design-new").requestSubmit();
  await wait(() => design === "game-ui" && $("doc-text").value.startsWith("# Design: game-ui"), "No second design: " + $("doc-text").value);
  $("tabs").querySelector("[data-tab=context]").click();
  await wait(() => $("doc-text").value === "We ship on Fridays.", "context.md was not saved");
  $("settings-close").click();
  editLook(homeOf(chat()));
  await wait(() => $("look-design").options.length === 2, "The project cannot choose a design");
  $("look-design").value = "game-ui";
  $("look").querySelector("[type=submit]").click();
  await wait(() => chat().design === "game-ui", "The design was not set on the project");

  // Changes and commit (the agent writes the files again)
  type("Write the files again");
  press($("input"), "Enter");
  await approve("Fixture command 101", 0);
  await approve("Fixture command 102", 0);
  await wait(() => !busy(chat()), "The second turn did not finish");
  press(document.body, "d", { ctrlKey: true });
  await wait(() => $("diff-files").querySelectorAll(".file").length === 3, "Changes did not list three files");
  check(!$("commit").hidden && !$("diff-files").textContent.includes("@@") && $("diff-files").textContent.includes("Line 1"), "Changes still show raw Git positions");
  check([...$("diff-files").querySelectorAll(".file-state")].map(n => n.textContent).sort().join() === "Deleted,New", "New and deleted files are not marked");
  check(["added.txt", "main.txt", "removed.txt"].every(name => [...$("diff-files").querySelectorAll(".path")].some(n => n.textContent === name)), "Wrong file names");
  $("commit-text").value = "Keep drafts open";
  $("commit").requestSubmit();
  await wait(() => $("diff-files").textContent.includes("No changes here."), "Commit left changes behind");
  check($("commit").hidden, "Commit is offered without changes");
  press(document.body, "d", { ctrlKey: true });
  check($("diff").hidden, "Ctrl+D did not close the changes");
  // The list of files was first read before the agent added this one.
  type("Read @adde");
  await wait(() => suggestions.some(s => s.file === "added.txt"), "@ did not find a file the agent added");
  type("");
  const remoteImage = inline(el("p"), "![External](https://example.org/test.png)");
  check(!remoteImage.querySelector("img, button"), "External image became active");
  const siblingFile = chat().root.replace(/\/[^/]+$/, "/b/main.txt");
  const externalLink = inline(el("p"), `[main.txt](file://${siblingFile}#L1)`);
  const externalBtn = externalLink.querySelector("button.link");
  check(Boolean(externalBtn), "Absolute file:// link outside project was not clickable");
  externalBtn.click();
  await wait(() => !$("rpanel").hidden && !$("linked-file").hidden &&
    $("linked-content").querySelector("textarea")?.value.includes("Original behavior."), "External file:// link did not open in File panel");
  showPanel(null);
  const artifact = el("div", { className: "agent" });
  $("log").insertBefore(artifact, $("busy"));
  const demo = '```html\n<button onclick="parent.postMessage(42, &quot;*&quot;)">Run</button><script>document.querySelector("button").click()</script>';
  markdown(artifact, demo, true);
  check(!artifact.querySelector(".artifact"), "Partial code ran as an artifact");
  markdown(artifact, demo + "\n```", true);
  check(!artifact.querySelector("iframe"), "Preview started without a click");
  let interacted = false;
  function onPreview(e) {
    if (e.source === artifact.querySelector("iframe")?.contentWindow && e.origin === "null" && e.data === 42) interacted = true;
  }
  window.addEventListener("message", onPreview);
  artifact.querySelector('.artifact-bar [data-mode="preview"]').click();
  await wait(() => interacted, "HTML sandbox did not run");
  const rect = artifact.querySelector("iframe").getBoundingClientRect();
  const logBounds = $("log").getBoundingClientRect();
  check(rect.width > 0 && rect.left >= logBounds.left - 1 && rect.right <= logBounds.right + 1 &&
    !$("side").querySelector(".artifact"), "Mockup appeared outside the chat");
  window.removeEventListener("message", onPreview);
  artifact.querySelector('.artifact-bar [data-mode="raw"]').click();
  check(artifact.querySelector("pre") && !artifact.querySelector("iframe"), "Code did not stop the preview");
  markdown(artifact, "![Preview](preview.png)", true);
  artifact.querySelector(".artifact-bar button").click();
  await wait(() => artifact.querySelector("img")?.naturalWidth, "Inline image did not load");
  artifact.remove();
  const sample = inline(el("p"), "![Preview](preview.png)");
  sample.querySelector("button").click();
  await wait(() => $("file-image").querySelector("img")?.naturalWidth, "Project image did not load");
  check($("file-save").disabled && $("file-body").hidden, "Image was editable");
  const previewUrl = $("file-image").querySelector("img").src;
  $("file-image").querySelector("button").click();
  check(document.querySelector(".image-viewer[open]"), "Image viewer did not open");
  document.querySelector(".image-viewer button").click();
  $("file-filter").value = "ADDE";
  $("file-filter").dispatchEvent(new Event("input"));
  await wait(() => $("file-list").textContent === "added.txt", "The file filter shows " + $("file-list").textContent);
  $("file-list").firstChild.click();
  await wait(() => !$("file-body").disabled && !$("file-body").hidden && $("file-image").hidden, "Text editor did not return");
  $("file-filter").value = "";
  $("file-filter").dispatchEvent(new Event("input"));
  await wait(() => $("file-list").children.length > 1, "Clearing the file filter did not bring the list back");
  $("file-close").click();
  await wait(() => !$("workspace-files").open, "The files did not close");
  files.set(model.selected, [{ name: "preview.png", image: { data_url: previewUrl } }]);
  drawChips();
  await wait(() => $("chips").querySelector("img")?.naturalWidth, "Missing attachment thumbnail");
  $("chips").querySelector(".image-preview").click();
  check(document.querySelector(".image-viewer[open]") && files.get(model.selected).length === 1, "Preview removed attachment");
  document.querySelector(".image-viewer[open] button").click();
  $("chips").querySelector("button:not(.image-preview)").click();
  check($("chips").hidden, "Attachment was not removed");

  // Skills can be hidden and brought back
  $("open-skills").click();
  await wait(() => $("skill-rows").textContent.includes("codex-skill"), "No skill to hide");
  act("skillHide", { data: "/fixture:codex-skill" });
  await wait(() => !$("skill-rows").textContent.includes("codex-skill"), "The skill is still listed");
  $("skills-hidden").click();
  [...$("skill-rows").querySelectorAll(".skill")].find(row => row.textContent.startsWith("fixture:codex-skill")).querySelector(".only").click();
  await wait(() => commands.find(c => c.cmd === "/fixture:codex-skill")?.hidden === false, "The skill did not come back");
  $("skills").close();

  // A long second column must not break the words of the first one
  const page = el("div", { className: "agent", style: "width:30rem;position:fixed;top:0" });
  $("log").append(page);
  markdown(page, "| Tab | What changed |\n|---|---|\n| **Checkpoints** | " + "Files are marked and the commit bar only shows when needed. ".repeat(4) + "|");
  const word = page.querySelector("td strong");
  check(word?.getClientRects().length === 1 && page.querySelector(".table").scrollWidth <= 481, "A table breaks words or grew too wide");
  page.remove();

  // Notes become chats only when ticked
  $("open-notes").click();
  await wait(() => notesChat === a && !$("notes").hidden, "Notes did not open");
  $("notes-text").value = "- [x] done already\n- Say hello";
  $("notes-text").dispatchEvent(new Event("input"));
  $("notes-split").click();
  await wait(() => $("tasklist").open, "No task list");
  check($("task-rows").children.length === 1 && $("task-go").disabled, "Wrong tasks: " + $("task-rows").textContent);
  $("task-rows").querySelector("input").click();
  $("task-go").click();
  await wait(() => model.projects.length === 3 && chat().messages.some(m => m.text === "Say hello"), "The task did not become a chat");
  await approve("Fixture command 101", 0);
  await approve("Fixture command 102", 0);
  await wait(() => !busy(chat()), "The task chat did not finish");
  const taskId = model.selected;
  pin("chat", taskId);
  await wait(() => $("chats").querySelectorAll(".pick")[1]?.dataset.key === taskId, "Pinned task did not move above the first chat");
  pin("chat", taskId);
  await wait(() => !chat().chat_pinned, "Could not unpin task");
  pin("chat", a);
  await wait(() => model.projects[0].chat_pinned && !model.projects[0].project_pinned, "Chat pin changed project pin");
  openSplit(homeOf(chat()));
  check(splitKey === a && $("split-log").textContent.includes("Codex completed."), "Split did not show the other chat");
  $("split-input").value = "Draft in the other pane";
  $("split-input").dispatchEvent(new Event("input"));
  $("swap-chat").click();
  await wait(() => shown === a && splitKey === taskId && $("split-log").textContent.includes("Say hello"), "Split swap failed");
  $("split-input").value = "Follow up in split";
  $("split-form").requestSubmit();
  await wait(() => inbox.some(entry => entry.chat === taskId) && $("split-log").textContent.includes("Follow up in split"), "Second composer missed the task");
  $("open-inbox").click();
  for (const number of [101, 102]) {
    await wait(() => $("inbox").textContent.includes("Fixture command " + number), "Missing background approval");
    $("inbox").querySelector(".decisions button").click();
  }
  await wait(() => !busy(model.projects.find(p => idOf(p) === taskId)) && !inbox.length, "Background decisions did not finish the task");
  check(shown === a && !chat().messages.some(m => m.text === "Follow up in split"), "Approval switched chats or sent to wrong target");
  showPanel("split-chat");
  $("swap-chat").click();
  await wait(() => shown === taskId && $("split-input").value === "Draft in the other pane", "Split draft lost");
  showPanel("board");
  check(!$("board").hidden && $("board-list").textContent.includes("Say hello"), "Missing task board entry");
  check($("board-list").textContent.includes("Done"), "Finished task has no outcome: " + $("board-list").textContent);
  $("board-text").value = "- [ ] First thing\n2. Second thing\n\nFirst thing";
  $("board-text").dispatchEvent(new Event("input"));
  $("board-new").requestSubmit();
  check($("tasklist").open && [...$("task-rows").querySelectorAll("input")].map(n => n.value + n.checked).join() === "First thingtrue,Second thingtrue" && !$("task-go").disabled, "Typed tasks were read wrong: " + $("task-rows").textContent);
  $("tasklist").close();
  check($("board-text").value.includes("Second thing"), "Cancelling lost the typed tasks");
  $("board-text").value = "";
  $("board-text").dispatchEvent(new Event("input"));
  $("board-issues").click();
  await wait(() => $("tasklist").open && $("task-rows").textContent.includes("Drafts vanish"), "Missing GitHub tasks");
  $("tasklist").close();
  $("panel-close").click();
  command("close chat");
  await wait(() => document.querySelector(".ask[open]"), "Close did not ask");
  document.querySelector(".ask [type=submit]").click();
  await wait(() => model.projects.length === 2, "The task chat did not close");
  select(a);
  await wait(() => shown === a, "Could not go back");

  // A nearly empty limit is said before it stops you
  drawLimit({ text: "9% of your Weekly limit is left.", other: "claude" });
  check(!$("limit").hidden && $("limit-switch").textContent === "Switch to Claude Code", "No limit warning");
  $("limit-close").click();
  check($("limit").hidden, "The warning stayed");

  // The working row names the step and never prints tool output
  check(doing({ role: "tool", text: "Read", step: "Reading app.js" }) === "Reading app.js", "The step is not named");
  check(doing({ role: "tool", text: "827:function drawUnder(item) {", step: "" }) === "Thinking", "Tool output reached the working row");

  // What is left of the limit is always in sight
  const agent = chat().provider, reading = gauges.get(agent);
  gauges.set(agent, { left: 9, level: "full", text: "9% left", detail: "Weekly: 9% left" });
  drawGauge(chat());
  check($("gauge").getClientRects().length && $("gauge").innerText.trim() === "9% left" && $("gauge").className === "full", "No usage gauge");
  $("gauge").click();
  check($("usage").open && !$("limits").hidden, "The gauge did not open the limits");
  $("tab-overview").click();
  $("usage-close").click();
  gauges.set(agent, { left: -1 });
  drawGauge(chat());
  check($("gauge").hidden, "The gauge shows a limit nobody reported");
  if (reading) gauges.set(agent, reading); else gauges.delete(agent);
  drawGauge(chat());

  // Another agent brings its own reading, and coming back reads the limits again
  const used = () => 100 - (gauges.get("codex")?.left ?? 100);
  check(chat().provider === "codex" && /^5-hour \d+% left$/.test($("gauge-text").textContent), "The gauge does not name its window: " + $("gauge-text").textContent);
  act("provider", { data: "claude" });
  await wait(() => chat().provider === "claude" && $("gauge").hidden, "Claude Code wears the Codex limit");
  await new Promise(done => setTimeout(done, 15500));
  const before = used();
  act("provider", { data: "codex" });
  await wait(() => chat().provider === "codex" && !$("gauge").hidden && used() > before && $("gauge-text").textContent === `5-hour ${100 - used()}% left`, "Switching agents kept the old limit: " + $("gauge-text").textContent);

  // Sidebar: folding it away is remembered, search opens independently
  $("toggle-side").click();
  await wait(() => model.prefs.sidebar_collapsed && !$("side").offsetWidth, "The sidebar did not fold away");
  press(document.body, "b", { ctrlKey: true });
  await wait(() => !model.prefs.sidebar_collapsed && $("side").offsetWidth, "The sidebar did not come back");
  findFor("open");
  press($("find"), "ArrowDown");
  const selectedCommand = finds[findAt].label;
  const panelHidden = $("rpanel").hidden;
  press($("find"), "b", { ctrlKey: true, shiftKey: true });
  check($("rpanel").hidden === panelHidden, "Panel shortcut escaped the search dialog");
  drawFound([{ id: "late", title: "Open chat" }]);
  check(finds[findAt].label === selectedCommand && $("find").getAttribute("aria-activedescendant") === "f-" + findAt,
    "Late chats moved the keyboard selection");
  press($("find"), "Escape");
  findFor("Keep drafts");
  await wait(() => [...$("found").querySelectorAll("h4")].some(n => n.textContent === "Chats") && $("found-window").open && !$("chats").hidden, "Search did not open its window: " + $("found").textContent);
  press($("find"), "Escape");
  check(!$("found-window").open, "Escape did not leave the search");
  check($("crumb").textContent === "Moonbase" && !$("branch-btn").hidden && !$("head").textContent.includes("uncommitted"), "The title bar is wrong: " + $("head").textContent);

  // The branch under the box
  const menuRow = async (id, label) => { await wait(() => { if (!openMenu) $(id).click(); return openMenu; }, `${id} opened no menu`); const row = [...openMenu.querySelectorAll(".item")].find(n => n.textContent.startsWith(label)); check(row, `No ${label} in ${id}`); row.click(); };
  await menuRow("branch-btn", "New branch");
  await wait(() => document.querySelector(".ask[open] input"), "New branch did not ask");
  document.querySelector(".ask input").value = "smoke-branch";
  document.querySelector(".ask [type=submit]").click();
  await wait(() => $("branch-btn").textContent.startsWith("smoke-branch"), "The branch did not change: " + $("branch-btn").textContent);
  await wait(() => { if (!openMenu) $("env-btn").click(); return openMenu; }, "Environment opened no menu");
  check(openMenu.textContent.includes("Local checkout") && openMenu.textContent.includes("New worktree"), "Environments are missing");
  press(document.body, "Escape");

  // Pull requests
  $("open-pulls").click();
  await wait(() => $("pull-list").querySelector(".number")?.textContent === "#12", "No pull requests: " + $("pull-list").textContent);
  $("pull-list").querySelector(".primary").click();
  check($("input").value.startsWith("Review GitHub pull request #12"), "The pull request is not in the box");
  type("");

  // The side panel and its tabs
  $("toggle-panel").click();
  check(!$("rpanel").hidden, "The side panel did not open");
  const activeTab = () => $("ptabs").querySelector('[aria-selected="true"]');
  press(activeTab(), "End");
  check(!$("points").hidden && activeTab().getAttribute("aria-controls") === "points", "End missed the final panel");
  if (chat().git_points.length) {
    const before = $("input").value, sent = chat().messages.length;
    [...$("points").querySelectorAll("article button")].find(b => b.textContent === "Go back").click();
    check($("input").value.includes(chat().git_points.at(-1).oid) && chat().messages.length === sent, "Going back did not wait in the message box");
    setInput(before);
    activeTab().focus();
  }
  press(activeTab(), "ArrowLeft");
  check(!$("review").hidden, "Panel navigation is out of visual order");
  press(activeTab(), "Home");
  check(!$("diff").hidden, "Home missed Changes");
  $("panel-list").click();
  check(openMenu?.querySelectorAll('[role="option"]').length === panelTabs.length, "Panel picker is incomplete");
  const ctxItem = [...openMenu.querySelectorAll(".item")].find(n => n.querySelector(".label")?.textContent === "Context");
  check(Boolean(ctxItem), "Context missing from panel picker");
  ctxItem.click();
  check(!$("ctx").hidden, "Panel picker failed");
  window.receive({ kind: "contextPreview", key: model.selected, data: "Fixture preview" });
  drawContext();
  check($("context-preview").textContent === "Fixture preview", "Context refresh cleared the preview");
  check($("panel-close").getBoundingClientRect().right <= innerWidth, "Close button clipped");
  for (const tab of ["ctx", "browser", "diff"]) {
    $("ptabs").querySelector(`[data-panel=${tab}]`).click();
    check(!$(tab).hidden && [...$("rpanel").children].filter(n => n.matches("section") && !n.hidden).length === 1, `The ${tab} tab did not open alone`);
  }
  // The browser: a site off the allow list of old, redirects followed in the address bar, and history
  check(webAddress("example.com") === "https://example.com" && webAddress("localhost:5173") === "http://localhost:5173" && webAddress("blood lang").startsWith("https://duckduckgo.com/?q=blood"), "The address bar reads input wrong");
  $("ptabs").querySelector("[data-panel=browser]").click();
  $("url").value = "http://127.0.0.2:8479/start.html";
  $("address").requestSubmit();
  document.activeElement.blur();
  await wait(() => $("url").value.endsWith("/next.html"), "The address bar did not follow the page: " + $("url").value);
  await new Promise(resolve => setTimeout(resolve, 300));
  $("base-shot").click();
  await wait(() => baseline && !$("compare-shot").disabled, "Baseline capture failed " + frameKey + " covered=" + document.querySelector("dialog[open], .menu:popover-open")?.id);
  $("web-back").click();
  await wait(() => $("url").value.endsWith("/start.html"), "Back did nothing: " + $("url").value);
  await new Promise(resolve => setTimeout(resolve, 300));
  $("compare-shot").click();
  await wait(() => $("visual-review").open, "Comparison failed");
  check(parseInt($("visual-result").textContent, 10) > 0 && $("visual-images").querySelector("canvas"), "Diff missed a changed page");
  $("visual-review").close();
  $("web-marks").click();
  openMenu.querySelector(".item").click();
  await wait(() => model.bookmarks.length, "Bookmark missing " + chat().preview_url);
  check(model.bookmarks[0].endsWith("/start.html"), "Wrong bookmark " + model.bookmarks[0]);
  $("panel-close").click();
  type("use the browser");
  press($("input"), "Enter");
  await wait(() => $("log").textContent.includes("AGENT SAW next page"), "The agent could not use the browser: " + $("log").textContent.slice(-300));
  await wait(() => !busy(chat()) && chat().messages.some(m => m.text === "Context compacted."), "Auto-compaction did not finish");
  check(chat().stats.context_used === 2000 && chat().messages.filter(m => m.text === "Compacting context automatically.").length === 1, "Compaction retried or missed fresh usage");
  check(!$("rpanel").hidden && agentPage && $("url").value.endsWith("/next.html"), "Watch did not open");
  $("web-stop").click();
  check(!agentPage && stopped && $("url").value.endsWith("/start.html"), "Stop lost my tab");
  $("web-stop").click();
  $("ptabs").querySelector("[data-panel=ctx]").click();
  check($("ctx").textContent.includes("design.md"), "Context says nothing: " + $("ctx").textContent);
  $("toggle-panel").click();
  check($("rpanel").hidden, "The side panel did not close");

  // A request heard a third time is offered as a skill; a yes only fills the box
  habits.set(a, { count: 3, text: "Fix the sidebar padding", name: "sidebar-padding" });
  drawHabit();
  check(!$("habit").hidden && $("habit").textContent.includes("3 times"), "No skill offer");
  $("habit-yes").click();
  await wait(() => document.querySelector(".ask[open] input")?.value === "sidebar-padding", "The skill name was not asked");
  document.querySelector(".ask [type=submit]").click();
  await wait(() => $("habit").hidden && $("input").value.includes("skills/sidebar-padding/SKILL.md"), "No request for the skill: " + $("input").value);
  type("");

  // Command list
  command("new chat");
  await wait(() => model.projects.length === 3 && chat().parent === a, "The command list did not make a chat");
  $("new-chat").click();
  await new Promise(done => setTimeout(done, 200));
  check(model.projects.length === 3, "A second empty chat was made");
  command("close chat");
  await wait(() => model.projects.length === 2, "The chat did not close");
  select(a);
  await wait(() => shown === a, "Could not go back");

  // Right click, rename in our own dialog (include pointerdown/pointerup as on Linux/macOS)
  const activeRow = $("chats").querySelector(".chat.on");
  activeRow.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 160 }));
  activeRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 160 }));
  activeRow.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 160 }));
  check(openMenu?.matches(":popover-open") && openMenu.textContent.includes("Rename") && openMenu.textContent.includes("Unpin chat"), "Right click did not keep menu open");
  openMenu.querySelector(".item").click();
  await wait(() => document.querySelector(".ask[open] input"), "Rename did not ask");
  document.querySelector(".ask input").value = "Renamed here";
  document.querySelector(".ask [type=submit]").click();
  await wait(() => $("title").textContent === "Renamed here", "The chat was not renamed");

  // Archive and restore a chat via context menu and Archived filter
  const archiveTarget = $("chats").querySelector(".chat.on");
  archiveTarget.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 160 }));
  archiveTarget.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 160 }));
  archiveTarget.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 160 }));
  const archiveItem = [...openMenu.querySelectorAll(".item")].find(n => n.textContent.includes("Archive chat"));
  check(archiveItem, "Archive chat missing from context menu");
  archiveItem.click();
  await wait(() => {
    const p = model.projects.find(x => idOf(x) === a);
    return p?.chat_archived && !p.chat_pinned && model.selected === b;
  }, "Chat was not archived or selection did not switch");
  check(![...$("chats").querySelectorAll(".pick")].some(n => n.dataset.key === a), "Archived chat still shown in All chats");
  $("chat-filter").click();
  [...openMenu.querySelectorAll(".item")].find(n => n.textContent.includes("Archived")).click();
  await wait(() => [...$("chats").querySelectorAll(".pick")].some(n => n.dataset.key === a), "Archived chat not shown under Archived filter");
  const archivedRow = [...$("chats").querySelectorAll(".chat")].find(n => n.querySelector(".pick")?.dataset.key === a);
  archivedRow.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: 40, clientY: 160 }));
  [...openMenu.querySelectorAll(".item")].find(n => n.textContent.includes("Unarchive chat")).click();
  await wait(() => !model.projects.find(p => idOf(p) === a)?.chat_archived, "Chat was not unarchived");
  send("pinChat", { key: a, data: "1" });
  await wait(() => model.projects.find(p => idOf(p) === a)?.chat_pinned, "Could not re-pin chat");
  $("chat-filter").click();
  [...openMenu.querySelectorAll(".item")].find(n => n.textContent.includes("All chats")).click();
  select(a);
  await wait(() => shown === a, "Could not reselect restored chat");

  const scope = $("scope").previousElementSibling;
  check(scope.matches("button.select") && document.querySelectorAll("select:not([hidden])").length === 0, "A native dropdown is left");

  // Terminal
  press(document.body, "`", { ctrlKey: true, code: "Backquote" });
  await wait(() => shells.has(a) && !$("term").hidden, "The terminal did not open");
  await wait(() => shells.get(a).term.cols > 0 && shells.get(a).node.clientWidth > 0, "Terminal did not get a visible size");
  send("terminalInput", { key: a, tab: "1", data: "echo VIEW2_$((40+2))\r" });
  await wait(() => { const lines = shells.get(a).term.buffer.active; for (let i = 0; i < lines.length; i++) if (lines.getLine(i).translateToString().startsWith("VIEW2_42")) return true; return false; }, "The shell did not answer");

  press(document.body, "`", { ctrlKey: true, code: "Backquote" });
  check($("term").hidden, "The terminal did not close");

  // GitHub import: listing only, so the two projects stay the only ones
  openGithub();
  await wait(() => $("repo-list").querySelector(".repo"), "No repositories: " + $("repo-list").textContent);
  check($("repo-list").textContent.includes("fixture/atlas") && $("repo-list").querySelector(".tag")?.textContent === "Private", "Repository row is wrong");
  $("repo-find").value = "nothing like it";
  $("repo-find").dispatchEvent(new Event("input"));
  check(!$("repo-list").querySelector(".repo"), "Repository filter kept a row");
  $("github").querySelector("[data-close]").click();

  // Usage
  command("usage");
  check($("usage").open, "Usage did not open");
  await wait(() => $("tokens").querySelectorAll(".day").length === 7, "Seven days did not show: " + $("tokens").textContent);
  check($("tokens").querySelector("dd").textContent === "1.5K", "Wrong totals: " + $("tokens").textContent);
  await wait(() => $("limits").querySelectorAll(".limit").length > 0 && !$("limits").textContent.includes("checking"), "No limits: " + $("limits").textContent);
  const closeBox = $("usage-close").getBoundingClientRect();
  const closeGlyph = $("usage-close").querySelector("svg").getBoundingClientRect();
  check(Math.abs(closeBox.y + closeBox.height / 2 - closeGlyph.y - closeGlyph.height / 2) < 1, "Usage close icon is off center");
  $("tab-activity").click();
  check($("activity").innerText.includes("800"), "Missing cache reads");
  $("tab-model-usage").click();
  check($("model-usage").innerText.includes("fixture-opus"), "Model breakdown missing");
  $("tab-costs").click();
  const fields = $("costs").querySelectorAll("input");
  for (const [i, price] of [[1, 2], [3, 0.5], [5, 10]]) {
    fields[i].value = price;
    fields[i].dispatchEvent(new Event("input"));
  }
  check($("costs").querySelector("dd")?.textContent === "$0.0058", "Incorrect cost estimate");
  check($("cost-days").querySelectorAll(".day").length === 7, "Daily cost chart missing");
  $("tab-by-project").click();
  check($("by-project").querySelector(".u-rank"), "Project breakdown missing");
  $("tab-limits").click();
  check(!$("limits").hidden && !$("limits").querySelector(".bar b"), "Limits panel or meter failed");
  $("tab-overview").click();
  const root = document.documentElement;
  press($("tab-overview"), "Tab");
  check(root.hasAttribute("data-keys"), "Tab did not turn the focus ring on");
  document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  check(!root.hasAttribute("data-keys"), "A click did not turn the focus ring off");
  $("period").lastElementChild.click();
  await wait(() => $("overview").querySelectorAll(".day").length === 30, "Thirty days did not show: " + $("overview").textContent);
  $("usage-close").click();

  // Settings
  $("open-settings").click();
  check($("settings").open, "Settings did not open");
  await wait(() => !$("update-row").hidden && /^Vell \d+\.\d+\.\d+\S*, installed from \//.test($("update-text").textContent), "Updates are missing from General");
  showTab("providers");
  check($("builtins").querySelectorAll(".binding").length === 3, "Built-in agents missing from Providers");
  showTab("github");
  await wait(() => $("github-state").textContent.includes("fixture-octo"), "GitHub status did not show: " + $("github-state").textContent);
  check($("github-token").type === "password" && !$("github-actions").hidden && !$("github-connect").disabled, "GitHub page is not ready");
  showTab("providers");
  const bindingForm = $("binding");
  check(logoFor("https://api.groq.com/openai/v1") === "groq" && !logoFor("https://notgroq.com/v1"), "Wrong provider logo");
  bindingForm.querySelector('[data-preset="anthropic"]').click();
  check(bindingForm.base_url.value === "https://api.anthropic.com" && bindingForm.agentic.disabled, "Provider preset did not fill the form");
  $("binding-cancel").click();
  check(!bindingForm.base_url.value && !bindingForm.agentic.disabled, "Cancel did not clear the provider form");
  $("settings-find").value = "Auto-compact";
  $("settings-find").dispatchEvent(new Event("input"));
  $("settings-results").querySelector("button").click();
  check(tab === "chat" && document.activeElement === $("s-auto_compact").previousElementSibling, "Setting search did not focus the result");
  for (const [key, value] of [["auto_compact", 0], ["chapter_size", 10], ["chat_width", 60], ["queue_by_default", true]]) {
    const field = $("s-" + key);
    if (value === true) field.checked = true; else field.value = String(value);
    field.dispatchEvent(new Event("change"));
    await wait(() => model.prefs[key] === value, "Preference did not update: " + key);
  }
  $("s-terminal_history").value = "1000";
  $("s-terminal_history").dispatchEvent(new Event("change"));
  await wait(() => shells.get(a).term.options.scrollback === 1000, "Terminal history did not update");
  $("tabs").querySelector("[data-tab=appearance]").click();
  for (const [name, value, seen] of [["accent", "green", () => document.documentElement.dataset.accent === "green"], ["compact", true, () => document.documentElement.hasAttribute("data-compact")]]) {
    const node = $("s-" + name);
    if (value === true) node.checked = true; else node.value = value;
    node.dispatchEvent(new Event("change"));
    await wait(seen, `${name} did not apply`);
  }
  $("s-font_scale").value = "110";
  $("s-font_scale").dispatchEvent(new Event("change"));
  await wait(() => document.documentElement.style.fontSize === "110%", "Text size did not change");
  check(shells.get(a).term.options.fontSize === 15, "Terminal text size stayed behind");
  $("theme-gallery").querySelector('[data-theme="forest"]').click();
  await wait(() => shells.get(a).term.options.theme.background === "#101c19", "Forest preview failed");
  for (const [theme, ground] of [["midnight", "#0e1525"], ["plum", "#1d1523"], ["paper", "#faf6ed"], ["light", "#fcfcfc"], ["dark", "#000"]]) {
    $("s-theme").value = theme;
    $("s-theme").dispatchEvent(new Event("change"));
    await wait(() => shells.get(a).term.options.theme.background === ground, `The ${theme} theme did not arrive`);
  }
  $("settings-close").click();

  // Project library, timeline, branch boundaries and isolated parallel tasks.
  openMemory(homeOf(chat()));
  $("memory-text").value = "fixture memory";
  $("memory-save").click();
  await wait(() => chat().memory === "fixture memory", "Memory not saved");
  openPrompts();
  $("prompt-name").value = "Check";
  $("prompt-body").value = "Review for regressions";
  $("prompt-save").click();
  await wait(() => chat().templates.length === 1, "Template not saved");
  type("");
  openPrompts();
  $("prompt-list").firstChild.click();
  $("prompt-use").click();
  check($("input").value === "Review for regressions", "Template did not insert");
  type("Review for regressions ghp_1234567890123456");
  showPanel("ctx");
  [...$("ctx").querySelectorAll("button")].find(b => b.textContent === "Preview context").click();
  await wait(() => $("context-preview").textContent.includes("fixture memory") && $("context-preview").textContent.includes("Review for regressions"), "Context preview missing draft or memory");
  check($("context-preview").textContent.includes("[REDACTED]") && !$("context-preview").textContent.includes("ghp_"), "Credential exposed in preview");
  type("");
  showPanel("timeline");
  check($("timeline").textContent.includes("Decision") && $("timeline").textContent.includes(" in / "), "Timeline missing decisions or tokens");
  const sourceMessages = chat().messages.length;
  const firstQuestion = chat().messages.findIndex(m => m.role === "you");
  branchButton(chat(), firstQuestion).click();
  $("branch-go").click();
  await wait(() => !!chat().branched_from, "Branch not created");
  check(chat().messages.length === firstQuestion + 1 && !chat().session && homeOf(chat()).messages.length === sourceMessages, "Branch inherited later state or changed original");
  showPanel("timeline");
  await wait(() => $("timeline").querySelector(".branch-tree button:not([aria-current])"), "Branch source missing");
  $("timeline").querySelector(".branch-tree button:not([aria-current])").click();
  await wait(() => shown === a, "Could not return from branch");
  openTaskList(["isolated alpha", "isolated beta"]);
  for (const tick of $("task-rows").querySelectorAll("input")) tick.click();
  check($("task-isolate").checked, "Parallel tasks should default to worktrees");
  $("task-go").click();
  const isolated = () => model.projects.filter(p => p.board_task.startsWith("isolated "));
  await wait(() => isolated().length === 2 && isolated().every(p => p.messages.some(m => m.text === "Workflow verified.") && !busy(p)), "Worktrees or memory did not reach both agents");
  check(new Set(isolated().map(p => p.root)).size === 2 && isolated().every(p => p.root !== a), "Agents share checkout");
  select(a);
  await wait(() => shown === a, "Could not return from worktrees");
  $("panel-close").click();

  showPanel("review");
  $("qa-command").value = "printf fixture-check";
  $("qa-command").dispatchEvent(new Event("input"));
  $("qa-run").click();
  await wait(() => $("qa-status").textContent === "Passed" && $("qa-log").textContent.includes("fixture-check"), "QA command failed");
  for (const button of $("merge-list").querySelectorAll("button")) button.click();
  await wait(() => $("merge-list").textContent.includes("Commit or stash"), "Dirty worktree should block merging");

  await wait(() => $("merge-list").querySelector(".primary"), "Fast-forward missing");
  $("merge-list").querySelector(".primary").click();
  document.querySelector(".ask .primary").click();
  await wait(() => $("merge-list").textContent.includes("Merged by fast-forward"), "Merge failed");
  $("panel-close").click();

  findFor("main.txt");
  await wait(() => finds.some(f => f.kind === "Files"), "Missing unified file result");
  useFound(finds.findIndex(f => f.kind === "Files"));
  await wait(() => !$("file-body").disabled, "Search did not open file");
  $("file-close").click();
  openUsage("live-costs");
  await wait(() => $("live-costs").querySelector("table"), "Missing recent turn costs");
  drawLiveCosts({ prices: [{agent:"codex", model:"demo", input:"1"}], rows: [
    {chat:a, agent:"codex", model:"demo", input:1000000, cached:0, output:0, running:true},
    {chat:a, agent:"codex", model:"unknown", input:123, cached:0, output:0, running:false}
  ]});
  for (const cell of $("live-costs").querySelectorAll("tr > :nth-last-child(-n+3)")) {
    check(getComputedStyle(cell).whiteSpace === "nowrap", "Live values can wrap");
  }
  check($("live-costs").textContent.includes("$1.00") && $("live-costs").textContent.includes("Unpriced tokens123"), "Live pricing failed");
  $("usage-close").click();
  const priorAgent = chat().provider, priorRoot = chat().root;
  openHandoff();
  $("handoff-targets").querySelector("button").click();
  await wait(() => shown !== a && $("input").value.includes("Next step:"), "Missing handoff draft");
  check(!busy(chat()) && !chat().session && chat().provider !== priorAgent && chat().root === priorRoot && chat().branch_source === a, "Wrong handoff target");
  select(a);
  await wait(() => shown === a, "Could not return from handoff");

  // Swarm: nothing starts before Start, a failed or finished agent is named as such, clearing keeps the other chats
  const chatsBefore = model.projects.length;
  showPanel("swarm");
  await wait(() => $("swarm-start")?.textContent === "Start 3 agents", "No team is picked: " + $("swarm").textContent);
  $("rpanel").style.flexBasis = "380px";
  const tabIn = () => { const tab = $("panel-tab-swarm").getBoundingClientRect(), strip = $("ptabs").getBoundingClientRect(); return strip.width < 380 && tab.left >= strip.left && tab.right <= strip.right + 1 && getComputedStyle($("panel-tab-swarm")).visibility === "visible"; };
  await wait(tabIn, "A narrow panel hides its open tab");
  $("rpanel").style.flexBasis = "";
  $("swarm").querySelector("[data-squad=audit]").click();
  check($("swarm").querySelector("[data-squad=audit]").getAttribute("aria-pressed") === "true" && model.projects.length === chatsBefore, "Picking a team started it");
  $("swarm").querySelector(".swarm-role input[value=perf]").click();
  check($("swarm-start").textContent === "Start 2 agents" && !$("swarm").querySelector("[data-squad][aria-pressed=true]"), "An agent could not be left out");
  $("swarm-task").value = "Look over the drafts"; $("swarm-task").dispatchEvent(new Event("input"));
  $("swarm-start").click();
  const swarmed = () => swarmChatsFor(chat());
  await wait(() => swarmed().length === 2 && $("swarm").querySelectorAll(".swarm-card.input").length === 2, "The agents do not ask: " + $("swarm").textContent);
  check(shown === a && !$("swarm-start"), "The swarm took over the chat");
  check(swarmed().every(p => p.messages.some(m => m.role === "you" && m.text.includes("Look over the drafts"))), "The task got lost: " + JSON.stringify(swarmed().map(p => p.messages)));
  $("swarm").querySelector(".swarm-card .primary").click();
  await wait(() => shown !== a && $("approval").querySelector("div button"), "Review did not open the approval");
  await approve("Fixture command 101", 0);
  await approve("Fixture command 102", 0);
  await wait(() => $("swarm").querySelector(".swarm-card.done"), "The agent did not finish: " + $("swarm").textContent);
  select(a);
  await wait(() => shown === a, "Could not leave the swarm chat");
  $("swarm").querySelector("[data-swarm=stop-all]").click();
  await wait(() => $("swarm").querySelector(".swarm-card.stopped") && $("swarm").textContent.includes("1 of 2 finished"), "A stopped agent counts as finished: " + $("swarm").textContent);
  $("swarm").querySelector("[data-swarm=clear]").click();
  await wait(() => !swarmed().length && $("swarm-start") && !$("swarm-task").value, "The swarm did not clear");
  $("panel-close").click();

  // Question picker + /settled slash command + keyboard zoom on Linux
  chat().pending_question = {
    title: "Which approach should we take?",
    options: [
      { label: "Minimal dock bar", detail: "Compact single-row picker" },
      { label: "Stacked cards", detail: "Roomy descriptions per idea" }
    ]
  };
  drawState();
  check(!$("question").hidden && $("question").querySelectorAll(".q-opt").length === 2, "Question picker did not render");
  check($("question").querySelector(".q-title").textContent === "Which approach should we take?", "Wrong question title");
  $("question").querySelector(".only").click();
  await wait(() => $("question").hidden && !(chat().pending_question?.options?.length), "Question picker did not dismiss");
  type("/settled");
  submit();
  await wait(() => model.projects.find(p => idOf(p) === a)?.chat_archived && $("input").value === "", "/settled did not archive chat");
  archiveChat(model.projects.find(p => idOf(p) === a), "restore");
  await wait(() => !model.projects.find(p => idOf(p) === a)?.chat_archived, "Chat did not restore after /settled");
  select(a);
  await wait(() => shown === a, "Could not reselect chat after /settled restore");
  pin("chat", a);
  await wait(() => model.projects.find(p => idOf(p) === a)?.chat_pinned, "Chat did not re-pin after /settled");
  const scaleBefore = Number(model.prefs.font_scale || 100);
  press(document.body, "=", { ctrlKey: true });
  await wait(() => Number(model.prefs.font_scale) > scaleBefore, "Ctrl+= did not zoom in");
  press(document.body, "-", { ctrlKey: true });
  await wait(() => Number(model.prefs.font_scale) === scaleBefore, "Ctrl+- did not zoom back");

  // Markdown stays text
  const box = el("div");
  markdown(box, "# T\n\n- a\n- **b**\n\n| x | y |\n|---|---|\n| 1 | `2` |\n\n```js\nconst a = 1;\n```\n<img src=x onerror=alert(1)>");
  check(box.querySelectorAll("li").length === 2 && box.querySelectorAll("td").length === 2 && box.querySelector(".code") && !box.querySelector("img"), "Markdown is wrong");
  const parsed = filesOf("diff --git a/q.sql b/q.sql\n--- a/q.sql\n+++ b/q.sql\n@@ -1,2 +1,2 @@\n--- old\n+++ new\n x\n--- n.txt (before)\n+++ n.txt (after)\n@@ line 1 @@\n+hi\n");
  check(parsed.length === 2 && parsed[0].add === 1 && parsed[0].del === 1 && parsed[1].path === "n.txt", "Diff parsing is wrong: " + JSON.stringify(parsed));

  check(!faults.length, faults.join("; "));
  // An unsent draft has to reach the engine; the script reads it back from the saved state.
  $("input").value = "unsent draft"; saveDraft();
  send("testResult", { data: "VIEW2_OK" });
  send("quit");
}
smoke().catch(error => { send("testResult", { data: "FAIL: " + error.message + " " + faults.join("; ") }); send("quit"); });
