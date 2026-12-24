{
const G = Geo, $ = id => document.getElementById(id), cv = $('cv'), ctx = cv.getContext('2d'), stage = $('stage'), panel = $('panel');
const L = i => String.fromCharCode(65 + i), name = k => { if (G.isCorner(k)) return L(G.cornerOf(k)); const [a, b] = dir(k); return L(a) + ' to ' + L(b); };
const still = matchMedia('(prefers-reduced-motion: reduce)');
const STORE = 'crooked-room-1';
const SHELF = 'crooked-room-tools';
// w = bottom edge lying flat, t = thickness, l = length. Sizes from Xiaomi's spec page.
const PRESETS = [{ id: 'xiaomi', name: 'Xiaomi Smart Laser Measure', w: 35, t: 21, l: 80 }];
let shelf = { list: [], last: null };
const keepShelf = () => { try { localStorage.setItem(SHELF, JSON.stringify(shelf)); } catch {} };
const usual = () => shelf.last ? { ...shelf.last } : null;
// The tool as it is being held right now: which edge sits in the corner, and how tall it stands.
const held = (t = S.tool) => !t || t.kind === 'tape' ? { kind: 'tape', w: 0, l: 0, ref: 'back' } : { kind: 'laser', w: t.side ? t.t : t.w, h: t.side ? t.w : t.t, l: t.l, ref: t.ref, side: !!t.side };
const tools = () => ({ ...held(), by: S.how, turns: S.corners === 'square' ? G.squareTurns(S.pts) : S.corners === 'angle' ? Object.fromEntries(Object.entries(S.turns).map(([k, d]) => [k, { a: (G.reflex(S.pts, G.cornerOf(k)) ? 360 - d : d) * Math.PI / 180, g: .5 * Math.PI / 180 }])) : {} });
// Readings for another way of doing the corners are kept, but only count while that way is chosen.
const counts = k => G.isCorner(k) ? S.corners === 'angle' : G.isWall(k, n()) || S.corners === 'diag';
const used = () => Object.fromEntries(Object.entries(S.meas).filter(([k]) => counts(k)));
const has = k => k in S.meas || k in S.turns;
const kind = k => G.isCorner(k) ? 'Corner' : G.isWall(k, n()) ? 'Wall' : 'Diagonal';
// Strongly angled corners (drawn more than about 11 degrees off square, since drawings are rough) are measured from the corner itself.
// Once everything is measured the solved angle counts too, because the drawing may have been far off.
const slantIn = (P, i) => G.reflex(P, i) ? 9 : Math.abs(G.cot(G.angle(P, i)));
const slant = i => Math.max(slantIn(S.pts, i), S.known && sol && !G.reflex(S.pts, i) ? slantIn(sol.P, i) : 0);
// A corner that was drawn square but is really angled, where "near" was too loose for this wall. Or null.
function surprise(k, P) {
  const h = S.how[k]; if (!h || !h.loose) return null;
  const [a, b] = G.ends(k), i = h.from, j = i === a ? b : a, odd = c => !G.reflex(S.pts, c) && slantIn(P, c) > .3;
  return h.e1 != null && odd(i) ? i : h.e2 > 15 && odd(j) ? j : null;
}
// Walls: start at a corner that sticks out, because from there the dot lands on a wall. The other way round needs a card.
// Diagonals: start where the laser fits, then where no card is needed.
function dir(k) {
  const [a, b] = G.direction(S.pts, k), out = i => G.reflex(S.pts, i);
  if (!G.isWall(k, n())) { const c = (i, j) => 2 * G.blocked(S.pts, i, j) + G.needsCard(S.pts, i, j); return c(b, a) < c(a, b) ? [b, a] : [a, b]; }
  const cost = i => out(i) ? -1 : slant(i) > .2 ? slant(i) : 0; return cost(b) < cost(a) ? [b, a] : [a, b];
}
// How this wall or diagonal should be measured. Stored with the reading, so later changes don't touch it.
function method(k) {
  const t = held(), [i, j] = dir(k); if (t.kind === 'tape') return t;
  if (!G.isWall(k, n())) return { ...t, from: i };
  const P = sol.P, w = c => G.dist(P[c], P[(c + 1) % n()]), i2 = j === (i + 1) % n() ? (i + n() - 1) % n() : i, j2 = j === (i + 1) % n() ? j : (j + n() - 1) % n();
  // Stay on the neighbouring walls, even when one is only a short chimney side.
  const room = Math.min(G.reflex(S.pts, i) ? 1e9 : w(i2), G.reflex(S.pts, j) ? 1e9 : w(j2)) * .5;
  const e = Math.max(20, Math.min(80, Math.round(room / 10) * 10)); // what "near the corner" usually comes to
  const corner = slant(i) > .2 && !G.reflex(S.pts, i);
  return { ...t, loose: true, from: i, e1: corner ? null : e, e2: corner || slant(j) > .2 && !G.reflex(S.pts, j) ? 15 : e };
}
// Made-up room for trying the flow. The sketch is deliberately a poor likeness of it.
const TRUE = [[0, 0], [4230, 60], [4150, 2700], [2950, 3640], [-90, 3520]];
const ROUGH = [[-.36, -.3], [.33, -.33], [.36, .1], [.14, .3], [-.33, .27]];
const fresh = () => ({ step: 'draw', pts: [], tool: usual(), choosing: false, sheet: null, how: {}, meas: {}, turns: {}, corners: null, skip: {}, plan: [], cur: null, typed: '', demo: false, back: false });
let S = fresh(), sol = null, shown = null, t0 = performance.now(), path = null, drag = null, note = '', dirty = true;

const save = () => { try { localStorage.setItem(STORE, JSON.stringify(S)); } catch {} };
const n = () => S.pts.length, walls = () => S.pts.map((_, i) => G.key(i, (i + 1) % n()));
// Only a laser has settings worth showing on the tool screen.
const asking = () => !S.tool || S.choosing || S.tool.kind === 'tape';
const metres = mm => (mm / 1000).toFixed(3);
const wallsDone = () => walls().every(k => k in S.meas || S.skip[k]);
// How far the walls miss each other if every corner is 90 degrees, in mm. Null when that can't be worked out.
function squareGap() {
  if (!G.canBeSquare(S.pts)) return null;
  const { gap } = G.square(S.pts, Object.fromEntries(Object.entries(S.meas).filter(([k]) => G.isWall(k, n()))), { ...tools(), turns: G.squareTurns(S.pts) });
  return gap == null ? null : Math.max(1, Math.round(gap));
}
const drawnSquare = () => S.pts.every((_, i) => { const a = G.angle(S.pts, i) * 180 / Math.PI; return Math.abs(a - (a > 180 ? 270 : 90)) <= 30; });
const span = mm => mm < 100 ? mm + ' mm' : mm < 1000 ? Math.round(mm / 10) + ' cm' : (mm / 1000).toFixed(1) + ' m';
// Three measured walls already fix a triangle.
const cornersOpen = () => n() > 3 || walls().some(k => !(k in S.meas));

function resolve() { sol = n() > 2 ? (S.step === 'result' ? (S.corners === 'square' ? G.square : G.check)(S.pts, used(), tools()) : G.solve(S.pts, used(), tools())) : null; }
function clearMeas() { S.meas = {}; S.turns = {}; S.corners = null; S.how = {}; S.skip = {}; S.plan = []; S.cur = null; S.known = false; S.again = {}; S.redoing = S.kept = null; shown = null; }

// Work out what to ask for next.
function advance() {
  S.typed = ''; S.redoing = S.kept = null;
  if (S.back) { S.back = false; }
  if (!wallsDone()) S.plan = walls();
  else if (!S.corners && cornersOpen()) { S.step = 'corners'; S.cur = null; return go(); }
  else if (S.corners === 'square') S.plan = walls();
  else if (S.corners === 'angle') S.plan = [...walls(), ...S.pts.map((_, i) => 'a' + i)];
  else {
    S.corners = 'diag'; const P = G.solve(S.pts, used(), tools()).P, diag = Object.keys(S.meas).filter(k => !G.isWall(k, n()));
    const planned = S.plan.filter(k => !G.isWall(k, n()) && !G.isCorner(k));
    if (!planned.length || planned.some(k => S.skip[k])) S.plan = [...walls(), ...G.pickDiagonals(P, diag, S.skip)];
  }
  S.cur = S.plan.find(k => !has(k) && !S.skip[k]) || null;
  if (!S.cur && wallsDone()) {
    const P = G.solve(S.pts, used(), tools()).P; S.known = true; S.again = S.again || {};
    const k = walls().find(k => k in S.meas && !S.again[k] && surprise(k, P) != null);
    if (k) { S.again[k] = L(surprise(k, P)); S.cur = S.redoing = k; }
  }
  S.step = S.cur ? 'measure' : 'result';
  go();
}
function go() { t0 = performance.now(); note = ''; resolve(); save(); render(); }

const demoReading = k => {
  if (G.isCorner(k)) return (G.angle(TRUE, G.cornerOf(k)) * 180 / Math.PI).toFixed(1);
  const [a, b] = G.ends(k), noise = ((a * 7 + b * 13) % 5) - 2;
  return metres(G.toReading(TRUE, k, method(k), G.dist(TRUE[a], TRUE[b])) + noise);
};

function enter() {
  if (G.isCorner(S.cur)) {
    const d = parseFloat(S.typed);
    if (!(d >= 10 && d < 180)) { note = 'Type the angle in degrees, for example 91.5.'; return render(); }
    S.turns[S.cur] = d; delete S.skip[S.cur]; return advance();
  }
  const v = Math.round(parseFloat(S.typed) * 1000);
  if (!(v >= 50 && v <= 60000)) { note = 'Type the reading in metres, for example 3.482.'; return render(); }
  // Stepping back and pressing Next again isn't a new reading, so keep where it was taken.
  const old = S.kept === S.cur && S.meas[S.cur] === v && S.how[S.cur], how = method(S.cur);
  if (old && old.kind !== 'tape' && how.kind !== 'tape') Object.assign(how, { from: old.from, e1: old.e1, e2: old.e2, loose: old.loose });
  S.meas[S.cur] = v; S.how[S.cur] = how; delete S.skip[S.cur]; advance();
}
function press(c) {
  if (c === 'del') S.typed = S.typed.slice(0, -1);
  else if (c === '.' ? !S.typed.includes('.') : S.typed.length < 7) S.typed += c === '.' && !S.typed ? '0.' : c;
  note = ''; render();
}
function goBack() {
  const last = list => list.slice().reverse().find(k => has(k) || S.skip[k]);
  if (S.step === 'tool') { if (S.choosing && S.tool && S.tool.kind !== 'tape') S.choosing = false; else S.step = 'draw'; }
  else if (S.step === 'measure' && S.back) { S.back = false; S.step = 'result'; } // was only redoing one reading
  else {
    if (S.redoing) delete S.again[S.redoing]; // ask again on the way forward
    const prev = last(S.step === 'corners' ? walls() : S.step === 'result' || S.redoing ? S.plan : S.plan.slice(0, S.plan.indexOf(S.cur)));
    // Before the first diagonal or angle comes the question how to do the corners.
    const ask = S.step !== 'corners' && !S.redoing && cornersOpen() && (S.step === 'result' || !G.isWall(S.cur, n())) && (!prev || G.isWall(prev, n()));
    S.redoing = null;
    if (ask) { S.step = 'corners'; S.corners = S.cur = null; }
    else if (prev) { S.step = 'measure'; S.cur = S.kept = prev; S.typed = prev in S.turns ? String(S.turns[prev]) : prev in S.meas ? metres(S.meas[prev]) : ''; delete S.skip[prev]; } else S.step = 'tool';
  }
  go();
}
const redo = k => { S.redoing = S.kept = null; S.cur = k; S.typed = ''; S.step = 'measure'; S.back = true; go(); };

// ---------- panel ----------
const btn = (id, text, cls = 'b', more = '') => `<button type="button" class="${cls}" data-do="${id}" ${more}>${text}</button>`;
const pad = () => `<div class="pad">${[1, 2, 3].map(k => btn('k:' + k, k)).join('')}${btn('k:del', '⌫', 'b', 'aria-label="Delete last digit"')}${[4, 5, 6].map(k => btn('k:' + k, k)).join('')}${btn('enter', 'Next', 'b go')}${[7, 8, 9].map(k => btn('k:' + k, k)).join('')}${btn('k:.', '.', 'b', 'aria-label="Decimal point"')}${btn('k:0', '0', 'b zero')}</div>`;
function render() {
  const steps = ['Draw', 'Tool', 'Walls', 'Corners', 'Room'];
  const at = { draw: 0, tool: 1, corners: 3, result: 4 }[S.step] ?? (G.isWall(S.cur, n()) ? 2 : 3);
  $('nav').innerHTML = steps.map((s, i) => `<span class="${i === at ? 'on' : i < at ? 'was' : ''}" ${i === at ? 'aria-current="step"' : ''}>${s}</span>`).join('');
  $('back').classList.toggle('off', S.step === 'draw'); $('back').disabled = S.step === 'draw';
  const blank = S.step === 'draw' && !n(); $('restart').classList.toggle('off', blank); $('restart').disabled = blank;
  stage.className = S.step; dirty = true;
  const say = note ? `<div class="warn" role="alert">${note}</div>` : '';

  if (S.step === 'draw') {
    const has = n() > 2, bad = has && G.tangled(S.pts);
    panel.innerHTML = has
      ? `<h1>${n()} corners. Is that every one?</h1><p>Drag a corner to move it. Tap it to remove it. Tap a small dot on a wall to add one.</p>${bad ? '<div class="warn" role="alert">Two walls cross. Drag a corner until they don’t.</div>' : say}
         <div class="row">${btn('clear', 'Draw again')}${btn('tool', 'Next', 'b go', bad ? 'disabled' : '')}</div>`
      : `<h1>Draw the shape of your room</h1><p>Go round the walls with one finger, back to where you started. Rough is fine: the measurements will fix it.</p>${say}
         ${btn('demo', 'Try it with an example room', 'quiet')}`;
  }
  if (S.step === 'tool') {
    const t = S.tool;
    if (asking()) panel.innerHTML = `<h1>How do you want to measure?</h1>
      ${btn('manual', '<b>Manual measurement</b><span>Type in each number yourself</span>', 'b pick')}
      ${btn('connect', '<b>Connected laser measure</b><span>Readings go in by themselves</span>', 'b pick')}`;
    else panel.innerHTML = `<h1></h1>${quick()}
      <div class="row">${btn('start', 'Next', 'b go')}</div>
      <div class="row">${btn('edit', 'Change its size', 'quiet')}${btn('choose', 'Use something else', 'quiet')}</div>`;
    if (!asking()) panel.querySelector('h1').textContent = t.name;
  }
  if (S.step === 'corners') {
    const ok = G.canBeSquare(S.pts), c = G.pickDiagonals(sol.P, [], S.skip).length;
    // Over 10 cm is more than reading errors or a slightly crooked corner explain.
    const gap = squareGap(), fits = gap != null && gap <= 15 && drawnSquare() ? gap : null, no = !ok || gap > 100, sq = btn('corners:square', `<b>${fits ? 'Yes, all corners are 90°' : 'All corners are 90°'}</b><span>${!ok ? 'Not possible with the shape you drew' : gap > 15 ? `Your walls would miss each other by ${span(gap)}` : 'Nothing more to measure'}</span>`, fits ? 'b pick go' : 'b pick', no ? 'disabled' : '');
    panel.innerHTML = `${fits ? `<h1>Are all corners 90°?</h1><p>It looks like it: your walls close to within ${fits} mm that way. A room that leans can close too, so measure if you’re not sure.</p>${sq}` : '<h1>How do you want to measure the corners?</h1>'}
      ${c ? btn('corners:diag', `<b>Measure diagonals</b><span>Most exact. ${c === 1 ? 'One measurement' : c + ' measurements'} across the room.</span>`, 'b pick') : ''}
      ${btn('corners:angle', '<b>Type in the angles</b><span>With an angle finder, one corner at a time</span>', 'b pick')}
      ${fits ? '' : sq}`;
  }
  if (S.step === 'measure' && G.isCorner(S.cur)) {
    const i = G.cornerOf(S.cur);
    panel.innerHTML = `<h1>Corner ${L(i)}</h1><p>${G.reflex(S.pts, i) ? `This corner sticks out. Put the angle finder around it, flat against both walls, and type the angle.` : `Put the angle finder in corner ${L(i)}, flat against both walls, and type the angle.`}</p>${say}
      <div id="read"><span id="num" class="${S.typed ? '' : 'none'}">${S.typed || '0.0'}°</span><span>${i + 1} of ${n()}</span></div>${pad()}
      <div class="row">${btn('skip', 'Can’t measure this', 'quiet')}${btn('right', 'It’s 90°', 'quiet')}${S.demo ? btn('fill', 'Example', 'quiet', 'aria-label="Use the example reading"') : ''}</div>`;
  } else if (S.step === 'measure') {
    const [a, b] = dir(S.cur), M = method(S.cur), wall = G.isWall(S.cur, n()), tape = S.tool.kind === 'tape', side = S.tool.side ? ' (screen sideways)' : '';
    const same = S.plan.filter(k => G.isWall(k, n()) === wall), num = same.indexOf(S.cur) + 1;
    const how = tape ? `Hold the end of the tape in corner ${L(a)} and read it at ${L(b)}.`
      : wall ? (G.reflex(S.pts, a) ? `Hold the laser${side} beside the wall, with its bottom edge level with corner ${L(a)}. ` : M.e1 == null ? `Put the laser${side} in corner ${L(a)}. ` : `Hold the bottom edge${side} against the wall near ${L(a)}. `)
        + (G.reflex(S.pts, b) ? `Point along the wall at a card held at ${L(b)}.` : M.e2 === M.e1 ? `Point at the wall near ${L(b)}.` : `Point right beside corner ${L(b)}.`)
      : (G.seat(sol.P, a, b, M.w).side ? `Hold one bottom corner of the laser${side} against corner ${L(a)}. ` : G.reflex(sol.P, a) ? `Hold the bottom edge${side} against corner ${L(a)}. ` : `Push the laser${side} into corner ${L(a)} until both bottom corners touch. `) + (G.reflex(sol.P, b) && !G.needsCard(sol.P, a, b) ? `Turn it until the dot lands on the wall right beside corner ${L(b)}.` : `Turn it until the dot lands in corner ${L(b)}.`);
    const redoing = S.redoing === S.cur, linked = S.tool.link && Laser.state === 'on';
    const card = !tape && !wall && G.needsCard(sol.P, a, b) ? ` Hold a card at ${L(b)} to aim at.` : wall && !tape && num === 1 ? ' Red streak along the wall? Move away from it a little.' : '';
    panel.innerHTML = `<h1>${wall ? 'Wall' : 'Diagonal'} ${L(a)} to ${L(b)}${redoing ? ', once more' : ''}</h1><p>${redoing ? `Corner ${S.again[S.cur]} is more angled than you drew it. ` : ''}${how}${card}${linked && num === 1 && wall ? ' Then press the laser’s button: the number goes in by itself.' : ''}</p>${S.tool.link && !linked ? btn('relink', 'Laser not connected. Tap to connect', 'b link') : ''}${say}
      <div id="read"><span id="num" class="${S.typed ? '' : 'none'}">${S.typed || '0.000'} m</span><span>${num} of ${same.length}</span></div>
      ${pad()}
      <div class="row">${btn('skip', 'Can’t measure this', 'quiet')}${tape ? btn('swap', 'Change tool', 'quiet') : btn('quick', 'Laser settings', 'quiet')}${S.demo ? btn('fill', 'Example', 'quiet', 'aria-label="Use the example reading"') : ''}</div>`;
  }
  if (S.step === 'result') {
    const r = sol, off = Math.round(r.off), sq = S.corners === 'square', list = [...Object.keys(S.meas), ...Object.keys(S.turns)].filter(counts).sort((x, y) => S.plan.indexOf(x) - S.plan.indexOf(y));
    const head = sq && r.spare >= 0 ? (r.ok ? 'This is your room' : 'The walls don’t meet') : r.ok ? (r.spare > 0 ? 'The measurements agree' : r.spare === 0 ? 'This is your room' : 'Nearly there') : 'Something doesn’t fit';
    const text = sq && r.spare >= 0 ? (r.ok ? `Drawn with every corner at 90°.${r.gap == null ? '' : ` The walls close to within ${Math.max(1, off)} mm.`} The corners themselves weren’t measured.` : `With every corner at 90° they miss each other by ${off < 1000 ? off + ' mm' : (off / 1000).toFixed(1) + ' m'}. Either a wall reading is wrong, or the corners aren’t all square.`)
      : r.deg ? `One angle is off by roughly ${r.off.toFixed(1)}°. Measure the marked ${r.suspects.length > 1 ? 'ones again, one at a time.' : 'one again.'}`
      : r.ok
      ? (r.spare > 0 ? `All ${list.length} readings fit together to within ${Math.max(1, off)} mm.${r.all ? '' : ' A few have no second reading to confirm them.'}` : r.spare === 0 ? 'There was no spare measurement to check it with, so a wrong reading wouldn’t show.' : 'Too few measurements to be sure of the corners. Some angles still come from your drawing.')
      : r.edge ? `${name(r.edge)} is the likeliest: it’s out by about ${off} mm, roughly the length of your laser. Was it measured from the wrong edge?` : r.spare > 0 ? `One reading is off by roughly ${off < 1000 ? off + ' mm' : (off / 1000).toFixed(1) + ' m'}. ${r.tied ? 'It could be any of several, so start with the marked ones.' : r.suspects.length > 1 ? 'Measure the marked ones again, one at a time.' : 'Measure the marked one again.'}` : 'These lengths can’t form a closed room. Measure the walls again.';
    panel.innerHTML = `<h1>${head}</h1><p>${text}</p>
      <div class="facts"><div><b>${(Math.abs(G.area(r.P)) / 1e6).toFixed(2)} m²</b><span>floor area</span></div><div><b>${(r.P.reduce((s, p, i) => s + G.dist(p, r.P[(i + 1) % n()]), 0) / 1000).toFixed(2)} m</b><span>around the walls</span></div></div>
      <p>Tap a reading to measure it again. The small numbers are the corner corrections.</p>
      <ul>${list.map(k => { const c = G.isCorner(k), g = c ? 0 : Math.round(r.targets[k] - S.meas[k]); return `<li class="${r.suspects.includes(k) ? 'bad' : ''}"><button type="button" data-do="redo:${k}"><span>${kind(k)} ${name(k)}</span><small>${g ? (g > 0 ? '+' : '−') + Math.abs(g) + ' mm' : ''}</small><b>${c ? S.turns[k] + '°' : metres(r.targets[k]) + ' m'}</b></button></li>`; }).join('')}
      ${Object.keys(S.skip).filter(counts).map(k => `<li><button type="button" data-do="redo:${k}"><span>${kind(k)} ${name(k)}</span><small>skipped</small><b></b></button></li>`).join('')}</ul>
      <div class="row">${btn('copy', 'Copy numbers')}${btn('restart', 'New room', 'b go')}</div>${cornersOpen() ? btn('recorner', 'Measure the corners another way', 'quiet') : ''}`;
  }
}

// Settings you might flip between readings.
const quick = () => { const t = S.tool, on = x => `aria-pressed="${x}"`; return `
  <fieldset><legend>It measures from its</legend><div class="row">${btn('ref:back', 'Bottom edge', 'b', on(t.ref === 'back'))}${btn('ref:front', 'Top edge', 'b', on(t.ref === 'front'))}</div></fieldset>
  <fieldset><legend>You hold it</legend><div class="row">${btn('side:0', `Screen up, ${t.w} mm`, 'b', on(!t.side))}${btn('side:1', `Screen sideways, ${t.t} mm`, 'b', on(!!t.side))}</div><p class="hint">${t.w > t.t ? 'Screen up is best: the narrow long side faces the wall, so the beam stays further off it.' : ''}</p></fieldset>`; };

// ---------- pop-up ----------
const sheet = $('sheet');
// Lasers to pick from. The Xiaomi can't type like a keyboard, so it isn't offered on that route.
const lasers = keyboard => [...shelf.list, ...PRESETS.filter(p => !shelf.list.some(t => t.id === p.id))].filter(t => !keyboard || t.id !== 'xiaomi');
const sheetBack = '<button type="button" class="back" data-do="sheet-back" aria-label="Back">' + $('back').innerHTML + '</button>';
function drawSheet() {
  const q = S.sheet; $('top').classList.toggle('under', !!q);
  if (!q) { if (sheet.open) sheet.close(); return; }
  if (q.view === 'list') {
    const all = lasers(q.draft?.from);
    sheet.innerHTML = `${sheetBack}<h1 id="sheet-title">Which laser?</h1>${all.map((t, i) => btn('laser-pick:' + i, `<b></b><span>${shelf.list.includes(t) ? 'Set up' : 'Sizes already filled in'}: ${+t.w} × ${+t.t} × ${+t.l} mm</span>`, 'b pick')).join('')}
      ${btn('laser-new', '<b>Another laser</b><span>You enter its size once</span>', 'b pick')}`;
    all.forEach((t, i) => { sheet.querySelectorAll('.pick b')[i].textContent = t.name; });
  }
  if (q.view === 'edit') {
    const d = q.draft;
    sheet.innerHTML = `${sheetBack}<h1 id="sheet-title">${d.isNew ? 'Set up your laser' : 'Its size'}</h1><p>${d.id === 'xiaomi' ? 'These are Xiaomi’s own numbers. Check them against yours.' : 'Measure the body with a ruler, in millimetres.'}</p>
      ${d.id === 'xiaomi' ? '' : '<label>Name<input id="q-name" maxlength="40" autocomplete="off"></label>'}
      <div class="row">${[['w', 'Bottom edge'], ['t', 'Thickness'], ['l', 'Length']].map(([k, s]) => `<label>${s}<input id="q-${k}" data-dim="${k}" inputmode="decimal" autocomplete="off"></label>`).join('')}</div>
      <div id="q-err" class="warn" role="alert" hidden></div>
      <div class="row">${btn('save', 'Save', 'b go')}</div>${!d.isNew ? btn('forget', 'Remove this laser', 'quiet') : ''}`;
    for (const k of ['name', 'w', 't', 'l']) if ($('q-' + k)) $('q-' + k).value = d[k] ?? '';
  }
  if (q.view === 'connect') {
    sheet.innerHTML = `${sheetBack}<h1 id="sheet-title">Connect your laser</h1>
      ${btn('keys', '<b>It has a keyboard mode</b><span>Pair it in your phone’s Bluetooth settings first, then press its button for each reading</span>', 'b pick')}
      ${Laser.supported() ? btn('xiaomi', '<b>Xiaomi Smart Laser Measure</b><span>Over Bluetooth. Press its button for each reading.</span>', 'b pick')
        : btn('none', '<b>Xiaomi Smart Laser Measure</b><span>This page isn’t allowed to use Bluetooth. Type its readings in for now.</span>', 'b pick', 'disabled')}`;
  }
  if (q.view === 'pair') sheet.innerHTML = `${sheetBack}<h1 id="sheet-title">Pair your laser once</h1><p>Reset the laser (its manual shows how), turn its Bluetooth on, and make sure no other phone or computer is connected to it.</p>
      <p>After this it stops working in the Xiaomi Home app, until you add it there again.</p>
      <div class="row">${btn('pair', 'Pair', 'b go')}</div>${btn('have-token', 'I already have its token', 'quiet')}`;
  if (q.view === 'token') sheet.innerHTML = `${sheetBack}<h1 id="sheet-title">Its token</h1><p>The 24 characters after “token” in laser_keys.json. It stays in this browser.</p>
      <label>Token<input id="q-token" maxlength="40" autocomplete="off" autocapitalize="off" spellcheck="false"></label><div id="q-err" class="warn" role="alert" hidden></div>
      <div class="row">${btn('use-token', 'Connect', 'b go')}</div>`;
  if (q.view === 'link') sheet.innerHTML = `${sheetBack}<h1 id="sheet-title">Connecting</h1><p>Make sure the laser’s Bluetooth is on.</p><p id="q-say" role="status"></p><div id="q-more"></div>`;
  if (q.view === 'restart') {
    const c = Object.keys(S.meas).length + Object.keys(S.turns).length;
    sheet.innerHTML = `${sheetBack}<h1 id="sheet-title">Start a new room?</h1><p>This clears the drawing and ${c === 1 ? 'your reading' : `all ${c} readings`}. Your laser stays set up.</p>
      <div class="row">${btn('wipe', 'Clear and restart', 'b go')}</div>`;
  }
  if (q.view === 'quick') {
    sheet.innerHTML = `${sheetBack}<h1 id="sheet-title">Laser settings</h1><p>Used from this reading on. Earlier readings keep the settings they were taken with.</p>${quick()}
      <div class="row">${btn('close', 'Done', 'b go')}</div>${btn('swap', 'Use something else', 'quiet')}`;
  }
  if (!sheet.open) sheet.showModal();
}
const show = (view, draft) => { S.sheet = view ? { view, draft } : null; dim = null; t0 = performance.now(); drawSheet(); dirty = true; };
let dim = null;
sheet.addEventListener('focusin', e => { dim = e.target.dataset.dim || null; dirty = true; });
sheet.addEventListener('input', e => { const k = e.target.id.slice(2); if (S.sheet?.draft) S.sheet.draft[k] = k === 'name' ? e.target.value : e.target.value.replace(',', '.'); dirty = true; });
sheet.addEventListener('cancel', e => { e.preventDefault(); if (S.sheet?.view === 'link') Laser.stop(); show(null); });
sheet.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); act(S.sheet?.view === 'token' ? 'use-token' : 'save'); } });
sheet.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) tap(b); else if (e.target === sheet && S.sheet?.view !== 'link' && e.clientY < sheet.getBoundingClientRect().top) show(null); });

