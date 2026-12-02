(() => {
  "use strict";
  // One page: the landing is chapter 0, and scrolling drives the explorer's own graph through the tour's chapters.
  // Every number on a caption comes from the trained run on screen (facts()) or from the recorded tables of the tour
  // (PG_DATA.s2). Nothing here retrains, retrieves or recomputes a score.

  const stage = window.SECOND_HOP_STAGE;
  if (!stage) return;
  const { trainedUI: T, scene } = stage;
  const families = window.SECOND_HOP_LINKS.families;
  const S2 = window.PG_DATA?.s2;
  const by = id => document.getElementById(id);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const wide = matchMedia("(min-width: 1000px)");
  const num = new Intl.NumberFormat("en-US").format;
  const TOUR = new Set(["blood-street", "saw-thanda", "icc-knockout", "the-newcomers", "erik-hort", "southeast-library"]);

  const storyEl = by("story"), stageEl = by("pipeline"), track = by("story-track"), body = by("stage-body"), card = by("beat-card"), chart = by("beat-chart");
  const drawer = by("drawer"), drawerToggle = by("drawer-toggle");
  const textBox = by("beat-text");

  // The site header stays; the pinned stage sits right under it.
  const header = document.querySelector(".site-header");
  function measureHeader() {
    const px = header && getComputedStyle(header).position === "sticky" ? Math.round(header.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty("--hdr", px + "px");
  }
  measureHeader();
  addEventListener("resize", measureHeader);

  // ---------- small helpers
  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const noun = f => f.entity ? "answers" : "supporting passages";
  const kindName = kind => (families[kind]?.label ?? "link").toLowerCase();
  const withArticle = word => (/^[aeiou]/i.test(word) ? "an " : "a ") + word;
  const rankText = value => value ? "#" + num(value) : "";
  const parse = value => parseFloat(String(value).replace(/,/g, ""));
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const delay = ms => (motion.matches ? Math.min(ms, 60) : ms);

  // The tour moves the explorer's run steps itself; those moves must not rewrite the address into a #run-* deep link (a
  // reload would then jump to the stage). A step the visitor takes by hand on the stage still does, and stays shareable.
  let byHand = false;
  const nativeReplace = history.replaceState.bind(history);
  history.replaceState = (state, title, url) => {
    if (!byHand && url != null) url = String(url).replace(/#run-\w+$/, "");   // the app passes a URL object
    return nativeReplace(state, title, url);
  };
  function hand(event) {
    const el = event.target;
    if (!(el instanceof Element) || !el.closest("#pipeline") || el.closest("#beat-card, #beat-chart")) return;
    byHand = true;
    setTimeout(() => { byHand = false; }, 0);
  }
  document.addEventListener("click", hand, true);
  document.addEventListener("keydown", hand, true);

  let facts = null, cur = -1, token = 0, timers = [], free = false, engaged = false, locked = false;
  const later = (ms, fn) => { const mine = token; timers.push(setTimeout(() => { if (mine === token) fn(); }, delay(ms))); };
  const clearTimers = () => { for (const id of timers) clearTimeout(id); timers = []; if (rafId) cancelAnimationFrame(rafId); rafId = 0; };
  let rafId = 0;

  function tourSlug() { return facts && TOUR.has(facts.id) ? "?q=" + facts.id : ""; }
  // The meaning search's own rank in the whole corpus (the recorded `dense` column; 0 = not in its list of 1,000).
  const place = entry => entry?.dense || Infinity;
  function farthest(f) {   // the answer passage the search only reaches through a link: not a seed, and the lowest in the meaning search
    const via = f.gold.filter(g => g.via && !g.seed && g.inPool);
    return via.sort((a, b) => place(b) - place(a))[0] ?? null;
  }
  function lookup(f, id) { return f.gold.find(g => g.id === id) ?? f.seedList.find(s => s.id === id) ?? null; }
  function lookupNote(f, entry) {   // what the page may say about where one passage stood before any link was followed
    if (!entry) return "";
    if (f.seedList.some(s => s.id === entry.id)) return "search seed";
    return entry.dense ? "meaning search " + rankText(entry.dense) : "not in the search lists";
  }

  // ---------- the drawer (the explorer's old side panel) and what the page lays over the graph
  function setInsets() {
    const field = by("scene-field");
    if (!field || !field.offsetWidth) return;
    const next = { left: 0, right: 0, top: 0, bottom: 0 };
    const view = body.dataset.view;
    const cardOn = !card.hidden;
    if (wide.matches) {
      if (cardOn) next.left = card.offsetWidth + 26;
      if (body.classList.contains("drawer-open")) next.right = drawer.offsetWidth + 22;
      else if (!chart.hidden && view === "side") next.right = chart.offsetWidth + 26;
    } else if (!body.classList.contains("drawer-open")) {   // a phone: the card is a sheet along the bottom, a chart one along the top
      if (cardOn) next.bottom = Math.min(card.offsetHeight + 10, field.offsetHeight * .44);
      if (!chart.hidden && view === "side") next.top = Math.min(chart.offsetHeight + 10, field.offsetHeight * .46);
    }
    scene.setInsets(next);
  }
  let fitTimer = 0;
  function refit(animated = true) {
    clearTimeout(fitTimer);
    fitTimer = setTimeout(() => { setInsets(); scene.fit(animated && !motion.matches); }, 40);
  }
  function openDrawer(open, quiet = false) {
    const was = body.classList.contains("drawer-open");
    body.classList.toggle("drawer-open", open);
    drawerToggle.setAttribute("aria-pressed", String(open));
    drawer.inert = !open;
    if (was !== open && !quiet) refit();
    else setInsets();
  }
  drawerToggle.addEventListener("click", () => openDrawer(!body.classList.contains("drawer-open")));
  by("drawer-close").addEventListener("click", () => { openDrawer(false); drawerToggle.focus({ preventScroll: true }); });
  drawer.addEventListener("keydown", event => { if (event.key === "Escape") { openDrawer(false); drawerToggle.focus({ preventScroll: true }); } });
  document.addEventListener("secondhop:pick", () => { if (body.dataset.view !== "chart" && !body.classList.contains("drawer-open")) openDrawer(true); });
  by("lab-route").addEventListener("click", event => {
    if (event.target.closest("[data-trained-step]")) { if (cur >= 0 && !free) openDrawer(true); }
  });
  by("graph-open-passage").addEventListener("click", () => openDrawer(true));
  openDrawer(false, true);

  // ---------- the chapters
  const BEATS = [
    { id: "thread", name: "Follow the thread", page: "thread", view: "graph", enter: enterThread },
    { id: "haystack", name: "Shrink the haystack", page: "haystack", view: "graph", enter: enterHaystack },
    { id: "rankers", name: "Meet the rankers", page: "rankers", view: "side", enter: enterRankers },
    { id: "swap", name: "Swap the links", page: "swap", view: "side", enter: enterSwap },
    { id: "race", name: "The race", page: "race", view: "chart", enter: enterRace },
    { id: "board", name: "The leaderboard", page: "leaderboard", view: "chart", enter: enterBoard },
    { id: "yours", name: "Now it’s yours", page: "about", view: "graph", enter: enterYours },
  ];
  storyEl.style.setProperty("--beats", String(BEATS.length));
  by("beat-of").textContent = " / 0" + BEATS.length;
  const dots = by("beat-dots");
  BEATS.forEach((beat, i) => {
    const item = h("li");
    const button = h("button");
    button.type = "button";
    button.setAttribute("aria-label", "Chapter " + (i + 1) + ": " + beat.name);
    button.addEventListener("click", () => goto(i));
    item.append(button);
    dots.append(item);
  });

  function say(text) { textBox.textContent = text; }
  function setView(view) {
    body.dataset.view = view;
    chart.hidden = view !== "side" && view !== "chart";
    if (chart.hidden) chart.replaceChildren();
  }
  function allLinks() { if (facts) T.setLinks(facts.families); }

  function enterThread(f) {
    setView("graph");
    allLinks();
    openDrawer(false, true);
    T.go(0);
    const far = farthest(f);
    say(f.seeds + " search seeds start in a corpus of " + num(f.corpus) + " " + f.unit + ". Drag a bright node, or click one to read it.");
    refit();
    if (!far) return;
    const from = far.via.from;
    later(1100, () => {
      T.select(from, { locate: true, seed: f.seedList.some(item => item.id === from) });
      say("The search seeds hold " + f.gold.filter(g => g.seed).length + " of the " + f.golds + " " + noun(f) + ". " + far.title + " is not a seed" +
        (far.dense ? ": the meaning search ranks it " + rankText(far.dense) + " in the corpus." : ": neither search lists it."));
    });
    later(3300, () => {
      T.select(far.id, { locate: true });
      say(far.title + " joined through " + withArticle(kindName(far.via.kind)) + " from " + far.via.fromTitle +
        ". The link, not the question, found it.");
    });
  }

  function enterHaystack(f) {
    setView("graph");
    allLinks();
    openDrawer(false, true);
    T.go(0);
    say(num(f.corpus) + " " + f.unit + " in the corpus. Watch the pool form: the search hits, the seeds, and what their links reach.");
    refit(false);
    later(1000, () => {
      T.go(1);
      later(900, () => say(num(f.corpus) + " → " + num(f.pool) + " " + f.unit + ". " + f.goldsInPool + " of the " + f.golds + " " + noun(f) +
        (f.goldsInPool === 1 ? " is" : " are") + " in the pool, and every later step reads only these."));
    });
  }

  function enterRankers(f) {
    setView("side");
    allLinks();
    openDrawer(false, true);
    T.go(3);
    T.lens("gnn");
    const t = f.top5;
    say("Two rankers read the same " + num(f.pool) + " candidates. In their top five: the MLP, which reads each candidate alone, holds " + t.mlp + " of the " + f.golds +
      " " + noun(f) + "; the GNN, which also reads its neighbours, holds " + t.gnn + ". The first search held " + t.first + ".");
    ladders(f);
    refit();
    later(900, () => T.play());
  }

  function enterSwap(f) {
    setView("side");
    openDrawer(false, true);
    T.go(4);
    T.lens("gnn");
    swapPanel(f);
    refit();
  }

  function enterRace(f) {
    setView("chart");
    openDrawer(false, true);
    racePanel(f);
    say("Does asking the neighbours cost time? Each lane runs to a ranker’s median time per question.");
  }

  function enterBoard(f) {
    setView("chart");
    openDrawer(false, true);
    boardPanel(f);
    say("Where the rankers stand beside published systems, each number from its own paper.");
  }

  function enterYours(f) {
    setView("graph");
    allLinks();
    T.go(hold ?? 1, false);
    say("Everything on the stage is live. Drag a passage, click a line to see why it exists, or open Details for the passages, the models and the search.");
    openDrawer(true, true);
    refit();
  }

  // ---------- chart panels (recorded numbers of the tour; the calls are the tour's own words)
  function panel(title, kicker) {
    chart.replaceChildren();
    const head = h("div", "bc-head");
    const titles = h("div");
    titles.append(h("p", "bc-kicker", kicker), h("h3", "bc-title", title));
    head.append(titles);
    chart.append(head);
    if (facts && S2 && !S2.swap[facts.key]) {   // the tour records three datasets; say so when the question comes from another
      chart.append(h("p", "bc-note", "The tour records 2Wiki, HotpotQA and MuSiQue; this question’s dataset (" + facts.dataset + ") is not one of them, so the tabs show those three."));
    }
    return head;
  }
  function dsTabs(head, active, pick) {
    const row = h("div", "bc-tabs");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Dataset");
    const names = { "2wiki": "2Wiki", hotpotqa: "HotpotQA", musique: "MuSiQue" };
    for (const key of Object.keys(names)) {
      const button = h("button", "", names[key]);
      button.type = "button";
      button.setAttribute("aria-pressed", String(key === active));
      button.addEventListener("click", () => pick(key));
      row.append(button);
    }
    head.append(row);
  }
  const dsOf = f => (S2?.swap[f.key] ? f.key : "2wiki");
  const bold = text => text.replace(/\b(higher|lower|level|above|below|slower|faster)\b/g, "\u0001$1\u0002");
  function richText(parent, text) {   // the tour's calls in bold, built as nodes
    const parts = bold(text).split(/[\u0001\u0002]/);
    parts.forEach((part, i) => parent.append(i % 2 ? h("b", "", part) : document.createTextNode(part)));
  }

  // ranker ladders: who holds the answer passages at the top
  function ladders(f) {
    const head = panel("The top five", "Same pool, two readers");
    const lists = h("div", "bc-ladders");
    for (const [key, name, sub] of [["mlp", "MLP", "reads each candidate alone"], ["gnn", "GNN", "also reads its neighbours"]]) {
      const lane = h("section", "bc-lane");
      const top = f.ladders[key];
      const found = top.filter(item => item.gold).length;
      const title = h("header");
      title.append(h("h4", "", name), h("strong", "", found + "/" + f.golds));
      lane.append(title, h("p", "bc-sub", sub));
      const list = h("ol");
      for (const item of top) {
        const row = h("li", item.gold ? "is-gold" : "");
        const button = h("button");
        button.type = "button";
        button.append(h("span", "", item.title));
        if (item.gold) button.append(h("i", "", f.entity ? "answer" : "evidence"));
        button.title = item.title;
        button.addEventListener("click", () => { T.lens(key); T.select(item.id, { locate: true }); });
        row.append(button);
        list.append(row);
      }
      lane.append(list);
      lists.append(lane);
    }
    chart.append(lists);
    const foot = h("p", "bc-note", "Click a result to find it on the graph. ");
    const play = h("button", "bc-play", "Play the neighbour pass");
    play.type = "button";
    play.addEventListener("click", () => T.play());
    foot.append(play);
    chart.append(foot);
    void head;
  }

  // chapter 4: swap the links
  const RD = ["text", "rule", "hyper"];
  const RDN = { text: "Text links", rule: "Rule links", hyper: "Hyperlinks" };
  const RDT = { text: "Entity links and neighbour links: links any text has.",
                rule: "Text links plus rule links: a passage that names another’s title links to it.",
                hyper: "Text links plus the hyperlinks the corpus comes with." };
  const swapState = { ds: null, tr: "rule", rd: "rule" };
  function swapPanel(f) {
    if (!swapState.ds || swapState.f !== f.id) { swapState.ds = dsOf(f); swapState.f = f.id; swapState.tr = "rule"; swapState.rd = "rule"; }
    const head = panel("Swap the links", "Chapter 4 · no retraining");
    dsTabs(head, swapState.ds, ds => { swapState.ds = ds; swapPanel(f); });
    const sw = S2.swap[swapState.ds];
    const hyp = swapState.ds !== "musique";
    if (!hyp) { if (swapState.rd === "hyper") swapState.rd = "rule"; swapState.tr = "rule"; }
    const dial = h("div", "bc-seg");
    dial.setAttribute("role", "group");
    dial.setAttribute("aria-label", "Links the ranker reads");
    for (const r of RD) {
      const off = r === "hyper" && !hyp;
      const button = h("button", "", RDN[r]);
      button.type = "button";
      button.title = off ? "MuSiQue’s corpus has no hyperlinks." : RDT[r];
      button.setAttribute("aria-pressed", String(r === swapState.rd));
      if (off) button.setAttribute("aria-disabled", "true");
      button.addEventListener("click", () => { if (!off) { swapState.rd = r; swapPanel(f); } });
      dial.append(button);
    }
    chart.append(h("p", "bc-label", "Links the rankers read"), dial);
    if (hyp) {
      const train = h("div", "bc-seg");
      train.setAttribute("role", "group");
      train.setAttribute("aria-label", "Trained with");
      for (const [key, name] of [["rule", "Rule links"], ["dag", "Hyperlinks ‡"]]) {
        const button = h("button", "", name);
        button.type = "button";
        button.setAttribute("aria-pressed", String(key === swapState.tr));
        button.addEventListener("click", () => { swapState.tr = key; swapPanel(f); });
        train.append(button);
      }
      chart.append(h("p", "bc-label", "Trained with"), train);
    }
    const blk = sw[swapState.tr];
    const c = blk ? blk[swapState.rd] : null;
    const diag = swapState.tr === "rule" ? "rule" : "hyper";
    const ref = blk ? blk[diag] : null;
    const say2 = h("p", "bc-say");
    if (c) richText(say2, c.say); else say2.textContent = "Not filed.";
    chart.append(say2);
    const names = swapState.tr === "rule" ? ["Solo ranker", "Neighbour-aware ranker"] : ["‡ MLP", "‡ MLP + propagation"];
    const bars = h("div", "bc-bars");
    names.forEach((name, j) => {
      const lv = c ? c[j ? "gnn" : "mlp"] : null;
      const d = c ? c[j ? "dg" : "dm"] : null;
      const rf = ref ? ref[j ? "gnn" : "mlp"] : null;
      const row = h("div", "bc-bar");
      const top = h("div", "bc-bar-h");
      top.append(h("span", "bn", name), h("span", "bv", lv ? lv.v : "—"), h("span", "bci", lv ? lv.ci : ""));
      const trk = h("div", "trk" + (lv ? "" : " ghost"));
      if (lv) {
        const fill = h("i", "fill"), band = h("i", "band");
        fill.style.width = lv.x + "%";
        band.style.left = lv.lo + "%";
        band.style.width = Math.max(.4, lv.hi - lv.lo) + "%";
        trk.append(fill, band);
      }
      if (rf && swapState.rd !== diag) { const mark = h("i", "ref"); mark.style.left = rf.x + "%"; trk.append(mark); }
      row.append(top, trk);
      if (!lv) row.append(h("p", "bc-ghost", d ? "level not filed; change " + d.v + " (" + d.ci + ")" : "not filed"));
      bars.append(row);
    });
    chart.append(bars);
    chart.append(h("p", "bc-note", (swapState.tr === "rule" ? "Mean of " + sw.fits + " fits" : "Three-seed means") +
      "; 95% intervals; answer passages in the top five, out of 100" + (swapState.rd !== diag ? "; dotted line: as trained." : ".")));
    // the graph follows the dial for the links it holds
    const have = new Set(f.families);
    const text = ["N", "K"].filter(k => have.has(k));
    const want = swapState.rd === "text" ? text : swapState.rd === "rule" ? [...text, "R"] : [...text, "S"];
    const drawn = want.filter(k => have.has(k));
    T.setLinks(drawn);
    const missing = want.filter(k => !have.has(k)).map(kindName);
    const line = swapState.rd === "text" ? "The graph keeps only entity and neighbour links."
      : missing.length ? "This pool’s graph holds no " + missing.join(", ") + "s; it draws the links it has. The bars are the filed result."
      : "The graph draws " + drawn.map(kindName).join(", ") + "s.";
    chart.append(h("p", "bc-graph", line));
    say("Hand the trained rankers other links, without retraining them. The bars are what they scored with those links; the graph shows which links that is.");
  }

  // chapter 5: the race
  const MODES = ["e", "m", "c", "wa", "wb"];
  const MN = { e: "End to end", m: "Model only", c: "Cold forward", wa: "Warm forward", wb: "Warm, batch of 16" };
  const raceState = { ds: null, mode: "e" };
  function racePanel(f) {
    if (!raceState.ds || raceState.f !== f.id) { raceState.ds = dsOf(f); raceState.f = f.id; raceState.mode = "e"; }
    const head = panel("The race", "Chapter 5 · time per question");
    dsTabs(head, raceState.ds, ds => { raceState.ds = ds; racePanel(f); });
    const r = S2.race[raceState.ds];
    const seg = h("div", "bc-seg bc-wrap");
    seg.setAttribute("role", "group");
    seg.setAttribute("aria-label", "What is timed");
    for (const m of MODES) {
      const button = h("button", "", MN[m]);
      button.type = "button";
      button.setAttribute("aria-pressed", String(m === raceState.mode));
      button.addEventListener("click", () => { raceState.mode = m; racePanel(f); });
      seg.append(button);
    }
    chart.append(seg);
    const warm = !r.ms[raceState.mode];
    const v = warm ? [1, parse(r.ratio[raceState.mode].v)] : [parse(r.ms[raceState.mode][0]), parse(r.ms[raceState.mode][1])];
    const shown = warm ? ["1.00", r.ratio[raceState.mode].v] : r.ms[raceState.mode];
    const max = Math.max(v[0], v[1]) * 1.04;
    const pool = raceState.mode === "e" ? parse(r.pool) : 0;
    const ratio = r.ratio[raceState.mode];
    const big = h("p", "bc-big" + (ratio.call === "level" ? " is-level" : ""), ratio.v + "×");
    const words = h("p", "bc-say");
    words.append(document.createTextNode("Neighbour-aware over solo, 95% interval " + ratio.ci + ": "),
      h("b", "", ratio.call === "level" ? "level" : ratio.call), document.createTextNode(ratio.call === "level" ? ", the interval holds 1." : "."));
    chart.append(big, words);
    const lanes = h("div", "bc-race");
    const parts = [];
    ["Solo ranker", "Neighbour-aware ranker"].forEach((name, i) => {
      const lane = h("div", "bc-lane2");
      const top = h("div", "bc-lane2-h");
      const out = h("span", "lms");
      top.append(h("span", "", name), out);
      const road = h("div", "road");
      const sharedBar = h("i", "pool"), run = h("i", "run"), fin = h("i", "fin");
      if (pool) sharedBar.style.width = (pool / max * 100).toFixed(2) + "%"; else sharedBar.hidden = true;
      fin.style.left = (v[i] / max * 100).toFixed(2) + "%";
      road.append(sharedBar, run, fin);
      lane.append(top, road);
      lanes.append(lane);
      parts.push({ out, run, road, end: v[i] });
    });
    chart.append(lanes);
    if (raceState.mode === "e") chart.append(h("p", "bc-note", "Shared step: building the shortlist of about " + r.rows + " passages, " + r.pool + " ms."));
    chart.append(h("p", "bc-note", warm ? "ms not filed: lengths show the ratio. Timed pair: neighbour-aware without next-hop inputs, against solo with every input."
      : "Medians of 200 questions. Timed pair: neighbour-aware without next-hop inputs, against solo with every input."));
    const replay = h("button", "bc-play", "Replay");
    replay.type = "button";
    chart.append(replay);
    const dur = 2400;
    function paint(t) {
      const now = t / dur * Math.max(v[0], v[1]);
      parts.forEach((p, i) => {
        const cur2 = Math.min(now, p.end), done = now >= p.end - 1e-9;
        p.run.style.width = (cur2 / max * 100).toFixed(2) + "%";
        p.road.classList.toggle("done", done);
        p.out.textContent = warm ? (done ? shown[i] : cur2.toFixed(2)) + "× the solo pass" : (done ? shown[i] : cur2.toFixed(1)) + " ms";
      });
    }
    function run() {
      cancelAnimationFrame(rafId);
      if (motion.matches) { paint(dur); return; }
      const start = performance.now();
      const mine = token;
      const tick = now => {
        if (mine !== token || !chart.isConnected) return;
        const t = Math.min(dur, now - start);
        paint(t);
        if (t < dur) rafId = requestAnimationFrame(tick);
      };
      paint(0);
      rafId = requestAnimationFrame(tick);
    }
    replay.addEventListener("click", run);
    run();
  }

  // chapter 6: the leaderboard
  const boardState = { ds: null };
  function boardPanel(f) {
    if (!boardState.ds || boardState.f !== f.id) { boardState.ds = dsOf(f); boardState.f = f.id; }
    const head = panel("Beside published systems", "Chapter 6 · answer passages in the top five, out of 100");
    dsTabs(head, boardState.ds, ds => { boardState.ds = ds; boardPanel(f); });
    const ds = boardState.ds;
    const BD = S2.board;
    const rows = [];
    for (const p of BD.pub) if (p.vals[ds]) rows.push({ name: p.short + (p.preprint ? " (preprint)" : ""), x: parse(p.vals[ds]), v: p.vals[ds], llm: p.llm, ours: false });
    for (const o of BD.ours) {
      if (o.ds !== ds || (o.grp !== "rule" && o.grp !== "dag")) continue;
      const dg = o.grp === "dag";
      rows.push({ name: (dg ? (o.m === "mlp" ? "‡ MLP" : "‡ MLP + propagation") : (o.m === "mlp" ? "Solo ranker" : "Neighbour-aware ranker")),
        x: o.x, v: o.v, lo: o.lo, hi: o.hi, ci: o.ci, ours: true, hollow: o.m === "mlp" });
    }
    rows.sort((a, b) => b.x - a.x || (a.ours ? -1 : 1));
    const xs = rows.flatMap(r => r.ours ? [r.lo, r.hi] : [r.x]);
    const lo = Math.max(0, Math.floor(Math.min(...xs)) - 2), hi = Math.min(100, Math.ceil(Math.max(...xs)) + 1);
    const pos = x => ((x - lo) / (hi - lo) * 100).toFixed(2) + "%";
    const list = h("ol", "bc-board");
    for (const r of rows) {
      const item = h("li", r.ours ? "is-ours" : "is-pub");
      const name = h("span", "bn", r.name);
      if (r.llm) { const tag = h("i", "llm", "LLM"); tag.title = "Uses a language model to index or retrieve"; name.append(tag); }
      const trk = h("span", "bt");
      if (r.ours) { const whisker = h("i", "wh"); whisker.style.left = pos(r.lo); whisker.style.width = (parse(pos(r.hi)) - parse(pos(r.lo))) + "%"; trk.append(whisker); }
      const dot = h("i", "dot" + (r.hollow ? " hollow" : ""));
      dot.style.left = pos(r.x);
      trk.append(dot);
      const val = h("span", "bv", r.v);
      item.append(name, trk, val);
      if (r.ours) item.title = r.name + ": " + r.v + ", 95% interval " + r.ci;
      list.append(item);
    }
    chart.append(list);
    const axis = h("p", "bc-axis");
    axis.append(h("span", "", String(lo)), h("span", "", String(hi)));
    chart.append(axis);
    const say3 = BD.say[ds];
    for (const key of ["rule", "dag"]) if (say3?.[key]) { const p = h("p", "bc-say"); richText(p, say3[key]); chart.append(p); }
    chart.append(h("p", "bc-note", "Published numbers come from each system’s own paper. LLM marks a system that uses a language model. Our whiskers are 95% intervals."));
  }

  // ---------- the landing (chapter 0): the question types itself, then the thread
  const hs = { typed: by("hs-typed"), a: by("hs-a"), b: by("hs-b"), link: by("hs-link"), found: by("hs-found"), story: by("hero-story") };
  let heroTimers = [];
  function heroClear() { for (const id of heroTimers) clearTimeout(id); heroTimers = []; }
  function heroRun(f) {
    heroClear();
    const far = farthest(f);
    const fromEntry = far ? (lookup(f, far.via.from) ?? { id: far.via.from, title: far.via.fromTitle }) : null;
    const answer = f.answers?.length ? f.answers[0] + (f.answers.length > 1 ? " and " + (f.answers.length - 1) + " more" : "") : "";
    by("hs-a-t").textContent = fromEntry ? fromEntry.title : "";
    by("hs-a-r").textContent = fromEntry ? lookupNote(f, fromEntry) : "";
    by("hs-b-t").textContent = far ? far.title : "";
    by("hs-b-r").textContent = far ? lookupNote(f, far) : "";
    by("hs-link-k").textContent = far ? kindName(far.via.kind) : "";
    hs.found.textContent = answer ? "Answer: " + answer : "";
    by("hero-sr").textContent = f.question + (far ? " " + far.title + " is " + lookupNote(f, far) + ", yet " + withArticle(kindName(far.via.kind)) +
      " from " + far.via.fromTitle + " reaches it." : "") + (answer ? " The answer is " + answer + "." : "");
    const steps = [hs.a, hs.link, hs.b, hs.found];
    for (const el of steps) el.classList.remove("on");
    hs.typed.textContent = "";
    hs.story.classList.toggle("no-far", !far);
    by("hero-replay").hidden = true;
    const reveal = () => {
      steps.forEach((el, i) => heroTimers.push(setTimeout(() => el.classList.add("on"), motion.matches ? 0 : 480 * (i + 1))));
      heroTimers.push(setTimeout(() => { by("hero-replay").hidden = motion.matches; }, motion.matches ? 0 : 480 * 5));
    };
    if (motion.matches) { hs.typed.textContent = f.question; reveal(); return; }
    let i = 0;
    const type = () => {
      hs.typed.textContent = f.question.slice(0, ++i);
      if (i < f.question.length) heroTimers.push(setTimeout(type, 22));
      else heroTimers.push(setTimeout(reveal, 260));
    };
    heroTimers.push(setTimeout(type, 350));
  }
  by("hero-replay").addEventListener("click", () => { if (facts) heroRun(facts); });

  const cards = by("hero-cards");
  window.SECOND_HOP_TRAINED_DATA.index().then(index => {
    for (const item of index) {
      const button = h("button", "hero0-card");
      button.type = "button";
      button.dataset.id = item.id;
      button.append(h("small", "", item.dataset.replace("MultihopQA", "")), h("b", "", item.label));
      button.title = item.question;
      button.addEventListener("click", () => { stage.openCase(item.id); });
      cards.append(button);
    }
    markCards();
  }).catch(() => {});
  function markCards() {
    for (const button of cards.children) button.setAttribute("aria-pressed", String(facts?.id === button.dataset.id));
  }

  // ---------- scrolling drives the chapter
  function geometry() {
    const rect = storyEl.getBoundingClientRect();
    const into = -rect.top;
    const unit = track.offsetHeight / BEATS.length || innerHeight;
    return { into, unit, top: rect.top + scrollY };
  }
  function indexAtScroll() {
    const { into, unit } = geometry();
    return clamp(Math.floor((into + 1) / unit), 0, BEATS.length - 1);
  }
  function inStory() {
    const { into } = geometry();
    return into > -innerHeight * .45 && into < track.offsetHeight + innerHeight * .2;
  }
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (locked) return;
      const on = inStory();
      if (!on) { engaged = false; return; }
      engaged = true;
      if (!free) enter(indexAtScroll());
    });
  }
  function goto(i) {
    i = clamp(i, 0, BEATS.length - 1);
    const { unit, top } = geometry();
    locked = true;
    enter(i, true);
    scrollTo({ top: top + i * unit + 2, behavior: motion.matches ? "auto" : "smooth" });
    setTimeout(() => { locked = false; onScroll(); }, motion.matches ? 60 : 1000);
  }
  by("beat-prev").addEventListener("click", () => goto(Math.max(0, cur - 1)));
  by("beat-next").addEventListener("click", () => {
    if (cur >= BEATS.length - 1) { by("story-end").scrollIntoView({ behavior: motion.matches ? "auto" : "smooth" }); return; }
    goto(cur + 1);
  });
  by("hero-start").addEventListener("click", event => { event.preventDefault(); goto(0); });
  by("hero-free").addEventListener("click", event => { event.preventDefault(); goto(BEATS.length - 1); });
  by("end-back").addEventListener("click", event => { event.preventDefault(); goto(BEATS.length - 1); });
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", () => { onScroll(); refit(false); });

  function enter(i, force = false) {
    if (i === cur && !force) return;
    cur = i;
    token++;
    clearTimers();
    const beat = BEATS[i];
    by("beat-n").textContent = "0" + (i + 1);
    by("beat-name").textContent = beat.name;
    [...dots.children].forEach((item, j) => {
      const b = item.firstChild;
      if (j === i) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      b.classList.toggle("seen", j < i);
    });
    by("beat-prev").disabled = i === 0;
    by("beat-next").firstChild.textContent = i === BEATS.length - 1 ? "Keep going " : "Next ";
    const open = by("beat-open");
    open.href = "tour/" + beat.page + ".html" + tourSlug();
    open.firstChild.textContent = i === BEATS.length - 1 ? "About the numbers " : "Open this chapter in full ";
    if (i !== BEATS.length - 1) hold = null;
    stageEl.dataset.beat = beat.id;
    card.hidden = false;
    card.classList.remove("is-free");
    if (!facts || stage.mode() !== "trained") { setView("graph"); say("Loading the trained run…"); return; }
    beat.enter(facts);
  }

  // ---------- the explorer's other modes leave the tour; the card says so and offers the way back
  function modeChanged() {
    const mode = by("lab-route").dataset.mode;
    const away = mode && mode !== "trained";
    if (away === free) return;
    free = away;
    card.classList.toggle("is-free", free);
    by("beat-resume").hidden = !free;
    if (free) {
      token++;
      clearTimers();
      setView("graph");
      card.hidden = false;
      say("You are in the explorer: " + (mode === "walk" ? "the Walk lab runs PageRank on this pool." : "every link of the passage graph is open to you.") + " Drag, click, and open Details as you like.");
      by("beat-n").textContent = "—";
      openDrawer(true);
    }   // coming back: the trained run reopens and its state event runs the chapter again
  }
  new MutationObserver(modeChanged).observe(by("lab-route"), { attributes: true, attributeFilter: ["data-mode"] });
  by("beat-resume").addEventListener("click", () => stage.switchMode("trained"));
  modeChanged();   // the page may have opened in the explorer or the walk lab (a deep link): the app set that before this file ran

  // ---------- a case opened: facts for the captions, and the landing starts again
  // A link into the explorer (a run step, the links view, the walk lab) lands on the stage, not on the landing.
  const params = new URLSearchParams(location.search);
  let deepPending = /^#(run-\w+|links|corpus|shortlist|lab|ppr|pool|features|models|rankers|inspect)$/.test(location.hash) ||
    ["pool", "budget", "depth", "skip"].some(key => params.has(key));
  let hold = null;   // the run step a deep link named: the last chapter keeps it instead of going back to the corpus

  document.addEventListener("secondhop:state", () => {
    if (deepPending) {
      deepPending = false;
      if (stage.mode() === "trained") hold = T.currentStage();
      jumpToStage(stage.mode() === "trained");
    }
    if (stage.mode() !== "trained") return;
    const next = T.facts();
    if (!next) return;
    const changed = !facts || facts.id !== next.id;
    facts = next;
    markCards();
    if (changed) heroRun(facts);
    if (cur >= 0 && !free && (changed || engaged)) enter(cur, true);
  });

  function jumpToStage(run) {
    const { unit, top } = geometry();
    const last = BEATS.length - 1;
    scrollTo({ top: top + (run ? last : 0) * unit + 2, behavior: "auto" });
    engaged = true;
    if (run) { cur = -1; enter(last, true); }
  }
  drawer.addEventListener("click", event => { if (event.target.closest('a[href="#scene-field"]')) openDrawer(false); });

  // first paint of the card: hidden until the story is reached
  if (!free) card.hidden = true;
  setView("graph");
  onScroll();
})();
