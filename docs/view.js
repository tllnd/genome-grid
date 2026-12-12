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

export function summary(source, res, a, b, length, colors, blend) {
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
    const key = colors.join("") + this.blend;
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
  posterAnchor(panel, position, colors) {
    const texture = this.posters(colors)[panel.i];
    const bin = panel.c.posterBases ? 1 : panel.c.tiny ? FINE : COARSE;
    const cell = Math.floor(position / bin);
    return {
      posterU: (cell % texture.width + 0.5) / texture.width,
      posterV: (Math.floor(cell / texture.width) + 0.5) / texture.height,
    };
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
      g.colStart,
      g.colEnd,
      state.colors.join(""),
      this.blend,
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
    const columns = g.colEnd - g.colStart;
    const img = tile(columns, g.last - g.first, (i) => {
      const row = g.first + Math.floor(i / columns);
      const col = g.colStart + i % columns;
      const pos = (row * g.wrap + col) * g.bin,
        end = Math.min(c.length, pos + g.bin);
      if (pos < 0 || pos >= end) return null;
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
  drawArena(canvas, state, detail) {
    return arena(canvas, this.ref, this.posters(state.colors), state, detail);
  }
  async draw(canvas, state, stillCurrent) {
    if (!state.chr) {
      const a = state.camera.approach;
      let painted;
      const panels = this.drawArena(canvas, state, (c, g) => {
        const cached = this.data;
        painted = cached?.key.startsWith(c.name + "/") &&
          (!cached.bases || (cached.start <= g.start && cached.start + cached.bases.length >= g.end))
          ? cached : { key: c.name + "/loading", source: c.coarse, res: COARSE };
        return this.raster(c, g, state, painted).img;
      });
      const p = a && panels.find((p) => p.c.name === a.chr);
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
      if (!p?.detail) {
        this.clear();
        return result;
      }
      const data = await this.detail(p.c, p.detail.geometry, "");
      if (!stillCurrent()) return null;
      if (data !== painted && (data.res !== painted.res || data.bases || painted.bases))
        this.drawArena(canvas, state, (c, g) => this.raster(c, g, state, data).img);
      return result;
    }
    const c = this.ref.chromosomes.find((c) => c.name === state.chr);
    const { w, h, fullBleed } = surface(canvas),
      g = geometry(w, h, c.length, state, fullBleed);
    const data = await this.detail(c, g, state.motif);
    if (!stillCurrent()) return null;
    const { img, mask } = this.raster(c, g, state, data);
    matrix(canvas, g, img, state, data, mask);
    const resolution = data.bases ? g.bin : Math.max(g.bin, data.res);
    return {
      c, g,
      scale:
        number(resolution) +
        " bp / " +
        (resolution > g.bin ? "summary" : "cell"),
      hint: c.name + " · " + number(g.start + 1) + "–" + number(g.end),
      exact: resolution === 1,
    };
  }
}
