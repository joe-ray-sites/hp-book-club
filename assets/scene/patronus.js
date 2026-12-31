/* How the five Patronus animals move. choreograph(id, head, env) returns pose(t): it stands the skeleton at time t
   (seconds into the cast) and hands back one 3x4 matrix per bone, in world units (100 px = 1 at the screen's depth).
   0..FORM the light gathers into the animal, FORM..FORM+RUN it has the page to itself, then it pours back into the mark. */
import * as THREE from './three.module.min.js';
export const FORM = 1.05, RUN = 5, OUT = 1.1, CAST = FORM + RUN + OUT;
export const ORDER = ['stag', 'wolf', 'otter', 'phoenix', 'cat'];
const PI = Math.PI, TAU = PI * 2, sin = Math.sin, cos = Math.cos;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, u) => a + (b - a) * u;
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);

/* a smooth line through [t, ...values] */
function track(keys) {
  const n = keys.length, m = keys[0].length - 1;
  const slope = (i, c) => (i === 0 || i === n - 1) ? 0 : (keys[i + 1][c] - keys[i - 1][c]) / (keys[i + 1][0] - keys[i - 1][0]);
  return (t) => {
    let i = 0; while (i < n - 2 && t > keys[i + 1][0]) i++;
    const a = keys[i], b = keys[i + 1], h = b[0] - a[0], u = clamp((t - a[0]) / h), u2 = u * u, u3 = u2 * u, o = [];
    for (let c = 1; c <= m; c++) o.push((2 * u3 - 3 * u2 + 1) * a[c] + (u3 - 2 * u2 + u) * h * slope(i, c) + (3 * u2 - 2 * u3) * b[c] + (u3 - u2) * h * slope(i + 1, c));
    return o;
  };
}

class Rig {
  constructor(head) {
    this.names = head.names; this.i = Object.fromEntries(head.names.map((n, i) => [n, i])); this.parent = head.bones.map((b) => b[0]);
    this.rest = head.bones.map((b) => new THREE.Vector3(b[1], b[2], b[3]));
    this.q = this.rest.map(() => new THREE.Quaternion()); this.g = this.rest.map(() => new THREE.Quaternion()); this.p = this.rest.map(() => new THREE.Vector3()); this.fixed = this.rest.map(() => null);
  }
  reset() { this.q.forEach((q) => q.identity()); this.fixed.fill(null); this.root = null; this.feet = null; }
  turn(name, axis, a) { this.q[this.i[name]].multiply(new THREE.Quaternion().setFromAxisAngle(axis, a)); return this; }
  bend(name, a) { return this.turn(name, Z, a); }
  fk(i) {
    const p = this.parent[i];
    if (p < 0) { this.g[i].copy(this.q[i]); this.p[i].copy(this.rest[i]); return; }
    this.p[i].copy(this.rest[i]).sub(this.rest[p]).applyQuaternion(this.g[p]).add(this.p[p]);
    if (this.fixed[i] !== null) this.g[i].setFromAxisAngle(Z, this.fixed[i]); else this.g[i].copy(this.g[p]).multiply(this.q[i]);
  }
  /* foot { x, y } from where it stands at rest, c: tilt of the bone above it, w: tilt of the foot itself */
  leg(names, foot, side) {
    const [a, b, c, d] = names.map((n) => this.i[n]), R = this.rest, ang = (u, v) => Math.atan2(R[v].y - R[u].y, R[v].x - R[u].x), dist = (u, v) => Math.hypot(R[v].y - R[u].y, R[v].x - R[u].x);
    this.fk(a);
    const P = this.p[a], fx = R[d].x + foot.x, fy = R[d].y + foot.y, cx = R[d].x - R[c].x, cy = R[d].y - R[c].y, kx = fx - (cx * cos(foot.c) - cy * sin(foot.c)), ky = fy - (cx * sin(foot.c) + cy * cos(foot.c));
    const l1 = dist(a, b), l2 = dist(b, c), dd = clamp(Math.hypot(kx - P.x, ky - P.y), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995), base = Math.atan2(ky - P.y, kx - P.x), inner = Math.acos(clamp((l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd), -1, 1));
    const a1 = base + side * inner, bx = P.x + cos(a1) * l1, by = P.y + sin(a1) * l1, hx = P.x + cos(base) * dd, hy = P.y + sin(base) * dd;
    this.fixed[a] = a1 - ang(a, b); this.fixed[b] = Math.atan2(hy - by, hx - bx) - ang(b, c); this.fixed[c] = foot.c; this.fixed[d] = foot.w;
  }
  solve(root, scale, pivot, out) {
    this.names.forEach((n, i) => { if (!/^(fore|knee|cannon|hoof|hind|stifle|hock|paw)/.test(n)) this.fk(i); });
    if (this.feet) for (const s of ['L', 'R']) {
      this.leg(['fore' + s, 'knee' + s, 'cannon' + s, 'hoof' + s], this.feet['fore' + s], -1); this.leg(['hind' + s, 'stifle' + s, 'hock' + s, 'paw' + s], this.feet['hind' + s], 1);
      for (const n of ['fore', 'knee', 'cannon', 'hoof', 'hind', 'stifle', 'hock', 'paw']) this.fk(this.i[n + s]);
    }
    const Q = root.q, M = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion();
    this.names.forEach((_, i) => {                                                  // world = root * (bone moved from rest)
      q.copy(Q).multiply(this.g[i]); v.copy(this.rest[i]).applyQuaternion(this.g[i]).negate().add(this.p[i]).sub(pivot).applyQuaternion(Q).multiplyScalar(scale).add(root.p);
      M.makeRotationFromQuaternion(q); const e = M.elements;
      out.set([e[0] * scale, e[4] * scale, e[8] * scale, v.x, e[1] * scale, e[5] * scale, e[9] * scale, v.y, e[2] * scale, e[6] * scale, e[10] * scale, v.z], i * 12);
    });
  }
}

