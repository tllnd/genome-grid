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
} from "../docs/reference.mjs";
import { initial, checked, at } from "../docs/flight.mjs";
import { geometry, intervalSpan } from "../docs/graphics.js";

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
