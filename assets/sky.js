(() => {
  "use strict";
  // The twinkling sky behind the whole page: the same seeded stars every visit, so they keep their places. The stars
  // drift and shy away from the pointer while the landing is on screen, hold still behind the graph, and slide a little
  // with the scroll for depth. Reduced motion: one still frame.
  const canvas = document.getElementById("bgsky");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

  let seed = 917331;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const stars = [];
  for (let i = 0; i < 3400; i++) {
    const z = rnd();
    stars.push({ x: rnd(), y: rnd(), z, r: .45 + z * z * 1.35, a: .08 + z ** 1.7 * .74, ph: rnd() * 6.2832, w: .2 + rnd() * .6, ox: 0, oy: 0, warm: rnd() < .1 });
  }

  let W = 1, H = 1, dpr = 1, count = 1400, raf = 0, drifting = true, pointer = { x: -1e4, y: -1e4 };
  const t0 = performance.now();

  function size() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = Math.max(1, innerWidth);
    H = Math.max(1, innerHeight);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    count = Math.round(clamp(W * H / 820, 1400, stars.length));
    kick();
  }

  function frame(now) {
    raf = 0;
    const still = motion.matches;
    const t = (now - t0) / 1000;
    const slide = still ? 0 : scrollY;
    ctx.clearRect(0, 0, W, H);
    for (let pass = 0; pass < 2; pass++) {
      ctx.fillStyle = pass ? "#ffe4bf" : "#f5effb";
      for (let i = 0; i < count; i++) {
        const s = stars[i];
        if (s.warm !== Boolean(pass)) continue;
        let x = s.x * W;
        let y = ((s.y * H - slide * (.03 + s.z * .1)) % H + H) % H;
        if (!still && drifting) {
          x += Math.sin(t * s.w * .5 + s.ph) * (2 + s.z * 7);
          y += Math.cos(t * s.w * .4 + s.ph) * (1.5 + s.z * 5);
          const dx = x - pointer.x, dy = y - pointer.y, d2 = dx * dx + dy * dy, R = 130;
          let tx = 0, ty = 0;
          if (d2 < R * R) {
            const d = Math.sqrt(d2) || 1;
            const f = (1 - d / R) ** 2 * 42 * (.35 + s.z);
            tx = dx / d * f;
            ty = dy / d * f;
          }
          s.ox += (tx - s.ox) * .07;
          s.oy += (ty - s.oy) * .07;
          x += s.ox;
          y += s.oy;
        }
        ctx.globalAlpha = s.a * (still || !drifting ? 1 : .78 + .22 * Math.sin(t * (.5 + s.w) + s.ph * 3));
        if (s.r > 1.1) { ctx.beginPath(); ctx.arc(x, y, s.r, 0, 6.2832); ctx.fill(); }
        else ctx.fillRect(x - s.r, y - s.r, s.r * 2, s.r * 2);
      }
    }
    ctx.globalAlpha = 1;
    if (drifting && !still && document.visibilityState !== "hidden") kick();
  }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  addEventListener("resize", size);
  addEventListener("scroll", kick, { passive: true });
  addEventListener("pointermove", event => { pointer = { x: event.clientX, y: event.clientY }; }, { passive: true });
  document.addEventListener("pointerleave", () => { pointer = { x: -1e4, y: -1e4 }; });
  document.addEventListener("visibilitychange", kick);
  motion.addEventListener("change", kick);

  // drift only while the landing is on screen; behind the graph the sky stays put (and the page stays cheap)
  const hero = document.getElementById("start");
  if (hero && "IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => {
      drifting = entry.isIntersecting;
      document.documentElement.classList.toggle("in-stage", !drifting);
      kick();
    }, { threshold: .08 }).observe(hero);
  }

  window.SECOND_HOP_SKY = { kick };
  size();
})();
