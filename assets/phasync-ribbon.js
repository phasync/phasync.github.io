// phasync ribbon: an animated Möbius-style infinity mark in plain WebGL. No dependencies, no build step,
// no third-party requests. Use as <phasync-ribbon></phasync-ribbon> or call mountRibbon(element, options).

const BLUE = '#0d83ed', VIOLET = '#7f4fe5';   // the logo's colours: the defaults for color-from / color-to
const N = 360, K = 5;                // rings along the band, quads across it: N*M*2 = 4320 triangles
const A = 1, B = 0.85, H = -0.3;      // half-width, height factor and depth offset of the centerline

// ---- Tiny vector / matrix helpers. Vectors are [x,y,z]; matrices are column-major Float32Array(16), as GL wants.
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const axpy = (a, s, b) => [a[0] + s * b[0], a[1] + s * b[1], a[2] + s * b[2]];   // a + s*b
const sub = (a, b) => axpy(a, -1, b);
const unit = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// rotate v about the unit axis k by angle (Rodrigues)
const rotate = (v, k, ang) => { const c = Math.cos(ang), s = Math.sin(ang), kv = cross(k, v), d = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * d, v[1] * c + kv[1] * s + k[1] * d, v[2] * c + kv[2] * s + k[2] * d]; };
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
const rotX = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1]); };
const rotY = a => { const c = Math.cos(a), s = Math.sin(a); return new Float32Array([c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1]); };
const scaling = (x, y, z) => new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]);
const translateZ = z => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1]);
function perspective(fovY, aspect, near, far) {   // OpenGL clip space, fovY in radians
  const f = 1 / Math.tan(fovY / 2), o = new Float32Array(16);
  o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = 2 * far * near / (near - far);
  return o;
}

