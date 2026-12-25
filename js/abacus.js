// The abacus of the site in 3D: a hundred beads on ten rods, the beads are the revenue. What stays with the seller stands on
// the left and is amber; what others take slides to the right and is lacquer (Uzum), steel (the purchase) or porcelain (ads,
// storage). A loss is red lacquer. Plain WebGL2 without a library. It draws only while something moves.
//   const a = abacus(canvas, { dark, still, fine, soft, onMove, onDraw });   null — no WebGL2 or no graphics card (soft: draw even
//   without one, for the tests): the page keeps its flat abacus
//   a.size(w, h, ratio) · a.set({ u, p, e, loss }) · a.pose({ yaw, pitch, zoom, ox, oy }) · a.fit(box, yaw, pitch) · a.at(x, y, z)
//   a.pick(px, py, reach) · a.grab · a.drag · a.drop · a.push(i) · a.spin · a.unspin
const N = 10, NB = N * N, PITCH = 0.972, HX = 0.472, TOUCH = 2 * HX + 0.008, R0 = 0.615, ROW = 1.39, ROOM = 4.5; // a bead is 2·HX long and 2·R0 high
const W = N * PITCH + ROOM, L = -W / 2, H = N * ROW, POST = [0.265, H / 2 + 0.34, 0.60], FLOOR = -1.02, SPAN = 18.4; // SPAN: how much of the world the shorter side of the canvas shows
const home = c => L + (c + 0.5) * PITCH, rowY = r => H / 2 - (r + 0.5) * ROW;
const lerp = (a, b, k) => a + (b - a) * k, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lin = hex => [1, 3, 5].map(i => Math.pow(parseInt(hex.slice(i, i + 2), 16) / 255, 2.2));

// colour, metal, roughness of what the beads are made of, and the light of the two themes
const LOOK = { // u — Uzum, p — the purchase, e — ads and storage, y — the seller's, r — a loss
  light: { post: ['#2b2c32', 0.55, 0.44], rod: ['#c9ccd3', 1, 0.22], u: ['#17181c', 0, 0.4], p: ['#cdd1d9', 1, 0.30], e: ['#f3eee5', 0, 0.4], y: ['#6d3406', 0, 0.4], r: ['#a3201b', 0, 0.4], page: [0.885, 0.895, 0.925], room: [0.40, 0.415, 0.45], ink: [0.09, 0.115, 0.20], shade: 0.26, warm: 0.15, key: 1.0 },
  dark: { post: ['#dfe1e6', 0.35, 0.38], rod: ['#aeb2bb', 1, 0.22], u: ['#d9dce2', 0, 0.4], p: ['#a4a8b2', 0.55, 0.32], e: ['#444853', 0, 0.4], y: ['#6d3406', 0, 0.4], r: ['#bb2922', 0, 0.4], page: [0.012, 0.012, 0.015], room: [0.20, 0.205, 0.225], ink: [0, 0, 0], shade: 0.50, warm: 0.12, key: 0.9 },
};

