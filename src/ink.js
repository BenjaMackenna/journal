// Motor de tinta. Los trazos se guardan como datos en coordenadas de página,
// independientes del tamaño de pantalla.
export const PAGE = { width: 1000, height: 1400 };
// Hojas de texto libre: alto múltiplo del renglón, para que calcen una bajo otra.
const RULE_GAP = 44;
export const SHEET_HEIGHT = RULE_GAP * 32;
export const FORMAT_VERSION = 1;
// Cada punto: x, y, presión (0–1), altitud (rad), azimut (rad), ms desde el inicio.
export const STRIDE = 6;
const LIGHT = { paper: '#FFFEFB', rule: '#D6E0DF', ink: {} };
// En modo oscuro cambia cómo se ve la tinta, nunca el color guardado.
const DARK = {
  paper: '#20282C', rule: '#38454A',
  ink: { '#24323A': '#E4EAEA', '#176F73': '#5DB8BA', '#B4532A': '#E58A63', '#C99A2E': '#E0B958' },
};
let screen = LIGHT;
export const setInkTheme = (dark) => { screen = dark ? DARK : LIGHT; };
export const screenColor = (color) => screen.ink[color] ?? color;
export const newDrawing = (paperStyle, height = PAGE.height) => (
  { id: crypto.randomUUID(), formatVersion: FORMAT_VERSION, width: PAGE.width, height, paperStyle, strokes: [] });
const PALM_MS = 500;

const round = (n, k) => Math.round(n * k) / k;

function widthAt(stroke, i) {
  const p = stroke.points[i + 2];
  if (stroke.tool === 'highlighter') return stroke.size * 5;
  if (stroke.tool === 'pencil') {
    // Mientras más acostado el lápiz, más ancho: sirve para sombrear.
    const tilt = Math.max(0, 1 - stroke.points[i + 3] / 1.0);
    return stroke.size * (0.5 + 0.6 * p + tilt * 6);
  }
  return stroke.size * (0.45 + 1.3 * Math.pow(p, 0.8));
}

// El grafito se aclara mezclando con el papel; la transparencia marcaría cada unión.
function softened(hex, paper) {
  const at = (c, i) => parseInt(c.slice(i, i + 2), 16);
  const mix = (i) => Math.round(at(hex, i) * 0.68 + at(paper, i) * 0.32);
  return `rgb(${mix(1)},${mix(3)},${mix(5)})`;
}

export function drawStroke(ctx, stroke, theme = screen) {
  const pts = stroke.points;
  const n = pts.length;
  if (!n) return;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round';
  const ink = theme.ink[stroke.color] ?? stroke.color;
  const color = stroke.tool === 'pencil' ? softened(ink, theme.paper) : ink;
  ctx.strokeStyle = ctx.fillStyle = color;
  if (stroke.tool === 'highlighter') ctx.globalAlpha = 0.3;
  if (n === STRIDE) {
    ctx.beginPath();
    ctx.arc(pts[0], pts[1], widthAt(stroke, 0) / 2, 0, Math.PI * 2);
    ctx.fill();
  } else if (stroke.tool === 'highlighter') {
    ctx.lineWidth = widthAt(stroke, 0);
    ctx.beginPath();
    ctx.moveTo(pts[0], pts[1]);
    for (let i = STRIDE; i < n; i += STRIDE) ctx.lineTo(pts[i], pts[i + 1]);
    ctx.stroke();
  } else {
    let x = pts[0], y = pts[1], w = widthAt(stroke, 0);
    for (let i = STRIDE; i < n; i += STRIDE) {
      const last = i + STRIDE >= n;
      const mx = last ? pts[i] : (pts[i - STRIDE] + pts[i]) / 2;
      const my = last ? pts[i + 1] : (pts[i - STRIDE + 1] + pts[i + 1]) / 2;
      w += (widthAt(stroke, i) - w) * 0.5;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(pts[i - STRIDE], pts[i - STRIDE + 1], mx, my);
      ctx.stroke();
      x = mx; y = my;
    }
  }
  ctx.restore();
}