// ---- Colours. Any CSS colour is resolved to sRGB bytes by painting one pixel on a canvas.
let pixel;
function parseColor(css) {
  pixel ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  pixel.canvas.width = pixel.canvas.height = 1;
  pixel.fillStyle = '#000'; pixel.fillStyle = css;   // an invalid string keeps black
  pixel.clearRect(0, 0, 1, 1); pixel.fillRect(0, 0, 1, 1);
  return Array.from(pixel.getImageData(0, 0, 1, 1).data.slice(0, 3), v => v / 255);
}
const toLinear = c => (c < 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSRGB = c => (c < 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

// ---- Spring-damper: one per animated parameter. Impulses add to velocity, so clicks compound.
class Spring {
  constructor(k, c, rest = 0) { this.k = k; this.c = c; this.rest = rest; this.x = rest; this.v = 0; }
  step(dt) { this.v += (this.k * (this.rest - this.x) - this.c * this.v) * dt; this.x += this.v * dt; }
}

// ---- Cross-section profiles: closed polylines of strips, [u, v, rim] in units of band width.
// u runs across the band, v is the outward direction. Each strip has its own vertices, so walls
// get flat normals and the bowed outer face (K segments) gets smooth ones.
const BOW = 0.09;
const outer = Array.from({ length: K + 1 }, (_, i) => { const s = (i / K) * 2 - 1; return [s / 2, BOW * (1 - s * s), Math.abs(s) ** 6]; });
const PROFILES = {
  triangle: [outer, [[0.5, 0, 1], [0.2, -0.5, 0]], [[0.2, -0.5, 0], [-0.5, 0, 1]]],
  square: [outer, [[0.5, 0, 1], [0.5, -0.4, 0]], [[0.5, -0.4, 0], [-0.5, -0.4, 0]], [[-0.5, -0.4, 0], [-0.5, 0, 1]]],
};

// ---- Centerline (precomputed once). Gerono lemniscate, crossing at t=0 and t=PI:
//   x = A sin t,  y = -B sin t cos t,  z = H cos^3 t   (z puts one strand over the other at the crossing)
// The curve is resampled to N+1 points of uniform arc length. The frame is a rotation-minimising
// (Bishop) frame made by double-reflection transport (Wang et al. 2008), so it never flips at the
// crossing. Transport around the closed loop leaves an angular mismatch, which is spread linearly
// along the loop so the seam closes. The band's cross direction is w = cos(phi) n + sin(phi) b with
// phi = t + twist (one full turn over the loop), see updateMesh.
function buildCenterline() {
  const pt = t => [A * Math.sin(t), -B * Math.sin(t) * Math.cos(t), H * Math.cos(t) ** 3];
  const tan = t => unit([A * Math.cos(t), -B * Math.cos(2 * t), -3 * H * Math.cos(t) ** 2 * Math.sin(t)]);
  // dense cumulative arc length, then invert it to get parameters for uniform steps
  const D = 4000, cum = [0];
  for (let i = 1; i <= D; i++) cum.push(cum[i - 1] + Math.hypot(...sub(pt(i / D * 2 * Math.PI), pt((i - 1) / D * 2 * Math.PI))));
  const ts = [];
  for (let i = 0, j = 0; i <= N; i++) {
    const target = cum[D] * i / N;
    while (j < D - 1 && cum[j + 1] < target) j++;
    const f = (target - cum[j]) / ((cum[j + 1] - cum[j]) || 1);
    ts.push((j + f) / D * 2 * Math.PI);
  }
  const P = ts.map(pt), Tn = ts.map(tan), X = ts.map(Math.sin);
  // double-reflection transport of the first normal along the samples
  const Nn = [unit(cross([0, 0, 1], Tn[0]))];
  for (let i = 0; i < N; i++) {
    const v1 = sub(P[i + 1], P[i]), c1 = dot(v1, v1);
    const rL = axpy(Nn[i], -2 / c1 * dot(v1, Nn[i]), v1);
    const tL = axpy(Tn[i], -2 / c1 * dot(v1, Tn[i]), v1);
    const v2 = sub(Tn[i + 1], tL), c2 = dot(v2, v2);
    Nn.push(unit(axpy(rL, -2 / c2 * dot(v2, rL), v2)));
  }
  // closure: angle by which the transported normal misses the first one, about the tangent
  const mismatch = Math.atan2(dot(cross(Nn[N], Nn[0]), Tn[0]), dot(Nn[N], Nn[0]));
  const Bn = [];
  for (let i = 0; i <= N; i++) {
    Nn[i] = rotate(Nn[i], Tn[i], mismatch * i / N);
    Bn.push(cross(Tn[i], Nn[i]));
  }
  return { P, Nn, Bn, Tn, X, mismatch };
}

// Phong-style shader: gradient by x, dark navy where the surface faces away from the key light
// (inner faces), a tight specular streak and a thin bright rim at the band edges.
const VERT = `
  attribute vec3 position, normal, color; attribute float edge;
  uniform mat4 mv, proj; uniform mat3 nm;
  varying vec3 vN, vV, vC; varying float vE;
  void main() {
    vec4 p = mv * vec4(position, 1.0);
    vN = nm * normal; vV = -p.xyz; vC = color; vE = edge;
    gl_Position = proj * p;
  }`;
const FRAG = `
  #ifdef GL_FRAGMENT_PRECISION_HIGH
  precision highp float;
  #else
  precision mediump float;
  #endif
  uniform float pulse; uniform vec3 cA, cB;
  varying vec3 vN, vV, vC; varying float vE;
  void main() {
    vec3 V = normalize(vV), N = normalize(vN);
    if (dot(N, V) < 0.0) N = -N;                          // shade the side the camera sees
    vec3 L = normalize(vec3(-0.6, 0.7, 0.8)), H = normalize(L + V);
    float d = dot(N, L);
    // position along the gradient, recovered from the vertex colour; the tones follow the two end colours
    vec3 ab = cB - cA;
    float t = clamp(dot(vC - cA, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    vec3 base = mix(cA, cB, t);
    vec3 bright = mix(base, vec3(1.0), 0.25);
    vec3 navy = base * 0.3 + vec3(0.02, 0.02, 0.09);
    vec3 col = mix(navy, vC, smoothstep(-0.25, 0.65, d));
    col = mix(col, bright, smoothstep(0.55, 1.0, d) * 0.8);
    col += vec3(0.85, 0.9, 1.0) * pow(max(dot(N, H), 0.0), 70.0) * 0.7;
    col += mix(base, vec3(1.0), 0.6) * pow(abs(vE), 14.0) * 0.5 * (0.3 + max(d, 0.0));
    col += pulse * 0.35;
    gl_FragColor = vec4(col, 1.0);                         // opaque, so premultiplied alpha is trivially correct
  }`;

export function mountRibbon(element, options = {}) {
  const opt = { profile: 'triangle', twist: 2.4, bandWidth: 0.4, tilt: 0.35, speed: 0.3, idle: true, interactive: true, colorFrom: BLUE, colorTo: VIOLET, onReady: null, ...options };
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) opt.idle = false;
  const strengthScale = reduced ? 0.4 : 1;       // shorter, smaller effects
  const damp = reduced ? 1.8 : 1;

  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: true });
  if (!gl) {   // no WebGL: show the static mark instead
    element.innerHTML = '<img src="/assets/phasync-mark.png" alt="phasync" style="display:block;width:100%;height:100%;object-fit:contain">';
    queueMicrotask(() => opt.onReady && opt.onReady());
    return { impulse() {}, set() {}, destroy() { element.innerHTML = ''; } };
  }
  element.appendChild(canvas);

  // ---- GL resources (created again after a context restore). Positions and normals are dynamic;
  // vertex colour (blue->violet by centerline x) and the rim factor only change with profile or colour.
  let prog, loc, bufs, indexCount, lost = false;
  const cl = buildCenterline();
  let pos, nrm, idx, strips, ringSize, col, edgeArr, cA, cB;
  let profileName = opt.profile;

  function buildProfile(name) {      // geometry on the CPU: index list, edge factors, vertex colours
    strips = PROFILES[name] || PROFILES.triangle;
    ringSize = strips.reduce((n, st) => n + st.length, 0);
    pos = new Float32Array((N + 1) * ringSize * 3); nrm = new Float32Array(pos.length);
    edgeArr = new Float32Array((N + 1) * ringSize);
    const list = [];
    let k = 0;
    for (let i = 0; i <= N; i++) { k = 0; for (const st of strips) for (const q of st) edgeArr[i * ringSize + k++] = q[2]; }
    let base = 0;
    for (const st of strips) {
      for (let i = 0; i < N; i++) for (let j = 0; j < st.length - 1; j++) {
        const a = i * ringSize + base + j, d = (i + 1) * ringSize + base + j;
        list.push(a, d, a + 1, a + 1, d, d + 1);
      }
      base += st.length;
    }
    idx = new Uint16Array(list); indexCount = idx.length;
    paintColors();
  }
  function paintColors() {           // mix in linear light, store sRGB (the shader outputs sRGB directly)
    cA = parseColor(opt.colorFrom); cB = parseColor(opt.colorTo);
    const from = cA.map(toLinear), to = cB.map(toLinear);
    col = new Float32Array(pos.length);
    for (let i = 0; i <= N; i++) {
      const s = cl.X[i] * 0.5 + 0.5, m = s * s * (3 - 2 * s);
      const c = from.map((f, j) => toSRGB(f + (to[j] - f) * m));
      for (let k = 0; k < ringSize; k++) col.set(c, (i * ringSize + k) * 3);
    }
  }

  function initGL() {
    const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    prog = gl.createProgram();
    gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.warn('phasync-ribbon: shader link failed', gl.getProgramInfoLog(prog));
    loc = {};
    for (const n of ['position', 'normal', 'color', 'edge']) loc[n] = gl.getAttribLocation(prog, n);
    for (const n of ['mv', 'proj', 'nm', 'pulse', 'cA', 'cB']) loc[n] = gl.getUniformLocation(prog, n);
    bufs = { position: gl.createBuffer(), normal: gl.createBuffer(), color: gl.createBuffer(), edge: gl.createBuffer(), index: gl.createBuffer() };
    uploadStatic();
    gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);   // DoubleSide, opaque
    gl.clearColor(0, 0, 0, 0);
  }
  function uploadStatic() {          // after a profile or colour change
    const put = (buf, target, data, usage) => { gl.bindBuffer(target, buf); gl.bufferData(target, data, usage); };
    put(bufs.position, gl.ARRAY_BUFFER, pos, gl.DYNAMIC_DRAW);
    put(bufs.normal, gl.ARRAY_BUFFER, nrm, gl.DYNAMIC_DRAW);
    put(bufs.color, gl.ARRAY_BUFFER, col, gl.STATIC_DRAW);
    put(bufs.edge, gl.ARRAY_BUFFER, edgeArr, gl.STATIC_DRAW);
    put(bufs.index, gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  }
  buildProfile(profileName);
  initGL();

  // ---- Physics state
  const sp = {
    stretch: new Spring(90, 7), twirl: new Spring(30, 4), twist: new Spring(40, 5),
    wobA: new Spring(150, 2.2), wobB: new Spring(260, 2.8), pulse: new Spring(120, 8),
    tiltX: new Spring(40, 9), tiltY: new Spring(40, 9), width: new Spring(25, 7),
  };
  sp.width.x = sp.width.rest = opt.bandWidth;
  for (const s of Object.values(sp)) s.c *= damp;
  let pointer = { x: 0, y: 0 }, time = 0;

  const impulses = {
    stretch: k => (sp.stretch.v += 5 * k),
    squash:  k => (sp.stretch.v -= 4 * k),
    twirl:   k => (sp.twirl.v += 12 * k),
    twist:   k => (sp.twist.v += 9 * k),
    wobble:  k => { sp.wobA.v += 5 * k; sp.wobB.v -= 3.6 * k; },
    pulse:   k => (sp.pulse.v += 9 * k),
  };

  // ---- Per-frame mesh update: sweep the profile along the centerline, then recompute smooth normals.
  function updateMesh() {
    const wid = sp.width.x * (1 + 0.25 * sp.pulse.x);
    for (let i = 0; i <= N; i++) {
      const t = (i / N) * Math.PI * 2;
      const phi = t + sp.twist.x;          // band angle about the tangent: one full turn over the loop
      const w = axpy([0, 0, 0], Math.cos(phi), cl.Nn[i]).map((v, j) => v + Math.sin(phi) * cl.Bn[i][j]);
      const m = cross(cl.Tn[i], w);        // outward direction of the profile
      // jelly wobble: two standing waves along the band, displacing the centerline in z and y
      const p = cl.P[i].slice();
      p[2] += 0.22 * sp.wobA.x * Math.sin(3 * t) + 0.1 * sp.wobB.x * Math.cos(2 * t);
      p[1] += 0.12 * sp.wobB.x * Math.sin(3 * t);
      let k = i * ringSize;
      for (const st of strips) for (const q of st) {
        const u = q[0] * wid, v = q[1] * wid, o = 3 * k++;
        pos[o] = p[0] + w[0] * u + m[0] * v; pos[o + 1] = p[1] + w[1] * u + m[1] * v; pos[o + 2] = p[2] + w[2] * u + m[2] * v;
      }
    }
    // vertex normals: sum of (area-weighted) face normals of the triangles around each vertex
    nrm.fill(0);
    for (let f = 0; f < idx.length; f += 3) {
      const a = idx[f] * 3, b = idx[f + 1] * 3, c = idx[f + 2] * 3;
      const e1x = pos[b] - pos[a], e1y = pos[b + 1] - pos[a + 1], e1z = pos[b + 2] - pos[a + 2];
      const e2x = pos[c] - pos[a], e2y = pos[c + 1] - pos[a + 1], e2z = pos[c + 2] - pos[a + 2];
      const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
      for (const o of [a, b, c]) { nrm[o] += nx; nrm[o + 1] += ny; nrm[o + 2] += nz; }
    }
    for (let o = 0; o < nrm.length; o += 3) {
      const l = Math.hypot(nrm[o], nrm[o + 1], nrm[o + 2]) || 1;
      nrm[o] /= l; nrm[o + 1] /= l; nrm[o + 2] /= l;
    }
    // seam: ring 0 and ring N are the same cross-section; average their normals so there is no crease
    const e = N * ringSize * 3;
    for (let k = 0; k < ringSize * 3; k++) { const v = nrm[k] + nrm[e + k]; nrm[k] = nrm[e + k] = v; }
  }

  // ---- Camera: 16 degree vertical field of view, looking down -z from distance camZ
  let aspect = 1.5, camZ = 5;
  const FOV = 16 * Math.PI / 180;
  // Backing store = CSS size x devicePixelRatio (browser zoom included), in whole device pixels, uncapped.
  // Small marks are supersampled 2x (the canvas CSS size stays 100%, so the browser downsamples).
  let lastFrame = null;
  function resize(entry) {
    const w = element.clientWidth || 300, h = element.clientHeight || 200, dpr = devicePixelRatio || 1;
    const box = entry && entry.devicePixelContentBoxSize && entry.devicePixelContentBoxSize[0];   // exact device pixels
    const dw = box ? box.inlineSize : Math.round(w * dpr), dh = box ? box.blockSize : Math.round(h * dpr);
    const ss = w < 120 && dw * 2 <= 1024 ? 2 : 1;
    canvas.width = Math.max(1, dw * ss); canvas.height = Math.max(1, dh * ss);
    aspect = canvas.width / canvas.height;
    // distance so the mark (about 2.5 x 1.3 units, with margin for stretch) fits the box
    const th = Math.tan(FOV / 2);
    camZ = Math.max(1.55 / (th * aspect), 0.85 / th);
    if (!lost && lastFrame) render(...lastFrame);   // resizing clears the canvas: repaint now, even if the loop is paused
    kick();
  }
  // Zoom changes devicePixelRatio without changing the CSS size: watch the ratio itself, re-arming each time.
  let mq;
  const onDpr = () => { resize(); watchDpr(); };
  function watchDpr() { mq = matchMedia('(resolution: ' + (devicePixelRatio || 1) + 'dppx)'); mq.addEventListener('change', onDpr, { once: true }); }

  function render(sx, sy, sz, rx, ry) {
    lastFrame = [sx, sy, sz, rx, ry];
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(prog);
    // model = Rx * Ry * S (three's 'XYZ' Euler with z = 0); the normal matrix is R * S^-1
    const R = mul(rotX(rx), rotY(ry)), model = mul(R, scaling(sx, sy, sz));
    const nm = new Float32Array(9), sc = [sx, sy, sz];
    for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) nm[c * 3 + r] = R[c * 4 + r] / sc[c];
    gl.uniformMatrix4fv(loc.mv, false, mul(translateZ(-camZ), model));
    gl.uniformMatrix4fv(loc.proj, false, perspective(FOV, aspect, 0.1, 50));
    gl.uniformMatrix3fv(loc.nm, false, nm);
    gl.uniform1f(loc.pulse, Math.max(0, sp.pulse.x));
    gl.uniform3fv(loc.cA, cA); gl.uniform3fv(loc.cB, cB);
    for (const [n, size] of [['position', 3], ['normal', 3], ['color', 3], ['edge', 1]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bufs[n]);
      if (n === 'position') gl.bufferSubData(gl.ARRAY_BUFFER, 0, pos);
      if (n === 'normal') gl.bufferSubData(gl.ARRAY_BUFFER, 0, nrm);
      gl.enableVertexAttribArray(loc[n]); gl.vertexAttribPointer(loc[n], size, gl.FLOAT, false, 0, 0);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, bufs.index);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);   // the one draw call
  }

  // ---- Loop
  let visible = true, raf = 0, last = 0, first = true, dead = false;
  const ro = new ResizeObserver(es => resize(es[es.length - 1]));
  function frame(now) {
    raf = 0;
    if (dead || lost || !visible || document.hidden) return;
    const dt = Math.min((now - last) / 1000 || 0.016, 0.05); last = now;
    time += dt * opt.speed;
    for (let s = 0; s < 2; s++) for (const k in sp) sp[k].step(dt / 2);   // 2 substeps for stability

    // springs rest on the static / idle / pointer targets
    const idle = opt.idle ? 1 : 0;
    sp.tiltX.rest = opt.tilt + idle * 0.1 * Math.sin(time * 0.55) + pointer.y * 0.2;
    sp.tiltY.rest = idle * 0.22 * Math.sin(time * 0.37) + pointer.x * 0.3;
    const breath = 1 + idle * 0.018 * Math.sin(time * 0.9);
    sp.twist.rest = opt.twist + idle * time * 0.12;   // idle: the profile turns slowly around the band; speed 0.3 = a turn in ~3 min, speed 8 = a spinner
    sp.width.rest = opt.bandWidth;
    const sx = 1 + sp.stretch.x, sy = 1 / Math.sqrt(Math.max(0.2, sx));   // volume preserving
    updateMesh();
    render(sx * breath, sy * breath, sy * breath, sp.tiltX.x + sp.twirl.x, sp.tiltY.x);
    if (first) { first = false; opt.onReady && opt.onReady(); }
    raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf && !dead && !lost) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  try { ro.observe(element, { box: 'device-pixel-content-box' }); } catch { ro.observe(element); }   // Safari lacks the device box
  watchDpr(); resize();
  const io = new IntersectionObserver(e => { visible = e[e.length - 1].isIntersecting; kick(); });
  io.observe(element);
  const onVis = () => kick(); document.addEventListener('visibilitychange', onVis);

  // The browser may drop the GL context (too many contexts, GPU reset): stop, then rebuild on restore.
  const onLost = e => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); raf = 0; };
  const onRestored = () => { lost = false; initGL(); kick(); };
  canvas.addEventListener('webglcontextlost', onLost); canvas.addEventListener('webglcontextrestored', onRestored);

  const onMove = e => {
    const r = element.getBoundingClientRect();
    pointer = { x: ((e.clientX - r.left) / r.width - 0.5) * 2, y: ((e.clientY - r.top) / r.height - 0.5) * 2 };
  };
  const onLeave = () => (pointer = { x: 0, y: 0 });
  const onClick = () => impulses.wobble(1 * strengthScale);
  let listening = false;
  function bindPointer() {
    const want = !!opt.interactive;
    if (want === listening) return;
    listening = want;
    const f = want ? 'addEventListener' : 'removeEventListener';
    element[f]('pointermove', onMove); element[f]('pointerleave', onLeave); element[f]('click', onClick);
    if (!want) pointer = { x: 0, y: 0 };
  }
  bindPointer(); kick();

  sp.twist.rest = sp.twist.x = opt.twist;   // the twist option is the profile's base angle; idle drift and impulses add to it

  return {
    impulse(name, strength = 1) { (impulses[name] || (() => {}))(strength * strengthScale); kick(); },
    set(o = {}) {
      const before = opt.colorFrom + opt.colorTo;
      Object.assign(opt, o);
      if (reduced) opt.idle = false;
      if (o.profile && o.profile !== profileName) { buildProfile(profileName = o.profile); if (!lost) uploadStatic(); }
      if (opt.colorFrom + opt.colorTo !== before) {   // live colour change: repaint the vertices, update the shader
        paintColors(); if (!lost) uploadStatic();
      }
      bindPointer();
    },
    destroy() {
      dead = true; cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); mq.removeEventListener('change', onDpr);
      document.removeEventListener('visibilitychange', onVis);
      canvas.removeEventListener('webglcontextlost', onLost); canvas.removeEventListener('webglcontextrestored', onRestored);
      opt.interactive = false; bindPointer();
      if (!lost) {
        for (const b of Object.values(bufs)) gl.deleteBuffer(b);
        for (const s of gl.getAttachedShaders(prog)) { gl.detachShader(prog, s); gl.deleteShader(s); }
        gl.deleteProgram(prog);
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
}

// ---- <phasync-ribbon> web component
const num = (v, d) => (v === null || v === '' || isNaN(+v) ? d : +v);
const bool = (v, d) => (v === null ? d : v !== 'false');

class PhasyncRibbon extends HTMLElement {
  static observedAttributes = ['color-from', 'color-to', 'twist', 'band-width', 'tilt', 'speed', 'idle', 'interactive', 'profile'];
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    root.innerHTML = '<style>:host{display:inline-block;width:300px;height:200px}' +
      ':host([hidden]){display:none}div{width:100%;height:100%}</style><div></div>';
    this.box = root.querySelector('div');
  }
  options() {
    const g = n => this.getAttribute(n);
    return { colorFrom: g('color-from') || BLUE, colorTo: g('color-to') || VIOLET, profile: g('profile') || 'triangle', twist: num(g("twist"), 2.4), bandWidth: num(g("band-width"), 0.4), tilt: num(g("tilt"), 0.35),
      speed: num(g('speed'), 0.3), idle: bool(g('idle'), true), interactive: bool(g('interactive'), true) };
  }
  connectedCallback() {
    this.ribbon = mountRibbon(this.box, { ...this.options(),
      onReady: () => this.dispatchEvent(new CustomEvent('ready')) });
  }
  disconnectedCallback() { this.ribbon?.destroy(); this.ribbon = null; }
  attributeChangedCallback() { this.ribbon?.set(this.options()); }
  impulse(name, strength = 1) { this.ribbon?.impulse(name, strength); }
}
if (!customElements.get('phasync-ribbon')) customElements.define('phasync-ribbon', PhasyncRibbon);