const STUDIO = `
uniform vec3 uPage, uRoom; uniform float uKey;
// a softbox of the photo studio: where it hangs, its two sides, half its size; the rougher the surface, the softer its reflection
float lamp(vec3 r, vec3 c, vec3 u, vec3 v, vec2 h, float s) { float d = dot(r, c); if (d < 0.02) return 0.0; vec2 q = abs(vec2(dot(r, u), dot(r, v)) / d) - h; float k = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); return smoothstep(s, -s, k) * h.x * h.y / ((h.x + s) * (h.y + s)); }
vec3 around(vec3 r) { return mix(uPage, uRoom, smoothstep(-0.55, 0.25, r.z)) * mix(0.50, 1.16, smoothstep(-0.9, 0.9, r.y)); }
float key(vec3 r, float s) { return uKey * lamp(r, normalize(vec3(-0.40, 0.72, 0.72)), normalize(vec3(0.87, 0.48, 0.0)), normalize(vec3(-0.29, 0.52, -0.80)), vec2(0.46, 0.24), s); }
vec3 coat(vec3 r) { return around(r) + vec3(10.4, 10.5, 10.7) * key(r, 0.15); }
vec3 studio(vec3 r, float rough) {
  float s = 0.035 + rough * 1.15;
  vec3 c = around(r) + vec3(10.0, 10.1, 10.4) * key(r, s);
  c += uKey * vec3(1.9, 2.0, 2.2) * lamp(r, normalize(vec3(-0.94, 0.05, 0.34)), vec3(0.34, 0.0, 0.94), vec3(0.0, 1.0, 0.0), vec2(0.30, 0.80), s + 0.22);
  c += uKey * vec3(1.3, 1.2, 1.05) * lamp(r, normalize(vec3(0.95, -0.10, 0.30)), vec3(-0.30, 0.0, 0.95), vec3(0.0, 1.0, 0.0), vec2(0.30, 0.60), s + 0.25);
  return c;
}`;
const VS = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 at; layout(location=3) in vec4 aCol; layout(location=4) in vec3 aMat; layout(location=5) in vec4 aNear;
uniform mat4 uP; uniform mat3 uR; uniform vec3 uT, uQ; out vec3 vPos, vN, vMat; out vec4 vCol; out float vAO;
void main() {
  vec3 w = uR * (p + vec3(at, 0.0)) + uT, q = p / uQ; vPos = w; vN = uR * n; vCol = aCol; vMat = aMat;
  // what the neighbours keep from the light: the beads beside it on the rod, the rods above and below, the page behind
  float ao = (1.0 - 0.88 * aNear.x * pow(clamp(0.5 - 0.5 * q.x, 0.0, 1.0), 3.0)) * (1.0 - 0.88 * aNear.y * pow(clamp(0.5 + 0.5 * q.x, 0.0, 1.0), 3.0));
  ao *= (1.0 - 0.60 * aNear.z * pow(clamp(q.y, 0.0, 1.0), 2.2)) * (1.0 - 0.74 * aNear.w * pow(clamp(-q.y, 0.0, 1.0), 2.2)); vAO = ao * mix(0.62, 1.0, smoothstep(-0.95, 0.30, q.z));
  gl_Position = uP * vec4(w, 1.0);
}`;
const FS = `#version 300 es
precision highp float; in vec3 vPos, vN, vMat; in vec4 vCol; in float vAO; uniform mat3 uR; out vec4 o; ${STUDIO}
void main() {
  vec3 n = normalize(vN), v = normalize(-vPos), r = reflect(-v, n); float nv = clamp(dot(n, v), 0.0, 1.0), edge = pow(1.0 - nv, 5.0), amber = vMat.y, seed = vMat.z, metal = vCol.a;
  // paint: the light all around, softly, and the key light
  vec3 all = mix(uPage, uRoom, smoothstep(-0.7, 0.5, n.z)) * mix(0.55, 1.15, n.y * 0.5 + 0.5) * 0.95 + uKey * vec3(1.02, 1.0, 0.97) * (0.80 * max(dot(n, normalize(vec3(-0.42, 0.66, 0.78))), 0.0) + 0.10), c = vCol.rgb * all * (1.0 - metal) * vAO;
  if (metal > 0.01) { vec3 g = uR * vec3(0.34, 0.0, 0.0); c += metal * vCol.rgb * (studio(r, vMat.x) * 0.4 + studio(normalize(r + g), vMat.x) * 0.3 + studio(normalize(r - g), vMat.x) * 0.3) * mix(vAO, 1.0, 0.10) * (1.0 + 0.2 * edge); } // steel, turned on a lathe: its light stretches along the rod
  if (amber > 0.01) { // amber: the light goes in at the top and gathers at the bottom; no two pieces are alike
    float lit = clamp(0.5 - 0.5 * dot(n, normalize(uR * vec3(-0.50, 0.80, 0.33))) + seed * 0.10, 0.0, 1.0);
    vec3 honey = mix(vec3(0.44, 0.120, 0.004), vec3(0.91, 0.372 + seed * 0.05, 0.020), smoothstep(0.06, 0.52, lit)); honey = mix(honey, vec3(1.0, 0.64, 0.155), smoothstep(0.46, 0.96, lit));
    c = mix(c, c * 0.55 + honey * mix(0.50, 1.0, vAO) * (0.80 + 0.26 * smoothstep(0.35, 0.95, lit)) * (0.86 + 0.18 * n.y), amber);
  }
  c += (1.0 - 0.85 * metal) * (0.045 + 0.62 * edge) * coat(r) * mix(vAO, 1.0, 0.30); // the clear coat mirrors the lamps
  c = c / (1.0 + max(max(c.r, max(c.g, c.b)) - 0.86, 0.0) * 0.60); // bright things keep their colour
  o = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;
// the page behind: soft shadows, and warm light under the amber
const VP = `#version 300 es
layout(location=0) in vec2 p; layout(location=1) in vec4 at; layout(location=2) in vec4 ink; layout(location=3) in vec2 cut; uniform mat4 uP; uniform mat3 uR; uniform vec3 uT; uniform float uZ; out vec2 q; out vec4 vInk; out vec4 vCut;
void main() { q = p * (at.zw + cut.y * 2.2); vInk = ink; vCut = vec4(at.zw, cut); gl_Position = uP * vec4(uR * vec3(at.xy + q, uZ) + uT, 1.0); }`;
const FP = `#version 300 es
precision highp float; in vec2 q; in vec4 vInk, vCut; out vec4 o;
void main() { vec2 d2 = abs(q) - vCut.xy + vCut.z; float d = length(max(d2, 0.0)) + min(max(d2.x, d2.y), 0.0) - vCut.z, a = 1.0 - smoothstep(-vCut.w * 0.6, vCut.w * 2.0, d); a *= a * vInk.a; o = vec4(vInk.rgb * a, a); }`;

// ---------------- shapes ----------------
function turned(profile, seg) { // a profile of [x along the rod, radius] turned around the rod
  const p = [], n = [], ix = [], m = profile.length;
  profile.forEach(([x, r], i) => {
    const a = profile[Math.max(0, i - 1)], b = profile[Math.min(m - 1, i + 1)], tx = b[0] - a[0], tr = b[1] - a[1], l = Math.hypot(tx, tr) || 1;
    for (let s = 0; s <= seg; s++) { const f = s / seg * Math.PI * 2, c = Math.cos(f), d = Math.sin(f); p.push(x, r * c, r * d); n.push(-tr / l, tx / l * c, tx / l * d); }
  });
  for (let i = 0; i < m - 1; i++) for (let s = 0; s < seg; s++) { const a = i * (seg + 1) + s, b = a + seg + 1; ix.push(a, a + 1, b, a + 1, b + 1, b); }
  return { p, n, ix };
}
function bead(fine) { // a flattened ball with a small collar at the hole
  const pr = [[-HX + 0.03, 0.085], [-HX + 0.004, 0.10], [-HX, 0.15]], k = fine ? 18 : 12;
  for (let i = 0; i <= k; i++) { const a = -Math.PI / 2 + Math.PI * i / k, c = Math.cos(a), s = Math.sin(a); pr.push([HX * Math.sign(s) * Math.abs(s) ** 0.94, 0.17 + (R0 - 0.17) * Math.abs(c) ** 0.76]); }
  pr.push([HX, 0.15], [HX - 0.004, 0.10], [HX - 0.03, 0.085]); return turned(pr, fine ? 34 : 24);
}
function bar([x, y, z], r = 0.10) { // a bar with rounded edges
  const p = [], n = [], ix = [], cuts = h => { const o = []; for (let i = 0; i <= 5; i++) o.push(-h + r * i / 5); for (let i = 0; i <= 5; i++) o.push(h - r + r * i / 5); return o; }, h = [x, y, z];
  for (let ax = 0; ax < 3; ax++) for (const sg of [-1, 1]) {
    const u = (ax + 1) % 3, v = (ax + 2) % 3, cu = cuts(h[u]), cv = cuts(h[v]), base = p.length / 3;
    for (const b of cv) for (const a of cu) { const q = [0, 0, 0]; q[ax] = sg * h[ax]; q[u] = a; q[v] = b; const inn = q.map((t, i) => clamp(t, -(h[i] - r), h[i] - r)), d = q.map((t, i) => t - inn[i]), l = Math.hypot(...d); d.forEach((t, i) => { n.push(t / l); p.push(inn[i] + t / l * r); }); }
    const cw = cu.length; for (let j = 0; j < cv.length - 1; j++) for (let i = 0; i < cw - 1; i++) { const a = base + j * cw + i, b = a + 1, c = a + cw, d = c + 1; if (sg > 0) ix.push(a, b, c, b, d, c); else ix.push(a, c, b, b, c, d); }
  }
  return { p, n, ix };
}

// ---------------- the abacus ----------------
export function abacus(canvas, { dark = false, still = false, fine = true, soft = false, onMove = () => { }, onDraw = () => { } } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance', failIfMajorPerformanceCaveat: !soft }); if (!gl) return null;
  const T = LOOK[dark ? 'dark' : 'light'], kinds = ['u', 'p', 'e'], mat = k => [...lin(T[k][0]), T[k][1], T[k][2]], KIND = kinds.map(mat), AMBER = mat('y'), RED = mat('r');
  const program = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p)); const u = {}; for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
  let solid, flat, beads, bb, posts, rods, rings, spots, sb, lost = false, timer = 0;
  const buffer = (data, target = gl.ARRAY_BUFFER, use = gl.STATIC_DRAW) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, use); return b; };
  const attr = (i, size, stride = 0, off = 0, div = 0) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, off); gl.vertexAttribDivisor(i, div); };
  const mesh = ({ p, n, ix }, more) => { const a = gl.createVertexArray(); gl.bindVertexArray(a); buffer(new Float32Array(p)); attr(0, 3); buffer(new Float32Array(n)); attr(1, 3); if (more) more(); buffer(new Uint16Array(ix), gl.ELEMENT_ARRAY_BUFFER); gl.bindVertexArray(null); return { a, n: ix.length }; };
  const FB = 13, fb = new Float32Array(NB * FB), FQ = 10, SMAX = 2 * NB + N + 4, fs = new Float32Array(SMAX * FQ), rowsAt = f => () => { buffer(new Float32Array(f())); attr(2, 2, 0, 0, 1); }; // fb, of a bead: x y · colour metal · roughness, amber, its own shade · neighbours
  function build() { // everything that lives in the picture card: at the start and when the card is given back
    solid = program(VS, FS); flat = program(VP, FP);
    beads = mesh(bead(fine), () => { bb = buffer(fb, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW); attr(2, 2, FB * 4, 0, 1); attr(3, 4, FB * 4, 8, 1); attr(4, 3, FB * 4, 24, 1); attr(5, 4, FB * 4, 36, 1); });
    posts = mesh(bar(POST));
    rods = mesh(turned([[L - 0.05, 0.058], [-L + 0.05, 0.058]], 16), rowsAt(() => Array.from({ length: N }, (_, r) => [0, rowY(r)]).flat()));
    rings = mesh(turned([[-0.045, 0.06], [-0.045, 0.125], [-0.03, 0.14], [0.03, 0.14], [0.045, 0.125], [0.045, 0.06]], 24), rowsAt(() => Array.from({ length: 2 * N }, (_, i) => [(i % 2 ? -1 : 1) * (L + 0.035), rowY(i >> 1)]).flat()));
    spots = gl.createVertexArray(); gl.bindVertexArray(spots); buffer(new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1])); attr(0, 2); sb = buffer(fs, gl.ARRAY_BUFFER, gl.DYNAMIC_DRAW); attr(1, 4, FQ * 4, 0, 1); attr(2, 4, FQ * 4, 16, 1); attr(3, 2, FQ * 4, 32, 1); gl.bindVertexArray(null);
  }
  build();

  // ---- where everything is
  const SEED = Float32Array.from({ length: NB }, (_, i) => { const a = Math.sin(i * 127.1 + 3.7) * 43758.5; return (a - Math.floor(a)) * 2 - 1; }); let owe = 0, oweTo = 0; // owe: 1 — the seller's beads are red, a loss
  const x = new Float32Array(NB), v = new Float32Array(NB), taken = new Uint8Array(NB), wait = new Float32Array(NB), free = new Uint8Array(N), kind = new Uint8Array(NB), tone = new Float32Array(NB * 5), toneTo = new Float32Array(NB * 5);
  for (let i = 0; i < NB; i++) { x[i] = home(i % N); tone.set(KIND[0], i * 5); toneTo.set(KIND[0], i * 5); }
  const goal = i => home(i % N) + (taken[i] ? ROOM : 0), side = i => clamp((x[i] - home(i % N)) / ROOM);
  // the pose: turned by the page, by the pointer that passes and by the hand that turns
  const pose = { yaw: -0.42, pitch: 0.32, zoom: 1, ox: 0, oy: 0 }, to = { ...pose }, pv = { yaw: 0, pitch: 0, zoom: 0, ox: 0, oy: 0 }, look = { x: 0, y: 0, tx: 0, ty: 0 }, hand = { yaw: 0, pitch: 0, on: false, t: 0 };
  let w = 1, h = 1, dpr = 1, R = [], D = 40, sx = 1, sy = 1, raf = 0, last = 0, held = null, count = '', num = { y: NB, u: 0, p: 0, e: 0 }, dead = false, away = false;
  let best = 1, most = 9, slow = 0, pace = 16, trial = null, steady = false, rest = 0; // the sharpness: the screen's own, the one allowed on the move; how the frames go

  function turn() { // the rotation: columns of a 3×3 matrix, and the distance that shows SPAN units on the shorter side
    const a = pose.yaw + look.x + hand.yaw, b = pose.pitch + look.y + hand.pitch, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), s_ = Math.sin(b);
    R = [ca, s_ * sa, -cb * sa, 0, cb, s_, sa, -s_ * ca, cb * ca]; const f = 1 / Math.tan(0.21), m = Math.min(w, h); D = SPAN / 2 * f / pose.zoom; sx = f * m / w; sy = f * m / h;
  }
  const at = (a, b, c) => { const X = R[0] * a + R[3] * b + R[6] * c, Y = R[1] * a + R[4] * b + R[7] * c, Z = R[2] * a + R[5] * b + R[8] * c - D, m = Math.min(w, h); return [(X * sx / -Z * 0.5 + 0.5) * w + pose.ox * m, (0.5 - Y * sy / -Z * 0.5) * h + pose.oy * m]; }; // a point of the model → pixels of the canvas
  function ray(px, py) { // a pixel → the point on the plane of the rods
    const m = Math.min(w, h), dx = ((px - pose.ox * m) / w * 2 - 1) / sx, dy = (1 - (py - pose.oy * m) / h * 2) / sy, back = (a, b, c) => [R[0] * a + R[1] * b + R[2] * c, R[3] * a + R[4] * b + R[5] * c, R[6] * a + R[7] * b + R[8] * c]; // R is orthogonal: its transpose turns back
    const d = back(dx, dy, -1), o = back(0, 0, D), k = (0.18 - o[2]) / d[2]; return [o[0] + d[0] * k, o[1] + d[1] * k];
  }

  // ---- the beads move: each is drawn to its place, they push one another and the posts stop them
  function step(dt) {
    let busy = false;
    for (let r = 0; r < N; r++) {
      const a = r * N, z = a + N - 1;
      for (let i = a; i <= z; i++) {
        if (held && held.i === i) { const k = clamp(held.x, L + HX, -L - HX), nv = clamp((k - x[i]) / dt, -60, 60); v[i] = lerp(v[i], nv, 0.4); x[i] = k; busy = true; continue; }
        if (free[r]) { v[i] *= Math.exp(-3.4 * dt); const s = Math.min(Math.abs(v[i]), 1.4 * dt); v[i] -= Math.sign(v[i]) * s; }
        else if (wait[i] > 0) { wait[i] -= dt; v[i] = 0; busy = true; }
        else { const g = goal(i); v[i] += ((g - x[i]) * 150 - v[i] * 17.5) * dt; if (Math.abs(g - x[i]) < 0.0012 && Math.abs(v[i]) < 0.012) { x[i] = g; v[i] = 0; } }
        x[i] += v[i] * dt; if (v[i]) busy = true;
      }
      for (let k = 0; k < 3; k++) {
        for (let i = a; i < z; i++) { const o = x[i] + TOUCH - x[i + 1]; if (o <= 0) continue; const hl = held && held.i === i, hr = held && held.i === i + 1; x[i] -= hl ? 0 : hr ? o : o / 2; x[i + 1] += hr ? 0 : hl ? o : o / 2; const rel = v[i] - v[i + 1]; if (rel > 0) { const j = rel * (hl || hr ? 1.12 : 0.62); if (!hl) v[i] -= j; if (!hr) v[i + 1] += j; } }
        if (x[a] < L + HX + 0.012 && v[a] < 0) v[a] *= -0.22; if (x[z] > -L - HX - 0.012 && v[z] > 0) v[z] *= -0.22;
      }
      const lo = L + HX + 0.012, hi = -lo; // nothing goes through a post or through another bead; the held one waits for the packed ones
      if (held && held.i >= a && held.i <= z) x[held.i] = clamp(x[held.i], lo + (held.i - a) * TOUCH, hi - (z - held.i) * TOUCH);
      x[a] = Math.max(x[a], lo); for (let i = a + 1; i <= z; i++) x[i] = Math.max(x[i], x[i - 1] + TOUCH); x[z] = Math.min(x[z], hi); for (let i = z - 1; i >= a; i--) x[i] = Math.min(x[i], x[i + 1] - TOUCH);
    }
    return busy;
  }
  function ease(dt) { // the pose follows like something with weight
    let busy = false;
    for (const k in pose) { const s = k === 'zoom' ? 0.0004 : 0.0003; pv[k] += ((to[k] - pose[k]) * 30 - pv[k] * 11) * dt; pose[k] += pv[k] * dt; if (Math.abs(to[k] - pose[k]) > s || Math.abs(pv[k]) > s) busy = true; else { pose[k] = to[k]; pv[k] = 0; } }
    const q = 1 - Math.exp(-6 * dt); for (const [a, b] of [['x', 'tx'], ['y', 'ty']]) { look[a] = lerp(look[a], look[b], q); if (Math.abs(look[a] - look[b]) > 0.0004) busy = true; else look[a] = look[b]; }
    if (!hand.on && (hand.yaw || hand.pitch)) { hand.t += dt; const b = hand.t < 0.9 ? 1 : Math.exp(-2.6 * dt); hand.yaw *= b; hand.pitch *= b; if (Math.abs(hand.yaw) + Math.abs(hand.pitch) < 0.0006) hand.yaw = hand.pitch = 0; busy = true; }
    if (owe !== oweTo) { const d = oweTo - owe; owe = Math.abs(d) < 0.01 ? oweTo : owe + d * (1 - Math.exp(-12 * dt)); busy = true; }
    const c = 1 - Math.exp(-9 * dt); for (let i = 0; i < tone.length; i++) { const d = toneTo[i] - tone[i]; if (d) { if (Math.abs(d) < 0.002) tone[i] = toneTo[i]; else { tone[i] += d * c; busy = true; } } }
    return busy;
  }

  function fill() {
    // the light stands still while the abacus turns: from here it falls on the page
    const lx = -0.42, ly = 0.66, lz = 1, l0 = R[0] * lx + R[1] * ly + R[2] * lz, l1 = R[3] * lx + R[4] * ly + R[5] * lz, l2 = Math.max(0.55, R[6] * lx + R[7] * ly + R[8] * lz), sX = clamp(-l0 / l2, -0.9, 0.9) * -FLOOR, sY = clamp(-l1 / l2, -0.9, 0.9) * -FLOOR;
    let k = 0; const got = { y: 0, u: 0, p: 0, e: 0 }; const spot = (a, b, c, d, col, al, r, soft) => { fs.set([a, b, c, d, col[0], col[1], col[2], al, r, soft], k * FQ); k++; };
    for (const s of [L - POST[0], -L + POST[0]]) { spot(s + sX * 0.45, sY * 0.45, POST[0] - 0.02, POST[1] - 0.04, T.ink, T.shade * 0.75, 0.2, 0.24); spot(s + sX, sY, POST[0] - 0.05, POST[1] - 0.05, T.ink, T.shade * 0.72, 0.3, 0.55); }
    for (let r = 0; r < N; r++) spot(sX, rowY(r) + sY, W / 2, 0.02, T.ink, T.shade * 0.34, 0.02, 0.09);
    for (let i = 0; i < NB; i++) {
      const r = i / N | 0, c = i % N, X = x[i], Y = rowY(r), t = side(i), m = smooth(0.30, 0.70, t), o = i * FB, q = i * 5, near = d => Math.exp(-Math.max(0, d - 2 * HX) * 2.4); got[t < 0.5 ? 'y' : kinds[kind[i]]]++;
      const over = rr => { if (rr < 0 || rr >= N) return 0; let s = 0; for (let j = rr * N; j < rr * N + N; j++) s += Math.max(0, 1 - Math.abs(x[j] - X)); return Math.min(1, s); }, shade = 1 + SEED[i] * 0.035;
      fb[o] = X; fb[o + 1] = Y; for (let j = 0; j < 3; j++) fb[o + 2 + j] = lerp(lerp(AMBER[j], RED[j], owe), tone[q + j], m) * shade; fb[o + 5] = lerp(0, tone[q + 3], m); fb[o + 6] = lerp(AMBER[4], tone[q + 4], m); fb[o + 7] = (1 - m) * (1 - owe); fb[o + 8] = SEED[i];
      fb[o + 9] = near(c ? X - x[i - 1] : X - L + HX); fb[o + 10] = near(c < N - 1 ? x[i + 1] - X : -L - X + HX); fb[o + 11] = over(r - 1); fb[o + 12] = over(r + 1);
      const wm = (1 - m) * (1 - owe), col = [lerp(T.ink[0], 1, wm), lerp(T.ink[1], 0.70, wm), lerp(T.ink[2], 0.22, wm)]; spot(X + sX * 0.95, Y + sY * 0.95, 0.36, 0.48, col, lerp(T.shade * 0.62, T.warm, wm), 0.36, 0.46); spot(X + sX * 0.35, Y + sY * 0.35, 0.32, 0.46, T.ink, T.shade * lerp(0.52, 0.42, wm), 0.3, 0.30);
    }
    const now = Object.values(got).join(); if (now !== count) { count = now; num = got; onMove(got); }
    return k;
  }
  function draw() {
    if (dead || lost) return; turn(); const n = fill(), P = new Float32Array([sx, 0, 0, 0, 0, sy, 0, 0, -pose.ox * 2 * Math.min(w, h) / w, pose.oy * 2 * Math.min(w, h) / h, -D / 15, -1, 0, 0, -((D + 15) * (D - 15)) / 15, 0]);
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(flat.p); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST); gl.uniformMatrix4fv(flat.u.uP, false, P); gl.uniformMatrix3fv(flat.u.uR, false, R); gl.uniform3f(flat.u.uT, 0, 0, -D); gl.uniform1f(flat.u.uZ, FLOOR); gl.bindVertexArray(spots); gl.bindBuffer(gl.ARRAY_BUFFER, sb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, fs.subarray(0, n * FQ)); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.useProgram(solid.p); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); const u = solid.u; gl.uniformMatrix4fv(u.uP, false, P); gl.uniformMatrix3fv(u.uR, false, R); gl.uniform3f(u.uT, 0, 0, -D); gl.uniform3fv(u.uPage, T.page); gl.uniform3fv(u.uRoom, T.room); gl.uniform1f(u.uKey, T.key);
    gl.uniform3f(u.uQ, HX, R0, R0); gl.bindVertexArray(beads.a); gl.bindBuffer(gl.ARRAY_BUFFER, bb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, fb); gl.drawElementsInstanced(gl.TRIANGLES, beads.n, gl.UNSIGNED_SHORT, 0, NB);
    const plain = (m, k, q) => { const c = mat(k); gl.bindVertexArray(m.a); gl.vertexAttrib4f(3, c[0], c[1], c[2], c[3]); gl.vertexAttrib3f(4, c[4], 0, 0); gl.vertexAttrib4f(5, 0, 0, 0, 0); gl.uniform3fv(u.uQ, q); };
    plain(rods, 'rod', [W, 0.06, 0.06]); gl.drawElementsInstanced(gl.TRIANGLES, rods.n, gl.UNSIGNED_SHORT, 0, N); plain(rings, 'rod', [1, 0.14, 0.14]); gl.drawElementsInstanced(gl.TRIANGLES, rings.n, gl.UNSIGNED_SHORT, 0, 2 * N);
    plain(posts, 'post', POST); for (const s of [L - POST[0], -L + POST[0]]) { gl.vertexAttrib2f(2, s, 0); gl.drawElements(gl.TRIANGLES, posts.n, gl.UNSIGNED_SHORT, 0); }
    gl.bindVertexArray(null); onDraw(api);
  }
  const sharp = k => { dpr = k; const a = Math.round(w * k), b = Math.round(h * k); if (canvas.width !== a || canvas.height !== b) { canvas.width = a; canvas.height = b; } };
  function frame(t) {
    raf = 0; const raw = last ? t - last : 16, dt = Math.min(0.05, raw / 1000), seen = last && raw < 250; last = t; let busy = false; // longer than 250 ms is not a slow machine: the browser holds back a window that nobody sees
    // A slow phone moves the abacus with fewer pixels and draws it sharp when it stops. If fewer pixels change nothing, the phone
    // saves its battery and gives thirty frames a second to everything: the sharpness comes back. If even the fewest are too many,
    // the page goes on with the flat abacus
    if (seen) { pace += (raw - pace) * 0.15; slow = raw > (dpr > 1 && !steady ? 30 : 90) ? slow + 1 : Math.max(0, slow - 2); }
    if (trial && ++trial.n > 20) verdict();
    if (slow > 24) { slow = 0; if (dpr > 1 && !steady) { trial = { n: 0, pace, most }; most = Math.max(1, dpr * 0.6); } else if (!soft) { leave(); return; } }
    if (dpr !== Math.min(best, most)) sharp(Math.min(best, most));
    const n = Math.max(1, Math.round(dt * 240)); for (let i = 0; i < n; i++) if (step(dt / n)) busy = true; if (ease(dt)) busy = true; draw();
    if (busy || held || hand.on) { wake(); return; }
    last = 0; if (trial) verdict(); if (dpr < best) rest = setTimeout(() => { if (!raf) { sharp(best); draw(); } }, 160);
  }
  const verdict = () => { if (pace > trial.pace * 0.85) { most = trial.most; if (trial.n > 10) steady = true; } trial = null; };
  const leave = () => { api.stop(); canvas.dispatchEvent(new CustomEvent('gone')); }, wake = () => { if (!raf && !dead && !away && !lost) { clearTimeout(rest); raf = requestAnimationFrame(frame); } };

  const api = {
    canvas, wake, draw, at, ray, get num() { return num; }, get asleep() { return !raf; }, x, rowY,
    // how many of the hundred each takes: from the top rod down, on a rod from the right; the rest stay with the seller. A bead
    // taken at its turn is always of the same stuff, so nothing changes colour when more or fewer are taken
    set({ u = 0, p = 0, e = 0, loss = false }, { now = still, pace = 1 } = {}) {
      const sum = u + p + e, goes = (r, c) => (c >= N - clamp(sum - r * N, 0, N) ? 1 : 0); free.fill(0); oweTo = loss ? 1 : 0; if (now) owe = oweTo;
      let n = 0; for (let i = 0; i < NB; i++) if (goes(i / N | 0, i % N) !== taken[i]) n++; pace *= Math.min(1, n / 30); // many beads go in a wave, a single one goes at once
      for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
        const i = r * N + c, t = goes(r, c), j = r * N + N - 1 - c, k = t ? (j < u ? 0 : j < u + p ? 1 : 2) : kind[i];
        if (t !== taken[i]) wait[i] = now ? 0 : (r * 0.030 + (t ? N - 1 - c : c) * 0.013 + 0.02) * pace; taken[i] = t; if (t) { kind[i] = k; toneTo.set(KIND[k], i * 5); }
        if (now) { x[i] = goal(i); v[i] = 0; wait[i] = 0; tone.set(toneTo.subarray(i * 5, i * 5 + 5), i * 5); }
      }
      if (now) draw(); else wake(); return n;
    },
    fit({ x: bx, y: by, w: bw, h: bh }, yaw, pitch, cap = 9) {
      const keep = { ...pose }, lk = { ...look }, hd = { yaw: hand.yaw, pitch: hand.pitch }, m = Math.min(w, h); let zoom = 1, b; look.x = look.y = hand.yaw = hand.pitch = 0;
      const ends = [-1, 1].flatMap(i => [-1, 1].flatMap(j => [[i * (W / 2 + 2 * POST[0]), j * POST[1], POST[2]], [i * (W / 2 + 2 * POST[0]), j * POST[1], FLOOR]]));
      for (let k = 0; k < 4; k++) { Object.assign(pose, { yaw, pitch, zoom, ox: 0, oy: 0 }); turn(); const p = ends.map(e => at(...e)), xs = p.map(q => q[0]), ys = p.map(q => q[1]); b = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]; if (k < 3) zoom = Math.min(cap, zoom * Math.min(bw / (b[1] - b[0]), bh / (b[3] - b[2]))); }
      Object.assign(pose, keep); look.x = lk.x; look.y = lk.y; hand.yaw = hd.yaw; hand.pitch = hd.pitch; turn(); return { yaw, pitch, zoom, ox: (bx + bw / 2 - (b[0] + b[1]) / 2) / m, oy: (by + bh / 2 - (b[2] + b[3]) / 2) / m };
    },
    pose(p, now = still) { Object.assign(to, p); if (now) { Object.assign(pose, to); for (const k in pv) pv[k] = 0; draw(); } else wake(); },
    look(a, b) { look.tx = a * 0.13; look.ty = b * 0.08; wake(); },
    size(cw, ch, ratio) { w = cw; h = ch; best = Math.min(ratio, Math.sqrt(3.6e6 / Math.max(1, cw * ch))); sharp(raf ? Math.min(best, most) : best); draw(); },
    // the place of a word at this height, to the right of the right post, whichever side of the post is seen
    beside(y0, gap) { const e = W / 2 + 2 * POST[0], a = at(e, y0, POST[2]), b = at(e, y0, -POST[2]); return [Math.max(a[0], b[0]) + gap, (a[1] + b[1]) / 2]; },
    // ---- the hand
    pick(px, py, reach = 1) { turn(); const [a, b] = ray(px, py); let found = null, d = reach; for (let i = 0; i < NB; i++) { const q = Math.hypot((a - x[i]) / (HX + 0.06), (b - rowY(i / N | 0)) / (R0 + 0.05)); if (q < d) { d = q; found = i; } } return found === null ? null : { i: found, dx: x[found] - a }; },
    grab(g) { const r = g.i / N | 0; held = { i: g.i, dx: g.dx, x: x[g.i] }; free[r] = 1; for (let i = r * N; i < r * N + N; i++) if (side(i) < 0.3) { kind[i] = 2; tone.set(KIND[2], i * 5); toneTo.set(KIND[2], i * 5); } wake(); }, drag(px, py) { if (held) { held.x = ray(px, py)[0] + held.dx; wake(); } }, drop() { held = null; wake(); },
    // a tap: the bead goes to the other side and takes along those that stand in its way, as a finger throws them
    push(i) { const r = i / N | 0, mine = side(i) < 0.5; free[r] = 0; for (let j = r * N; j < r * N + N; j++) { const s = side(j) < 0.5 ? 0 : 1; taken[j] = s; wait[j] = 0; if (mine ? j >= i && !s : j <= i && s) { taken[j] = mine ? 1 : 0; wait[j] = Math.abs(j - i) * 0.012; if (mine) { kind[j] = 2; tone.set(KIND[2], j * 5); toneTo.set(KIND[2], j * 5); } } } wake(); },
    spin(dx, dy) { hand.on = true; hand.yaw = clamp(hand.yaw + dx, -0.85, 0.85); hand.pitch = clamp(hand.pitch + dy, -0.6, 0.45); wake(); }, unspin() { hand.on = false; hand.t = 0; wake(); },
    hide(v) { if (away === v) return; away = v; if (v) { cancelAnimationFrame(raf); raf = last = 0; } else wake(); },
    stop() { dead = true; cancelAnimationFrame(raf); clearTimeout(rest); raf = 0; },
  };
  // An iPhone takes the picture card from a page that is not seen — another app is open — and gives it back when the page returns.
  // A page that is seen waits for it two seconds, then goes on with the flat abacus
  const patience = () => { clearTimeout(timer); if (lost && !dead && !document.hidden) timer = setTimeout(() => { if (lost && !dead && !document.hidden) leave(); }, 2000); };
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; cancelAnimationFrame(raf); clearTimeout(rest); raf = last = 0; patience(); });
  canvas.addEventListener('webglcontextrestored', () => { if (dead) return; clearTimeout(timer); try { lost = false; build(); draw(); wake(); } catch { leave(); } });
  document.addEventListener('visibilitychange', patience);
  return api;
}
