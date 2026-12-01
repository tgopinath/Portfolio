/*
 * Live Aquarium for the web and iPhone: a port of the Android wallpaper's simulation and drawing
 * (android/.../AquariumSim.java and AquariumRenderer.java), on a 2D canvas.
 *
 *   const tank = LiveAquarium.create(canvas, { theme: 'reef', fish: 14 });
 *   tank.feed(x, y); tank.set({ theme: 'night', fish: 20, bubbles: true, rays: true, dayNight: false, fps: 30 });
 *
 * It animates only while the page is visible, and respects Reduce motion (slower, no light rays).
 */
(function (root) {
  'use strict';

  // ------------------------------------------------------------------ species and tanks
  var CLOWN = 0, BLUE_TANG = 1, YELLOW_TANG = 2, NEON = 3, ANGEL = 4, GOLD = 5, JELLY = 6;
  var SIZE = [120, 150, 136, 62, 165, 130, 190];
  var SPEED = [95, 125, 115, 150, 70, 80, 26];
  var SCHOOLS = [false, false, false, true, false, false, false];
  var SPRITE_H = [0.9, 1.0, 1.0, 0.6, 1.9, 0.9];

  var MIX = {
    reef: [[CLOWN, 3], [BLUE_TANG, 2], [YELLOW_TANG, 2], [NEON, 5]],
    deep: [[BLUE_TANG, 2], [ANGEL, 2], [NEON, 6], [JELLY, 2]],
    planted: [[NEON, 8], [ANGEL, 2], [GOLD, 2]],
    night: [[JELLY, 4], [NEON, 6], [ANGEL, 2]],
  };

  function hex(n) { return '#' + ('000000' + (n & 0xffffff).toString(16)).slice(-6); }
  function rgba(argb) {
    var a = ((argb >>> 24) & 255) / 255;
    return 'rgba(' + ((argb >> 16) & 255) + ',' + ((argb >> 8) & 255) + ',' + (argb & 255) + ',' + a.toFixed(3) + ')';
  }
  function withAlpha(rgb, a) { return rgba(((Math.round(a * 255) & 255) << 24) | (rgb & 0xffffff)); }
  function blend(a, b, t) {
    t = Math.max(0, Math.min(1, t));
    var r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t);
    var g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t);
    var bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * t);
    return (r << 16) | (g << 8) | bl;
  }

  var PALETTES = {
    reef: { waterTop: 0x1fb0cf, waterBottom: 0x0a3c66, sandTop: 0xead7a6, sandBottom: 0xc4a876, ray: 0x66fff6d6, plant: 0x2fa57a, plantDark: 0x1b6b52, far: 0x1683a6, rock: 0x8a7a6a, coral: [0xff6b8a, 0xffa24c, 0xc06bff], glow: false, corals: true },
    deep: { waterTop: 0x0f4c86, waterBottom: 0x020c22, sandTop: 0x3b4a5c, sandBottom: 0x1b2430, ray: 0x66bfe4ff, plant: 0x1f7a6a, plantDark: 0x0f3f3a, far: 0x0a2c55, rock: 0x2e3a48, coral: [0x7a5cff, 0x3fb6c9], glow: false, corals: true },
    planted: { waterTop: 0x4f9e6f, waterBottom: 0x0d3324, sandTop: 0x7a5a3a, sandBottom: 0x4a3422, ray: 0x55fff4c2, plant: 0x3fae4a, plantDark: 0x1f6a2c, far: 0x1e5a3c, rock: 0x5a5048, coral: [0x8bd450, 0x2f8a3a], glow: false, corals: false },
    night: { waterTop: 0x0b1542, waterBottom: 0x01030c, sandTop: 0x20253a, sandBottom: 0x0b0e18, ray: 0x332a7bff, plant: 0x1d6b73, plantDark: 0x0c2e36, far: 0x0a1436, rock: 0x1a2030, coral: [0x2affd5, 0xb05cff], glow: true, corals: true },
  };

  // small seeded random, so the tank layout is the same every time
  function rng(seed) {
    var s = seed >>> 0 || 1;
    return function () {
      s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0;
      return s / 4294967296;
    };
  }

  function daylightAt(hour) {
    if (hour >= 7 && hour <= 18) return 1;
    if (hour <= 5 || hour >= 20.5) return 0;
    if (hour < 7) return (hour - 5) / 2;
    return 1 - (hour - 18) / 2.5;
  }

  // ------------------------------------------------------------------ simulation (AquariumSim.java)

  function Sim(seed) {
    this.r = rng(seed);
    this.fish = []; this.bubbles = []; this.flakes = [];
    this.width = 0; this.height = 0; this.unit = 1; this.time = 0;
    this.theme = 'reef'; this.fishCount = 14; this.bubblesOn = true; this.daylight = 1; this.eaten = 0;
    this.bubbleClock = 0; this.fishBubbleClock = 3;
  }
  Sim.prototype.sandTop = function () { return this.height * 0.84; };
  Sim.prototype.surface = function () { return this.height * 0.07; };
  Sim.prototype.bubblerX = function () { return this.width * 0.82; };
  Sim.prototype.resize = function (w, h) {
    var changed = w !== this.width || h !== this.height;
    this.width = w; this.height = h; this.unit = Math.min(w, h) / 1000;
    if (changed) this.populate();
  };
  Sim.prototype.setTheme = function (t, n) {
    n = Math.max(1, Math.min(40, n | 0));
    if (t !== this.theme || n !== this.fishCount) {
      this.theme = MIX[t] ? t : 'reef'; this.fishCount = n;
      if (this.width) this.populate();
    }
  };
  Sim.prototype.populate = function () {
    this.fish = []; this.bubbles = []; this.flakes = [];
    var m = MIX[this.theme], total = 0, made = 0, i, k;
    for (i = 0; i < m.length; i++) total += m[i][1];
    for (i = 0; i < m.length; i++) {
      var n = i === m.length - 1 ? this.fishCount - made : Math.round(this.fishCount * m[i][1] / total);
      n = Math.max(0, Math.min(n, this.fishCount - made));
      for (k = 0; k < n; k++) this.fish.push(this.spawn(m[i][0]));
      made += n;
    }
    this.fish.sort(function (a, b) { return a.z - b.z; });
  };
  Sim.prototype.spawn = function (sp) {
    var r = this.r, u = this.unit, f = { species: sp };
    f.z = 0.55 + r() * 0.45;
    f.size = SIZE[sp] * u * (0.8 + r() * 0.4) * (0.7 + 0.3 * f.z);
    f.speed = SPEED[sp] * u * (0.85 + r() * 0.3);
    f.x = this.width * (0.1 + r() * 0.8);
    f.y = this.surface() + (this.sandTop() - this.surface()) * (0.15 + r() * 0.7);
    var a = r() * Math.PI * 2;
    f.vx = Math.cos(a) * f.speed; f.vy = Math.sin(a) * f.speed * 0.3;
    f.facing = f.vx >= 0 ? 1 : -1;
    f.tail = r() * 6.28; f.wander = r() * 6.28; f.pulse = r() * 6.28; f.happy = 0;
    return f;
  };
  Sim.prototype.feed = function (x, y) {
    var u = this.unit, r = this.r;
    var top = Math.min(Math.max(y, this.surface() + 10 * u), this.sandTop() - 40 * u);
    var n = 5 + Math.floor(r() * 3);
    for (var i = 0; i < n; i++) {
      this.flakes.push({ x: x + (r() - 0.5) * 60 * u, y: top + (r() - 0.5) * 30 * u, vy: (18 + r() * 14) * u, phase: r() * 6.28, rest: 6, landed: false });
    }
    while (this.flakes.length > 60) this.flakes.shift();
  };
  function dist(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return Math.sqrt(dx * dx + dy * dy); }

  Sim.prototype.update = function (dt) {
    if (!this.width) return;
    dt = Math.max(0, Math.min(dt, 0.05));
    this.time += dt;
    var pace = 0.55 + 0.45 * this.daylight;
    for (var i = 0; i < this.fish.length; i++) this.steer(this.fish[i], dt, pace);
    this.updateFlakes(dt);
    if (this.bubblesOn) this.updateBubbles(dt); else this.bubbles = [];
  };
  Sim.prototype.steer = function (f, dt, pace) {
    if (f.species === JELLY) return this.jelly(f, dt, pace);
    var r = this.r, ax = 0, ay = 0, i, o, d;
    var cruise = f.speed * pace * (f.happy > 0 ? 1.6 : 1);
    f.happy = Math.max(0, f.happy - dt);
    f.wander += (r() - 0.5) * 2.2 * dt;
    ax += Math.cos(f.wander) * cruise * 0.9;
    ay += Math.sin(f.wander) * cruise * 0.35;
    var target = -1, best = this.width * 0.5;
    for (i = 0; i < this.flakes.length; i++) {
      d = dist(f.x, f.y, this.flakes[i].x, this.flakes[i].y);
      if (d < best) { best = d; target = i; }
    }
    if (target >= 0) {
      var k = this.flakes[target], dd = Math.max(1, best);
      ax += (k.x - f.x) / dd * cruise * 3.2;
      ay += (k.y - f.y) / dd * cruise * 3.2;
      cruise *= 1.7;
      if (best < f.size * 0.4) { this.flakes.splice(target, 1); f.happy = 2.5; this.eaten++; }
    }
    if (SCHOOLS[f.species]) {
      var cx = 0, cy = 0, avx = 0, avy = 0, sx = 0, sy = 0, n = 0, radius = f.size * 4.5;
      for (i = 0; i < this.fish.length; i++) {
        o = this.fish[i];
        if (o === f || o.species !== f.species) continue;
        d = dist(f.x, f.y, o.x, o.y);
        if (d > radius) continue;
        n++; cx += o.x; cy += o.y; avx += o.vx; avy += o.vy;
        if (d < f.size * 1.1 && d > 0.01) { sx += (f.x - o.x) / d; sy += (f.y - o.y) / d; }
      }
      if (n > 0) {
        ax += (cx / n - f.x) * 0.9 + (avx / n - f.vx) * 1.2 + sx * cruise * 2.5;
        ay += (cy / n - f.y) * 0.9 + (avy / n - f.vy) * 1.2 + sy * cruise * 2.5;
      }
    } else {
      for (i = 0; i < this.fish.length; i++) {
        o = this.fish[i];
        if (o === f) continue;
        d = dist(f.x, f.y, o.x, o.y);
        var min = (f.size + o.size) * 0.55;
        if (d < min && d > 0.01) { ax += (f.x - o.x) / d * cruise * 2; ay += (f.y - o.y) / d * cruise * 2; }
      }
    }
    var margin = f.size * 0.8, top = this.surface() + f.size * 0.6, bottom = this.sandTop() - f.size * 0.45;
    if (f.x < margin) ax += (margin - f.x) * 6;
    if (f.x > this.width - margin) ax -= (f.x - (this.width - margin)) * 6;
    if (f.y < top) ay += (top - f.y) * 6;
    if (f.y > bottom) ay -= (f.y - bottom) * 6;
    if (f.x < margin * 2 && Math.cos(f.wander) < 0) f.wander = Math.PI - f.wander;
    if (f.x > this.width - margin * 2 && Math.cos(f.wander) > 0) f.wander = Math.PI - f.wander;
    f.vx += ax * dt; f.vy += ay * dt;
    var sp = Math.hypot(f.vx, f.vy * 1.6), max = cruise * 1.15;
    if (sp > max) { f.vx *= max / sp; f.vy *= max / sp; }
    if (sp < cruise * 0.35) f.vx += (f.facing >= 0 ? 1 : -1) * cruise * 0.6 * dt;
    f.x += f.vx * dt; f.y += f.vy * dt;
    f.x = Math.max(-f.size, Math.min(this.width + f.size, f.x));
    f.y = Math.max(this.surface(), Math.min(this.sandTop(), f.y));
    var want = Math.abs(f.vx) < 2 ? f.facing : Math.sign(f.vx);
    f.facing += (want - f.facing) * Math.min(1, dt * 4.5);
    f.tail += dt * (5 + Math.hypot(f.vx, f.vy) / Math.max(1, f.size) * 9);
  };
  Sim.prototype.jelly = function (f, dt, pace) {
    f.pulse += dt * 2.1 * pace;
    var push = Math.max(0, Math.sin(f.pulse));
    f.vy = -push * f.speed * 2.2 + f.speed * 0.9;
    f.wander += (this.r() - 0.5) * 0.6 * dt;
    f.vx = Math.cos(f.wander) * f.speed * 0.6;
    f.x += f.vx * dt; f.y += f.vy * dt;
    var top = this.surface() + f.size * 0.5, bottom = this.sandTop() - f.size * 0.9;
    if (f.y < top) f.y = top;
    if (f.y > bottom) { f.y = bottom; f.pulse = Math.PI * 0.5; }
    if (f.x < f.size) f.wander = 0;
    if (f.x > this.width - f.size) f.wander = Math.PI;
  };
  Sim.prototype.updateFlakes = function (dt) {
    var u = this.unit;
    for (var i = this.flakes.length - 1; i >= 0; i--) {
      var k = this.flakes[i];
      if (!k.landed) {
        k.phase += dt * 3; k.y += k.vy * dt; k.x += Math.sin(k.phase) * 12 * u * dt;
        if (k.y >= this.sandTop() - 2 * u) { k.y = this.sandTop() - 2 * u; k.landed = true; }
      } else {
        k.rest -= dt;
        if (k.rest <= 0) this.flakes.splice(i, 1);
      }
    }
  };
  Sim.prototype.updateBubbles = function (dt) {
    var r = this.r, u = this.unit;
    this.bubbleClock -= dt;
    if (this.bubbleClock <= 0) {
      this.bubbleClock = 0.16 + r() * 0.18;
      this.addBubble(this.bubblerX() + (r() - 0.5) * 8 * u, this.sandTop() - 6 * u, (3 + r() * 6) * u);
    }
    this.fishBubbleClock -= dt;
    if (this.fishBubbleClock <= 0 && this.fish.length) {
      this.fishBubbleClock = 2 + r() * 4;
      var f = this.fish[Math.floor(r() * this.fish.length)];
      if (f.species !== JELLY) this.addBubble(f.x + f.facing * f.size * 0.45, f.y, (2 + r() * 2.5) * u);
    }
    for (var i = this.bubbles.length - 1; i >= 0; i--) {
      var b = this.bubbles[i];
      b.phase += dt * 4;
      b.vy = Math.min(b.vy + 30 * u * dt, 140 * u);
      b.y -= b.vy * dt;
      b.x += Math.sin(b.phase) * 10 * u * dt;
      if (b.y < this.surface()) this.bubbles.splice(i, 1);
    }
    while (this.bubbles.length > 120) this.bubbles.shift();
  };
  Sim.prototype.addBubble = function (x, y, r0) {
    this.bubbles.push({ x: x, y: y, r: r0, vy: (40 + this.r() * 30) * this.unit, phase: this.r() * 6.28 });
  };

  // ------------------------------------------------------------------ shapes (unit-sized, nose at +0.5)

  function bodyShape(hh) {
    var b = new Path2D();
    b.moveTo(0.5, 0);
    b.bezierCurveTo(0.38, -hh * 1.05, -0.18, -hh, -0.36, -hh * 0.18);
    b.lineTo(-0.36, hh * 0.18);
    b.bezierCurveTo(-0.18, hh, 0.38, hh * 1.05, 0.5, 0);
    b.closePath();
    return b;
  }
  var SHAPES = null;
  function shapes() {
    if (SHAPES) return SHAPES;
    var tail = new Path2D();
    tail.moveTo(-0.34, 0); tail.lineTo(-0.6, -0.2); tail.quadraticCurveTo(-0.52, 0, -0.6, 0.2); tail.closePath();
    var fan = new Path2D();
    fan.moveTo(-0.3, 0); fan.bezierCurveTo(-0.55, -0.45, -0.9, -0.35, -0.85, -0.05); fan.quadraticCurveTo(-0.7, 0, -0.85, 0.05); fan.bezierCurveTo(-0.9, 0.35, -0.55, 0.45, -0.3, 0); fan.closePath();
    var dorsal = new Path2D();
    dorsal.moveTo(0.18, -0.2); dorsal.quadraticCurveTo(0, -0.38, -0.22, -0.2); dorsal.closePath();
    var angel = new Path2D();
    angel.moveTo(0.12, -0.36); angel.quadraticCurveTo(-0.02, -0.78, -0.32, -0.86); angel.quadraticCurveTo(-0.16, -0.5, -0.26, -0.24); angel.closePath();
    angel.moveTo(0.1, 0.36); angel.quadraticCurveTo(-0.02, 0.78, -0.32, 0.86); angel.quadraticCurveTo(-0.16, 0.5, -0.26, 0.24); angel.closePath();
    var pal = new Path2D();
    pal.moveTo(0.3, -0.12); pal.bezierCurveTo(0.1, -0.26, -0.15, -0.2, -0.3, 0.02); pal.bezierCurveTo(-0.12, -0.05, 0.05, 0.05, 0.18, 0.04); pal.closePath();
    SHAPES = { body: bodyShape(0.24), tall: bodyShape(0.42), slim: bodyShape(0.14), disc: bodyShape(0.36), tail: tail, fan: fan, dorsal: dorsal, angel: angel, palette: pal };
    return SHAPES;
  }

  function drawBody(c, sp, glow) {
    var S = shapes();
    function fill(p, col) { c.fillStyle = col; c.fill(p); }
    function bands(clip, list) {
      c.save(); c.clip(clip);
      for (var i = 0; i < list.length; i++) { c.fillStyle = list[i][4]; c.fillRect(list[i][0], list[i][1], list[i][2] - list[i][0], list[i][3] - list[i][1]); }
      c.restore();
    }
    switch (sp) {
      case CLOWN:
        fill(S.dorsal, '#ff8c2e'); fill(S.body, '#ff7a1a');
        var cl = [];
        [0.26, 0.02, -0.26].forEach(function (bx) { cl.push([bx - 0.06, -0.4, bx + 0.06, 0.4, '#141414']); cl.push([bx - 0.045, -0.4, bx + 0.045, 0.4, '#fffbf2']); });
        bands(S.body, cl);
        break;
      case BLUE_TANG:
        fill(S.dorsal, '#1a2f8a'); fill(S.disc, '#2463e0');
        c.save(); c.clip(S.disc); fill(S.palette, '#0d1640'); c.restore();
        break;
      case YELLOW_TANG:
        fill(S.dorsal, '#ffd21f'); fill(S.disc, '#ffd21f');
        bands(S.disc, [[-0.36, -0.05, -0.3, 0.05, '#ffffff']]);
        break;
      case NEON:
        fill(S.slim, '#b9cdd6');
        bands(S.slim, [[-0.36, 0.0, -0.02, 0.2, '#ff3b30'], [-0.34, -0.05, 0.36, 0.02, glow ? '#4dfcff' : '#20d4ff']]);
        break;
      case ANGEL:
        fill(S.angel, '#c8ccd2'); fill(S.tall, '#e3e6ea');
        bands(S.tall, [0.18, -0.05, -0.26].map(function (bx) { return [bx - 0.04, -0.5, bx + 0.04, 0.5, '#3a3f4a']; }));
        break;
      default:
        fill(S.dorsal, '#ff9a3a'); fill(S.body, '#ff8c1a');
        bands(S.body, [[-0.4, 0.05, 0.5, 0.4, 'rgba(255,242,192,0.2)']]);
    }
    c.fillStyle = '#ffffff'; c.beginPath(); c.arc(0.33, -0.04, 0.055, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#101010'; c.beginPath(); c.arc(0.345, -0.04, 0.032, 0, Math.PI * 2); c.fill();
  }

  function canvasOf(w, h) {
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(h));
    return cv;
  }

  // ------------------------------------------------------------------ renderer (AquariumRenderer.java)

  function Renderer() { this.cw = 0; this.ch = 0; this.ctheme = ''; this.offset = 0.5; this.rays = true; }

  Renderer.prototype.layout = function (w, h, theme) {
    if (w === this.cw && h === this.ch && theme === this.ctheme) return;
    this.cw = w; this.ch = h; this.ctheme = theme;
    var pal = this.pal = PALETTES[theme] || PALETTES.reef;
    var u = Math.min(w, h) / 1000, sandTop = h * 0.84, r = rng(7), i;
    var sand = new Path2D();
    sand.moveTo(-w * 0.1, h); sand.lineTo(-w * 0.1, sandTop + 10 * u);
    for (i = 0; i <= 12; i++) sand.lineTo(-w * 0.1 + w * 1.2 * i / 12, sandTop + Math.sin(i * 1.3) * 14 * u + (r() - 0.5) * 10 * u);
    sand.lineTo(w * 1.1, h); sand.closePath();
    var far = new Path2D();
    far.moveTo(-w * 0.1, h);
    var fx = -w * 0.1;
    while (fx < w * 1.1) {
      var bw = (60 + r() * 120) * u * 2, bh = (80 + r() * 220) * u;
      far.quadraticCurveTo(fx + bw * 0.5, sandTop - bh * 1.6, fx + bw, sandTop - bh * 0.3);
      fx += bw;
    }
    far.lineTo(w * 1.1, h); far.closePath();
    this.far = far;
    var rocks = [];
    for (i = 0; i < 4; i++) {
      var rx = w * (0.08 + i * 0.27 + r() * 0.08), rw = (90 + r() * 90) * u, rh = (50 + r() * 70) * u;
      var rp = new Path2D();
      rp.moveTo(rx - rw, sandTop + 12 * u);
      rp.bezierCurveTo(rx - rw * 0.9, sandTop - rh, rx - rw * 0.2, sandTop - rh * 1.25, rx + rw * 0.2, sandTop - rh);
      rp.bezierCurveTo(rx + rw * 0.8, sandTop - rh * 0.8, rx + rw, sandTop - rh * 0.2, rx + rw, sandTop + 12 * u);
      rp.closePath();
      rocks.push({ p: rp, top: sandTop - rh * 1.2 });
    }
    this.plants = [];
    for (i = 0; i < 14; i++) this.plants.push([w * (r() * 1.04 - 0.02), (h * 0.18 + r() * h * 0.3) * (theme === 'planted' ? 1.35 : 1), r() * 6.28, (9 + r() * 10) * u, i % 4 === 0]);
    var corals = [];
    for (i = 0; i < 5; i++) corals.push([w * (0.12 + i * 0.2 + r() * 0.06), (60 + r() * 70) * u, Math.floor(r() * pal.coral.length)]);
    var pebbles = [];
    for (i = 0; i < 40; i++) pebbles.push([r() * w, sandTop + 20 * u + r() * (h - sandTop - 30 * u), (3 + r() * 7) * u]);

    // seabed layer, drawn once
    var margin = Math.round(w * 0.05);
    this.margin = margin;
    var bed = this.bed = canvasOf(w + margin * 2, h), b = bed.getContext('2d');
    b.translate(margin, 0);
    var light = blend(pal.rock, 0xffffff, 0.12);
    rocks.forEach(function (rk) {
      var g = b.createLinearGradient(0, rk.top, 0, sandTop + 12 * u);
      g.addColorStop(0, hex(light)); g.addColorStop(1, hex(pal.rock));
      b.fillStyle = g; b.fill(rk.p);
    });
    if (pal.corals) corals.forEach(function (co) {
      var col = pal.coral[co[2] % pal.coral.length];
      b.strokeStyle = hex(col); b.lineCap = 'round';
      (function branch(x, y, ang, len, wd, depth) {
        if (!depth || len < 4) return;
        var a = ang * Math.PI / 180, nx = x + Math.cos(a) * len, ny = y + Math.sin(a) * len;
        b.lineWidth = wd; b.beginPath(); b.moveTo(x, y); b.lineTo(nx, ny); b.stroke();
        branch(nx, ny, ang - 24, len * 0.68, wd * 0.72, depth - 1);
        branch(nx, ny, ang + 22, len * 0.64, wd * 0.72, depth - 1);
      })(co[0], h * 0.845, -90, co[1], 9 * u, 4);
      if (pal.glow) {
        var gg = b.createRadialGradient(co[0], h * 0.845 - co[1] * 0.6, 0, co[0], h * 0.845 - co[1] * 0.6, co[1] * 1.2);
        gg.addColorStop(0, withAlpha(col, 0.25)); gg.addColorStop(1, withAlpha(col, 0));
        b.fillStyle = gg; b.fillRect(co[0] - co[1] * 1.2, h * 0.845 - co[1] * 1.8, co[1] * 2.4, co[1] * 2.4);
      }
    });
    var sg = b.createLinearGradient(0, sandTop - 30 * u, 0, h);
    sg.addColorStop(0, hex(pal.sandTop)); sg.addColorStop(1, hex(pal.sandBottom));
    b.fillStyle = sg; b.fill(sand);
    b.fillStyle = withAlpha(blend(pal.sandBottom, 0, 0.12), 0.55);
    pebbles.forEach(function (pb) { b.beginPath(); b.ellipse(pb[0], pb[1], pb[2] * 1.4, pb[2], 0, 0, Math.PI * 2); b.fill(); });

    // fish bodies, drawn once per species
    this.sprites = [];
    for (var sp = 0; sp < 6; sp++) {
      var px = Math.max(24, SIZE[sp] * u * 1.3) * (root.devicePixelRatio > 1 ? 1 : 1);
      var cv = canvasOf(px * 1.05, px * SPRITE_H[sp]), cx = cv.getContext('2d');
      cx.translate(px * 0.5, cv.height / 2); cx.scale(px, px);
      drawBody(cx, sp, pal.glow);
      this.sprites.push(cv);
    }
  };

  Renderer.prototype.draw = function (c, sim) {
    var w = sim.width, h = sim.height;
    if (!w) return;
    this.layout(w, h, sim.theme);
    var pal = this.pal, u = sim.unit, t = sim.time, night = 1 - sim.daylight, i;
    var par = (this.offset - 0.5) * w * 0.05;
    var water = c.createLinearGradient(0, 0, 0, h);
    water.addColorStop(0, hex(pal.waterTop)); water.addColorStop(1, hex(pal.waterBottom));
    c.fillStyle = water; c.fillRect(0, 0, w, h);
    c.save(); c.translate(-par * 0.4, 0); c.fillStyle = withAlpha(pal.far, 0.59); c.fill(this.far); c.restore();

    if (this.rays && sim.daylight > 0.15) {
      var rg = c.createLinearGradient(0, 0, 0, h * 0.85);
      rg.addColorStop(0, rgba(pal.ray)); rg.addColorStop(1, withAlpha(pal.ray, 0));
      c.fillStyle = rg;
      for (i = 0; i < 5; i++) {
        var sway = Math.sin(t * 0.25 + i * 1.7) * w * 0.04, x0 = w * (0.08 + i * 0.21) + sway - par * 0.6, top = w * 0.05, spread = w * 0.16;
        c.globalAlpha = Math.max(0, (0.35 + 0.25 * Math.sin(t * 0.6 + i * 2.3)) * sim.daylight);
        c.beginPath(); c.moveTo(x0, 0); c.lineTo(x0 + top, 0); c.lineTo(x0 + top + spread + sway, h * 0.85); c.lineTo(x0 - spread * 0.4 + sway, h * 0.85); c.closePath(); c.fill();
      }
      c.globalAlpha = 1;
    }
    var self = this;
    this.plants.forEach(function (pl) { if (!pl[4]) self.plant(c, pl, t, u, h, par * 0.7, false); });
    c.drawImage(this.bed, -this.margin - par * 0.85, 0);
    for (i = 0; i < sim.fish.length; i++) this.fish(c, sim.fish[i], sim, par);

    // food
    sim.flakes.forEach(function (k) {
      c.save(); c.translate(k.x, k.y); c.rotate(k.phase);
      c.fillStyle = '#8a4a1c'; c.fillRect(-6.5 * u, -4 * u, 13 * u, 8 * u);
      c.fillStyle = '#f2b45a'; c.fillRect(-5.5 * u, -3 * u, 11 * u, 6 * u);
      c.restore();
    });
    // bubbles
    sim.bubbles.forEach(function (b) {
      c.beginPath(); c.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      c.fillStyle = 'rgba(255,255,255,0.2)'; c.fill();
      c.lineWidth = Math.max(1, b.r * 0.18); c.strokeStyle = 'rgba(255,255,255,0.6)'; c.stroke();
      c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(b.x - b.r * 0.35, b.y - b.r * 0.35, b.r * 0.22, 0, Math.PI * 2); c.fill();
    });
    c.fillStyle = '#3a3f46';
    roundRect(c, sim.bubblerX() - 14 * u, sim.sandTop() - 10 * u, 28 * u, 14 * u, 5 * u); c.fill();
    this.plants.forEach(function (pl) { if (pl[4]) self.plant(c, pl, t, u, h, par * 1.2, true); });

    // surface shimmer
    c.lineWidth = 2.2 * u;
    for (i = 0; i < 3; i++) {
      var y0 = sim.surface() * (0.35 + i * 0.28);
      c.beginPath(); c.moveTo(0, y0);
      for (var x = 0; x <= w; x += Math.max(8, w / 40)) c.lineTo(x, y0 + Math.sin(x * 0.012 + t * (1.2 + i * 0.4)) * 5 * u);
      c.strokeStyle = 'rgba(255,255,255,' + (0.235 * (1 - night * 0.7)).toFixed(3) + ')'; c.stroke();
    }
    if (night > 0.01 && !pal.glow) { c.fillStyle = 'rgba(2,6,22,' + (night * 0.59).toFixed(3) + ')'; c.fillRect(0, 0, w, h); }
    var vg = c.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.4)');
    c.fillStyle = vg; c.fillRect(0, 0, w, h);
  };

  function roundRect(c, x, y, w, h, r) {
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }

  Renderer.prototype.plant = function (c, pl, t, u, h, par, front) {
    var pal = this.pal, x = pl[0] - par, height = pl[1] * (front ? 1.15 : 1), phase = pl[2], width = pl[3] * (front ? 1.3 : 1);
    var base = h * 0.86, px = x, py = base;
    c.lineCap = 'round';
    for (var s = 1; s <= 10; s++) {
      var k = s / 10, bend = Math.sin(t * 0.9 + phase + k * 2.2) * 34 * u * k + Math.sin(t * 0.35 + phase) * 10 * u * k;
      var nx = x + bend, ny = base - height * k;
      c.lineWidth = width * (1.1 - k * 0.75);
      c.strokeStyle = hex(front ? pal.plantDark : (s % 2 === 0 ? pal.plant : blend(pal.plant, pal.plantDark, 0.3)));
      c.beginPath(); c.moveTo(px, py); c.lineTo(nx, ny);
      if (this.ctheme === 'planted' && s % 2 === 0 && s < 10) { var side = s % 4 === 0 ? 1 : -1; c.moveTo(nx, ny); c.lineTo(nx + side * width * 2.2, ny - width * 1.2); }
      c.stroke();
      px = nx; py = ny;
    }
  };

  Renderer.prototype.fish = function (c, f, sim, par) {
    var pal = this.pal, x = f.x - par * (0.5 + f.z * 0.6), haze = (1 - f.z) * 0.9;
    if (f.species === JELLY) return this.jellyfish(c, f, x, haze, blend(pal.waterTop, pal.waterBottom, f.y / Math.max(1, sim.height)), pal.glow);
    var S = shapes(), alpha = 1 - haze * 0.6;
    c.save();
    c.translate(x, f.y);
    var tilt = Math.max(-16, Math.min(16, Math.atan2(f.vy, Math.abs(f.vx) + f.speed * 0.5) * 180 / Math.PI * 0.6));
    var flip = Math.abs(f.facing) < 0.08 ? 0.08 * (f.facing < 0 ? -1 : 1) : f.facing;
    c.rotate(tilt * Math.sign(flip) * Math.PI / 180);
    c.scale(flip, 1);
    var wag = Math.sin(f.tail) * 18 * Math.PI / 180;
    c.save();
    c.scale(f.size, f.size);
    c.globalAlpha = alpha;
    if (f.species === NEON && pal.glow) {
      var g = c.createRadialGradient(0, -0.01, 0, 0, -0.01, 0.5);
      g.addColorStop(0, 'rgba(77,252,255,0.33)'); g.addColorStop(1, 'rgba(77,252,255,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, -0.01, 0.5, 0, Math.PI * 2); c.fill();
    }
    var tails = { 0: ['#ff7a1a', '#1a1a1a', S.tail, 1], 1: ['#ffd21f', '#1a1a1a', S.tail, 1], 2: ['#f5c400', null, S.tail, 1], 3: ['rgba(201,216,224,0.53)', null, S.tail, 1], 4: ['rgba(217,221,227,0.6)', null, S.tail, 0.6], 5: ['rgba(255,154,58,0.73)', null, S.fan, 0.7] };
    var tl = tails[f.species];
    c.save(); c.translate(-0.34, 0); c.rotate(wag * tl[3]); c.translate(0.34, 0);
    c.fillStyle = tl[0]; c.fill(tl[2]);
    if (tl[1]) { c.lineWidth = 0.02; c.strokeStyle = tl[1]; c.stroke(tl[2]); }
    c.restore();
    c.restore();
    var hh = SPRITE_H[f.species] / 2;
    c.globalAlpha = alpha;
    c.drawImage(this.sprites[f.species], -0.5 * f.size, -hh * f.size, 1.05 * f.size, hh * 2 * f.size);
    c.globalAlpha = 1;
    c.restore();
  };

  Renderer.prototype.jellyfish = function (c, f, x, haze, waterAt, glow) {
    var s = f.size, pulse = Math.sin(f.pulse), bell = glow ? 0xb07bff : 0xe7a6ff, i;
    c.save(); c.translate(x, f.y);
    var bw = s * (0.42 - pulse * 0.06), bh = s * (0.32 + pulse * 0.05);
    if (glow) {
      var g = c.createRadialGradient(0, 0, 0, 0, 0, s);
      g.addColorStop(0, withAlpha(bell, 0.31)); g.addColorStop(1, withAlpha(bell, 0));
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, s, 0, Math.PI * 2); c.fill();
    }
    c.lineWidth = Math.max(1, s * 0.018); c.lineCap = 'round'; c.strokeStyle = withAlpha(bell, 0.6);
    for (i = 0; i < 6; i++) {
      var tx = -bw * 0.8 + bw * 1.6 * i / 5, wave = Math.sin(f.pulse * 1.3 + i) * s * 0.12;
      c.beginPath(); c.moveTo(tx, bh * 0.1); c.bezierCurveTo(tx + wave, s * 0.45, tx - wave, s * 0.75, tx + wave * 0.5, s * (0.95 + 0.1 * (i % 2))); c.stroke();
    }
    var bg = c.createLinearGradient(0, -bh, 0, bh * 0.35);
    bg.addColorStop(0, withAlpha(bell, 0.87)); bg.addColorStop(1, withAlpha(bell, 0.4));
    c.fillStyle = bg;
    c.beginPath(); c.ellipse(0, -bh * 0.325, bw, bh * 0.675, 0, Math.PI, 0); c.closePath(); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.33)'; c.beginPath(); c.ellipse(-bw * 0.2, -bh * 0.62, bw * 0.3, bh * 0.18, 0, 0, Math.PI * 2); c.fill();
    if (haze > 0.02) { c.fillStyle = withAlpha(waterAt, haze * 0.59); c.beginPath(); c.ellipse(0, -bh * 0.325, bw, bh * 0.675, 0, Math.PI, 0); c.closePath(); c.fill(); }
    c.restore();
  };

  // ------------------------------------------------------------------ public API

  function create(canvas, opts) {
    opts = opts || {};
    var sim = new Sim(opts.seed || (Date.now() & 0x7fffffff));
    var ren = new Renderer();
    var ctx = canvas.getContext('2d');
    var o = { theme: 'reef', fish: 14, bubbles: true, rays: true, dayNight: true, fps: 30, feed: true };
    var reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)');
    var raf = 0, last = 0, acc = 0, running = false, dpr = 1;

    function apply() {
      sim.setTheme(o.theme, o.fish);
      sim.bubblesOn = !!o.bubbles;
      ren.rays = !!o.rays && !(reduce && reduce.matches);
      if (o.dayNight) { var d = new Date(); sim.daylight = daylightAt(d.getHours() + d.getMinutes() / 60); } else sim.daylight = 1;
    }
    function size() {
      dpr = Math.min(root.devicePixelRatio || 1, 2);
      var w = canvas.clientWidth || 360, h = canvas.clientHeight || 640;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
      sim.resize(w, h);
    }
    function frame(now) {
      raf = 0;
      if (!running) return;
      var dt = last ? (now - last) / 1000 : 0;
      last = now;
      acc += dt;
      var step = 1 / o.fps;
      if (acc >= step - 0.002) {
        sim.update(Math.min(acc, 0.05) * (reduce && reduce.matches ? 0.5 : 1));
        acc = 0;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ren.draw(ctx, sim);
      }
      raf = root.requestAnimationFrame(frame);
    }
    function start() { if (running) return; running = true; last = 0; raf = root.requestAnimationFrame(frame); }
    function stop() { running = false; if (raf) root.cancelAnimationFrame(raf); raf = 0; }

    canvas.addEventListener('pointerdown', function (e) {
      if (!o.feed) return;
      var r = canvas.getBoundingClientRect();
      sim.feed(e.clientX - r.left, e.clientY - r.top);
    });
    root.addEventListener('resize', size);
    document.addEventListener('visibilitychange', function () { if (document.hidden) stop(); else start(); });
    setInterval(apply, 60000); // day and night follow the clock

    var api = {
      set: function (p) { for (var k in p) if (Object.prototype.hasOwnProperty.call(p, k)) o[k] = p[k]; apply(); },
      feed: function (x, y) { sim.feed(x, y); },
      start: start, stop: stop, sim: sim,
      parallax: function (v) { ren.offset = Math.max(0, Math.min(1, v)); },
    };
    api.set(opts);
    size();
    apply();
    if (!document.hidden) start();
    return api;
  }

  root.LiveAquarium = { create: create, THEMES: ['reef', 'deep', 'planted', 'night'], THEME_NAMES: ['Tropical reef', 'Deep blue', 'Planted freshwater', 'Night glow'], daylightAt: daylightAt };
})(typeof window !== 'undefined' ? window : this);
