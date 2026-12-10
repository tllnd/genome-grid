import {
  BLOCK,
  COARSE,
  FINE,
  clamp,
  number,
  sequence,
  frequencies,
  motifMask,
} from "./reference.mjs";
import {
  arena,
  composition,
  geometry,
  matrix,
  rgb,
  surface,
  tile,
} from "./graphics.js";

function summary(source, res, a, b, length, colors, blend) {
  const counts = [0, 0, 0, 0];
  let pos = a;
  while (pos < b) {
    const i = Math.floor(pos / res),
      end = Math.min(b, (i + 1) * res, length),
      weight = end - pos;
    for (let j = 0; j < 4; j++) counts[j] += source[i * 4 + j] * weight;
    pos = end;
  }
  return composition(counts, 255 * (b - a), colors, blend);
}

export class View {
  constructor(ref, blend = false) {
    this.ref = ref;
    this.blend = blend;
    this.jobs = 0;
  }
  clear() {
    this.controller?.abort();
    this.jobs++;
    this.request = null;
  }
  posters(colors) {
    const key = colors.join("");
    if (this.posterKey === key) return this.panels;
    const palette = colors.map(rgb);
    this.posterKey = key;
    this.panels = this.ref.chromosomes.map((c) => {
      if (c.posterBases) {
        const bases = c.posterBases;
        const w = Math.ceil(Math.sqrt(bases.length * 1.5));
        return tile(w, Math.ceil(bases.length / w), (i) => palette[bases[i]]);
      }
      const src = c.tiny ?? c.coarse,
        count = src.length / 4;
      const w = Math.ceil(Math.sqrt(count * 1.5)),
        h = Math.ceil(count / w);
      return tile(w, h, (i) =>
        i < count
          ? composition(src.subarray(i * 4, i * 4 + 4), 255, palette, this.blend)
          : null,
      );
    });
    return this.panels;
  }
  panelPosition(panel, x, y) {
    const texture = this.panels[panel.i];
    const u = clamp((x - panel.x) / panel.w + 0.5, 0, 0.999999);
    const v = clamp(
      (y - panel.y + panel.h / 2 - panel.skew * u) / panel.h,
      0,
      0.999999,
    );
    const bin = panel.c.posterBases ? 1 : panel.c.tiny ? FINE : COARSE;
    return Math.min(
      panel.c.length - 1,
      (Math.floor(v * texture.height) * texture.width +
        Math.floor(u * texture.width)) *
        bin +
        Math.floor(bin / 2),
    );
  }
  async loadSmall() {
    const small = this.ref.chromosomes.filter((c) => c.coarse.length / 4 < 36);
    await Promise.all(
      small.map(async (c) => {
        if (c.length <= 32768)
          c.posterBases ??= await sequence(this.ref, c, 0, c.length);
        else c.tiny ??= await frequencies(this.ref, c);
      }),
    );
    this.posterKey = "";
  }
  async detail(c, g, motif) {
    const pad = motif.length,
      a = Math.max(0, g.start - pad),
      b = Math.min(c.length, g.end + pad);
    const exact = b - a <= 3 * BLOCK && g.bin < FINE;
    const start = exact ? Math.floor(a / BLOCK) * BLOCK : 0,
      end = exact ? Math.min(c.length, Math.ceil(b / BLOCK) * BLOCK) : 0;
    const type = exact ? "exact" : g.bin < COARSE ? "fine" : "coarse";
    const key = [c.name, type, start, end].join("/");
    if (this.data?.key === key) return this.data;
    if (this.request?.key === key) return this.request.promise;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    const task = ++this.jobs;
    const promise = (async () => {
      let result = { key, type, start, source: c.coarse, res: COARSE };
      if (exact)
        result.bases = await sequence(
          this.ref,
          c,
          start,
          end,
          controller.signal,
        );
      else if (type === "fine") {
        result.source = await frequencies(this.ref, c, controller.signal);
        result.res = FINE;
      }
      if (task !== this.jobs)
        throw new DOMException("View changed", "AbortError");
      this.data = result;
      return result;
    })();
    this.request = { key, promise };
    try {
      return await promise;
    } finally {
      if (this.request?.key === key && task === this.jobs) this.request = null;
    }
  }
  raster(c, g, state, data) {
    const key = [
      data.key,
      g.bin,
      g.wrap,
      g.first,
      g.last,
      state.colors.join(""),
      state.motif,
    ].join("/");
    if (key === this.rasterKey) return this.texture;
    const colors = state.colors.map(rgb);
    const faded = colors.map((color) => color.map((v) => v * 0.26 + 10));
    let mask = null;
    if (data.bases && state.motif && g.bin === 1) {
      if (this.maskData !== data || this.pattern !== state.motif) {
        this.mask = motifMask(data.bases, state.motif);
        this.maskData = data;
        this.pattern = state.motif;
      }
      mask = this.mask;
    }
    this.rasterKey = key;
    let lastSummaryBin = -1, summaryColor;
    const img = tile(g.wrap, g.last - g.first, (i) => {
      const pos = g.start + i * g.bin,
        end = Math.min(c.length, pos + g.bin);
      if (pos >= end) return null;
      if (!data.bases) {
        // Both bin sizes are aligned powers of two. Smaller cells within a
        // summary share its color, and larger cells always start a new bin.
        const bin = Math.floor(pos / data.res);
        if (bin !== lastSummaryBin) {
          summaryColor = summary(data.source, data.res, pos, end, c.length, colors, this.blend);
          lastSummaryBin = bin;
        }
        return summaryColor;
      }
      const a = pos - data.start;
      if (g.bin === 1)
        return mask && !mask[a] ? faded[data.bases[a]] : colors[data.bases[a]];
      const hist = [0, 0, 0, 0];
      for (let j = a; j < a + end - pos; j++) {
        const b = data.bases[j];
        if (b < 4) hist[b]++;
      }
      return composition(hist, end - pos, colors, this.blend);
    });
    this.texture = { img, mask };
    return this.texture;
  }
  drawOverview(canvas, state, c, g) {
    const data = { key: c.name + "/loading", source: c.coarse, res: COARSE };
    const { img } = this.raster(c, g, state, data);
    matrix(canvas, g, img, state, data, null);
  }
  drawArena(canvas, state) {
    return arena(canvas, this.ref, this.posters(state.colors), state);
  }
  async draw(canvas, state, stillCurrent) {
    if (!state.chr) {
      const panels = this.drawArena(canvas, state);
      const a = state.camera.approach,
        p = a && panels.find((p) => p.c.name === a.chr);
      const result = {
        panels,
        scale:
          this.ref.chromosomes.length +
          " " +
          this.ref.unit +
          (this.ref.chromosomes.length === 1 ? "" : "s"),
        hint: a
          ? "Approaching " + (p?.c.label || a.chr)
          : "Drag to look around · Zoom into a " + this.ref.unit,
      };
      if (!p || a.progress < 0.45) {
        this.clear();
        return result;
      }
      const { ctx, w, h } = surface(canvas),
        c = p.c;
      const g = geometry(w, h, c.length, {
        ...state,
        pos: a.pos,
        span: c.length,
      });
      // The incoming texture uses the exact layout of the first selected frame.
      // Paint a coarse preview immediately while finer data arrives.
      const paint = (data) => {
        const { img } = this.raster(c, g, state, data);
        ctx.save();
        ctx.translate(p.x - p.w / 2, p.y - p.h / 2);
        ctx.transform(1, p.skew / p.w, 0, 1, 0, 0);
        ctx.scale(p.w / g.pw, p.h / g.ph);
        ctx.beginPath();
        ctx.rect(0, 0, g.pw, g.ph);
        ctx.clip();
        ctx.globalAlpha = clamp((a.progress - 0.45) / 0.55, 0, 1);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(
          img,
          -g.x0 * g.sx,
          (g.first - g.y0) * g.sy,
          g.wrap * g.sx,
          (g.last - g.first) * g.sy,
        );
        ctx.restore();
      };
      if (!this.data || !this.data.key.startsWith(c.name + "/"))
        paint({ key: c.name + "/loading", source: c.coarse, res: COARSE });
      const data = await this.detail(c, g, "");
      if (!stillCurrent()) return null;
      paint(data);
      return result;
    }
    const c = this.ref.chromosomes.find((c) => c.name === state.chr);
    const { w, h } = surface(canvas),
      g = geometry(w, h, c.length, state);
    const data = await this.detail(c, g, state.motif);
    if (!stillCurrent()) return null;
    const { img, mask } = this.raster(c, g, state, data);
    matrix(canvas, g, img, state, data, mask);
    const resolution = data.bases ? g.bin : Math.max(g.bin, data.res);
    return {
      g,
      scale:
        number(resolution) +
        " bp / " +
        (resolution > g.bin ? "summary" : "cell"),
      hint: c.name + " · " + number(g.start + 1) + "–" + number(g.end),
      exact: resolution === 1,
    };
  }
}
