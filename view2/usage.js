"use strict";

// Usage in View2. Daily counts are unrounded, including cache reads within input.
const { openUsage, drawUsage, drawLiveCosts } = (() => {
  const tabs = { overview: "Overview", activity: "Tokens", "model-usage": "Models", "by-project": "Projects", costs: "Costs", "live-costs": "Live", limits: "Limits" };
  const names = ["New input", "Cached input", "Output"];
  const colors = ["var(--accent)", "var(--violet)", "var(--green)"];
  // Prices are kept by the engine. Typed counts only last until the app closes.
  const rates = new Map(), listed = new Map(), typed = new Map(), saving = new Map();
  // A typed price wins; with all three blank the list price applies again.
  const rateOf = id => (rates.get(id)?.some(Boolean) ? rates.get(id) : listed.get(id)) || ["","",""];
  // As billed: cache writes add their surcharge to new input.
  const billed = row => counts(row).map((n, i) => i ? n : n + (row.extra || 0));
  let drawCosts = () => {};
  let active = "overview", period = 7, lastPage, selectedModel = "";
  const number = n => n.toLocaleString("en-US");
  const percent = (n, total) => total ? (100 * n / total).toFixed(1) + "%" : "—";
  const money = n => n > 0 && n < .0001 ? "<$0.0001" : n.toLocaleString("en-US", {
    style: "currency", currency: "USD", maximumFractionDigits: n < 1 ? 4 : 2
  });
  const note = text => el("p", { className: "u-note", textContent: text });
  const title = text => el("h3", { textContent: text });
  const stats = items => el("dl", {}, ...items.map(([label, value, detail]) =>
    el("div", {}, el("dt", { textContent: label }), el("dd", { textContent: value, title: detail || value }))));
  const sum = values => values.reduce((a, b) => a + b, 0);
  const counts = row => [row.input - Math.min(row.input, row.cached), Math.min(row.input, row.cached), row.output];
  const key = row => JSON.stringify([row.agent, row.model]);
  const modelName = row => row.model || "Unknown";
  const dot = color => {
    const node = el("i", { className: "dot" });
    node.style.background = color;
    return node;
  };
  function breakdown(values, format) {
    const total = sum(values);
    let angle = 0;
    const stops = values.map((value, i) => {
      const start = angle;
      angle += total ? value / total * 360 : 0;
      return colors[i] + " " + start + "deg " + angle + "deg";
    });
    const ring = el("div", { className: "u-ring", ariaHidden: "true" });
    if (total) ring.style.background = "conic-gradient(" + stops.join(",") + ")";
    return el("div", { className: "u-mix" }, ring, el("div", {}, ...values.map((value, i) =>
      el("div", { className: "u-split" }, el("span", {}, dot(colors[i]), names[i]),
        el("strong", { textContent: format(value) }), el("small", { textContent: percent(value, total) })))));
  }

  let liveTimer;
  const liveModels = new Map();
  $("usage").addEventListener("close", () => clearInterval(liveTimer));
  function drawLiveCosts(page) {
    if (active !== "live-costs" || !$("usage").open) return;
    for (const p of page.prices) listed.set(key(p), [p.input, p.cached, p.output]);
    for (const r of page.rates || []) if (!rates.has(r.key)) rates.set(r.key, [r.input, r.cached, r.output]);
    const chats = new Map(model.projects.map(item => [idOf(item), item]));
    let total = 0, missing = 0, running = 0;
    const rows = page.rows.sort((a,b) => b.running - a.running || b.finished - a.finished).map(row => {
      const item = chats.get(row.chat);
      liveModels.set(key(row), { agent: row.agent, model: row.model, values: [0,0,0], extra: 0 });
      const amount = costOf(row), tokens = row.input + row.output;
      if (row.running) running++;
      if (Number.isFinite(amount)) total += amount;
      else missing += tokens;
      return [item ? projectName(item) + " · " + nameOf(item) : row.chat,
        agentName(row.agent) + " · " + modelName(row), row.running ? "Running" : "Finished",
        (row.estimated ? "≈ " : "") + number(tokens), Number.isFinite(amount) ? money(amount) : "Unpriced"];
    });
    $("live-costs").replaceChildren(stats([["Running", String(running)], ["Estimated cost", money(total)], ["Unpriced tokens", number(missing)]]),
      note("Only priced turns count toward the estimate. Adjust rates in Costs. ≈ indicates estimated tokens."),
      rows.length ? table(["Project · Chat", "Agent · Model", "State", "Tokens", "Estimate"], rows) : note("No turns yet."));
  }
  function show(id) {
    clearInterval(liveTimer);
    const live = id === "live-costs";
    if (live) {
      act("liveCosts");
      liveTimer = setInterval(() => act("liveCosts"), 3000);
    }
    if (id === "costs" && liveModels.size) request();
    active = id;
    for (const tab of $("usage-nav").children) {
      const selected = tab.dataset.pageId === id;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      $(tab.dataset.pageId).hidden = !selected;
    }
    $("tokens").scrollTop = 0;
    $("period").hidden = live || id === "limits";
    $("usage-export").hidden = live || id === "limits";
    $("usage-source").textContent = live ? "Open chats · Active and up to 40 recent turns per chat · Updates every 3 seconds" : id === "limits" ? "Current provider reports. You are warned when a window drops under 10%."
      : id === "costs" ? "Estimates at API list prices, not your bill. Prices you change are saved on this computer."
      : "Local Claude Code and Codex logs · All projects · Includes today";
  }
  for (const [id,label] of Object.entries(tabs)) {
    const button = el("button", { id: "tab-" + id, role: "tab", type: "button", textContent: label, onclick: () => { show(id); button.focus({preventScroll:true}); } });
    button.dataset.pageId = id;
    button.setAttribute("aria-controls", id);
    $(id).setAttribute("role", "tabpanel");
    $(id).setAttribute("aria-labelledby", button.id);
    $(id).tabIndex = 0;
    $("usage-nav").append(button);
  }
  $("usage-nav").onkeydown = event => {
    const ids = Object.keys(tabs);
    const index = ids.indexOf(active);
    const to = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: ids.length - 1 }[event.key];
    if (to == null) return;
    event.preventDefault();
    show(ids[(to + ids.length) % ids.length]);
    $("tab-" + active).focus({preventScroll:true});
  };
  function request(refresh = false) {
    for (const b of $("period").children) b.setAttribute("aria-pressed", String(+b.dataset.days === period));
    send("usagePage", { days: period, refresh });
  }
  for (const b of $("period").children) b.onclick = () => { period = +b.dataset.days; request(); };
  $("usage-close").onclick = () => $("usage").close();
  $("usage-refresh").onclick = () => request(true);
  $("usage-export").onclick = () => send("usageExport");
  function openUsage(page) {
    show(Object.hasOwn(tabs, page) ? page : active);
    if (!$("usage").open) $("usage").showModal();
    $("tab-" + active).focus({preventScroll:true});
    request();
  }

  function limits(accounts) {
    $("limits").replaceChildren(...accounts.map(account => el("section", {},
      el("h3", {}, agentName(account.agent), el("small", { textContent: [account.plan, account.note].filter(Boolean).join(" · ") })),
      ...account.limits.map(limit => {
        const bar = el("div", { className: limit.left <= 10 ? "bar low" : "bar" }, el("i"));
        bar.firstChild.style.width = limit.left + "%";
        const detail = [limit.resets, limit.time_left >= 0 ? limit.time_left + "% of time left" : ""].filter(Boolean);
        return el("div", { className: "limit" }, el("span", { textContent: limit.label }), bar,
          el("strong", { textContent: limit.left + "% left" }),
          el("small", { textContent: detail.join(" · ") }));
      }))));
    if (!accounts.length) $("limits").append(note("No provider limits reported. Refresh after signing in to a provider."));
  }

  function daily(page, totals) {
    const peak = Math.max(...totals);
    const axis = el("span", { className: "said" });
    const bars = page.bars.map((bar,i) => {
      const text = bar.label + " · " + number(totals[i]) + " tokens";
      const day = el("div", { className: "day", role: "listitem", tabIndex: 0, ariaLabel: text, title: text });
      for (const part of bar.parts) {
        const n = sum(bar.rows.filter(r => r.agent === part.agent).map(r => r.input + r.output));
        const column = el("i", { className: part.agent });
        column.style.height = (peak ? 100 * n / peak : 0) + "%";
        day.append(column);
      }
      day.onmouseenter = day.onfocus = () => { axis.textContent = text; };
      return day;
    });
    axis.textContent = "Peak · " + number(peak);
    return [title("Daily tokens"), el("div", { className: "days", role: "list", ariaLabel: "Tokens per day" }, ...bars),
      el("p", { className: "axis" }, page.bars[0].label, axis, "Today"),
      el("ul", { className: "legend" }, ...page.agents.map(row => el("li", {},
        el("i", { className: "dot " + row.agent }), agentName(row.agent), el("small", { textContent: row.tokens + " · " + row.share + "%" }))))];
  }

  function table(headers, rows) {
    return el("table", {}, el("thead", {}, el("tr", {}, ...headers.map(textContent => el("th", { textContent })))),
      el("tbody", {}, ...rows.map(cells => el("tr", {}, ...cells.map(value => el("td", {}, value))))));
  }
  function modelsReport(models,total) {
    $("model-usage").replaceChildren(title("Token share by model"), ...models.map(model => {
      const n = sum(model.values);
      const bar = el("div", { className: "bar" }, el("i", { className: model.agent }));
      bar.firstChild.style.width = (total ? n / total * 100 : 0) + "%";
      return el("div", { className: "u-rank" }, el("div", { className: "u-split" },
        el("span", {}, modelName(model), el("small", { textContent: " · " + agentName(model.agent) })),
        el("strong", { textContent: number(n) }), el("small", { textContent: percent(n,total) })), bar);
    }), title("Token breakdown"), table(["Model", ...names], models.map(m => [modelName(m), ...m.values.map(number)])));
  }

  /* What tokens cost at a model's prices; NaN while a used category has no usable price. */
  const price = (tokens, rate) => tokens.map((n, i) => {
    if (n === 0) return 0;
    const each = rate?.[i] ? Number(rate[i]) : NaN;
    return Number.isFinite(each) && each >= 0 ? n / 1e6 * each : NaN;
  });

  function savePrices(id, values) {
    rates.set(id, values);
    clearTimeout(saving.get(id));
    saving.set(id, setTimeout(() => send("usageRate", { model: id, input: values[0], cached: values[1], output: values[2] }), 400));
  }

  const costOf = row => sum(price(billed(row), rateOf(key(row))));

  function estimate(bars) {
    let unpriced = 0, priced = 0;
    const models = new Map();
    const costs = bars.map(bar => sum(bar.rows.map(row => {
      const amount = costOf(row), tokens = row.input + row.output;
      const model = models.get(key(row)) || { row, tokens: 0, cost: 0 };
      models.set(key(row), model);
      model.tokens += tokens;
      model.cost += amount;
      if (!Number.isFinite(amount)) { unpriced += tokens; return 0; }
      priced += tokens;
      return amount;
    })));
    if (!priced) return [title("Estimated cost"), note("No price is known for these models. Enter one below.")];
    const total = sum(costs), peak = Math.max(...costs);
    const known = [...models].sort((a,b) => (b[1].cost || 0) - (a[1].cost || 0));
    const days = bars.map((bar, i) => {
      const text = bar.label + " · " + money(costs[i]);
      const column = el("i", { className: "cost" });
      column.style.height = (peak ? 100 * costs[i] / peak : 0) + "%";
      return el("div", { className: "day", role: "listitem", tabIndex: 0, ariaLabel: text, title: text }, column);
    });
    return [title("Estimated cost"),
      stats([[period + " days", money(total)], ["Daily average", money(total / period)], ["Today", money(costs.at(-1))]]),
      title("Daily cost"),
      el("div", { className: "days", role: "list", ariaLabel: "Cost per day" }, ...days),
      el("p", { className: "axis" }, bars[0].label, el("span", { textContent: "Peak · " + money(peak) }), "Today"),
      table(["Model", "Tokens", "In / cached / out per 1M", "Cost"], known.map(([id, m]) => [
        agentName(m.row.agent) + " · " + modelName(m.row), number(m.tokens),
        Number.isFinite(m.cost) ? rateOf(id).map(v => v ? "$" + v : "—").join(" / ") : "No price",
        Number.isFinite(m.cost) ? money(m.cost) : "—"])),
      ...(unpriced ? [note(number(unpriced) + " tokens from models without prices are not included.")] : [])];
  }

  function calculator(models, bars) {
    const ids = new Set(models.map(key));
    models = models.concat([...liveModels.values()].filter(m => !ids.has(key(m))));
    const select = el("select", { ariaLabel: "Model for cost estimate" });
    for (const m of models) select.add(new Option(agentName(m.agent) + " · " + modelName(m),key(m)));
    select.add(new Option("Custom scenario","custom"));
    if (![...select.options].some(o => o.value === selectedModel)) selectedModel = select.options[0].value;
    select.value = selectedModel;
    const form = el("div", { className: "u-form" });
    const result = el("div", { className: "u-result", ariaLive: "polite" });
    const chart = el("div", { id: "cost-days" });
    const picker = el("div", {}, select);
    dropdown(select);
    drawCosts = () => chart.replaceChildren(...(bars.length ? estimate(bars) : []));
    function populate() {
      selectedModel = select.value;
      const model = models.find(m => key(m) === selectedModel);
      const values = model?.values || [0,0,0];
      const saved = rateOf(selectedModel);
      const field = (label,value,step,oninput) => el("input", { type:"number", min:"0", step, value:String(value),
        ariaLabel:label, placeholder:"—", oninput });
      const tokens = names.map((name,i) => field(name + " tokens",typed.get(selectedModel)?.[i] ?? values[i],"1",
        () => { typed.set(selectedModel,tokens.map(t => t.value)); calculate(); }));
      const prices = names.map((name,i) => field(name + " USD per million",saved[i],"any",
        () => { savePrices(selectedModel,prices.map(p => p.value)); calculate(); drawCosts(); }));
      const parts = names.map(() => el("span", { className:"u-part" }));
      function calculate() {
        const quantities = tokens.map(t => Number.isSafeInteger(t.valueAsNumber) && t.validity.valid ? t.valueAsNumber : NaN);
        // Cache-write surcharges are price adjustments, not additional tokens.
        const billable = quantities.slice();
        if (model && quantities[0] === values[0]) billable[0] += model.extra;
        const amounts = price(billable, prices.map(p => p.validity.valid ? p.value : ""));
        amounts.forEach((v,i) => { parts[i].textContent = Number.isFinite(v) ? money(v) : "—"; });
        const total = sum(amounts);
        const changed = tokens.some((t,i) => t.valueAsNumber !== values[i]);
        if (!Number.isFinite(total)) {
          result.replaceChildren(note("Enter nonnegative token counts and a price for each used category. Use 0 for free tokens."));
          return;
        }
        result.replaceChildren(stats([[changed || !model ? "Scenario" : period + "-day estimate", money(total)],
          ["Total tokens",number(sum(quantities))]]), breakdown(amounts,money));
      }
      const reset = el("button", { type:"button",className:"outline",textContent:model ? "Restore log counts" : "Clear counts",
        onclick:() => { typed.delete(selectedModel); tokens.forEach((t,i) => { t.value = String(values[i]); }); calculate(); } });
      form.replaceChildren(...["Category","Tokens","USD / 1M","Estimate"].map(textContent => el("small",{textContent})),
        ...names.flatMap((name,i) => [el("span",{},dot(colors[i]),name),tokens[i],prices[i],parts[i]]));
      $("costs").replaceChildren(chart,title("Change a price or try a scenario"),picker,
        note("Prices are per million tokens. Logged input costs include cache-write surcharges. Changing the new input count removes that surcharge. Long-context and fast-mode rates, and subscription fees, are not counted."),
        form,reset,result);
      calculate();
    }
    select.onchange = populate;
    populate();
    drawCosts();
  }

  function projectsReport(rows, total) {
    const projects = new Map();
    for (const row of rows) {
      const found = projects.get(row.project) || { tokens: 0, agents: new Map() };
      const n = row.input + row.output;
      found.tokens += n;
      found.agents.set(row.agent, (found.agents.get(row.agent) || 0) + n);
      projects.set(row.project, found);
    }
    $("by-project").replaceChildren(title("Tokens by project"), ...[...projects].sort((a,b) => b[1].tokens - a[1].tokens).map(([path, project]) => {
      const bar = el("div", { className: "bar u-stack" }, ...[...project.agents].map(([agent, n]) => {
        const part = el("i", { className: agent });
        part.style.width = (total ? n / total * 100 : 0) + "%";
        return part;
      }));
      return el("div", { className: "u-rank", title: path }, el("div", { className: "u-split" },
        el("span", {}, path.split("/").filter(Boolean).at(-1) || "Unknown folder", el("small", { textContent: " · " + [...project.agents.keys()].map(agentName).join(", ") })),
        el("strong", { textContent: number(project.tokens) }), el("small", { textContent: percent(project.tokens,total) })), bar);
    }));
  }

  function drawUsage(page) {
    for (const p of page.prices || []) listed.set(key(p), [p.input, p.cached, p.output]);
    for (const rate of page.rates || []) if (!rates.has(rate.key)) rates.set(rate.key, [rate.input, rate.cached, rate.output]);
    if (page.days !== period) return;
    limits(page.accounts);
    $("usage-refresh").disabled = page.loading;
    if (page.loading && lastPage?.days === period && lastPage.bars.length) return;
    // Quota updates arrive separately. Keep the calculator intact when only a limit changes.
    const fingerprint = liveModels.size + JSON.stringify([page.days,page.failed,page.loading,page.bars]);
    if (lastPage?.fingerprint === fingerprint) return;
    lastPage = { ...page, fingerprint };
    const rows = page.bars.flatMap(b => b.rows);
    const groups = new Map();
    for (const row of rows) {
      const id = key(row);
      if (!groups.has(id)) groups.set(id,{agent:row.agent,model:row.model,values:[0,0,0]});
      counts(row).forEach((n,i) => { groups.get(id).values[i] += n; });
      groups.get(id).extra = (groups.get(id).extra || 0) + (row.extra || 0);
    }
    const models = [...groups.values()].sort((a,b) => sum(b.values) - sum(a.values));
    if (page.failed || !rows.length) {
      const message = page.failed ? "Could not read the logs. Try refreshing." : page.loading ? "Reading local logs…" : "No tokens recorded in this period.";
      for (const id of ["overview","activity","model-usage","by-project"]) $(id).replaceChildren(note(message));
      if (page.loading) $("costs").replaceChildren(note(message));
      else calculator([], []);
      return;
    }
    const mix = names.map((_,i) => sum(models.map(m => m.values[i])));
    const total = sum(mix);
    const totals = page.bars.map(bar => sum(bar.rows.map(r => r.input + r.output)));
    const activeDays = totals.filter(Boolean).length;
    $("overview").replaceChildren(stats(page.figures.map((f,i) => [f.label, f.value,number([total,...mix][i])])),
      ...daily(page,totals), stats([["Active days",activeDays + " / " + period],["Daily average",number(Math.round(total / period))],
      ["Cache read share",percent(mix[1],mix[0]+mix[1])],["Models",String(models.length)]]));
    $("activity").replaceChildren(title("Token mix"), breakdown(mix,number), title("Daily totals"),
      table(["Day", ...names],page.bars.map(bar => [bar.label,...names.map((_,i) => number(sum(bar.rows.map(r => counts(r)[i]))))]).reverse()));
    modelsReport(models,total);
    projectsReport(rows,total);
    // A refresh can land while a price is typed or the model list is open; leave the form alone then.
    const busy = $("costs").querySelector("[data-open]") || $("costs").contains(document.activeElement) && document.activeElement.matches("input");
    if (!busy) calculator(models, page.bars);
  }
  show(active);
  return { openUsage, drawUsage, drawLiveCosts };
})();
