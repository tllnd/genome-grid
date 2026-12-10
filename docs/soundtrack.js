import { youtubeSource } from "./youtube.mjs";

const soundtracks = {
  spacex: {
    artist: "Test Shot Starfish",
    // Start at “Drone to Starship” in the artist's webcast collection.
    url: "https://youtu.be/rn38ZRl8dZg?t=6h52m58s",
  },
  tron: {
    artist: "Daft Punk",
    url: "https://www.youtube.com/playlist?list=OLAK5uy_k8XkxQFGZhSX8gENqaH6pg1xz8vOTnzQs",
  },
};

const controls = document.getElementById("soundtrack");
const select = document.getElementById("soundtrack-choice");
const toggle = document.getElementById("soundtrack-toggle");
const panel = document.getElementById("soundtrack-player");
const link = panel.querySelector("a");
const custom = document.getElementById("soundtrack-custom");
const input = document.getElementById("soundtrack-url");
const error = document.getElementById("soundtrack-error");

function setOpen(open) {
  panel.querySelector("iframe")?.remove();
  const preset = soundtracks[select.value];
  const source = open && youtubeSource(preset ? preset.url : input.value);
  if (open && !source) {
    error.textContent = "Enter a YouTube video or playlist link.";
    input.setAttribute("aria-invalid", "true");
    input.focus();
    open = false;
  }
  panel.hidden = !open;
  toggle.title = open ? "Stop soundtrack" : "Play soundtrack";
  toggle.setAttribute("aria-label", toggle.title);
  toggle.setAttribute("aria-expanded", String(open));
  if (!open) return;

  const frame = document.createElement("iframe");
  frame.title = preset
    ? select.selectedOptions[0].text + " by " + preset.artist
    : "Custom YouTube soundtrack";
  frame.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
  frame.referrerPolicy = "strict-origin-when-cross-origin";
  frame.src = source.embed;
  link.href = source.link;
  link.textContent = preset ? preset.artist + " on YouTube ↗" : "Open on YouTube ↗";
  panel.prepend(frame);
}

toggle.onclick = () => setOpen(panel.hidden);
select.onchange = () => {
  const wasOpen = !panel.hidden;
  custom.hidden = select.value !== "custom";
  error.textContent = "";
  input.removeAttribute("aria-invalid");
  setOpen(wasOpen && (custom.hidden || Boolean(input.value.trim())));
  if (!custom.hidden) input.focus();
};
input.oninput = () => {
  error.textContent = "";
  input.removeAttribute("aria-invalid");
  if (!panel.hidden) setOpen(false);
};
input.onkeydown = (event) => {
  if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    setOpen(true);
  }
};

export function placeSoundtrack(slot) {
  if (controls.parentElement === slot) return;
  // A state-preserving move keeps the stream at the same playback position.
  if (slot.moveBefore) slot.moveBefore(controls, null);
  else slot.append(controls);
}