/* where one foot is in its stride: on the ground it slides back, then it folds, lifts and reaches */
function step(phase, { duty, stride, lift, fold, reach = 0.25, push = 0.45, mid = 0, toe = 0.8 }) {
  const p = phase - Math.floor(phase);
  if (p < duty) { const u = p / duty; return { x: mid + lerp(stride / 2, -stride / 2, u), y: 0, c: lerp(reach, -push, u * u * 0.4 + u * 0.6), w: lerp(0, -0.5, smooth(0.6, 1, u)) }; }
  const u = (p - duty) / (1 - duty), e = u * u * (3 - 2 * u), h = sin(PI * Math.pow(u, 0.85));
  return { x: mid + lerp(-stride / 2, stride / 2, e), y: lift * h, c: lerp(-push, reach, e) - fold * h * (1 - u * 0.5), w: lerp(-0.5, 0, u) - toe * h };
}
const FEET = ['hindL', 'hindR', 'foreL', 'foreR'];
const gait = (ph, off, hind, fore) => Object.fromEntries(FEET.map((n, i) => [n, step(ph + off[i], i < 2 ? hind : fore)]));
const blend = (a, b, u) => Object.fromEntries(FEET.map((n) => [n, { x: lerp(a[n].x, b[n].x, u), y: lerp(a[n].y, b[n].y, u), c: lerp(a[n].c, b[n].c, u), w: lerp(a[n].w, b[n].w, u) }]));
const F = (x, y, c = 0, w = 0) => ({ x, y, c, w }), stand = () => ({ hindL: F(0, 0), hindR: F(0.06, 0), foreL: F(0, 0), foreR: F(-0.05, 0) });
const GALLOP = [0, -0.12, -0.47, -0.60];

function gallop(r, ph, k, o) {                                                     // spine opens and closes with the stride
  const f = sin(TAU * (ph + 0.17)) * k;                                             // +1 gathered, -1 stretched out
  r.bend('pelvis', 0.17 * f).bend('spine', -0.13 * f).bend('chest', -0.13 * f).bend('neck', 0.10 * f + (o.neck || 0)).bend('neck2', 0.05 * f).bend('head', -0.06 * f + (o.head || 0));
  return gait(ph, GALLOP, { duty: 0.27, stride: o.stride, lift: o.lift, fold: 0.75, mid: 0.10, ...o.hind }, { duty: 0.25, stride: o.stride * 1.05, lift: o.lift * 1.15, fold: 1.25, mid: 0.06, reach: 0.12, ...o.fore });
}
const tail = (r, n, f) => { for (let i = 0; i < n; i++) { const [z, y] = f(i); r.bend('tail' + i, z).turn('tail' + i, Y, y); } };

