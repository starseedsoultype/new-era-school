// Coordinate plane (CONTRACTS.md section 6, description in coord_plane.md).
// A squared sheet with or without axes. show: guides to the axes, a figure sliding by a shift. explore / answer:
// drag a point, drag a figure, or move a figure with two sliders. The answer is always read from getState().
const SVG = 'http://www.w3.org/2000/svg';
let uid = 0;

const round = v => Math.round(v * 10000) / 10000 || 0;
const plain = v => String(round(v));                  // ASCII minus: this goes to the answer check
const shown = v => plain(v).replace('-', '−');   // typographic minus: this goes on the screen
const near = (a, b) => Math.abs(a - b) < 1e-6;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tok = (name, fallback) => `var(--school-icon-${name}, var(${fallback}))`;
const INK = tok('line', '--school-ink');
const SLATE = tok('slate', '--school-line');
const COLORS = {
  blue: tok('steel', '--school-active'), green: tok('green', '--school-ok-bg'), orange: tok('orange', '--school-transfer-bg'),
  purple: tok('purple', '--school-active'), red: tok('red', '--school-transfer-bg'), yellow: tok('yellow', '--school-note-bg')
};
const ACCENT = 'var(--school-accent)';
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const STEPS = ['guides', 'shift_x', 'shift_y', 'shift', 'coords', 'center_each', 'center_image', 'half_turn'];

function pair(v, name) {
  if (!Array.isArray(v) || v.length !== 2 || !v.every(n => Number.isFinite(Number(n)))) throw new TypeError(`${name} must be two numbers, [x, y].`);
  return [Number(v[0]), Number(v[1])];
}

function normalize(params, mode) {
  if (!params || typeof params !== 'object') throw new TypeError('Pass an object with x and y ranges.');
  const p = mode === 'answer' ? { ...params, ...(params.answer_params ?? {}) } : params;
  const [xmin, xmax] = pair(p.x ?? [-6, 6], 'x');
  const [ymin, ymax] = pair(p.y ?? [-5, 5], 'y');
  if (!(xmin < xmax && ymin < ymax) || xmax - xmin > 30 || ymax - ymin > 30) throw new TypeError('x and y need [min, max] with min < max, at most 30 cells.');
  const axes = p.axes !== false;
  const snap = Number(p.snap ?? 1);
  if (![1, 0.5].includes(snap)) throw new TypeError('snap must be 1 or 0.5.');
  const figure = p.figure ? {
    points: (p.figure.points ?? []).map((v, i) => pair(v, `figure.points[${i}]`)),
    labels: p.figure.labels ?? null,
    color: COLORS[p.figure.color] ?? COLORS.blue,
    flag: Number.isInteger(p.figure.flag) ? p.figure.flag : null
  } : null;
  if (figure && figure.points.length < 2) throw new TypeError('A figure needs at least two points.');
  if (figure) figure.labels = (figure.labels ?? figure.points.map((_, i) => LETTERS[i % 26])).map(String);
  const goal = p.goal ? { points: (p.goal.points ?? []).map((v, i) => pair(v, `goal.points[${i}]`)) } : null;
  const play = ['point', 'move', 'sliders'].includes(p.play) ? p.play : figure ? 'sliders' : 'point';
  const ask = ['point', 'x', 'y', 'shift', 'dx', 'dy', 'corner', 'label'].includes(p.ask) ? p.ask : play === 'point' ? 'point' : 'shift';
  const center = p.center == null ? null : pair(p.center, 'center');
  const points = (p.points ?? []).map((pt, i) => ({
    id: String(pt.id ?? LETTERS[i % 26]), at: pair(pt.at, `points[${i}].at`),
    color: COLORS[pt.color] ?? COLORS.orange, label: pt.label == null ? String(pt.id ?? LETTERS[i % 26]) : String(pt.label),
    mirror: pt.mirror === true
  }));
  // "center_each" is one step per corner of the figure (and per point with "mirror": true).
  const mirrorCount = (figure?.points.length ?? 0) + points.filter(pt => pt.mirror).length;
  const steps = (p.steps ?? []).filter(s => STEPS.includes(s)).flatMap(s => s === 'center_each' ? Array(mirrorCount).fill(s) : [s]);
  if (!center && steps.some(s => s.startsWith('center') || s === 'half_turn')) throw new TypeError('center_each, center_image and half_turn need center.');
  return {
    xmin, xmax, ymin, ymax, axes, snap, figure, goal, play, ask, steps, center,
    centerLabel: p.center_label == null ? 'O' : String(p.center_label),
    source: p.source == null ? null : String(p.source),
    numbers: axes && p.numbers !== false,
    readout: p.readout !== false,
    shift: p.shift ? pair(p.shift, 'shift') : [0, 0],
    corner: p.corner == null ? null : String(p.corner),
    point: p.point == null ? 'P' : String(p.point),
    start: p.start ? pair(p.start, 'start') : [0, 0],
    points
  };
}