const bounds = new WeakMap();
function verticalBounds(stroke) {
  let b = bounds.get(stroke);
  if (!b) {
    b = [Infinity, -Infinity];
    for (let i = 0; i < stroke.points.length; i += STRIDE) {
      const w = widthAt(stroke, i) / 2;
      b = [Math.min(b[0], stroke.points[i + 1] - w), Math.max(b[1], stroke.points[i + 1] + w)];
    }
    bounds.set(stroke, b);
  }
  return b;
}
const overflows = (stroke, drawing, down) => (down ? verticalBounds(stroke)[1] > drawing.height : verticalBounds(stroke)[0] < 0);
export const spillsDown = (drawing) => drawing.strokes.some((s) => overflows(s, drawing, true));

// Un trazo pertenece a la hoja donde empezó; si cruza el borde, la vecina dibuja el resto.
function drawSpill(ctx, drawing, { prev, next } = {}, theme = screen) {
  for (const [other, down, dy] of [[prev, true, -(prev?.height ?? 0)], [next, false, drawing.height]]) {
    if (!other) continue;
    ctx.save();
    ctx.translate(0, dy);
    for (const s of other.strokes) if (overflows(s, other, down)) drawStroke(ctx, s, theme);
    ctx.restore();
  }
}

export function drawPage(ctx, drawing, theme = screen, neighbors) {
  const { height } = drawing;
  ctx.fillStyle = theme.paper;
  ctx.fillRect(0, 0, PAGE.width, height);
  ctx.fillStyle = theme.rule;
  if (drawing.paperStyle === 'lines') {
    const [from, to] = drawing.continuous ? [0, height] : [100, height - 20];
    for (let y = from; y < to; y += RULE_GAP) ctx.fillRect(40, y, PAGE.width - 80, 1.5);
  } else if (drawing.paperStyle === 'dots') {
    const [from, to, gap] = drawing.continuous ? [RULE_GAP / 2, height, RULE_GAP] : [60, height - 20, 40];
    for (let y = from; y < to; y += gap) {
      for (let x = 60; x < PAGE.width - 20; x += 40) {
        ctx.beginPath(); ctx.arc(x, y, 2, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  for (const s of drawing.strokes) drawStroke(ctx, s, theme);
  drawSpill(ctx, drawing, neighbors, theme);
}

export const drawPrintPage = (ctx, drawing, neighbors) => drawPage(ctx, drawing, LIGHT, neighbors);

export function strokeHit(stroke, x, y, radius) {
  const p = stroke.points;
  const r = radius + widthAt(stroke, 0) / 2;
  for (let i = 0; i < p.length; i += STRIDE) {
    const j = Math.max(0, i - STRIDE);
    const dx = p[i] - p[j], dy = p[i + 1] - p[j + 1];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - p[j]) * dx + (y - p[j + 1]) * dy) / len)) : 0;
    if (Math.hypot(x - p[j] - t * dx, y - p[j + 1] - t * dy) <= r) return true;
  }
  return false;
}

