// Area grid (CONTRACTS.md section 6, description in area_grid.md).
// A floor made of square tiles on notebook paper. show: cut into rectangles / complete and subtract.
// explore: cut along grid lines, paint tiles, or move a cut with a slider. answer: paint tiles or move the slider.
const SVG = 'http://www.w3.org/2000/svg';
let uid = 0;

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const tok = (name, fallback) => `var(--school-icon-${name}, var(${fallback}))`;
const INK = tok('line', '--school-ink');
const GREEN = tok('green', '--school-ok-bg');
const STEEL = tok('steel', '--school-active');
const YELLOW = tok('yellow', '--school-note-bg');
const PURPLE = tok('purple', '--school-active');
const ORANGE = tok('orange', '--school-transfer-bg');
const RED = tok('red', '--school-transfer-bg');
const PALETTE = [GREEN, STEEL, YELLOW, PURPLE, ORANGE, RED];
const ACCENT = 'var(--school-accent)';
const FONT = 'var(--school-font)';

const key = (x, y) => `${x},${y}`;
const whole = (v, name) => {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new TypeError(`${name} must be a whole number.`);
  return n;
};
function rect(r, name) {
  const out = { x: whole(r?.x, `${name}.x`), y: whole(r?.y, `${name}.y`), w: whole(r?.w, `${name}.w`), h: whole(r?.h, `${name}.h`) };
  if (out.w < 1 || out.h < 1) throw new TypeError(`${name} needs w and h of at least 1.`);
  return out;
}
const cellsOf = r => {
  const out = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) out.push([x, y]);
  return out;
};

const pairInt = (v, name) => {
  if (!Array.isArray(v) || v.length !== 2) throw new TypeError(`${name} must be [x, y].`);
  return [whole(v[0], `${name}[0]`), whole(v[1], `${name}[1]`)];
};

// Cells of one piece in its own coordinates, from shape (rows of # and .) or rects.
function pieceCells(spec, name) {
  const set = new Set();
  if (Array.isArray(spec?.shape)) {
    spec.shape.forEach((row, y) => [...String(row)].forEach((ch, x) => { if (ch === '#') set.add(key(x, y)); }));
  } else if (Array.isArray(spec?.rects)) {
    spec.rects.forEach((item, i) => {
      const r = rect(item, `${name}.rects[${i}]`);
      for (const [x, y] of cellsOf(r)) item.op === 'cut' ? set.delete(key(x, y)) : set.add(key(x, y));
    });
  } else throw new TypeError(`${name} needs shape or rects.`);
  if (!set.size) throw new TypeError(`${name} has no tiles.`);
  return [...set].map(s => s.split(',').map(Number));
}

// Moving pieces (see area_grid.md, "Moving pieces"): the floor is cut into pieces that the student slides on the page.
function normalizePieces(p) {
  const pieces = p.pieces.map((q, i) => ({
    cells: pieceCells(q, `pieces[${i}]`),
    at: pairInt(q.at ?? [0, 0], `pieces[${i}].at`),
    to: q.to == null ? null : pairInt(q.to, `pieces[${i}].to`),
    colour: PALETTE[i % PALETTE.length]
  }));
  if (!pieces.length) throw new TypeError('pieces needs at least one piece.');
  const target = p.target ? rect(p.target, 'target') : null;
  const figure = new Set();
  const spots = [];
  for (const q of pieces) {
    for (const [x, y] of q.cells) {
      figure.add(key(x + q.at[0], y + q.at[1]));
      spots.push([x + q.at[0], y + q.at[1]]);
      if (q.to) spots.push([x + q.to[0], y + q.to[1]]);
    }
  }
  if (figure.size !== pieces.reduce((n, q) => n + q.cells.length, 0)) throw new TypeError('pieces must not overlap at the start.');
  if (target) for (const c of cellsOf(target)) spots.push(c);
  let bx0 = Math.min(...spots.map(c => c[0]));
  let by0 = Math.min(...spots.map(c => c[1]));
  let bx1 = Math.max(...spots.map(c => c[0])) + 1;
  let by1 = Math.max(...spots.map(c => c[1])) + 1;
  if (p.board) {
    const b = rect(p.board, 'board');
    if (b.x > bx0 || b.y > by0 || b.x + b.w < bx1 || b.y + b.h < by1) throw new TypeError('board must hold all pieces and the target.');
    bx0 = b.x; by0 = b.y; bx1 = b.x + b.w; by1 = b.y + b.h;
  }
  return {
    pieces, target, figure, bx0, by0, bx1, by1, figBox: { bx0, by0, bx1, by1 },
    method: null, split: [], complete: null, play: 'move', steps: pieces.some(q => q.to) ? 2 : 1,
    grid: p.grid === false ? false : 'auto', sides: 'none', labels: 'size', readout: p.readout === true,
    title: p.title ? String(p.title) : '', sideLabels: []
  };
}

// Letters (or any short text) at the sides: [{from: [x, y], to: [x, y], label: "a", place?}], grid corners.
function sideLabelsOf(list) {
  return (Array.isArray(list) ? list : []).map((s, i) => {
    const a = pairInt(s.from, `side_labels[${i}].from`);
    const b = pairInt(s.to, `side_labels[${i}].to`);
    if ((a[0] !== b[0]) === (a[1] !== b[1])) throw new TypeError(`side_labels[${i}] must be a straight grid line, across or up and down.`);
    return { a, b, label: String(s.label ?? ''), place: ['above', 'below', 'left', 'right'].includes(s.place) ? s.place : null };
  });
}

function normalize(params, mode) {
  if (!params || typeof params !== 'object') throw new TypeError('Pass an object with shape or rects.');
  const p = mode === 'answer' ? { ...params, ...(params.answer_params ?? {}) } : params;
  if (Array.isArray(p.pieces)) return normalizePieces(p);
  const figure = new Set();
  if (Array.isArray(p.shape)) {
    p.shape.forEach((row, y) => [...String(row)].forEach((ch, x) => { if (ch === '#') figure.add(key(x, y)); }));
  } else if (Array.isArray(p.rects)) {
    p.rects.forEach((item, i) => {
      const r = rect(item, `rects[${i}]`);
      for (const [x, y] of cellsOf(r)) item.op === 'cut' ? figure.delete(key(x, y)) : figure.add(key(x, y));
    });
  } else throw new TypeError('Give the floor as shape (rows of # and .) or rects.');
  if (!figure.size) throw new TypeError('The floor has no tiles.');
  const all = [...figure].map(s => s.split(',').map(Number));
  let bx0 = Math.min(...all.map(c => c[0]));
  let by0 = Math.min(...all.map(c => c[1]));
  let bx1 = Math.max(...all.map(c => c[0])) + 1;
  let by1 = Math.max(...all.map(c => c[1])) + 1;
  const figBox = { bx0, by0, bx1, by1 };
  const method = ['count', 'split', 'subtract'].includes(p.method) ? p.method : null;
  let split = [];
  let complete = null;
  if (method === 'split') {
    split = (p.split ?? []).map((r, i) => rect(r, `split[${i}]`));
    const seen = new Set();
    for (const r of split) for (const [x, y] of cellsOf(r)) {
      if (!figure.has(key(x, y)) || seen.has(key(x, y))) throw new TypeError('split pieces must lie on the floor and must not overlap.');
      seen.add(key(x, y));
    }
    if (seen.size !== figure.size) throw new TypeError('split pieces must cover the whole floor.');
  }
  if (method === 'subtract') {
    complete = rect(p.complete, 'complete');
    for (const [x, y] of all) {
      if (x < complete.x || x >= complete.x + complete.w || y < complete.y || y >= complete.y + complete.h) {
        throw new TypeError('complete must contain the whole floor.');
      }
    }
    bx0 = Math.min(bx0, complete.x); by0 = Math.min(by0, complete.y);
    bx1 = Math.max(bx1, complete.x + complete.w); by1 = Math.max(by1, complete.y + complete.h);
  }
  const play = ['cut', 'slider', 'paint'].includes(p.play) ? p.play : (mode === 'answer' ? 'paint' : 'cut');
  const steps = method === 'count' ? 4 : method ? 5 : 1;
  return {
    figure, bx0, by0, bx1, by1, figBox, method, split, complete, play, steps,
    grid: p.grid === false ? false : p.grid === true ? true : 'auto',
    sides: p.sides === 'none' ? 'none' : 'all',
    sideLabels: sideLabelsOf(p.side_labels),
    labels: p.labels === 'area' ? 'area' : 'size',
    readout: p.readout === true,
    title: p.title ? String(p.title) : ''
  };
}

