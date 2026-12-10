import {
  AudioBufferSource, BufferTarget, EncodedPacket, EncodedVideoPacketSource,
  Mp4OutputFormat, Output, WebMOutputFormat, canEncodeAudio,
} from "./vendor/mediabunny-1.66.6.mjs";

export async function packScoredVideo(chunks, config, format, buffer, signal) {
  const mp4 = format === "mp4";
  let codec = mp4 ? "aac" : "opus";
  const audioConfig = { sampleRate: buffer.sampleRate, numberOfChannels: buffer.numberOfChannels };
  if (!(await canEncodeAudio(codec, audioConfig))) {
    if (!mp4) throw new Error("Opus audio export is unavailable in this browser. Choose MP4.");
    codec = "pcm-s16";
  }
  signal.throwIfAborted();
  const target = new BufferTarget();
  const output = new Output({
    format: mp4 ? new Mp4OutputFormat({ fastStart: "in-memory" }) : new WebMOutputFormat(),
    target,
  });
  const video = new EncodedVideoPacketSource(mp4 ? "avc" : "vp8");
  const audio = new AudioBufferSource({ codec, bitrate: 128000 });
  output.addVideoTrack(video, { frameRate: config.framerate });
  output.addAudioTrack(audio, { name: "DNA keys" });
  const abort = () => { void output.cancel().catch(() => {}); };
  signal.addEventListener("abort", abort, { once: true });
  async function writeVideo() {
    const decoderConfig = {
      codec: config.codec, codedWidth: config.width, codedHeight: config.height,
      description: chunks[0].description,
    };
    for (const [i, chunk] of chunks.entries()) {
      signal.throwIfAborted();
      const packet = new EncodedPacket(chunk.data, chunk.key ? "key" : "delta",
        chunk.time / 1e6, 1 / config.framerate);
      await video.add(packet, i === 0 ? { decoderConfig } : undefined);
    }
    video.close();
  }
  try {
    await output.start();
    await Promise.all([writeVideo(), audio.add(buffer).then(() => audio.close())]);
    signal.throwIfAborted();
    await output.finalize();
    return new Blob([target.buffer], { type: mp4 ? "video/mp4" : "video/webm" });
  } catch (error) {
    if (output.state !== "canceled" && output.state !== "finalized") await output.cancel();
    signal.throwIfAborted();
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}
