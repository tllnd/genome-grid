const youtubeHosts = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
]);
const embedHosts = new Set(["youtube-nocookie.com", "www.youtube-nocookie.com"]);

function startSeconds(value) {
  const time = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(value || "");
  if (!time) return 0;
  const seconds =
    Number(time[1] || 0) * 3600 + Number(time[2] || 0) * 60 + Number(time[3] || 0);
  return Number.isSafeInteger(seconds) ? seconds : 0;
}

export function youtubeSource(value) {
  const input = value.trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(input) ? input : "https://" + input);
  } catch {
    return null;
  }
  if (url.username || url.password || url.port) return null;

  const path = url.pathname.replace(/\/$/, "");
  const params = url.searchParams;
  let video = null;
  if (url.hostname === "youtu.be") {
    video = path.slice(1);
  } else if (youtubeHosts.has(url.hostname) || embedHosts.has(url.hostname)) {
    const isEmbed = path.startsWith("/embed/");
    if (embedHosts.has(url.hostname) && !isEmbed) return null;
    if (path === "/watch") video = params.get("v");
    else if (path !== "/playlist" && path !== "/embed/videoseries") {
      const match = /^\/(?:shorts|live|embed)\/([^/]+)$/.exec(path);
      if (!match) return null;
      video = match[1];
    }
  } else return null;

  const list = params.get("list");
  if (video !== null && !/^[\w-]{11}$/.test(video)) return null;
  if (list !== null && !/^[\w-]+$/.test(list)) return null;
  if (!video && !list) return null;

  const embed = new URL(video || "videoseries", "https://www.youtube-nocookie.com/embed/");
  const link = new URL(video ? "watch" : "playlist", "https://www.youtube.com/");
  if (video) link.searchParams.set("v", video);
  if (list) {
    embed.searchParams.set("list", list);
    link.searchParams.set("list", list);
  }
  const start = startSeconds(
    params.get("t") || params.get("start") || new URLSearchParams(url.hash.slice(1)).get("t"),
  );
  if (start) {
    embed.searchParams.set("start", start);
    link.searchParams.set("t", start + "s");
  }
  embed.searchParams.set("autoplay", "1");
  embed.searchParams.set("playsinline", "1");
  return { embed: embed.href, link: link.href };
}