// Outline of a set of cells as merged runs, so side lengths can be written once per straight side.
function runs(cells) {
  const groups = new Map();
  const add = (kind, line, out, from) => {
    const k = `${kind}|${line}|${out}`;
    if (!groups.has(k)) groups.set(k, { kind, line, out, list: [] });
    groups.get(k).list.push(from);
  };
  for (const s of cells) {
    const [x, y] = s.split(',').map(Number);
    if (!cells.has(key(x, y - 1))) add('h', y, -1, x);
    if (!cells.has(key(x, y + 1))) add('h', y + 1, 1, x);
    if (!cells.has(key(x - 1, y))) add('v', x, -1, y);
    if (!cells.has(key(x + 1, y))) add('v', x + 1, 1, y);
  }
  const out = [];
  for (const g of groups.values()) {
    g.list.sort((a, b) => a - b);
    let start = g.list[0];
    let prev = start;
    for (const v of g.list.slice(1).concat([Infinity])) {
      if (v !== prev + 1) { out.push({ kind: g.kind, line: g.line, out: g.out, from: start, to: prev + 1 }); start = v; }
      prev = v;
    }
  }
  return out;
}

export default {
  id: 'area_grid',

  mount(el, params, api) {
    const { mode, onEvent = () => {} } = api;
    if (!['show', 'explore', 'answer'].includes(mode)) throw new TypeError('Choose a tool mode.');
    const interactive = mode !== 'show';
    const id = ++uid;
    let model = normalize(params, mode);
    let step = 0;
    let fresh = -1;             // the step whose pictures slide in (only right after setStep)
    let painted = new Set();
    let hcuts = new Set();      // "x,y": the edge from corner (x,y) to (x+1,y)
    let vcuts = new Set();      // "x,y": the edge from corner (x,y) to (x,y+1)
    let undo = [];
    let cut = 0;                // slider: grid line x of the cut
    let drag = null;
    let cursor = { x: 0, y: 0 };
    let pen = false;
    let kbd = false;
    let places = [];            // move: where each piece is now (whole cells)
    let drawnPlaces = [];       // move: where each piece is painted (between cells while dragged or sliding)
    let chosen = 0;             // move: the piece the arrow keys and buttons move
    let slide = 0;              // move: animation frame
    let destroyed = false;
    const controller = new AbortController();
    const opt = { signal: controller.signal };
    const still = () => api.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;

    const root = document.createElement('section');
    root.className = `ag-${id}`;
    root.style.cssText = 'color:var(--school-ink);font:1rem var(--school-font);min-width:0;position:relative';
    const style = document.createElement('style');
    style.textContent = `
      .ag-${id} svg { display:block; margin:0 auto; max-width:100%; font-family:${FONT}; user-select:none; touch-action:none; border-radius:18px; }
      .ag-${id} svg:focus-visible { outline:3px solid var(--school-accent); outline-offset:2px; }
      .ag-${id} .ag-in { animation: ag-${id}-in .55s ease both; }
      .ag-${id}.ag-still .ag-in { animation:none; }
      @keyframes ag-${id}-in { from { opacity:0; transform:translateY(6px); } to { opacity:1; transform:none; } }
      .ag-${id} .ag-bar { display:flex; justify-content:center; flex-wrap:wrap; gap:8px; margin-top:8px; }
      .ag-${id} button { font:inherit; color:inherit; background:var(--school-surface); border:1px solid var(--school-line);
        border-radius:10px; min-width:72px; min-height:44px; padding:0 14px; cursor:pointer; }
      .ag-${id} button:disabled { opacity:.55; cursor:default; }
      .ag-${id} .ag-readout { text-align:center; font-weight:700; margin:8px 0 0; min-height:1.4em; }
      .ag-${id} .ag-vh { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }`;
    root.classList.toggle('ag-still', still());
    const svg = document.createElementNS(SVG, 'svg');
    const readout = document.createElement('p');
    readout.className = 'ag-readout';
    const status = document.createElement('p');
    status.className = 'ag-vh';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const bar = document.createElement('div');
    bar.className = 'ag-bar';
    root.append(style, svg, readout, status);
    if (interactive) root.append(bar);

    const cols = () => model.bx1 - model.bx0;
    const rows = () => model.by1 - model.by0;

    function equationLines() {
      const f = model.figure.size;
      if (model.method === 'count') {
        const per = [];
        for (let y = model.figBox.by0; y < model.figBox.by1; y++) {
          let n = 0;
          for (let x = model.figBox.bx0; x < model.figBox.bx1; x++) if (model.figure.has(key(x, y))) n++;
          per.push(n);
        }
        const rectangle = per.every(n => n === per[0]);
        return step >= 3 ? [rectangle ? `${per[0]} × ${per.length} = ${f}` : `${per.join(' + ')} = ${f}`] : [];
      }
      if (model.method === 'split') {
        return step >= 4 ? [`${model.split.map(r => r.w * r.h).join(' + ')} = ${f}`] : [];
      }
      if (model.method === 'subtract') {
        const c = model.complete;
        const big = c.w * c.h;
        const out = [];
        if (step >= 2) out.push(`Whole rectangle: ${c.w} × ${c.h} = ${big}`);
        if (step >= 3) out.push(`Missing piece: ${[...missingCells()].length}`);
        if (step >= 4) out[1] = `Missing piece: ${big - f}`;
        if (step >= 4) out.push(`Floor: ${big} − ${big - f} = ${f}`);
        return out;
      }
      return [];
    }
    const missingCells = () => new Set(cellsOf(model.complete).map(c => key(...c)).filter(k => !model.figure.has(k)));
    const reserved = () => model.pieces ? (mode === 'show' && model.readout ? 36 : 0)
      : (model.method === 'subtract' ? 3 : model.method ? 1 : 0) * 26 + (model.method ? 10 : 0);

    function geometry() {
      const box = Math.round(el.clientWidth || 600);
      const W = Math.max(280, Math.min(box, 900));
      const mx = 36;
      const top = 30;
      const cell = Math.max(5, Math.min(44, Math.floor((W - 2 * mx) / cols()), Math.floor(540 / rows())));
      const track = interactive && model.play === 'slider' ? 56 : 0;
      const gridH = cell * rows();
      return {
        W, cell, x0: Math.round((W - cell * cols()) / 2), y0: top, gridH, track,
        h: top + gridH + 30 + reserved() + track,
        X: x => Math.round((W - cell * cols()) / 2) + (x - model.bx0) * cell,
        Y: y => top + (y - model.by0) * cell
      };
    }

    const cellPath = (list, g) => list.map(([x, y]) => `M${g.X(x)} ${g.Y(y)}h${g.cell}v${g.cell}h${-g.cell}z`).join('');
    const parse = s => s.split(',').map(Number);
    const text = (x, y, content, attrs = '') => `<text x="${x}" y="${y}" dominant-baseline="central" ${attrs}>${esc(content)}</text>`;

    // Pieces: for split the given rectangles, for explore the regions found between the cuts.
    function regionsFromCuts() {
      const seen = new Set();
      const out = [];
      for (const s of [...model.figure].sort((a, b) => {
        const [ax, ay] = parse(a); const [bx, by] = parse(b);
        return ay - by || ax - bx;
      })) {
        if (seen.has(s)) continue;
        const list = [];
        const queue = [s];
        seen.add(s);
        while (queue.length) {
          const cur = queue.pop();
          list.push(cur);
          const [x, y] = parse(cur);
          const next = [
            [x + 1, y, !vcuts.has(key(x + 1, y))], [x - 1, y, !vcuts.has(key(x, y))],
            [x, y + 1, !hcuts.has(key(x, y + 1))], [x, y - 1, !hcuts.has(key(x, y))]
          ];
          for (const [nx, ny, open] of next) {
            const nk = key(nx, ny);
            if (open && model.figure.has(nk) && !seen.has(nk)) { seen.add(nk); queue.push(nk); }
          }
        }
        const pts = list.map(parse);
        const x0 = Math.min(...pts.map(c => c[0])); const x1 = Math.max(...pts.map(c => c[0]));
        const y0 = Math.min(...pts.map(c => c[1])); const y1 = Math.max(...pts.map(c => c[1]));
        out.push({ cells: pts, w: x1 - x0 + 1, h: y1 - y0 + 1, x0, y0, area: pts.length, rectangle: pts.length === (x1 - x0 + 1) * (y1 - y0 + 1) });
      }
      return out;
    }

    function pieceLabel(g, piece, big) {
      const cx = g.X(piece.x0) + piece.w * g.cell / 2;
      const cy = g.Y(piece.y0) + piece.h * g.cell / 2;
      const small = g.cell < 16;
      const size = small ? 12 : 17;
      let out = '';
      const sizeText = `${piece.w} × ${piece.h}`;
      if (big === 'area') {
        const room = piece.w * g.cell >= 70 && piece.h * g.cell >= 44;
        out += text(cx, room ? cy - 9 : cy, String(piece.area), `text-anchor="middle" font-size="${size + 3}" font-weight="700" fill="${INK}"`);
        if (room) out += text(cx, cy + 12, sizeText, `text-anchor="middle" font-size="12" fill="${INK}"`);
      } else if (piece.rectangle) {
        out += text(cx, cy, sizeText, `text-anchor="middle" font-size="${size}" font-weight="700" fill="${INK}"`);
      }
      return out;
    }

    // Letters at the sides. On the outline they sit outside, like the numbers. A side that is not on the outline
    // (an inner cut, the edge of the completed rectangle) gets a thin measuring line with small end marks.
    function sideLetters(g, all) {
      let out = '';
      const cx = (model.bx0 + model.bx1) / 2;
      const cy = (model.by0 + model.by1) / 2;
      for (const s of model.sideLabels) {
        const across = s.a[1] === s.b[1];
        const lo = across ? Math.min(s.a[0], s.b[0]) : Math.min(s.a[1], s.b[1]);
        const hi = across ? Math.max(s.a[0], s.b[0]) : Math.max(s.a[1], s.b[1]);
        const at = across ? s.a[1] : s.a[0];
        const run = all.find(r => r.kind === (across ? 'h' : 'v') && r.line === at && r.from <= lo && r.to >= hi);
        let side = s.place ? ({ above: -1, left: -1, below: 1, right: 1 })[s.place]
          : run ? run.out : (at <= (across ? cy : cx) ? -1 : 1);
        const attrs = `font-size="${g.cell < 16 ? 14 : 18}" font-weight="700" font-style="italic" fill="${ACCENT}"`;
        if (across) {
          const y = g.Y(at);
          const x0 = g.X(lo); const x1 = g.X(hi);
          if (!run) {
            const yy = y + side * 8;
            out += `<path d="M${x0} ${yy}H${x1}M${x0} ${yy - 5}v10M${x1} ${yy - 5}v10" stroke="${ACCENT}" stroke-width="1.6" stroke-linecap="round" fill="none"/>`;
          }
          out += text((x0 + x1) / 2, y + side * (run ? 14 : 22), s.label, `text-anchor="middle" ${attrs}`);
        } else {
          const x = g.X(at);
          const y0 = g.Y(lo); const y1 = g.Y(hi);
          if (!run) {
            const xx = x + side * 8;
            out += `<path d="M${xx} ${y0}V${y1}M${xx - 5} ${y0}h10M${xx - 5} ${y1}h10" stroke="${ACCENT}" stroke-width="1.6" stroke-linecap="round" fill="none"/>`;
          }
          out += text(x + side * (run ? 12 : 18), (y0 + y1) / 2, s.label, `text-anchor="${side < 0 ? 'end' : 'start'}" ${attrs}`);
        }
      }
      return out;
    }

    // ---- moving pieces ------------------------------------------------------------------------------------
    const pieceAt = (i, place = places[i]) => model.pieces[i].cells.map(([x, y]) => [x + place[0], y + place[1]]);
    function coverage() {
      const seen = new Map();
      let overlap = new Set();
      model.pieces.forEach((_, i) => pieceAt(i).forEach(([x, y]) => {
        const k = key(x, y);
        if (seen.has(k)) { overlap.add(i); overlap.add(seen.get(k)); } else seen.set(k, i);
      }));
      const t = model.target;
      const covered = t ? [...seen.keys()].map(parse).filter(([x, y]) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h).length : 0;
      return { overlap, covered, full: Boolean(t) && covered === t.w * t.h && !overlap.size };
    }

    function drawMove() {
      const g = geometry();
      let out = `<rect width="${g.W}" height="${g.h}" fill="var(--school-grid-bg, var(--school-page))"/>`;
      if (model.grid !== false && g.cell >= 9) {
        let faint = '';
        for (let i = 0; i <= cols(); i++) faint += `M${g.x0 + i * g.cell} ${g.y0}v${g.gridH}`;
        for (let j = 0; j <= rows(); j++) faint += `M${g.x0} ${g.y0 + j * g.cell}h${cols() * g.cell}`;
        out += `<path d="${faint}" stroke="var(--school-line)" stroke-width="1" opacity=".22" fill="none"/>`;
      }
      const cov = interactive ? coverage() : { overlap: new Set(), full: false };
      const t = model.target;
      if (t) {
        out += `<rect x="${g.X(t.x)}" y="${g.Y(t.y)}" width="${t.w * g.cell}" height="${t.h * g.cell}" rx="4" `
          + `fill="${cov.full ? GREEN : 'var(--school-surface)'}" fill-opacity="${cov.full ? .5 : .7}" stroke="${ACCENT}" stroke-width="2.5" stroke-dasharray="7 5"/>`;
      }
      const order = model.pieces.map((_, i) => i).filter(i => i !== drag?.piece).concat(drag?.piece ?? []);
      for (const i of order) {
        const q = model.pieces[i];
        const [px, py] = drawnPlaces[i];
        const local = new Set(q.cells.map(c => key(...c)));
        const fill = q.cells.map(([x, y]) => `M${g.X(x + px)} ${g.Y(y + py)}h${g.cell}v${g.cell}h${-g.cell}z`).join('');
        let inner = '';
        for (const [x, y] of q.cells) {
          if (local.has(key(x + 1, y))) inner += `M${g.X(x + 1 + px)} ${g.Y(y + py)}v${g.cell}`;
          if (local.has(key(x, y + 1))) inner += `M${g.X(x + px)} ${g.Y(y + 1 + py)}h${g.cell}`;
        }
        let edge = '';
        for (const r of runs(local)) {
          edge += r.kind === 'h' ? `M${g.X(r.from + px)} ${g.Y(r.line + py)}H${g.X(r.to + px)}` : `M${g.X(r.line + px)} ${g.Y(r.from + py)}V${g.Y(r.to + py)}`;
        }
        const lifted = drag?.piece === i;
        const bad = cov.overlap.has(i);
        const picked = interactive && kbd && chosen === i && document.activeElement === svg;
        out += `<g data-p="${i}" style="cursor:${interactive ? (lifted ? 'grabbing' : 'grab') : 'default'}">`
          + (lifted ? `<path d="${fill}" transform="translate(3 5)" fill="${INK}" opacity=".18"/>` : '')
          + `<path d="${fill}" fill="${q.colour}" opacity=".95"/>`
          + `<path d="${inner}" stroke="var(--school-surface)" stroke-width="1.2" opacity=".8" fill="none"/>`
          + `<path d="${edge}" stroke="${bad ? 'var(--school-transfer)' : picked ? ACCENT : INK}" stroke-width="${bad || picked ? 3.5 : 2.5}" `
          + `stroke-linecap="round" stroke-linejoin="round" fill="none"${picked ? ' stroke-dasharray="7 4"' : ''}/></g>`;
      }
      if (t && cov.full) {
        out += `<rect class="ag-in" x="${g.X(t.x)}" y="${g.Y(t.y)}" width="${t.w * g.cell}" height="${t.h * g.cell}" rx="4" fill="none" stroke="${ACCENT}" stroke-width="4"/>`;
      }
      if (mode === 'show' && model.readout && step >= 1) {
        const line = `Same tiles, same area: ${model.figure.size}`;
        const w = line.length * 9.5 + 30;
        const y = g.y0 + g.gridH + 26;
        out += `<g class="ag-in"><rect x="${g.W / 2 - w / 2}" y="${y - 12}" width="${w}" height="24" rx="12" fill="var(--school-rule-bg, var(--school-note-bg))"/>`
          + text(g.W / 2, y, line, `text-anchor="middle" font-size="15" font-weight="700" fill="${INK}"`) + '</g>';
      }
      svg.setAttribute('viewBox', `0 0 ${g.W} ${g.h}`);
      svg.setAttribute('width', g.W);
      svg.setAttribute('height', g.h);
      svg.innerHTML = out;
      svg.setAttribute('aria-label', description());
      refreshReadout();
    }

    // Slide pieces from where they are painted to `to` (whole cells). Without motion: jump.
    function slideTo(target, done) {
      cancelAnimationFrame(slide);
      const from = drawnPlaces.map(p => [...p]);
      if (still() || document.hidden) { drawnPlaces = target.map(p => [...p]); draw(); done?.(); return; }
      const begin = performance.now();
      const length = mode === 'show' ? 900 : 220;
      const tick = now => {
        const t = Math.max(0, Math.min(1, (now - begin) / length));
        const e = 1 - (1 - t) ** 3;
        drawnPlaces = from.map((p, i) => [p[0] + (target[i][0] - p[0]) * e, p[1] + (target[i][1] - p[1]) * e]);
        draw();
        if (t < 1) slide = requestAnimationFrame(tick); else done?.();
      };
      slide = requestAnimationFrame(tick);
    }

    // Move piece i to a whole-cell place inside the page. Returns false if it would leave the page or did not move.
    function placePiece(i, next) {
      const q = model.pieces[i];
      const xs = q.cells.map(c => c[0]); const ys = q.cells.map(c => c[1]);
      const x = Math.max(model.bx0 - Math.min(...xs), Math.min(model.bx1 - 1 - Math.max(...xs), next[0]));
      const y = Math.max(model.by0 - Math.min(...ys), Math.min(model.by1 - 1 - Math.max(...ys), next[1]));
      if (x === places[i][0] && y === places[i][1]) return false;
      places[i] = [x, y];
      return true;
    }

    function moveMessage() {
      const c = coverage();
      if (c.full) return 'The dashed outline is filled.';
      if (c.overlap.size) return 'Two pieces lie on top of each other.';
      return 'Moved.';
    }

    function draw() {
      if (destroyed) return;
      if (model.pieces) { drawMove(); fresh = -1; return; }
      const g = geometry();
      const fig = [...model.figure].map(parse);
      const wrap = (idx, body) => body ? `<g${idx === fresh ? ' class="ag-in"' : ''}>${body}</g>` : '';
      let out = `<rect width="${g.W}" height="${g.h}" fill="var(--school-grid-bg, var(--school-page))"/>`;
      const showGrid = model.grid === true || (model.grid === 'auto' && g.cell >= 9);
      if (showGrid) {
        let faint = '';
        for (let i = 0; i <= cols(); i++) faint += `M${g.x0 + i * g.cell} ${g.y0}v${g.gridH}`;
        for (let j = 0; j <= rows(); j++) faint += `M${g.x0} ${g.y0 + j * g.cell}h${cols() * g.cell}`;
        out += `<path d="${faint}" stroke="var(--school-line)" stroke-width="1" opacity=".16" fill="none"/>`;
      }
      out += `<path d="${cellPath(fig, g)}" fill="var(--school-surface)"/>`;

      // Coloured layers.
      if (mode === 'show') {
        if (model.method === 'count') {
          const f = model.figBox;
          const rowsPaint = [];
          for (let y = f.by0; y < f.by1; y++) {
            const list = fig.filter(c => c[1] === y);
            if (step >= 2 || (step >= 1 && y === f.by0)) rowsPaint.push({ y, list, colour: PALETTE[(y - f.by0) % 2] });
          }
          out += rowsPaint.map(r => wrap(y2step(r.y, f.by0), `<path d="${cellPath(r.list, g)}" fill="${r.colour}" opacity=".9"/>`
            + text(g.X(f.bx0) + r.list.length * g.cell / 2, g.Y(r.y) + g.cell / 2, String(r.list.length),
              `text-anchor="middle" font-size="${g.cell < 16 ? 12 : 17}" font-weight="700" fill="${INK}"`))).join('');
        } else if (model.method === 'split') {
          if (step >= 2) {
            out += wrap(2, model.split.map((r, i) => `<path d="${cellPath(cellsOf(r), g)}" fill="${PALETTE[i % PALETTE.length]}" opacity=".9"/>`).join(''));
          }
          if (step >= 3) {
            out += wrap(3, model.split.map(r => pieceLabel(g, { x0: r.x, y0: r.y, w: r.w, h: r.h, area: r.w * r.h, rectangle: true }, 'area')).join(''));
          }
        } else if (model.method === 'subtract' && step >= 1) {
          const miss = [...missingCells()].map(parse);
          out += wrap(1, `<defs><pattern id="ag-h-${id}" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">`
            + `<rect width="9" height="9" fill="${RED}" opacity=".35"/><path d="M0 0V9" stroke="${INK}" stroke-width="1.6" opacity=".5"/></pattern></defs>`
            + `<path d="${cellPath(miss, g)}" fill="url(#ag-h-${id})"/>`
            + `<rect x="${g.X(model.complete.x)}" y="${g.Y(model.complete.y)}" width="${model.complete.w * g.cell}" height="${model.complete.h * g.cell}" `
            + `fill="none" stroke="${ACCENT}" stroke-width="2.5" stroke-dasharray="7 5"/>`);
        }
      } else if (model.play === 'paint') {
        const mine = [...painted].map(parse);
        let preview = '';
        if (drag?.kind === 'paint') {
          const [a, b] = drag.box;
          preview = `<rect x="${g.X(a.x)}" y="${g.Y(a.y)}" width="${(b.x - a.x + 1) * g.cell}" height="${(b.y - a.y + 1) * g.cell}" `
            + `fill="${drag.erase ? 'none' : GREEN}" fill-opacity=".55" stroke="${ACCENT}" stroke-width="2.5" stroke-dasharray="5 4"/>`;
        }
        out += `<path d="${cellPath(mine, g)}" fill="${GREEN}" opacity=".95"/>${preview}`;
      } else if (model.play === 'cut') {
        const regions = regionsFromCuts();
        regions.forEach((r, i) => { out += `<path d="${cellPath(r.cells, g)}" fill="${PALETTE[i % PALETTE.length]}" opacity="${regions.length > 1 ? .9 : 0}"/>`; });
        if (regions.length > 1) out += regions.map(r => pieceLabel(g, r, model.labels)).join('');
        let lines = '';
        for (const s of hcuts) { const [x, y] = parse(s); lines += `M${g.X(x)} ${g.Y(y)}h${g.cell}`; }
        for (const s of vcuts) { const [x, y] = parse(s); lines += `M${g.X(x)} ${g.Y(y)}v${g.cell}`; }
        out += `<path d="${lines}" stroke="${ACCENT}" stroke-width="3.5" stroke-linecap="round" fill="none"/>`;
        if (drag?.kind === 'cut' && drag.b) {
          out += `<path d="M${g.X(drag.a.x)} ${g.Y(drag.a.y)}L${g.X(drag.b.x)} ${g.Y(drag.b.y)}" stroke="${ACCENT}" stroke-width="3" stroke-dasharray="3 6" stroke-linecap="round"/>`;
        }
      } else if (model.play === 'slider') {
        const left = fig.filter(c => c[0] < cut);
        const right = fig.filter(c => c[0] >= cut);
        out += `<path d="${cellPath(left, g)}" fill="${GREEN}" opacity=".9"/><path d="${cellPath(right, g)}" fill="${STEEL}" opacity=".9"/>`;
        const lx = g.X(cut);
        out += `<path d="M${lx} ${g.y0 - 8}V${g.y0 + g.gridH + 8}" stroke="${ACCENT}" stroke-width="3.5" stroke-dasharray="7 5" stroke-linecap="round"/>`;
        const ty = g.y0 + g.gridH + 30 + reserved() + 24;
        const a = g.X(model.bx0);
        const b = g.X(model.bx1);
        out += `<path d="M${a} ${ty}H${b}" stroke="var(--school-line)" stroke-width="7" stroke-linecap="round" opacity=".45"/>`
          + `<circle cx="${lx}" cy="${ty}" r="15" fill="${ACCENT}" stroke="var(--school-surface)" stroke-width="3"/>`
          + (kbd && document.activeElement === svg ? `<circle cx="${lx}" cy="${ty}" r="21" fill="none" stroke="${ACCENT}" stroke-width="2" stroke-dasharray="3 3"/>` : '');
      }

      if (showGrid) {
        const seen = new Set();
        let lines = '';
        for (const [x, y] of fig) {
          for (const [k, seg] of [[`h${x},${y}`, `M${g.X(x)} ${g.Y(y)}h${g.cell}`], [`h${x},${y + 1}`, `M${g.X(x)} ${g.Y(y + 1)}h${g.cell}`],
            [`v${x},${y}`, `M${g.X(x)} ${g.Y(y)}v${g.cell}`], [`v${x + 1},${y}`, `M${g.X(x + 1)} ${g.Y(y)}v${g.cell}`]]) {
            if (!seen.has(k)) { seen.add(k); lines += seg; }
          }
        }
        out += `<path d="${lines}" stroke="var(--school-line)" stroke-width="1" opacity=".5" fill="none"/>`;
      }

      // Split lines between pieces (step 1) are drawn over the tiles.
      if (mode === 'show' && model.method === 'split' && step >= 1) {
        const owner = new Map();
        model.split.forEach((r, i) => cellsOf(r).forEach(([x, y]) => owner.set(key(x, y), i)));
        let lines = '';
        for (const [x, y] of fig) {
          const o = owner.get(key(x, y));
          if (owner.has(key(x + 1, y)) && owner.get(key(x + 1, y)) !== o) lines += `M${g.X(x + 1)} ${g.Y(y)}v${g.cell}`;
          if (owner.has(key(x, y + 1)) && owner.get(key(x, y + 1)) !== o) lines += `M${g.X(x)} ${g.Y(y + 1)}h${g.cell}`;
        }
        out += wrap(1, `<path d="${lines}" stroke="${ACCENT}" stroke-width="3.5" stroke-dasharray="7 5" stroke-linecap="round" fill="none"/>`);
      }

      // Outline and side lengths.
      const all = runs(model.figure);
      let outline = '';
      let labels = '';
      const size = g.cell < 16 ? 11 : 14;
      // A run gets its number only when no letter is written on it.
      const lettered = r => model.sideLabels.some(s => r.kind === 'h'
        ? s.a[1] === s.b[1] && s.a[1] === r.line && Math.min(s.a[0], s.b[0]) < r.to && Math.max(s.a[0], s.b[0]) > r.from
        : s.a[0] === s.b[0] && s.a[0] === r.line && Math.min(s.a[1], s.b[1]) < r.to && Math.max(s.a[1], s.b[1]) > r.from);
      for (const r of all) {
        if (r.kind === 'h') {
          outline += `M${g.X(r.from)} ${g.Y(r.line)}H${g.X(r.to)}`;
          if (lettered(r)) continue;
          labels += text((g.X(r.from) + g.X(r.to)) / 2, g.Y(r.line) + r.out * 13, String(r.to - r.from), `text-anchor="middle" font-size="${size}" font-weight="700" fill="${INK}"`);
        } else {
          outline += `M${g.X(r.line)} ${g.Y(r.from)}V${g.Y(r.to)}`;
          if (lettered(r)) continue;
          labels += text(g.X(r.line) + r.out * 11, (g.Y(r.from) + g.Y(r.to)) / 2, String(r.to - r.from),
            `text-anchor="${r.out < 0 ? 'end' : 'start'}" font-size="${size}" font-weight="700" fill="${INK}"`);
        }
      }
      out += `<path d="${outline}" stroke="${INK}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`;
      if (model.sides === 'all') out += labels;
      out += sideLetters(g, all);

      // Equation lines under the picture (show only).
      if (mode === 'show') {
        const lines = equationLines();
        lines.forEach((line, i) => {
          const w = line.length * 9.5 + 30;
          const y = g.y0 + g.gridH + 38 + i * 26;
          out += wrap(step, `<rect x="${g.W / 2 - w / 2}" y="${y - 12}" width="${w}" height="24" rx="12" fill="var(--school-rule-bg, var(--school-note-bg))"/>`
            + text(g.W / 2, y, line, `text-anchor="middle" font-size="15" font-weight="700" fill="${INK}"`));
        });
      }

      // Keyboard cursor.
      if (interactive && kbd && document.activeElement === svg) {
        if (model.play === 'paint') {
          out += `<rect x="${g.X(cursor.x)}" y="${g.Y(cursor.y)}" width="${g.cell}" height="${g.cell}" fill="none" stroke="${ACCENT}" stroke-width="3"/>`;
        } else if (model.play === 'cut') {
          out += `<circle cx="${g.X(cursor.x)}" cy="${g.Y(cursor.y)}" r="7" fill="${pen ? ACCENT : 'var(--school-surface)'}" stroke="${ACCENT}" stroke-width="3"/>`;
        }
      }

      svg.setAttribute('viewBox', `0 0 ${g.W} ${g.h}`);
      svg.setAttribute('width', g.W);
      svg.setAttribute('height', g.h);
      svg.innerHTML = out;
      fresh = -1;
      svg.setAttribute('aria-label', description());
      refreshReadout();
    }
    const y2step = (y, first) => (y === first ? 1 : 2);

    function description() {
      if (model.pieces) {
        const what = `A floor cut into ${model.pieces.length} pieces${model.target ? ' and a dashed outline' : ''}.`;
        if (mode === 'show') return `${what} ${model.title}`.trim();
        return `${what} Space or Enter picks the next piece, the arrow keys move it one tile. You can also drag a piece. ${model.title}`.trim();
      }
      if (mode === 'show') return `Floor made of square tiles. ${model.title}`.trim();
      const how = {
        paint: 'Use the arrow keys to move between tiles, and Space to paint or clear a tile. You can also drag across tiles.',
        cut: 'Use the arrow keys to move between grid corners. Space starts and stops drawing a cut, Backspace removes the last cut. You can also drag along a grid line.',
        slider: 'Move the cut with the Left and Right arrow keys, Home and End. You can also drag.'
      }[model.play];
      return `Floor made of square tiles. ${how} ${model.title}`.trim();
    }

    function refreshReadout() {
      let line = '';
      if (model.pieces) {
        if (interactive) {
          const c = coverage();
          const total = mode === 'explore' && model.readout ? `Tiles: ${model.figure.size}. ` : '';
          line = total + (c.full ? 'The dashed outline is filled.' : c.overlap.size ? 'Two pieces lie on top of each other.'
            : model.target ? 'Drag the pieces into the dashed outline.' : 'Drag a piece. It snaps to the grid.');
        }
        readout.textContent = line;
        return;
      }
      if (interactive && model.readout) {
        if (model.play === 'paint') line = mode === 'explore' ? `Painted: ${painted.size}` : '';
        if (model.play === 'slider') {
          const left = [...model.figure].filter(s => parse(s)[0] < cut).length;
          line = mode === 'explore' ? `Left ${left} + Right ${model.figure.size - left} = ${model.figure.size}` : `Left part: ${left}`;
        }
        if (model.play === 'cut') {
          const regions = regionsFromCuts();
          line = regions.length === 1 ? `1 piece: ${regions[0].area}`
            : `${regions.length} pieces: ${regions.map(r => r.area).join(' + ')} = ${model.figure.size}`;
        }
      }
      if (interactive && model.play === 'cut') {
        const regions = regionsFromCuts();
        const hint = regions.length === 1 ? 'Draw a line along the grid to cut the floor.'
          : regions.every(r => r.rectangle) ? 'Every piece is a rectangle.' : 'One piece is not a rectangle yet.';
        line = line ? `${line} · ${hint}` : hint;
      }
      readout.textContent = line;
    }

    function drawBar() {
      bar.replaceChildren();
      const add = (label, action, aria) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.dataset.action = action;
        b.setAttribute('aria-label', aria);
        bar.append(b);
      };
      if (model.play === 'move') {
        add('Next piece', 'next', 'Pick the next piece');
        add('←', 'mleft', 'Move the piece one tile left');
        add('↑', 'mup', 'Move the piece one tile up');
        add('↓', 'mdown', 'Move the piece one tile down');
        add('→', 'mright', 'Move the piece one tile right');
        add('Start again', 'mreset', 'Put all pieces back');
        return;
      }
      if (model.play === 'paint') add('Clear', 'clear', 'Clear all painted tiles');
      if (model.play === 'cut') { add('Undo', 'undo', 'Undo the last cut'); add('Start again', 'clear', 'Remove all cuts'); }
      if (model.play === 'slider') {
        add('← left', 'left', 'Move the cut one step left');
        add('right →', 'right', 'Move the cut one step right');
      }
    }

    const snapshot = () => JSON.stringify([[...hcuts], [...vcuts]]);
    function changed(message) {
      draw();
      if (message) status.textContent = message;
      onEvent('changed', getState());
    }

    function getState() {
      // move: tiles of the dashed outline covered by pieces (each tile once); without an outline, all tiles.
      if (model.play === 'move') return { type: 'int', value: String(model.target ? coverage().covered : model.figure.size) };
      if (model.play === 'paint') return { type: 'int', value: String(painted.size) };
      if (model.play === 'slider') return { type: 'int', value: String(cut - model.bx0) };
      return { type: 'int', value: String(regionsFromCuts().length) };
    }

    function pointer(event) {
      const box = svg.getBoundingClientRect();
      const g = geometry();
      const k = g.W / box.width;
      const px = (event.clientX - box.left) * k;
      const py = (event.clientY - box.top) * k;
      return { g, fx: (px - g.x0) / g.cell + model.bx0, fy: (py - g.y0) / g.cell + model.by0 };
    }
    const clampCell = (v, lo, hi) => Math.max(lo, Math.min(hi - 1, Math.floor(v)));

    function addCuts(a, b, remove = false) {
      const list = [];
      if (a.y === b.y) for (let x = Math.min(a.x, b.x); x < Math.max(a.x, b.x); x++) list.push(['h', x, a.y]);
      else for (let y = Math.min(a.y, b.y); y < Math.max(a.y, b.y); y++) list.push(['v', a.x, y]);
      const ok = list.filter(([t, x, y]) => t === 'h' ? model.figure.has(key(x, y - 1)) && model.figure.has(key(x, y))
        : model.figure.has(key(x - 1, y)) && model.figure.has(key(x, y)));
      if (!ok.length) return false;
      const sets = { h: hcuts, v: vcuts };
      const every = ok.every(([t, x, y]) => sets[t].has(key(x, y)));
      undo.push(snapshot());
      for (const [t, x, y] of ok) {
        if (remove || every) sets[t].delete(key(x, y));
        else sets[t].add(key(x, y));
      }
      return true;
    }

    function toggleCell(x, y, force) {
      const k = key(x, y);
      if (!model.figure.has(k)) return false;
      const on = force ?? !painted.has(k);
      if (on === painted.has(k)) return false;
      on ? painted.add(k) : painted.delete(k);
      return true;
    }

    function setCut(value, message) {
      const next = Math.max(model.bx0, Math.min(model.bx1, value));
      if (next === cut) return false;
      cut = next;
      changed(message);
      return true;
    }

    if (interactive) {
      svg.setAttribute('tabindex', '0');
      svg.setAttribute('role', 'application');
      svg.addEventListener('pointerdown', event => {
        if (drag) return;
        event.preventDefault();
        kbd = false;
        svg.focus({ preventScroll: true });
        const { fx, fy } = pointer(event);
        if (model.play === 'move') {
          const hit = event.target.closest?.('[data-p]');
          if (!hit) return;
          const i = Number(hit.dataset.p);
          cancelAnimationFrame(slide);
          drawnPlaces = places.map(p => [...p]);
          chosen = i;
          drag = { kind: 'move', id: event.pointerId, piece: i, from: [fx, fy], base: [...places[i]], back: [...places[i]] };
          svg.setPointerCapture(event.pointerId);
          draw();
          return;
        }
        if (model.play === 'slider') {
          drag = { kind: 'slider', id: event.pointerId };
          svg.setPointerCapture(event.pointerId);
          setCut(Math.round(fx), `Cut moved.`);
          return;
        }
        if (model.play === 'paint') {
          const x = clampCell(fx, model.bx0, model.bx1);
          const y = clampCell(fy, model.by0, model.by1);
          if (!model.figure.has(key(x, y))) return;
          drag = { kind: 'paint', id: event.pointerId, from: { x, y }, erase: painted.has(key(x, y)), box: [{ x, y }, { x, y }] };
          svg.setPointerCapture(event.pointerId);
          draw();
          return;
        }
        const a = { x: Math.max(model.bx0, Math.min(model.bx1, Math.round(fx))), y: Math.max(model.by0, Math.min(model.by1, Math.round(fy))) };
        drag = { kind: 'cut', id: event.pointerId, a, b: a, tap: { fx, fy } };
        svg.setPointerCapture(event.pointerId);
      }, opt);
      svg.addEventListener('pointermove', event => {
        if (!drag || event.pointerId !== drag.id) return;
        const { fx, fy } = pointer(event);
        if (drag.kind === 'move') {
          drawnPlaces[drag.piece] = [drag.base[0] + fx - drag.from[0], drag.base[1] + fy - drag.from[1]];
          draw();
          return;
        }
        if (drag.kind === 'slider') { setCut(Math.round(fx), 'Cut moved.'); return; }
        if (drag.kind === 'paint') {
          const x = clampCell(fx, model.bx0, model.bx1);
          const y = clampCell(fy, model.by0, model.by1);
          drag.box = [{ x: Math.min(drag.from.x, x), y: Math.min(drag.from.y, y) }, { x: Math.max(drag.from.x, x), y: Math.max(drag.from.y, y) }];
          draw();
          return;
        }
        const px = Math.max(model.bx0, Math.min(model.bx1, Math.round(fx)));
        const py = Math.max(model.by0, Math.min(model.by1, Math.round(fy)));
        const alongX = Math.abs(px - drag.a.x) >= Math.abs(py - drag.a.y);
        drag.b = alongX ? { x: px, y: drag.a.y } : { x: drag.a.x, y: py };
        draw();
      }, opt);
      const finish = event => {
        if (!drag || event.pointerId !== drag.id) return;
        const done = drag;
        drag = null;
        if (done.kind === 'move') {
          // Drop on the nearest tile. On top of another piece the piece slides back.
          const i = done.piece;
          const [dx, dy] = drawnPlaces[i];
          const moved = event.type === 'pointerup' && placePiece(i, [Math.round(dx), Math.round(dy)]);
          if (moved && coverage().overlap.has(i)) {
            places[i] = done.back;
            slideTo(places, () => { status.textContent = 'There is another piece there. The piece went back.'; });
            return;
          }
          slideTo(places, () => { if (moved) changed(moveMessage()); });
          return;
        }
        if (done.kind === 'paint' && event.type === 'pointerup') {
          const [a, b] = done.box;
          let any = false;
          for (let y = a.y; y <= b.y; y++) for (let x = a.x; x <= b.x; x++) any = toggleCell(x, y, !done.erase) || any;
          if (any) changed(`${done.erase ? 'Cleared' : 'Painted'}.`); else draw();
        } else if (done.kind === 'cut' && event.type === 'pointerup') {
          let did = false;
          if (done.a.x === done.b.x && done.a.y === done.b.y) {
            // A tap: switch the nearest grid edge.
            const { fx, fy } = done.tap;
            const nearX = Math.abs(fx - Math.round(fx));
            const nearY = Math.abs(fy - Math.round(fy));
            did = nearX < nearY ? addCuts({ x: Math.round(fx), y: Math.floor(fy) }, { x: Math.round(fx), y: Math.floor(fy) + 1 })
              : addCuts({ x: Math.floor(fx), y: Math.round(fy) }, { x: Math.floor(fx) + 1, y: Math.round(fy) });
          } else did = addCuts(done.a, done.b);
          if (did) changed('Cut changed.'); else draw();
        } else draw();
      };
      svg.addEventListener('pointerup', finish, opt);
      svg.addEventListener('pointercancel', finish, opt);
      svg.addEventListener('blur', () => draw(), opt);
      svg.addEventListener('focus', () => { if (kbd) draw(); }, opt);

      svg.addEventListener('keydown', event => {
        const dir = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }[event.key];
        if (model.play === 'move') {
          if (dir) {
            event.preventDefault();
            kbd = true;
            nudgePiece(dir);
          } else if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault();
            kbd = true;
            chosen = (chosen + 1) % model.pieces.length;
            draw();
            status.textContent = `Piece ${chosen + 1} of ${model.pieces.length}.`;
          }
          return;
        }
        if (model.play === 'slider') {
          if (!dir && event.key !== 'Home' && event.key !== 'End') return;
          event.preventDefault();
          kbd = true;
          if (event.key === 'Home') setCut(model.bx0, 'Cut at the left end.');
          else if (event.key === 'End') setCut(model.bx1, 'Cut at the right end.');
          else if (dir[0]) setCut(cut + dir[0], dir[0] > 0 ? 'Cut moved right.' : 'Cut moved left.') || (status.textContent = 'The cut cannot go further.');
          return;
        }
        if (model.play === 'paint') {
          if (dir) {
            event.preventDefault();
            kbd = true;
            cursor = { x: Math.max(model.bx0, Math.min(model.bx1 - 1, cursor.x + dir[0])), y: Math.max(model.by0, Math.min(model.by1 - 1, cursor.y + dir[1])) };
            draw();
            const on = model.figure.has(key(cursor.x, cursor.y));
            status.textContent = on ? `Row ${cursor.y - model.by0 + 1}, tile ${cursor.x - model.bx0 + 1}. ${painted.has(key(cursor.x, cursor.y)) ? 'Painted.' : 'Not painted.'}`
              : 'Outside the floor.';
          } else if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault();
            kbd = true;
            if (toggleCell(cursor.x, cursor.y)) changed(painted.has(key(cursor.x, cursor.y)) ? 'Painted.' : 'Cleared.');
            else status.textContent = 'Outside the floor.';
          }
          return;
        }
        // cut
        if (dir) {
          event.preventDefault();
          kbd = true;
          const to = { x: Math.max(model.bx0, Math.min(model.bx1, cursor.x + dir[0])), y: Math.max(model.by0, Math.min(model.by1, cursor.y + dir[1])) };
          if (to.x === cursor.x && to.y === cursor.y) { status.textContent = 'This is the edge of the page.'; return; }
          const from = cursor;
          cursor = to;
          if (pen && addCutOnce(from, to)) changed('Cut drawn.'); else { draw(); status.textContent = pen ? 'No cut here: it must go between two tiles.' : 'Moved.'; }
        } else if (event.key === ' ' || event.key === 'Enter') {
          event.preventDefault();
          kbd = true;
          pen = !pen;
          draw();
          status.textContent = pen ? 'Pen down. Arrow keys draw a cut.' : 'Pen up.';
        } else if (event.key === 'Backspace' || event.key === 'Delete') {
          event.preventDefault();
          undoLast();
        } else if (event.key === 'Escape') { pen = false; draw(); }
      }, opt);

      bar.addEventListener('click', event => {
        const b = event.target.closest('button');
        if (!b) return;
        const a = b.dataset.action;
        if (model.play === 'move') {
          if (a === 'next') { chosen = (chosen + 1) % model.pieces.length; kbd = true; svg.focus({ preventScroll: true }); draw(); status.textContent = `Piece ${chosen + 1} of ${model.pieces.length}.`; }
          if (a === 'mreset') { places = model.pieces.map(q => [...q.at]); slideTo(places, () => changed('All pieces are back.')); }
          const d = { mleft: [-1, 0], mright: [1, 0], mup: [0, -1], mdown: [0, 1] }[a];
          if (d) { kbd = true; nudgePiece(d); }
          return;
        }
        if (a === 'clear') {
          if (model.play === 'paint') { if (painted.size) { painted = new Set(); changed('Cleared.'); } }
          else if (hcuts.size || vcuts.size) { undo.push(snapshot()); hcuts = new Set(); vcuts = new Set(); changed('All cuts removed.'); }
        } else if (a === 'undo') undoLast();
        else if (a === 'left') setCut(cut - 1, 'Cut moved left.');
        else if (a === 'right') setCut(cut + 1, 'Cut moved right.');
      }, opt);
    }

    // Keys and buttons: one tile. Pieces may pass over each other on the way; the outline shows when they overlap.
    function nudgePiece(d) {
      const i = chosen;
      if (!placePiece(i, [places[i][0] + d[0], places[i][1] + d[1]])) { status.textContent = 'This is the edge of the page.'; return; }
      slideTo(places, () => changed(moveMessage()));
    }

    // One unit step of the pen: never removes a cut, only adds.
    function addCutOnce(from, to) {
      const horizontal = from.y === to.y;
      const x = Math.min(from.x, to.x);
      const y = Math.min(from.y, to.y);
      const ok = horizontal ? model.figure.has(key(x, y - 1)) && model.figure.has(key(x, y))
        : model.figure.has(key(x - 1, y)) && model.figure.has(key(x, y));
      const set = horizontal ? hcuts : vcuts;
      if (!ok || set.has(key(x, y))) return false;
      undo.push(snapshot());
      set.add(key(x, y));
      return true;
    }
    function undoLast() {
      const last = undo.pop();
      if (!last) { status.textContent = 'Nothing to undo.'; return; }
      const [h, v] = JSON.parse(last);
      hcuts = new Set(h);
      vcuts = new Set(v);
      changed('Last cut removed.');
    }

    function reset() {
      painted = new Set(); hcuts = new Set(); vcuts = new Set(); undo = []; drag = null; pen = false;
      cancelAnimationFrame(slide);
      places = model.pieces ? model.pieces.map(q => [...q.at]) : [];
      drawnPlaces = places.map(p => [...p]);
      chosen = 0;
      cut = model.bx0;
      cursor = { x: model.figBox.bx0, y: model.figBox.by0 };
      const first = [...model.figure].map(parse).sort((a, b) => a[1] - b[1] || a[0] - b[0])[0];
      if (first) cursor = { x: first[0], y: first[1] };
      step = 0;
      fresh = -1;
    }

    el.append(root);
    reset();
    draw();
    if (interactive) drawBar();
    let width = el.clientWidth;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (el.clientWidth !== width) { width = el.clientWidth; draw(); }
    });
    observer?.observe(el);
    onEvent('ready', { step, steps: model.steps });

    return {
      setParams(next) {
        if (destroyed) return;
        model = normalize(next, mode);
        status.textContent = '';
        reset();
        draw();
        if (interactive) drawBar();
        onEvent('ready', { step, steps: model.steps });
      },
      setStep(n) {
        if (destroyed || mode !== 'show' || !Number.isFinite(n)) return;
        const target = Math.max(0, Math.min(Math.trunc(n), model.steps - 1));
        fresh = target > step ? target : -1;
        step = target;
        root.classList.toggle('ag-still', still());
        if (model.pieces) {
          places = model.pieces.map(q => [...(step >= 1 && q.to ? q.to : q.at)]);
          if (step === 0) { cancelAnimationFrame(slide); drawnPlaces = places.map(p => [...p]); draw(); } else slideTo(places);
          onEvent('step', { step, steps: model.steps });
          return;
        }
        draw();
        onEvent('step', { step, steps: model.steps });
      },
      getState,
      destroy() {
        destroyed = true;
        cancelAnimationFrame(slide);
        controller.abort();
        observer?.disconnect();
        root.remove();
      }
    };
  }
};
