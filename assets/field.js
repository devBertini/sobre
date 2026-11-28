// The signal field: tens of thousands of particles on the GPU (WebGL2) that form the name, each project's
// measured number and the avatar, flying between them as the page scrolls and swirling away from the pointer.
// Stateless particles: every position is computed in the vertex shader from target textures, time and the
// pointer, so the CPU does no per-particle work. The frame budget picks the quality tier and lowers it before a
// frame is missed. Query flags (development): ?still (frozen frame), ?bench=<seconds>, ?tier=<n>, ?nogl.
(() => {
  'use strict';
  const Q = new URLSearchParams(location.search);
  const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STILL0 = Q.has('still') || REDUCED;
  let paused = false, pausedAt = 0;
  const isStill = () => STILL0 || paused;
  const BENCH = Number(Q.get('bench') || 0);
  const cv = document.getElementById('field');
  const root = document.documentElement;
  const TW = 256, MAXN = 65536, ROWS = MAXN / TW;
  const TIERS = [
    // n particles, s render scale, px cap on canvas pixels, g glow particles on/off
    { n: 65536, s: 1, px: 8.3e6, g: 1 }, { n: 45056, s: 1, px: 6e6, g: 1 }, { n: 30720, s: .85, px: 3.7e6, g: 1 },
    { n: 18432, s: .75, px: 2.1e6, g: 0 }, { n: 10240, s: .6, px: 1.2e6, g: 0 }, { n: 5120, s: .5, px: 6e5, g: 0 },
  ];
  const coarse = matchMedia('(pointer: coarse)').matches;
  const small = Math.min(innerWidth, innerHeight) < 600;
  let tier = Q.has('tier') ? Number(Q.get('tier')) : (coarse || small ? 2 : 0);

  const gl = Q.has('nogl') ? null : cv.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance', depth: false, stencil: false });
  if (!gl) return fallback2d();
  root.classList.add('gl');

  // ---------- shaders ----------
  const VS = `#version 300 es
  precision highp float;
  uniform sampler2D uT;
  uniform vec2 uRes; uniform float uDpr, uTime, uMix, uScroll, uSize, uN;
  uniform vec3 uOffA, uOffB;            // page offset xy, z = 1 for viewport-fixed shapes
  uniform float uShA, uShB, uDenA, uDenB, uWA, uWB;
  uniform vec3 uC1A, uC2A, uC1B, uC2B;
  uniform vec2 uMouse; uniform float uMouseOn, uIntro, uGlow;
  out vec3 vCol; out float vA;
  float h(float n){ return fract(sin(n*12.9898)*43758.5453); }
  vec4 tgt(float sh, int id){ return texelFetch(uT, ivec2(id % ${TW}, id / ${TW} + int(sh)*${ROWS}), 0); }
  vec3 unpack(float c){ return vec3(floor(c/65536.), mod(floor(c/256.),256.), mod(c,256.)) / 255.; }
  void main(){
    int id = gl_VertexID; float f = float(id);
    float r1 = h(f), r2 = h(f+7.13), r3 = h(f+3.71), r4 = h(f+11.3);
    vec4 ta = tgt(uShA, id), tb = tgt(uShB, id);
    vec2 a = ta.xy + uOffA.xy - vec2(0., uScroll*(1.-uOffA.z));
    vec2 b = tb.xy + uOffB.xy - vec2(0., uScroll*(1.-uOffB.z));
    // the viewport-fixed nebula drifts slowly
    a += uOffA.z * vec2(sin(uTime*.11 + r1*6.28), cos(uTime*.09 + r2*6.28)) * 18.;
    b += uOffB.z * vec2(sin(uTime*.11 + r1*6.28), cos(uTime*.09 + r2*6.28)) * 18.;
    // a shape scrolled far away starts its flight from just past the screen edge, so the flight is seen
    a.y = clamp(a.y, -.35*uRes.y, 1.35*uRes.y); b.y = clamp(b.y, -.35*uRes.y, 1.35*uRes.y);
    float d = clamp(uMix*1.7 - r1*.7, 0., 1.); d = d*d*(3.-2.*d);
    vec2 p = mix(a, b, d);
    float loose = step(.66, r4) * step(r4, .7);
    p += loose * vec2(cos(r1*40.), sin(r1*40.)) * (3. + 11.*r2);
    float arc = sin(d*3.14159);
    p += vec2(cos(r2*6.2832), sin(r2*6.2832)) * arc * (50. + 260.*r3*r3);
    // ambient dust: one particle in five never joins a shape
    float amb = step(.8, r4);
    vec2 fld = vec2(h(f+5.)*uRes.x, h(f+9.)*uRes.y) + vec2(sin(uTime*.05+r1*6.28), cos(uTime*.04+r2*6.28))*80.;
    fld = mod(fld + vec2(0., -uScroll*.15*(.3+r3)), uRes);
    p = mix(p, fld, amb);
    // breathing
    float t = uTime*(.3+.45*r3);
    p += vec2(sin(t + r1*40.), cos(t*1.3 + r2*40.)) * mix(.35 + .9*r3, 2.5 + 3.*r3, amb);
    // intro: the name assembles from a wide ring
    vec2 ring = uRes*.5 + vec2(cos(r1*6.2832), sin(r1*6.2832)) * (max(uRes.x,uRes.y)*.75) * (.6+.6*r2);
    p = mix(p, ring, (1.-amb) * pow(clamp(uIntro*1.4 - r3*.4, 0., 1.), 1.) * 1.);
    // pointer: push out and swirl
    vec2 dm = p - uMouse; float dd = dot(dm, dm);
    float R = mix(80., 160., r3);
    float k = exp(-dd/(R*R)) * uMouseOn;
    vec2 nrm = dm / (sqrt(dd) + .001);
    p += nrm * k * (60. + 90.*r2) + vec2(-nrm.y, nrm.x) * k * 46.;
    // colour: palette pair per shape, or the image's own colour when packed
    vec3 cA = ta.z > 0. ? unpack(ta.z) : mix(uC1A, uC2A, clamp(ta.x / max(uWA, 1.) + (r2 - .5) * .35, 0., 1.));
    vec3 cB = tb.z > 0. ? unpack(tb.z) : mix(uC1B, uC2B, clamp(tb.x / max(uWB, 1.) + (r2 - .5) * .35, 0., 1.));
    float img = step(1.2, mix(ta.w, tb.w, d));
    vec3 col = mix(cA, cB, d);
    float inner = min(1., mix(ta.w, tb.w, d));
    float near = step(.975, r3);
    vec3 dust = mix(mix(vec3(.45,.55,1.), vec3(.6,.48,1.), r2) * .8, vec3(.75,.95,1.), near);
    col = mix(col, dust, amb);
    float depth = .6 + .8 * r3 * r3;                         // bigger particles read nearer and brighter
    float bright = mix(.75, 1.4, inner) * mix(depth, 1.5, img) * (1. + 1.8*k + .7*arc);
    vCol = col * bright;
    float den = mix(uDenA, uDenB, d);
    float glow = step(.7, r4) * (1. - amb) * uGlow * (1. - img);
    vA = mix(mix((.5 + .5*r1) * den, .2 * den, glow), mix(.08 + .06*r1, .26, near), amb);
    vec2 clip = p / uRes * 2. - 1.; clip.y = -clip.y;
    gl_Position = vec4(clip, 0., 1.);
    float sz = mix(mix(mix(.6 + 1.4*r3*r3, .95 + .3*r3, img), 5.5 + 3.*r3, glow), mix(.3 + .3*r3, 1.1, near), amb);
    gl_PointSize = max(1., uSize * uDpr * sz * (1. + k*.9 + arc*.6));
  }`;
  const FS = `#version 300 es
  precision mediump float; in vec3 vCol; in float vA; out vec4 o;
  void main(){
    vec2 q = gl_PointCoord*2.-1.; float r = dot(q,q); if (r > 1.) discard;
    float g = exp(-r*9.) + exp(-r*2.6)*.32;
    o = vec4(vCol*g*vA, g*vA);
  }`;
  function shader(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { root.classList.remove('gl'); return fallback2d(); }
  const U = {};
  for (const n of ['uT', 'uRes', 'uDpr', 'uTime', 'uMix', 'uScroll', 'uSize', 'uN', 'uOffA', 'uOffB', 'uShA', 'uShB', 'uDenA', 'uDenB', 'uC1A', 'uC2A', 'uC1B', 'uC2B', 'uMouse', 'uMouseOn', 'uIntro', 'uGlow', 'uWA', 'uWB']) U[n] = gl.getUniformLocation(prog, n);
  const vao = gl.createVertexArray();
  const tex = gl.createTexture();

  // ---------- shapes ----------
  const els = [...document.querySelectorAll('[data-shape]')];
  const S = els.length + 1, FREE = els.length;
  const data = new Float32Array(TW * ROWS * S * 4);
  const offs = [], cols = [], dens = [], areas = [], widths = [];
  const hex = c => { c = c.trim(); return [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255]; };
  const rng = seed => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const imgCache = new Map();
  function loadImage(src) {
    if (!imgCache.has(src)) imgCache.set(src, new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; }));
    return imgCache.get(src);
  }
  const canvasOf = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

  async function rasterize() {
    const rnd = rng(1234567);
    const N = TIERS[tier].n;
    for (let si = 0; si < els.length; si++) {
      const el = els[si];
      const r0 = el.getBoundingClientRect();
      const ox = r0.left, oy = r0.top + scrollY;
      const pts = []; // x, y, packed colour, inner
      let step = 1;
      if (el.hasAttribute('data-image')) {
        const img = await loadImage(el.currentSrc || el.src);
        if (img) {
          const G = 32, bw = r0.width / G, bh = r0.height / G;
          const c = canvasOf(G, G), x = c.getContext('2d');
          x.imageSmoothingEnabled = false; x.drawImage(img, 0, 0, G, G);
          const px = x.getImageData(0, 0, G, G).data;
          for (let y = 0; y < G; y++) for (let X = 0; X < G; X++) {
            const o = (y * G + X) * 4; if (px[o + 3] < 128) continue;
            const lift = v => Math.min(255, Math.round(v * 1.15 + 14)); // light, not paint: lift the darkest pixels a little
            let R = px[o], Gc = px[o + 1], B = px[o + 2];
            const luma = .3 * R + .59 * Gc + .11 * B;
            if (luma < 70) { const k = 70 / Math.max(luma, 14); R = Math.min(255, R * k + 10); Gc = Math.min(255, Gc * k + 10); B = Math.min(255, B * k + 14); } // dark pixels lifted in their own hue
            const col = (lift(R) * 65536 + lift(Gc) * 256 + lift(B)) || 1;
            for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) pts.push(X * bw + bw * (.14 + .24 * i), y * bh + bh * (.14 + .24 * j), col, 1.5);
          }
          step = bw * .3;
        }
      } else {
        const parts = el.children.length ? [...el.children] : [el];
        for (const part of parts) {
          const r = part.getBoundingClientRect(); const cs = getComputedStyle(part);
          const W = Math.ceil(r.width) + 8, H = Math.ceil(r.height) + 8;
          if (W < 9 || H < 9) continue;
          const c = canvasOf(W, H), x = c.getContext('2d', { willReadFrequently: true });
          x.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
          if ('letterSpacing' in x) x.letterSpacing = cs.letterSpacing;
          x.textBaseline = 'alphabetic'; x.fillStyle = '#fff';
          const text = part.textContent.trim();
          const m = x.measureText(text);
          const lh = parseFloat(cs.lineHeight) || r.height;
          const base = 4 + (r.height - lh) / 2 + lh / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
          const lx = cs.textAlign === 'right' || cs.textAlign === 'end' ? 4 + r.width - m.width : 4;
          x.fillText(text, lx, base);
          const px = x.getImageData(0, 0, W, H).data;
          step = Math.max(1, Math.round(Math.sqrt(W * H / 160000)));
          const A = (X, Y) => (X < 0 || Y < 0 || X >= W || Y >= H) ? 0 : px[(Y * W + X) * 4 + 3];
          const e = Math.max(2, Math.round(parseFloat(cs.fontSize) * .045));
          for (let y = 0; y < H; y += step) for (let X = 0; X < W; X += step) {
            if (A(X, y) < 140) continue;
            const inner = (A(X - e, y) > 140 && A(X + e, y) > 140 && A(X, y - e) > 140 && A(X, y + e) > 140) ? 1 : .35;
            pts.push(r.left - ox + X - 4, r.top - r0.top + y - 4, 0, inner);
          }
        }
      }
      const base = si * MAXN * 4;
      const count = pts.length / 4;
      if (!count) { for (let i = 0; i < MAXN; i++) { data[base + i * 4] = rnd() * r0.width; data[base + i * 4 + 1] = rnd() * r0.height; data[base + i * 4 + 2] = 0; data[base + i * 4 + 3] = .5; } }
      else for (let i = 0; i < MAXN; i++) {
        const k = Math.floor(rnd() * count) * 4;
        data[base + i * 4] = pts[k] + (rnd() - .5) * step * 1.4;
        data[base + i * 4 + 1] = pts[k + 1] + (rnd() - .5) * step * 1.4;
        data[base + i * 4 + 2] = pts[k + 2];
        data[base + i * 4 + 3] = pts[k + 3];
      }
      // density: keep the formed shape from saturating into a white slab
      areas[si] = el.hasAttribute('data-image') ? r0.width * r0.height * .25 : Math.max(1, count * step * step);
      widths[si] = r0.width;
      offs[si] = [ox, oy, 0];
      const cc = (el.dataset.colors || '#5ee7ff,#ff5ccf').split(',');
      cols[si] = [hex(cc[0]), hex(cc[1] || cc[0])];
    }
    // free field (between shapes, behind reading text): a dim nebula of clustered dust over the viewport
    const fb = FREE * MAXN * 4, vw = cv.clientWidth, vh = cv.clientHeight;
    const neb = (x, y) => .5 + .25 * Math.sin(x * 4.1 + 1.3) * Math.cos(y * 3.3 - .7) + .25 * Math.sin((x + y) * 7.7 + 2.1);
    for (let i = 0; i < MAXN; i++) {
      let u, v, tries = 0;
      do { u = rnd(); v = rnd(); tries++; } while (rnd() > neb(u, v) ** 3 && tries < 12);
      data[fb + i * 4] = u * vw; data[fb + i * 4 + 1] = v * vh; data[fb + i * 4 + 2] = 0; data[fb + i * 4 + 3] = .15 + .3 * neb(u, v);
    }
    offs[FREE] = [0, 0, 1]; widths[FREE] = vw; cols[FREE] = [hex('#5ee7ff'), hex('#9b7bff')];
    areas[FREE] = vw * 90 / 2.2 * 4;
    updateDens();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, TW, ROWS * S, 0, gl.RGBA, gl.FLOAT, data);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    ready = true;
  }

  // density: keep a formed shape from saturating into a white slab, whatever the particle count
  function updateDens() {
    const N = TIERS[tier].n;
    for (let i = 0; i < S; i++) dens[i] = i === FREE ? .13 : Math.min(1, Math.max(.03, 4 / ((N * .8) * 7 / (areas[i] || 1))));
  }
  function setTier(t) { tier = t; sizeCanvas(); updateDens(); }

  // ---------- size ----------
  let ready = false, W = 0, H = 0, dpr = 1, lastW = 0;
  function sizeCanvas() {
    W = cv.clientWidth; H = cv.clientHeight;
    dpr = Math.min(Math.min(devicePixelRatio || 1, 2) * TIERS[tier].s, Math.sqrt(TIERS[tier].px / Math.max(1, W * H)));
    cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr));
  }
  let pending = 0;
  function refresh() { clearTimeout(pending); pending = setTimeout(() => { sizeCanvas(); rasterize(); }, 140); }
  addEventListener('resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; refresh(); } else sizeCanvas(); });
  lastW = innerWidth;
  if ('ResizeObserver' in window) { let first = true; new ResizeObserver(() => { if (first) { first = false; return; } refresh(); }).observe(document.querySelector('main')); }

  // ---------- which shape is active ----------
  function pickActive() {
    let best = FREE, bd = 1e9; const mid = innerHeight * .5;
    for (let i = 0; i < els.length; i++) {
      const r = els[i].getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) continue;
      const c = (r.top + r.bottom) / 2, d = Math.abs(c - mid);
      if (d < bd && d < innerHeight * .46) { bd = d; best = i; }
    }
    return best;
  }

  // ---------- pointer (mouse, pen and finger) ----------
  const ptr = { x: -1e4, y: -1e4, tx: -1e4, ty: -1e4, on: 0, ton: 0, last: -1e9 };
  const at = (x, y) => { ptr.tx = x; ptr.ty = y; ptr.ton = 1; ptr.last = performance.now(); };
  addEventListener('pointermove', e => at(e.clientX, e.clientY), { passive: true });
  addEventListener('pointerdown', e => at(e.clientX, e.clientY), { passive: true });
  addEventListener('touchmove', e => { const t = e.touches[0]; if (t) at(t.clientX, t.clientY); }, { passive: true });
  addEventListener('touchstart', e => { const t = e.touches[0]; if (t) at(t.clientX, t.clientY); }, { passive: true });
  document.addEventListener('pointerleave', () => { ptr.ton = 0; });

  // ---------- frame loop ----------
  let from = FREE, cur = FREE, mixT = 1, mixStart = 0, t0 = performance.now(), last = t0, frames = 0, running = true;
  const budget = []; const bench = []; let benchStart = 0, budgetMs = 0, misses = 0, stopped = false;
  function stop() {
    stopped = true; if (!BENCH) running = false; root.classList.remove('gl');
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); cv.style.display = 'none';
  }
  const introStart = performance.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !running && !stopped) { running = true; last = performance.now(); requestAnimationFrame(frame); } });

  function frame(now) {
    if (document.hidden) { running = false; return; }
    const dt = now - last; last = now; frames++;
    if (BENCH) {
      if (!benchStart && now - t0 > 2500) benchStart = now;
      if (benchStart) {
        bench.push(dt);
        const p = (now - benchStart) / (BENCH * 1000), max = document.documentElement.scrollHeight - innerHeight;
        scrollTo(0, max * (p < .5 ? p * 2 : 2 - p * 2));
        if (p >= 1) { finishBench(); return; }
      }
    }
    // frame budget: lower the tier when the 90th percentile misses 60 fps; far misses skip tiers; when the
    // lowest tier still misses, the effect stops and the page stays as plain text on its sky
    if (!isStill() && ready && !stopped && frames > 20 && dt < 1000) {
      budget.push(dt); budgetMs += dt;
      if (budget.length >= 30 || budgetMs > 600) {
        const s = budget.slice().sort((a, b) => a - b), p90 = s[Math.floor(s.length * .9)]; budget.length = 0; budgetMs = 0;
        if (p90 > 19) {
          if (tier < TIERS.length - 1) setTier(Math.min(TIERS.length - 1, tier + (p90 > 40 ? 2 : 1)));
          else if (p90 > 24 && ++misses >= 2) { stop(); if (!BENCH) return; }
        }
      }
    }
    if (ready && !stopped) draw(now);
    requestAnimationFrame(frame);
  }

  function draw(now) {
    const time = STILL0 ? 6 : paused ? pausedAt : (now - t0) / 1000;
    const act = pickActive();
    if (act !== cur) { from = mixT >= .999 ? cur : from; cur = act; mixT = 0; mixStart = now; }
    mixT = isStill() ? 1 : Math.min(1, (now - mixStart) / 1500);
    for (let i = 0; i < els.length; i++) els[i].classList.toggle('formed', i === cur && mixT > .55);
    const intro = isStill() ? 0 : Math.max(0, 1 - (now - introStart) / 1900);
    // a ghost pointer wanders over the name while nobody touches (phones see the field move too); it never
    // touches a project number, so a formed number is never broken by a pointer nobody moved
    if (!isStill() && now - ptr.last > 2600) {
      if (cur === 0) {
        const g = time * .45, r = els[0].getBoundingClientRect();
        ptr.tx = r.left + r.width * (.5 + .45 * Math.sin(g)); ptr.ty = r.top + r.height * (.5 + .4 * Math.sin(g * 1.7));
        ptr.ton = .75;
      } else ptr.ton = 0;
    }
    ptr.x += (ptr.tx - ptr.x) * .16; ptr.y += (ptr.ty - ptr.y) * .16; ptr.on += (ptr.ton - ptr.on) * .07;
    if (ptr.x < -1e3) { ptr.x = ptr.tx; ptr.y = ptr.ty; }

    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(prog); gl.bindVertexArray(vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(U.uT, 0);
    gl.uniform2f(U.uRes, W, H); gl.uniform1f(U.uDpr, dpr); gl.uniform1f(U.uTime, time);
    gl.uniform1f(U.uMix, mixT); gl.uniform1f(U.uScroll, scrollY); gl.uniform1f(U.uIntro, intro);
    gl.uniform1f(U.uSize, W < 600 ? 2.5 : 2.6); gl.uniform1f(U.uWA, widths[from]); gl.uniform1f(U.uWB, widths[cur]); gl.uniform1f(U.uGlow, TIERS[tier].g);
    gl.uniform1f(U.uShA, from); gl.uniform1f(U.uShB, cur);
    gl.uniform3fv(U.uOffA, offs[from]); gl.uniform3fv(U.uOffB, offs[cur]);
    gl.uniform1f(U.uDenA, dens[from]); gl.uniform1f(U.uDenB, dens[cur]);
    gl.uniform3fv(U.uC1A, cols[from][0]); gl.uniform3fv(U.uC2A, cols[from][1]);
    gl.uniform3fv(U.uC1B, cols[cur][0]); gl.uniform3fv(U.uC2B, cols[cur][1]);
    gl.uniform2f(U.uMouse, ptr.x, ptr.y); gl.uniform1f(U.uMouseOn, isStill() ? 0 : ptr.on);
    gl.drawArrays(gl.POINTS, 0, TIERS[tier].n);
  }

  function finishBench() {
    const s = bench.slice().sort((a, b) => a - b), q = p => +s[Math.min(s.length - 1, Math.floor(s.length * p))].toFixed(2);
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    window.__benchResult = { frames: s.length, avg: +(s.reduce((a, b) => a + b, 0) / s.length).toFixed(2), p50: q(.5), p95: q(.95), p99: q(.99), worst: +s[s.length - 1].toFixed(2), over: s.filter(x => x > 17.5).length, tier: stopped ? 'stopped' : tier, scale: +dpr.toFixed(2), particles: stopped ? 0 : TIERS[tier].n, gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?' };
  }

  window.__field = { refresh, pause(on) { if (on && !paused) pausedAt = (performance.now() - t0) / 1000; paused = !!on; if (!on) t0 = performance.now() - pausedAt * 1000; } };
  Object.defineProperty(window, '__tier', { get: () => tier });
  sizeCanvas();
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => { rasterize().then(() => { cur = from = pickActive(); mixT = 1; }); });
  gl.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); root.classList.remove('gl'); running = false; });
  requestAnimationFrame(frame);

  // ---------- no WebGL2: a light Canvas2D star drift, text stays as text ----------
  function fallback2d() {
    const x = cv.getContext('2d'); if (!x) return;
    let seed = 99; const r = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; let w, h, d;
    const stars = Array.from({ length: 180 }, () => ({ x: r(), y: r(), s: .4 + r() * 1.4, c: r() < .5 ? '#5ee7ff' : r() < .5 ? '#9b7bff' : '#ff5ccf', v: .2 + r() * .8 }));
    const size = () => { d = Math.min(devicePixelRatio || 1, 2); w = cv.clientWidth; h = cv.clientHeight; cv.width = w * d; cv.height = h * d; x.setTransform(d, 0, 0, d, 0, 0); };
    size(); addEventListener('resize', size);
    const paint = t => {
      x.clearRect(0, 0, w, h);
      for (const s of stars) { const yy = ((s.y * h - scrollY * .1 * s.v) % h + h) % h; x.globalAlpha = .35 + .35 * Math.sin(t / 900 + s.x * 20); x.fillStyle = s.c; x.beginPath(); x.arc(s.x * w, yy, s.s, 0, 6.2832); x.fill(); }
      if (!isStill() && !document.hidden) requestAnimationFrame(paint);
    };
    requestAnimationFrame(paint);
    if (isStill()) paint(0);
    if (BENCH) { const b = []; let l = performance.now(), st = 0, n = 0; const tick = now => { n++; const dt = now - l; l = now; if (n > 30) { if (!st) st = now; b.push(dt); const p = (now - st) / (BENCH * 1000); const m = document.documentElement.scrollHeight - innerHeight; scrollTo(0, m * (p < .5 ? p * 2 : 2 - p * 2)); if (p >= 1) { const s = b.sort((a, c) => a - c); window.__benchResult = { frames: s.length, avg: 0, p50: s[s.length >> 1], p95: s[Math.floor(s.length * .95)], p99: s[Math.floor(s.length * .99)], worst: s[s.length - 1], over: s.filter(v => v > 17.5).length, tier: '2d', scale: 1, particles: 180, gpu: 'canvas2d' }; return; } } requestAnimationFrame(tick); }; requestAnimationFrame(tick); }
  }
})();
