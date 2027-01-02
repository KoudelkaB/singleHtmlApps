'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { readHtml, scripts, documentFor } = require('./helpers/html-app.cjs');
const { glsl } = require('./helpers/glsl.cjs');
const FILE = 'MechanicalWatch.html';

/* The models are built for real; only the drawing surface is a stub. */
const pen = new Proxy({}, { get: (t, k) => /^create.*Gradient$/.test(String(k)) ? () => ({ addColorStop() {} }) : k in t ? t[k] : () => {}, set: (t, k, v) => (t[k] = v, true) });
const scope = vm.createContext({ console, performance, document: { createElement: () => ({ getContext: () => pen }) }, window: {} });
const source = scripts(FILE).join('\n').replace(/\nboot\(\);\s*$/, '\n');
/* wrapped in a function: global look-ups in a vm context are slow */
vm.runInContext('(() => {' + source + `;globalThis.X = { slidingBridle, axes, DUSK, GraphicsError, OUT_SAMPLERS, FS_OUT, FS_LAY, FINEST, FS_RING, VS_RING, FS_BAKE, FS_BLOOM, FS_SPAN, FS_HOLD, VS_TRAIL, FS_TRAIL, tabled, WIDE, TIMES, slabs, gaps, parted, joined, bared, filled, without, ring, veil, meet, ready: a => { ui.ready = a; }, MODELS, INFO, TOURS, MODEL_TEXT, UI, GROUP_NAMES, GROUPS, ACTIONS, LAB, TRAIN, TICK, PHASES, Engine, M4, TAU, DEG, rot2, convexHit, springTorque, fuseeRadius, longitudeErrorKm, trainPeriods, phaseToOsc, swingOf, oscToPhase, SPEEDS, nearSpeed, Pace, Cadence, capabilities, Renderer, FLOWS, LEVELS, SHARP, bounds, girth, sides, OCT, NX, NY, FS_FLAT, mark, pieces, crop, flowId, tune, controllers, actualLevel, readHash, hidePart, select, hasHidden, showAll, due, beatClock, swift, spun, spunTeeth, stays, spread, radical, gist, input, FS_MAIN, FS_HIDE, MAT, FIN, sound: a => { ac = a; }, plateGeo, extrude, contour, loopArea, SD, use: a => { app = a; } };})()`, scope, { filename: FILE });
const { X } = scope, { M4, TAU } = X, IDS = Object.keys(X.MODELS);
const surface = { texture: () => null, upload: () => ({}), refill() {} };
const built = {};
/* a fresh state on a model that is built only once */
function clock(id) {
  const e = Object.create(X.Engine.prototype), M = built[id] ||= X.MODELS[id].build(surface);
  Object.assign(e, { M, modelId: id, speed: 1, paused: false, stepLeft: 0, layers: {}, hidden: new Set(), alpha: new Map(), dirty: 0 });
  e.S = M.S = e.newState(M);
  return e;
}
const run = (e, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) e.simulate(dt); };
const near = (a, b, tolerance, message) => assert.ok(Math.abs(a - b) <= tolerance, `${message}: ${a} is not ${b} ± ${tolerance}`);

for (const id of IDS) test(id + ': the digital time follows the oscillator every second, including across noon', () => {
  const e = clock(id), { M, S } = e;
  S.tod0 = 43195.25;
  for (let second = 1; second <= 20; second++) {
    for (let i = 0; i < 50; i++) e.simulate(.02);
    assert.equal(Math.floor(e.shown()), (43195 + second) % 43200);
  }
  const now = e.shown();
  e.paused = true; run(e, 2);
  assert.equal(e.shown(), now);
  S.set += TAU / 60;
  near(e.shown(), now + 60, 1e-8, 'setting the minute hand');
  e.seekBeat(S.osc + M.bph / 3600);
  near(e.shown(), now + 61, 1e-8, 'seeking forward by one second');
  e.paused = false; S.hold = true; run(e, 2);
  near(e.shown(), now + 61, 1e-8, 'the movement is stopped');
});

for (const id of ['manual', 'auto']) test(id + ': the pivots span the bores of the hole jewels with running clearance', () => {
  const e = clock(id), { M, S } = e;
  e.pose();
  for (const [part, radius, bridge] of [
    ['third', .14, 'jewels3'], ['fourth', .14, id === 'manual' ? 'jewels3' : 'jewels2'],
    ['escapewheel', .1, 'jewels3'], ['pallet', .09, 'jewels4'], ['balance', .09, 'shock'],
    ...(id === 'manual' ? [['center', .34, 'jewels2']] : [])
  ]) {
    const axis = M.by[part].pose(S);
    function profile(name, material) {
      const p = M.by[name], m = p.pose ? p.pose(S) : p.home, list = [];
      for (const [mat, { v }] of p.geos) if (mat === material) {
        for (let i = 0; i < v.length; i += 8) {
          const [x, y, z] = M4.apply(m, [v[i], v[i + 1], v[i + 2]]);
          const r = Math.hypot(x - axis[12], y - axis[13]);
          if (r > .001 && r < .4) list.push([r, z]);
        }
      }
      return list;
    }
    const heights = (list, bore) => list.filter(([r]) => Math.abs(r - bore) < 1e-5).map(([, z]) => z);
    const pin = heights(profile(part, X.MAT.steelPol), radius);
    const through = part === 'center' || part === 'fourth' && id === 'auto';
    for (const holder of through ? [bridge] : ['jewels1', bridge]) {
      const ruby = profile(holder, X.MAT.ruby), bore = Math.min(...ruby.map(([r]) => r));
      const wall = heights(ruby, bore), msg = part + ' at ' + holder;
      assert.ok(bore > radius && bore < radius + .02, msg + ' clearance');
      assert.ok(Math.min(...pin) <= Math.min(...wall) && Math.max(...pin) >= Math.max(...wall), msg + ' engagement');
      if (holder === 'jewels1') assert.ok(Math.min(...wall) > -1, msg + ' no second bearing on the dial side');
    }
    if (part === 'fourth') assert.ok(Math.min(...pin) < -3.7, 'the pivot continues to the seconds hand');
  }
});

test('display preferences select valid rendering levels even at very low frame rates', () => {
  for (const mode of ['auto', 'smooth', 'detail']) {
    const { pace, flow } = X.controllers(mode, 'manual');
    for (const [p, levels, start] of [[pace, X.LEVELS, 3], [flow, X.FLOWS, X.SHARP]]) {
      assert.equal(X.actualLevel(p), mode === 'smooth' ? start : 0);
      if (mode === 'detail') continue;
      for (let i = 0; i < 150; i++) p.feed(600 * p.costs[p.level]);
      assert.equal(X.actualLevel(p), levels.length - 1);
      for (let i = 0; i < 3000; i++) p.feed(10, .1);
      assert.equal(X.actualLevel(p), mode === 'smooth' ? start : 0);
    }
  }
});

test('a phone starts with lighter effects and still uses full output resolution', () => {
  const match = scope.window.matchMedia;
  scope.window.matchMedia = q => ({ matches: q === '(pointer:coarse)' });
  try {
    const { pace, flow } = X.controllers('auto', 'manual');
    assert.equal(X.actualLevel(pace), 3);
    assert.equal(X.actualLevel(flow), 3);
    assert.equal(X.FLOWS[X.actualLevel(flow)].out, 1);
    const detail = X.controllers('detail', 'manual');
    assert.equal(X.actualLevel(detail.pace), 0);
    assert.equal(X.actualLevel(detail.flow), 0);
  } finally { scope.window.matchMedia = match; }
});

function edgeDistance(p, a, b) { const x = b[0] - a[0], y = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1))); return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t); }
function gap(A, B) { if (X.convexHit(A, B)) return -1; let m = Infinity; for (const [P, Q] of [[A, B], [B, A]]) for (const p of P) for (let i = 0; i < Q.length; i++) m = Math.min(m, edgeDistance(p, Q[i], Q[(i + 1) % Q.length])); return m; }

for (const id of ['manual', 'auto', 'pendulum', 'alarm']) test(id + ': escape wheel teeth touch the pallets and never cut into them', () => {
  const e = clock(id), { M, S } = e, shape = M.escShape, mirrored = id === 'pendulum';
  const place = (m, poly) => poly.map(p => M4.apply(m, [p[0], p[1], 0]).slice(0, 2));
  for (let i = 0; i <= 40; i++) {
    S.osc = 1.5 + i / 20; S.amp = M.amp.full * .9; e.pose();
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
    S.osc = 99.86 + i / 160 * .28; e.pose();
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
    S.index = index; S.osc = 99.5 + i / 12; e.pose(); strip.fill(S, strip);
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

/* whether a point lies in the metal: faces passed on the way out less faces passed on the way in; `from`, `to`: only a piece of it */
function inMetal({ v, i }, p, from = 0, to = i.length, d = [.267, .535, .802]) {
  let n = 0;
  for (let k = from; k < to; k += 3) {
    const [a, b, c] = [0, 1, 2].map(j => { const o = i[k + j] * 8; return [v[o] - p[0], v[o + 1] - p[1], v[o + 2] - p[2]]; }), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], h = [d[1] * w[2] - d[2] * w[1], d[2] * w[0] - d[0] * w[2], d[0] * w[1] - d[1] * w[0]], det = u[0] * h[0] + u[1] * h[1] + u[2] * h[2]; if (Math.abs(det) < 1e-14) continue;
    const x = -(a[0] * h[0] + a[1] * h[1] + a[2] * h[2]) / det; if (x < 0 || x > 1) continue; const q = [-(a[1] * u[2] - a[2] * u[1]), -(a[2] * u[0] - a[0] * u[2]), -(a[0] * u[1] - a[1] * u[0])], y = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (y < 0 || x + y > 1) continue; if ((w[0] * q[0] + w[1] * q[1] + w[2] * q[2]) / det > 0) n += Math.sign(det) < 0 ? 1 : -1;
  }
  return n > 0;
}
const holds = (part, S, point) => { const p = M4.apply(M4.inv(part.pose ? part.pose(S) : part.home), point); return [...part.geos].some(([, g]) => inMetal(g, p)); };
test('auto: the seconds arbor has a clear path through the centre wheel and the hands', () => {
  const e = clock('auto'), { M, S } = e;
  e.pose();
  for (const z of [-4.78, -4.54, -4, -3.2, -2.15, -.4, .45, 1.8, 2.6, 2.85, 3.04]) {
    const r = z < -3.6 ? .14 : .3;
    for (let i = 0; i < 8; i++) {
      const point = [r * Math.cos(i * TAU / 8), r * Math.sin(i * TAU / 8), z];
      assert.ok(holds(M.by.fourth, S, [0, 0, z]), 'shaft at ' + z);
      for (const key of ['center', 'cannon', 'hourwheel', 'hourhand', 'minutehand'])
        assert.ok(!holds(M.by[key], S, point), key + ' cuts into the shaft at ' + z);
    }
  }
});
/* middle line of a spring from its outer end to the inner one, as the part itself or as another one sees it */
function line(part, S, by) { const d = part.dyn[0], m = part.pose ? part.pose(S) : part.home, t = by ? M4.mul(M4.inv(by.pose(S)), m) : m, l = []; d.fill(S, d); for (let k = 0; k < d.pts.length; k += 3) l.push(M4.apply(t, [d.pts[k], d.pts[k + 1], d.pts[k + 2]])); return l; }
const span = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]), bent = (a, b, c) => Math.abs(Math.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])));
const length = l => l.slice(1).reduce((a, p, i) => a + span(p, l[i]), 0);
/* least space between neighbouring coils; `turn`: how many points make most of a turn at the inner end */
function space(l, thick) { let least = Infinity; const c = [0, 1]; for (let i = 0; i < l.length; i += 3) { let a = 0; for (let j = i + 1; j < l.length; j++) { const p = l[j - 1], q = l[j]; a += Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]); if (Math.abs(a) > TAU * 1.3) break; if (Math.abs(a) > TAU * .7) least = Math.min(least, edgeDistance(l[i], p, q)); } } return least - thick; }

const HAIR = { manual: { thick: .055, high: .26 }, auto: { thick: .055, high: .26 }, alarm: { thick: .13, high: .8 }, k1: { thick: .23, high: .9 } };
for (const id in HAIR) test(id + ': the hairspring is pinned into the collet on the balance staff and turns with it', () => {
  const e = clock(id), { M, S } = e, { hairspring, balance, stud } = M.by, { thick, high } = HAIR[id], axis = balance.pose(S).slice(12, 14); let first, long, end; S.amp = M.amp.full;
  for (const set of [-1, 0, 1]) for (let i = 0; i <= 12; i++) {
    S.index = set; S.temp = 15 + set * 30; S.osc = 99.5 + i / 12; e.pose(); const l = line(hairspring, S), own = line(hairspring, S, balance).slice(-2), where = `${id}, ${set}, ${S.osc.toFixed(2)}: `, [root, tip] = l.slice(-2), z = tip[2]; first ||= own; long ||= length(l); end ||= l[0];
    own.forEach((p, k) => near(span(p, first[k]), 0, 1e-4, where + 'the inner end moves along with the staff')); near(span(l[0], end), 0, 1e-5, where + 'the outer end stands'); near(length(l) / long, 1, 1e-4, where + 'length of the strip');
    if (i % 4 === 0) { for (const k of [.12, .88]) assert.ok(holds(balance, S, [0, 1, 2].map(c => root[c] + (tip[c] - root[c]) * k)), where + 'its end goes through the collet'); assert.ok(holds(stud, S, l[0]), where + 'its other end is in the stud'); }
    for (let k = 1; k + 1 < l.length; k++) assert.ok(bent(l[k - 1], l[k], l[k + 1]) < (k + 2 === l.length ? .05 : .25), `${where}a kink of ${bent(l[k - 1], l[k], l[k + 1])} at point ${l.length - 1 - k}`);
    const round = l.map(p => [p[0] - axis[0], p[1] - axis[1]]), r = span(round.at(-2), [0, 0]), free = space(round, thick); assert.ok(free > .01, `${where}coils touch, ${free}`); let turned = 0; for (let k = l.length - 3; k >= 0; k--) { const p = round[k + 1], q = round[k]; turned += Math.abs(Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1])); if (turned > 1) assert.ok(span(q, [0, 0]) > r + thick / 2, where + 'a coil touches the collet'); if (turned > 9) break; }
    /* the pin beside the strip: its head stands out of the collet next to the place where the strip comes out */
    if (!i) { const u = [0, 1].map(c => (root[c] - tip[c]) / span(root, tip)), m = balance.pose(S), head = []; for (const [, g] of balance.geos) for (let k = 0; k < g.v.length; k += 8) { const p = M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]]), x = [p[0] - root[0], p[1] - root[1]], out = x[0] * u[0] + x[1] * u[1], side = Math.abs(x[0] * u[1] - x[1] * u[0]); if (Math.abs(p[2] - z) < high / 2 && out > thick * .1 && side < thick * 4 && out < thick * 3) head.push(side); } assert.ok(head.length > 4, where + 'there is a pin'); const least = Math.min(...head); assert.ok(least > thick * .25 && least < thick, `${where}the pin is ${least} from the middle of the strip`); }
  }
});

test('K1: the strip runs between the pins of the curb in every temperature, and without the correction the curb stands still', () => {
  const e = clock('k1'), { M, S } = e, { hairspring, curbpins, balance } = M.by, axis = balance.pose(S).slice(12, 14), far = p => Math.hypot(p[0] - axis[0], p[1] - axis[1]); S.amp = M.amp.full; const places = { true: [], false: [] };
  for (const comp of [true, false]) for (const temp of [-15, 0, 17, 30, 45]) for (let i = 0; i <= 8; i++) {
    S.comp = comp; S.temp = temp; S.osc = 99.5 + i / 8; e.pose(); const l = line(hairspring, S), m = curbpins.pose(S), foot = []; for (const [, g] of curbpins.geos) for (let k = 0; k < g.v.length; k += 8) if (g.v[k + 2] < l[0][2]) foot.push(M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]]));
    const mean = foot.reduce((a, p) => a + far(p), 0) / foot.length, pins = [foot.filter(p => far(p) < mean), foot.filter(p => far(p) >= mean)].map(q => { const c = [0, 1].map(k => (Math.min(...q.map(p => p[k])) + Math.max(...q.map(p => p[k]))) / 2); return { c, r: Math.max(...q.map(p => span(p, c))) }; });
    const outer = l.slice(0, Math.floor(l.length / 2)), side = pins.map(({ c, r }) => { let d = Infinity, s = 0; for (let k = 0; k + 1 < outer.length; k++) { const x = edgeDistance(c, outer[k], outer[k + 1]); if (x < d) { d = x; s = Math.sign((outer[k + 1][0] - outer[k][0]) * (c[1] - outer[k][1]) - (outer[k + 1][1] - outer[k][1]) * (c[0] - outer[k][0])); } } return [d - r - .115, s]; });
    for (const [free] of side) assert.ok(free > 0 && free < .3, `${comp}, ${temp} degrees, ${S.osc}: a pin is ${free} from the strip`); assert.ok(side[0][1] * side[1][1] < 0, 'one pin on either side'); places[comp].push(pins[0].c);
  }
  const way = l => Math.max(...l.map(p => span(p, l[0]))); assert.ok(way(places.false) < 1e-6, 'without the correction the curb stands still'); assert.ok(way(places.true) > 1, 'with it the pins travel along the strip'); S.comp = true;
});

test('K1: the springs of the remontoire and of the maintaining power are fastened at both ends', () => {
  const e = clock('k1'), { M, S } = e, check = (id, inner, outer, thick, held, moment) => { const s = M.by[id], by = [M.by[inner], M.by[outer]], a = line(s, S, by[0]).slice(-2), b = line(s, S, by[1])[0], l = line(s, S), where = `${id} ${moment}: `; if (!held.a) Object.assign(held, { a, b, long: length(l), turned: [] });
    a.forEach((p, k) => near(span(p, held.a[k]), 0, 1e-3, where + 'inner end')); near(span(b, held.b), 0, 1e-3, where + 'outer end'); near(length(l) / held.long, 1, 1e-4, where + 'length'); const [root, tip] = l.slice(-2); assert.ok(holds(by[0], S, [0, 1, 2].map(c => root[c] + (tip[c] - root[c]) * .3)), where + 'its inner end is in the metal'); const c = by[1].pose(S).slice(12, 14), out = l[0].slice(); for (const k of [0, 1]) out[k] = c[k] + (l[0][k] - c[k]) * (1 + thick / Math.hypot(l[0][0] - c[0], l[0][1] - c[1])); assert.ok(holds(by[1], S, out), where + 'its outer end lies on the wall');
    const free = space(l.map(p => [p[0] - c[0], p[1] - c[1]]), thick); assert.ok(free > .05, `${where}coils touch, ${free}`); for (let k = 1; k + 1 < l.length; k++) assert.ok(bent(l[k - 1], l[k], l[k + 1]) < .3, where + 'a kink'); held.turned.push(Math.atan2(a[0][1], a[0][0]) - Math.atan2(l.at(-2)[1] - c[1], l.at(-2)[0] - c[0]) + 0); return held; };
  run(e, 3); const rem = {}, main = {}; for (let t = 0; t < 40; t++) { run(e, .23, .023); check('remspring', 'contrate', 'fourth', .1, rem, `after ${t} steps`); check('maintspring', 'greatwheel', 'maintaining', .2, main, `after ${t} steps`); }
  S.wind = 1; S.windCmd = 1; for (let t = 0; t < 25; t++) { run(e, .2, .02); check('maintspring', 'greatwheel', 'maintaining', .2, main, `while it is wound, ${t}`); }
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

/* the weight of the pendulum clock at several heights; every surface point of a part where it stands then */
const WINDS = [0, .5, 3.3, 7.25, 9.9, 12, 14.9, 15], dots = (e, id) => { const p = e.M.by[id], m = p.pose(e.S), o = []; for (const [, g] of p.geos) for (let k = 0; k < g.v.length; k += 8) o.push(M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]])); return o; };
const flat = (p, c) => Math.hypot(p[0] - c[0], p[1] - c[1]);

test('the cable of the weight lies in the groove of its pulley and runs without a gap from the drum to the pin of the frame', () => {
  const e = clock('pendulum'), { M, S } = e, at = (id, p = [0, 0, 0]) => M4.apply(M.by[id].pose(S), p), G = at('greatwheel');
  /* free: the key is held; otherwise the drum has fallen back onto its click, by up to one tooth */
  for (const wind of WINDS) for (const free of [0, 1]) {
    S.wind = wind; S.free = free; e.pose(); const c = at('pulley'), left = at('rope1'), right = at('rope2'), R = (right[0] - left[0]) / 2, near3 = (p, q, tolerance, message) => near(Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), 0, tolerance, `${message} at ${wind} turns`);
    /* distance from the middle line of the piece that goes round under the pulley */
    const off = p => Math.hypot(flat(p, c) - R, p[2] - c[2]), loop = dots(e, 'ropeloop'), rc = Math.max(...loop.map(off)), wheel = dots(e, 'pulley'); assert.ok(rc > .4 && rc < .8, 'a cable about 1 mm thick'); assert.ok(loop.every(p => p[1] < c[1] + rc * .05), 'it touches only the lower half');
    near(Math.min(...wheel.map(off)), rc, .06, 'it lies on the bed of the groove and does not cut into it'); for (const s of [-1, 1]) assert.ok(Math.max(...wheel.filter(p => (p[2] - c[2]) * s > rc).map(p => flat(p, c))) > R + rc, 'the walls of the groove reach past it on both sides');
    near3(left, [c[0] - R, c[1], c[2]], 1e-6, 'left strand and loop meet'); near3(at('rope2', [0, -1, 0]), [c[0] + R, c[1], c[2]], 1e-6, 'right strand and loop meet'); near3(at('weight', [0, 26, 0]), c, 1e-6, 'the bolt of the weight is the axis of the pulley');
    /* above: the strand leaves the drum where its wound part ends */
    const up = at('rope1', [0, 1, 0]); near3(up, [left[0], G[1], c[2]], 1e-6, 'the strand hangs straight down from the drum'); if (wind) { const p = M.by.rope, [, g] = [...p.geos][0], n = 3 * Math.floor(g.i.length / 3 * p.partial(S)), m = p.pose(S), end = [...g.i.slice(n - 60, n)].map(i => M4.apply(m, [g.v[i * 8], g.v[i * 8 + 1], g.v[i * 8 + 2]])), turn = q => Math.atan2(q[1] - G[1], q[0] - G[0]) / X.DEG, last = Math.min(...end.map(turn)), cover = Math.max(...dots(e, 'ropetop').map(turn)); assert.ok(last < cover - 5 && last > -.5, `the wound part ends where the strand leaves it, under the piece that covers its end: ${last} deg at ${wind} turns`); near(end.reduce((a, q) => a + q[2], 0) / end.length, c[2], .1, 'and in the same plane'); }
    /* the other end lies over the pin and comes back to its own strand, where both are clamped together */
    const hook = dots(e, 'ropehook'), pin = [0, 1].map(k => (Math.min(...hook.map(p => p[k])) + Math.max(...hook.map(p => p[k]))) / 2), thick = Math.min(...hook.map(p => flat(p, pin)).filter(r => r > .1)), eye = dots(e, 'ropeeye'), round = eye.filter(p => flat(p, pin) < thick + 2.2 * rc && Math.abs(p[2] - c[2]) <= rc + 1e-6); assert.ok(Math.min(...eye.map(p => flat(p, pin))) > thick - .02, 'the loop does not cut into the pin'); const over = new Set(round.map(p => Math.floor((Math.atan2(p[1] - pin[1], p[0] - pin[0]) / TAU + 1) % 1 * 24))); for (let k = 0; k < 12; k++) assert.ok(over.has(k), 'the loop hangs on the pin from one side to the other'); assert.ok(eye.some(p => flat(p, right) < rc + .05 && p[1] <= right[1]), 'and goes on as the right strand');
  }
});

test('the pulley rolls along the cable that stands still, and its pin is clear of everything that turns', () => {
  const e = clock('pendulum'), { M, S } = e, pose = wind => { S.wind = wind; S.free = 1; e.pose(); return M.by.pulley.pose(S).slice(); };
  for (const wind of WINDS.slice(1, -1)) { const a = pose(wind), b = pose(wind + .01), R = (M.by.rope2.pose(S)[12] - M.by.rope1.pose(S)[12]) / 2, up = b[13] - a[13], turn = angleDiff(turnOf(b), turnOf(a)) * R; assert.ok(up > .1, 'winding lifts the weight'); near(up + turn, 0, up * 1e-3, 'the side of the standing strand does not slip'); near(up - turn, .01 * TAU * M.by.rope1.pose(S)[12], up * 1e-3, 'the other side follows the cable that the drum takes up'); }
  /* the pin sits in the back plate; the arms of the great wheel and its click pass in front of it */
  const hook = dots(e, 'ropehook'), from = Math.min(...hook.map(p => p[2])), G = M.by.greatwheel.pose(S), reach = Math.min(...hook.map(p => flat(p, [G[12], G[13]])));
  for (const id of ['greatwheel', 'drumclick', 'drum']) { const l = dots(e, id).filter(p => flat(p, [G[12], G[13]]) > reach - 1); assert.ok(l.every(p => p[2] < from - .5), id + ' turns in front of the pin'); } assert.ok(Math.max(...hook.map(p => p[2])) > Math.min(...dots(e, 'backplate').map(p => p[2]).filter(z => z > 17)) + 1, 'it is held by the back plate');
});

test('the weight passes the pendulum, the great wheel and the wooden case without touching them', () => {
  const e = clock('pendulum'), { M, S } = e, box = l => [0, 1, 2].map(c => [Math.min(...l.map(p => p[c])), Math.max(...l.map(p => p[c]))]); S.amp = M.amp.full; let close = Infinity;
  for (let wind = 0; wind <= 15; wind += .5) {
    S.wind = wind; S.free = 1; for (const beat of [9.5, 10, 10.5]) { S.osc = beat; e.pose(); const W = M.by.weight.pose(S), top = Math.max(...dots(e, 'weight').map(p => p[1])) - W[13]; for (const id of ['bob', 'pendulum', 'nut', 'greatwheel']) for (const p of dots(e, id)) { const y = p[1] - W[13]; if (y < -88 || y > top) continue; close = Math.min(close, y > 5 ? Math.max(Math.abs(p[0] - W[12]) - 11, Math.abs(p[2] - W[14]) - 3.3) : Math.hypot(p[0] - W[12], p[2] - W[14]) - 22); } }
    const w = box(dots(e, 'weight')), wood = dots(e, 'board').filter(p => p[1] > w[1][0] - 20 && p[1] < w[1][1] + 20 && Math.abs(p[0]) > 60); for (const p of wood) assert.ok(p[2] > w[2][1] + 2, 'the case is behind the weight');
  }
  assert.ok(close > 1, 'least room: ' + close);
});

test('the bob of the pendulum rests on the rating nut, which stays on the thread of the rod and moves along it as its pitch tells', () => {
  const e = clock('pendulum'), { M, S } = e, { bob, nut, pendulum } = M.by, all = p => [...p.geos].flatMap(([, g]) => { const l = []; for (let k = 0; k < g.v.length; k += 8) l.push([g.v[k], g.v[k + 1], g.v[k + 2]]); return l; });
  /* the crests of the thread, seen from the rod: height and angle */
  const crest = all(pendulum).map(([x, y, z]) => [Math.hypot(x, z - 36), y, Math.atan2(-(z - 36), x)]).filter(([r, y]) => Math.abs(r - 2) < 1e-6 && y < -281.8), ends = [Math.min(...crest.map(c => c[1])), Math.max(...crest.map(c => c[1]))];
  assert.ok(crest.length > 500, 'there is a thread'); let phase, before; S.osc = 10; S.amp = 0;
  for (let len = -5; len <= 5; len += .25) {
    S.len = len; e.pose(); const where = ` at ${len} mm`, own = M4.inv(pendulum.pose(S)), seen = p => all(p).map(q => M4.apply(M4.mul(own, p.pose(S)), q)), N = seen(nut), B = seen(bob).filter(q => Math.hypot(q[0], q[2] - 36) < 4), top = Math.max(...N.map(q => q[1])), low = Math.min(...N.map(q => q[1]));
    near(Math.min(...B.map(q => q[1])), top, 1e-6, 'the bob sits on the nut' + where); near(top, -248.5 - len - 38.8, 1e-6, 'the shift is drawn as large as it is' + where);
    assert.ok(low > ends[0] + 4 && top < ends[1] + 3, `the nut (${low} to ${top}) is on the thread (${ends})${where}`);
    /* where the crests stand in the nut: always at the same place, as the nut has the same thread */
    const m = M4.mul(own, nut.pose(S)), turn = Math.atan2(-m[2], m[0]), now = crest.slice(0, 200).map(([, y, a]) => { const h = (y - m[13] - .7 * (a - turn) / TAU) / .7; return h - Math.floor(h); }); phase ??= now; now.forEach((x, i) => { const d = Math.abs(x - phase[i]); assert.ok(Math.min(d, 1 - d) < 1e-4, 'the nut runs over the thread' + where); });
    if (before !== undefined) near(Math.abs(angleDiff(turn, before)), Math.abs(TAU * .25 / .7 - TAU * Math.round(.25 / .7)), 1e-6, 'a turn for 0.7 mm' + where); before = turn;
    /* the rod runs freely through the guide on top of the bob, which is close around it */
    const y = -248.5 - len + 39, to = p => M4.apply(M4.mul(M4.inv(bob.pose(S)), pendulum.pose(S)), p), metal = p => [...bob.geos].some(([, g]) => inMetal(g, to(p))); for (const s of [-1, 1]) { assert.ok(!metal([s * 2.65, y, 36]) && !metal([0, y, 36 + s * 1.85]), 'the rod has room' + where); assert.ok(metal([s * 3, y, 36]) && metal([0, y, 36 + s * 2.3]), 'it is guided' + where); }
    for (const k of ['steel', 'wood', 'brass', 'invar']) { const v = all(M.by[k + 'rod']); assert.ok(Math.min(...v.map(q => q[1])) < y - 5 && Math.max(...v.map(q => Math.abs(q[0]))) <= 2.6 + 1e-9, 'the rod reaches into the bob' + where); }
  }
});

test('the rating nut is turned at a pace that can be followed, also while the clock stands, and the rod is made of what has been chosen', () => {
  const e = clock('pendulum'), { M, S } = e; run(e, 1); for (const [goal, paused] of [[5, false], [-1.3, true], [-1.35, false], [0, true]]) {
    e.paused = paused; S.lenGoal = goal; assert.ok(M.live(S), 'it moves while the clock is stopped'); let t = 0, was = S.len; const way = Math.sign(goal - was); while (S.lenGoal != null && t < 12) { e.simulate(1 / 60); t += 1 / 60; const d = (S.len - was) * way; assert.ok(d > 0 && d <= 3 * .7 / 60 + 1e-9, 'at most three turns a second'); was = S.len; } assert.equal(S.len, goal); assert.ok(t < 6, `${t} s for the way to ${goal}`);
  }
  assert.ok(!M.live(S)); const rods = M.parts.filter(p => p.id.endsWith('rod')); assert.equal(rods.length, 4); for (const rod of ['steel', 'wood', 'brass', 'invar']) { S.rod = rod; assert.equal(rods.filter(p => e.targetAlpha(p) > 0).map(p => p.id).join(), rod + 'rod'); assert.ok(Number.isFinite(e.rate(M, S))); }
});

for (const id of ['manual', 'auto', 'alarm']) test(id + ': the guard pin holds the fork while the balance swings freely and passes the roller through its hollow', () => {
  const e = clock(id), M = e.M, { D2, rj, range } = M.esc, roller = .75 * rj, fork = M.by.pallet, guard = M.by.guard, balance = M.by.balance;
  let tip = -Infinity; for (const [, g] of guard.geos) for (let k = 0; k < g.v.length; k += 8) tip = Math.max(tip, g.v[k + 1]);
  const free = a => Math.hypot(D2 * Math.sin(a), D2 * Math.cos(a) - tip) - roller;
  assert.ok(free(range) > .01, `the point is clear of the roller at rest: ${free(range)}`);
  let a = range; while (a > 0 && free(a) > 0) a -= 1e-4; assert.ok((range - a) / X.DEG < 1, `a jolt can tip the fork by ${(range - a) / X.DEG} deg only, less than the teeth lock`);
  assert.ok(free(0) < -.05, 'without the hollow the point could not pass');
  let inside = 0; for (let i = 0; i <= 200; i++) {
    e.S.osc = 99.5 + i / 200; e.pose(); const p = M4.apply(guard.pose(e.S), [0, tip, 0]), b = balance.pose(e.S), x = p[0] - b[12], y = p[1] - b[13], q = [x * b[0] + y * b[1], x * b[4] + y * b[5]];
    if (Math.hypot(...q) < roller) { inside++; assert.ok(Math.hypot(q[0] - .79 * rj, q[1]) < .25 * rj, `the point is in the hollow at ${e.S.osc}`); }
  }
  assert.ok(inside > 0, 'the point does pass the roller'); assert.equal(turnOf(guard.pose(e.S)), turnOf(fork.pose(e.S)));
});

test('K1: the teeth press on the diamonds and never cut into them', () => {
  const e = clock('k1'), { M, S } = e, v = M.esc.v; let deepest = Infinity, touching = 0, all = 0;
  for (let i = 0; i <= 80; i++) {
    S.osc = 1.5 + i / 40; S.amp = M.amp.full; e.pose(); all++;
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
  const spot = () => { const w = M.by.escapewheel.pose(S), c = M.by.contrate.pose(S); return { w, c }; }; S.osc = 4; e.pose(); const a = spot(); S.osc = 4.9; e.pose(); const b = spot();
  const invert = (m, p) => { const d = [p[0] - m[12], p[1] - m[13], p[2] - m[14]]; return [0, 4, 8].map(k => m[k] * d[0] + m[k + 1] * d[1] + m[k + 2] * d[2]); }, dS = M.anchors.dS, touch = [M.anchors.Q[0] + 14.4 * Math.cos(dS), M.anchors.Q[1] + 14.4 * Math.sin(dS), M.anchors.escape[2] - 1.44];
  const move = (m, n) => { const q = M4.apply(n, invert(m, touch)); return (q[0] - touch[0]) * -Math.sin(dS) + (q[1] - touch[1]) * Math.cos(dS); }; const wheel = move(a.c, b.c), pinion = move(a.w, b.w);
  assert.ok(Math.abs(wheel) > .1, 'the wheel moves'); near(pinion, wheel, .02, 'both move by the same way at the point of contact');
});

test('K1: the remontoire is rewound eight times a minute; the hook drops first, then the pin runs into it', () => {
  const e = clock('k1'), { M, S } = e, { free, turnTime, rest } = M.catch, dt = .01, runs = []; let last = null, start = 0, turned = 0;
  for (const amp of [124, 95]) { last = null; runs.length = 0; S.amp = amp;
    for (let t = 3; t < 63; t += dt) {
      S.osc = t * 5; e.pose(); const wheel = S.a.lock, m = M.by.detent.pose(S), lift = Math.atan2(m[1], m[0]), step = last === null ? 0 : wheel - last, at = `${t.toFixed(2)} s, amplitude ${amp}`; last = wheel;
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

/* faces of a body by side: how much of them is seen from +z, once each, and whether every edge joins two faces that run the opposite way */
function skin(g) {
  const at = i => g.v.slice(i * 8, i * 8 + 3), key = i => at(i).map(x => Math.round(x * 1e7)).join(), edges = new Map(); let seen = 0, solid = 0;
  for (let k = 0; k < g.i.length; k += 3) {
    const [a, b, c] = [0, 1, 2].map(j => at(g.i[k + j])), area = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    solid += (a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; if (a[2] + b[2] + c[2] > 1.5) seen += Math.abs(area);
    for (let j = 0; j < 3; j++) { const p = key(g.i[k + j]), q = key(g.i[k + (j + 1) % 3]); if (p === q) continue; const e = p < q ? p + '/' + q : q + '/' + p; edges.set(e, (edges.get(e) || 0) + (p < q ? 1 : -1)); }
  }
  return { seen, solid, open: [...edges.values()].filter(n => n).length };
}
test('a bevelled plate has no folds, not even at points and walls narrower than two bevels', () => {
  const ring = (r, n, [x, y] = [0, 0]) => Array.from({ length: n }, (_, i) => [x + r * Math.cos(i * TAU / n), y + r * Math.sin(i * TAU / n)]), hand = [[-.5, 0], [.5, 0], ...Array.from({ length: 9 }, (_, i) => { const a = (i - .5) * Math.PI / 8; return [.05 * Math.cos(a), 8 + .05 * Math.sin(a)]; })];
  for (const [name, loops] of [
    ['a long point', [hand]], ['a small rounding', [X.contour(X.SD.capsule([0, 0], [3, 0], .4, .12), [-1, -1, 4, 1], .06)[0]]],
    ['a hole close to the edge', [[[0, 0], [4, 0], [4, 4], [0, 4]], ring(.8, 28, [2, 1])]], ['two holes close together', [[[0, 0], [6, 0], [6, 4], [0, 4]], ring(.8, 28, [2, 2]), ring(.8, 28, [3.8, 2])]],
    ['a hole with points between two circles', [[[-3, -2], [3, -2], [3, 2], [-3, 2]], X.contour(X.SD.union(X.SD.circle([-.7, 0], .8), X.SD.circle([.7, 0], .8)), [-2, -1, 2, 1], .08)[0]]],
    ['a corner with near points', [[[0, 0], [5, 0], [5, 3], [.3, 3.03], [0, 3.06]]]]
  ]) {
    const area = loops.reduce((s, l, i) => s + (i ? -1 : 1) * Math.abs(X.loopArea(l)), 0), s = skin(X.extrude(loops, 0, 1, .2));
    near(s.seen, area, area * 2e-4, name + ': every place of the front is covered once'); assert.equal(s.open, 0, name + ': the body is closed'); assert.ok(s.solid > area * .8 && s.solid < area, name + ': its faces are turned outwards');
  }
  /* where there is room enough the bevel keeps its full width */
  const g = X.extrude([[0, 0], [4, 0], [4, 3], [0, 3]], 0, 1, .2), top = new Set(); for (let k = 0; k < g.v.length; k += 8) if (g.v[k + 2] === 1) top.add([g.v[k], g.v[k + 1]].map(x => x.toFixed(4)).join()); assert.deepEqual([...top].sort(), ['0.2000,0.2000', '0.2000,2.8000', '3.8000,0.2000', '3.8000,2.8000']);
});
test('the faces of all parts are turned outwards', () => {
  for (const id of IDS) {
    const { M } = clock(id); let wrong = 0; const where = new Set();
    for (const p of M.parts) for (const [, g] of p.geos) for (let k = 0; k < g.i.length; k += 3) {
      const v = g.v, [a, b, c] = [g.i[k] * 8, g.i[k + 1] * 8, g.i[k + 2] * 8], u = [0, 1, 2].map(j => v[b + j] - v[a + j]), w = [0, 1, 2].map(j => v[c + j] - v[a + j]), n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
      if (l > 1e-9 && [a, b, c].every(o => n[0] * v[o + 3] + n[1] * v[o + 4] + n[2] * v[o + 5] < -.1 * l)) { wrong += l / 2; where.add(p.id); }
    }
    /* K1: only slivers at the finest points of the pierced plates and in the curls of the bow */
    assert.ok(wrong <= (id === 'k1' ? 2 : 0), `${id}: ${wrong} mm2 in ${[...where]}`);
  }
});
test('K1: the guard beside the fly is bent evenly round the plate', () => {
  const g = [...clock('k1').M.by.guard.geos.values()][0], at = i => g.v.slice(i * 8, i * 8 + 3); let lo = Infinity, hi = 0;
  for (let k = 0; k < g.i.length; k += 3) for (let j = 0; j < 3; j++) { const a = at(g.i[k + j]), b = at(g.i[k + (j + 1) % 3]); for (let i = 0; i <= 8; i++) { const r = Math.hypot(a[0] + (b[0] - a[0]) * i / 8, a[1] + (b[1] - a[1]) * i / 8); lo = Math.min(lo, r); hi = Math.max(hi, r); } }
  assert.ok(lo > 47.13 && hi < 47.61, `from ${lo} to ${hi}`);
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
    for (let i = 0; i < 4000; i++) { /* the fall takes less than a hundredth of a beat */ e.S.osc = 2 + i / 2000; e.pose(); const key = e.phase(); seen.add(key); assert.ok(X.PHASES[kind][key], `${id}: ${key}`); if (i % 10 === 0 && (key === 'hold' || key === 'push' || key === 'back')) assert.ok(e.stepView().some(v => v.contact), `${id}: no contact in ${key} at ${e.S.osc}`); }
    assert.deepEqual([...seen].sort(), Object.keys(X.PHASES[kind]).sort(), id);
  }
});

test('gear trains turn the minute hand once an hour and the seconds hand once a minute', () => {
  for (const id of IDS) {
    const e = clock(id), { M, S } = e, at = beats => { S.osc = beats; e.pose(); return { ...S.a }; };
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

test('the bridle of the automatic leans on the steep side of a groove, jumps from groove to groove and never cuts into the wall', () => {
  const e = clock('auto'), { M, S } = e, hop = TAU / 6, strip = M.by.springhook.dyn[0], coil = M.by.mainspring.dyn[0], b = X.slidingBridle({ rb: 6.88, t: .22, z: 1.25 }, .125);
  /* what the ribbon looks like, as distances from the axis; the outer side of it in the frame of the barrel */
  const outside = () => { strip.fill(S, strip); const v = strip.rib.v, o = []; for (let k = 0; k < v.length; k += 8) if (v[k + 2] > 1.25) o.push([Math.atan2(v[k + 1], v[k]) + S.a.hook - S.a.barrel, Math.hypot(v[k], v[k + 1])]); return o; };
  const room = () => outside().reduce((m, [a, r]) => Math.min(m, b.wallAt(a) - r), 9);
  e.setWind(.5); e.pose(); const rest = room(); assert.ok(rest > -.002 && rest < .01, 'it lies on the wall: ' + rest);
  /* the pull of the spring goes towards smaller angles, there the end cannot go on, but nothing holds it back */
  S.slip = .006; e.pose(); assert.ok(room() < -.01, 'the steep side stands in the way'); S.slip = -.006; e.pose(); assert.ok(room() > -.002, 'the other way is free'); S.slip = 0;
  for (let i = 0; i <= 60; i++) { S.skid = hop * (1 - i / 60); S.slip = hop * i / 60; S.wind = M.power.turns - i / 360; e.pose(); assert.ok(room() > -.012, `it cuts into the wall in the jump: ${i} ${room()}`); }
  /* it keeps clear of the next coil, however far the spring is wound */
  S.skid = S.slip = 0; for (const w of [0, .25, .5, .75, 1]) { e.setWind(w); e.pose(); strip.fill(S, strip); coil.fill(S, coil); for (let i = 0; i < b.n; i += 3) { if (b.angles[i] < .02) continue; const r = Math.hypot(strip.pts[3 * i], strip.pts[3 * i + 1]) - b.t / 2; for (let k = 40; k < 640; k++) { const a = Math.atan2(coil.pts[3 * k + 1], coil.pts[3 * k]) - S.a.hook - b.angles[i]; if (Math.abs(a - TAU * Math.round(a / TAU)) < .02) assert.ok(Math.hypot(coil.pts[3 * k], coil.pts[3 * k + 1]) + .0625 < r, 'the next coil is touched at ' + w); } } }
});

test('a full automatic gives way by one groove at a time, at every speed, and by hand as well', () => {
  for (const speed of [1, 20, 600]) {
    const e = clock('auto'), { S, M } = e, hop = TAU / 6; e.setWind(1); S.act = 1; e.speed = speed; let gain = 0, jumps = 0, was = 0, low = 9, whole = 0;
    for (let i = 0; i < 60; i++) {
      const arbor = S.a.barrel - TAU * S.wind - S.slip; e.simulate(1 / 60); assert.ok(S.a.barrel - TAU * S.wind - S.slip <= arbor + 1e-2 * speed, 'the arbor does not run back'); assert.ok(S.wind <= M.power.turns + 1e-3); low = Math.min(low, S.wind); assert.ok(S.gain >= gain - 1e-9); gain = S.gain;
      if (!S.skid) { const n = S.slip / hop; near(n, Math.round(n), 1e-6, 'it rests in a groove'); whole++; } if (S.slip > was) jumps++; was = S.slip;
    }
    assert.ok(jumps > 0 && whole > 0, 'it jumps at ' + speed); assert.ok(low > M.power.turns - .18, 'it gives way by one groove only: ' + low);
  }
  /* wound by hand, even while the watch stands still */
  const e = clock('auto'), { S } = e; e.paused = true; e.setWind(1); S.windCmd = 1; const crown = S.a.windpin; run(e, 3); assert.ok(S.slip > TAU / 6 * 1.9, 'by hand: ' + S.slip); assert.ok(Math.abs(S.a.windpin - crown) > 1, 'the crown goes on turning');
  /* so fast that single jumps cannot be seen, nothing that is told or shown trembles */
  const f = clock('auto'); f.setWind(1); f.S.act = 1; f.speed = 600; run(f, .5); const seen = new Set(), coils = new Set(); for (let i = 0; i < 30; i++) { f.simulate(1 / 60); const T = f.glance(1 / 60); seen.add(f.share()); coils.add(T.a.hook === T.a.barrel ? f.M.by.mainspring.dyn[0].of(T)[1] : -1); } assert.equal(seen.size, 1); assert.deepEqual([...coils], [0]);
});

test('nothing stands in the way of the rotor: the bridge stands beside its weight and screw, and the post of the rotor on the bridge', () => {
  const e = clock('auto'), { M, S } = e, rotor = M.by.rotor, corners = (p, m) => [...p.geos.values()].flatMap(g => { const o = []; for (let k = 0; k < g.v.length; k += 8) o.push(M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]])); return o; }), box = l => [0, 1, 2].map(c => [Math.min(...l.map(p => p[c])), Math.max(...l.map(p => p[c]))]);
  /* what the rotor sweeps over: for every distance from its axis the lowest metal in any position */ const m = rotor.pose(S), axis = [m[12], m[13]], low = new Map(), R = p => Math.hypot(p[0] - axis[0], p[1] - axis[1]); for (const g of rotor.geos.values()) for (let k = 0; k < g.i.length; k += 3) { const t = [0, 1, 2].map(j => M4.apply(m, [0, 1, 2].map(c => g.v[8 * g.i[k + j] + c]))); for (let a = 0; a <= 4; a++) for (let b = 0; a + b <= 4; b++) { const p = [0, 1, 2].map(c => t[0][c] + (t[1][c] - t[0][c]) * a / 4 + (t[2][c] - t[0][c]) * b / 4), r = Math.round(R(p) * 10); low.set(r, Math.min(low.get(r) ?? Infinity, p[2])); } }
  const inner = 30 /* the post itself is within 3 mm of the axis */, touch = []; for (const p of M.parts) { if (p === rotor || p.kind === 'case' || p.kind === 'cover') continue; const l = corners(p, p.pose ? p.pose(S) : p.home); if (box(l)[2][1] < Math.min(...low.values())) continue; for (const q of l) { const r = Math.round(R(q) * 10); if (r < inner) continue; const z = Math.min(...[-1, 0, 1].map(d => low.get(r + d) ?? Infinity)); if (q[2] > z - .02) { touch.push(`${p.id} at ${(r / 10).toFixed(1)}: ${q[2].toFixed(2)} reaches up to the rotor at ${z.toFixed(2)}`); break; } } } assert.deepEqual(touch, []);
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
    const hits = ([w, k]) => { const parts = c.parts.map(q => q.map(p => { const v = X.rot2(p, k); return [v[0] + c.pivot[0], v[1] + c.pivot[1]]; })); for (let n = 0; n < c.z; n++) { for (const piece of c.tooth) { const tooth = piece.map(p => X.rot2(p, w + n * pitch)); if (parts.some(q => X.convexHit(tooth, q))) return true; } } return false; };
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

/* What is drawn, cut at a height: pairs of points in the frame of the part. n: only this surface of the part. */
function slice(e, id, z, n) {
  const p = e.M.by[id], h = z - p.pose(e.S)[14], out = [], all = [...[...p.geos].map(([, g]) => [g, p.partial ? 3 * Math.floor(g.i.length / 3 * p.partial(e.S)) : g.i.length]), ...p.dyn.map(d => (d.fill(e.S, d), [d.rib, d.rib.i.length]))];
  for (const [{ v, i }, count] of n === undefined ? all : [all[n]]) for (let k = 0; k < count; k += 3) {
    const q = []; for (let j = 0; j < 3; j++) { const a = i[k + j] * 8, b = i[k + (j + 1) % 3] * 8, s = v[a + 2] - h, t = v[b + 2] - h; if (s > 0 !== t > 0) q.push([v[a] + (v[b] - v[a]) * s / (s - t), v[a + 1] + (v[b + 1] - v[a + 1]) * s / (s - t)]); }
    if (q.length === 2 && (q[0][0] !== q[1][0] || q[0][1] !== q[1][1])) out.push(q);
  }
  return out;
}
const laid = (m, L, turn = 0) => { const c = Math.cos(turn), s = Math.sin(turn); return L.map(q => q.map(p => { const x = p[0] * c - p[1] * s, y = p[0] * s + p[1] * c; return [m[0] * x + m[4] * y + m[12], m[1] * x + m[5] * y + m[13]]; })); };
const within = (p, L) => { let c = false; for (const [a, b] of L) if (a[1] > p[1] !== b[1] > p[1] && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) c = !c; return c; };
const away = (p, L) => { let m = Infinity; for (const [a, b] of L) m = Math.min(m, edgeDistance(p, a, b)); return m; };
/* only the edges of L near those of K */
const beside = (L, K, r = .5) => { const box = [0, 1].map(c => K.reduce((o, q) => [Math.min(o[0], q[0][c], q[1][c]), Math.max(o[1], q[0][c], q[1][c])], [Infinity, -Infinity])); return L.filter(([a, b]) => [0, 1].every(c => Math.max(a[c], b[c]) > box[c][0] - r && Math.min(a[c], b[c]) < box[c][1] + r)); };
/* how deep two sections cut into each other, and the room between them */
const depth = (A, B) => { let m = 0; for (const [P, Q, F] of [[A, B, B], [B, A, A]]) for (const [p] of beside(P, Q, 0)) if (within(p, F)) m = Math.max(m, away(p, F)); return m; };
const room = (A, B) => { let m = Infinity; const a = beside(A, B, 2), b = beside(B, A, 2); for (const [p] of a) m = Math.min(m, away(p, b)); for (const [p] of b) m = Math.min(m, away(p, a)); return m; };

for (const [id, heights] of [['manual', [4.79, 4.84, 4.9, 4.95, 5, 5.05]], ['auto', [4.79, 4.84, 4.9, 4.95, 5, 5.05]], ['alarm', [14.32, 14.38, 14.44]]]) test(id + ': the regulator does not run into the holder of the stud at either end of its way', () => {
  const e = clock(id), { M, S } = e; let seen = 0; for (const z of heights) for (let k = -4; k <= 4; k++) {
    S.index = k / 4; e.pose(); const [a, b] = ['regulator', 'stud'].map(p => laid(M.by[p].pose(S), slice(e, p, z))); if (a.length && b.length) seen++; else continue;
    assert.ok(depth(a, b) < 1e-3, `at ${S.index}, height ${z}: ${depth(a, b)}`);
  }
  assert.ok(seen, 'both are cut at the same height somewhere');
});

/* clock, wheel and its surface (undefined: all), clicks and their surface, springs, the part that carries the clicks and a height at which it is cut below them,
   sense in which the wheel may turn, number of teeth, height of the cut, state for u teeth: free = 1 while the key turns the wheel */
const wound = (key, z, from) => (e, u, free) => { e.S[key] = from + u / z; e.S.free = e.S.afree = free; e.pose(); };
const CLICKS = [
  { id: 'manual', wheel: ['ratchet'], clicks: ['click'], springs: 'clickspring', on: ['barrelbridge', 3.9], wind: -1, teeth: 52, z: 4.28, set: wound('wind', 52, 3) },
  { id: 'pendulum', wheel: ['drum'], clicks: ['drumclick'], springs: 'clickspring', on: ['greatwheel', -11.2], wind: 1, teeth: 24, z: -10.2, set: wound('wind', 24, 6) },
  { id: 'alarm', wheel: ['springarbor'], clicks: ['greatclick'], springs: 'clickspring', on: ['greatwheel', -8.95], wind: 1, teeth: 18, z: -8.25, set: wound('wind', 18, 1) },
  { id: 'alarm', wheel: ['alarmarbor'], clicks: ['alarmclick'], springs: 'alarmclickspring', on: ['alarmgreat', -9.2], wind: 1, teeth: 16, z: -8.5, set: wound('aw', 16, 1) },
  { id: 'k1', wheel: ['fuseeratchet'], clicks: ['fuseeclick0', 'fuseeclick1'], springs: 'fuseeclicksprings', on: ['maintaining', 3.4], wind: 1, teeth: 55, z: 3.95, set: wound('wind', 55, 3) },
  /* the ratchet of the maintaining power: it rests on its detents while the key turns, otherwise it goes round with the great wheel, once in four hours */
  { id: 'k1', wheel: ['maintratchet'], clicks: ['maindetent', 'maindetent1'], springs: 'detentsprings', on: ['pillarplate', -1.5], wind: -1, teeth: 75, z: -2.9, set: (e, u, free) => { e.S.wind = 3; e.S.free = 1 - free; e.S.osc = 7e4 + 960 * u; e.S.E = e.S.osc; e.pose(); } },
  { id: 'k1', wheel: ['springratchet', 0], clicks: [['springratchet', 1]], teeth: 30, wind: -1, z: -2.9, set: e => e.pose() }
];
/* sections of the wheel, of its clicks and of the springs in the state that has just been set */
const seeClicks = (e, r) => { const at = (id, n) => laid(e.M.by[id].pose(e.S), slice(e, id, r.z, n)), centre = e.M.by[r.wheel[0]].pose(e.S); return { wheel: at(...r.wheel), clicks: r.clicks.map(c => at(...[c].flat())), springs: !r.springs ? [] : e.M.by[r.springs].dyn.length ? e.M.by[r.springs].dyn.map((_, i) => at(r.springs, i + e.M.by[r.springs].geos.size)) : [at(r.springs)], centre: [centre[12], centre[13]] }; };
const turned = (L, c, a) => laid([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, c[0], c[1], 0, 1], L.map(q => q.map(p => [p[0] - c[0], p[1] - c[1]])), a);
/* by which part of a tooth the wheel could still fall back until it is held by the click */
const play = (r, wheel, click, centre) => { for (let u = 0; u < 1; u += .01) if (depth(wheel, turned(click, centre, r.wind * u * TAU / r.teeth)) > 1e-3) return u; return 1; };

for (const r of CLICKS) test(`${r.id}, ${r.wheel[0]}: a tooth bears on the end of the click, and the click is screwed to metal`, () => {
  const e = clock(r.id); for (const u of [0, .13, .37, .5, .81]) {
    r.set(e, u, 0); const s = seeClicks(e, r), left = s.clicks.map(c => play(r, s.wheel, c, s.centre)).sort((a, b) => a - b);
    assert.ok(left[0] <= .03, `the wheel can fall back by ${left[0]} of a tooth before anything holds it`); if (left.length > 1) near(left[1], .5, .03, 'the other click of the pair drops half a tooth later');
    for (const c of s.clicks) assert.ok(depth(s.wheel, c) < .003, 'the click does not cut into the wheel');
  }
  if (r.on) { const base = laid(e.M.by[r.on[0]].pose(e.S), slice(e, ...r.on)); for (const id of r.clicks) { const m = e.M.by[id].pose(e.S), p = [m[12], m[13]]; assert.ok(within(p, base) && away(p, base) > .3, id + ' turns on a screw that has metal around it'); } }
});

for (const r of CLICKS.filter(r => r.springs)) test(`${r.id}, ${r.wheel[0]}: the click slides over the teeth without cutting into them, pressed by its spring`, () => {
  const e = clock(r.id), angles = []; for (let k = 0; k < 48; k++) {
    r.set(e, k / 48, 1); const s = seeClicks(e, r), where = ` at ${k}/48 of a tooth`; assert.equal(s.springs.length, s.clicks.length, 'each click has its spring'); angles.push(turnOf(e.M.by[r.clicks[0]].pose(e.S)) - (r.on[0] === 'pillarplate' ? 0 : turnOf(e.M.by[r.on[0]].pose(e.S))));
    for (const c of s.clicks) { assert.ok(depth(s.wheel, c) < .006, 'overlap' + where); assert.ok(room(s.wheel, c) < .006, 'the click hangs in the air' + where); }
    s.springs.forEach((q, i) => { assert.ok(depth(q, s.clicks[i]) < .003, 'the spring cuts into the click' + where); assert.ok(room(q, s.clicks[i]) < .04, 'the spring does not reach the click' + where); });
  }
  const steps = angles.map((a, i) => Math.abs(angleDiff(a, angles[(i + 1) % angles.length]))).sort((a, b) => b - a); assert.ok(steps[0] > .05 && steps[1] < steps[0] / 4, 'it is lifted slowly and drops once per tooth: ' + steps.slice(0, 3));
});

test('K1: while the key turns, the first ratchet stands still at one of its detents and the small spring drives on; afterwards it goes round with the great wheel again', () => {
  const e = clock('k1'), { M, S } = e, r = CLICKS.find(r => r.springs === 'detentsprings'), pitch = TAU / r.teeth, places = new Set(); let least = 9, most = -9;
  for (let k = 0; k < 40; k++) {
    S.wind = 3; S.osc = S.E = 7e4 + 960 * k / 40; S.free = 0; e.pose(); near(S.a.maint, S.a.great, 1e-9, 'running: both turn together'); S.free = 1; e.pose(); const back = (S.a.maint - S.a.great) / pitch; least = Math.min(least, back); most = Math.max(most, back); places.add(Math.round(S.a.maint / pitch * 100));
  }
  assert.ok(least > -.01 && most > .4 && most < .53, `it falls back by ${least} to ${most} teeth, never by more than half a one`); assert.ok(places.size <= 3, 'it stands at one of the places where a detent holds it: ' + [...places]);
  /* 7.5 seconds take the train one step of the remontoire further, with and without the key */
  e.setWind(.2); run(e, 1); const step = key => { const a = S.a.great; for (let i = 0; i < 450; i++) { S.windCmd = key; e.simulate(1 / 60); } return S.a.great - a; }, before = step(0), turns = S.wind; near(step(1), before, Math.abs(before) * .02, 'the great wheel does not feel the key'); assert.ok(before && S.wind > turns + 1, 'although the clock was wound meanwhile');
});

test('K1: each ratchet of the maintaining power is fastened to its wheel and turns with it', () => {
  const e = clock('k1'), { M, S } = e; run(e, 1); for (const key of [0, 1]) for (let k = 0; k < 20; k++) { S.windCmd = key; run(e, .1); for (const [a, b] of [['fuseeratchet', 'fusee'], ['maintratchet', 'maintaining']]) M.by[a].pose(S).forEach((x, i) => near(x, M.by[b].pose(S)[i], 1e-9, a + ' turns with ' + b)); } S.windCmd = 0;
  /* rivets of the first one stand in the body of the fusee, the legs of the other one on the disc of its wheel */
  const reach = (a, b) => { let n = 0; for (const [, g] of M.by[a].geos) for (let k = 0; k < g.v.length; k += 8) { const p = [g.v[k], g.v[k + 1], g.v[k + 2]]; if ([...M.by[b].geos].some(([, h]) => inMetal(h, p))) n++; } return n; }; assert.ok(reach('fuseeratchet', 'fusee') > 40, 'rivets'); assert.ok(reach('maintratchet', 'maintaining') > 20, 'legs');
});

test('K1: in accelerated time the hand rests now and then while it winds, so that the maintaining spring never runs down', () => {
  const e = clock('k1'), { M, S } = e; e.setWind(.1); run(e, 2); e.speed = 60; const rate = (() => { const a = S.a.great, t = S.clockT; run(e, 7.5); return (S.a.great - a) / (S.clockT - t); })(); let most = 0, rests = 0, still = 0, moved = 0, was; const start = S.wind, a0 = S.a.great, t0 = S.clockT;
  S.windCmd = 1; for (let i = 0; i < 60 * 21; i++) { const maint = S.a.maint, free = S.free, fusee = S.a.fusee; e.simulate(1 / 60); most = Math.max(most, Math.abs(S.a.maint - S.a.great)); if (S.pause && !was) rests++; was = S.pause; if (free < 1 || S.pause || S.wind >= M.power.turns) continue; if (Math.abs(S.a.maint - maint) < 1e-9) still++; else moved++; assert.ok((S.a.fusee - fusee) * rate <= 0, 'the fusee goes backwards'); }
  assert.ok(rests >= 1 && rests <= 3, rests + ' rests'); assert.ok(most > 20 * Math.PI / 180 && most < 27 * Math.PI / 180, `the spring slackens by ${most * 180 / Math.PI} degrees at most`); assert.ok(still > 600 && moved < 12, `the wheel stands on its detent in ${still} pictures and moves in ${moved}`); assert.ok(S.wind > start + 5, 'the clock is wound'); near((S.a.great - a0) / (S.clockT - t0) / rate, 1, .03, 'the great wheel does not feel it');
});

test('a step of the guide that shows a click shows the wheel into which it falls', () => {
  for (const r of CLICKS) { const { M } = clock(r.id), solid = (step, id) => { const p = M.by[id], names = [p.id, p.info]; return !(step.f && !names.some(n => step.f.includes(n))) && !(step.n || []).includes(p.id) && !['hide', 'ghost'].includes((step.l || {})[p.kind]); };
    for (const [i, step] of X.TOURS[r.id].entries()) for (const c of r.clicks) if (typeof c === 'string' && solid(step, c)) assert.ok(solid(step, r.wheel[0]), `${r.id} step ${i + 1}: ${c} without ${r.wheel[0]}`); }
  const both = X.TOURS.k1.filter(s => (s.a || []).includes('maint')); assert.equal(both.length, 2); for (const s of both) assert.ok(s.w > 0 && s.w * clock('k1').M.keys[0].rate * 55 < 5, 'the teeth can be followed one by one');
});

test('K1: the chain keeps its length, and each end stays on its hook, which reaches through the wall', () => {
  const e = clock('k1'), { M, S } = e, d = M.by.chain.dyn[0], top = M.keys[0].max; let was;
  const own = (id, q) => { const m = M.by[id].pose(S), a = -turnOf(m), x = q[0] - m[12], y = q[1] - m[13]; return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), q[2] - m[14]]; };
  const reach = (id, q) => { const p = M.by[id], m = p.pose(S); let least = Infinity; for (const [, g] of p.geos) for (let k = 0; k < g.v.length; k += 8) { const v = M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]]); least = Math.min(least, Math.hypot(v[0] - q[0], v[1] - q[1], v[2] - q[2])); } return least; };
  for (const free of [0, 1]) for (const wind of [0, .12, 1, 3.3, 5.25, 6.2, top]) {
    S.wind = wind; S.free = free; e.pose(); d.fill(S, d); const n = d.pts.length / 3, at = i => Array.from(d.pts.slice(i * 3, i * 3 + 3)); let length = 0; for (let i = 1; i < n; i++) length += Math.hypot(...at(i).map((x, c) => x - at(i - 1)[c]));
    const first = at(0), last = at(n - 1), now = [length, ...own('fusee', first), ...own('barrel', last)]; was ||= now; now.forEach((x, i) => near(x, was[i], i ? .01 : .05, `${['length', 'end on the fusee', 'end on the barrel'][Math.ceil(i / 3)]} at ${wind} turns`));
    assert.ok(reach('chainhook', first) < .2 && reach('chainhook1', last) < .2, `the end links are on the hooks at ${wind} turns`);
  }
  /* the hook on the barrel: inside behind the wall, outside the chain, and it does not cut into the metal on its way */
  const B = M.by.barrel.pose(S), z = was[6] + B[14], hook = laid(M.by.chainhook1.pose(S), slice(e, 'chainhook1', z)), wall = laid(B, slice(e, 'barrel', z)), far = hook.map(([p]) => Math.hypot(p[0] - B[12], p[1] - B[13])); assert.ok(Math.min(...far) < 18.95 && Math.max(...far) > 20, 'the hook reaches through the wall'); assert.ok(depth(hook, wall) < .02, 'through a hole');
  const F = M.by.fusee.pose(S), zf = was[3] + F[14], on = laid(M.by.chainhook.pose(S), slice(e, 'chainhook', zf)); for (const n of [0, 1, 2]) assert.ok(depth(on, laid(F, slice(e, 'fusee', zf, n))) < .02, 'the other one does not cut into the fusee');
});

test('K1: the chain itself works both stops: it pushes the lever onto the balance at the end and lifts the blade into the way of the fusee when it is wound', () => {
  const e = clock('k1'), { M, S } = e, top = M.keys[0].max, all = id => { const p = M.by[id], m = p.pose(S), o = []; for (const g of [...[...p.geos].map(q => q[1]), ...p.dyn.map(d => (d.fill(S, d), d.rib))]) for (let k = 0; k < g.v.length; k += 8) o.push(M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]])); return o; };
  const at = (id, z) => laid(M.by[id].pose(S), slice(e, id, z)), set = (wind, free) => { S.wind = wind; S.free = free; e.pose(); };
  for (const wind of [3, 1, .5, .3, .2, .11]) {
    set(wind, 0); const lever = at('balancestop', 17.7), rim = at('balance', 17.7), gap = depth(lever, rim) ? -1 : room(lever, rim); if (wind > .4) assert.ok(gap > 1, `the balance is free at ${wind} turns: ${gap}`); else assert.ok(gap >= 0, 'the lever stops at the rim'); if (wind === .11) assert.ok(gap < .04, 'at the end it lies on the rim: ' + gap);
    if (wind < .4) { let least = Infinity; for (let z = 4; z < 4.65; z += .05) { const a = at('balancestop', z), b = at('chain', z); if (!a.length || !b.length) continue; assert.ok(depth(a, b) < .02, 'the chain does not cut into the finger'); least = Math.min(least, room(a, b)); } assert.ok(least < .06, `the chain touches the finger at ${wind} turns: ${least}`); }
  }
  const blade = [...M.by.fuseeblade.geos][0][1], lo = [0, 1, 2].map(c => Math.min(...blade.v.filter((_, i) => i % 8 === c))), hi = [0, 1, 2].map(c => Math.max(...blade.v.filter((_, i) => i % 8 === c)));
  for (const left of [1.3, 1, .8, .5, .1, .02, 0]) {
    set(top - left, 1); const back = M4.inv(M.by.fuseeblade.pose(S)), over = l => l.map(q => M4.apply(back, q)).filter(p => p[0] > lo[0] && p[0] < hi[0]), under = Math.max(...over(all('chain')).filter(p => Math.abs(p[1]) < hi[1] && p[2] < 13).map(p => p[2])) - lo[2], poke = over(all('fusee')).filter(p => p[2] > lo[2] && Math.abs(p[1]) < 5), ahead = lo[1] - Math.max(...poke.map(p => p[1]));
    if (left > .4) { assert.ok(under < -.05, `the blade rests ${left} turns before the end`); assert.ok(poke.every(p => p[2] > hi[2]), 'and the poke passes over it'); } else near(under, 0, .01, `the blade lies on the chain ${left} turns before the end`);
    if (!left) { assert.ok(poke.some(p => p[2] < hi[2]), 'the blade stands in the way of the poke'); assert.ok(ahead > 0 && ahead < .04, 'which stops at it: ' + ahead); }
  }
});

test('the cable of the weight ends in a sleeve behind the drum: it goes through a hole in the flange and its end is closed', () => {
  const e = clock('pendulum'), { M, S } = e, at = (id, z) => laid(M.by[id].pose(S), slice(e, id, z));
  for (const wind of [0, .02, 3, 9.9, 15]) {
    S.wind = wind; S.free = 1; e.pose(); for (const [z, what] of [[14.2, 'flange'], [15.6, 'sleeve']]) { const cable = at('rope', z), drum = at('drum', z); assert.ok(cable.length > 6 && drum.length > 6, `cable and ${what} are there at ${wind} turns`); assert.ok(depth(cable, drum) < .03, what + ' has a hole for the cable'); assert.ok(room(cable, drum) < .2, what + ' holds the cable'); const c = [0, 1].map(k => cable.reduce((s, q) => s + q[0][k], 0) / cable.length); assert.ok(within([c[0] + 1, c[1]], drum) && within([c[0] - 1, c[1]], drum), what + ' surrounds it'); }
    /* the faces drawn at the very end */
    const p = M.by.rope, [, g] = [...p.geos][0], n = 3 * Math.floor(g.i.length / 3 * p.partial(S)); let end = -Infinity, area = 0; for (let k = 0; k < n; k++) end = Math.max(end, g.v[g.i[k] * 8 + 2]);
    for (let k = 0; k < n; k += 3) { const [a, b, c] = [0, 1, 2].map(j => g.i[k + j] * 8); if ([a, b, c].every(q => g.v[q + 2] > end - .02)) area += ((g.v[b] - g.v[a]) * (g.v[c + 1] - g.v[a + 1]) - (g.v[c] - g.v[a]) * (g.v[b + 1] - g.v[a + 1])) / 2; } near(area, Math.PI * .58 ** 2, .1, `the end is closed at ${wind} turns`); assert.ok(end > 16.3, 'and looks out of the sleeve');
  }
});

for (const id of IDS) test(id + ': nothing gets lost at the ends of the winding range', () => {
  const e = clock(id), { M, S } = e, max = M.keys[0].max, bad = new Set(); S.amp = M.amp.full;
  for (const share of [0, .001, .5, .999, 1]) for (const free of [0, 1]) for (const lift of [0, 1]) { S.wind = max * share; if (M.alarmTurns) S.aw = M.alarmTurns * share; S.free = free; S.lift = S.alift = lift; S.osc = 1e4 + 77.3 * share; e.pose(); for (const p of M.parts) { if (!p.pose(S).every(Number.isFinite)) bad.add(p.id); for (const d of p.dyn) { d.fill(S, d); for (const x of d.rib.v) if (!Number.isFinite(x)) { bad.add(p.id); break; } } } }
  S.lift = S.alift = 0; assert.deepEqual([...bad], []);
});

test('k1: both ends of the fast arbors run in pierced stones, touch their end stones and nothing else', () => {
  const e = clock('k1'), { M, S } = e; e.pose(); const { S0, Q, T, L, Y } = M.anchors, ze = M.anchors.escape[2], along = Math.atan2(S0[1] - Q[1], S0[0] - Q[0]), u = [Math.cos(along), Math.sin(along), 0];
  const mesh = (id, only) => { const p = M.by[id], m = p.pose(S), o = []; for (const [mat, g] of p.geos) if (!only || mat === only || only === 'clear' && mat.fin === 15) for (let i = 0; i < g.i.length; i += 3) o.push([0, 1, 2].map(j => M4.apply(m, [0, 1, 2].map(c => g.v[8 * g.i[i + j] + c])))); return o; };
  /* for every arbor: its axis, and the parts that hold its lower and its upper end */
  const Z = [0, 0, 1], list = [['third', [...T, 0], Z, 'stones1', 'stones3', 'stones1', 'jewel3'], ['contrate', [...Q, 0], Z, 'stones4', 'stones5'], ['lock', [...L, 0], Z, 'stones1', 'stones2'], ['fly', [...Y, 0], Z, 'stones1', 'stones2'], ['balance', [...S0, 0], Z, 'stones7', 'stones6', 'stones7', 'endstone'], ['escapewheel', [Q[0], Q[1], ze], u, 'stones7', 'stones7']];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], ruby = X.MAT.ruby, diamond = 'clear';
  for (const [id, o, d, low, high, lowEnd = low, highEnd = high] of list) {
    const place = p => { const q = p.map((x, c) => x - o[c]), h = dot(q, d); return [h, Math.hypot(...q.map((x, c) => x - h * d[c]))]; }, near = (n, m, r) => mesh(n, m).flat().map(place).filter(q => q[1] < r);
    const arbor = near(id, null, .7), ends = [Math.min(...arbor.map(q => q[0])), Math.max(...arbor.map(q => q[0]))];
    for (const s of [0, 1]) {
      const end = ends[s], hole = near([low, high][s], ruby, 1.1).filter(q => Math.abs(q[0] - end) < 1); assert.ok(hole.length > 50, `${id}: no pierced stone at end ${s}`);
      const free = Math.min(...hole.map(q => q[1])), pivot = Math.max(...arbor.filter(q => Math.abs(q[0] - end) < .3).map(q => q[1])); assert.ok(pivot < free && free - pivot < .06, `${id} ${s}: pivot ${pivot} in a hole of ${free}`);
      const cap = near([lowEnd, highEnd][s], diamond, 1.2).filter(q => Math.abs(q[0] - end) < 1.2).map(q => (q[0] - end) * (s ? 1 : -1)); assert.ok(cap.length && Math.min(...cap) >= -1e-6 && Math.min(...cap) < .07, `${id} ${s}: end stone ${Math.min(...cap)}`);
    }
  }
  /* what is drawn into the clear end stones is what really lies under them: the end of the pivot and the pierced stone */
  let clear = 0; for (const p of M.parts) for (const [mat, g] of p.geos) if (mat.fin === 15) { clear++; const [x, y, z, w] = mat.fp, r = Math.max(...Array.from({ length: g.v.length / 8 }, (_, i) => Math.hypot(g.v[8 * i + 6], g.v[8 * i + 7]))); near(Math.hypot(x, y, z), 1, 1e-6, 'axis'); near(r, 1, .01, 'places are told in radii of the stone'); assert.ok(w % 1 > .1 && w % 1 < .95 && Math.floor(w / 1000) / 50 > w % 1 && w % 1000 > 30, `${p.id}: ${w}`); } assert.equal(clear, 12, 'one for each end of six arbors');
  /* edges of the stones and their steel pieces against the faces of everything but the plates that carry them */
  const own = ['pillarplate', 'topplate', 'thirdbridge', 'contratecock', 'fourthcock', 'cock', 'potence', 'counterpotence', 'endstone', 'jewel3'], sub = (a, b) => a.map((x, c) => x - b[c]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], hits = new Set(), box = t => [0, 1, 2].map(c => [Math.min(...t.map(p => p[c])), Math.max(...t.map(p => p[c]))]), meet = (a, b) => a.every((r, c) => r[0] < b[c][1] && b[c][0] < r[1]);
  const cuts = (p, q, [a, b, c]) => { const v = sub(q, p), e1 = sub(b, a), e2 = sub(c, a), h = cross(v, e2), det = dot(e1, h); if (Math.abs(det) < 1e-12) return false; const s = sub(p, a), x = dot(s, h) / det, k = cross(s, e1), y = dot(v, k) / det, t = dot(e2, k) / det; return x > 0 && y > 0 && x + y < 1 && t > 0 && t < 1; };
  const stones = M.parts.filter(p => /^stones/.test(p.id)); assert.equal(stones.length, 7); const all = stones.flatMap(p => mesh(p.id).map(t => [t, box(t)])), groups = stones.map(p => mesh(p.id).map(t => [t, box(t)]));
  for (const osc of [0, .5, 1.5, 20.3]) { S.osc = osc; e.pose(); for (const p of M.parts) { if (own.includes(p.id) || stones.includes(p) || p.kind === 'case') continue; const other = mesh(p.id).map(t => [t, box(t)]); groups.forEach((g, i) => { const whole = box(g.flatMap(x => x[0])), l = other.filter(x => meet(x[1], whole)); for (const [t, b] of l) for (const [r, k] of g) if (meet(b, k) && [0, 1, 2].some(j => cuts(r[j], r[(j + 1) % 3], t) || cuts(t[j], t[(j + 1) % 3], r))) { hits.add(stones[i].id + ' and ' + p.id); return; } }); } }
  assert.deepEqual([...hits], []);
});

/* Two surfaces that look different and lie in the same plane flicker, because now the one and now the other is in front. Returns the names of all such pairs. */
function flickering(e, apart = .012, least = .02) {
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], T = [], cells = new Map(), done = new Set(), found = new Map();
  e.M.parts.forEach((p, n) => {
    if (p.show && !p.show(e.S)) return; const m = p.pose(e.S), mirrored = dot(cross(m.slice(0, 3), m.slice(4, 7)), m.slice(8, 11)) < 0;
    [...[...p.geos].map(([mat, g]) => [mat, g.v, g.i, p.partial ? 3 * Math.floor(g.i.length / 3 * p.partial(e.S)) : g.i.length]), ...p.dyn.map(d => (d.fill(e.S, d), [d.mat, d.rib.v, d.rib.i, d.rib.i.length]))].forEach(([mat, v, f, count], k) => {
      const at = []; for (let i = 0; i < v.length; i += 8) at.push(M4.apply(m, [v[i], v[i + 1], v[i + 2]]));
      for (let i = 0; i < count; i += 3) { const t = [at[f[i]], at[f[i + 1]], at[f[i + 2]]]; if (mirrored) t.reverse(); const c = cross(sub(t[1], t[0]), sub(t[2], t[0])), size = Math.hypot(...c); if (size > 2e-3) { const n0 = c.map(x => x / size); T.push({ t, n: n0, d: dot(n0, t[0]), id: p.id, own: n * 100 + k, look: JSON.stringify([mat.col, mat.metal, mat.rough, mat.fin, mat.fp]) }); } }
    });
  });
  T.forEach((o, i) => { const a = o.n.map(x => Math.round(x * 40)).join(); for (const s of [0, 1]) { const k = `${a}|${Math.floor(o.d / .05 + s / 2)}|${s}`; const l = cells.get(k); if (l) l.push(i); else cells.set(k, [i]); } });
  /* area that two triangles in one plane share */
  const side = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), shared = (a, b) => {
    if (side(...b) < 0) b = [b[0], b[2], b[1]]; let P = a; for (let k = 0; k < 3 && P.length; k++) { const p = b[k], q = b[(k + 1) % 3], N = []; P.forEach((u, i) => { const v = P[(i + 1) % P.length], s = side(p, q, u), t = side(p, q, v); if (s >= 0) N.push(u); if (s * t < 0) N.push([u[0] + (v[0] - u[0]) * s / (s - t), u[1] + (v[1] - u[1]) * s / (s - t)]); }); P = N; }
    let s = 0; for (let i = 0; i < P.length; i++) { const u = P[i], v = P[(i + 1) % P.length]; s += u[0] * v[1] - u[1] * v[0]; } return Math.abs(s) / 2;
  };
  for (const l of cells.values()) {
    if (l.length < 2) continue; const n0 = T[l[0]].n, u = Math.abs(n0[2]) < .9 ? cross([0, 0, 1], n0) : [1, 0, 0], w = Math.hypot(...u), U = u.map(x => x / w), V = cross(n0, U);
    const F = l.map(i => { const q = T[i].t.map(p => [dot(p, U), dot(p, V)]), x = q.map(p => p[0]), y = q.map(p => p[1]); return { i, q, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) }; }).sort((a, b) => a.x0 - b.x0);
    for (let a = 0; a < F.length; a++) for (let b = a + 1; b < F.length && F[b].x0 < F[a].x1; b++) {
      const A = T[F[a].i], B = T[F[b].i]; if (A.own === B.own || A.look === B.look || dot(A.n, B.n) < .9998 || Math.min(...B.t.map(p => Math.abs(dot(A.n, p) - A.d)), ...A.t.map(p => Math.abs(dot(B.n, p) - B.d))) > apart /* measured at the place itself: seen from far away, planes that are turned a little against each other seem to meet */ || F[a].y0 > F[b].y1 || F[b].y0 > F[a].y1) continue;
      const k = Math.min(F[a].i, F[b].i) * 1e6 + Math.max(F[a].i, F[b].i); if (done.has(k)) continue; done.add(k); const name = [A.id, B.id].sort().join(' and '); found.set(name, (found.get(name) || 0) + shared(F[a].q, F[b].q));
    }
  }
  return [...found].filter(([, s]) => s > least).map(([n]) => n);
}
for (const id of IDS) test(id + ': no two surfaces lie in the same plane and flicker', () => {
  const e = clock(id); e.S.wind = 3; e.pose(); if (e.M.stem) e.M.stem(e.S, 0); assert.deepEqual(flickering(e, id === 'manual' ? .006 /* the inner end of the spring lies on the hub of the arbor */ : .012), []);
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

test('the alarm keeps the pace of the clock: at every speed a ringing takes the same clock time, strikes as often and empties the spring', () => {
  const ringing = (speed, share, frame = 1 / 60) => {
    const e = clock('alarm'), { M, S } = e, perTurn = 2 * M.strike.Z * 6; S.tod0 = 5000; run(e, 1); S.aw = M.alarmTurns * share; S.alarm = ((S.hour / TAU * 43200 + speed * .2) % 43200 + 43200) % 43200; e.speed = speed;
    let from = null, to = 0, strokes = 0, quiet = 0, seen = 0, last = S.a.hammer; const aw = S.aw;
    for (let i = 0; i < 90 / frame && quiet < Math.max(3, 1.2 / frame / speed); i++) { const osc = S.aosc, before = S.clockT; e.simulate(frame); if (S.aosc === osc) { if (from !== null) quiet++; continue; } if (from === null) from = before; to = S.clockT; quiet = 0; strokes += S.aosc - osc; if (speed > 1) seen = Math.max(seen, Math.abs(S.a.hammer - last)); last = S.a.hammer; assert.ok(S.aw >= 0); }
    near(aw - S.aw, strokes / perTurn, 2 / perTurn, `${speed}x: the spring gives what the train takes`); return { time: to - from, strokes, left: S.aw / M.alarmTurns, seen };
  };
  for (const share of [.6, 1]) {
    const usual = ringing(1, share); near(usual.time, share > .9 ? 38 : 23, 1.5, 'seconds of ringing'); assert.ok(usual.left < .02);
    for (const [speed, frame] of [[5, 1 / 60], [20, 1 / 60], [60, 1 / 60], [600, 1 / 60], [3600, 1 / 60], [3600, 1 / 17]]) { const fast = ringing(speed, share, frame), one = speed * frame /* clock time of a picture */; near(fast.time, usual.time, .1 + 2 * one, speed + 'x: clock time'); near(fast.strokes, usual.strokes, .5, speed + 'x: strokes'); assert.ok(fast.left < .02, speed + 'x: the spring is empty'); if (speed < 100) assert.ok(fast.seen > .02, speed + 'x: the hammer is seen moving'); }
  }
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
      for (const kind of Object.keys(step.l || {})) assert.ok(kinds.has(kind), `${where}: layer ${kind}`); for (const name of step.k || []) assert.ok(X.MODEL_TEXT[id].labels.includes(name), `${where}: label ${name}`);
      for (const a of step.a || []) assert.equal(typeof X.ACTIONS[a], 'function', `${where}: ${a}`);
      assert.ok(step.v.on || step.v.at, where);
    });
  }
});

/* a page that draws at the given moments (ms); nothing is really drawn */
function page(id) {
  const e = clock(id), canvas = { clientWidth: 1, clientHeight: 1 };
  return Object.assign(e, { R: { w: 1, render() {} }, canvas, cw: 1, ch: 1, items: () => [], camera: () => null, last: null, explode: 0, explodeGoal: 0, colors: 0, colorsGoal: 0 });
}
/* times between two pictures: a fast computer, a slow television, and one that also stutters */
const DEVICES = { fast: () => 1000 / 60, slow: () => 330, stuttering: i => [90, 700, 160, 1400, 45, 260][i % 6] };

for (const [name, wait] of Object.entries(DEVICES)) test(`a ${name} device shows the real time and ticks evenly, always when a tooth lands`, () => {
  for (const id of IDS) {
    const e = page(id), { M, S } = e, beat = 3.6e6 / M.bph, ticks = [];
    run(e, 4); const start = S.clockT; e.onBeat = (side, at) => ticks.push([at, side]);
    let now = 1000; e.frame(now); const first = S.clockT, begin = now; for (let i = 0; now < begin + 20000; i++) e.frame(now += wait(i));
    near(S.clockT - first, (now - begin) / 1000, .02, id + ': clock time'); assert.ok(first - start < .02);
    near(ticks.length, (now - begin) / beat, 1.5, id + ': number of ticks');
    for (let i = 1; i < ticks.length; i++) { near(ticks[i][0] - ticks[i - 1][0], beat, beat * .03, `${id}: time from tick ${i - 1} to ${i}`); assert.notEqual(ticks[i][1], ticks[i - 1][1], 'tick and tock take turns'); }
    /* just before the moment of the tick the escape wheel is still turning quickly, just after it the wheel stands */
    const at = e.landing(Math.round(S.osc)), wheel = o => { S.osc = o; e.pose(); return S.a.escape ?? S.a.escapewheel; }; assert.ok(at !== null, id + ' has a tick');
    if (M.esc.sol) { const d = .006, turn = (a, b) => Math.abs(wheel(b) - wheel(a)), before = turn(at - 2 * d, at - d / 2), after = turn(at + d / 2, at + 2 * d); assert.ok(before > 4 * after, `${id}: the wheel turns ${before} before and ${after} after the tick`); }
  }
});

for (const [name, wait] of Object.entries(DEVICES)) test(`sounds on a ${name} device keep the rhythm although they are planned picture by picture`, () => {
  const e = page('manual'), starts = [], own = scope.performance; let now = 5000;
  scope.performance = { now: () => now }; X.sound({ get currentTime() { return Math.floor((now / 1000 - 3) * 100) / 100; } }); Object.assign(X.beatClock, { shift: null, late: 0, delay: .03, skip: 0, usual: 1, peaks: [] });
  try {
    run(e, 4); let count = 0; e.onBeat = (side, at) => { const t = X.due(at); assert.ok(count < 40 || t >= now / 1000 - 3 - .01, 'a sound must not be planned for the past'); if (count++ >= 40) starts.push(t); };
    e.frame(now); for (let i = 0; i < 60000 / wait(0) && now < 65000; i++) e.frame(now += wait(i));
    assert.ok(starts.length > 100); for (let i = 1; i < starts.length; i++) near(starts[i] - starts[i - 1], .2, .012, 'time between two sounds');
  } finally { scope.performance = own; X.sound(null); }
});

test('a single hiccup of a fast device leaves out a few ticks instead of delaying all that follow', () => {
  const e = page('manual'), own = scope.performance, late = []; let now = 5000, missed = 0;
  scope.performance = { now: () => now }; X.sound({ get currentTime() { return now / 1000 - 3; } }); Object.assign(X.beatClock, { shift: null, late: 0, delay: .03, skip: 0, usual: .017, peaks: [] });
  try {
    run(e, 4); e.onBeat = (side, at) => { const t = X.due(at); if (t === null) missed++; else late.push(t - (at / 1000 - 3)); }; e.frame(now);
    for (let i = 0; i < 1200; i++) e.frame(now += i === 600 ? 2500 : 1000 / 60); assert.ok(missed >= 9 && missed <= 13, missed + ' ticks left out'); assert.ok(Math.max(...late) < .45, 'the sound follows the picture closely: ' + Math.max(...late));
    assert.ok(late.slice(-20).every(x => x < .45) && late.slice(0, 40).every(x => x < .06));
  } finally { scope.performance = own; X.sound(null); }
});

test('the picture gets simpler only on slow devices, at once, and then settles', () => {
  const costs = X.LEVELS.map(l => l.cost); costs.forEach((c, i) => assert.ok(!i || c < costs[i - 1], 'levels are ordered from the finest to the cheapest'));
  /* full: ms for the finest picture, other: ms that do not depend on it, sync: ms between two refreshes of the display */
  const device = (full, other, sync, seconds = 60) => {
    const p = new X.Pace(costs), log = []; p.start('manual'); let t = 0, ms = 0, bad = 0, count = 0;
    for (let i = 0; t < seconds * 1000; i++) { ms = Math.max(1, Math.ceil((full * costs[p.level] + other) / sync - .05)) * sync; if (i % 97 === 50) ms += 180; t += ms; if (t > 15000) { count++; if (ms > 45) bad++; } if (p.feed(ms)) log.push([Math.round(t), p.level]); }
    return { level: p.level, bad: bad / count, ms: Math.max(1, Math.ceil((full * costs[p.level] + other) / sync - .05)) * sync, log, p };
  };
  const fast = device(9, 2, 1000 / 60); assert.equal(fast.log.length, 0, 'a fast device never changes');
  const thirty = device(9, 2, 1000 / 30); assert.equal(thirty.level, 0, 'a display with 30 pictures per second gets the finest picture back'); assert.ok(thirty.log.length <= 2);
  const medium = device(38, 2, 1000 / 60); assert.ok(medium.level > 0 && medium.level < 4 && medium.ms < 34); assert.ok(medium.log.length <= 8, 'it settles: ' + medium.log);
  const tv = device(300, 8, 1000 / 60); assert.ok(tv.ms < 60, 'a television with 3 pictures per second gets at least 17: ' + tv.ms); assert.ok(tv.log[0][0] < 2000, 'the first step comes within two seconds'); assert.ok(tv.log.length <= 8 && tv.bad < .06, 'it settles: ' + tv.log);
  const cpu = device(4, 60, 1000 / 60); assert.equal(cpu.level, 0, 'a simpler picture that does not help is given up'); assert.ok(cpu.log.length <= 2);
  const saved = new X.Pace(costs); saved.known = JSON.parse(JSON.stringify(tv.p.known)); saved.start('manual'); assert.equal(saved.level, tv.level, 'the choice is remembered'); saved.start('auto'); assert.equal(saved.level, tv.level, 'another clock starts from it');
  const later = device(300, 8, 1000 / 60, 400).log.map(l => l[0]).filter(t => t > 200000); assert.ok(later.length <= 4, 'finer pictures are tried less and less often: ' + later);
});

/* Faces that look away are not drawn, so every surface has to be closed and to face outwards; the parts named in MODELS are drawn from both sides. */
for (const id of IDS) test(id + ': every surface is closed and faces outwards', () => {
  const e = clock(id), open = X.MODELS[id].open || [], known = new Set(e.M.parts.map(p => p.id)); for (const p of open) assert.ok(known.has(p), p + ' exists');
  for (const p of e.M.parts) if (!open.includes(p.id)) for (const [k, { v, i: f }] of [...[...p.geos].map(q => q[1]), ...p.dyn.map(d => { d.fill(e.S, d); return d.rib; })].entries()) {
    const ids = new Map(), at = new Int32Array(v.length / 8), up = [], root = a => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
    for (let i = 0; i < at.length; i++) { const key = [0, 1, 2].map(c => Math.round(v[i * 8 + c] * 500)).join(); if (!ids.has(key)) { ids.set(key, up.length); up.push(up.length); } at[i] = ids.get(key); }
    for (let i = 0; i < f.length; i += 3) { const a = root(at[f[i]]); up[root(at[f[i + 1]])] = a; up[root(at[f[i + 2]])] = a; }
    const pieces = new Map();
    for (let i = 0; i < f.length; i += 3) {
      const r = root(at[f[i]]); if (!pieces.has(r)) pieces.set(r, { volume: 0, edges: new Map(), o: f[i] * 8 }); const c = pieces.get(r), [a, b, d] = [0, 1, 2].map(j => [0, 1, 2].map(k => v[f[i + j] * 8 + k] - v[c.o + k]));
      c.volume += (a[0] * (b[1] * d[2] - b[2] * d[1]) + a[1] * (b[2] * d[0] - b[0] * d[2]) + a[2] * (b[0] * d[1] - b[1] * d[0])) / 6; const [A, B, D] = [at[f[i]], at[f[i + 1]], at[f[i + 2]]];
      if (A !== B && B !== D && A !== D) for (const [s, q] of [[A, B], [B, D], [D, A]]) { const back = q * 4e6 + s, n = c.edges.get(back) || 0; if (n > 0) c.edges.set(back, n - 1); else c.edges.set(s * 4e6 + q, (c.edges.get(s * 4e6 + q) || 0) + 1); }
    }
    for (const c of pieces.values()) { let loose = 0; for (const n of c.edges.values()) loose += n; assert.ok(c.volume > -1e-6, `${p.id}, surface ${k}: a piece is inside out`); assert.ok(loose <= 4, `${p.id}, surface ${k}: a piece has ${loose} open edges`); }
  }
});

test('a slowly moving spring is bent again as soon as anything it depends on has moved', () => {
  for (const id of IDS) for (const p of clock(id).M.parts) for (const d of p.dyn) if (d.of) {
    const e = clock(id), { S } = e, shape = () => { d.fill(S, d); return Array.from(d.pts); }, k = e.M.keys[0]; e.pose(); const a = shape(), was = d.of(S);
    for (const r of e.M.keys) S[r.value] = Math.max(0, S[r.value] - .31); S.clockT += 9000; S.osc += 9000 * e.M.bph / 3600; e.pose(); const b = shape(), now = d.of(S);
    assert.ok(k && now.every(Number.isFinite)); if (a.some((x, i) => Math.abs(x - b[i]) > .01)) assert.ok(now.some((x, i) => Math.abs(x - was[i]) > 2e-4), `${id}/${p.id} moved unnoticed`);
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

test('a covered window or a display that saves power does not make the picture simpler', () => {
  const costs = X.LEVELS.map(l => l.cost); for (const list of [X.LEVELS, X.FLOWS]) list.forEach((l, i) => assert.ok(!i || l.cost < list[i - 1].cost, 'levels are ordered from the finest to the cheapest'));
  /* work: ms the graphics card needs for the finest picture, gap: ms between two pictures */
  const see = (work, gap, seconds = 40) => { const r = Object.create(X.Renderer.prototype), p = new X.Pace(costs); let worst = 0; p.start('k1'); for (let i = 0, t = 0; t < seconds * 1000; i++) { r.since = null; r.spent = work * costs[p.level]; const g = gap(i, r.spent), ms = r.took(g); t += g; if (ms !== null) p.feed(ms); worst = Math.max(worst, p.level); } return { last: p.level, worst }; };
  assert.equal(see(12, i => i % 2 ? 16.7 : 970).worst, 0, 'one picture per second, now and then a few more'); assert.equal(see(12, () => 1000).worst, 0, 'one picture per second'); assert.equal(see(9, () => 33.3).worst, 0, 'a display with 30 pictures per second');
  assert.ok(see(330, (i, w) => Math.max(16.7, w)).last >= 4, 'a slow graphics card still gets a simpler picture'); assert.ok(see(1500, (i, w) => Math.max(16.7, w)).last >= 6, 'a very slow one too');
  const lying = new X.Pace(costs), r = Object.create(X.Renderer.prototype); lying.start('k1'); r.since = null; r.spent = 0; for (let t = 0; t < 20000;) { const g = 330 * costs[lying.level] + 5; t += g; lying.feed(r.took(g)); } assert.ok(lying.level >= 4, 'also when the device does not tell how long it has worked');
});

/* the governor on a device. script: ms that the page needs on its processor for a picture, card: ms that the graphics card needs for the finest one, warm: how much longer the first pictures take, waits: the page can go on only when the card is ready, odd: ms that single pictures take longer */
function device({ script, card, warm = 0, waits = false, odd = () => 0, seconds = 90, costs = X.LEVELS, soft, sharp }) {
  const p = new X.Pace(costs.map(l => l.cost), soft, sharp), time = costs.map(() => 0); p.start('k1/back/z0'); p.skip = 3; let seed = 7, t = 0, n = 0, changes = 0; const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; t < seconds * 1000; i++) {
    const c = card * costs[p.level].cost * (.95 + .1 * chance()), own = (script + warm * Math.exp(-i / 6)) * (.85 + .3 * chance()) + odd(i), s = waits ? Math.max(own, c) : own, ms = Math.max(1, Math.ceil(Math.max(s + 1.5, c) / 16.67 - .05)) * 16.67;
    t += ms; n++; time[p.level] += ms; if (p.feed(ms, waits ? s + 2 : s + c + Math.min(s, 6) * chance(), s + 1.5)) changes++;
  }
  return { level: p.level, changes, share: time.map(x => x / t), fps: n / t * 1000 };
}
test('a level that hardly helps does not end the search while the graphics card is the limit', () => {
  const run = (ms, costs, soft, sharp, seed) => { const p = new X.Pace(costs.map(l => l.cost), soft, sharp), log = [], share = costs.map(() => 0); p.start('k1/back/z0'); let t = 0; const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647; while (t < 30000) { const g = ms[p.level] * (.9 + .2 * chance()), d = Math.max(1, Math.round(g / 16.67 + chance() * .4 - .1)) * 16.67; t += d; share[p.level] += d; if (p.feed(d, g * 1.6 + 4, 2)) log.push([Math.round(t), p.level]); } return { log, share: share.map(x => x / t), text: JSON.stringify(log) }; };
  /* times measured close to the escape wheel: the first levels save next to nothing, the fourth one nearly half of the time */
  for (let seed = 1; seed < 9; seed++) { const { log, share, text } = run([31, 30.5, 30, 18, 16, 13, 11, 9], X.FLOWS, 2, X.SHARP, seed * 7919), t = log.find(([, l]) => l === 3); assert.ok(t && t[0] < 2500, `a level that helps is found soon: ${text}`); assert.ok(log.every(([, l]) => l > 0), `without going back first: ${text}`); assert.ok(share[3] > .8, `and it stays: ${text}`); }
  /* where no level helps the finest picture stays, and soon */
  for (const [costs, soft, sharp] of [[X.LEVELS], [X.FLOWS, 2, X.SHARP]]) { const { log, share, text } = run(costs.map(() => 40), costs, soft, sharp, 7919); assert.ok(share[0] > .85, text); assert.ok(log.length <= 4 && log.at(-1)[0] < 5000 && log.at(-1)[1] === 0, text); }
});
for (const [name, o] of [['while the clock is turned', {}], ['while the view stands', { costs: X.FLOWS, soft: 2, sharp: X.SHARP }]]) test(name + ': a slow processor with a good graphics card keeps the finest picture, a slow graphics card gets a simpler one', () => {
  for (const [script, card, warm] of [[2, 12, 0], [9, 3, 300], [13, 4, 400], [20, 4, 900], [20, 14, 900], [28, 6, 900]]) {
    const d = device({ script, card, warm, ...o }), at = `${script} ms on the processor, ${card} ms on the card: `; assert.equal(d.level, 0, at); assert.ok(d.share[0] > .93, at + d.share.map(x => x.toFixed(2))); assert.ok(d.share[0] + d.share[1] > .9999, at + 'at most one step is tried'); assert.ok(d.changes <= 2, at + d.changes);
  }
  const slow = device({ script: 3, card: 300, ...o }); assert.ok(slow.level >= 5 && slow.fps > 20, `a slow card: level ${slow.level}, ${slow.fps} pictures a second`); assert.ok(slow.share[0] < .04, 'and at once');
  const both = device({ script: 20, card: 120, warm: 500, ...o }); assert.ok(both.level >= 3 && both.level <= 6 && both.fps > 24, `both slow: level ${both.level}, ${both.fps} pictures a second`);
  /* the page looks busy all the time, but it only waits */ const waits = device({ script: 10, card: 300, waits: true, ...o }); assert.ok(waits.level >= 5 && waits.fps > 20, `a page that waits: level ${waits.level}, ${waits.fps} pictures a second`);
  /* something is made ready now and then */ const rare = device({ script: 6, card: 9, odd: i => i % 9 === 4 ? 170 : 0, ...o }); assert.equal(rare.changes, 0, 'single long pictures say nothing about the others');
});

test('the work of the graphics card is not overrated when the processor is too busy to look when it is done', () => {
  const own = scope.performance, r = Object.create(X.Renderer.prototype); let now = 0, todo = null, ready = 0; r.gl = card({ isContextLost: () => false, fenceSync: () => ({}), SIGNALED: 1, getSyncParameter: () => now >= ready ? 1 : 0 });
  const seen = (done, ...looks) => { ready = done; r.since = null; r.spent = 0; now = 2; r.clock(0); for (now of looks) { const f = todo; todo = null; if (f) f(); } return r.spent; };
  scope.performance = { now: () => now }; scope.setTimeout = f => { todo = f; }; try {
    Object.assign(r, { frames: 10, newest: 0 });
    assert.equal(seen(10, 5, 9, 12, 16), 12, 'it was ready at the third look'); assert.equal(todo, null);
    assert.equal(r.queue, 8.5, 'midpoint of polls at 9 and 12 minus submission at 2');
    assert.equal(r.gpuTime(), null, 'queue latency is not a GPU timer reading');
    assert.equal(seen(10, 5, 9, 41, 45), 25, 'somewhere between the two looks'); assert.equal(seen(3, 40), 21, 'the picture was sent after 2 ms');
  } finally { scope.performance = own; delete scope.setTimeout; }
});

test('moving parts are made slightly simpler for more pictures per second, but only if it helps', () => {
  /* time: ms between two pictures at a level; returns the levels in the course of three minutes */
  const see = time => { const p = new X.Pace(X.FLOWS.map(l => l.cost), 2), at = []; p.start('k1'); for (let t = 0; t < 180000;) { const ms = time(p.level); t += ms; p.feed(ms); at.push(p.level); } return { last: at.at(-1), changes: at.filter((l, i) => i && l !== at[i - 1]).length, share: l => at.filter(q => q === l).length / at.length }; };
  const k1 = see(l => [23.5, 22, 19.9][l] ?? 17); assert.ok(k1.share(2) > .85, 'the K1 at 4K runs more evenly'); assert.ok(k1.changes < 12, 'and does not keep changing');
  const stuck = see(() => 25); assert.ok(stuck.share(0) > .9, 'a limit that has nothing to do with drawing costs no quality'); assert.ok(stuck.changes < 6); assert.equal(see(() => 16.7).changes, 0); assert.ok(see(l => 200 * X.FLOWS[l].cost).last >= 6, 'a slow device goes on to simpler pictures');
});

test('every view of a clock keeps its own quality and a new one begins with the finest that was good elsewhere', () => {
  const p = new X.Pace(X.FLOWS.map(l => l.cost)); p.start('k1/0', 0); assert.ok(p.fresh); p.known = { 'k1/0': { level: 1 }, 'k1/6': { level: 3 }, 'manual/2': { level: 0 } };
  p.start('k1/6'); assert.equal(p.level, 3); p.start('k1/7'); assert.equal(p.level, 1); assert.ok(!p.fresh); p.start('k1/0'); assert.equal(p.level, 1); p.start('manual'); assert.equal(p.level, 0); p.start('alarm/1'); assert.ok(p.fresh);
});

/* what the engine does when a clock is loaded, without a display */
function drawable(id) { const e = clock(id); for (const p of e.M.parts) p.meshes = [...[...p.geos.keys()].map(mat => ({ mat })), ...p.dyn.map(d => ({ mat: d.mat, dyn: d }))]; e.movers(e.M); return e; }

test('parts that are drawn only once stand still while the clock is going', () => {
  for (const id of IDS) {
    const e = drawable(id), { M, S } = e, osc = S.osc; assert.equal(e.S, S, 'the clock itself was left alone'); assert.equal(S.osc, osc);
    const still = M.parts.filter(p => !p.moves), was = still.map(p => p.pose(S).slice()), names = new Set(M.parts.filter(p => p.moves).map(p => p.id)); assert.ok(still.length > 6, id + ': many parts stand'); for (const p of ['escapewheel', id === 'pendulum' ? 'anchor' : 'balance', 'hourhand', 'minutehand', ...(id === 'auto' ? ['rotor', 'eccentric', 'magiclever', 'transwheel'] : [])]) assert.ok(names.has(p), `${id}: ${p} moves`);
    run(e, 20); e.speed = 60; run(e, 20); still.forEach((p, i) => p.pose(S).forEach((x, k) => near(x, was[i][k], 1e-6, `${id}: ${p.id} stands`)));
    for (const p of M.parts) for (const q of p.meshes) if (p.moves) assert.ok(q.moves, p.id + ' moves with all its surfaces');
  }
});

test('only the arms and screws of a balance and the fly of K1 are smeared, along the way they really turn', () => {
  for (const id of IDS) {
    const e = drawable(id), { M, S } = e; if (id === 'pendulum') { assert.ok(!M.fast); continue; } assert.deepEqual([...M.fast].map(p => p.id).sort(), id === 'k1' ? ['balance', 'fly'] : ['balance']); const b = M.by.balance, plain = b.meshes.filter(q => !q.mat.swirl).length; assert.ok(plain > 0 && plain < b.meshes.length);
    run(e, 5); let top = 0; for (let i = 0; i < 120; i++) { e.simulate(1 / 240); top = Math.max(top, Math.abs(b.speed)); } near(top / (S.amp * Math.PI / 180 * Math.PI * M.bph / 3600), 1, .02, id + ': greatest speed');
    e.speed = .01; let slow = 0; for (let i = 0; i < 240; i++) { e.simulate(1 / 60); slow = Math.max(slow, Math.abs(b.speed)); } assert.ok(slow <= top * .0101, 'slowed down it is smeared a hundred times less'); e.paused = true; e.simulate(1 / 60); assert.ok(Math.abs(b.speed) < .01, 'stopped it is sharp');
    if (id !== 'k1') continue; /* the fly turns only while the remontoire is wound; after half a turn it looks the same */ const f = clock(id), { fly } = f.M.by; let moving = 0; for (let i = 0; i < 480; i++) { f.simulate(1 / 60); if (Math.abs(fly.speed) > 20) moving++; else near(fly.speed, 0, 20, 'the fly rests'); } assert.ok(moving > 20 && moving < 120, `the fly turns for ${moving} of 480 pictures`); assert.deepEqual(fly.meshes.filter(q => q.mat.swirl).map(q => q.mat.swirl), [Math.PI]);
  }
});

/* a clock as it is in the browser, only the graphics card is missing; the parts are copies, because loading takes their surfaces away */
const ready = {};
function loaded(id) {
  const made = clock(id).M, own = X.MODELS[id], build = own.build, R = { ...surface, upload: (v, i) => ({ vao: {}, count: i.length, v, i }), table: d => ({ d }), bake: v => ({ t: v }), moved: new Map(), rooms: new Map() }, copy = p => Object.assign(Object.create(Object.getPrototypeOf(p)), p);
  const e = Object.assign(Object.create(X.Engine.prototype), { R, models: ready, stepLeft: 0, colors: 0, colorsGoal: 0, explode: 0, explodeGoal: 0, alpha: new Map(), speed: 1, paused: false, live: true });
  own.build = () => { const parts = made.parts.map(copy); return Object.assign(copy(made), { parts, by: Object.fromEntries(parts.map(p => [p.id, p])) }); }; try { e.load(id); } finally { own.build = build; }
  e.S = e.M.S = e.newState(e.M); for (const p of e.M.parts) { p.past = undefined; p.rate = p.way = 0; } return e;
}
const watch = (e, seconds, dt = 1 / 60) => { const o = []; for (let t = 0; t < seconds; t += dt) { e.simulate(dt); o.push(e.items(dt)); } return o; };

test('links tolerate a broken escape and accept only names of actual models', () => {
  try {
    for (const hash of ['#%/1', '#constructor/1', '#__proto__/lab', '#']) {
      scope.location = { hash }; assert.equal(X.readHash().id, null);
    }
    scope.location = { hash: '#%6b1/4' }; assert.deepEqual({ ...X.readHash() }, { id: 'k1', step: 3, tab: 'guide' });
    scope.location = { hash: '#auto/lab' }; assert.equal(X.readHash().tab, 'lab');
  } finally { delete scope.location; }
});

test('selecting a hidden group restores every member and show all restores layers', () => {
  const e = loaded('manual'), parts = e.M.parts.filter(p => p.info === 'jewel'), doc = documentFor(FILE), old = scope.document;
  const make = doc.createElement;
  doc.createElement = tag => {
    const node = make(tag), append = node.append.bind(node);
    node.append = (...kids) => append(...kids.map(k => typeof k === 'string' ? doc.createTextNode(k) : k));
    return node;
  };
  assert.ok(parts.length > 1);
  try {
    scope.document = doc; X.use(e); e.focus = new Set(['jewel']); X.select('jewel');
    assert.equal(doc.getElementById('card').children.at(-1).getAttribute('aria-label'), 'Zavřít');
    X.hidePart('jewel'); assert.equal(e.focus, null);
    assert.ok(parts.every(p => e.targetAlpha(p) === 0)); assert.ok(X.hasHidden());
    X.select('jewel'); assert.ok(parts.every(p => e.targetAlpha(p) === 1)); assert.ok(!X.hasHidden());
    e.layers.dial = 'hide'; assert.ok(X.hasHidden()); X.showAll(); assert.ok(!X.hasHidden());
  } finally { X.use(null); scope.document = old; }
});

/* ---- the shaders themselves, run in node (see helpers/glsl.cjs) ---- */
const RINGS = glsl(X.FS_RING('ring')), MIXED = glsl(X.FS_RING('mixed')), BARE = glsl(X.FS_RING('bare')), BAKE = glsl(X.FS_BAKE), WALLS = glsl(X.VS_RING('ring'));
const less = (a, b) => a.map((x, i) => x - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], along = (a, b, t) => a.map((x, i) => x + b[i] * t);
/* numbers as a picture for the graphics card, the way the renderer makes one of them; a picture that is everywhere the same */
const picture = (d, w = X.WIDE) => ({ size: [w, d.length / 4 / w], linear: true, wrap: true, at: (x, y) => { const k = 4 * (y * w + x); return [d[k], d[k + 1], d[k + 2], d[k + 3]]; } }), even = z => ({ size: [1, 1], at: () => [z, z, z, z] });
/* the picture of a veil that swings, see FS_BAKE: every point is worked out when it is asked for */
const baked = ({ tex, q, r, box }) => ({ look: (p, lod) => { BAKE.set({ uv: [...p], uDull: lod / 2, uTex: tex, uVe: [...q], uVs: [...r], uVr: [...box], uVb: 0, uIn: 0, uVh: [0, 0], uVo: [0, 0, 0, 1] }); BAKE.call('main'); return BAKE.get('o'); } });
/* what the real renderer tells a program about the veil `it`, for an eye in the frame of the clock; o: more about the pass */
function handed(s, it, eye, o = {}, go) {
  const put = {}, units = [], some = n => (k, v) => { const l = [...v]; put[k] = l.length > n ? Array.from({ length: l.length / n }, (_, i) => l.slice(i * n, i * n + n)) : l; }, one = (k, v) => { put[k] = v; }, all = (k, ...v) => { put[k] = v; }, columns = m => [0, 4, 8, 12].map(c => [...m.slice(c, c + 4)]);
  const gl = card({ uniform1i: one, uniform1f: one, uniform2f: all, uniform4f: all, uniform2fv: some(2), uniform4fv: some(4), uniformMatrix4fv: (k, _, m) => { put[k] = m.length > 16 ? Array.from({ length: m.length / 16 }, (_, i) => columns(m.slice(16 * i, 16 * i + 16))) : columns(m); } });
  Object.assign(Object.create(X.Renderer.prototype), { gl, white: even(1), tex: o.tex || {}, pass: { v: { cam: { eye }, P: o.P || [] }, o: { size: o.size || [1, 1], deeps: o.deeps } }, bind: (n, t) => { units[n] = t; } }).ringed(new Proxy({}, { get: (_, k) => s.has(k) ? k : null }), it, go);
  for (const k of ['uKnown', 'uRest', 'uMove', 'uFoeD']) if (k in put) put[k] = units[put[k]] || null; delete put.null; return s.set({ uIn: 0, uTex: it.veil.tex, ...put });
}
/* a veil as the engine hands it over; w: how much of an arm passes while the shutter is open */
const blurred = (v, tex, { from = 0, w = 1, k = 0, ...o } = {}) => ({ m: M4.id(), veil: { tex, q: [v.n / TAU, from, w, k], r: [v.r0, 1 / (v.r1 - v.r0), v.side || 0, v.lying ? 1 : 0], box: v.box, b: v.b || 0, join: [0, 0], own: false, ...o } });
/* triangles as plain numbers, a corner and two sides each, and whether the way d from o meets one of them */
const facets = ({ v, i }, from = 0, to = i.length) => { const o = new Float64Array((to - from) * 3); for (let k = from, n = 0; k < to; k += 3) { const [a, b, c] = [0, 1, 2].map(j => i[k + j] * 8); for (let j = 0; j < 3; j++) { o[n + j] = v[a + j]; o[n + 3 + j] = v[b + j] - v[a + j]; o[n + 6 + j] = v[c + j] - v[a + j]; } n += 9; } return o; };
const meets = (F, [ox, oy, oz], [dx, dy, dz]) => { for (let k = 0; k < F.length; k += 9) { const e = F[k + 3], f = F[k + 4], g = F[k + 5], p = F[k + 6], q = F[k + 7], r = F[k + 8], hx = dy * r - dz * q, hy = dz * p - dx * r, hz = dx * q - dy * p, a = e * hx + f * hy + g * hz; if (a > -1e-14 && a < 1e-14) continue; const sx = ox - F[k], sy = oy - F[k + 1], sz = oz - F[k + 2], u = (sx * hx + sy * hy + sz * hz) / a; if (u < 0 || u > 1) continue; const cx = sy * g - sz * f, cy = sz * e - sx * g, cz = sx * f - sy * e, w = (dx * cx + dy * cy + dz * cz) / a; if (w < 0 || u + w > 1) continue; const t = (p * cx + q * cy + r * cz) / a; if (t >= 0 && t <= 1) return true; } return false; };
const spinned = ([x, y, z], a) => { const c = Math.cos(a), s = Math.sin(a); return [x * c - y * s, x * s + y * c, z]; };
/* the flat pieces of everything in a clock that turns, each with the triangles it is really made of */
const platesOf = {}; function plates(id) {
  if (platesOf[id]) return platesOf[id]; const M = loaded(id).M, o = []; clock(id).M.parts.forEach((p, i) => { if (M.parts[i].meshes.some(q => q.swift)) for (const g of p.geos.values()) for (const f of (X.swift(g) || { flats: [] }).flats) {
    const l = f.flat ? g.pieces.filter(k => k.flat && f.flat.loops.includes(k.flat.loops[0])).map(k => facets(g, k.from, k.to)) : [facets(g, f.from, f.to)], F = new Float64Array(l.reduce((s, x) => s + x.length, 0)); l.reduce((n, x) => { F.set(x, n); return n + x.length; }, 0); o.push({ p: M.parts[i], F, flat: f.flat, veils: (f.flat ? X.spun(f.flat) : X.spunTeeth(f.teeth)).veils }); } }); return platesOf[id] = o;
}
/* the rings that the engine makes of them (what is covered for good is taken off), each with the triangles that lie in it; walls: whether there is one inside and outside, cut: whether the piece goes on below and above */
const hoopsOf = {}; function hoops(id) {
  if (hoopsOf[id]) return hoopsOf[id]; const e = loaded(id), raw = plates(id), o = [], same = (a, b) => Math.abs(a - b) < 1e-6;
  for (const p of e.M.parts) { const l = p.meshes.filter(q => q.swift); if (!l.length) continue; if (l.some(q => !q.swift.core)) e.rings(p); for (const q of l) for (const v of q.swift.veils) { let best = null, most = 0; for (const r of raw) if (r.p.id === p.id) for (const u of r.veils) { const deep = Math.min(u.box[3], v.box[3]) - Math.max(u.box[2], v.box[2]); if (u.n === v.n && !!u.lying === !!v.lying && !!u.side === !!v.side && (same(u.r0, v.r0) || same(u.r1, v.r1)) && deep > most) { most = deep; best = { p, v, F: r.F, r0: v.r0, r1: v.r1, box: v.box, walls: u.walls && [u.walls[0] && same(u.r0, v.r0), u.walls[1] && same(u.r1, v.r1)], cut: [2, 3].map(k => !same(u.box[k], v.box[k])) }; } } if (best) o.push(best); } } return hoopsOf[id] = o;
}
/* whether the way of a ray from P touches the solid metal beside the ring v, or the place where a piece was cut in two; that is no matter of the ring */
const touches = (v, P, way) => { const Q = along(P, way, 1), e = 2e-3 * v.box[1], t = Math.max(0, Math.min(1, -(P[0] * way[0] + P[1] * way[1]) / (way[0] ** 2 + way[1] ** 2 || 1))), least = Math.hypot(P[0] + t * way[0], P[1] + t * way[1]), most = Math.max(Math.hypot(P[0], P[1]), Math.hypot(Q[0], Q[1])); if (v.cut && (v.cut[0] && Math.min(P[2], Q[2]) < v.box[2] + e || v.cut[1] && Math.max(P[2], Q[2]) > v.box[3] - e)) return true; return !!v.walls && (most > v.r1 - e && !v.walls[1] || least < v.r0 + e && !v.walls[0]); };
/* a place before P on the way that is outside of the ring; its surface has only so many corners */
const outside = (P, way, [r0, r1, z0, z1]) => { const l = Math.hypot(...way), e = 2e-3 * r1 / l; for (let k = 1; ; k++) { const p = along(P, way, -k * e), r = Math.hypot(p[0], p[1]); if (k > 30 || r > r1 || r < r0 || p[2] < z0 || p[2] > z1) return k * e; } };
/* a place on the surface g that is drawn for a ring, and a direction into it */
function shot(g, chance, steep = 1.35) {
  for (;;) { const k = 3 * Math.floor(chance() * g.i.length / 3), [A, B, C] = [0, 1, 2].map(j => [0, 1, 2].map(c => g.v[8 * g.i[k + j] + c])), n = cross(less(B, A), less(C, A)), big = Math.hypot(...n); if (big < 1e-9) continue; let s = chance(), t = chance(); if (s + t > 1) { s = 1 - s; t = 1 - t; }
    const a = chance() * steep, b = chance() * TAU, D = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), Math.cos(a) * (chance() < .5 ? 1 : -1)]; if (n[0] * D[0] + n[1] * D[1] + n[2] * D[2] < -.1 * big) return { P: A.map((x, i) => x + s * (B[i] - x) + t * (C[i] - x)), D }; }
}
const dice = (seed = 11) => () => (seed = seed * 16807 % 2147483647) / 2147483647;
test('a wheel that turns too fast to be followed becomes a ring that holds exactly as much metal as the wheel', () => {
  const shoelace = l => Math.abs(l.reduce((a, p, i) => { const q = l[(i + 1) % l.length]; return a + p[0] * q[1] - p[1] * q[0]; }, 0)) / 2; let wheels = 0, gears = 0, crowns = 0;
  const list = IDS.flatMap(id => loaded(id).M.wheels.flatMap(p => p.meshes.flatMap(q => (q.swift ? q.swift.flats : []).map(f => [id, p, q, f]))));
  /* two arms that do not stand opposite each other are no equal pieces */ list.push(['a hub', { id: 'with two arms' }, null, { flat: { loops: [Array.from({ length: 360 }, (_, k) => { const r = k < 17 || k > 114 && k < 132 ? 10 : 3, a = k * TAU / 360; return [r * Math.cos(a), r * Math.sin(a)]; })], z0: 0, z1: 1, b: 0 } }]);
  for (const [id, p, q, { flat, teeth, from, to }] of list) {
    if (teeth) { const { z, zb, zt } = teeth, v = X.spunTeeth(teeth).veils[0]; crowns++; assert.equal(v.n, z); assert.equal(v.side, 1); for (const j of [0, 3, 7]) { let hit = 0; for (let k = 0; k < 120; k++) { const a = (k + .5) / 120 * TAU / z * 2, r = (teeth.r0 + teeth.r1) / 2; if (inMetal(q.mesh, [r * Math.cos(a), r * Math.sin(a), zb + (j + .5) / v.mean.length * (zt - zb)], from, to, [.447, .894, .01] /* the foot of a tooth is open */)) hit++; } near(v.mean[j], hit / 120, .02, `${id}, ${p.id}: teeth on the rim`); } assert.ok(v.g.v.every((x, i) => i % 8 !== 2 || x > Math.min(zb, zt) - 1e-4 && x < Math.max(zb, zt) + 1e-4), `${id}, ${p.id}: the ring lies where the teeth are`); continue; }
    const { loops, z0, z1, set } = flat, { core, veils } = X.spun(flat), far = Math.max(...loops.flat().map(q => Math.hypot(...q))), inside = (l, x, y) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < l[i][0] + (y - l[i][1]) * (l[j][0] - l[i][0]) / (l[j][1] - l[i][1])) c = !c; return c; }, metal = (r, a) => { const x = r * Math.cos(a), y = r * Math.sin(a), n = loops.filter(l => inside(l, x, y)).length; return set ? n > 0 /* several solid pieces of the same height */ : n % 2 > 0; }, what = `${id}, ${p.id}: `; wheels++;
    /* circles that are solid, seen from above, and the rings */
    let sum = 0; for (let k = 0; k < core.i.length; k += 3) { const [a, b, c] = [0, 1, 2].map(j => core.v.slice(core.i[k + j] * 8, core.i[k + j] * 8 + 3)), s = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); if (s > 0) sum += s / 2; }
    for (const v of veils) v.mean.forEach((m, j) => { const d = (v.r1 - v.r0) / v.H; sum += m * TAU * (v.r0 + (j + .5) * d) * d; }); const real = loops.reduce((a, l, i) => a + (i && !set ? -1 : 1) * shoelace(l), 0); if (real / (Math.PI * far * far) < .002) { /* a tiny pin far from the axis would hardly be seen */ assert.ok(sum < 1.02 * real, what + 'not more than there is'); continue; } near(sum / real, 1, veils.every(v => v.n < 3) ? .05 : .012, what + 'metal in all');
    for (const v of veils) {
      if (v.n > 9) gears++; assert.ok(v.mean.some(m => m < .99), what + 'where it is solid there is no ring'); if (v.n > 1) v.mean.forEach((m, j) => near(1 - v.gaps.reduce((a, g) => a + g.m[j], 0), m, .012, `${what}row ${j}, the breadth of the metal also where arms and teeth are rounded at their feet`)); assert.ok(v.r1 <= far * 1.001 && v.r0 >= 0 && v.g.v.every((x, i) => i % 8 !== 2 || x > z0 - 1e-4 && x < z1 + 1e-4), what + 'the ring lies where the wheel is');
      const r = v.r0 + (v.r1 - v.r0) * .5, same = n => { let k = 0; for (let i = 0; i < 40; i++) if (metal(r, i * .157 + .003) !== metal(r, i * .157 + .003 + TAU / n)) k++; return k; }; assert.ok(same(v.n) < 3, `${what}it looks the same after each of ${v.n} pieces`);
    }
  }
  assert.ok(wheels > 100 && gears > 60 && crowns > 1, `${wheels} flat pieces, ${gears} rows of teeth, ${crowns} crown wheels`);
});

test('the surface of such a ring is closed towards the outside: every wall looks away from the metal', () => {
  let rings = 0; for (const id of IDS) for (const { p, v } of hoops(id)) { rings++; const { v: g, i } = v.mesh, [r0, r1, z0, z1] = v.box, mid = [(r0 + r1) / 2, (z0 + z1) / 2]; let wrong = 0, flat = 0;
    for (let k = 0; k < i.length; k += 3) { const [a, b, c] = [0, 1, 2].map(j => [0, 1, 2].map(x => g[8 * i[k + j] + x])), n = cross(less(b, a), less(c, a)), m = [0, 1, 2].map(x => (a[x] + b[x] + c[x]) / 3), r = Math.hypot(m[0], m[1]); if (Math.hypot(...n) < 1e-10 * r1 * r1) { flat++; continue; } const out = (n[0] * m[0] + n[1] * m[1]) / Math.max(r, 1e-9); if (out * Math.sign(r - mid[0]) + n[2] * Math.sign(m[2] - mid[1]) < -1e-9 * r1 * r1) wrong++; for (const q of [a, b, c]) { const s = Math.hypot(q[0], q[1]); assert.ok(s > r0 - 1e-4 * r1 && s < r1 * (1 + 1e-4) && q[2] > z0 - 1e-4 && q[2] < z1 + 1e-4, `${id}, ${p.id}: it stays in its box`); } }
    assert.equal(wrong, 0, `${id}, ${p.id}`); assert.equal(flat, 0, `${id}, ${p.id}: no triangle without a surface`); } assert.ok(rings > 150, `${rings}`);
});

test('a ray through such a ring is stopped for as long as it really meets metal there, from all sides', () => {
  /* the shader itself, with what the renderer tells it, against the triangles of the wheel in 60 places */ const chance = dice(), kinds = {}, off = [], N = 60; let rays = 0;
  for (const id of IDS) for (const it of hoops(id)) { const { p, v, F } = it; if (v.n < 2 && !v.lying && !p.law) continue; /* what never turns fast */ const [r0, r1, z0, z1] = v.box, tex = picture(v.tex.d), kind = v.side ? 'crown' : v.lying ? 'lying' : v.n < 2 ? 'single' : 'arms';
    for (let k = 0, n = 0; k < 40 && n < (kind === 'crown' || kind === 'lying' ? 8 : 3); k++) {
      const { P, D } = shot(v.mesh, chance), w = k & 1 ? 1 : .35 + .9 * chance(), from = chance(), s = handed(RINGS, blurred(v, tex, { from, w, k: k & 1 ? 0 : 1 }), along(P, D, -50 * r1)).set({ vL: P }), way = s.call('through'), Q = along(P, way, 1), l = Math.hypot(...way), e = 2e-3 * r1;
      if (l < 4 * v.b || touches(it, P, way) || s.call('bare') < 1) continue;
      assert.ok(Math.hypot(...less(way, D.map(x => x * l))) < 1e-6 * r1 && Math.hypot(Q[0], Q[1]) < r1 + e && Math.min(P[2], Q[2]) > z0 - e && Math.max(P[2], Q[2]) < z1 + e, `${id}, ${p.id}: the ray goes straight and stays in the ring`);
      const [T, face] = s.call('share'), u = outside(P, way, v.box), o = along(P, way, -u), d = way.map(x => x * (1 + u + .5 * e / l)); let hit = 0; for (let i = 0; i < N; i++) { const x = (i + .5) / N * w, a = (k & 1 ? x : x - from) * TAU / v.n; if (meets(F, spinned(o, a), spinned(d, a))) hit++; }
      assert.ok(T >= 0 && T <= 1 && face >= 0 && face <= T + 1e-9, `${id}, ${p.id}: ${T}, ${face}`); const g = Math.abs(T - hit / N), q = kinds[kind] ||= { n: 0, sum: 0, far: 0 }; n++; rays++; q.n++; q.sum += g; if (g > .15) { q.far++; off.push(`${id}/${p.id} ${T.toFixed(2)} for ${(hit / N).toFixed(2)}`); }
    } }
  for (const [k, { n, sum, far }] of Object.entries(kinds)) { assert.ok(sum / n < (k === 'single' ? .04 : .015), `${k}: ${n} rays are off by ${(sum / n).toFixed(4)} on the average`); assert.ok(far <= 1 + (k === 'single' ? .1 : .02) * n, `${k}: ${far} of ${n} rays are far off: ${off}`); } assert.ok(rays > 500 && Object.keys(kinds).length === 4, `${rays} rays`);
});

/* the row of the table of a ring that belongs to the distance r from the axis */ const clampRow = (v, r) => Math.max(0, Math.min(v.H - 1, Math.floor((r - v.r0) / (v.r1 - v.r0) * v.H)));
test('a hook or a stone stops also a ray that dips towards the axis and comes out again', () => {
  const chance = dice(5), N = 60, s = RINGS; let rays = 0, sum = 0, far = 0; for (const id of IDS) for (const it of hoops(id)) { const { v, F } = it; if (v.side || v.lying || v.n > 1) continue; const r1 = v.box[1], tex = picture(v.tex.d);
    for (let k = 0, n = 0; k < 60 && n < 8; k++) { const { P, D } = shot(v.mesh, chance, 1.5); handed(s, blurred(v, tex), along(P, D, -50 * r1)).set({ vL: P }); const way = s.call('through'), l = Math.hypot(...way), low = -(P[0] * way[0] + P[1] * way[1]) / (way[0] ** 2 + way[1] ** 2 || 1); if (low <= 0 || low >= 1 || l < 4 * v.b || touches(it, P, way) || s.call('bare') < 1) continue;
      const T = s.call('share')[0], u = outside(P, way, v.box), o = along(P, way, -u), d = way.map(x => x * (1 + u + 1e-3 * r1 / l)); let hit = 0; for (let i = 0; i < N; i++) { const w = (i + .5) / N * TAU; if (meets(F, spinned(o, w), spinned(d, w))) hit++; } n++; rays++; const g = Math.abs(T - hit / N); sum += g; if (g > .15) far++; } }
  assert.ok(rays > 250, `${rays} rays`); assert.ok(sum / rays < .02, `off by ${(sum / rays).toFixed(4)}`); assert.ok(far < .025 * rays, `${far} of ${rays} are far off`);
});
test('each place of a whirling part is covered for as long as there is metal, and no piece of it counts twice', () => {
  /* pieces of one part stick in each other or lie over each other: screws in a rim, stones in their collets, the plate of the rotor in its weight */
  const chance = dice(13), off = []; let places = 0, sum = 0, twice = 0; const inside = (l, x, y) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < l[i][0] + (y - l[i][1]) * (l[j][0] - l[i][0]) / (l[j][1] - l[i][1])) c = !c; return c; };
  for (const id of IDS) for (const p of new Set(hoops(id).map(h => h.p))) { const raw = plates(id).filter(r => r.p === p), rings = p.meshes.flatMap(q => q.swift ? q.swift.veils : []).filter(v => v.lone !== false), round = p.bodies || [], solid = (r, z) => (p.solids || []).some(([a, b, c, d]) => r > a && r < b && z > c && z < d) || round.some(q => inside(q, r, z));
    for (let k = 0; k < 40; k++) { const v = rings[Math.floor(chance() * rings.length)], [r0, r1, z0, z1] = v.box, r = r0 + chance() * (r1 - r0), z = z0 + chance() * (z1 - z0), edge = Math.max(.012 * r1, v.b) + 1e-3; if (raw.some(({ flat }) => !flat || flat.lying) && rings.some(q => (q.side || q.lying) && r > q.box[0] - edge && r < q.box[1] + edge && z > q.box[2] - edge && z < q.box[3] + edge)) continue; if (raw.some(({ flat: f }) => f && (Math.abs(z - f.z0) < edge || Math.abs(z - f.z1) < edge)) || rings.some(q => [q.box[0], q.box[1]].some(x => Math.abs(x - r) < edge) || [q.box[2], q.box[3]].some(x => Math.abs(x - z) < edge)) || solid(r, z) || [-1, 1].some(s => solid(r + s * edge, z))) continue;
      let real = 0; const N = 397; for (let i = 0; i < N; i++) { const a = (i + .5) / N * TAU, x = r * Math.cos(a), y = r * Math.sin(a); if (raw.some(({ flat: f }) => f && z > f.z0 && z < f.z1 && (f.set ? f.loops.some(l => inside(l, x, y)) : f.loops.filter(l => inside(l, x, y)).length % 2))) real++; } real /= N;
      const seen = rings.reduce((s, q) => { if (r < q.r0 || r > q.r1 || z < q.box[2] || z > q.box[3] || r < q.box[0] || r > q.box[1]) return s; const y = clampRow(q, r); return s + Math.max(0, 1 - q.gaps.reduce((a, g) => a + g.m[y], 0)); }, 0); places++; const g = Math.abs(seen - real); sum += g; if (seen > real + .06) twice++; if (g > .06) off.push(`${id}/${p.id} at ${r.toFixed(2)}, ${z.toFixed(2)}: ${seen.toFixed(2)} for ${real.toFixed(2)}`); } }
  assert.ok(places > 1500, `${places} places`); assert.ok(sum / places < .008, `off by ${(sum / places).toFixed(4)}`); assert.ok(off.length < .015 * places, `${off.length} of ${places}, ${twice} count twice: ${off.slice(0, 12).join('; ')}`);
});

test('where two pieces of a whirling part lie in each other only one of them counts', () => {
  const chance = dice(5), off = []; let places = 0, sum = 0; const inside = (l, x, y) => { let c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < l[i][0] + (y - l[i][1]) * (l[j][0] - l[i][0]) / (l[j][1] - l[i][1])) c = !c; return c; };
  for (const id of IDS) for (const p of new Set(hoops(id).map(h => h.p))) { if (p.id === 'minutewheel' || p.id === 'greatwheel') continue; /* leaves and a click end a little inside of the arms there, but these wheels never turn fast enough to whirl */ const raw = plates(id).filter(r => r.p === p && r.flat && !r.flat.lying), rings = p.meshes.flatMap(q => q.swift ? q.swift.veils : []).filter(v => v.lone !== false && !v.side && !v.lying), solid = (r, z) => (p.solids || []).some(([a, b, c, d]) => r > a && r < b && z > c && z < d) || (p.bodies || []).some(q => inside(q, r, z)), all = raw.flatMap((r, i) => r.veils.map(v => [i, v]));
    for (const [i, a] of all) for (const [j, b] of all) { if (i >= j) continue; const e = Math.max(a.b, b.b) /* a piece goes on as far as the bevel of the other one leaves something free */, box = [Math.max(a.box[0], b.box[0]) + e, Math.min(a.box[1], b.box[1]) - e, Math.max(a.box[2], b.box[2]), Math.min(a.box[3], b.box[3])]; if (box[1] - box[0] < 1e-3 || box[3] - box[2] < 1e-3) continue;
      for (let k = 0; k < 6; k++) { const r = box[0] + (.1 + .8 * chance()) * (box[1] - box[0]), z = box[2] + (.1 + .8 * chance()) * (box[3] - box[2]); if (solid(r, z)) continue; let real = 0; const N = 397; for (let n = 0; n < N; n++) { const w = (n + .5) / N * TAU, x = r * Math.cos(w), y = r * Math.sin(w); if (raw.some(({ flat: f }) => z > f.z0 && z < f.z1 && (f.set ? f.loops.some(l => inside(l, x, y)) : f.loops.filter(l => inside(l, x, y)).length % 2))) real++; } real /= N;
        const seen = rings.reduce((s, q) => { if (z < q.box[2] || z > q.box[3] || r < q.box[0] || r > q.box[1]) return s; const y = clampRow(q, r); return s + Math.max(0, 1 - q.gaps.reduce((a, g) => a + g.m[y], 0)); }, 0); places++; sum += Math.abs(seen - real); if (Math.abs(seen - real) > .06) off.push(`${id}/${p.id} at ${r.toFixed(2)}, ${z.toFixed(2)}: ${seen.toFixed(2)} for ${real.toFixed(2)}`); } } }
  assert.ok(places > 150, `${places} places`); assert.deepEqual(off, []); assert.ok(sum / places < .012, `off by ${(sum / places).toFixed(4)}`);
});

test('what of a piece is covered by another one, and where a piece ends', () => {
  const plain = x => JSON.parse(JSON.stringify(x)); /* angles of a row of metal, with the slants of its two sides; 9: there is no side */ assert.deepEqual(plain(X.without([[0, 1, .1, .2]], [[.4, .6]])), [[0, .4, .1, 9], [.6, 1, 9, .2]]); assert.deepEqual(plain(X.without([[0, 1, .1, .2]], [[-.5, .3]])), [[.3, 1, 9, .2]]); assert.deepEqual(plain(X.without([[0, 1, .1, .2]], [[-.5, 2]])), []); { const [a, ...l] = plain(X.without([[3, 3.6, .1, .2]], [[-3.2, -3]])); assert.equal(l.length, 1, 'also a turn further'); near(a[1], TAU - 3.2, 1e-9); near(l[0][0], TAU - 3, 1e-9); } assert.deepEqual(plain(X.without([[0, 1, .1, .2]], [])), [[0, 1, .1, .2]]);
  /* a body of revolution with a groove is solid only as deep as the groove leaves it */ const drum = [[0, 0], [5, 0], [5, 2], [3, 2], [3, 3], [5, 3], [5, 6], [0, 6]], at = (a, b) => plain(X.filled(drum, a, b)).map(l => l.map(x => +x.toFixed(4))); assert.deepEqual(at(.5, 1.5), [[0, 5]]); assert.deepEqual(at(1, 4), [[0, 3]]); assert.deepEqual(at(3.2, 5), [[0, 5]]); assert.deepEqual(at(7, 8), []);
  /* a piece that always runs in the ring of another part shows only below and above it */ const v = { box: [1, 2, 0, 1], walls: [true, true], r0: 1, r1: 2, b: 0 }, l = X.slabs(v, { z0: .3, z1: .5 }); assert.deepEqual(plain(l.map(s => [s.box, !!s.lone])), [[[1, 2, 0, 1], true], [[1, 2, 0, .3], false], [[1, 2, .5, 1], false]]); assert.equal(X.slabs({ ...v, lone: undefined }, { z0: 2, z1: 3 }).length, 1); { const e = loaded('auto'), { M } = e, ecc = M.by.eccentric; e.speed = 60; const heights = () => watch(e, .4).at(-1).filter(i => i.id === ecc.n && i.veil && Math.round(i.veil.q[0] * TAU) === 1).map(i => [i.veil.box[2], i.veil.box[3]]), inner = heights().filter(([a, b]) => a < ecc.housed.z1 - 1e-6 && b > ecc.housed.z0 + 1e-6); assert.equal(inner.length, 0, 'the eccentric in the ring of the lever'); e.hidden.add('magiclever'); assert.equal(heights().filter(([a, b]) => a < ecc.housed.z1 - 1e-6 && b > ecc.housed.z0 + 1e-6).length, 1, 'without the lever it is seen whole'); }
});

test('only wheels that pass by more than half a tooth between two pictures become veils, and stopped they are sharp at once', () => {
  for (const id of IDS) {
    const e = loaded(id), { M, S } = e, hands = M.parts.filter(p => /hand$/.test(p.id)).map(p => p.id), names = l => [...new Set(l.flatMap(o => o.filter(i => i.veil).map(i => M.parts[i.id - 1].id)))]; assert.ok(M.wheels.length > 2 && hands.length > 1); for (const h of hands) assert.ok(!M.wheels.some(p => p.id === h), id + ': the hands stay as they are'); assert.ok(!M.wheels.some(p => p.group === 'osc'), 'the balance is smeared in its own way');
    const slow = names(watch(e, 1)); if (id === 'k1') assert.ok(slow.length && slow.every(n => ['fifth', 'lock', 'fly'].includes(n)), `K1 at its real speed: ${slow} while the remontoire is wound`); else assert.deepEqual(slow, [], id + ' at its real speed');
    e.speed = 600; S.act = 0; /* the rotor hangs still */ const l = watch(e, .8), last = l.at(-1), veils = last.filter(i => i.veil), blurred = names([last]), moving = p => Math.abs(p.rate) * e.lapse; assert.ok(blurred.includes('escapewheel'), `${id}: ${blurred}`); for (const n of blurred) assert.ok(M.by[n].law && M.by[n].law.on || moving(M.by[n]) > .02, `${id}: ${n} turns by ${moving(M.by[n])}`);
    for (const i of veils) { const own = last.filter(o => o.id === i.id && !o.veil), [n, phase, w, k] = i.veil.q; assert.ok(i.mat.blend && i.alpha < 1 && i.moves && own.length, 'what is solid of the wheel is still there'); assert.ok(phase >= 0 && phase < 1 && w > 0 && k >= 0 && k <= 1 && n > 0); assert.ok(!own.some(o => o.mesh === i.like), 'the wheel itself is not drawn any more'); } const place = i => i.m.map(x => +x.toFixed(6)).join(), before = new Map(l.at(-2).map(i => [i.key, place(i)])); for (const i of veils) if (before.has(i.key)) assert.equal(place(i), before.get(i.key), 'the veil stands');
    /* an even veil does not change from picture to picture, so it is not drawn again */
    const even = veils.filter(i => i.veil.q[3] === 0), next = watch(e, .02).at(-1); assert.ok(even.length > 2, `${id}: ${even.length} even veils`); for (const i of even) { const o = next.find(q => q.key === i.key); if (o && o.veil.q[3] === 0) assert.equal(o.turn, i.turn, 'an even veil stays as it is'); }
    const keys = new Set(last.map(i => i.key)); assert.equal(keys.size, last.length, 'every piece has a key of its own');
    e.paused = true; e.items(1 / 60); assert.deepEqual(names([e.items(1 / 60)]), [], id + ': stopped it is sharp'); e.paused = false; e.speed = 1; watch(e, .5); assert.deepEqual(names(watch(e, .5)).filter(n => !['fifth', 'lock', 'fly'].includes(n)), [], id + ': back at its real speed');
  }
});

test('while single steps are shown the balance stays smeared with its spring, and between two steps nothing has to be drawn anew', () => {
  let shown = 0; for (const id of IDS) {
    const e = loaded(id), { M, S } = e; if (S.act) S.act = 0; const bent = M.parts.filter(p => p.dyn.some(d => d.swings)); assert.ok(bent.length && bent.every(p => !p.waits), `${id}: a spring that bends with the swing never rests`); if (M.by.hairspring) assert.ok(bent.includes(M.by.hairspring), id);
    e.speed = 5; watch(e, .5); if (!e.rush || e.even) continue; shown++; assert.ok(M.groups.some(g => g.parts.includes(M.by.hairspring) && g.when(e.seen)), `${id}: the spring is seen in all its places`);
    const swing = new Set(M.parts.filter(p => p.swings && !p.waits || bent.includes(p)).map(p => p.n)), names = l => new Map(l.map(q => [q.key, q])); let was = null, stood = 0; for (let i = 0; i < 90; i++) {
      const now = names(watch(e, .01)[0]), a = M.by.escapewheel.angle(e.seen), lam = e.seen.lam; if (was) { const stands = Math.abs(a - was.a) < 1e-6 && Math.abs(lam - was.lam) < 1e-6; if (stands) stood++; for (const [k, q] of now) { const o = was.now.get(k); if (!stands && !swing.has(q.id) && !q.copies) continue; assert.ok(o, `${id}: the same pieces as before`); assert.equal(q.turn, o.turn, `${id}: ${(M.parts[q.id - 1] || {}).id} is formed anew`); assert.equal(q.look, o.look, id); q.m.forEach((x, j) => near(x, o.m[j], 1e-6, `${id}: ${(M.parts[q.id - 1] || {}).id} has moved`)); } } was = { a, lam, now: new Map([...now].map(([k, q]) => [k, { ...q, m: [...q.m] }])) };
    }
    if (id !== 'k1') assert.ok(stood > 20, `${id}: ${stood}`);
  }
  assert.equal(shown, 3);
});
test('as long as its steps can be shown one by one the train goes in them, and only what swings is smeared', () => {
  for (const id of IDS) {
    const e = loaded(id), { M, S } = e, wheel = M.by.escapewheel; if (S.act) S.act = 0; let shown = 0;
    for (const speed of [5, 20]) {
      const pace = speed * M.bph / 3600; e.speed = speed; watch(e, .5); assert.equal(e.rush, pace > 14, `${id}, ${speed}x: ${pace} beats a second`); assert.equal(e.even, pace > 30); if (!e.rush || e.even) continue; shown++;
      let stands = 0, hops = 0, was = null; const least = [], N = 120; for (let i = 0; i < N; i++) {
        const l = watch(e, .01)[0], own = e.copy(S), at = `${id}, ${speed}x: `; e.pose(own); for (const p of M.parts) if (!p.swings || p.waits) p.pose(e.seen).forEach((x, k) => near(x, p.pose(own)[k], 1e-9, at + p.id)); /* where they really are */ e.pose(e.seen);
        assert.ok(l.some(q => q.id === wheel.n) && !l.some(q => q.id === wheel.n && q.veil), at + 'the wheel is seen sharply'); const swing = M.parts.filter(p => p.swings && !p.waits && e.targetAlpha(p) > .5); assert.ok(swing.length && swing.every(p => p.law && p.law.on || M.groups.some(g => g.when(e.seen) && g.parts.includes(p)) || !p.meshes.some(q => q.swift) && !p.dyn.length), at + 'what swings is smeared');
        const levers = M.groups.filter(g => g.parts.every(p => p.waits)); for (const g of levers) assert.ok(!g.when(e.seen) && g.parts.every(p => l.some(q => q.id === p.n && !q.copies)), at + 'the lever is where it is'); if (id !== 'k1') assert.ok(levers.length, 'there is a lever');
        const a = wheel.angle(e.seen); if (was !== null) { const d = Math.abs(a - was); if (d < .003) stands++; else hops++; least.push(d); } was = a;
      }
      if (id !== 'k1') { assert.ok(stands > N * .3 && hops > N * .15, `${id}, ${speed}x: it stands in ${stands} pictures and goes on in ${hops}`); near(Math.max(...least), TAU / 2 / wheel.law.n, .1, 'half a tooth at a time'); }
    }
    assert.equal(shown, { manual: 1, auto: 0, pendulum: 0, alarm: 1, k1: 1 }[id], id);
  }
});

test('a device too slow for the steps shows them evenly, and at no pace does the wheel change to and fro', () => {
  for (const id of ['manual', 'alarm', 'k1']) {
    const e = loaded(id), { M } = e, wheel = M.by.escapewheel, look = l => l.some(q => q.id === wheel.n && q.veil), pace = 5 * M.bph / 3600; e.speed = 5; const modes = [];
    for (const share of [.3, .6, .8, .95, 1, 1.05, 1.2, 1.5, 1.05, 1, .95, .8, .5]) { /* pictures come after this share of a beat */ const dt = share / pace; watch(e, 110 * dt, dt); const l = watch(e, 50 * dt, dt).map(look); assert.ok(l.every(x => x === l[0]), `${id}, ${share} of a beat for every picture: ${l.map(Number).join('')}`); assert.equal(l[0], e.even, 'its teeth are seen where they rest, or sharply'); modes.push(+l[0]); }
    assert.deepEqual(modes, [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 0], id + ': once chosen it stays so for a while');
  }
});

test('the arms of the escape wheel are smeared over the same time as its teeth', () => {
  for (const [id, speed] of [['auto', 5], ['pendulum', 20], ['manual', 20], ['alarm', 20]]) {
    const e = loaded(id), { M, S } = e, p = M.by.escapewheel; if (S.act) S.act = 0; e.speed = speed; const l = watch(e, 1).at(-1).filter(q => q.id === p.n && q.veil); assert.ok(e.even); const arms = l.filter(q => Math.round(q.veil.q[0] * TAU) % p.law.n), teeth = l.filter(q => !arms.includes(q)); assert.ok(arms.length && teeth.length, `${id}: ${l.length} veils`);
    for (const q of teeth) assert.equal(q.veil.own, true, 'teeth where they rest'); for (const q of arms) { const n = q.veil.q[0] * TAU, way = q.veil.q[2] / n * TAU; assert.ok(way > TAU / p.law.n - 1e-6, `${id}: arms on ${(way / TAU * p.law.n).toFixed(2)} of a tooth`); }
  }
});

test('what gets even is drawn once more as an even veil, so that nothing of single arms stays in the picture', () => {
  for (const id of IDS) {
    const e = loaded(id), { M, S } = e; if (S.act) S.act = 0; let was = new Map(), evened = 0;
    for (const speed of [60, 600, 20, 3600, 60, 600]) { e.speed = speed; for (const l of watch(e, 1.2)) { const now = new Map(l.filter(q => q.veil).map(q => [q.key, { turn: q.turn, k: q.veil.q[3], own: q.veil.own, id: q.id }])); for (const [key, a] of now) { const b = was.get(key); if (!b) continue; const at = `${id}, ${speed}x, ${M.parts[a.id - 1].id}: `; if (a.k > 0) assert.ok(a.turn > b.turn, at + 'its arms go on'); else if (b.k > 0 || a.own !== b.own) { evened++; assert.ok(a.turn > b.turn, at + 'drawn evenly for the first time'); } else if (!a.own) assert.equal(a.turn, b.turn, at + 'then it stays'); } was = now; } }
    assert.ok(evened > 3, `${id}: ${evened}`);
  }
});

test('after a step of the escape wheel or its lever the glow is renewed in the same picture, the shade in the next one', () => {
  for (const id of IDS) {
    const e = loaded(id), named = e.M.parts.filter(p => p.steps), stand = e.M.parts.filter(p => p.waits && p.swings); assert.ok(named.includes(e.M.by.escapewheel), id); assert.ok(stand.every(p => p.steps), id); assert.ok(!e.M.by.balance || !e.M.by.balance.steps, `${id}: what swings all the time makes no steps`);
    const marked = speed => { e.speed = speed; e.live = true; let t = 1000, l; for (let i = 0; i < 20; i++) l = e.items(1 / 60, t += 1000 / 60); return l.some(i => i.steps); }; assert.ok(marked(1), `${id}: at its own speed`); assert.ok(!marked(600), `${id}: even teeth make no steps`);
  }
  const own = scope.performance, { NX, NY } = X, r = Object.create(X.Renderer.prototype), done = () => {}, cam = { ...CAM, aoRadius: 2 }, v = r.look(cam, 1.6, 1600, 1000), mesh = { count: 3 }, at = (x, steps) => ({ key: mesh, mesh, turn: 0, alpha: 1, hot: 0, mat: {}, moves: true, id: 1, c: [0, 0, 0], lo: [-1, -1, -1], hi: [1, 1, 1], m: M4.pose(x, 0, 30, 0), steps }); let log = '', now = 5000;
  const still = { v, w: 1600, h: 1000, has: new Set(), known: new Map(), clean: false, far: true, span: new Float32Array(NX * NY * 4).map((_, i) => i % 4 < 2 ? 130 : 0) }; Object.assign(r, { gl: card(), still, flow: 0, gap: 16, hdr: true, w: 1600, h: 1000, size: {}, fbo: {}, tex: {}, top: {}, P: {}, lids: [], rooms: new Map(), occlusion: (s, v, w, h, base, move, o) => { if (o) log += 'shade '; }, glow: (s, w, h, base, move, box) => { if (box) log += 'glow '; } }); for (const k of ['answers', 'postInit', 'ask', 'spans', 'surface', 'shine', 'shadow', 'samples', 'sharp', 'fresh', 'clip', 'shapes', 'shade', 'part', 'decals', 'stamp', 'each', 'take', 'veil', 'full', 'dim', 'outline', 'join', 'bind', 'target']) r[k] = done;
  try {
    scope.performance = { now: () => now }; let x = 0; const look = { bg0: [0, 0, 0], bg1: [0, 0, 0] }, move = (by, steps, shaded, glowed) => { now += 1000 / 60; still.shaded = now - shaded; still.glowed = now - glowed; log = ''; x += by; r.added([at(x, steps)], [at(x, steps)], cam, look); return log.trim(); }; move(.5, true, 1e6, 1e6); move(.5, true, 1e6, 1e6);
    assert.equal(move(.5, true, 17, 17), 'glow', 'a step: at once, however short ago the last time was'); assert.equal(move(.0005, true, 50, 17), 'shade', 'one picture later'); assert.equal(move(.5, true, 50, 50), 'glow', 'the shade waits for the next picture'); assert.equal(move(.5, true, 90, 17).split(' ').sort().join(' '), 'glow shade', 'but not for long, and never instead of the glow');
    assert.equal(move(.5, false, 17, 17), '', 'what goes on evenly waits for its turn'); assert.equal(move(.5, false, 50, 50), 'shade'); assert.equal(move(.5, false, 17, 50), 'glow'); assert.equal(move(.0005, true, 17, 17), '', 'too small for a step');
  } finally { scope.performance = own; }
});
test('ambient occlusion and glow follow every step while steps come quickly', () => {
  const e = Object.assign(page('manual'), { items(dt) { this.glance(dt); return []; } }); let now = 1000; for (const [speed, hurry] of [[1, false], [5, true], [60, false], [5, true]]) { e.speed = speed; for (let i = 0; i < 30; i++) e.frame(now += 1000 / 60); assert.equal(e.R.hurry, hurry, `${speed}x`); }
  const own = scope.performance, { NX, NY } = X, r = Object.create(X.Renderer.prototype), done = () => {}, cam = { ...CAM, aoRadius: 2 }, v = r.look(cam, 1.6, 1600, 1000), mesh = { count: 3 }, at = x => ({ key: mesh, mesh, turn: 0, alpha: 1, hot: 0, mat: {}, moves: true, id: 1, c: [0, 0, 0], lo: [-1, -1, -1], hi: [1, 1, 1], m: M4.pose(x, 0, 30, 0) }); let renewed = 0;
  const still = { v, w: 1600, h: 1000, has: new Set(), known: new Map(), clean: false, far: true, span: new Float32Array(NX * NY * 4).map((_, i) => i % 4 < 2 ? 130 : 0) }; Object.assign(r, { gl: card(), still, flow: 0, gap: 16, hdr: true, w: 1600, h: 1000, size: {}, fbo: {}, tex: {}, top: {}, P: {}, lids: [], rooms: new Map(), occlusion: (s, v, w, h, base, move, o) => { if (o) renewed++; } }); for (const k of ['answers', 'postInit', 'ask', 'spans', 'surface', 'glow', 'shine', 'shadow', 'samples', 'sharp', 'fresh', 'clip', 'shapes', 'shade', 'part', 'decals', 'stamp', 'each', 'take', 'veil', 'full', 'dim', 'outline', 'join', 'bind', 'target']) r[k] = done;
  try { scope.performance = { now: () => 5000 }; let x = 0; const look = { bg0: [0, 0, 0], bg1: [0, 0, 0] }, due = (hurry, ago) => { r.hurry = hurry; still.shaded = 5000 - ago; still.glowed = 1e6; renewed = 0; x += .5; r.added([at(x)], [at(x)], cam, look); return renewed > 0; }; due(false, 1e6); assert.equal(due(false, 33), false); assert.equal(due(false, 50), true); assert.equal(due(true, 33), true, 'two pictures later'); assert.equal(due(true, 17), false); } finally { scope.performance = own; }
});

/* ---- the clock is the same at every speed ---- */
test('a faster clock only gets through its time sooner: after the same time everything is at the same place', () => {
  for (const id of IDS) {
    const after = speed => { const e = clock(id), { M, S } = e; Object.assign(S, { tod0: 5000, wind: M.power.turns * .7, act: 0 /* nobody moves the automatic */ }); run(e, 1); e.speed = speed; for (let i = 0; i < 3600 / speed; i++) e.simulate(1 / 60); return { S, a: { ...S.a }, place: M.parts.map(p => p.pose(S).slice()), names: M.parts.map(p => p.id) }; }, one = after(1);
    near(one.S.clockT, 61, .05, id + ': a minute has passed');
    for (const speed of [5, 20, 60, 600, 3600]) {
      const o = after(speed), at = `${id}, ${speed}x: `; for (const k of ['osc', 'clockT', 'wind', 'amp', 'minute', 'hour', 'second']) near(o.S[k], one.S[k], k === 'amp' ? .1 /* degrees */ : 2e-3, at + k);
      for (const k in one.a) if (typeof one.a[k] === 'number') near(o.a[k], one.a[k], k === 'balance' ? .03 /* it is quick */ : 4e-3, `${at}angle of ${k}`); o.place.forEach((m, i) => m.forEach((x, k) => near(x, one.place[i][k], .02, at + o.names[i])));
    }
  }
});

test('the rotor winds as much in an hour of the clock at every speed, and faster than it is used up', () => {
  const hour = (speed, dt = 1 / 60) => { const e = clock('auto'), { M, S } = e; S.wind = M.power.turns * .1; e.speed = speed; for (let t = 0; t < 1200 / speed - 1e-9; t += dt) e.simulate(dt); return { gain: S.gain, turns: S.rotTurns }; }, one = hour(20); assert.ok(one.gain > 60 && one.turns > 100, `${one.gain} minutes wound by ${one.turns} turns`);
  for (const [speed, dt] of [[1, 1 / 60], [60, 1 / 60], [600, 1 / 60], [3600, 1 / 60], [600, 1 / 20]]) { const o = hour(speed, dt); near(o.gain / one.gain, 1, .08, `${speed}x: wound`); near(o.turns / one.turns, 1, .08, `${speed}x: turns of the rotor`); }
  /* where a beak of the magic lever rests is read from a table */ const { seat, seatAt } = clock('auto').M.magic; for (let k = 0; k < 400; k++) for (const s of [1, -1]) near(seat(s, k * .7), seatAt(s, k * .7), 2e-5, 'the table');
});

test('the magnifier shows a wheel too fast to be followed as the eye sees it: teeth where they rest, arms all around', () => {
  for (const id of IDS) {
    const e = loaded(id), Z = e.M.by.escapewheel.law.n, n = 12; e.S.osc = 200.3;
    const look = () => e.moments(n).map(x => { const U = e.copy(e.S); U.osc = x; e.pose(U); return [U.a.escape / X.TAU, U.lam, U.beta]; });
    e.speed = 1; assert.ok(!e.whirls(), `${id}: at its own speed the wheel can be followed`); const own = look(), near = Math.round(e.S.osc); e.moments(n).forEach(x => assert.ok(Math.abs(x - near) <= 2, `${id}: ${x} is a moment of this swing`));
    e.speed = 600; assert.ok(e.whirls(), id); const all = look();
    all.forEach(([a, l, b], i) => { const teeth = (a - own[i][0]) * Z; assert.ok(Math.abs(teeth - Math.round(teeth)) < 1e-6, `${id}: a tooth where one was, ${teeth}`); assert.ok(Math.abs(l - own[i][1]) + Math.abs(b - own[i][2]) < 1e-9, `${id}: what swings is not changed`); });
    const turn = all.map(([a]) => a - Math.floor(a)).sort((x, y) => x - y), gaps = turn.map((x, i) => (i ? x : x + 1) - turn.at(i - 1)); assert.ok(Math.max(...gaps) < .2, `${id}: the arms are seen all around, ${Math.max(...gaps)}`);
  }
});

/* ---- stem, crown and setting work ---- */
/* points on the surface of a part: corners, middles of edges and of faces */
const crust = part => part.crust ||= [...part.geos.values()].flatMap(g => { const o = new Map(), at = k => [0, 1, 2].map(c => g.v[k * 8 + c]), put = q => o.set(q.map(x => x.toFixed(3)).join(), q); for (let k = 0; k < g.i.length; k += 3) { const [a, b, c] = [0, 1, 2].map(j => at(g.i[k + j])), mean = (...l) => [0, 1, 2].map(i => l.reduce((s, q) => s + q[i], 0) / l.length); for (const q of [a, b, c, mean(a, b), mean(b, c), mean(c, a), mean(a, b, c)]) put(q); } return [...o.values()]; });
/* does a point of one of the two parts lie inside the other one? */
const cuts = (A, B, a, b) => [[A, B, a, b], [B, A, b, a]].some(([P, Q, p, q]) => { const m = M4.mul(M4.inv(q), p); return [...Q.geos.values()].some(g => { const box = g.box ||= X.bounds(g.v); return crust(P).some(v => { const w = M4.apply(m, v); return w.every((x, c) => x > box.lo[c] + 1e-4 && x < box.hi[c] - 1e-4) && inMetal(g, w); }); }); });
/* the outline of flat parts at one height, in the world: list of short lines */
const outline = (e, id, z = -1.93) => { const p = e.M.by[id], m = p.pose(e.S), o = []; for (const g of p.geos.values()) for (let k = 0; k < g.i.length; k += 3) { const t = [0, 1, 2].map(j => M4.apply(m, [0, 1, 2].map(c => g.v[g.i[k + j] * 8 + c]))), hit = []; for (let j = 0; j < 3; j++) { const a = t[j], b = t[(j + 1) % 3]; if (a[2] > z !== b[2] > z) { const f = (z - a[2]) / (b[2] - a[2]); hit.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]); } } if (hit.length === 2) o.push(hit); } return o; };
const ringed = (l, [x, y]) => l.filter(([a, b]) => a[1] > y !== b[1] > y && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])).length % 2 > 0;
/* distance of two outlines; when they overlap: how deep, below zero */
const apart = (A, B) => { let m = Infinity, deep = 0; for (const [P, Q] of [[A, B], [B, A]]) for (const [p] of P) { let d = Infinity; for (const [a, b] of Q) d = Math.min(d, edgeDistance(p, a, b)); if (d > deep && ringed(Q, p)) deep = d; m = Math.min(m, d); } return deep > 0 ? -deep : m; };

for (const id of ['manual', 'auto']) test(id + ': the crown winds clockwise and sets the hands, and wheels that touch each other move together', () => {
  const e = clock(id), { M, S } = e; S.wind = 1; run(e, .5);
  /* how far the points of the parts that are at these places now are carried by what is done */
  const carried = (list, act) => { const l = list.map(([k, p]) => [M.by[k], p, M4.apply(M4.inv(M.by[k].pose(S)), p)]); act(); return l.map(([k, p, q]) => M4.apply(k.pose(S), q).map((x, c) => x - p[c])); }, cmd = k => () => { S[k] = 1; e.simulate(.02); S[k] = 0; };
  for (let i = 0; i < 20; i++) cmd('windCmd')(); const [wheel, pinion, crown] = carried([['crownwheel', [-12.06, 0, 2.6]], ['windpinion', [-12.06, 0, 2.6]], ['crown', [-23, 0, -2.9]]], cmd('windCmd'));
  assert.ok(Math.abs(wheel[1]) > .02); near(pinion[1] / wheel[1], 1, .06, 'crown wheel and pinion'); assert.ok(crown[1] > .02, 'the side of the crown that is seen beside the dial goes up, towards twelve');
  S.pullGoal = 1; run(e, 1); const [clutch, setwheel, back, hand, minute, setrim] = carried([['clutch', [-9.9, 0, .3 - 1.275]], ['setwheel', [-9.9, 0, -.975]], ['crown', [-23, 0, -2.9]], ['minutehand', [0, 12, -4.5]], ['minutewheel', [-6.3, 0, -2.1]], ['setwheel', [-6.3, 0, -2.1]]], cmd('setCmd'));
  near(clutch[1] / setwheel[1], 1, .01, 'clutch and setting wheel'); near(minute[1] / setrim[1], 1, .01, 'setting wheel and minute wheel'); assert.ok(hand[0] < -.1, 'the hands go forward'); assert.ok(back[1] < -.01, 'then the crown is turned the other way');
});
test('the crown stands while the rotor winds, at every speed, and turned by hand it takes the winding pinion along', () => {
  for (const speed of [1, 20, 60, 600, 3600]) {
    const e = clock('auto'), { M, S } = e, p = TAU / M.setting.n; S.wind = 1; run(e, .5); S.act = 1; S.shake = 2.6; e.speed = speed; const crown = S.crown, pin = S.a.windpin; let falls = 0, was = S.hop, least = 1, most = 0;
    for (let i = 0; i < 150; i++) { e.simulate(1 / 60); if (S.hop < was - .1) falls++; was = S.hop; if (i > 60) { least = Math.min(least, S.hop); most = Math.max(most, S.hop); } assert.equal(S.crown, crown, speed + 'x: the crown stands'); near(((S.crown - S.a.windpin) % p + p) % p, S.stem.lead, 1e-6, 'the pinion is ahead by'); assert.ok(S.hop >= 0 && S.hop <= M.setting.BITE); }
    const teeth = (pin - S.a.windpin) / p; assert.ok(teeth > (speed > 1 ? 2 : .4), `${speed}x: the pinion goes on, ${teeth}`); if (speed < 60) near(falls, teeth, 1, speed + 'x: the clutch falls in after every tooth'); if (speed > 100) assert.ok(most - least < .06 && Math.abs(most + least - M.setting.BITE) < .06, `${speed}x: it seems to stand halfway: ${least} ${most}`);
  }
  for (const id of ['manual', 'auto']) for (const speed of [1, 60]) {
    const e = clock(id), { M, S } = e; S.wind = 1; run(e, .5); if (id === 'auto') { S.act = 1; S.shake = 1; run(e, 1.2); S.act = 0; assert.ok(S.stem.lead > .01); } e.speed = speed; const before = S.wind; S.windCmd = 1; e.simulate(1 / 60); if (S.stem.lead > 0 && speed === 1) assert.ok(S.wind < before + 1e-3, 'nothing is wound before the teeth take hold'); run(e, .3);
    let c = S.crown, w = S.a.windpin; for (let i = 0; i < 30; i++) { e.simulate(1 / 60); near(S.crown - c, S.a.windpin - w, 1e-9, id + ': they go together'); assert.ok(S.crown < c, 'forward'); assert.equal(S.hop, 0); c = S.crown; w = S.a.windpin; }
    S.windCmd = 0; run(e, .5); e.speed = 1; e.windTo(.02); S.windHand = 0; run(e, .3); c = S.crown; w = S.a.windpin; e.simulate(1 / 60); assert.ok(S.crown > c); near(S.crown - c, S.a.windpin - w, 1e-9, id + ': and back when the spring is let down');
  }
});
for (const id of ['manual', 'auto']) test(id + ': lever, yoke and springs move the clutch, touch each other and never cut into each other', () => {
  const e = clock(id), { M, S } = e, { cam, BITE, MESH, SHIFT, on, n } = M.setting, { clutch, windpinion, setwheel, crown, setlever, yoke } = M.by, pose = p => p.pose(S).slice(), at = (p, x = 0, a = 0) => M4.chain(M4.tr(x, 0, 0), pose(p), M4.rz(a)); S.wind = 1; run(e, 1);
  near(cam(0), 0, 1e-9, 'pushed in'); near(cam(1), SHIFT, 1e-6, 'pulled out'); let last = 0; for (let u = 0; u <= 1.001; u += .05) { const x = cam(u); assert.ok(x >= last); last = x; }
  const levers = what => { const L = outline(e, 'setlever'), Y = outline(e, 'yoke'), J = outline(e, 'jumper'), W = outline(e, 'yokespring'), G = outline(e, 'setwheel'); near(apart(J, L), .004, .012, what + ': the springy arm on the lever'); near(apart(W, Y), .002, .008, what + ': the spring on the yoke'); const d = apart(L, Y); if (cam(S.pull) > 0) near(d, .003, .012, what + ': the lever on the yoke'); else assert.ok(d > .01, what + ': the yoke is free'); for (const [o, k] of [[L, 'lever'], [Y, 'yoke'], [W, 'spring']]) assert.ok(apart(o, G) > .02, what + ': the setting wheel is clear of the ' + k); };
  const held = what => { for (const [A, B, k] of [[setlever, crown, 'lever in the stem'], [yoke, clutch, 'yoke in the clutch']]) { assert.ok(!cuts(A, B, pose(A), pose(B)), `${what}: ${k}, overlap`); for (const x of [-.06, .06]) assert.ok(cuts(A, B, pose(A), at(B, x)), `${what}: ${k}, loose`); } };
  /* the slanted teeth lie on each other however far the pinion is ahead */
  for (const f of [0, .3, .7, .97]) { S.stem.tooth = 0; S.crown = S.a.windpin + f * TAU / n; M.stem(S, 0); near(S.hop, BITE * f, 1e-9, 'height'); assert.ok(!cuts(clutch, windpinion, at(clutch, 0, .003), pose(windpinion)), 'overlap ' + f); /* the steep sides touch exactly, so a hair of room is given */ assert.ok(cuts(clutch, windpinion, at(clutch, -.03), pose(windpinion)), 'no contact ' + f); if (f) { levers('ahead by ' + f); if (f === .7) held('ahead'); } }
  S.crown = S.a.windpin; S.stem.tooth = 0; M.stem(S, 0); levers('pushed in'); held('pushed in'); assert.ok(cuts(clutch, windpinion, at(clutch, 0, -.01), pose(windpinion)), 'the steep sides touch'); S.pullGoal = 1;
  let out = false; for (const u of [.2, .45, .62, .8, 1]) { for (let i = 0; i < 400 && S.pull < u; i++) { const set = S.set; S.setCmd = 1; e.simulate(1 / 480); assert.equal(S.set > set, M.meshed(S), 'the hands are not set before the clutch is in the setting wheel'); if (M.meshed(S) && !out) { out = true; const g = (S.crown - S.a.clutchSet) / TAU * 17; near(g, Math.round(g), 1e-6, 'it has found a gap'); } } S.setCmd = 0; const what = 'pulled ' + S.pull.toFixed(2); levers(what); for (const B of [windpinion, setwheel]) assert.ok(!cuts(clutch, B, pose(clutch), pose(B)), what + ': overlap'); }
  held('pulled out'); for (const a of [-.09, .09]) assert.ok(cuts(clutch, setwheel, at(clutch, 0, a), pose(setwheel)), 'the clutch is really in the setting wheel'); assert.ok(SHIFT > MESH && MESH > BITE, 'it leaves the pinion before it reaches the setting wheel');
  S.setCmd = 1; for (let i = 0; i < 6; i++) { run(e, .05); assert.ok(!cuts(clutch, setwheel, pose(clutch), pose(setwheel)), 'overlap while the hands are set'); } S.setCmd = 0; S.pullGoal = 0; run(e, 1); near(S.pull, 0, 1e-9, 'in'); assert.ok(!cuts(clutch, windpinion, pose(clutch), pose(windpinion)), 'overlap after it has been pushed in');
});
for (const id of IDS) test(id + ': nothing that turns too far from picture to picture is drawn with sharp edges, unless it is round', () => {
  const e = loaded(id), { M } = e, raw = X.MODELS[id].build(e.R), what = new Map(); M.parts.forEach((p, i) => { const g = [...raw.parts[i].geos.values()]; p.meshes.forEach((q, k) => what.set(q.mesh, { p, round: g[k] ? g[k].pieces.every(k => k.round) : false })); });
  for (const speed of [600, 3600]) {
    e.speed = speed; for (let i = 0; i < 25; i++) { e.simulate(1 / 60); e.items(1 / 60); } const last = new Map(), far = new Map(); /* in how many pictures a part has turned too far */
    for (let i = 0; i < 20; i++) { e.simulate(1 / 60); for (const it of e.items(1 / 60)) { const own = what.get(it.key); if (!own || own.round || it.veil || it.copies || it.mesh !== it.key) { last.delete(it.key); continue; } const a = last.get(it.key), b = it.m; if (a) { let t = 0; for (const c of [0, 4, 8]) for (let k = 0; k < 3; k++) t += a[c + k] * b[c + k]; if (Math.acos(Math.max(-1, Math.min(1, (t - 1) / 2))) > .9) far.set(own.p.id, (far.get(own.p.id) || 0) + 1); } last.set(it.key, it.m.slice()); } }
    for (const [p, n] of far) assert.ok(n < 4, `${id} ${speed}x: ${p} in ${n} pictures`);
  }
  e.speed = 1;
});
test('the rotor becomes a calm fan: its picture is renewed only when it swings in another way', () => {
  const e = loaded('auto'), { M } = e, law = M.by.rotor.law; for (const [speed, most] of [[20, 10], [60, 10], [600, 1], [3600, 1]]) { e.speed = speed; let n = 0, was = 0; for (let i = 0; i < 360; i++) { e.simulate(1 / 60); e.glance(1 / 60); const now = law.look(); if (i > 180 && now !== was) n++; was = now; } assert.ok(n / 3 <= most, `${speed}x: ${n} times in 3 seconds`); }
  /* it stays most of the time below, where it is heavy */ const w = law.way(), { share } = w; near(share.reduce((a, x) => a + x, 0), 1, 1e-9, 'all of the time'); const low = share.reduce((a, x, i) => a + (Math.cos(4 * Math.PI * (i + .5) / share.length) > 0 ? x : 0), 0); assert.ok(low > .6 && low < 1, `${low}`);
});

test('K1: the notched disc stands eight times a minute with the roller in its notch, also in accelerated time', () => {
  const e = loaded('k1'), { M } = e;
  for (const speed of [1, 5, 20, 60]) {
    let stood = 0, all = 0, turns = 0, last = null, moving = false; e.speed = speed; const T = { 1: 8, 5: 12, 20: 6, 60: 4 }[speed];
    for (let i = 0; i < T * 60; i++) {
      e.simulate(1 / 60); const V = e.glance(1 / 60), S = e.S; for (const k of ['lock', 'fly', 'fourth', 'third']) { assert.ok(Number.isFinite(S.a[k])); assert.equal(V.a[k], S.a[k], `${speed}x: ${k} is shown where it is`); }
      const [lift, real] = [V, S].map(q => { const m = M.by.detent.pose(q); return Math.atan2(m[1], m[0]); }); if (speed === 1) assert.equal(lift, real); else near(lift, real, .02, `${speed}x: the detent, lifted by a wheel that is seen going evenly`); const stands = last !== null && Math.abs(V.a.lock - last) < 1e-9; if (last !== null) { all++; if (stands) { stood++; if (moving) turns++; moving = false; } else moving = true; } last = V.a.lock;
      if (stands && lift < 1e-3) { assert.ok(M.catch.free(V.a.lock - M.catch.rest, lift) < .015, `${speed}x: the roller lies in the notch`); }
    }
    near(stood / all, .89, speed > 20 ? .2 : .04, `${speed}x: share of time at rest`); near(turns / (T * speed / 60), 8, speed === 1 ? 8 : 1, `${speed}x: turns in a minute`);
  }
});

const freeze = S => JSON.stringify(S, (k, x) => ArrayBuffer.isView(x) ? [...x] : typeof x === 'number' && !Number.isFinite(x) ? String(x) : x);
test('drawing never touches the clock itself, and at its own speed it is drawn as it is', () => {
  for (const id of IDS) { const e = loaded(id), { S, M } = e; for (const speed of [.1, 1, 5, 60, 600, 3600]) {
    e.speed = speed; e.paused = false; if (S.alarm !== undefined) { S.alarm = ((S.hour / TAU * 43200 + speed * .3) % 43200 + 43200) % 43200; S.aw = M.alarmTurns; }
    for (let i = 0; i < 8; i++) { e.simulate(1 / 60); const was = freeze(S); e.items(1 / 60); assert.equal(freeze(S), was, `${id}, ${speed}x`); if (speed <= 1) assert.equal(e.seen, S); else assert.notEqual(e.seen, S); }
    e.paused = true; e.items(1 / 60); assert.equal(e.seen, S, id + ': stopped it is shown exactly'); assert.equal(e.rush, false);
  } }
});

/* ---- what is too fast for the eye ---- */
test('what swings with the beat is seen in all its places in accelerated time, and nothing else is', () => {
  for (const id of IDS) {
    const e = loaded(id), { M } = e; e.speed = 60; e.simulate(1 / 60); const l = e.items(1 / 60), T = e.seen, U = e.copy(T), grouped = new Set(M.groups.filter(g => g.when(T)).flatMap(g => g.parts)), at = u => { e.pose(U, u); return M.parts.map(p => ({ m: p.pose(U).slice(), d: p.dyn.map(d => { d.fill(U, d); d.was = null; return d.rib.v.slice(); }) })); }, a = (Array.from({ length: 40 }, () => e.pose(U, 0)) /* the clutch finds its teeth */, at(-.5)), more = [at(-.2), at(.1), at(.5)], differ = (x, y, t) => x.some((q, i) => Math.abs(q - y[i]) > t); assert.equal(e.rush, true); let n = 0;
    M.parts.forEach((p, i) => {
      const moves = more.some(o => differ(o[i].m, a[i].m, 1e-3)), bends = p.dyn.map((_, k) => more.some(o => differ(o[i].d[k], a[i].d[k], 1e-4))), own = l.filter(q => q.id === p.n && !q.copies); if (moves || bends.some(Boolean)) n++;
      assert.ok(!(moves && !grouped.has(p)) || p.law && p.law.on, `${id}: ${p.id} swings and stands for a single moment`); if (p.dyn.length && !moves) assert.equal(bends.some(Boolean), grouped.has(p) && M.groups.some(g => g.parts.includes(p) && g.when(T)), `${id}: spring ${p.id}`);
      if (p.law && p.law.on && !p.law.even && moves) assert.ok(own.some(q => q.veil) && p.meshes.filter(q => q.swift).every(q => !own.some(o => o.mesh === q.mesh)), `${id}: ${p.id} is a veil`); if (grouped.has(p) && moves) assert.ok(own.every(q => p.meshes.some(m => m.calm && m.calm === q.mesh)), `${id}: of ${p.id} only what is round about its axis is drawn on its own as well`);
    });
    assert.ok(n >= 3, `${id}: ${n} parts swing`); const sheets = l.filter(q => q.copies); assert.equal(sheets.length, M.groups.filter(g => g.when(T)).length); for (const s of sheets) { assert.ok(s.copies >= 8 && s.pieces > 0 && s.place(0).length === s.pieces && s.stand.length === s.pieces); for (let k = 0; k < s.copies; k++) for (const q of s.place(k)) for (const p of [q.lo, q.hi]) { const w = M4.apply(q.m, p); for (let c = 0; c < 3; c++) assert.ok(w[c] > s.lo[c] - 1e-6 && w[c] < s.hi[c] + 1e-6, `${id}: every place lies in the box`); } }
    /* at its own speed there is no such thing, and stopped every part stands where it is */
    for (const [speed, paused] of [[1, false], [60, true]]) { Object.assign(e, { speed, paused }); e.simulate(1 / 60); const now = e.items(1 / 60); assert.ok(!now.some(q => q.copies), id + ': no group'); assert.ok(!M.lawful.some(p => p.law.on)); for (const g of M.groups) for (const p of g.parts) if (e.targetAlpha(p) > .5) assert.ok(now.some(q => q.id === p.n), `${id}: ${p.id} is back`); }
  }
});

/* angles of the part at N times that follow each other evenly on its way (see stays) */
function moments(way, N) { const s = way.share, n = way.length - 1, o = []; let j = 0, past = 0; for (let k = 0; k < N; k++) { const t = (k + .5) / N; if (!s) { const y = t * n, i = Math.floor(y); o.push(way[i] + (way[i + 1] - way[i]) * (y - i)); continue; } while (j < n - 1 && t > past + s[j]) past += s[j++]; o.push(way[j] + (way[j + 1] - way[j]) * Math.min(1, (t - past) / Math.max(s[j], 1e-12))); } return o; }
test('what swings or goes on in steps stops a ray for exactly as long as it really spends in its way', () => {
  /* the shader against the triangles in 160 places of the real way; where a tooth stands beside the ray for half of the time, a hundredth of a degree decides, so the ray is tried a bit further on both sides, too */
  const chance = dice(5), N = 160, seen = {}, off = []; let rays = 0, sum = 0;
  for (const id of IDS) {
    const all = hoops(id), e = loaded(id); e.speed = 60; watch(e, .4); const l = watch(e, 1 / 61).at(-1);
    for (const i of l) { if (!i.veil || !i.veil.own) continue; const p = e.M.parts[i.id - 1], n = Math.round(i.veil.q[0] * TAU), box = i.veil.box, it = all.find(a => a.v.mesh === i.key); if (!it) continue; const { F } = it;
      const tex = picture(i.veil.tex.d), veil = { ...i.veil, tex, known: i.veil.known && baked({ ...i.veil.known, tex }) }, times = moments(p.law.path, N), d0 = .02 * TAU / n; seen[id] ||= new Set(); seen[id].add(p.id + (veil.known ? ', all gaps in one' : ''));
      for (let k = 0, m = 0; k < 60 && m < 10; k++) { const { P, D } = shot(i.mesh, chance), s = handed(RINGS, { m: M4.id(), veil }, along(P, D, -50 * box[1])).set({ vL: P }), way = s.call('through'), l = Math.hypot(...way); if (l < 4 * veil.b || touches(it, P, way) || s.call('bare') < 1 /* the piece that joins it there covers the wall */) continue; m++; rays++; const T = s.call('share')[0], u = outside(P, way, box), o = along(P, way, -u), d = way.map(q => q * (1 + u + 1e-3 * box[1] / l)), real = [-d0, 0, d0].map(b => times.reduce((h, a) => h + meets(F, spinned(o, b - a), spinned(d, b - a)), 0) / N), g = Math.max(Math.min(...real) - T, T - Math.max(...real), 0); sum += g; if (g > .1) off.push(`${id}/${p.id} ${T.toFixed(2)} for ${real.map(x => x.toFixed(2))}`); } }
  }
  assert.ok(sum / rays < .006, `off by ${(sum / rays).toFixed(4)} on the average`); assert.ok(off.length < .02 * rays, `${off.length} of ${rays} rays: ${off.join('; ')}`); for (const id of IDS) assert.ok(seen[id].has('escapewheel'), id); assert.ok(seen.auto.has('rotor, all gaps in one') && seen.auto.has('eccentric') && seen.k1.has('pallets'), Object.values(seen).map(s => [...s].join()).join(' | '));
});

test('the way through a ring ends at solid metal that stands in it, like the teeth of another wheel', () => {
  /* four arms, half of the circle is metal; the deeper the ray gets, the more of the arms that come along stop it */ const v = X.veil(Array.from({ length: 40 }, () => [0, 1, 2, 3].map(k => [k * TAU / 4, (k + .5) * TAU / 4])), 4, 10); Object.assign(v, { box: [4, 10, 0, 2], b: 0 }); const tex = picture(X.tabled(v)), near1 = 1, far = 200, P10 = (far + near1) / (near1 - far), P14 = 2 * far * near1 / (near1 - far), P = [7, 0, 2], D = [0, .8, -.6], eye = along(P, D, -50), P16 = M4.id(); P16[10] = P10; P16[14] = P14;
  const deep = d => (-P10 + P14 / d + 1) / 2, seen = (rest, move) => { const s = handed(RINGS, blurred(v, tex), eye, { P: P16, size: [8, 8], deeps: [even(rest === null ? 1 : deep(50 + rest)), even(move === null ? 1 : deep(50 + move))] }).set({ vL: P, gl_FragCoord: [3.5, 3.5, 0, 1 / 50] }); return s.call('share')[0]; }, l = Math.hypot(...RINGS.call('through') || [0]), whole = 2 / .6 /* the way down to the lower face */;
  const want = t => .5 + Math.atan2(.8 * t, 7) * 4 / TAU; for (const t of [.2, .9, 1.7, 2.6, whole]) { near(seen(t, null), want(t), .004, `a part at rest after ${t}`); near(seen(null, t), want(t), .004, `a moving part after ${t}`); near(seen(t, t / 2), want(t / 2), .004, 'the nearer one'); } near(seen(null, null), want(whole), .004, 'nothing in its way'); near(seen(whole + 5, null), want(whole), .004, 'only what stands in the ring counts'); near(seen(-3, null), .5, 1e-6, 'in front of it: at least the face stays, it is hidden by its depth');
  /* without the depth of the others nothing changes */ near(handed(RINGS, blurred(v, tex), eye, { P: P16 }).set({ vL: P, gl_FragCoord: [3.5, 3.5, 0, 1 / 50] }).call('share')[0], want(whole), .004);
});

test('two blurred parts that reach into each other hide each other as if they were mixed', () => {
  /* A ring is drawn in layers then: 0 lies behind all the others, each other one in front of one of them. All together stop as much as the ring itself. */ const s = MIXED, chance = dice(21), sum = (f, a, b, n = 4000) => { let t = 0; for (let k = 0; k < n; k++) t += f(a + (k + .5) / n * (b - a)); return t * (b - a) / n; };
  for (let k = 0; k < 60; k++) { const n = 1 + k % 3, a = .05 + .9 * chance(), foe = Array.from({ length: 4 }, () => { const x = 1.6 * chance() - .4; return [x, x + .03 + chance()]; }).slice(0, n).sort((p, q) => p[0] - q[0]); s.set({ foe: [...foe, ...Array(4 - n).fill([-1, -1])], uFoes: n }); let free = 1; for (let go = 0; go <= n; go++) { const x = s.set({ uGo: go }).call('layer', a); assert.ok(x >= -1e-9 && x <= a + 1e-6, `${x}`); free *= 1 - x; } near(free, 1 - a, 2e-3, `${n} others`); }
  /* how much of the light of another part comes through, against the sum over its way: both are equally dense, or as dense as this one is at least */ for (const w of [.3, .8, 2]) for (const [b0, b1] of [[.1, .7], [-.5, .4], [.6, 1.7], [-.3, 1.4], [.2, .9]]) { const through = sum(t => w * Math.exp(-w * (t - b0)) * Math.exp(-w * Math.min(Math.max(t, 0), 1)), b0, b1) / (1 - Math.exp(-w * (b1 - b0))); near(Math.exp(-s.call('ahead', [b0, b1], w)), through, .004, `density ${w}, from ${b0} to ${b1}`); } near(s.call('ahead', [1.2, 1.5], .7), .7, 1e-9, 'all of it lies before a part behind it'); assert.equal(s.call('ahead', [-.7, -.1], .7), 0, 'nothing before a part in front of it');
  /* where a ray is in the ring of the other wheel, for the first time */ const box = [2, 5, 0, 1]; for (let k = 0; k < 400; k++) { const o = [12 * chance() - 6, 12 * chance() - 6, 3 * chance() - 1], d = [8 * chance() - 4, 8 * chance() - 4, 3 * chance() - 1.5], inside = t => { const p = along(o, d, t), r = Math.hypot(p[0], p[1]); return r > box[0] && r < box[1] && p[2] > box[2] && p[2] < box[3]; };
    /* the piece behind the hollow (-1) and the one before it (1), too: beside the hollow it counts where the ray comes in */ const a = d[0] ** 2 + d[1] ** 2, b = o[0] * d[0] + o[1] * d[1], through = b * b > a * (o[0] ** 2 + o[1] ** 2 - box[0] ** 2); let first = 0; while (first < 6000 && !inside((first + .5) / 1000)) first++; const at = along(o, d, (first + .5) / 1000), behind = o[0] * at[0] + o[1] * at[1] < box[0] ** 2;
    for (const cut of [0, -1, 1]) { const mine = t => !cut || (through ? t > -b / a : behind) === cut < 0, [x, y] = s.call('span', o, d, box, cut); let from = -1, to = -1; for (let i = 0; i < 6000; i++) { const t = (i + .5) / 1000, now = inside(t) && mine(t); if (now && from < 0) from = t; if (!now && from >= 0) { to = t; break; } } if (from < 0) { assert.ok(y - x < .003, `not at all in ${cut}`); continue; } if (to > 0 && to - from > .004) { near(x, from, .002, 'in'); near(y, to, .002, 'out'); } } }
});

test('with the eye between the arms of a whirling wheel they are still seen, for as long as they pass before it', () => {
  const s = MIXED, chance = dice(4), N = 80; let rays = 0, sum = 0, some = 0; const inside = (loops, x, y) => { let c = false; for (const l of loops) for (let i = 0, j = l.length - 1; i < l.length; j = i++) if (l[i][1] > y !== l[j][1] > y && x < l[i][0] + (y - l[i][1]) * (l[j][0] - l[i][0]) / (l[j][1] - l[i][1])) c = !c; return c; };
  for (const id of IDS) for (const { F, flat, veils } of plates(id)) for (const v of veils) { if (!flat || flat.set || v.n < 3 || v.n > 9 || v.r1 - v.r0 < .3 * v.r1 || v.side || v.lying) continue; const tex = picture(X.tabled(v)), [r0, r1, z0, z1] = v.box;
    for (let k = 0; k < 6; k++) { const a = chance() * TAU, r = r0 + (.2 + .6 * chance()) * (r1 - r0), eye = [r * Math.cos(a), r * Math.sin(a), z0 + (.2 + .6 * chance()) * (z1 - z0)], b = chance() * TAU, c = .5 * chance() - .25, D = [Math.cos(b) * Math.cos(c), Math.sin(b) * Math.cos(c), Math.sin(c)], near1 = .02 * r1;
      handed(s, blurred(v, tex), eye).set({ vL: along(eye, D, near1), uIn: 0 }); const way = s.call('through'), l = Math.hypot(...way) + near1, vO = along(eye, D, l); if (l < .1 * r1) continue; s.set({ vO, uIn: near1, gl_FragCoord: [4.5, 4.5, 0, 1 / l], vA: [.2, .2, .2, 1], vB: [.4, .4, .4, 1], vC: [0, 0, 0], vS: [0, 0, 0, 1], vP: [.3, .3, .3, .9], vQ: [.3, .3, .3, .9], vT: [.3, .3, .3, .9], vU: [.3, .3, .3, .9], vF: [1, 1], uQ: [[1, 1, 1, 0], [1, .3, 1, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], uBias: [0, 0], uShPx: [.001, .001], uTwo: 0, uTone: 0, uFoes: 0, uSway: [0, 9], uSh: { look: () => 1 } }); if (s.call('main') === glsl.GONE) continue; const T = s.get('o')[3]; let hit = 0; /* up to the rim or the hub, which is solid */ let end = near1; for (; end < .999 * l; end += .004 * r1) { const q = along(eye, D, end + .004 * r1), s = Math.hypot(q[0], q[1]); if (s < v.r0 + .008 * r1 || s > v.r1 - .008 * r1) break; } const o = along(eye, D, near1), d = D.map(x => x * (Math.min(end, .999 * l) - near1)); for (let i = 0; i < N; i++) { const w = (i + .5) / N * TAU / v.n, p = spinned(o, w); if (!inside(flat.loops, p[0], p[1]) && meets(F, p, spinned(d, w))) hit++; } rays++; sum += Math.abs(T - hit / N); if (hit > .2 * N) some++; } }
  assert.ok(rays > 60 && some > 25, `${rays} rays, ${some} meet metal`); assert.ok(sum / rays < .02, `off by ${(sum / rays).toFixed(4)}`);
});

test('the light on the sides of whirling arms and teeth is a sound number everywhere, whatever the view', () => {
  const chance = dice(8), W = WALLS, F = glsl(X.FS_RING('ring')), names = ['vA', 'vB', 'vC', 'vP', 'vQ', 'vT', 'vU', 'vF'], sky = { look: () => [.8, .8, .8, 1] }; let corners = 0, sides = 0;
  for (const id of IDS) for (const { v } of hoops(id)) { if (v.n < 2 && !v.lying && chance() < .7) continue; const g = v.mesh.v, r1 = v.box[1], tex = picture(v.tex.d); for (let k = 0; k < 3; k++) { const j = 8 * Math.floor(chance() * g.length / 8), aP = [g[j], g[j + 1], g[j + 2]], aN = [g[j + 3], g[j + 4], g[j + 5]], b = chance() * TAU, far = k ? 6 * r1 : 1.5 * r1, eye = [aP[0] + far * (aN[0] + .8 * Math.cos(b)), aP[1] + far * (aN[1] + .8 * Math.sin(b)), aP[2] + far * (aN[2] + .5 * chance())];
      handed(W, blurred(v, tex, { from: chance(), w: .2 + chance(), k: k === 1 ? 1 : 0 }), eye).set({ aP, aN, uM: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], uVP: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], uLVP: [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], uER: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], uEye: eye, uLight: [.48, .64, .6], uSway: [0, 9], uEnv: sky, uLod: 5, uEnc: 0, uQ: [[.9, .7, .3, 0], [1, .25, .99, 0], [0, 1, .1, 0], [0, 0, 0, 0], [k === 2 ? 3 : 1, 0, 0, 0]] }).call('main'); corners++;
      const o = Object.fromEntries(names.map(n => [n, W.get(n)])); for (const n of names) for (const x of o[n]) assert.ok(Number.isFinite(x) && x > -1e-6 - (n === 'vC' ? 90 : 0) && x < 200, `${id}, ${n}: ${o[n]}`); if (o.vF[0] > 1e-6 || o.vF[1] > 1e-6) sides++; } }
  assert.ok(corners > 400 && sides > 100, `${corners} corners, ${sides} with sides`);
  /* light of a side with a share l of the lamp: never less than without the lamp, never below zero, even if it is guessed beside the edge of the net */ near(F.call('under', [.4, .2, .2, .5], 1)[0], .4, 1e-9); near(F.call('under', [.4, .2, .2, .4], 0)[0], .2, 1e-9); assert.deepEqual(F.call('under', [-.1, .3, 0, 9], 0), [0, .3, 0, 1]);
});

test('every place of a swing counts as long as the part really spends there', () => {
  /* a wheel with one arm of a twelfth of a turn that swings like a balance, looked at from above */
  const arc = TAU / 12, arm = (n, w, from = -w / 2) => { const v = X.veil(Array.from({ length: 40 }, () => Array.from({ length: n }, (_, k) => [k * TAU / n + from, k * TAU / n + from + w])), 1, 2); return Object.assign(v, { box: [1, 2, 0, 1] }); }, dense = (v, way) => { const tex = picture(X.tabled(v, X.stays(way, v.n, X.WIDE, way.share))); return a => handed(RINGS, blurred(v, tex, { own: true }), [1.5 * Math.cos(a), 1.5 * Math.sin(a), 50]).set({ vL: [1.5 * Math.cos(a), 1.5 * Math.sin(a), 1] }).call('share')[0]; };
  const v = arm(1, arc), swing = 1.9, tour = Array.from({ length: 33 }, (_, i) => swing * Math.sin(Math.PI * (i / 32 - .5))), seen = dense(v, tour), real = a => { let n = 0; for (let k = 0; k < 4000; k++) { const x = a - swing * Math.sin(Math.PI * ((k + .5) / 4000 - .5)); if (Math.abs(x - TAU * Math.round(x / TAU)) < arc / 2) n++; } return n / 4000; };
  let all = 0; for (let k = 0; k < 96; k++) { const a = k / 96 * TAU; near(seen(a), real(a), .02, `at ${(a * 360 / TAU).toFixed()} degrees`); all += seen(a) / 96; } near(all, 1 / 12, .002, 'as much metal as there is'); assert.ok(seen(swing - arc / 2) > 2.5 * seen(0), 'it stays longest where it turns back');
  /* with shares: three quarters of the time here, a quarter there */ const read = dense(v, Object.assign([0, 0, 2, 2], { share: [.75, 0, .25] })); near(read(.02), .75, .01, 'here'); near(read(2.02), .25, .01, 'there'); near(read(4), 0, .001, 'nowhere else');
  /* what looks the same after every fifth of a turn */ const five = dense(arm(5, .3, 0), [0, .1]); near([...Array(240)].reduce((s, _, k) => s + five((k + .5) / 240 * TAU / 5) / 240, 0), 1.5 / TAU, 2e-3, 'share of metal'); near(five(.2), 1, 1e-3, 'always metal'); near(five(.05), .5, .01, 'for half of the time'); near(five(1), 0, 1e-3, 'never');
  /* the first few places already stand for all of them */ for (const n of [8, 24, 96]) { const o = X.spread(n); assert.deepEqual([...o].sort((a, b) => a - b), [...Array(n).keys()]); near(o.slice(0, 8).reduce((s, x) => s + (x + .5) / n / 8, 0), .5, .07, 'evenly on both sides'); }
});

test('the time a part spends in each direction is kept in four grades, so that the edges are as smooth as a point of the picture is large', () => {
  const v = Object.assign(X.veil(Array.from({ length: 40 }, () => [[0, 1]]), 1, 2), { box: [1, 2, 0, 1] }), W = X.WIDE, way = Array.from({ length: 65 }, (_, i) => 2.2 * Math.sin(Math.PI * (i / 64 - .5))), spent = X.stays(way, 1, W), d = X.tabled(v, spent), g = v.gaps.length, line = k => Array.from({ length: W }, (_, i) => d[4 * ((g + k) * W + i)]); assert.equal(d.length, 4 * W * (g + X.TIMES)); assert.equal(X.TIMES, 4);
  const fine = line(0), mean = l => l.reduce((a, x) => a + x, 0) / W; for (let i = 0; i < W; i += 7) near(fine[i], (spent[i] + spent[i + 1]) / 2 - (i + .5) / W, 1e-6, 'the finest: time until then less what an even turn would need');
  for (let k = 1; k < 4; k++) { const n = 4 ** k, l = line(k); near(mean(l), mean(fine), 1e-6, 'nothing is lost'); for (let i = 0; i < W; i += 11) { let s = 0; const at = j => fine[(j % W + W) % W]; for (let j = -n / 2; j < n / 2; j++) s += (at(i + j) + at(i + j + 1)) / 2; near(l[i], s / n, 1e-5, `averaged over ${n} points`); } }
  /* without a law there is nothing about the time */ const plain = X.tabled(v); assert.ok(plain.slice(4 * g * W).every(x => x === 0));
});

test('the escape wheel is seen most where its teeth rest, as long as they really rest there', () => {
  const e = loaded('manual'), { M, S } = e, p = M.by.escapewheel; e.speed = 60; e.simulate(1 / 60); const l = e.items(1 / 60), q = p.meshes.find(q => q.swift && q.swift.veils.some(v => v.n === 15)), v = q.swift.veils.find(v => v.n === 15), it = l.find(i => i.key === v.mesh); assert.equal(it.veil.tex, v.own); assert.deepEqual([...it.veil.q].slice(1), [0, 1, 0]);
  const raw = plates('manual').filter(r => r.p.id === 'escapewheel').flatMap(r => r.veils).find(v => v.n === 15), U = e.copy(S), from = 2 * Math.round(S.osc / 2), N = 3000, way = Array.from({ length: N }, (_, k) => { U.osc = from + 2 * (k + .5) / N; e.pose(U); return p.angle(U); }), tex = picture(it.veil.tex.d); let least = 1, most = 0;
  for (const j of [6, 30, 50]) { const r = v.r0 + (j + .5) / raw.H * (v.r1 - v.r0); for (let k = 0; k < 256; k += 5) { const a0 = (k + .5) / 256 * TAU / 15, n = [-1.5, 0, 1.5].map(o => { const a = a0 + o / 256 * TAU / 15; return way.filter(w => raw.rows[j].some(([x, y]) => ((a - w - x) % TAU + TAU) % TAU < y - x)).length / N; }), P = [r * Math.cos(a0), r * Math.sin(a0), it.veil.box[3]]; const seen = handed(RINGS, { m: M4.id(), veil: { ...it.veil, tex } }, [P[0], P[1], 500]).set({ vL: P }).call('share')[0]; assert.ok(seen > Math.min(...n) - .03 && seen < Math.max(...n) + .03, `row ${j}, place ${k}: ${seen} is not between ${n}`); least = Math.min(least, seen); most = Math.max(most, seen); } } assert.ok(least < .05 && most > .4, `from ${least} to ${most}`);
});

test('pictures that come irregularly change nothing about the veils', () => {
  for (const id of IDS) {
    const e = loaded(id), { M } = e; e.speed = 600; if (e.S.act) e.S.act = 0; const step = dt => { e.simulate(dt); return new Map(e.items(dt).filter(i => i.veil).map(i => [i.key, { turn: i.turn, q: i.veil.q.slice(), id: M.parts[i.id - 1].id }])); }; for (let i = 0; i < 90; i++) step(1 / 60); let was = step(1 / 60), seen = 0;
    for (const dt of [1 / 60, .07, 1 / 60, 1 / 60, .035, 1 / 120, 1 / 60, .1, 1 / 60]) { const now = step(dt); assert.deepEqual([...now.keys()].length, was.size, id + ': the same veils'); for (const [k, a] of now) { const b = was.get(k); if (!b) continue; seen++; if (b.q[3] === 0) { assert.equal(a.q[3], 0, `${id}, ${a.id}: stays even`); assert.equal(a.turn, b.turn, `${id}, ${a.id}: is not drawn again`); } else near(a.q[2] / b.q[2], 1, .05, `${id}, ${a.id}: as wide as before`); } was = now; }
    assert.ok(seen > 40, `${id}: ${seen}`);
  }
});

test('the picture of the parts at rest is used only as long as it is true', () => {
  const r = Object.create(X.Renderer.prototype), done = () => {}, drawn = []; Object.assign(r, { moved: new Map(), flow: 0, tex: {}, shadow: done, postInit: done, occlusion: done, glow: done, layers: function* (items) { drawn.push(...items); } });
  const cam = { eye: [0, 0, 100], at: [0, 0, 0], up: [0, 1, 0], fov: .45, near: 10, far: 200, radius: 40, center: [0, 0, 0], depth: 40, unit: 1 }, mesh = (count = 30) => ({ count }), at = (x, a = 0) => M4.pose(x, 0, 0, a);
  const plate = mesh(), bridge = mesh(), wheel = mesh(), spring = mesh(), scene = (o = {}) => [{ key: plate, m: at(0) }, { key: bridge, m: at(5) }, { key: wheel, m: at(2, .3), moves: true }, { key: spring, m: at(1), moves: true, turn: 4 }].map(q => ({ mesh: q.key, alpha: 1, tint: null, hot: 0, turn: 0, ...q, ...(o.of === q.key ? o : {}) }));
  const build = items => { for (const _ of r.build(items, cam, 800, 600)); return r.still; }, keys = l => l && [...l].map(i => i.key), all = scene(); assert.equal(r.loose(all, cam, 800, 600), null, 'nothing has been drawn yet'); build(all);
  assert.deepEqual(keys(r.loose(all, cam, 800, 600)), [wheel, spring], 'only moving parts are added'); assert.deepEqual(keys(r.loose(scene({ of: wheel, m: at(2, .9) }), cam, 800, 600)), [wheel, spring]);
  assert.deepEqual(keys(r.loose(scene({ of: bridge, hot: 1 }), cam, 800, 600)), [wheel, spring], 'light on the part under the pointer is added to the finished picture'); drawn.length = 0; build(scene({ of: bridge, hot: 1 })); assert.deepEqual(drawn.map(i => i.hot), [0, 0], 'the picture itself is always drawn without it');
  assert.equal(r.loose(all, { ...cam, eye: [1, 0, 100] }, 800, 600), null, 'the view has turned'); assert.equal(r.loose(all, cam, 801, 600), null, 'another size'); assert.equal(r.loose(all.slice(1), cam, 800, 600), null, 'a part has gone'); assert.equal(r.loose([...all, { ...all[0], key: mesh() }], cam, 800, 600), null, 'a new part'); assert.equal(r.loose(scene({ of: plate, alpha: .5 }), cam, 800, 600), null, 'a part fades'); assert.equal(r.loose(scene({ of: plate, tint: [1, 0, 0, 1] }), cam, 800, 600), null, 'colours');
  r.touch = true; r.flow = 3; build(all);
  assert.ok(r.loose(all, cam, 800, 600));
  r.flow = 0; assert.equal(r.loose(all, cam, 800, 600), null, 'upgrade the cached phone preview at full quality');
  build(all); assert.deepEqual(keys(r.loose(all, cam, 800, 600)), [wheel, spring]);
  const turned = scene({ of: bridge, m: at(5, .1) }); assert.equal(r.loose(turned, cam, 800, 600), null, 'a part at rest has moved'); build(turned); assert.deepEqual(keys(r.loose(scene({ of: bridge, m: at(5, .2) }), cam, 800, 600)), [bridge, wheel, spring], 'from now on it counts as moving');
});

/* a camera in front of a small scene, and parts of all shapes in it */
const CAM = { eye: [0, 0, 100], at: [0, 0, 0], up: [0, 1, 0], fov: .45, near: 10, far: 200, radius: 40, center: [0, 0, 0], depth: 40, unit: 1 };
const thing = k => ({ lo: [-3 - k % 4, -1, -2], hi: [2, 1 + k % 7, 1], c: [0, 0, 0], m: M4.pose(19 * Math.sin(k * 2.1), 12 * Math.cos(k * 1.3), k % 9 - 4, k * .7), alpha: 1, mat: {} });
const spot = (v, p) => { const T = v.VP, w = T[3] * p[0] + T[7] * p[1] + T[11] * p[2] + T[15]; return [(T[0] * p[0] + T[4] * p[1] + T[8] * p[2] + T[12]) / w * .5 + .5, (T[1] * p[0] + T[5] * p[1] + T[9] * p[2] + T[13]) / w * .5 + .5]; };

test('every point of what has moved lies in a part of the picture that is drawn again, and little else does', () => {
  const { NX, NY } = X, r = Object.create(X.Renderer.prototype), v = r.look(CAM, 1.6), tile = (g, [x, y]) => g[Math.min(NY - 1, Math.floor(y * NY)) * NX + Math.min(NX - 1, Math.floor(x * NX))], inside = ([x, y]) => x >= 0 && y >= 0 && x <= 1 && y <= 1; let seen = 0;
  for (let k = 0; k < 60; k++) {
    const g = new Uint8Array(NX * NY), l = [thing(k), thing(k * 7 + 3)].slice(0, 1 + k % 2); for (const it of l) X.mark(g, r.shape(it, v), 0);
    for (const it of l) for (let i = 0; i < 60; i++) { const q = spot(v, M4.apply(it.m, [0, 1, 2].map(c => it.lo[c] + (it.hi[c] - it.lo[c]) * (i < 8 ? i >> c & 1 : Math.abs(Math.sin(i * 12.9 + c * 78.2)))))); if (inside(q)) { seen++; assert.ok(tile(g, q), `part ${k}: a point at ${q} is not drawn again`); } }
    const n = new Uint8Array(NX * NY), into = (b, f) => { const [x0, y0, x1, y1] = [b[0] * NX, b[1] * NY, b[2] * NX, b[3] * NY].map(Math.round); for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) f(y * NX + x); }; for (const b of X.pieces(g)) into(b, i => n[i]++); assert.deepEqual([...n], [...g], 'the pieces cover exactly the marked tiles, each once');
    const c = new Uint8Array(NX * NY), few = X.crop(g); let area = 0; for (const b of few) into(b, i => { c[i] = 1; area++; }); assert.ok(few.length <= 3); g.forEach((m, i) => assert.ok(!m || c[i], 'the few rectangles leave nothing out')); const marked = [...g.keys()].filter(i => g[i]); if (marked.length) { const xs = marked.map(i => i % NX), ys = marked.map(i => Math.floor(i / NX)); assert.ok(area <= (Math.max(...xs) - Math.min(...xs) + 1) * (Math.max(...ys) - Math.min(...ys) + 1), 'together they are not larger than a single one'); } else assert.equal(few.length, 0);
  }
  assert.ok(seen > 2000); assert.equal(X.crop(new Uint8Array(NX * NY)).length, 0, 'nothing has moved'); assert.equal(X.pieces(new Uint8Array(NX * NY)).length, 0);
  /* a part that reaches behind the eye may be anywhere */ const g = new Uint8Array(NX * NY); X.mark(g, r.shape({ ...thing(1), m: M4.tr(0, 0, 95), lo: [-20, -20, -20], hi: [20, 20, 20] }, v), 0); assert.ok(g.every(Boolean));
});

test('the shadow of a part falls into the area that is reserved for it', () => {
  const r = Object.create(X.Renderer.prototype), v = r.look(CAM, 1.6), { NX, NY } = X; let seen = 0;
  for (let k = 0; k < 40; k++) { const it = thing(k), g = new Uint8Array(NX * NY); X.mark(g, r.fall(it, v), 0); for (let i = 0; i < 40; i++) { const p = M4.apply(it.m, [0, 1, 2].map(c => it.lo[c] + (it.hi[c] - it.lo[c]) * Math.abs(Math.sin(i * 7.3 + c * 41.7)))), far = Math.max(0, p.reduce((a, x, c) => a + x * v.L[c], 0) + CAM.depth) * i / 40, q = spot(v, p.map((x, c) => x - v.L[c] * far)); if (q[0] < 0 || q[1] < 0 || q[0] >= 1 || q[1] >= 1) continue; seen++; const [x, y] = [Math.floor(q[0] * NX), Math.floor(q[1] * NY)], at = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => g[(y + b) * NX + x + a]); assert.ok(at, `part ${k}: a shadow at ${q}`); } }
  assert.ok(seen > 600);
});

test('the room of a moving part contains it however it is turned', () => {
  for (let k = 0; k < 30; k++) {
    const pts = Array.from({ length: 40 }, (_, i) => [5 * Math.sin(i * 1.7 + k), 3 * Math.cos(i * 2.9), 2 * Math.sin(i * .37 + k * .1)]), v = new Float32Array(320); pts.forEach((p, i) => v.set(p, i * 8)); const b = X.bounds(v), m = M4.chain(M4.tr(k - 15, 4, -k * .3), M4.rx(k * .21), M4.rz(k * .9)), room = X.girth(m, b.girth, b.lo[2], b.hi[2]), corners = X.sides(room), wide = [];
    for (const p of pts) { const q = M4.apply(m, p); X.OCT.forEach((o, i) => { const d = room[i] - o[0] * q[0] - o[1] * q[1]; assert.ok(d > -1e-3, 'a point sticks out sideways'); wide[i] = Math.min(wide[i] ?? 1e9, d); }); assert.ok(-q[2] <= room[8] + 1e-3 && q[2] <= room[9] + 1e-3, 'a point sticks out above or below'); }
    if (!k) for (const d of wide) assert.ok(d < 1e-3, 'where it is not turned the room fits exactly'); corners.forEach((p, i) => { for (const j of [i, (i + 1) % 8]) near(p[0] * X.OCT[j][0] + p[1] * X.OCT[j][1], room[j], 1e-6, 'a corner lies on both of its sides'); });
  }
});

test('what moves by less than a tenth of a point does not count, and if nothing else has moved the last picture stays', () => {
  const r = Object.create(X.Renderer.prototype), v = r.look(CAM, 1.6), it = thing(5); r.extent(it, v.VP); assert.equal(r.strayed(it.m, it, v, 1000), 0);
  for (const [x, y] of [[.02, 0], [0, .3], [.1, -.2]]) { const now = { ...it, m: M4.mul(M4.tr(x, y, 0), it.m) }, way = r.strayed(it.m, now, v, 1000), a = spot(v, M4.apply(it.m, [0, 0, 0])), b = spot(v, M4.apply(now.m, [0, 0, 0])), real = Math.hypot((b[0] - a[0]) * 1600, (b[1] - a[1]) * 1000); assert.ok(way >= real * .999 && way < real * 1.3, `${way} points instead of ${real}`); }
  const e = page('manual'); let drawn = true; e.R.render = () => drawn; e.frame(1000); assert.ok(e.drawn && !e.idle); drawn = false; e.frame(1016); assert.ok(!e.drawn && e.idle, 'nothing had to be drawn');
});

test('K1: hands and pipes close the hole in the dial, so what is behind it is left out as long as they are there', () => {
  const e = page('k1'), { M, S } = e; assert.equal(M.lids.length, 1); const { at, r, by } = M.lids[0]; for (const id of by) assert.ok(M.by[id], id);
  for (const time of [0, 1234, 5000]) {
    S.osc = time * M.bph / 3600; S.set = time / 700; e.pose(); const faces = by.flatMap(id => { const p = M.by[id], m = p.pose(S); return [...p.geos].flatMap(([, g]) => { const w = []; for (let k = 0; k < g.v.length; k += 8) w.push(M4.apply(m, [g.v[k], g.v[k + 1], g.v[k + 2]])); const o = []; for (let k = 0; k < g.i.length; k += 3) { const f = [w[g.i[k]], w[g.i[k + 1]], w[g.i[k + 2]]]; if (f.some(q => q[2] < at[2]) && Math.min(...f.map(q => q[0])) < 40 && Math.min(...f.map(q => Math.hypot(q[0], q[1]))) < 45) o.push(f); } return o; }); });
    const hit = (o, d) => faces.some(([a, b, c]) => { const u = [0, 1, 2].map(k => b[k] - a[k]), w = [0, 1, 2].map(k => c[k] - a[k]), cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2], h = cross(d, w), det = dot(u, h); if (Math.abs(det) < 1e-12) return false; const s = [0, 1, 2].map(k => o[k] - a[k]), x = dot(s, h) / det; if (x < 0 || x > 1) return false; const q = cross(s, u), y = dot(d, q) / det; return y >= 0 && x + y <= 1 && dot(w, q) / det > 1e-6; });
    for (let i = 0; i < 90; i++) { const a = i * 2.39996, q = r * Math.sqrt((i + .5) / 90), tilt = [.02, .15, .5, 1, 1.35][i % 5] /* exactly along the axis there is the running clearance of the pipes */, b = i * 1.1; assert.ok(hit([at[0] + q * Math.cos(a), at[1] + q * Math.sin(a), at[2]], [Math.sin(tilt) * Math.cos(b), Math.sin(tilt) * Math.sin(b), -Math.cos(tilt)]), `light gets through at ${q.toFixed(2)}, tilted by ${tilt}`); }
  }
  const all = a => { for (const p of M.parts) e.alpha.set(p, a); }; all(1); e.frame(1000); assert.equal(e.R.lids.length, 1); e.alpha.set(M.by.hourhand, .5); e.frame(1016); assert.equal(e.R.lids.length, 0, 'a hand fades'); all(1); e.explode = e.explodeGoal = .3; e.frame(1032); assert.equal(e.R.lids.length, 0, 'the clock is taken apart'); e.explode = e.explodeGoal = 0; e.frame(1048); assert.equal(e.R.lids.length, 1);
});

test('the dial and the movement of a clock each keep their own quality', () => {
  const e = clock('k1'), home = X.MODELS.k1.home.dist, at = (yaw, pitch = 0, dist = home, layers = {}) => { e.cam = { g: { yaw, pitch, dist } }; e.layers = layers; return X.flowId(); }; X.use(e); assert.match(at(Math.PI), /^k1\/dial/); assert.match(at(Math.PI, .9), /^k1\/dial/); assert.doesNotMatch(at(.3, .4), /dial/); assert.doesNotMatch(at(Math.PI / 2), /dial/, 'seen from the side both can be seen');
  /* from close up the same wheels take several times as long, and without the dial there is more to be drawn */
  assert.equal(at(Math.PI, 0, home * 1.05), at(Math.PI)); const steps = [1, .7, .5, .35, .25].map(k => at(Math.PI, 0, home * k)); assert.equal(new Set(steps).size, steps.length, 'every step of the zoom is a view of its own'); assert.notEqual(at(Math.PI, 0, home, { dial: 'hide' }), at(Math.PI, 0, home, { dial: 'show' })); assert.equal(at(Math.PI, 0, home, { dial: 'show' }), at(Math.PI));
});

test('a view that is new begins like the one with the nearest zoom', () => {
  const p = new X.Pace(X.FLOWS.map(l => l.cost), 2, X.SHARP), at = id => { p.start(id); return p.level; }; p.known = { 'k1/back/z0': { level: 1 }, 'k1/back/z4': { level: 4 }, 'k1/dial/z3': { level: 0 }, 'alarm/back/z1': { level: 6 } };
  assert.equal(at('k1/back/z3'), 4); assert.equal(at('k1/back/z7'), 4); assert.equal(at('k1/back/z1'), 1); assert.equal(at('k1/back/z-2'), 1); assert.equal(at('k1/back/z2'), 1, 'between two of them the finer one'); assert.equal(at('k1/side/z4'), 0, 'seen from another side: the finest of this clock');
});

test('after zooming in and out the picture is soon as fine as before, however often it is repeated', () => {
  /* ms that a weak graphics card needs for one picture on every level, measured with the K1 from behind without its dial: [from afar, from close up] */
  const still = [[31, 19, 16, 14, 11, 7, 5, 3], [64, 44, 38, 25, 20, 13, 9, 6]], whole = [[60, 56, 41, 35, 24, 16, 10, 6], [100, 61, 51, 46, 27, 17, 11, 6]];
  /* `play`: with some speeds two neighbouring levels are equally good */
  for (const [slow, play] of [[1, 0], [1.1, 1], [1.25, 1], [1.35, 1], [1.5, 0], [1.75, 1], [2, 1], [2.2, 0]]) {
    let seed = 7; const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647, g = { yaw: 0, pitch: .07, dist: 200 }, a = { modelId: 'k1', layers: { dial: 'hide' }, aspectFit: 1, cam: { g }, R: {}, flow: new X.Pace(X.FLOWS.map(l => l.cost), 2, X.SHARP), pace: new X.Pace(X.LEVELS.map(l => l.cost)) }; a.pace.start('k1'); X.use(a); X.tune(true);
    /* how long (s) every level was seen, and how often it changed */
    const go = (seconds, to) => {
      const from = g.dist, seen = new Array(X.FLOWS.length).fill(0); let changes = 0; for (let t = 0, n = 0; t < seconds * 1e3; n++) {
        if (to) { g.dist = from * (to / from) ** Math.min(1, t / seconds / 1e3); X.tune(); } const p = to ? a.pace : a.flow, close = Math.min(1, Math.max(0, Math.log(200 / g.dist) / Math.log(200 / 44))), [x, y] = (to ? whole : still).map(l => l[p.level]), work = slow * (x + (y - x) * close) * (.95 + .1 * chance());
        const ms = Math.max(1, Math.ceil(work / 16.7 - .05)) * 16.7 * (n % 50 === 20 ? 4 : 1); t += ms; seen[p.level] += ms / 1e3; if (p.feed(ms, work)) changes++; a.R.flow = a.flow.level; a.R.level = a.pace.level;
      }
      if (to) g.dist = to; return { seen, changes, usual: seen.indexOf(Math.max(...seen)) };
    };
    const far = go(24).usual; let near1; for (let k = 0; k < 6; k++) for (const [to, was] of [[44, near1], [200, far]]) {
      go(1, to); assert.equal(a.pace.id.split('/').pop(), a.flow.id.split('/').pop(), 'the quality while it is being moved belongs to the zoom as well'); const { seen, changes, usual } = go(8), coarser = seen.slice((was ?? usual) + 1 + play).reduce((s, x) => s + x, 0), where = `${slow} times slower, zoom ${k + 1} to ${to}: `; if (to === 44) near1 ??= usual;
      if (k) assert.ok(coarser < 2.5, `${where}coarser than level ${was} for ${coarser} of 8 s`); if (k > 1 && !play) assert.ok(changes < 2, `${where}${changes} changes although everything is known by now`);
    }
  }
});

test('a coarse picture is kept only as long as it really is faster', () => {
  /* fixed: ms that every picture takes, full: ms that shrink with the level, card: whether it is the graphics card that takes them */
  for (const [list, soft, sharp] of [[X.LEVELS, 0, X.LEVELS.length - 1], [X.FLOWS, 2, X.SHARP]]) for (const card of [true, false]) for (const [fixed, full] of [[28, 4], [26, 30], [24, 12], [16, 16], [60, 20], [4, 60], [4, 25], [2, 14], [0, 300]]) {
    const c = list.map(l => l.cost), last = c.length - 1, time = l => Math.max(16.7, fixed + full * c[l]), what = `${list === X.FLOWS ? 'standing' : 'turning'}, ${fixed} + ${full} ms${card ? '' : ' of the processor'}: `;
    let clear; const settle = first => {
      const p = new X.Pace(c, soft, sharp), seen = new Array(c.length).fill(0); let seed = 7; const chance = () => (seed = seed * 16807 % 2147483647) / 2147483647; p.start('k1/z0', first); clear = null;
      for (let t = 0; t < 60000;) { if (p.level <= X.SHARP) clear ??= t / 1e3; const work = (fixed + full * c[p.level]) * (.95 + .1 * chance()), ms = Math.max(16.7, work); t += ms; if (t > 25000) seen[p.level] += ms; p.feed(ms, card ? work : 5); } assert.ok(Math.max(...seen) > 27000, what + 'it settles'); return seen.indexOf(Math.max(...seen));
    }, l = settle(0), m = settle(last);
    assert.ok(l === last || time(l) < 30 || time(l) < 1.5 * time(last), what + `level ${l}, although a simpler picture is much faster`); if (l) assert.ok(time(l - 1) > 1.04 * time(last) && time(l - 1) > 21, what + `level ${l}, although the next finer picture takes hardly longer`);
    /* from the coarsest level it gets back to nearly the same */
    if (!card) assert.ok(Math.abs(l - m) <= 3, what + `${l} from above, ${m} from below`); if (list === X.FLOWS && time(X.SHARP) < 30) { assert.ok(m <= X.SHARP, what + 'the standing view gets its full sharpness back, level ' + m); if (time(last) > 21) assert.ok(clear < 3, what + `it is sharp after ${clear} s`); }
  }
});

test('if there is less to draw after the view has moved, finer pictures are tried at once and not only after the usual wait', () => {
  const costs = X.FLOWS.map(l => l.cost); for (const moved of [true, false]) {
    const p = new X.Pace(costs, 2, X.SHARP); p.start('k1/back/z0', 0); const go = (seconds, full) => { let t = 0, when = null; while (t < seconds * 1e3) { const work = full * costs[p.level], ms = Math.max(16.7, work), was = p.level; t += ms; if (p.feed(ms, work) && p.level < was) when ??= t / 1e3; } return when; };
    go(90, 70); const level = p.level; assert.ok(level > 0); p.stirred = moved; const when = go(2.5, 14); if (moved) assert.ok(when !== null && when < 2 && p.level < level, `finer after ${when} s: ${level} -> ${p.level}`); else assert.equal(when, null, 'as long as nothing has moved the longer wait counts');
  }
});

test('a clock that runs too slowly first loses only sharpness of what moves', () => {
  const costs = X.FLOWS.map(l => l.cost); assert.ok(X.SHARP >= 3 && X.FLOWS.every((l, i) => (l.out === 1) === (i <= X.SHARP)), 'the finer half of the levels draws the whole picture in full resolution');
  for (const full of [40, 75, 130, 400]) { const p = new X.Pace(costs, 2, X.SHARP), at = [0]; p.start('k1'); for (let t = 0; t < 60000;) { const ms = Math.max(16.7, full * costs[p.level]); t += ms; if (p.feed(ms)) at.push(p.level); } const below = at.findIndex(l => l > X.SHARP); if (below >= 0) assert.equal(at[below - 1], X.SHARP, `${at}: the last sharp level is tried before the first blurred one`); assert.ok(full > 80 || Math.max(...at) <= X.SHARP, `${full} ms: ${at}`); assert.ok(full < 300 || at.at(-1) === costs.length - 1, `${full} ms: ${at}`); }
});

test('the unfinished picture of the parts at rest is not painted over', () => {
  const r = Object.create(X.Renderer.prototype), done = () => {}, seen = []; Object.assign(r, { w: 800, h: 600, size: {}, tex: {}, room: k => [800 * k, 600 * k], shadow: done, outline: done, postInit: done, occlusion: done, glow: done, join: done, layers: function* (items, v, w, h, o) { seen.push(o); } });
  const cam = { eye: [0, 0, 100], at: [0, 0, 0], up: [0, 1, 0], fov: .45, near: 10, far: 200, radius: 40, center: [0, 0, 0], depth: 40, unit: 1 }, look = () => { seen.length = 0; r.whole([], cam, {}); return seen[0]; };
  X.LEVELS.forEach((l, level) => { if (!l.fine) return; Object.assign(r, { level, flow: 0, job: null }); const free = look(); r.job = {}; const o = look(), rest = 'X'; assert.notEqual(o.ms, rest, 'while the parts at rest are being drawn their buffers are left alone'); if (free.ms === rest) assert.ok(o.samples < 2, 'and no second set of them is needed'); });
});

test('shadows get simpler only together with the rest of the picture', () => {
  for (const list of [X.LEVELS, X.FLOWS]) for (const k of ['still', 'shadow', 'taps', 'edge']) list.forEach((l, i) => assert.ok(!i || (l[k] || 0) <= (list[i - 1][k] || 0), `${k} on level ${i}`));
  for (const l of X.FLOWS) assert.ok(l.still >= l.shadow && l.edge >= 4 && l.taps >= 1, 'the map of the parts at rest is drawn once, so it can afford to be the finer one');
  /* 1 measurement leaves steps on the edges of shadows, from 4 on they are smoothed; from 8 on they have a grain that would stand still while the picture turns */
  X.LEVELS.slice(0, 6).forEach((l, i) => assert.ok(l.taps >= (i < 4 ? 5 : 4) && l.taps < 8, `shadows while the clock is turned, level ${i}`)); X.FLOWS.slice(0, 4).forEach((l, i) => assert.ok(l.taps >= 4 && l.taps < 8 && l.edge > 4, `shadows of moving parts, level ${i}`));
  const made = [], r = Object.create(X.Renderer.prototype), gl = new Proxy({}, { get: () => () => {} }); Object.assign(r, { gl, big: 2048, fbo: {}, top: {}, casts: {}, shadowInit: (name, n) => made.push([name, n]), fresh() {}, shapes() {} });
  for (const n of [4096, 1024]) r.shadow('shS', n, [], { LVP: M4.id(), L: [0, 0, 1], cam: { radius: 1 } }); assert.deepEqual(made, [['shS', 2048], ['shS', 1024]], 'a graphics card gets no larger map than it can hold');
});

test('the part nearest to the lamp is found, no shadow edge is wider than the highest part asks for', () => {
  const r = Object.create(X.Renderer.prototype), T = M4.mul(M4.ortho(60, 60, 10, 300), M4.look([60, 90, 130], [0, 0, 0], [0, 1, 0]));
  const items = Array.from({ length: 12 }, (_, i) => ({ m: M4.pose(9 * Math.sin(i * 2.1), 7 * Math.cos(i * 1.3), i * 1.7 - 8, i * .7), lo: [-3 - i % 4, -2, -1 - i % 3], hi: [2, 4 + i % 5, 1.5], alpha: 1 }));
  const deep = i => { let d = 1; for (let c = 0; c < 8; c++) { const p = [0, 1, 2].map(k => (c >> k & 1 ? i.hi : i.lo)[k]), w = [0, 1, 2].map(k => i.m[k] * p[0] + i.m[4 + k] * p[1] + i.m[8 + k] * p[2] + i.m[12 + k]); d = Math.min(d, (T[2] * w[0] + T[6] * w[1] + T[10] * w[2] + T[14]) * .5 + .5); } return d; };
  const near = Math.min(...items.map(deep)); assert.ok(near > 0 && near < 1); assert.ok(Math.abs(r.height(items, T) - near) < 1e-6);
  const first = items.reduce((a, b) => deep(a) < deep(b) ? a : b), rest = items.filter(i => i !== first); assert.ok(r.height([...rest, { ...first, alpha: .5 }], T) > near, 'see-through parts cast no shadow'); assert.equal(r.height(rest, T), r.height([...rest, { ...first, alpha: .5 }], T));
  assert.equal(r.height([], T), 1, 'nothing casts a shadow'); assert.equal(r.height([{ m: first.m, alpha: 1 }], T), 0, 'a part of unknown size may be anywhere');
});

/* a stand-in for the graphics interface: every number is 1, `on`: what is to be watched */
const card = (on = {}) => new Proxy(on, { get: (t, k) => k in t ? t[k] : /^[A-Z][A-Z0-9_]+$/.test(String(k)) ? 1 : () => {} });

test('short indices save room without using the primitive restart value or shifting a range', () => {
  const draws = [], indices = [], gl = card({ ELEMENT_ARRAY_BUFFER: 2, UNSIGNED_SHORT: 3, UNSIGNED_INT: 4,
    bufferData: (k, a) => { if (k === 2) indices.push(a); }, drawElements: (mode, ...rest) => draws.push(rest) });
  const r = Object.assign(Object.create(X.Renderer.prototype), { gl });
  for (const n of [65535, 65536]) {
    const m = r.upload(new Float32Array(8 * n), [0, 1, 2, 1, 2, n - 1]);
    r.faces(m); r.faces({ ...m, ranges: [[3, 3]] });
    assert.equal(indices.at(-1)[5], n - 1);
  }
  assert.deepEqual(indices.map(i => i.BYTES_PER_ELEMENT), [2, 4]);
  assert.deepEqual(draws, [[6, 3, 0], [3, 3, 6], [6, 4, 0], [3, 4, 12]]);
});

test('render sizes respect device limits and multisampling uses a common format', () => {
  const allocations = [], gl = card({
    RGBA8: 8, RGBA16F: 16, R8: 1, R16F: 17, DEPTH_COMPONENT24: 24,
    getInternalformatParameter: (_, format) => ({ 1: [2], 8: [4, 2], 16: [4], 24: [4, 2] })[format],
    MAX_VIEWPORT_DIMS: 11, MAX_RENDERBUFFER_SIZE: 12, getParameter: k => k === 11 ? [8192, 4096] : k === 12 ? 2048 : 8192,
    getExtension: k => k === 'EXT_color_buffer_float', createFramebuffer: () => ({}),
    checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE,
    renderbufferStorageMultisample(_, n, format, w) { if (w !== 4) allocations.push([n, format]); }
  });
  const canvas = { getContext: () => gl, clientWidth: 3840, clientHeight: 2160 };
  class Display extends X.Renderer { envInit() {} }
  const r = new Display(canvas);
  assert.deepEqual([...r.room(1)], [2048, 1152]);
  assert.equal(r.layerFormat().mask, 'RGBA8', 'preserve HDR and 4x MSAA when R8 only supports 2x');
  assert.equal(r.samples('test', 64, 64, 4, { key: true }).n, 4);
  assert.deepEqual(allocations.splice(0), [[4, 16], [4, 8], [4, 24]]);
  assert.equal(r.samples('test', 64, 64, 4, { key: true, hdr: false }).n, 4);
  assert.deepEqual(allocations.splice(0), [[4, 8], [4, 8], [4, 24]]);
  gl.checkFramebufferStatus = () => allocations.at(-1)[0] === 4 ? 0 : gl.FRAMEBUFFER_COMPLETE;
  assert.equal(r.samples('retry', 64, 64, 4, { hdr: false }).n, 2, 'retry a lower supported sample count at full size');
  gl.checkFramebufferStatus = () => 0;
  assert.equal(r.samples('incomplete', 64, 64, 4), null, 'driver rejects a combination it advertises');
  gl.checkFramebufferStatus = () => gl.FRAMEBUFFER_COMPLETE;
  assert.equal(r.samples('incomplete', 64, 64, 4), null, 'no repeat allocation every frame');
  assert.ok(r.samples('incomplete', 128, 128, 4), 'retry on resize');
  const old = scope.window.devicePixelRatio;
  try {
    scope.window.devicePixelRatio = 2.625; r.touch = true;
    assert.equal(r.samples('touch', 320, 320, 4), null, 'no forced 4x MSAA at high pixel density');
    Object.assign(canvas, { clientWidth: 400, clientHeight: 456 });
    assert.deepEqual([...r.room(1)], [800, 912], 'automatic starts with a bounded pixel density');
    r.auto = true;
    assert.equal(r.samples('touch', 320, 320, 4).n, 4, 'automatic can reach full MSAA');
    r.auto = false;
    r.detail = true;
    assert.deepEqual([...r.room(1)], [1050, 1197], 'detail uses all native pixels');
    canvas.clientHeight = 1200;
    assert.equal(r.room(1)[1], 2048, 'detail still respects the hardware limit');
    assert.ok(r.samples('touch', 320, 320, 4), 'detail explicitly restores the highest sample count');
  } finally { scope.window.devicePixelRatio = old; }
});

test('capability checks reject incompatible attachments without drawing a test frame', () => {
  const buffers = new Set(), textures = new Set();
  let slots, mrt = false, half = true, depth = true;
  const gl = card({
    RGBA8: 8, RGBA16F: 16, R8: 1, RG16F: 2, DEPTH_COMPONENT24: 24,
    getParameter: () => 16, getExtension: () => true,
    createFramebuffer() { slots = []; const f = {}; buffers.add(f); return f; },
    createTexture() { const t = {}; textures.add(t); return t; },
    deleteTexture: t => textures.delete(t), deleteFramebuffer: f => buffers.delete(f),
    texStorage2D(_, levels, format) { slots.push(format); },
    checkFramebufferStatus() {
      if (slots.length > 2 && !mrt || slots.includes(16) && !half || !depth && slots[0] === 24) return 0;
      return gl.FRAMEBUFFER_COMPLETE;
    },
    drawArrays: () => assert.fail('visible probe'), readPixels: () => assert.fail('readback')
  });
  const a = X.capabilities(gl);
  assert.ok(a.hdr && a.post && a.depth && a.layers);
  assert.ok(a.formats.RGBA16F.routes[0].separate, 'use a second pass instead of losing layers');
  assert.equal(a.probes.find(p => p.name === 'RGBA16F + R8 + D24').error, '0x0');
  mrt = true; half = false;
  const b = X.capabilities(gl);
  assert.ok(!b.hdr && b.layers && b.post, 'ordinary colour still supports the layered renderer');
  assert.equal(b.formats.RGBA8.routes[0].mask, 'R8');
  depth = false;
  const c = X.capabilities(gl);
  assert.ok(!c.depth && !c.layers && c.post, 'losing the shadow map does not cost the colour pass');
  assert.equal(buffers.size + textures.size, 0);
});

test('framebuffer selection checks mixed MSAA, prefers compact masks and can reuse the colour buffer', () => {
  const buffers = new Set(), parts = new Set(), calls = [];
  let slots, count, units = 16, outputs = 2, fail = true;
  const gl = card({
    RGBA8: 8, RGBA16F: 16, R8: 1, R16F: 2, DEPTH_COMPONENT24: 24, MAX_TEXTURE_IMAGE_UNITS: 45,
    FRAMEBUFFER_UNSUPPORTED: 99, FRAMEBUFFER_COMPLETE: 100,
    getParameter: k => k === 45 ? units : outputs, getExtension: () => true,
    getInternalformatParameter: () => [4, 2],
    createFramebuffer() { slots = []; count = 0; const f = {}; buffers.add(f); return f; },
    createTexture() { const t = {}; parts.add(t); return t; },
    createRenderbuffer() { const b = {}; parts.add(b); return b; },
    deleteTexture: t => parts.delete(t), deleteRenderbuffer: b => parts.delete(b), deleteFramebuffer: f => buffers.delete(f),
    texStorage2D(_, levels, format) { slots.push(format); },
    renderbufferStorageMultisample(_, n, format) { count = n; slots.push(format); },
    checkFramebufferStatus() {
      if (slots.length === 3) {
        calls.push(slots.slice());
        if (fail && slots[1] !== 16 && (slots[1] !== 1 || count === 4)) return gl.FRAMEBUFFER_UNSUPPORTED;
      }
      return gl.FRAMEBUFFER_COMPLETE;
    }
  });
  const r = Object.assign(Object.create(X.Renderer.prototype), { hdr: true, caps: X.capabilities(gl), rejected: new Map() });
  assert.equal(r.layerFormat().mask, 'RGBA16F', 'a same-format pair supports full quality');
  const first = r.caps.probes.find(p => p.name === 'RGBA16F + R8 + D24');
  assert.deepEqual([...first.samples], [2]);
  assert.deepEqual([...first.failed], ['4× UNSUPPORTED']);
  r.rejected.set(r.layerFormat().name, 'UNSUPPORTED');
  assert.ok(r.layerFormat().separate, 'use a separate pass at 4x if the full-size pair fails');
  r.rejected.clear(); fail = false; r.caps = X.capabilities(gl);
  assert.equal(r.layerFormat().mask, 'R8', 'prefer less memory at equal quality');
  outputs = 1; calls.length = 0; r.caps = X.capabilities(gl);
  assert.ok(r.caps.layers && r.layerFormat().separate);
  assert.equal(calls.length, 0, 'never probe an output beyond the hardware limit');
  outputs = 8; units = 13;
  assert.ok(X.capabilities(gl).layers, '13 fragment texture units suffice on the Pixel');
  units = 12;
  assert.ok(!X.capabilities(gl).layers, 'below the limit use the single-image renderer');
  assert.equal(parts.size + buffers.size, 0, 'release all probes, including failed MSAA targets');
});

test('the two composite shaders share 13 texture units including highlights and transparent parts', () => {
  const calls = new Map(), textures = [], names = [...X.OUT_SAMPLERS];
  assert.equal(names.length, 13);
  const gl = card({ uniform1i: (name, unit) => calls.set(name, unit) });
  const u = Object.fromEntries(names.map(name => [name, name]));
  const tex = new Proxy({}, { get: (_, k) => k });
  const r = Object.assign(Object.create(X.Renderer.prototype), {
    gl, tex, white: 'white', P: { out: { u }, outSoft: { u } }, faults: new Map(), w: 240, h: 320, size: { shM: 1024 },
    full: (program, to, w, h, set) => set(program.u), bind: (i, t) => { textures[i] = t; }
  });
  const v = { VP: M4.id(), LVP: M4.id(), P: M4.id(), bias: () => .01, cam: { aoRadius: 2 } };
  for (const half of [false, true]) {
    const source = X.FS_OUT(half);
    const uniforms = [...source.matchAll(/uniform (?:highp )?sampler2D(?:Shadow)? ([\w,]+);/g)].flatMap(m => m[1].split(','));
    assert.deepEqual(uniforms.sort(), names.slice().sort(), 'only one shadow sampler is declared');
    assert.equal(source.includes('uniform sampler2DShadow uShadow'), !half);
    const c = { v, base: 'S', post: 's', cast: true, half, sel: true, lit: true, thin: 1, veil: true, move: [1, 1] };
    r.join(null, {}, c);
    assert.deepEqual([...calls.keys()], names);
    assert.deepEqual([...calls.values()], names.map((_, i) => i));
    assert.deepEqual(textures, ['S', 'sao', 'su0', 'mask', 'SKey', 'M', 'G', 'H', 'L', half ? 'dim' : 'shM', 'SZ', 'MZ', 'GZ']);
    calls.clear(); r.join(null, {}, { ...c, lit: false });
    assert.equal(calls.size, 0, 'each program assigns sampler uniforms only once');
    assert.equal(textures[names.indexOf('uL')], 'white', 'unused highlight is replaced');
  }
});

test('a separate mask pass preserves depth and resolves colour before reusing its MSAA storage', () => {
  for (const msaa of [false, true]) {
    const log = [], item = { mesh: { count: 3 }, at: [0, 0, 1, 1] };
    let to, write = true;
    const gl = card({
      COLOR_ATTACHMENT0: 10, COLOR_BUFFER_BIT: 4, DEPTH_BUFFER_BIT: 8,
      bindFramebuffer(_, f) { to = f; }, drawBuffers(slots) { assert.deepEqual([...slots], [10]); },
      depthMask(on) { write = on; }, clear(bit) { if (to === 'mask' || log.length) assert.equal(bit, 4); }
    });
    const r = Object.assign(Object.create(X.Renderer.prototype), {
      gl, quota: Infinity, fbo: { S: 'colour', SKey: 'mask' }, tex: {}, layerFormat: () => ({ separate: true }),
      samples: () => msaa ? { f: 'samples' } : null,
      sorted: () => ({ solid: [item], thin: [], mist: [], decal: [] }), surface() {}, fresh() {}, around() {},
      shade(v, o) { this.mask = !!o.maskOnly; }, part() { log.push([to, this.mask, write]); },
      take(from, dest, w, h, bit) { if (bit === 4) log.push(dest); }
    });
    for (const _ of r.layers([], {}, 32, 16, { to: 'S', key: true, split: true }));
    assert.deepEqual(log, msaa ? [['samples', false, true], 'colour', ['samples', true, false], 'mask']
      : [['colour', false, true], ['mask', true, false]]);
    assert.ok(write, 'restore depth writes');
  }
  for (const shader of [X.FS_MAIN(false, undefined, false, 'mask'), X.FS_RING('ring', 'mask')]) {
    assert.doesNotMatch(shader, /location=1/);
    assert.match(shader, /o=oK;/);
  }
});

test('compatibility keeps the full material and isolates only the failed effect', () => {
  const r = Object.assign(Object.create(X.Renderer.prototype), { level: 0, big: 8192, faults: new Map(), checked: new Set(), hdr: true });
  const full = r.directOptions();
  assert.ok(full.metal && full.shadow && full.hdr && full.bloom && full.ao && full.msaa);
  assert.match(X.FS_MAIN(false, undefined, false, 'polished'), /env\(R,rough\)/);
  assert.doesNotMatch(X.FS_MAIN(false, undefined, false, 'polished'), /location=1/);
  assert.doesNotMatch(X.FS_MAIN(false, undefined, false, 'unshadowed'), /texture\(uSh,/);
  const failed = { ...full, motion: true };
  assert.ok(r.isolate(failed));
  const tried = [];
  while (r.trial) {
    const key = r.trial.next;
    assert.ok(!tried.includes(key), 'each effect is tried once'); tried.push(key);
    if (key === 'motion') assert.ok(!r.noBlur); else assert.ok(r.directOptions()[key]);
    r.isolate(key === 'ao' ? failed : null);
  }
  assert.deepEqual(tried, ['metal', 'shadow', 'staticMap', 'post', 'hdr', 'ao', 'bloom', 'msaa', 'motion', 'ringLight']);
  assert.deepEqual([...r.faults], [['ao', 'blank']]); assert.equal(r.noBlur, false);
  assert.deepEqual({ ...r.directOptions() }, { ...full, ao: false });
  r.block('staticMap', 'incomplete');
  assert.ok(!r.directOptions().staticMap && r.directOptions().shadow, 'losing the fine shadow map keeps normal cast shadows');
  r.block('post', 'incomplete');
  const cheap = r.directOptions();
  assert.ok(cheap.shadow && cheap.metal && !cheap.post && !cheap.ao && !cheap.hdr && !cheap.msaa);
  r.block('shadow', 'incomplete');
  assert.ok(r.directOptions().metal && !r.directOptions().shadow);
  r.basic = true; assert.ok(!r.directOptions().metal);
});

test('the 120 Hz target needs sustained fast callbacks and returns to 60 on sustained load', () => {
  const c = new X.Cadence();
  let t = 0; c.tick(t);
  const run = (n, hz) => { for (let i = 0; i < n; i++) c.tick(t += 1000 / hz); };
  run(90, 60); assert.equal(c.target, 60);
  run(30, 120); assert.equal(c.target, 60, 'brief gesture');
  run(155, 120); assert.equal(c.target, 120); assert.equal(c.hz, 120);
  near(c.budget, 1000 / 120, .001);
  run(30, 60); assert.equal(c.target, 120, 'no flapping');
  run(110, 50); assert.equal(c.target, 60);
  run(180, 120); assert.equal(c.target, 120);
  for (let i = 0; i < 215; i++) c.tick(t += 1000 / 120, 15);
  assert.equal(c.target, 60, 'GPU does not finish 120 pictures per second even though the browser offers them');
  run(180, 120); assert.equal(c.target, 120);
  c.tick(t + 10000); assert.equal(c.target, 60); assert.equal(c.hz, null, 'background tab');
  const p = new X.Pace([1, .7, .4]);
  for (let i = 0; i < 45; i++) p.feed(16, 15, 1, 60);
  assert.equal(p.level, 0);
  for (let i = 0; i < 45; i++) p.feed(16, 15, 1, 120);
  assert.ok(p.level > 0, 'a smoothness budget at 120 Hz leaves less time per frame');
});

test('queue skips are reported separately from browser callbacks and cleared on resume', () => {
  const c = new X.Cadence();
  c.tick(0);
  for (let i = 1; i <= 50; i++) { if (i % 5) c.missed++; c.tick(i * 10); }
  assert.equal(c.hz, 100); assert.equal(c.skipped, 80);
  for (let i = 51; i <= 100; i++) c.tick(i * 10);
  assert.equal(c.skipped, 0);
  c.tick(2000); assert.equal(c.skipped, null);
});

test('changing renderer releases pending visibility queries and the previous GPU timings', () => {
  const deleted = [];
  const r = Object.assign(Object.create(X.Renderer.prototype), {
    gl: card({ deleteQuery: q => deleted.push(q) }), asked: [{ q: 'a' }, { q: 'b' }], query: 'timer',
    tex: {}, fbo: {}, reads: {}, ms: {}, checked: new Set(), faults: new Map(),
    queue: 85, spent: 95, asking: true, busy: true
  });
  r.resetTargets(); r.resetTargets();
  assert.deepEqual(deleted, ['a', 'b', 'timer']);
  assert.ok(!r.busy && !r.asking && !r.queue && !r.spent && !r.asked.length);
});

test('shaders are linked before checking status and temporary objects are released on either outcome', () => {
  for (const ok of [true, false]) {
    const log = [];
    const gl = card({
      VERTEX_SHADER: 2, FRAGMENT_SHADER: 3, LINK_STATUS: 4, ACTIVE_UNIFORMS: 5,
      createShader: type => type, compileShader: type => log.push('compile' + type),
      getShaderParameter: () => assert.fail('would block before the second stage is compiled'),
      getShaderInfoLog: () => 'compiler log', getProgramInfoLog: () => 'link log',
      isContextLost: () => false, linkProgram: () => log.push('link'),
      getProgramParameter: (p, key) => key === 4 ? ok : 0,
      detachShader: (_, type) => log.push('detach' + type), deleteShader: type => log.push('delete' + type),
      deleteProgram: () => log.push('discard')
    });
    const r = Object.assign(Object.create(X.Renderer.prototype), { gl }), pending = r.link('vertex', 'fragment');
    if (ok) r.prog(pending);
    else assert.throws(() => r.prog(pending), /link log\ncompiler log/);
    assert.deepEqual(log, ['compile2', 'compile3', 'link', 'detach2', 'delete2', 'detach3', 'delete3', ...(ok ? [] : ['discard'])]);
  }
});

test('GPU timers never wait for the GPU and discard disjoint and shader compilation samples', () => {
  let ready = false, disjoint = false, calls = [], fail = false;
  const gl = card({ QUERY_RESULT_AVAILABLE: 5, getParameter: () => disjoint, createQuery: () => ({}),
    beginQuery: () => calls.push('begin'), endQuery: () => calls.push('end'), deleteQuery: () => calls.push('delete'),
    getQueryParameter(q, k) { if (k === 5) return ready; assert.ok(ready && !disjoint); return 5750000; }
  });
  const r = Object.assign(Object.create(X.Renderer.prototype), { gl, frames: 12, newest: -10, clock() {}, timer: { TIME_ELAPSED_EXT: 1 },
    picture() { if (fail) { this.newest = this.frames; throw new Error('shader'); } return true; } });
  assert.ok(r.render()); r.pollTimer(); assert.ok(r.render());
  assert.deepEqual(calls, ['begin', 'end']); assert.equal(r.gpu, undefined);
  ready = true; r.pollTimer(); assert.equal(r.gpu, 5.75);
  disjoint = true; r.render(); r.pollTimer(); assert.equal(r.gpu, null);
  fail = true; assert.throws(() => r.render(), /shader/);
  assert.deepEqual(calls, ['begin', 'end', 'delete', 'begin', 'end', 'delete', 'begin', 'end', 'delete']);
});

test('a phone checks the final picture once per rendering path without waiting for the GPU', () => {
  let ready = false, black = false, freed = 0;
  const reads = [], gl = card({
    createBuffer: () => ({}), deleteBuffer: () => freed++, fenceSync: () => ({}),
    getSyncParameter: () => ready ? gl.SIGNALED : 0, isContextLost: () => false,
    readPixels: (x, y, w, h) => reads.push([x, y, w, h]),
    getBufferSubData: (_, offset, px) => {
      for (let i = 3; i < px.length; i += 4) px[i] = 255;
      if (!black) px[0] = 85;
    }
  });
  const r = Object.assign(Object.create(X.Renderer.prototype), { gl, reads: {}, checked: new Set(), w: 824, h: 820, state: 'whole' });
  assert.equal(r.missingPicture(true), false, 'no read on desktop');
  r.touch = true;
  assert.equal(r.missingPicture(false), false, 'nothing drawn yet');
  assert.equal(reads.length, 0);
  assert.equal(r.missingPicture(true), false);
  assert.equal(r.missingPicture(true), false, 'pending');
  assert.equal(freed, 0);
  ready = true;
  assert.equal(r.missingPicture(true), false);
  assert.equal(r.missingPicture(true), false, 'already checked');
  assert.deepEqual(reads, [[0, 410, 824, 1]]);
  r.state = 'layers'; black = true;
  assert.equal(r.missingPicture(true), false);
  assert.equal(r.missingPicture(false), true, 'black RGB triggers recovery even with opaque alpha and a paused clock');
  assert.equal(freed, 2);
  r.direct = true;
  assert.equal(r.missingPicture(true), false);
  assert.equal(reads.length, 2);
  r.directBlur = true;
  assert.equal(r.missingPicture(true), false);
  assert.equal(r.missingPicture(false), true, 'check the direct blur shader separately');
  r.noBlur = true;
  assert.equal(r.missingPicture(true), false);
  assert.equal(reads.length, 3);
});

test('compatibility mode blurs fast parts without offscreen shading and stops sharply', () => {
  for (const id of IDS) {
    const e = loaded(id);
    e.R.direct = true;
    e.R.bake = () => assert.fail('direct rendering must not precompute HDR textures');
    for (const speed of [60, 3600]) {
      e.speed = speed;
      const items = watch(e, .1).at(-1);
      assert.ok(items.some(i => i.veil), id + ' rotating parts at ' + speed);
      assert.ok(items.some(i => i.copies), id + ' swinging parts at ' + speed);
    }
    assert.ok(e.S.clockT > 300);
    e.paused = true;
    assert.ok(e.items(1 / 60).every(i => !i.copies && !i.veil), id + ' paused');
    e.paused = false; e.R.noBlur = true;
    const sharp = watch(e, .05).at(-1);
    assert.equal(e.seen, e.S);
    assert.ok(sharp.every(i => i.mesh && i.m && !i.veil && !i.copies), id + ' shader fallback');
  }
});

test('a veil never reads a render target left bound by the previous pass', () => {
  const bound = [], r = Object.assign(Object.create(X.Renderer.prototype), {
    gl: card(), white: 'empty', eyed: () => [0, 0, 1], bind: (unit, tex) => bound.push([unit, tex])
  });
  for (const known of ['map', null]) r.ringed({ uKnown: 1 }, { m: M4.id(), veil: { known } });
  assert.deepEqual(bound, [[7, 'map'], [7, 'empty']]);
});

test('a fast graphics program for one kind of surface is made on the side and used only when it is ready', () => {
  const done = new Set(), begun = [], gl = card({ getProgramParameter: (p, k) => k !== 'READY' || done.has(p), isContextLost: () => false }), main = { p: 'main' }, lite = { p: 'lite' };
  const card1 = (o = {}) => Object.assign(Object.create(X.Renderer.prototype), { gl, P: { main, lite }, own: new Map(), aside: { COMPLETION_STATUS_KHR: 'READY' }, making: null, made: -1e9, spent: 12, link: (v, f) => { const p = { f }; begun.push(p); return { p }; }, prog: ({ p }) => ({ p, u: {} }) }, o), r = card1();
  assert.equal(r.tuned('main', 5), main, 'at first the common one'); assert.equal(begun.length, 1); assert.match(begun[0].f, /#define uFin 5\b/); assert.equal(r.tuned('main', 3), main); assert.equal(r.tuned('lite', 5), lite); assert.equal(begun.length, 1, 'one after the other'); assert.equal(r.tuned('main', 5), main, 'it is not waited for');
  done.add(begun[0]); r.tuned('main', 3); assert.equal(r.tuned('main', 5).p, begun[0], 'now it is ready'); assert.equal(begun.length, 1, 'with a pause before the next one'); r.made = -1e9; assert.equal(r.tuned('main', 3), main); assert.equal(begun.length, 2); assert.match(begun[1].f, /#define uFin 3\b/);
  /* one that cannot be made is not tried again */ r.prog = () => { throw new X.GraphicsError('no'); }; done.add(begun[1]); r.tuned('main', 3); r.made = -1e9; for (let i = 0; i < 5; i++) assert.equal(r.tuned('main', 3), main); assert.equal(begun.length, 2);
  begun.length = 0; for (const o of [{ spent: 2 }, { aside: null }]) { const q = card1(o); for (let i = 0; i < 5; i++) assert.equal(q.tuned('main', i), main); } assert.equal(begun.length, 0, 'only if the graphics card has much to do and the browser can do it on the side');
  const slow = card1({ link: (v, f) => { const p = { f }, t = performance.now(); begun.push(p); done.add(p); while (performance.now() - t < 40); return { p }; } }); for (let i = 0; i < 6; i++) { slow.tuned('main', i); slow.made = -1e9; } assert.equal(begun.length, 1, 'a browser that makes the page wait for it does so only once'); assert.equal(slow.tuned('main', 0).p, begun[0], 'what has been made is used');
  for (const fine of [true, false]) assert.match(X.FS_MAIN(!fine), /#define uFin int\(/, 'the common one asks for the kind of surface');
  /* what is the same for all parts is told to every program once in each pass */
  const told = [], q = card1({ pass: { n: 0 }, tell() { told.push(this.u); } }), a = { p: 'a', u: 1 }, b = { p: 'b', u: 2 }; q.P.main = a; for (let pass = 0; pass < 2; pass++) { told.length = 0; q.shade({}, { fine: true }); for (const p of [a, b, a, b, b]) q.use(p); assert.deepEqual(told, [1, 2]); assert.equal(q.u, 2); }
});

test('the outline of the chosen part begins on an empty sheet whatever has been cleared before', () => {
  let colour = [0, 0, 0, 0]; const seen = [], gl = card({ checkFramebufferStatus: () => gl.FRAMEBUFFER_COMPLETE, clearColor: (...c) => { colour = c; }, clear: () => { seen.push(colour); } }), r = Object.create(X.Renderer.prototype), v = r.look(CAM, 1.6), done = () => {}; Object.assign(r, { gl, w: 800, h: 600, size: {}, fbo: {}, tex: {}, P: {}, top: {}, target: done, full: done, fresh: done, shapes: done });
  r.dim(v, 800, 600, 5, null, true); assert.ok(seen.some(c => c[0] === 1), 'at first nothing is in the shadow'); seen.length = 0; assert.ok(r.outline([{ ...thing(3), mask: true }], v)); assert.deepEqual(seen, [[0, 0, 0, 0]]);
});

test('a picture of the parts at rest that is not finished is given up when the fine picture of a stopped clock begins', () => {
  const r = Object.create(X.Renderer.prototype), job = { next() { throw new Error('goes on'); } }; Object.assign(r, { hdr: true, flow: 0, quota: 10, job, clock() {}, better: function* () { yield 4; yield 100; yield 1; } }); assert.ok(r.rest([], {}, {})); assert.equal(r.job, null, 'both use the same buffers'); r.job = job; r.rest([], {}, {}); assert.equal(r.job, job, 'only at the beginning');
});

test('the soft shadow is renewed also where a part has been since the last time', () => {
  const { NX, NY } = X, r = Object.create(X.Renderer.prototype), done = () => {}, areas = [], cam = { ...CAM, aoRadius: 2 }, v = r.look(cam, 1.6, 1600, 1000), mesh = { count: 3 }, at = x => ({ key: mesh, mesh, turn: 0, alpha: 1, hot: 0, mat: {}, moves: true, id: 1, c: [0, 0, 0], lo: [-1, -1, -1], hi: [1, 1, 1], m: M4.pose(x, 0, 30, 0) });
  const still = { v, w: 1600, h: 1000, has: new Set(), known: new Map(), clean: false, far: true, /* all parts at rest are far behind it */ span: new Float32Array(NX * NY * 4).map((_, i) => i % 4 < 2 ? 130 : 0) };
  Object.assign(r, { gl: card(), still, flow: 0, gap: 16, hdr: true, w: 1600, h: 1000, size: {}, fbo: {}, tex: {}, top: {}, P: {}, lids: [], rooms: new Map(), occlusion: (s, v, w, h, base, move, o) => { if (o) areas.push(o.box); } }); for (const k of ['answers', 'postInit', 'ask', 'spans', 'surface', 'glow', 'shine', 'shadow', 'samples', 'sharp', 'fresh', 'clip', 'shapes', 'shade', 'part', 'decals', 'stamp', 'each', 'take', 'veil', 'full', 'dim', 'outline', 'join', 'bind', 'target']) r[k] = done;
  const look = { bg0: [0, 0, 0], bg1: [0, 0, 0] }, step = (x, due) => { still.shaded = due ? -1e9 : performance.now() + 1e6; still.glowed = performance.now() + 1e6; areas.length = 0; r.added([at(x)], [at(x)], cam, look); return areas; }, covers = (l, x) => { const [a, b] = spot(v, [x, 0, 30]); return l.some(q => a >= q[0] && a <= q[2] && b >= q[1] && b <= q[3]); };
  step(-15, true); assert.equal(step(-15, true).length, 0, 'nothing has moved'); assert.equal(step(0, false).length, 0, 'it is not its turn yet'); assert.equal(step(15, false).length, 0); const [l] = step(15.5, true); for (const x of [-15, 0, 15.5]) assert.ok(covers(l, x), `the part has been at ${x}`); assert.ok(!covers(l, 7.5) && !covers(l, -7.5), 'and nothing else is drawn again'); step(15.7, true); assert.ok(!covers(areas[0], -15), 'once is enough');
});

test('no function of a class is replaced by another one of the same name', () => {
  const text = require('node:fs').readFileSync(FILE, 'utf8'), classes = [...text.matchAll(/^class (\w+)[^\n]*\{\n([\s\S]*?)^\}/gm)]; assert.ok(classes.length >= 3, 'classes were found');
  for (const [, name, body] of classes) { const names = [...body.matchAll(/^  (?:static |async )?(?:get |set )?\*?(\w+)\([^\n]*\{/gm)].map(m => m[1]).filter(n => !['if', 'for', 'while', 'switch'].includes(n)); assert.deepEqual(names.filter((n, i) => names.indexOf(n) !== i), [], name); const set = new Set([...body.matchAll(/\bthis\.(\w+) (?:=|\?\?=|\|\|=|\+=|-=) /g)].map(m => m[1])); assert.deepEqual([...set].filter(n => names.includes(n)), [], `${name}: no value takes the place of a function`); }
  assert.ok(classes.find(c => c[1] === 'Renderer')[2].includes('  full(prog'), 'the renderer was examined');
});

test('a slow graphics card gets the next picture only when it has finished, and the clock still keeps time', () => {
  const r = Object.create(X.Renderer.prototype), now = performance.now(); Object.assign(r, { since: null, spent: 0, sent: 0 }); assert.equal(r.behind(), false, 'nothing to wait for'); Object.assign(r, { since: now - 30, sent: 2, spent: 50 }); assert.equal(r.behind(), false, 'a fast card may work on several pictures'); r.sent = 4; assert.equal(r.behind(), true, 'but not on many');
  Object.assign(r, { sent: 1, spent: 300 }); assert.equal(r.behind(), true, 'a slow one on a single one'); r.since = now - 3e4; assert.equal(r.behind(), false, 'it is not waited for ever');
  const e = clock('manual'), canvas = { clientWidth: 1, clientHeight: 1 }; let drawn = 0, wait = false; Object.assign(e, { R: { w: 1, render() { drawn++; }, behind: () => wait }, canvas, cw: 1, ch: 1, items: () => [], camera: () => null, last: null, explode: 0, explodeGoal: 0, colors: 0, colorsGoal: 0 });
  let t = 1000; e.frame(t); const from = e.S.clockT, t0 = t; for (let i = 0; i < 600; i++) { wait = i % 20 !== 0; e.frame(t += 1000 / 60); } wait = false; e.frame(t += 1000 / 60); assert.ok(drawn < 40, 'pictures are left out'); near((e.S.clockT - from) / ((t - t0) / 1000), 1, .01, 'speed of the clock');
});

test('what lies outside the view is not drawn', () => {
  const r = Object.create(X.Renderer.prototype), cam = { eye: [0, 0, 100], at: [0, 0, 0], up: [0, 1, 0], fov: .45, near: 10, far: 200, radius: 40, center: [0, 0, 0], depth: 40, unit: 1 }, v = r.look(cam, 1.5), box = (x, y, z, s = 1) => ({ lo: [-s, -s, -s], hi: [s, s, s], m: M4.tr(x, y, z), c: [0, 0, 0], alpha: 1, mat: {} });
  const middle = box(0, 0, 0), a = r.extent(middle, v.VP); near(a[0] + a[2], 1, 1e-6, 'centre'); near(a[1] + a[3], 1, 1e-6, 'centre'); near(middle.d0, 99, 1e-6, 'nearest point'); near(middle.d1, 101, 1e-6, 'farthest point');
  for (const [x, y, z] of [[60, 0, 0], [-60, 0, 0], [0, 40, 0], [0, -40, 0], [0, 0, 150]]) assert.equal(r.extent(box(x, y, z), v.VP), null, [x, y, z] + ' is outside'); assert.ok(r.extent(box(33, 0, 0, 5), v.VP), 'a part cut by the edge is drawn'); assert.deepEqual([...r.extent(box(0, 0, 95, 20), v.VP)], [0, 0, 1, 1], 'a part around the eye may be anywhere');
  const near1 = box(0, 0, 20), l = r.sorted([middle, near1, box(90, 0, 0), { ...box(1, 1, 1), alpha: .3 }], v); assert.deepEqual([l.solid.length, l.thin.length], [2, 1]); assert.equal(l.solid[0], near1, 'the nearest part comes first');
});

test('a settled view reads its tiles once and a change of view discards the old storage', () => {
  const calls = [], r = Object.create(X.Renderer.prototype);
  let ready = false;
  const gl = card({
    createBuffer: () => ({}), bufferData: (_, bytes) => { assert.equal(bytes, X.NX * X.NY * 16); calls.push('allocate'); },
    readPixels: () => calls.push('send'), fenceSync: () => ({}), getSyncParameter: () => Number(ready),
    getBufferSubData: () => calls.push('receive'), deleteBuffer: () => calls.push('release')
  });
  Object.assign(r, { gl, float: true, still: {}, tex: { sz: {} }, size: { span: true }, fbo: {}, P: {}, full() {} });
  const draw = () => r.spans({}, 800, 600);
  draw(); draw(); ready = true; draw(); draw();
  assert.deepEqual(calls, ['allocate', 'send', 'receive']);
  calls.length = 0; ready = false; r.still = {}; draw(); r.still = {}; draw(); ready = true; draw();
  assert.deepEqual(calls, ['allocate', 'send', 'release', 'allocate', 'send', 'receive']);
});

/* ---- the pointer ---- */
test('which part is under the pointer is asked without waiting for the graphics card', () => {
  let ready = false; const reads = [], drawn = [], px = [7, 1, 0, 255], gl = card({ isContextLost: () => false, fenceSync: () => ({}), getSyncParameter: () => ready ? 1 : 0, readPixels: (...a) => reads.push(a), getBufferSubData: (t, o, to) => to.set(px) }), r = Object.create(X.Renderer.prototype); Object.assign(r, { gl, canvas: { clientWidth: 900, clientHeight: 600 }, VP: r.look(CAM, 1.5).VP, fbo: {}, reads: {}, P: { flat: { p: {}, u: {} } }, faces: m => drawn.push(m) });
  r.point([], 10, 20, { M: 'clock', x: 10, y: 20 }); assert.equal(reads.length, 1); assert.equal(typeof reads[0].at(-1), 'number', 'the answer goes into a buffer on the card'); assert.equal(r.pointed(), null, 'not yet'); r.point([], 30, 40, { M: 'clock', x: 30, y: 40 }); assert.equal(reads.length, 1, 'one question at a time');
  ready = true; { const { at, ...a } = r.pointed(); assert.deepEqual(a, { id: 7 + 256, M: 'clock', x: 10, y: 20 }); assert.ok(at); } assert.equal(r.pointed(), null, 'it is answered once'); r.point([], 30, 40, { M: 'clock', x: 30, y: 40 }); assert.equal(reads.length, 2); assert.equal(r.pointed().x, 30);
  /* the picture holds the depth in two of its channels, as the shader splits it: so the place of the part is known, too */ const split = X.FS_FLAT.match(/float d=gl_FragCoord\.z\*255\.; o=vec4\(uId\.xy,floor\(d\)\/255\.,fract\(d\)\);/); assert.ok(split, 'the depth is written'); const byte = v => Math.round(v * 255), T = r.VP;
  for (const p of [[3, -7, 12], [-20, 11, -30], [0, 0, 60]]) { const [a, b] = spot({ VP: T }, p), w = T[3] * p[0] + T[7] * p[1] + T[11] * p[2] + T[15], d = ((T[2] * p[0] + T[6] * p[1] + T[10] * p[2] + T[14]) / w * .5 + .5) * 255; px.splice(0, 4, 1, 0, byte(Math.floor(d) / 255), byte(d % 1)); r.pointed(); r.point([], a * 900, (1 - b) * 600, {}); const { at } = r.pointed(); at.forEach((x, i) => near(x, p[i], .01, 'place under the pointer')); }
  px.fill(0); r.point([], 5, 5, {}); assert.equal(r.pointed().at, null, 'nothing is there');
  /* one looks through a thin veil, and what is not under the pointer needs not be drawn */ const it = (o = {}) => ({ ...thing(1), m: M4.tr(0, 0, 0), id: 1, mesh: o.name, ...o }); r.ids([it({ name: 'part' }), it({ name: 'thin', veil: { dense: .2 } }), it({ name: 'dense', veil: { dense: .6 } }), it({ name: 'outside', m: M4.tr(90, 0, 0) }), it({ name: 'ghost', alpha: .1 }), { ...it({ name: 'group' }), copies: 3, stand: [it({ name: 'middle' })], place: () => [it({ name: 'middle' })], every: () => [it({ name: 'middle' })] }], r.VP, .6); assert.deepEqual([...new Set(drawn)], ['part', 'dense', 'middle']);
});

test('under a pointer that rests a part stays chosen while the teeth of a wheel pass by', () => {
  const on = {}, make = () => new Proxy({ style: {}, clientWidth: 900, clientHeight: 600, offsetWidth: 80, getBoundingClientRect: () => ({ left: 0, top: 0 }), classList: { add() {}, remove() {}, toggle() {} }, addEventListener: (n, f) => { on[n] = f; } }, { get: (t, k) => k in t ? t[k] : () => {} }), all = {}, names = Object.keys(X.INFO), app = { canvas: make(), M: { parts: names.slice(0, 3).map((info, i) => ({ n: i + 1, info })) }, hover: 0, list: [], gap: 16, dirty: 0, cam: { g: {} }, R: { point: (l, x, y, about) => { asked = { ...about, x, y }; }, pointed: () => { const a = asked; asked = null; return a && { id: under, ...a }; }, found: () => null, seek() {} } }; let asked = null, under = 1, t = 1000;
  Object.assign(scope, { addEventListener() {} }); scope.document.getElementById = id => all[id] ||= make(); X.use(app); try { X.input(); const move = (x, y) => on.pointermove({ clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse' }), wait = (ms, f = () => {}) => { let n = 0, was = app.hover; for (const end = t + ms; t < end; t += 16) { f(); X.input.hover(t); if (app.hover !== was) n++; was = app.hover; } return n; };
    app.calm = 1; move(100, 100); wait(200); assert.equal(app.hover, 1);
    const point = app.R.point; app.R.point = () => assert.fail('an unchanged, paused view needs no more picking');
    wait(500); app.R.point = point; under = 2; move(150, 100); wait(200); assert.equal(app.hover, 2);
    app.calm = 0; under = 1;
    move(100, 100); wait(200); assert.equal(app.hover, 1); assert.equal(wait(3000, () => { under = t % 250 < 125 ? 1 : 2; }), 0, 'a wheel and the plate behind it by turns'); assert.equal(app.hover, 1);
    under = 2; assert.equal(wait(120), 0); assert.equal(wait(500), 1, 'when it has gone the other one is chosen'); assert.equal(app.hover, 2); under = 3; move(140, 100); assert.equal(wait(160), 1, 'a pointer that moves is followed at once'); assert.equal(app.hover, 3); under = 0; move(200, 100); wait(160); assert.equal(app.hover, 0); on.pointerleave({}); wait(200, () => { under = 1; }); assert.equal(app.hover, 0, 'the pointer has left the picture');
  } finally { X.use(null); }
});

/* ---- many places in one picture ---- */
test('the sheet of a group that swings can be seen at once, gets finer and is replaced only by a complete one', () => {
  for (const copies of [8, 24, 96]) for (const at of [[.4, .4, .45, .45], [.1, .1, .9, .9]]) {
    const r = Object.create(X.Renderer.prototype), sums = new Map(), it = { key: { name: 'B0' }, at, copies, look: 'one' }, step = () => { r.plan(it, sums, 1920, 1080); if (it.work) { assert.ok(it.work.add > 0 && it.work.n + it.work.add <= copies); it.work.n += it.work.add; it.work.add = 0; } return it.sheet; };
    let s = step(); assert.ok(s.n >= 4, 'several places at once'); let n = s.n, turn = it.turn, k = 0; for (; it.work && k < 200; k++) { s = step(); assert.ok(s.n >= n); if (it.work) { assert.notEqual(it.turn, turn, 'the picture has changed'); turn = it.turn; } n = s.n; } assert.equal(s.n, copies); assert.ok(k <= copies, `${k} pictures`); step(); assert.equal(it.turn, turn, 'nothing more to be done'); assert.equal(it.work, null);
    it.look = 'two'; const old = s; for (k = 0; k < 200 && it.sheet === old; k++) { step(); assert.equal(it.sheet.n, copies, 'what is shown is always complete'); if (it.sheet === old) assert.equal(it.turn, turn); } assert.notEqual(it.sheet, old); assert.notEqual(it.sheet.name, old.name); assert.equal(it.sheet.look, 'two'); assert.notEqual(it.turn, turn);
    /* it changes and changes back before the new one is ready */ const now = it.sheet; it.look = 'three'; step(); if (it.sheet === now) { it.look = 'two'; step(); step(); assert.equal(it.sheet, now); assert.equal(it.work, null); }
    assert.ok(s.w * s.h < 2.2e6 && s.x >= 0 && s.y >= 0 && s.x + s.w <= s.W && s.y + s.h <= s.H, 'a sheet of moderate size inside the picture'); assert.ok(s.x <= at[0] * s.W && s.x + s.w >= at[2] * s.W - 1 && s.y <= at[1] * s.H && s.y + s.h >= at[3] * s.H - 1, 'the whole group lies on it');
  }
});

test('where a part was that is no longer shown the picture is drawn again', () => {
  const { NX, NY } = X, r = Object.create(X.Renderer.prototype), done = () => {}, clips = [], cam = { ...CAM, aoRadius: 2 }, v = r.look(cam, 1.6, 1600, 1000), key = [{ count: 3 }, { count: 3 }], at = (k, x) => ({ key: key[k], mesh: key[k], turn: 0, alpha: 1, hot: 0, mat: {}, moves: true, id: 1 + k, c: [0, 0, 0], lo: [-1, -1, -1], hi: [1, 1, 1], m: M4.pose(x, 0, 30, 0) }); let casts = 0;
  Object.assign(r, { gl: card(), still: { v, w: 1600, h: 1000, has: new Set(), known: new Map(), clean: false, far: true, span: new Float32Array(NX * NY * 4) }, flow: 0, gap: 16, hdr: true, w: 1600, h: 1000, size: {}, fbo: {}, tex: {}, top: {}, P: {}, lids: [], rooms: new Map() }); for (const k of ['answers', 'postInit', 'ask', 'spans', 'surface', 'glow', 'shine', 'samples', 'sharp', 'fresh', 'shapes', 'shade', 'part', 'decals', 'stamp', 'each', 'take', 'veil', 'full', 'dim', 'outline', 'join', 'bind', 'target', 'occlusion']) r[k] = done; r.clip = b => clips.push(b); r.shadow = name => { if (name === 'shM') casts++; };
  const look = { bg0: [0, 0, 0], bg1: [0, 0, 0] }, step = l => { clips.length = casts = 0; return r.added(l, l, cam, look); }, covers = x => { const [a, b] = spot(v, [x, 0, 30]); return clips.some(q => a >= q[0] && a <= q[2] && b >= q[1] && b <= q[3]); }, a = () => at(0, -12), b = () => at(1, 12);
  assert.ok(step([a(), b()])); assert.equal(step([a(), b()]), false, 'nothing has moved'); assert.equal(casts, 0); assert.ok(step([a()])); assert.ok(covers(12) && !covers(-12), 'only where it was'); assert.ok(casts, 'its shadow has gone, too'); assert.equal(step([a()]), false); assert.ok(step([a(), b()])); assert.ok(covers(12));
});

test('the hammer, the magic lever and the remontoire are averaged only when nobody could follow them', () => {
  const shown = (e, id) => { e.simulate(1 / 60); const l = e.items(1 / 60), p = e.M.by[id], own = l.filter(i => i.id === p.n && !i.copies); if (!l.some(i => i.copies && i.place(0).some(q => q.id === p.n))) return own.length ? 'exact' : 'missing'; assert.ok(own.every(i => p.meshes.some(m => m.calm && m.calm === i.mesh)), `${id}: only what is round about its axis seems to stand`); return 'averaged'; }, go = (e, speed, n) => { e.speed = speed; for (let i = 0; i < n; i++) { e.simulate(1 / 60); e.items(1 / 60); } };
  const a = loaded('alarm'), { M, S } = a; S.alarm = ((S.hour / TAU * 43200 - 1) % 43200 + 43200) % 43200; S.aw = M.alarmTurns; go(a, 1, 60); assert.ok(S.aosc > 5, 'it rings'); assert.equal(shown(a, 'hammer'), 'exact'); go(a, 5, 20); assert.equal(shown(a, 'hammer'), 'averaged'); { const g = M.groups.find(g => g.ids.includes('hammer')), way = g.pool.map(({ on }) => Math.atan2(on[0].m[1], on[0].m[0])).sort((x, y) => x - y); near(way.at(-1) - way[0], 2 * M.strike.range, .01, 'from bell to bell'); assert.ok(way.every((x, i) => !i || x - way[i - 1] < .02), 'without a gap'); } S.armed = false; go(a, 5, 30); assert.equal(shown(a, 'hammer'), 'exact', 'the ringing is over');
  const w = loaded('auto'); for (const [speed, want] of [[60, 'exact'], [600, 'averaged'], [1, 'exact']]) { go(w, speed, 12); for (const id of ['magiclever', 'magicpull', 'magicpush']) assert.equal(shown(w, id), want, `${speed}x: ${id}`); }
  /* the remontoire is let go eighty times a second then, but nearly all of the time it stands */ const k = loaded('k1'), by = k.M.by; go(k, 600, 10); const V = k.seen, m = by.detent.pose(V), lock = V.a.lock, first = V.a.fourth; near(Math.atan2(m[1], m[0]), 0, 1e-3, 'the hook is in place'); assert.ok(k.M.catch.free(lock - k.M.catch.rest, 0) < .015, 'the roller lies in the notch'); go(k, 600, 30); near(Math.cos(k.seen.a.lock - lock), 1, 1e-9, 'the disc stands'); near((k.seen.a.fourth - first) / (300 / 60 * TAU), Math.sign(k.seen.a.fourth - first), .01, 'the wheel before it goes on evenly, a turn a minute'); near(k.seen.a.third - k.S.a.third, 0, .15, 'the train is where it really is');
});

test('K1: each diamond sits in a pinned collet and does not touch the staff, and nothing gets in its way', () => {
  const e = clock('k1'), { M, S } = e, { MAT } = X, S0 = M.anchors.S0, v = M.esc.v, solid = (g, a, b) => { const o = []; for (let k = 0; k < g.i.length; k += 3) { const t = [0, 1, 2].map(j => [0, 1, 2].map(c => g.v[g.i[k + j] * 8 + c])); if (t.every(p => p[2] > a - 1e-6 && p[2] < b + 1e-6)) o.push(t); } return o; };
  const geo = m => M.by.pallets.geos.get(m), rounds = g => g.pieces.map(p => p.flat), stones = rounds(geo(MAT.diamond)), collets = rounds(geo(MAT.brass)), away = (p, l) => { let d = Infinity, c = false; for (let i = 0, j = l.length - 1; i < l.length; j = i++) { d = Math.min(d, edgeDistance(p, l[j], l[i])); if (l[i][1] > p[1] !== l[j][1] > p[1] && p[0] < (l[j][0] - l[i][0]) * (p[1] - l[i][1]) / (l[j][1] - l[i][1]) + l[i][0]) c = !c; } return c ? -d : d; };
  assert.deepEqual([stones.length, collets.length], [2, 2]);
  const steel = M.by.balance.geos, axle = (a, b) => { let r = 0; for (const g of steel.values()) for (const t of solid(g, 1, 15.95)) if (Math.min(...t.map(p => p[2])) < b && Math.max(...t.map(p => p[2])) > a) for (const p of t) { const q = Math.hypot(p[0], p[1]); if (q < 1) r = Math.max(r, q); } return r; };
  for (const s of stones) {
    const c = collets.find(c => c.z0 < s.z1 && c.z1 > s.z0), rod = axle(s.z0, s.z1), l = s.loops[0], middle = [0, 1].map(k => l.reduce((a, p) => a + p[k], 0) / l.length); assert.ok(c, 'it has a collet of its own'); assert.ok(rod > .1 && rod < .25, `the staff is thin there: ${rod}`);
    const free = away([0, 0], l) - rod; assert.ok(free > .02, `${free.toFixed(3)} between the stone and the staff`); assert.ok(away([0, 0], c.loops[0]) < -rod, 'the staff goes through the collet'); assert.ok(away(middle, c.loops[0]) < 0, 'and so does the stone');
    const ze = M.anchors.escape[2], [near, far] = [c, s].map(q => Math.max(Math.abs(q.z0 - ze), Math.abs(q.z1 - ze))); assert.ok(near < v.rw - v.tw - .1 && far > v.rw + v.tw, 'the teeth meet the stone outside of the collet'); assert.ok(s.z0 < c.z0 && s.z1 > c.z1, 'the stone goes all the way through');
  }
  /* a steel pin goes across staff and collet */ const pins = geo([...M.by.pallets.geos.keys()].find(m => m !== MAT.diamond && m !== MAT.brass)), at = collets.map(c => (c.z0 + c.z1) / 2); for (const z of at) { const y = solid(pins, z - .1, z + .1).flat().map(p => p[1]); assert.ok(Math.min(...y) < -.4 && Math.max(...y) > .4, 'from wall to wall'); }
  /* while the balance swings, the teeth stay clear of staff and collets */ let least = Infinity; S.amp = M.amp.full;
  for (let i = 0; i < 40; i++) { S.osc = 20.013 + i / 10; e.pose(); const w = M.by.escapewheel.pose(S), back = M4.inv(M.by.pallets.pose(S)); for (const r of [v.rw - v.tw, v.rw + v.tw]) for (let k = 0; k < v.Z; k++) for (const p of v.tooth) { const a = k * TAU / v.Z + p[0] / v.rw, q = M4.apply(w, [r * Math.cos(a), r * Math.sin(a), p[1] + v.c]); if (Math.hypot(q[0] - S0[0], q[1] - S0[1]) > 2) continue; const l = M4.apply(back, q); least = Math.min(least, Math.hypot(q[0] - S0[0], q[1] - S0[1]) - .27); for (const c of collets) least = Math.min(least, Math.hypot(Math.max(away(l.slice(0, 2), c.loops[0]), 0), Math.max(c.z0 - l[2], l[2] - c.z1, 0))); } }
  assert.ok(least > .05, `the teeth come as near as ${least.toFixed(3)}`);
});

test('SHIFT moves the view instead of turning it as long as it is held, also when it is pressed or let go while dragging', () => {
  const on = {}, make = () => new Proxy({ style: {}, clientWidth: 900, clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0 }), classList: { add() {}, remove() {}, toggle(n, v) { if (n === 'pan') hand = v; } }, addEventListener: (n, f) => { on[n] = f; } }, { get: (t, k) => k in t ? t[k] : () => {} }), all = {}, g = { yaw: 0, pitch: .2, dist: 100, at: [0, 0, 0] }, picked = [], app = Object.assign(Object.create(X.Engine.prototype), { canvas: make(), modelId: 'k1', alpha: new Map(), explode: 0, M: { parts: [], radius: 40 }, hover: 0, list: [], gap: 16, dirty: 0, cam: { g }, pickAt: (...a) => { picked.push(a); return 0; }, R: { point() {}, pointed: () => null, found: () => null } }); let hand = null, x = 100;
  Object.assign(scope, { addEventListener() {} }); scope.document.getElementById = id => all[id] ||= make(); X.use(app); try {
    X.input(); const e = o => ({ clientX: x, clientY: 100, pointerId: 1, pointerType: 'mouse', button: 0, shiftKey: false, preventDefault() {}, ...o }), look = () => [g.yaw, g.at.join()], drag = shiftKey => { const a = look(); x += 30; on.pointermove(e({ shiftKey, button: -1 })); const b = look(); return a[0] !== b[0] ? a[1] === b[1] ? 'turned' : 'both' : a[1] === b[1] ? 'nothing' : 'moved'; };
    const press = o => on.pointerdown(e(o)), free = o => on.pointerup(e({ type: 'pointerup', ...o }));
    press(); assert.deepEqual([false, true, true, false, true].map(s => [drag(s), hand].join()), ['turned,false', 'moved,true', 'moved,true', 'turned,false', 'moved,true'], 'SHIFT counts at every move'); free();
    press({ shiftKey: true }); assert.equal(drag(true), 'moved'); assert.equal(drag(false), 'turned', 'let go while dragging'); free(); for (const button of [1, 2]) { press({ button }); for (const s of [false, true]) assert.equal(drag(s), 'moved', `button ${button}`); free({ button }); }
    /* a click chooses a part, with SHIFT or another button it does not */ assert.equal(picked.length, 0, 'dragging chooses nothing'); press(); free(); assert.equal(picked.length, 1); press({ shiftKey: true }); free({ shiftKey: true }); press({ button: 2 }); free({ button: 2 }); assert.equal(picked.length, 1);
  } finally { X.use(null); }
});

/* ---- zoom around the pointer ---- */
/* a clock seen in a picture of 900 x 600 points */
function viewer(id, view = {}) { const e = loaded(id), v = () => ({ yaw: 0, pitch: 0, dist: 1, deep: 0, at: [0, 0, 0] }); Object.assign(e, { canvas: { clientWidth: 900, clientHeight: 600 }, cam: { ...v(), g: v() }, dirty: 0 }); e.R.asp = 1.5; e.view({ ...X.MODELS[id].home, ...view }, true); e.cam.soft = 14; e.items(1 / 60); return e; }
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], minus = (a, b) => [0, 1, 2].map(i => a[i] - b[i]);
/* where the picture shows a place, and how far from the eye it is */
const shown = (e, p) => { const c = e.camera(0), [a, b] = spot(Object.create(X.Renderer.prototype).look(c, 1.5), p); return [a * 900, (1 - b) * 600, dot3(minus(c.eye, p), c.dir)]; };
/* the place under a point of the picture so far from the eye */
const under = (e, [x, y], z) => { const c = e.camera(0), [r, u] = X.axes(e.cam), k = z * 2 * Math.tan(c.fov / 2) / 600; return [0, 1, 2].map(i => c.eye[i] - c.dir[i] * z + r[i] * (x - 450) * k + u[i] * (300 - y) * k); };
const settle = (e, each = () => {}) => { for (let i = 0; i < 90; i++) { e.camera(1 / 60); each(); } };

test('zooming keeps what is under the pointer there all the time, in every clock and from every side', () => {
  for (const id of IDS) for (const view of [{}, { yaw: 165, pitch: -20 }, { yaw: 70, pitch: 55 }]) for (const p of [[450, 300], [710, 170], [90, 540]]) for (const deep of [.75, 1, 1.15]) {
    const e = viewer(id, view), first = e.cam.dist * deep, place = under(e, p, first), what = `${id}, ${JSON.stringify(view)}, ${p}, ${deep}`; let want = first;
    for (const f of [.845, .5, .845, 1.18, .7]) { want *= f; e.zoom(f, p, p, { at: place }); let steps = 0; settle(e, () => { const [x, y] = shown(e, place); assert.ok(Math.hypot(x - p[0], y - p[1]) < .01, `${what}: it is seen at ${x}, ${y}`); steps++; }); near(shown(e, place)[2] / want, 1, 1e-6, what + ': so many times nearer'); }
  }
});

test('zooming in and out again leads back to the same view, and a pointer that moves meanwhile changes nothing about the rule', () => {
  for (const id of IDS) { const e = viewer(id), was = structuredClone(e.cam.g), p = [610, 220], place = under(e, p, e.cam.dist * .9); for (let i = 0; i < 9; i++) { e.zoom(.8, p, p, { at: place }); e.camera(1 / 60); } assert.ok(e.cam.g.dist < was.dist * .2); for (let i = 0; i < 9; i++) e.zoom(1 / .8, p, p, { at: place }); settle(e); near(e.cam.g.dist, was.dist, 1e-6, id); was.at.forEach((x, i) => near(e.cam.g.at[i], x, 1e-6, id + ': middle')); near(e.cam.g.deep, 0, 1e-9, id);
    /* the last place that was hit lies somewhere else: then it does not count */ const far = under(e, [100, 500], 1), a = viewer(id), b = viewer(id); a.zoom(.7, p, p, { at: far }); b.zoom(.7, p, p, null); assert.deepEqual(structuredClone(a.cam.g), structuredClone(b.cam.g)); const seen = under(viewer(id), p, was.dist); settle(b); const [x, y] = shown(b, seen); assert.ok(Math.hypot(x - p[0], y - p[1]) < .01, id + ': as deep as the middle of the view'); }
});

test('two fingers carry the place between them along, and shifting does the same with one', () => {
  for (const id of IDS) for (const f of [.93, 1, 1.05]) { const e = viewer(id, { dist: X.MODELS[id].home.dist * .6 }), place = under(e, [400, 280], e.cam.dist * .85); let p = [400, 280]; for (let i = 0; i < 12; i++) { const q = [p[0] + 13, p[1] - 9]; e.zoom(f, p, q, { at: place }); p = q; if (i % 3 === 0) e.camera(1 / 60); } settle(e); const [x, y, z] = shown(e, place); near(x, p[0], .01, id); near(y, p[1], .01, id); near(z / (X.MODELS[id].home.dist * .6 * .85 * f ** 12), 1, 1e-6, id + ': distance'); }
});

test('with the pointer beside the clock its nearest place stays where it is seen, so the clock does not get lost', () => {
  /* a small picture of part numbers tells where that is */ const W = 24, H = 16, px = new Uint8Array(W * H * 4), r = Object.create(X.Renderer.prototype), v = r.look(CAM, 1.5), byte = x => Math.round(x * 255), put = p => { const [a, b] = spot(v, p), T = v.VP, w = T[3] * p[0] + T[7] * p[1] + T[11] * p[2] + T[15], d = ((T[2] * p[0] + T[6] * p[1] + T[10] * p[2] + T[14]) / w * .5 + .5) * 255, i = (Math.floor(b * H) * W + Math.floor(a * W)) * 4; px.set([0, 1, byte(Math.floor(d) / 255), byte(d % 1)], i); }, asked = [];
  Object.assign(r, { VP: v.VP, canvas: { clientWidth: 900, clientHeight: 600 }, waits: () => false, scan: (l, w, h, about, name) => asked.push({ name, about: { ...about, w: W, h: H } }), heard: name => { const a = asked.pop(); return a && a.name === name ? { px, about: a.about } : null; } }); put([-14, 3, 5]); put([6, -9, -20]); put([9, 9, 30]);
  for (const [x, y, want] of [[20, 300, [-14, 3, 5]], [500, 590, [6, -9, -20]], [890, 10, [9, 9, 30]]]) { r.seek([], x, y, { M: 'clock' }); assert.equal(asked.length, 1); const { at, ...a } = r.found(); assert.deepEqual(a, { M: 'clock', x, y, beside: true }); at.forEach((c, i) => near(c, want[i], 2.6 /* half a point of the small picture */, `pointer at ${x}, ${y}`)); }
  { const was = px.slice(); px.fill(0); put([19, 0, 0]); put([0, -13.7, 0]); r.seek([], 450, 300, {}); near(r.found().at[1], -13.7, 2, 'the picture is wider than high, 180 points below are nearer than 250 beside'); px.set(was); r.sought = null; r.seek([], 890, 10, {}); asked.length = 0; }
  r.seek([], 890, 10, {}); assert.equal(asked.length, 0, 'the same question is not asked again'); r.VP = r.look({ ...CAM, eye: [0, 5, 100] }, 1.5).VP; r.seek([], 890, 10, {}); assert.equal(asked.length, 1, 'but in another view it is'); px.fill(0); assert.equal(r.found().at, null, 'nothing at all is to be seen');
  for (const id of IDS) for (const p of [[6, 6], [894, 594]]) for (const f of [.85, 1.18]) { const e = viewer(id), place = under(e, [300, 390], e.cam.dist * .95); for (let i = 0; i < 9; i++) { e.zoom(f, p, p, { at: place, beside: true }); settle(e, () => { const [x, y] = shown(e, place); assert.ok(f > 1 || Math.hypot(x - 300, y - 390) < .01, `${id}: it is seen at ${x}, ${y}`); }); } const [x, y] = shown(e, place); assert.ok(x > 0 && x < 900 && y > 0 && y < 600, id); }
});

test('the eye comes near to everything but not into it, and never goes the other way', () => {
  for (const id of IDS) { const e = viewer(id), R = e.M.radius, p = [520, 260]; for (const deep of [.8, 1.1]) { const e = viewer(id), place = under(e, p, e.cam.dist * deep); let z = e.cam.dist * deep; for (let i = 0; i < 60; i++) { e.zoom(.845, p, p, { at: place }); e.view({}, true); const n = shown(e, place)[2]; assert.ok(n <= z + 1e-9 && n > R * .1, `${id}: ${n}`); z = n; } near(z, R * .12, 1e-6, id + ': as near as it gets'); for (let i = 0; i < 60; i++) { e.zoom(1.18, p, p, { at: place }); e.view({}, true); const n = shown(e, place)[2]; assert.ok(n >= z - 1e-9); z = n; } assert.ok(z <= R * 9 + 1e-6 && z > R * 7, `${id}: at most ${z / R}`); }
    /* what is already nearer than that stays where it is */ const close = under(e, p, R * .05), was = structuredClone(e.cam.g); e.zoom(.845, p, p, { at: close }); e.view({}, true); near(shown(e, close)[2], R * .05, 1e-9, id); near(e.cam.g.yaw, was.yaw, 0, id); }
});

test('after a zoom the view turns around what one looks at, seen from afar around the middle of the clock', () => {
  for (const id of IDS) for (const deep of [.85, 1.1]) {
    const e = viewer(id), home = X.MODELS[id].home, p = [560, 250], place = under(e, p, e.cam.dist * deep), back = () => X.axes(e.cam.g)[2]; e.zoom(.95, p, p, { at: place }); near(dot3(minus(e.cam.g.at, home.at), back()), 0, 1e-9, id + ': from afar'); for (let i = 0; i < 10; i++) e.zoom(.8, p, p, { at: place }); near(dot3(minus(e.cam.g.at, place), back()), 0, 1e-9, id + ': near');
    e.view({}, true); const before = shown(e, place); e.view({ yaw: e.cam.g.yaw / X.DEG + 35 }, true); const after = shown(e, place); assert.ok(Math.hypot(before[0] - after[0], before[1] - after[1]) < 60 && after[0] > 0 && after[0] < 900, `${id}: turned by 35 degrees it has got from ${before} to ${after}`);
  }
});

test('what gets shadows does not depend on what the view turns around', () => {
  for (const id of IDS) { const e = viewer(id), home = X.MODELS[id].home, p = [500, 280], place = under(e, p, e.cam.dist * .88); for (let i = 0; i < 9; i++) e.zoom(.8, p, p, { at: place }); settle(e); const c = e.camera(0), deep = dot3(minus(c.eye, home.at), c.dir); assert.ok(e.cam.deep > 0 && e.cam.deep === e.cam.g.deep, id); near(c.radius, deep * .42 * 1.5, 1e-6, id + ': as wide as it is seen where the middle of the clock is'); c.center.forEach((x, i) => near(x, c.eye[i] - c.dir[i] * deep, 1e-6, id + ': middle of the shadows'));
    e.view({ at: [1, 2, 3], dist: home.dist * .2 }, true); assert.equal(e.cam.deep, 0, 'a view of its own begins anew'); assert.deepEqual([...e.camera(0).center], [1, 2, 3]); }
});

test('wheel, fingers and keys zoom where they are, also over the labels', () => {
  const all = {}, make = () => { const on = {}; return new Proxy({ on, style: {}, clientWidth: 900, clientHeight: 600, offsetWidth: 80, getBoundingClientRect: () => ({ left: 10, top: 50 }), classList: { add() {}, remove() {}, toggle() {} }, addEventListener: (n, f) => { on[n] = f; } }, { get: (t, k) => k in t ? t[k] : () => {} }); }, keys = {}, done = [], asked = [], clockA = { parts: [], radius: 40 }; let answer = null, t = 1000;
  const app = { canvas: make(), M: clockA, hover: 0, list: [], gap: 16, dirty: 0, cam: { g: {} }, zoom: (f, p, q = p, s) => done.push([f, [...p], [...q], s && s.at, !!s && !!s.beside]), pickAt: () => 0, R: { point: (l, x, y, about) => { asked.push([x, y]); if (!answer) answer = { ...about, x, y }; }, pointed: () => { const a = answer; answer = null; return a && { ...a, id: place ? 1 : 0, at: place }; }, seek: (l, x, y, about) => { sought = { ...about, x, y, beside: true, at: [0, 0, 9] }; }, found: () => { const a = sought; sought = null; return a; } } }; let place = [1, 2, 3], sought = null;
  Object.assign(scope, { addEventListener: (n, f) => { keys[n] = f; } }); scope.document.getElementById = id => all[id] ||= make(); X.use(app); try {
    X.input(); const c = app.canvas.on, l = all.labels.on, e = (x, y, o = {}) => ({ clientX: x + 10, clientY: y + 50, pointerId: 1, pointerType: 'mouse', button: 0, shiftKey: false, preventDefault() {}, ...o }), look = (ms = 200) => { for (const end = t + ms; t < end; t += 16) X.input.hover(t); }, last = () => done.at(-1);
    c.pointermove(e(200, 150)); look(); c.wheel(e(200, 150, { deltaY: -120 })); assert.ok(last()[0] < .9 && last()[0] > .8); assert.deepEqual(last().slice(1), [[200, 150], [200, 150], place, false], 'where the pointer is, as deep as what it hits'); c.wheel(e(230, 160, { deltaY: 120 })); assert.ok(last()[0] > 1.1); assert.deepEqual(last()[1], [230, 160]);
    place = null; look(); c.wheel(e(200, 150, { deltaY: -120 })); assert.deepEqual(last().slice(3), [[0, 0, 9], true], 'nothing is there any more, so the nearest place of the clock is meant'); c.wheel(e(300, 150, { deltaY: -120 })); assert.equal(last()[3], null, 'that is no longer true after the pointer has moved farther'); place = [4, 5, 6]; look(); app.M = { ...clockA }; c.wheel(e(200, 150, { deltaY: -120 })); assert.equal(last()[3], null, 'another clock has been opened'); app.M = clockA; answer = null;
    /* a label lies over the picture: the pointer has left it, but the wheel works there, too, and what is below it is asked for */ look(); c.pointerleave({}); asked.length = 0; look(); assert.equal(asked.length, 0); assert.ok(l.wheel, 'the labels take the wheel'); l.wheel(e(300, 90, { deltaY: -120 })); assert.deepEqual(last()[1], [300, 90]); assert.deepEqual(asked, [[300, 90]]); place = [7, 8, 9]; look(); l.wheel(e(300, 90, { deltaY: -120 })); assert.deepEqual(last()[3], [7, 8, 9]);
    /* two fingers */ answer = null; asked.length = 0; const f1 = (x, y) => e(x, y, { pointerId: 7, pointerType: 'touch' }), f2 = (x, y) => e(x, y, { pointerId: 8, pointerType: 'touch' }); c.pointerdown(f1(100, 100)); c.pointerdown(f2(300, 100)); assert.deepEqual(asked, [[200, 100]], 'what lies between them'); place = [3, 3, 3]; look(32); done.length = 0; c.pointermove(f1(100, 100)); c.pointermove(f2(500, 140)); assert.equal(done.length, 1); near(last()[0], 200 / Math.hypot(400, 40), 1e-9, 'as they move apart'); assert.deepEqual(last().slice(1), [[200, 100], [300, 120], place, false]); c.pointerup(f1(100, 100)); c.pointerup(f2(500, 140));
    /* keys: the middle of the picture */ const key = k => keys.keydown({ key: k, target: app.canvas, preventDefault() {} }); X.ready(true); key('+'); assert.deepEqual(last().slice(0, 2), [.85, [450, 300]]); key('-'); assert.ok(last()[0] > 1); assert.deepEqual(last()[1], [450, 300]);
    /* after dragging the pointer is where it has been let go */ c.pointermove(e(200, 150)); look(); c.pointerdown(e(200, 150)); c.pointermove(e(420, 330, { buttons: 1 })); c.pointerup(e(420, 330, { type: 'pointerup' })); asked.length = 0; answer = null; look(); assert.ok(asked.length && asked.every(([x, y]) => x === 420 && y === 330), `asked at ${asked[0]}`);
  } finally { X.use(null); X.ready(false); }
});

/* ---- what is blurred is drawn from the back to the front, see-through parts as well ---- */
test('what is blurred is drawn in one order from the back to the front: the fly of K1 stays behind the arms of the balance', () => {
  const e = loaded('k1'), { M } = e, r = Object.create(X.Renderer.prototype); e.speed = .02; let both = 0;
  for (let i = 0; i < 2400 && both < 12; i++) {
    e.simulate(1 / 60); const V = Math.abs(M.by.fly.speed) > .1 && Math.abs(M.by.balance.speed) > .02; if (!V) { if (i % 20 === 0) { e.speed = 1; for (let k = 0; k < 6; k++) e.simulate(1 / 60); e.speed = .02; } continue; } both++;
    const quick = e.items(1 / 60).filter(q => q.mat.swirl), name = l => l.map(q => M.parts[q.id - 1].id); for (const [side, first, last] of [[1, 'fly', 'balance'], [-1, 'balance', 'fly']]) { const v = r.look({ ...CAM, eye: [20 * Math.sin(i), 12, 130 * side], at: [0, 0, 8], near: 40, far: 260, radius: 60 }, 1.5), l = name(r.inward(quick, v)); assert.ok(l.includes('fly') && l.includes('balance')); assert.ok(l.lastIndexOf(first) < l.indexOf(last), `seen from ${side > 0 ? 'above' : 'below'}: ${l}`); assert.deepEqual(name(r.inward([...quick].reverse(), v)), l, 'in whatever order they come'); }
  }
  assert.ok(both >= 12, `both move in ${both} pictures`);
  /* smears, veils and sheets lie in the same order: height of their middle, on the same axis which of them is nearer */ const v = r.look(CAM, 1.5), at = (z, o = {}) => ({ m: M4.tr(3, 2, 0), lo: [-4, -4, z - 1], hi: [4, 4, z + 1], c: [0, 0, 0], ...o }), veil = (z, o = {}) => ({ m: M4.tr(3, 2, 0), lo: [-4, -4, z], hi: [4, 4, z], c: [0, 0, z], veil: {}, ...o }), l = [at(9), veil(2), at(5), veil(-3), veil(14)]; const heights = v => [...r.inward(l, v)].map(i => i.veil ? i.c[2] : i.lo[2] + 1); assert.deepEqual(heights(v), [-3, 2, 5, 9, 14]); assert.deepEqual(heights(r.look({ ...CAM, eye: [0, 0, -100] }, 1.5)), [14, 9, 5, 2, -3]);
  /* on an axis that lies across the view all are equally far, there the way along the axis counts */ const lying = M4.chain(M4.tr(0, 0, 0), M4.ry(Math.PI / 2)), q = [-6, 1, 7].map(z => ({ m: lying, lo: [-2, -2, z], hi: [2, 2, z], c: [0, 0, z], veil: {} })), from = x => [...r.inward(q, r.look({ ...CAM, eye: [x, 0, 100] }, 1.5))].map(i => i.c[2]); assert.deepEqual(from(60), [-6, 1, 7]); assert.deepEqual(from(-60), [7, 1, -6]);
});

test('where blurred parts reach into each other the first one is drawn in layers, as long as they do', () => {
  const r = Object.create(X.Renderer.prototype), v = r.look(CAM, 1.5, 1200, 800), wheel = (id, x, r1, z, o = {}) => ({ id, m: M4.tr(x, 0, 0), lo: [-r1, -r1, z], hi: [r1, r1, z + 1], c: [0, 0, z + .5], mesh: {}, mat: {}, alpha: .99, veil: { box: [r1 * .8, r1, z, z + 1], join: [0, 0], solids: [] }, ...o }), names = l => [...l].map(i => i.id), foes = i => i.foes ? names(i.foes) : null;
  const a = wheel('a', -5, 6, 0), b = wheel('b', 5.2, 5, .2), c = wheel('c', 30, 6, 0), l = r.inward([a, b, c], v), [p, q] = [a, b].sort((x, y) => l.indexOf(x) - l.indexOf(y)); assert.deepEqual([foes(p), foes(q), foes(c)], [[q.id], null, null], 'only the first one of the two is taken to pieces');
  /* a sheet of swinging parts cannot be, so it comes after the wheel */ const sheet = { id: 's', m: M4.id(), lo: [0, -2, -1], hi: [4, 2, 2], c: [2, 0, .5], copies: 24, mat: {} }; { const l = names(r.inward([sheet, b], v)); assert.deepEqual(l, ['b', 's']); assert.deepEqual(foes(b), ['s']); }
  /* as soon as they part again nothing of that is left */ b.m = M4.tr(9, 0, 0); r.inward([a, b, c], v); assert.deepEqual([a, b, c].map(foes), [null, null, null]);
  /* one above the other they do not matter to each other, pieces of the same part with solid metal between them neither */ const d = wheel('d', -5, 6, 3); r.inward([a, d], v); assert.deepEqual([a, d].map(foes), [null, null]); const arms = { ...wheel('w', 0, 5, 0), veil: { box: [1, 5, 0, 1], join: [0, 0], solids: [[5, 6, 0, 1]] } }, teeth = { ...wheel('w', 0, 7, 0), veil: { box: [6, 7, 0, 1], join: [0, 0], solids: [[5, 6, 0, 1]] } }; r.inward([arms, teeth], v); assert.deepEqual([arms, teeth].map(foes), [null, null]); teeth.veil.solids = arms.veil.solids = []; { const side = r.look({ ...CAM, eye: [100, 0, 3] }, 1.5, 1200, 800), l = r.inward([arms, teeth], side); assert.deepEqual([...l].map(i => [i.whole || i, i.cut || 0]), [[teeth, -1], [arms, 0], [teeth, 1]].map(x => [x[0], x[1]]), 'without it one is seen through the other'); }
  /* the layers follow the parts that lie between them: what lies behind them all, then the other one, then what is in front of it */ const log = [], x = wheel('x', 0, 5, 0, { at: [0, 0, 1, 1] }), y = wheel('y', 8, 5, 0, { at: [.4, 0, 1, 1] }), z = wheel('z', 60, 5, 0, { at: [0, 0, 1, 1] }); x.foes = [y]; const t = Object.assign(Object.create(X.Renderer.prototype), { gl: card(), shade() {}, clip: b => log.push('in ' + b.map(n => +n.toFixed(2)).join()), part: (i, common, go) => log.push(i.id + go) }); t.decals([x, y, z], v, { size: [100, 100] }); assert.deepEqual(log, ['x0', 'y0', 'in 0.4,0,1,1', 'x1', 'z0'], 'and only where both are seen');
  /* the real clocks: in every one some teeth mesh while both wheels whirl */ for (const id of IDS) { const e = loaded(id); e.speed = 3600; if (e.S.act) e.S.act = 0; const l = watch(e, .2).at(-1).filter(i => i.veil), R = e.M.radius, w = r.look({ ...CAM, eye: [0, 0, 6 * R], radius: R, near: R, far: 12 * R }, 1.5); const o = r.inward(l, w), some = o.filter(i => i.foes); assert.ok(some.length > 0 && some.every(i => i.foes.length <= 4 && i.foes.every(f => o.indexOf(f) > o.indexOf(i))), `${id}: ${some.length}`); }
});

test('a blurred ring that goes round another part is drawn in two pieces: behind it and in front of it', () => {
  const r = Object.create(X.Renderer.prototype), from = eye => r.look({ ...CAM, eye }, 1.5, 1200, 800), ring = (id, box, o = {}) => ({ id, m: M4.id(), lo: [-box[1], -box[1], box[2]], hi: [box[1], box[1], box[3]], c: [0, 0, (box[2] + box[3]) / 2], mesh: {}, mat: {}, alpha: .99, veil: { box, join: [0, 0], solids: [] }, ...o }), names = l => [...l].map(i => i.id + (i.cut ? i.cut > 0 ? '+' : '-' : '')).join(' ');
  const rim = ring('rim', [8, 10, 0, 2]), hub = ring('hub', [1, 3, 0, 2]), side = from([60, 5, 1]); let l = r.inward([rim, hub], side); assert.equal(names(l), 'rim- hub rim+'); assert.ok(l[0].whole === rim && l[2].whole === rim && l[1] === hub);
  /* the pieces of the last picture become one ring again */ assert.equal(names(r.inward(l, side)), 'rim- hub rim+'); l = r.inward(l, from([3, 2, 100])); assert.ok(!names(l).match(/[-+]/), `from above nothing hides anything: ${names(l)}`); assert.ok(l.includes(rim));
  /* what stands out of it is only in front of the far side or only behind the near one, for that no cut is needed */ for (const [z, eye, want] of [[4, [60, 0, 30], 'rim hub'], [-6, [60, 0, 30], 'hub rim'], [4, [60, 0, -30], 'hub rim'], [-6, [60, 0, -30], 'rim hub']]) assert.equal(names(r.inward([rim, ring('hub', [1, 3, z, z + 2])], from(eye))), want, `${z}, ${eye}`);
  /* a sheet cannot be drawn in layers: the ring that it reaches into stays whole and is drawn in layers itself, whatever else it goes round */ const sheet = { id: 's', m: M4.id(), lo: [5, -2, .5], hi: [9, 2, 1.5], c: [7, 0, 1], copies: 24, mat: {} }; l = r.inward([rim, hub, sheet], side); assert.ok(l.includes(rim) && rim.foes.includes(sheet) && l.indexOf(sheet) > l.indexOf(rim), names(l));
  /* the two rollers of a balance touch each other: one above the other, with the pallets reaching between them */ const low = ring('b', [.63, .9, 1.18, 1.5]), high = ring('b', [1.05, 1.33, 1.48, 2.17]); for (const [eye, want] of [[[30, 0, 40], [low, high]], [[30, 0, -40], [high, low]]]) for (const q of [[low, high], [high, low]]) assert.deepEqual([...r.inward(q, from(eye))].map(i => want.indexOf(i)), [0, 1], `${eye}`);
  /* a stone, its setting and a disc that lies on it all turn together: the nearer of the last two is the one on the eye's side of the plane between them, also when the eye is as high as one of them, and the stone shows in the gaps of its setting */ const own = (box, dense) => { const q = ring('p', box); q.veil.dense = dense; return q; }, setting = own([.39, .98, 0, .65], .42), disc = own([.31, .8, .62, 1.21], .11), stone = own([.42, .49, .25, .4], .05);
  for (const [z, want] of [[-40, [disc, setting, stone]], [.5, [disc, setting, stone]], [.63, [disc, setting, stone]], [.64, [setting, stone, disc]], [1, [setting, stone, disc]], [40, [setting, stone, disc]]]) for (const q of [[setting, disc, stone], [stone, disc, setting], [disc, stone, setting]]) { const got = [...r.inward(q, from([3, .1, z]))].map(i => want.indexOf(i.whole || i)); assert.deepEqual(got, [0, 1, 2], `the eye at height ${z}`); }
});

test('every place of a ring belongs to one of its two pieces, and each piece gets the triangles for it', () => {
  const chance = dice(17), r = Object.create(X.Renderer.prototype); let places = 0; const kept = [0, 0];
  for (let n = 0; n < 40; n++) {
    const r1 = 1 + 9 * chance(), r0 = r1 * (.1 + .85 * chance()), z0 = -chance(), z1 = z0 + .1 + chance(), g = X.ring([r0, r1, z0, z1], true, true, n % 3 ? .1 * Math.min(r1 - r0, z1 - z0) : 0), box = [r0, r1, z0, z1], a = chance() * TAU, far = r1 * (1.05 + 5 * chance()), eye = [far * Math.cos(a), far * Math.sin(a), n % 4 ? (chance() - .5) * 8 * r1 : (z0 + z1) / 2], mesh = { count: g.i.length, turn: g.turn };
    r.pass = { v: { cam: { eye } } }; const drawn = [-1, 1].map(cut => { const has = new Uint8Array(g.i.length / 3); for (const [a, k] of r.half({ m: M4.id(), mesh, cut, veil: { box } }).ranges) for (let j = a / 3; j < (a + k) / 3; j++) has[j]++; return has; }); assert.ok(drawn.every(h => h.every(x => x < 2)), 'none is drawn twice');
    MIXED.set({ uVo: [...eye, 0], uVr: box }); for (let q = 0; q < 160; q++) { const t = Math.floor(chance() * g.i.length / 3), [A, B, C] = [0, 1, 2].map(j => [0, 1, 2].map(c => g.v[8 * g.i[3 * t + j] + c])), u = chance(), w = chance() * (1 - u), P = A.map((x, i) => x + u * (B[i] - x) + w * (C[i] - x)), N = cross(less(B, A), less(C, A)); if (N[0] * (eye[0] - P[0]) + N[1] * (eye[1] - P[1]) + N[2] * (eye[2] - P[2]) <= 0 || Math.abs(P[0] * eye[0] + P[1] * eye[1] - r0 * r0) < 1e-6) continue;
      const mine = [-1, 1].map(cut => !MIXED.set({ uCut: cut, vL: P }).call('other')); assert.equal(mine[0] + mine[1], 1, 'one of the two'); places++; const k = mine[0] ? 0 : 1; kept[k]++; assert.equal(drawn[k][t], 1, `the piece ${k ? 'before' : 'behind'} the hollow has its triangle`); }
  }
  assert.ok(places > 1500 && Math.min(...kept) > 300, `${kept}`);
});

test('what is seen through the hollow of a ring is drawn before the side that is nearer', () => {
  const chance = dice(23); let both = 0; for (let n = 0; n < 60; n++) {
    const r1 = 5, r0 = 1.5 + 3 * chance(), z1 = .5 + chance(), g = X.ring([r0, r1, 0, z1], true, true, n % 2 ? .08 : 0), F = facets(g); for (let k = 0; k < 12; k++) {
      const a = chance() * TAU, o = [20 * Math.cos(a), 20 * Math.sin(a), z1 / 2 + (chance() - .5) * 8], to = [(chance() - .5) * 2 * r0, (chance() - .5) * 2 * r0, z1 * chance()], d = less(to, o).map(x => 2 * x), hits = []; for (let t = 0; t < F.length; t += 9) { const T = F.subarray(t, t + 9); if (!meets(T, o, d)) continue; const N = cross(T.slice(3, 6), T.slice(6, 9)), w = N[0] * d[0] + N[1] * d[1] + N[2] * d[2]; if (w < 0) hits.push([(N[0] * (T[0] - o[0]) + N[1] * (T[1] - o[1]) + N[2] * (T[2] - o[2])) / w, t]); }
      hits.sort((p, q) => q[0] - p[0]); for (let i = 1; i < hits.length; i++) if (hits[i - 1][0] - hits[i][0] > 1e-3) { both++; assert.ok(hits[i - 1][1] < hits[i][1], 'the farther one first'); } } }
  assert.ok(both > 200, `${both} rays meet both sides`);
  /* the greater part of a large ring is drawn with the simple program; the rest lies nearer to the axis and so comes first, too */ const log = [], P = { ring: 'ring', bare: 'bare', mixed: 'mixed' }, r = Object.assign(Object.create(X.Renderer.prototype), { pass: { o: {} }, gl: card({ uniform2f: (k, ...v) => { if (k === 'uZone') log.push(v); } }), P, q: new Float32Array(20), u: new Proxy({}, { get: (_, k) => k }), use: p => log.push(p), dark: () => [[0, 0, 1, 1], 3], points: () => 1e6, inside: () => false, ringed() {}, mesh() {}, bind() {} }), it = { m: M4.id(), mat: { col: [1, 1, 1], metal: 1, rough: .2 }, alpha: .99, sway: [0, 9], veil: { box: [2, 5, 0, 1], tex: {} } };
  r.part(it, false, 0); assert.deepEqual(log, ['ring', [0, 9], 'bare', [9, 1e30]]); log.length = 0; r.points = () => 1e4; r.part(it, false, 0); assert.deepEqual(log, ['ring', [0, 1e30]], 'a small one at once'); log.length = 0; r.dark = () => [[0, 0, 1, 1], 0]; r.part(it, false, 0); assert.deepEqual(log, ['bare', [0, 1e30]]); log.length = 0; it.foes = [it]; r.part(it, false, 0); assert.equal(log[0], 'mixed');
});

/* where a ray is in a ring, for a wall and what is seen through the hollow: [from, to] */ const ways = (o, d, [r0, r1, z0, z1]) => { const a = d[0] ** 2 + d[1] ** 2, b = o[0] * d[0] + o[1] * d[1], root = r => { const q = b * b - a * (o[0] ** 2 + o[1] ** 2 - r * r); return q > 0 ? [(-b - Math.sqrt(q)) / a, (Math.sqrt(q) - b) / a] : null; }, z = [(z0 - o[2]) / d[2], (z1 - o[2]) / d[2]].sort((p, q) => p - q), out = root(r1), hole = root(r0); if (!out) return []; const s = Math.max(out[0], z[0], 0), t = Math.min(out[1], z[1]); return (hole ? [[s, Math.min(t, hole[0])], [Math.max(s, hole[1]), t]] : [[s, t]]).filter(([p, q]) => q > p); };
test('in the real clocks the nearer one of two blurred parts is drawn later, whatever the view', () => {
  const chance = dice(31), r = Object.create(X.Renderer.prototype), off = {}; let pairs = 0, wrong = 0, pieces = 0;
  /* a stone and its setting turn together, so neither is before the other */ const set = (a, b) => { const [r0, r1, z0, z1] = a.veil.box, [s0, s1, y0, y1] = b.veil.box; return a.id === b.id && r0 < s1 && s0 < r1 && Math.min(z1, y1) - Math.max(z0, y0) > .5 * Math.min(z1 - z0, y1 - y0); };
  for (const id of IDS) for (const speed of [60, 3600]) { const e = loaded(id); e.speed = speed; if (e.S.act) e.S.act = 0; const l = watch(e, .3).at(-1).filter(i => i.veil), C = e.M.radius, inv = new Map(l.map(i => [i, M4.inv(i.m)]));
    for (let k = 0; k < 16; k++) { const it = l[Math.floor(chance() * l.length)], at = M4.apply(it.m, it.c), a = chance() * TAU, up = (chance() - .5) * (k % 2 ? .4 : 2.8), far = C * (.3 + 2 * chance()), eye = [at[0] + far * Math.cos(a) * Math.cos(up), at[1] + far * Math.sin(a) * Math.cos(up), at[2] + far * Math.sin(up)], v = r.look({ ...CAM, eye, at, up: [0, 0, 1], fov: 1, near: .01 * far, far: 9 * C, radius: C }, 1.5, 1500, 1000), o = r.inward(l, v), place = new Map(o.map((i, n) => [i, n])); pieces += o.filter(i => i.cut).length;
      for (let n = 0; n < 40; n++) { const q = l[Math.floor(chance() * l.length)], s = chance() * TAU, [r0, r1, z0, z1] = q.veil.box, w = r0 + chance() * (r1 - r0), P = M4.apply(q.m, [w * Math.cos(s), w * Math.sin(s), z0 + chance() * (z1 - z0)]), D = less(P, eye).map(x => 2 * x), T = v.VP, W = T[3] * P[0] + T[7] * P[1] + T[11] * P[2] + T[15]; if (W <= 0 || Math.abs(T[0] * P[0] + T[4] * P[1] + T[8] * P[2] + T[12]) > W || Math.abs(T[1] * P[0] + T[5] * P[1] + T[9] * P[2] + T[13]) > W) continue; /* not in the picture */
        const met = l.flatMap(i => { const m = inv.get(i), E = M4.apply(m, eye), F = less(M4.apply(m, along(eye, D, 1)), E), [h0] = i.veil.box; return ways(E, F, i.veil.box).map(([p, q]) => { const x = along(E, F, p), cut = E[0] * x[0] + E[1] * x[1] < h0 * h0 ? -1 : 1; return { i, p, q, n: o.findIndex(j => j === i || j.whole === i && j.cut === cut) }; }); });
        for (const x of met) for (const y of met) { if (x.i === y.i || set(x.i, y.i) || x.p < y.q || x.q - x.p < 1e-4 || y.q - y.p < 1e-4) continue; /* x lies behind y */ const [f, g] = [o[x.n], o[y.n]]; assert.ok(f && g); if ((f.foes || []).includes(g) || (g.foes || []).includes(f)) continue; pairs++; if (x.n > y.n) { wrong++; const w = `${id}: ${[x, y].map(z => e.M.parts[z.i.id - 1].id + ' ' + z.i.veil.box.map(b => b.toFixed(2))).join(' before ')}`; off[w] = (off[w] || 0) + 1; } } } } }
  assert.ok(pairs > 5000 && pieces > 50, `${pairs} pairs, ${pieces} pieces`); assert.ok(wrong < .004 * pairs, `${wrong} of ${pairs}: ${Object.entries(off).sort((p, q) => q[1] - p[1]).slice(0, 12).map(x => x.join(' ')).join('; ')}`);
});

test('where nothing darkens a ring and nothing solid is in it, all its programs draw the same', () => {
  const chance = dice(41); let places = 0, seen = 0; for (const id of IDS) for (const { v } of hoops(id)) { if (chance() < .5) continue; const tex = picture(v.tex.d), r1 = v.box[1], o = { from: chance(), w: .4 + chance(), k: chance() < .5 ? 0 : 1 };
    for (let k = 0; k < 4; k++) { const { P, D } = shot(v.mesh, chance), eye = along(P, D, -(2 + 40 * chance()) * r1), l = [RINGS, BARE, MIXED].map(s => { handed(s, blurred(v, tex, o), eye).set({ vL: P, vO: P }); const part = [...s.call('share')]; return part.concat([...s.get('way')]); }); places++; if (l[0][0] > .01) seen++; for (const q of l.slice(1)) assert.deepEqual(q, l[0], `${id}: ${v.box}`); } }
  /* beside the rectangle where there are shadows nobody asks how far the light goes */ for (const s of [RINGS, MIXED]) { s.set({ uDark: [2, 2, -2, -2], vS: [.2, .1, .3, 1], vA: [1, 1, 1, .7], uBias: [0, 0], uTwo: 0, uShPx: [1, 1], uSh: null, uSh2: null }); assert.equal(s.call('lamp'), 1); } assert.equal(BARE.call('lamp'), 1);
  assert.ok(places > 200 && seen > 100, `${places} places, ${seen} of them blurred metal`);
});

test('a blurred plate reaches as far as the rim that is fastened to it, and does not stand in it', () => {
  let n = 0; for (const id of IDS) for (const { p, v: a } of hoops(id)) for (const { p: q, v: b } of hoops(id)) { if (p !== q || a === b || !(b.join[1] > b.join[0])) continue; const [R, , z0, z1] = b.box, [, , y0, y1] = a.box; if (a.box[0] >= R || a.box[1] < R - 1e-6 || y0 < z0 || y1 > z1) continue; n++;
    const far = [0, 0]; for (let k = 0; k < a.mesh.v.length; k += 8) { const [x, y, z] = [0, 1, 2].map(c => a.mesh.v[k + c]), r = Math.hypot(x, y), d = r - R; if (Math.abs(z - y0) < 1e-6) far[0] = Math.max(far[0], r); if (Math.abs(z - y1) < 1e-6) far[1] = Math.max(far[1], r); assert.ok(d < 1e-4 * R || Math.min(z - z0, z1 - z) < 1e-4 || d + Math.min(z - z0, z1 - z) < b.b + 1e-3, `${id}, ${p.id}: at ${r.toFixed(3)}, ${z.toFixed(3)} it stands in the rim from ${R.toFixed(3)}`); }
    assert.ok(Math.min(...far) > R - 1e-4 * R, `${id}, ${p.id}: the faces end at ${far}, the rim begins at ${R}`); }
  assert.ok(n > 0, `${n} plates`);
});

test('where a ring is drawn without looking for shadows and solid parts there are none', () => {
  const chance = dice(23), gl = new Proxy({}, { get: () => () => {} }), faces = new Map(), count = { held: 0, bare: 0, clear: 0, lit: 0, dark: 0 }, solid = i => { if (!faces.has(i.mesh)) faces.set(i.mesh, facets(i.mesh.i ? i.mesh : { v: [], i: [] } /* a spring, bent anew for every picture */)); return faces.get(i.mesh); };
  /* what of the solid parts l is met on the way D from P */ const met = (l, P, D) => l.find(i => { const o = M4.apply(i.inv, P), d = less(M4.apply(i.inv, along(P, D, 1)), o); if (i.lo) { let a = 0, b = 1; for (let k = 0; k < 3; k++) { const s = d[k] || 1e-12, x = (i.lo[k] - o[k]) / s, y = (i.hi[k] - o[k]) / s; a = Math.max(a, Math.min(x, y)); b = Math.min(b, Math.max(x, y)); } if (a > b) return false; } return meets(solid(i), o, d); });
  for (const id of IDS) for (const speed of [60, 3600]) { const e = loaded(id); e.speed = speed; const all = watch(e, .3).at(-1), C = e.M.radius, every = all.filter(i => i.alpha >= .995 && !i.mat.blend && i.mesh && i.mesh.count).map(i => ({ ...i, inv: M4.inv(i.m) })), l = all.filter(i => i.veil), name = i => i.id ? e.M.parts[i.id - 1].id : 'a piece', nests = new Map();
    /* corners of solid parts that lie in a ring, in its frame */ const nest = it => { if (!nests.has(it)) { const [r0, r1, z0, z1] = it.veil.box, inv = M4.inv(it.m), d = 1e-3 * r1; nests.set(it, every.flatMap(i => { const m = M4.mul(inv, i.m), F = solid(i), o = []; if (i.lo) { const c = M4.apply(m, [0, 1, 2].map(k => (i.lo[k] + i.hi[k]) / 2)), b = Math.hypot(...less(i.hi, i.lo)) / 2; if (Math.hypot(c[0], c[1]) - b > r1 || c[2] - b > z1 || c[2] + b < z0) return o; }
      for (let k = 0; k < F.length; k += 9) { const p = M4.apply(m, [F[k], F[k + 1], F[k + 2]]), r = Math.hypot(p[0], p[1]); if (r > r0 + d && r < r1 - d && p[2] > z0 + d && p[2] < z1 - d) o.push({ i, p, r }); } return o; })); } return nests.get(it); };
    for (let k = 0; k < 9; k++) { /* most of the other parts may be hidden */ const rare = .1 + .3 * (k % 3), gone = new Set(e.M.parts.map((_, i) => i + 1).filter(() => chance() > rare)), hard = every.filter(i => !gone.has(i.id)), a = chance() * TAU, up = (chance() - .3) * 2, far = C * (.8 + 2 * chance()), eye = [far * Math.cos(a) * Math.cos(up), far * Math.sin(a) * Math.cos(up), far * Math.sin(up)], r = Object.assign(Object.create(X.Renderer.prototype), { gl, big: 4096, fbo: {}, top: {}, casts: {}, shadowInit() {}, fresh() {}, shapes() {} }), v = r.look({ ...CAM, eye, at: [0, 0, 0], up: [0, 0, 1], fov: 1, near: .01 * far, far: 9 * C, radius: C }, 1.5, 1500, 1000);
      r.shadow('shS', 2048, hard, v); r.pass = { v, o: { map: 'shS', size: [1500, 1000], solids: hard.map(i => r.around(i)) } };
      for (const it of l) { const [r0, r1, z0, z1] = it.veil.box, [[u0, v0, u1, v1], edge] = r.dark(it), [free, full] = r.space(it), inv = M4.inv(it.m), E = M4.apply(inv, eye), what = `${id} at ${speed}, ${name(it)} ${it.veil.box.map(x => x.toFixed(2))}`;
        const held = nest(it).filter(q => !gone.has(q.i.id)); for (const { i, r: at } of held) { count.held++; assert.ok(at < free + 2e-3 * r1 || at > full - 2e-3 * r1, `${what}: ${name(i)} is in the ring at ${at}, between ${free} and ${full}`); }
        for (let n = 0; n < 9; n++) { const s = chance() * TAU, w = Math.sqrt(r0 * r0 + chance() * (r1 * r1 - r0 * r0)), Q = n > 5 && held.length ? held[Math.floor(chance() * held.length)].p /* a way that leads to something solid */ : [w * Math.cos(s), w * Math.sin(s), z0 + chance() * (z1 - z0)], F = less(Q, E).map(x => 2 * x), [first] = ways(E, F, it.veil.box); if (!first) continue; const [p, q] = first, P = along(E, F, p), D = F.map(x => x * (q - p)), W = M4.apply(it.m, P), way = less(M4.apply(it.m, along(P, D, 1)), W), at = Math.hypot(P[0], P[1]), to = Math.hypot(P[0] + D[0], P[1] + D[1]), long = Math.hypot(D[0], D[1]);
          const shade = met(hard, along(W, v.L, 1e-3 * r1), v.L.map(x => 4 * C * x)), T = v.LVP, [x, y] = [0, 1].map(k => (T[k] * W[0] + T[k + 4] * W[1] + T[k + 8] * W[2] + T[k + 12] + 1) / 2), stop = met(hard, along(W, way, .002), way.map(x => .996 * x));
          if (shade) { count.dark++; assert.ok(at < edge, `${what}: ${name(shade)} takes the light at ${at}, but beyond ${edge} nothing should`); assert.ok(x > u0 && x < u1 && y > v0 && y < v1, `${what}: the shadow of ${name(shade)} lies outside the rectangle where it is looked for`); } else count.lit++;
          if (at > edge) { count.bare++; assert.ok(!stop, `${what}: ${stop && name(stop)} is in the ring at ${at}, beyond ${edge}`); }
          if (Math.max(at, to) < full && Math.min(at, to) - .5 * long > free) { count.clear++; assert.ok(!stop, `${what}: ${stop && name(stop)} is in the ring between ${free} and ${full}`); } } } } }
  assert.ok(Object.values(count).every(n => n > 400), JSON.stringify(count));
});

test('a moving part is drawn only where it can be seen, for what hides it elsewhere is not looked for', () => {
  const done = () => {}, log = [], r = Object.create(X.Renderer.prototype), v = r.look(CAM, 1.6, 1600, 1000), item = (id, x, o) => ({ key: id, id, mesh: { count: 3 }, turn: 0, alpha: 1, hot: 0, mat: {}, moves: true, c: [0, 0, 0], lo: [-9, -9, -1], hi: [9, 9, 1], m: M4.pose(x, 0, 0, 0), ...o }), still = { v, w: 1600, h: 1000, has: new Set(), known: new Map(), clean: false, span: null };
  Object.assign(r, { gl: card(), still, flow: 0, gap: 16, hdr: true, w: 1600, h: 1000, size: {}, fbo: {}, tex: {}, top: {}, P: {}, lids: [], rooms: new Map(), racing: () => [], join: done, clip: b => log.push(b), part: i => log.push(i.id) }); for (const k of ['answers', 'postInit', 'ask', 'spans', 'surface', 'glow', 'shine', 'shadow', 'samples', 'fresh', 'shapes', 'shade', 'each', 'take', 'veil', 'full', 'dim', 'outline', 'bind', 'target', 'sum', 'plan', 'occlusion', 'lay', 'trail']) r[k] = done;
  const see = [.45, .45, .55, .55]; still.known.set('square', { view: see, fall: null }); still.known.set('gone', { view: null, fall: null }); let turn = 0; const step = () => { log.length = 0; turn += .1; r.added([item('square', 0, { m: M4.pose(0, 0, 0, turn) }), item('gone', 0, { m: M4.pose(0, 0, 0, turn) }), item('free', 0, { m: M4.pose(0, 0, 0, turn) })], [], CAM, { bg0: [0, 0, 0], bg1: [0, 0, 0] }); return log.slice(); }; step(); const l = step(), before = id => l[l.indexOf(id) - 1];
  assert.ok(l.includes('square') && l.includes('free')); assert.ok(!l.includes('gone'), 'what is hidden altogether is left out'); assert.ok(before('square').every((x, i) => i < 2 ? x >= see[i] - 1e-9 : x <= see[i] + 1e-9), `${before('square')}`); assert.ok(before('free')[2] - before('free')[0] > .15, 'one of which nothing is known everywhere');
  r.samples = () => ({ f: 'multisample' }); r.gl.clear = () => log.push('clear');
  const seq = step(), clipped = seq[seq.indexOf('clear') - 1];
  assert.ok(Array.isArray(clipped) && clipped[2] - clipped[0] < 1, 'a partial resolve also clears only the updated area');
  r.flow = X.SHARP; r.racing = () => assert.fail('expensive motion trails on the lowest native preset');
  assert.ok(step().includes('free'));
});

test('what shines at rest glows only as far as no moving part keeps the lamp from it', () => {
  const F = glsl(X.FS_BLOOM), glow = (light, key, shade, o = {}) => F.set({ uv: [.5, .5], uT: { look: () => [light, light, light, 1] }, uM: { look: () => [0, 0, 0, 0] }, uKy: { look: () => [key, 0, 0, 1] }, uDim: { look: () => [shade, 0, 0, 1] }, uPx: [.01, .01], uMs: [1, 1], uMode: 0, uMv: 0, uDk: 1, ...o }).call('main') === glsl.GONE ? null : F.get('o')[0]; const full = glow(4, .1, 1); assert.ok(full > 3, `${full}`); assert.ok(glow(4, .1, 0) < .02, 'in the shadow only a tenth of its light is left'); assert.ok(glow(4, .1, .5) < full && glow(4, .1, .5) > glow(4, .1, .2)); near(glow(4, 1, 0), full, 1e-9, 'light that does not come from the lamp stays'); near(glow(4, .1, 0, { uDk: 0 }), full, 1e-9, 'without moving shadows');
  /* a moving part in front of it */ assert.ok(glow(4, .1, 1, { uMv: 1, uM: { look: () => [.1, .1, .1, 1] } }) < .02);
});

test('see-through parts are blurred like solid ones: same veils, same sheets, only faint', () => {
  for (const id of IDS) {
    const see = ghost => { const e = loaded(id), { M } = e; if (ghost) e.targetAlpha = () => .1; e.speed = 600; if (e.S.act) e.S.act = 0; const l = watch(e, .12).at(-1); return { e, M, l }; }, a = see(false), b = see(true), part = (s, l) => l.map(i => `${i.id}/${s.M.parts[i.id - 1].meshes.findIndex(q => q.mesh === i.like)}/${i.veil.q[0].toFixed(3)}`).sort();
    const [va, vb] = [a, b].map(s => s.l.filter(i => i.veil)); assert.ok(va.length > 3); assert.deepEqual(part(b, vb), part(a, va), `${id}: the same wheels are blurred`); assert.ok(vb.every(i => i.faint && Math.abs(i.alpha - .1) < 1e-9 && i.mat.blend)); assert.ok(va.every(i => !i.faint && i.alpha > .9));
    const [sa, sb] = [a, b].map(s => s.l.filter(i => i.copies)); assert.equal(sb.length, sa.length); for (const s of sb) { assert.ok(s.faint && Math.abs(s.alpha - .1) < 1e-9); assert.equal(s.stand.length, s.pieces); assert.ok(s.stand.every(i => i.alpha === s.alpha)); } assert.ok(sa.every(s => !s.faint)); assert.ok(!sb.some(s => sa.some(o => o.key === s.key)), 'each has a sheet of its own');
    /* they go to a list of their own, the farthest first; they cast no shadow and are not chosen by the pointer */
    const r = Object.create(X.Renderer.prototype), v = r.look({ ...CAM, eye: [0, 0, 6 * b.M.radius], radius: b.M.radius, near: b.M.radius, far: 12 * b.M.radius }, 1.5), l = r.sorted(b.l, v), all = r.sorted(a.l, v); assert.ok(l.mist.length >= vb.length * .8 && l.mist.every(i => i.faint)); assert.equal(l.solid.length + l.decal.length, 0); assert.equal(all.mist.length, 0); assert.ok(all.decal.length >= va.length * .8); assert.deepEqual([...r.inward(l.mist, v)], [...l.mist]);
    const drawn = []; Object.assign(r, { gl: card(), P: { flat: { p: {}, u: {} } }, faces: m => drawn.push(m) }); r.ids(b.l, v.VP, .6); assert.equal(drawn.length, 0, 'one looks through them'); assert.equal(r.height(b.l, v.VP), 1, 'nothing casts a shadow');
  }
  /* a part that fades to see-through does not jump: up to the last moment it is a solid one */ const e = loaded('manual'), wheel = e.M.by.escapewheel; e.speed = 600; let t = 1; const was = e.targetAlpha; e.targetAlpha = p => p === wheel ? t : was.call(e, p); watch(e, .3); t = .1; const seen = []; for (let i = 0; i < 90; i++) { const [l] = watch(e, 1 / 61), q = l.filter(i => i.id === wheel.n && i.veil); assert.ok(q.length, 'always a veil'); seen.push([q[0].alpha, q[0].faint]); } assert.ok(seen.every(([x], i) => !i || x <= seen[i - 1][0] + 1e-9)); assert.ok(Math.abs(seen.at(-1)[0] - .1) < .01 && seen.at(-1)[1]);
});

test('something blurred and see-through hides what is behind it only for its share of the time', () => {
  const log = [], gl = card({ SAMPLE_ALPHA_TO_COVERAGE: 'coverage', enable: k => { if (k === 'coverage') log.push('on'); }, disable: k => { if (k === 'coverage') log.push('off'); }, colorMask: a => log.push(a ? 'colour' : 'depth') }), at = z => ({ m: M4.tr(0, 0, 0), c: [0, 0, z], lo: [-1, -1, z], hi: [1, 1, z], mesh: {}, mat: { col: [1, 1, 1], metal: 1, rough: .3 } }), veil = { ...at(1), alpha: .1, faint: true, veil: { q: [1, 0, 1, 0], r: [0, 1, 0], tex: 't' } }, smear = { ...at(2), alpha: .1, faint: true, list: [], sheet: { name: 'copies' } }, sheet = { ...at(3), alpha: .05, faint: true, copies: 8, sheet: { name: 'sheet' } }, plain = { ...at(0), alpha: .1 };
  for (const grid of [false, true]) {
    const r = Object.assign(Object.create(X.Renderer.prototype), { gl, pass: { v: { VP: M4.id(), cam: CAM }, o: { size: [8, 8] }, n: 1 }, P: { main: { p: 1, u: {} }, lite: { p: 2, u: {} }, hide: { p: 3, u: {} } }, use(p) { this.now = p; this.u = p.u; }, bind() {}, ringed: (u, i) => assert.equal(i, veil), mesh: () => log.push('hides'), part: (i, common) => log.push(i === plain ? 'plain' : `veil ${!!common}`), lay: (s, only, g) => log.push(`${s.name} ${only} ${!!g}`) }); log.length = 0; r.veil([plain], false, [veil, smear, sheet], grid);
    const i = log.indexOf('colour'), depth = log.slice(0, i), colour = log.slice(i); assert.deepEqual(depth.filter(x => !/^o/.test(x)), ['depth', 'plain', 'hides', `copies 10 ${grid}`, `sheet 20 ${grid}`]); assert.deepEqual(colour.filter(x => !/^o/.test(x)), ['colour', 'plain', 'veil false', 'copies 0 ' + grid, 'sheet 0 ' + grid]);
    /* it is the smoothing of edges that does it: some samples of every point are hidden. Without it some points of a grid are. */ assert.equal(depth.includes('on'), !grid); assert.ok(depth.indexOf('on') < 0 || depth.indexOf('on') > depth.indexOf('plain') && depth.lastIndexOf('off') > depth.length - 2, 'only for them'); assert.ok(!colour.includes('on'));
  }
  /* the grid: of 16 points beside each other as many as the share asks for */ const H = glsl(X.FS_HIDE), left = a => { const l = []; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) if (H.set({ uGrid: 1, gl_FragCoord: [x + .5, y + .5, 0, 1] }).call('hide', a) !== glsl.GONE) l.push(y * 4 + x); return l; }; for (let k = 0; k <= 16; k++) assert.equal(left(k / 16).length, k); for (const k of [4, 8, 12]) for (let q = 0; q < 4; q++) assert.equal(left(k / 16).filter(i => (i >> 1 & 1) === (q & 1) && i >> 3 === q >> 1).length, k / 4, 'evenly spread: as many of every four that touch each other'); H.set({ uGrid: 0 }).call('hide', .3); assert.equal(H.get('o')[3], .3, 'otherwise the graphics card hides samples');
});

test('nothing that lies behind a smeared part is seen on it: neither its ambient occlusion nor a see-through part', () => {
  /* the shaders themselves, for grey: what the smear is brightened by is what the finished picture takes off */ const L = glsl(X.FS_LAY), out = glsl(X.FS_OUT(false)), laid = (c, a, ao, only = 0, near = .5) => L.set({ gl_FragCoord: [4.5, 4.5, 0, 1], uF: { size: [8, 8], at: () => [c * a, c * a, c * a, a] }, uD: { size: [8, 8], at: () => [near, 0, 0, 1] }, uA: even(ao), uQ: [1, 1, 0, 0], uS: [8, 8], uPx: [1 / 8, 1 / 8], uN: 1, uOnly: only, uDusk: ao < 1 ? 1 : 0, uGrid: 0 }).call('main') === glsl.GONE ? null : [...L.get('o'), L.get('gl_FragDepth')];
  assert.ok(/vec3 x=c\.rgb\*dusk\(ao,c\.rgb\)/.test(X.FS_OUT(false))); for (const ao of [.15, .25, .5, .8, 1]) for (const c of [.05, .3, .9, 1.4, 2.6, 7]) for (const a of [.2, 1]) { const o = laid(c, a, ao), x = o[0] / a, dusk = x => out.call('dusk', ao, [x, x, x]); near(o[3], a, 1e-9, 'its share stays'); near(x * dusk(x) / c, 1, .012, `occlusion ${ao}, brightness ${c}`); assert.ok(ao > .9 || dusk(c) < .97, 'otherwise it would be seen'); near(o[4], .5, 1e-9, 'as deep as the nearest copy'); }
  /* see-through parts come later: solid ones hide them where they are for more than half of the time */ assert.equal(laid(1, .45, 1, -1), null); assert.ok(laid(1, .55, 1, -1)); assert.equal(laid(1, .002, 1), null, 'next to nothing is left out'); assert.ok(laid(1, .01, 1));
  /* in the picture of the moving parts it is known before a smear is laid in */ const { NX, NY } = X, done = () => {}, cam = { ...CAM, aoRadius: 2 }, log = [];
  const r = Object.create(X.Renderer.prototype), v = r.look(cam, 1.6, 1600, 1000), arm = { count: 3 }, item = (mesh, o) => ({ key: mesh, mesh, turn: 0, alpha: 1, hot: 0, mat: {}, moves: true, id: 1, c: [0, 0, 0], lo: [-9, -9, -1], hi: [9, 9, 1], m: M4.pose(0, 0, 30, 0), ...o }), still = { v, w: 1600, h: 1000, has: new Set(), known: new Map(), clean: false, span: null };
  Object.assign(r, { gl: card({ colorMask: a => log.push(a ? 'colour' : 'depth') }), still, flow: 0, gap: 16, hdr: true, w: 1600, h: 1000, size: {}, fbo: {}, tex: {}, top: {}, P: {}, lids: [], rooms: new Map(), racing: l => l.filter(i => i.quick).map(i => ({ ...i, list: [i], at: [0, 0, 1, 1] })), occlusion: () => log.push('occlusion'), join: () => log.push('join'), trail: i => { i.sheet = { name: 'E', x: 0, y: 0, w: 9, h: 9, W: 9, H: 9 }; log.push('copies'); }, lay: (s, only = 0, grid, dusk) => log.push(`laid ${only} ${dusk}`), part: () => log.push('part') }); for (const k of ['answers', 'postInit', 'ask', 'spans', 'surface', 'glow', 'shine', 'shadow', 'samples', 'fresh', 'clip', 'shapes', 'shade', 'each', 'take', 'veil', 'full', 'dim', 'outline', 'bind', 'target', 'sum', 'plan']) r[k] = done;
  const look = { bg0: [0, 0, 0], bg1: [0, 0, 0] }, step = (l, due) => { still.shaded = due ? -1e9 : performance.now() + 1e6; still.glowed = performance.now() + 1e6; log.length = 0; r.added(l, l, cam, look); return log.filter(x => /^(occl|laid|join|copies)/.test(x)).join(', '); }; let turn = 0; const arms = quick => item(arm, { quick, m: M4.pose(0, 0, 30, turn += .1) });
  step([arms(true)], true); assert.equal(step([arms(true)], true), 'occlusion, copies, laid 0 sao, join'); assert.equal(step([arms(true)], false), 'copies, laid 0 sao, join', 'the last one still counts'); assert.equal(step([arms(false)], false), 'occlusion, join', 'as soon as it is sharp again it darkens its surroundings'); assert.equal(step([arms(true)], false), 'occlusion, copies, laid 0 sao, join', 'and as soon as it is smeared it does not any more'); assert.equal(step([arms(true)], false), 'copies, laid 0 sao, join');
  /* see-through parts are drawn later, in front of what covers its place for more than half of the time only: solid ones get into the depth of the picture */ const order = deep => { log.length = 0; r.decals([{ list: [], sheet: {} }, { copies: 9, sheet: {} }, { mat: {} }], v, { size: [8, 8], dusk: 'sao', deep }); return log.join(', '); }; assert.equal(order(false), 'laid 0 sao, laid 0 sao, part'); assert.equal(order(true), 'laid 0 sao, laid 0 sao, part, depth, laid -1 undefined, laid -1 undefined, colour');
  still.veil = true; step([arms(true)], true); assert.ok(log.includes('laid -1 undefined'), 'when something see-through is at rest'); still.veil = false; still.thin = false; step([arms(true)], true); assert.ok(!log.includes('laid -1 undefined'), 'otherwise it is not needed');
});

test('the copies that make a blur in slow time stand where the part is at their moments, and their edges are smooth together', () => {
  const V = glsl(X.VS_TRAIL), columns = m => [0, 4, 8, 12].map(c => [...m.slice(c, c + 4)]), v = Object.create(X.Renderer.prototype).look(CAM, 1.5, 1200, 800), m = M4.pose(3, -2, 5, .4), K = 24, arc = .3, W = 1200, H = 800, T = M4.mul(v.VP, m), place = q => { const p = spot(v, M4.apply(m, q)); return [p[0] * W, p[1] * H]; }, off = [], deep = [], P = [5, 1, 2];
  for (let n = 0; n < K; n++) { V.set({ aP: P, uT: columns(T), uA: columns(T), uB: columns(M4.mul(T, M4.rz(-arc))), uK: [0, K, -arc, 1 / K], uPx: [2 / W, 2 / H], gl_InstanceID: n }).call('main'); const p = V.get('gl_Position'), q = place(spinned(P, -arc * (n + .5) / K)), d = [(p[0] / p[3] * .5 + .5) * W - q[0], (p[1] / p[3] * .5 + .5) * H - q[1]]; assert.ok(Math.max(...d.map(Math.abs)) <= .5 + 1e-6, `copy ${n} is off by ${d}`); off.push(d); deep.push(V.get('vF')[1]); near(V.get('vF')[0], (n + .5) / K, 1e-9, 'how far it is from the first picture of its light to the second one'); }
  /* each is moved by another part of a point, so all together have smooth edges */ for (const c of [0, 1]) { const l = off.map(d => d[c]).sort((a, b) => a - b); assert.ok(l[0] < -.33 && l.at(-1) > .33 && l.every((x, i) => !i || x - l[i - 1] < .16), `evenly over the whole point: ${l.map(x => x.toFixed(2))}`); near(l.reduce((a, x) => a + x, 0) / K, 0, .08, 'the blur is not moved as a whole'); }
  /* every copy counts only once at every place, whatever of it lies there one behind the other: it has one depth, nearer than the copy before */ assert.ok(deep.every((z, i) => z > 0 && z < 1 && (!i || z < deep[i - 1])), `${deep}`);
});

test('a smeared part is hidden by what stands in front of it, copy by copy, and shows itself as it is seen at that moment', () => {
  const F = glsl(X.FS_TRAIL), z = .5, dot = (deep, first, second, o = {}) => F.set({ vA: [0, 0, 1], vB: [.25, 0, 1], vZ: [2 * z - 1, 1], vF: [.25, .4], gl_FragCoord: [4.5, 4.5, 0, 1], uD: { size: [9, 9], at: (x, y) => [x === 4 && y === 4 ? deep : 1, 0, 0, 1] }, uF: { size: [8, 8], linear: true, at: first }, uG: { size: [8, 8], linear: true, at: second }, uQ: [4, 4, 4, 4], uS: [8, 8], uAl: 1, uPart: 1, ...o }).call('main') === glsl.GONE ? null : F.get('o');
  const steel = () => [.6, .6, .6, 1], gold = () => [.9, .7, .2, 1], none = () => [0, 0, 0, 0]; assert.equal(dot(z - .01, steel, steel), null, 'behind a rim, for example'); assert.deepEqual(dot(z + .01, steel, steel).map(x => +x.toFixed(9)), [.6, .6, .6, 1]); near(F.get('gl_FragDepth'), .4, 1e-9, 'the depth of its copy');
  /* its light comes from pictures of the part itself at the beginning and at the end. There its own rim already hides the pins that stand behind it */ const both = dot(1, steel, gold); [.6, .6, .6].forEach((s, c) => near(both[c], s * .75 + gold()[c] * .25, 1e-9)); assert.equal(dot(1, none, none), null, 'where the part does not show there is nothing');
  const half = dot(1, () => [.3, .3, .3, .5], () => [.3, .3, .3, .5]); near(half[3], 1, 1e-9, 'a place on its edge is solid, too'); near(half[0], .6, 1e-9, 'and as bright as the metal beside it'); const thin = dot(1, () => [.06, .06, .06, .1], () => [.06, .06, .06, .1], { uAl: .1, uPart: 1 / 8 }); near(thin[3], .1 / 8, 1e-9, 'a see-through part stays see-through');
  /* what hides it is known to the renderer: parts at rest and other moving ones, whichever is nearer; with fewer points the farthest of those that lie in one, so no gap appears at an edge */ const H = glsl(X.FS_HOLD), held = (rest, move, o = {}) => { H.set({ gl_FragCoord: [2.5, 2.5, 0, 1], uD: { size: [16, 16], at: rest }, uMD: { size: [16, 16], at: move || (() => [1, 0, 0, 1]) }, uMv: move ? 1 : 0, uQ: [2, 2, 1 / 16, 1 / 16], uE: [0, 0], uMs: [1, 1], ...o }).call('main'); return H.get('gl_FragDepth'); };
  near(held(() => [.7]), .7, 1e-9); near(held(() => [.7], () => [.4]), .4, 1e-9); near(held(() => [.3], () => [.4]), .3, 1e-9); near(held((x, y) => [x === 4 && y === 4 ? .2 : .9]), .2, 1e-9, 'the point at the same place'); near(held((x, y) => [x < 5 ? .2 : .9], null, { uE: [1 / 16, 1 / 16] }), .9, 1e-9, 'the farthest one');
});

test('a pin outside on a rim that turns is not seen through the rim, neither in slow nor in fast time', () => {
  /* The real balance and the real shaders: whichever piece of it a copy shows at a place, its light is the one of the metal in front. From inside that is the rim. */
  const id = 'manual', p = clock(id).M.by.balance, lying = k => k.flat && k.flat.lying, take = f => { const l = [...p.geos.values()].flatMap(g => g.pieces.filter(f).map(k => facets(g, k.from, k.to))), F = new Float64Array(l.reduce((s, x) => s + x.length, 0)); l.reduce((n, x) => { F.set(x, n); return n + x.length; }, 0); return F; }, pins = take(lying), rest = take(k => !lying(k));
  const hits = (F, o, d) => { const l = []; for (let k = 0; k < F.length; k += 9) { const f = F.subarray(k, k + 9); if (!meets(f, o, d)) continue; const n = cross([f[3], f[4], f[5]], [f[6], f[7], f[8]]), s = n[0] * d[0] + n[1] * d[1] + n[2] * d[2]; if (s < 0) l.push((n[0] * (f[0] - o[0]) + n[1] * (f[1] - o[1]) + n[2] * (f[2] - o[2])) / s); } return l; }, first = (F, o, d) => Math.min(...hits(F, o, d), Infinity);
  const V = glsl(X.VS_TRAIL), T = glsl(X.FS_TRAIL), columns = m => [0, 4, 8, 12].map(c => [...m.slice(c, c + 4)]), W = 1600, H = 1000, arc = .06, K = 16, chance = dice(3); let hidden = 0, shown = 0, wrong = 0;
  for (const eye of [[0, -14, 16], [3, -12, -9], [0, 15, 7]]) {
    const v = Object.create(X.Renderer.prototype).look({ ...CAM, eye, at: [0, 0, 2.5], near: 1, far: 60, radius: 8 }, W / H, W, H), I = M4.inv(v.VP), ray = (x, y) => { const q = M4.apply(I, [x / W * 2 - 1, y / H * 2 - 1, 1]), w = I[3] * (x / W * 2 - 1) + I[7] * (y / H * 2 - 1) + I[11] + I[15]; return less(q.map(c => c / w), eye); };
    /* pictures of the balance alone at the beginning and at the end: 1 for a pin, 0 for everything else */ const picture = turned => ({ size: [W, H], at: (x, y) => { const o = spinned(eye, turned), d = spinned(ray(x + .5, y + .5), turned), a = first(pins, o, d), b = first(rest, o, d); return a === Infinity && b === Infinity ? [0, 0, 0, 0] : [a < b ? 1 : 0, 0, 0, 1]; } }), begin = picture(0), end = picture(arc);
    for (let k = 0; k < 900 && hidden + shown < 400; k++) {
      const n = Math.floor(chance() * K), b = -arc * (n + .5) / K, a = chance() * TAU, r = 5.05 + .55 * chance(), z = 2.2 + .55 * chance(), q = spot(v, [r * Math.cos(a), r * Math.sin(a), z]), x = Math.floor(q[0] * W) + .5, y = Math.floor(q[1] * H) + .5, o = spinned(eye, -b), d = spinned(ray(x, y), -b), behind = hits(pins, o, d), front = first(rest, o, d); if (!behind.length) continue; const near1 = Math.min(...behind);
      for (const t of behind) { V.set({ aP: along(o, d, t), uT: columns(M4.mul(v.VP, M4.id())), uA: columns(v.VP), uB: columns(M4.mul(v.VP, M4.rz(-arc))), uK: [0, K, -arc, 1 / K], uPx: [0, 0], gl_InstanceID: n }).call('main'); T.set({ vA: V.get('vA'), vB: V.get('vB'), vZ: V.get('vZ'), vF: V.get('vF'), gl_FragCoord: [x, y, 0, 1], uD: even(1), uF: begin, uG: end, uQ: [W / 2, H / 2, W / 2, H / 2], uS: [W, H], uAl: 1, uPart: 1 }); if (T.call('main') === glsl.GONE) continue; const pin = T.get('o')[0]; if (Math.abs(front - near1) < .004) continue; /* right at the edge */ if (front < near1) hidden++; else shown++; if (front < near1 ? pin > .5 : pin < .5 && t === near1) wrong++; }
    } }
  assert.ok(hidden > 60 && shown > 60, `${hidden} hidden, ${shown} shown`); assert.ok(wrong <= .03 * (hidden + shown), `${wrong} of ${hidden + shown} are wrong`);
  /* in fast time they are a ring that begins where the rim ends; the rim itself is solid */ const edge = Math.max(...loaded(id).M.by.balance.bodies.flat().map(([r]) => r)), ring = hoops(id).filter(h => h.p.id === 'balance' && h.v.lying && h.v.n === 16); assert.ok(ring.length); for (const { v } of ring) assert.ok(v.box[0] > edge - .08 && v.box[1] > edge + .1, `${v.box} outside of ${edge}`);
});

test('a sheet of swinging parts is hidden by what stands in front of it in every quality', () => {
  const asked = [], r = Object.assign(Object.create(X.Renderer.prototype), { gl: card(), hdr: true, fbo: {}, tex: {}, veil: l => { asked.at(-1).drawn = [...l]; }, hold: () => 'held', shade: (v, o) => asked.push({ ...o }) }), v = r.look(CAM, 1.5, 1200, 800), it = { copies: 24, place: k => ['place ' + k], every: () => [] }; for (const k of ['surface', 'deep', 'onto', 'shapes']) r[k] = () => {};
  for (const fine of [true, false]) for (const [what, rest, same, size, want] of [['the same points', ['still'], true, 1200, { tex: 'still', at: [30, 20] }], ['other points', ['still'], false, 1200, { tex: 'held', at: [0, 0] }], ['moving parts as well', ['still', 'moving', [.5, .5]], true, 1200, { tex: 'held', at: [0, 0] }], ['a coarser sheet', ['still'], true, 600, { tex: 'held', at: [0, 0] }]]) {
    asked.length = 0; const t = { name: 'B0', x: 30, y: 20, w: 100, h: 80, W: size, H: size / 1.5, of: [1200, 800], n: 0, add: 3 }; r.sum(t, it, v, { fine, taps: 6, map: 'shS' }, rest, same); assert.equal(t.n, 3); assert.deepEqual(asked.map(o => o.drawn[0]), ['place 0', 'place 1', 'place 2']); for (const o of asked) { assert.equal(o.fine, false, `${what}: only the simpler program looks what is in front`); assert.deepEqual(JSON.parse(JSON.stringify(o.past)), want, what); } }
  /* it is taken for every piece */ const used = [], q = Object.assign(Object.create(X.Renderer.prototype), { gl: card(), q: new Float32Array(20), white: 'w', P: {}, use: () => {}, u: {}, bind() {}, mesh() {}, tuned: k => { used.push(k); } }); for (const o of [{ fine: true }, { fine: false }, { fine: false, past: {} }]) { q.pass = { v, o }; q.part({ m: M4.id(), mat: { col: [1, 1, 1], metal: 1, rough: .3 }, alpha: 1 }); } assert.deepEqual(used, ['main', 'lite', 'past']);
  const line = X.FS_MAIN(true, undefined, true).match(/if\(gl_FragCoord\.z>texelFetch\(uPast,ivec2\(gl_FragCoord\.xy\)\+uOff,0\)\.r\) discard;/); assert.ok(line, 'what lies behind is thrown away'); assert.ok(!/uPast/.test(X.FS_MAIN(true) + X.FS_MAIN(false)));
});

test('in the simple picture a glint on a see-through part is as bright as in the full one', () => {
  /* the lines of the shader themselves, for one colour only */ const F = X.FS_MAIN(true), help = { vec3: (a, b = a) => b, mix: (a, b, t) => a * (1 - t) + b * t, max: Math.max, pow: Math.pow, clamp: (x, a, b) => Math.min(b, Math.max(a, x)) }, make = (args, body) => { const f = new Function(...args, ...Object.keys(help), 'tone', body); return tone => (...a) => f(...a, ...Object.values(help), tone); };
  const curve = F.match(/vec3 tone\(vec3 x\)\{ (.*?) \}/), line = F.match(/if\(uTone>0\.\)\{ if\(uAlpha<1\.\)\{ vec3 (.*?) \} else c=tone\(c\); \}/); assert.ok(curve && line, 'both lines are there'); const tone = make(['x'], curve[1])(), mixed = make(['c', 'alpha'], `let ${line[1]} return c*alpha;`)(tone); let worst = 0, before = 0;
  for (const back of [.1, .21, .35]) for (const c of [0, .1, .5, 2, 8, 30]) for (const a of [.03, .085, .1, .3, .6, .95, 1]) { const full = tone(back * (1 - a) + c * a), d = Math.abs(Math.min(1, tone(back) * (1 - a) + mixed(c, a)) - full); worst = Math.max(worst, d); before = Math.max(before, Math.abs(tone(back) * (1 - a) + tone(c) * a - full)); if (back === .21) near(d, 0, 1e-9, 'against the usual background'); if (a === 1) near(mixed(c, a), tone(c), 1e-9, 'a part that is hardly see-through any more'); }
  assert.ok(worst < .2 && worst < before / 2.5, `at most ${worst.toFixed(3)} beside it, with finished colours it would be ${before.toFixed(3)}`);
});

test('while the view turns only a graphics card with time to spare smears the balance and averages see-through groups', () => {
  const r = Object.create(X.Renderer.prototype), done = () => {}, seen = []; Object.assign(r, { w: 800, h: 600, size: {}, tex: {}, job: null, flow: 0, room: k => [800 * k, 600 * k], shadow: done, outline: done, postInit: done, occlusion: done, glow: done, join: done, full: done, gl: card(), P: {}, layers: function* (items, v, w, h, o) { seen.push([items, o.blur]); } });
  const one = { alpha: .1 }, two = { alpha: 1 }, ghost = { copies: 24, faint: true, stand: [one, one] }, solid = { copies: 24, faint: false, stand: [two] }, wheel = { alpha: .1, faint: true, veil: {} }, list = [ghost, solid, wheel], look = (level, spent) => { seen.length = 0; Object.assign(r, { level, spent }); r.whole(list, CAM, {}); return seen[0]; };
  for (const [level, spent, want] of [[0, 3, true], [0, 9, true], [0, 13, false], [0, 9, false], [0, 6, true], [1, 3, false], [3, 40, false], [0, 0, false], [0, 40, false]]) {
    const [l, blur] = look(level, spent), what = `level ${level}, ${spent} ms`; assert.equal(blur, want, what); assert.deepEqual(l, want ? list : [one, one, solid, wheel], what + ': of see-through groups the middle place, everything else as it is');
  }
  /* what would be smeared stays among the sharp parts */ const it = { ...thing(1), m: M4.tr(0, 0, 0), speed: 40, mat: { swirl: 7 }, reach: { r: 9, z0: 0, z1: 1 }, form: {}, mesh: { count: 3 } }, drawn = blur => { const out = [], q = Object.assign(Object.create(X.Renderer.prototype), { gl: card(), gap: 16.7, quota: Infinity, size: {}, fbo: {}, tex: {}, P: {}, samples: () => null, surface: done, shade: done, take: done, fresh: done, trail: i => { i.sheet = {}; out.push('smeared'); }, part: i => out.push('sharp'), lay: () => out.push('laid') }), v = q.look(CAM, 1.5); for (const _ of q.layers([{ ...it }], v, 1200, 800, { to: 'W', blur })); return out; }; assert.deepEqual(drawn(false), ['sharp']); assert.deepEqual(drawn(true), ['smeared', 'laid']);
});

test('the stripes on the whirling rotor hang where the rotor hangs, and even out the wider it swings', () => {
  const e = loaded('auto'), { M } = e, p = M.by.rotor, q = p.meshes.find(q => q.mat.fin === X.FIN.geneva && q.swift), [own, width] = q.mat.fp; assert.ok(q, 'the rotor has stripes'); const seen = {};
  for (const speed of [12, 60, 600]) { e.speed = speed; watch(e, 1.5); const [l] = watch(e, 1 / 61), core = l.find(i => i.mesh === q.swift.core), veil = l.filter(i => i.like === q.mesh && i.veil); assert.ok(core && veil.length, `${speed}x: it is a veil`); const [dir, wide] = core.sway, way = p.law.path, share = way.share, at = way.slice(1).map((a, i) => (a + way[i]) / 2), part = i => share ? share[i] : 1 / at.length; assert.ok(veil.every(i => i.sway[0] === dir && i.sway[1] === wide), 'veil and core alike'); assert.deepEqual([...core.mat.fp].slice(0, 2), [own, width]);
    /* against the mean place of the swing */ const x = at.reduce((s, a, i) => s + part(i) * Math.cos(a), 0), y = at.reduce((s, a, i) => s + part(i) * Math.sin(a), 0); near(Math.cos(dir - Math.atan2(y, x)), 1, 1e-6, `${speed}x: direction`); seen[speed] = wide; const strays = Math.sqrt(at.reduce((s, a, i) => s + part(i) * Math.sin((a - dir) / 2) ** 2 * 4, 0)); near(wide / strays, 1, .25, `${speed}x: how far it strays: ${wide} for ${strays}`); }
  assert.deepEqual([...q.mat.fp], [own, width, q.mat.fp[2], 0], 'the rotor itself keeps its own'); e.speed = 1; watch(e, .5); const [l] = watch(e, 1 / 61); assert.ok(l.some(i => i.mesh === q.mesh && i.mat.fp[0] === own && !i.sway), 'at its own speed it has all its stripes');
  /* direction and spread of a swing */ const g = X.gist(Object.assign([1, 1, 1], {})); near(g[0], 1, 1e-9, 'it stands'); near(g[1], 0, 1e-4, 'it stands'); const all = X.gist(Array.from({ length: 65 }, (_, i) => i / 64 * TAU)); assert.ok(all[1] > 4, 'all round'); const small = X.gist(Array.from({ length: 65 }, (_, i) => 2 + .1 * (i / 32 - 1))); near(small[0], 2, 1e-9, 'its middle'); near(small[1], .1 / Math.sqrt(3), .002, 'how far it strays'); near(X.gist(Object.assign([0, 0, 2, 2], { share: [.75, 0, .25] }))[0], Math.atan2(.25 * Math.sin(2), .75 + .25 * Math.cos(2)), 1e-9, 'with shares');
  /* how much of a stripe the shader leaves: all of it where the rotor hangs still, less the farther from the axis, nothing as soon as it swings over several of them */ const S = glsl(X.FS_RING('skin')), stripe = (r, wide) => { let most = 0; for (let k = 0; k < 40; k++) { const a = own + 1 + Math.PI / 2, u = (k + .5) / 40 * width * 2; S.set({ vO: [r * Math.cos(own + 1) + u * Math.cos(a), r * Math.sin(own + 1) + u * Math.sin(a), 0], vA: [.4, .4, .4, 1], vB: [.4, .4, .4, 1], vC: [.1, .1, .1], vS: [0, 0, 0, 1], uSway: [1, wide], uUnit: 1, uQ: [[1, 1, 1, 0], [1, .3, 1, 0], [own, width, .1, 0], [0, 0, 0, 0], [3, 0, 0, 0]], uBias: [0, 0], uShPx: [.001, .001], uTwo: 0, uTone: 0, uSh: { look: () => 1 } }); S.call('main'); most = Math.max(most, Math.abs(S.get('o')[0] - .4)); } return most; }; const still = stripe(10, 0); assert.ok(still > .05, `${still}`); assert.ok(stripe(10, .02) < still * 1.001 && stripe(10, 2) < .15 * still && stripe(60, .1) < stripe(5, .1), `${[stripe(10, .02), stripe(10, 2), stripe(60, .1), stripe(5, .1)]}`);
});

test('the slider of the phase stays in its swing: drawn slowly from end to end the escape wheel goes on by one tooth', () => {
  for (const id of IDS) for (const from of [0, 2, 4320, 86402]) {
    X.use(clock(id)); let o = from + X.phaseToOsc(0);
    for (const way of [1, -1]) for (let i = 0; i <= 1999; i++) { const p = (way > 0 ? i : 1999 - i) / 1000, next = X.swingOf(o) + X.phaseToOsc(p); assert.ok(Math.abs(next - o) < .02, `${id}: from ${o} to ${next} at ${p}`); near(next, from + X.phaseToOsc(p), 1e-9, id); o = next; }
  }
});
