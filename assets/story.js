(() => {
  "use strict";
  // One page: the landing is chapter 0, and scrolling drives the explorer's own graph through the tour's chapters.
  // Every number on a caption comes from the trained run on screen (facts()) or from the recorded tables of the tour
  // (PG_DATA.s2). Nothing here retrains, retrieves or recomputes a score. The annotations (rings, rank badges, the thread
  // a link draws) are drawn on the graph's own canvas, at the positions of the real nodes.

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
  const GOLD = "#ffce8d", VIOLET = "#bbabff", INK = "#100e19", TEXT = "#f5effb", MUTED = "#bcb2ca";
  const KIND_NOTE = {
    S: "article links the corpus comes with",
    R: "a passage that names another passage’s title, or comes from the same article",
    N: "passages that share a named entity",
    K: "each passage’s three nearest passages by embedding",
    T: "relations of the movie knowledge base",
  };

  const storyEl = by("story"), stageEl = by("pipeline"), track = by("story-track"), stageBody = by("stage-body"), card = by("beat-card"), chart = by("beat-chart");
  const drawer = by("drawer"), drawerToggle = by("drawer-toggle"), textBox = by("beat-text"), pillEl = by("question-pill");
  const header = document.querySelector(".site-header");

  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = t => t * t * (3 - 2 * t);
  const easeOut = t => 1 - (1 - t) ** 3;
  const parse = value => parseFloat(String(value).replace(/,/g, ""));
  const esc = text => String(text).replace(/[*{}]/g, " ");
  const noun = f => f.entity ? "answers" : "supporting passages";
  const kindName = kind => (families[kind]?.label ?? "link").toLowerCase();
  const kindTitle = kind => (families[kind]?.title ?? "links").toLowerCase();
  const withArticle = word => (/^[aeiou]/i.test(word) ? "an " : "a ") + word;
  const rankText = value => value ? "#" + num(value) : "";
  const chip = kind => "{" + kind + ":" + kindName(kind) + "}";
  const chips = kind => "{" + kind + ":" + kindTitle(kind) + "}";

  function h(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // The site header floats over the page; everything pinned sits under it.
  function measureHeader() {
    const px = header ? Math.round(header.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty("--hdr", (px || 69) + "px");
  }
  measureHeader();
  addEventListener("resize", measureHeader);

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

  let facts = null, curC = -1, curS = 0, token = 0, timers = [], free = false, engaged = false, locked = false, rafId = 0, statRaf = 0, hold = null;
  const later = (ms, fn) => { const mine = token; timers.push(setTimeout(() => { if (mine === token) fn(); }, motion.matches ? Math.min(ms, 40) : ms)); };
  function clearTimers() {
    for (const id of timers) clearTimeout(id);
    timers = [];
    cancelAnimationFrame(rafId); rafId = 0;
    cancelAnimationFrame(statRaf); statRaf = 0;
  }

  function tourSlug() { return facts && TOUR.has(facts.id) ? "?q=" + facts.id : ""; }
  const place0 = entry => entry?.dense || Infinity;
  function farthest(f) {   // the answer passage the search only reaches through a link: not a seed, and the lowest in the meaning search
    const via = f.gold.filter(g => g.via && !g.seed && g.inPool);
    return via.sort((a, b) => place0(b) - place0(a))[0] ?? null;
  }
  function lookup(f, id) { return f.gold.find(g => g.id === id) ?? f.seedList.find(s => s.id === id) ?? null; }
  function lookupNote(f, entry) {   // what the page may say about where one passage stood before any link was followed
    if (!entry) return "";
    if (f.seedList.some(s => s.id === entry.id)) return "search seed";
    return entry.dense ? "meaning search " + rankText(entry.dense) : "not in the search lists";
  }
  const isSeed = (f, id) => f.seedList.some(s => s.id === id);

  // ====================================================================================================================
  // the caption: plain text over the graph; **bold**, and {K:kind name} in the colour of that kind of link
  const MARK = /\*\*(.+?)\*\*|\{(\w):(.+?)\}/g;
  function say(text) {
    textBox.replaceChildren();
    let last = 0;
    for (const m of text.matchAll(MARK)) {
      if (m.index > last) textBox.append(document.createTextNode(text.slice(last, m.index)));
      if (m[1] != null) textBox.append(h("b", "", m[1]));
      else { const c = h("span", "kind", m[3]); c.style.color = families[m[2]]?.color ?? ""; textBox.append(c); }
      last = m.index + m[0].length;
    }
    if (last < text.length) textBox.append(document.createTextNode(text.slice(last)));
    textBox.classList.remove("in");
    void textBox.offsetWidth;
    textBox.classList.add("in");
  }
  const statEl = h("p", "beat-stat");
  statEl.hidden = true;
  textBox.after(statEl);
  function stat(to, label, from) {   // a big number that counts, under the caption
    cancelAnimationFrame(statRaf); statRaf = 0;
    if (to == null) { statEl.hidden = true; return; }
    statEl.hidden = false;
    const write = value => { statEl.textContent = num(Math.round(value)); const small = h("small", "", label); statEl.append(small); };
    if (from == null || motion.matches || from === to) { write(to); return; }
    const start = performance.now(), dur = 1500, mine = token;
    const tick = now => {
      if (mine !== token) return;
      const t = clamp((now - start) / dur, 0, 1);
      write(lerp(from, to, easeOut(t)));
      if (t < 1) statRaf = requestAnimationFrame(tick);
    };
    statRaf = requestAnimationFrame(tick);
  }
  function lit(kinds) {   // the link key: a kind lights up while the page is talking about it
    for (const button of document.querySelectorAll("#graph-families [data-family]")) button.classList.toggle("is-lit", Boolean(kinds?.includes(button.dataset.family)));
  }

  // ====================================================================================================================
  // annotations on the graph's canvas
  const UI = '600 12.5px Inter, system-ui, sans-serif';
  const MONO = '500 10.5px ui-monospace, Consolas, "Cascadia Mono", monospace';
  const ann = { items: [], reserved: [], top: 70, right: 0 };
  const syncQuiet = () => scene.setQuiet(ann.items.filter(item => item.label && item.id).map(item => item.id));
  const put = item => { item.t = performance.now(); item.ph = Math.random(); ann.items.push(item); scene.setOverlay(paint); syncQuiet(); return item; };
  const annClear = () => { ann.items = []; syncQuiet(); };

  function rr(ctx, x, y, w, hh, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + hh, r); ctx.arcTo(x + w, y + hh, x, y + hh, r);
    ctx.arcTo(x, y + hh, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function clip(ctx, text, max) {
    ctx.font = UI;
    if (ctx.measureText(text).width <= max) return text;
    while (text.length > 4 && ctx.measureText(text + "…").width > max) text = text.slice(0, -1);
    return text + "…";
  }
  function size(ctx, text, sub) {
    text = clip(ctx, text, 250);
    ctx.font = UI;
    const a = ctx.measureText(text).width;
    let b = 0;
    if (sub) { ctx.font = MONO; b = ctx.measureText(sub).width; }
    return { text, sub, w: Math.ceil(Math.max(a, b)) + 22, h: sub ? 40 : 27 };
  }
  function pill(ctx, x, y, m, color, alpha = 1) {
    rr(ctx, x, y, m.w, m.h, 9);
    ctx.globalAlpha = alpha * .93; ctx.fillStyle = INK; ctx.fill();
    ctx.globalAlpha = alpha; ctx.lineWidth = 1.4; ctx.strokeStyle = color; ctx.setLineDash([]); ctx.stroke();
    ctx.fillStyle = TEXT; ctx.font = UI; ctx.textBaseline = "alphabetic";
    ctx.fillText(m.text, x + 11, y + (m.sub ? 17 : 18));
    if (m.sub) { ctx.fillStyle = MUTED; ctx.font = MONO; ctx.fillText(m.sub, x + 11, y + 31.5); }
    ctx.globalAlpha = 1;
  }
  const hits = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  function slot(item, p, m, taken, bounds) {   // the first spot beside a node where its label overlaps nothing
    const g = 14;
    const spots = [[g, -m.h - g], [g, g], [-m.w - g, -m.h - g], [-m.w - g, g], [-m.w / 2, -m.h - 24], [-m.w / 2, 26], [26, -m.h / 2], [-m.w - 26, -m.h / 2],
      [g * 3, -m.h - g * 3], [g * 3, g * 3], [-m.w - g * 3, -m.h - g * 3], [-m.w - g * 3, g * 3], [g * 5, -m.h / 2], [-m.w - g * 5, -m.h / 2]];
    const order = spots.map((_, i) => i);
    if (item.slot != null) order.unshift(item.slot);
    let fallback = null;
    for (const i of order) {
      const r = { x: p.x + spots[i][0], y: p.y + spots[i][1], w: m.w, h: m.h };
      if (r.x < bounds.x || r.y < bounds.y || r.x + r.w > bounds.x + bounds.w || r.y + r.h > bounds.y + bounds.h) continue;
      fallback ??= { i, r };
      if (!taken.some(t => hits(r, t))) { item.slot = i; return r; }
    }
    if (fallback) { item.slot = fallback.i; return fallback.r; }
    const x = clamp(p.x + g, bounds.x, bounds.x + bounds.w - m.w), y = clamp(p.y - m.h - g, bounds.y, bounds.y + bounds.h - m.h);
    return { x, y, w: m.w, h: m.h };
  }
  function nearest(r, p) { return { x: clamp(p.x, r.x, r.x + r.w), y: clamp(p.y, r.y, r.y + r.h) }; }

  function paint(ctx, api, now) {
    const items = ann.items;
    if (!items.length) return false;
    let busy = false;
    const still = motion.matches;
    const bounds = { x: 12, y: ann.top, w: api.width - 24 - ann.right, h: api.height - ann.top - 12 };
    const taken = ann.reserved.slice();
    const labels = [];
    ctx.lineCap = "round";
    for (const item of items) {
      const age = still ? 1 : clamp((now - item.t - (item.delay || 0)) / (item.dur || 420), 0, 1);
      if (age < 1) busy = true;
      if (item.type === "thread") {
        const a = api.project(item.from), b = api.project(item.to);
        if (!a || !b) continue;
        const mid = api.curve(a, b, 0, 1);
        const grow = ease(age);
        const steps = Math.max(2, Math.ceil(46 * grow));
        ctx.strokeStyle = item.color;
        for (const [width, alpha] of [[9, .16], [3, .96]]) {
          ctx.globalAlpha = alpha * Math.min(1, age * 3); ctx.lineWidth = width; ctx.setLineDash([]);
          ctx.beginPath();
          for (let i = 0; i <= steps; i++) { const pt = api.curvePoint(a, mid, b, grow * i / steps); if (i) ctx.lineTo(pt.x, pt.y); else ctx.moveTo(pt.x, pt.y); }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        const tip = api.curvePoint(a, mid, b, grow);
        ctx.fillStyle = "#fff6e6"; ctx.beginPath(); ctx.arc(tip.x, tip.y, 3.4, 0, 6.2832); ctx.fill();
        if (age >= 1 && !still) {
          const u = ((now - item.t - (item.delay || 0) - (item.dur || 420)) / 1700) % 1;
          const dot = api.curvePoint(a, mid, b, u);
          ctx.fillStyle = "#fff6e6"; ctx.globalAlpha = .95; ctx.beginPath(); ctx.arc(dot.x, dot.y, 4, 0, 6.2832); ctx.fill();
          ctx.globalAlpha = .25; ctx.beginPath(); ctx.arc(dot.x, dot.y, 9, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
          busy = true;
        }
        if (item.label && age > .55) {
          const m = size(ctx, item.label, item.sub);
          const c = api.curvePoint(a, mid, b, .5);
          const r = { x: clamp(c.x - m.w / 2, bounds.x, bounds.x + bounds.w - m.w), y: clamp(c.y - m.h - 12, bounds.y, bounds.y + bounds.h - m.h), w: m.w, h: m.h };
          labels.push({ r, m, color: item.color, alpha: clamp((age - .55) / .3, 0, 1), first: true });
          taken.push(r);
        }
        continue;
      }
      const p = api.project(item.id);
      if (!p) continue;
      if (item.type === "ring") {
        const e = ease(age), r = (item.r || 11) * (1.7 - .7 * e);
        ctx.strokeStyle = item.color; ctx.lineWidth = 2; ctx.globalAlpha = e * (item.faint ? .7 : 1); ctx.setLineDash(item.dashed ? [4, 4] : []);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]);
        if (!still && item.pulse !== false) {
          const phase = ((now - item.t) / 1800 + item.ph) % 1;
          ctx.globalAlpha = (1 - phase) * .55 * e; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.arc(p.x, p.y, r + 3 + phase * 26, 0, 6.2832); ctx.stroke();
          busy = true;
        }
        ctx.globalAlpha = 1;
      } else if (item.type === "num") {
        const e = easeOut(age), cxp = p.x + 11, cyp = p.y - 11;
        if (item.ring) { ctx.strokeStyle = item.color; ctx.lineWidth = 2; ctx.globalAlpha = e; ctx.beginPath(); ctx.arc(p.x, p.y, 10, 0, 6.2832); ctx.stroke(); }
        ctx.globalAlpha = e;
        ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(cxp, cyp, 9.5 * e, 0, 6.2832); ctx.fill();
        ctx.strokeStyle = item.color; ctx.lineWidth = 1.6; ctx.stroke();
        ctx.fillStyle = item.color; ctx.font = '700 11px Inter, system-ui, sans-serif'; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(item.n), cxp, cyp + .5); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
        ctx.globalAlpha = 1;
      }
      if (item.label && age > .2) labels.push({ item, p, m: size(ctx, item.label, item.sub), color: item.color, alpha: clamp((age - .2) / .4, 0, 1) });
    }
    for (const entry of labels) {   // the label pills, last, on top
      if (entry.first) { pill(ctx, entry.r.x, entry.r.y, entry.m, entry.color, entry.alpha); continue; }
      const r = slot(entry.item, entry.p, entry.m, taken, bounds);
      taken.push(r);
      const edge = nearest(r, entry.p);
      ctx.strokeStyle = entry.color; ctx.globalAlpha = .65 * entry.alpha; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(entry.p.x, entry.p.y); ctx.lineTo(edge.x, edge.y); ctx.stroke(); ctx.globalAlpha = 1;
      pill(ctx, r.x, r.y, entry.m, entry.color, entry.alpha);
    }
    return busy;
  }

  // ====================================================================================================================
  // the drawer (the explorer's old side panel) and what the page lays over the graph
  function rectIn(el, field, pad = 8) {
    if (!el || el.hidden) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: r.left - field.left - pad, y: r.top - field.top - pad, w: r.width + 2 * pad, h: r.height + 2 * pad };
  }
  function setInsets() {
    const fieldEl = by("scene-field");
    if (!fieldEl || !fieldEl.offsetWidth) return;
    const field = fieldEl.getBoundingClientRect();
    const view = stageBody.dataset.view;
    const drawerOn = stageBody.classList.contains("drawer-open");
    const next = { left: 0, right: 0, top: 0, bottom: 0 };
    const pill = pillEl.getBoundingClientRect();
    const foot = card.hidden ? by("graph-families").getBoundingClientRect() : card.getBoundingClientRect();
    next.top = Math.max(0, pill.bottom - field.top - 30);
    const rail = 40;
    if (wide.matches) {
      next.bottom = Math.max(0, (field.bottom - foot.top) * .95);
      next.right = drawerOn ? drawer.offsetWidth + 28 : !chart.hidden && view === "side" ? chart.offsetWidth + rail : rail;
    } else if (!drawerOn) {
      next.bottom = Math.min(field.bottom - foot.top, field.height * .46);
      next.top += !chart.hidden && view === "side" ? Math.min(chart.offsetHeight, field.height * .45) : 0;
      next.right = 20;
    }
    scene.setInsets(next);
    ann.top = Math.max(0, pill.bottom - field.top + 8);
    ann.right = 0;
    ann.reserved = [rectIn(card, field), rectIn(by("graph-families"), field, 4), rectIn(pillEl, field), rectIn(chart, field, 0), drawerOn ? rectIn(drawer, field, 0) : null,
      rectIn(document.querySelector(".scene-tools"), field), rectIn(by("rail"), field)].filter(Boolean);
  }
  // The graph's layout keeps relaxing for a couple of seconds after a view changes, so the frame is refitted in stages;
  // the moment the visitor drags or zooms, the refits stop and the camera is theirs.
  let fitTimers = [], viewSpec = null;
  function stopFits() { for (const id of fitTimers) clearTimeout(id); fitTimers = []; }
  function applyView(animated) {
    setInsets();
    if (viewSpec) scene.closeup(viewSpec.ids, viewSpec.fraction, animated); else scene.fit(animated);
  }
  function refit(animated = true) {
    stopFits();
    const stages = motion.matches || !animated ? [40, 900] : [40, 1000, 2400, 4200];
    stages.forEach(ms => fitTimers.push(setTimeout(() => applyView(animated && !motion.matches), ms)));
  }
  function closeUp(ids, fraction = .5) { viewSpec = { ids, fraction }; refit(true); }   // zoom to a few passages; the staged refits keep them framed as the layout settles
  for (const type of ["pointerdown", "wheel", "touchstart"]) by("scene-field").addEventListener(type, stopFits, { passive: true });
  function openDrawer(open, quiet = false) {
    const was = stageBody.classList.contains("drawer-open");
    stageBody.classList.toggle("drawer-open", open);
    drawerToggle.setAttribute("aria-pressed", String(open));
    drawer.inert = !open;
    if (was !== open && !quiet) refit();
    else setInsets();
  }
  drawerToggle.addEventListener("click", () => openDrawer(!stageBody.classList.contains("drawer-open")));
  by("drawer-close").addEventListener("click", () => { openDrawer(false); drawerToggle.focus({ preventScroll: true }); });
  drawer.addEventListener("keydown", event => { if (event.key === "Escape") { openDrawer(false); drawerToggle.focus({ preventScroll: true }); } });
  document.addEventListener("secondhop:pick", () => { if (stageBody.dataset.view !== "chart" && !stageBody.classList.contains("drawer-open")) openDrawer(true); });
  by("lab-route").addEventListener("click", event => {
    if (event.target.closest("[data-trained-step]")) { if (curC >= 0 && !free) openDrawer(true); }
  });
  by("graph-open-passage").addEventListener("click", () => openDrawer(true));
  openDrawer(false, true);
  scene.setLook({ alpha: 1.8, width: 1.4 });   // the links read at a glance; the explorer's own look is the default

  function setView(view) {
    stageBody.dataset.view = view;
    chart.hidden = view !== "side" && view !== "chart";
    if (chart.hidden) chart.replaceChildren();
  }
  function allLinks() { if (facts) T.setLinks(facts.families); }
  function reset() {
    if (viewSpec) { viewSpec = null; refit(true); }   // a close-up from the step before: back to the whole pool
    annClear();
    scene.flash(null);
    lit(null);
    stat(null);
  }
  // numbered badges on a top-five list; answer passages get a ring and a label that says where they moved from
  function topFive(f, list, name, before, beforeName) {
    list.forEach((entry, i) => {
      if (!entry.gold) { put({ type: "num", id: entry.id, n: i + 1, color: VIOLET, delay: i * 90 }); return; }
      const g = f.gold.find(item => item.id === entry.id);
      const was = g ? g[before] : 0;
      const moved = was && was > i + 1 ? "was " + beforeName + " #" + num(was) : "";
      put({ type: "num", id: entry.id, n: i + 1, color: GOLD, ring: true, delay: i * 90 });
      put({ type: "ring", id: entry.id, color: GOLD, r: 15, pulse: false, label: entry.title, sub: "#" + (i + 1) + " " + name + (moved ? " · " + moved : ""), delay: 250 + i * 90 });
    });
  }

  // ====================================================================================================================
  // the chapters: each has a setup (the state of the graph) and steps (what scrolling reveals, one after another)
  const BEATS = [
    {
      id: "thread", name: "Follow the thread", page: "thread", view: "graph",
      setup(f) { setView("graph"); allLinks(); openDrawer(false, true); T.go(1); refit(); },
      steps: [
        f => {
          const seeds = [...f.seedList].filter(s => s.rank).sort((a, b) => a.rank - b.rank).slice(0, 5);
          seeds.forEach((s, i) => put({ type: "num", id: s.id, n: s.rank, color: VIOLET, delay: 300 + i * 160 }));
          if (seeds[0]) put({ type: "ring", id: seeds[0].id, color: VIOLET, r: 12, label: seeds[0].title, sub: "closest to the question", delay: 400 });
          say("A search for the question lights **" + f.seeds + " seeds**: the passages closest to it, out of **" + num(f.corpus) + "** " + f.unit + ".");
        },
        f => {
          const far = farthest(f);
          const seedHolds = f.gold.filter(g => g.seed).length;
          if (!far) {
            f.gold.filter(g => g.inPool).forEach((g, i) => put({ type: "ring", id: g.id, color: GOLD, r: 13, label: g.title, sub: "answer · " + lookupNote(f, g), delay: i * 140 }));
            say("The search seeds already hold **" + seedHolds + " of the " + f.golds + "** " + noun(f) + ". Here the links add little.");
            return;
          }
          const from = lookup(f, far.via.from) ?? { id: far.via.from, title: far.via.fromTitle };
          T.select(far.via.from, { seed: isSeed(f, far.via.from) });
          closeUp([from.id, far.id], .34);
          put({ type: "ring", id: from.id, color: VIOLET, r: 12, label: from.title, sub: lookupNote(f, from), delay: 100 });
          put({ type: "ring", id: far.id, color: GOLD, r: 13, dashed: true, label: far.title, sub: far.dense ? "meaning search " + rankText(far.dense) + " · out of reach" : "in neither search list", delay: 700 });
          say("The seeds hold **" + seedHolds + " of the " + f.golds + "** " + noun(f) + ". **" + esc(far.title) + "** is not one" +
            (far.dense ? ": the meaning search ranks it " + rankText(far.dense) + "." : ": neither search lists it."));
        },
        f => {
          const far = farthest(f);
          if (!far) { say("Links are how a second hop happens: a passage the question never matches, reached from one it does."); return; }
          const kind = far.via.kind;
          T.select(far.id, { seed: false });
          closeUp([far.via.from, far.id], .5);
          put({ type: "ring", id: far.via.from, color: VIOLET, r: 12, pulse: false, label: far.via.fromTitle, sub: lookupNote(f, lookup(f, far.via.from)) });
          put({ type: "ring", id: far.id, color: GOLD, r: 13, label: far.title, sub: "reached by the link", delay: 1100 });
          put({ type: "thread", from: far.via.from, to: far.id, color: GOLD, label: families[kind]?.label ?? "link", dur: 1100, delay: 150 });
          lit([kind]);
          say("**" + esc(far.title) + "** joined through " + withArticle(chip(kind)) + " from **" + esc(far.via.fromTitle) + "**. The link, not the question, found it.");
        },
      ],
    },
    {
      id: "haystack", name: "Shrink the haystack", page: "haystack", view: "graph",
      setup(f) { setView("graph"); allLinks(); openDrawer(false, true); T.go(0); refit(); },
      steps: [
        f => {
          T.go(0);
          stat(f.corpus, f.unit + " in the corpus");
          say("Somewhere in here are the **" + f.golds + "** " + noun(f) + " the question needs. Reading every one is not an option.");
        },
        f => {
          T.go(1);
          stat(f.pool, f.unit + " in the pool", f.corpus);
          f.gold.filter(g => g.inPool).slice(0, 6).forEach((g, i) => put({ type: "ring", id: g.id, color: GOLD, r: 13, label: g.title, sub: f.entity ? "answer" : "evidence", delay: 1500 + i * 200 }));
          say("The search seeds and what their links reach form a pool: **" + num(f.corpus) + " → " + num(f.pool) + "**. **" + f.goldsInPool + " of the " + f.golds + "** " + noun(f) +
            (f.goldsInPool === 1 ? " is" : " are") + " inside, and every later step reads only these.");
        },
        f => {
          T.go(1);
          const kinds = ["S", "R", "T", "N", "K"].filter(k => f.families.includes(k));
          const note = k => (families[k]?.title ?? k) + ": " + KIND_NOTE[k];
          kinds.forEach((k, i) => later(i * 2800, () => {
            scene.flash([k], 2600);
            lit([k]);
            say("Pool links, " + (i + 1) + " of " + kinds.length + ": " + chips(k) + " — " + (KIND_NOTE[k] ?? "") + ".");
          }));
          later(kinds.length * 2800, () => { lit(kinds); say("**" + kinds.length + " kinds of link** join the pool. A ranker may read any of them; the next chapters show what each one buys."); });
          say("The pool is held together by links. Watch each kind draw itself in.");
          void note;
        },
      ],
    },
    {
      id: "rankers", name: "Meet the rankers", page: "rankers", view: "side",
      setup(f) { setView("side"); allLinks(); openDrawer(false, true); T.go(1); T.lens("gnn"); ladders(f); refit(); },
      steps: [
        f => {
          T.go(1); setLane(["first"]);
          topFive(f, f.ladders.first, "first search", "rank", "first");
          say("Before any model: the search’s own top five holds **" + f.top5.first + " of the " + f.golds + "** " + noun(f) + ". Gold rings are answers.");
        },
        f => {
          T.go(3); T.lens("mlp"); setLane(["mlp"]);
          topFive(f, f.ladders.mlp, "MLP", "rank", "first search");
          say("The **MLP** reads each candidate alone and holds **" + f.top5.mlp + "** of the " + f.golds + " " + noun(f) + " in its top five (first search: " + f.top5.first + ").");
        },
        f => {
          T.go(3); T.lens("gnn"); setLane(["gnn"]);
          topFive(f, f.ladders.gnn, "GNN", "mlp", "MLP");
          T.play();
          scene.flash(f.families, 2200);
          lit(f.families);
          say("The **GNN** also reads its neighbours: messages travel along the links, and it holds **" + f.top5.gnn + "** of the " + f.golds + " " + noun(f) + " (MLP: " + f.top5.mlp + ").");
        },
      ],
    },
    {
      id: "swap", name: "Swap the links", page: "swap", view: "side",
      count: f => (dsOf(f) === "musique" ? 2 : 3),
      setup(f) { setView("side"); openDrawer(false, true); T.go(4); T.lens("gnn"); refit(); },
      steps: [
        f => swapStep(f, "text", null, "Start with only the links any text has: " + chips("N") + " and " + chips("K") + ". The rankers were trained with rule links, and are handed these without retraining."),
        f => swapStep(f, "rule", "R", "Add " + chips("R") + ": a passage that names another’s title links to it. Same rankers, new links; the bars show what that is worth."),
        f => swapStep(f, "hyper", "S", "Add the corpus’s own " + chips("S") + " instead. Same rankers once more, and the bars move again."),
      ],
    },
    {
      id: "race", name: "The race", page: "race", view: "chart",
      count: () => 2,
      setup(f) { setView("chart"); openDrawer(false, true); refit(false); },
      steps: [
        f => { raceStep(f, "e"); say("Does asking the neighbours cost time? Each lane runs to a ranker’s **median time per question**, the whole path included."); },
        f => { raceStep(f, "wa"); say("Warm, with the models already loaded: the **same race**, only the forward pass. Compare the two ratios."); },
      ],
    },
    {
      id: "board", name: "The leaderboard", page: "leaderboard", view: "chart",
      count: () => 2,
      setup(f) { setView("chart"); openDrawer(false, true); refit(false); },
      steps: [
        f => { boardPanel(f, true); say("Published systems first, each number from its own paper. Dots are answer passages in the top five, out of 100."); },
        f => { boardPanel(f, false); say("Now the rankers beside them. Whiskers are the 95% intervals; **LLM** marks systems that call a language model."); },
      ],
    },
    {
      id: "yours", name: "Now it’s yours", page: "about", view: "graph",
      setup(f) { setView("graph"); allLinks(); T.go(hold ?? 1, false); openDrawer(true, true); refit(); },
      steps: [
        f => { say("Everything on the stage is live. **Drag** a passage, **click a line** to see why it exists, or use Details for the passages, the models and the search."); },
      ],
    },
  ];
  const count = c => Math.max(1, BEATS[c].count ? (facts ? BEATS[c].count(facts) : BEATS[c].steps.length) : BEATS[c].steps.length);

  // the progress rail
  const dots = by("beat-dots");
  BEATS.forEach((beat, i) => {
    const item = h("li");
    const button = h("button");
    button.type = "button";
    button.dataset.name = beat.name;
    button.setAttribute("aria-label", "Chapter " + (i + 1) + ": " + beat.name);
    button.addEventListener("click", () => goto(i, 0));
    item.append(button);
    dots.append(item);
  });

  // ====================================================================================================================
  // chart panels (recorded numbers of the tour; the calls are the tour's own words)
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
  const afterPaint = fn => requestAnimationFrame(() => requestAnimationFrame(fn));   // let a panel mount at its start, then grow

  // chapter 3: three top-five lists, the active one lit
  const lanes = {};
  function ladders(f) {
    const head = panel("The top five", "Same pool, three readers");
    void head;
    const lists = h("div", "bc-ladders");
    for (const [key, name, sub] of [["first", "First search", "words and meaning, fused"], ["mlp", "MLP", "reads each candidate alone"], ["gnn", "GNN", "also reads its neighbours"]]) {
      const lane = h("section", "bc-lane");
      const top = f.ladders[key];
      const found = top.filter(item => item.gold).length;
      const title = h("header");
      title.append(h("h4", "", name), h("span", "bc-sub", sub), h("strong", "", found + "/" + f.golds));
      lane.append(title);
      const list = h("ol");
      top.forEach((item, i) => {
        const row = h("li", item.gold ? "is-gold" : "");
        row.style.setProperty("--i", String(i));
        const button = h("button");
        button.type = "button";
        button.append(h("b", "", String(i + 1)), h("span", "", item.title));
        if (item.gold) button.append(h("i", "", f.entity ? "answer" : "evidence"));
        button.title = item.title;
        button.addEventListener("click", () => { if (key !== "first") T.lens(key); T.select(item.id, { locate: true }); });
        row.append(button);
        list.append(row);
      });
      lane.append(list);
      lists.append(lane);
      lanes[key] = lane;
    }
    chart.append(lists);
    const foot = h("p", "bc-note", "Click a result to find it on the graph. ");
    const play = h("button", "bc-play", "Play the neighbour pass");
    play.type = "button";
    play.addEventListener("click", () => T.play());
    foot.append(play);
    chart.append(foot);
  }
  function setLane(keys) {
    for (const [key, lane] of Object.entries(lanes)) {
      lane.classList.toggle("is-lit", Boolean(keys?.includes(key)));
      lane.classList.toggle("is-dim", Boolean(keys) && !keys.includes(key));
    }
  }

  // chapter 4: swap the links, one kind at a time
  const RD = ["text", "rule", "hyper"];
  const RDN = { text: "Text links", rule: "Rule links", hyper: "Hyperlinks" };
  const RDT = { text: "Entity links and neighbour links: links any text has.",
                rule: "Text links plus rule links: a passage that names another’s title links to it.",
                hyper: "Text links plus the hyperlinks the corpus comes with." };
  const swapState = { ds: null, tr: "rule", rd: "rule" };
  function swapStep(f, rd, added, words) {
    swapState.rd = rd;
    if (swapState.f !== f.id) swapState.tr = "rule";
    swapPanel(f);
    const drawn = new Set(T.linkTypes());
    if (added && drawn.has(added)) { scene.flash([added], 2800); lit([added]); } else if (!added) lit(["N", "K"]);
    say(words + (added && !drawn.has(added) ? " This pool has none, so the graph looks the same." : ""));
  }
  function swapPanel(f) {
    if (!swapState.ds || swapState.f !== f.id) { swapState.ds = dsOf(f); swapState.f = f.id; swapState.tr = "rule"; }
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
      button.addEventListener("click", () => { if (!off) { swapState.rd = r; swapPanel(f); scene.flash(r === "text" ? null : [r === "rule" ? "R" : "S"], 2600); } });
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
    const grow = [];
    const panelKey = swapState.ds + "|" + swapState.tr + "|" + f.id;
    const was = swapState.shown?.key === panelKey ? swapState.shown.bars : null;   // the same panel one step earlier: slide from there
    const now = [];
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
        const from = was?.[j];
        band.style.left = (from ? from.lo : lv.lo) + "%";
        if (from) { fill.style.width = from.x + "%"; band.style.width = Math.max(.4, from.hi - from.lo) + "%"; }
        now[j] = { x: lv.x, lo: lv.lo, hi: lv.hi };
        grow.push(() => { band.style.left = lv.lo + "%"; fill.style.width = lv.x + "%"; band.style.width = Math.max(.4, lv.hi - lv.lo) + "%"; });
        trk.append(fill, band);
      }
      if (rf && swapState.rd !== diag) { const mark = h("i", "ref"); mark.style.left = rf.x + "%"; trk.append(mark); }
      row.append(top, trk);
      if (!lv) row.append(h("p", "bc-ghost", d ? "level not filed; change " + d.v + " (" + d.ci + ")" : "not filed"));
      bars.append(row);
    });
    chart.append(bars);
    swapState.shown = { key: panelKey, bars: now };
    afterPaint(() => grow.forEach(fn => fn()));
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
  }

  // chapter 5: the race
  const MODES = ["e", "m", "c", "wa", "wb"];
  const MN = { e: "End to end", m: "Model only", c: "Cold forward", wa: "Warm forward", wb: "Warm, batch of 16" };
  const raceState = { ds: null, mode: "e" };
  function raceStep(f, mode) { raceState.mode = mode; racePanel(f); }
  function racePanel(f) {
    if (!raceState.ds || raceState.f !== f.id) { raceState.ds = dsOf(f); raceState.f = f.id; }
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
    const laneBox = h("div", "bc-race");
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
      laneBox.append(lane);
      parts.push({ out, run, road, end: v[i] });
    });
    chart.append(laneBox);
    if (raceState.mode === "e") chart.append(h("p", "bc-note", "Shared step: building the shortlist of about " + r.rows + " passages, " + r.pool + " ms."));
    chart.append(h("p", "bc-note", warm ? "ms not filed: lengths show the ratio. Timed pair: neighbour-aware without next-hop inputs, against solo with every input."
      : "Medians of 200 questions. Timed pair: neighbour-aware without next-hop inputs, against solo with every input."));
    const replay = h("button", "bc-play", "Replay the race");
    replay.type = "button";
    chart.append(replay);
    const dur = 2600;
    function paint2(t) {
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
      if (motion.matches) { paint2(dur); return; }
      const start = performance.now() + 250;
      const mine = token;
      const tick = now => {
        if (mine !== token || !chart.isConnected) return;
        const t = clamp(now - start, 0, dur);
        paint2(t);
        if (t < dur) rafId = requestAnimationFrame(tick);
      };
      paint2(0);
      rafId = requestAnimationFrame(tick);
    }
    replay.addEventListener("click", () => { token++; run(); });
    run();
  }

  // chapter 6: the leaderboard (published rows first, then ours slide in)
  const boardState = { ds: null };
  function boardPanel(f, pubOnly) {
    if (!boardState.ds || boardState.f !== f.id) { boardState.ds = dsOf(f); boardState.f = f.id; }
    const head = panel("Beside published systems", "Chapter 6 · answer passages in the top five, out of 100");
    dsTabs(head, boardState.ds, ds => { boardState.ds = ds; boardPanel(f, false); });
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
    const list = h("ol", "bc-board" + (pubOnly ? " pub-only" : ""));
    const slide = [];
    rows.forEach((r, i) => {
      const item = h("li", r.ours ? "is-ours" : "is-pub");
      item.style.setProperty("--i", String(i));
      const name = h("span", "bn", r.name);
      if (r.llm) { const tag = h("i", "llm", "LLM"); tag.title = "Uses a language model to index or retrieve"; name.append(tag); }
      const trk = h("span", "bt");
      if (r.ours) { const whisker = h("i", "wh"); whisker.style.left = pos(r.lo); whisker.style.width = (parse(pos(r.hi)) - parse(pos(r.lo))) + "%"; trk.append(whisker); }
      const dot = h("i", "dot" + (r.hollow ? " hollow" : ""));
      slide.push({ dot, to: pos(r.x), ours: r.ours });
      trk.append(dot);
      const val = h("span", "bv", r.v);
      item.append(name, trk, val);
      if (r.ours) item.title = r.name + ": " + r.v + ", 95% interval " + r.ci;
      list.append(item);
    });
    chart.append(list);
    const axis = h("p", "bc-axis");
    axis.append(h("span", "", String(lo)), h("span", "", String(hi)));
    chart.append(axis);
    const say3 = BD.say[ds];
    if (!pubOnly) for (const key of ["rule", "dag"]) if (say3?.[key]) { const p = h("p", "bc-say"); richText(p, say3[key]); chart.append(p); }
    chart.append(h("p", "bc-note", "Published numbers come from each system’s own paper. LLM marks a system that uses a language model. Our whiskers are 95% intervals."));
    afterPaint(() => {
      for (const entry of slide) if (!pubOnly || !entry.ours) entry.dot.style.left = entry.to;
      if (!pubOnly) list.classList.add("is-set");
    });
    if (pubOnly) {   // the next step slides ours in on the same panel
      boardPanel.reveal = () => {
        list.classList.remove("pub-only");
        afterPaint(() => { for (const entry of slide) entry.dot.style.left = entry.to; list.classList.add("is-set"); });
      };
    }
  }

  // ====================================================================================================================
  // the landing (chapter 0): the question types itself, a search lights stars, one link reaches the far one
  const hero = { cv: by("hero-canvas"), field: by("hero-story"), typed: by("hs-typed"), replay: by("hero-replay"), clock: 0, playing: false, last: 0, geo: null, W: 0, H: 0, f: null, on: true, raf: 0, shown: -1 };
  hero.ctx = hero.cv.getContext("2d");
  const TL = { type: [.35, 2.6], scan: [2.8, 3.9], far: [4.1, 4.8], thread: [5.0, 6.4], climb: [6.5, 8.0], ping: [7.95, 9.0], found: [8.4, 9.1] };
  const END = 9.6;
  const hw = k => clamp((hero.clock - TL[k][0]) / (TL[k][1] - TL[k][0]), 0, 1);
  function heroSize() {
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = hero.field.clientWidth, H = hero.field.clientHeight;
    if (!W || !H) return;
    hero.W = W; hero.H = H;
    hero.cv.width = Math.round(W * dpr); hero.cv.height = Math.round(H * dpr);
    hero.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t0 = 74, at = (u, v) => [u * W, t0 + v * (H - t0 - 12)];
    hero.geo = { A: at(.27, .36), B: at(.78, .84), C: [at(.07, .14), at(.52, .1), at(.06, .62), at(.5, .58)], O: [W * .5, 30] };
    heroKick();
  }
  function star(ctx, p, r, b, col) {
    if (b <= 0) return;
    const g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 6);
    g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.globalAlpha = .55 * b; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p[0], p[1], r * 6, 0, 6.2832); ctx.fill();
    ctx.globalAlpha = b; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
  }
  function ring(ctx, p, r, a, col, dash) {
    if (a <= 0) return;
    ctx.globalAlpha = a; ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.setLineDash(dash || []);
    ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
  }
  function heroThread(ctx, a, b, p) {
    const cx = (a[0] + b[0]) / 2 + (b[1] - a[1]) * .22, cy = (a[1] + b[1]) / 2 - (b[0] - a[0]) * .22, n = 64;
    const at = t => { const u = 1 - t; return [u * u * a[0] + 2 * u * t * cx + t * t * b[0], u * u * a[1] + 2 * u * t * cy + t * t * b[1]]; };
    const last = Math.max(2, Math.floor(n * p));
    ctx.lineCap = "round";
    for (const [width, alpha] of [[9, .13], [2.2, .96]]) {
      ctx.globalAlpha = alpha; ctx.strokeStyle = GOLD; ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i <= last; i++) { const pt = at(i / n); if (i) ctx.lineTo(pt[0], pt[1]); else ctx.moveTo(pt[0], pt[1]); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    return { tip: at(Math.min(1, last / n)), mid: at(.5), at };
  }
  function heroPill(ctx, x, y, text, sub, color, alpha) {
    const m = size(ctx, text, sub);
    x = clamp(x, 6, hero.W - m.w - 6);
    y = clamp(y, 6, hero.H - m.h - 6);
    pill(ctx, x, y, m, color, alpha);
    return { x, y, w: m.w, h: m.h };
  }
  function paintHero(now) {
    const ctx = hero.ctx, f = hero.f, g = hero.geo;
    if (!g) return;
    ctx.clearRect(0, 0, hero.W, hero.H);
    if (!f) return;
    const sc = hw("scan"), fa = hw("far"), th = hw("thread"), cl = hw("climb"), pg = hw("ping"), fd = hw("found");
    const far = hero.far, from = hero.from;
    const t = now / 1000;
    if (sc > 0 && sc < 1) {   // the search leaves the question
      ctx.globalAlpha = .55 * (1 - sc); ctx.strokeStyle = GOLD; ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(g.O[0], g.O[1], sc * Math.hypot(hero.W, hero.H) * .8, 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1;
    }
    ctx.font = MONO;
    g.C.forEach((p, i) => {
      const b = clamp((sc - .2 - i * .12) / .3, 0, 1);
      const tw = .8 + .2 * Math.sin(t * 1.3 + i * 2);
      star(ctx, p, 2.6, b * .95 * tw, TEXT);
      const s = hero.top[i];
      if (b > .3 && s) { ctx.globalAlpha = b * .8; ctx.fillStyle = MUTED; ctx.font = MONO; ctx.fillText("#" + s.rank, p[0] + 10, p[1] - 8); ctx.globalAlpha = 1; }
    });
    const ba = clamp((sc - .08) / .35, 0, 1);
    star(ctx, g.A, 3.8, ba, GOLD); ring(ctx, g.A, 11, ba, GOLD);
    if (ba > .6 && from) { const m = size(ctx, from.title, lookupNote(f, from)); heroPill(ctx, g.A[0] - m.w - 14, g.A[1] - m.h - 8, from.title, lookupNote(f, from), VIOLET, clamp((ba - .6) / .4, 0, 1)); }
    let tip = null;
    if (th > 0) {
      const tr = heroThread(ctx, g.A, g.B, ease(th));
      tip = tr;
      if (th < 1) { ctx.fillStyle = "#fff6e6"; ctx.beginPath(); ctx.arc(tr.tip[0], tr.tip[1], 3.6, 0, 6.2832); ctx.fill(); }
      else if (!motion.matches) {
        const u = (t * .6) % 1, d = tr.at(u);
        ctx.fillStyle = "#fff6e6"; ctx.globalAlpha = .9; ctx.beginPath(); ctx.arc(d[0], d[1], 3.6, 0, 6.2832); ctx.fill();
        ctx.globalAlpha = .22; ctx.beginPath(); ctx.arc(d[0], d[1], 9, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
      }
      if (th > .5 && hero.kind) heroPill(ctx, tr.mid[0] - 56, tr.mid[1] - 44, families[hero.kind]?.label ?? "link", null, GOLD, clamp((th - .5) / .4, 0, 1));
    }
    const faint = fd > 0 ? 1 : .3 + fa * .35;
    star(ctx, g.B, 2.2 + fd * 1.8, faint, fd > 0 ? GOLD : TEXT);
    if (fa > 0 && fd < 1) { const ph = (t * 1.3) % 1; ring(ctx, g.B, 6 + ph * 16, (1 - ph) * .6 * (1 - fd), TEXT, [2, 3]); }
    if (pg > 0 && pg < 1) ring(ctx, g.B, 8 + easeOut(pg) * 52, 1 - pg, GOLD);
    ring(ctx, g.B, 11, fd, GOLD);
    if (far && fa > .35) {
      const from0 = far.dense || far.rank || f.corpus, to = Math.max(1, far.gnn || 1);
      const rk = cl <= 0 ? from0 : Math.round(Math.exp(lerp(Math.log(from0), Math.log(to), easeOut(cl))));
      const sub = cl <= 0 ? lookupNote(f, far) : cl < 1 ? "#" + num(rk) : "now #" + num(to) + " in the ranking";
      heroPill(ctx, g.B[0] - 250, g.B[1] - 62, far.title, sub, cl >= 1 ? GOLD : MUTED, clamp((fa - .35) / .4, 0, 1));
    }
    if (fd > .5 && hero.answer) heroPill(ctx, g.B[0] - 230, g.B[1] + 18, "Answer: " + hero.answer, null, GOLD, clamp((fd - .5) / .4, 0, 1));
  }
  function heroFrame(now) {
    hero.raf = 0;
    if (!hero.on || document.visibilityState === "hidden") return;
    const dt = hero.last ? Math.min(.1, (now - hero.last) / 1000) : 0;
    hero.last = now;
    if (hero.playing) {
      hero.clock += dt;
      if (hero.clock >= END) { hero.clock = END; hero.playing = false; hero.replay.hidden = motion.matches; }
    }
    const n = Math.round(clamp((hero.clock - TL.type[0]) / (TL.type[1] - TL.type[0]), 0, 1) * (hero.f?.question.length ?? 0));
    if (hero.shown !== n && hero.f) { hero.shown = n; hero.typed.textContent = hero.f.question.slice(0, n); }
    paintHero(now);
    if (!motion.matches) heroKick();
  }
  function heroKick() { if (!hero.raf) hero.raf = requestAnimationFrame(heroFrame); }
  function heroRun(f) {
    const far = farthest(f);
    hero.f = f; hero.far = far;
    hero.from = far ? (lookup(f, far.via.from) ?? { id: far.via.from, title: far.via.fromTitle }) : f.seedList[0] ?? null;
    hero.kind = far?.via.kind ?? null;
    hero.top = [...f.seedList].filter(s => s.rank && s.id !== hero.from?.id).sort((a, b) => a.rank - b.rank).slice(0, 4);
    hero.answer = f.answers?.length ? f.answers[0] + (f.answers.length > 1 ? " and " + (f.answers.length - 1) + " more" : "") : "";
    by("hero-sr").textContent = f.question + (far ? " " + far.title + " is " + lookupNote(f, far) + ", yet " + withArticle(kindName(far.via.kind)) +
      " from " + far.via.fromTitle + " reaches it." : "") + (hero.answer ? " The answer is " + hero.answer + "." : "");
    hero.clock = motion.matches ? END : 0;
    hero.playing = !motion.matches;
    hero.shown = -1;
    hero.last = 0;
    hero.replay.hidden = true;
    heroKick();
  }
  hero.replay.addEventListener("click", () => { if (hero.f) heroRun(hero.f); });
  if ("ResizeObserver" in window) new ResizeObserver(heroSize).observe(hero.field); else addEventListener("resize", heroSize);
  if ("IntersectionObserver" in window) new IntersectionObserver(([entry]) => { hero.on = entry.isIntersecting; if (hero.on) heroKick(); }, { threshold: 0 }).observe(hero.field);
  heroSize();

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

  // ====================================================================================================================
  // scrolling drives the chapter and the step inside it
  let unit = 400, offs = [], total = 0;
  function layoutTrack() {
    const u = Math.round(innerHeight * (wide.matches ? .46 : .42));
    const base = Math.round(innerHeight * .3);
    unit = u;
    track.replaceChildren();
    BEATS.forEach((beat, i) => {
      const span = h("div", "beat-span");
      span.style.height = (count(i) * u + base) + "px";
      track.append(span);
    });
    offs = []; total = 0;
    BEATS.forEach((_, i) => { offs.push(total); total += count(i) * u + base; });
  }
  function storyTop() { return storyEl.getBoundingClientRect().top + scrollY; }
  function where() {
    const into = scrollY - storyTop();
    let c = 0;
    for (let i = 0; i < BEATS.length; i++) if (into + 1 >= offs[i]) c = i;
    const s = clamp(Math.floor((into + 1 - offs[c]) / unit), 0, count(c) - 1);
    return { c, s, into };
  }
  function inStory(into) { return into > -innerHeight * .45 && into < total + innerHeight * .2; }
  let ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      if (locked) return;
      const { c, s, into } = where();
      if (!inStory(into)) { engaged = false; return; }
      engaged = true;
      if (!free) enter(c, s);
    });
  }
  function scrollFor(c, s) { return storyTop() + offs[c] + s * unit + 2; }
  function goto(c, s = 0) {
    c = clamp(c, 0, BEATS.length - 1);
    s = clamp(s, 0, count(c) - 1);
    locked = true;
    enter(c, s, true);
    scrollTo({ top: scrollFor(c, s), behavior: motion.matches ? "auto" : "smooth" });
    setTimeout(() => { locked = false; onScroll(); }, motion.matches ? 60 : 1100);
  }
  function stepBy(d) {
    let c = curC, s = curS + d;
    if (s < 0) { c--; s = c >= 0 ? count(c) - 1 : 0; }
    else if (s >= count(c)) { c++; s = 0; }
    if (c < 0) return;
    if (c >= BEATS.length) { by("story-end").scrollIntoView({ behavior: motion.matches ? "auto" : "smooth" }); return; }
    goto(c, s);
  }
  by("beat-prev").addEventListener("click", () => stepBy(-1));
  by("beat-next").addEventListener("click", () => stepBy(1));
  by("beat-again").addEventListener("click", () => { if (curC >= 0) enter(curC, curS, true); });
  by("hero-start").addEventListener("click", event => { event.preventDefault(); goto(0, 0); });
  by("hero-free").addEventListener("click", event => { event.preventDefault(); goto(BEATS.length - 1, 0); });
  by("end-back").addEventListener("click", event => { event.preventDefault(); goto(BEATS.length - 1, 0); });
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", () => { layoutTrack(); onScroll(); refit(false); });

  function chrome() {
    const beat = BEATS[curC], n = count(curC);
    by("beat-n").textContent = "0" + (curC + 1);
    by("beat-name").textContent = beat.name;
    const pips = by("beat-pips");
    if (pips.children.length !== n) pips.replaceChildren(...Array.from({ length: n }, () => h("i")));
    [...pips.children].forEach((pip, i) => pip.classList.toggle("on", i === curS));
    [...dots.children].forEach((item, j) => {
      const b = item.firstChild;
      if (j === curC) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current");
      b.classList.toggle("seen", j < curC);
    });
    by("beat-prev").disabled = curC === 0 && curS === 0;
    const last = curC === BEATS.length - 1 && curS === n - 1;
    by("beat-next").firstChild.textContent = last ? "Keep going " : "Next ";
    const open = by("beat-open");
    open.href = "tour/" + beat.page + ".html" + tourSlug();
    open.firstChild.textContent = curC === BEATS.length - 1 ? "About the numbers " : "This chapter in full ";
    card.hidden = false;
    card.classList.remove("is-free");
    stageEl.dataset.beat = beat.id;
  }

  function enter(c, s, force = false) {
    if (!force && c === curC && s === curS) return;
    const newChapter = force || c !== curC;
    curC = c; curS = s;
    token++;
    clearTimers();
    chrome();
    if (c !== BEATS.length - 1) hold = null;
    if (!facts || stage.mode() !== "trained") { setView("graph"); annClear(); say("Loading the trained run…"); return; }
    const beat = BEATS[c];
    if (newChapter) beat.setup(facts);
    reset();
    beat.steps[Math.min(s, beat.steps.length - 1)](facts);
    if (boardPanel.reveal && !(beat.id === "board" && s === 0)) boardPanel.reveal = null;
    if (beat.id === "board" && s === 1 && boardPanel.reveal && !newChapter) { const go = boardPanel.reveal; boardPanel.reveal = null; chart.replaceChildren(); void go; boardPanel(facts, false); }
    if (newChapter) refit(); else { setInsets(); }
  }

  // ====================================================================================================================
  // the explorer's other modes leave the tour; the card says so and offers the way back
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
      reset();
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
    if (changed) { heroRun(facts); layoutTrack(); Object.keys(lanes).forEach(key => delete lanes[key]); }
    if (curC >= 0 && !free && (changed || engaged)) enter(curC, Math.min(curS, count(curC) - 1), true);
  });

  function jumpToStage(run) {
    const last = BEATS.length - 1;
    scrollTo({ top: scrollFor(run ? last : 0, 0), behavior: "auto" });
    engaged = true;
    if (run) { curC = -1; enter(last, 0, true); }
  }
  drawer.addEventListener("click", event => { if (event.target.closest('a[href="#scene-field"]')) openDrawer(false); });

  // first paint of the card: hidden until the story is reached
  if (!free) card.hidden = true;
  setView("graph");
  layoutTrack();
  onScroll();
})();
