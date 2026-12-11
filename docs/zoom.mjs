import { clamp } from "./reference.mjs";
import { geometry, point, travelDistance } from "./graphics.js";

export function matrixLocus(g, x, y) {
  const row = g.y0 + (y - g.top) / g.sy;
  const col = g.x0 + (x - g.left) / g.sx;
  return {
    base: clamp((clamp(Math.floor(row), g.first, g.last - 1) * g.wrap +
      col) * g.bin, 0, g.length - 0.000001),
    rowFraction: row - Math.floor(row),
  };
}

export function centerLocus(g, visibleOnly = false) {
  const col = g.x0 + g.nx / 2, row = g.y0 + g.ny / 2;
  const cell = Math.floor(row) * g.wrap + Math.floor(col);
  if (visibleOnly && (row < 0 || row >= g.totalRows || cell < 0 || cell * g.bin >= g.length))
    return null;
  // Keep the sub-cell genomic position when a summary cell spans many bases.
  return Math.floor(matrixLocus(g, g.left + g.pw / 2, g.top + g.ph / 2).base);
}

export function anchorMatrix(state, g, locus, x, y) {
  state.matrixAnchor = {
    ...locus,
    u: (x - g.left) / g.pw,
    v: (y - g.top) / g.ph,
  };
}

export function panMatrix(state, g, dx, dy) {
  if (g.nx >= g.columns - 0.000001) dx = 0;
  if (!dx && !dy) return;
  const xc = g.x0 + g.nx / 2, yc = g.y0 + g.ny / 2;
  const rows = g.totalRows;
  const y = g.fullBleed ? clamp(yc + dy, g.ny / 2, Math.max(g.ny / 2, rows - g.ny / 2))
    : clamp(yc + dy, Math.min(yc, 0.5), Math.max(yc, rows - 0.5));
  const row = clamp(Math.floor(y), 0, rows - 1);
  const cols = Math.min(g.wrap, Math.ceil(g.length / g.bin) - row * g.wrap);
  const enteringPartialRow = cols < g.wrap && row !== Math.floor(yc);
  let x = clamp(xc + dx, Math.min(xc, 0.5), Math.max(xc, cols - 0.5));
  if (enteringPartialRow) x = clamp(xc + dx, 0.5, cols - 0.5);
  if (g.fullBleed)
    x = clamp(xc + dx, g.nx / 2, Math.max(g.nx / 2, g.columns - g.nx / 2));
  const base = clamp((row * g.wrap + Math.floor(x) + 0.5) * g.bin, 0, g.length - 0.000001);
  const col = base / g.bin - row * g.wrap;
  anchorMatrix(state, g, { base, rowFraction: 0.5 },
    g.left + (col - x + g.nx / 2) * g.sx,
    g.top + (row + 0.5 - y + g.ny / 2) * g.sy);
  state.pos = centerLocus({ ...g, x0: x - g.nx / 2, y0: y - g.ny / 2,
    first: 0, last: rows });
}

// One logarithmic distance is consumed by the approach and any remainder by
// the matrix. Input arriving at the threshold is never dropped.
export function zoomStep(state, delta, target, panel, w, h, fullBleed = false) {
  const c = panel?.c || target?.c;
  let approach = state.camera.approach;
  if (approach && !panel) {
    delete state.camera.approach;
    return;
  }
  if (!state.chr && !approach && (!panel || delta >= 0)) {
    state.camera.distance = clamp(state.camera.distance + delta * 2, -2.5, 5);
    return;
  }
  if (!c) return;
  if (state.chr) {
    const next = state.span * Math.exp(delta);
    if (next <= c.length || !panel) {
      state.span = clamp(next, 16, c.length);
      if (target?.locus) {
        const g = geometry(w, h, c.length, { ...state, matrixAnchor: null }, fullBleed);
        anchorMatrix(state, g, target.locus, target.x, target.y);
        state.pos = centerLocus(geometry(w, h, c.length, state, fullBleed));
      }
      return;
    }
    delta = Math.log(next / c.length);
    approach = { chr: c.name, pos: target?.pos ?? Math.floor(state.pos), progress: 1 };
    state.chr = null;
    state.selection = null;
  }
  if (!approach) approach = { chr: c.name, pos: target.pos, progress: 0 };
  if (target?.locus) {
    const g = geometry(w, h, c.length, { ...state, span: c.length, matrixAnchor: null }, fullBleed);
    const u = (target.x - g.left) / g.pw, v = (target.y - g.top) / g.ph;
    const posterU = target.posterU ?? (target.x - panel.x) / panel.w + 0.5;
    approach = {
      ...approach,
      anchor: {
        ...target.locus, u, v,
        posterU,
        posterV: target.posterV ?? (target.y - panel.y + panel.h / 2 - panel.skew * posterU) / panel.h,
      },
    };
  }
  const distance = travelDistance(w, h, panel, state, fullBleed);
  const t = approach.progress - delta / distance;
  if (t >= 1) {
    delete state.camera.approach;
    state.chr = c.name;
    state.pos = approach.pos;
    state.selection = null;
    state.span = clamp(c.length * Math.exp((1 - t) * distance), 16, c.length);
    state.matrixAnchor = approach.anchor;
    if (approach.anchor) state.pos = centerLocus(geometry(w, h, c.length, state, fullBleed));
  } else if (t <= 0) {
    delete state.camera.approach;
    state.camera.distance = clamp(
      state.camera.distance - t * distance * 2,
      -2.5,
      5,
    );
  } else state.camera.approach = { ...approach, progress: t };
}
export function pointerLocus(state, c, x, y, w, h) {
  return point(geometry(w, h, c.length, state), x, y);
}