function adopt(t) { S.tool = t; S.choosing = false; shelf.last = { ...t }; keepShelf(); show(null); go(); }
const ready = (t, link = false) => adopt({ kind: 'laser', ref: 'back', side: false, ...(shelf.last?.id === t.id ? shelf.last : {}), link, id: t.id, name: t.name, w: t.w, t: t.t, l: t.l });
// ---------- Bluetooth laser ----------
function link(o = {}) {
  show('link');
  Laser.connect(o).then(() => {
    if (Laser.state !== 'on' || S.sheet?.view !== 'link') return;
    if (S.step !== 'tool') { S.tool.link = true; show(null); return go(); }
    let t = shelf.list.find(x => x.id === 'xiaomi'); if (!t) shelf.list = [t = PRESETS[0], ...shelf.list];
    ready(t, true);
  }, e => {
    if (S.sheet?.view !== 'link') return;
    $('sheet-title').textContent = 'Not connected'; $('q-say').textContent = e.message || 'No laser was chosen.';
    $('q-more').innerHTML = `<div class="row">${e.badToken ? btn('pair-again', 'Pair it again', 'b go') : btn(Laser.token() ? 'relink' : 'pair', 'Try again', 'b go')}</div>`;
  });
}
Laser.onsay = t => { if ($('q-say')) $('q-say').textContent = t; };
Laser.onstate = () => { if (S.tool?.link && S.step === 'measure') render(); };
// Show the number for a moment, then move on. Pressing the laser again within that moment replaces it.
let settle = 0;
Laser.onreading = mm => {
  if (S.step !== 'measure' || G.isCorner(S.cur) || S.sheet || !S.tool?.link) return;
  clearTimeout(settle); const k = S.cur, was = S.typed = metres(mm); note = ''; render();
  settle = setTimeout(() => { if (S.step === 'measure' && S.cur === k && S.typed === was && !S.sheet) enter(); }, 1000);
};
function act(d, v) {
  // Typing it in works like a tape: corner to corner, nothing to set up.
  if (d === 'manual') { adopt({ kind: 'tape' }); advance(); return true; }
  if (d === 'connect') { show('connect'); return true; }
  if (d === 'keys') { if (lasers(true).length) show('list', { from: 'connect' }); else act('laser-new', 'connect'); return true; }
  if (d === 'xiaomi') { if (Laser.token()) link(); else show('pair'); return true; }
  if (d === 'pair') { link({ pair: true }); return true; }
  if (d === 'pair-again') { Laser.forget(); show('pair'); return true; }
  if (d === 'have-token') { show('token'); return true; }
  if (d === 'use-token') {
    const v = $('q-token').value.trim().toLowerCase();
    if (!/^[0-9a-f]{24}$/.test(v)) { $('q-err').hidden = false; $('q-err').textContent = 'A token is 24 characters: digits and the letters a to f.'; return true; }
    Laser.keep(v); link(); return true;
  }
  if (d === 'relink') { if (Laser.token()) link({ again: true }); else show('pair'); return true; }
  if (d === 'choose') { S.choosing = true; go(); return true; }
  if (d === 'swap') { show(null); S.step = 'tool'; S.choosing = true; go(); return true; }
  if (d === 'laser-pick') {
    const t = lasers(S.sheet.draft?.from)[v];
    shelf.list.includes(t) ? ready(t) : show('edit', { ...t, isNew: true, from: S.sheet.draft?.from }); return true;
  }
  if (d === 'laser-new') { show('edit', { id: 'l' + Date.now(), name: '', w: '', t: '', l: '', isNew: true, from: v === 'connect' ? v : S.sheet.draft?.from }); return true; }
  if (d === 'edit') { const { id, name, w, t, l } = S.tool; show('edit', { id, name, w, t, l }); return true; }
  if (d === 'quick') { show('quick'); return true; }
  if (d === 'close') { show(null); return true; }
  if (d === 'sheet-back') {
    const { view, draft } = S.sheet, from = draft?.from;
    if (view === 'link') Laser.stop();
    if (view === 'token') { show('pair'); return true; }
    if (view === 'pair' || view === 'link') { show(S.step === 'tool' ? 'connect' : null); return true; }
    if (view === 'edit' && draft.isNew && (!from || lasers(true).length)) show('list', from && { from }); else show(from || null);
    return true;
  }
  if (d === 'forget') {
    const id = S.sheet.draft.id; shelf.list = shelf.list.filter(t => t.id !== id); if (shelf.last?.id === id) shelf.last = null;
    S.tool = null; S.choosing = false; keepShelf(); show(null); go(); return true;
  }
  if (d === 'save') {
    const q = S.sheet.draft, t = { id: q.id, name: String(q.name).trim() || 'My laser', w: parseFloat(q.w), t: parseFloat(q.t), l: parseFloat(q.l) };
    const bad = !(t.w >= 5 && t.w <= 150) ? 'The bottom edge should be 5 to 150 mm.' : !(t.t >= 5 && t.t <= 150) ? 'The thickness should be 5 to 150 mm.' : !(t.l >= 20 && t.l <= 400) ? 'The length should be 20 to 400 mm.' : '';
    if (bad) { $('q-err').hidden = false; $('q-err').textContent = bad; return true; }
    shelf.list = [t, ...shelf.list.filter(x => x.id !== t.id)]; ready(t); return true;
  }
  if (d === 'ref' || d === 'side') {
    if (d === 'ref') S.tool.ref = v; else S.tool.side = v === '1';
    shelf.last = { ...S.tool }; keepShelf(); go(); drawSheet(); return true;
  }
}
for (const el of [panel, $('top')]) el.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) tap(b); });
function startOver() { show(null); S = fresh(); shown = null; go(); }
function tap(b) {
  const [d, v] = [b.dataset.do.split(':')[0], b.dataset.do.slice(b.dataset.do.indexOf(':') + 1)];
  if (act(d, v)) return;
  if (d === 'k') press(v);
  if (d === 'enter') enter();
  if (d === 'back') goBack();
  if (d === 'clear') { S.pts = []; S.demo = false; clearMeas(); go(); }
  if (d === 'demo') { S.pts = ROUGH.map(p => [...p]); S.demo = true; clearMeas(); go(); }
  if (d === 'tool') { S.step = 'tool'; go(); }
  if (d === 'start') advance();
  if (d === 'corners') { S.corners = v; S.known = false; S.plan = walls(); advance(); }
  if (d === 'recorner') { S.corners = S.cur = null; S.step = 'corners'; go(); }
  if (d === 'right') { S.typed = '90'; enter(); }
  if (d === 'fill') { S.typed = demoReading(S.cur); note = ''; render(); }
  if (d === 'skip') { if (S.redoing !== S.cur) { S.skip[S.cur] = 1; delete S.meas[S.cur]; delete S.turns[S.cur]; } advance(); }
  if (d === 'redo') redo(v);
  if (d === 'restart') { if (Object.keys(S.meas).length + Object.keys(S.turns).length) show('restart'); else startOver(); }
  if (d === 'wipe') startOver();
  if (d === 'copy') {
    const text = Object.keys(sol.targets).map(k => `${G.isWall(k, n()) ? 'Wall' : 'Diagonal'} ${name(k)}: ${metres(sol.targets[k])} m`).concat(sol.P.map((_, i) => `Corner ${L(i)}: ${(G.angle(sol.P, i) * 180 / Math.PI).toFixed(1)}°`)).join('\n');
    const done = s => { b.textContent = s; };
    try { navigator.clipboard.writeText(text).then(() => done('Copied'), () => done('Copy was blocked')); } catch { done('Copy was blocked'); }
  }
}
// Real keyboards work, and so do lasers that type like a keyboard.
addEventListener('keydown', e => {
  if (S.step !== 'measure' || S.sheet || e.ctrlKey || e.metaKey || e.altKey) return;
  if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === '.' || e.key === ',') press('.');
  else if (e.key === 'Backspace') press('del'); else if (e.key === 'Enter' && S.typed) enter(); else return;
  e.preventDefault();
});

