/* Second Hop: one script for every page (the shell, the sky, Home and the chapters).
   It reads window.PG_DATA: filed numbers and stored examples. It computes no result. */
(function () {
  "use strict";
  var doc = document, root = doc.documentElement, body = doc.body;
  var PAGE = body.getAttribute("data-page") || "home";
  if (PAGE === "home") {   // the tour now starts on the landing of the one-page site; its question carries over
    var carry = /[?&]q=([a-z0-9-]+)/.exec(location.search);
    location.replace("../index.html" + (carry ? "?case=" + carry[1] : "") + "#start");
    return;
  }
  var D = window.PG_DATA || null;
  var NS = "http://www.w3.org/2000/svg";
  function $(id) { return doc.getElementById(id); }
  function qsa(sel, el) { return Array.prototype.slice.call((el || doc).querySelectorAll(sel)); }
  function mq(q) { return window.matchMedia ? window.matchMedia(q) : { matches: false, addEventListener: function () {} }; }
  var mqReduce = mq("(prefers-reduced-motion: reduce)"), mqWide = mq("(min-width: 900px)"), mqNav = mq("(min-width: 1200px)");
  function reduced() { return !!mqReduce.matches; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function eo3(t) { t = clamp(t, 0, 1); return 1 - Math.pow(1 - t, 3); }
  function eio(t) { t = clamp(t, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
  function num(s) { return parseFloat(String(s).replace(/,/g, "")); }
  function rankTxt(r) { return r ? "#" + r.toLocaleString("en-US") : "below #1,000"; }
  function listTxt(a) { return a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]; }
  function getS(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function putS(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* storage off: the URL still carries the choice */ } }
  function ciTxt(s) { var p = String(s).replace(/[\[\]]/g, "").split(","); return p.length === 2 ? p[0].trim() + "–" + p[1].trim() : s; }
  root.classList.add("js");

  // ---------- the question every chapter follows: ?q= in the URL, else this browser's last pick, else the first
  var DSS = ["2wiki", "hotpotqa", "musique"], DSN = { "2wiki": "2Wiki", hotpotqa: "HotpotQA", musique: "MuSiQue" };
  var TAG = { "2wiki": "wiki", hotpotqa: "hot", musique: "mus" };
  var QS = [];
  if (D) DSS.forEach(function (ds) { D.datasets[ds].samples.forEach(function (s, i) { QS.push({ slug: s.slug, label: s.label, ds: ds, i: i, s: s }); }); });
  function qOf(slug) { for (var i = 0; i < QS.length; i++) if (QS[i].slug === slug) return QS[i]; return null; }
  var QKEY = "second-hop-q";
  var PRM = new URLSearchParams(location.search);
  var CUR = qOf(PRM.get("q")) || qOf(getS(QKEY)) || QS[0] || null;
  var qListeners = [];
  function writeURL(ch) {
    var p = new URLSearchParams(location.search);
    Object.keys(ch).forEach(function (k) { if (ch[k] == null) p.delete(k); else p.set(k, ch[k]); });
    var qs = p.toString(), rel = (location.pathname.split("/").pop() || "./") + (qs ? "?" + qs : "") + location.hash;
    try { history.replaceState(history.state, "", rel); } catch (e) { /* file: pages may refuse; the page still works */ }
  }
  function keepLinks() {
    qsa("a[data-keep]").forEach(function (a) {
      var h = a.getAttribute("href"), hash = h.indexOf("#") >= 0 ? h.slice(h.indexOf("#")) : "";
      var base = h.split("#")[0].split("?")[0];
      a.setAttribute("href", base + (CUR ? "?q=" + CUR.slug : "") + hash);
    });
    qsa("a[data-xcase]").forEach(function (a) {   // the explorer reads the same six questions under ?case=
      var h = a.getAttribute("href"), hash = h.indexOf("#") >= 0 ? h.slice(h.indexOf("#")) : "";
      var base = h.split("#")[0].split("?")[0];
      a.setAttribute("href", base + (CUR ? "?case=" + CUR.slug : "") + hash);
    });
  }
  function setQ(q) {
    if (!q || q === CUR) return;
    CUR = q; putS(QKEY, q.slug); writeURL({ q: q.slug }); paintPill(); keepLinks();
    qListeners.forEach(function (fn) { fn(q); });
  }

  // ---------- header: the question pill and its popover, the phone menu, the progress line
  var pill = $("qpill"), pop = $("qpop"), bar = doc.querySelector(".bar"), menuBtn = $("menuBtn");
  function paintPill() {
    if (!pill || !CUR) return;
    pill.querySelector(".ql").textContent = CUR.label;
    pill.querySelector(".qd").textContent = DSN[CUR.ds];
    pill.setAttribute("aria-label", "Question: " + CUR.s.question + " (" + DSN[CUR.ds] + "). Change the question");
    qsa(".qopt").forEach(function (o) { o.setAttribute("aria-pressed", String(o.getAttribute("data-q") === CUR.slug)); });
    qsa(".qcard").forEach(function (c) { c.classList.toggle("cur", c.getAttribute("data-q") === CUR.slug); });
  }
  function popOpen() { return !!pop && !pop.hidden; }
  function popShow(open, refocus) {
    if (!pop || !pill) return;
    pop.hidden = !open; pill.setAttribute("aria-expanded", String(open));
    if (open) { menu(false); var o = pop.querySelector('.qopt[aria-pressed="true"]') || pop.querySelector(".qopt"); if (o) o.focus(); }
    else if (refocus) pill.focus();
  }
  if (pill && pop) {
    pill.addEventListener("click", function (e) { e.stopPropagation(); popShow(!popOpen()); });
    qsa(".qopt", pop).forEach(function (o) {
      o.addEventListener("click", function () { var q = qOf(o.getAttribute("data-q")); popShow(false, true); setQ(q); });
    });
    pop.addEventListener("click", function (e) { e.stopPropagation(); });
    doc.addEventListener("click", function () { if (popOpen()) popShow(false); });
  }
  function menuOpen() { return !!bar && bar.classList.contains("open"); }
  function menu(open) { if (!bar || !menuBtn) return; bar.classList.toggle("open", open); menuBtn.setAttribute("aria-expanded", String(open)); }
  if (menuBtn) {
    menuBtn.addEventListener("click", function (e) {
      e.stopPropagation(); popShow(false); menu(!menuOpen());
      // the links sit before the button in the page's order: take the keyboard into them
      if (menuOpen()) { var f = bar.querySelector('.nav a[aria-current="page"]') || bar.querySelector(".nav a"); if (f) f.focus(); }
    });
    doc.addEventListener("click", function (e) { if (menuOpen() && !bar.contains(e.target)) menu(false); });
    bar.addEventListener("focusout", function (e) { if (menuOpen() && e.relatedTarget && !bar.contains(e.relatedTarget)) menu(false); });
    mqNav.addEventListener("change", function () { if (mqNav.matches) menu(false); });
  }
  var escStack = [];   // page parts that close on Escape, newest first
  doc.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (popOpen()) { popShow(false, true); return; }
    if (menuOpen()) { menu(false); menuBtn.focus(); return; }
    for (var i = 0; i < escStack.length; i++) if (escStack[i]()) return;
  });
  qsa(".qcard").forEach(function (c) { c.addEventListener("click", function () { putS(QKEY, c.getAttribute("data-q")); }); });
  var progI = doc.querySelector(".prog i"), progQ = false;
  function progUpd() {
    progQ = false;
    var h = root.scrollHeight - window.innerHeight;
    if (progI) progI.style.transform = "scaleX(" + (h > 0 ? clamp(window.scrollY / h, 0, 1) : 0) + ")";
  }
  window.addEventListener("scroll", function () { if (!progQ) { progQ = true; requestAnimationFrame(progUpd); } }, { passive: true });
  window.addEventListener("resize", progUpd);
  window.addEventListener("load", function () { progUpd(); setTimeout(function () { root.classList.add("ready"); }, 0); });
  paintPill(); keepLinks(); progUpd();
  (function () {   // on a phone the chapter rail scrolls: bring the current chapter into view
    var rail = $("nav"), a = rail && rail.querySelector('a[aria-current="page"]');
    if (rail && a) rail.scrollLeft = Math.max(0, a.getBoundingClientRect().left - rail.getBoundingClientRect().left + rail.scrollLeft - 24);
  })();

  // ---------- the sky: the same seeded stars on every page, so the dots keep their places between pages
  function Sky(cv, opt) {
    var ctx = cv.getContext("2d"), dpr = 1, W = 0, H = 0, stars = [], mx = -1e4, my = -1e4, raf = 0;
    var running = false, visible = true, inView = true, t0 = performance.now(), seed = 917331;
    function rnd() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }
    for (var i = 0; i < opt.n; i++) {
      var z = rnd();
      stars.push({ x: rnd(), y: rnd(), z: z, r: 0.45 + z * z * 1.3, a: 0.07 + Math.pow(z, 1.7) * 0.72, ph: rnd() * 6.2832, w: 0.2 + rnd() * 0.6,
                   ox: 0, oy: 0, warm: rnd() < 0.1 });
    }
    function size() {
      var r = cv.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1); W = Math.max(1, r.width); H = Math.max(1, r.height);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function frame(now) {
      raf = 0;
      var t = (now - t0) / 1000, still = reduced() || !opt.drift, k = opt.alpha == null ? 1 : opt.alpha;
      if (opt.tick) opt.tick(now);
      ctx.clearRect(0, 0, W, H);
      for (var pass = 0; pass < 2; pass++) {
        ctx.fillStyle = pass ? "#ffe4bf" : "#f5effb";
        for (var i = 0; i < stars.length; i++) {
          var s = stars[i];
          if (s.warm !== !!pass) continue;
          var x = s.x * W, y = s.y * H;
          if (!still) {
            x += Math.sin(t * s.w * 0.5 + s.ph) * (2 + s.z * 7); y += Math.cos(t * s.w * 0.4 + s.ph) * (1.5 + s.z * 5);
            if (opt.repel) {
              var dx = x - mx, dy = y - my, d2 = dx * dx + dy * dy, R = 130, tx = 0, ty = 0;
              if (d2 < R * R) { var d = Math.sqrt(d2) || 1, f = 1 - d / R; f = f * f * 42 * (0.35 + s.z); tx = dx / d * f; ty = dy / d * f; }
              s.ox += (tx - s.ox) * 0.07; s.oy += (ty - s.oy) * 0.07; x += s.ox; y += s.oy;
            }
          }
          var tw = still ? 1 : 0.78 + 0.22 * Math.sin(t * (0.5 + s.w) + s.ph * 3);
          ctx.globalAlpha = s.a * tw * k;
          if (s.r > 1.1) { ctx.beginPath(); ctx.arc(x, y, s.r, 0, 6.2832); ctx.fill(); }
          else ctx.fillRect(x - s.r, y - s.r, s.r * 2, s.r * 2);
        }
      }
      ctx.globalAlpha = 1;
      if (opt.overlay) opt.overlay(ctx, W, H, now);
      var busy = opt.busy ? opt.busy() : false;
      if (running && visible && inView && (!still || busy)) raf = requestAnimationFrame(frame);
    }
    function kick() { if (!raf) raf = requestAnimationFrame(frame); }
    doc.addEventListener("visibilitychange", function () { visible = doc.visibilityState !== "hidden"; if (visible) kick(); });
    if (opt.watch && "IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { inView = es[0].isIntersecting; if (inView) kick(); }).observe(opt.watch);
    }
    window.addEventListener("resize", function () { size(); kick(); });
    mqReduce.addEventListener("change", kick);
    size();
    return {
      start: function () { running = true; kick(); }, kick: kick,
      point: function (x, y) { mx = x; my = y; }, size: size
    };
  }
  function bgSky() {
    var cv = $("bgsky"); if (!cv) return;
    Sky(cv, { n: 1400, alpha: 0.55, drift: false }).start();
  }

  // ---------- Home: the hook plays once on load, silently
  function initHome() {
    var cv = $("sky"), hero = $("hero"), story = $("story");
    if (!cv || !hero || !story || !D) return;
    var hq = qOf("blood-street") || QS[0], sm = hq.s;
    var golds = sm.nodes.filter(function (n) { return n.gold; });
    var A = golds.filter(function (n) { return n.rrf === 1; })[0] || golds[0];
    var B = golds.filter(function (n) { return n !== A; })[0];
    var top = sm.nodes.filter(function (n) { return n.rrf && n.rrf <= 5 && n !== A; }).sort(function (a, b) { return a.rrf - b.rrf; }).slice(0, 4);
    var typed = $("typed"), tagA = $("tagA"), tagB = $("tagB"), rankB = $("rankB"), capB = $("capB"), tagF = $("tagF");
    var bSkip = $("heroSkip"), bReplay = $("heroReplay");
    var TL = { type: [0.35, 2.6], scan: [2.8, 3.9], far: [4.1, 4.8], thread: [5.0, 6.4], climb: [6.5, 8.0], ping: [7.95, 9.0], found: [8.4, 9.1] };
    var END = 9.5, clock = reduced() ? END : 0, last = 0, playing = !reduced(), geo = null, shown = {};
    var monoF = "500 12px " + (getComputedStyle(root).getPropertyValue("--mono").trim() || "monospace");
    function w(k) { return clamp((clock - TL[k][0]) / (TL[k][1] - TL[k][0]), 0, 1); }
    function measure() {
      var cr = cv.getBoundingClientRect(), sr = story.getBoundingClientRect();
      var ox = sr.left - cr.left, oy = sr.top - cr.top, ww = sr.width, hh = sr.height, t0 = 64;
      function at(u, v) { return [ox + u * ww, oy + t0 + v * (hh - t0)]; }
      geo = { ox: ox, oy: oy, w: ww, h: hh, A: at(0.27, 0.36), B: at(0.84, 0.84),
              C: [at(0.1, 0.16), at(0.47, 0.13), at(0.09, 0.62), at(0.46, 0.6)], O: at(0.5, -0.5) };
      [[tagA, geo.A], [tagB, geo.B], [tagF, geo.B]].forEach(function (p) {
        p[0].style.left = (p[1][0] - ox) + "px"; p[0].style.top = (p[1][1] - oy) + "px";
      });
    }
    function star(ctx, p, r, b, col) {
      if (b <= 0) return;
      var g = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], r * 5);
      g.addColorStop(0, col); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.55 * b; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p[0], p[1], r * 5, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = b; ctx.fillStyle = col; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 6.2832); ctx.fill(); ctx.globalAlpha = 1;
    }
    function ring(ctx, p, r, a, col, dash) {
      if (a <= 0) return;
      ctx.globalAlpha = a; ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.setLineDash(dash || []);
      ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 6.2832); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    function thread(ctx, a, b, p) {
      var cx = (a[0] + b[0]) / 2 + (b[1] - a[1]) * 0.25, cy = (a[1] + b[1]) / 2 - (b[0] - a[0]) * 0.25, n = 60;
      var pts = [];
      for (var i = 0; i <= n * p; i++) {
        var t = i / n, u = 1 - t;
        pts.push([u * u * a[0] + 2 * u * t * cx + t * t * b[0], u * u * a[1] + 2 * u * t * cy + t * t * b[1]]);
      }
      if (pts.length < 2) return;
      [[7, 0.12], [1.8, 0.95]].forEach(function (st) {
        ctx.globalAlpha = st[1]; ctx.strokeStyle = "#ffce8d"; ctx.lineWidth = st[0]; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
        for (var j = 1; j < pts.length; j++) ctx.lineTo(pts[j][0], pts[j][1]);
        ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }
    function set(el, k, v) { if (shown[k] !== v) { shown[k] = v; el.classList.toggle("on", v); } }
    function overlay(ctx) {
      if (!geo) measure();
      var sc = w("scan"), fa = w("far"), th = w("thread"), cl = w("climb"), pg = w("ping"), fd = w("found");
      if (sc > 0 && sc < 1) {
        ctx.globalAlpha = 0.5 * (1 - sc); ctx.strokeStyle = "#ffce8d"; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(geo.ox + geo.w * 0.5, geo.oy + 28, sc * Math.hypot(geo.w, geo.h) * 0.8, 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1;
      }
      ctx.font = monoF;
      geo.C.forEach(function (p, i) {
        var b = clamp((sc - 0.2 - i * 0.12) / 0.3, 0, 1);
        star(ctx, p, 2.3, b * 0.9, "#f5effb");
        if (b > 0.3 && top[i]) { ctx.globalAlpha = b * 0.75; ctx.fillStyle = "#bcb2ca"; ctx.fillText("#" + top[i].rrf, p[0] + 8, p[1] - 7); ctx.globalAlpha = 1; }
      });
      var ba = clamp((sc - 0.08) / 0.35, 0, 1);
      star(ctx, geo.A, 3.4, ba, "#ffce8d"); ring(ctx, geo.A, 10, ba, "#ffce8d");
      if (th > 0) thread(ctx, geo.A, geo.B, eio(th));
      var faint = fd > 0 ? 1 : 0.3 + fa * 0.35;
      star(ctx, geo.B, 2 + fd * 1.6, faint, fd > 0 ? "#ffce8d" : "#f5effb");
      if (fa > 0 && fd < 1) { var ph = (clock * 1.3) % 1; ring(ctx, geo.B, 6 + ph * 16, (1 - ph) * 0.6 * (1 - fd), "#f5effb", [2, 3]); }
      if (pg > 0 && pg < 1) ring(ctx, geo.B, 8 + eo3(pg) * 46, 1 - pg, "#ffce8d");
      ring(ctx, geo.B, 10, fd, "#ffce8d");
      // the words beside the picture
      var n = Math.round(clamp((clock - TL.type[0]) / (TL.type[1] - TL.type[0]), 0, 1) * sm.question.length);
      if (shown.typed !== n) { shown.typed = n; typed.textContent = sm.question.slice(0, n); }
      set(story, "typing", clock < TL.scan[0]);
      set(tagA, "tA", ba > 0.6); set(tagB, "tB", fa > 0.35); set(tagF, "tF", fd > 0.5); set(capB, "tC", cl >= 1);
      var rk = cl <= 0 ? "#" + B.rrf : cl < 1 ? "#" + Math.round(lerp(B.rrf, 6, eo3(cl))) : "top 5";
      if (shown.rk !== rk) { shown.rk = rk; rankB.textContent = rk; }
      tagB.classList.toggle("won", cl >= 1);
    }
    function ctl() {
      if (reduced()) { bSkip.hidden = true; bReplay.hidden = true; return; }
      bSkip.hidden = !playing; bReplay.hidden = playing;
    }
    var hr = hero.getBoundingClientRect();
    var sky = Sky(cv, {
      n: Math.round(clamp(hr.width * hr.height / 240, 1200, 4000)), drift: true, repel: true, watch: hero, overlay: overlay,
      tick: function (now) { var dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now; if (playing) { clock += dt; if (clock >= END) { clock = END; playing = false; ctl(); } } },
      busy: function () { return playing; }
    });
    hero.addEventListener("pointermove", function (e) { var r = cv.getBoundingClientRect(); sky.point(e.clientX - r.left, e.clientY - r.top); });
    hero.addEventListener("pointerleave", function () { sky.point(-1e4, -1e4); });
    window.addEventListener("resize", function () { geo = null; });
    bSkip.addEventListener("click", function () { clock = END; playing = false; ctl(); bReplay.focus(); sky.kick(); });
    bReplay.addEventListener("click", function () { clock = 0; last = 0; playing = true; ctl(); bSkip.focus(); sky.kick(); });
    mqReduce.addEventListener("change", function () { if (reduced()) { clock = END; playing = false; } ctl(); sky.kick(); });
    ctl(); sky.start();
  }

  // ---------- scroll steps shared by the chapters: the step nearest the reading line is the active one
  function Steps(box, onStep) {
    var steps = qsa(".step", box), cur = -1, io = null, stage = box.parentNode ? box.parentNode.querySelector(".stage") : null;
    function pick(i) { if (i === cur) return; cur = i; steps.forEach(function (s, j) { s.classList.toggle("on", j === i); }); onStep(i); }
    // the reading line: mid-screen beside the stage; on a phone, a third of the way into the strip the pinned stage leaves free
    function band() {
      if (mqWide.matches) return "-48% 0px -48% 0px";
      var H = window.innerHeight || 800, hh = parseFloat(getComputedStyle(root).getPropertyValue("--hh")) || 56;
      var sb = stage ? Math.min(H * 0.82, stage.getBoundingClientRect().height + hh) : H * 0.62;
      var top = Math.round(sb + 0.33 * (H - sb)), bot = Math.max(0, Math.round(H - top - 0.06 * H));
      return "-" + top + "px 0px -" + bot + "px 0px";
    }
    function watch() {
      if (io) io.disconnect();
      io = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) pick(steps.indexOf(e.target)); });
      }, { rootMargin: band() });
      steps.forEach(function (s) { io.observe(s); });
    }
    if ("IntersectionObserver" in window) {
      watch(); mqWide.addEventListener("change", watch);
      var wt = 0, lastW = window.innerWidth, lastH = window.innerHeight;
      window.addEventListener("resize", function () {
        if (window.innerWidth === lastW && Math.abs(window.innerHeight - lastH) < 80) return;   // a phone's address bar, not a new layout
        lastW = window.innerWidth; lastH = window.innerHeight; clearTimeout(wt); wt = setTimeout(watch, 200);
      });
    }
    pick(0);
    return { now: function () { return cur; }, go: pick, steps: steps };
  }

  // ---------- Chapter 1: follow the thread
  var FAM = ["S", "R", "N", "K"];
  var FN = { S: "Hyperlinks", R: "Rule links", N: "Entity links", K: "Neighbour links" };
  var FSH = { S: "Hyperlinks", R: "Rule links", N: "Entity", K: "Neighbour" };
  var FTIP = { S: "The links the corpus comes with: hyperlinks between Wikipedia articles.",
               R: "A rule link: a passage that names another passage’s title links to it, and pieces of one article link to each other.",
               N: "Two passages that name the same person, place or thing, as an off-the-shelf tagger reads them.",
               K: "Each passage links to the three passages closest to it in meaning." };
  var DASH = { S: "", R: "7 5", N: "1.5 4.5", K: "9 4 2 4" };
  function firstSentence(t) { var m = /^[\s\S]*?[.!?](?=\s|$)/.exec(t); var s = m ? m[0] : t; return s.length > 170 ? s.slice(0, 168) + "…" : s; }

  function initThread() {
    var svg = $("graph"), stage = $("stage"), stepsBox = $("steps");
    if (!svg || !stage || !CUR) return;
    // the switches start OFF in the last step (paper's fix d), so the first flip visibly changes the picture and the meter
    var T = { free: false, touched: false, step: 0, fam: { S: false, R: false, N: false, K: false }, W: 0, H: 0, nodes: [], lines: [],
              an: null, drag: null, raf: 0, last: 0, t: 0, open: -1, hover: -1, reach: -1, prev: {}, thr: [] };
    var STAG = 0.9;   // seconds between the four kinds of links in step 4, as the caption names them (fix c)
    function avail() { return FAM.filter(function (f) { return !sOff(f); }); }
    var gAxis, gE, gN;
    function S() { return CUR.s; }
    function sOff(f) { return f === "S" && CUR.ds === "musique"; }
    function famsOf(a, b) {
      return FAM.filter(function (f) { return !sOff(f) && S().edges[f].some(function (e) { return (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a); }); });
    }
    function el(t, a, p) { var e = doc.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
    function analyse() {
      var nodes = S().nodes, golds = nodes.filter(function (n) { return n.gold; });
      var top = nodes.filter(function (n) { return n.rrf && n.rrf <= 5; }).sort(function (a, b) { return a.rrf - b.rrf; });
      var found = golds.filter(function (n) { return n.rrf && n.rrf <= 5; }).sort(function (a, b) { return a.rrf - b.rrf; });
      var missed = golds.filter(function (n) { return !(n.rrf && n.rrf <= 5); }).sort(function (a, b) { return (a.rrf || 1e9) - (b.rrf || 1e9); });
      var threads = [], out = [];
      missed.forEach(function (g) {
        var best = null;
        top.forEach(function (t) {
          var f = famsOf(g.id, t.id);
          if (f.length && (!best || (t.gold && !best.from.gold) || (t.gold === best.from.gold && t.rrf < best.from.rrf))) best = { from: t, to: g, f: f };
        });
        if (best) threads.push(best); else out.push(g);
      });
      return { golds: golds, top: top, found: found, missed: missed, threads: threads, out: out };
    }
    function B(n) { return "<b>" + esc(n.title) + "</b>"; }
    function texts() {
      var a = T.an, A = a.found[0] || a.golds[0], t = [];
      t[0] = "The first search lights up the passages that look most like the question. " + B(A) +
             (A.rrf === 1 ? " comes first." : " comes " + rankTxt(A.rrf) + ".");
      if (!a.missed.length) t[1] = "Every answer passage is already in its top five.";
      else if (a.missed.length === 1) {
        var m = a.missed[0];
        t[1] = m.rrf && m.rrf <= 20 ? B(m) + " just misses the top five, at " + rankTxt(m.rrf) + "."
             : B(m) + " never comes close: the first search ranks it " + rankTxt(m.rrf) + ".";
      } else t[1] = "The other " + a.missed.length + " answer passages sit far down its list: " +
             listTxt(a.missed.map(function (m) { return B(m) + " " + rankTxt(m.rrf); })) + ".";
      if (!a.threads.length) t[2] = "No link from the top five reaches the missing passages.";
      else if (a.missed.length === 1) t[2] = "But " + B(a.threads[0].from) + " links to " + B(a.threads[0].to) + ". Follow that thread and the missing passage is one step away.";
      else t[2] = "Links reach " + (a.out.length ? a.threads.length + " of them" : "all of them") + ": " +
             listTxt(a.threads.map(function (h) { return B(h.from) + " → " + B(h.to); })) + "." +
             (a.out.length ? " " + listTxt(a.out.map(B)) + (a.out.length > 1 ? " stay" : " stays") + " out of reach." : "");
      var av = avail();
      t[3] = "Links come in four kinds. Each draws its own line, one after another:" + '<ul class="legend">' + FAM.map(function (f) {
        // names only: how each kind is made is one tap away (the spools' notes) and on the About page
        var d = av.indexOf(f) < 0 ? 0 : av.indexOf(f) * STAG;
        return '<li style="--d:' + d.toFixed(1) + 's"><svg viewBox="0 0 40 8" aria-hidden="true"><line x1="1" y1="4" x2="39" y2="4" class="ln-' + f + '"/></svg><b>' + FN[f] +
               ' <i class="fk">' + f + "</i></b>" + (sOff(f) ? " <span>none in this corpus</span>" : "") + "</li>";
      }).join("") + "</ul>";
      t[4] = "Your turn. Every kind of link is off: switch them on one at a time with the spools below, and watch what each reaches.";
      return t;
    }
    function paintSteps() {
      var t = texts();
      qsa(".step", stepsBox).forEach(function (s, i) { s.querySelector(".st").innerHTML = t[i] || ""; });
      $("stQ").textContent = S().question;
    }
    // layout: x is the first search's rank on a log scale; y spreads the stars apart
    function layout() {
      var r = svg.getBoundingClientRect(), wideNow = mqWide.matches;
      T.W = Math.max(260, r.width); T.H = Math.max(200, r.height);
      svg.setAttribute("viewBox", "0 0 " + T.W + " " + T.H);
      // the stars sit between the reach meter above and the spools below: measured, not guessed
      var rr = stage.querySelector(".reach").getBoundingClientRect(), pr = $("spools").getBoundingClientRect();
      var x0 = wideNow ? 46 : 30, x1 = T.W - (wideNow ? 74 : 52);
      var y0 = rr.bottom - r.top + (wideNow ? 46 : 34), y1 = pr.top - r.top - (wideNow ? 96 : 76);
      T.box = { x0: x0, x1: x1, y0: y0, y1: Math.max(y0 + 60, y1) };
      function X(rank) { var u = rank ? Math.min(1, Math.log10(rank) / 3) : 1.1; return x0 + u / 1.1 * (x1 - x0); }
      T.X = X;
      var mid = (T.box.y0 + T.box.y1) / 2, gap = (T.box.y1 - T.box.y0) / 5.2, placed = [];
      var order = S().nodes.map(function (n, i) { return i; }).sort(function (a, b) { return X(S().nodes[a].rrf) - X(S().nodes[b].rrf); });
      var ks = [0, -1, 1, -2, 2, -1.5, 1.5, -0.5, 0.5, -2.5, 2.5];
      var keep = T.nodes.length === S().nodes.length && T.nodes.every(function (d, i) { return d.n === S().nodes[i]; });
      if (!keep) T.nodes = S().nodes.map(function (n) { return { n: n, x: 0, y: 0, dx: 0, dy: 0, ph: 0 }; });
      order.forEach(function (i, j) {
        var x = X(S().nodes[i].rrf), y = mid;
        for (var k = 0; k < ks.length; k++) {
          var cy = clamp(mid + ks[(k + j) % ks.length] * gap, T.box.y0, T.box.y1);
          var hit = placed.some(function (p) { return Math.abs(p.x - x) < 64 && Math.abs(p.y - cy) < gap * 0.82; });
          if (!hit) { y = cy; break; }
        }
        placed.push({ x: x, y: y });
        T.nodes[i].x = x; T.nodes[i].y = y; T.nodes[i].ph = j * 1.7;
      });
    }
    function drawAxis() {
      gAxis.textContent = "";
      var b = T.box, ya = b.y1 + (mqWide.matches ? 56 : 46);
      el("rect", { x: T.X(1) - 14, y: b.y0 - 26, width: T.X(5.5) - T.X(1) + 28, height: ya - b.y0 + 26, rx: 12, class: "topband" }, gAxis);
      var lb = el("text", { x: T.X(1) - 6, y: b.y0 - 10, class: "axt" }, gAxis); lb.textContent = "top five";
      el("line", { x1: b.x0 - 10, y1: ya, x2: b.x1 + 18, y2: ya, class: "axl" }, gAxis);
      [1, 10, 100, 1000].forEach(function (v) {
        var x = T.X(v);
        el("line", { x1: x, y1: ya - 4, x2: x, y2: ya + 4, class: "axl" }, gAxis);
        var t = el("text", { x: x, y: ya + 18, class: "axn", "text-anchor": "middle" }, gAxis); t.textContent = "#" + v.toLocaleString("en-US");
      });
      if (S().nodes.some(function (n) { return !n.rrf; })) {
        var t2 = el("text", { x: T.X(null), y: ya + 18, class: "axn", "text-anchor": "middle" }, gAxis); t2.textContent = "beyond";
      }
      var ttl = el("text", { x: b.x0 - 10, y: ya - 10, class: "axt" }, gAxis); ttl.textContent = "first-search rank, of " + D.numbers["nPass" + TAG[CUR.ds]] + " →";
    }
    function makeNodes() {
      gN.textContent = "";
      T.nodes.forEach(function (d, i) {
        var n = d.n, g = el("g", { class: "nd" + (n.gold ? " gold" : "") + (n.rrf && n.rrf <= 5 ? " top" : ""), tabindex: "0", role: "button",
                                    "aria-label": n.title + (n.gold ? ", answer passage" : "") + ", first search " + rankTxt(n.rrf) + ". Open to read it." }, gN);
        el("circle", { r: 22, class: "hit" }, g);   // a 44 px target for a finger, whatever the star's size (fix a)
        el("circle", { r: n.gold ? 18 : 12, class: "halo" }, g);
        el("circle", { r: n.gold ? 10.5 : 0, class: "ring" }, g);
        if (n.gold) el("circle", { r: 10.5, class: "pg" }, g);
        el("circle", { r: n.gold ? 4.8 : 3.4, class: "core" }, g);
        var rk = el("text", { y: n.gold ? 26 : 19, class: "rk", "text-anchor": "middle" }, g); rk.textContent = n.rrf ? "#" + n.rrf : "—";
        if (n.gold) { var tl = el("text", { y: -17, class: "lbl", "text-anchor": "middle" }, g); tl.textContent = n.title.length > 26 ? n.title.slice(0, 25) + "…" : n.title; }
        d.g = g;
        g.addEventListener("pointerdown", function (e) { down(e, i); });
        g.addEventListener("pointerenter", function () { showHover(i); });
        g.addEventListener("pointerleave", function () { if (!T.drag) hideHover(); });
        g.addEventListener("focus", function () { showHover(i); });
        g.addEventListener("blur", hideHover);
        g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openDrawer(i); } });
      });
    }
    function makeLines() {
      gE.textContent = ""; T.lines = [];
      var idx = {}, seen = {};
      S().nodes.forEach(function (n, i) { idx[n.id] = i; });
      var pairs = [];
      FAM.forEach(function (f) {
        if (sOff(f)) return;
        S().edges[f].forEach(function (e) {
          var k = Math.min(e[0], e[1]) + "-" + Math.max(e[0], e[1]);
          if (!seen[k]) { seen[k] = { a: idx[e[0]], b: idx[e[1]], f: [] }; pairs.push(seen[k]); }
          seen[k].f.push(f);
        });
      });
      // each kind of link is its own arc, fanned out from the pair so the strands part in the middle;
      // a link that touches no answer passage stays faint, so the picture never piles into a hairball (fix c)
      pairs.forEach(function (p) {
        var faint = !(T.nodes[p.a].n.gold || T.nodes[p.b].n.gold);
        p.f.forEach(function (f, j) {
          var ln = el("path", { class: "ln-" + f }, gE);
          T.lines.push({ a: p.a, b: p.b, f: f, off: (j - (p.f.length - 1) / 2) * 15, el: ln, p: 0, want: 0, wait: 0, faint: faint });
        });
      });
      // the thread of step 3: one gold arc from the top five to each passage it reaches
      T.thr = T.an.threads.map(function (h) {
        return { a: idx[h.from.id], b: idx[h.to.id], off: -0.14, rel: true, el: el("path", { class: "thr" }, gE), p: 0, want: 0, wait: 0 };
      });
    }
    function arc(l, a, b, e) {   // the part of the arc from a up to t = e (de Casteljau), as path data
      var dx = b.cx - a.cx, dy = b.cy - a.cy, len = Math.hypot(dx, dy) || 1, o = l.rel ? l.off * len : l.off;
      var cx = (a.cx + b.cx) / 2 - dy / len * o, cy = (a.cy + b.cy) / 2 + dx / len * o;
      var qx = lerp(a.cx, cx, e), qy = lerp(a.cy, cy, e), ex = lerp(qx, lerp(cx, b.cx, e), e), ey = lerp(qy, lerp(cy, b.cy, e), e);
      return "M" + a.cx.toFixed(1) + " " + a.cy.toFixed(1) + "Q" + qx.toFixed(1) + " " + qy.toFixed(1) + " " + ex.toFixed(1) + " " + ey.toFixed(1);
    }
    function anchorLabels() {   // a title near the stage's edge reads inward instead of being cut off
      T.nodes.forEach(function (d) {
        var t = d.g ? d.g.querySelector(".lbl") : null, w = t && t.getComputedTextLength ? t.getComputedTextLength() : 0;
        if (!t) return;
        if (d.x - w / 2 < 8) { t.setAttribute("text-anchor", "start"); t.setAttribute("x", -12); }
        else if (d.x + w / 2 > T.W - 8) { t.setAttribute("text-anchor", "end"); t.setAttribute("x", 12); }
        else { t.setAttribute("text-anchor", "middle"); t.setAttribute("x", 0); }
      });
      // rank tags that would print on top of each other: the answer passages' and the better ranks keep theirs
      // (every star still names its rank to a screen reader and in its card)
      var placed = [];
      T.nodes.forEach(function (d) {
        var t = d.g ? d.g.querySelector(".lbl") : null; if (!t) return;
        var w = t.getComputedTextLength ? t.getComputedTextLength() : 80, a = t.getAttribute("text-anchor");
        var l = a === "start" ? d.x - 12 : a === "end" ? d.x + 12 - w : d.x - w / 2;
        placed.push({ l: l - 2, r: l + w + 2, t: d.y - 30, b: d.y - 13 });
      });
      T.nodes.slice().sort(function (p, q) { return (q.n.gold ? 1 : 0) - (p.n.gold ? 1 : 0) || (p.n.rrf || 1e9) - (q.n.rrf || 1e9); })
        .forEach(function (d) {
          var t = d.g ? d.g.querySelector(".rk") : null; if (!t) return;
          var w = t.getComputedTextLength ? t.getComputedTextLength() : 20, y = d.y + (d.n.gold ? 26 : 19);
          var bx = { l: d.x - w / 2 - 2, r: d.x + w / 2 + 2, t: y - 10, b: y + 2 };
          var hit = !d.n.gold && placed.some(function (o) { return bx.l < o.r && bx.r > o.l && bx.t < o.b && bx.b > o.t; });
          t.classList.toggle("rk-off", hit);
          if (!hit) placed.push(bx);
        });
    }
    function status() {   // per answer passage: found by search, one link away, or out of reach
      var on = T.free || T.step >= 4 ? T.fam : T.step === 3 ? { S: 1, R: 1, N: 1, K: 1 } : null, a = T.an;
      return a.golds.map(function (g) {
        if (g.rrf && g.rrf <= 5) return { g: g, s: "found" };
        if (T.step < 2 && !T.free) return { g: g, s: "out" };
        var reach = a.top.filter(function (t) {
          return famsOf(g.id, t.id).some(function (f) { return on ? !!on[f] : a.threads.some(function (h) { return h.to === g && h.f.indexOf(f) >= 0; }); });
        });
        return { g: g, s: reach.length ? "link" : "out", via: reach };
      });
    }
    function paint(instant) {
      var free = T.free || T.step >= 4, st = status(), stOf = {}, av = avail();
      st.forEach(function (x) {
        stOf[x.g.id] = x.s;
        if (T.prev[x.g.id] === "out" && x.s !== "out") ping(x.g.id);   // a passage just came within reach
        T.prev[x.g.id] = x.s;
      });
      T.lines.forEach(function (l) {
        var want;
        if (free) want = T.fam[l.f] ? 1 : 0;
        else if (T.step === 3) want = 1;
        else want = 0;
        // step 4 brings the kinds in one by one, in the caption's order
        if (want !== l.want) { l.wait = want && !free && T.step === 3 ? av.indexOf(l.f) * STAG : 0; l.want = want; }
        if (instant || reduced()) { l.p = want; l.wait = 0; }
      });
      T.thr.forEach(function (l) {
        var want = !free && T.step === 2 ? 1 : 0;
        if (want !== l.want) { l.wait = 0; l.want = want; }
        if (instant || reduced()) { l.p = want; l.wait = 0; }
      });
      T.nodes.forEach(function (d) {
        var n = d.n, cls = "nd" + (n.gold ? " gold" : "") + (n.rrf && n.rrf <= 5 ? " top" : "");
        if (n.gold) cls += " s-" + (stOf[n.id] || "out");
        if (!free && T.step === 1 && n.gold && !(n.rrf && n.rrf <= 5)) cls += " call";
        if (!free && T.step <= 1 && !(n.rrf && n.rrf <= 5) && !n.gold) cls += " dim";
        d.g.setAttribute("class", cls);
      });
      qsa(".spool", $("spools")).forEach(function (b) {
        var f = b.getAttribute("data-f");
        b.setAttribute("aria-pressed", String(!sOff(f) && (free ? !!T.fam[f] : T.step === 3)));
      });
      stage.classList.toggle("free", free);
      paintReach(st);
      kick();
    }
    function ping(id) {
      if (reduced()) return;
      T.nodes.forEach(function (d) {
        var c = d.n.id === id && d.g ? d.g.querySelector(".pg") : null;
        if (c && c.animate) c.animate([{ opacity: 0.95, transform: "scale(1)" }, { opacity: 0, transform: "scale(3.4)" }],
                                      { duration: 1100, delay: 650, easing: "ease-out" });
      });
    }
    function paintReach(st) {
      var k = st.filter(function (x) { return x.s !== "out"; }).length, n = st.length;
      var rn = $("reachN"), bar = $("reachBar"), cap = $("reachCap");
      if (T.reach !== k) {
        var from = T.reach < 0 ? k : T.reach; T.reach = k;
        if (reduced() || from === k) rn.textContent = k + " of " + n;
        else { var t0 = performance.now(); (function tk(now) { var p = clamp((now - t0) / 500, 0, 1); rn.textContent = Math.round(lerp(from, k, eo3(p))) + " of " + n; if (p < 1) requestAnimationFrame(tk); })(t0); }
        rn.classList.remove("bump"); void rn.offsetWidth; rn.classList.add("bump");
      }
      bar.innerHTML = st.map(function (x) { return '<i class="r-' + x.s + '" title="' + esc(x.g.title) + '"></i>'; }).join("");
      var link = st.filter(function (x) { return x.s === "link"; }), out = st.filter(function (x) { return x.s === "out" && !(x.g.rrf && x.g.rrf <= 5); });
      var parts = [];
      st.filter(function (x) { return x.s === "found"; }).forEach(function (x) { parts.push(esc(x.g.title) + ": found by search"); });
      if (link.length) parts.push(listTxt(link.map(function (x) { return esc(x.g.title); })) + ": one link away");
      if (out.length) parts.push(listTxt(out.map(function (x) { return esc(x.g.title); })) + ": out of reach");
      cap.innerHTML = parts.join(" · ");
    }
    // motion: stars float, dragged stars spring home, lines draw in and out
    function frame(now) {
      T.raf = 0;
      var dt = T.last ? Math.min(0.05, (now - T.last) / 1000) : 0; T.last = now; T.t += dt;
      var still = reduced(), busy = !still;
      T.nodes.forEach(function (d, i) {
        if (!(T.drag && T.drag.i === i)) { d.dx *= Math.pow(0.0016, dt); d.dy *= Math.pow(0.0016, dt); }
        var fx = still ? 0 : Math.sin(T.t * 0.7 + d.ph) * 2.6, fy = still ? 0 : Math.cos(T.t * 0.55 + d.ph * 1.3) * 3.2;
        d.cx = d.x + d.dx + fx; d.cy = d.y + d.dy + fy;
        d.g.setAttribute("transform", "translate(" + d.cx.toFixed(1) + " " + d.cy.toFixed(1) + ")");
      });
      T.lines.concat(T.thr).forEach(function (l) {
        if (l.wait > 0) { l.wait -= dt; busy = true; }
        else if (l.p !== l.want) { l.p = l.want ? Math.min(1, l.p + dt / (l.rel ? 0.9 : 0.7)) : Math.max(0, l.p - dt / 0.35); busy = true; }
        if (l.p <= 0) { if (l.on !== false) { l.on = false; l.el.removeAttribute("d"); l.el.style.opacity = 0; } return; }
        l.on = true;
        l.el.setAttribute("d", arc(l, T.nodes[l.a], T.nodes[l.b], eo3(l.p)));
        l.el.style.opacity = l.faint ? 0.22 : 1;
      });
      if (T.hover >= 0) placeHover(T.hover);
      if (busy && visible()) T.raf = requestAnimationFrame(frame);
    }
    var vis = true;
    function visible() { return vis && doc.visibilityState !== "hidden"; }
    if ("IntersectionObserver" in window) new IntersectionObserver(function (es) { vis = es[0].isIntersecting; kick(); }).observe(stage);
    doc.addEventListener("visibilitychange", kick);
    function kick() { if (!T.raf) { T.last = 0; T.raf = requestAnimationFrame(frame); } }
    // drag a star: it follows the pointer and springs home on release; a tap opens it
    function down(e, i) {
      if (e.button > 0) return;
      e.preventDefault();
      var d = T.nodes[i];
      T.drag = { i: i, sx: e.clientX, sy: e.clientY, dx0: d.dx, dy0: d.dy, moved: false, id: e.pointerId };
      try { d.g.setPointerCapture(e.pointerId); } catch (x) { /* older engines: drag still works inside the star */ }
      d.g.classList.add("grab");
      kick();
    }
    svg.addEventListener("pointermove", function (e) {
      if (!T.drag) return;
      var d = T.nodes[T.drag.i], r = svg.getBoundingClientRect(), k = T.W / (r.width || 1);
      var mx = (e.clientX - T.drag.sx) * k, my = (e.clientY - T.drag.sy) * k;
      if (Math.abs(mx) + Math.abs(my) > 5) T.drag.moved = true;
      d.dx = T.drag.dx0 + mx; d.dy = T.drag.dy0 + my; kick();
    });
    function up() {
      if (!T.drag) return;
      var i = T.drag.i, moved = T.drag.moved;
      T.nodes[i].g.classList.remove("grab"); T.drag = null; kick();
      if (!moved) openDrawer(i);
    }
    svg.addEventListener("pointerup", up);
    svg.addEventListener("pointercancel", function () { if (T.drag) { T.nodes[T.drag.i].g.classList.remove("grab"); T.drag = null; kick(); } });
    // hover card
    var hc = $("hover");
    function showHover(i) {
      var n = T.nodes[i].n; T.hover = i;
      hc.innerHTML = "<b>" + esc(n.title) + "</b>" + (n.gold ? '<span class="badge">answer passage</span>' : "") +
        '<span class="hm">first search ' + rankTxt(n.rrf) + "</span><span class=\"hs\">" + esc(firstSentence(n.text)) + "</span>";
      hc.classList.add("on"); placeHover(i);
    }
    function placeHover(i) {
      var d = T.nodes[i], r = svg.getBoundingClientRect(), sr = stage.getBoundingClientRect(), k = r.width / T.W;
      var x = r.left - sr.left + d.cx * k, y = r.top - sr.top + d.cy * k, w = hc.offsetWidth, h = hc.offsetHeight;
      var left = clamp(x - w / 2, 10, sr.width - w - 10), topY = y - h - 26;
      if (topY < 64) topY = y + 28;
      hc.style.transform = "translate(" + left.toFixed(0) + "px," + topY.toFixed(0) + "px)";
    }
    function hideHover() { T.hover = -1; hc.classList.remove("on"); }
    // the drawer: the whole passage, the titles it names, its links in the whole corpus
    var dw = $("drawer"), lastFocus = null;
    function marks(text, others) {
      var spans = [];
      others.forEach(function (t) {
        var vs = [t], base = t.replace(/\s*\([^)]*\)\s*$/, "");
        if (base !== t && base.length > 3) vs.push(base);
        vs.forEach(function (v) {
          var re = new RegExp("(^|[^\\w])(" + v.replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&") + ")(?!\\w)", "g"), m;
          while ((m = re.exec(text))) { var a0 = m.index + m[1].length; spans.push([a0, a0 + m[2].length]); }
        });
      });
      spans.sort(function (x, y) { return x[0] - y[0]; });
      var out = "", at = 0;
      spans.forEach(function (s) { if (s[0] < at) return; out += esc(text.slice(at, s[0])) + "<mark>" + esc(text.slice(s[0], s[1])) + "</mark>"; at = s[1]; });
      return out + esc(text.slice(at));
    }
    function openDrawer(i) {
      var n = T.nodes[i].n, others = S().nodes.filter(function (x) { return x !== n; }).map(function (x) { return x.title; });
      lastFocus = T.nodes[i].g; T.open = i;
      $("dwT").textContent = n.title;
      $("dwM").innerHTML = (n.gold ? '<span class="badge">answer passage</span>' : "") + '<span class="hm">first search ' + rankTxt(n.rrf) + "</span>";
      var txt = marks(n.text, others);
      $("dwX").innerHTML = txt;
      $("dwN").hidden = txt.indexOf("<mark>") < 0;
      $("dwL").innerHTML = FAM.map(function (f) {
        return "<li><svg viewBox=\"0 0 40 8\" aria-hidden=\"true\"><line x1=\"1\" y1=\"4\" x2=\"39\" y2=\"4\" class=\"ln-" + f + "\"/></svg><span>" + FN[f] + "</span><b>" + (sOff(f) ? "none" : n.deg[f].toLocaleString("en-US")) + "</b></li>";
      }).join("");
      dw.classList.add("open"); dw.setAttribute("aria-hidden", "false");
      $("dwClose").focus();
    }
    function closeDrawer() {
      if (!dw.classList.contains("open")) return false;
      dw.classList.remove("open"); dw.setAttribute("aria-hidden", "true"); T.open = -1;
      if (lastFocus && T.nodes.some(function (d) { return d.g === lastFocus; })) lastFocus.focus();
      return true;
    }
    $("dwClose").addEventListener("click", closeDrawer);
    escStack.push(closeDrawer);
    // the spools
    var sp = $("spools");
    sp.innerHTML = FAM.map(function (f) {
      return '<button type="button" class="spool" data-f="' + f + '" aria-pressed="true" aria-describedby="tip-' + f + '">' +
             '<svg viewBox="0 0 60 10" aria-hidden="true"><line x1="2" y1="5" x2="58" y2="5" class="ln-' + f + '"/></svg>' +
             '<span class="sl"><b>' + f + '</b> <span class="lg">' + FN[f] + '</span><span class="sh">' + FSH[f] + "</span></span>" +
             '<span class="tip" role="tooltip" id="tip-' + f + '"></span></button>';
    }).join("");
    function paintSpools() {
      qsa(".spool", sp).forEach(function (b) {
        var f = b.getAttribute("data-f"), off = sOff(f);
        if (off) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");   // keeps focus and its tooltip
        b.querySelector(".tip").textContent = off ? "This corpus has no hyperlinks." : FTIP[f];
        b.setAttribute("aria-label", FN[f] + (off ? ": none in this corpus" : ""));
      });
    }
    qsa(".spool", sp).forEach(function (b) {
      b.addEventListener("click", function () {
        var f = b.getAttribute("data-f");
        if (sOff(f)) return;
        // the first flip starts from every kind off, wherever the reader is in the story
        if (!T.touched) { FAM.forEach(function (x) { T.fam[x] = false; }); T.touched = true; }
        T.fam[f] = !T.fam[f]; T.free = true; paint();
      });
    });
    // build or rebuild for the current question
    function build() {
      svg.textContent = "";
      gAxis = el("g", { class: "axis" }, svg); gE = el("g", { class: "edges" }, svg); gN = el("g", { class: "nodes" }, svg);
      T.an = analyse(); T.reach = -1; T.prev = {}; T.thr = []; hideHover(); closeDrawer();
      paintReach(status());   // the caption's height is part of the layout below
      layout(); drawAxis(); makeNodes(); anchorLabels(); makeLines(); paintSpools(); paintSteps(); paint(true); kick();
    }
    Steps(stepsBox, function (i) {
      T.step = i; if (i < 4) T.free = false;
      if (i === 4 && !T.touched) FAM.forEach(function (x) { T.fam[x] = false; });
      if (T.an) paint(); stage.classList.toggle("turn", i === 4);
    });
    build();
    var rt = 0;
    window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { layout(); drawAxis(); anchorLabels(); T.reach = -1; paint(true); }, 120); });
    // a new question starts the switches over: all off again; the step in view stays (T.step)
    qListeners.push(function () { T.free = false; T.touched = false; FAM.forEach(function (x) { T.fam[x] = false; }); build(); });
    if (!PRM.get("q") && CUR) writeURL({ q: CUR.slug });
  }

  // ---------- Chapter 2: shrink the haystack (the same dots, zoomed)
  function initHaystack() {
    var cv = $("hay"), stage = $("stage"), stepsBox = $("steps");
    if (!cv || !stage || !D) return;
    var ctx = cv.getContext("2d"), N = D.numbers;
    var ctrN = $("hayN"), ctrC = $("hayC"), leg = $("hayLeg"), live = $("hayLive"), tabs = $("dsTabs"), ctrBox = stage.querySelector(".ctr");
    var pinned = DSS.indexOf(PRM.get("ds")) >= 0;
    var H = { ds: pinned ? PRM.get("ds") : (CUR ? CUR.ds : "2wiki"), step: 0, W: 0, H: 0, sky: [], pool: [], links: [], five: [],
              from: null, to: null, p: 1, raf: 0, last: 0, cf: null, r0: 14, avail: 200 };
    // what each step shows: the lens, the zoom, the first search's passages (a), the walk's (b), the shortlist's ring,
    // the 100-square unit chart, and the five the rankers keep; each eases in over its own window of the move
    var KEYS = ["lens", "zoom", "a", "b", "ring", "unit", "five"];
    function state(o) { var s = {}; KEYS.forEach(function (k) { s[k] = o[k] || 0; }); return s; }
    var STATES = [
      state({}),
      state({ lens: 1, zoom: 1, a: 1 }),
      state({ lens: 1, zoom: 1, a: 1, b: 1 }),
      state({ lens: 1, zoom: 1, a: 1, b: 1, ring: 1 }),
      state({ lens: 1, zoom: 1, a: 1, b: 1, unit: 1 }),
      state({ lens: 1, zoom: 1, a: 1, b: 1, five: 1 })
    ];
    var WIN = { lens: [0, 0.3], zoom: [0.22, 0.85], a: [0.62, 1], b: [0.05, 0.95], ring: [0.1, 0.75], unit: [0.15, 1], five: [0, 1] };
    var ZOOMED = "zoomed in: 1 dot = 1 passage", SPLIT = ZOOMED + " · split not to scale";
    var LEG = ["1 dot ≈ 1,000 passages", SPLIT, SPLIT, SPLIT, "1 square = 1% of the answer passages", ZOOMED];
    function dec(s) { var m = /\.(\d+)/.exec(String(s)); return m ? m[1].length : 0; }
    function nums() {
      var t = TAG[H.ds];
      return { corpus: num(N["nCorpus" + t]), corpusS: N["nCorpus" + t], rows: num(N["nCovRows" + t]), rowsS: N["nCovRows" + t],
               share: N["nCovShare" + t], rec: N["nCovRec" + t], ci: N["nCovRec" + t + "ci"] };
    }
    function ctrOf(i) {   // the counter at the end of each step
      var n = nums();
      return [
        { v: n.corpus, s: n.corpusS, c: "passages in the sky" },
        { v: n.corpus, s: n.corpusS, c: "passages in the sky" },
        { v: n.rows, s: n.rowsS, c: "passages on the shortlist, on average" },
        { v: num(n.share), s: n.share + "%", c: "of the sky", d: dec(n.share) },
        { v: num(n.rec), s: n.rec + "%", c: "of the answer passages kept", d: dec(n.rec) },
        { v: 5, s: "5", c: "passages the rankers keep" }
      ][i];
    }
    function texts() {
      var n = nums();
      return [
        "This is the sky: every passage a search could return, <b>" + n.corpusS + "</b> of them. Each dot stands for about 1,000.",
        "A question arrives, and we zoom in until one dot is one passage. The first search lights the ones that look most like it.",
        "Then it walks out along their links and brings in the neighbours.",
        "That is the shortlist: about <b>" + n.rowsS + "</b> passages, just <b>" + n.share + "%</b> of the sky.",
        "And it keeps the answers: <b>" + n.rec + "%</b> of the answer passages are still on it.<span class=\"ci\">95% interval " + ciTxt(n.ci) + "</span>",
        "Then the rankers keep only five. Chapter 3 shows how they choose."
      ];
    }
    function seedR(s) { return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
    function pads() {   // keep the picture clear of the counter, the tabs and the legend, wherever the layout puts them
      var cr = cv.getBoundingClientRect(), top = 14, bot = 14;
      [tabs, ctrBox, leg].forEach(function (e) {
        var r = e ? e.getBoundingClientRect() : null;
        if (!r || !r.height) return;
        if ((r.top + r.bottom) / 2 - cr.top < cr.height / 2) top = Math.max(top, r.bottom - cr.top + 14);
        else bot = Math.max(bot, cr.bottom - r.top + 14);
      });
      return { top: top, bot: bot };
    }
    function build() {
      var r = cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
      H.W = Math.max(240, r.width); H.H = Math.max(200, r.height);
      cv.width = Math.round(H.W * dpr); cv.height = Math.round(H.H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var n = nums(), rnd = seedR(917331 + DSS.indexOf(H.ds) * 101), skyN = Math.max(1, Math.round(n.corpus / 1000)), pd = pads();
      H.avail = Math.max(120, H.H - pd.top - pd.bot);
      H.C = [H.W * 0.5, pd.top + H.avail * 0.5];
      H.Rc = Math.min(H.W * 0.42, H.avail * 0.46);
      H.sky = [];
      for (var i = 0; i < skyN; i++) H.sky.push({ x: 8 + rnd() * (H.W - 16), y: 8 + rnd() * (H.H - 16), a: 0.25 + rnd() * 0.55, lit: false });
      // the shortlist is about rows / 1,000 dots of this sky: the lens lights that many, nearest the centre
      var byD = H.sky.map(function (s, j) { return [Math.hypot(s.x - H.C[0], s.y - H.C[1]), j]; }).sort(function (a, b) { return a[0] - b[0]; });
      H.r0 = 14;
      byD.slice(0, Math.max(1, Math.round(n.rows / 1000))).forEach(function (p, j) {
        var s = H.sky[p[1]]; s.lit = true;
        if (!j) { s.x = H.C[0]; s.y = H.C[1]; } else H.r0 = Math.max(H.r0, p[0] + 9);
      });
      var pn = Math.round(n.rows), ga = Math.PI * (3 - Math.sqrt(5));
      H.pool = [];
      for (var k = 0; k < pn; k++) {
        var rr = Math.sqrt((k + 0.5) / pn), th = k * ga;
        H.pool.push({ x: H.C[0] + Math.cos(th) * rr * H.Rc, y: H.C[1] + Math.sin(th) * rr * H.Rc, inner: rr < 0.62, j: rnd() });
      }
      H.links = [];
      var inner = H.pool.filter(function (p) { return p.inner; }), outer = H.pool.filter(function (p) { return !p.inner; });
      for (var m = 0; m < 70 && inner.length && outer.length; m++) H.links.push([inner[Math.floor(rnd() * inner.length)], outer[Math.floor(rnd() * outer.length)]]);
      var gapX = Math.min(64, H.W / 7);
      H.five = [0, 1, 2, 3, 4].map(function (q) { return { p: H.pool[Math.floor((q + 0.5) / 5 * pn * 0.9)], x: H.C[0] + (q - 2) * gapX, y: H.C[1] }; });
    }
    function val(st, k) {
      if (!H.from) return st[k];
      var w = WIN[k], p = clamp((H.p - w[0]) / (w[1] - w[0]), 0, 1);
      return lerp(H.from[k], H.to[k], eio(p));
    }
    function draw() {
      var to = H.to || STATES[H.step], v = {};
      KEYS.forEach(function (k) { v[k] = val(to, k); });
      ctx.clearRect(0, 0, H.W, H.H);
      var C = H.C, z = v.zoom, scale = 1 + z * z * 46, fadeSky = 1 - z, pz = clamp((z - 0.45) / 0.55, 0, 1);
      H.sky.forEach(function (s) {
        var x, y, a;
        if (s.lit && v.lens > 0) {   // the lit dots fold into the centre as the shortlist opens out of them
          a = Math.max(s.a * fadeSky, v.lens * (1 - pz));
          if (a <= 0.01) return;
          x = lerp(s.x, C[0], eio(z)); y = lerp(s.y, C[1], eio(z));
          ctx.globalAlpha = a; ctx.fillStyle = "#ffce8d"; ctx.beginPath(); ctx.arc(x, y, 1.3 + v.lens * 1.3, 0, 6.2832); ctx.fill();
          return;
        }
        if (fadeSky <= 0.01) return;
        x = C[0] + (s.x - C[0]) * scale; y = C[1] + (s.y - C[1]) * scale;
        if (x < -4 || y < -4 || x > H.W + 4 || y > H.H + 4) return;
        ctx.globalAlpha = s.a * fadeSky * (1 - 0.45 * v.lens); ctx.fillStyle = "#f5effb";
        ctx.fillRect(x - 1, y - 1, 2, 2);
      });
      ctx.globalAlpha = 1;
      if (v.lens > 0 && z < 0.98) {
        ctx.globalAlpha = v.lens * (1 - z); ctx.strokeStyle = "#ffce8d"; ctx.lineWidth = 1.4;
        ctx.beginPath(); ctx.arc(C[0], C[1], lerp(H.r0, H.Rc, z), 0, 6.2832); ctx.stroke(); ctx.globalAlpha = 1;
      }
      if (pz > 0) {
        var dimU = 1 - 0.78 * v.unit, f5 = v.five;
        var later = Math.max(v.ring, v.unit, v.five);
        if (v.b > 0 && later < 1) {   // the walk's links draw out, then stay faintly until the shortlist closes
          ctx.strokeStyle = "#8cdbdf"; ctx.lineWidth = 0.7;
          H.links.forEach(function (l, i) {
            var q = clamp(v.b * 1.6 - i / H.links.length * 0.6, 0, 1); if (q <= 0) return;
            ctx.globalAlpha = (0.2 + 0.4 * Math.sin(Math.PI * Math.min(1, v.b * 1.15))) * pz * (1 - later);
            ctx.beginPath(); ctx.moveTo(l[0].x, l[0].y); ctx.lineTo(lerp(l[0].x, l[1].x, q), lerp(l[0].y, l[1].y, q)); ctx.stroke();
          });
        }
        H.pool.forEach(function (p) {
          var on = p.inner ? clamp(v.a * 1.4 - p.j * 0.4, 0, 1) : clamp(v.b * 1.4 - p.j * 0.4, 0, 1);
          var a = pz * (0.16 + 0.84 * on) * dimU * (1 - f5 * 0.85);
          if (a <= 0.01) return;
          // gold: what the first search lit; chalk: the neighbours the walk brought in (the split is not to scale)
          ctx.globalAlpha = a; ctx.fillStyle = p.inner && on > 0 ? "#ffce8d" : "#f5effb";
          var sz = p.inner && on > 0 ? 2.6 : 2.2;
          ctx.fillRect(p.x - sz / 2, p.y - sz / 2, sz, sz);
        });
        if (v.ring > 0) {
          ctx.globalAlpha = v.ring * 0.9; ctx.strokeStyle = "#ffce8d"; ctx.lineWidth = 1.3; ctx.setLineDash([3, 4]);
          ctx.beginPath(); ctx.arc(C[0], C[1], H.Rc + 10, -Math.PI / 2, -Math.PI / 2 + 6.2832 * eio(v.ring)); ctx.stroke(); ctx.setLineDash([]);
        }
        if (f5 > 0) {
          H.five.forEach(function (q, i) {
            var e = eio(clamp(f5 * 1.3 - i * 0.07, 0, 1)), x = lerp(q.p.x, q.x, e), y = lerp(q.p.y, q.y, e), r = lerp(1.2, 7, e);
            var g = ctx.createRadialGradient(x, y, 0, x, y, r * 3.2); g.addColorStop(0, "rgba(243,195,79,.55)"); g.addColorStop(1, "rgba(243,195,79,0)");
            ctx.globalAlpha = f5; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 3.2, 0, 6.2832); ctx.fill();
            ctx.fillStyle = "#f5effb"; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.2832); ctx.fill();
          });
        }
        ctx.globalAlpha = 1;
      }
      if (v.unit > 0) {
        var ug = unitGeo(), rec = Math.round(num(nums().rec)), cell = ug.cell, gx = ug.gx, gy = ug.gy;
        for (var i = 0; i < 100; i++) {
          var cx = gx + (i % 10) * cell, cy = gy + Math.floor(i / 10) * cell, q = clamp(v.unit * 1.5 - i / 100 * 0.5, 0, 1);
          if (q <= 0) continue;
          ctx.globalAlpha = q;
          if (i < rec) { ctx.fillStyle = "#ffce8d"; ctx.fillRect(cx + 2, cy + 2, cell - 4, cell - 4); }
          else { ctx.strokeStyle = "#bcb2ca"; ctx.lineWidth = 1.2; ctx.setLineDash([2, 2]); ctx.strokeRect(cx + 2.5, cy + 2.5, cell - 5, cell - 5); ctx.setLineDash([]); }
        }
        ctx.globalAlpha = 1;
      }
      if (H.hl && !H.from) {   // the mark under the pointer or the finger
        ctx.globalAlpha = 1; ctx.strokeStyle = "#ffce8d"; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.arc(H.hl.x, H.hl.y, H.hl.r, 0, 6.2832); ctx.stroke();
      }
      paintCounter();
    }
    function unitGeo() { var side = Math.min(H.W * 0.6, H.avail * 0.9, 300); return { cell: side / 10, gx: H.C[0] - side / 2, gy: H.C[1] - side / 2 }; }
    // hover or tap a mark: only what it really stands for (paper's call 3). No passage is named, except the real five
    // at the end when the question in the header is from this dataset and its rankers' top fives are stored.
    var tip = $("hayTip");
    function realFive() {
      if (!CUR || CUR.ds !== H.ds) return null;
      var by = {};
      CUR.s.nodes.forEach(function (x) { if (x.gnn) by[x.gnn] = x; });
      if (!by[1]) return null;
      return [1, 2, 3, 4, 5].map(function (r) {
        var x = by[r];
        return x ? "Your question: the neighbour-aware ranker’s #" + r + " is " + x.title + (x.gold ? ", an answer passage." : ".")
                 : "One of the five passages the rankers keep.";
      });
    }
    function marks() {   // the marks of this step's settled picture: [x, y, radius, what it is]
      var st = H.step, n = nums(), out = [];
      if (st === 0) { H.sky.forEach(function (s) { out.push([s.x, s.y, 2, "One dot: about 1,000 passages."]); }); return out; }
      if (st === 4) {
        var ug = unitGeo(), rec = Math.round(num(n.rec));
        for (var i = 0; i < 100; i++) {
          out.push([ug.gx + (i % 10) * ug.cell + ug.cell / 2, ug.gy + Math.floor(i / 10) * ug.cell + ug.cell / 2, ug.cell / 2,
                    "One square: 1% of the answer passages, " + (i < rec ? "still on the shortlist." : "not on it.")]);
        }
        return out;
      }
      if (st === 5) {
        var five = realFive();
        H.five.forEach(function (q, i) { out.push([q.x, q.y, 9, five ? five[i] : "One of the five passages the rankers keep."]); });
        H.pool.forEach(function (p) { out.push([p.x, p.y, 2, "One of the shortlist’s other passages."]); });
        return out;
      }
      H.pool.forEach(function (p) {
        if (st === 1 && !p.inner) return;
        var t = st === 3 ? "One of about " + n.rowsS + " passages on the shortlist, " + n.share + "% of the sky in all."
              : (p.inner ? "One passage the first search lit." : "One passage the walk brought in along links.") + " The split is a sketch, not to scale.";
        out.push([p.x, p.y, 2, t]);
      });
      return out;
    }
    function tipAt(cx, cy) {
      if (H.from) { hideTip(); return; }
      var r = cv.getBoundingClientRect(), x = cx - r.left, y = cy - r.top, best = null, bd = 22;
      marks().forEach(function (m) { var d = Math.hypot(m[0] - x, m[1] - y) - m[2]; if (d < bd) { bd = d; best = m; } });
      if (!best) { hideTip(); return; }
      H.hl = { x: best[0], y: best[1], r: best[2] + 5 }; draw();
      tip.textContent = best[3]; tip.classList.add("on");
      var sr = stage.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
      var X = r.left - sr.left + best[0], Y = r.top - sr.top + best[1];
      var left = clamp(X - w / 2, 10, sr.width - w - 10), top = Y - h - best[2] - 14;
      if (top < 10) top = Y + best[2] + 14;
      tip.style.transform = "translate(" + left.toFixed(0) + "px," + top.toFixed(0) + "px)";
    }
    function hideTip() { tip.classList.remove("on"); if (H.hl) { H.hl = null; draw(); } }
    cv.addEventListener("pointermove", function (e) { if (e.pointerType === "mouse") tipAt(e.clientX, e.clientY); });
    cv.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse") hideTip(); });
    cv.addEventListener("click", function (e) { tipAt(e.clientX, e.clientY); });
    var shown = {};
    function ctrNow() {   // integers tick on a log scale; shares count up to the filed figure's own decimals
      var T = ctrOf(H.step), F = H.cf;
      if (!F || !H.from || H.p >= 1) return T.s;
      var p = eo3(clamp(H.p / 0.85, 0, 1)), n = nums();
      if (T.d != null) return lerp(F.d != null ? F.v : 0, T.v, p).toFixed(T.d) + "%";
      var a = F.d != null ? (T.v < n.rows ? n.rows : n.corpus) : F.v;
      if (a === T.v) return T.s;
      return Math.round(Math.exp(lerp(Math.log(a), Math.log(T.v), p))).toLocaleString("en-US");
    }
    function paintCounter() {
      var T = ctrOf(H.step), txt = ctrNow(), lg = LEG[H.step];
      if (shown.t !== txt) { shown.t = txt; ctrN.textContent = txt; }
      if (shown.c !== T.c) { shown.c = T.c; ctrC.textContent = T.c; }
      if (shown.l !== lg) { shown.l = lg; leg.textContent = lg; }
    }
    function announce() { var T = ctrOf(H.step); live.textContent = DSN[H.ds] + ": " + T.s + " " + T.c + "."; }
    function frame(now) {
      H.raf = 0;
      var dt = H.last ? Math.min(0.05, (now - H.last) / 1000) : 0; H.last = now;
      if (H.from && H.p < 1) H.p = Math.min(1, H.p + dt / 1.6);
      draw();
      if (H.from && H.p < 1) H.raf = requestAnimationFrame(frame);
      else { H.from = null; H.cf = null; H.last = 0; }
    }
    function go(i, instant) {
      var prev = H.step; H.step = i; tip.classList.remove("on"); H.hl = null;
      if (instant || reduced() || prev === i) { H.from = null; H.cf = null; H.to = STATES[i]; H.p = 1; draw(); return; }
      var cur = {}, to = H.to || STATES[prev];
      KEYS.forEach(function (k) { cur[k] = H.from ? val(to, k) : to[k]; });
      H.from = cur; H.to = STATES[i]; H.p = 0; H.cf = ctrOf(prev);
      if (!H.raf) { H.last = 0; H.raf = requestAnimationFrame(frame); }
    }
    function paintSteps() { var t = texts(); qsa(".step", stepsBox).forEach(function (s, i) { s.querySelector(".st").innerHTML = t[i] || ""; }); }
    tabs.innerHTML = DSS.map(function (ds) { return '<button type="button" class="tab" data-ds="' + ds + '" aria-pressed="false">' + DSN[ds] + "</button>"; }).join("");
    function paintTabs() { qsa(".tab", tabs).forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-ds") === H.ds)); }); }
    function setDs(ds) { H.ds = ds; H.hl = null; tip.classList.remove("on"); paintTabs(); paintSteps(); build(); H.from = null; H.cf = null; H.p = 1; H.to = STATES[H.step]; draw(); }
    qsa(".tab", tabs).forEach(function (b) {
      b.addEventListener("click", function () {
        var ds = b.getAttribute("data-ds"); if (ds === H.ds) return;
        pinned = true; writeURL({ ds: ds }); setDs(ds); announce();
      });
    });
    paintTabs(); paintSteps(); build(); H.to = STATES[0]; draw();
    var first = true;
    Steps(stepsBox, function (i) { go(i, false); if (!first) announce(); first = false; });
    var rt = 0;
    window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { H.hl = null; tip.classList.remove("on"); build(); H.from = null; H.cf = null; H.p = 1; H.to = STATES[H.step]; draw(); }, 120); });
    qListeners.push(function (q) { if (!pinned && q.ds !== H.ds) setDs(q.ds); });
  }

  // ---------- chapters 3 to 6: shared pieces. Every number and every call word below is filed data (window.PG_DATA.s2),
  // derived at build time from the records' intervals; nothing here computes a result.
  var S2 = D && D.s2 ? D.s2 : null;
  function sv(t, a, p) { var e = doc.createElementNS(NS, t); for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function boldCall(s) { return esc(s).replace(/\b(higher|lower|level|above|below|slower|faster)\b/g, "<b>$1</b>"); }
  function capF(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function keepTipIn(b) {   // a note that would run past the stage's side (or the screen's) moves back inside it
    var tp = b.querySelector(".tip"); if (!tp) return;
    tp.style.left = ""; tp.style.right = "";
    var st = b.closest(".stage"), R = st ? st.getBoundingClientRect() : { left: 0, right: document.documentElement.clientWidth };
    var lo = R.left + 8, hi = R.right - 8, r = tp.getBoundingClientRect(), dx = 0;
    if (r.right > hi) dx = hi - r.right;
    if (r.left + dx < lo) dx = lo - r.left;
    if (Math.abs(dx) > 0.5) { tp.style.left = Math.round(tp.offsetLeft + dx) + "px"; tp.style.right = "auto"; }
  }
  function tipToggle(b) {   // a tap shows a control's note for a moment; hover and keyboard focus show it through the CSS
    var t = 0;
    b.addEventListener("pointerenter", function () { keepTipIn(b); });
    b.addEventListener("focus", function () { keepTipIn(b); });
    b.addEventListener("click", function () { keepTipIn(b); b.classList.add("open"); clearTimeout(t); t = setTimeout(function () { b.classList.remove("open"); }, 2600); });
    b.addEventListener("blur", function () { b.classList.remove("open"); });
  }
  function DsTabs(box, onPick) {   // ?ds= pins the dataset; otherwise it follows the question in the header
    var pinned = DSS.indexOf(PRM.get("ds")) >= 0, cur = pinned ? PRM.get("ds") : (CUR ? CUR.ds : "2wiki");
    box.innerHTML = DSS.map(function (ds) { return '<button type="button" class="tab" data-ds="' + ds + '" aria-pressed="false">' + DSN[ds] + "</button>"; }).join("");
    function paint() { qsa(".tab", box).forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-ds") === cur)); }); }
    qsa(".tab", box).forEach(function (b) {
      b.addEventListener("click", function () {
        var ds = b.getAttribute("data-ds"); if (ds === cur) return;
        pinned = true; cur = ds; writeURL({ ds: ds }); paint(); onPick(ds);
      });
    });
    qListeners.push(function (q) { if (!pinned && q.ds !== cur) { cur = q.ds; paint(); onPick(cur); } });
    paint();
    return { get: function () { return cur; } };
  }
  function stepTexts(box, t) { qsa(".step", box).forEach(function (s, i) { s.querySelector(".st").innerHTML = t[i] || ""; }); }
  function Loop(tick) {   // one animation loop per chapter: tick(dt) returns true while it needs another frame
    var raf = 0, last = 0;
    function frame(now) {
      raf = 0;
      var dt = last ? Math.min(0.05, (now - last) / 1000) : 0; last = now;
      if (tick(dt) && doc.visibilityState !== "hidden") raf = requestAnimationFrame(frame); else last = 0;
    }
    function kick() { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } }
    doc.addEventListener("visibilitychange", function () { if (doc.visibilityState !== "hidden") kick(); });
    return { kick: kick };
  }
  function niceStep(span) { var s = [0.5, 1, 2, 5, 10, 20]; for (var i = 0; i < s.length; i++) if (span / s[i] <= 6) return s[i]; return 50; }
  function sgnTxt(v, d) { var t = Math.abs(v).toFixed(d || 0); return v > 0 ? "+" + t : v < 0 ? "−" + t : "0"; }
  function wordNum(n) { return ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][n] || String(n); }

  // ---------- Chapter 3: meet the rankers
  var HUE = ["#7aa7ff", "#ff8a7a", "#8fd18a", "#f2b56b", "#c49cff", "#5fd4e0", "#ff9ecf", "#b8c46a", "#e6e1d3", "#9aa7ff"];
  function rgbOf(h) { var n = parseInt(h.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function hexOf(c) { return "#" + c.map(function (v) { var s = Math.round(clamp(v, 0, 255)).toString(16); return s.length < 2 ? "0" + s : s; }).join(""); }
  var FPR = [
    { n: "First search", d: "Its place in the first search’s list, which blends the two rankings below." },
    { n: "By meaning", d: "Its rank when every passage is compared with the question by meaning." },
    { n: "By words", d: "Its rank when passages are compared by the words they share with the question." },
    { n: "Meaning match", d: "How close it sits to the question in meaning, from 0 to 1." },
    { n: "Links", d: "Its rule links, entity links and neighbour links in the whole passage set." }
  ];
  function fpVals(n) {
    function rb(r) { return r ? clamp(1 - Math.log10(r) / 3, 0.04, 1) : 0.02; }
    return [rb(n.rrf), rb(n.dense), rb(n.sparse), n.cos == null ? 0 : clamp(n.cos, 0, 1), clamp(Math.log10(1 + n.deg.R + n.deg.N + n.deg.K) / 3.2, 0.03, 1)];
  }
  function keptTxt(k, gt) { return k === gt ? (gt === 2 ? "both answer passages" : "all " + gt + " answer passages") : k + " of the " + gt + " answer passages"; }

  function initRankers() {
    var stage = $("stage"), stepsBox = $("steps");
    if (!stage || !CUR) return;
    var boxM = $("cardsM"), boxG = $("cardsG"), arcs = $("arcs"), chipM = $("chipM"), chipG = $("chipG"), talk = $("talk"), roundEl = $("round");
    var why = $("why"), tryMus = $("tryMus"), fp = $("fp"), live = $("rkLive"), lanes = stage.querySelector(".lanes");
    // two clocks, in seconds: the solo lane sorts in one; the neighbour-aware lane talks for three rounds, then sorts
    var M_END = 1, M_CH = 0.85, RW = 1.2, G_RE = 3.9, G_CH = 4.9, G_END = 5;
    var R = { step: 0, tm: 0, tg: 0, runM: false, runG: false, settle: 0, hide: {}, pitch: 50, o0: [], oM: [], oG: [], cols: [], pairs: [],
              arcEls: [], pulses: [], geo: [], said: {}, fpFrom: null, full: false };
    function S() { return CUR.s; }
    function byRrf(i, j) { var a = S().nodes[i], b = S().nodes[j]; return (a.rrf || 1e9) - (b.rrf || 1e9) || a.id - b.id; }
    function orderOf(key) {   // the first search's order; for a ranker, its stored top five first, then the rest
      var all = S().nodes.map(function (n, i) { return i; }).sort(byRrf);
      if (!key || !R.full) return all;
      var top = all.filter(function (i) { return S().nodes[i][key]; }).sort(function (i, j) { return S().nodes[i][key] - S().nodes[j][key]; });
      return top.concat(all.filter(function (i) { return !S().nodes[i][key]; }));
    }
    // a card is starred only where the record says so: a stored rank, or an answer passage when every one was kept
    function kept(n, key) { return R.full ? !!n[key] : !!n.gold && S().found[key] === S().gt; }
    function B(n) { return "<b>" + esc(n.title) + "</b>"; }
    function texts() {
      var s = S(), f = s.found, gt = s.gt, t = [];
      t[0] = "Two rankers get the same shortlist. Here are " + s.nodes.length + " of its passages, in the first search’s order; gold marks an answer passage.";
      t[1] = "Each card carries a fingerprint: its first-search rank, how close it is in meaning and in words, and its links. Tap a card.";
      var up = R.full ? s.nodes.filter(function (n) { return n.gold && n.mlp && !(n.rrf && n.rrf <= 5); })[0] : null;
      t[2] = "The solo ranker scores each passage from its own fingerprint, then " +
             (up ? "sorts: it lifts " + B(up) + " from " + rankTxt(up.rrf) + " to #" + up.mlp + "." : "keeps five: " + keptTxt(f.mlp, gt) + ".");
      t[3] = "The neighbour-aware ranker first lets linked passages pass notes, three rounds along the links. Press <b>Let the neighbours talk</b>.";
      t[4] = result();
      return t;
    }
    function result() {
      var s = S(), f = s.found, gt = s.gt, ns = s.nodes;
      if (R.full) {
        var both = ns.filter(function (n) { return n.gold && n.mlp && n.gnn && !(n.rrf && n.rrf <= 5); });
        var gOnly = ns.filter(function (n) { return n.gold && n.gnn && !n.mlp; }), mOnly = ns.filter(function (n) { return n.gold && n.mlp && !n.gnn; });
        var fresh = ns.filter(function (n) { return n.gnn && !n.mlp && !n.rrf; });
        var same = ns.every(function (n) { return !!n.mlp === !!n.gnn; }), out = [];
        if (both.length) out.push("Both lift " + listTxt(both.map(function (n) { return B(n) + " from " + rankTxt(n.rrf) + " to #" + (n.mlp === n.gnn ? n.gnn : n.mlp + " and #" + n.gnn); })) + ".");
        if (gOnly.length) out.push("Only the neighbour-aware ranker keeps " + listTxt(gOnly.map(B)) + ".");
        if (mOnly.length) out.push("Only the solo ranker keeps " + listTxt(mOnly.map(B)) + ".");
        if (fresh.length) out.push("The neighbour-aware ranker also pulls in " + listTxt(fresh.map(B)) + ", which the first search did not list.");
        if (!out.length && same) {
          var miss = ns.filter(function (n) { return n.gold && !n.gnn; }).sort(function (a, b) { return (a.rrf || 1e9) - (b.rrf || 1e9); });
          out.push("Both pick the same five, with " + keptTxt(f.gnn, gt) + ".");
          if (miss.length) out.push("Neither lifts " + (miss.length === 1 ? B(miss[0]) + ", at " + rankTxt(miss[0].rrf) : "the other " + wordNum(miss.length) + ", at " + listTxt(miss.map(function (n) { return rankTxt(n.rrf); }))) + ".");
        }
        return out.join(" ");
      }
      var a = f.mlp, b = f.gnn;
      if (a === b) {
        var far = ns.filter(function (n) { return n.gold && !(n.rrf && n.rrf <= 5); }).sort(function (x, y) { return (y.rrf || 1e9) - (x.rrf || 1e9); })[0];
        if (a === gt && far) return "Both keep " + keptTxt(a, gt) + " in their top five, though the first search ranked " + B(far) + " " + rankTxt(far.rrf) + ".";
        return "Both keep " + keptTxt(a, gt) + " in their top five" + (f.rrf === a ? ", as many as the first search did." : ".");
      }
      return "The solo ranker keeps " + keptTxt(a, gt) + "; the neighbour-aware one keeps " + b + ". " +
             (b < a ? "Passing notes along links does not always help." : "Here asking the neighbours kept one more.");
    }
    function build() {
      var s = S(), ns = s.nodes;
      R.full = ns.some(function (n) { return n.mlp || n.gnn; });
      R.o0 = orderOf(null); R.oM = orderOf("mlp"); R.oG = orderOf("gnn"); R.said = {};
      // one colour per card; in the neighbour-aware lane each card's colour mixes with its linked cards', once a round
      var c0 = []; R.o0.forEach(function (ni, j) { c0[ni] = rgbOf(HUE[j % HUE.length]); });
      var at = {}, seen = {}; ns.forEach(function (n, i) { at[n.id] = i; });
      R.pairs = [];
      ["R", "N", "K"].forEach(function (f) {   // the links the rankers read; hyperlinks are not among them
        (s.edges[f] || []).forEach(function (e) {
          var a = at[e[0]], b = at[e[1]], k = Math.min(a, b) + "-" + Math.max(a, b);
          if (a == null || b == null || a === b || seen[k]) return;
          seen[k] = 1; R.pairs.push([a, b]);
        });
      });
      var nb = ns.map(function () { return []; });
      R.pairs.forEach(function (p) { nb[p[0]].push(p[1]); nb[p[1]].push(p[0]); });
      R.cols = [c0];
      for (var r = 0; r < 3; r++) {
        var pv = R.cols[r];
        R.cols.push(ns.map(function (n, i) {
          if (!nb[i].length) return pv[i];
          var m = [0, 0, 0];
          nb[i].forEach(function (j) { for (var c = 0; c < 3; c++) m[c] += pv[j][c] / nb[i].length; });
          return [0, 1, 2].map(function (c) { return (pv[i][c] + m[c]) / 2; });
        }));
      }
      [boxM, boxG].forEach(function (box) {
        box.textContent = ""; box.classList.add("snap"); box.classList.remove("deal"); void box.offsetWidth; box.classList.add("deal");
        R.o0.forEach(function (ni, j) {
          var n = ns[ni], b = doc.createElement("button");
          b.type = "button"; b.className = "card" + (n.gold ? " gold" : ""); b.setAttribute("data-i", ni);
          b.style.setProperty("--k", (j * 0.045).toFixed(3) + "s");
          b.innerHTML = '<span class="fpm" aria-hidden="true">' + fpVals(n).map(function (v) { return '<i style="height:' + Math.round(14 + v * 86) + '%"></i>'; }).join("") +
                        '</span><span class="ct">' + esc(n.title) + '</span><span class="cr"></span>';
          b.addEventListener("click", function () { openFp(ni, b); });
          box.appendChild(b);
        });
        var more = doc.createElement("p"); more.className = "more"; more.hidden = true; box.appendChild(more);
      });
      arcs.textContent = ""; R.arcEls = []; R.pulses = [];
      R.pairs.forEach(function () { R.arcEls.push(sv("path", {}, arcs)); });
      R.pairs.forEach(function () { R.pulses.push(sv("circle", { r: 3.2, opacity: 0 }, arcs), sv("circle", { r: 3.2, opacity: 0 }, arcs)); });
      $("rkQ").textContent = s.question;
      why.hidden = R.full; tryMus.hidden = R.full;
      closeFp();
      stepTexts(stepsBox, texts());
      fit();
    }
    function fit() {   // how many cards fit; on a short screen, cards no ranker keeps make way, never an answer passage
      var h = boxM.clientHeight || 400, n = S().nodes.length, k = n;
      var drop = S().nodes.map(function (x, i) { return i; }).filter(function (i) { var x = S().nodes[i]; return !x.gold && !x.mlp && !x.gnn; })
        .sort(function (i, j) { return byRrf(j, i); });
      R.hide = {};
      while (k * 44 + (k < n ? 24 : 0) > h && drop.length) { R.hide[drop.shift()] = true; k--; }
      R.pitch = clamp((h - (k < n ? 24 : 0)) / k, 44, 52);
      [boxM, boxG].forEach(function (box) {
        qsa(".card", box).forEach(function (c) { c.hidden = !!R.hide[+c.getAttribute("data-i")]; c._st = null; });
        var more = box.querySelector(".more");
        more.hidden = k === n; more.textContent = "+" + (n - k) + " more not shown";
      });
      paint(true);
    }
    function lay(box, order, key, done, cols) {
      var j = 0, ns = S().nodes;
      order.forEach(function (ni) {
        if (R.hide[ni]) return;
        var c = box.querySelector('.card[data-i="' + ni + '"]'), n = ns[ni], y = j++ * R.pitch;
        var k = done && kept(n, key), below = done && R.full && !n[key], col = hexOf(cols[ni]), st = y + "|" + k + "|" + below + "|" + col;
        if (!c || c._st === st) return;
        if (c._y !== y) { c._y = y; c.style.transform = "translateY(" + y.toFixed(1) + "px)"; R.settle = performance.now() + 1000; }
        c._st = st;
        c.classList.toggle("kept", k); c.classList.toggle("below", below);
        c.style.setProperty("--c", col);
        var fr = n.rrf ? "#" + n.rrf : "—", star = '<span class="star" aria-hidden="true">★</span>', cr;
        if (k && R.full) cr = star + (n.rrf !== n[key] ? "<s>" + fr + "</s> " : "") + "#" + n[key];
        else if (k) cr = star + (n.rrf && n.rrf <= 5 ? "" : "<s>" + fr + "</s> ") + "top 5";
        else cr = below ? "–" : fr;
        c.querySelector(".cr").innerHTML = cr;
        c.setAttribute("aria-label", n.title + (n.gold ? ", answer passage" : "") + ", first search " + rankTxt(n.rrf) +
          (k ? (R.full ? ", this ranker’s #" + n[key] : ", in this ranker’s top five") : below ? ", not in this ranker’s top five" : "") + ". Show its fingerprint.");
      });
    }
    function chip(el, key, done) {
      var s = S(), k = s.found[key], st = done ? key + k : "";
      if (el._st === st) return;
      el._st = st;
      el.innerHTML = done ? "Kept <b>" + k + " of " + s.gt + '</b> answer passages in its top five <span class="sz">&middot; seed 0</span>' : "";
      if (done && !R.said[key]) { R.said[key] = 1; live.textContent = (key === "mlp" ? "Solo ranker" : "Neighbour-aware ranker") + ": kept " + k + " of " + s.gt + " answer passages in its top five."; }
    }
    function paint(instant) {
      var rounds = Math.min(3, Math.floor(R.tg / RW)), mDone = R.tm >= M_CH, gDone = R.tg >= G_CH;
      if (instant) { boxM.classList.add("snap"); boxG.classList.add("snap"); }
      lay(boxM, R.full && R.tm > 0 ? R.oM : R.o0, "mlp", mDone, R.cols[0]);
      lay(boxG, R.full && R.tg >= G_RE ? R.oG : R.o0, "gnn", gDone, R.cols[rounds]);
      chip(chipM, "mlp", mDone); chip(chipG, "gnn", gDone);
      var rt = R.runG && R.tg < 3 * RW ? "Round " + (rounds + 1) + " of 3" : "";
      if (roundEl.textContent !== rt) roundEl.textContent = rt;
      var lb = R.runG ? "Talking…" : R.tg >= G_END ? "Replay the talk" : "Let the neighbours talk";
      if (talk.textContent !== lb) talk.textContent = lb;
      talk.classList.toggle("call", R.step === 3 && !R.runG && R.tg === 0);
      drawArcs();
      if (instant) requestAnimationFrame(function () { requestAnimationFrame(function () { boxM.classList.remove("snap"); boxG.classList.remove("snap"); }); });
    }
    function drawArcs() {   // the links between the neighbour-aware lane's cards, bowed into the gap between the lanes
      var lr = lanes.getBoundingClientRect(), gr = boxG.getBoundingClientRect(), mr = boxM.getBoundingClientRect();
      var x = gr.left - lr.left, room = Math.max(8, gr.left - mr.right - 6), Y = {};
      qsa(".card", boxG).forEach(function (c) {
        if (c.hidden) return;
        var r = c.getBoundingClientRect();
        if (r.bottom > gr.top && r.top < gr.bottom) Y[c.getAttribute("data-i")] = r.top + r.height / 2 - lr.top;
      });
      R.geo = R.pairs.map(function (p, i) {
        var y1 = Y[p[0]], y2 = Y[p[1]], el = R.arcEls[i];
        if (y1 == null || y2 == null) { el.removeAttribute("d"); return null; }
        var bx = x - 2 * Math.min(room, 6 + Math.abs(y2 - y1) * 0.2), ym = (y1 + y2) / 2;
        el.setAttribute("d", "M" + x.toFixed(1) + " " + y1.toFixed(1) + "Q" + bx.toFixed(1) + " " + ym.toFixed(1) + " " + x.toFixed(1) + " " + y2.toFixed(1));
        el.setAttribute("class", R.runG && R.tg < 3 * RW ? "hot" : "");
        return [x, y1, bx, ym, x, y2];
      });
    }
    function drawPulses() {   // each round, a note travels each way along every link
      var on = R.runG && R.tg < 3 * RW, u = on ? (R.tg % RW) / RW : 0;
      R.pulses.forEach(function (c, i) {
        var g = R.geo[i >> 1];
        if (!on || !g) { if (c._on !== false) { c._on = false; c.setAttribute("opacity", 0); } return; }
        var t = eio(clamp(u * 1.12, 0, 1)); if (i % 2) t = 1 - t;
        var a = 1 - t, px = a * a * g[0] + 2 * a * t * g[2] + t * t * g[4], py = a * a * g[1] + 2 * a * t * g[3] + t * t * g[5];
        c._on = true;
        c.setAttribute("opacity", Math.sin(Math.PI * clamp(u, 0, 1)).toFixed(2));
        c.setAttribute("cx", px.toFixed(1)); c.setAttribute("cy", py.toFixed(1));
      });
    }
    var loop = Loop(function (dt) {
      if (R.runM) { R.tm = Math.min(M_END, R.tm + dt); if (R.tm >= M_END) R.runM = false; }
      if (R.runG) { R.tg = Math.min(G_END, R.tg + dt); if (R.tg >= G_END) R.runG = false; }
      paint(false); drawPulses();
      return R.runM || R.runG || performance.now() < R.settle;
    });
    function run(m, g) {
      if (m && R.tm < M_END) R.runM = true;
      if (g) { R.tg = 0; R.runG = true; R.said.gnn = 0; }
      if (reduced()) { if (R.runM) { R.tm = M_END; R.runM = false; } if (R.runG) { R.tg = G_END; R.runG = false; } }
      paint(false); drawPulses(); loop.kick();
    }
    talk.addEventListener("click", function () { if (!R.runG) run(true, true); });
    tipToggle(why);
    tryMus.addEventListener("click", function () { setQ(qOf("erik-hort")); });
    // the fingerprint: some of what the solo ranker reads about one passage
    function openFp(i, from) {
      var n = S().nodes[i], v = fpVals(n), L = n.deg.R + n.deg.N + n.deg.K;
      var vals = [rankTxt(n.rrf), rankTxt(n.dense), rankTxt(n.sparse), n.cos == null ? "not stored" : n.cos.toFixed(2), L.toLocaleString("en-US")];
      R.fpFrom = from;
      $("fpT").innerHTML = esc(n.title) + (n.gold ? '<span class="badge">answer passage</span>' : "");
      $("fpB").innerHTML = FPR.map(function (f, j) {
        return '<li class="fpr" tabindex="0"><span>' + f.n + '</span><span class="fpt"><i style="width:' + Math.round(v[j] * 100) + '%"></i></span><span class="v">' +
               vals[j] + '</span><span class="d">' + f.d + "</span></li>";
      }).join("");
      fp.hidden = false;
      qsa(".card", lanes).forEach(function (c) { c.classList.toggle("sel", +c.getAttribute("data-i") === i); });
      $("fpClose").focus();
    }
    function closeFp() {
      if (fp.hidden) return false;
      fp.hidden = true;
      qsa(".card.sel", lanes).forEach(function (c) { c.classList.remove("sel"); });
      if (R.fpFrom && R.fpFrom.isConnected) R.fpFrom.focus();
      return true;
    }
    $("fpClose").addEventListener("click", closeFp);
    escStack.push(closeFp);
    function atStep(i, instant) {   // the clocks each step stands for
      if (i <= 1) { R.tm = 0; R.tg = 0; R.runM = R.runG = false; }
      else if (i === 2) { R.tg = 0; R.runG = false; if (instant) R.tm = M_END; else if (R.tm < M_END && !R.runM) run(true, false); }
      else if (i === 3) { if (instant || (R.tm < M_END && !R.runM)) { R.tm = M_END; R.runM = false; } }
      else { if (instant || (R.tm < M_END && !R.runM)) { R.tm = M_END; R.runM = false; } if (instant) { R.tg = G_END; R.runG = false; } else if (R.tg === 0 && !R.runG) run(false, true); }
    }
    build();
    Steps(stepsBox, function (i) { R.step = i; stage.classList.toggle("fphl", i === 1); atStep(i, false); paint(false); loop.kick(); });
    var rt = 0;
    window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(fit, 150); });
    qListeners.push(function () { build(); atStep(R.step, true); paint(true); loop.kick(); });
    if (!PRM.get("q") && CUR) writeURL({ q: CUR.slug });
  }

  // ---------- Chapter 4: swap the links
  function initSwap() {
    var stage = $("stage"), stepsBox = $("steps");
    if (!stage || !S2) return;
    var dial = $("dial"), needle = $("needle"), trSw = $("trSw"), say = $("swSay"), barsBox = $("swBars"), chg = $("swChg"), note = $("swNote");
    var RD = ["text", "rule", "hyper"], RDN = { text: "Text links", rule: "Rule links", hyper: "Hyperlinks" }, ANG = { text: -60, rule: 0, hyper: 60 };
    var RDT = { text: "Entity links and neighbour links: links any text has.",
                rule: "Text links plus rule links: a passage that names another’s title links to it.",
                hyper: "Text links plus the hyperlinks the corpus comes with." };
    var TRT = { rule: "The rankers of chapter 3, trained reading rule links.",
                dag: "A second pair, trained reading hyperlinks: an MLP, and the same MLP with one propagation step." };
    var W = { ds: "2wiki", tr: "rule", rd: "rule", step: 0 };
    function hyp() { return W.ds !== "musique"; }
    function fix() { if (!hyp()) { if (W.rd === "hyper") W.rd = "rule"; if (W.tr === "dag") W.tr = "rule"; } }
    dial.innerHTML = RD.map(function (r) {
      return '<button type="button" class="has-tip" data-r="' + r + '" aria-pressed="false" aria-label="' + RDN[r] + '" aria-describedby="dt-' + r + '">' + RDN[r] +
             '<span class="tip" role="tooltip" id="dt-' + r + '"></span></button>';
    }).join("");
    trSw.innerHTML = [["rule", "Rule links"], ["dag", "Hyperlinks ‡"]].map(function (p) {
      return '<button type="button" class="has-tip" data-t="' + p[0] + '" aria-pressed="false" aria-label="' + p[1] + '" aria-describedby="tt-' + p[0] + '">' + p[1] +
             '<span class="tip" role="tooltip" id="tt-' + p[0] + '"></span></button>';
    }).join("");
    qsa("button", dial).forEach(function (b) {
      tipToggle(b);
      b.addEventListener("click", function () { if (b.getAttribute("aria-disabled")) return; W.rd = b.getAttribute("data-r"); paint(); });
    });
    qsa("button", trSw).forEach(function (b) {
      tipToggle(b);
      b.addEventListener("click", function () { if (b.getAttribute("aria-disabled")) return; W.tr = b.getAttribute("data-t"); paint(); });
    });
    barsBox.innerHTML = [0, 1].map(function () {
      return '<div class="bar-r"><div class="bar-h"><span class="bn"></span><span class="bv"></span><span class="bci"></span><span class="bz"></span><span class="gh"></span></div>' +
             '<div class="trk"><i class="fill"></i><i class="band"></i><i class="ref"></i></div></div>';
    }).join("") + '<div class="axis2" aria-hidden="true"><span style="left:0">0</span><span style="left:50%">50</span><span style="left:100%">100</span></div>';
    function texts() {
      var m = !hyp(), w = mqWide.matches;
      return [
        "Both rankers were trained reading rule links. Each bar counts answer passages in the top five, out of 100.",
        (w ? "Turn the dial to text links" : "Tap the text links row") + ": the rule links go, and only entity links and neighbour links stay. Nothing is retrained.",
        m ? "MuSiQue’s corpus has no hyperlinks, so here the dial stops at rule links. 2Wiki and HotpotQA have them."
          : "Now hand them the corpus’s own hyperlinks in place of rule links, still without retraining.",
        m ? "The ‡ pair, trained reading hyperlinks, exists only for 2Wiki and HotpotQA."
          : "A second pair, marked ‡, was trained reading hyperlinks. Swap the other way: hand it rule links.",
        w ? "Your turn: turn the dial, flip the switch, or tap a chart row."
          : "Your turn: tap a chart row, or flip the switch."
      ];
    }
    function paint() {
      fix();
      var sw = S2.swap[W.ds], blk = sw[W.tr], c = blk ? blk[W.rd] : null, diag = W.tr === "rule" ? "rule" : "hyper", ref = blk ? blk[diag] : null;
      qsa("button", dial).forEach(function (b) {
        var r = b.getAttribute("data-r"), off = r === "hyper" && !hyp();
        b.setAttribute("aria-pressed", String(r === W.rd));
        if (off) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
        b.querySelector(".tip").textContent = off ? "MuSiQue’s corpus has no hyperlinks." : RDT[r];
      });
      qsa(".dial-tk", stage).forEach(function (t) {
        var r = t.getAttribute("data-r");
        t.setAttribute("class", "dial-tk" + (r === W.rd ? " on" : r === "hyper" && !hyp() ? " off" : ""));
      });
      needle.style.transform = "rotate(" + ANG[W.rd] + "deg)";
      qsa("button", trSw).forEach(function (b) {
        var t = b.getAttribute("data-t"), off = t === "dag" && !hyp();
        b.setAttribute("aria-pressed", String(t === W.tr));
        if (off) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
        b.querySelector(".tip").textContent = off ? "No ‡ pair on MuSiQue: its corpus has no hyperlinks to train with." : TRT[t];
      });
      say.innerHTML = c ? boldCall(c.say) : "Not filed.";
      var names = W.tr === "rule" ? ["Solo ranker", "Neighbour-aware ranker"] : ["‡ MLP", "‡ MLP + propagation"];
      qsa(".bar-r", barsBox).forEach(function (row, j) {
        var lv = c ? c[j ? "gnn" : "mlp"] : null, d = c ? c[j ? "dg" : "dm"] : null, rf = ref ? ref[j ? "gnn" : "mlp"] : null, trk = row.querySelector(".trk");
        row.querySelector(".bn").textContent = names[j];
        row.querySelector(".bv").textContent = lv ? lv.v : "—";
        row.querySelector(".bci").textContent = lv ? lv.ci : "";
        row.querySelector(".bz").textContent = lv && lv.sz ? "seed 0: " + lv.sz : "";
        row.querySelector(".gh").textContent = lv ? "" : d ? "level not filed; change " + d.v + " (" + d.ci + ")" + (d.sz ? ", seed 0 " + d.sz : "") : "not filed";
        trk.classList.toggle("ghost", !lv);
        if (lv) {
          trk.querySelector(".fill").style.width = lv.x + "%";
          var bd = trk.querySelector(".band"); bd.style.left = lv.lo + "%"; bd.style.width = Math.max(0.4, lv.hi - lv.lo) + "%";
        }
        var rm = trk.querySelector(".ref");
        rm.style.display = rf && W.rd !== diag ? "" : "none";
        if (rf) rm.style.left = rf.x + "%";
      });
      note.textContent = (W.tr === "rule" ? "Mean of " + sw.fits + " fits" : "Three-seed means, seed 0 beside") +
        "; 95% intervals" + (W.rd !== diag ? "; dotted line: as trained." : ".");
      drawChg();
    }
    function drawChg(res, pass) {   // the change against the trained-with read, per kind of links read: solo hollow, neighbour-aware filled
      var sw = S2.swap[W.ds], blk = sw[W.tr], diag = W.tr === "rule" ? "rule" : "hyper";
      var Wd = Math.max(260, chg.clientWidth || 300), rowH = 44, top = 4, lab = mqWide.matches ? 104 : 86, H = top + rowH * 3 + 24, xs = [0];
      RD.forEach(function (r) { var c = blk && blk[r]; if (c) ["dm", "dg"].forEach(function (k) { if (c[k]) xs.push(c[k].lo, c[k].hi); }); });
      var lo = Math.min.apply(null, xs), hi = Math.max.apply(null, xs), pad = Math.max(0.8, (hi - lo) * 0.1);
      lo -= pad; hi += pad;
      var R = res || (mqWide.matches ? 120 : 92), x0 = lab + 8, x1 = Wd - R;
      function X(v) { return (x0 + (v - lo) / (hi - lo) * (x1 - x0)).toFixed(1); }
      var st = niceStep(hi - lo), dd = st < 1 ? 1 : 0, out = "";
      var who = W.tr === "rule" ? ["solo ranker", "neighbour-aware ranker"] : ["‡ MLP", "‡ MLP + propagation"];
      out += '<p class="cg-lg"><span class="o">○</span> ' + who[0] + ' <span class="f">●</span> ' + who[1] + " · change in points</p>";
      out += '<svg viewBox="0 0 ' + Wd + " " + H + '" aria-hidden="true">';
      for (var v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) {
        out += '<line class="cg-ax" x1="' + X(v) + '" y1="' + top + '" x2="' + X(v) + '" y2="' + (top + rowH * 3) + '" opacity=".45"/>' +
               '<text class="cg-t" x="' + X(v) + '" y="' + (top + rowH * 3 + 17) + '" text-anchor="middle">' + sgnTxt(v, dd) + "</text>";
      }
      out += '<line class="cg-zero" x1="' + X(0) + '" y1="' + top + '" x2="' + X(0) + '" y2="' + (top + rowH * 3) + '"/>';
      RD.forEach(function (r, i) {
        var y = top + rowH * i + rowH / 2, c = blk ? blk[r] : null, sel = r === W.rd, can = !(r === "hyper" && !hyp());
        out += '<g class="cg-row' + (sel ? " sel" : "") + '" data-r="' + r + '">';
        out += '<rect class="' + (sel ? "cg-sel" : "cg-hit") + '" x="0" y="' + (y - rowH / 2) + '" width="' + Wd + '" height="' + rowH + '" rx="8"/>';
        out += '<text class="cg-l" x="8" y="' + (y + 4) + '">' + RDN[r] + "</text>";
        if (r === diag) out += '<circle class="cg-dg" cx="' + X(0) + '" cy="' + y + '" r="4"/><text class="cg-t cg-v" x="' + (+X(0) + 10) + '" y="' + (y + 4) + '">0 · trained with</text>';
        else if (!can) out += '<text class="cg-nf" x="' + (+X(0) + 10) + '" y="' + (y + 4) + '">no hyperlinks in this corpus</text>';
        else {
          var vals = [], far = 0;
          ["dm", "dg"].forEach(function (k, j) {
            var d = c ? c[k] : null, yy = y + (j ? 6 : -6);
            if (!d) { vals.push("not filed"); return; }
            far = Math.max(far, +X(d.hi));
            out += '<line class="cg-w" x1="' + X(d.lo) + '" y1="' + yy + '" x2="' + X(d.hi) + '" y2="' + yy + '"/>' +
                   '<circle class="' + (j ? "cg-dg" : "cg-dm") + '" cx="' + X(d.x) + '" cy="' + yy + '" r="4.5"/>';
            vals.push(d.v);
          });
          out += vals[0] === "not filed" && vals[1] === "not filed" ? '<text class="cg-nf" x="' + (+X(0) + 10) + '" y="' + (y + 4) + '">not filed</text>'
               : '<text class="cg-t cg-v" x="' + (Math.max(far, +X(0)) + 10).toFixed(1) + '" y="' + (y + 4) + '">' + vals.join(" · ") + "</text>";
        }
        out += "</g>";
      });
      chg.innerHTML = out + "</svg>";
      // a value that would run past the chart's right edge (phones): widen the values' column and draw again
      var over = 0;
      qsa(".cg-v", chg).forEach(function (t) { over = Math.max(over, +t.getAttribute("x") + t.getComputedTextLength() - (Wd - 6)); });
      if (over > 0.5 && (pass || 0) < 4) { drawChg(R + Math.ceil(over) + 2, (pass || 0) + 1); return; }
      // a row with no numbers says so from the scale's left end when its note would not fit after the zero line
      qsa(".cg-nf", chg).forEach(function (t) {
        if (+t.getAttribute("x") + t.getComputedTextLength() > Wd - 6) { t.setAttribute("x", x0.toFixed(1)); t.classList.add("cg-nfl"); }
      });
      // each row is a button over the chart: a 44-px target that reads the same as the dial
      qsa(".cg-row", chg).forEach(function (g) {
        var r = g.getAttribute("data-r"), c = blk ? blk[r] : null, can = !(r === "hyper" && !hyp());
        g.setAttribute("tabindex", "0"); g.setAttribute("role", "button");
        if (!can) g.setAttribute("aria-disabled", "true");
        g.setAttribute("aria-label", RDN[r] + ": " + (r === diag ? "the links they were trained with" : !can ? "none in this corpus" : c ? c.say : "not filed") + (can ? ". Read these links." : ""));
        function pick() { if (can) { W.rd = r; paint(); var n = chg.querySelector('.cg-row[data-r="' + r + '"]'); if (n) n.focus(); } }
        g.addEventListener("click", pick);
        g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(); } });
      });
    }
    var tabs = DsTabs($("dsTabs"), function (ds) { W.ds = ds; fix(); stepTexts(stepsBox, texts()); paint(); });
    mqWide.addEventListener("change", function () { stepTexts(stepsBox, texts()); });
    W.ds = tabs.get();
    stepTexts(stepsBox, texts());
    var PLAN = [["rule", "rule"], ["rule", "text"], ["rule", "hyper"], ["dag", "rule"], null];
    Steps(stepsBox, function (i) { W.step = i; if (PLAN[i]) { W.tr = PLAN[i][0]; W.rd = PLAN[i][1]; } paint(); });
    var rt = 0;
    window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(drawChg, 150); });
  }

  // ---------- Chapter 5: the race
  function initRace() {
    var stage = $("stage"), stepsBox = $("steps");
    if (!stage || !S2) return;
    var modeBox = $("rcMode"), track = $("rcTrack"), goBtn = $("rcGo"), slow = $("rcSlow"), big = $("rcRatio"), note = $("rcNote");
    var words = stage.querySelector(".rcw");
    var MODES = ["e", "m", "c", "wa", "wb"];
    var MN = { e: "End to end", m: "Model only", c: "Cold forward", wa: "Warm forward", wb: "Warm, batch of 16" };
    var MT = { e: "From the first search’s lists to the top five: the shared shortlist, each model’s inputs, its pass.",
               m: "Each model’s inputs and its pass, without the shared shortlist step.",
               c: "The model’s pass alone, as the cold run meets it.",
               wa: "The pass alone again, rerun on inputs already built.",
               wb: "The same rerun, with sixteen questions at once." };
    var C = { ds: "2wiki", mode: "e", t: 0, run: false, dur: 2.4, step: 0, started: false };
    modeBox.innerHTML = MODES.map(function (m) {
      return '<button type="button" class="has-tip" data-m="' + m + '" aria-pressed="false" aria-label="' + MN[m] + '" aria-describedby="mt-' + m + '">' + MN[m] +
             '<span class="tip below" role="tooltip" id="mt-' + m + '">' + MT[m] + "</span></button>";
    }).join("");
    function lane(n, sub) {
      return '<div class="lane2"><div class="lane2-h"><span class="ln">' + n + ' <span class="sub">' + sub + '</span></span><span class="lms"></span></div>' +
             '<div class="road" aria-hidden="true"><i class="pool"></i><i class="run"></i><i class="fin"></i><i class="dot"></i></div></div>';
    }
    track.innerHTML = lane("Solo ranker", "every input") + lane("Neighbour-aware ranker", "no next-hop inputs") +
      '<div class="axis2" aria-hidden="true"></div><p class="pool-k"><i></i><span></span></p>';
    var L = qsa(".lane2", track).map(function (l) {
      return { ms: l.querySelector(".lms"), road: l.querySelector(".road"), pool: l.querySelector(".pool"), run: l.querySelector(".run"), fin: l.querySelector(".fin"), dot: l.querySelector(".dot") };
    });
    var ax = track.querySelector(".axis2"), poolK = track.querySelector(".pool-k");
    function geo() {
      var r = S2.race[C.ds], warm = !r.ms[C.mode];
      var v = warm ? [1, num(r.ratio[C.mode].v)] : [num(r.ms[C.mode][0]), num(r.ms[C.mode][1])];
      return { r: r, warm: warm, v: v, s: warm ? ["1.00", r.ratio[C.mode].v] : r.ms[C.mode], max: Math.max(v[0], v[1]) * 1.04, pool: C.mode === "e" ? num(r.pool) : 0 };
    }
    function paint() {
      var g = geo(), now = C.t / C.dur * Math.max(g.v[0], g.v[1]);
      L.forEach(function (l, i) {
        var end = g.v[i], cur = Math.min(now, end), done = now >= end - 1e-9, f = (cur / g.max * 100).toFixed(2) + "%";
        l.run.style.width = f; l.dot.style.left = f;
        l.fin.style.left = (end / g.max * 100).toFixed(2) + "%";
        l.pool.style.width = (g.pool / g.max * 100).toFixed(2) + "%"; l.pool.style.display = g.pool ? "" : "none";
        l.road.classList.toggle("done", done);
        l.ms.textContent = g.warm ? (done ? g.s[i] : cur.toFixed(2)) + "× the solo pass" : (done ? g.s[i] : cur.toFixed(1)) + " ms";
      });
    }
    function head() {
      var g = geo(), r = g.r.ratio[C.mode], st = niceStep(g.max), h = "";
      big.textContent = r.v + "×";
      big.classList.toggle("lvl", r.call === "level");
      words.innerHTML = "Neighbour-aware over solo, 95% interval " + r.ci + ": " +
        (r.call === "level" ? "<b>level</b>, the interval holds 1." : "<b>" + r.call + "</b>.");
      for (var v = 0; v <= g.max + 1e-9; v += st) h += '<span style="left:' + (v / g.max * 100).toFixed(2) + '%">' + (g.warm ? v + "×" : v + " ms") + "</span>";
      ax.innerHTML = h;
      poolK.hidden = C.mode !== "e";
      poolK.querySelector("span").innerHTML = "Shared step: building the shortlist<span class=\"wd\"> of about " + g.r.rows + " passages</span>, " + g.r.pool + " ms";
      slow.textContent = g.warm ? "ms not filed: lengths show the ratio" : "medians of 200 questions, shown " + Math.round(C.dur * 1000 / Math.max(g.v[0], g.v[1])) + "× slower than real time";
      qsa("button", modeBox).forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-m") === C.mode)); });
    }
    var loop = Loop(function (dt) {
      if (!C.run) return false;
      C.t = Math.min(C.dur, C.t + dt);
      if (C.t >= C.dur) C.run = false;
      paint(); return C.run;
    });
    function start() {
      C.started = true; C.t = reduced() ? C.dur : 0; C.run = !reduced();
      goBtn.textContent = "Replay"; paint(); loop.kick();
    }
    function setMode(m) { C.mode = m; head(); start(); }
    function texts() {
      var r = S2.race[C.ds], e = r.ratio.e, m = r.ratio.m, c = r.ratio.c, sh = num(r.pool) / num(r.ms.e[0]);
      return [
        "Each lane runs to its ranker’s median time per question, end to end.",
        (sh > 0.5 ? "Most" : "Part") + " of that time is shared: building the shortlist of about <b>" + r.rows + "</b> passages, before either ranker reads it.",
        "Take the shared step away and time the rankers alone. " +
          (m.call === "level" ? (e.call === "level" ? "They are still level here." : "Here they come out level.") : num(m.v) > num(e.v) ? "The gap grows." : "The gap shrinks."),
        "Closer still: one cold pass of each model alone. " +
          (c.call === "level" ? "Here they come out level." : "The neighbour-aware ranker takes <b>" + c.v + "</b> times as long."),
        "Your turn: pick what is timed. Warm runs repeat the pass alone; only their ratios are filed."
      ];
    }
    qsa("button", modeBox).forEach(function (b) { tipToggle(b); b.addEventListener("click", function () { setMode(b.getAttribute("data-m")); }); });
    goBtn.addEventListener("click", start);
    note.textContent = "Timed pair: neighbour-aware without next-hop inputs, against solo with every input.";
    var tabs = DsTabs($("dsTabs"), function (ds) { C.ds = ds; stepTexts(stepsBox, texts()); head(); start(); });
    C.ds = tabs.get();
    stepTexts(stepsBox, texts());
    var PLAN = ["e", "e", "m", "c", null];
    Steps(stepsBox, function (i) {
      C.step = i; track.classList.toggle("hl", i === 1);
      if (PLAN[i] && (PLAN[i] !== C.mode || !C.started || i === 1)) setMode(PLAN[i]);
    });
  }

  // ---------- Chapter 6: the leaderboard
  function initBoard() {
    var stage = $("stage"), stepsBox = $("steps");
    if (!stage || !S2) return;
    var svg = $("lb"), chipsBox = $("lbChips"), call = $("lbCall"), tip = $("lbTip"), off = $("lbOff"), gapBox = $("lbGap"), plot = stage.querySelector(".plot");
    var BD = S2.board, KS = ["pub", "rule", "dag", "held"];
    var CN = { pub: "Published", rule: "Rule links", dag: "Hyperlinks ‡", held: "Held out" };
    var CT = { pub: "Published systems, each number from its own paper.",
               rule: "Our two rankers, trained reading rule links.",
               dag: "The ‡ pair, trained reading hyperlinks: an MLP, and the same MLP with one propagation step.",
               held: "Our rankers on a dataset left out of their training." };
    var Bd = { ds: "2wiki", on: { pub: true, rule: true, dag: false, held: false }, zoom: false, d: [0, 100], d0: [0, 100], d1: [0, 100], dp: 1,
               it: {}, hov: null, pin: null, gap: false, W: 300, H: 200, axKey: "" };
    var PAD = { l: 12, r: 14, t: 6, b: 42 };
    function hasDag() { return Bd.ds !== "musique"; }
    chipsBox.innerHTML = KS.map(function (k) {
      return '<button type="button" class="has-tip" data-k="' + k + '" aria-pressed="false" aria-label="' + CN[k] + '" aria-describedby="ct-' + k + '">' + CN[k] +
             '<span class="tip below" role="tooltip" id="ct-' + k + '"></span></button>';
    }).join("");
    qsa("button", chipsBox).forEach(function (b) {
      tipToggle(b);
      b.addEventListener("click", function () { var k = b.getAttribute("data-k"); if (b.getAttribute("aria-disabled")) return; Bd.on[k] = !Bd.on[k]; update(); });
    });
    var gAx = sv("g", {}, svg), gBand = sv("g", {}, svg), gIt = sv("g", {}, svg);
    var gMeas = sv("g", { class: "lb-it lb-meas", visibility: "hidden", "aria-hidden": "true" }, svg), tMeas = sv("text", { class: "pl", y: -40 }, gMeas), fitMemo = {};
    function labW(t) { try { return t.getBBox().width; } catch (e) { return 0; } }   // the box: name, the 7 px gap, value
    function measure(name, v, ours) {
      gMeas.setAttribute("class", "lb-it lb-meas" + (ours ? " ours" : ""));
      tMeas.textContent = "";
      sv("tspan", {}, tMeas).textContent = name;
      sv("tspan", { class: "pv", dx: 7 }, tMeas).textContent = v;
      return labW(tMeas);
    }
    function oursName(o) {
      var dg = o.grp === "dag" || (o.grp === "held" && o.dagger);
      return (dg ? (o.m === "mlp" ? "‡ MLP" : "‡ MLP + propagation") : (o.m === "mlp" ? "Solo ranker" : "Neighbour-aware ranker")) + (o.grp === "held" ? ", held out" : "");
    }
    function wanted() {   // the rows on show, best first
      var ds = Bd.ds, out = [];
      if (Bd.on.pub) BD.pub.forEach(function (r) { if (r.vals[ds]) out.push({ key: "p:" + r.name, pub: r, x: num(r.vals[ds]), v: r.vals[ds], name: r.short + (r.preprint ? " (preprint)" : "") }); });
      BD.ours.forEach(function (o) { if (o.ds === ds && Bd.on[o.grp]) out.push({ key: "o:" + o.id, o: o, x: o.x, v: o.v, lo: o.lo, hi: o.hi, name: oursName(o) }); });
      out.sort(function (a, b) { return b.x - a.x || (a.o ? -1 : 1); });
      return out;
    }
    function zoomDom() {   // one zoomed scale per dataset and width, from every row, so switching rows never moves it
      var ds = Bd.ds, xs = [], rows = [];
      BD.pub.forEach(function (r) {
        if (!r.vals[ds]) return;
        var x = num(r.vals[ds]); xs.push(x); rows.push({ x: x, lo: x, hi: x, name: r.short + (r.preprint ? " (preprint)" : ""), v: r.vals[ds], o: false });
      });
      BD.ours.forEach(function (o) { if (o.ds === ds) { xs.push(o.lo, o.hi); rows.push({ x: o.x, lo: o.lo, hi: o.hi, name: oursName(o), v: o.v, o: true }); } });
      var hi0 = Math.min(100, Math.ceil(Math.max.apply(null, xs)) + 2), lo0 = Math.floor(Math.min.apply(null, xs)) - 2, key = ds + "|" + Bd.W;
      if (fitMemo[key]) return fitMemo[key].slice();
      // on a narrow plot a label can fit on neither side of its whiskers: take the narrowest scale, widened downwards
      // and upwards, on which every label of this dataset fits on one side (render() then picks that side); if none
      // does, the plain scale (render() then shortens a label that still fits nowhere)
      rows.forEach(function (w) { w.tw = measure(w.name, w.v, w.o); });
      function fits(L, H) {
        var s = (Bd.W - PAD.l - PAD.r) / (H - L);
        return rows.every(function (w) {
          var x = PAD.l + (w.x - L) * s, eL = w.o ? (w.lo - w.x) * s - 8 : -10, eR = w.o ? (w.hi - w.x) * s + 8 : 10;
          return x + eL - w.tw >= 4 || x + eR + w.tw <= Bd.W - 4;
        });
      }
      var best = null;
      for (var H = hi0; H <= 100; H++) {
        for (var L = lo0; L >= Math.max(0, lo0 - 40); L--) {
          if (best && H - L >= best[1] - best[0]) break;
          if (fits(L, H)) { best = [L, H]; break; }
        }
      }
      fitMemo[key] = best || [lo0, hi0];
      return fitMemo[key].slice();
    }
    function refit() {   // a new width can need another zoomed scale: go straight to it
      if (!Bd.zoom) return;
      var z = zoomDom();
      if (z[0] === Bd.d1[0] && z[1] === Bd.d1[1]) return;
      Bd.d0 = z.slice(); Bd.d1 = z; Bd.d = z.slice(); Bd.dp = 1; Bd.axKey = "";
    }
    function X(v) { return PAD.l + (v - Bd.d[0]) / (Bd.d[1] - Bd.d[0]) * (Bd.W - PAD.l - PAD.r); }
    function size() { var r = plot.getBoundingClientRect(); Bd.W = Math.max(240, r.width); Bd.H = Math.max(150, r.height); svg.setAttribute("viewBox", "0 0 " + Bd.W + " " + Bd.H); Bd.axKey = ""; }
    function make(w) {
      var g = sv("g", { class: "lb-it" + (w.o ? " ours" + (w.o.m === "mlp" ? " hollow" : "") : " pub"), tabindex: "0", role: "button" }, gIt);
      sv("circle", { class: "hit", r: 22 }, g);
      if (w.o) { sv("line", { class: "wh", y1: 0, y2: 0 }, g); sv("circle", { class: "od", r: 6 }, g); }
      else sv("circle", { class: "pd", r: 4.5 }, g);
      var t = sv("text", { class: "pl", y: 4 }, g);
      var it = { key: w.key, g: g, t: t, y: null, x: null, a: 0, ty: 0, tx: 0, ta: 1, w: w };
      g.addEventListener("focus", function () { showTip(it); });
      g.addEventListener("blur", function () { if (Bd.pin !== it) hideTip(); });
      g.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); Bd.pin = it; showTip(it); } });
      Bd.it[w.key] = it;
      return it;
    }
    function setLab(it, name) {   // the visible label: name, the 7 px gap, value (the tip and the accessible name keep the full name)
      it.lab = name; it.t.textContent = "";
      sv("tspan", {}, it.t).textContent = name;
      sv("tspan", { class: "pv", dx: 7 }, it.t).textContent = it.w.v;
    }
    function layout() {
      var rows = wanted(), pitch = Math.min(30, (Bd.H - PAD.t - PAD.b) / Math.max(1, rows.length)), seen = {};
      rows.forEach(function (w, i) {
        var it = Bd.it[w.key] || make(w);
        it.w = w; it.ty = PAD.t + pitch * (i + 0.5); it.tx = w.x; it.ta = 1; seen[w.key] = 1;
        if (it.y == null || it.a < 0.02) { it.y = it.ty; it.x = it.tx; }
        it.full = w.name; it.short = w.o ? w.name.replace("Neighbour-aware ranker", "Neighbour-aware") : w.name;
        if (it.short !== it.full) it.twF = measure(it.full, w.v, true);
        setLab(it, it.lab === it.short ? it.short : it.full);
        it.g.setAttribute("aria-label", w.name + ": " + w.v + (w.o ? ", 95% interval " + w.o.ci : ", from its paper") + ". Show details.");
      });
      Object.keys(Bd.it).forEach(function (k) { if (!seen[k]) Bd.it[k].ta = 0; });
    }
    function axis() {
      var key = Bd.d[0].toFixed(2) + "," + Bd.d[1].toFixed(2) + "," + Bd.W + "," + Bd.H;
      if (Bd.axKey === key) return;
      Bd.axKey = key; gAx.textContent = "";
      var y = Bd.H - PAD.b + 6, st = niceStep(Bd.d[1] - Bd.d[0]);
      sv("line", { class: "lb-ax", x1: PAD.l, x2: Bd.W - PAD.r, y1: y, y2: y }, gAx);
      for (var v = Math.ceil(Bd.d[0] / st) * st; v <= Bd.d[1] + 1e-6; v += st) {
        var x = X(v).toFixed(1);
        sv("line", { class: "lb-grid", x1: x, x2: x, y1: PAD.t, y2: y }, gAx);
        sv("text", { class: "lb-tk", x: x, y: y + 16, "text-anchor": "middle" }, gAx).textContent = Math.round(v * 10) / 10;
      }
      sv("text", { class: "lb-tk lb-cap", x: PAD.l, y: Bd.H - 3 }, gAx).textContent = "answer passages in the top five, out of 100 →";
    }
    function onparShow() { return Bd.ds === "hotpotqa" && Bd.on.dag && Bd.on.pub && !!BD.say.hotpotqa.onpar; }
    function band() {   // HotpotQA: the published rows that sit inside both ‡ intervals, and the stretch both intervals share
      gBand.textContent = "";
      var show = onparShow(), dag = BD.ours.filter(function (o) { return o.ds === Bd.ds && o.grp === "dag"; });
      Object.keys(Bd.it).forEach(function (k) {
        var it = Bd.it[k], r = it.w.pub;
        it.g.classList.toggle("ring", show && !!r && dag.length === 2 && dag.every(function (o) { return o.vs[r.name] === "level"; }));
      });
      if (show && dag.length === 2) {
        var lo = Math.max(dag[0].lo, dag[1].lo), hi = Math.min(dag[0].hi, dag[1].hi);
        if (hi > lo) sv("rect", { class: "lb-band", x: X(lo).toFixed(1), y: PAD.t, width: (X(hi) - X(lo)).toFixed(1), height: Bd.H - PAD.t - PAD.b + 6, rx: 4 }, gBand);
      }
      var txt = show ? boldCall(BD.say.hotpotqa.onpar).replace(/^On par:/, "<b>On par:</b>") : "";
      if (mqWide.matches) { call.hidden = !show; if (call._t !== txt) { call._t = txt; call.innerHTML = txt; } }
      else call.hidden = true;
      return txt;
    }
    function render(dt) {
      var busy = false, k = dt ? 1 - Math.exp(-dt * 9) : 1;
      if (Bd.dp < 1) { Bd.dp = reduced() ? 1 : Math.min(1, Bd.dp + dt / 0.8); busy = true; }
      var e = eio(Bd.dp);
      Bd.d = [lerp(Bd.d0[0], Bd.d1[0], e), lerp(Bd.d0[1], Bd.d1[1], e)];
      axis();
      Object.keys(Bd.it).forEach(function (key) {
        var it = Bd.it[key], w = it.w;
        ["y", "x", "a"].forEach(function (p) {
          var tp = it["t" + p];
          if (reduced() || Math.abs(tp - it[p]) < (p === "a" ? 0.02 : 0.05)) it[p] = tp; else { it[p] += (tp - it[p]) * k; busy = true; }
        });
        var hide = it.a <= 0.01 && it.ta === 0;
        if (hide !== !!it.off) { it.off = hide; it.g.style.display = hide ? "none" : ""; }
        if (hide) return;
        var x = X(it.x), left = x > Bd.W * 0.58;
        it.g.setAttribute("transform", "translate(" + x.toFixed(1) + " " + it.y.toFixed(1) + ")");
        it.g.setAttribute("opacity", it.a.toFixed(2));
        var eL = -10, eR = 10;
        if (w.o) {
          var wl = it.g.querySelector(".wh"), a = X(w.lo) - x, b = X(w.hi) - x;
          wl.setAttribute("x1", a.toFixed(1)); wl.setAttribute("x2", b.toFixed(1));
          eL = a - 8; eR = b + 8;
        }
        // keep the label inside the plot: it takes the other side of its dot when the usual side would run past an edge
        var tw = labW(it.t);
        if (tw) {
          if (it.short !== it.full) {   // a long name that fits on neither side of its whiskers shows its short form
            var want = x + eR + it.twF <= Bd.W - 4 || x + eL - it.twF >= 4 ? it.full : it.short;
            if (want !== it.lab) { setLab(it, want); tw = labW(it.t); }
          }
          var fitR = x + eR + tw <= Bd.W - 4, fitL = x + eL - tw >= 4;
          if (left && !fitL && fitR) left = false;
          else if (!left && !fitR && fitL) left = true;
          else if (!fitL && !fitR) left = x + eL > Bd.W - x - eR;   // neither side: the roomier one
        }
        it.t.setAttribute("x", (left ? eL : eR).toFixed(1)); it.t.setAttribute("text-anchor", left ? "end" : "start");
      });
      band();
      var h = Bd.pin || Bd.hov;
      if (h) placeTip(h);
      return busy;
    }
    var loop = Loop(render);
    function tipHTML(it) {
      var w = it.w;
      if (w.pub) {
        var r = w.pub;
        return "<b>" + esc(r.short) + "</b>" + (r.preprint ? '<span class="badge">preprint</span>' : "") + '<span class="hm">' + esc(w.v) + " · from its own paper</span>" +
               '<span class="bd">' + (r.llm ? "<span>LLM at indexing: " + esc(r.llm_index) + "</span><span>at retrieval: " + esc(r.llm_retrieval) + "</span>" : "<span>no LLM</span>") + "</span>" +
               '<span class="hs">Trained on the benchmark’s data: ' + esc(r.trained) + "</span>";
      }
      var o = w.o;
      return "<b>" + esc(w.name) + '</b><span class="hm">' + esc(o.v) + " · 95% interval " + esc(o.ci) + "</span>" +
             '<span class="hs">' + esc(capF(o.note)) + (o.sz ? "; seed 0: " + esc(o.sz) : "") + ". Reads " +
             (o.grp === "dag" || o.dagger ? "hyperlinks" : "rule links") + "." + (o.grp === "held" ? " Trained without " + DSN[o.ds] + "." : "") + "</span>";
    }
    function placeTip(it) {
      var x = X(it.x), w = tip.offsetWidth, h = tip.offsetHeight;
      var left = clamp(x - w / 2, 4, Bd.W - w - 4), top = it.y - h - 16;
      if (top < 2) top = it.y + 18;
      tip.style.transform = "translate(" + left.toFixed(0) + "px," + top.toFixed(0) + "px)";
    }
    function showTip(it) {
      if (Bd.hov && Bd.hov !== it) Bd.hov.g.classList.remove("hov");
      Bd.hov = it; it.g.classList.add("hov");
      tip.innerHTML = tipHTML(it); tip.classList.add("on"); placeTip(it);
    }
    function hideTip() { if (Bd.hov) Bd.hov.g.classList.remove("hov"); Bd.hov = null; Bd.pin = null; tip.classList.remove("on"); }
    function nearest(e) {
      var r = svg.getBoundingClientRect(), mx = (e.clientX - r.left) * Bd.W / (r.width || 1), my = (e.clientY - r.top) * Bd.H / (r.height || 1), best = null, bd = 22;
      Object.keys(Bd.it).forEach(function (k) {
        var it = Bd.it[k]; if (it.ta === 0) return;
        var d = Math.hypot(X(it.x) - mx, it.y - my); if (d < bd) { bd = d; best = it; }
      });
      return best;
    }
    svg.addEventListener("pointermove", function (e) { if (e.pointerType !== "mouse" || Bd.pin) return; var it = nearest(e); if (it) showTip(it); else hideTip(); });
    svg.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && !Bd.pin) hideTip(); });
    svg.addEventListener("click", function (e) { var it = nearest(e); if (it) { Bd.pin = it; showTip(it); } else hideTip(); });
    escStack.push(function () { if (!tip.classList.contains("on")) return false; hideTip(); return true; });
    function offNote(onpar) {
      var ds = Bd.ds, miss = Bd.on.pub ? BD.pub.filter(function (r) { return !r.vals[ds]; }) : [], parts = [];
      if (onpar && !mqWide.matches) parts.push(onpar);
      if (miss.length) parts.push("Not on this line: " + miss.map(function (r) { return esc(r.short) + " (" + (r.na[ds] === "n/c" ? "not comparable: a different passage set" : "not reported") + ")"; }).join("; ") + ".");
      off.innerHTML = parts.join(" ");
    }
    function gapChart() {   // the neighbour-aware ranker minus the solo ranker, rule links, in training and held out
      var g = BD.gap[Bd.ds], Wd = Math.max(240, gapBox.clientWidth || 300), rows = [["In training", g["in"]], ["Held out", g.held]], xs = [0];
      rows.forEach(function (r) { if (r[1]) xs.push(r[1].lo, r[1].hi); });
      var lo = Math.min(-0.5, Math.min.apply(null, xs) - 0.4), hi = Math.max.apply(null, xs) + 0.4, lab = mqWide.matches ? 96 : 80;
      var x0 = lab, x1 = Wd - (mqWide.matches ? 170 : 140), rh = 26, H = 6 + rh * 2 + 16;
      function Xg(v) { return (x0 + (v - lo) / (hi - lo) * (x1 - x0)).toFixed(1); }
      var s = '<p class="ctl-l">Neighbour-aware minus solo, points</p><svg viewBox="0 0 ' + Wd + " " + H + '" aria-hidden="true">' +
              '<line class="cg-zero" x1="' + Xg(0) + '" y1="2" x2="' + Xg(0) + '" y2="' + (6 + rh * 2) + '"/>' +
              '<text class="cg-t" x="' + Xg(0) + '" y="' + (H - 2) + '" text-anchor="middle">0</text>';
      var sr = [];
      rows.forEach(function (r, i) {
        var y = 6 + rh * i + rh / 2, d = r[1];
        s += '<text class="cg-l" x="0" y="' + (y + 4) + '">' + r[0] + "</text>";
        if (!d) { s += '<text class="cg-nf" x="' + (+Xg(0) + 8) + '" y="' + (y + 4) + '">none: they always train on ' + DSN[Bd.ds] + "</text>"; sr.push(r[0] + ": none"); return; }
        s += '<line class="cg-w" x1="' + Xg(d.lo) + '" y1="' + y + '" x2="' + Xg(d.hi) + '" y2="' + y + '"/><circle class="cg-dg" cx="' + Xg(d.x) + '" cy="' + y + '" r="4.5"/>' +
             '<text class="cg-t" x="' + (+Xg(d.hi) + 8) + '" y="' + (y + 4) + '">' + d.v + " (" + d.ci + ")</text>";
        sr.push(r[0] + ": " + d.v + " points, 95% interval " + d.ci);
      });
      gapBox.innerHTML = s + '</svg><p class="sr-only">' + sr.join("; ") + "</p>";
      gapBox.classList.toggle("hl", Bd.gap);
    }
    function paintChips() {
      qsa("button", chipsBox).forEach(function (b) {
        var k = b.getAttribute("data-k"), dis = k === "dag" && !hasDag();
        b.setAttribute("aria-pressed", String(!!Bd.on[k] && !dis));
        if (dis) b.setAttribute("aria-disabled", "true"); else b.removeAttribute("aria-disabled");
        b.querySelector(".tip").textContent = dis ? "No ‡ rows on MuSiQue: its corpus has no hyperlinks." : CT[k];
      });
    }
    function update() {
      if (!hasDag()) Bd.on.dag = false;
      paintChips(); layout(); offNote(band()); gapChart(); loop.kick();
    }
    function setZoom(z) {
      var to = z ? zoomDom() : [0, 100];
      Bd.zoom = z;
      if (to[0] === Bd.d1[0] && to[1] === Bd.d1[1]) return;
      Bd.d0 = Bd.d.slice(); Bd.d1 = to; Bd.dp = reduced() ? 1 : 0;
    }
    function texts() {
      var s = BD.say[Bd.ds];
      return [
        "Each dot is a system’s score on this benchmark: how often its top five holds the answer passages, out of 100.",
        "Zoom in: the systems sit a few points apart, so every call here comes from our 95% intervals, the whiskers.",
        boldCall(s.rule),
        s.dag ? boldCall(s.dag) : "The ‡ rows are filed for 2Wiki and HotpotQA only: MuSiQue’s corpus has no hyperlinks.",
        boldCall(s.held),
        boldCall(s.gap)
      ];
    }
    var PLAN = [[1, 1, 0, 0, 0], [1, 1, 0, 0, 1], [1, 1, 0, 0, 1], [1, 0, 1, 0, 1], [1, 0, 0, 1, 1], [0, 1, 0, 1, 1]];
    var tabs = DsTabs($("dsTabs"), function (ds) {
      Bd.ds = ds; hideTip();
      if (!hasDag() && Bd.on.dag) { Bd.on.dag = false; Bd.on.rule = true; }
      if (Bd.zoom) { Bd.d0 = Bd.d.slice(); Bd.d1 = zoomDom(); Bd.dp = reduced() ? 1 : 0; }
      stepTexts(stepsBox, texts()); update();
    });
    Bd.ds = tabs.get();
    size(); stepTexts(stepsBox, texts());
    Steps(stepsBox, function (i) {
      var p = PLAN[i];
      KS.forEach(function (k, j) { Bd.on[k] = !!p[j]; });
      if (!hasDag() && Bd.on.dag) { Bd.on.dag = false; Bd.on.rule = true; }
      Bd.gap = i === 5; hideTip(); setZoom(!!p[4]); update();
    });
    var rt = 0;
    window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { size(); refit(); update(); }, 150); });
    if ("ResizeObserver" in window) new ResizeObserver(function () { size(); refit(); layout(); loop.kick(); }).observe(plot);
  }

  // ---------- start
  bgSky();
  if (PAGE === "home") initHome();
  if (PAGE === "thread") initThread();
  if (PAGE === "haystack") initHaystack();
  if (PAGE === "rankers") initRankers();
  if (PAGE === "swap") initSwap();
  if (PAGE === "race") initRace();
  if (PAGE === "board") initBoard();
})();
