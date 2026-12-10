import assert from "node:assert/strict";
import test from "node:test";
import { packMp4 } from "../docs/mp4.js";
import { videoConfig } from "../docs/video.js";
import { surface } from "../docs/graphics.js";

test("4K preference falls back in the selected codec and explicit 1080p skips the 4K probe", async (t) => {
  const original = globalThis.VideoEncoder;
  t.after(() => {
    if (original) globalThis.VideoEncoder = original;
    else delete globalThis.VideoEncoder;
  });
  const probes = [];
  globalThis.VideoEncoder = {
    async isConfigSupported(config) {
      probes.push([config.codec, config.width, config.height]);
      return { supported: config.codec === "vp8" || config.height === 1080 };
    },
  };
  assert.equal((await videoConfig("mp4")).height, 1080);
  assert.deepEqual(probes.splice(0), [
    ["avc1.420033", 3840, 2160], ["avc1.420028", 1920, 1080],
  ]);
  assert.equal((await videoConfig("webm")).height, 2160);
  assert.equal((await videoConfig("webm", "1080p")).height, 1080);
  assert.deepEqual(probes, [["vp8", 3840, 2160], ["vp8", 1920, 1080]]);
});

test("4K draws the same flight geometry into twice as many pixels per axis", () => {
  for (const scale of [1, 2]) {
    const canvas = {
      width: 1920 * scale,
      height: 1080 * scale,
      dataset: { exportScale: String(scale) },
      getContext: () => ({
        setTransform: (...args) => assert.deepEqual(args, [scale, 0, 0, scale, 0, 0]),
      }),
    };
    const { w, h } = surface(canvas);
    assert.deepEqual([w, h], [1920, 1080]);
    assert.deepEqual([canvas.width, canvas.height], [1920 * scale, 1080 * scale]);
  }
});

function payload(parent, type) {
  for (let i = 0; i < parent.length; ) {
    const size = parent.readUInt32BE(i);
    assert.ok(size >= 8 && i + size <= parent.length);
    if (parent.toString("ascii", i + 4, i + 8) === type)
      return parent.subarray(i + 8, i + size);
    i += size;
  }
  assert.fail("Missing MP4 box " + type);
}

test("MP4 seek index locates sample bytes and keyframes at the encoded frame rate", async () => {
  const config = Uint8Array.of(1, 66, 0, 40);
  const chunks = [5, 9, 4].map((size, i) => ({
    description: i === 0 ? config : undefined,
    data: new Uint8Array(size).fill(i + 1),
    time: Math.round((i * 1e6) / 30),
    key: i !== 1,
  }));
  const blob = packMp4(chunks, 1920, 1080, 30);
  assert.equal(blob.type, "video/mp4");
  const file = Buffer.from(await blob.arrayBuffer());
  const media = ["moov", "trak", "mdia"].reduce(payload, file);
  const header = payload(media, "mdhd");
  assert.equal(header.readUInt32BE(12), 30);
  assert.equal(header.readUInt32BE(16), 3);
  const table = ["minf", "stbl"].reduce(payload, media);
  const words = (type) => {
    const box = payload(table, type);
    return Array.from({ length: (box.length - 4) / 4 }, (_, i) =>
      box.readUInt32BE(4 + i * 4),
    );
  };
  assert.deepEqual(words("stts"), [1, 3, 1]);
  assert.deepEqual(words("stss"), [2, 1, 3]);
  assert.deepEqual(words("stsc"), [1, 1, 3, 1]);
  assert.deepEqual(words("stsz"), [0, 3, 5, 9, 4]);
  const mdat = payload(file, "mdat");
  assert.deepEqual(words("stco"), [1, mdat.byteOffset - file.byteOffset]);
  assert.deepEqual(mdat, Buffer.concat(chunks.map((c) => c.data)));
  const avc = payload(payload(table, "stsd").subarray(8), "avc1");
  assert.deepEqual(payload(avc.subarray(78), "avcC"), Buffer.from(config));
});
