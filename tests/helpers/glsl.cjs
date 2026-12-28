'use strict';
/* Runs the functions of a GLSL ES 3.00 shader in node, so that a test can ask the shader itself and not a copy of its formulas. Numbers and truth values stay what they are, vectors are arrays, matrices arrays of columns.
   const s = glsl(source); s.set({ uM: [...] , uTex: { size: [w, h], at: (x, y) => [r, g, b, a] } }); s.call('name', ...arguments); s.get('gl_FragDepth'); a shader that throws its point away: s.call returns glsl.GONE */
const GONE = { gone: true }, TYPES = /^(void|bool|u?int|float|[biu]?vec[234]|mat[234](x[234])?|[iu]?sampler\w+)$/, QUALIFIERS = new Set(['const', 'in', 'out', 'inout', 'uniform', 'flat', 'smooth', 'centroid', 'invariant', 'highp', 'mediump', 'lowp', 'precision']);

/* ---- what the language brings along ---- */
const map = (f, ...a) => { const v = a.find(Array.isArray); return v ? v.map((_, i) => map(f, ...a.map(x => Array.isArray(x) ? x[i] : x))) : f(...a); };
const flat = a => a.flatMap(x => Array.isArray(x) ? flat(x) : [x]), isMat = a => Array.isArray(a) && Array.isArray(a[0]), dot = (a, b) => Array.isArray(a) ? a.reduce((s, x, i) => s + x * b[i], 0) : a * b, length = a => Math.sqrt(dot(a, a));
const mul = (a, b) => isMat(a) ? isMat(b) ? b.map(c => mul(a, c)) : Array.isArray(b) ? a[0].map((_, r) => a.reduce((s, c, k) => s + c[r] * b[k], 0)) : map((x, y) => x * y, a, b) : isMat(b) && Array.isArray(a) ? b.map(c => dot(a, c)) : typeof a === 'number' && typeof b === 'number' ? a * b : map((x, y) => x * y, a, b);
const vec = (n, as = Number) => (...a) => { const l = flat(a); return Array.from({ length: n }, (_, i) => as(l.length === 1 ? l[0] : l[i])); }, clamp = (x, a, b) => Math.min(Math.max(x, a), b), whole = x => Math.trunc(Number(x));
const mat = n => (...a) => isMat(a[0]) ? Array.from({ length: n }, (_, c) => Array.from({ length: n }, (_, r) => (a[0][c] || [])[r] ?? Number(r === c))) : a.length === 1 ? Array.from({ length: n }, (_, c) => Array.from({ length: n }, (_, r) => r === c ? a[0] : 0)) : (l => Array.from({ length: n }, (_, c) => l.slice(c * n, c * n + n)))(flat(a));
/* a picture is { size, at(x, y): the point there }; `linear`: between the points, `wrap`: sideways it goes on from the beginning. Or it answers on its own: { look(place, lod) } */
const texel = (t, i) => t.look ? t.look(i) : t.at(clamp(i[0], 0, t.size[0] - 1), clamp(i[1], 0, t.size[1] - 1)), sample = (t, p, lod = 0) => {
  if (t.look) return t.look(p, lod); const [w, h] = t.size, x = p[0] * w - (t.linear ? .5 : 0), y = p[1] * h - (t.linear ? .5 : 0), i = Math.floor(x), j = Math.floor(y), at = (a, b) => texel(t, [t.wrap ? ((a % w) + w) % w : a, b]); if (!t.linear) return at(i, j);
  const u = x - i, v = y - j, l = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)]; return l[0].map((_, k) => (l[0][k] * (1 - u) + l[1][k] * u) * (1 - v) + (l[2][k] * (1 - u) + l[3][k] * u) * v); };
