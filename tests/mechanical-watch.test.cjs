'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readHtml, scripts } = require('./helpers/html-app.cjs');
const FILE = 'MechanicalWatch.html';

/* The models are built for real; only the drawing surface is a stub. */
const pen = new Proxy({}, { get: (t, k) => /^create.*Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : k in t ? t[k] : () => {}, set: (t, k, v) => (t[k] = v, true) });
const scope = vm.createContext({ console, performance, document: { createElement: () => ({ getContext: () => pen }) }, window: {} });
const source = scripts(FILE).join('\n').replace(/\nboot\(\);\s*$/, '\n');
/* wrapped in a function: global look-ups in a vm context are slow */
vm.runInContext('(() => {' + source + `;globalThis.X = { MODELS, INFO, TOURS, MODEL_TEXT, UI, GROUP_NAMES, GROUPS, ACTIONS, LAB, TRAIN, TICK, PHASES, Engine, M4, TAU, DEG, rot2, convexHit, springTorque, fuseeRadius, longitudeErrorKm, trainPeriods, phaseToOsc, oscToPhase, SPEEDS, nearSpeed, plateGeo, contour, loopArea, SD, use: a => { app = a; } };})()`, scope, { filename: FILE });
const { X } = scope, { M4, TAU } = X, IDS = Object.keys(X.MODELS);
const surface = { texture: () => null, upload: () => ({}), refill() {} };
const built = {};
/* a fresh state on a model that is built only once */
function clock(id) {
  const e = Object.create(X.Engine.prototype), M = built[id] ||= X.MODELS[id].build(surface);
  Object.assign(e, { M, modelId: id, speed: 1, paused: false, stepLeft: 0, layers: {}, hidden: new Set(), dirty: 0 });
  e.S = M.S = e.newState(M);
  return e;
}
const run = (e, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) e.simulate(dt); };
const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} is not ${b} ± ${tolerance}`);

function edgeDistance(p, a, b) { const x = b[0] - a[0], y = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y))); return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t); }
function gap(A, B) { if (X.convexHit(A, B)) return -1; let m = Infinity; for (const [P, Q] of [[A, B], [B, A]]) for (const p of P) for (let i = 0; i < Q.length; i++) m = Math.min(m, edgeDistance(p, Q[i], Q[(i + 1) % Q.length])); return m; }

for (const id of ['manual', 'auto', 'pendulum', 'alarm']) test(id + ': escape wheel teeth touch the pallets and never cut into them', () => {
  const e = clock(id), { M, S } = e, shape = M.escShape, mirrored = id === 'pendulum';
  const place = (m, poly) => poly.map(p => M4.apply(m, [p[0], p[1], 0]).slice(0, 2));
  for (let i = 0; i <= 40; i++) {
    S.osc = S.vis = 1.5 + i / 20; S.amp = M.amp.full * .9; e.pose();
    const lever = M.by[mirrored ? 'anchor' : 'pallet'].pose(S), wheel = M.by.escapewheel.pose(S); let least = Infinity;
    for (const stone of [...shape.entry, ...shape.exit]) {
      const Q = place(lever, mirrored ? stone.map(p => [-p[0], p[1]]) : stone);
      for (let k = 0; k < shape.Z; k++) least = Math.min(least, gap(place(wheel, shape.tooth.map(p => { const r = X.rot2(p, k * TAU / shape.Z); return mirrored ? [r[0], -r[1]] : r; })), Q));
    }
    assert.notEqual(least, -1, 'overlap at beat ' + S.osc);
    assert.ok(least < shape.R * .01, 'no contact at beat ' + S.osc);
  }
});

/* Playtner: 1 1/2 deg of lock and 1/4 to 1/2 deg of run; Goodrich: the middle of the pin rests just past the corner of the tooth,
   pins as thick as 2 1/2 deg of the wheel; Headrick: 1 deg of lock for the Graham anchor. */
for (const [id, landing, run] of [['manual', [1.25, 1.6], [.25, .55]], ['auto', [1.25, 1.6], [.25, .55]], ['alarm', [.7, 1.2], [.25, .75]], ['pendulum', [.85, 1.15], [1, 3]]]) test(id + ': the teeth land as deep on the pallets as in real clocks', () => {
  const { M } = clock(id), e = M.escShape, sol = M.esc.sol, deg = Math.PI / 180, N = sol.down.length - 1;
  const middle = q => [0, 1].map(c => q.reduce((a, p) => a + p[c], 0) / q.length);
  /* the point that has to be past the circle of the tooth tips: the middle of a pin or the locking corner of a pallet */
  for (const [side, pallets, end] of [[1, e.entry, 0], [-1, e.exit, 1]]) {
    const point = id === 'alarm' ? middle(pallets[0]) : pallets[0][0], radius = lam => { const p = X.rot2(point, side * lam); return Math.hypot(p[0], p[1] + e.D); };
    let lo = 0, hi = e.range; assert.ok(radius(hi) < e.R && radius(lo) > e.R, 'the pallet crosses the circle of the tips');
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (radius(m) > e.R) lo = m; else hi = m; }
    /* the entry pallet catches its tooth at the end of the way back, the exit pallet at the end of the way there */
    const lands = 2 * e.range * (sol.drop[1 - end].index - 1) / N - e.range, depth = (lands - lo) / deg, rest = ((id === 'pendulum' ? M.amp.full * deg : e.range) - lands) / deg;
    assert.ok(depth >= landing[0] && depth <= landing[1], `the tooth lands ${depth.toFixed(2)} deg deep`);
    assert.ok(rest >= run[0] && rest <= run[1], `the pallet runs on by ${rest.toFixed(2)} deg`);
  }
  if (id === 'alarm') near(2 * Math.asin(e.pr / e.R) / deg, 2.5, .01, 'thickness of a pin');
  if (id === 'pendulum') assert.ok(M.amp.min * deg > 2 * e.range * (sol.drop[0].index) / N - e.range, 'even the smallest swing lets a tooth escape');
});

for (const id of ['manual', 'auto', 'alarm']) test(id + ': the impulse pin passes the horns of the fork freely', () => {
  const e = clock(id), { M, S } = e, points = g => { const o = []; for (let k = 0; k < g.v.length; k += 8) o.push([g.v[k], g.v[k + 1], g.v[k + 2]]); return o; };
  const pin = [...M.by.balance.geos].map(q => points(q[1])).find(l => l.every(p => Math.hypot(p[0] - M.esc.rj, p[1]) < M.esc.rj * .3));
  const flat = Math.max(...pin.map(p => p[0])), round = Math.max(...pin.map(p => Math.hypot(p[0] - M.esc.rj, p[1]))), z = pin.map(p => p[2]), z0 = Math.min(...z), z1 = Math.max(...z);
  const fork = [...M.by.pallet.geos].flatMap(q => points(q[1])).filter(p => p[1] > M.esc.D2 * .5); let least = Infinity;
  S.amp = M.amp.full;
  for (let i = 0; i <= 160; i++) {
    S.osc = S.vis = 99.86 + i / 160 * .28; e.pose();
    const b = M.by.balance.pose(S), l = M.by.pallet.pose(S), to = p => { const w = M4.apply(l, p), x = w[0] - b[12], y = w[1] - b[13]; return [b[0] * x + b[1] * y, b[4] * x + b[5] * y, w[2] - b[14]]; };
    for (const p of fork) { const q = to(p); if (q[2] > z0 - 1e-6 && q[2] < z1 + 1e-6) least = Math.min(least, Math.max(Math.hypot(q[0] - M.esc.rj, q[1]) - round, q[0] - flat)); }
  }
  assert.ok(least > -.02 * round, 'the pin cuts into the fork by ' + -least);
  assert.ok(least < .4 * round, 'the pin never reaches the fork: ' + least);
});

for (const id of ['manual', 'auto', 'alarm']) test(id + ': the hairspring is held by its stud and runs between the pins of the regulator', () => {
  const e = clock(id), { M, S } = e, spring = M.by.hairspring, strip = spring.dyn[0], geos = p => [...p.geos].map(q => q[1]), wide = id === 'alarm' ? .13 : .055;
  const spots = (p, g, use) => { const m = p.pose ? p.pose(S) : p.home, o = []; for (let k = 0; k < g.v.length; k += 8) if (use(g.v[k + 2])) o.push(M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]])); return o; };
  const middle = l => [0, 1].map(c => l.reduce((a, p) => a + p[c], 0) / l.length), size = (l, c) => Math.max(...l.map(p => Math.hypot(p[0] - c[0], p[1] - c[1])));
  const foot = g => { let z = Infinity; for (let k = 2; k < g.v.length; k += 8) z = Math.min(z, g.v[k]); return z; };
  S.amp = M.amp.full; let end;
  for (const index of [-1, 0, 1]) for (let i = 0; i <= 12; i++) {
    S.index = index; S.osc = S.vis = 99.5 + i / 12; e.pose(); strip.fill(S, strip);
    const line = []; for (let k = 0; k < strip.pts.length; k += 3) line.push(M4.apply(spring.home, [strip.pts[k], strip.pts[k + 1], strip.pts[k + 2]]));
    end = line[0]; const axis = [spring.home[12], spring.home[13]], far = p => Math.hypot(p[0] - axis[0], p[1] - axis[1]);
    const pins = geos(M.by.regulator).sort((a, b) => foot(a) - foot(b))[0], all = spots(M.by.regulator, pins, z => z < end[2]), mean = far(middle(all));
    const gaps = [all.filter(p => far(p) < mean), all.filter(p => far(p) >= mean)].map(l => { const c = middle(l), r = size(l, c); let least = Infinity; for (let k = 0; k + 1 < line.length; k++) least = Math.min(least, edgeDistance(c, line[k], line[k + 1])); return [far(c), least - r - wide / 2]; });
    for (const [, gap] of gaps) assert.ok(gap > 0 && gap < wide * 3, `a pin stands ${gap} from the spring at ${S.osc}`);
    /* the piece of the spring that lies in the direction of the pins, between the stud and the first full turn */
    const c = middle(all), dir = Math.atan2(c[1] - axis[1], c[0] - axis[0]), near1 = line.slice(0, Math.floor(line.length / 20)).reduce((a, p) => { const d = Math.abs(Math.sin((Math.atan2(p[1] - axis[1], p[0] - axis[0]) - dir) / 2)); return d < a[0] ? [d, far(p)] : a; }, [9, 0]);
    assert.ok(near1[0] < .05 && near1[1] > gaps[0][0] && near1[1] < gaps[1][0], 'the spring passes between the pins');
  }
  /* the stud reaches the end of the spring below and the cock above */
  const post = geos(M.by.stud).flatMap(g => spots(M.by.stud, g, () => true)).filter(p => Math.hypot(p[0] - end[0], p[1] - end[1]) < (id === 'alarm' ? .7 : .3));
  assert.ok(Math.min(...post.map(p => p[2])) < end[2] && Math.max(...post.map(p => p[2])) > end[2] + .5, 'the stud holds the end of the spring');
  if (id === 'alarm') assert.ok(geos(M.by.cock).some(g => { for (let k = 0; k < g.i.length; k += 3) { const [a, b, c] = [0, 1, 2].map(j => [g.v[g.i[k + j] * 8] + M.by.cock.home[12], g.v[g.i[k + j] * 8 + 1] + M.by.cock.home[13]]), s = (p, q) => Math.sign((q[0] - p[0]) * (end[1] - p[1]) - (q[1] - p[1]) * (end[0] - p[0])); if (s(a, b) && s(a, b) === s(b, c) && s(b, c) === s(c, a)) return true; } return false; }), 'the stud sits in the arm of the cock');
});

for (const id of ['manual', 'alarm']) test(id + ': the guide shows the beat from the side where the impulse pin is seen in the fork', () => {
  const { M, S } = clock(id), steps = X.TOURS[id].filter(s => s.f && s.v.at && s.f.includes('pallet') && s.f.includes('escapewheel')), wheel = M.by.escapewheel.pose(S), balance = M.by.balance.pose(S);
  assert.equal(steps.length, id === 'manual' ? 2 : 1); assert.ok(steps.some(s => s.a && s.a.includes('phase')));
  for (const { v, f, l } of steps) {
    for (const part of ['escapewheel', 'pallet', 'guard', 'balance', 'hairspring']) assert.ok(f.includes(part), part + ' is not faded');
    assert.ok(Math.cos(v.yaw * Math.PI / 180) < -.9, 'from the dial side the fork does not hide behind the balance');
    for (const layer of ['dial', 'case', 'bridge']) assert.equal(l[layer], 'hide', layer);
    /* the picture is centred between the wheel and the balance */
    const span = Math.hypot(balance[12] - wheel[12], balance[13] - wheel[13]); for (const m of [wheel, balance]) assert.ok(Math.hypot(v.at[0] - m[12], v.at[1] - m[13]) < span * .75, 'both ends are in the picture');
  }
});

/* Nothing hangs in the air. Every closed surface is sampled into small cubes; pieces that share a cube or lie in neighbouring ones hold together. */
function looseParts(e, h) {
  const pieces = [];
  const add = (name, m, v, f) => {
    const n = v.length / 8, ids = new Map(), up = [], of = new Int32Array(n), root = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
    const w = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      const p = [v[i * 8], v[i * 8 + 1], v[i * 8 + 2]], k = p.map(x => Math.round(x * 500)).join(); let q = ids.get(k);
      if (q === undefined) { q = up.length; up.push(q); ids.set(k, q); } of[i] = q; w.set(M4.apply(m, p), i * 3);
    }
    for (let i = 0; i < f.length; i += 3) { const a = root(of[f[i]]); up[root(of[f[i + 1]])] = a; up[root(of[f[i + 2]])] = a; }
    const own = new Map();
    for (let i = 0; i < f.length; i += 3) { const r = root(of[f[i]]); let t = own.get(r); if (!t) { own.set(r, t = []); pieces.push({ name, t }); } for (let c = 0; c < 3; c++) t.push(w[f[i + c] * 3], w[f[i + c] * 3 + 1], w[f[i + c] * 3 + 2]); }
  };
  for (const p of e.M.parts) {
    if (p.show && !p.show(e.S)) continue; const m = p.pose(e.S);
    for (const [, g] of p.geos) add(p.id, m, g.v, g.i);
    for (const d of p.dyn) { d.fill(e.S, d); add(p.id, m, d.rib.v, d.rib.i); }
  }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const { t } of pieces) for (let i = 0; i < t.length; i++) { const c = i % 3; if (t[i] < lo[c]) lo[c] = t[i]; if (t[i] > hi[c]) hi[c] = t[i]; }
  const nx = Math.ceil((hi[0] - lo[0]) / h) + 4, ny = Math.ceil((hi[1] - lo[1]) / h) + 4, bits = 24, size = 1 << bits, keys = new Int32Array(size).fill(-1), who = new Int16Array(size);
  assert.ok(nx * ny * ((hi[2] - lo[2]) / h + 4) < 2 ** 31, 'the cubes can be numbered');
  const slot = k => { let s = Math.imul(k, 0x9E3779B1) >>> (32 - bits); while (keys[s] !== k && keys[s] !== -1) s = (s + 1) & (size - 1); return s; };
  const up = pieces.map((_, i) => i), root = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; }; let used = 0;
  pieces.forEach(({ t }, id) => {
    let last = -1;
    for (let i = 0; i < t.length; i += 9) {
      const x = (t[i] - lo[0]) / h + 1, y = (t[i + 1] - lo[1]) / h + 1, z = (t[i + 2] - lo[2]) / h + 1, ux = (t[i + 3] - t[i]) / h, uy = (t[i + 4] - t[i + 1]) / h, uz = (t[i + 5] - t[i + 2]) / h, wx = (t[i + 6] - t[i]) / h, wy = (t[i + 7] - t[i + 1]) / h, wz = (t[i + 8] - t[i + 2]) / h;
      const n = Math.max(1, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(ux - wx, uy - wy, uz - wz)))), across = Math.hypot(wx, wy, wz);
      for (let a = 0; a <= n; a++) {
        const s = a / n, m = Math.max(1, Math.ceil(across * (1 - s)));
        for (let b = 0; b <= m; b++) {
          const r = b / m * (1 - s), k = (((z + uz * s + wz * r) | 0) * ny + ((y + uy * s + wy * r) | 0)) * nx + ((x + ux * s + wx * r) | 0); if (k === last) continue; last = k;
          const q = slot(k); if (keys[q] === -1) { keys[q] = k; who[q] = id; used++; } else if (who[q] !== id) up[root(id)] = root(who[q]);
        }
      }
    }
  });
  assert.ok(used < size * .7, 'the table of cubes is large enough');
  for (let s = 0; s < size; s++) if (keys[s] !== -1) for (const d of [1, nx, nx * ny]) { const q = slot(keys[s] + d); if (keys[q] !== -1 && who[q] !== who[s]) up[root(who[q])] = root(who[s]); }
  const groups = new Map(); pieces.forEach((p, i) => { const r = root(i); groups.set(r, [...groups.get(r) || [], p.name]); });
  return [...groups.values()].sort((a, b) => b.length - a.length).slice(1).map(g => [...new Set(g)].join(' + '));
}
for (const [id, h] of [['manual', .05], ['auto', .05], ['pendulum', .3], ['alarm', .15], ['k1', .15]]) test(id + ': every piece is held by another one, nothing hangs in the air', () => {
  const e = clock(id); run(e, .5); assert.deepEqual(looseParts(e, h), []);
});

for (const id of ['manual', 'auto', 'alarm']) test(id + ': the guard pin holds the fork while the balance swings freely and passes the roller through its hollow', () => {
  const e = clock(id), M = e.M, { D2, rj, range } = M.esc, roller = .75 * rj, fork = M.by.pallet, guard = M.by.guard, balance = M.by.balance;
  let tip = -Infinity; for (const [, g] of guard.geos) for (let k = 0; k < g.v.length; k += 8) tip = Math.max(tip, g.v[k + 1]);
  const free = a => Math.hypot(D2 * Math.sin(a), D2 * Math.cos(a) - tip) - roller;
  assert.ok(free(range) > .01, `the point is clear of the roller at rest: ${free(range)}`);
  let a = range; while (a > 0 && free(a) > 0) a -= 1e-4; assert.ok((range - a) / X.DEG < 1, `a jolt can tip the fork by ${(range - a) / X.DEG} deg only, less than the teeth lock`);
  assert.ok(free(0) < -.05, 'without the hollow the point could not pass');
  let inside = 0; for (let i = 0; i <= 200; i++) {
    e.S.osc = e.S.vis = 99.5 + i / 200; e.pose(); const p = M4.apply(guard.pose(e.S), [0, tip, 0]), b = balance.pose(e.S), x = p[0] - b[12], y = p[1] - b[13], q = [x * b[0] + y * b[1], x * b[4] + y * b[5]];
    if (Math.hypot(...q) < roller) { inside++; assert.ok(Math.hypot(q[0] - .79 * rj, q[1]) < .25 * rj, `the point is in the hollow at ${e.S.osc}`); }
  }
  assert.ok(inside > 0, 'the point does pass the roller'); assert.equal(turnOf(guard.pose(e.S)), turnOf(fork.pose(e.S)));
});

test('K1: the teeth press on the diamonds and never cut into them', () => {
  const e = clock('k1'), { M, S } = e, v = M.esc.v; let deepest = Infinity, touching = 0, all = 0;
  for (let i = 0; i <= 80; i++) {
    S.osc = S.vis = 1.5 + i / 40; S.amp = M.amp.full; e.pose(); all++;
    const pallets = M.by.pallets.pose(S), wheel = M.by.escapewheel.pose(S), middle = wheel[14]; let least = Infinity;
    /* the teeth stand on a circle, so both their edges have to be tried */
    for (const side of [1, -1]) { const D = v.pallet.map(p => M4.apply(pallets, [side * p[0], p[1], 0]).slice(0, 2));
      for (const r of [v.rw - v.tw, v.rw + v.tw]) for (let k = 0; k < v.Z; k++) { const a = k * TAU / v.Z, q = v.tooth.map(p => M4.apply(wheel, [r * Math.cos(a + p[0] / v.rw), r * Math.sin(a + p[0] / v.rw), p[1] + v.c])); if ((q[0][2] - middle) * side < v.rw * .8) continue; for (const p of q) deepest = Math.min(deepest, Math.hypot(p[0] - M.anchors.S0[0], p[1] - M.anchors.S0[1])); least = Math.min(least, gap(q.map(p => p.slice(0, 2)), D)); } }
    assert.notEqual(least, -1, 'overlap at beat ' + S.osc); if (least < v.R * .01) touching++;
  }
  assert.ok(touching > all * .85, `contact in ${touching} of ${all} positions`);
  assert.ok(deepest < v.R * .5, 'the teeth reach well inside the circle of the pallets');
});

test('K1: the seconds hand runs between the hour and the minute hand, and the pipes below them never touch', () => {
  const { M } = clock('k1'), points = id => [...M.by[id].geos.values()].flatMap(g => { const { v } = g, out = []; for (let i = 0; i < v.length; i += 8) out.push([Math.hypot(v[i], v[i + 1]), v[i + 2]]); return out; });
  for (const id of ['dial', 'hourhand', 'secondhand', 'minutehand', 'cannon', 'seconds', 'hourwheel']) assert.ok(points(id).length, id);
  /* the dial lies on the side of negative z, so a smaller z is nearer to the viewer */
  const stack = ['dial', 'hourhand', 'secondhand', 'minutehand'].map(id => [id, points(id).filter(p => p[0] < 19)]);
  for (let i = 1; i < stack.length; i++) assert.ok(Math.max(...stack[i][1].map(p => p[1])) < Math.min(...stack[i - 1][1].map(p => p[1])), `${stack[i][0]} is not above ${stack[i - 1][0]}`);
  const pipes = ['cannon', 'seconds', 'hourwheel', 'dial'].map(id => [id, points(id).filter(p => p[1] < -7 && p[1] > -11 && p[0] < 3).map(p => p[0])]);
  /* the dial has only the edge of its hole here */
  for (let i = 1; i < pipes.length; i++) assert.ok(Math.min(...pipes[i][1]) > Math.max(...pipes[i - 1][1]), `${pipes[i][0]} touches ${pipes[i - 1][0]}`);
});

test('K1: tooth counts of the book, and the contrate wheel turns the escape wheel in the right sense', () => {
  const e = clock('k1'), { M, S } = e, N = M.teeth;
  assert.deepEqual([N.g, N.pc, N.c, N.p3, N.t, N.p4, N.f, N.p5, N.l, N.p6, N.ct, N.pe].join(), '96,21,120,18,144,16,112,14,104,12,120,12');
  assert.equal(M.esc.v.Z, 15); near(N.min / N.can * N.hour / N.hp, 12, 1e-9, 'hour hand'); near(N.g / N.pc, 32 / 7, 1e-9, 'hours for one turn of the fusee');
  assert.equal(M.parts.filter(p => /^rivet\d+$/.test(p.id)).length, 15);
  /* the lowest tooth of the pinion and the tooth of the contrate wheel under it have to move together */
  const spot = () => { const w = M.by.escapewheel.pose(S), c = M.by.contrate.pose(S); return { w, c }; }; S.osc = S.vis = 4; e.pose(); const a = spot(); S.osc = S.vis = 4.9; e.pose(); const b = spot();
  const invert = (m, p) => { const d = [p[0] - m[12], p[1] - m[13], p[2] - m[14]]; return [0, 4, 8].map(k => m[k] * d[0] + m[k + 1] * d[1] + m[k + 2] * d[2]); }, dS = M.anchors.dS, touch = [M.anchors.Q[0] + 14.4 * Math.cos(dS), M.anchors.Q[1] + 14.4 * Math.sin(dS), M.anchors.escape[2] - 1.44];
  const move = (m, n) => { const q = M4.apply(n, invert(m, touch)); return (q[0] - touch[0]) * -Math.sin(dS) + (q[1] - touch[1]) * Math.cos(dS); }; const wheel = move(a.c, b.c), pinion = move(a.w, b.w);
  assert.ok(Math.abs(wheel) > .1, 'the wheel moves'); near(pinion, wheel, .02, 'both move by the same way at the point of contact');
});

test('K1: the remontoire is rewound eight times a minute; the hook drops first, then the pin runs into it', () => {
  const e = clock('k1'), { M, S } = e, { free, turnTime, rest } = M.catch, dt = .01, runs = []; let last = null, start = 0, turned = 0;
  for (const amp of [124, 95]) { last = null; runs.length = 0; S.amp = amp;
    for (let t = 3; t < 63; t += dt) {
      S.osc = S.vis = t * 5; e.pose(); const wheel = S.a.lock, m = M.by.detent.pose(S), lift = Math.atan2(m[1], m[0]), step = last === null ? 0 : wheel - last, at = `${t.toFixed(2)} s, amplitude ${amp}`; last = wheel;
      assert.ok(step > -1e-9, `the wheel runs backwards at ${at}`); assert.ok(free(wheel - rest, lift) > -.02, `the detent cuts into the wheel at ${at}`);
      if (step > 1e-6) { if (!turned) { start = t; runs.push([]); } turned += step; runs.at(-1).push(step / dt); }
      else if (turned) { near(turned, TAU, 1e-6, 'one turn'); near(t - start, turnTime, 2.5 * dt, 'duration'); assert.ok(lift < 1e-3, `the hook is not in place when the wheel stops at ${at}`); turned = 0; }
      else if (lift < 1e-3) assert.ok(free(wheel - rest, lift) < .015, `the pin or the roller hangs in the air at ${at}`);
    }
    assert.equal(runs.length, 8); /* the fly keeps the speed steady: no beats of the balance in it */
    for (const v of runs) { const steady = v.slice(25, -2); assert.ok(Math.max(...steady) / Math.min(...steady) < 1.02, 'the wheel turns unevenly'); }
  }
});

test('plates with many holes are filled exactly', () => {
  const holes = []; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) if (Math.hypot(i, j) < 6.5) holes.push(X.SD.circle([i, j + (i % 2) * .25], .31));
  const outline = X.SD.sub(X.SD.circle([0, 0], 8), ...holes), box = [-9, -9, 9, 9], g = X.plateGeo(outline, box, .125, 0, 1, [], 0), { v } = g; let area = 0;
  for (let k = 0; k < g.i.length; k += 3) { const [a, b, c] = [g.i[k], g.i[k + 1], g.i[k + 2]].map(i => [v[i * 8], v[i * 8 + 1], v[i * 8 + 5]]); if (a[2] === 1 && b[2] === 1 && c[2] === 1) area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2; }
  assert.ok(holes.length > 100); near(area, X.contour(outline, box, .125).reduce((s, l) => s + X.loopArea(l), 0), 1e-3, 'area of the plate');
});

test('both ends of every mainspring stay on their hooks while it is wound', () => {
  const local = (m, p) => { const x = p[0] - m[12], y = p[1] - m[13]; return [m[0] * x + m[1] * y, m[4] * x + m[5] * y]; };
  for (const [id, spring, arbor, wall] of [['manual', 'mainspring', 'barrelarbor', 'springhook'], ['auto', 'mainspring', 'barrelarbor', 'springhook'], ['alarm', 'mainspring', 'springarbor'], ['alarm', 'alarmspring', 'alarmarbor'], ['k1', 'mainspring', 'barrelarbor', 'springhook']]) {
    const e = clock(id), { M, S } = e, inner = [], outer = [], length = [];
    for (const share of [0, .1, .35, .6, .85, 1]) {
      S.wind = M.power.turns * share; if (M.alarmTurns) S.aw = M.alarmTurns * share; e.pose();
      const part = M.by[spring], m = part.pose(S), d = part.dyn[0]; d.fill(S, d); const pts = []; for (let i = 0; i < d.pts.length; i += 3) pts.push(M4.apply(m, [d.pts[i], d.pts[i + 1], d.pts[i + 2]]));
      const ends = [pts[0], pts.at(-1)], axis = M.by[arbor].pose(S), far = p => Math.hypot(p[0] - axis[12], p[1] - axis[13]); if (far(ends[0]) > far(ends[1])) ends.reverse();
      inner.push(local(axis, ends[0])); outer.push(wall ? local(M.by[wall].pose(S), ends[1]) : ends[1]);
      length.push(pts.reduce((l, p, i) => i ? l + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0));
    }
    const spread = list => Math.max(...list.map(p => Math.hypot(p[0] - list[0][0], p[1] - list[0][1]))), size = Math.hypot(...inner[0]);
    assert.ok(spread(inner) < size * .06, `${id} ${spring}: inner end moves by ${spread(inner)} on the arbor`);
    assert.ok(spread(outer) < size * .06, `${id} ${spring}: outer end moves by ${spread(outer)}`);
    assert.ok(Math.max(...length) / Math.min(...length) < 1.02, `${id} ${spring}: the strip changes its length`);
  }
});

test('every moment of a beat has a name, and the close-up shows a contact whenever a tooth holds or pushes', () => {
  for (const id of IDS) {
    const e = clock(id), kind = id === 'k1' ? 'verge' : e.M.escShape.kind, seen = new Set(); e.S.amp = e.M.amp.full * .9;
    for (let i = 0; i < 4000; i++) { /* the fall takes less than a hundredth of a beat */ e.S.osc = e.S.vis = 2 + i / 2000; e.pose(); const key = e.phase(); seen.add(key); assert.ok(X.PHASES[kind][key], `${id}: ${key}`); if (i % 10 === 0 && (key === 'hold' || key === 'push' || key === 'back')) assert.ok(e.stepView().some(v => v.contact), `${id}: no contact in ${key} at ${e.S.osc}`); }
    assert.deepEqual([...seen].sort(), Object.keys(X.PHASES[kind]).sort(), id);
  }
});

test('gear trains turn the minute hand once an hour and the seconds hand once a minute', () => {
  for (const id of IDS) {
    const e = clock(id), { M, S } = e, at = beats => { S.osc = S.vis = beats; S.fast = false; e.pose(); return { ...S.a }; };
    const a = at(2), b = at(2 + M.bph);
    near((b.center - a.center) / TAU, 1, .001, id + ' minute arbor');
    if (M.secondsArbor) near((b[M.secondsArbor] - a[M.secondsArbor]) / TAU, 60, .05, id + ' seconds arbor');
    const periods = X.trainPeriods(M);
    near(periods[1], 3600, 1e-6, id + ' period of the centre wheel');
    assert.equal(periods.length, X.TRAIN[id].length);
    assert.ok(M.power.turns * M.power.hoursPerTurn >= 30 - .01, id + ' runs for a day and a bit');
  }
});

test('a clock stops when its power is gone and starts again after winding', () => {
  for (const id of IDS) {
    const e = clock(id); e.setWind(0); run(e, 6);
    assert.equal(e.S.running, false, id); const stopped = e.S.a.center; run(e, 1); assert.equal(e.S.a.center, stopped, id);
    e.setWind(.7); run(e, 4); assert.equal(e.S.running, true, id); assert.ok(e.S.a.center !== stopped, id);
  }
});

test('experiments push the rate in the right direction', () => {
  const rate = (id, set) => { const e = clock(id); Object.assign(e.S, set); return e.rate(e.M, e.S); };
  assert.ok(rate('manual', { index: .5 }) > rate('manual', { index: -.5 }) + 30);
  assert.ok(rate('manual', { magnet: true }) > rate('manual', {}) + 200);
  near(rate('pendulum', {}), 0, 3, 'pendulum at home');
  near(rate('pendulum', { len: 1 }), -173, 6, 'bob lowered by 1 mm');
  near(rate('pendulum', { g: 1.62 }) / 3600, -14.2, .2, 'pendulum clock on the Moon');
  assert.ok(Math.abs(rate('k1', { temp: 30 })) < 3 && rate('k1', { temp: 30, comp: false }) < -100);
});

test('K1: the fusee evens out the spring and a clock error becomes a position error', () => {
  const pull = s => X.springTorque(.12 + .88 * s) * X.fuseeRadius(s, 12.6);
  for (const s of [0, .25, .5, .75, 1]) near(pull(s), pull(0), 1e-9, 'torque of the fusee');
  near(X.longitudeErrorKm(60, 0), 27.8, .1, 'one minute at the equator');
  near(X.longitudeErrorKm(60, 60), 13.9, .1, 'one minute at 60 degrees');
});

test('the automatic is wound by its rotor and slips when full', () => {
  const e = clock('auto'); e.setWind(.3); const before = e.S.wind; e.S.shake = 2.5; run(e, 3); assert.ok(e.S.wind > before + .02);
  e.setWind(1); e.S.shake = 2.5; run(e, 3); assert.ok(e.S.wind <= e.M.power.turns); assert.ok(e.S.slip > 0);
});

test('the magic lever only ever drives its wheel forward', () => {
  const e = clock('auto'), { M, S } = e; S.wind = 1; e.pose(); S.shake = 6; let last = S.a.trans, moved = 0;
  for (let i = 0; i < 360; i++) { e.simulate(1 / 60); assert.ok(S.a.trans > last - 1e-3, 'the wheel ran back by ' + (last - S.a.trans)); /* the ticking barrel trembles by less */ moved += S.a.trans - last; last = S.a.trans; }
  assert.ok(moved > 1, 'the wheel has turned');
});

test('the alarm rings at its time, only when armed', () => {
  const e = clock('alarm'); let strokes = 0; e.M.onStrike = () => strokes++;
  run(e, 1); assert.equal(strokes, 0); e.S.alarm = ((e.shown() - 5) % 43200 + 43200) % 43200; run(e, 1); assert.ok(strokes > 5);
  e.S.armed = false; run(e, .5); strokes = 0; run(e, 1); assert.equal(strokes, 0);
});

/* corners of a part in the world, in the pose that belongs to the state */
const corners = (e, id) => { const p = e.M.by[id], m = p.pose(e.S), o = []; for (const [, g] of p.geos) for (let k = 0; k < g.v.length; k += 8) o.push(M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]])); return o; };
const setAlarm = (e, minutesAgo) => { e.S.alarm = ((e.S.hour / TAU * 43200 - minutesAgo * 60) % 43200 + 43200) % 43200; run(e, 1); };

/* wheel and click as seen from the part that carries the click */
const RATCHETS = [['manual', 'ratchet', 'click', null, 'windCmd', 'ratchet'], ['pendulum', 'drum', 'drumclick', 'greatwheel', 'windCmd', 'ratchet'], ['alarm', 'springarbor', 'greatclick', 'greatwheel', 'windCmd', 'ratchet'], ['alarm', 'alarmarbor', 'alarmclick', 'alarmgreat', 'awind', 'alarmRatchet']];
const turnOf = m => Math.atan2(m[1], m[0]), angleDiff = (a, b) => { const d = a - b; return d - TAU * Math.round(d / TAU); };
const seeRatchet = (e, wheel, click, carrier) => { const base = carrier ? turnOf(e.M.by[carrier].pose(e.S)) : 0; return [turnOf(e.M.by[wheel].pose(e.S)) - base, turnOf(e.M.by[click].pose(e.S)) - base]; };
test('winding turns the ratchet wheel tooth by tooth under its click, and both rest as soon as the key is let go', () => {
  for (const [id, wheel, click, carrier, command, ratchet] of RATCHETS) for (const frames of [47, 60, 64, 71]) {
    const e = clock(id), { M, S } = e, c = M[ratchet].click, pitch = TAU / c.z, where = `${id} ${wheel}, ${frames} frames`;
    const see = () => seeRatchet(e, wheel, click, carrier);
    e.setWind(.3); if (M.alarmTurns) S.aw = M.alarmTurns * .3; run(e, .5); let last = see(), passed = 0, drops = 0, falling = false;
    for (let i = 0; i < frames; i++) {
      S[command] = 1; e.simulate(1 / 60); const now = see(), step = angleDiff(now[0], last[0]) * c.wind / pitch; passed += step;
      assert.ok(step > .05 && step < .25, `${where}: ${step} teeth in one picture`); const falls = angleDiff(now[1], last[1]) * c.side > 1 / 60; if (falls && !falling) drops++; falling = falls; last = now;
    }
    near(passed, frames * 8 / 60, .1, where + ': teeth'); assert.ok(Math.abs(drops - passed) <= 1.01, `${where}: ${drops} drops of the click for ${passed} teeth`);
    S[command] = 0; const top = last[0]; run(e, .4); last = see(); const back = angleDiff(top, last[0]) * c.wind / pitch; assert.ok(back > -.01 && back < 1, `${where}: fell back by ${back} teeth`);
    for (let i = 0; i < 90; i++) { e.simulate(1 / 60); const now = see(); near(angleDiff(now[0], last[0]), 0, 1e-6, where + ': the wheel rests'); near(angleDiff(now[1], last[1]), 0, 1e-6, where + ': the click rests'); }
  }
});

test('the winding slider turns the key as well: forwards the click jumps, backwards it is lifted first', () => {
  for (const [id, wheel, click, carrier, , ratchet] of RATCHETS) {
    const e = clock(id), { M, S } = e, r = M[ratchet], c = r.click, pitch = TAU / c.z, where = `${id} ${wheel}`, see = () => seeRatchet(e, wheel, click, carrier), teeth = () => S[r.value] * c.z;
    const hits = ([w, k]) => { const parts = c.parts.map(q => q.map(p => { const v = X.rot2(p, k); return [v[0] + c.pivot[0], v[1] + c.pivot[1]]; })); for (let n = 0; n < c.z; n++) { const tooth = c.tooth.map(p => X.rot2(p, w + n * pitch)); if (parts.some(q => X.convexHit(tooth, q))) return true; } return false; };
    e.setWind(.3); if (M.alarmTurns) S.aw = M.alarmTurns * .3; run(e, .5); let last = see(), drops = 0, moved = 0, left = 0;
    const drag = (share, frame) => { e.windTo(share, r); let i = 0; while (S[r.goal] != null && i++ < 600) { const goal = S[r.goal]; e.simulate(1 / 60); const now = see(); left = Math.abs(goal - S[r.value]) * c.z; frame(angleDiff(now[0], last[0]) * c.wind / pitch, now, angleDiff(now[1], last[1]) * c.side > 1 / 60); last = now; } assert.ok(i < 600, where + ': arrives'); };
    drag(.6, (step, now, falls) => { if (left > 4) return; assert.ok(step > -1e-6 && step < .25, `${where}: ${step} teeth in one picture`); moved += step; if (falls) drops++; });
    assert.ok(moved > 4 && drops >= 3, `${where}: the click dropped ${drops} times`); near(teeth(), .6 * r.max * c.z, .01, where + ': wound as far as the slider says');
    /* less than a tooth moves the wheel as well, and it stays there as long as the slider is held */
    const at = teeth(); let small = 0; drag((at + .4) / r.max / c.z, step => { small += step; }); near(small, .4, .01, where + ': part of a tooth'); run(e, .5); near(angleDiff(see()[0], last[0]), 0, 1e-4, where + ': held'); /* the ticking wheel trembles by less */
    S[r.hand] = 0; run(e, .5); last = see(); assert.ok(teeth() - r.max * c.z * .6 < 1); let back = 0;
    drag(.45, (step, now) => { if (step < -.01) { back -= step; assert.equal(S[r.lift], 1, where + ': lifted'); assert.ok(!hits(now), where + ': the wheel runs back into the click'); } });
    assert.ok(back > 2, where + ': runs back'); S[r.hand] = 0; run(e, 1); last = see(); assert.equal(S[r.lift], 0); run(e, 1); near(angleDiff(see()[0], last[0]), 0, 1e-6, where + ': the wheel rests'); near(angleDiff(see()[1], last[1]), 0, 1e-6, where + ': the click rests'); near(teeth(), .45 * r.max * c.z, 1, where + ': let down');
  }
});

test('the lug of the hour wheel drops into the slot of the alarm disc and is lifted out without cutting into it', () => {
  const e = clock('alarm'), { S } = e, { cam } = e.M.release; let least = Infinity; S.aw = 0;
  for (const minutes of [-300, -40, -5, -.2, .1, 1, 2, 5, 12, 25, 40, 50, 53, 58, 90, 300]) {
    setAlarm(e, minutes); const disc = S.a.alarmhand + Math.PI / 2, deep = Math.max(...corners(e, 'campin').map(p => cam.z - p[2]));
    for (const p of corners(e, 'campin')) if (p[2] < cam.z - 1e-6) { const a = Math.atan2(p[1], p[0]) - disc, turn = a - TAU * Math.round(a / TAU); assert.ok(turn > cam.slot[0] - 1e-4 && turn < cam.slot[1] + 1e-4, `${minutes} min: the lug is in the metal`); }
    if (minutes === 1) near(deep, cam.drop, .06, 'fully in'); if (minutes < 0 || minutes > 53) near(deep, -.04, .01, 'slides on the face'); if (minutes >= 5 && minutes <= 50) { assert.ok(deep < least, 'rising'); assert.ok(deep > 0); least = deep; }
    /* the hour hand sits on the pipe of the wheel, and the release spring lies on its back */
    near(e.M.by.hourhand.pose(S)[14] - e.M.by.hourwheel.pose(S)[14], 0, 1e-9, 'hand and wheel'); const back = e.M.by.hourwheel.pose(S)[14] - 17, tip = Math.min(...corners(e, 'release').filter(p => Math.hypot(p[0] - 9.4, p[1] - 3.6) < 1).map(p => p[2])); near(tip, back, .06, 'spring on the wheel');
  }
});

test('the alarm keeps the pace of the clock: a ringing takes the same clock time and empties the spring at every speed', () => {
  const ringing = (speed, share, frame = 1 / 60) => {
    const e = clock('alarm'), { M, S } = e, perTurn = 2 * M.strike.Z * 6; run(e, 1); S.aw = M.alarmTurns * share; S.alarm = ((S.hour / TAU * 43200 + speed * .2) % 43200 + 43200) % 43200; e.speed = speed;
    let from = null, to = 0, real = 0, strokes = 0, quiet = 0, seen = 0, last = S.a.hammer; const aw = S.aw;
    for (let i = 0; i < 90 / frame && quiet < 1.2 / frame; i++) { const osc = S.aosc, before = S.trueT; e.simulate(frame); if (S.aosc === osc) { if (from !== null) quiet++; continue; } if (from === null) from = before; to = S.trueT; real += frame; quiet = 0; strokes += S.aosc - osc; if (speed > 1) seen = Math.max(seen, Math.abs(S.a.hammer - last)); last = S.a.hammer; assert.ok(S.aw >= 0); }
    near(aw - S.aw, strokes / perTurn, 2 / perTurn, `${speed}x: the spring gives what the train takes`); return { time: to - from, real, strokes, left: S.aw / M.alarmTurns, seen };
  };
  const usual = ringing(1, .6); near(usual.time, 23, 1); assert.ok(usual.left < .02);
  for (const speed of [5, 20, 60]) { const fast = ringing(speed, .6); near(fast.time, usual.time, 1 + speed / 12, speed + 'x'); near(fast.strokes, usual.strokes, 2, speed + 'x'); assert.ok(fast.left < .02, speed + 'x'); assert.ok(fast.seen > .02, speed + 'x: the hammer is seen moving'); }
  /* even the fastest speed and a slow computer leave time to use up a full spring */
  for (const [speed, frame] of [[600, 1 / 60], [3600, 1 / 60], [3600, 1 / 17]]) { const fast = ringing(speed, 1, frame); assert.ok(fast.left < .02, `${speed}x: ${fast.left}`); assert.ok(fast.real > .25 && fast.real < .6, `${speed}x: ${fast.real} s`); }
  const slow = clock('alarm'); run(slow, 1); slow.S.alarm = ((slow.S.hour / TAU * 43200 - 30) % 43200 + 43200) % 43200; run(slow, 1); slow.speed = .1; run(slow, .5); const at = slow.S.aosc; run(slow, 5); near(slow.S.aosc - at, 19 * .1 * 5, .1, 'slow motion slows the hammer as well');
});
test('the hammer is held by the release spring or the off switch and driven by the teeth of the alarm wheel', () => {
  const e = clock('alarm'), { M, S } = e, s = M.strike, place = (m, poly) => poly.map(p => M4.apply(m, [p[0], p[1], 0]).slice(0, 2)); let blows = 0, lastWheel; M.onStrike = () => blows++;
  const touch = () => { const hammer = M.by.hammer.pose(S), wheel = M.by.alarmescape.pose(S); let least = Infinity; for (const pin of [...s.entry, ...s.exit]) { const P = place(hammer, pin.map(p => X.rot2([-p[0], p[1]], s.turn))); for (let k = 0; k < s.Z; k++) { const g = gap(P, place(wheel, s.tooth.map(p => { const r = X.rot2(p, k * TAU / s.Z); return [r[0], -r[1]]; }))); assert.notEqual(g, -1, 'overlap at ' + S.aosc); least = Math.min(least, g); } } return least; };
  /* the pin of the spring stands on the near side of the plane of the arm when it is free, and inside it when it blocks */
  const pinEnd = () => Math.max(...corners(e, 'release').map(p => p[2])), stopEnd = () => Math.min(...corners(e, 'alarmstop').map(p => p[2])), arm = [-11.4, -10.6];
  e.simulate(1 / 60); for (const p of M.parts) assert.ok(p.pose(S).every(Number.isFinite), p.id + ' has no place in the first frame');
  setAlarm(e, -30); assert.equal(blows, 0); assert.ok(pinEnd() > arm[0] + .3, 'spring blocks'); assert.ok(stopEnd() > arm[1], 'switch is out'); assert.ok(touch() < .02); lastWheel = S.a.aesc;
  setAlarm(e, .5); assert.ok(blows > 12 && blows < 22, blows + ' blows a second'); assert.ok(pinEnd() < arm[0], 'spring lets go');
  near((S.a.aesc - lastWheel) / TAU * s.Z, blows / 2, 1.2, 'one tooth for two blows');
  for (let i = 0; i < 90; i++) { e.simulate(1 / 240); assert.ok(touch() < .6); } S.aosc = Math.floor(S.aosc) + .9; e.pose(); assert.ok(touch() < .02, 'a tooth pushes');
  S.armed = false; run(e, .6); blows = 0; run(e, 1); assert.equal(blows, 0); assert.ok(pinEnd() < arm[0]); assert.ok(stopEnd() < arm[1] - .3, 'switch blocks');
  const wound = S.aw; run(e, 1); assert.equal(S.aw, wound); S.armed = true; run(e, .5); assert.ok(blows > 3); setAlarm(e, 40); blows = 0; run(e, 1); assert.equal(blows, 0); assert.ok(pinEnd() > arm[0], 'the lifted wheel pushes the spring back');
});

test('every part, guide step and control refers to something that exists, in both languages', () => {
  const pair = (v, where) => { assert.ok(Array.isArray(v) && v.length === 2 && v.every(s => typeof s === 'string'), where); };
  for (const [key, value] of Object.entries(X.INFO)) { assert.equal(value.length, 3, key); value.forEach(v => pair(v, key)); assert.ok(value[0].every(Boolean) && value[1].every(Boolean), key); }
  for (const [key, value] of Object.entries(X.UI)) { pair(value, key); assert.ok(value.every(Boolean), key); }
  for (const id of IDS) {
    const { M } = clock(id), names = new Set(M.parts.flatMap(p => [p.id, p.info])), kinds = new Set(M.parts.map(p => p.kind));
    for (const p of M.parts) { assert.ok(X.INFO[p.info], `${id}: no description of ${p.info}`); assert.ok(X.GROUP_NAMES[p.group] && X.GROUPS[p.group], `${id}: group ${p.group}`); }
    for (const label of [...X.MODEL_TEXT[id].labels, ...X.TRAIN[id]]) assert.ok(names.has(label), `${id}: label ${label}`);
    assert.ok(X.TICK[id] && X.LAB[id]); for (const [, actions] of X.LAB[id]) for (const a of actions) assert.equal(typeof X.ACTIONS[a], 'function', `${id}: ${a}`);
    X.TOURS[id].forEach((step, i) => {
      const where = `${id} step ${i + 1}`; pair(step.t, where); pair(step.b, where);
      for (const name of [...step.f || [], ...step.g || [], ...step.n || [], ...step.v.on ? [step.v.on] : []]) assert.ok(names.has(name), `${where}: ${name}`);
      for (const kind of Object.keys(step.l || {})) assert.ok(kinds.has(kind), `${where}: layer ${kind}`);
      for (const a of step.a || []) assert.equal(typeof X.ACTIONS[a], 'function', `${where}: ${a}`);
      assert.ok(step.v.on || step.v.at, where);
    });
  }
});

test('the phase slider and the speed steps are reversible', () => {
  for (const id of IDS) { X.use(clock(id)); for (let p = 0; p < 2; p += .13) near(X.oscToPhase(X.phaseToOsc(p)), p, 1e-9, id); }
  X.SPEEDS.forEach((s, i) => assert.equal(X.nearSpeed(s), i));
});

test('the page is self-contained', () => {
  const html = readHtml(FILE);
  assert.doesNotMatch(html, /<(?:script|link|img|iframe)\b[^>]*\b(?:src|href)\s*=/i);
  assert.doesNotMatch(html, /\b(?:fetch|importScripts|XMLHttpRequest|WebSocket)\s*\(|@import|url\(\s*["']?https?:/);
});