/* env: W, H half the page; M {x, y} the mark; S one shoulder-height in world units; ledge: the y of the headline's top; L, R its ends */
const DANCES = {
  /* gallops out past the edge, wheels round to the front and clears the page in one great bound */
  stag(E) {
    const { W, M, C, S } = E, path = track([[0, M.x, M.y, -0.6], [0.7, lerp(M.x, C.x + W * 0.52, 0.45), M.y - 0.20 * S, 0.0], [1.5, C.x + W * 0.50, C.y - 0.55 * S, 1.3], [2.3, C.x + W * 0.60, C.y - 1.05 * S, 2.3], [3.05, C.x + W * 0.36, C.y - 1.15 * S, 3.1], [3.75, C.x - W * 0.12, C.y - 0.62 * S, 3.1], [4.35, C.x - W * 0.40, C.y - 1.15 * S, 2.6], [5.0, C.x - W * 0.52, C.y - 0.90 * S, 1.2], [5.9, lerp(C.x, M.x, 0.15), C.y - 0.30 * S, 0.3], [CAST, M.x, M.y, -0.6]]);
    const yaw = track([[0, -1.75], [1.1, -1.75], [1.8, -2.05], [2.4, -2.55], [2.85, -2.9], [3.3, -3.0], [4.1, -3.2], [4.6, -4.1], [5.2, -5.6], [5.9, -6.05], [CAST, -6.2]]), pitch = track([[0, 0], [2.9, 0], [3.25, 0.34], [3.7, 0.02], [4.1, -0.30], [4.45, 0], [CAST, 0]]);
    return { pivot: [0.0, 0.95, 0], rate: 1.75, steps: true, pose(r, t) {
      const ph = t * 1.75, leap = smooth(3.02, 3.32, t) * (1 - smooth(4.02, 4.32, t)), go = smooth(0, 0.7, t);
      const run = gallop(r, ph, 0.9 * (1 - leap), { stride: 0.86, lift: 0.26, neck: -0.12 + 0.22 * leap, head: 0.10 - 0.16 * leap });
      const fly = { foreL: F(0.20, 0.34, -1.5, -1.9), foreR: F(0.30, 0.42, -1.25, -1.7), hindL: F(-0.50, 0.20, -0.95, -1.5), hindR: F(-0.42, 0.14, -0.85, -1.4) };
      r.feet = blend(blend(stand(), run, go), fly, leap); r.bend('pelvis', -0.10 * leap).bend('chest', 0.06 * leap).bend('head', 0.04 * sin(t * 5)); tail(r, 2, () => [-0.5 * leap, 0.1 * sin(t * 9)]);
      return { p: path(t), yaw: yaw(t)[0], pitch: pitch(t)[0], bob: 0.055 * sin(TAU * (ph + 0.42)) * (1 - leap) * go };
    } };
  },
  /* runs a tight arc to the front of the page, plants its feet, howls, and tears back */
  wolf(E) {
    const { W, M, C, S } = E, y0 = C.y - 1.05 * S, path = track([[0, M.x, M.y, -0.6], [0.75, lerp(M.x, C.x, 0.42), lerp(M.y, C.y, 0.5), 0.0], [1.55, C.x - W * 0.54, C.y - 0.50 * S, 1.2], [2.15, C.x - W * 0.50, y0, 2.9], [2.62, C.x - W * 0.14, y0, 3.2], [2.9, C.x - W * 0.08, y0, 3.2], [4.55, C.x - W * 0.08, y0, 3.2], [4.95, C.x + W * 0.18, y0 + 0.1, 2.8], [5.5, C.x + W * 0.52, C.y - 0.65 * S, 1.4], [6.2, lerp(C.x + W * 0.5, M.x, 0.7), lerp(C.y, M.y, 0.6), 0.2], [CAST, M.x, M.y, -0.6]]);
    const yaw = track([[0, 3.5], [1.1, 3.55], [1.65, 4.3], [2.1, 5.5], [2.6, 5.95], [4.5, 5.95], [5.0, 6.25], [5.5, 7.0], [6.1, 7.6], [CAST, 7.7]]);
    const howl = track([[0, 0], [2.75, 0], [3.15, -0.22], [3.55, 1], [4.2, 1.04], [4.6, 0], [CAST, 0]]);
    let dist = []; const V = (t) => { const a = path(t), b = path(t + 0.02); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 0.02 / S; }; for (let i = 0, d = 0; i <= 240; i++) { dist.push(d); d += Math.max(0.0, V(i * CAST / 240)) * CAST / 240; }
    return { pivot: [0.0, 0.72, 0], rings: [3.45, 3.72, 4.0, 4.28].map((t) => ({ t, bone: 'head', at: [0.88, 0.90, 0], size: 2.3, kind: 1 })), pose(r, t) {
      const x = clamp(t / CAST) * 239.99, i = Math.floor(x), ph = lerp(dist[i], dist[i + 1], x - i) / 1.35, still = smooth(2.45, 2.85, t) * (1 - smooth(4.4, 4.7, t)), go = smooth(0, 0.6, t) * (1 - still), h = howl(t)[0];
      const run = gallop(r, ph, 0.85 * go, { stride: 0.74, lift: 0.17, neck: lerp(-0.22, 0, still), head: lerp(0.14, 0, still) });
      const plant = { hindL: F(-0.04, 0), hindR: F(0.10, 0), foreL: F(0.10, 0), foreR: F(-0.07, 0) };
      r.feet = blend(plant, run, go); r.bend('chest', 0.05 * h).bend('neck', 0.36 * h).bend('neck2', 0.38 * h).bend('head', 0.42 * h).bend('jaw', -0.34 * smooth(0.6, 1, h) - 0.12 * go);
      tail(r, 4, (k) => [(k ? 0.02 : -0.28) * go + 0.10 * sin(TAU * ph - k * 0.8) * go - 0.05 * h, 0.10 * sin(t * 4 - k * 0.7)]);
      return { p: path(t), yaw: yaw(t)[0], pitch: 0, bob: 0.045 * sin(TAU * (ph + 0.42)) * go };
    } };
  },
  /* pours itself through the page like water: a dive, a corkscrew across the front, a somersault, and up */
  otter(E) {
    const { W, M, C, S } = E, path = track([[0, M.x, M.y, -0.5], [0.7, lerp(M.x, C.x + W * 0.35, 0.6), M.y - 0.05 * S, 0.2], [1.35, C.x + W * 0.42, C.y - 0.35 * S, 1.2], [2.0, C.x + W * 0.46, C.y - 1.10 * S, 2.4], [2.75, C.x + W * 0.05, C.y - 1.35 * S, 3.0], [3.4, C.x - W * 0.42, C.y - 0.95 * S, 2.6], [3.85, C.x - W * 0.48, C.y - 0.20 * S, 2.2], [4.25, C.x - W * 0.15, C.y - 0.05 * S, 2.2], [4.6, C.x + W * 0.10, C.y - 0.65 * S, 2.2], [5.0, C.x - W * 0.25, C.y - 1.15 * S, 2.0], [5.45, C.x - W * 0.48, C.y - 0.75 * S, 1.2], [6.05, lerp(C.x, M.x, 0.05), C.y + 0.05 * S, 0.4], [CAST, M.x, M.y, -0.5]]);
    return { pivot: [0.0, 0.18, 0], swim: true, pose(r, t) {
      const w = (k, a) => a * sin(t * 8.5 - k * 0.85), turn = (n, z, y) => r.bend(n, z).turn(n, Y, y);
      const b = (T) => path(clamp(T, 0, CAST)), a0 = b(t - 0.16), a1 = b(t), a2 = b(t + 0.16), h0 = Math.atan2(a1[1] - a0[1], a1[0] - a0[0]), h1 = Math.atan2(a2[1] - a1[1], a2[0] - a1[0]); let curl = h1 - h0; curl -= TAU * Math.round(curl / TAU); curl = clamp(curl, -1.1, 1.1) * smooth(0.5, 1, t) * (1 - smooth(5.8, 6.3, t));
      const s = E.flip(t), c = curl * s * 0.30;
      turn('spine', w(1, 0.07) + c, 0); turn('chest', w(2, 0.09) + c, 0); turn('neck', w(3, -0.05) + c * 0.7, 0); turn('neck2', -0.05 + c * 0.5, 0); turn('head', 0.05 - w(3, 0.05), 0);
      tail(r, 5, (k) => [w(-1 - k, 0.13 + 0.05 * k) - c * 0.8, 0]);
      const pad = (o) => 0.5 + 0.5 * sin(t * 8.5 + o), arm = (o) => F(-0.16 - 0.10 * pad(o), 0.07 + 0.03 * pad(o + 1), -0.9, -1.1), foot = (o) => F(-0.14 - 0.13 * pad(o), 0.10 + 0.07 * pad(o + 1.6), -0.7 - 0.5 * pad(o), -0.5 * pad(o));
      r.feet = { foreL: arm(0), foreR: arm(2.6), hindL: foot(1), hindR: foot(1 + PI) };
      const roll = TAU * smooth(2.05, 3.35, t) + TAU * smooth(5.05, 6.05, t);
      return { p: a1, along: [a0, a2], roll, bob: 0 };
    } };
  },
  /* climbs, stoops, then sails straight over the page on open wings */
  phoenix(E) {
    const { W, H, M, C, S } = E, path = track([[0, M.x, M.y, -0.6], [0.7, lerp(M.x, C.x + W * 0.45, 0.5), M.y - 0.05 * S, 0.0], [1.5, C.x + W * 0.44, C.y + 0.02 * S, 0.8], [2.3, C.x + W * 0.40, C.y - 0.75 * S, 1.8], [3.0, C.x + W * 0.10, C.y - 1.35 * S, 2.8], [3.7, C.x - W * 0.22, C.y - 1.15 * S, 2.8], [4.4, C.x - W * 0.46, C.y - 0.60 * S, 1.8], [5.1, C.x - W * 0.40, C.y - 0.10 * S, 0.6], [5.8, lerp(C.x, M.x, 0.10), lerp(C.y, M.y, 0.6), 0.2], [6.45, lerp(C.x, M.x, 0.75), M.y, -0.2], [CAST, M.x, M.y, -0.6]]);
    const yaw = track([[0, -1.7], [0.9, -1.75], [1.6, -1.8], [2.2, -1.95], [2.9, -2.25], [3.6, -2.55], [4.4, -3.5], [5.0, -4.9], [5.6, -5.8], [6.3, -6.2], [CAST, -6.3]]), pitch = track([[0, 0.5], [0.9, 0.45], [1.6, 0.1], [2.2, -0.55], [2.9, -0.25], [3.6, 0.15], [4.3, 0.45], [5.0, 0.35], [5.8, 0.1], [CAST, 0.5]]), bank = track([[0, 0], [1.0, 0.1], [1.8, -0.5], [2.5, -0.55], [3.2, -0.15], [3.9, 0.1], [4.5, -0.6], [5.2, -0.6], [5.9, -0.1], [CAST, 0]]);
    const glide = (t) => smooth(2.05, 2.4, t) * (1 - smooth(3.55, 3.9, t)) * 0.92;
    let acc = [0]; for (let i = 1; i <= 240; i++) acc.push(acc[i - 1] + (CAST / 240) * (1.75 - 0.9 * glide(i * CAST / 240)));
    return { pivot: [0.05, 0.05, 0], embers: true, pose(r, t) {
      const x = clamp(t / CAST) * 239.99, i = Math.floor(x), ph = TAU * lerp(acc[i], acc[i + 1], x - i), g = glide(t), k = 1 - 0.85 * g;
      for (const [s, d] of [['L', 1], ['R', -1]]) {
        const up = (a, lag) => a * sin(ph - lag);
        r.turn('wing' + s, X, -d * (0.10 + 0.12 * g + k * up(0.72, 0))).turn('wing' + s, Y, d * (0.10 * k * cos(ph)));
        r.turn('elbow' + s, X, -d * (0.04 + k * (up(0.40, 0.95) - 0.06))).turn('elbow' + s, Y, d * k * 0.20 * Math.max(0, cos(ph - 0.3)));
        r.turn('wrist' + s, X, -d * (0.05 + 0.08 * g + k * up(0.46, 1.7))).turn('wrist' + s, Y, -d * k * 0.34 * Math.max(0, cos(ph - 0.3)));
      }
      r.bend('neck', -0.30 - 0.10 * g).bend('neck2', -0.18).bend('head', 0.34 + 0.05 * sin(ph)); r.bend('chest', 0.04 * k * sin(ph + 1));
      tail(r, 4, (q) => [0.07 * sin(t * 4.2 - q * 0.9) + (q ? 0 : -0.05), 0.09 * sin(t * 3.1 - q * 0.9)]);
      return { p: path(t), yaw: yaw(t)[0], pitch: pitch(t)[0], roll: bank(t)[0], bob: -0.06 * k * sin(ph + 0.6) };
    } };
  },
  /* drops onto the headline, pads along it, crouches, wriggles, and springs back at the mark */
  cat(E) {
    const { M, C, S, ledge, L, R: Rt } = E, y = ledge + 0.70 * S, x0 = L + 0.62 * S, x1 = Math.max(x0 + 0.5 * S, Math.min(Rt - 0.75 * S, C.x + 0.10 * S)), dir = 1;
    const path = track([[0, M.x, M.y, -0.5], [0.50, lerp(M.x, x0, 0.16), M.y + 0.10 * S, 0.0], [0.95, lerp(M.x, x0, 0.60), lerp(M.y, C.y, 0.6), 0.3], [1.4, x0, y, 0.5], [1.65, x0 + 0.06 * S, y, 0.5], [2.6, lerp(x0, x1, 0.42), y, 0.5], [3.9, x1, y, 0.5], [4.1, x1 + 0.01, y, 0.5], [5.15, x1 + 0.01, y, 0.5], [5.32, x1 + 0.10 * S, y + 0.15 * S, 0.5], [5.75, lerp(x1, M.x, 0.45), lerp(y, M.y, 0.72), 0.4], [6.25, lerp(x1, M.x, 0.85), M.y + 0.10 * S, 0.0], [CAST, M.x, M.y, -0.5]]);
    const yaw = track([[0, 3.6], [0.8, 3.4], [1.3, 5.2], [1.75, 6.0], [2.4, 6.1], [3.8, 6.0], [4.4, 5.85], [5.1, 6.0], [5.6, 6.2], [CAST, 6.6]]), pitch = track([[0, 0], [0.7, 0.05], [1.1, 0.25], [1.42, 0], [5.0, 0], [5.2, 0.45], [5.6, 0.5], [6.1, 0.15], [CAST, 0]]);
    let D = [0]; for (let i = 1; i <= 240; i++) { const a = path((i - 1) * CAST / 240), b = path(i * CAST / 240), t = i * CAST / 240; D.push(D[i - 1] + (t > 1.4 && t < 4.1 ? Math.abs(b[0] - a[0]) / S : 0)); }
    return { pivot: [0.0, 0.70, 0], prints: [1.6, 4.0], pose(r, t) {
      const x = clamp(t / CAST) * 239.99, i = Math.floor(x), ph = lerp(D[i], D[i + 1], x - i) / 0.50;
      const walk = smooth(1.55, 1.9, t) * (1 - smooth(3.7, 4.0, t)), low = smooth(3.95, 4.4, t) * (1 - smooth(5.12, 5.26, t)) * 0.9 + smooth(1.32, 1.45, t) * (1 - smooth(1.5, 1.85, t)) * 0.55, wig = smooth(4.35, 4.5, t) * (1 - smooth(4.95, 5.12, t)), air = smooth(5.15, 5.32, t) * (1 - smooth(6.0, 6.5, t)), drop = smooth(0.55, 0.85, t) * (1 - smooth(1.22, 1.4, t));
      const w = gait(ph, [0, 0.5, 0.75, 0.25], { duty: 0.62, stride: 0.40, lift: 0.08, fold: 0.5, mid: 0.02 }, { duty: 0.62, stride: 0.40, lift: 0.10, fold: 0.9, mid: 0.0, reach: 0.1, push: 0.3 });
      let f = blend(stand(), w, walk); for (const n of FEET) f[n] = { ...f[n], y: f[n].y + 0.29 * low, x: f[n].x + (n[0] === 'h' ? 0.10 : 0.03) * low };
      f = blend(f, { foreL: F(0.36, 0.32, 0.9, 0.7), foreR: F(0.30, 0.25, 0.8, 0.6), hindL: F(-0.34, -0.02, -0.7, -1.2), hindR: F(-0.27, 0.02, -0.6, -1.1) }, air); f = blend(f, { foreL: F(0.12, 0.02, 0.15, -0.3), foreR: F(0.16, 0.06, 0.2, -0.3), hindL: F(-0.10, 0.10, -0.4, -0.7), hindR: F(-0.05, 0.12, -0.4, -0.7) }, drop); r.feet = f;
      r.bend('spine', -0.04 * walk * sin(TAU * ph * 2)).bend('neck', -0.16 * walk - 0.50 * low + 0.05 * sin(TAU * ph * 2) * walk).bend('neck2', -0.12 * walk + 0.10 * low).bend('head', 0.24 * walk + 0.46 * low + 0.15 * air);
      r.turn('pelvis', Y, 0.13 * wig * sin(t * 27)).turn('spine', Y, -0.13 * wig * sin(t * 27)).turn('head', Y, -0.35 * smooth(4.0, 4.3, t) * (1 - smooth(4.6, 4.8, t))).bend('pelvis', -0.10 * low).bend('spine', 0.08 * low);
      tail(r, 6, (k) => [(k ? 0.05 : 0.5) * walk + 0.10 * sin(t * 2.6 - k * 0.7) - (k ? -0.02 : 0.25) * low - 0.12 * air, (0.10 + 0.13 * low) * sin(t * (3 + 2 * low) - k * 0.75)]);
      return { p: path(t), yaw: yaw(t)[0], pitch: pitch(t)[0], bob: -0.29 * low + 0.012 * walk * sin(TAU * ph * 2) };
    } };
  },
};