// ---------- drawing with a finger ----------
const spot = e => { const r = cv.getBoundingClientRect(), m = Math.min(r.width, r.height); return [(e.clientX - r.left - r.width / 2) / m, (e.clientY - r.top - r.height / 2) / m, m]; };
const hit = (list, p, r) => { let b = -1, d = r / p[2]; list.forEach((q, i) => { const e = G.dist(q, p); if (e < d) { d = e; b = i; } }); return b; };
const mids = () => S.pts.map((p, i) => { const q = S.pts[(i + 1) % n()]; return [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; });
cv.addEventListener('pointerdown', e => {
  if (S.step !== 'draw') return; const p = spot(e); cv.setPointerCapture(e.pointerId); note = '';
  if (n() < 3) { path = [[p[0], p[1]]]; return; }
  let i = hit(S.pts, p, 26), born = false;
  if (i < 0) { const m = hit(mids(), p, 24); if (m >= 0 && n() < 16) { i = m + 1; S.pts.splice(i, 0, mids()[m]); born = true; clearMeas(); S.demo = false; } }
  if (i >= 0) drag = { i, born, from: p, moved: false }; dirty = true;
});
cv.addEventListener('pointermove', e => {
  if (!path && !drag) return; const p = spot(e); dirty = true;
  if (path) { if (G.dist(p, path[path.length - 1]) > .008) path.push([p[0], p[1]]); return; }
  if (G.dist(p, drag.from) * p[2] > 6) drag.moved = true;
  if (drag.moved) S.pts[drag.i] = [p[0], p[1]];
});
const lift = e => {
  if (path) {
    const c = e.type === 'pointerup' ? G.corners(path) : null; path = null;
    if (c && !G.tangled(c)) { S.pts = c; clearMeas(); } else note = c ? 'That line crossed itself. Draw once round the room.' : 'Go all the way round the room, back to where you started.';
    t0 = performance.now(); save(); render();
  } else if (drag) {
    if (!drag.moved && !drag.born && n() > 3) { S.pts.splice(drag.i, 1); clearMeas(); S.demo = false; }
    if (n() > 2 && !G.tangled(S.pts)) { const t = G.tidy(S.pts); if (t[0] !== S.pts[0] || t[1] !== S.pts[1]) { S.pts = t; clearMeas(); S.demo = false; } }
    drag = null; save(); render();
  }
};
cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);

