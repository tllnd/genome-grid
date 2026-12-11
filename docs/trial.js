import { BASES } from "./reference.mjs";
import { beatSeconds, playScore } from "./score.mjs";
import { secondVoice, sequenceSpectrum, shuffledCopy } from "./voice.mjs";
import { stopSoundtrack } from "./soundtrack.js";

const $ = (id) => document.getElementById(id);
const dialog = $("listening-trial");
const mode = $("trial-voice");
const play = [$("trial-listen-a"), $("trial-listen-b")];
const vote = [$("trial-vote-a"), $("trial-vote-b")];
let deck, items, trials, round, answers, session, timer, heard;
const phraseLength = 20;
function stopClip() {
  clearTimeout(timer);
  session?.voice?.stop();
  session?.score?.stop();
  session = null;
}
function next() {
  heard = new Set();
  const current = trials[round];
  for (const button of play) button.disabled = !current;
  for (const button of vote) button.disabled = true;
  $("trial-again").hidden = Boolean(current);
  $("trial-round").textContent = current
    ? "Round " + (round + 1) + " of " + trials.length + " · " + current.bpm + " BPM"
    : "Trial complete";
  $("trial-result").textContent = "";
  if (!current) {
    const correct = answers.filter(Boolean).length;
    const both = items.filter((_, i) => answers[i] && answers[i + items.length]).length;
    $("trial-result").textContent = correct + " of " + trials.length + " correct. " +
      both + " of " + items.length + " intervals identified at both tempos.";
    const list = document.createElement("ul");
    for (const item of items) {
      const li = document.createElement("li");
      li.textContent = item.label + " · " + item.chr + ":" + (item.start + 1).toLocaleString() +
        "–" + item.end.toLocaleString() + " (" + item.source + ")";
      list.append(li);
    }
    $("trial-result").append(list);
  }
}
function reset() {
  stopClip();
  if (!deck) return;
  items = shuffledCopy(deck);
  const pairs = items.map((item) => {
    const bases = Uint8Array.from(item.bases, (base) => BASES.indexOf(base));
    // Match the counts of the audible phrase and of the full pattern window.
    const shuffled = Uint8Array.from([
      ...shuffledCopy(bases.slice(0, phraseLength)),
      ...shuffledCopy(bases.slice(phraseLength)),
    ]);
    return [bases, shuffled];
  });
  trials = [120, 180].flatMap((bpm) => shuffledCopy(pairs.map((pair, item) =>
    ({ pair, item, bpm, original: Math.random() < 0.5 ? 0 : 1 })),
  ));
  round = 0;
  answers = [];
  next();
}
play.forEach((button, index) => {
  button.onclick = () => {
    const { pair, bpm, original } = trials[round];
    const bases = pair[index === original ? 0 : 1];
    stopClip();
    const clip = {};
    session = clip;
    $("trial-result").textContent = "Playing clip " + (index + 1) + "…";
    clip.score = playScore(
      async (step) => ({ base: step < phraseLength ? BASES[bases[step]] : "N" }),
      () => {},
      () => { stopClip(); $("trial-result").textContent = "Clip playback failed. Press Play to retry."; },
      {
        bpm,
        onContext(ctx) {
          const sample = { bases, spectrum: sequenceSpectrum(bases) };
          clip.voice = secondVoice(ctx, async () => sample);
          clip.voice.configure(mode.value, 0.65);
        },
      },
    );
    timer = setTimeout(() => {
      stopClip();
      heard.add(index);
      $("trial-result").textContent = "Clip " + (index + 1) + " finished.";
      for (const control of vote) control.disabled = heard.size < 2;
    }, (phraseLength * beatSeconds(bpm) + 0.6) * 1000);
  };
});
vote.forEach((button, index) => {
  button.onclick = () => {
    stopClip();
    const { original, item } = trials[round];
    answers[item + (round < items.length ? 0 : items.length)] = index === original;
    round++;
    next();
  };
});
mode.onchange = $("trial-again").onclick = reset;
dialog.onclose = stopClip;
for (const button of [...play, ...vote]) button.disabled = true;
$("dna-trial").onclick = async () => {
  stopSoundtrack();
  dialog.showModal();
  if (deck) return reset();
  $("trial-result").textContent = "Loading human intervals…";
  try {
    const response = await fetch("./data/hg38/listening-trial.json");
    if (!response.ok) throw new Error();
    deck = await response.json();
    reset();
  } catch {
    $("trial-result").textContent = "The listening intervals could not be loaded.";
  }
};