const each = f => (...a) => map(f, ...a), LIB = {
  ...Object.fromEntries(['sin', 'cos', 'tan', 'asin', 'acos', 'exp', 'sqrt', 'abs', 'floor', 'ceil', 'trunc', 'sinh', 'cosh', 'tanh', 'log2', 'sign'].map(k => [k, each(Math[k])])), log: each(Math.log), exp2: each(x => 2 ** x), pow: each(Math.pow), inversesqrt: each(x => 1 / Math.sqrt(x)), round: each(Math.round), fract: each(x => x - Math.floor(x)), mod: each((a, b) => a - b * Math.floor(a / b)),
  atan: each((a, b) => b === undefined ? Math.atan(a) : Math.atan2(a, b)), min: each(Math.min), max: each(Math.max), clamp: each(clamp), mix: each((a, b, t) => typeof t === 'boolean' ? t ? b : a : a * (1 - t) + b * t), step: each((e, x) => x < e ? 0 : 1), smoothstep: each((a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }), radians: each(x => x * Math.PI / 180), isnan: each(Number.isNaN),
  length, distance: (a, b) => length(map((x, y) => x - y, a, b)), dot, normalize: a => { const l = length(a); return map(x => x / l, a); }, cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], reflect: (i, n) => map((x, y) => x - 2 * dot(n, i) * y, i, n), transpose: m => m[0].map((_, r) => m.map(c => c[r])),
  any: a => a.some(Boolean), all: a => a.every(Boolean), not: a => a.map(x => !x), lessThan: each((a, b) => a < b), greaterThan: each((a, b) => a > b), lessThanEqual: each((a, b) => a <= b), greaterThanEqual: each((a, b) => a >= b), equal: each((a, b) => a === b),
  float: x => Number(Array.isArray(x) ? x[0] : x), int: x => whole(Array.isArray(x) ? x[0] : x), uint: whole, bool: Boolean, vec2: vec(2), vec3: vec(3), vec4: vec(4), ivec2: vec(2, whole), ivec3: vec(3, whole), ivec4: vec(4, whole), bvec2: vec(2, Boolean), bvec3: vec(3, Boolean), mat2: mat(2), mat3: mat(3), mat4: mat(4),
  texture: sample, textureLod: sample, texelFetch: texel, textureSize: t => t.size, dFdx: each(() => 0), dFdy: each(() => 0), fwidth: each(() => 0) };
const OPS = { '+': (a, b) => typeof a === 'number' && typeof b === 'number' ? a + b : map((x, y) => x + y, a, b), '-': (a, b) => typeof a === 'number' && typeof b === 'number' ? a - b : map((x, y) => x - y, a, b), '*': mul, '/': (a, b) => typeof a === 'number' && typeof b === 'number' ? a / b : map((x, y) => x / y, a, b), same: (a, b) => Array.isArray(a) ? a.every((x, i) => OPS.same(x, b[i])) : a === b,
  take: (v, k) => k.map(i => v[i]), put: (v, k, x) => { k.forEach((i, j) => { v[i] = Array.isArray(x) ? x[j] : x; }); return x; }, own: x => Array.isArray(x) ? x.map(OPS.own) : x, neg: x => map(a => -a, x) };

