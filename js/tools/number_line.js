// Number line (CONTRACTS.md section 6, description in number_line.md).
// The picture is drawn 1:1 in CSS pixels, so the distance between two stops stays usable on a phone.
const SVG = 'http://www.w3.org/2000/svg';
const SCENES = ['line', 'tree', 'road', 'elevator', 'thermometer'];
let uid = 0;

const round = v => Math.round(v * 10000) / 10000 || 0;
const plain = v => String(round(v));                       // ASCII minus: this goes to the answer check
const shown = v => plain(v).replace('-', '−');        // typographic minus: this goes on the screen
const near = (a, b) => Math.abs(a - b) < 1e-6;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const icon = (name, fallback) => `var(--school-icon-${name}, var(${fallback}))`;
const INK = icon('line', '--school-ink');
const WOOD = icon('wood', '--school-note-bg');
const BROWN = icon('brown', '--school-note-bg');
const RED = icon('red', '--school-transfer');
const GREEN = icon('green', '--school-ok-bg');
const ORANGE = icon('orange', '--school-transfer-bg');
const YELLOW = icon('yellow', '--school-note-bg');
const STEEL = icon('steel', '--school-active');
const SLATE = icon('slate', '--school-line');
const PAINT = `stroke="${INK}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"`;

function normalize(params, mode) {
  if (!params || typeof params !== 'object') throw new TypeError('Pass an object with orientation, scene and range.');
  const vertical = params.orientation === 'vertical';
  const scene = params.scene ?? 'line';
  if (!SCENES.includes(scene)) throw new TypeError('scene must be line, tree, road, elevator or thermometer.');
  const [min, max] = (params.range ?? []).map(Number);
  if (!(min < max)) throw new TypeError('range needs two numbers, [min, max].');
  const tick = Number(params.tick ?? 1);
  const snap = Number(params.snap ?? tick);
  if (!(tick > 0 && snap > 0)) throw new TypeError('tick and snap must be positive.');
  const labels = ['direction', 'signed', 'blank'].includes(params.labels) ? params.labels : 'signed';
  const answer = mode === 'answer' ? params.answer_params ?? {} : {};
  const control = (answer.control ?? params.control) === 'slider' ? 'slider' : 'drag';
  const tickLabels = mode === 'answer' && labels === 'signed' ? answer.tick_labels ?? params.tick_labels ?? null : null;
  const clamp = v => Math.min(max, Math.max(min, v));
  // Two handles: the student shades a segment of the line (see number_line.md, "Segment with two handles").
  const pairOf = v => {
    if (!Array.isArray(v) || v.length !== 2) throw new TypeError('segment and its moves need two numbers, [from, to].');
    const [a, b] = v.map(n => clamp(Number(n)));
    if (!Number.isFinite(a) || !Number.isFinite(b)) throw new TypeError('segment needs two numbers, [from, to].');
    return [Math.min(a, b), Math.max(a, b)];
  };
  const segment = params.segment == null ? null : pairOf(params.segment);
  const ends = [0, 1].map(i => (params.ends ?? [])[i] === 'open' ? 'open' : 'closed');
  return {
    segment, ends,
    ask: ['integers', 'ends', 'count'].includes(params.ask) ? params.ask : 'integers',
    vertical, scene, min, max, tick, snap, labels, control, tickLabels,
    start: clamp(Number(params.start ?? 0)),
    point: params.point == null ? '' : String(params.point),
    marks: (params.marks ?? []).map(m => ({ at: Number(m.at), label: String(m.label ?? '') })),
    moves: (params.moves ?? []).map(v => segment ? pairOf(v) : clamp(Number(v)))
  };
}

