import { BASES, clamp } from "./reference.mjs";
import { landscape } from "./landscape.js";
const ink = "#c9d8ed";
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
  return { ctx, w, h, fullBleed: canvas.dataset.fullBleed === "true" };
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
// Fit the largest readable posters that leave space for their captions.
// A centered final row also keeps small assemblies near the camera axis.
function gallery(w, h, count) {
  const caption = w < 600 || h < 500 ? 16 : 22;
  // Account for the top toolbar and the extra height of the outer columns.
  const lift = Math.max(0, 60 - 0.07 * h);
  const available = Math.min(h * 0.72, (h - 100) / 1.12);
  let best = 0, cols, rows;
  for (let n = 1; n <= count; n++) {
    const m = Math.ceil(count / n);
    const width = Math.min(w * 0.8 / n, (available / m - caption) * 1.26);
    if (width > best || !cols) {
      best = width;
      cols = n;
      rows = m;
    }
  }
  const width = Math.min(Math.max(12, best), w * 0.58, h * 0.62);
  const dx = Math.min(w * 0.94 / cols, width * 1.55);
  const dy = Math.min(available / rows, width * 0.99 + caption);
  const center = Math.min(h * 0.46 + lift, h - 38 - dy * rows * 0.56);
  return { cols, rows, width, dx, dy, caption, center };
}

export function projectPanels(w, h, ref, state, visibleOnly = true, fullBleed = false) {
  const camera = state.camera;
  const count = ref.chromosomes.length;
  const { cols, rows, width, dx, dy, caption, center } = gallery(w, h, count);
  const maxLength = Math.max(...ref.chromosomes.map((c) => c.length));
  const panels = [];
  for (let i = 0; i < count; i++) {
    const c = ref.chromosomes[i];
    const r = Math.floor(i / cols);
    const rowCount = Math.min(cols, count - r * cols);
    const offset = ((i % cols) - (rowCount - 1) / 2) * dx;
    const focal = w * 0.88;
    const angle = Math.atan(offset / focal) - camera.yaw;
    const z = Math.cos(angle) * 6 + camera.distance;
    if (z < 1) continue;
    const perspective = 6 / z;
    const x = w / 2 + Math.sin(angle) * focal * perspective;
    const y = center - caption / 2 +
      ((r - (rows - 1) / 2) * dy + camera.pitch * h * 0.21) * perspective;
    // Compress the range of sizes so even the shortest sequence has a
    // legible, selectable face. The caption gives the actual sequence length.
    const scale = 0.56 + 0.44 * Math.sqrt(c.length / maxLength);
    const ph = width / 1.5 * scale * perspective;
    const pw = ph * 1.5 * Math.max(0.35, Math.cos(angle));
    const skew = -Math.sin(angle) * ph * 0.24;
    panels.push({
      c, i, x, y: y - skew / 2, w: pw, h: ph, z, skew,
      caption: Math.max(12, caption * Math.min(1, perspective)),
      labelWidth: Math.max(pw, dx * 0.9 * Math.min(1, perspective)),
    });
  }
  const approach = camera.approach;
  const target = approach && panels.find((p) => p.c.name === approach.chr);
  if (target) {
    const fitted = {
      ...state,
      pos: approach.pos,
      span: target.c.length,
      matrixAnchor: approach.anchor,
    };
    const g = geometry(w, h, target.c.length, fitted, fullBleed);
    const t = approach.progress;
    const left = target.x, top = target.y;
    const sx = (g.pw / target.w) ** t, sy = (g.ph / target.h) ** t;
    const a = approach.anchor;
    const pw = target.w * sx, ph = target.h * sy;
    const cell = a ? a.base / g.bin : 0;
    const endU = a ? (cell % g.wrap - g.x0) / g.nx : 0.5;
    const endV = a ? (Math.floor(cell / g.wrap) + a.rowFraction - g.y0) / g.ny : 0.5;
    const u = a ? a.posterU + (endU - a.posterU) * t : 0.5;
    const v = a ? a.posterV + (endV - a.posterV) * t : 0.5;
    const x = a ? g.left + (a.u + (endU - a.u) * t) * g.pw + (0.5 - u) * pw
      : left + (g.left + g.pw / 2 - left) * t;
    const y = a ? g.top + (a.v + (endV - a.v) * t) * g.ph + (0.5 - v) * ph - target.skew * sy * (1 - t) * u
      : top + (g.top + g.ph / 2 - top) * t;
    for (const p of panels) {
      p.x = x + (p.x - left) * sx;
      p.y = y + (p.y - top) * sy;
      p.w *= sx;
      p.labelWidth *= sx;
      p.h *= sy;
      p.skew *= sy * (1 - t);
    }
    // Both textures share the border. Place the two versions of the
    // genomic anchor at the same local point inside that border.
    if (a) target.poster = { sourceU: a.posterU, sourceV: a.posterV, u, v };
    if (t >= 0.45) target.detail = {
      alpha: clamp((t - 0.45) / 0.55, 0, 1),
      geometry: a ? projectMatrixAnchor(g, { ...a, u, v }) : g,
    };
  }
  return panels
    .filter(
      (p) =>
        !visibleOnly ||
        (p.x + p.w / 2 >= 0 &&
          p.x - p.w / 2 <= w &&
          p.y + p.h / 2 + Math.max(0, p.skew) + p.caption >= 0 &&
          p.y - p.h / 2 + Math.min(0, p.skew) <= h),
    )
    .sort((a, b) => b.z - a.z);
}
export function hitPanel(panels, x, y, labels = false) {
  // At the far end of a zoom a caption can reach the next row. Give the
  // visible cells priority so a click and a wheel gesture agree.
  let caption = null;
  for (let i = panels.length - 1; i >= 0; i--) {
    const p = panels[i],
      u = (x - p.x) / p.w + 0.5;
    const v = y - (p.y - p.h / 2 + p.skew * u);
    if (u >= 0 && u < 1 && v >= 0 && v <= p.h) return p;
    if (labels && !caption && Math.abs(x - p.x) <= p.labelWidth / 2 &&
        v > p.h && v <= p.h + p.caption) caption = p;
  }
  return caption;
}
export function travelDistance(w, h, p, state, fullBleed) {
  const g = geometry(w, h, p.c.length, { ...state, span: p.c.length }, fullBleed);
  return Math.max(0.35, Math.log(Math.max(g.pw / p.w, g.ph / p.h)));
}
function paintPoster(ctx, texture, p) {
  if (!p.poster) {
    ctx.drawImage(texture, 0, 0, p.w, p.h);
    return;
  }
  const { sourceU, sourceV, u, v } = p.poster;
  const split = (n, fraction) => [0, n * clamp(fraction, 0.001, 0.999), n];
  const sx = split(texture.width, sourceU), sy = split(texture.height, sourceV);
  const dx = split(p.w, u), dy = split(p.h, v);
  for (let x = 0; x < 2; x++)
    for (let y = 0; y < 2; y++)
      ctx.drawImage(texture, sx[x], sy[y], sx[x + 1] - sx[x], sy[y + 1] - sy[y],
        dx[x], dy[y], dx[x + 1] - dx[x], dy[y + 1] - dy[y]);
}
function shortLength(length) {
  if (length < 1000) return length + " bp";
  const mb = length >= 1e6;
  const value = length / (mb ? 1e6 : 1e3);
  return +value.toFixed(value < 10 ? 1 : 0) + (mb ? " Mb" : " kb");
}