// Una página: canvas base (trazos terminados) y canvas vivo (trazo en curso).
export class InkPage {
  constructor(drawing, { tools, onChange }) {
    Object.assign(this, { drawing, tools, onChange, active: null, lastPen: -Infinity, visible: false, prev: null, next: null });
    this.el = document.createElement('div');
    this.el.className = 'ink-page';
    this.#shape();
    this.el.setAttribute('role', 'img');
    this.el.setAttribute('aria-label', 'Página manuscrita');
    this.base = document.createElement('canvas');
    this.live = document.createElement('canvas');
    this.el.append(this.base, this.live);

    this.el.addEventListener('pointerdown', (e) => this.#down(e));
    this.el.addEventListener('pointermove', (e) => this.#move(e));
    this.el.addEventListener('pointerup', (e) => this.#up(e));
    this.el.addEventListener('pointercancel', (e) => this.#cancel(e));
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    for (const t of ['touchstart', 'touchmove']) {
      this.el.addEventListener(t, (e) => this.#touch(e), { passive: false });
    }
    this.resizer = new ResizeObserver(() => this.#resize());
    this.resizer.observe(this.el);
    // Safari limita la memoria de canvas: las páginas lejanas la liberan.
    this.viewer = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      this.#resize();
    }, { rootMargin: '600px' });
    this.viewer.observe(this.el);
  }

  destroy() {
    this.finish();
    this.resizer.disconnect();
    this.viewer.disconnect();
    cancelAnimationFrame(this.frame);
    this.base.width = this.live.width = 0;
  }

  #shape() { this.el.style.aspectRatio = `${PAGE.width} / ${this.drawing.height}`; }

  extend(by) {
    this.drawing.height = Math.min(PAGE.height, this.drawing.height + by);
    this.#shape();
    this.#resize();
  }

  #resize() {
    const px = this.visible ? Math.round(this.el.clientWidth * Math.min(devicePixelRatio || 1, 2)) : 0;
    const height = Math.round(px * this.drawing.height / PAGE.width);
    if (this.base.width === px && this.base.height === height) return;
    for (const c of [this.base, this.live]) {
      c.width = px;
      c.height = height;
    }
    this.redraw();
    this.#paintLive();
  }

  #ctx(canvas) {
    const ctx = canvas.getContext('2d');
    const k = canvas.width / PAGE.width;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    return ctx;
  }

  redraw() {
    if (!this.base.width) return;
    drawPage(this.#ctx(this.base), this.drawing, undefined, { prev: this.prev?.drawing, next: this.next?.drawing });
  }

  #redrawAll() { for (const p of [this.prev, this, this.next]) p?.redraw(); }

  // Safari aplica touch-action por igual a dedo y lápiz. Cancelar solo los toques
  // del lápiz deja que escriba sin desplazar, y que el dedo siga desplazando.
  #touch(e) {
    const stylus = [...e.changedTouches].some((t) => t.touchType === 'stylus');
    const palm = this.active || performance.now() - this.lastPen < PALM_MS;
    const finger = this.tools.finger && e.touches.length === 1;
    if ((stylus || palm || finger) && e.cancelable) e.preventDefault();
  }

  #accepts(e) {
    if (e.pointerType === 'touch') {
      return this.tools.finger && performance.now() - this.lastPen > PALM_MS;
    }
    return e.pointerType === 'pen' || e.button === 0;
  }

  #point(e) {
    const { rect, start } = this.active;
    const pressure = e.pointerType === 'pen' ? e.pressure : 0.5;
    const altitude = e.altitudeAngle ?? Math.PI / 2;
    return [
      round((e.clientX - rect.left) * PAGE.width / rect.width, 100),
      round((e.clientY - rect.top) * this.drawing.height / rect.height, 100),
      round(pressure, 1000),
      round(e.pointerType === 'pen' ? altitude : Math.PI / 2, 1000),
      round(e.azimuthAngle ?? 0, 1000),
      Math.max(0, Math.round(e.timeStamp - start)),
    ];
  }

  #down(e) {
    // Si había un dedo dibujando y llega el lápiz, manda el lápiz.
    if (this.active) {
      if (e.pointerType !== 'pen' || this.active.type === 'pen') return;
      this.#discard();
    }
    if (!this.#accepts(e)) return;
    e.preventDefault();
    document.activeElement?.blur?.();
    if (e.pointerType === 'pen') this.lastPen = performance.now();
    try { this.el.setPointerCapture(e.pointerId); } catch { /* puntero ya terminado */ }
    const { tool, color, size } = this.tools;
    this.active = {
      id: e.pointerId, type: e.pointerType, start: e.timeStamp, rect: this.el.getBoundingClientRect(),
      stroke: tool === 'eraser' ? null : { id: crypto.randomUUID(), tool, color, size, points: [] },
      removed: [], predicted: [],
    };
    this.#extend(e);
  }

  #move(e) {
    if (e.pointerId !== this.active?.id) return;
    if (e.pointerType === 'pen') this.lastPen = performance.now();
    const samples = e.getCoalescedEvents?.() ?? [];
    for (const s of samples.length ? samples : [e]) this.#extend(s);
    this.active.predicted = this.active.stroke
      ? (e.getPredictedEvents?.() ?? []).slice(0, 2).flatMap((p) => this.#point(p)) : [];
  }

