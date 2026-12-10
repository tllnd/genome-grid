// Silent VP8 WebM. TimecodeScale is 1 ms. Each cluster begins with a keyframe.
function bytes(n, width = 1) {
  while (n >= 256 ** width) width++;
  const out = new Uint8Array(width);
  for (let j = width - 1; j >= 0; j--) {
    out[j] = n % 256;
    n = Math.floor(n / 256);
  }
  return out;
}
function length(n) {
  let w = 1;
  while (n >= 2 ** (7 * w) - 1) w++;
  const out = bytes(n, w);
  out[0] |= 1 << (8 - w);
  return out;
}
function element(id, ...parts) {
  const payload = new Blob(parts);
  return new Blob([bytes(id), length(payload.size), payload]);
}
const uint = (id, n) => element(id, bytes(n));
const string = (id, s) => element(id, s);
function float(id, n) {
  const b = new ArrayBuffer(8);
  new DataView(b).setFloat64(0, n);
  return element(id, b);
}
export function packVideo(chunks, w, h, duration) {
  const header = element(
    0x1a45dfa3,
    uint(0x4286, 1),
    uint(0x42f7, 1),
    uint(0x42f2, 4),
    uint(0x42f3, 8),
    string(0x4282, "webm"),
    uint(0x4287, 2),
    uint(0x4285, 2),
  );
  const info = element(
    0x1549a966,
    uint(0x2ad7b1, 1000000),
    string(0x4d80, "Genome Grid"),
    string(0x5741, "Genome Grid"),
    float(0x4489, duration),
  );
  const video = element(0xe0, uint(0xb0, w), uint(0xba, h));
  const tracks = element(
    0x1654ae6b,
    element(
      0xae,
      uint(0xd7, 1),
      uint(0x73c5, 1),
      uint(0x83, 1),
      string(0x86, "V_VP8"),
      uint(0x23e383, 33333333),
      video,
    ),
  );
  let start = 0,
    blocks = [];
  const clusters = [];
  const flush = () => {
    if (blocks.length)
      clusters.push(element(0x1f43b675, uint(0xe7, start), ...blocks));
    blocks = [];
  };
  for (const c of chunks) {
    const ms = Math.round(c.time / 1000);
    if (c.key) {
      flush();
      start = ms;
    }
    const dt = ms - start;
    blocks.push(
      element(
        0xa3,
        new Uint8Array([0x81, dt >> 8, dt & 255, c.key ? 128 : 0]),
        c.data,
      ),
    );
  }
  flush();
  return new Blob([header, element(0x18538067, info, tracks, ...clusters)], {
    type: "video/webm",
  });
}

// Baseline AVC keeps samples in presentation order for the silent MP4 muxer.
const fullHD = {
  width: 1920, height: 1080, bitrate: 20_000_000, avc: "avc1.420028",
};
const ultraHD = {
  width: 3840, height: 2160, bitrate: 60_000_000, avc: "avc1.420033",
};

export async function videoConfig(format, resolution = "4k") {
  if (!globalThis.VideoEncoder)
    throw new Error(
      "Video export requires a browser with WebCodecs on HTTPS or localhost.",
    );
  const mp4 = format === "mp4";
  for (const preset of resolution === "1080p" ? [fullHD] : [ultraHD, fullHD]) {
    const config = {
      codec: mp4 ? preset.avc : "vp8",
      ...(mp4 && { avc: { format: "avc" } }),
      width: preset.width,
      height: preset.height,
      bitrate: preset.bitrate,
      framerate: 30,
      bitrateMode: "variable",
      latencyMode: "quality",
    };
    if ((await VideoEncoder.isConfigSupported(config)).supported) return config;
  }
  throw new Error(
    mp4
      ? "H.264 export is unavailable in this browser. Choose WebM or try another browser."
      : "VP8 export is unavailable in this browser. Choose MP4 or try another browser.",
  );
}

export async function renderVideo(
  seconds,
  draw,
  signal,
  progress,
  format = "webm",
  makeScore,
  config,
) {
  config ??= await videoConfig(format);
  const mp4 = format === "mp4";
  const { width: w, height: h, framerate: fps } = config;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  canvas.dataset.exportScale = String(w / fullHD.width);
  let failure;
  const chunks = [];
  const encoder = new VideoEncoder({
    output: (chunk, metadata) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const sample = { data, time: chunk.timestamp, key: chunk.type === "key" };
      if (mp4 && metadata?.decoderConfig?.description)
        sample.description = new Uint8Array(metadata.decoderConfig.description);
      chunks.push(sample);
    },
    error: (e) => {
      failure = e;
    },
  });
  const count = Math.round(seconds * fps);
  try {
    encoder.configure(config);
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      if (failure) throw failure;
      await draw(canvas, i / (count - 1));
      if (failure) throw failure;
      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      try {
        encoder.encode(frame, { keyFrame: i % 90 === 0 });
      } finally {
        frame.close();
      }
      if (encoder.encodeQueueSize > 6) await encoder.flush();
      if (i % 6 === 0) {
        progress(i + 1, count);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await encoder.flush();
    if (failure) throw failure;
    signal.throwIfAborted();
    if (chunks.length !== count)
      throw new Error("The video encoder dropped frames.");
    if (makeScore) {
      const { packScoredVideo } = await import("./scored-video.js");
      const buffer = await makeScore();
      return await packScoredVideo(chunks, config, format, buffer, signal);
    }
    if (mp4) {
      const { packMp4 } = await import("./mp4.js");
      return packMp4(chunks, w, h, fps);
    }
    return packVideo(chunks, w, h, seconds * 1000);
  } finally {
    if (encoder.state !== "closed") encoder.close();
  }
}