function caption(ctx, p) {
  let name = p.c.label || p.c.name;
  const length = shortLength(p.c.length);
  const size = clamp(Math.round(p.caption * 0.6), 9, 13);
  const bottom = p.h + p.caption - (p.caption < 15 ? 1 : 3);
  const space = Math.min(p.w + 22, p.labelWidth);
  ctx.font = "600 " + size + "px Menlo, Consolas, monospace";
  const label = ctx.measureText(name).width;
  if (label > p.labelWidth) {
    // Preserve identifying suffixes of long scaffold IDs on narrow screens.
    const chars = Math.max(2, Math.floor(name.length * p.labelWidth / label) - 1);
    name = name.slice(0, Math.floor(chars / 2)) + "…" + name.slice(-Math.ceil(chars / 2));
  }
  const needed = label + 10 + length.length * 6.7;
  const both = space >= needed && size >= 10;
  const inset = Math.min(0, (p.w - needed) / 2);
  ctx.shadowColor = "#020817";
  ctx.shadowBlur = 4;
  ctx.fillStyle = "#ecf8ff";
  ctx.textAlign = both ? "left" : "center";
  ctx.fillText(name, both ? inset : p.w / 2, bottom, p.labelWidth);
  if (both) {
    ctx.font = "11px Menlo, Consolas, monospace";
    ctx.fillStyle = "#adc6db";
    ctx.textAlign = "right";
    ctx.fillText(length, p.w - inset, bottom);
  }
}

