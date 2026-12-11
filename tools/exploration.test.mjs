import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { geneIndex, parseAnnotations } from "../docs/annotations.mjs";
import { Coverage, drawnRanges, geneInView } from "../docs/explorer.mjs";
import { geometry, intervalRows, point, projectPanels } from "../docs/graphics.js";
import { initial, checked } from "../docs/flight.mjs";
import { centerLocus, matrixLocus, panMatrix, zoomStep } from "../docs/zoom.mjs";
import { beatSeconds } from "../docs/score.mjs";
import { sequencePatterns, sequenceSpectrum, shuffledCopy } from "../docs/voice.mjs";

const width = 1150, height = 800;
const ref = JSON.parse(await readFile(new URL("../docs/data/hg38/index.json", import.meta.url)));
const chr = ref.chromosomes[0];
const colors = Array(5).fill("#123456");
const fitted = () => ({ ...initial("hg38", colors), chr: chr.name, span: chr.length, pos: Math.floor(chr.length / 2) });
const grid = (state) => geometry(width, height, chr.length, state);
const locate = (g, locus) => ({
  x: g.left + (locus.base / g.bin % g.wrap - g.x0) * g.sx,
  y: g.top + (Math.floor(locus.base / g.bin / g.wrap) + locus.rowFraction - g.y0) * g.sy,
});
function pinned(g, locus, x, y) {
  const point = locate(g, locus);
  assert.ok(Math.hypot(point.x - x, point.y - y) < 0.001, JSON.stringify(point));
}
test("85% across, 82% down fitted hg38 chr1 stays pinned through two 2× zooms and a rewrap", () => {
  const state = fitted(), g = grid(state);
  const x = g.left + g.pw * 0.85, y = g.top + g.ph * 0.82;
  const locus = matrixLocus(g, x, y), target = { c: chr, pos: Math.floor(locus.base), locus, x, y };
  for (let i = 0; i < 32; i++) {
    zoomStep(state, -Math.log(2) / 16, target, null, width, height);
    pinned(grid(state), locus, x, y);
  }
  assert.ok(Math.abs(state.span - chr.length / 4) < 1e-6);
  state.rows = 111;
  pinned(grid(state), locus, x, y);
  pinned(grid(checked(state, ref)), locus, x, y);
});

test("a full row stays filled across either seam without sideways panning", () => {
  for (const [column, u] of [[5, 0.85], [120, 0.15]]) {
    const state = { ...fitted(), span: chr.length / 4 };
    const before = grid(state);
    const base = (125 * before.wrap + column + 0.5) * before.bin;
    state.matrixAnchor = { base, rowFraction: 0.5, u, v: 0.5 };
    const g = grid(state);
    if (u > 0.5) assert.ok(g.colStart < 0);
    else assert.ok(g.colEnd > g.wrap);
    assert.ok(g.colStart <= g.x0 && g.colEnd >= g.x0 + g.nx);
    assert.equal(g.start, (g.first * g.wrap + g.colStart) * g.bin);
    assert.equal(g.end, ((g.last - 1) * g.wrap + g.colEnd) * g.bin);
    const x = g.left + (u > 0.5 ? 0.1 : 0.9) * g.pw;
    const y = g.top + g.ph / 2;
    assert.equal(point(g, x, y), Math.floor(matrixLocus(g, x, y).base / g.bin) * g.bin);
    const origin = structuredClone(state);
    panMatrix(state, g, u > 0.5 ? -20 : 20, 0);
    assert.deepEqual(state, origin);
  }
});

test("the projected poster, incoming matrix and selected matrix keep the same arena anchor", () => {
  const state = initial("hg38", colors);
  const panel = projectPanels(width, height, ref, state).find((p) => p.c === chr);
  const posterU = 0.85, posterV = 0.82;
  const x = panel.x - panel.w / 2 + panel.w * posterU;
  const y = panel.y - panel.h / 2 + panel.h * posterV + panel.skew * posterU;
  const locus = { base: 200_324_201.5, rowFraction: 0.5 };
  const target = { c: chr, pos: Math.floor(locus.base), locus, x, y, posterU, posterV };
  for (let i = 0; i < 60; i++) {
    zoomStep(state, -0.09, target, panel, width, height);
    if (state.chr) pinned(grid(state), locus, x, y);
    else {
      const p = projectPanels(width, height, ref, state, false).find((p) => p.c === chr);
      const { u, v } = p.poster;
      assert.ok(Math.abs(p.x + (u - 0.5) * p.w - x) < 0.001);
      assert.ok(Math.abs(p.y + (v - 0.5) * p.h + p.skew * u - y) < 0.001);
      if (p.detail) {
        const g = p.detail.geometry;
        pinned(g, locus, g.left + g.pw * u, g.top + g.ph * v);
      }
    }
  }
  assert.equal(state.chr, "chr1");
});