export default {
  id: 'coord_plane',

  mount(el, params, api) {
    const { mode, onEvent = () => {} } = api;
    if (!['show', 'explore', 'answer'].includes(mode)) throw new TypeError('Choose a tool mode.');
    const interactive = mode !== 'show';
    const id = ++uid;
    let model = normalize(params, mode);
    let pos = [...model.start];          // draggable point
    let off = [0, 0];                    // figure offset chosen by the student
    let drawnOff = [0, 0];               // figure offset painted now (show animation)
    let drawnTurn = 0;                   // half-turn about the centre painted now: 0 = none, 1 = half a circle
    let step = 0;
    let frame = 0;
    let dragging = null;
    let destroyed = false;
    const controller = new AbortController();
    const opt = { signal: controller.signal };

    const root = document.createElement('section');
    root.className = `cp-${id}`;
    root.style.cssText = 'color:var(--school-ink);font:1rem var(--school-font);min-width:0;position:relative';
    const style = document.createElement('style');
    style.textContent = `
      .cp-${id} svg { display:block; margin:0 auto; max-width:100%; font-family:var(--school-font); user-select:none; touch-action:none; }
      .cp-${id} .cp-control { cursor:grab; outline:none; }
      .cp-${id} .cp-control:focus-visible .cp-focus { stroke:var(--school-accent); stroke-width:3; stroke-opacity:1; }
      .cp-${id} .cp-bar { display:flex; justify-content:center; flex-wrap:wrap; gap:8px; margin-top:8px; }
      .cp-${id} button { font:inherit; color:inherit; background:var(--school-surface); border:1px solid var(--school-line);
        border-radius:10px; min-width:64px; min-height:44px; cursor:pointer; }
      .cp-${id} .cp-sliders { display:grid; gap:10px; max-width:520px; margin:10px auto 0; padding:0 8px; }
      .cp-${id} .cp-row { display:grid; grid-template-columns:64px 1fr 64px; align-items:center; gap:8px; font-size:.9rem; color:var(--school-muted); }
      .cp-${id} .cp-row span:first-child { text-align:right; }
      .cp-${id} .cp-track { position:relative; height:44px; touch-action:none; cursor:pointer; }
      .cp-${id} .cp-rail { position:absolute; left:14px; right:14px; top:19px; height:6px; border-radius:3px; background:var(--school-line); opacity:.5; }
      .cp-${id} .cp-thumb { position:absolute; top:6px; width:32px; height:32px; margin-left:-16px; border-radius:50%; outline:none;
        background:var(--school-accent); border:3px solid var(--school-surface); box-shadow:0 0 0 1px var(--school-line); cursor:grab; }
      .cp-${id} .cp-thumb:focus-visible { box-shadow:0 0 0 3px var(--school-accent), 0 0 0 5px var(--school-surface); }
      .cp-${id} .cp-vh { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }`;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('role', 'group');
    const status = document.createElement('p');
    status.className = 'cp-vh';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const bar = document.createElement('div');
    bar.className = 'cp-bar';
    const sliders = document.createElement('div');
    sliders.className = 'cp-sliders';
    root.append(style, svg, status);
    const usesSliders = () => interactive && model.play === 'sliders' && model.figure;
    const usesBar = () => interactive;
    root.append(sliders, bar);

    // ---- geometry -------------------------------------------------------------------------------------------
    const padL = 24, padR = 28, padT = 28, padB = 24;
    function geometry() {
      const nx = model.xmax - model.xmin;
      const ny = model.ymax - model.ymin;
      const box = Math.round(el.clientWidth || 600);
      const wide = Math.max(280, Math.min(box, 760));
      const cell = Math.max(12, Math.min(34, Math.floor((wide - padL - padR) / nx), Math.floor(380 / ny)));
      const readout = mode === 'explore' && model.readout ? (model.center && model.source && model.play === 'point' ? 56 : 30) : 0;
      const w = padL + padR + nx * cell;
      const h = padT + padB + ny * cell + readout;
      return {
        w, h, cell, readout,
        X: x => padL + (x - model.xmin) * cell,
        Y: y => padT + (model.ymax - y) * cell,
        bx: px => model.xmin + (px - padL) / cell,
        by: py => model.ymax - (py - padT) / cell
      };
    }
    const ax = () => model.xmin <= 0 && model.xmax >= 0 ? 0 : model.xmin;   // where the vertical axis sits
    const ay = () => model.ymin <= 0 && model.ymax >= 0 ? 0 : model.ymin;
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const snapTo = v => round(Math.round(v / model.snap) * model.snap);

    const text = (x, y, s, attrs = '') => `<text x="${x}" y="${y}" dominant-baseline="central" ${attrs}>${esc(s)}</text>`;
    const line = (a, b, attrs) => `<path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" ${attrs}/>`;

    // ---- figure helpers -------------------------------------------------------------------------------------
    const moved = (pt, o) => [pt[0] + o[0], pt[1] + o[1]];
    function offsetRange() {
      const f = model.figure;
      const xs = f.points.map(p => p[0]);
      const ys = f.points.map(p => p[1]);
      return {
        dxMin: Math.ceil(model.xmin - Math.min(...xs)), dxMax: Math.floor(model.xmax - Math.max(...xs)),
        dyMin: Math.ceil(model.ymin - Math.min(...ys)), dyMax: Math.floor(model.ymax - Math.max(...ys))
      };
    }
    const clampOff = o => {
      const r = offsetRange();
      return [clamp(o[0], Math.min(r.dxMin, 0), Math.max(r.dxMax, 0)), clamp(o[1], Math.min(r.dyMin, 0), Math.max(r.dyMax, 0))];
    };

    // What the show steps have switched on at the current step.
    function showState() {
      const done = model.steps.slice(0, step);
      let o = [0, 0];
      for (const s of done) {
        if (s === 'shift_x') o = [model.shift[0], 0];
        if (s === 'shift_y' || s === 'shift') o = [...model.shift];
      }
      return {
        guides: done.includes('guides'), coords: done.includes('coords'), target: o,
        mirrored: done.filter(s => s === 'center_each').length, image: done.includes('center_image'), turn: done.includes('half_turn') ? 1 : 0
      };
    }

    // ---- central symmetry -----------------------------------------------------------------------------------
    const across = p => [2 * model.center[0] - p[0], 2 * model.center[1] - p[1]];
    const turned = (p, t) => {
      const a = Math.PI * t;
      const [cx, cy] = model.center;
      const dx = p[0] - cx;
      const dy = p[1] - cy;
      return [cx + dx * Math.cos(a) - dy * Math.sin(a), cy + dx * Math.sin(a) + dy * Math.cos(a)];
    };
    // The things that get a partner, in the order of the "center_each" steps: corners first, then points.
    function mirrorList() {
      const out = (model.figure?.points ?? []).map((p, i) => ({ at: p, name: model.figure.labels[i] }));
      for (const pt of model.points) if (pt.mirror) out.push({ at: pt.at, name: pt.label });
      return out;
    }
    // Where the source of the explore guides is: a point or a corner of the figure.
    function sourceAt() {
      if (!model.source) return null;
      const pt = model.points.find(q => q.label === model.source || q.id === model.source);
      if (pt) return pt.at;
      const i = model.figure ? model.figure.labels.indexOf(model.source) : -1;
      return i >= 0 ? model.figure.points[i] : null;
    }
    const steps2 = d => {
      const parts = [];
      if (d[0]) parts.push(`${plain(Math.abs(d[0]))} ${d[0] > 0 ? 'right' : 'left'}`);
      if (d[1]) parts.push(`${plain(Math.abs(d[1]))} ${d[1] > 0 ? 'up' : 'down'}`);
      return parts.length ? parts.join(', ') : 'no move';
    };
    function arrow(g, a, b, color, dashed) {
      const A = [g.X(a[0]), g.Y(a[1])];
      const B = [g.X(b[0]), g.Y(b[1])];
      const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
      if (len < 8) return '';
      const ux = (B[0] - A[0]) / len;
      const uy = (B[1] - A[1]) / len;
      const tip = [B[0] - ux * 6, B[1] - uy * 6];
      return line(A, tip, `stroke="${color}" stroke-width="2.2"${dashed ? ' stroke-dasharray="6 4"' : ''} stroke-linecap="round"`)
        + `<path d="M${tip[0]} ${tip[1]}L${tip[0] - ux * 10 - uy * 5.5} ${tip[1] - uy * 10 + ux * 5.5}L${tip[0] - ux * 10 + uy * 5.5} ${tip[1] - uy * 10 - ux * 5.5}Z" fill="${color}"/>`;
    }
    function centerLayer(g, st) {
      let out = '';
      if (!interactive && model.center) {
        const list = mirrorList();
        list.slice(0, st.mirrored).forEach((m, i) => {
          const im = across(m.at);
          out += line([g.X(m.at[0]), g.Y(m.at[1])], [g.X(im[0]), g.Y(im[1])], `stroke="${ACCENT}" stroke-width="1.8" stroke-dasharray="6 4" opacity="${i === st.mirrored - 1 ? 1 : 0.6}"`);
          out += dot(g, im, 4.5, ACCENT) + tag(g, im, `${m.name}1`, `fill="${ACCENT}"`);
        });
        if (st.image && model.figure) {
          const img = model.figure.points.map(across);
          out += polygon(g, img, `fill="${model.figure.color}" fill-opacity="0.55" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"`);
        }
      }
      if (model.center) {
        const [x, y] = [g.X(model.center[0]), g.Y(model.center[1])];
        out += `<circle cx="${x}" cy="${y}" r="6" fill="var(--school-surface)" stroke="${INK}" stroke-width="2.4"/><circle cx="${x}" cy="${y}" r="2.2" fill="${INK}"/>`
          + text(x - 10, y + 14, model.centerLabel, 'text-anchor="end" font-size="15" font-weight="700" fill="var(--school-ink)"');
      }
      return out;
    }

    // ---- drawing --------------------------------------------------------------------------------------------
    function grid(g) {
      let out = '';
      for (let x = model.xmin; x <= model.xmax; x++) out += line([g.X(x), g.Y(model.ymax)], [g.X(x), g.Y(model.ymin)], `stroke="${SLATE}" stroke-width="1" opacity="0.38"`);
      for (let y = model.ymin; y <= model.ymax; y++) out += line([g.X(model.xmin), g.Y(y)], [g.X(model.xmax), g.Y(y)], `stroke="${SLATE}" stroke-width="1" opacity="0.38"`);
      if (!model.axes) return out;
      const x0 = g.X(ax());
      const y0 = g.Y(ay());
      out += line([g.X(model.xmin), y0], [g.X(model.xmax) + 8, y0], `stroke="${INK}" stroke-width="2" stroke-linecap="round"`);
      out += line([x0, g.Y(model.ymin)], [x0, g.Y(model.ymax) - 8], `stroke="${INK}" stroke-width="2" stroke-linecap="round"`);
      out += `<path d="M${g.X(model.xmax) + 4} ${y0 - 5}L${g.X(model.xmax) + 16} ${y0}L${g.X(model.xmax) + 4} ${y0 + 5}Z" fill="${INK}"/>`;
      out += `<path d="M${x0 - 5} ${g.Y(model.ymax) - 4}L${x0} ${g.Y(model.ymax) - 16}L${x0 + 5} ${g.Y(model.ymax) - 4}Z" fill="${INK}"/>`;
      out += text(g.X(model.xmax) + 12, y0 + 16, 'x', 'font-size="15" font-weight="700" font-style="italic" fill="var(--school-ink)"');
      out += text(x0 + 14, g.Y(model.ymax) - 12, 'y', 'font-size="15" font-weight="700" font-style="italic" fill="var(--school-ink)"');
      if (ax() === 0 && ay() === 0) out += text(x0 - 10, y0 + 12, 'O', 'text-anchor="middle" font-size="14" font-weight="700" fill="var(--school-ink)"');
      if (model.numbers) {
        const everyX = Math.max(1, Math.ceil(24 / g.cell));
        const everyY = Math.max(1, Math.ceil(18 / g.cell));
        for (let x = model.xmin; x <= model.xmax; x++) {
          if (x === ax()) continue;
          out += line([g.X(x), y0 - 4], [g.X(x), y0 + 4], `stroke="${INK}" stroke-width="1.5"`);
          if (x % everyX === 0) out += text(g.X(x), y0 + 16, shown(x), 'text-anchor="middle" font-size="12" fill="var(--school-ink)"');
        }
        for (let y = model.ymin; y <= model.ymax; y++) {
          if (y === ay()) continue;
          out += line([x0 - 4, g.Y(y)], [x0 + 4, g.Y(y)], `stroke="${INK}" stroke-width="1.5"`);
          if (y % everyY === 0) out += text(x0 - 9, g.Y(y), shown(y), 'text-anchor="end" font-size="12" fill="var(--school-ink)"');
        }
      }
      return out;
    }

    const polygon = (g, pts, attrs) => `<path d="M${pts.map(p => `${g.X(p[0])} ${g.Y(p[1])}`).join('L')}Z" ${attrs}/>`;
    const dot = (g, p, r, fill) => `<circle cx="${g.X(p[0])}" cy="${g.Y(p[1])}" r="${r}" fill="${fill}" stroke="var(--school-surface)" stroke-width="1.5"/>`;
    const tag = (g, p, s, attrs = '') => text(g.X(p[0]) + 9, g.Y(p[1]) - 11, s, `font-size="13" font-weight="700" fill="var(--school-ink)" ${attrs}`);

    function guidesFor(g, p, color) {
      const x0 = g.X(ax());
      const y0 = g.Y(ay());
      return line([g.X(p[0]), g.Y(p[1])], [g.X(p[0]), y0], `stroke="${color}" stroke-width="2" stroke-dasharray="5 4"`)
        + line([g.X(p[0]), g.Y(p[1])], [x0, g.Y(p[1])], `stroke="${color}" stroke-width="2" stroke-dasharray="5 4"`)
        + (p[0] === ax() ? '' : text(g.X(p[0]), y0 + (p[1] >= ay() ? 30 : -30), shown(p[0]), 'text-anchor="middle" font-size="14" font-weight="700" fill="var(--school-accent)"'))
        + (p[1] === ay() ? '' : text(x0 + (p[0] >= ax() ? -26 : 26), g.Y(p[1]), shown(p[1]), 'text-anchor="middle" font-size="14" font-weight="700" fill="var(--school-accent)"'));
    }

    function figureLayer(g, o, ghost, showArrows, labelSuffix, coords) {
      const f = model.figure;
      if (!f) return '';
      const at = f.points.map(p => moved(p, o));
      let out = '';
      if (ghost) out += polygon(g, f.points, `fill="none" stroke="${INK}" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.55"`);
      if (showArrows) {
        f.points.forEach((p, i) => {
          const a = [g.X(p[0]), g.Y(p[1])];
          const b = [g.X(at[i][0]), g.Y(at[i][1])];
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (len < 6) return;
          const ux = (b[0] - a[0]) / len;
          const uy = (b[1] - a[1]) / len;
          const tip = [b[0] - ux * 4, b[1] - uy * 4];
          out += line(a, tip, `stroke="${ACCENT}" stroke-width="1.8"`)
            + `<path d="M${tip[0]} ${tip[1]}L${tip[0] - ux * 9 - uy * 5} ${tip[1] - uy * 9 + ux * 5}L${tip[0] - ux * 9 + uy * 5} ${tip[1] - uy * 9 - ux * 5}Z" fill="${ACCENT}"/>`;
        });
      }
      out += polygon(g, at, `fill="${f.color}" fill-opacity="0.55" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"`);
      if (f.flag !== null && at[f.flag]) out += dot(g, at[f.flag], 7, ACCENT);
      at.forEach((p, i) => {
        if (i !== f.flag) out += dot(g, p, 3.5, INK);
        const name = f.labels[i] + (labelSuffix ?? '');
        const c = coords ? `${name}(${shown(p[0])}; ${shown(p[1])})` : name;
        out += tag(g, p, c);
      });
      return out;
    }

    const control = (g, cx, cy, r = 26) => `<circle class="cp-focus" cx="${cx}" cy="${cy}" r="${r}" fill="transparent" stroke="var(--school-accent)" stroke-opacity="0.45" stroke-dasharray="3 4"/>`;

    function readoutText() {
      if (mode !== 'explore' || !model.readout) return '';
      const src = sourceAt();
      if (model.play === 'point' && model.center && src) {
        const a = [model.center[0] - src[0], model.center[1] - src[1]];
        const b = [pos[0] - model.center[0], pos[1] - model.center[1]];
        const same = near(a[0], b[0]) && near(a[1], b[1]);
        // Two lines under the picture (split at the newline when drawn).
        return `${model.source} → ${model.centerLabel}: ${steps2(a)}.  ${model.centerLabel} → ${model.point}: ${steps2(b)}.\n${same ? `${model.centerLabel} is the midpoint of ${model.source}${model.point}!` : 'Make the two moves the same.'}`;
      }
      if (model.play === 'point') return `${model.point} = (${shown(pos[0])}; ${shown(pos[1])})`;
      const [dx, dy] = off;
      const parts = [];
      if (dx) parts.push(`${plain(Math.abs(dx))} ${dx > 0 ? 'right' : 'left'}`);
      if (dy) parts.push(`${plain(Math.abs(dy))} ${dy > 0 ? 'up' : 'down'}`);
      return parts.length ? `Shift: ${parts.join(', ')}` : 'Shift: none';
    }

    function render() {
      if (destroyed) return;
      const focused = root.contains(document.activeElement) && document.activeElement.classList?.contains('cp-control');
      const g = geometry();
      svg.setAttribute('viewBox', `0 0 ${g.w} ${g.h}`);
      svg.setAttribute('width', g.w);
      svg.setAttribute('height', g.h);
      let body = `<rect width="${g.w}" height="${g.h}" rx="18" fill="var(--school-grid-bg, var(--school-page))"/>` + grid(g);
      if (model.goal) body += polygon(g, model.goal.points, `fill="none" stroke="${ACCENT}" stroke-width="2.4" stroke-dasharray="7 5"`);
      const st = showState();
      // fixed points
      for (const pt of model.points) {
        if (!interactive && st.guides) body += guidesFor(g, pt.at, ACCENT);
        body += dot(g, pt.at, 6, pt.color);
        body += tag(g, pt.at, !interactive && st.coords ? `${pt.label}(${shown(pt.at[0])}; ${shown(pt.at[1])})` : (!interactive && st.guides ? `${pt.label}(${shown(pt.at[0])}; ${shown(pt.at[1])})` : pt.label));
      }
      if (model.figure && !interactive && model.center && drawnTurn > 0) {
        // Half-turn: the figure turns about O; its old place stays as a dashed outline with the old names.
        const f = model.figure;
        body += polygon(g, f.points, `fill="none" stroke="${INK}" stroke-width="1.6" stroke-dasharray="5 4" opacity="0.55"`);
        f.points.forEach((p, i) => { body += tag(g, p, f.labels[i], 'opacity="0.7"'); });
        const at = f.points.map(p => turned(p, drawnTurn));
        body += polygon(g, at, `fill="${f.color}" fill-opacity="0.55" stroke="${INK}" stroke-width="2.2" stroke-linejoin="round"`);
        if (f.flag !== null && at[f.flag]) body += dot(g, at[f.flag], 7, ACCENT);
        at.forEach((p, i) => { if (i !== f.flag) body += dot(g, p, 3.5, INK); if (drawnTurn >= 1) body += tag(g, p, `${f.labels[i]}1`); });
      } else if (model.figure) {
        const o = interactive ? off : drawnOff;
        const isMoved = !near(o[0], 0) || !near(o[1], 0);
        body += figureLayer(g, o, isMoved, isMoved && (mode !== 'answer'), isMoved ? '1' : '', !interactive && st.coords);
        if (interactive) {
          const f = model.figure;
          const at = f.points.map(p => moved(p, off));
          const cx = at.reduce((s, p) => s + p[0], 0) / at.length;
          const cy = at.reduce((s, p) => s + p[1], 0) / at.length;
          if (model.play !== 'point') body += `<g class="cp-control">${control(g, g.X(cx), g.Y(cy), 20)}</g>`;
        }
      }
      body += centerLayer(g, st);
      const src = sourceAt();
      if (interactive && model.play === 'point') {
        if (mode === 'explore' && model.readout && model.center && src) {
          // Count the squares: from the source to O, then from O to P. Equal steps: O is the midpoint.
          body += arrow(g, src, model.center, ACCENT, true) + arrow(g, model.center, pos, tok('green', '--school-ok-ink'), true);
        } else if (mode === 'explore' && model.readout) body += guidesFor(g, pos, ACCENT);
        body += `<g class="cp-control"><circle cx="${g.X(pos[0])}" cy="${g.Y(pos[1])}" r="8" fill="var(--school-accent)" stroke="var(--school-surface)" stroke-width="2"/>`
          + text(g.X(pos[0]) + 12, g.Y(pos[1]) - 14, model.point, 'font-size="16" font-weight="700" fill="var(--school-accent)"')
          + control(g, g.X(pos[0]), g.Y(pos[1])) + '</g>';
      }
      const r = readoutText();
      if (r) {
        const rows = r.split('\n');
        rows.forEach((row, i) => {
          body += text(g.w / 2, g.h - 16 - (rows.length - 1 - i) * 24, row, `class="cp-readout" text-anchor="middle" font-size="${rows.length > 1 ? 16 : 18}" font-weight="${i === rows.length - 1 && rows.length > 1 ? 600 : 700}" fill="var(--school-ink)"`);
        });
      }
      svg.innerHTML = body;
      if (!interactive) {
        svg.setAttribute('aria-label', `Coordinate plane. ${model.center ? `Centre ${model.centerLabel}. ` : ''}${model.points.map(p => p.label).join(', ')}`.trim());
        return;
      }
      svg.setAttribute('aria-label', 'Coordinate plane');
      const node = svg.querySelector('.cp-control');
      if (node) {
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'application');
        node.setAttribute('aria-label', `${describe()}${r ? ` Now: ${r}.` : ''}`);
        if (focused) node.focus({ preventScroll: true });
      }
    }

    function describe() {
      const what = model.play === 'point' ? `point ${model.point}` : 'the figure';
      const names = [model.center ? model.centerLabel : '', ...model.points.map(p => p.label)].filter(Boolean);
      return `Move ${what} on a coordinate plane with a square grid. Use the four arrow keys to move one step.${names.length ? ` Marks: ${names.join(', ')}.` : ''}`;
    }

    // ---- buttons and sliders --------------------------------------------------------------------------------
    function drawBar() {
      bar.replaceChildren();
      for (const [name, dx, dy] of [['← left', -1, 0], ['↓ down', 0, -1], ['↑ up', 0, 1], ['right →', 1, 0]]) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = name;
        b.dataset.dx = dx;
        b.dataset.dy = dy;
        b.setAttribute('aria-label', `One step ${name.replace(/[^a-z]/g, '')}`);
        bar.append(b);
      }
    }

    function drawSliders() {
      sliders.replaceChildren();
      sliders.hidden = !usesSliders();
      if (!usesSliders()) return;
      const r = offsetRange();
      const defs = [
        { axis: 0, lo: Math.min(r.dxMin, 0), hi: Math.max(r.dxMax, 0), names: ['left', 'right'], title: 'Move left or right' },
        { axis: 1, lo: Math.min(r.dyMin, 0), hi: Math.max(r.dyMax, 0), names: ['down', 'up'], title: 'Move down or up' }
      ];
      for (const d of defs) {
        const row = document.createElement('div');
        row.className = 'cp-row';
        const a = document.createElement('span');
        a.textContent = `← ${d.names[0]}`;
        if (d.axis === 1) a.textContent = `↓ ${d.names[0]}`;
        const z = document.createElement('span');
        z.textContent = d.axis === 1 ? `${d.names[1]} ↑` : `${d.names[1]} →`;
        const track = document.createElement('div');
        track.className = 'cp-track';
        const rail = document.createElement('div');
        rail.className = 'cp-rail';
        const thumb = document.createElement('div');
        thumb.className = 'cp-thumb';
        thumb.tabIndex = 0;
        thumb.setAttribute('role', 'slider');
        thumb.setAttribute('aria-label', d.title);
        thumb.setAttribute('aria-orientation', 'horizontal');
        track.append(rail, thumb);
        row.append(a, track, z);
        sliders.append(row);
        const place = () => {
          const frac = d.hi === d.lo ? 0.5 : (off[d.axis] - d.lo) / (d.hi - d.lo);
          thumb.style.left = `calc(14px + (100% - 28px) * ${frac})`;
          // In "answer" the slider never says where it is.
          if (mode === 'explore' && model.readout) { thumb.setAttribute('aria-valuenow', String(off[d.axis])); thumb.setAttribute('aria-valuetext', readoutText()); }
          else { thumb.removeAttribute('aria-valuenow'); thumb.removeAttribute('aria-valuetext'); }
        };
        thumb.addEventListener('cp-place', place);
        const fromPointer = e => {
          const box = track.getBoundingClientRect();
          const frac = clamp((e.clientX - box.left - 14) / Math.max(1, box.width - 28), 0, 1);
          const v = Math.round(d.lo + frac * (d.hi - d.lo));
          setOff(d.axis === 0 ? [v, off[1]] : [off[0], v]);
        };
        track.addEventListener('pointerdown', e => { e.preventDefault(); track.setPointerCapture(e.pointerId); dragging = { slider: d.axis, id: e.pointerId }; thumb.focus({ preventScroll: true }); fromPointer(e); }, opt);
        track.addEventListener('pointermove', e => { if (dragging?.slider === d.axis && dragging.id === e.pointerId) fromPointer(e); }, opt);
        for (const t of ['pointerup', 'pointercancel']) track.addEventListener(t, e => { if (dragging?.id === e.pointerId) dragging = null; }, opt);
        thumb.addEventListener('keydown', e => {
          const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
          if (dir) { e.preventDefault(); setOff(d.axis === 0 ? [off[0] + dir, off[1]] : [off[0], off[1] + dir]); }
          if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); const v = e.key === 'Home' ? d.lo : d.hi; setOff(d.axis === 0 ? [v, off[1]] : [off[0], v]); }
        }, opt);
        place();
      }
    }

    // ---- state changes --------------------------------------------------------------------------------------
    function stateValue() {
      const whole = model.snap === 1;
      const type = whole ? 'int' : 'decimal';
      if (model.play === 'point') {
        if (model.ask === 'label') {
          // The name of the mark under P (a point, a corner or the centre); elsewhere its place x,y.
          const hit = model.points.find(q => near(q.at[0], pos[0]) && near(q.at[1], pos[1]))?.label
            ?? (model.figure ? model.figure.labels[model.figure.points.findIndex(q => near(q[0], pos[0]) && near(q[1], pos[1]))] : undefined)
            ?? (model.center && near(model.center[0], pos[0]) && near(model.center[1], pos[1]) ? model.centerLabel : undefined);
          return { type: 'choice', value: hit ?? `${plain(pos[0])},${plain(pos[1])}` };
        }
        if (model.ask === 'x') return { type, value: plain(pos[0]) };
        if (model.ask === 'y') return { type, value: plain(pos[1]) };
        return { type: 'choice', value: `${plain(pos[0])},${plain(pos[1])}` };
      }
      if (model.ask === 'dx') return { type, value: plain(off[0]) };
      if (model.ask === 'dy') return { type, value: plain(off[1]) };
      if (model.ask === 'corner') {
        const i = Math.max(0, model.figure.labels.indexOf(model.corner ?? model.figure.labels[0]));
        const p = moved(model.figure.points[i], off);
        return { type: 'choice', value: `${plain(p[0])},${plain(p[1])}` };
      }
      return { type: 'choice', value: `${plain(off[0])},${plain(off[1])}` };
    }

    function changed(message) {
      render();
      for (const t of sliders.querySelectorAll('.cp-thumb')) t.dispatchEvent(new Event('cp-place'));
      if (message !== undefined) status.textContent = message;
      onEvent('changed', stateValue());
    }

    function setPoint(next) {
      const p = [clamp(snapTo(next[0]), model.xmin, model.xmax), clamp(snapTo(next[1]), model.ymin, model.ymax)];
      if (near(p[0], pos[0]) && near(p[1], pos[1])) return false;
      pos = p;
      const r = readoutText();
      changed(!r ? 'Moved.' : r.includes(' = ') ? `${model.point} is at ${r.split('= ')[1]}.` : r.replace('\n', ' '));
      return true;
    }

    function setOff(next) {
      const o = clampOff([Math.round(next[0] / model.snap) * model.snap, Math.round(next[1] / model.snap) * model.snap]);
      if (near(o[0], off[0]) && near(o[1], off[1])) return false;
      off = o;
      changed(readoutText() ? `${readoutText()}.` : 'Moved.');
      return true;
    }

    function nudge(dx, dy) {
      const ok = model.play === 'point' ? setPoint([pos[0] + dx * model.snap, pos[1] + dy * model.snap]) : setOff([off[0] + dx * model.snap, off[1] + dy * model.snap]);
      if (!ok) status.textContent = 'At the edge of the sheet.';
    }

    function pointer(e) {
      const box = svg.getBoundingClientRect();
      const g = geometry();
      const k = g.w / box.width;
      return [g.bx((e.clientX - box.left) * k), g.by((e.clientY - box.top) * k)];
    }

    if (interactive) {
      svg.addEventListener('pointerdown', e => {
        if (dragging !== null) return;
        const at = pointer(e);
        if (model.play === 'point') {
          e.preventDefault();
          dragging = { id: e.pointerId };
          svg.setPointerCapture(e.pointerId);
          setPoint(at);
          svg.querySelector('.cp-control')?.focus({ preventScroll: true });
        } else if (e.target.closest('.cp-control') || e.target.closest('path')) {
          e.preventDefault();
          dragging = { id: e.pointerId, from: at, base: [...off] };
          svg.setPointerCapture(e.pointerId);
          svg.querySelector('.cp-control')?.focus({ preventScroll: true });
        }
      }, opt);
      svg.addEventListener('pointermove', e => {
        if (!dragging || dragging.id !== e.pointerId || dragging.slider !== undefined) return;
        const at = pointer(e);
        if (model.play === 'point') setPoint(at);
        else setOff([dragging.base[0] + at[0] - dragging.from[0], dragging.base[1] + at[1] - dragging.from[1]]);
      }, opt);
      for (const type of ['pointerup', 'pointercancel']) svg.addEventListener(type, e => { if (dragging?.id === e.pointerId) dragging = null; }, opt);
      svg.addEventListener('keydown', e => {
        const d = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
        if (d) { e.preventDefault(); nudge(d[0], d[1]); }
      }, opt);
      bar.addEventListener('click', e => {
        const b = e.target.closest('button');
        if (b) nudge(Number(b.dataset.dx), Number(b.dataset.dy));
      }, opt);
      drawBar();
    }
    bar.hidden = !usesBar();

    el.append(root);
    drawSliders();
    render();
    let width = el.clientWidth;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (el.clientWidth !== width) { width = el.clientWidth; render(); }
    });
    observer?.observe(el);
    const showSteps = () => ({ step, steps: model.steps.length + 1 });
    onEvent('ready', showSteps());

    return {
      setParams(next) {
        if (destroyed) return;
        cancelAnimationFrame(frame);
        model = normalize(next, mode);
        pos = [...model.start];
        off = [0, 0];
        drawnOff = [0, 0];
        drawnTurn = 0;
        step = 0;
        dragging = null;
        status.textContent = '';
        if (interactive) drawBar();
        drawSliders();
        render();
        onEvent('ready', showSteps());
      },
      setStep(n) {
        if (destroyed || mode !== 'show' || !Number.isFinite(n)) return;
        cancelAnimationFrame(frame);
        step = Math.max(0, Math.min(Math.trunc(n), model.steps.length));
        const st = showState();
        const target = st.target;
        const from = [...drawnOff];
        const turnFrom = drawnTurn;
        const still = api.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (still || document.hidden || (near(from[0], target[0]) && near(from[1], target[1]) && near(turnFrom, st.turn))) {
          drawnOff = target;
          drawnTurn = st.turn;
          render();
        } else {
          const begin = performance.now();
          const length = near(turnFrom, st.turn) ? 900 : 1600;   // a half-turn is slower, so the eye can follow it
          const tickFrame = now => {
            const t = Math.max(0, Math.min(1, (now - begin) / length));
            const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
            drawnTurn = t === 1 ? st.turn : turnFrom + (st.turn - turnFrom) * e;
            drawnOff = t === 1 ? target : [from[0] + (target[0] - from[0]) * e, from[1] + (target[1] - from[1]) * e];
            render();
            if (t < 1) frame = requestAnimationFrame(tickFrame);
          };
          frame = requestAnimationFrame(tickFrame);
        }
        onEvent('step', showSteps());
      },
      getState: () => stateValue(),
      destroy() {
        destroyed = true;
        cancelAnimationFrame(frame);
        controller.abort();
        observer?.disconnect();
        root.remove();
      }
    };
  }
};
