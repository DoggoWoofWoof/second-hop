(() => {
  "use strict";
  // One page: the landing is chapter 0, and scrolling drives the explorer's own graph through the tour's chapters.
  // Every number on a caption comes from the trained run on screen (facts()) or from the recorded tables of the tour
  // (PG_DATA.s2), and chapter 8 reads recorded runs with one kind of link removed (assets/trained/<id>-links.json). Nothing
  // here retrains, retrieves or recomputes a score. The annotations (rings, rank badges, the thread a link draws) are drawn on
  // the graph's own canvas, at the positions of the real nodes.

  const stage = window.SECOND_HOP_STAGE;
  if (!stage) return;
  const { trainedUI: T, scene } = stage;
  const families = window.SECOND_HOP_LINKS.families;
  const S2 = window.PG_DATA?.s2;
  const by = id => document.getElementById(id);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const wide = matchMedia("(min-width: 1000px)");
  const roomy = matchMedia("(min-width: 700px)");   // room for a side panel beside the graph (the panel is a sheet above it below this)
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
  const place0 = entry => entry?.dense || 1e9;
  function farthest(f) {   // the answer passage the search only reaches through a link: not a seed, lowest in the meaning search; among equals, the one the GNN ranks best
    const via = f.gold.filter(g => g.via && !g.seed && g.inPool);
    return via.sort((a, b) => place0(b) - place0(a) || (a.gnn || 1e9) - (b.gnn || 1e9) || a.id - b.id)[0] ?? null;
  }
  function chainOf(data, id) {   // the recorded way a passage joined the pool: [seed, hub, ..., passage], one link a hop
    const out = [id];
    let at = id;
    for (let guard = 0; guard < 8; guard++) {
      const via = data.expansion[at];
      if (!via || data.seedIds.has(at)) break;
      at = via[0];
      out.unshift(at);
    }
    return out;
  }
  const kindAt = (data, to) => { const via = data.expansion[to]; return via ? kindsOf(data)[via[1]] : null; };   // the kind of link a passage joined through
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
  function fill(el, text) {   // the same marks inside a panel
    el.replaceChildren();
    let last = 0;
    for (const m of text.matchAll(MARK)) {
      if (m.index > last) el.append(document.createTextNode(text.slice(last, m.index)));
      if (m[1] != null) el.append(h("b", "", m[1]));
      else { const c = h("span", "kind", m[3]); c.style.color = families[m[2]]?.color ?? ""; el.append(c); }
      last = m.index + m[0].length;
    }
    if (last < text.length) el.append(document.createTextNode(text.slice(last)));
    return el;
  }
  function say(text) {
    fill(textBox, text);
    textBox.classList.remove("in");
    void textBox.offsetWidth;
    textBox.classList.add("in");
  }
  const statEl = h("p", "beat-stat"), metaEl = h("div", "beat-meta");
  statEl.hidden = true;
  metaEl.hidden = true;
  metaEl.append(statEl);
  textBox.after(metaEl);   // the number that counts and the evidence counter share one row under the caption
  const syncMeta = () => { metaEl.hidden = statEl.hidden && foundEl.hidden; };
  function stat(to, label, from) {   // a number that counts, beside the evidence counter
    cancelAnimationFrame(statRaf); statRaf = 0;
    if (to == null) { statEl.hidden = true; syncMeta(); return; }
    statEl.hidden = false;
    syncMeta();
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
  const ann = { items: [], reserved: [], top: 70, right: 0, cardRight: true, cardW: 270, cardLeft: 12, railX: 1e9 };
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
  // Text is measured once per (text, width, font) and remembered: the overlay repaints every frame while anything moves, and
  // clipping a long title measures it again and again (the font loading late clears the memory).
  const clipMemo = new Map(), sizeMemo = new Map();
  document.fonts?.ready.then(() => { clipMemo.clear(); sizeMemo.clear(); });
  function clip(ctx, text, max, font = UI) {
    const key = font + "|" + max + "|" + text;
    const hit = clipMemo.get(key);
    if (hit !== undefined) return hit;
    ctx.font = font;
    let out = text;
    if (ctx.measureText(text).width > max) {
      while (out.length > 4 && ctx.measureText(out + "…").width > max) out = out.slice(0, -1);
      out += "…";
    }
    if (clipMemo.size > 600) clipMemo.clear();
    clipMemo.set(key, out);
    return out;
  }
  function size(ctx, text, sub) {
    const key = text + "\u0001" + (sub ?? "");
    const hit = sizeMemo.get(key);
    if (hit) return hit;
    const shown = clip(ctx, text, 250);
    ctx.font = UI;
    const a = ctx.measureText(shown).width;
    let b = 0;
    if (sub) { ctx.font = MONO; b = ctx.measureText(sub).width; }
    const m = { text: shown, sub, w: Math.ceil(Math.max(a, b)) + 22, h: sub ? 40 : 27 };
    if (sizeMemo.size > 400) sizeMemo.clear();
    sizeMemo.set(key, m);
    return m;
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
  // the recorded inputs of one passage: a header, then either a bar a row that grows from the middle (the average of the
  // retrieved passages) or, for a block of many numbers, a strip of cells that sweeps across
  const CARD_W = 270, STRIP_COLS = 32;
  const FOOT_H = 52;   // the reader key under a removal card: a gap and two lines (cardH adds FOOT_H - 8)
  const cardH = item => 40 + (item.strip ? Math.ceil(item.strip.length / STRIP_COLS) * 12 + 16 : item.rows.length * 21) + (item.foot ? FOOT_H - 8 : 0);
  const READERS = [["MLP", "a passage’s own inputs only"], ["GNN", "own inputs + its neighbours"]];
  function card_(ctx, x, y, m, item, alpha, age) {
    rr(ctx, x, y, m.w, m.h, 10);
    ctx.globalAlpha = alpha * .96; ctx.fillStyle = INK; ctx.fill();
    ctx.globalAlpha = alpha * .85; ctx.strokeStyle = item.color; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.globalAlpha = alpha;
    ctx.textBaseline = "alphabetic";
    ctx.fillStyle = item.color; ctx.font = MONO; ctx.fillText(item.title.toUpperCase(), x + 11, y + 17);
    ctx.fillStyle = TEXT; ctx.font = UI; ctx.fillText(clip(ctx, item.sub ?? "for " + item.subject, m.w - 22), x + 11, y + 34);
    if (item.strip) {
      const cw = (m.w - 22) / STRIP_COLS, lines = Math.ceil(item.strip.length / STRIP_COLS);
      item.strip.forEach((z, j) => {
        const reveal = clamp((age * 1.5 - j / item.strip.length) / .12, 0, 1);
        ctx.globalAlpha = alpha * reveal * (.2 + .8 * clamp(Math.abs(z) / 2.5, 0, 1));
        ctx.fillStyle = z < 0 ? VIOLET : GOLD;
        ctx.fillRect(x + 11 + (j % STRIP_COLS) * cw, y + 44 + Math.floor(j / STRIP_COLS) * 12, cw - 1.5, 9);
      });
      ctx.globalAlpha = alpha; ctx.fillStyle = MUTED; ctx.font = MONO; ctx.fillText(item.note ?? "", x + 11, y + 44 + lines * 12 + 7);
      ctx.globalAlpha = 1;
      return;
    }
    const NAME = '500 11px Inter, system-ui, sans-serif';
    const tagged = item.rows.some(row => row.tag);   // a small reader name (MLP / GNN) at the end of the name column
    const nameW = Math.round(m.w * (tagged ? .5 : .46)), tx = x + nameW + 18, tw = m.w - nameW - 18 - 50, mid = tx + tw / 2;
    item.rows.forEach((row, i) => {
      const yy = y + 44 + i * 21, dim = item.hl != null && item.hl !== i ? .38 : 1;
      ctx.globalAlpha = alpha * dim;
      ctx.font = NAME; ctx.fillStyle = item.hl === i ? TEXT : MUTED; ctx.fillText(clip(ctx, row.name, nameW + 2 - (tagged ? 24 : 0), NAME), x + 11, yy + 11);
      if (row.tag) { ctx.font = MONO; ctx.fillStyle = MUTED; ctx.textAlign = "right"; ctx.fillText(row.tag, tx - 6, yy + 11); ctx.textAlign = "left"; }
      ctx.fillStyle = "#ffffff1c"; ctx.fillRect(tx, yy + 4, tw + 6, 6);
      const grow = easeOut(clamp((age - .15 - i * .1) / .55, 0, 1));
      if (row.frac != null) {   // a size: grows from the left
        ctx.fillStyle = row.neg ? VIOLET : GOLD; ctx.fillRect(tx, yy + 4, (tw + 6) * clamp(row.frac, 0, 1) * grow, 6);
      } else {                  // a value against the average: grows from the middle
        ctx.fillStyle = "#ffffff59"; ctx.fillRect(mid - .5, yy + 1, 1, 12);
        const w = clamp(Math.abs(row.z) / 3, 0, 1) * (tw / 2) * grow;
        ctx.fillStyle = row.z < 0 ? VIOLET : GOLD; ctx.fillRect(row.z < 0 ? mid - w : mid, yy + 4, w, 6);
      }
      ctx.fillStyle = TEXT; ctx.font = MONO; ctx.textAlign = "right"; ctx.fillText(row.text ?? sgn(row.z, 1), x + m.w - 10, yy + 11); ctx.textAlign = "left";
    });
    if (item.foot) {   // a key under the rows: what each reader tag means
      item.foot.forEach(([tag, words], i) => {
        const yy = y + 44 + item.rows.length * 21 + 8 + i * 14;
        ctx.globalAlpha = alpha * .9; ctx.font = MONO; ctx.fillStyle = TEXT; ctx.fillText(tag, x + 11, yy + 9);
        ctx.fillStyle = MUTED; ctx.fillText(words, x + 11 + ctx.measureText(tag + "  ").width, yy + 9);
      });
    }
    ctx.globalAlpha = 1;
  }
  // a card never sits on the graph: it takes the column the camera left free (right of the group, or above it on a narrow field)
  function cardSpot(p, m, taken, bounds) {
    if (!ann.cardRight) return { x: Math.min(ann.cardLeft, bounds.x + bounds.w - m.w), y: bounds.y + 4, w: m.w, h: m.h };
    const x = Math.min(bounds.x + bounds.w, ann.railX - 6) - m.w;
    for (const dy of [0, 30, -30, 60, -60, 90, -90, 130, -130, 180, -180]) {
      const r = { x, y: clamp(p.y - m.h / 2 + dy, bounds.y, bounds.y + bounds.h - m.h), w: m.w, h: m.h };
      if (!taken.some(t => hits(r, t))) return r;
    }
    return { x, y: clamp(p.y - m.h / 2, bounds.y, bounds.y + bounds.h - m.h), w: m.w, h: m.h };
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
        const a = typeof item.from === "function" ? item.from() : api.project(item.from);   // an end may be a point on the page (the question), not a passage
        const b = typeof item.to === "function" ? item.to() : api.project(item.to);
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
      if (item.type === "walk") {   // one dot runs along one link, from the passage that lends it (or the question) to the passage it reaches
        const a = typeof item.from === "function" ? item.from() : api.project(item.from);
        const b = api.project(item.to);
        if (!a || !b) continue;
        const raw = still ? 1e9 : now - item.t - (item.delay || 0), dur = item.dur || 760;
        if (raw < 0) { busy = true; continue; }
        const mid = api.curve(a, b, item.slot || 0, item.slots || 1);
        const run = clamp(raw / dur, 0, 1), head = ease(run), launch = clamp(raw / 380, 0, 1), land = clamp((raw - dur) / 640, 0, 1);
        if (launch < 1) {   // a ring leaves the passage that lends the link
          ctx.strokeStyle = item.color; ctx.lineWidth = 1.6; ctx.globalAlpha = (1 - launch) * .8;
          ctx.beginPath(); ctx.arc(a.x, a.y, 5 + 17 * easeOut(launch), 0, 6.2832); ctx.stroke();
        }
        if (land < 1) {
          const start = Math.max(0, head - .42), tail = (run < 1 ? 1 : 1 - land) * .9;   // a tail that follows the dot, and fades once it lands
          ctx.strokeStyle = item.color; ctx.lineWidth = 3.2; ctx.setLineDash([]);
          for (let k = 0; k < 10; k++) {
            const p0 = api.curvePoint(a, mid, b, start + (head - start) * k / 10), p1 = api.curvePoint(a, mid, b, start + (head - start) * (k + 1) / 10);
            ctx.globalAlpha = tail * (k + 1) / 10;
            ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
          }
          if (run < 1) {
            const tip = api.curvePoint(a, mid, b, head);
            ctx.fillStyle = item.color; ctx.globalAlpha = .28; ctx.beginPath(); ctx.arc(tip.x, tip.y, 9, 0, 6.2832); ctx.fill();
            ctx.fillStyle = "#fff6e6"; ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(tip.x, tip.y, 3.8, 0, 6.2832); ctx.fill();
          } else {   // it landed: a burst where the passage joins
            ctx.strokeStyle = item.burst || item.color; ctx.lineWidth = 2.2; ctx.globalAlpha = (1 - land) * .9;
            ctx.beginPath(); ctx.arc(b.x, b.y, 6 + 24 * easeOut(land), 0, 6.2832); ctx.stroke();
            ctx.fillStyle = item.burst || item.color; ctx.globalAlpha = (1 - land) * .32;
            ctx.beginPath(); ctx.arc(b.x, b.y, 10 * (1 - land) + 3, 0, 6.2832); ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
        if (raw < dur + 640) busy = true;
        continue;
      }
      const p = api.project(item.id);
      if (!p) continue;
      if (item.type === "card") {   // the recorded inputs of one passage, as bars that grow beside it
        labels.push({ item, p, m: { w: ann.cardW, h: cardH(item) }, color: item.color, alpha: clamp(age * 3, 0, 1), card: true, age });
        if (age < 1) busy = true;
        continue;
      }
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
      const r = entry.card ? cardSpot(entry.p, entry.m, taken, bounds) : slot(entry.item, entry.p, entry.m, taken, bounds);
      taken.push(r);
      if (!entry.item.noLeader) {
        const edge = nearest(r, entry.p);
        ctx.strokeStyle = entry.color; ctx.globalAlpha = .65 * entry.alpha; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(entry.p.x, entry.p.y); ctx.lineTo(edge.x, edge.y); ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (entry.card) card_(ctx, r.x, r.y, entry.m, entry.item, entry.alpha, entry.age);
      else pill(ctx, r.x, r.y, entry.m, entry.color, entry.alpha);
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
  // The camera frames the graph in the free part of the window. The page is laid out as rectangles (the question pill, the
  // caption card, the link key, the side panel, the controls), and the graph is given whichever free region of the window
  // holds the group being shown biggest: beside the card, above it, or the whole window with the card hidden. Nothing of
  // the group is ever framed under a rectangle, and annotation labels are kept off them too.
  const footEl = document.querySelector(".stage-foot");
  let userCam = false;   // the visitor dragged or zoomed: the camera is theirs until the next step
  let footTop = Infinity;   // the highest the caption has reached in this step
  function setInsets(ids) {
    const fieldEl = by("scene-field");
    if (!fieldEl || !fieldEl.offsetWidth) return;
    const field = fieldEl.getBoundingClientRect();
    const view = stageBody.dataset.view;
    const drawerOn = stageBody.classList.contains("drawer-open");
    const pill = pillEl.getBoundingClientRect();
    const foot = footEl.getBoundingClientRect();
    const footShown = foot.width > 0 && foot.height > 0;
    let top = Math.max(0, pill.bottom - field.top + 6);
    const rail = 40, tools = 56;
    let right = rail;
    if (drawerOn && wide.matches) right = drawer.offsetWidth + 28;
    else if (!chart.hidden && view === "side" && roomy.matches) right = chart.offsetWidth + rail;
    else if (!roomy.matches) right = 20;
    const tr = document.querySelector(".scene-tools")?.getBoundingClientRect();
    const toolsLeft = tr && tr.width && tr.height > tr.width * 1.5 && tr.left - field.left < field.width * .25 ? Math.max(0, tr.right - field.left + 8) : 0;
    const card = viewSpec?.card, cardRight = Boolean(card) && fieldEl.offsetWidth >= 640;   // an input card takes a free column, or the top of a narrow field
    const cardW = cardRight ? CARD_W : Math.min(CARD_W, Math.max(200, fieldEl.offsetWidth - toolsLeft - 60));
    if (card) { if (cardRight) right += cardW + 16; else top += card.h + 10; }
    const base = { left: toolsLeft, right, top, bottom: 0 };
    let next = base;
    if (!drawerOn || wide.matches) {
      // within a step the caption only ever takes more room, never gives it back: the graph is not pushed up and down as the words change
      if (footShown) footTop = Math.min(footTop, foot.top);
      const below = footShown ? Math.max(0, field.bottom - footTop + 10) : 0;
      if (roomy.matches) {
        const beside = Math.max(toolsLeft, footShown ? Math.max(0, foot.right - field.left + 18) : 0);
        // two free regions: the whole width above the caption (the graph sits centred in the window), or beside the caption
        // (taller). The centred band is the rule; the group goes beside the caption only when the band is too short to read a
        // graph in (a wide, low window), and a step keeps its pick, so the graph never swings from one side to the other
        // while the words change.
        const candidates = [{ ...base, bottom: Math.max(below, tools) }, { ...base, left: beside, bottom: tools }];
        const spec = viewSpec ?? { ids: null };   // a close-up, or the whole graph
        const size = scene.scales(spec.ids, candidates, spec.fraction, spec.pad);
        const band = field.height - base.top - candidates[0].bottom;
        if (regionPick == null) regionPick = band < 230 && size[1] > size[0] * 1.2 ? 1 : 0;
        else if (regionPick === 0 && band < 150 && size[1] > size[0]) regionPick = 1;
        next = candidates[regionPick];
      } else {
        const sheet = !chart.hidden && view === "side" ? chart.getBoundingClientRect().bottom - field.top + 6 : 0;
        next = { ...base, top: Math.max(top, sheet), bottom: below };
      }
    }
    scene.setInsets(next);
    ann.top = Math.max(0, pill.bottom - field.top + 8);
    ann.right = 0;
    ann.cardRight = cardRight;
    ann.cardW = cardW;
    ann.cardLeft = Math.max(12, toolsLeft + 4);
    ann.railX = rectIn(by("rail"), field)?.x ?? field.width;
    ann.reserved = [rectIn(footEl, field, 2), rectIn(pillEl, field), rectIn(chart, field, 0), drawerOn ? rectIn(drawer, field, 0) : null,
      rectIn(document.querySelector(".scene-tools"), field), rectIn(by("rail"), field)].filter(Boolean);
  }
  // The camera is one follower inside the scene: this file says what to keep in view (a group, or the whole graph) and in
  // which free region, and the scene eases there once, keeps the group framed as the layout settles, and never cuts back
  // and forth. The moment the visitor drags or zooms, the follower stops and the camera is theirs.
  let viewSpec = null, regionPick = null, settleTimer = 0;
  function applyView(snap = false) {
    setInsets();
    scene.follow(viewSpec ? { ids: viewSpec.ids, fraction: viewSpec.fraction, pad: viewSpec.pad } : { fit: true }, snap);
  }
  function refit(animated = true) {
    userCam = false;
    regionPick = null;   // a new step may pick its free region again; within a step the pick holds
    applyView(!animated || motion.matches);
    clearTimeout(settleTimer);   // once more after the words and panels have taken their sizes
    settleTimer = setTimeout(() => { if (!userCam) applyView(); }, 160);
  }
  // zoom to a group of passages with room for their labels; the follower keeps them framed as the layout settles
  function closeUp(ids, fraction = .9, pad = { x: 84, y: 60 }, card = null) { viewSpec = { ids, fraction, pad, card }; refit(true); }
  const takeCamera = () => { userCam = true; clearTimeout(settleTimer); scene.follow(null); };
  for (const type of ["pointerdown", "wheel", "touchstart"]) by("scene-field").addEventListener(type, takeCamera, { passive: true });
  // dragging the graph fades the caption away so the whole picture can be looked at; it returns when the pointer lifts
  by("scene-field").addEventListener("pointerdown", () => { stageEl.classList.add("is-grabbing"); });
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) addEventListener(type, () => stageEl.classList.remove("is-grabbing"), { passive: true });
  // the caption's height changes with the words and the focus switch: keep the frame in step, unless the camera is the visitor's
  let footTick = 0;
  if ("ResizeObserver" in window) new ResizeObserver(() => {
    cancelAnimationFrame(footTick);
    footTick = requestAnimationFrame(() => { if (!userCam && curC >= 0) applyView(); else setInsets(); });
  }).observe(footEl);
  // Focus: hide the words and keep the graph. The chapter name, steps and Next stay.
  const focusBtn = by("graph-focus");
  function setFocus(on) {
    stageEl.classList.toggle("is-focus", on);
    focusBtn.setAttribute("aria-pressed", String(on));
    focusBtn.textContent = on ? "Show text" : "Hide text";
    refit(true);
  }
  focusBtn.addEventListener("click", () => setFocus(!stageEl.classList.contains("is-focus")));
  function openDrawer(open, quiet = false) {
    if (open) hidePeek();   // the drawer shows the picked passage in full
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
  document.addEventListener("secondhop:pick", () => {
    if (stageBody.classList.contains("drawer-open")) return;   // the open drawer shows the passage itself
    if (curC >= 0 && curC < BEATS.length - 1 && !free) { picking = true; setTimeout(showPeek, 0); return; }   // the app selects it right after this event
    if (stageBody.dataset.view !== "chart") openDrawer(true);
  });
  by("lab-route").addEventListener("click", event => {
    if (event.target.closest("[data-trained-step]")) { if (curC >= 0 && !free) openDrawer(true); }
  });
  by("graph-open-passage").addEventListener("click", () => openDrawer(true));
  openDrawer(false, true);

  // A passage (or a link) clicked on the graph during the tour: a small card beside it says what it is in this question at
  // this point of the story (outside the pool, a search seed, one of the search's best hits, or brought in by a link; from
  // the scores chapter on, its place in each ranker) with the opening of its text, and "Details" opens the drawer at it. It
  // closes with the next step, a click on empty graph, a drag, the drawer or Esc. The last chapter hands the graph over, so
  // there a click opens the drawer as the explorer always did.
  const peek = h("aside", "peek");
  peek.hidden = true;
  peek.setAttribute("aria-label", "The passage you picked");
  document.body.append(peek);
  let picking = false, tap = null, down = null, peekTok = 0;
  const fieldEl0 = by("scene-field");
  fieldEl0.addEventListener("pointerdown", event => { down = { x: event.clientX, y: event.clientY }; }, { capture: true, passive: true });
  fieldEl0.addEventListener("pointermove", event => {
    if (down && event.buttons && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) hidePeek();   // the graph is being dragged
  }, { passive: true });
  fieldEl0.addEventListener("pointerup", event => {   // capture: this runs before the graph turns the click into a pick
    tap = { x: event.clientX, y: event.clientY };
    const still = down && Math.hypot(tap.x - down.x, tap.y - down.y) < 4;
    down = null;
    picking = false;
    if (still) setTimeout(() => { if (!picking) hidePeek(); }, 0);   // a click on empty graph
  }, { capture: true, passive: true });
  addEventListener("keydown", event => { if (event.key === "Escape" && !peek.hidden) hidePeek(); });
  function hidePeek() { peek.hidden = true; peekTok++; }
  const titleOf = (data, id) => data.titles.get(id) ?? "Passage " + id;
  let baseCount = null;
  function peekNode(data, id) {
    const f = facts, node = data.byId.get(id), out = [];
    if (baseCount?.data !== data) baseCount = { data, n: data.pool.filter(p => data.byId.get(p)?.base).length };
    const tags = [];
    if (data.gold.has(id)) tags.push(["gold", f.entity ? "Answer" : "Supporting passage"]);
    if (!node) {
      tags.push(["", "Outside the pool"]);
      out.push("Not one of this question’s **" + num(data.pool.length) + "** " + f.unit + ": the searches did not rank it among their best hits and no link from those brought it in, so neither ranker ever scores it." +
        (data.gold.has(id) ? " The question needed it, and no ranker can win it back." : ""));
    } else {
      const via = data.expansion[id];
      if (data.seedIds.has(id)) {
        tags.push(["violet", "Search seed"]);
        const by2 = [node.dense ? "the meaning search #" + num(node.dense) : "", node.splade ? "the word search #" + num(node.splade) : ""].filter(Boolean);
        out.push("One of the **" + f.seeds + "** search seeds, where the walk starts: " + by2.join(", ") + ".");
      } else if (node.base) {
        tags.push(["", "Search hit"]);
        out.push("One of the **" + num(baseCount.n) + "** best search hits (**#" + num(node.base) + "**), so it is in the pool from the start.");
      } else if (via) {
        const kind = kindsOf(data)[via[1]];
        tags.push(["violet", "Joined by a link"]);
        out.push("The search did not reach it. It joined the pool on hop " + via[2] + " through " + withArticle(kindName(kind)).replace(/^(an?) /, "$1 {" + kind + ":") + "} from **" + esc(titleOf(data, via[0])) + "**.");
      } else out.push("In this question’s pool of **" + num(data.pool.length) + "** " + f.unit + ".");
      if (curC >= BEATS.findIndex(b => b.id === "scores")) {
        out.push("Place among the " + num(data.pool.length) + ": MLP **#" + num(data.ranks.mlp.positions[node.row]) + "**, GNN **#" + num(data.ranks.gnn.positions[node.row]) + "**.");
      }
    }
    return { tags, title: titleOf(data, id), lines: out };
  }
  function peekEdge(data, pick) {
    const { edge, type } = pick, a = titleOf(data, edge.a.id), b = titleOf(data, edge.b.id);
    let rule = "";
    try { rule = T.describe(edge, type) || ""; } catch { rule = ""; }
    const what = { R: "One passage names the other’s title, or both come from the same article.", N: "The two passages share a named entity.",
      K: "One is among the other’s three nearest passages by embedding.", T: "A relation of the movie knowledge base." }[type];
    return { tags: [["kind", families[type]?.label ?? "Link", type]], title: a + " — " + b, lines: [what ?? "", esc(rule)].filter(Boolean) };
  }
  function showPeek() {
    picking = false;
    const raw = T.raw();
    if (!raw || raw.selected == null || !facts) return;
    const { data } = raw;
    const body = raw.edgePick ? peekEdge(data, raw.edgePick) : peekNode(data, raw.selected);
    const mine = ++peekTok;
    peek.replaceChildren();
    const close = h("button", "peek-x", "×");
    close.type = "button";
    close.setAttribute("aria-label", "Close");
    close.addEventListener("click", hidePeek);
    const tags = h("div", "peek-tags");
    for (const [cls, text, kind] of body.tags) {
      const t = h("span", "peek-tag" + (cls ? " " + cls : ""), text);
      if (kind) t.style.color = families[kind]?.color ?? "";
      tags.append(t);
    }
    peek.append(close, tags, h("h3", "", body.title));
    for (const line of body.lines) peek.append(fill(h("p"), line));
    if (!raw.edgePick && !facts.entity) {   // the opening of the passage itself
      const text = h("p", "peek-text", "…");
      peek.append(text);
      window.SECOND_HOP_TRAINED_DATA.passage(data, raw.selected).then(value => {
        if (mine !== peekTok) return;
        const words = String(value ?? "").replace(/\s+/g, " ").trim();
        if (!words) { text.remove(); return; }
        text.textContent = words.length > 230 ? words.slice(0, 220).replace(/\s+\S*$/, "") + " …" : words;
        placePeek();
      }).catch(() => text.remove());
    }
    const more = h("button", "peek-more", "Details →");
    more.type = "button";
    more.addEventListener("click", () => { hidePeek(); openDrawer(true); setTimeout(showProbe, 60); });
    peek.append(more);
    peek.hidden = false;
    placePeek();
  }
  function showProbe() {   // scroll the drawer, not the page (the page's scroll is the tour), to the picked passage's card
    const probeEl = by("trained-probe");
    if (!probeEl || probeEl.hidden) return;
    for (let el = probeEl.parentElement; el && el !== document.body; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 4) {
        el.scrollTo({ top: el.scrollTop + probeEl.getBoundingClientRect().top - el.getBoundingClientRect().top - 12, behavior: motion.matches ? "auto" : "smooth" });
        return;
      }
    }
  }
  function placePeek() {
    if (peek.hidden) return;
    const field = by("scene-field").getBoundingClientRect();
    const pill = pillEl.getBoundingClientRect();
    const w = Math.min(300, innerWidth - 32);
    peek.style.width = w + "px";
    const ph = peek.offsetHeight;
    const top0 = Math.max(field.top, pill.bottom) + 8, bottom0 = field.bottom - 8, left0 = field.left + 12, right0 = field.right - 12;
    if (!roomy.matches || !tap) {   // a phone: under the question, the full width
      peek.style.left = Math.max(16, left0) + "px";
      peek.style.top = top0 + "px";
      peek.style.width = Math.min(innerWidth - 32, right0 - left0) + "px";
      return;
    }
    const keep = [footEl, chart, by("rail"), document.querySelector(".scene-tools")]
      .filter(el => el && !el.hidden && getComputedStyle(el).visibility !== "hidden").map(el => el.getBoundingClientRect()).filter(r => r.width && r.height);
    const overlap = (x, y) => keep.reduce((sum, r) => sum + Math.max(0, Math.min(x + w, r.right) - Math.max(x, r.left)) * Math.max(0, Math.min(y + ph, r.bottom) - Math.max(y, r.top)), 0);
    const { x, y } = tap;
    const spots = [[x + 16, y + 14], [x - 16 - w, y + 14], [x + 16, y - 14 - ph], [x - 16 - w, y - 14 - ph], [x - w / 2, y + 26], [x - w / 2, y - 26 - ph]]
      .map(([sx, sy]) => [clamp(sx, left0, right0 - w), clamp(sy, top0, Math.max(top0, bottom0 - ph))]);
    let best = spots[0], cost = Infinity;
    for (const [sx, sy] of spots) {
      const covers = sx <= x && x <= sx + w && sy <= y && y <= sy + ph ? 1e6 : 0;   // never over the passage itself
      const c = overlap(sx, sy) + covers;
      if (c < cost - .5) { cost = c; best = [sx, sy]; }
    }
    peek.style.left = Math.round(best[0]) + "px";
    peek.style.top = Math.round(best[1]) + "px";
  }
  addEventListener("resize", hidePeek);
  scene.setLook({ alpha: 1.8, width: 1.4, center: .5, calm: true });   // the links read at a glance; the graph sits in the middle of its free region and, once laid out, holds still (the explorer's own look is the default)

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
    foundState.touched = false;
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
  // helpers of the chapters that start from the whole corpus: the evidence counter, the pool's hop waves, why a link is
  // there, what the model is scored on, and the scores moving live. Every number is read from the trained run on screen
  // (T.raw()) or from its recorded input breakdown (T.details()); the only thing drawn rather than recorded is the path a
  // score takes between its two recorded ends (encoder alone -> after the neighbour pass), and the page says so.
  const TD = window.SECOND_HOP_TRAINED_DATA, LK = window.SECOND_HOP_LINKS;
  const R = () => T.raw();
  const view = v => { if (stageBody.dataset.view !== v) { setView(v); refit(); } };
  const fix = (v, d = 2) => (Math.abs(v) < 5 * 10 ** -(d + 1) ? 0 : v).toFixed(d);
  const sgn = (v, d = 2) => { const x = Math.abs(v) < 5 * 10 ** -(d + 1) ? 0 : v; return (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x).toFixed(d); };
  const goldNodes = data => [...data.gold].map(id => data.byId.get(id)).filter(Boolean);
  const kindsOf = data => [data.structural, "N", "K"];
  const unclose = () => { if (viewSpec) { viewSpec = null; refit(true); } };

  // "Evidence found n / g": a counter beside the caption that follows the story chapter by chapter
  const foundEl = h("p", "found"), foundLab = h("span", "found-lab"), foundPips = h("span", "found-pips"), foundNum = h("b", "found-n"), foundSub = h("small", "found-sub");
  foundEl.hidden = true;
  foundEl.append(foundLab, foundPips, foundNum, foundSub);
  metaEl.append(foundEl);
  const foundState = { shown: 0, touched: false, sub: "" };
  function foundShow(n, sub) {
    const g = facts?.golds ?? 0;
    foundState.touched = true;
    if (!foundEl.hidden && foundState.shown === n && (sub == null || sub === foundState.sub)) return;
    foundEl.hidden = false;
    syncMeta();
    foundState.shown = n;
    foundLab.textContent = facts?.entity ? "Answers found" : "Evidence found";
    foundNum.textContent = n + " / " + g;
    foundEl.classList.toggle("is-full", g > 0 && n >= g);
    if (g <= 12) {
      if (foundPips.children.length !== g) foundPips.replaceChildren(...Array.from({ length: g }, () => h("i")));
      [...foundPips.children].forEach((pip, i) => pip.classList.toggle("on", i < n));
    } else foundPips.replaceChildren();
    if (sub != null) { foundState.sub = sub; foundSub.textContent = sub; }
  }
  function found(n, sub) {   // ticks up to n, one passage at a time
    const from = foundEl.hidden ? 0 : foundState.shown;
    foundState.touched = true;
    if (from >= n || motion.matches) { foundShow(n, sub); return; }
    foundShow(from, sub);
    for (let k = from + 1; k <= n; k++) later((k - from) * 320, () => foundShow(k));
  }
  function foundHide() { foundEl.hidden = true; foundState.shown = 0; foundState.touched = false; syncMeta(); }

  // why a link is there: the rule that fired, in the sentence the explorer's own inspector uses
  function why(edge, type) {
    const { data } = R();
    const title = id => data.titles.get(id) ?? "Passage " + id;
    if (type === "T" && edge.relations?.length) return edge.relations.map(([a, b, rel]) => title(a) + " → " + rel + " → " + title(b)).join(" · ");
    const names = type === "N" ? (data.names[edge.key]?.names ?? []) : LK.terms(edge, type, edge.a);
    return LK.explanation(edge, type, { [edge.key]: names });
  }
  function kindStats(data) {   // per kind of link: how many passages joined the pool through it, and how many of those are answers
    const parts = kindsOf(data), out = {};
    for (const [key, [, type]] of Object.entries(data.expansion)) {
      if (data.byId.get(Number(key))?.base) continue;   // a passage the search already held did not join through a link (the hop steps count the same way)
      const kind = parts[type];
      out[kind] ??= { joined: 0, golds: 0 };
      out[kind].joined++;
      if (data.gold.has(Number(key))) out[kind].golds++;
    }
    return out;
  }
  function exampleEdge(data, kind, used = new Set()) {   // a real link of this kind: first one that brought an answer into the pool, else one beside an answer or a seed; never one already shown for another kind
    const parts = kindsOf(data);
    for (const id of data.gold) {
      const via = data.expansion[id];
      if (via && parts[via[1]] === kind) {
        const edge = data.edges.get(TD.edgeKey(via[0], id));
        if (edge?.types.includes(kind) && !used.has(edge.key)) return { edge, from: via[0], to: id, brought: true };
      }
    }
    const score = e => 4 * Number(e.a.supporting || e.b.supporting) + 2 * Number(data.seedIds.has(e.a.id) || data.seedIds.has(e.b.id)) +
      (kind === "N" ? Number(Boolean(data.names[e.key]?.names?.length)) : kind === "K" ? (e.cosine ?? 0) : 0) +
      (used.has(e.key) ? -20 : 0) + (e.types.length === 1 ? 1.5 : 0);
    const best = data.graph.pairs.filter(e => e.types.includes(kind)).sort((a, b) => score(b) - score(a))[0];
    return best ? { edge: best, from: best.a.id, to: best.b.id, brought: false } : null;
  }

  // ---------- the pool, built in the open. The search sets almost everything aside (the sky drains into the pool and the best hits
  // light up in rank order), then each hop of links walks out from the passages already in and brings in the few it reaches.
  // Every walk drawn is a recorded step of the expansion (data.expansion: from, kind of link, hop); a passage the search
  // already held is not new, so only the others count as joining.
  const poolValues = data => new Map(data.graph.nodes.map(node => [node.id, data.seedIds.has(node.id) ? 1 : node.base ? .35 : 0]));
  const baseSize = data => data.graph.nodes.filter(node => node.base).length;
  const baseGolds = data => data.graph.nodes.filter(node => node.base && node.supporting).length;
  const HOP_STEPS = 4;   // one step a hop; a deeper walk is folded into the last step
  const hopSteps = f => Math.min(HOP_STEPS, Math.max(1, f.hops));
  function hopWaves(data) {   // [hop 1's newcomers, hop 2's, ...], each as the link that brought it
    const parts = kindsOf(data);
    const waves = Array.from({ length: Math.max(1, data.construction.setting.hops) }, () => []);
    for (const [key, [from, type, hop]] of Object.entries(data.expansion)) {
      const id = Number(key), node = data.byId.get(id), edge = data.edges.get(TD.edgeKey(from, id));
      if (!node || node.base || !edge || !edge.types.includes(parts[type]) || !waves[hop - 1]) continue;
      waves[hop - 1].push({ edge, from, id, kind: parts[type], slot: edge.types.indexOf(parts[type]), slots: edge.types.length });
    }
    return waves;
  }
  function poolShrink(f) {
    const { data } = R();
    const base = baseSize(data);
    const hits = data.graph.nodes.filter(node => node.base).sort((x, y) => x.base - y.base);
    const values = new Map(data.graph.nodes.map(node => [node.id, 0]));
    const light = k => {   // the best hits light up in order of rank, while the corpus drains in
      const upto = Math.ceil(hits.length * k / 8);
      for (let j = 0; j < upto; j++) values.set(hits[j].id, data.seedIds.has(hits[j].id) ? 1 : .35);
      scene.setSignal({ values: new Map(values), paths: [], focus: null });
    };
    scene.setSignal({ values: new Map(values), paths: [], focus: null });
    for (let k = 1; k <= 8; k++) later(300 + k * 170, () => light(k));
    stat(base, f.unit + " in the pool", f.corpus);
    found(baseGolds(data), "in the " + base + " best search hits");
    if (hits[0]) put({ type: "ring", id: hits[0].id, color: VIOLET, r: 13, label: mark(data, hits[0].id), sub: "best search hit", delay: 1800 });
    say("The search keeps its **" + base + " best hits** and sets the other **" + num(f.corpus - base) + "** aside: **" + num(f.corpus) + " → " + base + "**." +
      (f.hops > 0 ? " Their links come next." : ""));
  }
  function poolHop(f, i) {   // hop i: a dot leaves every passage that lends a link and runs to the passage it brings in
    const { data } = R();
    const waves = hopWaves(data), steps = hopSteps(f), last = i >= steps;
    const earlier = waves.slice(0, i - 1).flat(), wave = waves.slice(i - 1, last ? waves.length : i).flat();
    const base = baseSize(data), before = base + earlier.length, after = before + wave.length;
    const values = poolValues(data);
    for (const item of earlier) values.set(item.id, .78);
    const golds0 = baseGolds(data) + earlier.filter(item => data.gold.has(item.id)).length;
    scene.setSignal({ values: new Map(values), paths: [], focus: null });
    stat(last ? f.pool : after, f.unit + " in the pool", before);
    found(golds0, i === 1 ? "in the " + base + " best search hits" : "in the pool so far");
    const byKind = {};
    for (const item of wave) byKind[item.kind] = (byKind[item.kind] ?? 0) + 1;
    lit(Object.keys(byKind));
    const order = wave.slice().sort((x, y) => Number(data.gold.has(y.id)) - Number(data.gold.has(x.id)));   // the answers land first
    const groups = Math.min(12, Math.max(1, order.length)), per = Math.ceil(order.length / groups), gap = 1700 / groups, run = 760;
    let got = golds0, drawn = 0, labelled = 0;
    for (let g = 0; g * per < order.length; g++) {
      const group = order.slice(g * per, (g + 1) * per), start = 350 + g * gap;
      for (const item of group) if (drawn++ < 36) put({ type: "walk", from: item.from, to: item.id, color: families[item.kind]?.color ?? GOLD, burst: data.gold.has(item.id) ? GOLD : null, slot: item.slot, slots: item.slots, delay: start, dur: run });
      later(start + run, () => {
        for (const item of group) values.set(item.id, .78);
        scene.setSignal({ values: new Map(values), paths: [], focus: null });
        const fresh = group.filter(item => data.gold.has(item.id));
        for (const item of fresh) {
          if (labelled++ < 3) put({ type: "ring", id: item.id, color: GOLD, r: 13, label: mark(data, item.id), sub: "answer · hop " + i, delay: 120 });
          else put({ type: "ring", id: item.id, color: GOLD, r: 11, pulse: false, delay: 120 });
        }
        if (fresh.length) { got += fresh.length; found(got, "in the pool so far"); }
      });
    }
    const said = Object.entries(byKind).sort((x, y) => y[1] - x[1]).map(([kind, n]) => "**" + num(n) + "** through " + chips(kind));
    const answers = wave.filter(item => data.gold.has(item.id)).length;
    const label = last && f.hops > i ? "Hops " + i + " to " + f.hops : "Hop " + i;
    let words = "**" + label + " of " + f.hops + ".** " + (i === 1 ? "Every passage in the pool offers its links" : "The newcomers offer theirs in turn") + ", and a link to a passage the search missed brings it in. " +
      (wave.length ? "**" + num(wave.length) + "** join, " + said.join(", ") + (answers ? "; **" + answers + "** of them " + (answers === 1 ? "is an answer" : "are answers") : "") + "." : "No link leads to a new passage.");
    if (last) words += " **" + num(f.corpus) + " → " + num(f.pool) + ":** " + base + " search hits plus " + num(f.pool - base) + " linked in, and **" + f.goldsInPool + " of the " + f.golds + "** " + noun(f) +
      (f.goldsInPool === 1 ? " is" : " are") + " inside, against " + baseGolds(data) + " in the hits alone.";
    say(words);
  }

  // ---------- the thread: the answers the seeds never hold, and the chains of links that reach them. Every chain is the
  // recorded way the passage joined the pool (data.expansion), seed -> hub -> answer, one link a hop.
  const mark = (data, id) => data.titles.get(id) ?? "Passage " + id;
  const hopOf = (data, id) => data.expansion[id]?.[2] ?? 0;
  const aChip = kind => (/^[aeiou]/i.test(kindName(kind)) ? "an " : "a ") + chip(kind);
  const ranked = f => f.gold.filter(g => g.inPool).sort((a, b) => (a.gnn || 1e9) - (b.gnn || 1e9));
  function threadReach(f) {   // what the search leaves out: every answer outside the seeds, ringed in the whole pool
    view("graph"); T.go(1, false);
    const seedHolds = f.gold.filter(g => g.seed).length;
    const others = f.gold.filter(g => g.inPool && !g.seed);
    found(seedHolds, "in the " + f.seeds + " search seeds");
    if (!others.length) {
      const all = f.gold.filter(g => g.inPool);
      all.forEach((g, i) => put({ type: "ring", id: g.id, color: GOLD, r: 13, label: g.title, sub: "answer · " + lookupNote(f, g), delay: i * 140 }));
      closeUp(all.map(g => g.id), .86, { x: 120, y: 66 });
      say("The search seeds already hold **" + seedHolds + " of the " + f.golds + "** " + noun(f) + ". Here the links add little.");
      return;
    }
    const far = farthest(f) ?? others[0];
    const listed = others.filter(g => g.dense).sort((a, b) => a.dense - b.dense);
    closeUp([...f.seedList.map(s => s.id), ...others.map(g => g.id)], .92, { x: 130, y: 66 });
    f.seedList.forEach((s, i) => put({ type: "ring", id: s.id, color: VIOLET, r: 9, pulse: false, faint: true, delay: i * 50 }));
    const named = new Set([far.id, ...listed.slice(0, 2).map(g => g.id)]);
    others.forEach((g, i) => put({
      type: "ring", id: g.id, color: GOLD, r: 12, dashed: true, delay: 500 + i * 130,
      label: named.has(g.id) ? g.title : undefined,
      sub: named.has(g.id) ? (g.dense ? "meaning search " + rankText(g.dense) : "in neither search list") : undefined,
    }));
    if (others.length === 1) {
      say("The seeds hold **" + seedHolds + " of the " + f.golds + "** " + noun(f) + ". **" + esc(far.title) + "** is not one" +
        (far.dense ? ": the meaning search ranks it " + rankText(far.dense) + "." : ": neither search lists it."));
    } else {
      say("The seeds hold **" + seedHolds + " of the " + f.golds + "** " + noun(f) + ". The other **" + others.length + "** (dashed) are out of reach: " +
        (listed.length ? "the meaning search puts " + (listed.length === 1 ? "one of them" : listed.length + " of them") + " no higher than " + rankText(listed[0].dense) + " and never lists the rest." : "neither search lists any of them."));
    }
  }
  function threadLink(f) {   // one answer, followed back to a seed: every hop of its chain drawn in turn
    view("graph"); T.go(1, false);
    const { data } = R();
    const far = farthest(f);
    if (!far) { found(f.goldsInPool, "in the pool"); say("Links are how a second hop happens: a passage the question never matches, reached from one it does."); return; }
    const chain = chainOf(data, far.id), kinds = [];
    T.select(far.id, { seed: false });
    closeUp(chain, .9, { x: 140, y: 80 });
    chain.forEach((id, i) => {
      const last = i === chain.length - 1;
      let kind = null;
      if (i) {
        kind = kindAt(data, id);
        kinds.push(kind);
        put({ type: "thread", from: chain[i - 1], to: id, color: families[kind]?.color ?? GOLD, label: families[kind]?.label ?? "link", sub: "hop " + i, dur: 1000, delay: 200 + (i - 1) * 1300 });
      }
      put({ type: "ring", id, color: last ? GOLD : VIOLET, r: last ? 13 : 12, pulse: last || !i, label: mark(data, id),
        sub: !i ? lookupNote(f, lookup(f, id) ?? { id }) : last ? "answer · hop " + i : "hop " + i, delay: i ? 1000 + (i - 1) * 1300 : 100 });
    });
    lit(kinds);
    const kind = kinds[kinds.length - 1];
    const edge = data.edges.get(TD.edgeKey(chain[chain.length - 2], far.id));
    const reason = edge ? why(edge, kind).replace(/([^.!?])$/, "$1.") : "";
    const seedHolds = f.gold.filter(g => g.seed).length;
    found(seedHolds, "in the search seeds");
    later(300 + (chain.length - 1) * 1300, () => found(Math.min(f.goldsInPool, seedHolds + 1), "after this chain"));
    if (chain.length === 2) say("**" + esc(far.title) + "** joined through " + aChip(kind) + " from **" + esc(mark(data, chain[0])) + "**. " + (reason ? esc(reason) + " " : "") + "The link, not the question, found it.");
    else say("**" + esc(far.title) + "** is " + (chain.length - 1) + " links from the seed **" + esc(mark(data, chain[0])) + "**: " + kinds.map(aChip).join(", then ") +
      ", by way of **" + esc(mark(data, chain[chain.length - 2])) + "**. " + (reason ? esc(reason) + " " : "") + "The links, not the question, found it.");
  }
  function threadAll(f) {   // every answer at once: the few hubs that open the way to all of them
    view("graph"); T.go(1, false);
    const { data } = R();
    const others = f.gold.filter(g => g.inPool && !g.seed && data.expansion[g.id]);
    const seedHolds = f.gold.filter(g => g.seed).length;
    if (!others.length) {
      found(f.goldsInPool, "in the pool");
      say("Links are how a second hop happens: a passage the question never matches, reached from one it does.");
      return;
    }
    const edges = new Map(), parents = new Map(), inChains = new Set();
    for (const g of others) {
      const chain = chainOf(data, g.id);
      chain.forEach((id, i) => { inChains.add(id); if (i) edges.set(chain[i - 1] + ">" + id, [chain[i - 1], id]); });
      const parent = chain[chain.length - 2];
      parents.set(parent, (parents.get(parent) ?? 0) + 1);
    }
    closeUp([...inChains], .92, { x: 130, y: 72 });
    const hopCount = {};
    [...edges.values()].sort((a, b) => hopOf(data, a[1]) - hopOf(data, b[1])).slice(0, 30).forEach(([from, to]) => {
      const hop = hopOf(data, to), kind = kindAt(data, to);
      hopCount[hop] = (hopCount[hop] ?? 0) + 1;
      put({ type: "thread", from, to, color: families[kind]?.color ?? GOLD, dur: 800, delay: 200 + (hop - 1) * 1300 + hopCount[hop] * 70 });
    });
    const top = [...parents].sort((a, b) => b[1] - a[1]);
    const seedsIn = [...inChains].filter(id => data.seedIds.has(id));
    seedsIn.forEach(id => put({ type: "ring", id, color: VIOLET, r: 10, pulse: false, label: seedsIn.length <= 3 ? mark(data, id) : undefined, sub: seedsIn.length <= 3 ? "search seed" : undefined, delay: 100 }));
    top.filter(([id]) => !data.seedIds.has(id)).forEach(([id, n], i) => put({ type: "ring", id, color: VIOLET, r: 11, pulse: false, label: i < 2 ? mark(data, id) : undefined,
      sub: i < 2 ? "opens the way to " + n : undefined, delay: 900 + i * 120 }));
    const named = new Set(ranked(f).filter(g => !g.seed).slice(0, 3).map(g => g.id));   // three are named; the rest wear their GNN rank only, so the chains stay in view
    others.forEach((g, i) => {
      put({ type: "ring", id: g.id, color: GOLD, r: 12, pulse: false, label: named.has(g.id) ? g.title : undefined, sub: named.has(g.id) ? "answer · GNN #" + g.gnn : undefined, delay: 1400 + i * 110 });
      if (!named.has(g.id) && g.gnn) put({ type: "num", id: g.id, n: g.gnn > 99 ? "99+" : g.gnn, color: GOLD, delay: 1500 + i * 110 });
    });
    lit([...new Set([...edges.values()].map(([, to]) => kindAt(data, to)))]);
    found(seedHolds, "in the search seeds");
    later(1500 + (Math.max(...Object.keys(hopCount).map(Number)) - 1) * 1300, () => found(f.goldsInPool, "once the links are followed"));
    const names = top.slice(0, 3).map(([id, n]) => "**" + esc(mark(data, id)) + "**" + (top.length > 1 ? " (" + n + ")" : "")).join(", ");
    if (others.length === 1) say("The pool now holds **" + f.goldsInPool + " of the " + f.golds + "** " + noun(f) + ": " + seedHolds + " from the search, one by a link. In the pool is not first in line; ranking is what the next chapters are for.");
    else say("All **" + others.length + "** " + noun(f) + " the seeds miss are reached by links, and by few: " + (top.length === 1 ? "one passage opens the way to every one, " : top.length + " passages open the way, ") + names +
      (top.length > 3 ? " and " + (top.length - 3) + " more" : "") + ".");
  }

  // ---------- why each kind of link is there: one real link of each, with the rule that fired
  function reasonsStep(f) {
    view("side");
    T.go(1, false);
    const { data } = R();
    const stats = kindStats(data);
    const kinds = ["S", "R", "T", "N", "K"].filter(k => f.families.includes(k));
    panel("Why a link is there", "Real links of this pool");
    chart.append(h("p", "bc-say", "Every line on the graph is a rule that fired, not a guess. One real link of each kind, and the reason it exists:"));
    const list = h("ol", "bw-list");
    const shown = new Set();
    const picks = kinds.map(kind => {
      const ex = exampleEdge(data, kind, shown);
      if (ex) shown.add(ex.edge.key);
      return { kind, ex };
    });
    const answers = f.entity ? "answer" : "evidence";
    const rows = picks.map(({ kind, ex }, i) => {
      const item = h("li", "bw-row");
      item.style.setProperty("--k", families[kind].color);
      const button = h("button");
      button.type = "button";
      const top = h("span", "bw-top");
      const s = stats[kind];
      top.append(h("i", "bw-dot"), h("b", "", families[kind].label), h("small", "", "+" + num(s?.joined ?? 0) + " joined" + (s?.golds ? " · " + s.golds + " " + answers + (s.golds > 1 && f.entity ? "s" : "") : "")));
      button.append(top);
      if (ex) button.append(h("span", "bw-ends", data.titles.get(ex.from) + "  ↔  " + data.titles.get(ex.to)));
      const body = h("span", "bw-body");
      const inner = h("span", "bw-inner");
      if (ex) inner.append(h("span", "bw-why", why(ex.edge, kind)), ...(ex.brought ? [h("em", "bw-brought", "This link brought an " + answers + " passage into the pool.")] : []));
      else inner.append(h("span", "bw-why", "This pool holds no link of this kind."));
      body.append(inner);
      button.append(body);
      button.setAttribute("aria-expanded", "false");
      button.addEventListener("click", () => { token++; clearTimers(); show(i); });
      item.append(button);
      list.append(item);
      return { item, button };
    });
    chart.append(list);
    chart.append(h("p", "bc-note", "Click a row to see its link on the graph. Counts: passages that joined this pool through that kind of link, and how many of them are needed."));
    function show(i) {
      const { kind, ex } = picks[i];
      rows.forEach((row, j) => { row.item.classList.toggle("is-on", j === i); row.button.setAttribute("aria-expanded", String(j === i)); });
      annClear();
      scene.flash([kind], 2800);
      lit([kind]);
      const color = families[kind].color;
      if (!ex) { unclose(); say("{" + kind + ":" + kindName(kind) + "}: none in this pool."); return; }
      const na = data.titles.get(ex.from), nb = data.titles.get(ex.to);
      closeUp([ex.from, ex.to], .86, { x: 110, y: 70 });
      put({ type: "ring", id: ex.from, color, r: 12, pulse: false, label: na, delay: 150 });
      put({ type: "ring", id: ex.to, color, r: 12, pulse: false, label: nb, delay: 550 });
      put({ type: "thread", from: ex.from, to: ex.to, color, dur: 1000, delay: 250 });
      say("{" + kind + ":" + kindName(kind) + "} — " + esc(why(ex.edge, kind)) + (ex.brought ? " It brought **" + esc(nb) + "** into the pool." : ""));
    }
    show(0);
    kinds.forEach((_, i) => { if (i) later(i * 3800, () => show(i)); });
    later(kinds.length * 3800, () => {
      rows.forEach(row => { row.item.classList.remove("is-on"); row.button.setAttribute("aria-expanded", "false"); });
      annClear();
      lit(kinds);
      unclose();
      say("**" + kinds.length + " kinds of link** join this pool, each by its own rule. A ranker may read any of them; the next chapters show how.");
    });
  }

  // ---------- what the model is scored on: the recorded input blocks, one group at a time, for one passage
  const GROUPS = [
    ["From the search", ["rank", "dense_cos"], "Before any graph: what the two searches already know about each candidate."],
    ["From the seeds", ["topo_STRUCT", "depth_STRUCT", "SEED"], "How close a candidate sits to the seeds, by distance and by meaning."],
    ["From the walks", ["WALK", "DISTS", "WALKF"], "How many routes reach a candidate from the seeds, along each kind of link."],
    ["Learned", ["SEMB", "CHAIN"], "What the model works out for itself from the question and the passage."],
  ];
  function pickCandidate(f, data) {
    const far = farthest(f);
    return data.byId.get(far?.id ?? f.gold.find(g => g.inPool)?.id ?? f.seedList[0]?.id) ?? null;
  }
  const qPoint = () => {   // the foot of the question pill, on the graph's canvas: where a search leaves from
    const field = by("scene-field").getBoundingClientRect(), p = pillEl.getBoundingClientRect();
    return { x: p.left + p.width / 2 - field.left, y: p.bottom - field.top };
  };
  // Helpers of the features chapter. Everything here is read from the links on screen or from the recorded inputs; the
  // route counts and distances are counted on the drawn links to make a feature visible, and the page says so.
  function neighboursOf(data, kinds) {
    const adj = new Map();
    const add = (from, to, edge) => { if (!adj.has(from)) adj.set(from, []); adj.get(from).push([to, edge]); };
    for (const e of data.graph.pairs) {
      if (!e.types.some(t => kinds.includes(t))) continue;
      add(e.a.id, e.b.id, e);
      add(e.b.id, e.a.id, e);
    }
    return adj;
  }
  function routeCounts(data, adj, rounds) {   // routes of 0, 1, 2 ... links from the seeds to each passage
    const layers = [new Map([...data.seedIds].map(id => [id, 1]))];
    for (let r = 0; r < rounds; r++) {
      const next = new Map();
      for (const [id, n] of layers[r]) for (const [to] of adj.get(id) ?? []) next.set(to, (next.get(to) ?? 0) + n);
      layers.push(next);
    }
    return layers;
  }
  function distancesFrom(adj, id, max) {   // links from one passage to the others, breadth first
    const dist = new Map([[id, 0]]);
    let edge = [id];
    for (let d = 1; d <= max; d++) {
      const next = [];
      for (const at of edge) for (const [to] of adj.get(at) ?? []) if (!dist.has(to)) { dist.set(to, d); next.push(to); }
      edge = next;
    }
    return dist;
  }
  // column names as a reader would say them; only words the recorded names already hold, none invented
  const PLAIN = { dense_rr: "meaning search rank", splade_rr: "word search rank", rrf: "combined rank", agreement: "searches agree", is_seed: "is a seed", dense_cos: "question match",
    dist1: "1 link from a seed", dist2: "2 links from a seed", dist3: "3 links from a seed", distunreached: "no seed in reach", seeds_2hop_frac: "seeds within 2 links",
    deg_pool: "links in the pool", deg_global: "links in the corpus", walks2: "2-link routes", component_size: "component size", seed_component: "shares a seed's component" };
  function plain(name) {
    const base = name.replace(/_STRUCT$/, "");
    if (PLAIN[base]) return PLAIN[base];
    return base.replace(/^log_/, "log ").replace(/_h(\d)$/, " · hop $1").replace("ring_qmean", "ring mean match").replace("ring_qmax", "ring best match").replaceAll("_", " ");
  }
  function inputCells(ins, key, row) {   // [raw, z] of one passage for every column of a block
    const cols = ins.blocks[key], width = cols.length;
    const [raw, z] = key === "SEMB" ? ins.readouts.gnn_SEMB : key === "CHAIN" ? ins.readouts.gnn_chains : ins.readouts[key];
    return cols.map(([name, formula], j) => ({ name, formula, raw: raw[row * width + j], z: z ? z[row * width + j] : raw[row * width + j] }));
  }
  function inputRows(ins, key, row, n = 3) {   // the columns of one input block that stand out most for this passage
    return inputCells(ins, key, row).map(c => ({ ...c, name: plain(c.name) })).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, n);
  }

  // One input block, one picture on the graph: the graph takes the colours of that input for every passage, the candidate
  // carries a card with its own recorded values, and the part of the graph the input is about moves.
  function blockVisual(f, data, ins, cand, chain, key) {
    annClear(); scene.flash(null); lit(null);
    T.showInput(key);
    if (key === "SEMB") scene.setSignal(null);   // every passage has one: lighting them all hides the graph
    const name = T.blocks[key][0], title = cand.title;
    const adjS = neighboursOf(data, [data.structural]), adjAll = neighboursOf(data, [data.structural, "N", "K"]);
    const seeds = f.seedList.filter(s => s.rank).sort((a, b) => a.rank - b.rank);
    const entry = lookup(f, cand.id);
    const nodes = data.graph.nodes, isBase = nd => data.seedIds.has(nd.id) || nd.base;
    const hop = nd => (isBase(nd) ? 0 : hopOf(data, nd.id) || 9);
    if (key === "SEMB") put({ type: "card", id: cand.id, title: name, subject: title, strip: inputCells(ins, key, cand.row).map(c => c.z), note: "64 numbers · gold high, violet low", color: GOLD, dur: 1700, delay: 350 });
    else put({ type: "card", id: cand.id, title: name, subject: title, rows: inputRows(ins, key, cand.row), color: GOLD, dur: 1700, delay: 350 });
    put({ type: "ring", id: cand.id, color: GOLD, r: 13, pulse: true });
    let words = "";
    if (key === "rank") {
      seeds.slice(0, 3).forEach((s, j) => {
        put({ type: "thread", from: qPoint, to: s.id, color: VIOLET, dur: 800, delay: 100 + j * 170 });
        put({ type: "num", id: s.id, n: s.rank, color: VIOLET, delay: 700 + j * 170 });
      });
      words = entry?.rank ? "The first search puts **" + esc(title) + "** at **" + rankText(entry.rank) + "**." :
        "**" + esc(title) + "** is in neither search list, so its search inputs are blank: only the links can bring it to the model.";
    } else if (key === "dense_cos") {
      const [raw] = ins.readouts.dense_cos, w = ins.blocks.dense_cos.length;
      const cos = id => raw[data.byId.get(id).row * w];
      const best = seeds[0] && seeds[0].id !== cand.id ? seeds[0] : null;
      put({ type: "thread", from: qPoint, to: cand.id, color: GOLD, label: "meaning match", sub: "cosine " + fix(cos(cand.id)), dur: 1200, delay: 150 });
      if (best) put({ type: "thread", from: qPoint, to: best.id, color: VIOLET, label: "best search hit", sub: "cosine " + fix(cos(best.id)), dur: 1200, delay: 650 });
      words = "How close each passage sits to the question in meaning: **" + fix(cos(cand.id)) + "** for **" + esc(title) + "**" + (best ? ", against **" + fix(cos(best.id)) + "** for the best search hit." : ".");
    } else if (key === "topo_STRUCT") {
      chain.forEach((id, j) => {
        const last = j === chain.length - 1;
        if (j) put({ type: "thread", from: chain[j - 1], to: id, color: families[kindAt(data, id)]?.color ?? GOLD, dur: 800, delay: 200 + (j - 1) * 900 });
        put({ type: "num", id, n: j, color: last ? GOLD : VIOLET, ring: !last, delay: j ? 900 + (j - 1) * 900 : 150 });
      });
      const deg = (adjS.get(cand.id) ?? []).length;
      words = chain.length > 1 ? "**" + esc(title) + "** sits **" + (chain.length - 1) + " link" + (chain.length > 2 ? "s" : "") + "** from its seed (numbers count the hops) and has **" + deg + "** structural link" + (deg === 1 ? "" : "s") + "."
        : "**" + esc(title) + "** is itself a search hit: distance 0.";
    } else if (key === "depth_STRUCT") {
      const level = d => (d === 0 ? 1 : d === 1 ? .72 : d === 2 ? .46 : d === 3 ? .28 : .08);
      const counts = {};
      for (const nd of nodes) { const d = hop(nd); counts[d] = (counts[d] ?? 0) + 1; }
      scene.setSignal({ values: new Map(nodes.map(nd => [nd.id, level(hop(nd))])), paths: [], focus: cand.id });
      const group = hop(cand);
      words = "Passages are grouped by exact distance from the search hits: " + Object.entries(counts).filter(([d]) => d < 9).map(([d, n]) => "**" + num(n) + "** at " + d).join(", ") + ". **" + esc(title) + "** is in the group at **" + group + "**.";
    } else if (key === "SEED") {
      seeds.slice(0, 4).forEach((s, j) => {
        put({ type: "thread", from: cand.id, to: s.id, color: VIOLET, dur: 800, delay: 250 + j * 220 });
        put({ type: "ring", id: s.id, color: VIOLET, r: 9, pulse: false, faint: true, delay: 500 + j * 220 });
      });
      words = "How much **" + esc(title) + "** resembles the search seeds, on average and for its closest one: it is held up against the top " + Math.min(4, seeds.length) + " here.";
    } else if (key === "WALK" || key === "WALKF") {
      const adj = key === "WALK" ? adjS : adjAll;
      const layers = routeCounts(data, adj, 2);
      const level = n => (n ? Math.min(1, .28 + Math.log1p(n) / Math.log1p(14) * .72) : .06);
      const phase = p => {
        const values = new Map(nodes.map(nd => [nd.id, data.seedIds.has(nd.id) ? 1 : p ? level(layers[p].get(nd.id)) : .06]));
        const flows = [];
        if (p) {
          const on = chain[p - 1] != null && chain[p] != null ? data.edges.get(TD.edgeKey(chain[p - 1], chain[p])) : null;
          if (on) flows.push({ edge: on, from: chain[p - 1], amount: 2 });
          for (const [id] of layers[p - 1]) for (const [, edge] of adj.get(id) ?? []) if (flows.length < 26) flows.push({ edge, from: id, amount: 1 });
        }
        scene.setSignal({ values, paths: flows, focus: cand.id });
      };
      phase(0);
      later(900, () => phase(1));
      later(2000, () => phase(2));
      const n2 = layers[2].get(cand.id) ?? 0;
      later(2200, () => put({ type: "ring", id: cand.id, color: GOLD, r: 16, pulse: false, label: n2 + (n2 === 1 ? " route" : " routes") + " from the seeds", sub: "of two links, counted on these links" }));
      words = (key === "WALK" ? "Routes from the seeds along the structural links: walkers set off, one link at a time. " : "The same routes over every kind of link, not only the structural ones. ") +
        "**" + esc(title) + "** is reached by **" + n2 + "** route" + (n2 === 1 ? "" : "s") + " of two links.";
    } else if (key === "DISTS") {
      const dist = distancesFrom(adjS, cand.id, 3);
      const level = d => (d == null ? .07 : d === 0 ? 1 : d === 1 ? .78 : d === 2 ? .5 : .3);
      scene.setSignal({ values: new Map(nodes.map(nd => [nd.id, level(dist.get(nd.id))])), paths: [], focus: cand.id });
      const near = f.seedList.map(s => ({ s, d: dist.get(s.id) })).filter(x => x.d > 0).sort((a, b) => a.d - b.d);
      near.slice(0, 8).forEach((x, j) => put({ type: "num", id: x.s.id, n: x.d, color: VIOLET, ring: true, delay: 250 + j * 120 }));
      words = near.length ? "How far the seeds are from **" + esc(title) + "**: **" + near.length + "** of the " + f.seeds + " lie within three links, the nearest at **" + near[0].d + "**."
        : "No seed lies within three structural links of **" + esc(title) + "**.";
    } else if (key === "SEMB") {
      put({ type: "thread", from: qPoint, to: cand.id, color: GOLD, label: "question and passage", sub: "read together", dur: 1400, delay: 150 });
      words = "The model reads the question and **" + esc(title) + "** together and keeps 64 numbers about how they fit; each checkpoint learns its own.";
    } else if (key === "CHAIN") {
      const kinds = [];
      chain.forEach((id, j) => {
        if (!j) return;
        const kind = kindAt(data, id);
        kinds.push(kind);
        put({ type: "thread", from: chain[j - 1], to: id, color: families[kind]?.color ?? GOLD, label: families[kind]?.label ?? "link", sub: "link " + j, dur: 900, delay: 200 + (j - 1) * 1000 });
      });
      words = kinds.length ? "The kinds of link on the way from a seed to **" + esc(title) + "**: " + kinds.map(kindName).join(", then ") + ". The model learns which sequences point at answers." : "**" + esc(title) + "** is a search hit: no chain.";
    }
    say("**" + name + ".** " + words);
  }

  // ---------- "without this input", read per answer from the recorded removal tests: the same checkpoint on the same pool with one
  // input block hidden, nothing retrained. The model is always given every input; the test only asks what each one is worth.
  const groupOf = key => GROUPS.findIndex(g => g[1].includes(key));
  const place = p => "#" + num(p);
  const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);
  function withoutInput(data, ins, golds, key) {
    const cut = ins.ablations?.[key];
    if (!cut || !golds.length) return null;
    const read = (full, ranked) => {
      const rows = golds.map(nd => ({ nd, from: full.positions[nd.row], to: ranked.positions[nd.row] }));
      for (const r of rows) r.d = r.to - r.from;
      const furthest = list => list.reduce((a, b) => (b.d > a.d ? b : a));
      const held = rows.filter(r => r.from <= 10);   // the one named is, when it moves at all, an answer the model had found (top ten)
      const worst = held.length && furthest(held).d >= 3 ? furthest(held) : furthest(rows);
      const best = rows.reduce((a, b) => (b.d < a.d ? b : a));
      return { rows, worst, best, mean: rows.reduce((s, r) => s + r.d, 0) / rows.length, big: Math.max(worst.d, -best.d), top5: rows.filter(r => r.to <= 5).length };
    };
    // both readers are tested; the one this input matters more to leads (ties go to the GNN, the final reader)
    const w = { gnn: read(data.ranks.gnn, cut[1]), mlp: read(data.ranks.mlp ?? data.ranks.gnn, cut[0]) };
    w.lead = w.mlp.big > w.gnn.big ? "mlp" : "gnn";
    w.other = w.lead === "mlp" ? "gnn" : "mlp";
    w.at = w.lead === "mlp" ? 0 : 1;   // its place in the recorded pair [MLP, GNN]
    return w;
  }
  const MODEL = { gnn: "GNN", mlp: "MLP" };
  const peak = w => w[w.lead];
  const shift = r => (r.from === r.to ? "holds at " + place(r.from) : place(r.from) + " → " + place(r.to));
  function withoutText(name, w) {   // one sentence: what hiding this input does to the answers, named, in the reader it hits hardest
    const g = peak(w), o = w[w.other], who = MODEL[w.lead];
    if (g.worst.d >= 3) {
      const also = g.rows.filter(r => r !== g.worst && r.d >= 3).length;
      const twin = o.rows.find(r => r.nd.id === g.worst.nd.id);
      return "Without **" + name + "**, **" + esc(g.worst.nd.title) + "** falls from **" + place(g.worst.from) + "** to **" + place(g.worst.to) + "** in the " + who + "’s ranking" +
        (also ? ", and " + plural(also, "other answer") + (also === 1 ? " falls" : " fall") + " too" : "") +
        (twin ? " (" + MODEL[w.other] + ": " + shift(twin) + ")" : "") + "." +
        (w.lead === "mlp" && twin && twin.d <= 1 ? " The GNN also reads its neighbours, which can cover for a hidden input." : "");
    }
    if (g.best.d <= -3) return "Without **" + name + "** no answer falls far in the " + who + ", and **" + esc(g.best.nd.title) + "** even climbs from " + place(g.best.from) + " to " + place(g.best.to) + ": here that input pulled the other way.";
    return g.big === 0 ? "Without **" + name + "** no answer moves at all, in the MLP or the GNN: the other inputs say the same thing, so it is covered here."
      : "Without **" + name + "** no answer moves more than " + plural(g.big, "place") + " in the MLP or the GNN: the other inputs cover for it here.";
  }
  const moveText = g => (g.worst.d >= -g.best.d ? (g.worst.d >= 3 ? "▼ " + g.worst.d : g.big ? "±" + g.big : "same") : g.best.d <= -3 ? "▲ " + -g.best.d : "±" + g.big);
  function worstRing(w, name) {   // the answer that falls furthest, named on the graph
    const g = peak(w);
    ann.items = ann.items.filter(item => item.tag !== "worst");
    if (g.worst.d < 3) return;
    put({ type: "ring", tag: "worst", id: g.worst.nd.id, color: VIOLET, r: 15, pulse: false, label: g.worst.nd.title, sub: place(g.worst.from) + " → " + place(g.worst.to) + " without " + name.toLowerCase() + " (" + MODEL[w.lead] + ")", delay: 250 });
  }
  // the end of a feature group: hide each of its inputs in turn and say what the answers lose
  function groupLoss(data, ins, k, keys) {
    const golds = goldNodes(data);
    const tests = keys.map(key => ({ key, name: T.blocks[key][0], w: withoutInput(data, ins, golds, key) })).filter(t => t.w);
    if (!tests.length) return;
    annClear(); scene.flash(null); lit(null);
    // the step's frame already holds the answers (featuresStep put them in it): the card changes, the camera does not move
    const cardSpec = { w: CARD_W, h: 40 + tests.length * 21 + FOOT_H - 8 };
    if (viewSpec && userCam) { viewSpec.card = cardSpec; setInsets(); }
    else closeUp(viewSpec ? viewSpec.ids : golds.map(n => n.id), .92, { x: 92, y: 50 }, cardSpec);
    const top = tests.reduce((a, b) => (peak(b.w).big > peak(a.w).big ? b : a));
    const max = Math.max(1, ...tests.map(t => peak(t.w).big));
    const anchor = peak(top.w).worst.d >= 3 ? peak(top.w).worst.nd : golds[0];
    put({ type: "card", id: anchor.id, noLeader: true, title: "Without this group", sub: "biggest move of any answer", color: GOLD, dur: 900, delay: 100, foot: READERS,
      rows: tests.map(t => ({ name: t.name, frac: peak(t.w).big / max, neg: peak(t.w).worst.d < -peak(t.w).best.d, text: moveText(peak(t.w)), tag: peak(t.w).big ? MODEL[t.w.lead] : null })) });
    worstRing(top.w, top.name);
    if (peak(top.w).big < 3) say("Hide any of **" + tests.map(t => t.name).join("**, **") + "**, one at a time, and no answer moves more than " + plural(peak(top.w).big, "place") + " in the MLP or the GNN: the other inputs cover for them in this question.");
    else say(withoutText(top.name, top.w) + (tests.length > 1 ? " That is the biggest effect of this group’s " + tests.length + " inputs." : ""));
  }

  function featuresStep(f, k) {
    if (k === 4) { worthStep(f); return; }
    view("graph");
    T.go(2, false);
    const { data } = R();
    const mine = token;
    const cand = pickCandidate(f, data);
    say((k === 0 ? "Both readers get every input, in four groups: the **MLP** scores each passage from its own inputs alone, the **GNN** adds what its neighbours say. Afterwards each input is hidden once to see what it buys. " : "") + GROUPS[k][2]);
    if (!cand) return;
    T.select(cand.id, {});
    const chain = chainOf(data, cand.id);
    // the view holds everything the blocks draw to: the chain, the four best-ranked seeds and the three seeds nearest by links
    const dist = distancesFrom(neighboursOf(data, [data.structural]), cand.id, 3);
    const byRank = f.seedList.filter(s => s.rank).sort((a, b) => a.rank - b.rank).slice(0, 4).map(s => s.id);
    const nearest = f.seedList.map(s => ({ id: s.id, d: dist.get(s.id) })).filter(x => x.d > 0).sort((a, b) => a.d - b.d).slice(0, 3).map(x => x.id);
    const around = [...new Set([...byRank, ...nearest])];
    // one frame for the whole step: the chain, the seeds it reads, and the answers its removal tests end on
    closeUp([...new Set([...chain, ...around, ...goldNodes(data).map(n => n.id)])], .92, { x: 92, y: 50 }, { w: CARD_W, h: 103 });
    T.details().then(ins => {
      if (mine !== token) return;
      const keys = GROUPS[k][1].filter(key => ins.blocks[key]);
      if (!keys.length) { say("This run records no inputs of this kind."); return; }
      keys.forEach((key, i) => later(120 + i * 4200, () => blockVisual(f, data, ins, cand, chain, key)));
      later(120 + keys.length * 4200, () => groupLoss(data, ins, k, keys));
    }).catch(() => { if (mine === token) say("The input breakdown could not be loaded."); });
  }

  // the last step: what each input is worth. One card of bars on the graph's free column, and the answers wear their rank
  // while one input at a time is taken away (the recorded removal tests: same checkpoint, same pool, nothing retrained)
  function worthStep(f) {
    view("graph");
    T.go(2, false);
    const { data } = R();
    const mine = token;
    const golds = goldNodes(data).sort((a, b) => data.ranks.gnn.positions[a.row] - data.ranks.gnn.positions[b.row]);
    const cap = by("scene-field").offsetWidth < 640 ? 5 : 10;
    say("Both readers get every input. The **MLP** scores each passage from its own inputs alone; the **GNN** starts from that score and adds a correction read from its neighbours. Hide one input at a time on the same checkpoint and pool: each row names the reader it moves more. Recorded, nothing retrained.");
    closeUp(golds.map(n => n.id), .92, { x: 92, y: 50 }, { w: CARD_W, h: 40 + cap * 21 + FOOT_H - 8 });
    T.details().then(ins => { if (mine === token) worth(ins); }).catch(() => { if (mine === token) say("The input breakdown could not be loaded."); });

    function badges(ranks) {   // every answer wears its rank under the removal test
      ann.items = ann.items.filter(item => item.type !== "num" && item.tag !== "worst");
      golds.slice(0, 8).forEach((nd, i) => {
        const p = ranks.positions[nd.row];
        put({ type: "num", id: nd.id, n: p > 99 ? "99+" : p, color: p <= 5 ? GOLD : MUTED, ring: p <= 5, delay: i * 50, dur: 450 });
      });
    }
    function worth(ins) {
      const rankOf = m => data.ranks[m] ?? data.ranks.gnn;
      const topOf = m => golds.filter(n => rankOf(m).positions[n.row] <= 5).length;
      const full = { top5: topOf("gnn") };
      // the inputs that move the answers most, then shown in the order of the four groups so each kind of input is met in turn
      const items = Object.keys(ins.blocks).filter(key => ins.ablations?.[key]).map(key => ({ key, name: T.blocks[key][0], group: groupOf(key), w: withoutInput(data, ins, golds, key) }))
        .filter(it => it.w).sort((a, b) => peak(b.w).mean - peak(a.w).mean).slice(0, cap).sort((a, b) => a.group - b.group || peak(b.w).mean - peak(a.w).mean);
      if (!items.length || !golds.length) { say("This run records no removal tests."); return; }
      const max = Math.max(1e-9, ...items.map(it => Math.abs(peak(it.w).mean)));
      const card = put({ type: "card", id: golds[0].id, noLeader: true, title: "Without one input", sub: "change in answers’ average rank", hl: null, color: GOLD, dur: 1500, delay: 250, foot: READERS,
        rows: items.map(it => ({ name: it.name, frac: Math.abs(peak(it.w).mean) / max, neg: peak(it.w).mean < 0, text: sgn(peak(it.w).mean, 1), tag: MODEL[it.w.lead] })) });
      found(full.top5, "GNN top five, every input");
      badges(data.ranks.gnn);
      let at = 2600;
      const times = items.map(it => { const t = at; at += peak(it.w).big < 3 ? 1500 : 2800; return t; });
      items.forEach((it, i) => later(times[i], () => {
        card.hl = i;
        badges(ins.ablations[it.key][it.w.at]);
        worstRing(it.w, it.name);
        found(peak(it.w).top5, MODEL[it.w.lead] + " top five, without " + it.name.toLowerCase() + " (every input: " + topOf(it.w.lead) + ")");
        say("**" + GROUPS[it.group][0] + ".** " + withoutText(it.name, it.w));
        scene.setOverlay(paint);
      }));
      later(at, () => {
        card.hl = null;
        badges(data.ranks.gnn);
        found(full.top5, "GNN top five, every input");
        const top = items.reduce((a, b) => (peak(b.w).worst.d > peak(a.w).worst.d ? b : a));
        const quiet = items.filter(it => peak(it.w).big < 3).length;
        say(peak(top.w).worst.d >= 3
          ? withoutText(top.name, top.w) + " That is the hardest hit" + (quiet ? "; " + plural(quiet, "input") + (quiet === 1 ? " is" : " are") + " covered by the others in this question" : "") + ". Recorded, not retrained."
          : "In this question every input is covered by the others: hide any one and no answer moves more than a couple of places. Recorded, not retrained.");
        scene.setOverlay(paint);
      });
    }
  }

  // ---------- the scores, live: encoder alone -> after the neighbour pass; the answer passages climb as the numbers move
  function liveRanks(a, b, p) {
    const n = a.length, vals = new Float32Array(n);
    for (let i = 0; i < n; i++) vals[i] = a[i] + (b[i] - a[i]) * p;
    const order = Array.from(vals.keys()).sort((x, y) => vals[y] - vals[x] || x - y);
    const positions = new Uint32Array(n);
    order.forEach((row, place) => { positions[row] = place + 1; });
    return { vals, order, positions };
  }
  function scoreRows(data) {   // the answers, then the best of each reader: enough rows to see who climbs
    const { local, gnn } = data.ranks;
    const picked = new Set(goldNodes(data).sort((a, b) => gnn.positions[a.row] - gnn.positions[b.row]).slice(0, 6).map(n => n.row));
    for (const r of [...gnn.order.slice(0, 8), ...local.order.slice(0, 4)]) { if (picked.size >= 10) break; picked.add(r); }
    return [...picked].map(r => data.graph.nodes[r]);
  }
  function scoresStep(f, k) {
    view("side");
    T.go(3, false);
    const { data } = R();
    const { local, gnn, rrf } = data.ranks;
    const mine = token;
    const rows = scoreRows(data), golds = goldNodes(data);
    const climber = golds.slice().sort((a, b) => (local.positions[b.row] - gnn.positions[b.row]) - (local.positions[a.row] - gnn.positions[a.row]))[0] ?? rows[0];
    if (climber) T.select(climber.id, {});
    const ends = rows.flatMap(nd => [local.values[nd.row], gnn.values[nd.row]]);
    const lo = Math.min(...ends), hi = Math.max(...ends), span = Math.max(1e-9, hi - lo);
    const top5 = live => golds.filter(n => live.positions[n.row] <= 5).length;
    const sub = nd => (nd.supporting ? (f.entity ? "answer" : "evidence") + " · " : "") + "first search #" + rrf.positions[nd.row];

    if (k === 2) {   // where a final score comes from: encoder + the neighbours' correction
      panel("Where a score comes from", "Scores · 3 of 3");
      chart.append(h("p", "bc-say", "The final score is the encoder’s own score plus a correction learned from the neighbours."));
      const table = h("div", "bs-table");
      const headRow = h("div", "bs-tr bs-th");
      headRow.append(h("span", "", "Passage"), h("span", "", "Encoder"), h("span", "", "Correction"), h("span", "", "Final"));
      table.append(headRow);
      const maxCor = Math.max(1e-9, ...rows.map(nd => Math.abs(gnn.values[nd.row] - local.values[nd.row])));
      const subs = [];
      const lines = rows.slice().sort((a, b) => gnn.positions[a.row] - gnn.positions[b.row]).map((nd, i) => {
        const enc = local.values[nd.row], fin = gnn.values[nd.row], cor = fin - enc;
        const tr = h("div", "bs-tr" + (nd.supporting ? " is-gold" : ""));
        tr.style.setProperty("--i", String(i));
        const name = h("span", "bs-name");
        name.append(h("b", "", nd.title));
        const small = h("small", "", sub(nd));
        name.append(small);
        subs.push([nd, small]);
        const bar = h("span", "bs-cor"), fill = h("i", cor < 0 ? "neg" : "");
        bar.append(fill, h("em", "", sgn(cor)));
        const w = Math.abs(cor) / maxCor * 50;
        fill.style.left = (cor < 0 ? 50 - w : 50) + "%";
        fill.dataset.w = w.toFixed(1);
        tr.append(name, h("span", "bs-num", fix(enc)), bar, h("span", "bs-num bs-fin", fix(fin) + " · #" + gnn.positions[nd.row]));
        table.append(tr);
        return { tr, fill };
      });
      chart.append(table);
      chart.append(h("p", "bc-note", "Encoder: the GNN’s score from the passage’s own inputs. Correction: what its neighbours’ messages add. Both recorded; final = encoder + correction."));
      lines.forEach((l, i) => later(200 + i * 160, () => { l.tr.classList.add("is-on"); afterPaint(() => { l.fill.style.width = l.fill.dataset.w + "%"; }); }));
      found(golds.filter(n => gnn.positions[n.row] <= 5).length, "GNN top five, after the neighbours");
      if (climber) say("Take **" + esc(climber.title) + "**: encoder **" + fix(local.values[climber.row]) + "**, correction **" + sgn(gnn.values[climber.row] - local.values[climber.row]) + "**, final **" + fix(gnn.values[climber.row]) + "** — " + (local.positions[climber.row] === gnn.positions[climber.row] ? "rank stays #" + gnn.positions[climber.row] : "rank #" + local.positions[climber.row] + " → #" + gnn.positions[climber.row]) + ".");
      T.details().then(ins => {
        if (mine !== token) return;
        for (const [nd, small] of subs) {
          const m = ins.neighbours[nd.row]?.[0];
          if (!m) continue;
          const [from, mask, alt] = m;
          small.textContent = sub(nd) + " · strongest neighbour: " + (data.titles.get(from) ?? "#" + from) + " (" + TD.kinds(data.structural, mask).map(kindName).join(", ") + ") " + sgn(alt - gnn.values[nd.row]) + " if removed";
        }
      }).catch(() => {});
      return;
    }

    panel("Scores, live", "Scores · " + (k + 1) + " of 3");
    chart.append(h("p", "bc-say", k === 0 ? "Each candidate gets a score from its own inputs alone: the GNN’s encoder." : "Every candidate now reads its neighbours. Watch the scores move and the order change."));
    const ROWH = 46;
    const list = h("ol", "bs-list");
    list.style.height = rows.length * ROWH + "px";
    const els = rows.map(nd => {
      const li = h("li", "bs-row" + (nd.supporting ? " is-gold" : ""));
      li.style.height = ROWH + "px";
      const rk = h("b", "bs-rank"), name = h("span", "bs-name"), fill = h("i"), val = h("em", "bs-val");
      name.append(h("b", "", nd.title), h("small", "", sub(nd)));
      const bar = h("span", "bs-bar");
      bar.append(fill);
      li.append(rk, name, bar, val);
      list.append(li);
      return { nd, li, rk, fill, val };
    });
    chart.append(list);
    const note = h("p", "bc-note", k === 0 ? "Scores are the model’s own, recorded. Rank is among all " + num(data.pool.length) + " candidates." :
      "Both ends are recorded scores: the encoder alone, and after the neighbour pass. The path between them is drawn to show the change, not a recorded step.");
    chart.append(note);
    function paint(p) {
      const live = liveRanks(local.values, gnn.values, p);
      const order = els.map((_, i) => i).sort((a, b) => live.vals[els[b].nd.row] - live.vals[els[a].nd.row]);
      order.forEach((idx, place) => { els[idx].li.style.transform = "translateY(" + place * ROWH + "px)"; });
      for (const e of els) {
        const s = live.vals[e.nd.row];
        e.rk.textContent = "#" + live.positions[e.nd.row];
        e.fill.style.width = ((s - lo) / span * 100).toFixed(1) + "%";
        e.val.textContent = fix(s);
        e.li.classList.toggle("in-five", live.positions[e.nd.row] <= 5);
      }
      foundShow(top5(live), k === 0 ? "GNN encoder alone, top five" : "top five as the scores move");
      return live;
    }
    const pulse = (p, paths) => {   // the graph's brightness follows the interpolated order; the neighbours' messages travel
      const live = liveRanks(local.values, gnn.values, p);
      scene.setSignal({ values: new Map(data.graph.nodes.map(nd => [nd.id, 1 / (1 + (live.positions[nd.row] - 1) * .1)])), paths, focus: climber?.id ?? null });
    };
    paint(0);
    pulse(0, []);
    if (k === 0) {
      say("Alone, the encoder holds **" + top5(liveRanks(local.values, gnn.values, 0)) + " of the " + f.golds + "** " + noun(f) + " in its top five. Nothing has read a neighbour yet.");
      return;
    }
    say("Messages travel along the links; each candidate’s score gets a correction. Encoder alone: **" + top5(liveRanks(local.values, gnn.values, 0)) + "** of the " + f.golds + " in the top five.");
    const dur = motion.matches ? 0 : 3600, t0 = performance.now() + 700;
    const tick = now => {
      if (mine !== token || !chart.isConnected) return;
      const t = dur ? clamp((now - t0) / dur, 0, 1) : 1;
      paint(ease(t));
      if (t < 1) rafId = requestAnimationFrame(tick); else done();
    };
    const done = () => {
      const n = top5(liveRanks(local.values, gnn.values, 1)), was = top5(liveRanks(local.values, gnn.values, 0));
      say("After the neighbour pass the GNN holds **" + n + " of the " + f.golds + "** " + noun(f) + " in its top five" + (n !== was ? " (encoder alone: " + was + ")." : "."));
    };
    T.details().then(ins => {
      if (mine !== token) return;
      const msgs = (climber ? ins.neighbours[climber.row] ?? [] : []).slice(0, 6);
      const paths = msgs.map(([from, , alt]) => { const edge = data.edges.get(TD.edgeKey(climber.id, from)); return edge ? { edge, from, amount: gnn.values[climber.row] - alt } : null; }).filter(Boolean);
      if (paths.length) closeUp([climber.id, ...paths.map(p => p.from)], .86, { x: 90, y: 64 });
      for (let i = 0; i < 4; i++) later(700 + i * 900, () => pulse(ease((i + 1) / 4), paths));
    }).catch(() => { for (let i = 0; i < 4; i++) later(700 + i * 900, () => pulse(ease((i + 1) / 4), [])); });
    if (dur) rafId = requestAnimationFrame(tick); else { paint(1); done(); }
  }

  // ====================================================================================================================
  // the chapters: each has a setup (the state of the graph) and steps (what scrolling reveals, one after another)
  const BEATS = [
    {
      id: "haystack", name: "The haystack", page: "haystack", view: "graph",
      setup(f) { setView("graph"); allLinks(); openDrawer(false, true); T.go(0, false); refit(); },
      steps: [
        f => {
          T.go(0, false);
          stat(f.corpus, f.unit + " in the corpus", 0);
          found(0, "nothing read yet");
          const needed = f.gold.filter(g => g.inPool);   // where the answers hide among everything: a beacon on each, the first one named
          needed.forEach((g, j) => put(j ? { type: "ring", id: g.id, color: GOLD, r: 8, pulse: false, faint: true, delay: 1100 + j * 110 } :
            { type: "ring", id: g.id, color: GOLD, r: 15, label: "the " + f.golds + " " + noun(f), sub: "hidden among " + num(f.corpus), delay: 1000 }));
          say("This is the whole corpus: **" + num(f.corpus) + "** " + f.unit + ". Somewhere in it are the **" + f.golds + "** " + noun(f) + " the question needs, and reading every one is not an option.");
        },
        f => {
          T.go(0, false);
          const seeds = [...f.seedList].filter(s => s.rank).sort((a, b) => a.rank - b.rank);
          closeUp(f.seedList.map(s => s.id), .9, { x: 110, y: 64 });
          f.seedList.forEach((s, i) => {   // the question's searches leave its pill and run to the seeds, which light up as they arrive
            put({ type: "walk", from: qPoint, to: s.id, color: VIOLET, delay: 120 + i * 110, dur: 900 });
            put({ type: "ring", id: s.id, color: VIOLET, r: 10, pulse: false, faint: true, delay: 1000 + i * 110 });
          });
          seeds.slice(0, 5).forEach((s, i) => put({ type: "num", id: s.id, n: s.rank, color: VIOLET, delay: 1200 + i * 160 }));
          if (seeds[0]) put({ type: "ring", id: seeds[0].id, color: VIOLET, r: 13, label: seeds[0].title, sub: "closest to the question", delay: 1300 });
          stat(f.seeds, "search seeds", 0);
          found(f.gold.filter(g => g.seed).length, "in the " + f.seeds + " search seeds");
          say("Two searches read the question, one for **meaning** and one for **words**. Their best hits, the **" + f.seeds + " seeds**, light up.");
        },
      ],
    },
    {
      id: "pool", name: "Build the pool", page: "haystack", view: "graph",
      count: f => 1 + hopSteps(f),   // the shrink, then one walk step a hop
      setup(f) { setView("graph"); allLinks(); openDrawer(false, true); refit(); },
      steps: [
        f => { T.go(1, false); poolShrink(f); },
        ...Array.from({ length: HOP_STEPS }, (_, k) => f => { T.go(1, false); poolHop(f, k + 1); }),
      ],
    },
    {
      id: "thread", name: "Follow the thread", page: "thread", view: "graph",
      count: () => 3,
      setup(f) { setView("graph"); allLinks(); openDrawer(false, true); T.go(1, false); refit(); },
      steps: [f => threadReach(f), f => threadLink(f), f => threadAll(f)],
    },
    {
      id: "why", name: "Why a link is there", page: "haystack", view: "side",
      count: () => 1,
      setup(f) { setView("side"); allLinks(); openDrawer(false, true); T.go(1, false); refit(); },
      steps: [f => reasonsStep(f)],
    },
    {
      id: "features", name: "What it is scored on", page: "rankers", view: "graph",
      count: () => 5,
      setup(f) { setView("graph"); allLinks(); openDrawer(false, true); T.go(2, false); refit(); },
      steps: [f => featuresStep(f, 0), f => featuresStep(f, 1), f => featuresStep(f, 2), f => featuresStep(f, 3), f => featuresStep(f, 4)],
    },
    {
      id: "scores", name: "Scores, live", page: "rankers", view: "side",
      count: () => 3,
      setup(f) { setView("side"); allLinks(); openDrawer(false, true); T.go(3, false); refit(); },
      steps: [f => scoresStep(f, 0), f => scoresStep(f, 1), f => scoresStep(f, 2)],
    },
    {
      id: "rankers", name: "Meet the rankers", page: "rankers", view: "side",
      setup(f) { setView("side"); allLinks(); openDrawer(false, true); T.go(1, false); T.lens("gnn"); ladders(f); refit(); },
      steps: [
        f => {
          T.go(1); setLane(["first"]);
          topFive(f, f.ladders.first, "first search", "rank", "first");
          found(f.top5.first, "first search, top five");
          say("Before any model: the search’s own top five holds **" + f.top5.first + " of the " + f.golds + "** " + noun(f) + ". Gold rings are answers.");
        },
        f => {
          T.go(3); T.lens("mlp"); setLane(["mlp"]);
          topFive(f, f.ladders.mlp, "MLP", "rank", "first search");
          found(f.top5.mlp, "MLP, top five");
          say("The **MLP** reads each candidate alone and holds **" + f.top5.mlp + "** of the " + f.golds + " " + noun(f) + " in its top five (first search: " + f.top5.first + ").");
        },
        f => {
          T.go(3); T.lens("gnn"); setLane(["gnn"]);
          topFive(f, f.ladders.gnn, "GNN", "mlp", "MLP");
          found(f.top5.gnn, "GNN, top five");
          T.play();
          scene.flash(f.families, 2200);
          lit(f.families);
          say("The **GNN** also reads its neighbours: messages travel along the links, and it holds **" + f.top5.gnn + "** of the " + f.golds + " " + noun(f) + " (MLP: " + f.top5.mlp + ").");
        },
      ],
    },
    {
      id: "cut", name: "Take a link away", page: "swap", view: "side",
      count: f => cutKinds(f).length + 1,   // one step a kind of link this pool holds, then the recorded removal over many questions
      setup(f) { setView("side"); allLinks(); openDrawer(false, true); T.go(3, false); T.lens("gnn"); refit(); },
      steps: Array.from({ length: 4 }, (_, i) => f => (i < cutKinds(f).length ? cutStep(f, i) : cutAll(f))),
    },
    {
      id: "race", name: "The race", page: "race", view: "chart",
      count: () => 2,
      setup(f) { setView("chart"); allLinks(); openDrawer(false, true); refit(false); },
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
    if (facts && S2 && !S2.swap[facts.key]) {   // the tour records three datasets; say so when the question comes from another
      head.after(h("p", "bc-note", "The tour records 2Wiki, HotpotQA and MuSiQue; this question’s dataset (" + facts.dataset + ") is not one of them, so the tabs show those three."));
    }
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

  // chapter 8: take one kind of link away. Each step but the last is a recorded run of the two rankers on stage with every link
  // of one kind removed from the corpus before the pool is built (assets/trained/<id>-links.json: the same checkpoints, nothing
  // retrained; the pool, the inputs and both scores rebuilt by the pipeline itself, its untouched run checked against the case's
  // own scores). Ranks count inside each run's own pool. The last step is the tour's recorded removal over many questions.
  const CUT_KEYS = new Set(["2wiki", "hotpotqa", "musique"]);   // the datasets whose stage questions have recorded removal runs
  const FAM = { S: 0, R: 0, T: 0, N: 1, K: 2 };   // the GNN head's inputs come per family: structural, entity, neighbour
  const cutKinds = f => (CUT_KEYS.has(f.key) ? [f.structural, "N", "K"].filter(k => f.families.includes(k)) : []);
  const cutFiles = new Map();
  function cutRun(f) {
    if (!cutFiles.has(f.id)) {
      cutFiles.set(f.id, fetch("assets/trained/" + f.id + "-links.json").then(response => {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      }).catch(error => { cutFiles.delete(f.id); throw error; }));
    }
    return cutFiles.get(f.id);
  }
  function cutFloats(wire) {
    const bytes = Uint8Array.from(atob(wire), c => c.charCodeAt(0)), dv = new DataView(bytes.buffer);
    return Float32Array.from({ length: bytes.length / 4 }, (_, i) => dv.getFloat32(4 * i, true));
  }
  function cutPlaces(values) {   // 1-based places, ties in row order, as the records rank
    const order = Array.from(values.keys()).sort((a, b) => values[b] - values[a] || a - b);
    const out = new Uint32Array(values.length);
    order.forEach((row, i) => { out[row] = i + 1; });
    return out;
  }
  function cutOpen(doc, kind) {   // one removal run, decoded once
    const run = doc.removed[kind];
    if (run && !run.at) {
      run.at = new Map(run.pool.map((id, row) => [id, row]));
      run.place = { mlp: cutPlaces(cutFloats(run.scores.mlp)), gnn: cutPlaces(cutFloats(run.scores.gnn)) };
      run.gone = new Set(run.left);
    }
    return run;
  }
  function cutRows(f, doc, run) {   // the answers before and after: ranks [before, after] per reader, 0 when outside the pool
    return f.gold.map((g, i) => {
      const b = doc.base.golds[i], a = run.golds[i];
      return { i, id: g.id, title: g.title, b, a, mlp: [b ? b.rank[0] : 0, a ? a.rank[0] : 0], gnn: [b ? b.rank[1] : 0, a ? a.rank[1] : 0] };
    }).filter(r => r.b || r.a);
  }
  const hit = (rows, m, k) => rows.filter(r => r[m][k] && r[m][k] <= 5).length;   // answers in a reader's top five, before (0) or after (1)
  const isOut = r => Boolean(r.b) && !r.a;
  const moved = r => (isOut(r) ? 1e9 : !r.b ? 1e8 : Math.abs(r.gnn[1] - r.gnn[0]) * 2 + Math.abs(r.mlp[1] - r.mlp[0]));
  const placeTo = (r, m) => (r[m][0] ? "#" + num(r[m][0]) : "out") + " → " + (r[m][1] ? "#" + num(r[m][1]) : "out");
  const cutMove = r => {   // name only the readers that move; the other one holds
    const g = r.gnn[0] !== r.gnn[1], m = r.mlp[0] !== r.mlp[1];
    if (g && m) return "GNN " + placeTo(r, "gnn") + ", MLP " + placeTo(r, "mlp");
    if (g) return "GNN " + placeTo(r, "gnn") + " (MLP holds #" + num(r.mlp[0]) + ")";
    if (m) return "MLP " + placeTo(r, "mlp") + " (GNN holds #" + num(r.gnn[0]) + ")";
    return "GNN #" + num(r.gnn[0]) + ", MLP #" + num(r.mlp[0]);
  };
  const count1 = v => { const x = Math.max(0, Math.expm1(v)); return Math.abs(x - Math.round(x)) < .05 ? num(Math.round(x)) : x.toFixed(1); };
  const cutState = { f: null, focus: {} };
  const upper = text => text.charAt(0).toUpperCase() + text.slice(1);

  function cutTabs(f, at, head) {   // one tab a kind of link this pool holds; the view over many questions sits in the header
    const kinds = cutKinds(f);
    if (!kinds.length) return;
    if (at >= kinds.length) chart.append(h("p", "bc-label", "Back to this question"));
    const row = h("div", "bc-seg bc-wrap");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Which links to take away");
    kinds.forEach((k, j) => {
      const button = h("button", "", "No " + kindTitle(k));
      button.type = "button";
      button.setAttribute("aria-pressed", String(j === at));
      button.addEventListener("click", () => { if (j !== curS) goto(curC, j); });
      row.append(button);
    });
    chart.append(row);
    if (at < kinds.length && head) {
      const more = h("button", "bc-play bc-cut-more", "Many questions →");
      more.type = "button";
      more.addEventListener("click", () => goto(curC, kinds.length));
      head.append(more);
    }
  }

  function cutStep(f, i) {
    view("side");
    allLinks();
    T.go(3, false);
    T.lens("gnn");
    const kind = cutKinds(f)[i];
    const { data } = R();
    const mine = token;
    if (cutState.f !== f.id) { cutState.f = f.id; cutState.focus = {}; }
    const held = data.graph.pairs.filter(e => e.types.includes(kind)).length;
    cutTabs(f, i, panel("Take a link away", "Same rankers · nothing retrained"));
    const wait = h("p", "bc-note", "Loading the recorded run…");
    chart.append(wait);
    scene.flash([kind], 1600);
    lit([kind]);
    stat(f.pool, f.unit + " in the pool");
    found(f.top5.gnn, "GNN top five, every link");
    say("This pool holds **" + num(held) + "** " + chips(kind) + ". What if every one of them were gone? Take them out of the whole corpus, build the pool again, and let the **same two rankers** score it.");
    const pause = new Promise(resolve => later(1700, resolve));   // the kind of link is shown first, then taken away
    Promise.all([cutRun(f), pause]).then(([doc]) => {
      if (mine !== token) return;
      const run = cutOpen(doc, kind);
      if (!run) { wait.textContent = "No run without this kind of link is recorded."; return; }
      cutApply(f, data, doc, run, kind, held);
    }).catch(() => { if (mine === token) wait.textContent = "The recorded run could not be loaded."; });
  }

  function cutApply(f, data, doc, run, kind, held) {
    const mine = token;
    const rows = cutRows(f, doc, run);
    const level = p => 1 / (1 + (p - 1) * .1);   // the brightness the stage gives a GNN rank
    const before = new Map(data.graph.nodes.map(nd => [nd.id, level(data.ranks.gnn.positions[nd.row])]));
    const after = new Map(data.graph.nodes.map(nd => { const row = run.at.get(nd.id); return [nd.id, row == null ? 0 : level(run.place.gnn[row])]; }));
    T.setLinks(f.families.filter(k => k !== kind));   // the lines of that kind go (this redraws the GNN's own brightness)
    scene.setSignal({ values: before, paths: [], focus: null });
    afterPaint(() => { if (mine === token) scene.setSignal({ values: after, paths: [], focus: null }); });
    lit(null);
    // the answers wear what happened to them; passages that leave fade out (the few that are not answers get a small ring)
    const order = rows.slice().sort((x, y) => moved(y) - moved(x) || (x.gnn[0] || 1e9) - (y.gnn[0] || 1e9));
    let named = 0;
    order.forEach((r, j) => {
      const out = isOut(r), shift = r.gnn[0] !== r.gnn[1];
      const lead = (out || shift) && named < 3 ? (named++, true) : false;
      const label = lead && roomy.matches ? r.title : undefined;   // a phone's panel sheet names them, so its graph keeps the rings only
      put({ type: "ring", id: r.id, color: out ? VIOLET : GOLD, r: lead ? 14 : 11, dashed: out, pulse: lead, faint: !lead, label,
        sub: label ? (out ? (f.entity ? "answer" : "evidence") + " · leaves the pool" : "GNN " + placeTo(r, "gnn")) : undefined, delay: 600 + j * 140 });
    });
    const others = run.left.filter(id => !data.gold.has(id));
    if (others.length && others.length <= 30) others.forEach((id, j) => put({ type: "ring", id, color: MUTED, r: 7, pulse: false, faint: true, delay: 300 + j * 40 }));
    stat(run.n, f.unit + " in the pool", f.pool);
    const g0 = hit(rows, "gnn", 0), g1 = hit(rows, "gnn", 1);
    found(g1, "GNN top five without " + kindTitle(kind) + " (with them: " + g0 + ")");
    // the caption: what the pool, the answers and the top five do
    const outs = rows.filter(isOut), left = run.left.length, joined = run.joined.length;
    const cap = data.construction?.setting?.visited_cap;
    let words = "Without " + chips(kind) + ": **" + num(f.pool) + " → " + num(run.n) + "** " + f.unit + " in the pool";
    if (left || joined) words += " (" + [left ? num(left) + " leave" : "", joined ? num(joined) + " join" : ""].filter(Boolean).join(", ") + ")";
    words += ". ";
    const top = order[0];
    if (outs.length) words += "**" + outs.length + " of the " + rows.length + "** " + noun(f) + (outs.length === 1 ? " leaves" : " leave") + " with them, and a passage outside the pool gets no score at all. ";
    else if (top && moved(top) > 0) words += "Every one of the " + noun(f) + " stays in, but **" + esc(top.title) + "** moves: " + cutMove(top) + ". ";
    else words += "No " + (f.entity ? "answer" : "supporting passage") + " moves in either ranker: the links that remain say the same thing here. ";
    if (joined && cap) words += "The walk that builds the pool visits at most **" + num(cap) + "** passages, so with these links gone it spends that budget on passages the other links reach. ";
    words += "GNN top five: **" + g0 + " → " + g1 + "**.";
    say(words);
    cutShow(f, data, doc, run, kind, rows, held, order);
  }

  function cutShow(f, data, doc, run, kind, rows, held, order) {
    cutTabs(f, cutKinds(f).indexOf(kind), panel("Take a link away", "Same rankers · nothing retrained"));
    chart.append(fill(h("p", "bc-say"), "Every " + chip(kind) + " is taken out of the corpus (this pool held **" + num(held) + "**). The pool is built again and the same MLP and GNN score it."));
    const sum = h("div", "bc-cut-sum");
    for (const [name, a, b] of [["Pool", f.pool, run.n], ["GNN top five", hit(rows, "gnn", 0), hit(rows, "gnn", 1)], ["MLP top five", hit(rows, "mlp", 0), hit(rows, "mlp", 1)]]) {
      const cell = h("div", "bc-cut-cell" + (b < a ? " is-down" : b > a ? " is-up" : ""));
      cell.append(h("small", "", name), h("b", "", num(a) + " → " + num(b)));
      sum.append(cell);
    }
    chart.append(sum);
    const table = h("div", "bc-cut-ans");
    const head = h("div", "bc-cut-tr bc-cut-th");
    head.append(h("span", "", f.entity ? "Answer" : "Evidence"), h("span", "mv", "MLP"), h("span", "mv", "GNN"));
    table.append(head);
    const why = h("div", "bc-cut-why");
    why.setAttribute("aria-live", "polite");
    const buttons = new Map();
    rows.slice().sort((x, y) => (x.gnn[0] || 1e9) - (y.gnn[0] || 1e9)).forEach(r => {
      const button = h("button", "bc-cut-tr");
      button.type = "button";
      button.title = r.title;
      const cell = m => {
        const [p, q] = r[m];
        return h("span", "mv" + (!q ? " out" : p && q < p ? " up" : p && q > p ? " down" : ""), placeTo(r, m));
      };
      button.append(h("span", "nm", r.title), cell("mlp"), cell("gnn"));
      button.addEventListener("click", () => pick(r, true));
      buttons.set(r.i, button);
      table.append(button);
    });
    chart.append(table, why);
    chart.append(h("p", "bc-note", "Recorded runs of the two rankers on stage with every " + kindName(kind) + " removed before the pool is built; nothing retrained. Ranks count within each run’s own pool. Passages that join are not drawn on the graph. Click an " + (f.entity ? "answer" : "evidence row") + " to see why it moved."));
    function pick(r, clicked) {
      cutState.focus[kind] = r.i;
      for (const [i, button] of buttons) button.classList.toggle("is-on", i === r.i);
      ann.items = ann.items.filter(item => item.tag !== "focus");
      put({ type: "ring", tag: "focus", id: r.id, color: isOut(r) ? VIOLET : GOLD, r: 20, pulse: true, dashed: isOut(r) });
      cutWhy(why, f, data, run, kind, r);
      if (clicked) {   // bring the card into the panel's view (the panel scrolls, never the page)
        const below = why.getBoundingClientRect().bottom - chart.getBoundingClientRect().bottom;
        if (below > 0) chart.scrollTo({ top: chart.scrollTop + below + 12, behavior: motion.matches ? "auto" : "smooth" });
      }
    }
    const first = rows.find(r => r.i === cutState.focus[kind]) ?? (moved(order[0]) > 0 ? order[0] : rows.slice().sort((x, y) => (x.gnn[0] || 1e9) - (y.gnn[0] || 1e9))[0]);
    if (first) pick(first);
  }

  // why one answer moved: its own route in, the link inputs it is scored on, and the two parts of the GNN's score
  function cutWhy(el, f, data, run, kind, r) {
    el.replaceChildren();
    const top = h("div", "bc-cut-wh");
    top.append(h("b", "", r.title), h("small", "", isOut(r) ? "leaves the pool" : !r.b ? "joins the pool" : cutMove(r).replace(", MLP", " · MLP")));
    el.append(top);
    if (isOut(r)) {
      const chain = chainOf(data, r.id), path = chain.slice(1).map(id => kindAt(data, id));
      const route = path.length ? "It joined the pool through " + path.map(aChip).join(", then ") + ", from the search seed **" + esc(mark(data, chain[0])) + "**. " : "";
      const broke = path.includes(kind) ? "Without " + chips(kind) + " that route is broken and no other route brings it in. "
        : "Its own route did not use " + chips(kind) + ", but the pool built without them no longer reaches it. ";
      el.append(fill(h("p", "bc-say"), route + broke + "A passage outside the pool gets no score, so **neither ranker** can win it back: this loss is decided before any model reads a thing."));
      return;
    }
    if (!r.b) { el.append(fill(h("p", "bc-say"), "It was outside the pool and the rebuilt pool reaches it: GNN #" + num(r.gnn[1]) + ".")); return; }
    const b = r.b, a = r.a;
    const grid = h("div", "bc-feat");
    const line = (name, x, y, cls = "", color) => {
      const row = h("div", "bc-feat-r" + (cls ? " " + cls : ""));
      const label = h("span", "", name);
      if (color) row.style.setProperty("--k", color);
      row.append(label, h("span", "", x), h("span", "", y));
      grid.append(row);
    };
    line("", "with", "without", "is-head");
    for (const k of cutKinds(f)) line(upper(kindTitle(k)) + " it has in the pool", count1(b.inputs[6 + FAM[k]]), count1(a.inputs[6 + FAM[k]]), k === kind ? "is-cut" : "", families[k]?.color);
    if (FAM[kind] === 0) {
      line("Seeds one " + kindName(kind) + " away", count1(b.raw.WALK[0]), count1(a.raw.WALK[0]));
      line("Two-link walks from the seeds", count1(b.raw.WALK[1]), count1(a.raw.WALK[1]));
    } else {
      const col = kind === "N" ? 16 : 17;
      line("Walks from the seeds over " + kindTitle(kind), count1(b.raw.WALKF[col]), count1(a.raw.WALKF[col]));
    }
    const fx = v => fix(v).replace("-", "−");
    line("GNN · its own inputs", fx(b.score[2]), fx(a.score[2]), "is-sep");
    line("GNN · the neighbour pass", sgn(b.score[1] - b.score[2]), sgn(a.score[1] - a.score[2]));
    line("MLP · its own inputs", fx(b.score[0]), fx(a.score[0]));
    el.append(grid);
    const own = a.score[2] - b.score[2], pass = (a.score[1] - a.score[2]) - (b.score[1] - b.score[2]), tot = a.score[1] - b.score[1];
    const dg = r.gnn[1] - r.gnn[0];
    // its new place, passage by passage: above it now = above before - left the pool - fell below it + passed it (+ joined above it)
    let left = 0, fell = 0, passed = 0;
    data.pool.forEach((id, row) => {
      if (id === r.id) return;
      const was = data.ranks.gnn.positions[row] < r.gnn[0], at = run.at.get(id);
      if (at == null) { if (was) left++; return; }
      const now = run.place.gnn[at] < r.gnn[1];
      if (was && !now) fell++;
      else if (!was && now) passed++;
    });
    const joinedAbove = run.joined.filter(id => run.place.gnn[run.at.get(id)] < r.gnn[1]).length;
    const had = Math.round(Math.expm1(b.inputs[6 + FAM[kind]]));
    const many = (n, one, more) => "**" + num(n) + "** " + (n === 1 ? one : more);
    let text;
    if (!dg && r.mlp[0] === r.mlp[1]) text = "Its place holds in both rankers: what changes in its inputs does not carry it past another passage.";
    else {
      const against = (tot < 0 && dg < 0) || (tot > 0 && dg > 0);   // the place moves against its own score
      text = (dg ? "In the GNN it " + (dg > 0 ? "falls" : "climbs") + ", " + placeTo(r, "gnn") : "In the GNN it holds at #" + num(r.gnn[0])) +
        (against ? ", though its own score " + (tot < 0 ? "falls" : "rises") + " by " + fix(Math.abs(tot)) : "") + ". ";
      text += Math.abs(pass) >= Math.abs(own)
        ? "Most of its score change is in the **neighbour pass** (" + sgn(pass) + ", against " + sgn(own) + " from its own inputs): " +
          (had ? "the messages of its " + num(had) + " " + kindName(kind) + " neighbour" + (had === 1 ? "" : "s") + " are gone." : "its neighbours’ own scores moved, and their messages with them.")
        : "Most of its score change is in its **own inputs** (" + sgn(own) + ", against " + sgn(pass) + " from the neighbour pass): the link counts and walks it is scored on now leave out " + kindTitle(kind) + ".";
      const around = [];
      if (left) around.push(many(left, "passage that ranked above it left the pool", "passages that ranked above it left the pool"));
      if (fell) around.push(many(fell, "that ranked above it now scores below it", "that ranked above it now score below it"));
      if (passed) around.push(many(passed, "that ranked below it now scores above it", "that ranked below it now score above it"));
      if (joinedAbove) around.push(many(joinedAbove, "passage new to the pool scores above it", "passages new to the pool score above it"));
      if (dg && around.length) text += " Around it: " + around.join("; ") + ".";
      if (r.mlp[0] !== r.mlp[1]) text += " The MLP, which reads its own inputs only, moves " + placeTo(r, "mlp") + " (its score " + fx(b.score[0]) + " → " + fx(a.score[0]) + ").";
    }
    el.append(fill(h("p", "bc-say"), text));
  }

  // the last step: the same removal over many questions, as the tour recorded it (rankers trained with rule links)
  function callText(d) { return d.call === "level" ? "stays level (" + d.v + ", " + d.ci + ")" : "scores " + d.call + ", by " + d.abs + " points (" + d.ci + ")"; }
  function cutAll(f) {
    view("side");
    allLinks();
    T.go(3, false);
    T.lens("gnn");
    const ds = dsOf(f);
    cutAllPanel(f, ds);
    if (f.families.includes("R")) { scene.flash(["R"], 2200); lit(["R"]); }
    const sw = S2.swap[ds].rule.text, names = { "2wiki": "2Wiki", hotpotqa: "HotpotQA", musique: "MuSiQue" };
    const lead = cutKinds(f).length ? "One question is one story. " : "No run with a kind of link taken away is stored for this " + f.dataset + " question. ";
    say(lead + "Over many " + names[ds] + " questions the tour recorded the same test for rankers trained with " + chips("R") + ": take them away and the solo ranker " + callText(sw.dm) + ", the neighbour-aware one " + callText(sw.dg) + ".");
  }
  function cutAllPanel(f, ds) {
    const head = panel("Over many questions", "Recorded test · nothing retrained");
    dsTabs(head, ds, d => cutAllPanel(f, d));
    cutTabs(f, cutKinds(f).length);
    const sw = S2.swap[ds], as = sw.rule.rule, wo = sw.rule.text;
    chart.append(fill(h("p", "bc-say"), "Rankers trained with " + chips("R") + ", then run with every rule link taken away: only " + chips("N") + " and " + chips("K") + " are left. Each bar slides from as trained to without."));
    const bars = h("div", "bc-bars"), grow = [];
    for (const [name, m, dk] of [["Solo ranker (MLP)", "mlp", "dm"], ["Neighbour-aware ranker (GNN)", "gnn", "dg"]]) {
      const lv = wo[m], ref = as[m], d = wo[dk];
      const row = h("div", "bc-bar"), top = h("div", "bc-bar-h");
      top.append(h("span", "bn", name), h("span", "bv", lv ? lv.v : "—"), h("span", "bci", lv ? lv.ci : ""));
      const trk = h("div", "trk" + (lv ? "" : " ghost"));
      if (lv && ref) {
        const fillEl = h("i", "fill"), band = h("i", "band"), mk = h("i", "ref");
        fillEl.style.width = ref.x + "%"; band.style.left = ref.lo + "%"; band.style.width = Math.max(.4, ref.hi - ref.lo) + "%"; mk.style.left = ref.x + "%";
        grow.push(() => { fillEl.style.width = lv.x + "%"; band.style.left = lv.lo + "%"; band.style.width = Math.max(.4, lv.hi - lv.lo) + "%"; });
        trk.append(fillEl, band, mk);
      }
      row.append(top, trk);
      if (ref && d) { const p = h("p", "bc-cut-d"); richText(p, "as trained " + ref.v + " · change " + d.v + " (" + d.ci + "): " + d.call); row.append(p); }
      bars.append(row);
    }
    chart.append(bars);
    afterPaint(() => later(450, () => grow.forEach(fn => fn())));
    chart.append(h("p", "bc-note", "Mean of " + sw.fits + " fits; 95% intervals; answer passages in the top five, out of 100; dotted line: as trained. These are the tour’s rule-link rankers, a different pair of fits from the two on stage" +
      (f.structural === "S" ? " (which read hyperlinks)" : "") + ". No run without entity links or neighbour links is recorded over many questions."));
  }

  // chapter 5: the race
  const MODES = ["e", "m", "c", "wa", "wb"];
  const MN = { e: "End to end", m: "Model only", c: "Cold forward", wa: "Warm forward", wb: "Warm, batch of 16" };
  const raceState = { ds: null, mode: "e" };
  function raceStep(f, mode) { raceState.mode = mode; racePanel(f); }
  function racePanel(f) {
    if (!raceState.ds || raceState.f !== f.id) { raceState.ds = dsOf(f); raceState.f = f.id; }
    const head = panel("The race", "Time per question");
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
    const head = panel("Beside published systems", "Answer passages in the top five, out of 100");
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
  const hero = { cv: by("hero-canvas"), field: by("hero-story"), typed: by("hs-typed"), replay: by("hero-replay"), clock: 0, playing: false, last: 0, stamp: 0, geo: null, W: 0, H: 0, f: null, on: true, raf: 0, shown: -1 };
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
      if (th > .5 && hero.kind) heroPill(ctx, tr.mid[0] - 56, tr.mid[1] - 52, families[hero.kind]?.label ?? "link", hero.hub ? "via " + hero.hub : null, GOLD, clamp((th - .5) / .4, 0, 1));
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
    if (!hero.playing && now - hero.stamp < 66) { if (!motion.matches) heroKick(); return; }   // after the story the stars only twinkle: 15 a second is plenty
    hero.stamp = now;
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
    hero.f = f; hero.far = far; hero.hub = null;
    hero.from = f.seedList[0] ?? null;
    if (far) {   // the thread starts at the seed the answer's chain of links starts from; a hub between them is named on the thread
      hero.from = lookup(f, far.via.from) ?? { id: far.via.from, title: far.via.fromTitle };
      try {
        const { data } = R();
        const chain = chainOf(data, far.id);
        hero.from = lookup(f, chain[0]) ?? { id: chain[0], title: data.titles.get(chain[0]) ?? far.via.fromTitle };
        if (chain.length > 2) hero.hub = data.titles.get(chain[chain.length - 2]) ?? null;
      } catch { /* the run is not loaded yet: the one-link reading above stands */ }
    }
    hero.kind = far?.via.kind ?? null;
    hero.top = [...f.seedList].filter(s => s.rank && s.id !== hero.from?.id).sort((a, b) => a.rank - b.rank).slice(0, 4);
    const names = f.answers ?? [];
    const lead = far && names.some(n => String(n).toLowerCase() === String(far.title).toLowerCase()) ? far.title : names[0];
    hero.answer = names.length ? lead + (names.length > 1 ? " and " + (names.length - 1) + " more" : "") : "";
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
    // the questions with several answers lead: they are where a link is needed and where the rankers have most to do
    const lead = ["comedy-ven-mi-corazon", "yglesias-cast", "ashby-films"];
    const order = item => (lead.includes(item.id) ? lead.indexOf(item.id) : 10 - Math.min(9, item.golds ?? 0));
    for (const item of [...index].sort((a, b) => order(a) - order(b))) {
      const button = h("button", "hero0-card");
      button.type = "button";
      button.dataset.id = item.id;
      button.append(h("small", "", item.dataset.replace("MultihopQA", "") + " · " + (item.golds ?? "?") + (item.golds === 1 ? " answer" : " answers")), h("b", "", item.label));
      button.title = item.question;
      button.addEventListener("click", () => { stage.openCase(item.id); });
      cards.append(button);
    }
    // the first eight show; the rest sit behind one pill, so twelve questions do not push the picker off the first screen
    const SHOWN = 8, rest = [...cards.children].slice(SHOWN);
    if (rest.length > 1) {
      rest.forEach(button => { button.hidden = true; });
      const more = h("button", "hero0-card hero0-more", "+ " + rest.length + " more");
      more.type = "button";
      more.setAttribute("aria-expanded", "false");
      more.addEventListener("click", () => moreCards(more.getAttribute("aria-expanded") !== "true"));
      cards.append(more);
    }
    function moreCards(open) {
      const more = cards.querySelector(".hero0-more");
      if (!more) return;
      rest.forEach(button => { button.hidden = !open; });
      more.setAttribute("aria-expanded", String(open));
      more.textContent = open ? "fewer" : "+ " + rest.length + " more";
    }
    cards.moreCards = moreCards;
    markCards();
  }).catch(() => {});
  function markCards() {
    for (const button of cards.children) {
      if (!button.dataset.id) continue;
      const on = facts?.id === button.dataset.id;
      button.setAttribute("aria-pressed", String(on));
      if (on && button.hidden) cards.moreCards?.(true);   // the question in play is never tucked away
    }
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
  // One lock for every step taken by hand. Each click used to start its own 1.1 s lock, so with quick clicks the first lock let
  // go while the page was still gliding to a later step, the scroll position was read as an earlier step, and the stage went
  // back through it. Now only the last click's lock counts, and it lets go once the page has actually arrived.
  let lockTimer = 0, lockTop = 0, lockTries = 0;
  function release() {
    if (!motion.matches && lockTries++ < 8 && Math.abs(scrollY - lockTop) > 3 && scrollY + innerHeight < document.documentElement.scrollHeight - 3) { lockTimer = setTimeout(release, 160); return; }
    locked = false;
    onScroll();
  }
  function goto(c, s = 0) {
    c = clamp(c, 0, BEATS.length - 1);
    s = clamp(s, 0, count(c) - 1);
    locked = true;
    enter(c, s, true);
    lockTop = scrollFor(c, s);
    lockTries = 0;
    scrollTo({ top: lockTop, behavior: motion.matches ? "auto" : "smooth" });
    clearTimeout(lockTimer);
    lockTimer = setTimeout(release, motion.matches ? 60 : 900);
  }
  function stepBy(d) {
    if (curC < 0) return;   // still on the landing: the step buttons are hidden there
    let c = curC, s = curS + d;
    if (s < 0) { c--; s = c >= 0 ? count(c) - 1 : 0; }
    else if (s >= count(c)) { c++; s = 0; }
    if (c < 0) return;
    if (c >= BEATS.length) { by("story-end").scrollIntoView({ behavior: motion.matches ? "auto" : "smooth" }); return; }
    goto(c, s);
  }
  by("beat-prev").addEventListener("click", () => stepBy(-1));
  by("beat-next").addEventListener("click", () => stepBy(1));
  // Replay a step: put the stage back the way the visitor found it on arrival (the end of the step before), then take the step
  // again, which is the very move scrolling makes. Re-running a step on top of its own result is what used to look broken: the
  // pool's first step found the pool already built, the second step found its hop waves already drawn.
  function replayStep() {
    if (curC < 0 || free) return;
    const c = curC, s = curS;
    if (s > 0) enter(c, s - 1, true);
    else if (c > 0) enter(c - 1, count(c - 1) - 1, true);
    else { enter(c, s, true); return; }   // the first step of the first chapter arrives from the landing, which has no stage state
    enter(c, s);
  }
  // Replay the tour: back to the landing in one jump (walking up through eleven chapters would redraw each), the landing's
  // search story plays again, and the first chapter starts clean when the visitor presses Start.
  function replayTour() {
    if (!hero.f) return;
    token++; clearTimers();
    locked = true; hold = null;
    scrollTo({ top: 0, behavior: "auto" });
    curC = -1; curS = 0; engaged = false;
    heroRun(hero.f);
    setTimeout(() => { locked = false; onScroll(); }, 80);
  }
  by("beat-again").addEventListener("click", () => { if (curC === BEATS.length - 1) replayTour(); else replayStep(); });
  by("end-replay").addEventListener("click", replayTour);
  by("hero-start").addEventListener("click", event => { event.preventDefault(); goto(0, 0); });
  by("hero-free").addEventListener("click", event => { event.preventDefault(); goto(BEATS.length - 1, 0); });
  by("end-back").addEventListener("click", event => { event.preventDefault(); goto(BEATS.length - 1, 0); });
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", () => { layoutTrack(); onScroll(); refit(false); });

  function chrome() {
    const beat = BEATS[curC], n = count(curC);
    by("beat-n").textContent = String(curC + 1).padStart(2, "0");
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
    const again = by("beat-again");
    again.firstChild.textContent = curC === BEATS.length - 1 ? "Replay the tour " : "Replay ";
    again.lastElementChild.textContent = curC === BEATS.length - 1 ? "↺" : "↻";
    card.hidden = false;
    card.classList.remove("is-free");
    stageEl.dataset.beat = beat.id;
  }

  function enter(c, s, force = false) {
    if (!force && c === curC && s === curS) return;
    hidePeek();
    const newChapter = force || c !== curC;
    curC = c; curS = s;
    token++;
    clearTimers();
    chrome();
    footTop = Infinity;   // a new step: the caption's room is read afresh
    if (c !== BEATS.length - 1) hold = null;
    if (!facts || stage.mode() !== "trained") { setView("graph"); annClear(); foundHide(); say("Loading the trained run…"); return; }
    const beat = BEATS[c];
    if (newChapter) beat.setup(facts);
    reset();
    beat.steps[Math.min(s, beat.steps.length - 1)](facts);
    footTop = Infinity;   // the caption now holds this step's words: its room is read from them, not from the step before (the old, taller caption would leave the group off-centre)
    if (!foundState.touched) foundHide();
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
      foundHide();
      setView("graph");
      card.hidden = false;
      say("You are in the explorer: " + (mode === "walk" ? "the Walk lab runs PageRank on this pool." : "every link of the passage graph is open to you.") + " Drag, click, and open Details as you like.");
      by("beat-n").textContent = "—";
      by("beat-name").textContent = mode === "walk" ? "The walk lab" : "The explorer";
      by("beat-pips").replaceChildren();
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
    if (changed) {
      heroRun(facts);
      // the chapters' step counts depend on the case, so the track's offsets move: keep the visitor on the same chapter and step
      const keep = curC >= 0 && engaged ? [curC, curS] : null;
      layoutTrack();
      if (keep) scrollTo({ top: scrollFor(Math.min(keep[0], BEATS.length - 1), Math.min(keep[1], count(keep[0]) - 1)), behavior: "instant" });
      Object.keys(lanes).forEach(key => delete lanes[key]);
    }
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