// ---------- pictures ----------
let C = {}, W = 0, H = 0, DPR = 1;
const FONT = 'Figtree, system-ui, sans-serif', ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
function colours() {
  const probe = document.createElement('i'); document.body.append(probe);
  for (const c of ['bg', 'ink', 'soft', 'floor', 'wall', 'line', 'red', 'body', 'case', 'side', 'edge', 'glass', 'shade', 'left', 'back', 'ground', 'done']) { probe.style.color = `var(--${c})`; C[c] = getComputedStyle(probe).color; }
  probe.remove(); dirty = true;
}
const line = (ps, close) => { ctx.beginPath(); ps.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); if (close) ctx.closePath(); };
const paint = (ps, fill, stroke, w = 2) => { line(ps, !!fill); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.stroke(); } };
const text = (s, x, y, size = 14, col = C.ink, weight = 700, al = 'center') => { ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = al; ctx.textBaseline = 'middle'; ctx.fillStyle = col; ctx.fillText(s, x, y); };
const halo = (s, x, y, size, col = C.ink) => { ctx.font = `700 ${size}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 5; ctx.strokeStyle = C.bg; ctx.strokeText(s, x, y); ctx.fillStyle = col; ctx.fillText(s, x, y); };
const disc = (p, r, fill, stroke, w = 2) => { ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 7); if (fill) { ctx.fillStyle = fill; ctx.fill(); } if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = w; ctx.stroke(); } };
const tag = (i, p, hot) => { disc(p, 12, hot ? C.red : C.bg, hot ? null : C.ink, 1.5); text(L(i), p[0], p[1] + .5, 13, hot ? C.bg : C.ink); };
const box = P => { const X = P.map(p => p[0]), Y = P.map(p => p[1]); return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; };

// Soft shapes: light and shadow instead of outlines. Plain canvas, so it stays light on a phone.
// A blurred shadow of a shape, without the shape itself.
function shadow(ps, blur, dx = 0, dy = 0, col = C.shade) {
  ctx.save(); ctx.shadowColor = col; ctx.shadowBlur = blur * DPR; ctx.shadowOffsetX = (5000 + dx) * DPR; ctx.shadowOffsetY = dy * DPR;
  line(ps.map(p => [p[0] - 5000, p[1]]), true); ctx.fillStyle = '#000'; ctx.fill(); ctx.restore();
}
// A colour part of the way between two others.
const blend = (a, b, k) => { const n = c => c.match(/[\d.]+/g).map(Number), x = n(a), y = n(b); return `rgb(${[0, 1, 2].map(i => Math.round(x[i] + (y[i] - x[i]) * k)).join(',')})`; };
const ring = (p, r) => Array.from({ length: 32 }, (_, i) => [p[0] + Math.cos(i / 16 * Math.PI) * r, p[1] + Math.sin(i / 16 * Math.PI) * r]);
function glow(a, b, w = 2.5) { ctx.globalAlpha = .16; paint([a, b], null, C.red, w * 3.4); ctx.globalAlpha = 1; paint([a, b], null, C.red, w); }
function redDot(p, r = 5) {
  const g = ctx.createRadialGradient(...p, 0, ...p, r * 4); g.addColorStop(0, '#ff3a2e99'); g.addColorStop(1, '#ff3a2e00');
  disc(p, r * 4, g); disc(p, r, C.red); disc(p, r * .35, '#ff9a92');
}
const pin = (i, p, hot) => { shadow(ring(p, 11), 7, 0, 2); disc(p, 12, hot ? C.red : C.bg); text(L(i), p[0], p[1] + .5, 13, hot ? C.bg : C.ink); };

// The laser as a solid. at = middle of its bottom edge, u = the way it points. pr can be any projection.
function solid(pr, at, u, w, l, h, o = {}) {
  const N = [-u[1], u[0]], q = (x, y, z = h) => pr(G.add(G.add(at, u, x), N, y), z), side = o.side || 0;
  const area = ps => ps.reduce((a, p, i) => { const b = ps[(i + 1) % ps.length]; return a + p[0] * b[1] - p[1] * b[0]; }, 0);
  const block = (x1, x2, y1, y2, r) => [[x2 - r, y1 + r, -90], [x2 - r, y2 - r, 0], [x1 + r, y2 - r, 90], [x1 + r, y1 + r, 180]].flatMap(([x, y, a]) => [0, 1, 2, 3, 4].map(i => { const b = (a + i * 22.5) * Math.PI / 180; return [x + Math.cos(b) * r, y + Math.sin(b) * r]; }));
  const R = Math.min(w, l) * .13, foot = block(0, l, -w / 2, w / 2, R), top = foot.map(p => q(...p)), turn = Math.sign(area(top)), low = foot.map(p => q(...p, 0));
  const size = Math.sqrt(Math.abs(area(top)) / 2);
  if (!o.bare) { shadow(low, size * .22, -size * .03, size * .05); shadow(low, size * .06, 0, 1); }
  if (h) foot.forEach((a, i) => {
    const k = (i + 1) % foot.length, f = [top[k], top[i], low[i], low[k]]; if (area(f) * turn <= .01) return;
    const d = G.unit(G.sub(low[k], low[i])), tone = blend(C.side, C.edge, Math.max(0, -d[1] * turn) * .22); paint(f, tone, tone, .8);
  });
  if (o.hot) paint([q(0, -w / 2 + R, 0), q(0, w / 2 - R, 0)], null, C.red, 4);
  // The rounded rim catches a little light, in steps small enough to look smooth.
  for (let i = 0; i < 4; i++) { const b = R * .13 * i; paint(block(b, l - b, -w / 2 + b, w / 2 - b, R).map(p => q(...p)), blend(C.case, C.edge, [.35, .55, .25, 0][i])); }
  const round = (x, y, r, z = h) => Array.from({ length: 28 }, (_, i) => q(x + Math.cos(i / 14 * Math.PI) * r, y + Math.sin(i / 14 * Math.PI) * r, z));
  if (o.tape) { paint(round(l / 2, 0, w * .33), C.side); paint(round(l / 2, 0, w * .29), C.edge); return { button: q(l / 2, 0), nose: q(l, 0, h * .5) }; }
  const lamp = down => { ctx.globalAlpha = down * .55; return '#ffffff'; }, press = o.press || 0;
  if (side) { // the screen faces sideways: on that side if we can see it, else as a lit edge
    const y = side * w / 2, on = (x, z) => q(x * l, y, z * h), wall = [on(.2, 1), on(.8, 1), on(.8, 0), on(.2, 0)], seen = h && Math.abs(area(wall)) > 8 && area(wall) * turn * -side > 0;
    if (seen) {
      paint([on(.52, .8), on(.86, .8), on(.86, .2), on(.52, .2)], C.glass); const oval = r => Array.from({ length: 24 }, (_, i) => on(.27 + Math.cos(i / 12 * Math.PI) * r, .5 + Math.sin(i / 12 * Math.PI) * r * l / h));
      const k = Math.min(.09, h / l * .34); paint(oval(k), C.edge); if (press) { paint(oval(k), lamp(press)); ctx.globalAlpha = 1; }
    } else { const e = y * .9; paint([q(l * .52, e), q(l * .86, e)], null, C.glass, 4); paint([q(l * .2, e), q(l * .34, e)], null, C.edge, 4); }
    return { button: seen ? on(.27, .5) : q(l * .27, y), nose: q(l, 0, h * .5) };
  }
  const s1 = l * .57, s2 = l * .87, sw = Math.min(w * .35, l * .3); paint(block(s1, s2, -sw, sw, sw * .14).map(p => q(...p)), C.glass);
  // A reading on the screen, lying flat on the laser.
  const c = q((s1 + s2) / 2, 0), ex = G.sub(q((s1 + s2) / 2, 1), c), ey = G.sub(q((s1 + s2) / 2 - 1, 0), c), dir = ex[0] < 0 ? -1 : 1;
  if (o.read && Math.hypot(...ex) * sw > 9) { ctx.save(); ctx.transform(ex[0] * dir, ex[1] * dir, ey[0], ey[1], c[0], c[1]); ctx.scale(sw / 40, sw / 40); ctx.globalAlpha = o.read; text(o.said || '3.482', 0, 0, 25, '#dfe8ff', 600); ctx.restore(); }
  const bx = l * .3, br = Math.min(w * .24, l * .13); paint(round(bx, 0, br * 1.1), C.side); paint(round(bx, 0, br), C.edge); ctx.globalAlpha = .45; paint(round(bx, 0, br * .9), C.case); ctx.globalAlpha = 1;
  if (press) { paint(round(bx, 0, br), lamp(press)); ctx.globalAlpha = 1; }
  return { button: q(bx, 0), nose: q(l, 0, h * .5) };
}

// A corner of a room in perspective, with the laser lying in it. Used where you choose how to measure.
function drawScene(t) {
  const eye = [7.5, -13.5, 15.5], sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const f = [-.3066, .7734, -.5547], r = [.9296, .3685, 0], up = [-.2044, .5157, .8319], m = Math.min(H * .5, W * .74);
  const pr = (p, z = 0) => { const v = sub([p[0], p[1], z], eye), d = dot(v, f); return [W / 2 + dot(v, r) / d * 2.05 * m, H * .5 - dot(v, up) / d * 2.05 * m]; };
  const X = -6.5, Y = 17, c = pr([X, Y]), a = pr([X, -9]), b = pr([30, Y]), top = [c[0] + (pr([X, Y], 8)[0] - c[0]) * c[1] / (c[1] - pr([X, Y], 8)[1]), 0];
  ctx.fillStyle = C.ground; ctx.fillRect(0, 0, W, H);
  // Walls get darker towards the floor and the corner.
  const wall = (ps, e1, e2, col) => {
    paint(ps, col); const d = G.unit(G.sub(e2, e1)), n = d[0] > 0 ? [d[1], -d[0]] : [-d[1], d[0]], g = ctx.createLinearGradient(...e1, ...G.add(e1, n, 46)); g.addColorStop(0, C.shade); g.addColorStop(1, 'transparent'); ctx.globalAlpha = .45; paint(ps, g); ctx.globalAlpha = 1;
  };
  wall([c, a, [-99, Math.max(a[1], c[1])], [-99, -9], top], c, a, C.left); wall([c, b, [W + 99, b[1]], [W + 99, -9], top], c, b, C.back);
  const g = ctx.createLinearGradient(c[0], 0, c[0] + 60, 0); g.addColorStop(0, C.shade); g.addColorStop(1, 'transparent'); ctx.globalAlpha = .4; paint([c, b, [W + 99, b[1]], [W + 99, -9], top], g); ctx.globalAlpha = 1;
  const beam = ease((t - .5) / .6), lie = [pr, [0, 0], [0, 1], 3.5, 8, 2.1], look = { read: ease((t - 1.3) / .3), press: ease((t - .1) / .2) * (1 - ease((t - .45) / .3)) }, o = solid(...lie, look), end = pr([0, Y], 1.05);
  if (beam > 0) { if (beam >= 1) redDot(end, 4); glow(o.nose, G.add(o.nose, G.sub(end, o.nose), beam)); solid(...lie, { ...look, bare: true }); } // the beam starts at the far end
  const fade = ctx.createLinearGradient(0, 0, 0, H * .24); fade.addColorStop(0, C.bg); fade.addColorStop(1, C.bg.replace(/^rgb\((.*)\)$/, 'rgba($1, 0)')); ctx.fillStyle = fade; ctx.fillRect(0, 0, W, H * .24);
}
function finger(p, down) {
  const y = p[1] - (1 - down) * 26;
  ctx.save(); ctx.translate(p[0], y); ctx.rotate(.5); ctx.beginPath(); ctx.moveTo(-9, -46); ctx.lineTo(-8, -7); ctx.arc(0, -7, 8, Math.PI, 0, true); ctx.lineTo(9, -46);
  ctx.fillStyle = C.bg; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 2; ctx.stroke(); ctx.beginPath(); ctx.arc(0, -8, 4, 0, Math.PI); ctx.stroke(); ctx.restore();
}

function drawDraw(t) {
  const m = Math.min(W, H), px = p => [W / 2 + p[0] * m, H / 2 + p[1] * m];
  ctx.fillStyle = C.line; for (let x = W / 2 % 24; x < W; x += 24) for (let y = H / 2 % 24; y < H; y += 24) ctx.fillRect(x - 1, y - 1, 2, 2);
  if (path) { const p = path.map(px); paint(p, null, C.ink, 5); disc(p[0], 9, C.red); return; }
  if (n() < 3) {
    const g = [...ROUGH, ROUGH[0]].map(px), len = g.slice(1).map((p, i) => G.dist(p, g[i])), all = len.reduce((a, b) => a + b);
    let d = all * ease((t % 4.4) / 3.2), out = [g[0]], tip = g[0];
    if (still.matches) d = all;
    for (let i = 0; i < len.length && d > 0; i++) { const k = Math.min(1, d / len[i]); tip = G.add(g[i], G.sub(g[i + 1], g[i]), k); out.push(tip); d -= len[i]; }
    paint(g, C.floor, C.line, 3); paint(out, null, C.ink, 5); disc(g[0], 7, C.red);
    if (!still.matches) finger(tip, 1); return;
  }
  const P = S.pts.map(px); paint(P, C.floor, C.ink, 6);
  mids().map(px).forEach(p => disc(p, 6, C.bg, C.ink, 2));
  P.forEach((p, i) => { disc(p, 15, C.ink); text(L(i), p[0], p[1] + 1, 15, C.bg); });
}

function drawTool(t) {
  if (still.matches) t = 2;
  const q = S.sheet?.view === 'edit' ? S.sheet.draft : null, ask = !q && asking(), T = q ? { w: +q.w, h: +q.t, l: +q.l, ref: 'back' } : ask ? { w: 35, h: 21, l: 80, ref: 'back' } : held();
  if (ask) return drawScene(still.matches ? 5 : t % 6);
  const tape = !q && !ask && T.kind === 'tape', c = (v, a, b, d) => Math.max(a, Math.min(b, v || d));
  const w = tape ? 60 : c(T.w, 5, 150, 40), l = tape ? 60 : c(T.l, 20, 400, 90), h = tape ? 24 : c(T.h, 5, 150, 22);
  // On a phone the pop-up covers part of the drawing, so stay above it.
  const free = q && innerWidth < 820 ? Math.min(H, innerHeight - sheet.offsetHeight - stage.getBoundingClientRect().top) : H;
  const k = Math.min((free - 84) / (l * .8 + h * .55), (W - 190) / w, 3.4), top = free / 2 - 8 - (l * .8 + h * .55) * k / 2 + h * .55 * k;
  const pr = (p, z) => [W / 2 + p[0] * k, top + (l + p[1]) * k * .8 - z * k * .55], u = [0, -1];
  if (!tape) glow([W / 2, pr([0, -l], h * .5)[1]], [W / 2, -9]);
  // While setting up, point at the size being typed. Otherwise show the edge that goes in the corner.
  const at = q ? (dim || ['w', 't', 'l'][Math.floor(t / 1.8) % 3]) : 'w';
  solid(pr, [0, 0], u, w, l, h, { hot: !tape && at === 'w', side: T.side ? 1 : 0, tape, read: 1, said: '0.000' });
  if (tape) { const a = pr([0, -l * .3], h), b = [W - 26, a[1]]; paint([a, b], null, C.red, 5); for (let x = a[0] + 40; x < b[0]; x += 14) paint([[x, a[1]], [x, a[1] + 8]], null, C.ink, 1.5); return; }
  const col = d => at === d ? C.red : C.soft, mm = v => (v > 0 ? +v : '?') + ' mm';
  const a = pr([-w / 2, 0], 0), b = pr([w / 2, 0], 0), y = a[1] + 14;
  paint([[a[0], y], [b[0], y]], null, col('w'), 3); [a, b].forEach(p => paint([[p[0], y - 6], [p[0], y + 6]], null, col('w'), 3)); text(mm(T.w), W / 2, y + 17, 16, col('w'));
  if (q) {
    const r1 = pr([w / 2, -l], h), s1 = pr([w / 2, 0], h), x = r1[0] + 16;
    paint([[x, r1[1]], [x, s1[1]]], null, col('l'), 3); [r1, s1].forEach(p => paint([[x - 6, p[1]], [x + 6, p[1]]], null, col('l'), 3)); text(mm(T.l), x + 12, (r1[1] + s1[1]) / 2, 16, col('l'), 700, 'left');
    const z = pr([-w / 2, 0], h), x2 = a[0] - 14; paint([[x2, a[1]], [x2, z[1]]], null, col('t'), 3); [a, z].forEach(p => paint([[x2 - 5, p[1]], [x2 + 5, p[1]]], null, col('t'), 3)); text(mm(T.h), x2 - 12, (a[1] + z[1]) / 2, 16, col('t'), 700, 'right');
  } else {
    const y0 = pr([0, T.ref === 'front' ? -l : 0], h)[1]; ctx.setLineDash([5, 5]); paint([[a[0] - 78, y0], [a[0] - 5, y0]], null, C.ink, 2); ctx.setLineDash([]); text('0.000', a[0] - 44, y0 - 12, 14);
    if (T.side) text('screen this way', b[0] + 12, pr([0, -l * .68], h)[1], 13, C.soft, 600, 'left');
  }
}

function drawMeasure(t) {
  const P = shown, [i, j] = dir(S.cur), wall = G.isWall(S.cur, n()), T = method(S.cur), tape = T.kind === 'tape';
  t = still.matches ? 5 : t % 7;
  // Slide in, light up with the dot in the wrong place, turn until it sits in the corner, press.
  const seatT = ease(t / 1.2), beam = ease((t - 1.3) / .4), turn = ease((t - 2.4) / 1.3), down = ease((t - 4) / .3) * (1 - ease((t - 4.6) / .4)), hit = turn >= 1;
  // The room, tipped back a little so the walls stand up.
  const R = tape ? Math.max(46, Math.min(84, W * .17, H * .27)) : Math.max(44, Math.min(84, W * .17, (H - 64) / 4)), B = box(P), rw = B[2] - B[0], rh = B[3] - B[1], up = Math.min(rw, rh) * .16;
  const left = 22, right = W - R * 2 - 34, k = Math.min((right - left - 20) / rw, (H - 58) / (rh * .74 + up * .6));
  const ox = left + 8 + (right - left - rw * k) / 2 - B[0] * k, oy = (H + up * .6 * k - rh * .74 * k) / 2 - B[1] * .74 * k;
  const pr = (p, z = 0) => [ox + p[0] * k, oy + p[1] * k * .74 - z * k * .6];
  paint(P.map(p => pr(p)), C.ground);
  const E = P.map((p, a) => { const q = P[(a + 1) % n()], d = G.unit(G.sub(q, p)); return { a, p, q, face: d[0], mid: p[1] + q[1], k: G.key(a, (a + 1) % n()) }; }).sort((x, y) => x.mid - y.mid);
  for (const e of E) if (e.face > .05) {
    const f = [pr(e.p), pr(e.q), pr(e.q, up), pr(e.p, up)], g = ctx.createLinearGradient(0, Math.max(f[0][1], f[1][1]), 0, Math.min(f[2][1], f[3][1])); g.addColorStop(0, C.shade); g.addColorStop(1, 'transparent');
    paint(f, e.q[1] < e.p[1] ? C.left : C.back, C.left, 1); ctx.globalAlpha = .5; paint(f, g); ctx.globalAlpha = 1;
  }
  for (const k2 in S.meas) if (!G.isWall(k2, n())) { const [a, b] = G.ends(k2); paint([pr(P[a]), pr(P[b])], null, C.soft, 1.5); }
  for (const e of E) { const done = e.k in S.meas; paint([pr(e.p), pr(e.q)], null, done ? C.done : C.line, done ? 4 : 2.5); }
  if (S.cur) { ctx.setLineDash([3, 6]); paint([pr(P[i]), pr(P[j])], null, C.red, 2); ctx.setLineDash([]); }
  // The laser, much larger than life.
  const len = G.dist(P[i], P[j]), big = Math.min(Math.min(rw, rh) * .2, Math.max(len * .45, 26 / k)), w = tape ? big * .5 : big * Math.min(1, Math.max(.2, T.w / T.l)), h = tape ? w * .5 : big * Math.min(1, Math.max(.2, T.h / T.l));
  const inward = j === (i + 1) % n() ? 1 : -1, dw = G.unit(G.sub(P[j], P[i])), IN = [-dw[1] * inward, dw[0] * inward];
  // Where the laser's bottom edge sits and where the dot belongs, for a laser this wide and these distances.
  const place = (wd, e1, e2) => {
    if (!wall || tape) return { ...G.seat(P, i, j, wd), dot: P[j] };
    const c1 = G.reflex(P, i) ? 0 : G.cot(G.angle(P, i)), c2 = G.reflex(P, j) ? 0 : G.cot(G.angle(P, j)), flat = T.e1 != null;
    const near = flat ? e1 * c1 + wd / 2 * Math.abs(c1) : Math.max(0, wd * c1), e = flat ? e1 : wd / 2, d = G.reflex(P, j) ? e : e2;
    return { at: G.add(G.add(P[i], dw, near), IN, e), u: dw, near, gap: 0, dot: G.add(G.add(P[j], dw, -d * c2), IN, d) };
  };
  const tight = Math.min(G.dist(P[i], P[(i - inward + n()) % n()]), G.dist(P[j], P[(j + inward + n()) % n()])) * .45;
  const far = e => Math.min(big * (e <= 15 ? .16 : e < 100 ? .75 : e < 300 ? 1.1 : 1.7), Math.max(tight, w * .6)), s = place(w, far(T.e1 || 0), far(T.e2 || 0));
  const out = T.side ? (wall ? inward : s.u[0] >= 0 ? 1 : -1) : 0;
  const spin = (v, a) => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a)];
  const start = Math.min(len * .45, big * 1.8) * (1 - seatT), aim = tape ? s.u : G.unit(G.sub(s.dot || P[j], s.at)), ways = G.clearance(P, i, j), off = tape ? 0 : (1 - turn) * .16 * (wall ? inward : ways[1] > ways[0] ? 1 : -1); // turn in from the open side, never through a wall
  const u = spin(aim, off), at = G.add(s.at, aim, start);
  // Where does the beam land in this room?
  const land = () => {
    if (turn >= 1 || tape) return s.dot || P[j];
    const o = G.add(at, u, big), cr = (a, b) => a[0] * b[1] - a[1] * b[0]; let best = 1e9;
    P.forEach((p, a) => { const e = G.sub(P[(a + 1) % n()], p), d = cr(u, e); if (Math.abs(d) < 1e-9) return; const v = G.sub(p, o), x = cr(v, e) / d, y = cr(v, u) / d; if (x > 1 && y >= -.001 && y <= 1.001) best = Math.min(best, x); });
    return best < 1e9 ? G.add(o, u, best) : P[j];
  };
  const spotAt = land(), tgt = pr(spotAt, h * .55);
  const card = G.reflex(P, j) && (wall || G.needsCard(P, i, j));
  if (!tape && card) { const c = G.add(P[j], s.u, big * .06), v = wall ? [IN[0] * far(T.e1 || 50) * 1.4, IN[1] * far(T.e1 || 50) * 1.4] : [-s.u[1] * big * .3, s.u[0] * big * .3]; paint([pr(G.add(c, v)), pr(G.add(c, v, -1)), pr(G.add(c, v, -1), up * .9), pr(G.add(c, v), up * .9)], C.bg, C.line, 1); }
  const wayBack = u[1] < -.2, draw = bare => solid(pr, at, u, w, tape ? w : big, h, { side: out, tape, bare, press: still.matches ? 0 : down });
  let o; const ray = () => { if (beam > 0) { const e = G.add(o.nose, G.sub(tgt, o.nose), beam); glow(o.nose, e); if (beam >= 1) { if (hit) { const z = still.matches ? 0 : (t * 1.5) % 1; ctx.globalAlpha = 1 - z; disc(tgt, 4 + z * 12, null, C.red, 2); ctx.globalAlpha = 1; } redDot(tgt, 4.5); } } };
  o = draw(); ray(); if (wayBack) draw(true);
  if (down > 0 && !tape && !still.matches) { ctx.globalAlpha = 1 - down * .6; disc(o.button, 5 + down * 13, null, C.done, 2.5); ctx.globalAlpha = 1; }
  const tags = P.map((p, a) => {
    const q = P[(a + 1) % n()], b = P[(a + n() - 1) % n()], m = Math.atan2(q[1] - p[1], q[0] - p[0]) + G.angle(P, a) / 2, d = [-Math.cos(m), -Math.sin(m)];
    const back = d[1] < 0 && (q[0] - p[0] > .05 * G.dist(p, q) || p[0] - b[0] > .05 * G.dist(p, b)), o = pr(p, back && !G.reflex(P, a) ? up : 0);
    return [o[0] + d[0] * 17, o[1] + d[1] * 17];
  });
  tags.forEach((q, a) => { if (a !== i && a !== j && G.dist(q, tags[i]) > 23 && G.dist(q, tags[j]) > 23) pin(a, q); }); pin(i, tags[i], true); pin(j, tags[j], true);
  // Magnifiers: the laser in its corner, and the dot arriving in the other one.
  const cx = W - R - 14, two = !tape, gapY = R * 2 + 26, top = two && pr(P[j])[1] < pr(P[i])[1] ? 1 : 0;
  const cy1 = two ? H / 2 - 10 + (top ? gapY / 2 : -gapY / 2) : H / 2 - 12, cy2 = H / 2 - 10 + (top ? -gapY / 2 : gapY / 2);
  const lens = (c, cy, inner) => {
    const tail = pr(P[c]), a0 = Math.atan2(tail[1] - cy, tail[0] - cx), e = q => [cx + Math.cos(a0 + q) * R, cy + Math.sin(a0 + q) * R];
    if (G.dist(tail, [cx, cy]) > R + 20) { ctx.globalAlpha = .08; paint([e(-.5), tail, e(.5)], C.done); ctx.globalAlpha = 1; }
    shadow(ring([cx, cy], R), 14, 0, 4);
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.clip(); ctx.fillStyle = C.line; ctx.fillRect(cx - R, cy - R, R * 2, R * 2); inner(); ctx.restore(); disc([cx, cy], R, null, C.bg, 4);
  };
  const corner = (c, v) => {
    const V = P[c], d1 = G.sub(P[(c + 1) % n()], V), st = Math.atan2(d1[1], d1[0]), th = G.angle(P, c), fan = [v(V)];
    for (let a = 0; a <= 24; a++) fan.push(v(G.add(V, [Math.cos(st + th * a / 24), Math.sin(st + th * a / 24)], 2000)));
    paint(fan, C.ground); ctx.save(); line(fan, true); ctx.clip(); // the walls throw a soft shadow on the floor
    ctx.shadowColor = C.shade; ctx.shadowBlur = 16 * DPR; ctx.shadowOffsetX = 5000 * DPR; paint([...fan, fan[0]].map(p => [p[0] - 5000, p[1]]), null, '#000', 12); ctx.restore();
  };
  const tw = tape ? 40 : Math.max(5, Math.min(150, T.w)), tl = tape ? 40 : Math.max(20, Math.min(400, T.l)), z = R * 2 / (tl * 1.35 + tw * .5), E1 = T.e1 == null ? null : Math.min(T.e1, 62), E2 = Math.min(T.e2 ?? 0, 46), g = tape ? G.seat(P, i, j, 1) : place(tw, E1 ?? 0, E2);
  lens(i, cy1, () => {
    const real = tape ? g.u : spin(G.unit(G.sub(g.dot, g.at)), off), mid = wall && !tape && E1 != null ? G.add(G.add(P[i], g.u, tl * .3), IN, E1 * .62) : G.add(g.at, g.u, tl * .36), v = p => [cx + (p[0] - mid[0]) * z, cy1 + (p[1] - mid[1]) * z];
    corner(i, v);
    if (tape) return paint([v(P[i]), v(G.add(P[i], g.u, 500))], null, C.red, 5);
    // Turn about whichever bottom corner is resting in the room's corner.
    const N = [-g.u[1], g.u[0]], side = wall ? (E1 == null ? -inward : G.angle(P, i) < Math.PI / 2 ? inward : -inward) : g.side || 0, pivot = G.add(g.at, N, side * tw / 2), rear = G.add(G.add(pivot, [-real[1], real[0]], -side * tw / 2), g.u, 60 * (1 - seatT)), p = v(rear);
    if (beam > 0) glow(p, v(G.add(rear, real, tl + 400 * beam)));
    solid(v, rear, real, tw, tl, 0, { side: out, press: still.matches ? 0 : down });
    if (seatT >= 1) (wall ? [pivot] : g.near ? [G.add(g.at, N, tw / 2), G.add(g.at, N, -tw / 2)] : [g.at]).forEach(q => disc(v(q), 5, C.red, C.bg, 1.5));
  });
  const cap = (s, y) => text(s, Math.min(cx, W - 62), y, 13, C.ink, 600);
  cap(tape ? 'Right into the corner' : wall && G.reflex(P, i) ? `Level with ${L(i)}` : wall && T.e1 != null ? `Near ${L(i)}` : `In ${L(i)}`, cy1 + R + 13);
  if (two) {
    lens(j, cy2, () => {
      const V = P[j], m = Math.atan2(...G.sub(P[(j + 1) % n()], V).reverse()) + G.angle(P, j) / 2, zz = R / 90, mid = G.add(V, [Math.cos(m), Math.sin(m)], 38), v = p => [cx + (p[0] - mid[0]) * zz, cy2 + (p[1] - mid[1]) * zz];
      corner(j, v);
      if (card) { const a = wall ? G.add(V, dw, 3) : G.add(V, [-u[1], u[0]], -45), b = wall ? G.add(a, IN, 85) : G.add(V, [-u[1], u[0]], 45); paint([v(a), v(b)], null, C.shade, 10); paint([v(a), v(b)], null, C.bg, 6); }
      const beside = !wall && G.reflex(P, j) && !card, [c1, c2] = G.clearance(P, j, i), goal = beside ? G.add([0, 0], G.unit(G.sub(P[(j + (c1 < c2 ? 1 : n() - 1)) % n()], V)), 6) : G.sub(g.dot, V), miss = G.sub(spotAt, s.dot), dd = Math.hypot(...miss), q = v(G.add(G.add(V, goal), G.unit(miss), Math.min(dd * .25, 40)));
      if (beam >= 1) { glow(G.add(q, u, -R * 3), q); redDot(q, 5.5); }
    });
    cap(!hit ? `Turn towards ${L(j)}` : card ? `Card at ${L(j)}` : !wall ? `Dot ${G.reflex(P, j) ? 'beside' : 'in'} ${L(j)}` : T.e2 === T.e1 ? `Dot near ${L(j)}` : `Dot beside ${L(j)}`, cy2 + R + 13);
  }
}

// The room with its corner angles marked. While measuring one, a close-up shows the angle finder in place.
function drawCorners(t) {
  const P = shown, c = S.step === 'measure' ? G.cornerOf(S.cur) : null, R = Math.max(44, Math.min(84, W * .17)), B = box(P), room = c == null ? W : W - R * 2 - 20;
  const k = Math.min((room - 90) / (B[2] - B[0]), (H - 84) / (B[3] - B[1])), pr = p => [room / 2 + (p[0] - (B[0] + B[2]) / 2) * k, H / 2 + (p[1] - (B[1] + B[3]) / 2) * k];
  const from = i => { const d = G.sub(P[(i + 1) % n()], P[i]); return Math.atan2(d[1], d[0]); };
  // A corner that sticks out is measured around the outside.
  const wedge = i => G.reflex(P, i) ? [from(i) + G.angle(P, i), from(i) + Math.PI * 2] : [from(i), from(i) + G.angle(P, i)];
  const arc = (p, r, [a, b], fill, w) => { ctx.beginPath(); ctx.moveTo(...p); ctx.arc(...p, r, a, b); ctx.closePath(); ctx.globalAlpha = .25; ctx.fillStyle = fill; ctx.fill(); ctx.globalAlpha = 1; ctx.beginPath(); ctx.arc(...p, r, a, b); ctx.strokeStyle = fill; ctx.lineWidth = w; ctx.stroke(); };
  paint(P.map(pr), C.ground, C.done, 4);
  P.forEach((p, i) => { if (c == null || c === i) arc(pr(p), 20, wedge(i), C.red, 2.5); });
  const tags = P.map((p, i) => { const m = from(i) + G.angle(P, i) / 2, a = pr(p), away = G.reflex(P, i) && (c == null || c === i) ? 34 : 19; return [a[0] - Math.cos(m) * away, a[1] - Math.sin(m) * away]; });
  tags.forEach((q, i) => { if (c == null || i !== c && G.dist(q, tags[c]) > 23) pin(i, q); }); if (c != null) pin(c, tags[c], true);
  if (c == null) return;
  const at = [W - R - 14, H / 2 - 10], go = still.matches ? 1 : ease((t % 5 - .3) / 1.3), w = wedge(c), mid = (w[0] + w[1]) / 2, out = [Math.cos(mid), Math.sin(mid)], V = G.add(at, out, -R * .45), f = from(c), th = G.angle(P, c);
  shadow(ring(at, R), 14, 0, 4); ctx.save(); ctx.beginPath(); ctx.arc(...at, R, 0, 7); ctx.clip(); ctx.fillStyle = C.line; ctx.fillRect(at[0] - R, at[1] - R, R * 2, R * 2);
  ctx.beginPath(); ctx.moveTo(...V); ctx.arc(...V, R * 4, f, f + th); ctx.closePath(); ctx.fillStyle = C.ground; ctx.fill();
  // Two arms that open until they lie flat against both walls. They stay on the room's side of each wall.
  const s = G.reflex(P, c) ? -1 : 1, a = R * .13, half = (w[1] - w[0]) / 2, sh = a / Math.sin(half), hinge = G.add(V, out, s * sh + (1 - go) * R * .35 * (s > 0 ? 1 : -1)), open = half * (.55 + .45 * go);
  const arms = [mid - open, mid + open].map(q => G.add(hinge, [Math.cos(q), Math.sin(q)], R * 1.05));
  for (const e of arms) { paint([hinge, e], null, C.side, a * 2); paint([hinge, e], null, C.edge, a * 1.5); }
  disc(hinge, a * 1.5, C.case, C.edge, 2); if (go >= 1) { arc(hinge, R * .5, [mid - open, mid + open], C.red, 2.5); }
  ctx.restore(); disc(at, R, null, C.bg, 4); text(G.reflex(P, c) ? `Around ${L(c)}` : `In ${L(c)}`, Math.min(at[0], W - 62), at[1] + R + 13, 13, C.ink, 600);
}

function drawResult() {
  const P = shown, B = box(P), k = Math.min((W - 130) / (B[2] - B[0]), (H - 84) / (B[3] - B[1]));
  const pr = p => [W / 2 + (p[0] - (B[0] + B[2]) / 2) * k, H / 2 + (p[1] - (B[1] + B[3]) / 2) * k];
  ctx.setLineDash([4, 5]); paint([...sol.S, sol.S[0]].map(pr), null, C.soft, 1.5); ctx.setLineDash([]);
  paint(P.map(pr), C.floor, C.ink, 7);
  for (const q in used()) if (!G.isWall(q, n())) { const [a, b] = G.ends(q); paint([pr(P[a]), pr(P[b])], null, sol.suspects.includes(q) ? C.red : C.line, sol.suspects.includes(q) ? 3 : 1.5); }
  P.forEach((p, i) => {
    const q = P[(i + 1) % n()], u = G.unit(G.sub(q, p)), a = pr(p), b = pr(q), o = [u[1], -u[0]], m = [(a[0] + b[0]) / 2 + o[0] * (18 + Math.abs(o[0]) * 12), (a[1] + b[1]) / 2 + o[1] * 18];
    halo((G.dist(sol.P[i], sol.P[(i + 1) % n()]) / 1000).toFixed(2), m[0], m[1], 14);
    const th = G.angle(P, i), d1 = Math.atan2(u[1], u[0]) + th / 2, r = th > Math.PI ? 24 : 32;
    if (n() < 9) halo((G.angle(sol.P, i) * 180 / Math.PI).toFixed(1) + '°', a[0] + Math.cos(d1) * r, a[1] + Math.sin(d1) * r, 13, C.soft);
  });
  P.forEach((p, i) => tag(i, pr(p)));
}

let lastDraw = 0, sharp = 2.5, slow = 0; // slow counts late frames, so a phone that can't keep up gets a less sharp drawing
function frame(now) {
  requestAnimationFrame(frame);
  const w = stage.clientWidth, h = stage.clientHeight, dpr = Math.min(devicePixelRatio || 1, sharp);
  if (w !== W || h !== H || cv.width !== Math.round(w * dpr)) { W = w; H = h; cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); dirty = true; }
  let moving = false;
  if (sol) {
    if (!shown || shown.length !== n()) shown = (S.step === 'result' ? sol.S : sol.P).map(p => [...p]);
    if (still.matches) shown = sol.P.map(p => [...p]);
    else shown = shown.map((p, i) => { const d = G.sub(sol.P[i], p); if (Math.hypot(...d) > 1) moving = true; return G.add(p, d, .1); });
  }
  // The scene on the tool screen stands still after the first moments of each round.
  const rest = S.step === 'tool' && !S.sheet && asking() && ((now - t0) / 1000 % 6) > 1.8;
  const live = !still.matches && (S.step === 'measure' || (S.step === 'tool' && !rest) || (S.step === 'draw' && n() < 3 && !path));
  if (!dirty && !live && !moving || now - lastDraw < 15 || W < 40 || H < 40) return;
  const gap = now - lastDraw; if (live && gap < 250) { slow = Math.max(0, slow + (gap > 30 ? 1 : -1)); if (slow > 45 && sharp > 1.5) { sharp = 1.5; slow = 0; } }
  lastDraw = now; dirty = false; DPR = dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); ctx.lineJoin = ctx.lineCap = 'round';
  const t = (now - t0) / 1000;
  if (S.step === 'draw') drawDraw(Math.max(0, t)); else if (S.step === 'tool') drawTool(Math.max(0, t));
  else if (sol && (S.step === 'corners' || S.step === 'measure' && S.cur && G.isCorner(S.cur))) drawCorners(Math.max(0, t));
  else if (S.step === 'measure' && sol && S.cur) drawMeasure(Math.max(0, t)); else if (S.step === 'result' && sol) drawResult();
}

function boot(d) {
  try { const x = JSON.parse(localStorage.getItem(SHELF)); if (x && Array.isArray(x.list)) shelf = x; } catch {}
  S = fresh();
  let old = d && d.step ? d : null;
  if (!old) try { old = JSON.parse(localStorage.getItem(STORE)); } catch {}
  if (old && Array.isArray(old.pts) && old.step) {
    S = { ...fresh(), ...old };
    // Rooms from before the corner question: carry on with diagonals if any were done, otherwise ask.
    if (old.corners === undefined && old.pts.length > 2) {
      if (S.step === 'result' || [...Object.keys(S.meas), ...Object.keys(S.skip)].some(k => !G.isWall(k, n()))) S.corners = 'diag';
      else if (S.step === 'measure' && S.cur && !G.isWall(S.cur, n())) { S.step = 'corners'; S.cur = null; }
    }
  }
  if (S.tool && 'xiaomi other tape'.includes(S.tool.kind) && !S.tool.id && S.tool.kind !== 'laser') {
    const o = S.tool, was = o.kind === 'tape' ? held(null) : { kind: 'laser', w: o.w, h: o.w * .6, l: o.l, ref: o.ref };
    for (const k in S.meas) S.how[k] ??= was;
    if (o.kind !== 'tape') { S.tool = usual(); if (S.step === 'measure' && !S.tool) S.step = 'tool'; }
  }
  if (!S.tool && S.step === 'measure') S.step = 'tool';
  if (!d) S.sheet = null;
  colours(); go(); drawSheet(); requestAnimationFrame(frame);
}
new MutationObserver(colours).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', colours);
document.fonts?.ready.then(() => { dirty = true; });
const hot = window.claude?.hot; hot?.snapshot?.(() => S);
if (hot?.ready) hot.ready(boot); else boot(hot?.data);
}
