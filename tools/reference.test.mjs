import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  catalog,
  sequence,
  BASES,
  BLOCK,
  parsePosition,
  motifMask,
  palettes,
  loadLibrary,
  COARSE,
  FINE,
} from "../docs/reference.mjs";
import { paletteGroups } from "../docs/palettes.mjs";
import { initial, checked, at } from "../docs/flight.mjs";
import {
  composition,
  geometry,
  hitPanel,
  intervalSpan,
  projectPanels,
  rgb,
  travelDistance,
} from "../docs/graphics.js";
import { zoomStep } from "../docs/zoom.mjs";

const local = new URL("../docs/", import.meta.url);
const text = (b) => Array.from(b, (code) => BASES[code]).join("");
// The adapter serves the distributed assets. The external 2bit request uses
// independently known packed bytes, with surrounding sequence deliberately blank.
globalThis.fetch = async (url, options = {}) => {
  if (url.startsWith("./"))
    return new Response(await readFile(new URL(url, local)));
  assert.equal(
    url,
    "https://genome-browser.s3.us-east-1.amazonaws.com/gbdb/hg38/hg38.2bit",
  );
  const start = Math.floor(54999984 / BLOCK) * BLOCK;
  const first = 2673263 + start / 4,
    last = first + BLOCK / 4 - 1;
  assert.equal(options.headers.Range, "bytes=" + first + "-" + last);
  const packed = new Uint8Array(BLOCK / 4);
  const expected = "TGGGAAGAGCACTGGTTTGGGAGTCCTGAGTT";
  for (let j = 0; j < expected.length; j++) {
    const i = 54999984 - start + j;
    packed[i >> 2] |= "TCAG".indexOf(expected[j]) << (6 - 2 * (i % 4));
  }
  return new Response(packed, {
    status: 206,
    headers: {
      "Content-Range": "bytes " + first + "-" + last + "/858834901",
      ETag: '"7eda1d4c8dac797a97e4b5b3e7f5b222-103"',
    },
  });
};
test("coordinates are one-based inclusive, bounded, and assembly-specific", async () => {
  const r = await catalog("hg38");
  const c = r.chromosomes[0];
  assert.equal(c.length, 248956422);
  assert.equal(r.chromosomes.length, 25);
  assert.deepEqual(parsePosition("1:248,956,422", r.chromosomes), {
    c,
    start: 248956421,
    end: 248956422,
  });
  assert.deepEqual(parsePosition("chr1:1–8", r.chromosomes), {
    c,
    start: 0,
    end: 8,
  });
  for (const bad of [
    "chr1:0",
    "chr1:2-1",
    "chr1:248956423",
    "chr1:1,20",
    "chrI:12",
  ])
    assert.throws(() => parsePosition(bad, r.chromosomes));
});
test("every palette has a unique name and editable, distinct colors for T, C, A, G and N", () => {
  const names = Object.values(paletteGroups).flatMap(group => Object.keys(group));
  assert.deepEqual(names, Object.keys(palettes));
  for (const name of names) {
    const colors = palettes[name];
    assert.equal(colors.length, BASES.length, name);
    assert.equal(new Set(colors).size, BASES.length, name);
    for (const hex of colors) assert.match(hex, /^#[0-9a-f]{6}$/, name);
  }
});
test("grouped cells use the dominant base, its lead, and the original tie order by default", () => {
  const colors = palettes["Field notes"].map(rgb);
  assert.deepEqual(composition([0, 0, 8, 1], 9, colors), colors[2]);
  assert.deepEqual(composition([4, 4, 0, 0], 8, colors), colors[0].map(v => v * 0.58));
  const strength = 0.58 + 2.7 / 15;
  assert.deepEqual(composition([3, 5, 4, 3], 15, colors), colors[1].map(v => v * strength));
  assert.deepEqual(composition([2, 0, 0, 0], 4, colors), colors[4]);
});
test("blended cells average their individual base colors, including unknowns", () => {
  const colors = palettes["Field notes"].map(rgb);
  const bases = [0, 1, 2, 2, 2, 3, 4, 4];
  const average = [0, 1, 2].map(channel =>
    bases.reduce((sum, base) => sum + colors[base][channel], 0) / bases.length,
  );
  assert.deepEqual(composition([1, 1, 3, 1], bases.length, colors, true), average);
  assert.deepEqual(composition([0, 0, 32, 0], 32, colors, true), colors[2]);
  assert.deepEqual(composition([0, 0, 0, 0], 32, colors, true), colors[4]);
});
test("rounding a frequency summary above its total preserves the relative mix", () => {
  const colors = palettes["Ultraviolet"].map(rgb);
  assert.deepEqual(
    composition(Uint8Array.of(64, 64, 64, 64), 255, colors, true),
    composition([1, 1, 1, 1], 4, colors, true),
  );
});
test("human gaps retain Ns and an interior block uses the correct byte offsets", async () => {
  const r = await catalog("hg38"),
    c = r.chromosomes[0];
  assert.equal(text(await sequence(r, c, 9997, 10012)), "NNNTAACCCTAACCC");
  assert.equal(text(await sequence(r, c, c.length - 4, c.length)), "NNNN");
  assert.equal(
    text(await sequence(r, c, 54999984, 55000016)),
    "TGGGAAGAGCACTGGTTTGGGAGTCCTGAGTT",
  );
});
test("wrong mirror versions and misaligned ranges cannot supply sequence", async (t) => {
  const r = await catalog("hg38"),
    c = r.chromosomes[0],
    first = c.offset + BLOCK / 4;
  const expectedRange =
    "bytes " + first + "-" + (first + BLOCK / 4 - 1) + "/" + r.remote.size;
  for (const headers of [
    { "Content-Range": expectedRange, ETag: '"other-version"' },
    { "Content-Range": "bytes 0-65535/858834901", ETag: r.remote.etag },
  ]) {
    t.mock.method(
      globalThis,
      "fetch",
      async () =>
        new Response(new Uint8Array(BLOCK / 4), { status: 206, headers }),
    );
    await assert.rejects(
      sequence(r, c, BLOCK, BLOCK + 4),
      /unexpected reference/,
    );
    t.mock.restoreAll();
  }
});
test("home previews contain the exact interval they open", async () => {
  for (const id of ["hg38", "sacCer3"]) {
    const r = await catalog(id),
      c = r.chromosomes[0],
      start = id === "hg38" ? 10000 : 0;
    const sample = (
      await readFile(new URL("data/" + id + "/preview.txt", local), "utf8")
    ).trim();
    assert.equal(sample, text(await sequence(r, c, start, start + 61 * 8)));
  }
});
test("last bases of yeast chrI match an independent UCSC sequence API interval", async () => {
  const r = await catalog("sacCer3"),
    c = r.chromosomes[0];
  assert.equal(r.chromosomes.length, 17);
  assert.equal(c.length, 230218);
  assert.equal(
    text(await sequence(r, c, 230190, 230218)),
    "GGTGTGGTGTGGGTGTGGTGTGTGTGGG",
  );
});
test("a motif spanning a data-block boundary is visible across rows", async () => {
  const r = await catalog("sacCer3"),
    c = r.chromosomes.find((c) => c.name === "chrIV");
  const data = await sequence(r, c, BLOCK - 6, BLOCK + 6);
  // Expected sequence from the separately distributed R64-1-1 FASTA.
  assert.equal(text(data), "CTCATTGCTGGA");
  const motif = text(data.subarray(4, 10));
  assert.deepEqual(
    [...motifMask(data, motif).slice(4, 10)],
    [1, 1, 1, 1, 1, 1],
  );
  assert.deepEqual(
    [...motifMask(Uint8Array.of(2, 2, 2, 2), "AAA")],
    [1, 1, 1, 1],
  );
});
test("large coordinate jumps pull back and preserve endpoints", async () => {
  const r = await catalog("hg38"),
    a = {
      ...initial("hg38", palettes["Field notes"]),
      chr: "chr1",
      pos: 10000,
      span: 700,
    };
  const b = { ...a, pos: 55000000 };
  assert.deepEqual(at(a, b, 0, r).state, a);
  assert.deepEqual(at(a, b, 1, r).state, b);
  assert(at(a, b, 0.5, r).state.span > 10000000);
  assert.deepEqual(checked(b, r), b);
  assert.throws(() => checked({ ...b, pos: 248956422 }, r));
  assert.throws(() => checked({ ...b, selection: [2, 2] }, r));
});
test("coordinate ranges fit the visible matrix including a row wrap", () => {
  const w = 1160,
    h = 800,
    len = 248956422;
  for (const [a, b] of [
    [10005, 10195],
    [21233, 23233],
    [0, 161],
    [8700000, 19200000],
  ]) {
    const s = { pos: Math.floor((a + b - 1) / 2), rows: 128, span: len };
    s.span = intervalSpan(w, h, len, s, a, b);
    const g = geometry(w, h, len, s);
    for (const pos of [a, b - 1]) {
      const cell = Math.floor(pos / g.bin),
        y = (Math.floor(cell / g.wrap) - g.y0) * g.sy,
        x = ((cell % g.wrap) - g.x0) * g.sx;
      assert(x >= -0.001 && x < g.pw + 0.001);
      assert(y >= -0.001 && y < g.ph + 0.001);
    }
  }
});

test("a full row fits at the first suitable zoom on long and short chromosomes", () => {
  for (const [w, h] of [[1100, 730], [375, 490]]) {
    for (const length of [248956422, 5386]) {
      const state = { rows: 340, pos: length - 1, span: 16 };
      const { fullRowSpan } = geometry(w, h, length, state);
      assert(fullRowSpan <= length);
      const fit = geometry(w, h, length, { ...state, span: fullRowSpan });
      assert.equal(fit.bin, 1);
      assert(Math.abs(fit.wrap * fit.sx - fit.pw) < 1e-8);
      assert(fit.x0 < 1e-8);
      const closer = geometry(w, h, length, { ...state, span: fullRowSpan * 0.99 });
      assert(closer.wrap * closer.sx > closer.pw);
    }
  }
});

test("each catalog entry ships a valid preview, overview and per-sequence summaries", async () => {
  const entries = await loadLibrary();
  assert.equal(entries.size, 38);
  for (const group of [
    "Trees",
    "Fungi",
    "Plants",
    "Algae",
    "Animals",
    "Archaea",
    "Bacteria",
    "Phages",
    "Viruses",
  ])
    assert(
      [...entries.values()].some((e) => e.group === group),
      group,
    );
  for (const entry of entries.values()) {
    const r = await catalog(entry.id);
    const preview = (
      await readFile(new URL(r.path + "preview.txt", local), "utf8")
    ).trim();
    assert.match(preview, /^[TCAGN]{488}$/);
    assert.equal(entry.chromosomes[0], r.chromosomes[0].name);
    assert(entry.previewStart + preview.length <= r.chromosomes[0].length);
    if (entry.mirror) {
      assert.deepEqual(r.remote, entry.mirror);
      assert.equal(
        new URL(r.remote.url).hostname,
        "genome-browser.s3.us-east-1.amazonaws.com",
      );
      assert.deepEqual(
        r.chromosomes.map((c) => c.name),
        entry.chromosomes,
      );
    }
    for (const c of r.chromosomes) {
      assert.equal(c.coarse.length, 4 * Math.ceil(c.length / COARSE));
      const fine = await readFile(new URL(r.path + c.name + ".freq", local));
      assert.equal(fine.length, 4 * Math.ceil(c.length / FINE));
      assert.equal(parsePosition(c.name + ":1", r.chromosomes).c, c);
      if (c.label)
        assert.equal(parsePosition(c.label + ":1", r.chromosomes).c, c);
    }
  }
});

test("Fit keeps every panel and its clickable caption clear of the arena controls", async () => {
  for (const id of (await loadLibrary()).keys()) {
    const ref = await catalog(id);
    const state = initial(id, palettes.Afterglow);
    for (const [w, h] of [[320, 300], [390, 515], [605, 540], [1162, 836], [1920, 1080]]) {
      const panels = projectPanels(w, h, ref, state);
      assert.equal(panels.length, ref.chromosomes.length);
      for (const p of panels) {
        const where = `${id} ${p.c.name} at ${w}×${h}`;
        assert(p.x - p.w / 2 > 0 && p.x + p.w / 2 < w, where);
        assert(p.y - p.h / 2 + Math.min(0, p.skew) >= 50, where);
        assert(p.y + p.h / 2 + Math.max(0, p.skew) + p.caption <= h - 36, where);
        for (const u of [0.05, 0.5, 0.95]) {
          const x = p.x + (u - 0.5) * p.w;
          const y = p.y + u * p.skew;
          assert.equal(hitPanel(panels, x, y, true), p, where);
          const caption = y + (p.h + p.caption) / 2;
          assert.equal(hitPanel(panels, x, caption), null, where);
          assert.equal(hitPanel(panels, x, caption, true), p, where);
        }
      }
    }
  }
});

test("a caption above a crowded row never intercepts a click on a panel face", () => {
  const lower = { x: 40, y: 52, w: 36, h: 20, skew: 0, caption: 12, labelWidth: 38 };
  const upper = { ...lower, y: 22 };
  const panels = [lower, upper];
  assert.equal(hitPanel(panels, 40, 38, true), upper);
  assert.equal(hitPanel(panels, 40, 43, true), lower);
  assert.equal(hitPanel(panels, 40, 43), lower);
});

test("wheel distance carries across selection and reverses to the same arena panel", async () => {
  const ref = await catalog("hg38"),
    s = initial(ref.id, palettes["Field notes"]);
  const w = 1150,
    h = 800;
  const p = projectPanels(w, h, ref, s).find((p) => p.c.name === "chr7");
  const target = { c: p.c, pos: 9_456_735, x: w / 2, y: h / 2 };
  const travel = travelDistance(w, h, p, s);
  zoomStep(s, -travel / 2, target, p, w, h);
  assert.equal(s.chr, null);
  assert.deepEqual(s.camera.approach, {
    chr: p.c.name,
    pos: target.pos,
    progress: 0.5,
  });
  const halfway = checked(s, ref);
  const expected = geometry(w, h, p.c.length, {
    ...s,
    span: p.c.length,
    pos: target.pos,
  });
  const fitted = projectPanels(w, h, ref, {
    ...s,
    camera: { ...s.camera, approach: { ...s.camera.approach, progress: 1 } },
  }).find((v) => v.c.name === p.c.name);
  for (const [got, want] of [
    [fitted.w, expected.pw],
    [fitted.h, expected.ph],
    [fitted.x - fitted.w / 2, expected.left],
    [fitted.y - fitted.h / 2, expected.top],
    [fitted.skew, 0],
  ])
    assert(Math.abs(got - want) < 1e-7);
  zoomStep(s, -travel / 2 - Math.log(2), target, p, w, h);
  assert.equal(s.chr, p.c.name);
  assert.equal(s.pos, target.pos);
  assert(Math.abs(s.span - p.c.length / 2) < 1e-5);
  assert.equal(s.camera.approach, undefined);
  assert.deepEqual(at(halfway, s, 0, ref).state, halfway);
  assert(at(halfway, s, 0.15, ref).state.camera.approach.progress > 0.5);
  zoomStep(s, Math.log(2) + travel / 2, target, p, w, h);
  assert.equal(s.chr, null);
  assert(Math.abs(s.camera.approach.progress - 0.5) < 1e-9);
  zoomStep(s, travel / 2 + 0.01, target, p, w, h);
  assert.equal(s.camera.approach, undefined);
  assert(s.camera.distance >= 0);
  assert.throws(() =>
    checked(
      {
        ...halfway,
        camera: {
          ...halfway.camera,
          approach: { ...halfway.camera.approach, pos: -1 },
        },
      },
      ref,
    ),
  );
});
