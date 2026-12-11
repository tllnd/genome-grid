import { youtubeSource } from "./youtube.mjs";
import { notes, playScore, DEFAULT_TEMPO, WARP_TEMPO } from "./score.mjs";
import { secondVoice } from "./voice.mjs";
import { clamp } from "./reference.mjs";

const soundtracks = {
  spacex: {
    artist: "Test Shot Starfish",
    url: "https://youtu.be/rn38ZRl8dZg",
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
const bpm = document.getElementById("dna-bpm");
const voiceEnabled = document.getElementById("dna-voice");
const voiceMode = document.getElementById("dna-voice-mode");
const voiceVolume = document.getElementById("dna-voice-volume");
let readDna, dna, voice, readWindow, warp = false;

export const getTempo = () => bpm.valueAsNumber || DEFAULT_TEMPO;
const liveTempo = () => warp ? WARP_TEMPO : getTempo();
function setTempo() {
  const speed = liveTempo();
  document.getElementById("dna-tempo").textContent = speed + " BPM" + (warp ? " · warp" : "");
  dna?.setTempo(speed);
}
bpm.oninput = setTempo;
export function adjustTempo(delta) {
  bpm.valueAsNumber = clamp(getTempo() + delta, Number(bpm.min), Number(bpm.max));
  setTempo();
}
export function setWarpTempo(value) {
  warp = value;
  setTempo();
}

function setVoice() {
  voice?.configure(voiceEnabled.checked ? voiceMode.value : "", voiceVolume.valueAsNumber / 100);
}
voiceEnabled.onchange = voiceMode.onchange = voiceVolume.oninput = setVoice;

export function setDnaReader(reader, windowReader) {
  readDna = reader;
  readWindow = windowReader;
}

function startDna() {
  dna = playScore(readDna, ({ base, chr, pos }) => {
    const pitch = notes[base]?.[1] || "rest";
    dnaPitch.textContent = chr + ":" + (pos + 1).toLocaleString("en-US") + " · " + base + " → " + pitch;
  }, () => {
    setOpen(false);
    dnaError.textContent = "DNA audio unavailable. Press play to retry.";
  }, {
    bpm: liveTempo(),
    onContext(ctx) {
      voice = secondVoice(ctx, readWindow);
      setVoice();
    },
  });
}

export function restartDnaPlayback() {
  if (dna) setOpen(true);
}

function setOpen(open) {
  panel.querySelector("iframe")?.remove();
  voice?.stop();
  voice = null;
  dna?.stop();
  dna = null;
  dnaPitch.textContent = "";
  dnaError.textContent = "";
  const isDna = select.value === "dna";
  const preset = soundtracks[select.value];
  const source = open && !isDna && youtubeSource(preset ? preset.url : input.value);
  if (open && !isDna && !source) {
    error.textContent = "Enter a YouTube video or playlist link.";
    input.setAttribute("aria-invalid", "true");
    input.focus();
    open = false;
  }
  panel.hidden = !open || isDna;
  dnaInfo.hidden = !isDna;
  toggle.title = open ? "Stop soundtrack" : "Play soundtrack";
  toggle.setAttribute("aria-label", toggle.title);
  toggle.setAttribute("aria-pressed", String(open));
  if (!open) return;
  if (isDna) {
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

const playing = () => Boolean(dna) || !panel.hidden;
export function stopSoundtrack() {
  if (playing()) setOpen(false);
}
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

setOpen(false);

export function placeSoundtrack(slot) {
  if (controls.parentElement === slot) return;
  // A state-preserving move keeps the stream at the same playback position.
  if (slot.moveBefore) slot.moveBefore(controls, null);
  else slot.append(controls);
}