/* ---- from the text to pieces ---- */
function plain(src) {
  const defs = new Map(), out = [], on = [true]; for (const line of src.replace(/\/\*[^]*?\*\//g, x => x.replace(/[^\n]/g, '')).replace(/\/\/.*/g, '').split('\n')) {
    const m = line.match(/^\s*#\s*(\w+)\s*(.*)/); if (!m) { if (on.every(Boolean)) out.push(line); continue; } const [, what, rest] = m; if (what === 'ifdef') on.push(defs.has(rest.trim())); else if (what === 'ifndef') on.push(!defs.has(rest.trim())); else if (what === 'else') on.push(!on.pop()); else if (what === 'endif') on.pop();
    else if (what === 'define' && on.every(Boolean)) { const [, name, args, body] = rest.match(/^(\w+)(?:\(([^)]*)\))?\s*(.*)$/); defs.set(name, { args: args === undefined ? null : args.split(',').map(x => x.trim()), body: cut(body) }); } }
  const spread = (l, busy = []) => { const o = []; for (let i = 0; i < l.length; i++) { const d = !busy.includes(l[i]) && defs.get(l[i]); if (!d) { o.push(l[i]); continue; } if (!d.args) { o.push(...spread(d.body, [...busy, l[i]])); continue; } if (l[i + 1] !== '(') { o.push(l[i]); continue; }
    const name = l[i], given = [[]]; let depth = 1; for (i += 2; depth; i++) { const t = l[i]; if ('([{'.includes(t)) depth++; if (')]}'.includes(t)) depth--; if (!depth) break; if (t === ',' && depth === 1) given.push([]); else given.at(-1).push(t); } o.push(...spread(d.body.flatMap(t => { const k = d.args.indexOf(t); return k < 0 ? [t] : given[k]; }), [...busy, name])); } return o; };
  return spread(cut(out.join('\n')));
}
const cut = s => s.match(/[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?[fu]?|<<=|>>=|\+\+|--|&&|\|\||\^\^|[-+*/%<>=!&|^]=|<<|>>|[^\s]/g) || [];

/* ---- from the pieces to functions of JavaScript ---- */
const LEVELS = [['||'], ['^^'], ['&&'], ['|'], ['^'], ['&'], ['==', '!='], ['<', '>', '<=', '>='], ['<<', '>>'], ['+', '-'], ['*', '/', '%']], AXES = 'xyzwrgbastpq';
function glsl(src) {
  const t = plain(src); let i = 0; const funcs = new Map(), globals = new Map(), init = [], body = []; let scopes = [new Map()];
  const is = x => t[i] === x, eat = x => { if (t[i] !== x) throw new Error(`GLSL: ${x} expected, found ${t.slice(i - 8, i + 8).join(' ')}`); i++; }, find = n => { for (let k = scopes.length - 1; k >= 0; k--) if (scopes[k].has(n)) return scopes[k].get(n); return globals.get(n); };
  const name = n => { const v = find(n); return v && v.ref ? `$${n}.v` : '$' + n; };
  /* an expression is { js, type, store(x): how something is put there, var: it is one that can change } */
  const call = (n, a) => {
    const f = funcs.get(n + '/' + a.length); if (f) return { js: `$${n}$${a.length}(${a.map((x, k) => f.args[k].out ? `{get v(){return ${x.js}},set v(n){${x.store('n')}}}` : `own(${x.js})`).join(',')})`, type: f.type };
    if (!LIB[n]) throw new Error('GLSL: no function ' + n + ' with ' + a.length + ' arguments'); return { js: `L.${n}(${a.map(x => x.js).join(',')})`, type: TYPES.test(n) ? n : ['length', 'distance', 'dot'].includes(n) ? 'float' : ['any', 'all'].includes(n) ? 'bool' : n === 'textureSize' ? 'ivec2' : /^tex/.test(n) ? 'vec4' : ['min', 'max', 'abs', 'clamp'].includes(n) ? a[0].type : a.map(x => x.type).find(x => x !== 'float' && x !== 'int') || 'float' };
  };
  const first = () => {
    const x = t[i++]; let e; if (x === '(') { e = comma(); eat(')'); e = { ...e, js: `(${e.js})` }; } else if (/^[\d.]/.test(x)) e = { js: String(parseFloat(x)), type: /[.e]/i.test(x) ? 'float' : 'int' }; else if (x === 'true' || x === 'false') e = { js: x, type: 'bool' };
    else if (is('(')) { i++; const a = []; while (!is(')')) { a.push(assign()); if (is(',')) i++; } i++; e = call(x, a); }
    else { const v = find(x); if (!v) throw new Error('GLSL: unknown name ' + x); const js = name(x); e = { js, type: v.type, many: v.many, var: true, store: y => `${js}=${y}` }; }
    for (;;) {
      if (is('.')) { i++; const k = [...t[i++]].map(c => AXES.indexOf(c) % 4), o = e; e = k.length === 1 ? { js: `${o.js}[${k[0]}]`, type: /^iv/.test(o.type) ? 'int' : 'float', var: true, store: y => `${o.js}[${k[0]}]=${y}` } : { js: `O.take(${o.js},[${k}])`, type: (/^iv/.test(o.type) ? 'ivec' : 'vec') + k.length, store: y => `O.put(${o.js},[${k}],${y})` }; }
      else if (is('[')) { i++; const k = comma(), o = e; eat(']'); const js = `${o.js}[${k.js}]`; e = { js, type: o.many ? o.type : /^mat/.test(o.type) ? 'vec' + o.type[3] : /^iv/.test(o.type) ? 'int' : 'float', var: true, store: y => `${js}=${y}` }; }
      else if (is('++') || is('--')) { const s = t[i++][0], o = e; e = { js: `(${o.store(`${o.js}${s}1`)},${o.js}${s === '+' ? '-' : '+'}1)`, type: o.type }; }
      else return e;
    } };
  const unary = () => { if (is('-')) { i++; const e = unary(); return { js: /^(float|int)$/.test(e.type) ? `(-${e.js})` : `O.neg(${e.js})`, type: e.type }; } if (is('+')) { i++; return unary(); } if (is('!')) { i++; return { js: `(!${unary().js})`, type: 'bool' }; } if (is('++') || is('--')) { const s = t[i++][0], e = unary(); return { js: `(${e.store(`${e.js}${s}1`)},${e.js})`, type: e.type }; } return first(); };
  const join = (op, a, b) => { const num = x => /^(float|u?int)$/.test(x.type), type = num(a) ? num(b) ? a.type === 'int' && b.type === 'int' ? 'int' : 'float' : b.type : op === '*' && /^mat/.test(a.type) && /^vec/.test(b.type) ? b.type : a.type;
    if (op === '/' && type === 'int') return { js: `Math.trunc(${a.js}/${b.js})`, type }; if ('+-*/'.includes(op)) return { js: num(a) && num(b) ? `(${a.js}${op}${b.js})` : `O[${JSON.stringify(op)}](${a.js},${b.js})`, type }; if (op === '==' || op === '!=') return { js: `(${op === '!=' ? '!' : ''}O.same(${a.js},${b.js}))`, type: 'bool' }; if (op === '^^') return { js: `(${a.js}!==${b.js})`, type: 'bool' };
    return { js: `(${a.js}${op}${b.js})`, type: /[<>]=?$|&&|\|\|/.test(op) && !/<<|>>/.test(op) ? 'bool' : type }; };
  const level = k => { if (k === LEVELS.length) return unary(); let a = level(k + 1); while (LEVELS[k].includes(t[i])) { const op = t[i++]; a = join(op, a, level(k + 1)); } return a; };
  const assign = () => { const a = level(0); if (is('?')) { i++; const b = assign(); eat(':'); const c = assign(); return { js: `(${a.js}?${b.js}:${c.js})`, type: b.type === 'int' ? c.type : b.type }; } if (is('=')) { i++; const b = assign(); return { js: `(${a.store(`own(${b.js})`)})`, type: a.type }; } if (/^([-+*/%&|^]|<<|>>)=$/.test(t[i])) { const op = t[i++].slice(0, -1), b = assign(); return { js: `(${a.store(join(op, a, b).js)})`, type: a.type }; } return a; };
  const comma = () => { let a = assign(); while (is(',')) { i++; const b = assign(); a = { js: `(${a.js},${b.js})`, type: b.type }; } return a; };
  const empty = type => type === 'bool' ? 'false' : /^mat/.test(type) ? `L.${type.slice(0, 4)}(1)` : /vec/.test(type) ? `[${Array(+type.at(-1)).fill(0)}]` : /sampler/.test(type) ? 'null' : '0';
  /* the rest of a declaration behind its type; put(name, first value) */
  const names = (type, put) => { do { if (is(',')) i++; const n = t[i++]; let many = 0; if (is('[')) { i++; many = +t[i++]; eat(']'); } let js = many ? `Array.from({length:${many}},()=>${empty(type)})` : empty(type); if (is('=')) { i++; js = `own(${assign().js})`; } put(n, js, { type, many }); } while (is(',')); eat(';'); };
  const skip = () => { const q = []; while (QUALIFIERS.has(t[i]) || t[i] === 'layout') { if (t[i] === 'layout') while (!is(')')) i++; q.push(t[i++]); } return q; };
  const block = () => { eat('{'); scopes.push(new Map()); let s = '{'; while (!is('}')) s += statement(); i++; scopes.pop(); return s + '}'; };
  const statement = () => {
    if (is('{')) return block(); if (is(';')) { i++; return ''; } if (is('if')) { i++; eat('('); const c = comma().js; eat(')'); let s = `if(${c}){${statement()}}`; if (is('else')) { i++; s += `else{${statement()}}`; } return s; }
    if (is('for')) { i++; eat('('); scopes.push(new Map()); let s = `{${statement()}`; const c = is(';') ? 'true' : comma().js; eat(';'); const n = is(')') ? '' : comma().js; eat(')'); s += `for(;${c};${n}){${statement()}}}`; scopes.pop(); return s; } if (is('while')) { i++; eat('('); const c = comma().js; eat(')'); return `while(${c}){${statement()}}`; }
    if (is('return')) { i++; const e = is(';') ? '' : `own(${comma().js})`; eat(';'); return `return ${e};`; } if (is('discard')) { i += 2; return 'throw GONE;'; } if (is('break') || is('continue')) { const w = t[i]; i += 2; return w + ';'; }
    const at = i; skip(); if (TYPES.test(t[i]) && /^[A-Za-z_]/.test(t[i + 1])) { const type = t[i++]; let s = ''; names(type, (n, js, v) => { scopes.at(-1).set(n, v); s += `let $${n}=${js};`; }); return s; } i = at; const e = comma(); eat(';'); return e.js + ';';
  };
  for (const [n, type] of Object.entries({ gl_FragCoord: 'vec4', gl_Position: 'vec4', gl_FragDepth: 'float', gl_FrontFacing: 'bool', gl_VertexID: 'int', gl_InstanceID: 'int' })) { globals.set(n, { type }); init.push(`let $${n}=${empty(type)};`); }
  while (i < t.length) {
    if (is(';')) { i++; continue; } const q = skip(); if (q.includes('precision')) { while (!is(';')) i++; i++; continue; } if (q.includes('invariant') && !TYPES.test(t[i])) { i += 2; continue; } const type = t[i++]; if (!TYPES.test(type)) throw new Error('GLSL: a type expected, found ' + t.slice(i - 6, i + 6).join(' '));
    if (t[i + 1] !== '(') { names(type, (n, js, v) => { globals.set(n, v); init.push(`let $${n}=${js};`); }); continue; }
    const n = t[i]; i += 2; const args = []; while (!is(')')) { const w = skip(); if (is('void')) { i++; continue; } const type = t[i++], a = { n: t[i++], type, out: w.includes('out') || w.includes('inout') }; if (is('[')) { a.many = +t[i + 1]; i += 3; } args.push(a); if (is(',')) i++; } i++;
    funcs.set(n + '/' + args.length, { type, args }); if (is(';')) { i++; continue; } scopes = [new Map(args.map(a => [a.n, { type: a.type, many: a.many, ref: a.out }]))]; body.push(`function $${n}$${args.length}(${args.map(a => '$' + a.n)})${block()}`); scopes = [new Map()];
  }
  const all = [...globals.keys()], own = [...funcs.keys()].map(k => k.split('/')), code = `'use strict';const own=O.own;${init.join('')}\n${body.join('\n')}\nreturn{set:{${all.map(n => `${n}:v=>{$${n}=v}`)}},get:{${all.map(n => `${n}:()=>$${n}`)}},f:{${own.map(([n, k]) => `'${n}/${k}':$${n}$${k}`)}}};`;
  const made = new Function('L', 'O', 'GONE', code)(LIB, OPS, GONE), it = {
    set(values) { for (const [k, v] of Object.entries(values)) { if (!made.set[k]) throw new Error('GLSL: nothing called ' + k); made.set[k](v); } return it; }, get: n => made.get[n](), has: n => !!made.set[n],
    call(n, ...a) { const f = made.f[n + '/' + a.length]; if (!f) throw new Error('GLSL: no function ' + n); try { return f(...a); } catch (e) { if (e === GONE) return GONE; throw e; } } }; return it;
}
glsl.GONE = GONE; module.exports = { glsl };
