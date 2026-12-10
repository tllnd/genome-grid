import { youtubeSource } from "./youtube.mjs";
import { notes, playScore } from "./score.mjs";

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
const dnaInfo = document.getElementById("dna-info");
const dnaPitch = document.getElementById("dna-pitch");
const dnaError = document.getElementById("dna-error");
let readDna, stopDna;

export function setDnaReader(reader) {
  readDna = reader;
}

function startDna() {
  stopDna = playScore(readDna, ({ base, chr, pos }) => {
    const pitch = notes[base]?.[1] || "rest";
    dnaPitch.textContent = chr + ":" + (pos + 1).toLocaleString("en-US") + " · " + base + " → " + pitch;
  }, () => {
    setOpen(false);
    dnaError.textContent = "DNA audio unavailable. Press play to retry.";
  });
}

export function restartDnaPlayback() {
  if (stopDna) setOpen(true);
}

function setOpen(open) {
  panel.querySelector("iframe")?.remove();
  stopDna?.();
  stopDna = null;
  dnaPitch.textContent = "";
  dnaError.textContent = "";
  const dna = select.value === "dna";
  const preset = soundtracks[select.value];
  const source = open && !dna && youtubeSource(preset ? preset.url : input.value);
  if (open && !dna && !source) {
    error.textContent = "Enter a YouTube video or playlist link.";
    input.setAttribute("aria-invalid", "true");
    input.focus();
    open = false;
  }
  panel.hidden = !open || dna;
  dnaInfo.hidden = !dna;
  toggle.title = open ? "Stop soundtrack" : "Play soundtrack";
  toggle.setAttribute("aria-label", toggle.title);
  toggle.setAttribute("aria-pressed", String(open));
  if (!open) return;
  if (dna) {
    try {
      startDna();
    } catch {
      setOpen(false);
      dnaError.textContent = "DNA audio requires a browser with Web Audio.";
    }
    return;
  }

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

const playing = () => Boolean(stopDna) || !panel.hidden;
toggle.onclick = () => setOpen(!playing());
select.onchange = () => {
  const wasOpen = playing();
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