export default {
  id: 'number_line',

  mount(el, params, api) {
    const { mode, onEvent = () => {} } = api;
    if (!['show', 'explore', 'answer'].includes(mode)) throw new TypeError('Choose a tool mode.');
    const interactive = mode !== 'show';
    const id = ++uid;
    let model = normalize(params, mode);
    let value = model.start;
    let drawn = value;      // where the thing is painted; differs from value only during a show animation
    let seg = model.segment ? [...model.segment] : null;   // two handles: seg[0] is always the lower end
    let drawnSeg = seg ? [...seg] : null;
    let step = 0;
    let frame = 0;
    let dragging = null;
    let destroyed = false;
    const controller = new AbortController();
    const opt = { signal: controller.signal };

    const root = document.createElement('section');
    root.className = `nl-${id}`;
    root.style.cssText = 'color:var(--school-ink);font:1rem var(--school-font);min-width:0;position:relative';
    const style = document.createElement('style');
    style.textContent = `
      .nl-${id} svg { display:block; margin:0 auto; max-width:100%; font-family:var(--school-font); user-select:none; }
      .nl-${id} .nl-control { cursor:grab; touch-action:none; outline:none; }
      .nl-${id} .nl-control:focus-visible .nl-focus { stroke:var(--school-accent); stroke-width:3; }
      .nl-${id} .nl-bar { display:flex; justify-content:center; gap:8px; margin-top:8px; }
      .nl-${id} button { font:inherit; color:inherit; background:var(--school-surface); border:1px solid var(--school-line);
        border-radius:10px; min-width:72px; min-height:44px; cursor:pointer; }
      .nl-${id} button:disabled { opacity:.55; cursor:default; }
      .nl-${id} .nl-vh { position:absolute; width:1px; height:1px; overflow:hidden; clip:rect(0 0 0 0); white-space:nowrap; }`;
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('role', 'group');
    const status = document.createElement('p');
    status.className = 'nl-vh';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    const bar = document.createElement('div');
    bar.className = 'nl-bar';
    root.append(style, svg, status);
    if (interactive) root.append(bar);

    const words = () => model.vertical ? { up: 'up', down: 'down' } : { up: 'right', down: 'left' };

    // Whole numbers inside the shaded part; an open end is not included.
    function integersIn(lo, hi) {
      const out = [];
      for (let k = Math.ceil(lo - 1e-6); k <= hi + 1e-6; k++) {
        if ((near(k, lo) && model.ends[0] === 'open') || (near(k, hi) && model.ends[1] === 'open')) continue;
        out.push(plain(k));
      }
      return out;
    }

    function stateValue(v = value) {
      if (seg) {
        const [lo, hi] = seg;
        if (model.ask === 'ends') return { type: 'choice', value: `${plain(lo)};${plain(hi)}` };
        if (model.ask === 'count') return { type: 'int', value: String(integersIn(lo, hi).length) };
        return { type: 'set', value: integersIn(lo, hi) };
      }
      if (model.labels === 'direction') {
        const w = words();
        return { type: 'choice', value: near(v, 0) ? 'start' : `${plain(Math.abs(v))} ${v > 0 ? w.up : w.down}` };
      }
      const whole = Number.isInteger(model.snap);
      return { type: whole ? 'int' : 'decimal', value: plain(v) };
    }

    // The words under the picture. In "answer" there are none: the student has to count.
    function readout(v) {
      if (mode === 'answer' || model.labels === 'blank') return '';
      if (seg) {
        const [lo, hi] = drawnSeg;
        if (near(lo, hi)) return model.ends.includes('open') ? 'Nothing is shaded' : `x = ${shown(lo)}`;
        const sign = i => (model.ends[i] === 'open' ? '<' : '≤');
        return `${shown(lo)} ${sign(0)} x ${sign(1)} ${shown(hi)}`;
      }
      if (model.labels === 'direction') return stateValue(v).value;
      return shown(v) + (model.scene === 'thermometer' ? '°C' : '');
    }

    // All stops are whole multiples of snap, so 0.1 steps never drift.
    function toStop(v) {
      const low = Math.ceil(model.min / model.snap - 1e-6);
      const high = Math.floor(model.max / model.snap + 1e-6);
      return round(Math.min(high, Math.max(low, Math.round(v / model.snap))) * model.snap);
    }

    function geometry() {
      const box = Math.round(el.clientWidth || 600);
      if (model.vertical) {
        const w = Math.max(240, Math.min(box, 420));
        const h = 440;
        const pad = 30;
        const bottom = h - pad - (model.scene === 'thermometer' ? 22 : 0);
        const length = bottom - pad;
        const axis = Math.round(w * 0.4);
        return {
          w, h: h + 24, axis, length, from: pad, to: bottom, track: w - 28,
          at: v => bottom - (v - model.min) / (model.max - model.min) * length,
          back: y => model.min + (bottom - y) / length * (model.max - model.min)
        };
      }
      const w = Math.max(280, Math.min(box, 760));
      const pad = 16;
      const length = w - 2 * pad;
      const axis = 96;
      const h = model.control === 'slider' && interactive ? 250 : 206;
      return {
        w, h, axis, length, from: pad, to: w - pad, track: 222,
        at: v => pad + (v - model.min) / (model.max - model.min) * length,
        back: x => model.min + (x - pad) / length * (model.max - model.min)
      };
    }

    // [x, y] of a value on the axis, `side` pixels away from it (+: below a horizontal axis, right of a vertical one).
    const xy = (g, v, side = 0) => model.vertical ? [g.axis + side, g.at(v)] : [g.at(v), g.axis + side];
    const line = (a, b, attrs) => `<path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" ${attrs}/>`;
    const text = (x, y, content, attrs = '') =>
      `<text x="${x}" y="${y}" dominant-baseline="central" ${attrs}>${esc(content)}</text>`;

    function background(g) {
      const s = model.scene;
      if (s === 'road') {
        return `<rect x="${g.from - 8}" y="${g.axis - 9}" width="${g.length + 16}" height="18" rx="6" fill="${SLATE}" opacity="0.45"/>`;
      }
      if (s === 'tree') {
        return `<rect x="${g.axis - 22}" y="${g.from - 6}" width="44" height="${g.length + 24}" rx="14" fill="${BROWN}" opacity="0.75"/>`
          + [[-24, 4, 22], [6, -4, 24], [32, 8, 18]].map(([dx, dy, r]) =>
            `<circle cx="${g.axis + dx}" cy="${g.from + dy}" r="${r}" fill="${GREEN}" opacity="0.8"/>`).join('')
          + `<ellipse cx="${g.axis}" cy="${g.at(0)}" rx="13" ry="17" fill="${INK}" opacity="0.55"/>`;
      }
      if (s === 'elevator') {
        return `<rect x="${g.axis - 4}" y="${g.from - 20}" width="60" height="${g.length + 40}" rx="8" fill="${STEEL}" opacity="0.45"/>`;
      }
      if (s === 'thermometer') {
        const bulb = g.to + 24;
        return `<rect x="${g.axis - 10}" y="${g.from - 14}" width="20" height="${bulb - g.from + 14}" rx="10" fill="var(--school-surface)" ${PAINT}/>`
          + `<circle cx="${g.axis}" cy="${bulb}" r="18" fill="${RED}" ${PAINT}/>`
          + `<rect x="${g.axis - 5}" y="${g.at(drawn)}" width="10" height="${bulb - g.at(drawn)}" fill="${RED}"/>`;
      }
      return '';
    }

    function scale(g) {
      let out = line(xy(g, model.min), xy(g, model.max), `stroke="${INK}" stroke-width="2" stroke-linecap="round"`);
      if (model.labels !== 'direction') {
        const [x, y] = xy(g, model.max);
        const tip = model.vertical ? `M${x - 6} ${y - 4}L${x} ${y - 16}L${x + 6} ${y - 4}Z`
          : `M${x + 3} ${y - 6}L${x + 15} ${y}L${x + 3} ${y + 6}Z`;
        out += `<path d="${tip}" fill="${INK}"/>`;
      }
      const longGap = g.length * model.tick / (model.max - model.min);
      const need = model.vertical ? 18 : 24;
      const every = [1, 2, 5, 10, 20].find(n => n * longGap >= need) ?? 50;
      const stops = new Map();
      for (const unit of [model.snap, model.tick]) {
        for (let i = Math.ceil(model.min / unit - 1e-6); i * unit <= model.max + 1e-6; i++) {
          const v = round(i * unit);
          stops.set(v, (stops.get(v) ?? false) || unit === model.tick);
        }
      }
      for (const [v, long] of stops) {
        const half = long ? 8 : 4;
        out += line(xy(g, v, -half), xy(g, v, half), `stroke="${INK}" stroke-width="${long ? 1.8 : 1}"`);
        if (!long || model.labels === 'blank') continue;
        if (mode === 'answer' && model.labels === 'direction') continue;
        const n = Math.round(v / model.tick);
        const show = model.tickLabels ? model.tickLabels.some(t => near(Number(t), v)) : n % every === 0;
        if (!show) continue;
        const label = model.labels === 'direction' ? plain(Math.abs(v)) : shown(v);
        const [x, y] = model.vertical ? xy(g, v, -30) : xy(g, v, 22);
        out += text(x, y, label, `text-anchor="${model.vertical ? 'end' : 'middle'}" font-size="12" fill="var(--school-ink)"`);
      }
      return out;
    }

    function marks(g) {
      let out = '';
      const rows = [-Infinity, -Infinity, -Infinity];
      for (const mark of [...model.marks].sort((a, b) => a.at - b.at)) {
        if (model.scene === 'road' && mark.label === 'Start') {
          out += `<rect x="${g.at(mark.at) - 7}" y="${g.axis + 1}" width="14" height="11" rx="3" fill="${ORANGE}" ${PAINT}/>`;
        } else if (model.scene === 'thermometer') {
          out += line(xy(g, mark.at, -18), xy(g, mark.at, 24), `stroke="${INK}" stroke-width="1.5" stroke-dasharray="4 3"`);
        } else {
          const [x, y] = xy(g, mark.at);
          out += `<circle cx="${x}" cy="${y}" r="4" fill="${INK}"/>`;
        }
        const attrs = 'font-size="13" font-weight="700" fill="var(--school-ink)"';
        if (model.vertical) {
          const x = g.axis + (model.scene === 'elevator' || model.scene === 'tree' ? 64 : 30);
          out += text(x, g.at(mark.at), mark.label, attrs);
        } else {
          const wide = mark.label.length * 8 + 8;
          const centre = Math.min(g.w - wide / 2, Math.max(wide / 2, g.at(mark.at)));
          let row = rows.findIndex(end => centre - wide / 2 > end);
          if (row < 0) row = 0;
          rows[row] = centre + wide / 2;
          if (row > 0 || Math.abs(centre - g.at(mark.at)) > 1) {
            out += line([g.at(mark.at), g.axis + 30], [centre, g.axis + 34 + row * 16], `stroke="${SLATE}" stroke-width="1"`);
          }
          out += text(centre, g.axis + 42 + row * 16, mark.label, `text-anchor="middle" ${attrs}`);
        }
      }
      return out;
    }

    // Two handles and the shaded part between them. Closed end: filled dot. Open end: hollow dot.
    function segmentLayer(g) {
      const [lo, hi] = drawnSeg;
      const a = xy(g, lo);
      const b = xy(g, hi);
      let out = line(a, b, `stroke="${GREEN}" stroke-width="14" stroke-linecap="round"`)
        + line(a, b, `stroke="var(--school-accent)" stroke-width="4" stroke-linecap="round"`);
      drawnSeg.forEach((v, i) => {
        const [x, y] = xy(g, v);
        const open = model.ends[i] === 'open';
        const dot = `<circle cx="${x}" cy="${y}" r="9" fill="${open ? 'var(--school-surface)' : 'var(--school-accent)'}" `
          + `stroke="${open ? 'var(--school-accent)' : 'var(--school-surface)'}" stroke-width="${open ? 3 : 2.5}"/>`;
        if (!interactive) { out += dot; return; }
        // A handle: the dot plus a grip above it (beside it on a vertical line), easy to catch with a finger.
        const [gx, gy] = model.vertical ? [x + 34, y] : [x, y - 34];
        const grip = line([x, y], [gx, gy], `stroke="var(--school-accent)" stroke-width="2.5"`)
          + `<rect x="${gx - 13}" y="${gy - 13}" width="26" height="26" rx="9" fill="var(--school-accent)" stroke="var(--school-surface)" stroke-width="2.5"/>`
          + (model.vertical ? '' : line([gx - 4, gy - 5], [gx - 4, gy + 5], `stroke="var(--school-surface)" stroke-width="2"`)
            + line([gx + 4, gy - 5], [gx + 4, gy + 5], `stroke="var(--school-surface)" stroke-width="2"`));
        const focus = `<circle class="nl-focus" cx="${(x + gx) / 2}" cy="${(y + gy) / 2}" r="30" fill="transparent" stroke="var(--school-accent)" stroke-opacity="0.45" stroke-dasharray="3 4"/>`;
        out += `<g class="nl-control" data-h="${i}">${grip}${dot}${focus}</g>`;
      });
      return out;
    }

    // The moving thing. Its middle (or the pointer under it) sits exactly on its value.
    function thing(g) {
      const s = model.scene;
      const [x, y] = xy(g, drawn);
      if (s === 'road') {
        return `<path d="M${x} ${y - 2}L${x - 6} ${y - 13}H${x + 6}Z" fill="var(--school-accent)"/>`
          + `<path d="M${x - 22} ${y - 20}v-9q0-3 4-4l6-1 6-10q1-2 4-2h10q3 0 5 3l5 9q5 1 5 6v8Z" fill="${RED}" ${PAINT}/>`
          + [-12, 12].map(d => `<circle cx="${x + d}" cy="${y - 19}" r="5.5" fill="${SLATE}" ${PAINT}/>`).join('');
      }
      if (s === 'tree') {
        return `<path d="M${x + 3} ${y}L${x + 15} ${y - 6}V${y + 6}Z" fill="var(--school-accent)"/>`
          + `<path d="M${x + 42} ${y + 12}q20 0 14-22q-3-10-13-8q10 6 5 14q-4 6-10 6Z" fill="${ORANGE}" ${PAINT}/>`
          + `<ellipse cx="${x + 30}" cy="${y + 4}" rx="13" ry="10" fill="${ORANGE}" ${PAINT}/>`
          + `<circle cx="${x + 22}" cy="${y - 8}" r="8" fill="${ORANGE}" ${PAINT}/>`
          + `<path d="M${x + 19} ${y - 15}l2-7 4 6Z" fill="${ORANGE}" ${PAINT}/><circle cx="${x + 20}" cy="${y - 9}" r="1.6" fill="${INK}"/>`;
      }
      if (s === 'elevator') {
        return `<path d="M${x + 2} ${y}L${x + 12} ${y - 6}V${y + 6}Z" fill="var(--school-accent)"/>`
          + `<rect x="${x + 12}" y="${y - 18}" width="36" height="36" rx="6" fill="${YELLOW}" ${PAINT}/>`
          + line([x + 30, y - 14], [x + 30, y + 14], `stroke="${INK}" stroke-width="1.2"`);
      }
      if (s === 'thermometer') {
        return line([x - 16, y], [x + 16, y], `stroke="${RED}" stroke-width="4" stroke-linecap="round"`);
      }
      return `<circle cx="${x}" cy="${y}" r="8" fill="var(--school-accent)" stroke="var(--school-surface)" stroke-width="2"/>`
        + (model.point ? text(model.vertical ? x + 18 : x, model.vertical ? y : y - 24, model.point,
          'text-anchor="middle" font-size="16" font-weight="700" fill="var(--school-accent)"') : '');
    }

    // The part the pointer and the keyboard hold: the thing itself, or a separate slider handle.
    function control(g) {
      let hit;
      let under = '';
      if (model.control === 'slider') {
        const a = model.vertical ? [g.track, g.from] : [g.from, g.track];
        const b = model.vertical ? [g.track, g.to] : [g.to, g.track];
        const [x, y] = model.vertical ? [g.track, g.at(drawn)] : [g.at(drawn), g.track];
        under = line(a, b, `stroke="${SLATE}" stroke-width="6" stroke-linecap="round" opacity="0.5"`);
        hit = (model.vertical ? `<rect x="${g.track - 22}" y="${g.from - 14}" width="44" height="${g.length + 28}" fill="transparent"/>`
          : `<rect x="${g.from - 14}" y="${g.track - 22}" width="${g.length + 28}" height="44" fill="transparent"/>`)
          + `<circle class="nl-focus" cx="${x}" cy="${y}" r="15" fill="var(--school-accent)" stroke="var(--school-surface)" stroke-width="3"/>`;
        return `${under}${thing(g)}<g class="nl-control">${hit}</g>`;
      }
      const [x, y] = xy(g, drawn);
      const centre = model.scene === 'road' ? [x, y - 24] : model.scene === 'tree' || model.scene === 'elevator' ? [x + 28, y] : [x, y];
      hit = `<circle class="nl-focus" cx="${centre[0]}" cy="${centre[1]}" r="28" fill="transparent" stroke="var(--school-accent)" stroke-opacity="0.45" stroke-dasharray="3 4"/>`;
      return `<g class="nl-control">${thing(g)}${hit}</g>`;
    }

    function describe() {
      if (seg) {
        const keys = model.vertical ? 'Up and Down arrows' : 'Left and Right arrows';
        const numbers = model.tickLabels ? ` Numbers shown: ${model.tickLabels.map(shown).join(', ')}.` : '';
        const marks_ = model.marks.length ? ` Marks: ${model.marks.map(m => m.label).join(', ')}.` : '';
        return `Two handles mark the ends of the shaded part of a ${model.vertical ? 'vertical' : 'horizontal'} number line. `
          + `There is a ${handleName(0)} handle and a ${handleName(1)} handle; Tab moves between them. Use ${keys}, Home and End.${numbers}${marks_}`;
      }
      const anchors = model.marks.map(m => m.label).filter(Boolean);
      const what = { tree: 'the squirrel', road: 'the car', elevator: 'the lift', thermometer: 'the top of the red column', line: `point ${model.point}`.trim() }[model.scene];
      const keys = model.vertical ? 'Up and Down arrows' : 'Left and Right arrows';
      const numbers = model.tickLabels ? ` Numbers shown: ${model.tickLabels.map(shown).join(', ')}.` : '';
      const start = anchors.length ? ` Marks: ${anchors.join(', ')}.` : '';
      return `Move ${what} on a ${model.vertical ? 'vertical' : 'horizontal'} scale. Use ${keys}, Home and End.${numbers}${start}`;
    }

    const handleName = i => (model.vertical ? ['bottom', 'top'] : ['left', 'right'])[i];

    function render() {
      if (destroyed) return;
      const focused = root.contains(document.activeElement) && document.activeElement.classList?.contains('nl-control');
      const focusedHandle = focused ? document.activeElement.dataset.h : undefined;
      const g = geometry();
      svg.setAttribute('viewBox', `0 0 ${g.w} ${g.h}`);
      svg.setAttribute('width', g.w);
      svg.setAttribute('height', g.h);
      const words_ = readout(drawn);
      const picture = seg ? segmentLayer(g) : interactive ? control(g) : thing(g);
      const readoutY = model.vertical ? g.h - 12 : 186; // under the picture: lessons say so
      svg.innerHTML = `<rect width="${g.w}" height="${g.h}" rx="18" fill="var(--school-grid-bg, var(--school-page))"/>`
        + background(g) + scale(g) + marks(g) + picture
        + (words_ ? text(g.w / 2, readoutY, words_, 'class="nl-readout" text-anchor="middle" font-size="19" font-weight="700" fill="var(--school-ink)"') : '');
      if (!interactive) {
        svg.setAttribute('aria-label', `Number line. ${model.marks.map(m => m.label).join(', ')} ${words_}`.trim());
        return;
      }
      svg.setAttribute('aria-label', 'Number line');
      for (const node of svg.querySelectorAll('.nl-control')) {
        node.setAttribute('tabindex', '0');
        node.setAttribute('role', 'application');
        const which = seg ? `${handleName(Number(node.dataset.h))[0].toUpperCase()}${handleName(Number(node.dataset.h)).slice(1)} handle. ` : '';
        node.setAttribute('aria-label', `${which}${describe()}${mode === 'explore' && words_ ? ` Now: ${words_}.` : ''}`);
      }
      if (focused) (svg.querySelector(focusedHandle === undefined ? '.nl-control' : `.nl-control[data-h="${focusedHandle}"]`)
        ?? svg.querySelector('.nl-control'))?.focus({ preventScroll: true });
    }

    function drawBar() {
      bar.replaceChildren();
      if (seg) {
        const [down, up] = model.vertical ? ['↓', '↑'] : ['←', '→'];
        const w = words();
        for (const [h, dir] of [[0, -1], [0, 1], [1, -1], [1, 1]]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = dir < 0 ? `${down} ${handleName(h)} end` : `${handleName(h)} end ${up}`;
          button.dataset.dir = dir;
          button.dataset.h = h;
          button.setAttribute('aria-label', `Move the ${handleName(h)} end one step ${dir > 0 ? w.up : w.down}`);
          bar.append(button);
        }
        return;
      }
      const names = model.vertical ? [['↓ down', -1], ['↑ up', 1]] : [['← left', -1], ['right →', 1]];
      for (const [name, dir] of names) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = name;
        button.dataset.dir = dir;
        button.setAttribute('aria-label', `One step ${name.replace(/[^a-z]/g, '')}`);
        bar.append(button);
      }
    }

    // What a screen reader hears after a step. In "answer" it never says where the thing is.
    function announce(dir) {
      const w = words();
      const mark = model.marks.find(m => near(m.at, value));
      const atTick = near(value / model.tick, Math.round(value / model.tick));
      const parts = [`One step ${dir > 0 ? w.up : w.down}.`, atTick ? 'Long mark.' : 'Short mark.'];
      if (mark) parts.push(`At ${mark.label}.`);
      else if (model.tickLabels?.some(t => near(Number(t), value))) parts.push(`At ${shown(value)}.`);
      if (mode === 'explore' && readout(value)) parts.push(`${readout(value)}.`);
      return parts.join(' ');
    }

    // Segment: move one handle. The handles keep their order: if one passes the other, they swap names.
    function moveHandle(which, next, message) {
      const stop = toStop(next);
      if (near(stop, seg[which])) return which;
      seg[which] = stop;
      if (seg[0] > seg[1]) { seg = [seg[1], seg[0]]; which = 1 - which; if (dragging) dragging.which = which; }
      drawnSeg = [...seg];
      render();
      const focusedNow = svg.querySelector(`.nl-control[data-h="${which}"]`);
      if (root.contains(document.activeElement) && document.activeElement.classList?.contains('nl-control')) focusedNow?.focus({ preventScroll: true });
      if (message !== undefined) status.textContent = message(which);
      onEvent('changed', stateValue());
      return which;
    }

    function announceHandle(which, dir) {
      const w = words();
      const v = seg[which];
      const atTick = near(v / model.tick, Math.round(v / model.tick));
      const parts = [`${handleName(which)[0].toUpperCase()}${handleName(which).slice(1)} end: one step ${dir > 0 ? w.up : w.down}.`, atTick ? 'Long mark.' : 'Short mark.'];
      const mark = model.marks.find(m => near(m.at, v));
      if (mark) parts.push(`At ${mark.label}.`);
      else if (model.tickLabels?.some(t => near(Number(t), v))) parts.push(`At ${shown(v)}.`);
      if (near(seg[0], seg[1])) parts.push('The two ends meet.');
      if (mode === 'explore' && readout(v)) parts.push(`${readout(v)}.`);
      return parts.join(' ');
    }

    function stepHandle(which, dir) {
      const before = seg[which];
      const after = toStop(before + dir * model.snap);
      if (near(after, before)) {
        status.textContent = `The ${handleName(which)} end is at the ${model.vertical ? (dir > 0 ? 'top' : 'bottom') : (dir > 0 ? 'right end' : 'left end')} of the scale.`;
        return;
      }
      moveHandle(which, after, h => announceHandle(h, dir));
    }

    function move(next, message) {
      const stop = toStop(next);
      if (near(stop, value)) return false;
      value = drawn = stop;
      render();
      if (message !== undefined) status.textContent = message();
      onEvent('changed', stateValue());
      return true;
    }

    function stepBy(dir) {
      if (!move(value + dir * model.snap, () => announce(dir))) {
        status.textContent = `At the ${model.vertical ? (dir > 0 ? 'top' : 'bottom') : (dir > 0 ? 'right end' : 'left end')} of the scale.`;
      }
    }

    function pointerValue(event) {
      const box = svg.getBoundingClientRect();
      const g = geometry();
      const scaleX = g.w / box.width;
      return g.back(model.vertical ? (event.clientY - box.top) * scaleX : (event.clientX - box.left) * scaleX);
    }

    if (interactive) {
      // The listeners sit on the <svg>, which stays; its content is redrawn on every move.
      svg.addEventListener('pointerdown', event => {
        if (seg) {
          if (dragging !== null) return;
          event.preventDefault();
          // A handle is taken where it is; a tap elsewhere on the picture brings the nearer handle there.
          const v = pointerValue(event);
          const grabbed = event.target.closest('.nl-control');
          let which = grabbed ? Number(grabbed.dataset.h) : Math.abs(v - seg[0]) <= Math.abs(v - seg[1]) ? 0 : 1;
          if (!grabbed && near(seg[0], seg[1])) which = v < seg[0] ? 0 : 1;
          dragging = { id: event.pointerId, which };
          svg.setPointerCapture(event.pointerId);
          svg.querySelector(`.nl-control[data-h="${which}"]`)?.focus({ preventScroll: true });
          if (!grabbed) moveHandle(which, v, h => `${handleName(h)[0].toUpperCase()}${handleName(h).slice(1)} end moved.`);
          return;
        }
        if (!event.target.closest('.nl-control') || dragging !== null) return;
        event.preventDefault();
        dragging = event.pointerId;
        svg.setPointerCapture(event.pointerId);
        svg.querySelector('.nl-control').focus({ preventScroll: true });
        if (model.control === 'slider') move(pointerValue(event));
      }, opt);
      svg.addEventListener('pointermove', event => {
        if (seg && dragging?.id === event.pointerId) moveHandle(dragging.which, pointerValue(event));
        else if (event.pointerId === dragging) move(pointerValue(event));
      }, opt);
      for (const type of ['pointerup', 'pointercancel']) {
        svg.addEventListener(type, event => { if (event.pointerId === dragging || dragging?.id === event.pointerId) dragging = null; }, opt);
      }
      svg.addEventListener('keydown', event => {
        const dir = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
        if (seg) {
          const which = Number(event.target.closest?.('.nl-control')?.dataset.h ?? 0);
          if (dir) { event.preventDefault(); stepHandle(which, dir); }
          if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            moveHandle(which, event.key === 'Home' ? model.min : model.max, h => `The ${handleName(h)} end is at the ${event.key === 'Home' ? 'first' : 'last'} mark of the scale.`);
          }
          return;
        }
        if (dir) { event.preventDefault(); stepBy(dir); }
        if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault();
          const end = event.key === 'Home' ? model.min : model.max;
          move(end, () => `At the ${event.key === 'Home' ? 'first' : 'last'} mark of the scale.`);
        }
      }, opt);
      bar.addEventListener('click', event => {
        const button = event.target.closest('button');
        if (button && seg) stepHandle(Number(button.dataset.h), Number(button.dataset.dir));
        else if (button) stepBy(Number(button.dataset.dir));
      }, opt);
      drawBar();
    }

    el.append(root);
    render();
    let width = el.clientWidth;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
      if (el.clientWidth !== width) { width = el.clientWidth; render(); }
    });
    observer?.observe(el);
    const showSteps = () => ({ step, steps: model.moves.length + 1 });
    onEvent('ready', showSteps());

    return {
      setParams(next) {
        if (destroyed) return;
        cancelAnimationFrame(frame);
        model = normalize(next, mode);
        value = drawn = model.start;
        seg = model.segment ? [...model.segment] : null;
        drawnSeg = seg ? [...seg] : null;
        step = 0;
        dragging = null;
        status.textContent = '';
        if (interactive) drawBar();
        render();
        onEvent('ready', showSteps());
      },
      setStep(n) {
        if (destroyed || mode !== 'show' || !Number.isFinite(n)) return;
        cancelAnimationFrame(frame);
        step = Math.max(0, Math.min(Math.trunc(n), model.moves.length));
        const still = api.reducedMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (seg) {
          // Each frame grows from the starting segment, like a single thing moves from start.
          const target = step === 0 ? [...model.segment] : [...model.moves[step - 1]];
          seg = [...target];
          if (still || step === 0 || document.hidden) { drawnSeg = [...target]; render(); }
          else {
            const begin = performance.now();
            const from = model.segment;
            const tickFrame = now => {
              const t = Math.max(0, Math.min(1, (now - begin) / 900));
              const e = 1 - (1 - t) ** 3;
              drawnSeg = t === 1 ? [...target] : [from[0] + (target[0] - from[0]) * e, from[1] + (target[1] - from[1]) * e];
              render();
              if (t < 1) frame = requestAnimationFrame(tickFrame);
            };
            drawnSeg = [...from];
            render();
            frame = requestAnimationFrame(tickFrame);
          }
          onEvent('step', showSteps());
          return;
        }
        value = step === 0 ? model.start : model.moves[step - 1];
        if (still || step === 0 || document.hidden) {
          drawn = value;
          render();
        } else {
          const begin = performance.now();
          const tickFrame = now => {
            const t = Math.max(0, Math.min(1, (now - begin) / 900));
            drawn = t === 1 ? value : model.start + (value - model.start) * (1 - (1 - t) ** 3);
            render();
            if (t < 1) frame = requestAnimationFrame(tickFrame);
          };
          drawn = model.start;
          render();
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
