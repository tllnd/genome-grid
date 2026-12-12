import test from "node:test";
import assert from "node:assert/strict";
import { mapRange, stripColor } from "../docs/minimap.mjs";
import { geometry, rgb } from "../docs/graphics.js";
import { COARSE, FINE, palettes } from "../docs/reference.mjs";
import { screenTilt, tiltAxis } from "../docs/tilt.mjs";
import { centerLocus } from "../docs/zoom.mjs";

test("the minimap follows the rendered rows and the exact center across zoom levels", () => {
  const length = 248956422;
  for (const span of [length, length / 32, 700, 16]) {
    for (const pos of [0, 98765432, length - 1]) {
      const g = geometry(1162, 836, length, { rows: 128, span, pos });
      const range = mapRange(g);
      assert.equal(range.position, centerLocus(g, true));
      assert.equal(range.start, g.start / length);
      assert.equal(range.width, (g.end - g.start) / length);
      assert(range.position >= g.start && range.position < g.end);
      if (span === length) assert.equal(range.width, 1);
    }
  }
});

test("a short sequence above a blank center still has a locator in bounds", () => {
  const g = geometry(390, 516, 2000, { rows: 512, span: 2000, pos: 0 });
  assert.equal(centerLocus(g, true), null);
  assert.deepEqual(mapRange(g), { start: 0, width: 1, position: 999 });
});

test("the color strip weights partial bins, shorter summaries and exact bases", () => {
  const colors = palettes.Afterglow.map(rgb);
  const coarse = Uint8Array.of(255, 0, 0, 0, 0, 255, 0, 0);
  const c = { length: COARSE + 1, coarse };
  assert.deepEqual(stripColor(c, COARSE - 1, COARSE + 1, colors, true),
    colors[0].map((v, i) => (v + colors[1][i]) / 2));
  c.tiny = coarse;
  assert.deepEqual(stripColor(c, FINE, FINE * 2, colors, false), colors[1]);
  c.posterBases = Uint8Array.of(2, 4, 3);
  assert.deepEqual(stripColor(c, 0, 0.5, colors, false), colors[2]);
  assert.deepEqual(stripColor(c, 0.5, 2.5, colors, true),
    colors[4].map((v, i) => (2 * v + colors[2][i] + colors[3][i]) / 4));
});

test("tilt is relative to the resting grip, bounded, and quiet around neutral", () => {
  assert.equal(tiltAxis(39, 36), 0);
  assert.equal(tiltAxis(31, 35), 0);
  assert.equal(tiltAxis(179, -179), 0);
  assert.equal(tiltAxis(-60, 0), -1);
  assert.equal(tiltAxis(70, 25), 1);
  assert(0 < tiltAxis(10, 0) && tiltAxis(10, 0) < tiltAxis(15, 0));
});

test("tilt follows screen axes through rotation and rejects missing readings", () => {
  assert.equal(screenTilt(null, 1, 0), null);
  assert.equal(screenTilt(0, NaN, 0), null);
  const close = (a, b) => assert(Math.abs(a - b) < 1e-6);
  close(screenTilt(0, 20, 0).x, 20);
  close(screenTilt(-20, 0, 90).x, 20);
  close(screenTilt(20, 0, 270).x, 20);
  close(screenTilt(0, -20, -90).y, 20);
  close(screenTilt(-30, 0, 180).y, 30);
  close(screenTilt(90, 85, 0).x, 0);
});