  #extend(e) {
    const a = this.active;
    const p = this.#point(e);
    if (!a.stroke) return this.#erase(p[0], p[1]);
    const pts = a.stroke.points;
    if (pts.length && pts.at(-STRIDE) === p[0] && pts.at(-STRIDE + 1) === p[1]) return;
    pts.push(...p);
    this.frame ||= requestAnimationFrame(() => { this.frame = 0; this.#paintLive(); });
  }

  // Recorre el camino completo: un gesto rápido deja muestras muy separadas.
  #erase(x, y) {
    const [x0, y0] = this.active.last ?? [x, y];
    this.active.last = [x, y];
    const steps = Math.max(1, Math.ceil(Math.hypot(x - x0, y - y0) / 8));
    let hit = false;
    for (let i = 1; i <= steps; i++) {
      const px = x0 + (x - x0) * i / steps, py = y0 + (y - y0) * i / steps;
      hit = this.#eraseAt(this, px, py) || hit;
      if (this.prev) hit = this.#eraseAt(this.prev, px, py + this.prev.drawing.height) || hit;
      if (this.next) hit = this.#eraseAt(this.next, px, py - this.drawing.height) || hit;
    }
    if (hit) this.#redrawAll();
  }

  #eraseAt(page, x, y) {
    const { strokes } = page.drawing;
    let hit = false;
    for (let i = strokes.length - 1; i >= 0; i--) {
      if (!strokeHit(strokes[i], x, y, 10)) continue;
      this.active.removed.push({ page, index: i, stroke: strokes[i] });
      strokes.splice(i, 1);
      hit = true;
    }
    return hit;
  }

  #paintLive() {
    this.#paintLiveStroke(this.active, 0);
    // El trazo en curso también se ve al cruzar a la hoja vecina.
    const pts = this.active?.stroke?.points;
    const y = pts?.at(-STRIDE + 1);
    if (this.next && (this.next.spilled || y > this.drawing.height - 20)) this.next.#paintSpilled(this.active, -this.drawing.height);
    if (this.prev && (this.prev.spilled || y < 20)) this.prev.#paintSpilled(this.active, this.prev.drawing.height);
  }

  #paintSpilled(active, dy) {
    this.spilled = Boolean(active?.stroke);
    this.#paintLiveStroke(active, dy);
  }

  #paintLiveStroke(a, dy) {
    if (!this.live.width) return;
    const ctx = this.#ctx(this.live);
    ctx.clearRect(0, 0, PAGE.width, this.drawing.height);
    ctx.translate(0, dy);
    if (a?.stroke) drawStroke(ctx, { ...a.stroke, points: a.stroke.points.concat(a.predicted) });
  }

  #up(e) {
    if (e.pointerId !== this.active?.id) return;
    if (e.pointerType === 'pen') this.lastPen = performance.now();
    this.finish();
  }

  #cancel(e) {
    if (e.pointerId !== this.active?.id) return;
    // iPadOS puede cancelar el lápiz a mitad de trazo: se conserva lo escrito.
    if (this.active.type === 'touch' && this.active.stroke) this.#discard();
    else this.finish();
  }

  #discard() { this.active = null; this.#paintLive(); }

  finish() {
    const a = this.active;
    if (!a) return;
    this.active = null;
    if (a.stroke) {
      this.drawing.strokes.push(a.stroke);
      if (this.base.width) drawStroke(this.#ctx(this.base), a.stroke);
      if (overflows(a.stroke, this.drawing, true)) this.next?.redraw();
      if (overflows(a.stroke, this.drawing, false)) this.prev?.redraw();
      this.#paintLive();
      this.onChange({ page: this, added: a.stroke });
    } else if (a.removed.length) {
      this.onChange({ page: this, removed: a.removed });
    }
  }

  apply(op, undo) {
    const { strokes } = this.drawing;
    if (op.added) {
      if (undo) strokes.splice(strokes.indexOf(op.added), 1);
      else strokes.push(op.added);
    } else if (undo) {
      for (const r of [...op.removed].reverse()) r.page.drawing.strokes.splice(r.index, 0, r.stroke);
    } else {
      for (const r of op.removed) r.page.drawing.strokes.splice(r.index, 1);
    }
    this.#redrawAll();
  }
}