test("fullscreen panning and zoom keep the viewport inside the matrix", () => {
  const state = { ...fitted(), pos: 171_200_002, span: 430_000 };
  const display = () => geometry(1780, 1580, chr.length, state, true);
  function covers(g) {
    assert.equal(g.left, 0);
    assert.equal(g.top, 0);
    assert.equal(g.pw, 1780);
    assert.equal(g.ph, 1580);
    assert.ok(g.x0 >= 0 && g.x0 + g.nx <= g.columns + 1e-6);
    assert.ok(g.y0 >= 0 && g.y0 + g.ny <= g.totalRows + 1e-6);
  }
  for (const factor of [0.5, 0.5, 0.5, 0.5, 2, 0.03]) {
    const g = display(), x = 1700, y = 430;
    const locus = matrixLocus(g, x, y);
    zoomStep(state, Math.log(factor), { c: chr, pos: Math.floor(locus.base), locus, x, y },
      null, 1780, 1580, true);
    covers(display());
    panMatrix(state, display(), -500, -180);
    covers(display());
    panMatrix(state, display(), 500, 360);
    covers(display());
    assert.equal(state.pos, centerLocus(display()));
  }
});

test("panning integrates fractional cells, brakes at an end, and can reverse by one row", () => {
  const state = { ...fitted(), pos: 207_000_000, span: 700 };
  const fast = structuredClone(state), slow = structuredClone(state);
  for (let i = 0; i < 120; i++) panMatrix(fast, grid(fast), 0, 12 / 120);
  for (let i = 0; i < 30; i++) panMatrix(slow, grid(slow), 0, 12 / 30);
  assert.equal(fast.pos, slow.pos);
  assert.equal(fast.pos - state.pos, 12 * state.rows);
  panMatrix(fast, grid(fast), 0, chr.length);
  assert.ok(fast.pos >= chr.length - state.rows && fast.pos < chr.length);
  const before = fast.pos;
  panMatrix(fast, grid(fast), 0, -1);
  assert.equal(fast.pos, before - state.rows);
  panMatrix(fast, grid(fast), 1, 0);
  assert.equal(fast.pos, before - state.rows + 1);
  assert.equal(centerLocus(grid(fast)), fast.pos);
});

test("typed GTF and GFF3 resolve aliases, overlapping genes, and inclusive feature boundaries", async () => {
  for (const [lines, aliases] of [
    [[
      '##description: human genome (GRCh38)',
      '1\ts\tgene\t4\t10\t.\t+\t.\tgene_id "a"; gene_name "A";',
      'chr1\ts\tCDS\t10\t10\t.\t+\t0\tgene_id "a";',
      'chr1\ts\tgene\t7\t12\t.\t-\t.\tgene_id "b"; gene_name "B";',
    ], {}],
    [[
      '##gff-version 3',
      '#!genome-build-accession NCBI_Assembly:GCF_000001405.40',
      'NC_000001.11\ts\tCDS\t10\t10\t.\t+\t0\tParent=tx',
      'NC_000001.11\ts\tmRNA\t4\t10\t.\t+\t.\tID=tx;Parent=a',
      'NC_000001.11\ts\tgene\t4\t10\t.\t+\t.\tID=a;Name=A',
      'NC_000001.11\ts\tgene\t7\t12\t.\t-\t.\tID=b;Name=B',
    ], { "NC_000001.11": "chr1" }],
  ]) {
    const { chromosomes, verified } = await parseAnnotations(lines, ref, aliases);
    assert.ok(verified);
    const at = geneIndex(chromosomes.chr1);
    assert.equal(at(2).distance, 1);
    assert.deepEqual(at(3).inside.map((x) => x.gene[3]), ["A"]);
    assert.ok(at(9).inside[0].inCds);
    assert.deepEqual(at(9).inside.map((x) => x.gene[3]), ["A", "B"]);
    assert.deepEqual(at(10).inside.map((x) => x.gene[3]), ["B"]);
    assert.equal(at(12).distance, 1);
  }
  await assert.rejects(parseAnnotations(["#!genome-build GRCh37.p13"], ref), /declares GRCh37/);
  await assert.rejects(parseAnnotations(["##sequence-region chr1 1 248956423"], ref), /length exceeds/);
});

