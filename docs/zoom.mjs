import { clamp } from "./reference.mjs";
import { geometry, point, travelDistance } from "./graphics.js";

// One logarithmic distance is consumed by the approach and any remainder by
// the matrix. Input arriving at the threshold is never dropped.
export function zoomStep(state, delta, target, panel, w, h) {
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
      if (target) {
        const g = geometry(w, h, c.length, { ...state, pos: target.pos });
        const binPos = Math.floor(target.pos / g.bin);
        const row =
          Math.floor(binPos / g.wrap) + (g.ph / 2 - (target.y - g.top)) / g.sy;
        const col = (binPos % g.wrap) + (g.pw / 2 - (target.x - g.left)) / g.sx;
        state.pos = clamp(
          (Math.round(row) * g.wrap + clamp(Math.round(col), 0, g.wrap - 1)) *
            g.bin,
          0,
          c.length - 1,
        );
      }
      return;
    }
    delta = Math.log(next / c.length);
    approach = { chr: c.name, pos: target?.pos ?? state.pos, progress: 1 };
    state.chr = null;
    state.selection = null;
  }
  if (!approach) approach = { chr: c.name, pos: target.pos, progress: 0 };
  const distance = travelDistance(w, h, panel, state);
  const t = approach.progress - delta / distance;
  if (t >= 1) {
    delete state.camera.approach;
    state.chr = c.name;
    state.pos = approach.pos;
    state.selection = null;
    state.span = clamp(c.length * Math.exp((1 - t) * distance), 16, c.length);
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
