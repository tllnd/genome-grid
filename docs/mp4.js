// ISO Base Media File Format, with one silent, constant-frame-rate AVC track.
const ascii = (text) => new TextEncoder().encode(text);
const zeros = (size) => new Uint8Array(size);

function u32(...values) {
  const bytes = zeros(values.length * 4);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) => view.setUint32(i * 4, value));
  return bytes;
}

function u16(...values) {
  const bytes = zeros(values.length * 2);
  const view = new DataView(bytes.buffer);
  values.forEach((value, i) => view.setUint16(i * 2, value));
  return bytes;
}

function box(type, ...parts) {
  const payload = new Blob(parts);
  return new Blob([u32(8 + payload.size), ascii(type), payload]);
}

function fullBox(type, flags, ...parts) {
  return box(type, u32(flags), ...parts);
}

export function packMp4(chunks, width, height, fps) {
  const config = chunks[0]?.description;
  if (!config?.length || !chunks[0].key)
    throw new Error(
      "The H.264 encoder did not supply a decodable first frame.",
    );

  const keyframes = [];
  for (const [i, chunk] of chunks.entries()) {
    // Baseline AVC has no B-frames. Decode and presentation times coincide.
    if (chunk.time !== Math.round((i * 1e6) / fps))
      throw new Error("The H.264 encoder returned an unexpected frame time.");
    if (
      chunk.description &&
      (chunk.description.length !== config.length ||
        !chunk.description.every((byte, j) => byte === config[j]))
    )
      throw new Error("The H.264 encoder changed configuration during export.");
    if (chunk.key) keyframes.push(i + 1);
  }

  const count = chunks.length;
  const identity = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
  // Both timescales are fps, so each frame lasts exactly one tick.
  const mvhd = fullBox(
    "mvhd",
    0,
    u32(0, 0, fps, count, 0x10000),
    u16(0x100),
    zeros(10),
    identity,
    zeros(24),
    u32(2),
  );
  const tkhd = fullBox(
    "tkhd",
    3,
    u32(0, 0, 1, 0, count),
    zeros(16),
    identity,
    u32(width * 65536, height * 65536),
  );
  const mdhd = fullBox("mdhd", 0, u32(0, 0, fps, count), u16(0x55c4, 0)); // und
  const hdlr = fullBox(
    "hdlr",
    0,
    u32(0),
    ascii("vide"),
    zeros(12),
    ascii("Video\0"),
  );
  const vmhd = fullBox("vmhd", 1, zeros(8));
  const dinf = box("dinf", fullBox("dref", 0, u32(1), fullBox("url ", 1)));

  const avc1 = box(
    "avc1",
    zeros(6),
    u16(1),
    zeros(16),
    u16(width, height),
    u32(72 << 16, 72 << 16, 0),
    u16(1),
    zeros(32),
    u16(24, 0xffff),
    box("avcC", config),
  );
  const stsd = fullBox("stsd", 0, u32(1), avc1);
  const stts = fullBox("stts", 0, u32(1, count, 1));
  const stss = fullBox("stss", 0, u32(keyframes.length, ...keyframes));
  // One MP4 chunk contains all samples, in encoder output order.
  const stsc = fullBox("stsc", 0, u32(1, 1, count, 1));
  const stsz = fullBox(
    "stsz",
    0,
    u32(0, count, ...chunks.map((c) => c.data.byteLength)),
  );
  function movie(sampleOffset) {
    const stco = fullBox("stco", 0, u32(1, sampleOffset));
    const stbl = box("stbl", stsd, stts, stss, stsc, stsz, stco);
    const mdia = box("mdia", mdhd, hdlr, box("minf", vmhd, dinf, stbl));
    return box("moov", mvhd, box("trak", tkhd, mdia));
  }
  const ftyp = box(
    "ftyp",
    ascii("isom"),
    u32(0x200),
    ascii("isomiso2avc1mp41"),
  );
  const mdat = box("mdat", ...chunks.map((c) => c.data));
  // Put the seek index before the media. The offset field has a fixed width.
  const moov = movie(ftyp.size + movie(0).size + 8);
  return new Blob([ftyp, moov, mdat], { type: "video/mp4" });
}