export function arena(canvas, ref, textures, state, detail) {
  const { ctx, w, h, fullBleed } = surface(canvas);
  landscape(ctx, w, h, state.camera);
  const panels = projectPanels(w, h, ref, state, true, fullBleed);
  for (const p of panels) {
    ctx.save();
    ctx.translate(p.x - p.w / 2, p.y - p.h / 2);
    ctx.transform(1, p.skew / p.w, 0, 1, 0, 0);
    const edge = clamp(p.w * 0.025, 1, 4);
    // Recess the back edge toward the center of the curved wall.
    const side = clamp(p.skew / p.h * p.w * 0.36, -7, 7);
    ctx.shadowColor = "#020412";
    ctx.shadowBlur = 14 * canvas.width / w;
    ctx.fillStyle = "#244359";
    ctx.fillRect(-edge + side, 2 - edge, p.w + edge * 2, p.h + edge * 2);
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#020915";
    ctx.fillRect(-edge, -edge, p.w + edge * 2, p.h + edge * 2);
    ctx.strokeStyle = "#8adade91";
    ctx.strokeRect(-edge, -edge, p.w + edge * 2, p.h + edge * 2);
    ctx.fillStyle = "#13212a";
    ctx.fillRect(0, 0, p.w, p.h);
    const texture = textures[p.i];
    // Filter dense posters when shrinking them so small camera movements
    // don't flash between adjacent bases. Enlarged cells keep hard edges.
    ctx.imageSmoothingEnabled =
      p.w * (canvas.width / w) < texture.width &&
      p.h * (canvas.height / h) < texture.height;
    if (ctx.imageSmoothingEnabled) ctx.imageSmoothingQuality = "high";
    paintPoster(ctx, texture, p);
    if (p.detail && detail) {
      const { geometry: g, alpha } = p.detail;
      const img = detail(p.c, g);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, p.w, p.h);
      ctx.clip();
      ctx.scale(p.w / g.pw, p.h / g.ph);
      ctx.globalAlpha = alpha;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, (g.colStart - g.x0) * g.sx, (g.first - g.y0) * g.sy,
        (g.colEnd - g.colStart) * g.sx, (g.last - g.first) * g.sy);
      ctx.restore();
    }
    ctx.fillStyle = "#c7ffffcc";
    for (const x of [-edge, p.w + edge - 5]) {
      ctx.fillRect(x, -edge - 1, 5, 2);
      ctx.fillRect(x, p.h + edge - 1, 5, 2);
    }
    caption(ctx, p);
    ctx.restore();
  }
  return panels;
}
export function geometry(w, h, length, state, fullBleed = false) {
  const top = fullBleed ? 0 : 58,
    bottom = fullBleed ? 0 : 38,
    left = fullBleed ? 0 : Math.min(34, w * 0.05),
    pw = Math.max(1, w - 2 * left),
    ph = Math.max(1, h - top - bottom);
  const wrap = state.rows,
    span = clamp(state.span, 16, length);
  const rowCellSize = pw / wrap,
    squareRowSpan = (wrap * wrap * ph) / pw;
  const bin = Math.max(1, 2 ** Math.floor(Math.log2(span / squareRowSpan)));
  // A short chromosome can fit vertically before its entire row fits across.
  // Once all its rows are visible, the remaining zoom reveals more columns.
  let sx = span < squareRowSpan
    ? Math.min(Math.sqrt((pw * ph) / span), rowCellSize * (length / span))
    : rowCellSize;
  let sy = span < squareRowSpan ? sx : (ph * wrap * bin) / span;
  const focus = Math.floor(state.pos / bin);
  const totalRows = Math.ceil(length / (bin * wrap));
  const columns = Math.min(wrap, Math.ceil(length / bin));
  if (fullBleed) {
    sx = Math.max(sx, pw / columns);
    sy = Math.max(sy, ph / totalRows);
  }
  const nx = pw / sx, ny = ph / sy;
  let x0 = clamp((focus % wrap) + 0.5 - nx / 2, 0, Math.max(0, wrap - nx));
  let y0 = clamp(
    Math.floor(focus / wrap) + 0.5 - ny / 2,
    0,
    Math.max(0, totalRows - ny),
  );
  const g = { top, left, pw, ph, bin, sx, sy, x0, y0, wrap, nx, ny, length,
    fullRowSpan: Math.min(length, squareRowSpan), columns, totalRows, fullBleed };
  return projectMatrixAnchor(g, state.matrixAnchor, fullBleed);
}
function projectMatrixAnchor(g, anchor, bounded = false) {
  let { x0, y0 } = g;
  if (anchor) {
    const { base, rowFraction, u, v } = anchor;
    const cell = base / g.bin;
    x0 = cell % g.wrap - u * g.nx;
    y0 = Math.floor(cell / g.wrap) + rowFraction - v * g.ny;
  }
  if (bounded) {
    x0 = clamp(x0, 0, Math.max(0, g.columns - g.nx));
    y0 = clamp(y0, 0, Math.max(0, g.totalRows - g.ny));
  }
  const first = clamp(Math.floor(y0), 0, g.totalRows - 1);
  const last = clamp(Math.ceil(y0 + g.ny), first + 1, g.totalRows);
  // The regular camera can cross a row seam to keep the pointed base fixed
  // when a zoom changes the bin size. Read the adjacent cells in sequence
  // order to fill that part of the window.
  const colStart = Math.floor(x0);
  const colEnd = Math.max(colStart + 1, Math.ceil(x0 + g.nx));
  return { ...g, x0, y0, first, last, colStart, colEnd,
    start: clamp((first * g.wrap + colStart) * g.bin, 0, g.length - 1),
    end: clamp(((last - 1) * g.wrap + colEnd) * g.bin, 1, g.length),
  };
}
export function intervalSpan(w, h, length, state, start, end, fullBleed) {
  if (end - start === 1) return Math.min(length, 700);
  const g = geometry(w, h, length, state, fullBleed);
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
  const row = clamp(Math.floor((y - g.top) / g.sy + g.y0), 0, Math.ceil(g.length / (g.wrap * g.bin)) - 1);
  const col = clamp(Math.floor((x - g.left) / g.sx + g.x0), g.colStart, g.colEnd - 1);
  return clamp((row * g.wrap + col) * g.bin, 0, g.length - 1);
}

