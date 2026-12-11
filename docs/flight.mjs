import { clamp } from "./reference.mjs";
const mix = (a, b, t) => a + (b - a) * t;
function checkedAnchor(anchor, length) {
  if (!anchor) return undefined;
  const { base, rowFraction, u, v } = anchor;
  if (!Number.isFinite(base) || base < 0 || base >= length ||
      !Number.isFinite(rowFraction) || rowFraction < 0 || rowFraction >= 1 ||
      ![u, v].every((coordinate) => Number.isFinite(coordinate) && Math.abs(coordinate) < 2))
    throw new Error("Invalid matrix anchor.");
  return { base, rowFraction, u, v };
}
export const initial = (id, colors) => ({
  id,
  chr: null,
  pos: 0,
  span: 1000,
  rows: 128,
  colors: [...colors],
  motif: "",
  selection: null,
  showSelectionFrame: true,
  camera: { yaw: 0, pitch: 0, distance: 0 },
});
export function checked(s, ref) {
  if (
    !s ||
    s.id !== ref.id ||
    !Array.isArray(s.colors) ||
    s.colors.length !== 5 ||
    !s.colors.every((v) => /^#[\da-f]{6}$/i.test(v))
  )
    throw new Error("Invalid flight colors or assembly.");
  const c = ref.chromosomes.find((c) => c.name === s.chr);
  if (s.chr !== null && !c) throw new Error("Unknown chromosome in flight.");
  if (
    !Number.isSafeInteger(s.rows) ||
    s.rows < 8 ||
    s.rows > 512 ||
    typeof s.motif !== "string" ||
    !/^[ACGTN]{0,32}$/.test(s.motif)
  )
    throw new Error("Invalid row width or motif.");
  if (
    !Number.isFinite(s.pos) ||
    !Number.isFinite(s.span) ||
    s.span <= 0 ||
    (c && (s.pos < 0 || s.pos >= c.length || s.span > c.length))
  )
    throw new Error("Invalid flight coordinate.");
  const cam = s.camera;
  if (
    !cam ||
    !Number.isFinite(cam.yaw) ||
    Math.abs(cam.yaw) > 1 ||
    !Number.isFinite(cam.pitch) ||
    Math.abs(cam.pitch) > 2 ||
    !Number.isFinite(cam.distance) ||
    cam.distance < -2.5 ||
    cam.distance > 5
  )
    throw new Error("Invalid arena camera.");
  if (cam.approach) {
    const a = cam.approach,
      target = ref.chromosomes.find((c) => c.name === a.chr);
    if (
      s.chr !== null ||
      !target ||
      !Number.isSafeInteger(a.pos) ||
      a.pos < 0 ||
      a.pos >= target.length ||
      !Number.isFinite(a.progress) ||
      a.progress < 0 ||
      a.progress > 1
    )
      throw new Error("Invalid chromosome approach.");
  }
  const range = s.selection;
  if (
    range !== null &&
    (!c ||
      !Array.isArray(range) ||
      range.length !== 2 ||
      !range.every(Number.isSafeInteger) ||
      range[0] < 0 ||
      range[1] <= range[0] ||
      range[1] > c.length)
  )
    throw new Error("Invalid selected interval.");
  return {
    id: s.id,
    chr: s.chr,
    pos: s.pos,
    span: s.span,
    rows: s.rows,
    colors: [...s.colors],
    motif: s.motif,
    selection: range ? [...range] : null,
    showSelectionFrame: s.showSelectionFrame !== false,
    ...(c && s.matrixAnchor && { matrixAnchor: checkedAnchor(s.matrixAnchor, c.length) }),
    camera: {
      yaw: cam.yaw,
      pitch: cam.pitch,
      distance: cam.distance,
      ...(cam.approach && {
        approach: {
          chr: cam.approach.chr,
          pos: cam.approach.pos,
          progress: cam.approach.progress,
          ...(cam.approach.anchor && {
            anchor: {
              ...checkedAnchor(cam.approach.anchor, ref.chromosomes.find((c) => c.name === cam.approach.chr).length),
              posterU: clamp(Number(cam.approach.anchor.posterU) || 0, -1, 2),
              posterV: clamp(Number(cam.approach.anchor.posterV) || 0, -1, 2),
            },
          }),
        },
      }),
    },
  };
}
export function at(a, b, t, ref) {
  if (t <= 0) return { state: a };
  if (t >= 1) return { state: b };
  t = t * t * (3 - 2 * t);
  const base = t < 0.5 ? a : b;
  const camera = {};
  for (const k of ["yaw", "pitch", "distance"])
    camera[k] = mix(a.camera[k], b.camera[k], t);
  const state = { ...base, matrixAnchor: undefined, camera, selection: null };
  if (a.chr === b.chr) {
    state.pos = Math.round(mix(a.pos, b.pos, t));
    state.span = Math.exp(mix(Math.log(a.span), Math.log(b.span), t));
    if (!a.chr) {
      const from = a.camera.approach,
        to = b.camera.approach;
      if (from && to && from.chr !== to.chr) {
        const room = { ...state, camera: { ...camera } };
        return t < 0.5
          ? at(a, room, t * 2, ref)
          : at(room, b, (t - 0.5) * 2, ref);
      }
      if (from || to)
        camera.approach = {
          ...(to || from),
          pos: Math.round(mix(from?.pos ?? to.pos, to?.pos ?? from.pos, t)),
          progress: mix(from?.progress || 0, to?.progress || 0, t),
        };
    } else {
      const distance = Math.abs(a.pos - b.pos),
        length = ref.chromosomes.find((c) => c.name === a.chr).length;
      const travelSpan = distance * 1.5 * (4 * t * (1 - t)) ** 1.25;
      state.span = Math.min(length, Math.max(state.span, travelSpan));
    }
    return { state };
  }
  if (a.chr && b.chr) {
    const room = { ...state, chr: null };
    return t < 0.5 ? at(a, room, t * 2, ref) : at(room, b, t * 2 - 1, ref);
  }
  const focus = a.chr ? a : b,
    progress = a.chr ? 1 - t : t;
  const len = ref.chromosomes.find((c) => c.name === focus.chr).length;
  const room = a.chr ? b : a;
  const from = room.camera.approach;
  if (progress < 0.36) {
    const u = progress / 0.36;
    const previous = from?.chr === focus.chr ? from.progress : 0;
    if (from && from.chr !== focus.chr && u < 0.4)
      camera.approach = { ...from, progress: from.progress * (1 - u / 0.4) };
    else
      camera.approach = {
        chr: focus.chr,
        pos: Math.floor(focus.pos),
        progress: mix(
          previous,
          1,
          from && from.chr !== focus.chr ? (u - 0.4) / 0.6 : u,
        ),
      };
    return { state: { ...room, camera, selection: null } };
  }
  const zoom = (progress - 0.36) / 0.64;
  return {
    state: {
      ...focus,
      matrixAnchor: undefined,
      camera,
      span: clamp(
        Math.exp(mix(Math.log(len), Math.log(focus.span), zoom)),
        16,
        len,
      ),
      selection: null,
    },
  };
}
