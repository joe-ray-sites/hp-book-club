/* The Deathly Hallows in three.js: the loading screen, and the mark that lives on Home and casts a Patronus.
   Wand, stone and cloak arrive together from the three corners of a triangle (north, east, west), hang apart for a breath,
   then melt into one mark. It lights like a Patronus and its light comes at you as an aurora in the mark's own shape; you fly
   through the stone, down the light and out on to Home, where the mark sweeps in to its corner. There it turns into one of five animals, which has the page to itself for five seconds.

   Every frame is a pure function of t (seconds), so renderAt(t) can draw any moment. One canvas does all of it. */
import * as THREE from './three.module.min.js';
import { choreograph, FORM, RUN, OUT, CAST, ORDER } from './patronus.js';
export { ORDER, CAST, FORM, RUN };

/* ── the timetable ── */
const FLY = [0.25, 2.15], JOIN = 2.95, LIGHT = [3.0, 3.8], POUR = 3.45, FLIGHT = [3.95, 5.20], OPEN = [4.68, 5.80], ARRIVE = [5.25, 6.50];
export const OPENS = OPEN[0], LANDED = ARRIVE[1], FIRST_CAST = LANDED + 0.75, TITLE = [1.5, 2.6, 3.4, 3.85];
const PX = 100, CAM = 14, RATE = 60, RINGS = 28;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, u) => a + (b - a) * u;
const smooth = (a, b, x) => { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); };

/* The mark is 100x100, y down; here 2x2, y up, centred on the middle of its box. */
const px = (x, y) => [(x - 50) / 50, (50 - y) / 50], APEX = px(50, 18.42), BR = px(89.16, 84.21), BL = px(10.84, 84.21), STONE = px(50, 61.95), RAD = 22.26 / 50, BAR = 2.75 / 50, MID = [0, (APEX[1] + BR[1]) / 2], EYE = [0.20, STONE[1]];   // EYE: where the flight goes through, one half of the stone

const NOISE = `
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
  float fbm(vec2 p){ float a = 0.5, v = 0.0; for (int i = 0; i < 4; i++){ v += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.1; a *= 0.5; } return v; }`;
/* Bones are baked into a texture, a row every 1/60 s, so any point of the animal can be asked for at any moment: that is how
   fur lags behind the body and light is left hanging where the animal was. */
const BONES = `
  uniform highp sampler2D uBones; uniform float uRows;
  mat3x4 boneRow(vec3 b, vec3 w, int r){ mat3x4 m = mat3x4(0.0); for (int k = 0; k < 3; k++) { int c = int(b[k] + 0.5) * 3; m[0] += texelFetch(uBones, ivec2(c, r), 0) * w[k]; m[1] += texelFetch(uBones, ivec2(c + 1, r), 0) * w[k]; m[2] += texelFetch(uBones, ivec2(c + 2, r), 0) * w[k]; } return m; }
  mat3x4 boneAt(vec3 b, vec3 w, float t){ float r = clamp(t * ${RATE.toFixed(1)}, 0.0, uRows - 1.01); int i = int(r); float f = r - float(i); mat3x4 a = boneRow(b, w, i), c = boneRow(b, w, i + 1); return mat3x4(mix(a[0], c[0], f), mix(a[1], c[1], f), mix(a[2], c[2], f)); }
  mat3x4 boneNear(vec3 b, vec3 w, float t){ return boneRow(b, w, int(clamp(t * ${RATE.toFixed(1)} + 0.5, 0.0, uRows - 1.0))); }
  vec3 put(mat3x4 m, vec3 p){ return vec4(p, 1.0) * m; }
  vec3 spin(mat3x4 m, vec3 n){ return vec4(n, 0.0) * m; }`;
const LIGHT_OUT = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };   // rgb is light, a is how much page it hides

/* each animal's own light: the deep of the body, its glow, the edge, and what it leaves behind it */
const TINT = {
  stag: { deep: 0x1d5f9c, glow: 0x8fd0ff, edge: 0xf2fbff, trail: 0x9fdcff }, wolf: { deep: 0x3b5d93, glow: 0xb4c8f4, edge: 0xffffff, trail: 0xc2d4ff },
  otter: { deep: 0x0f6f86, glow: 0x7be9e6, edge: 0xf0fffd, trail: 0x8ff5ea }, phoenix: { deep: 0x2a6a94, glow: 0xa8e4f2, edge: 0xfff3d2, trail: 0xffdf9e }, cat: { deep: 0x5a4fa6, glow: 0xb9b2ff, edge: 0xfaf6ff, trail: 0xcfc4ff },
};

/* ── the mark's three pieces ── each centred on itself so it can tumble */
function mitred(points, r, rows = 1) {                                               // round bars meeting in sharp corners
  const pos = [], nor = [], idx = [], M = 16, n = points.length;
  for (let e = 0; e < n; e++) {
    const a = points[e], b = points[(e + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), ex = dx / l, ey = dy / l, nx = -ey, ny = ex, z = points[(e + n - 1) % n], y = points[(e + 2) % n];
    const cut = (p, q, o) => { const vx = o[0] - p[0], vy = o[1] - p[1], m = Math.hypot(vx, vy), c = (vx * (q[0] - p[0]) + vy * (q[1] - p[1])) / m / Math.hypot(q[0] - p[0], q[1] - p[1]); return 1 / Math.tan(Math.acos(c) / 2); };
    const s0 = cut(a, b, z), s1 = cut(b, a, y), side = Math.sign((z[0] - a[0]) * nx + (z[1] - a[1]) * ny), base = pos.length / 3;
    for (let i = 0; i <= rows; i++) for (let j = 0; j < M; j++) {
      const h = (j / M) * 6.28319, u = Math.cos(h) * r, v = Math.sin(h) * r, s = lerp(u * side * s0, l - u * side * s1, i / rows);
      pos.push(a[0] + ex * s + nx * u, a[1] + ey * s + ny * u, v); nor.push(nx * Math.cos(h), ny * Math.cos(h), Math.sin(h));
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < M; j++) { const p = base + i * M + j, q = base + i * M + ((j + 1) % M); idx.push(p, q, p + M, q, q + M, p + M); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g;
}
function wandGeo(len, r) {                                                           // a turned wand that can smooth itself into a plain bar (knob 1 -> 0)
  const N = 90, M = 16, pos = [], nor = [], alt = [], idx = [];
  const turned = (u) => { const b = (c, w, h) => h * Math.exp(-Math.pow((u - c) / w, 2)); return r * (0.98 - 0.62 * smooth(0.2, 1, u) + b(0.02, 0.018, 0.75) + b(0.09, 0.03, 0.55) + b(0.17, 0.022, 0.8) + b(0.235, 0.014, 0.5) + b(0.40, 0.02, 0.4) + b(0.60, 0.014, 0.3)) * smooth(-0.02, 0.012, u); };
  for (let i = 0; i <= N; i++) for (let j = 0; j < M; j++) { const u = i / N, h = (j / M) * 6.28319; pos.push(Math.cos(h) * r, (u - 0.5) * len, Math.sin(h) * r); nor.push(Math.cos(h), 0, Math.sin(h)); alt.push(turned(u) / r); }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) { const a = i * M + j, b = i * M + ((j + 1) % M); idx.push(a, a + M, b, b, a + M, b + M); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('turned', new THREE.Float32BufferAttribute(alt, 1)); g.setIndex(idx); return g;
}

function unpack(buf) {
  const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))); let o = 4 + n;
  const take = (T, count) => { const a = new T(buf, o, count); o += count * T.BYTES_PER_ELEMENT; return a; }, V = head.verts, P = head.points;
  const body = { pos: take(Int16Array, V * 4), nor: take(Int8Array, V * 4), bone: take(Uint8Array, V * 4), wt: take(Uint8Array, V * 4), uv: take(Int8Array, V * 4), index: take(Uint16Array, head.index + (head.index % 2)) };
  return { head, body, pts: { pos: take(Int16Array, P * 4), nor: take(Int8Array, P * 4), comb: take(Int8Array, P * 4), bone: take(Uint8Array, P * 4), wt: take(Uint8Array, P * 4) } };
}