// Cell offsets can be fractional when a genomic boundary falls inside a bin.
export function* intervalRows(g, start, end, left = g.x0, right = g.x0 + g.nx) {
  const first = Math.max(g.first, Math.floor((start - right) / g.wrap) + 1);
  const last = Math.min(g.last, Math.ceil((end - left) / g.wrap));
  for (let row = first; row < last; row++) {
    const rowStart = start - row * g.wrap;
    const rowEnd = end - row * g.wrap;
    const lo = Math.max(left, rowStart);
    const hi = Math.min(right, rowEnd);
    if (hi > lo) yield { row, lo, hi };
  }
}

export function matrix(canvas, g, texture, state, data, mask) {
  const { ctx, w, h } = surface(canvas);
  ctx.fillStyle = "#070f1b";
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(g.left, g.top, g.pw, g.ph);
  ctx.clip();
  const x = g.left - g.x0 * g.sx,
    y = g.top + (g.first - g.y0) * g.sy;
  if (texture) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(texture, x + g.colStart * g.sx, y,
      (g.colEnd - g.colStart) * g.sx, (g.last - g.first) * g.sy);
  }
  if (texture && g.bin === 1 && data?.bases && g.sx >= 14) {
    ctx.font =
      "600 " +
      Math.min(28, Math.floor(g.sx * 0.62)) +
      "px Menlo, Consolas, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const colors = state.colors.map((hex) => {
      const [r, g, b] = rgb(hex);
      return 0.299 * r + 0.587 * g + 0.114 * b > 140 ? "#15211b" : "#f8fbef";
    });
    for (let row = g.first; row < g.last; row++)
      for (let col = g.colStart; col < g.colEnd; col++) {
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
  if (state.selection && state.showSelectionFrame) {
    const [a, b] = state.selection;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1.5;
    for (const { row, lo, hi } of intervalRows(g, Math.floor(a / g.bin), Math.ceil(b / g.bin), g.colStart, g.colEnd)) {
      ctx.strokeRect(
        x + lo * g.sx,
        y + (row - g.first) * g.sy,
        Math.max(1, (hi - lo) * g.sx),
        Math.max(1, g.sy),
      );
    }
  }
  ctx.restore();
  if (!texture) {
    ctx.fillStyle = ink;
    ctx.font = "13px Menlo, Consolas, monospace";
    ctx.fillText("Loading reference…", g.left, h / 2);
  }
}
