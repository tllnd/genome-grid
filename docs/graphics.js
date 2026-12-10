import { BASES, clamp } from "./reference.mjs";
const ink = "#c9d6cb";
export function surface(canvas) {
  // Use the same flight geometry at both export sizes. Canvas draws text,
  // strokes and cell edges directly into the full-resolution backing store.
  const exportScale = Number(canvas.dataset.exportScale);
  const b = exportScale
    ? { width: canvas.width / exportScale, height: canvas.height / exportScale }
    : canvas.getBoundingClientRect();
  const d = exportScale || Math.min(devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(b.width)),
    h = Math.max(1, Math.round(b.height));
  if (
    canvas.width !== Math.round(w * d) ||
    canvas.height !== Math.round(h * d)
  ) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
  return { ctx, w, h };
}
function background(ctx, w, h) {
  const g = ctx.createRadialGradient(
    w * 0.52,
    h * 0.42,
    0,
    w * 0.52,
    h * 0.42,
    w * 0.76,
  );
  g.addColorStop(0, "#243c32");
  g.addColorStop(1, "#0b1917");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#a9c4a51c";
  for (let x = 12; x < w; x += 22)
    for (let y = 12; y < h; y += 22) ctx.fillRect(x, y, 1, 1);
}
export const rgb = (hex) =>
  [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
export function tile(w, h, paint) {
  const can = document.createElement("canvas");
  can.width = w;
  can.height = h;
  const ctx = can.getContext("2d"),
    im = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const col = paint(i);
    if (col) {
      const p = i * 4;
      im.data[p] = col[0];
      im.data[p + 1] = col[1];
      im.data[p + 2] = col[2];
      im.data[p + 3] = 255;
    }
  }
  ctx.putImageData(im, 0, 0);
  return can;
}
function dominantColor(counts, total, colors) {
  let best = 0,
    second = 0,
    known = counts[0];
  for (let i = 1; i < 4; i++) {
    known += counts[i];
    if (counts[i] > counts[best]) {
      second = counts[best];
      best = i;
    } else second = Math.max(second, counts[i]);
  }
  if (total - known >= counts[best]) return colors[4];
  const strength =
    0.58 + Math.min(0.42, (2.7 * (counts[best] - second)) / Math.max(total, 1));
  return colors[best].map((channel) => channel * strength);
}

