(() => {
  "use strict";

  const { families } = window.SECOND_HOP_LINKS;
  const gold = "#ffce8d";
  const violet = "#bbabff";
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const keys = Object.keys(families);

  function phaseOf(id) {
    return ((Math.imul(id + 71, 0x9e3779b1) >>> 0) / 4294967296) * Math.PI * 2;
  }

  function graphScene(canvas, handlers) {
    const field = canvas.parentElement;
    const ctx = canvas.getContext("2d");
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const linkForce = d3.forceLink().id(node => node.id);
    const charge = d3.forceManyBody().strength(-22).distanceMax(195);
    const pullX = d3.forceX(0);
    const pullY = d3.forceY(0);
    const collide = d3.forceCollide(4.5).strength(.65);
    const simulation = d3.forceSimulation().stop()
      .alphaTarget(.07).alphaDecay(.07).velocityDecay(.45)
      .force("links", linkForce)
      .force("charge", charge)
      .force("collision", collide)
      .force("x", pullX)
      .force("y", pullY)
      .force("drift", alpha => {
        for (const node of nodes) {
          if (node.fx != null) continue;
          node.vx += Math.sin(clock * .0017 + node.phase) * alpha * 2.25;
          node.vy += Math.cos(clock * .0014 + node.phase) * alpha * 1.6;
        }
      });

    const layout = new Map();
    let nodes = [];
    let links = [];
    let fading = [];
    let departing = [];
    let selected = null;
    let signal = null;
    let hover = null;
    let pointer = null;
    let width = 0, height = 0, frame = 0, clock = 0, lastTick = 0, lastPaint = 0;
    let camera = { x: 0, y: 0, scale: 1 };
    let destination = null;
    let track = null;                        // the story's camera: a group to keep framed ({ ids, fraction, pad, cap }) or the whole graph ({ fit: true })
    const vel = { x: 0, y: 0, s: 0 };       // the follower's speed (world units a second, log-zoom a second): it carries across a change of target
    const leadVel = { x: 0, y: 0, s: 0 };   // the lead is what the camera chases; the lead itself chases the target
    let lead = null, goal = null, lastFollow = 0;         // the frame the follower is easing toward, and the clock of its last step
    let calm = false;                        // the layout settles and then stays still (the story turns this on)
    let centerY = .53;                       // where the middle of the free region sits, as a fraction of its height
    let hasFit = false;
    let paused = motion.matches;
    let panTouch = false;
    let visible = true;
    let forceFit = true;
    let sky = null;
    let skyExit = null;
    let linkTypes = null;
    let overlay = null;                      // the story's annotations, drawn last on this same canvas
    let look = { alpha: 1, width: 1 };       // how strongly the links show (the story turns them up)
    let quiet = new Set();                   // nodes the story labels itself: the scene keeps its own name off them
    let pulse = null;                        // links of some kinds draw themselves in, once
    const LIVE_MAX = 420;                    // up to this many nodes the layout keeps drifting; a bigger graph settles, then stops redrawing
    const TAU = Math.PI * 2;
    const typeIndex = Object.fromEntries(keys.map((key, i) => [key, i]));
    const layer = document.createElement("canvas");   // the quiet links of a big, still graph: drawn once, then copied
    const layerCtx = layer.getContext("2d");
    const layerStamp = [];                   // what that drawing was made from; any change draws it again
    const stamp = [];
    const flag = { focus: undefined, transfer: undefined, hovered: false, spotlight: false, bursting: false };   // reused, so a frame allocates nothing per link
    const noHighlight = new Set();
    let positions = 0, linkSet = 0, kindSet = 0;   // versions: node positions, the link list, the link kinds shown
    let transitionUntil = 0, enterUntil = 0, lastStride = 1, linkAnimating = false;
    let labelHits = [];
    const skyRadius = 670;

    function schedule() {
      if (!frame && visible) frame = requestAnimationFrame(draw);
    }

    function show(model, result, { fresh, shrunk }) {
      if (fresh) {
        layout.clear();
        nodes = links = departing = fading = [];
        selected = signal = hover = destination = sky = skyExit = linkTypes = goal = null;
        camera = { x: 0, y: 0, scale: 1 };
        hasFit = false;
        forceFit = true;
      }
      const now = performance.now();
      const previous = new Set(nodes.map(node => node.id));
      const oldLinks = new Map(links.map(link => [link.edge.key, link]));
      departing = nodes.filter(node => !model.ids.has(node.id)).map(node => ({ ...node, exit: now }));
      const n = model.nodes.length;
      nodes = model.nodes.map((passage, index) => {
        const existing = layout.get(passage.id);
        if (existing) {
          existing.seed = result.seedIds.has(passage.id);
          existing.highlight = passage.supporting || existing.seed;
          if (!previous.has(passage.id)) existing.enter = now;
          return existing;
        }
        const angle = index * 2.3999632297 + phaseOf(passage.id) * .15;
        const r = Math.sqrt(index + .5) * 10;
        const node = {
          id: passage.id, passage, phase: phaseOf(passage.id),
          x: r * Math.cos(angle), y: r * Math.sin(angle) * .8,
          enter: now, seed: result.seedIds.has(passage.id),
          highlight: passage.supporting || result.seedIds.has(passage.id),
        };
        layout.set(node.id, node);
        return node;
      });
      const active = model.pairs.filter(edge => edge.active.length);
      const activeTypes = new Map(active.map(edge => [edge.key, edge.active]));
      fading = links.flatMap(link => {
        const types = link.types.filter(type => !activeTypes.get(link.edge.key)?.includes(type));
        return types.length ? [{ ...link, types, exit: now }] : [];
      });
      links = active.map(edge => ({
        source: edge.a.id, target: edge.b.id, edge, types: edge.active,
        enter: oldLinks.has(edge.key) && edge.active.every(type => oldLinks.get(edge.key).types.includes(type)) ? null : now,
      }));
      linkSet++;
      if (fading.length || links.some(link => link.enter)) transitionUntil = now + 720;
      if (nodes.some(node => node.enter === now)) enterUntil = now + 560;
      linkForce.links([]);
      simulation.nodes(nodes);
      linkForce.links(links)
        .distance(link => Math.min(...link.types.map(type => families[type].length)) * (shrunk ? .82 : 1))
        .strength(link => Math.min(.27, .078 + link.types.length * .042));
      pullX.strength(shrunk ? .11 : .046);
      pullY.strength(shrunk ? .13 : .063);
      charge.strength(n > 1200 ? -11 : shrunk ? -16 : -24);
      simulation.alphaTarget(n <= LIVE_MAX && !calm ? .07 : 0);   // a big graph settles; a small one keeps its slow drift unless the story asked for calm
      // A big graph is laid out more coarsely and for fewer steps: its many-body force is most of a step's cost, and dots this small never touch.
      const big = n > 900;
      charge.theta(big ? 1.9 : .9).distanceMax(big ? 150 : 195);
      simulation.alphaDecay(big ? .1 : .07).force("collision", big ? null : collide);
      simulation.alpha(fresh ? 1 : .7);
      positions++;
      if (fresh || motion.matches) simulation.tick(n > 1200 ? 9 : motion.matches ? 24 : 13);
      if (selected && !model.ids.has(selected.id)) selected = null;
      if (fresh && track) {   // the story already said what to keep in view: start there, not at the origin
        const frame = frameOf(track);
        if (frame) { camera = { ...frame }; goal = frame; lead = null; hasFit = true; vel.x = vel.y = vel.s = 0; }
      }
      lastPaint = 0;
      schedule();
    }

    // the camera that holds every node (or the corpus) in the free part of the window
    function fitFrame(pad = { x: 28, y: 42 }) {
      if (!width || !height || !nodes.length) return null;
      if (sky) {   // the sky is a flat ellipse, 1340 by 580 units, so it fills a wide, low band; it takes the free region with only a little room around it
        const px = Math.min(pad.x, 24), py = Math.min(pad.y, 14);
        return placed(0, 0, Math.min((width - insets.left - insets.right - 2 * px) / 1340, (height - insets.top - insets.bottom - 2 * py) / 580));
      }
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
      for (const node of nodes) {
        left = Math.min(left, node.x);
        right = Math.max(right, node.x);
        top = Math.min(top, node.y);
        bottom = Math.max(bottom, node.y);
      }
      const scale = clamp(Math.min((width - insets.left - insets.right - 2 * pad.x) / Math.max(45, right - left), (height - insets.top - insets.bottom - 2 * pad.y) / Math.max(45, bottom - top)), .23, 4.2);
      return placed((left + right) / 2, (top + bottom) / 2, scale);
    }

    function fit(animated = true, pad) {
      if (track) return;   // the story's follower owns the frame: it holds the same view as the graph changes
      const frame = fitFrame(pad);
      if (!frame) return;
      aim(frame, animated);
      hasFit = true;
    }

    function aim(value, animated = true) {
      track = goal = lead = null;   // any other move of the camera ends the follower
      vel.x = vel.y = vel.s = 0;
      if (animated && !motion.matches) destination = { from: { ...camera }, to: value, start: performance.now() };
      else {
        camera = value;
        destination = null;
      }
      schedule();
    }

    function locate(id, minScale = .9) {
      const active = layout.get(id);
      const node = active && nodes.includes(active) ? active : sky?.byId.get(id);
      if (!node) return;
      forceFit = false;
      aim(placed(node.x, node.y, Math.max(camera.scale, minScale)));
    }

    // The box around some passages (all of them when `ids` is null); the corpus sky is a fixed drawing.
    function boxOf(ids) {
      if (!ids && sky) return { left: -670, right: 670, top: -290, bottom: 290, found: 1 };
      let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, found = 0;
      const list = ids ? ids.map(id => layout.get(id)) : nodes;
      for (const node of list) {
        if (!node || !nodes.includes(node)) continue;
        left = Math.min(left, node.x); right = Math.max(right, node.x);
        top = Math.min(top, node.y); bottom = Math.max(bottom, node.y);
        found++;
      }
      return found ? { left, right, top, bottom, found } : null;
    }
    function scaleIn(box, inset, fraction, pad) {   // the zoom at which the box takes `fraction` of what is left once `pad` px of label room is kept on every side
      const roomX = width - inset.left - inset.right, roomY = height - inset.top - inset.bottom;
      const px = Math.min(pad.x, roomX * .2), py = Math.min(pad.y, roomY * .16);   // label room never takes more than a fifth of a narrow region
      const freeX = roomX - 2 * px, freeY = roomY - 2 * py;
      return Math.min(freeX * fraction / Math.max(40, box.right - box.left), freeY * fraction / Math.max(40, box.bottom - box.top));
    }
    // The best of several free regions (each an inset set) for a group of passages: the one where they fit biggest.
    function choose(ids, candidates, fraction = 1, pad = { x: 28, y: 42 }) {
      const box = boxOf(ids);
      if (!box || !width || !height) return candidates[0];
      let best = candidates[0], top = -Infinity;
      for (const inset of candidates) {
        const s = scaleIn(box, inset, fraction, pad);
        if (s > top) { top = s; best = inset; }
      }
      return best;
    }

    // The zoom each free region would give a group of passages (the story picks among them and keeps its pick for the step).
    function scales(ids, candidates, fraction = 1, pad = { x: 28, y: 42 }) {
      const box = boxOf(ids);
      if (!box || !width || !height) return candidates.map(() => 1);
      return candidates.map(inset => scaleIn(box, inset, fraction, pad));
    }

    // The follower. The story hands over what to keep in view; every frame the camera eases toward it (about a quarter of a
    // second to arrive), the target moves only when the group has really moved or the free region changed, and the layout
    // settling underneath is followed smoothly instead of in separate jumps.
    function frameOf(spec) {
      if (!spec || !width || !height) return null;
      if (!spec.ids) return fitFrame(spec.pad);
      const box = boxOf(spec.ids);
      if (!box) return fitFrame(spec.pad);
      return placed((box.left + box.right) / 2, (box.top + box.bottom) / 2, clamp(scaleIn(box, insets, spec.fraction ?? .9, spec.pad ?? { x: 70, y: 56 }), .23, spec.cap ?? 3.6));
    }
    function follow(spec, snap = false) {
      const was = Boolean(track);
      track = spec ? { ...spec } : null;
      goal = null;
      lastFollow = 0;
      destination = null;
      if (!spec || !was) lead = null;   // a move already under way keeps its lead and its speed when the target changes
      if (!spec) vel.x = vel.y = vel.s = 0;
      if (spec) {
        forceFit = false;
        const frame = snap || !hasFit ? frameOf(track) : null;
        if (frame) { camera = { ...frame }; goal = frame; lead = null; hasFit = true; vel.x = vel.y = vel.s = 0; }
      }
      schedule();
    }
    const OMEGA = 10;   // each of the two springs' rate: the pair arrives in about two thirds of a second, starts with no jolt and never overshoots
    function followStep(now) {   // true while the camera is still on its way
      const want = frameOf(track);
      if (!want) return false;
      if (!goal) goal = want;
      else if (Math.hypot(want.x - goal.x, want.y - goal.y) * camera.scale > .6 || Math.abs(Math.log(want.scale / goal.scale)) > .002) goal = want;
      let left = lastFollow ? Math.min(.1, (now - lastFollow) / 1000) : .016;
      lastFollow = now;
      if (motion.matches) { camera.x = goal.x; camera.y = goal.y; camera.scale = goal.scale; lead = null; vel.x = vel.y = vel.s = 0; return false; }
      let ls = Math.log(camera.scale);
      const gs = Math.log(goal.scale);
      if (!lead) { lead = { x: camera.x, y: camera.y, s: ls }; leadVel.x = leadVel.y = leadVel.s = 0; }
      const k = OMEGA * OMEGA, d = 2 * OMEGA;
      while (left > 0) {   // a slow frame is integrated in small steps, so a stall never throws the camera
        const h = Math.min(left, 1 / 120);
        left -= h;
        leadVel.x += (k * (goal.x - lead.x) - d * leadVel.x) * h;
        leadVel.y += (k * (goal.y - lead.y) - d * leadVel.y) * h;
        leadVel.s += (k * (gs - lead.s) - d * leadVel.s) * h;
        lead.x += leadVel.x * h; lead.y += leadVel.y * h; lead.s += leadVel.s * h;
        vel.x += (k * (lead.x - camera.x) - d * vel.x) * h;
        vel.y += (k * (lead.y - camera.y) - d * vel.y) * h;
        vel.s += (k * (lead.s - ls) - d * vel.s) * h;
        camera.x += vel.x * h; camera.y += vel.y * h; ls += vel.s * h;
      }
      camera.scale = Math.exp(ls);
      const near = Math.hypot(goal.x - camera.x, goal.y - camera.y) * camera.scale < .25 && Math.abs(gs - ls) < .002;
      const slow = Math.hypot(vel.x, vel.y) * camera.scale < 4 && Math.abs(vel.s) < .02 && Math.hypot(leadVel.x, leadVel.y) * camera.scale < 4;
      if (near && slow) {
        camera.x = goal.x; camera.y = goal.y; camera.scale = goal.scale;
        lead = null;
        vel.x = vel.y = vel.s = 0;
        return false;
      }
      return true;
    }

    // Centre the camera on a few passages and zoom until they fill `fraction` of the free space, with room kept for labels
    // (the story's close-ups). The zoom is capped so the hop chain keeps its surroundings.
    function closeup(ids, fraction = .9, animated = true, pad = { x: 70, y: 56 }, cap = 3.6) {
      if (!width || !height) return;
      const box = boxOf(ids);
      if (!box) return;
      const scale = clamp(scaleIn(box, insets, fraction, pad), .23, cap);
      forceFit = false;
      aim(placed((box.left + box.right) / 2, (box.top + box.bottom) / 2, scale), animated);
    }

    function setFocus(id, routes = new Map()) {
      selected = id == null ? null : { id, routes };
      schedule();
    }

    function setLinkTypes(types) {
      linkTypes = types;
      kindSet++;
      hover = null;
      schedule();
    }

    const SKY_ALPHA = [.4, .5, .6, .7, .95];
    function setCorpus(entries, poolIds) {
      if (!entries) {
        if (sky && !motion.matches) skyExit = { ...sky, time: performance.now() };
        sky = null;
        schedule();
        return;
      }
      const dots = [];
      const byId = new Map();
      function unit(i) { return (Math.imul(i ^ (i >>> 13), 0x5bd1e995) >>> 0) / 4294967296; }
      for (const [id, title] of entries) {
        if (poolIds.has(id)) continue;
        const r = skyRadius * (.12 + .86 * unit(id + 37) ** .72);
        const angle = (id % 5) * Math.PI * .4 + r * .0068 + (unit(id * 17 + 901) - .5) * (2 - r / skyRadius);
        const dot = { id, title, x: r * Math.cos(angle), y: r * Math.sin(angle) * .42, spark: id % 79 === 0, layer: 0 };
        dot.layer = dot.spark ? 4 : id % 7 < 2 ? 0 : id % 7 < 4 ? 1 : id % 7 < 6 ? 2 : 3;
        dots.push(dot);
        byId.set(id, dot);
      }
      // one fill style per brightness: a frame is five batches of squares, not thousands of style changes
      const layers = [[], [], [], [], []];
      for (const dot of dots) layers[dot.layer].push(dot);
      sky = { byId, layers, dots: d3.quadtree(dots, node => node.x, node => node.y), start: performance.now() };
      skyExit = null;
      schedule();
    }

    function paintCorpus(now) {
      const cloud = sky ?? skyExit;
      if (!cloud) return;
      let alpha = 1, pull = 0;
      if (sky) alpha = motion.matches ? 1 : clamp((now - sky.start) / 540, 0, 1);
      else {
        const p = clamp((now - skyExit.time) / 1500, 0, 1);
        if (p >= 1) { skyExit = null; return; }
        alpha = 1 - p * p;
        pull = p * p * (3 - 2 * p) * .94;   // the dots the search set aside drain toward the pool in the middle
      }
      const scale = camera.scale;
      const ox = cx() - camera.x * scale, oy = cy() - camera.y * scale;
      const grow = clamp(Math.sqrt(scale / .6), 1, 1.7);   // a dot keeps a readable size at every zoom
      const dim = clamp(1.3 - scale * .5, .3, 1);   // and fades once the camera is in among the passages, so the pool in front of it reads
      const keep = 1 - pull;
      ctx.fillStyle = "#cdb6ff";
      for (let i = 0; i < cloud.layers.length; i++) {
        ctx.globalAlpha = alpha * dim * SKY_ALPHA[i];
        const s = (i === 4 ? 4.2 : 2.7) * grow, half = s / 2;
        const layer = cloud.layers[i];
        for (let j = 0; j < layer.length; j++) {
          const dot = layer[j];
          ctx.fillRect(ox + dot.x * keep * scale - half, oy + dot.y * keep * scale - half, s, s);
        }
      }
      const dot = sky?.byId.get(hover?.id ?? selected?.id);
      if (dot) {
        const p = projection(dot);
        ctx.globalAlpha = 1;
        ctx.fillStyle = gold;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = "600 12px Inter, system-ui, sans-serif";
        ctx.textAlign = "left";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#170f21";
        const label = dot.title.length > 36 ? dot.title.slice(0, 34) + "…" : dot.title;
        const x = clamp(p.x + 10, 6, Math.max(6, width - ctx.measureText(label).width - 8));
        const y = clamp(p.y - 7, 16, height - 8);
        ctx.strokeText(label, x, y);
        ctx.fillStyle = "#f5effb";
        ctx.fillText(label, x, y);
      }
      ctx.globalAlpha = 1;
    }

    function setOverlay(fn) {
      overlay = typeof fn === "function" ? fn : null;
      schedule();
    }

    function setQuiet(ids) {
      quiet = new Set(ids || []);
      schedule();
    }

    function setLook(next) {
      look = { alpha: Math.max(.2, Number(next?.alpha) || 1), width: Math.max(.5, Number(next?.width) || 1) };
      if (next && "center" in next) centerY = clamp(Number(next.center) || .53, .4, .6);
      if (next && "calm" in next) {
        calm = Boolean(next.calm);
        simulation.alphaTarget(nodes.length <= LIVE_MAX && !calm ? .07 : 0);
        if (calm) simulation.alpha(Math.max(.3, simulation.alpha()));   // settle from where it is
      }
      schedule();
    }

    // Links of these kinds draw themselves in along their curves, glow, and settle: what a link kind adds, made visible.
    function flash(types, ms = 2200) {
      pulse = types ? { types: new Set(types), start: performance.now(), ms, draw: Math.min(900, ms * .45) } : null;
      schedule();
    }

    function project(id) {
      const node = layout.get(id);
      if (!node || !nodes.includes(node)) return null;
      const p = projection(node);
      return { x: p.x, y: p.y };
    }

    function setSignal(spec) {
      if (!spec) signal = null;
      else signal = {
        ...spec, previous: signal?.values, start: performance.now(),
        paths: new Map((spec.paths ?? []).map(path => [path.edge.key, path])),
      };
      schedule();
    }

    function pin(id, value) {
      const node = layout.get(id);
      if (!node) return;
      node.pinned = value;
      node.fx = value ? node.x : null;
      node.fy = value ? node.y : null;
      simulation.alpha(Math.max(.3, simulation.alpha()));
      schedule();
    }

    function isPinned(id) {
      return Boolean(layout.get(id)?.pinned);
    }

    const insets = { left: 0, right: 0, top: 0, bottom: 0 };
    // The canvas centre is fixed. The middle of the free region is an offset from it, and every camera frame (fit, close-up,
    // locate) is placed so the group lands on that middle; a panel that opens or a caption that grows changes the frame, and the
    // one follower glides there together with the zoom.
    const aimX = () => width * .5 + (insets.left - insets.right) / 2;
    const aimY = () => height * centerY + (insets.top - insets.bottom) / 2;
    const cx = () => width * .5, cy = () => height * .5;
    const placed = (x, y, scale) => ({ x: x - (aimX() - cx()) / scale, y: y - (aimY() - cy()) / scale, scale });   // the camera that puts the world point (x, y) on the free region's middle
    function setInsets(next) {
      for (const key of Object.keys(insets)) insets[key] = Math.max(0, Number(next?.[key]) || 0);
      schedule();
    }

    function projection(node) {
      return { x: cx() + (node.x - camera.x) * camera.scale, y: cy() + (node.y - camera.y) * camera.scale };
    }

    function pixelRatio() {
      return Math.min(devicePixelRatio || 1, nodes.length > 900 || links.length > 2500 ? 1.5 : 2);
    }

    function sizeCanvas(ratio) {
      const w = Math.round(width * ratio), h = Math.round(height * ratio);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
    }

    function draw(now) {
      frame = 0;
      clock = now;
      if (!ctx || !width || !height) return;
      if (!paused && links.length + fading.length > 5500 && now - lastPaint < 29) {
        schedule();
        return;
      }
      lastPaint = now;
      const living = nodes.length <= LIVE_MAX && !calm;
      const stepMs = nodes.length > 900 ? 44 : 15;
      if (!paused && (living || simulation.alpha() > simulation.alphaMin()) && now - lastTick >= stepMs) {
        simulation.tick();
        lastTick = now;
        positions++;
      }
      const following = track && !destination ? followStep(now) : false;
      if (!hasFit) fit(false);
      if (destination) {
        const p = clamp((now - destination.start) / 480, 0, 1);
        const ease = p * p * (3 - 2 * p);
        for (const key of ["x", "y", "scale"]) camera[key] = mix(destination.from[key], destination.to[key], ease);
        if (p === 1) destination = null;
      }
      const ratio = pixelRatio();
      sizeCanvas(ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      fading = fading.filter(link => now - link.exit < 620);
      departing = departing.filter(node => now - node.exit < 820);
      paintCorpus(now);
      paintLinks(now);
      paintNodes(now);
      const noting = overlay ? overlay(ctx, { project, width, height, curve, curvePoint, scale: camera.scale }, now) : false;
      // A big graph that has settled draws nothing more until something asks; a small one keeps its slow drift.
      const warm = !paused && (living || simulation.alpha() > simulation.alphaMin());
      if (warm || following || destination || departing.length || fading.length || skyExit || (sky && now - sky.start < 550) || now < enterUntil ||
          (signal && now - signal.start < 720 && !motion.matches) || noting || linkAnimating || (pulse && now - pulse.start < pulse.ms)) schedule();
    }

    function curve(a, b, i, count) {
      const dx = b.x - a.x, dy = b.y - a.y;
      const l = Math.max(1, Math.hypot(dx, dy));
      const bend = count > 1 ? (i - (count - 1) / 2) * Math.min(8, l / 5) : Math.min(6, l * .08);
      return { x: (a.x + b.x) / 2 - dy / l * bend, y: (a.y + b.y) / 2 + dx / l * bend };
    }

    function drawCurve(path, a, mid, b) {
      path.moveTo(a.x, a.y);
      path.quadraticCurveTo(mid.x, mid.y, b.x, b.y);
    }

    function curvePoint(a, mid, b, p) {
      const q = 1 - p;
      return { x: q * q * a.x + 2 * q * p * mid.x + p * p * b.x, y: q * q * a.y + 2 * q * p * mid.y + p * p * b.y };
    }

    function touches(types, set) {
      for (let i = 0; i < types.length; i++) if (set.has(types[i])) return true;
      return false;
    }

    // What a link is doing right now, written into `flag` (reused). The painter and the hit test both read it, so they agree.
    function readLink(link, step, burst) {
      const source = link.source, target = link.target;
      flag.focus = selected ? selected.routes.get(link.edge.key) : undefined;
      flag.transfer = signal ? signal.paths.get(link.edge.key) : undefined;
      flag.hovered = hover != null && (hover.id === source.id || hover.id === target.id || hover.edge?.key === link.edge.key);
      flag.spotlight = Boolean((source.seed && (step === 1 || source.passage.rank <= 5)) || (target.seed && (step === 1 || target.passage.rank <= 5)));
      flag.bursting = burst != null && touches(link.types, burst.types);
    }

    function curveInto(out, ax, ay, bx, by, i, count) {
      const dx = bx - ax, dy = by - ay;
      const l = Math.max(1, Math.hypot(dx, dy));
      const bend = count > 1 ? (i - (count - 1) / 2) * Math.min(8, l / 5) : Math.min(6, l * .08);
      out.x = (ax + bx) / 2 - dy / l * bend;
      out.y = (ay + by) / 2 + dx / l * bend;
      return out;
    }

    function paintLinks(now) {
      const total = links.length + fading.length;
      const count = links.length;
      const step = Math.max(1, Math.ceil(total / (camera.scale >= 1.6 ? 7400 : 4500)));
      lastStride = step;
      const travel = signal ? clamp((now - signal.start) / 680, 0, 1) : 1;
      const burst = pulse && now - pulse.start < pulse.ms ? pulse : null;
      const burstAt = burst ? (now - burst.start) / burst.ms : 1;
      const burstGrow = burst ? clamp((now - burst.start) / burst.draw, 0, 1) : 1;
      const ratio = pixelRatio();
      // The quiet links of a big graph are drawn once into `layer` and copied from then on, until the view, the layout or the links change.
      const cached = total >= 500 && now >= transitionUntil;
      let build = true;
      if (cached) {
        stamp[0] = camera.x; stamp[1] = camera.y; stamp[2] = camera.scale; stamp[3] = cx(); stamp[4] = cy();
        stamp[5] = width; stamp[6] = height; stamp[7] = ratio; stamp[8] = positions; stamp[9] = linkSet; stamp[10] = kindSet;
        stamp[11] = (selected ? 1 : 0) + (signal ? 2 : 0) + (sky ? 4 : 0); stamp[12] = look.alpha; stamp[13] = look.width;
        build = false;
        for (let i = 0; i < stamp.length; i++) if (stamp[i] !== layerStamp[i]) { build = true; break; }
        if (build) for (let i = 0; i < stamp.length; i++) layerStamp[i] = stamp[i];
      } else layerStamp.length = 0;
      const pools = build ? keys.map(() => new Path2D()) : null;
      const buckets = new Map();               // links drawn on top, grouped by kind, strength and width: one stroke per group
      const tips = new Path2D();
      let tipCount = 0;
      const specials = [];                     // the few links that carry a moving dot
      linkAnimating = false;
      const highlighted = selected ? new Set([selected.id]) : noHighlight;
      const ox = cx(), oy = cy(), sc = camera.scale, camX = camera.x, camY = camera.y;
      const mid = { x: 0, y: 0 };
      let index = 0;
      for (let pass = 0; pass < 2; pass++) {
        const list = pass ? fading : links;
        const exiting = pass === 1;
        for (let li = 0; li < list.length; li++) {
          const link = list[li];
          const skipped = index++ % step !== 0;
          readLink(link, step, burst);
          const { focus, transfer, hovered, spotlight, bursting } = flag;
          if (skipped && !focus && !transfer && !hovered && !spotlight && !bursting) continue;
          const staticFront = spotlight && !selected;
          if (!build && !focus && !transfer && !hovered && !bursting && !staticFront) continue;   // it is in the copied layer already
          const source = link.source, target = link.target;
          const ax = ox + (source.x - camX) * sc, ay = oy + (source.y - camY) * sc;
          const bx = ox + (target.x - camX) * sc, by = oy + (target.y - camY) * sc;
          if ((ax < -10 && bx < -10) || (ax > width + 10 && bx > width + 10) ||
              (ay < -10 && by < -10) || (ay > height + 10 && by > height + 10)) continue;
          if (focus) { highlighted.add(source.id); highlighted.add(target.id); }
          let shown = 0;
          for (let t = 0; t < link.types.length; t++) if (!linkTypes || linkTypes.has(link.types[t])) shown++;
          let slot = 0;
          for (let t = 0; t < link.types.length; t++) {
            const type = link.types[t];
            if (linkTypes && !linkTypes.has(type)) continue;
            curveInto(mid, ax, ay, bx, by, slot, shown);
            const chosen = focus ? focus.has(type) : false;
            const hot = chosen || Boolean(transfer) || (hovered && (!hover.edge || hover.type === type));
            const transition = exiting ? clamp(1 - (now - link.exit) / 620, 0, 1)
              : link.enter ? clamp((now - link.enter) / 430, 0, 1) : 1;
            const burstEdge = burst != null && !exiting && burst.types.has(type);
            const front = hot || burstEdge || staticFront || transition < 1;
            if (front) {
              let alpha = hot ? .94 : staticFront ? .52 : selected || sky ? .055 : .22;
              if (!hot && !spotlight) alpha = Math.min(.6, alpha * look.alpha);
              let grow = 1;
              let glow = false;
              if (burstEdge) {   // drawn in along the curve, bright, then settling back to the page's own strength
                const ease = burstGrow * burstGrow * (3 - 2 * burstGrow);
                grow = motion.matches ? 1 : ease;
                glow = true;
                alpha = Math.max(alpha, .96 * (1 - clamp((burstAt - .55) / .45, 0, 1) * .92));
              } else if (!exiting && link.enter && transition < 1 && !motion.matches) grow = transition;
              const shownAlpha = burstEdge ? alpha : alpha * transition;
              const strength = Math.round(clamp(shownAlpha, 0, 1) * 30);
              if (strength > 0) {
                let hx = bx, hy = by, kx = mid.x, ky = mid.y;
                if (grow < 1) {
                  const q = 1 - grow;
                  hx = q * q * ax + 2 * q * grow * mid.x + grow * grow * bx;
                  hy = q * q * ay + 2 * q * grow * mid.y + grow * grow * by;
                  kx = ax + (mid.x - ax) * grow;
                  ky = ay + (mid.y - ay) * grow;
                }
                const code = hot ? 0 : burstEdge ? 1 : 2;
                const key = (((strength * 4 + code) * 2 + (glow ? 1 : 0)) * 16 + typeIndex[type]);
                let bucket = buckets.get(key);
                if (!bucket) {
                  bucket = { path: new Path2D(), glow: glow ? new Path2D() : null };
                  buckets.set(key, bucket);
                }
                bucket.path.moveTo(ax, ay);
                bucket.path.quadraticCurveTo(kx, ky, hx, hy);
                if (glow) {
                  bucket.glow.moveTo(ax, ay);
                  bucket.glow.quadraticCurveTo(kx, ky, hx, hy);
                  if (grow < 1) { tips.moveTo(hx + 2.6, hy); tips.arc(hx, hy, 2.6, 0, TAU); tipCount++; }
                }
              }
              const sparkle = chosen && !paused;
              const flowing = slot === 0 && transfer && travel < 1 && !motion.matches ? transfer : null;
              if (sparkle || flowing) {
                specials.push({ ax, ay, mx: mid.x, my: mid.y, bx, by, type, alpha: shownAlpha, sparkle, flow: flowing,
                  forward: transfer?.from === source.id, phase: phaseOf(link.edge.a.id) });
                if (sparkle) linkAnimating = true;
              }
            }
            if (build && (cached ? !staticFront : !front)) {
              const path = pools[typeIndex[type]];
              path.moveTo(ax, ay);
              path.quadraticCurveTo(mid.x, mid.y, bx, by);
            }
            slot++;
          }
        }
      }
      const strokePools = target => {
        const base = selected || signal || sky ? .063 : count > 2500 ? .10 : .23;
        target.globalAlpha = Math.min(.55, base * look.alpha);
        target.lineWidth = .83 * look.width;
        for (let i = 0; i < keys.length; i++) {
          target.strokeStyle = families[keys[i]].color;
          target.setLineDash(count > 2200 ? [] : families[keys[i]].dash);
          target.stroke(pools[i]);
        }
        target.globalAlpha = 1;
        target.setLineDash([]);
      };
      if (cached) {
        if (build) {
          if (layer.width !== canvas.width || layer.height !== canvas.height) { layer.width = canvas.width; layer.height = canvas.height; }
          layerCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
          layerCtx.clearRect(0, 0, width, height);
          strokePools(layerCtx);
        }
        ctx.globalAlpha = 1;
        ctx.setTransform(1, 0, 0, 1, 0, 0);   // device pixels, one to one
        ctx.drawImage(layer, 0, 0);
        ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      } else strokePools(ctx);
      const order = [...buckets.keys()].sort((x, y) => x - y);   // weakest first, so the strong ones lie on top
      for (const key of order) {
        const bucket = buckets.get(key);
        const type = keys[key % 16];
        const t = (key - key % 16) / 16;
        const glow = t % 2 === 1;
        const u = (t - (glow ? 1 : 0)) / 2;
        const code = u % 4;
        const alpha = (u - code) / 4 / 30;
        const strokeWidth = code === 0 ? 2 : code === 1 ? 2.5 : 1.1 * look.width;
        ctx.strokeStyle = families[type].color;
        if (bucket.glow) {   // a wide, faint underlay, so a new kind of link reads against the others
          ctx.globalAlpha = alpha * .16;
          ctx.lineWidth = strokeWidth * 3.4;
          ctx.setLineDash([]);
          ctx.stroke(bucket.glow);
        }
        ctx.globalAlpha = alpha;
        ctx.lineWidth = strokeWidth;
        ctx.setLineDash(families[type].dash);
        ctx.stroke(bucket.path);
      }
      ctx.setLineDash([]);
      if (tipCount) {   // the tips of the lines that are being drawn
        ctx.fillStyle = "#fff6e6";
        ctx.globalAlpha = .9;
        ctx.fill(tips);
      }
      for (const dot of specials) {
        ctx.globalAlpha = dot.alpha;
        if (dot.sparkle) {
          const p = (now * .00061 + dot.phase) % 1, q = 1 - p;
          ctx.fillStyle = families[dot.type].color;
          ctx.beginPath();
          ctx.arc(q * q * dot.ax + 2 * q * p * dot.mx + p * p * dot.bx, q * q * dot.ay + 2 * q * p * dot.my + p * p * dot.by, 2.5, 0, TAU);
          ctx.fill();
        }
        if (dot.flow) {
          const p = dot.forward ? travel : 1 - travel, q = 1 - p;
          ctx.fillStyle = gold;
          ctx.beginPath();
          ctx.arc(q * q * dot.ax + 2 * q * p * dot.mx + p * p * dot.bx, q * q * dot.ay + 2 * q * p * dot.my + p * p * dot.by,
            2.8 + Math.min(2, Math.sqrt(Math.abs(dot.flow.amount))), 0, TAU);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
      paintNodes.focused = highlighted;
    }

    function paintNodes(now) {
      labelHits = [];
      const labels = [];
      const focused = paintNodes.focused;
      const compact = nodes.length > 650;
      const easing = signal && !motion.matches ? clamp((now - signal.start) / 420, 0, 1) : 1;
      const zoom = clamp(Math.sqrt(camera.scale), .72, 1.45);
      const ox = cx(), oy = cy();
      const dots = new Map();                  // nodes drawn together: same strength, same colour
      const squares = new Map();
      const rings = new Map();
      const crowd = nodes.length > LIVE_MAX;
      for (let pass = 0; pass < 2; pass++) {
        const list = pass ? departing : nodes;
        for (let i = 0; i < list.length; i++) {
          const node = list[i];
          if (!pass) node.sr = 0;
          let px = ox + (node.x - camera.x) * camera.scale;
          let py = oy + (node.y - camera.y) * camera.scale;
          const fade = node.exit ? clamp(1 - (now - node.exit) / 820, 0, 1) : clamp((now - node.enter) / 520, .07, 1);
          if (node.exit) {
            px += (px - ox) * (1 - fade) * .12;
            py += (py - oy) * (1 - fade) * .12;
          }
          if (px < -12 || px > width + 12 || py < -12 || py > height + 12) continue;
          const current = selected?.id === node.id || signal?.focus === node.id || hover?.id === node.id || pointer?.node?.id === node.id;
          const bright = current || focused.has(node.id);
          const value = mix(signal?.previous?.get(node.id) ?? 0, signal?.values?.get(node.id) ?? 0, easing);
          const intensity = Math.sqrt(Math.max(0, value));
          const r = ((current ? 5.8 : node.seed ? 4.9 : node.passage.supporting ? 4.3 : compact ? 1.65 : 2.35) + intensity * 3.6) * zoom;
          const warm = node.seed || intensity > .6;
          const alpha = fade * (bright ? 1 : signal ? .24 + intensity * .75 : selected ? .27 : node.highlight ? .97 : sky ? .27 : .67);
          const key = Math.round(clamp(alpha, 0, 1) * 40) * 2 + (warm ? 1 : 0);
          if (crowd && !node.highlight && !current && !node.pinned && intensity < .05 && r <= 2.45) {
            // a plain dot in a big graph: a square of the same area is ten times cheaper to fill than a circle
            let list = squares.get(key);
            if (!list) { list = []; squares.set(key, list); }
            list.push(px, py, r * .886);
          } else {
            let path = dots.get(key);
            if (!path) { path = new Path2D(); dots.set(key, path); }
            path.moveTo(px + r, py);
            path.arc(px, py, r, 0, TAU);
          }
          if (node.highlight || current || node.pinned || intensity > .3) {
            const ringAlpha = alpha * (current || node.pinned ? .88 : .48);
            const ringKey = (Math.round(clamp(ringAlpha, 0, 1) * 40) * 2 + (warm ? 1 : 0)) * 2 + (current ? 1 : 0);
            let ring = rings.get(ringKey);
            if (!ring) { ring = new Path2D(); rings.set(ringKey, ring); }
            const rr = r + (current ? 5 : 3);
            ring.moveTo(px + rr, py);
            ring.arc(px, py, rr, 0, TAU);
          }
          if (!node.exit) {
            node.sx = px; node.sy = py; node.sr = Math.max(6, r + 3);
            const namedNeighbour = selected && focused.size <= 9 && focused.has(node.id);
            if ((current || namedNeighbour || intensity > .69 || (!selected && node.highlight && (node.passage.rank <= 4 || node.passage.supporting))) && !quiet.has(node.id)) {
              labels.push({ hit: { x: px, y: py, id: node.id, radius: node.sr, node }, current });
            }
          }
        }
      }
      for (const key of [...squares.keys()].sort((x, y) => x - y)) {
        const list = squares.get(key);
        ctx.globalAlpha = (key >> 1) / 40;
        ctx.fillStyle = key & 1 ? gold : violet;
        for (let i = 0; i < list.length; i += 3) ctx.fillRect(list[i] - list[i + 2], list[i + 1] - list[i + 2], list[i + 2] * 2, list[i + 2] * 2);
      }
      for (const key of [...dots.keys()].sort((x, y) => x - y)) {
        ctx.globalAlpha = (key >> 1) / 40;
        ctx.fillStyle = key & 1 ? gold : violet;
        ctx.fill(dots.get(key));
      }
      for (const key of [...rings.keys()].sort((x, y) => x - y)) {
        const current = key & 1, warm = (key >> 1) & 1;
        ctx.globalAlpha = (key >> 2) / 40;
        ctx.strokeStyle = warm ? gold : violet;
        ctx.lineWidth = current ? 1.5 : 1;
        ctx.stroke(rings.get(key));
      }
      labels.sort((a, b) => Number(b.current) - Number(a.current) || Number(b.hit.node.seed) - Number(a.hit.node.seed));
      const occupied = [];
      ctx.font = (width < 470 ? "600 11px" : "600 12px") + " Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      for (const { hit, current } of labels.slice(0, width < 470 ? 4 : 8)) {
        const title = hit.node.passage.title;
        const label = title.length > 31 ? title.slice(0, 29) + "…" : title;
        const w = ctx.measureText(label).width;
        const x = clamp(hit.x + 11, 8, Math.max(8, width - w - 8));
        const y = clamp(hit.y - 8, 18, height - 8);
        if (occupied.some(box => x < box.right && x + w > box.x && Math.abs(y - box.y) < 15)) continue;
        ctx.globalAlpha = current ? 1 : .89;
        ctx.lineWidth = 4;
        ctx.strokeStyle = "#170f21";
        ctx.strokeText(label, x, y);
        ctx.fillStyle = "#f5effb";
        ctx.fillText(label, x, y);
        hit.label = { x, y, right: x + w };
        occupied.push(hit.label);
        labelHits.push(hit);
      }
      ctx.globalAlpha = 1;
    }

    function distanceToLine(p, a, b) {
      const dx = b.x - a.x, dy = b.y - a.y;
      const length = dx * dx + dy * dy;
      const t = length ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / length, 0, 1) : 0;
      return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
    }

    function targetAt(p) {
      for (const hit of labelHits) {
        const label = hit.label;
        if (label && p.x >= label.x && p.x <= label.right && p.y >= label.y - 12 && p.y <= label.y + 3) return hit;
      }
      let node;
      let best = Infinity;
      for (const candidate of nodes) {
        if (!candidate.sr) continue;
        const distance = Math.hypot(p.x - candidate.sx, p.y - candidate.sy);
        if (distance < candidate.sr && distance < best) {
          best = distance;
          node = candidate;
        }
      }
      if (node) return { x: node.sx, y: node.sy, id: node.id, radius: node.sr, node };
      // Links are measured here, from where they are now, rather than kept from the last paint (a paint keeps nothing per link).
      let edge, strong;
      best = 5;
      let strongDistance = 4.2;
      const burst = pulse && performance.now() - pulse.start < pulse.ms ? pulse : null;
      const ox = cx(), oy = cy(), sc = camera.scale;
      const mid = { x: 0, y: 0 };
      let index = 0;
      for (const link of links) {
        const skipped = index++ % lastStride !== 0;
        readLink(link, lastStride, burst);
        const { focus, transfer, hovered, spotlight, bursting } = flag;
        if (skipped && !focus && !transfer && !hovered && !spotlight && !bursting) continue;
        const ax = ox + (link.source.x - camera.x) * sc, ay = oy + (link.source.y - camera.y) * sc;
        const bx = ox + (link.target.x - camera.x) * sc, by = oy + (link.target.y - camera.y) * sc;
        if (p.x < Math.min(ax, bx) - 14 || p.x > Math.max(ax, bx) + 14 || p.y < Math.min(ay, by) - 14 || p.y > Math.max(ay, by) + 14) continue;
        let shown = 0;
        for (let t = 0; t < link.types.length; t++) if (!linkTypes || linkTypes.has(link.types[t])) shown++;
        let slot = 0;
        for (let t = 0; t < link.types.length; t++) {
          const type = link.types[t];
          if (linkTypes && !linkTypes.has(type)) continue;
          curveInto(mid, ax, ay, bx, by, slot++, shown);
          if (p.x < Math.min(ax, mid.x, bx) - 5 || p.x > Math.max(ax, mid.x, bx) + 5 ||
              p.y < Math.min(ay, mid.y, by) - 5 || p.y > Math.max(ay, mid.y, by) + 5) continue;
          const a = { x: ax, y: ay }, b = { x: bx, y: by };
          const midpoint = curvePoint(a, mid, b, .5);
          const distance = Math.min(distanceToLine(p, a, midpoint), distanceToLine(p, midpoint, b));
          const hot = (focus ? focus.has(type) : false) || Boolean(transfer) || (hovered && (!hover.edge || hover.type === type));
          const found = () => ({ edge: link.edge, type, a, mid: { x: mid.x, y: mid.y }, b, hot, featured: spotlight || hot });
          if (distance < best) { best = distance; edge = found(); }
          if ((spotlight || hot) && distance < strongDistance) { strongDistance = distance; strong = found(); }
        }
      }
      if (strong || edge) return strong ?? edge;
      const dot = sky?.dots.find(camera.x + (p.x - cx()) / camera.scale,
        camera.y + (p.y - cy()) / camera.scale, 4 / camera.scale);
      return dot && { id: dot.id, corpus: true };
    }

    function eventPoint(event) {
      const r = canvas.getBoundingClientRect();
      return { x: event.clientX - r.left, y: event.clientY - r.top };
    }

    function setZoom(factor, point = { x: aimX(), y: aimY() }) {
      const next = clamp(camera.scale * factor, .19, 6);
      const dx = point.x - cx(), dy = point.y - cy();
      forceFit = false;
      aim({ x: camera.x + dx / camera.scale - dx / next, y: camera.y + dy / camera.scale - dy / next, scale: next }, false);
    }

    canvas.addEventListener("wheel", event => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setZoom(Math.exp(-event.deltaY * .0026), eventPoint(event));
    }, { passive: false });

    canvas.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return;
      const at = eventPoint(event);
      const target = targetAt(at);
      const draggable = event.pointerType !== "touch" || panTouch;
      pointer = { id: event.pointerId, at, target, node: target?.node, draggable, moved: false, camera: { ...camera } };
      if (draggable) canvas.setPointerCapture(event.pointerId);
    });

    canvas.addEventListener("pointermove", event => {
      const at = eventPoint(event);
      if (pointer?.id !== event.pointerId) {
        hover = targetAt(at) ?? null;
        canvas.toggleAttribute("data-target", Boolean(hover));
        schedule();
        return;
      }
      const dx = at.x - pointer.at.x, dy = at.y - pointer.at.y;
      if (!pointer.moved && Math.hypot(dx, dy) < 4) return;
      pointer.moved = true;
      if (!pointer.draggable) return;
      forceFit = false;
      destination = null;
      track = goal = null;
      canvas.setAttribute("data-dragging", "");
      if (pointer.node) {
        const node = pointer.node;
        node.x = node.fx = camera.x + (at.x - cx()) / camera.scale;
        node.y = node.fy = camera.y + (at.y - cy()) / camera.scale;
        positions++;
        simulation.alpha(Math.max(.62, simulation.alpha()));
      } else {
        camera.x = pointer.camera.x - dx / camera.scale;
        camera.y = pointer.camera.y - dy / camera.scale;
      }
      schedule();
    });

    function endPointer(event, click) {
      if (pointer?.id !== event.pointerId) return;
      const { target, moved, node } = pointer;
      pointer = null;
      canvas.removeAttribute("data-dragging");
      if (moved && node && !node.pinned) node.fx = node.fy = null;
      if (click && !moved) {
        if (target?.node || target?.corpus) handlers.node(target.id);
        else if (target?.edge) handlers.edge(target.edge, target.type);
        else handlers.clear();
      }
      schedule();
    }
    canvas.addEventListener("pointerup", event => endPointer(event, true));
    canvas.addEventListener("pointercancel", event => endPointer(event, false));
    canvas.addEventListener("pointerleave", () => { hover = null; canvas.removeAttribute("data-target"); schedule(); });

    const touchButton = document.getElementById("scene-pan");
    touchButton.addEventListener("click", () => {
      panTouch = !panTouch;
      field.dataset.pan = String(panTouch);
      touchButton.setAttribute("aria-pressed", String(panTouch));
    });
    document.getElementById("scene-plus").addEventListener("click", () => setZoom(1.24));
    document.getElementById("scene-minus").addEventListener("click", () => setZoom(1 / 1.24));
    document.getElementById("scene-reset").addEventListener("click", () => { track = goal = null; forceFit = true; fit(); });
    field.addEventListener("keydown", event => {
      if (event.target !== field) return;
      const move = { ArrowLeft: [-40, 0], ArrowRight: [40, 0], ArrowUp: [0, -40], ArrowDown: [0, 40] }[event.key];
      if (move) {
        forceFit = false;
        aim({ ...camera, x: camera.x + move[0] / camera.scale, y: camera.y + move[1] / camera.scale }, false);
      } else if (event.key === "+" || event.key === "=") setZoom(1.24);
      else if (event.key === "-") setZoom(1 / 1.24);
      else return;
      event.preventDefault();
    });

    new ResizeObserver(() => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      sizeCanvas(pixelRatio());
      if (forceFit) fit(false);
      schedule();
    }).observe(canvas);

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) schedule();
    }, { rootMargin: "30px" }).observe(field);
    document.fonts.ready.then(schedule);

    return {
      show, setFocus, setSignal, setCorpus, setLinkTypes, setInsets, locate, pin, isPinned, fit, closeup, choose, scales, follow, setOverlay, setLook, setQuiet, flash, project,
      view: () => ({ x: camera.x, y: camera.y, scale: camera.scale, cx: cx(), cy: cy(), aimX: aimX(), aimY: aimY(), insets: { ...insets } }),   // read-only: where the camera is (for tests)
      pause: value => { paused = value; schedule(); },
    };
  }

  window.SECOND_HOP_SCENE = graphScene;
})();