test("coverage counts clipped visible cells, deduplicates and leaves warp gaps uncredited", () => {
  const coverage = new Coverage();
  const g = { bin: 1, wrap: 8, length: 27, first: 1, last: 4, x0: 1.3, nx: 3 };
  const ranges = [...drawnRanges(g)];
  assert.deepEqual(ranges, [[9, 13], [17, 21], [25, 27]]);
  coverage.record("chr1", ranges);
  coverage.record("chr1", ranges);
  coverage.record("chr1", drawnRanges({ ...g, length: 10000, first: 300, last: 301 }));
  coverage.record("chr1", drawnRanges({ ...g, bin: 2 }));
  assert.equal(coverage.count, 14);
  assert.equal(new Coverage(JSON.parse(JSON.stringify(coverage.chromosomes))).count, 14);
  assert.deepEqual([...drawnRanges({ ...g, x0: -2, nx: 8 })], [[6, 14], [14, 22], [22, 27]]);
});

test("a discovery stays visible only while its half-open interval overlaps drawn cells", () => {
  const g = { bin: 1, wrap: 8, length: 100, first: 1, last: 3, x0: 2, nx: 3 };
  assert.equal(geneInView(g, [12, 13]), true);
  assert.equal(geneInView(g, [13, 18]), false);
  assert.equal(geneInView(g, [17, 19]), true);
  assert.equal(geneInView({ ...g, bin: 4 }, [50, 52]), true);
  assert.equal(geneInView({ ...g, bin: 4 }, [52, 54]), false);
  assert.equal(geneInView(null, [12, 13]), false);
});

test("annotation range lookups include enclosing genes and exclude touching neighbors", () => {
  const at = geneIndex([
    [0, 50, "long", "Long", []],
    [3, 6, "left", "Left", []],
    [6, 8, "inside", "Inside", []],
    [8, 10, "right", "Right", []],
  ]);
  assert.deepEqual([...at.overlapping(6, 8)].map((gene) => gene[2]), ["long", "inside"]);
  assert.deepEqual([...at.overlapping(10, 11)].map((gene) => gene[2]), ["long"]);
  assert.deepEqual([...at.overlapping(7, 7)], []);
  assert.deepEqual(at(6).inside.map(({ gene }) => gene[2]), ["inside", "long"]);
});

test("gene outlines follow wrapped rows and mark only visible genomic endpoints", () => {
  const g = { wrap: 8, x0: 0, nx: 8, first: 0, last: 3 };
  assert.deepEqual([...intervalRows(g, 6, 18)], [
    { row: 0, lo: 6, hi: 8, starts: true, ends: false },
    { row: 1, lo: 0, hi: 8, starts: false, ends: false },
    { row: 2, lo: 0, hi: 2, starts: false, ends: true },
  ]);
  assert.deepEqual([...intervalRows(g, 6, 8)], [
    { row: 0, lo: 6, hi: 8, starts: true, ends: true },
  ]);
  assert.deepEqual([...intervalRows({ ...g, x0: 1.25, nx: 3.5 }, 1, 12.5)], [
    { row: 0, lo: 1.25, hi: 4.75, starts: false, ends: false },
    { row: 1, lo: 1.25, hi: 4.5, starts: false, ends: true },
  ]);
  assert.deepEqual([...intervalRows({ ...g, x0: -2, first: 1 }, 6.5, 8.75)], [
    { row: 1, lo: -1.5, hi: 0.75, starts: true, ends: true },
  ]);
});

test("score tempo, repeat strength and composition-preserving shuffle", () => {
  assert.equal(beatSeconds(), 0.5);
  assert.equal(beatSeconds(180), 1 / 3);
  const repeat = Uint8Array.from({ length: 256 }, (_, i) => i % 3);
  assert.ok(sequencePatterns(repeat).some(({ frequency, strength }) => frequency === 164.81 && strength > 0.9));
  const control = shuffledCopy(repeat, () => 0.28);
  assert.notDeepEqual(control, repeat);
  assert.deepEqual(control.sort(), repeat.sort());
});

test("the sequence Fourier spectrum finds periodicity and ignores base abundance alone", () => {
  const repeat = Uint8Array.from({ length: 256 }, (_, i) => i % 3);
  const result = sequenceSpectrum(repeat);
  assert.ok(Math.abs(result.peaks[0].cycles - 1 / 3) < 1 / result.size);
  assert.ok(result.peaks[0].power > 0.5);
  assert.ok(result.power.every((p, k) => p === result.tracks.reduce((sum, track) => sum + track[k], 0)));
  let seed = 24;
  const shuffled = shuffledCopy(repeat, () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 2 ** 32));
  const control = sequenceSpectrum(shuffled);
  assert.ok(Math.max(...control.power) < result.peaks[0].power / 8);
  assert.deepEqual(sequenceSpectrum(new Uint8Array(256).fill(4)).peaks, []);
  assert.deepEqual(sequenceSpectrum(new Uint8Array(256).fill(1)).peaks, []);
  const alternating = Uint8Array.from({ length: 256 }, (_, i) => i % 2);
  assert.ok(Math.abs(sequenceSpectrum(alternating).peaks[0].cycles - 0.5) <= 1 / 256);
});