export function composition(counts, total, colors, blend = false) {
  if (!blend) return dominantColor(counts, total, colors);
  const [t, c, a, g] = counts;
  const known = t + c + a + g;
  if (known === 0) return colors[4];
  // Stored frequencies round each base independently and can sum above 255.
  const n = Math.max(0, total - known);
  const weight = known + n;
  return colors[4].map(
    (unknown, channel) =>
      (t * colors[0][channel] +
        c * colors[1][channel] +
        a * colors[2][channel] +
        g * colors[3][channel] +
        n * unknown) / weight,
  );
}
function drawGround(ctx, w, h, yaw) {
  background(ctx, w, h);
  const horizon = h * 0.49,
    vanish = w * (0.5 + 0.1 * Math.sin(yaw));
  ctx.strokeStyle = "#819b8824";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = -12; i <= 12; i++) {
    ctx.moveTo(vanish + i * w * 0.035, horizon);
    ctx.lineTo(vanish + i * w * 0.27, h);
  }
  for (let i = 0; i < 10; i++) {
    const y = horizon + Math.pow(i / 9, 2) * (h - horizon);
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
}
// Project the panel centers in camera space. A local affine transform keeps the
// small, flat panels inexpensive to render on the same canvas used for video.
export function projectPanels(w, h, ref, state, visibleOnly = true) {
  const camera = state.camera;
  const cols = Math.min(ref.chromosomes.length, w / h < 1 ? 5 : 8),
    rows = Math.ceil(ref.chromosomes.length / cols);
  const maxLength = Math.max(...ref.chromosomes.map((c) => c.length));
  const panels = [];
  for (let i = 0; i < ref.chromosomes.length; i++) {
    const c = ref.chromosomes[i],
      r = Math.floor(i / cols),
      col = i % cols;
    const angle =
      (col - (cols - 1) / 2) * (0.93 / Math.max(1, cols - 1)) - camera.yaw;
    const z = Math.cos(angle) * 6 + camera.distance;
    if (z < 1) continue;
    const focal = Math.min(
      w / 1.22,
      h * 1.75,
      (h * 5.0) / (rows * (cols === 5 ? 0.9 : 0.76)),
    );
    const x = w / 2 + (Math.sin(angle) * 6 * focal) / z;
    const y =
      h * 0.5 +
      (((r - (rows - 1) / 2) * (cols === 5 ? 0.9 : 0.76) + camera.pitch) *
        focal) /
        z;
    const unit = focal / z,
      scale = Math.max(0.37, Math.sqrt(c.length / maxLength));
    const pw =
        (cols === 5 ? 1.0 : 0.68) *
        scale *
        unit *
        Math.max(0.35, Math.cos(angle)),
      ph = 0.46 * scale * unit;
    panels.push({
      c,
      i,
      x,
      y,
      w: pw,
      h: ph,
      z,
      skew: -Math.sin(angle) * ph * 0.16,
    });
  }
  const approach = camera.approach;
  const target = approach && panels.find((p) => p.c.name === approach.chr);
  if (target) {
    const g = geometry(w, h, target.c.length, {
      ...state,
      pos: approach.pos,
      span: target.c.length,
    });
    const t = approach.progress,
      left = target.x,
      top = target.y;
    const sx = (g.pw / target.w) ** t,
      sy = (g.ph / target.h) ** t;
    const x = left + (g.left + g.pw / 2 - left) * t,
      y = top + (g.top + g.ph / 2 - top) * t;
    for (const p of panels) {
      p.x = x + (p.x - left) * sx;
      p.y = y + (p.y - top) * sy;
      p.w *= sx;
      p.h *= sy;
      p.skew *= sy * (1 - t);
    }
  }
  return panels
    .filter(
      (p) =>
        !visibleOnly ||
        (p.x + p.w / 2 >= 0 &&
          p.x - p.w / 2 <= w &&
          p.y + p.h / 2 + 16 >= 0 &&
          p.y - p.h / 2 <= h),
    )
    .sort((a, b) => b.z - a.z);
}
export function hitPanel(panels, x, y, labels = false) {
  for (let i = panels.length - 1; i >= 0; i--) {
    const p = panels[i],
      u = (x - p.x) / p.w + 0.5;
    const v = y - (p.y - p.h / 2 + p.skew * u);
    if (u >= 0 && u < 1 && v >= 0 && v <= p.h + (labels ? 13 : 0)) return p;
  }
  return null;
}
export function travelDistance(w, h, p, state) {
  const g = geometry(w, h, p.c.length, { ...state, span: p.c.length });
  return Math.max(0.35, Math.log(Math.max(g.pw / p.w, g.ph / p.h)));
}
export function arena(canvas, ref, textures, state) {
  const { ctx, w, h } = surface(canvas);
  drawGround(ctx, w, h, state.camera.yaw);
  const panels = projectPanels(w, h, ref, state);
  for (const p of panels) {
    ctx.save();
    ctx.translate(p.x - p.w / 2, p.y - p.h / 2);
    ctx.transform(1, p.skew / p.w, 0, 1, 0, 0);
    ctx.fillStyle = "#020a08";
    ctx.fillRect(2, 3, p.w, p.h);
    ctx.fillStyle = "#24382e";
    ctx.fillRect(0, 0, p.w, p.h);
    const texture = textures[p.i];
    // Filter dense posters when shrinking them so small camera movements
    // don't flash between adjacent bases. Enlarged cells keep hard edges.
    ctx.imageSmoothingEnabled =
      p.w * (canvas.width / w) < texture.width &&
      p.h * (canvas.height / h) < texture.height;
    if (ctx.imageSmoothingEnabled) ctx.imageSmoothingQuality = "high";
    ctx.drawImage(texture, 0, 0, p.w, p.h);
    ctx.strokeStyle = "#d8e8ce8a";
    ctx.strokeRect(0, 0, p.w, p.h);
    ctx.fillStyle = ink;
    ctx.font = "10px ui-monospace, monospace";
    ctx.fillText(p.c.label || p.c.name, 0, p.h + 12);
    ctx.restore();
  }
  return panels;
}
export function geometry(w, h, length, state) {
  const top = 58,
    bottom = 38,
    left = Math.min(34, w * 0.05),
    pw = Math.max(1, w - 2 * left),
    ph = Math.max(1, h - top - bottom);
  const wrap = state.rows,
    span = clamp(state.span, 16, length);
  const typical = (wrap * wrap * ph) / pw;
  const bin = Math.max(1, 2 ** Math.floor(Math.log2(span / typical)));
  const sx = span < typical ? Math.sqrt((pw * ph) / span) : pw / wrap;
  const sy = span < typical ? sx : (ph * wrap * bin) / span;
  const focus = Math.floor(state.pos / bin);
  const totalRows = Math.ceil(length / (bin * wrap)),
    nx = pw / sx,
    ny = ph / sy;
  const x0 = clamp((focus % wrap) + 0.5 - nx / 2, 0, Math.max(0, wrap - nx));
  const y0 = clamp(
    Math.floor(focus / wrap) + 0.5 - ny / 2,
    0,
    Math.max(0, totalRows - ny),
  );
  const first = Math.floor(y0),
    last = Math.min(totalRows, Math.ceil(y0 + ny));
  return {
    top,
    left,
    pw,
    ph,
    bin,
    sx,
    sy,
    x0,
    y0,
    first,
    last,
    wrap,
    start: first * wrap * bin,
    end: Math.min(length, last * wrap * bin),
    length,
  };
}
export function intervalSpan(w, h, length, state, start, end) {
  if (end - start === 1) return Math.min(length, 700);
  const g = geometry(w, h, length, state);
  const columns =
    Math.floor(start / g.wrap) === Math.floor((end - 1) / g.wrap)
      ? end - start
      : g.wrap;
  const rows = Math.ceil(end / g.wrap) - Math.floor(start / g.wrap);
  const span = Math.max(
    ((columns + 2) ** 2 * g.ph) / g.pw,
    (Math.min(g.wrap, rows + 2) ** 2 * g.pw) / g.ph,
    (end - start) * 1.25,
  );
  return clamp(span, 64, length);
}
export function point(g, x, y) {
  const row = clamp(Math.floor((y - g.top) / g.sy + g.y0), g.first, g.last - 1);
  const col = clamp(Math.floor((x - g.left) / g.sx + g.x0), 0, g.wrap - 1);
  return clamp((row * g.wrap + col) * g.bin, 0, g.length - 1);
}
export function matrix(canvas, g, texture, state, data, mask) {
  const { ctx, w, h } = surface(canvas);
  ctx.fillStyle = "#13211e";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(g.left, g.top, g.pw, g.ph);
  ctx.clip();
  const x = g.left - g.x0 * g.sx,
    y = g.top + (g.first - g.y0) * g.sy;
  if (texture) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(texture, x, y, g.wrap * g.sx, (g.last - g.first) * g.sy);
  }
  if (texture && g.bin === 1 && data?.bases && g.sx >= 14) {
    ctx.font =
      "600 " +
      Math.min(28, Math.floor(g.sx * 0.62)) +
      "px ui-monospace,monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const colors = state.colors.map((hex) => {
      const [r, g, b] = rgb(hex);
      return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "#15211b" : "#f8fbef";
    });
    for (let row = g.first; row < g.last; row++)
      for (
        let col = Math.floor(g.x0);
        col < Math.min(g.wrap, Math.ceil(g.x0 + g.pw / g.sx));
        col++
      ) {
        const idx = row * g.wrap + col;
        if (idx >= g.length) break;
        const k = idx - data.start,
          code = data.bases[k];
        if (code === undefined) continue;
        ctx.fillStyle = mask && !mask[k] ? "#87988a" : colors[code];
        ctx.fillText(
          BASES[code],
          x + (col + 0.5) * g.sx,
          y + (row - g.first + 0.52) * g.sy,
        );
      }
  }
  if (state.selection) {
    const [a, b] = state.selection,
      first = Math.max(g.first, Math.floor(a / (g.wrap * g.bin))),
      last = Math.min(g.last - 1, Math.floor((b - 1) / (g.wrap * g.bin)));
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    for (let r = first; r <= last; r++) {
      const lo = Math.max(0, Math.floor(a / g.bin) - r * g.wrap),
        hi = Math.min(g.wrap, Math.ceil(b / g.bin) - r * g.wrap);
      ctx.strokeRect(
        x + lo * g.sx,
        y + (r - g.first) * g.sy,
        Math.max(1, (hi - lo) * g.sx),
        Math.max(1, g.sy),
      );
    }
  }
  ctx.restore();
  if (!texture) {
    ctx.fillStyle = ink;
    ctx.font = "13px ui-monospace,monospace";
    ctx.fillText("Loading reference…", g.left, h / 2);
  }
}