/* spot() gives { x, y, size } in px: where the mark lives on Home. ledge() gives { y, left, right }: the headline.
   colours: { metal, house, ink } css colours. base: where the .bin files are. */
export function createHallows(canvas, { spot, ledge, stage, colours, base = new URL('../patronus/', import.meta.url).href }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  renderer.autoClear = false; renderer.setClearColor(0, 0); renderer.outputColorSpace = THREE.LinearSRGBColorSpace; THREE.ColorManagement.enabled = false;
  const trash = [], keep = (x) => { trash.push(x); return x; }, uT = { value: 0 }, uPx = { value: 1 };
  const camera = new THREE.PerspectiveCamera(50, 1, 1, 60); camera.position.z = CAM;
  const make = (o) => keep(new THREE.ShaderMaterial({ ...LIGHT_OUT, ...o })), mesh = (scene, geo, mat, order = 0) => { const m = new THREE.Mesh(geo, mat); m.frustumCulled = false; m.renderOrder = order; scene.add(m); return m; };

  /* ── the page behind: the house's dark, the aurora, the hush that falls while a Patronus is out ── */
  const back = new THREE.Scene(), skyU = { uT, c: { value: new THREE.Vector2() }, view: { value: new THREE.Vector2(1, 1) }, off: { value: new THREE.Vector2() }, win: { value: new THREE.Vector2(1, 1) }, dpr: { value: 1 }, k: { value: 1 }, ground: { value: 1 }, power: { value: 0 }, foc: { value: new THREE.Vector2() }, k0: { value: 1 }, dl: { value: 1 }, head: { value: 1 }, back: { value: 1 }, run: { value: 0 }, night: { value: 0 }, tube: { value: 0 }, open: { value: -1 }, flare: { value: 0 }, halo: { value: 0 }, white: { value: 0 }, hush: { value: 0 }, house: { value: new THREE.Color(colours.house) }, ink: { value: new THREE.Color(colours.ink) } };
  mesh(back, keep(new THREE.PlaneGeometry(2, 2)), make({
    depthTest: false, uniforms: skyU, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: NOISE + `
      uniform float uT, dpr, k, ground, power, halo, white, hush, k0, dl, head, back, run, night, tube, open, flare; uniform vec2 c, view, off, win, foc; uniform vec3 house, ink;
      float seg(vec2 p, vec2 a, vec2 b){ vec2 q = p - a, d = b - a; return length(q - d * clamp(dot(q, d) / dot(d, d), 0.0, 1.0)); }
      float hallows(vec2 p){ vec2 A = vec2(${APEX.map((v) => v.toFixed(4))}), B = vec2(${BR.map((v) => v.toFixed(4))}), C = vec2(${BL.map((v) => v.toFixed(4))});
        return max(0.0, min(min(min(seg(p, A, B), seg(p, B, C)), min(seg(p, C, A), seg(p, A, vec2(0.0, B.y)))), abs(length(p - vec2(0.0, ${STONE[1].toFixed(4)})) - ${RAD.toFixed(4)})) - ${BAR.toFixed(3)}); }
      const vec2 Q = vec2(${EYE.map((v) => v.toFixed(3))});
      /* The aurora is the mark itself, drawn out towards you. Distance d runs from the mark (dl) to your eye (0); at each distance the
         light has the mark's own shape, so cloak, stone and wand become long sheets that spread as they come. */
      vec3 sheets(vec2 pm){
        vec3 sum = vec3(0.0); float j = hash(gl_FragCoord.xy * 0.731 + 3.1);
        for (int i = 0; i < 26; i++) {
          float d = mix(back, head, (float(i) + j) / 26.0), gone = max(0.0, back - d), z = d * 5.5 + run; vec2 s = Q + pm * d;
          s += (vec2(noise(vec2(z * 0.8, 3.0)), noise(vec2(z * 0.8, 17.0))) - 0.5) * 0.42 * gone + (vec2(noise(s * 1.7 + z * 0.35), noise(s * 1.7 + 9.0 - z * 0.35)) - 0.5) * 0.55 * gone;
          float e = hallows(s), fine = noise(s * 11.0 + 3.0), beat = 0.30 + 0.95 * pow(noise(vec2(z * 1.15, 5.0 + s.x * 1.3)), 1.5);
          vec3 col = mix(vec3(0.62, 0.95, 1.0), vec3(0.16, 1.0, 0.62), smoothstep(0.02, 0.35, gone)); col = mix(col, vec3(0.16, 0.62, 1.0), smoothstep(0.40, 0.72, gone)); col = mix(col, vec3(0.58, 0.34, 1.0), smoothstep(0.70, 0.98, gone));
          sum += col * (exp(-e * 17.0) * (0.25 + 1.3 * fine * fine) * beat + exp(-e * 3.6) * 0.13 * beat) * smoothstep(0.0, 0.05, d - head + 0.02); }
        return sum * (back - head) / 26.0; }
      /* what is left once you are through: curtains lining the way ahead, all running out of the same point */
      vec3 way(vec2 p, float r){
        vec2 a = p / max(r, 0.001); float A = acos(clamp(a.y, -1.0, 1.0)) * 1.5 + a.x * 0.9, z = 1.7 / (r + 0.22) + run * 0.55, f = fbm(vec2(A * 1.5 + 0.35 * sin(z * 0.9), z * 0.42)), g = fbm(vec2(A * 2.6 + 7.0, z * 0.30 + 4.0));
        float rib = pow(1.0 - abs(2.0 * f - 0.95), 5.0), ray = pow(noise(vec2(A * 17.0, z * 0.35)), 2.0), dust = pow(noise(vec2(A * 46.0, z * 1.7 + run * 0.8)), 11.0);
        vec3 col = mix(vec3(0.14, 1.0, 0.62), vec3(0.18, 0.60, 1.0), smoothstep(0.35, 0.65, g)); col = mix(col, vec3(0.60, 0.36, 1.0), smoothstep(0.58, 0.78, g) * 0.8);
        return (col * (rib * (0.35 + 1.1 * ray) + 0.16 * f + 0.20 * ray) + vec3(0.8, 1.0, 1.0) * dust * 1.6) * smoothstep(0.0, 1.3, r) + vec3(0.55, 0.95, 1.0) * exp(-r * 1.1) * 1.5; }
      void main(){
        vec2 q = off + vec2(gl_FragCoord.x / dpr, win.y - gl_FragCoord.y / dpr), p = vec2(q.x - c.x, c.y - q.y) / ${PX.toFixed(1)}, m = p / k; float r = length(p);
        vec2 e = (q / view - vec2(0.5, 0.38)) / vec2(1.2, 0.9); vec3 dark = mix(house, ink, smoothstep(0.0, 0.72, length(e))) + (hash(gl_FragCoord.xy) - 0.5) / 120.0;
        vec3 light = vec3(0.0); float d = halo + power > 0.0 ? hallows(m) : 9.0;
        if (halo > 0.0) { float breathe = 0.85 + 0.3 * fbm(m * 2.2 + vec2(0.0, -uT * 0.9)); light += (vec3(0.35, 0.78, 1.0) * exp(-d * 5.0) * 0.55 + vec3(0.30, 0.85, 0.85) * exp(-d * 1.7) * 0.30 * breathe) * halo; }
        vec2 pf = vec2(q.x - foc.x, foc.y - q.y) / ${PX.toFixed(1)}; float rf = length(pf), shut = 1.0;
        dark = mix(dark, vec3(0.006, 0.022, 0.058), night);
        if (power > 0.0) {
          vec3 l = sheets(pf / k0) * 3.3; if (tube > 0.0) l += way(pf, rf) * tube;
          if (open > -0.9) { vec2 a = pf / max(rf, 0.001); float edge = rf + (fbm(a * 1.6 + vec2(uT * 0.5, 2.0)) - 0.5) * (0.22 + open * 0.42); shut = smoothstep(open, open + 0.5 + open * 0.28, edge); l = l * shut + vec3(0.45, 1.0, 0.86) * shut * exp(-max(edge - open, 0.0) * 1.3) * 0.75; }
          light += l * power + vec3(0.62, 1.0, 0.94) * flare * (0.12 + 2.4 * exp(-rf * 0.55)) * shut; }
        light = 1.0 - exp(-light * 1.25);
        light = mix(light, vec3(0.90, 1.0, 0.985), white);
        float gr = ground * shut, hide = max(gr, white * 0.96); vec3 col = dark * gr * (1.0 - white);
        float hs = hush * (0.62 + 0.14 * smoothstep(0.0, 1.0, length(q / view - 0.5)));
        gl_FragColor = vec4(mix(vec3(0.012, 0.035, 0.085) * hs, col, gr) + light, max(hide, hs)); }`,
  }));

  /* ── the mark ── */
  const front = new THREE.Scene(), mark = new THREE.Group(), markU = { uT, metal: { value: new THREE.Color(colours.metal) }, ghost: { value: 0 }, gone: { value: 0 } }; front.add(mark);
  const metalFrag = NOISE + `
    uniform float uT, ghost, gone, hot, fade; uniform vec3 metal; varying vec3 vN, vP, vV;
    void main(){
      float g = fbm(vP.xy * 3.2 + 4.0) * 0.75 + noise(vP.xy * 17.0) * 0.25; if (gone > 0.0 && g < gone * 1.15) discard;
      vec3 n = normalize(vN), v = normalize(vV), r = reflect(-v, n); float up = r.y * 0.5 + 0.5, face = max(0.0, dot(n, v)), rim = pow(1.0 - face, 2.4);
      float studio = smoothstep(0.42, 0.60, up) * 0.55 + smoothstep(0.74, 0.80, up) * 0.75 + smoothstep(0.30, 0.0, up) * 0.18, key = max(0.0, dot(n, normalize(vec3(-0.45, 0.75, 0.6))));
      vec3 c = metal * (0.20 + 0.55 * key + studio) + vec3(1.0, 0.96, 0.88) * pow(max(0.0, dot(r, normalize(vec3(-0.4, 0.8, 0.75)))), 40.0) * 0.8 + metal * rim * 0.35;
      float churn = fbm(vP.xy * 2.6 + vec2(uT * 0.35, -uT * 0.6)), core = 0.45 + 0.9 * churn * churn + rim * 0.8;
      vec3 lit = mix(vec3(0.42, 0.80, 0.97), vec3(1.0), clamp(core * 1.15, 0.0, 1.0)); c = mix(c, lit, ghost);
      c += (metal * 0.8 + vec3(0.45, 0.38, 0.28)) * hot; if (gone > 0.0) c += vec3(0.6, 0.95, 1.0) * (1.0 - smoothstep(0.0, 0.14, g - gone * 1.15)) * 1.3;
      gl_FragColor = vec4(c, 1.0) * fade; }`;
  const piece = (geo, home, extra = '') => { const u = { ...markU, hot: { value: 0 }, fade: { value: 1 }, knob: { value: 0 }, at: { value: new THREE.Vector3(...home, 0) } }; const m = mesh(mark, keep(geo), keep(new THREE.ShaderMaterial({ uniforms: u, transparent: true, premultipliedAlpha: true, fragmentShader: metalFrag,
    vertexShader: `${extra ? 'attribute float turned;' : ''} uniform float knob; uniform vec3 at; varying vec3 vN, vP, vV; void main(){ vec3 p = position; ${extra} vP = p + at; vN = normalMatrix * normal; vec4 q = modelViewMatrix * vec4(p, 1.0); vV = -q.xyz; gl_Position = projectionMatrix * q; }` })), 2); return { m, u, home }; };
  const tri = [APEX, BR, BL], cen = [0, (APEX[1] + 2 * BR[1]) / 3], wandLen = APEX[1] - BR[1] + BAR * 0.6;
  const cloak = piece(mitred(tri.map((p) => [p[0] - cen[0], p[1] - cen[1]]), BAR, 24), cen), stone = piece(new THREE.TorusGeometry(RAD, BAR, 16, 96), STONE), wand = piece(wandGeo(wandLen, BAR), MID, 'p.xz *= mix(1.0, turned, knob);');
  const PIECES = [ { ...wand, dir: [0, 1], tumble: [0.6, 5.5, -2.2] }, { ...stone, dir: [0.94, -0.34], tumble: [2.6, 6.6, 0.8] }, { ...cloak, dir: [-0.94, -0.34], tumble: [-1.7, -4.4, 2.6] } ];

  /* where motes sit on the mark: spread along its bars by length */
  const segs = [[APEX, BR], [BR, BL], [BL, APEX], [APEX, [0, BR[1]]]], lens = segs.map(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1])), total = lens.reduce((a, b) => a + b, 0) + RAD * 6.283;
  const onMark = (u) => { let s = u * total; for (let i = 0; i < 4; i++) { if (s < lens[i]) return [lerp(segs[i][0][0], segs[i][1][0], s / lens[i]), lerp(segs[i][0][1], segs[i][1][1], s / lens[i])]; s -= lens[i]; } const a = s / RAD; return [STONE[0] + Math.sin(a) * RAD, STONE[1] + Math.cos(a) * RAD]; };

  /* ── motes: they trail the pieces in, and burst when the three become one ── */
  const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
  { const N = 520, a = [], b = [], w = []; for (let i = 0; i < N; i++) { const [x, y] = onMark(rnd()), h = rnd() * 6.283, v = 0.25 + rnd() * 1.5; a.push(x, y, 0); b.push(Math.cos(h) * v + x * 0.7, Math.sin(h) * v + (y + 0.2) * 0.7, (rnd() - 0.3) * 1.4); w.push(rnd(), rnd()); }
    const g = keep(new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); g.setAttribute('vel', new THREE.Float32BufferAttribute(b, 3)); g.setAttribute('r', new THREE.Float32BufferAttribute(w, 2));
    const m = new THREE.Points(g, make({ depthTest: false, uniforms: { uT, uPx, metal: markU.metal }, vertexShader: `attribute vec3 vel; attribute vec2 r; uniform float uT, uPx; varying float vA; void main(){ float s = uT - ${JOIN.toFixed(2)} - r.x * 0.06; vA = s < 0.0 ? 0.0 : exp(-2.4 * s * (0.6 + r.y)); vec3 p = position + vel * (1.0 - exp(-2.6 * max(s, 0.0))) * 0.75; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); gl_PointSize = uPx * (1.5 + 3.5 * r.y * vA); }`, fragmentShader: 'varying float vA; uniform vec3 metal; void main(){ float d = 1.0 - length(gl_PointCoord * 2.0 - 1.0); if (d <= 0.0 || vA < 0.01) discard; gl_FragColor = vec4(mix(metal, vec3(1.0), 0.5) * d * vA * 1.3, 0.0); }' })); m.frustumCulled = false; m.renderOrder = 4; mark.add(m); front.userData.burst = m; }

  /* ── the Patronus ── */
  const ghost = new THREE.Scene(), zoo = {}, castU = { uT: { value: 0 }, uBones: { value: null }, uRows: { value: 2 }, uPx, uS: { value: 1 }, form: { value: 0 }, leave: { value: 0 }, deep: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, edge: { value: new THREE.Color() }, trail: { value: new THREE.Color() }, uEye: { value: new THREE.Vector3() }, uMark: { value: new THREE.Matrix4() }, uAge: { value: 0 }, kind: { value: 0 } };
  const bodyV = BONES + `attribute vec4 bone, wt, tex; uniform float uT; varying vec3 vN, vV, vR, vUv3; void main(){ vec3 w = wt.xyz / max(0.001, wt.x + wt.y + wt.z), p0 = position; vUv3 = vec3(tex.xy, tex.z * 4.0); float lag = vUv3.z > 1.5 ? vUv3.x * (vUv3.z > 2.5 ? 0.30 : 0.07) : 0.0; mat3x4 m = boneAt(bone.xyz, w, uT - lag); vR = p0; vN = spin(m, normal); vec4 q = viewMatrix * vec4(put(m, p0), 1.0); vV = -q.xyz; gl_Position = projectionMatrix * q; }`;
  const gate = 'float g = fbm(vR.xy * 5.0 + vR.z * 3.0) * 0.8 + noise(vR.xy * 26.0) * 0.2, have = min(form, 1.0 - leave); if (g > have * 1.12) discard;';
  const depthMat = keep(new THREE.ShaderMaterial({ uniforms: castU, side: THREE.DoubleSide, vertexShader: bodyV, colorWrite: false, fragmentShader: NOISE + `uniform float form, leave; varying vec3 vR, vUv3; void main(){ if (vUv3.z > 1.5) discard; ${gate} gl_FragColor = vec4(0.0); }` }));
  const bodyMat = make({ uniforms: castU, side: THREE.DoubleSide, vertexShader: bodyV, depthFunc: THREE.LessEqualDepth, fragmentShader: NOISE + `
    uniform float uT, form, leave; uniform vec3 deep, glow, edge, uEye; varying vec3 vN, vV, vR, vUv3;
    void main(){ ${gate}
      vec3 n = normalize(vN), v = normalize(vV); if (dot(n, v) < 0.0) n = -n; float face = dot(n, v), rim = pow(1.0 - face, 1.7), key = clamp(dot(n, normalize(vec3(-0.35, 0.85, 0.45))) * 0.5 + 0.5, 0.0, 1.0);
      float mist = fbm(vR.xy * 4.2 + vec2(uT * 0.9, -uT * 0.25) + vR.z * 2.0), vein = pow(1.0 - abs(2.0 * fbm(vR.xy * 6.5 + vec2(uT * 0.7, 3.0) + vR.z * 4.0) - 1.0), 5.0);
      vec3 c; float a;
      if (vUv3.z > 1.5) {                                                                     // a feather: a bright quill, barbs, a tip that thins to nothing
        float along = vUv3.x, across = abs(vUv3.y), barb = 0.6 + 0.4 * sin(along * 90.0 - across * 26.0), tip = 1.0 - smoothstep(vUv3.z > 2.5 ? 0.35 : 0.72, 1.0, along), k = (0.30 + 0.85 * exp(-across * 7.0) + 0.45 * smoothstep(0.62, 0.95, across)) * barb;
        c = mix(deep * 0.8 + glow * 0.3, edge, clamp(k * 0.8 + 0.25 * mist, 0.0, 1.0)) * (0.40 + 0.6 * k); a = tip * (1.0 - smoothstep(0.93, 1.0, across)); c *= a; gl_FragColor = vec4(c, a * 0.42); 
      } else {
        float shade = 0.02 + 0.80 * pow(key, 2.4) + 0.24 * mist; c = mix(deep * 0.55, glow, clamp(shade, 0.0, 1.0)); c += edge * rim * 0.80 + glow * vein * 0.22; if (vUv3.z > 0.5) c = mix(c, edge, 0.55);
        vec3 ey = vec3(vR.xy, abs(vR.z)) - uEye; float eye = length(ey); c = mix(c, vec3(0.01, 0.04, 0.10), (1.0 - smoothstep(0.011, 0.018, eye)) * 0.9); c += vec3(1.0) * (1.0 - smoothstep(0.002, 0.0065, length(ey - vec3(0.004, 0.006, 0.004))));
        a = 0.86; gl_FragColor = vec4(min(c, vec3(1.25)) * 0.94, a); }
      gl_FragColor.rgb += edge * (1.0 - smoothstep(0.0, 0.09, have * 1.12 - g)) * step(have, 0.995) * 0.9; }` });
  /* fur: fine lines of light combed off the skin; the far end of each is where the skin was a moment ago */
  const SEG = 7, furV = `attribute float s; attribute vec4 iPos, iNor, iComb, iBone, iWt; attribute vec4 iR; uniform float uT, uS, form, leave; varying float vA; varying float vS;` + BONES + `
    void main(){ vec3 w = iWt.xyz / max(0.001, iWt.x + iWt.y + iWt.z); float wisp = step(0.90, iR.x), len = iPos.w * (0.45 + 0.9 * iR.y) * (1.0 + 1.3 * wisp), lag = s * s * (0.035 + 0.075 * iR.z + wisp * 0.20), wave = uT * 5.0 + iR.w * 6.28 - s * 3.0;
      mat3x4 m = boneNear(iBone.xyz, w, uT - lag); vec3 p = iPos.xyz + iNor.xyz * len * (0.55 * s - 0.25 * s * s) + iComb.xyz * len * s + vec3(sin(wave), cos(wave * 0.9), sin(wave * 1.1 + 2.0)) * len * 0.12 * s * s;
      vec3 q = put(m, p); vec3 vw = normalize(cameraPosition - q); float side = dot(normalize(spin(m, iNor.xyz)), vw);
      float on = smoothstep(iR.y * 0.5 + 0.3, iR.y * 0.5 + 0.5, form) * (1.0 - smoothstep(iR.z * 0.5, iR.z * 0.5 + 0.25, leave)); vS = s; vA = on * step(0.001, iPos.w) * (0.13 + 0.87 * pow(1.0 - abs(side), 1.6)) * (0.65 + 0.5 * iR.w); gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0); }`;
  const furMat = make({ uniforms: castU, vertexShader: furV, fragmentShader: 'uniform vec3 glow, edge; varying float vA, vS; void main(){ float a = vA * (1.0 - vS) * smoothstep(-0.05, 0.12, vS); gl_FragColor = vec4(mix(edge, glow, vS) * a * 0.62, a * 0.10); }' });
  /* motes: at first the mark, then the animal, then the mark again; the rest are shed and hang where they fell */
  const moteV = `attribute vec4 iPos, iNor, iBone, iWt, iR; attribute vec2 iMark; uniform float uT, uPx, uS, kind; uniform mat4 uMark; varying float vA; varying float vK; varying float vH;` + NOISE + BONES + `
    void main(){ vec3 w = iWt.xyz / max(0.001, iWt.x + iWt.y + iWt.z); float id = iR.x; vec3 q; float size; vK = 0.0; vH = iR.y;
      float a = clamp((uT - iR.y * 0.42) / 0.72, 0.0, 1.0), z = clamp((uT - ${(FORM + RUN).toFixed(2)} + 0.12 - iR.z * 0.40) / 0.80, 0.0, 1.0), e = a * a * (3.0 - 2.0 * a), f = z * z * (3.0 - 2.0 * z);
      if (id < 0.62) {
        vec3 home = (uMark * vec4(iMark, (iR.w - 0.5) * 0.08, 1.0)).xyz, there = put(boneNear(iBone.xyz, w, uT), iPos.xyz + iNor.xyz * 0.012); float k = e * (1.0 - f), sw = sin(3.1416 * k);
        q = mix(home, there, k); float h = iR.w * 6.283 + uT * 3.2; q += vec3(cos(h), sin(h), sin(h * 0.7)) * sw * (0.18 + 0.42 * iR.z) * uS;
        float edgeOn = smoothstep(0.0, 0.12, uT) * (1.0 - smoothstep(${(CAST - 0.14).toFixed(2)}, ${CAST.toFixed(2)}, uT)), rest = 0.03 + 0.55 * pow(noise(vec2(iR.w * 90.0, uT * 3.0)), 5.0); vA = edgeOn * mix(rest, 1.0, clamp(sw * 1.6 + (1.0 - k) * 0.8, 0.0, 1.0)); size = 1.5 + 2.1 * iR.y + sw * 1.8;
      } else {
        if (kind > 1.5 && kind < 2.5 && iR.w > 0.55) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vA = 0.0; return; } float L = kind > 2.5 ? 1.7 : 1.15, born = (floor((uT + iR.y * L) / L) - iR.y) * L, age = uT - born, u = age / L; mat3x4 m = boneNear(iBone.xyz, w, born); vec3 n = normalize(spin(m, iNor.xyz));
        q = put(m, iPos.xyz + iNor.xyz * 0.02); float h = iR.w * 6.283 + age * 2.0; vec3 drift = n * 0.22 + vec3(cos(h), sin(h * 1.3), sin(h)) * 0.10;
        if (kind < 0.5) drift.y += 0.10; else if (kind < 1.5) drift.y += 0.02; else if (kind < 2.5) drift.y += 0.55; else if (kind < 3.5) drift.y -= 0.42 * u + 0.05; else drift.y += 0.16;
        q += drift * age * uS; float ok = smoothstep(0.75, 1.1, born) * (1.0 - smoothstep(${(FORM + RUN - 0.25).toFixed(2)}, ${(FORM + RUN + 0.1).toFixed(2)}, born)); float tw = 0.55 + 0.45 * sin(uT * 14.0 + iR.w * 40.0);
        vA = ok * smoothstep(0.0, 0.06, u) * pow(1.0 - u, 1.6) * tw; vK = 1.0; size = (kind > 1.5 && kind < 2.5) ? 3.0 + 7.0 * iR.z * iR.z : 1.6 + 3.2 * iR.z * iR.z * (1.0 - u); if (kind > 1.5 && kind < 2.5) vK = 2.0; }
      gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0); gl_PointSize = uPx * size * ${CAM.toFixed(1)} / gl_Position.w; if (vA < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`;
  const moteMat = make({ depthTest: false, uniforms: castU, vertexShader: moteV, fragmentShader: 'uniform vec3 edge, trail; varying float vA, vK, vH; void main(){ float r = length(gl_PointCoord * 2.0 - 1.0); if (r > 1.0) discard; float d = vK > 1.5 ? smoothstep(1.0, 0.85, r) * (0.18 + 0.9 * smoothstep(0.55, 0.92, r)) + 0.9 * smoothstep(0.26, 0.0, length(gl_PointCoord - vec2(0.36, 0.34))) : pow(1.0 - r, 1.5); gl_FragColor = vec4(mix(edge, trail, step(0.5, vK)) * d * vA * 1.15, 0.0); }' });
  /* the glow around it, in soft pools along the body, and longer ones left behind */
  const poolMat = make({ depthTest: false, uniforms: castU, vertexShader: `attribute vec4 iPos, iBone, iWt; attribute float lagBy; uniform float uT, uPx, uS, form, leave; varying float vA;` + BONES + `void main(){ vec3 w = iWt.xyz / max(0.001, iWt.x + iWt.y + iWt.z); float t = uT - lagBy; vec3 q = put(boneNear(iBone.xyz, w, t), iPos.xyz); vA = smoothstep(0.1, 1.0, form) * (1.0 - leave) * exp(-lagBy * 2.8) * smoothstep(0.7, 1.1, t); if (lagBy < 0.01) vA = smoothstep(0.1, 1.0, form) * (1.0 - leave); gl_Position = projectionMatrix * viewMatrix * vec4(q, 1.0); gl_PointSize = min(1000.0, uPx * uS * 150.0 * ${CAM.toFixed(1)} / gl_Position.w); }`, fragmentShader: 'uniform vec3 glow; varying float vA; void main(){ float r = length(gl_PointCoord * 2.0 - 1.0); if (r > 1.0) discard; float d = (1.0 - r) * (1.0 - r); gl_FragColor = vec4(glow * d * vA * 0.085, 0.0); }' });
  /* rings: hooves on nothing, a howl, paws on the headline */
  const ringGeo = keep(new THREE.InstancedBufferGeometry()); ringGeo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); ringGeo.setIndex([0, 1, 2, 0, 2, 3]);
  const rAt = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 4), 4), rHow = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 2), 2); ringGeo.setAttribute('at', rAt); ringGeo.setAttribute('how', rHow); ringGeo.instanceCount = 0;
  const ringMat = make({ depthTest: false, side: THREE.DoubleSide, uniforms: castU, vertexShader: 'attribute vec4 at; attribute vec2 how; uniform float uT; varying vec2 vP; varying float vU, vK; void main(){ float s = uT - at.w, life = how.y > 0.5 && how.y < 1.5 ? 1.25 : how.y > 1.5 ? 1.9 : 0.75; vU = s / life; vK = how.y; vP = position.xy; float grow = vK > 1.5 ? 1.0 : 1.0 - pow(1.0 - clamp(vU, 0.0, 1.0), 2.2); vec3 o = vK > 0.5 && vK < 1.5 ? vec3(position.xy, 0.0) : vec3(position.x, position.y * 0.26, 0.0); vec4 q = viewMatrix * vec4(at.xyz + o * how.x * (0.12 + 0.88 * grow), 1.0); gl_Position = vU <= 0.0 || vU >= 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * q; }',
    fragmentShader: 'uniform vec3 glow, edge; varying vec2 vP; varying float vU, vK; void main(){ float r = length(vP); if (r > 1.0) discard; float a; if (vK > 1.5) a = (0.8 * pow(1.0 - r, 1.4)) * pow(1.0 - vU, 1.3); else { float w = mix(0.05, 0.10, vU); a = (exp(-pow((r - 0.88) / w, 2.0)) + 0.35 * exp(-pow((r - 0.70) / w, 2.0)) + 0.10 * smoothstep(0.2, 0.9, r)) * pow(1.0 - vU, 1.5) * 0.8; if (vK > 0.5) a *= 0.75 * smoothstep(-0.95, 0.4, vP.x * 0.75 + vP.y * 0.66); } gl_FragColor = vec4(mix(glow, edge, 1.0 - vU) * a, 0.0); }' });
  mesh(ghost, ringGeo, ringMat, 1);
  const actor = { depth: mesh(ghost, new THREE.BufferGeometry(), depthMat, 2), body: mesh(ghost, new THREE.BufferGeometry(), bodyMat, 3), fur: new THREE.LineSegments(new THREE.BufferGeometry(), furMat), motes: new THREE.Points(new THREE.BufferGeometry(), moteMat), pools: new THREE.Points(new THREE.BufferGeometry(), poolMat) };
  for (const [k, o] of [['pools', 0], ['fur', 4], ['motes', 5]]) { actor[k].frustumCulled = false; actor[k].renderOrder = o; ghost.add(actor[k]); }

  function dress(z) {                                                                 // geometry for one animal, made once
    const B = z.body, P = z.pts, at = (a, n, norm = false) => new THREE.BufferAttribute(a, n, norm), N = z.head.points, float = (a, k) => { const f = new Float32Array(a.length); for (let i = 0; i < a.length; i++) f[i] = a[i] / k; return f; };
    const pos = float(B.pos, 10000), g = keep(new THREE.BufferGeometry()), p3 = new Float32Array(z.head.verts * 3), n3 = new Float32Array(z.head.verts * 3); for (let i = 0; i < z.head.verts; i++) for (let q = 0; q < 3; q++) { p3[i * 3 + q] = pos[i * 4 + q]; n3[i * 3 + q] = B.nor[i * 4 + q] / 127; }
    g.setAttribute('position', at(p3, 3)); g.setAttribute('normal', at(n3, 3)); g.setAttribute('bone', at(B.bone, 4)); g.setAttribute('wt', at(B.wt, 4)); g.setAttribute('tex', at(float(B.uv, 127), 4)); g.setIndex(at(B.index, 1));
    const r = new Float32Array(N * 4), mk = new Float32Array(N * 2); for (let i = 0; i < N; i++) { for (let q = 0; q < 4; q++) r[i * 4 + q] = rnd(); const m = onMark(rnd()), j = () => (rnd() - 0.5) * BAR * 1.7; mk[i * 2] = m[0] + j(); mk[i * 2 + 1] = m[1] + j(); }
    const iPos = float(P.pos, 10000), iNor = float(P.nor, 127), iComb = float(P.comb, 127), line = []; for (let i = 0; i < SEG; i++) line.push(i / SEG, (i + 1) / SEG);
    const inst = (a, n) => new THREE.InstancedBufferAttribute(a, n), f = keep(new THREE.InstancedBufferGeometry()); f.setAttribute('s', at(new Float32Array(line), 1)); f.setAttribute('position', at(new Float32Array(line.length * 3), 3));
    f.setAttribute('iPos', inst(iPos, 4)); f.setAttribute('iNor', inst(iNor, 4)); f.setAttribute('iComb', inst(iComb, 4)); f.setAttribute('iBone', inst(P.bone, 4)); f.setAttribute('iWt', inst(P.wt, 4)); f.setAttribute('iR', inst(r, 4)); f.instanceCount = N;
    const m = keep(new THREE.BufferGeometry()); m.setAttribute('position', at(new Float32Array(N * 3), 3)); m.setAttribute('iPos', at(iPos, 4)); m.setAttribute('iNor', at(iNor, 4)); m.setAttribute('iBone', at(P.bone, 4)); m.setAttribute('iWt', at(P.wt, 4)); m.setAttribute('iR', at(r, 4)); m.setAttribute('iMark', at(mk, 2));
    const pp = [], pb = [], pw = [], pl = [], bones = z.head.names.map((n, i) => [n, i]).filter(([n]) => /^(pelvis|spine|chest|neck|neck2|head|tail[13]|elbow|wrist)/.test(n)); for (const lag of [0, 0.12, 0.26, 0.42]) for (const [n, i] of bones) { if (lag && /neck2|head/.test(n)) continue; const b = z.head.bones[i]; pp.push(b[1], b[2], b[3], 0); pb.push(i, 0, 0, 0); pw.push(1, 0, 0, 0); pl.push(lag); }
    const o = keep(new THREE.BufferGeometry()); o.setAttribute('position', at(new Float32Array(pl.length * 3), 3)); o.setAttribute('iPos', at(new Float32Array(pp), 4)); o.setAttribute('iBone', at(new Float32Array(pb), 4)); o.setAttribute('iWt', at(new Float32Array(pw), 4)); o.setAttribute('lagBy', at(new Float32Array(pl), 1));
    z.geo = { body: g, fur: f, motes: m, pools: o };
  }
  const load = (id) => zoo[id] ? zoo[id].ready : (zoo[id] = { ready: fetch(base + id + '.bin').then((r) => { if (!r.ok) throw new Error(id + ' ' + r.status); return r.arrayBuffer(); }).then((b) => { Object.assign(zoo[id], unpack(b)); dress(zoo[id]); return id; }) }).ready;

  let W = 1, H = 1, cast = null;
  const toWorld = (x, y) => [(x - W / 2) / PX, (H / 2 - y) / PX];
  /* pane: the piece of the page the canvas covers, { x, y, w, h }; left out, it covers all of it. The view through it is the same. */
  function resize(pane, sharp = 1) {
    const nw = (!pane && canvas.clientWidth) || document.documentElement.clientWidth || innerWidth, nh = (!pane && canvas.clientHeight) || innerHeight; if (nw !== W || nh !== H) cast = null; W = nw; H = nh; const dpr = Math.min(window.devicePixelRatio || 1, 2) * sharp, p = pane || { x: 0, y: 0, w: W, h: H };
    renderer.setPixelRatio(dpr); renderer.setSize(p.w, p.h, false); camera.setViewOffset(W, H, p.x, p.y, p.w, p.h); skyU.off.value.set(p.x, p.y); skyU.win.value.set(p.w, p.h); camera.aspect = W / H; camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(H / 2 / PX / CAM)); camera.updateProjectionMatrix(); skyU.view.value.set(W, H); skyU.dpr.value = dpr; uPx.value = dpr;
  }
  /* learn the whole dance for this page, once, as a texture of bones */
  function prepare(id) {
    const s = spot(), key = [id, W, H, s.x | 0, s.y | 0].join(); if (cast && cast.key === key) return cast; const z = zoo[id]; if (!z || !z.geo) return null;
    const [mx, my] = toWorld(s.x, s.y), l = ledge ? ledge() : null, w = W / 2 / PX, h = H / 2 / PX, S = clamp(Math.min(w * 0.50, h * 0.30), 0.8, 1.75), ld = l ? toWorld(l.left, l.y) : [-w * 0.85, my - 1.6 * S], rd = l ? toWorld(l.right, l.y)[0] : w * 0.8;
    const g = stage ? stage() : { x: W / 2, y: H * 0.35 }, [cx, cy] = toWorld(g.x, g.y), side = mx > cx ? -1 : 1;
    const dance = choreograph(id, z.head, { W: w, H: h, S, M: { x: mx + side * 0.40 * S, y: my - 0.10 * S }, C: { x: cx, y: cy }, ledge: ld[1], L: ld[0], R: rd }), rows = Math.ceil(CAST * RATE) + 2, nb = z.head.names.length, data = new Float32Array(nb * 12 * rows), rings = [];
    const steps = {}; const where = (m, bone, p) => [0, 1, 2].map((q) => m[bone * 12 + q * 4] * p[0] + m[bone * 12 + q * 4 + 1] * p[1] + m[bone * 12 + q * 4 + 2] * p[2] + m[bone * 12 + q * 4 + 3]);
    for (let r = 0; r < rows; r++) {
      const t = r / RATE, m = dance.pose(t); data.set(m, r * nb * 12); const D = dance.dance, feet = dance.rig.feet;
      if ((D.steps && t > 1.0 && t < FORM + RUN - 0.2) || (D.prints && t > D.prints[0] && t < D.prints[1])) for (const f of ['hindL', 'hindR', 'foreL', 'foreR']) { const down = feet[f].y < 0.012 && feet[f].w > -0.4; if (down && !steps[f]) { const n = f.replace('hind', 'paw').replace('fore', 'hoof'), i = z.head.names.indexOf(n), b = z.head.bones[i]; rings.push([...where(m, i, [b[1] + 0.04, b[2] - 0.02, b[3]]), t, D.prints ? 0.13 * S : 0.42 * S, D.prints ? 2 : 0]); } steps[f] = down; }
      for (const e of D.rings || []) if (Math.abs(t - e.t) < 0.5 / RATE) { rings.push([...where(m, z.head.names.indexOf(e.bone), e.at), t, e.size * S, e.kind]); }
    }
    rings.slice(0, RINGS).forEach((q, i) => { rAt.setXYZW(i, q[0], q[1], q[2], q[3]); rHow.setXY(i, q[4], q[5]); }); rAt.needsUpdate = rHow.needsUpdate = true; ringGeo.instanceCount = Math.min(RINGS, rings.length);
    if (cast && cast.tex) cast.tex.dispose(); const tex = new THREE.DataTexture(data, nb * 3, rows, THREE.RGBAFormat, THREE.FloatType); tex.needsUpdate = true;
    castU.uBones.value = tex; castU.uRows.value = rows; castU.uS.value = S * z.head.size; castU.uEye.value.set(...z.head.eye); castU.kind.value = ORDER.indexOf(id); for (const k of ['deep', 'glow', 'edge', 'trail']) castU[k].value.setHex(TINT[id][k]);
    actor.depth.geometry = actor.body.geometry = z.geo.body; actor.fur.geometry = z.geo.fur; actor.motes.geometry = z.geo.motes; actor.pools.geometry = z.geo.pools;
    return (cast = { key, id, tex });
  }

  /* t: the loading screen's clock (null once it is over). idle: seconds the mark has been on Home. c: seconds into a cast, id: whose. */
  function draw({ t = null, idle = 0, c = null, id = null, lands = true }) {
    const s = spot(), T = t === null ? 1e3 : t, start = { x: W / 2, y: H * 0.42, size: Math.min(W * 0.60, H * 0.34, 320) }, near = T < ARRIVE[0], k0 = start.size / 2 / PX;
    /* the flight: how far away the mark is (1 where it formed, 0 at the eye), drawing back a touch before it comes */
    const fu = clamp((T - FLIGHT[0]) / (FLIGHT[1] - FLIGHT[0])), dl = Math.max(0.045, 1 + 0.07 * Math.sin(Math.PI * clamp((T - POUR) / 0.75)) * (1 - fu) - 0.955 * Math.pow(fu, 2.1)), foc = { x: start.x + EYE[0] * start.size / 2, y: start.y - EYE[1] * start.size / 2 };
    /* and its return: it has gone by overhead, and sweeps down out of the light to its corner */
    const au = clamp((T - ARRIVE[0]) / (ARRIVE[1] - ARRIVE[0])), late = Math.pow(1 - au, 3), go = near ? 0 : smooth(ARRIVE[0], ARRIVE[1], T);
    const at = near ? { x: foc.x - EYE[0] * start.size / 2 / dl, y: foc.y + EYE[1] * start.size / 2 / dl, size: start.size / dl } : { x: s.x + late * W * 0.55, y: s.y - late * H * 0.30 + Math.sin(Math.PI * au) * 14, size: s.size * (1 + 5.5 * late) };
    const [x, y] = toWorld(at.x, at.y), k = at.size / 2 / PX, now = t === null ? LANDED + idle : t; uT.value = now;
    const light = smooth(LIGHT[0], LIGHT[1], T), cool = 1 - smooth(LANDED - 0.5, LANDED + 0.45, now), casting = c !== null && id && prepare(id);
    const sum = casting ? smooth(0, 0.45, c) * (1 - smooth(CAST - 0.35, CAST + 0.35, c)) : 0;
    /* mark */
    mark.position.set(x, y, 0); const away = casting ? smooth(0.12, 0.80, c) * (1 - smooth(FORM + RUN + 0.35, CAST - 0.05, c)) : 0, turn = smooth(LANDED - 0.6, LANDED + 1.2, now), idleT = Math.max(0, now - LANDED);
    const beat = Math.max(0, now - JOIN), thump = beat > 0 ? Math.exp(-4.5 * beat) * Math.cos(11 * beat) : 0;
    mark.scale.setScalar(k * (1 + 0.035 * light * Math.sin(now * 2.2) * (1 - go) - 0.05 * thump));
    const slow = 1 - smooth(FLY[1] - 0.6, JOIN + 0.2, T); mark.rotation.set(0.16 * slow + (near ? 0 : late * 0.5) + turn * 0.07 * Math.sin(idleT * 0.6), -0.55 * slow + turn * 0.38 * Math.sin(idleT * 0.5) * (1 - away) - (near ? 0 : late * 0.9), near ? 0 : late * -0.7);
    markU.ghost.value = Math.max(light * cool, sum); const melt = near ? 1 - smooth(0.07, 0.24, dl) : 1 - smooth(ARRIVE[0] + 0.10, ARRIVE[0] + 0.62, T); markU.gone.value = away; mark.visible = away < 0.999 && melt < 0.995 && (near || lands || t === null);
    PIECES.forEach((p, i) => {
      const u = clamp((T - FLY[0]) / (FLY[1] - FLY[0])), e = Math.pow(1 - u, 2.3), spin = Math.pow(1 - u, 1.6), from = p.dir[1] > 0.5 ? (at.y / PX) / k + 1.6 : (W / 2 / PX) / k / 0.94 + 1.6, meet = 1 - smooth(FLY[1] - 0.5, JOIN, T), gap = [0.42, 0.0, -0.42][i] * meet, breath = meet * (1 - e) * 0.10;
      p.m.position.set(p.home[0] + p.dir[0] * (e * from + breath), p.home[1] + p.dir[1] * (e * from + breath), gap + e * (i === 1 ? 3 : 1.4)); p.m.rotation.set(p.tumble[0] * spin, p.tumble[1] * spin, p.tumble[2] * spin);
      p.u.hot.value = 1.1 * smooth(JOIN - 0.35, JOIN, T) * Math.exp(-2.6 * beat) + 0.10 * (1 - u); p.u.fade.value = Math.pow(1 - melt, 1.4); p.u.knob.value = 1 - smooth(FLY[1] - 0.1, JOIN, T);
    });
    front.userData.burst.visible = T > JOIN && T < JOIN + 3;
    /* page */
    const on = T > POUR - 0.1 && T < LANDED, passed = smooth(FLIGHT[1] - 0.45, FLIGHT[1] + 0.05, T), gone = smooth(OPEN[1] - 0.25, OPEN[1] + 0.35, T), far = Math.hypot(W, H) / PX;
    skyU.c.value.set(at.x, at.y); skyU.k.value = k; skyU.foc.value.set(foc.x, foc.y); skyU.k0.value = k0; skyU.dl.value = dl;
    skyU.head.value = lerp(dl, 0.02, 1 - Math.pow(1 - clamp((T - POUR) / 0.95), 2.2)); skyU.back.value = lerp(dl, 1.0, passed); skyU.run.value = Math.max(0, T - POUR) * 2.6 + 4.2 * Math.pow(clamp((T - FLIGHT[0]) / 2.2), 1.6);
    skyU.night.value = smooth(POUR, POUR + 0.75, T); skyU.tube.value = 0.75 * smooth(FLIGHT[0] + 0.35, FLIGHT[1], T); skyU.power.value = on ? smooth(POUR - 0.1, POUR + 0.3, T) * (1 - gone) : 0;
    const ou = clamp((T - OPEN[0]) / (OPEN[1] - OPEN[0])); skyU.open.value = T < OPEN[0] ? -1 : -0.6 + Math.pow(ou, 1.7) * (far * 0.62 + 0.6); skyU.ground.value = T < OPEN[1] ? 1 : 0;
    skyU.flare.value = Math.exp(-Math.pow((T - FLIGHT[1] + 0.03) / (T < FLIGHT[1] - 0.03 ? 0.22 : 0.34), 2)); skyU.halo.value = Math.max(light * (1 - 0.45 * go) * cool * (near ? smooth(0.12, 0.6, dl) : 1 - melt), sum * (1 - away) * 0.9, 0.0) + 0.16 * smooth(LANDED - 0.3, LANDED + 0.6, now) * (1 - away) + 0.35 * thump * (T > JOIN ? 1 : 0); skyU.halo.value = near || lands || t === null ? Math.max(0, skyU.halo.value) : 0; skyU.hush.value = casting ? smooth(0, 0.8, c) * (1 - smooth(FORM + RUN + 0.2, CAST + 0.2, c)) : 0;
    renderer.clear(); renderer.render(back, camera); if (mark.visible) renderer.render(front, camera);
    if (casting && c < CAST) { mark.updateMatrixWorld(); castU.uMark.value.copy(mark.matrixWorld); castU.uT.value = c; castU.form.value = smooth(0.38, FORM + 0.05, c); castU.leave.value = smooth(FORM + RUN - 0.05, FORM + RUN + 0.62, c); renderer.clearDepth(); renderer.render(ghost, camera); }
  }
  /* everything slow about an animal's first appearance (its shaders, its geometry, its bones), done while the mark still stands in its corner */
  async function warm(id) {
    await load(id); if (!prepare(id)) return; if (renderer.compileAsync) await renderer.compileAsync(ghost, camera); if (!prepare(id)) return;
    castU.uT.value = 0; castU.form.value = 0; castU.leave.value = 0; renderer.setScissorTest(true); renderer.setScissor(0, 0, 1, 1); renderer.render(ghost, camera); renderer.setScissorTest(false);
  }
  resize();
  const tint = (c) => { markU.metal.value.set(c.metal); skyU.house.value.set(c.house); skyU.ink.value.set(c.ink); };
  return { load, warm, resize, draw, tint, prepare, renderer, dispose() { trash.forEach((x) => x.dispose()); if (cast) cast.tex.dispose(); renderer.dispose(); renderer.forceContextLoss(); } };
}