export function choreograph(id, head, env) {
  const rig = new Rig(head), E = { ...env, S: env.S * head.size }; let memo = 1;
  E.flip = () => memo;
  const D = DANCES[id](E), pivot = new THREE.Vector3(...D.pivot), e = new THREE.Quaternion(), out = new Float32Array(head.names.length * 12);
  const pose = (t) => {
    rig.reset(); const s = D.pose(rig, t), q = new THREE.Quaternion();
    if (s.along) {                                                                 // swimmers point where they are going, belly down
      const [a, b] = s.along, d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], (b[2] - a[2]) * 0.8); if (d.lengthSq() < 1e-6) d.set(1, 0, 0); d.normalize();
      const front = new THREE.Vector3(1, 0, 0.0), k = smooth(0.1, 0.9, t) * (1 - smooth(CAST - 0.9, CAST - 0.1, t)); d.lerp(front, 1 - k).normalize();
      const side = new THREE.Vector3().crossVectors(d, Y); if (side.lengthSq() < 0.02) side.set(0, 0, 1); side.normalize(); if (D.last && side.dot(D.last) < 0 && Math.abs(d.y) > 0.8) side.negate(); D.last = side.clone();
      const up = new THREE.Vector3().crossVectors(side, d); q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(d, up, side));
      memo = 1; if (s.roll) q.multiply(e.setFromAxisAngle(X, s.roll));
    } else { q.setFromAxisAngle(Y, s.yaw).multiply(e.setFromAxisAngle(Z, s.pitch || 0)); if (s.roll) q.multiply(e.setFromAxisAngle(X, s.roll)); }
    const size = E.S * (0.50 + 0.50 * smooth(0.25, 1.45, t) * (1 - smooth(5.75, CAST - 0.15, t)));   // it grows as it leaves the mark
    rig.solve({ q, p: new THREE.Vector3(s.p[0], s.p[1] + s.bob * size, s.p[2]) }, size, pivot, out);
    return out;
  };
  return { pose, S: E.S, dance: D, rig };
}
