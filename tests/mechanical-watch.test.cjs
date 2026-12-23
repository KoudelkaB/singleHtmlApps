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
vm.runInContext('(() => {' + source + `;globalThis.X = { MODELS, INFO, TOURS, MODEL_TEXT, UI, GROUP_NAMES, GROUPS, ACTIONS, LAB, TRAIN, TICK, Engine, M4, TAU, DEG, rot2, convexHit, springTorque, fuseeRadius, longitudeErrorKm, trainPeriods, phaseToOsc, oscToPhase, SPEEDS, nearSpeed, use: a => { app = a; } };})()`, scope, { filename: FILE });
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

test('the alarm rings at its time, only when armed', () => {
  const e = clock('alarm'); let strokes = 0; e.M.onStrike = () => strokes++;
  run(e, 1); assert.equal(strokes, 0); e.S.alarm = ((e.shown() - 5) % 43200 + 43200) % 43200; run(e, 1); assert.ok(strokes > 5);
  e.S.armed = false; run(e, .5); strokes = 0; run(e, 1); assert.equal(strokes, 0);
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
      for (const name of [...step.f || [], ...step.g || [], ...step.v.on ? [step.v.on] : []]) assert.ok(names.has(name), `${where}: ${name}`);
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
