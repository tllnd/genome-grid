import assert from "node:assert/strict";
import test from "node:test";
import { youtubeSource } from "../docs/youtube.mjs";

const video = "rn38ZRl8dZg";
const playlist = "OLAK5uy_k8XkxQFGZhSX8gENqaH6pg1xz8vOTnzQs";

test("shared video links keep the timestamp and drop tracking parameters", () => {
  const result = youtubeSource(` youtu.be/${video}?si=example&t=6h52m58s `);
  assert.equal(result.link, `https://www.youtube.com/watch?v=${video}&t=24778s`);
  const embed = new URL(result.embed);
  assert.equal(embed.origin, "https://www.youtube-nocookie.com");
  assert.equal(embed.pathname, "/embed/" + video);
  assert.equal(embed.searchParams.get("start"), "24778");
  assert.equal(embed.searchParams.get("autoplay"), "1");
  assert.equal(embed.searchParams.has("si"), false);
});

test("playlist and watch links retain their album context", () => {
  const album = youtubeSource(`https://music.youtube.com/playlist?list=${playlist}`);
  assert.equal(new URL(album.embed).pathname, "/embed/videoseries");
  assert.equal(new URL(album.embed).searchParams.get("list"), playlist);
  const track = youtubeSource(`https://m.youtube.com/watch?v=${video}&list=${playlist}#t=90`);
  assert.equal(track.link, `https://www.youtube.com/watch?v=${video}&list=${playlist}&t=90s`);
});

test("shorts, live and embed links resolve to the same video", () => {
  for (const url of [
    `https://www.youtube.com/shorts/${video}`,
    `https://www.youtube.com/live/${video}`,
    `https://www.youtube-nocookie.com/embed/${video}`,
  ]) {
    assert.equal(youtubeSource(url).link, `https://www.youtube.com/watch?v=${video}`);
  }
});

test("unsupported URLs and missing IDs do not produce a player", () => {
  for (const url of [
    "", "https://example.com/watch?v=" + video, "https://youtube.com.example/watch?v=" + video,
    "https://youtube.com/redirect?q=elsewhere", "https://youtube.com/@testshotstarfish",
    "https://youtu.be/abc", "https://www.youtube.com/playlist?list=",
  ]) assert.equal(youtubeSource(url), null, url);
});
