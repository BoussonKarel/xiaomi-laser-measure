// Geometry for crooked rooms. Lengths in mm. Points are [x, y] with y pointing down.
// Corners run clockwise on screen, so the room is on the right-hand side of every wall.
const Geo = (() => {
  const TAU = Math.PI * 2, RAD = Math.PI / 180;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const unit = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  const area = P => P.reduce((s, p, i) => s + cross(p, P[(i + 1) % P.length]), 0) / 2;
  const key = (a, b) => a < b ? a + '-' + b : b + '-' + a;
  const ends = k => k.split('-').map(Number);
  // Corner angles are kept under 'a0', 'a1', ... next to the lengths, which are '0-1' and so on.
  const isCorner = k => k[0] === 'a', cornerOf = k => +k.slice(1);
  const isWall = (k, n) => { const [a, b] = ends(k); return b - a === 1 || b - a === n - 1; };

  // Inside angle at corner i, 0..2π. Over 180° means the corner sticks out into the room.
  function angle(P, i) {
    const n = P.length, a = sub(P[(i + n - 1) % n], P[i]), b = sub(P[(i + 1) % n], P[i]);
    return (Math.atan2(cross(b, a), dot(b, a)) + TAU) % TAU;
  }
  const reflex = (P, i) => angle(P, i) > Math.PI + .02;

  const crosses = (a, b, c, d) => {
    const s = (p, q, r) => cross(sub(q, p), sub(r, p));
    return s(a, b, c) * s(a, b, d) < 0 && s(c, d, a) * s(c, d, b) < 0;
  };
  function inside(P, p) {
    let r = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++)
      if ((P[i][1] > p[1]) !== (P[j][1] > p[1]) &&
          p[0] < (P[j][0] - P[i][0]) * (p[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) r = !r;
    return r;
  }
  const tangled = P => P.some((p, i) => P.some((q, j) =>
    j > i && crosses(p, P[(i + 1) % P.length], q, P[(j + 1) % P.length])));

  // Can you see corner b from corner a without a wall in the way?
  function visible(P, a, b) {
    const n = P.length;
    for (let i = 0; i < n; i++) if (crosses(P[a], P[b], P[i], P[(i + 1) % n])) return false;
    return inside(P, add(P[a], sub(P[b], P[a]), .5));
  }
  // Smallest angle between the line and the walls it starts from. Slivers make poor diagonals.
  function sliver(P, a, b) {
    const n = P.length, u = unit(sub(P[b], P[a])), v = unit(sub(P[a], P[b])); let m = 9;
    for (const [c, d] of [[a, u], [b, v]]) for (const o of [1, n - 1])
      m = Math.min(m, Math.acos(Math.max(-1, Math.min(1, dot(d, unit(sub(P[(c + o) % n], P[c])))))));
    return m;
  }

  // How each distance pulls on the corners, per 3 mm of reading error.
  function pull(P, k, sg = 3) {
    const [a, b] = ends(k), u = unit(sub(P[a], P[b])), r = Array(P.length * 2).fill(0);
    r[2 * a] = u[0] / sg; r[2 * a + 1] = u[1] / sg; r[2 * b] = -u[0] / sg; r[2 * b + 1] = -u[1] / sg; return r;
  }
  const times = (M, v) => M.map(r => r.reduce((s, x, i) => s + x * v[i], 0));
  const inner = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
  // Uncertainty of the corners, starting from "about a metre" and shrinking with each reading.
  function learn(Cov, r) { const c = times(Cov, r), d = 1 + inner(r, c); return Cov.map((row, i) => row.map((v, j) => v - c[i] * c[j] / d)); }
  // The same for a corner angle, per sg radians of error.
  function pullCorner(P, i, sg) {
    const n = P.length, p = (i + n - 1) % n, q = (i + 1) % n, a = sub(P[p], P[i]), b = sub(P[q], P[i]), A = dot(a, a) * sg, B = dot(b, b) * sg, r = Array(n * 2).fill(0);
    r[2 * p] = -a[1] / A; r[2 * p + 1] = a[0] / A; r[2 * q] = b[1] / B; r[2 * q + 1] = -b[0] / B;
    r[2 * i] = -r[2 * p] - r[2 * q]; r[2 * i + 1] = -r[2 * p + 1] - r[2 * q + 1]; return r;
  }
  const row = (P, k, sg) => isCorner(k) ? pullCorner(P, cornerOf(k), sg) : pull(P, k, sg);
  const know = (P, ks, sg = {}) => ks.reduce((M, k) => learn(M, row(P, k, sg[k])), P.flatMap((_, i) => [0, 1].map(o => P.flatMap((_, j) => [0, 1].map(q => i === j && o === q ? 1e6 : 0)))));
  // 0 = nothing else vouches for this reading, 1 = fully predictable from the others.
  const backing = (P, Cov, k, sg) => { const r = row(P, k, sg); return Math.max(0, 1 - inner(r, times(Cov, r))); };

  // Ask for whatever is least certain until the shape is fixed, then for checks that vouch for the rest.
  function pickDiagonals(P, done, skipped) {
    const n = P.length, all = [], w = Array.from({ length: n }, (_, i) => key(i, (i + 1) % n)).filter(k => !skipped[k]);
    for (let a = 0; a < n; a++) for (let b = a + 2; b < n; b++) {
      const k = key(a, b);
      if (isWall(k, n) || skipped[k] || done.includes(k) || !visible(P, a, b)) continue;
      const u = unit(sub(P[b], P[a])), d = dist(P[a], P[b]);
      const tight = P.some((p, i) => { const v = sub(p, P[a]), t = dot(u, v); return i !== a && i !== b && t > 0 && t < d && Math.abs(cross(u, v)) < 60; });
      all.push({ k, r: pull(P, k), cost: tight || sliver(P, a, b) < 10 * RAD ? .02 : 1 });
    }
    const out = [...done], used = () => [...w, ...out], left = () => all.filter(c => !out.includes(c.k)); let Cov = know(P, used());
    const best = f => left().map(c => [f(c), c]).sort((x, y) => y[0] - x[0])[0];
    while (out.length < n - 3 + (n - w.length)) {
      const b = best(c => c.cost * inner(c.r, times(Cov, c.r))); if (!b) return out;
      out.push(b[1].k); Cov = learn(Cov, b[1].r);
    }
    for (let i = 0; i < Math.min(4, Math.max(1, n - 4)); i++) {
      if (used().every(k => backing(P, Cov, k) > .03)) break;
      const b = best(c => { const M = learn(Cov, c.r); return c.cost * [...used(), c.k].reduce((s, k) => s + Math.min(.1, backing(P, M, k)), 0); }); if (!b) break;
      out.push(b[1].k); Cov = learn(Cov, b[1].r);
    }
    return out;
  }

  // Which end do you hold the laser at? Prefer a corner you can push it into.
  function direction(P, k) {
    const n = P.length; let [a, b] = ends(k);
    if (b - a === n - 1) [a, b] = [b, a];
    return reflex(P, a) && !reflex(P, b) ? [b, a] : [a, b];
  }

  // Angles at corner i between the line to corner j and the next wall, and the previous wall.
  function clearance(P, i, j) {
    const u = sub(P[j], P[i]), v = sub(P[(i + 1) % P.length], P[i]), t = (Math.atan2(cross(v, u), dot(v, u)) + TAU) % TAU;
    return [t, angle(P, i) - t];
  }
  // At a corner that sticks out, the bottom edge only fits if neither wall leans in front of it.
  const blocked = (P, i, j) => reflex(P, i) && Math.min(...clearance(P, i, j)) < 88 * RAD;
  // Aiming at a corner that sticks out, the dot can land on a wall beside it. Only when both walls
  // slope away from the laser does being a few mm off matter, and is a card needed.
  const needsCard = (P, i, j) => reflex(P, j) && Math.min(...clearance(P, j, i)) > 110 * RAD;

  // Where a tool of width w comes to rest, and how far that leaves it from the true corner.
  function seat(P, i, j, w) {
    const n = P.length, V = P[i], u = unit(sub(P[j], V)), th = angle(P, i);
    const n1 = unit(sub(P[(i + 1) % n], V)), n2 = unit(sub(P[(i + n - 1) % n], V));
    if (isWall(key(i, j), n)) {
      // The dot is aimed into the far corner, so a bowed or slanted wall doesn't matter.
      // Only a start corner under 90 degrees keeps the bottom edge from reaching it.
      const N = j === (i + 1) % n ? [-u[1], u[0]] : [u[1], -u[0]];
      const near = th < Math.PI / 2 ? w / Math.tan(Math.max(th, .3)) : 0;
      return { at: add(add(V, u, near), N, w / 2), u, near, gap: near };
    }
    const [t1, t2] = clearance(P, i, j), lim = 88 * RAD;
    if (th < Math.PI && t1 < lim && t2 < lim) {
      const h = w / (Math.tan(t1) + Math.tan(t2));
      const p1 = add(V, n1, h / Math.cos(t1)), p2 = add(V, n2, h / Math.cos(t2));
      return { at: [(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2], u, near: h, gap: h };
    }
    // One wall is in the way: only the bottom corner on that side touches, the rest sticks into the room.
    // The beam then starts half a width to the side, which over a whole diagonal is under a millimetre.
    const side = t1 < lim ? -1 : t2 < lim ? 1 : 0;
    return { at: add(V, [-u[1], u[0]], -side * w / 2), u, near: 0, gap: 0, side };
  }
  // tool.by holds how each reading was taken. For a wall that can include:
  //   from  the corner it started at
  //   e1    distance from the measured wall to the middle of the laser, bottom edge against the
  //         neighbouring wall; null when it started in the corner itself
  //   e2    distance from the far corner to the dot
  const how = (tool, k) => tool.by && tool.by[k] || tool;
  const cot = a => 1 / Math.tan(Math.max(.3, Math.min(Math.PI - .3, a)));
  function beside(P, k, t) {
    const [a, b] = ends(k), i = t.from, j = i === a ? b : a, r1 = reflex(P, i), r2 = reflex(P, j), c1 = r1 ? 0 : cot(angle(P, i)), c2 = r2 ? 0 : cot(angle(P, j));
    const flat = t.e1 != null, near = flat ? t.e1 * c1 + t.w / 2 * Math.abs(c1) : Math.max(0, t.w * c1), e1 = flat ? t.e1 : t.w / 2, e2 = r2 ? e1 : t.e2;
    // Nobody measures how near "near the corner" is, so allow for a hand's width either way.
    const slack = e => t.loose ? (e <= 15 ? 8 : 40) : e <= 10 ? 4 : e <= 100 ? 8 : 15;
    return { i, j, near, ends: near + e2 * c2, skew: e1 - e2, e1, sigma: Math.hypot(3, r1 ? 5 : 0, flat ? slack(t.e1) * c1 : 0, slack(e2) * c2) };
  }
  const isBeside = (k, n, t) => t.kind !== 'tape' && t.e2 != null && isWall(k, n);
  // Which end a reading started from. Older readings didn't store it.
  const course = (P, k, t) => { const [a, b] = ends(k); return t.from === a ? [a, b] : t.from === b ? [b, a] : direction(P, k); };
  // Laser reading to true length, and back.
  function toTrue(P, k, tool, reading) {
    const t = how(tool, k); if (t.kind === 'tape') return reading;
    const x = reading + (t.ref === 'front' ? t.l : 0);
    if (isBeside(k, P.length, t)) { const b = beside(P, k, t); return Math.sqrt(Math.max(1, x * x - b.skew * b.skew)) + b.ends; }
    const [i, j] = course(P, k, t); return x + seat(P, i, j, t.w).gap;
  }
  function toReading(P, k, tool, length) {
    const t = how(tool, k); if (t.kind === 'tape') return length;
    const f = t.ref === 'front' ? t.l : 0;
    if (isBeside(k, P.length, t)) { const b = beside(P, k, t); return Math.hypot(length - b.ends, b.skew) - f; }
    const [i, j] = course(P, k, t); return length - seat(P, i, j, t.w).gap - f;
  }
  // Expected error in mm. Being a centimetre off beside a strongly angled corner costs real length.
  const sigma = (P, k, tool) => { const t = how(tool, k); return isBeside(k, P.length, t) ? beside(P, k, t).sigma : t.from != null && reflex(P, t.from) ? 5 : 3; };

  function linsolve(A, b) {
    const n = b.length; A = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      if (Math.abs(A[c][c]) < 1e-18) return null;
      for (let r = c + 1; r < n; r++) {
        const f = A[r][c] / A[c][c]; if (f) for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k];
      }
    }
    const x = Array(n).fill(0);
    for (let r = n - 1; r >= 0; r--) {
      let s = A[r][n]; for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k]; x[r] = s / A[r][r];
    }
    return x;
  }

  const wrap = d => d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
  // Least squares: honour the measured lengths, lean very lightly on the sketch for everything else.
  function fit(S, targets, from = S, sg = {}, turns = {}) {
    const n = S.length, ks = Object.keys(targets), ang = S.map((_, i) => angle(S, i)), free = [];
    for (let i = 0; i < n; i++) { const k = key(i, (i + 1) % n); if (!(k in targets)) free.push([i, (i + 1) % n, dist(S[i], S[(i + 1) % n])]); }
    const pairs = ks.map(k => [...ends(k), targets[k], sg[k] || 3]);
    const res = x => {
      const P = S.map((_, i) => [x[2 * i], x[2 * i + 1]]), r = [];
      for (const [a, b, d, g] of pairs) r.push((dist(P[a], P[b]) - d) / g);
      for (const [a, b, d] of free) r.push((dist(P[a], P[b]) - d) / (.25 * d));
      for (let i = 0; i < n; i++) { const t = turns['a' + i]; r.push(wrap(angle(P, i) - (t ? t.a : ang[i])) / (t ? t.g : .35)); }
      return r;
    };
    const ss = r => r.reduce((s, v) => s + v * v, 0);
    let x = from.flat(), r = res(x), c = ss(r), lam = 1e-3; const m = x.length;
    for (let it = 0; it < 90; it++) {
      const J = []; for (let q = 0; q < m; q++) { const y = x.slice(); y[q] += .01; J.push(res(y).map((v, i) => (v - r[i]) / .01)); }
      const A = J.map(a => J.map(b => a.reduce((s, v, i) => s + v * b[i], 0)));
      const g = J.map(a => -a.reduce((s, v, i) => s + v * r[i], 0));
      let ok = false;
      for (let t = 0; t < 9 && !ok; t++) {
        const d = linsolve(A.map((row, i) => row.map((v, j) => i === j ? v + lam : v)), g);
        if (d) { const y = x.map((v, i) => v + d[i]), ry = res(y), cy = ss(ry);
          if (cy < c) { ok = true; const tiny = c - cy < 1e-10 * (1 + c); x = y; r = ry; c = cy; lam = Math.max(lam / 6, 1e-11); if (tiny) it = 99; } }
        if (!ok) lam *= 8;
      }
      if (!ok) break;
    }
    return S.map((_, i) => [x[2 * i], x[2 * i + 1]]);
  }

  // Turn and shift P so that it lies over S.
  function align(P, S) {
    const mid = Q => Q.reduce((s, p) => add(s, p, 1 / Q.length), [0, 0]), a = mid(P), b = mid(S);
    let c = 0, s = 0; P.forEach((p, i) => { const x = sub(p, a), y = sub(S[i], b); c += dot(x, y); s += cross(x, y); });
    const t = Math.atan2(s, c), C = Math.cos(t), N = Math.sin(t);
    return P.map(p => { const [x, y] = sub(p, a); return [b[0] + x * C - y * N, b[1] + x * N + y * C]; });
  }

  // Sketch units to mm, using whatever has been measured so far.
  function scaled(S, meas) {
    let a = 0, b = 0; for (const k in meas) { const [i, j] = ends(k); a += meas[k]; b += dist(S[i], S[j]); }
    if (!b) { a = 4500; const X = S.map(p => p[0]), Y = S.map(p => p[1]); b = Math.max(Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y)); }
    return S.map(p => [p[0] * a / b, p[1] * a / b]);
  }

  function solve(sketch, meas, tool) {
    const S = scaled(sketch, meas); let P = S;
    if (!Object.keys(meas).length) return { P, S, targets: {}, sg: {} };
    let targets, sg;
    for (let i = 0; i < 4; i++) { targets = {}; sg = {}; for (const k in meas) { targets[k] = toTrue(P, k, tool, meas[k]); sg[k] = sigma(P, k, tool); } P = fit(S, targets, S, sg, tool.turns); }
    return { P: align(P, S), S, targets, sg };
  }

  // Every corner taken as 90 degrees. gap = how far the walls miss each other after going all the way round.
  const canBeSquare = P => P.reduce((s, _, i) => s + (reflex(P, i) ? -1 : 1), 0) === 4;
  const squareTurns = P => Object.fromEntries(P.map((_, i) => ['a' + i, { a: (reflex(P, i) ? 1.5 : .5) * Math.PI, g: .1 * RAD }]));
  function square(sketch, meas, tool) {
    const n = sketch.length, R = solve(sketch, meas, tool); let at = [0, 0], h = 0, all = true;
    for (let i = 0; i < n; i++) {
      const d = R.targets[key(i, (i + 1) % n)]; if (d == null) all = false;
      at = add(at, [[1, 0], [0, 1], [-1, 0], [0, -1]][h], d || 0); h = (h + (reflex(sketch, (i + 1) % n) ? 3 : 1)) % 4;
    }
    const gap = all ? Math.hypot(...at) : null, spare = Object.keys(meas).length + n - 1 - (2 * n - 3);
    return { ...R, gap, spare, off: gap || 0, ok: !(gap > 15), suspects: [] };
  }

  // Does everything agree? Leave each reading out in turn and see what the others predict for it.
  function check(sketch, meas, tool) {
    const n = sketch.length, turns = tool.turns || {}, lens = Object.keys(meas), ks = [...lens, ...Object.keys(turns)]; let full = solve(sketch, meas, tool); const spare = ks.length - (2 * n - 3);
    const sgs = () => ({ ...full.sg, ...Object.fromEntries(Object.entries(turns).map(([k, t]) => [k, t.g])) });
    const miss = (R, k) => { if (isCorner(k)) return wrap(angle(R.P, cornerOf(k)) - turns[k].a); const [a, b] = ends(k); return dist(R.P[a], R.P[b]) - R.targets[k]; };
    const worst = R => Math.max(0, ...ks.map(k => Math.abs(miss(R, k)) * 3 / sgs()[k])); // in units of an ordinary 3 mm error
    // Mirroring one corner across its neighbours can fit almost as well. Keep whichever fits best.
    const cost = R => ks.reduce((t, k) => t + (miss(R, k) / sgs()[k]) ** 2, 0);
    const attempt = from => {
      let R = full; for (let i = 0; i < 2; i++) { const t = {}; for (const k in meas) t[k] = toTrue(i ? R.P : from, k, tool, meas[k]); R = { ...full, targets: t, P: align(fit(full.S, t, i ? R.P : from, full.sg, turns), full.S) }; }
      if (!tangled(R.P) && area(R.P) > 0 && cost(R) < cost(full) * .7) full = R;
    };
    if (spare > 0 && worst(full) > 4) for (let i = 0; i < n; i++) {
      const P = full.P, a = P[(i + n - 1) % n], u = unit(sub(P[(i + 1) % n], a)), v = sub(P[i], a), f = add(a, sub([2 * dot(u, v) * u[0], 2 * dot(u, v) * u[1]], v));
      attempt(P.map((p, j) => j === i ? f : p));
    }
    // A poor sketch can settle into the wrong shape. Nudge the corners and see if a better one exists.
    let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647 - .5, big = Math.sqrt(Math.abs(area(full.S)));
    for (let i = 0; i < 24 && worst(full) > 12; i++) {
      attempt(full.S.map(p => [p[0] + rnd() * big * .3, p[1] + rnd() * big * .3]));
    }
    const own = worst(full);
    if (spare < 1) return { ...full, spare, off: own, ok: own < 10, suspects: own < 10 ? [] : ks };
    // Compare each gap with what ordinary 3 mm reading errors could explain.
    const sg = sgs(), Cov = know(full.P, ks, sg), tests = [];
    for (const k of ks) {
      const trust = backing(full.P, Cov, k, sg[k]); if (trust < .015) continue;
      const m = { ...meas }, u = { ...turns }; delete m[k]; delete u[k]; const R = solve(sketch, m, { ...tool, turns: u }), [a, b] = ends(k);
      const d = isCorner(k) ? miss(R, k) / RAD : dist(R.P[a], R.P[b]) - full.targets[k];
      tests.push({ k, d, score: Math.abs(miss(full, k)) / sg[k] / Math.sqrt(trust) });
    }
    if (!tests.length) return { ...full, spare: 0, off: own, ok: own < 10, suspects: own < 10 ? [] : ks };
    const top = Math.max(...tests.map(t => t.score)), ok = top < 3.3, all = tests.length === ks.length;
    const like = tests.filter(t => t.score > top * .93).sort((x, y) => isWall(x.k, n) - isWall(y.k, n)), of = k => tool.by && tool.by[k] || tool, fits = like.filter(t => !isCorner(t.k) && of(t.k).kind !== 'tape' && Math.abs(Math.abs(t.d) - of(t.k).l) < 12);
    const edge = !ok && fits.length === 1 ? fits[0] : null;
    const off = ok ? Math.max(0, ...lens.map(k => Math.abs(miss(full, k)))) : Math.abs((edge || like[0]).d);
    return { ...full, spare, off, ok, deg: !ok && !edge && isCorner(like[0].k), edge: edge && edge.k, all, tied: like.length > 3, suspects: ok ? [] : edge ? [edge.k] : like.slice(0, 3).map(t => t.k) };
  }

  // Finger scribble to corners.
  function corners(path) {
    if (path.length < 8) return null;
    const X = path.map(p => p[0]), Y = path.map(p => p[1]);
    const D = Math.hypot(Math.max(...X) - Math.min(...X), Math.max(...Y) - Math.min(...Y));
    const rdp = (Q, e) => {
      let m = 0, at = 0; const a = Q[0], b = Q[Q.length - 1], u = unit(sub(b, a));
      Q.forEach((p, i) => { const d = Math.abs(cross(u, sub(p, a))); if (d > m) { m = d; at = i; } });
      return m > e ? [...rdp(Q.slice(0, at + 1), e).slice(0, -1), ...rdp(Q.slice(at), e)] : [a, b];
    };
    let far = 0; path.forEach((p, i) => { if (dist(p, path[0]) > dist(path[far], path[0])) far = i; });
    let P = [...rdp(path.slice(0, far + 1), D * .035).slice(0, -1), ...rdp([...path.slice(far), path[0]], D * .035).slice(0, -1)];
    for (let go = true; go && P.length > 3;) {
      go = false;
      for (let i = 0; i < P.length; i++) {
        const q = P[(i + 1) % P.length];
        if (dist(P[i], q) < D * .06) { P[i] = [(P[i][0] + q[0]) / 2, (P[i][1] + q[1]) / 2]; P.splice((i + 1) % P.length, 1); go = true; break; }
        if (Math.abs(angle(P, i) - Math.PI) < 14 * RAD) { P.splice(i, 1); go = true; break; }
      }
    }
    if (P.length < 3 || Math.abs(area(P)) < D * D * .06) return null;
    return tidy(P);
  }
  function tidy(P) {
    if (area(P) < 0) P = [...P].reverse();
    let s = 0; P.forEach((p, i) => { if (p[0] + p[1] < P[s][0] + P[s][1]) s = i; });
    return [...P.slice(s), ...P.slice(0, s)];
  }

  return { isCorner, cornerOf, clearance, blocked, needsCard, canBeSquare, squareTurns, square, sub, add, dot, dist, unit, area, key, ends, isWall, angle, reflex, inside, tangled, pickDiagonals, direction, seat, cot, beside, toTrue, toReading, solve, check, corners, tidy };
})();
if (typeof module !== 'undefined') module.exports = Geo;
