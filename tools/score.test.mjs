import assert from "node:assert/strict";
import test from "node:test";
import { notes, scoreBase } from "../docs/score.mjs";
import { BASES } from "../docs/reference.mjs";

const bases = "ACGTNCTG";
const ref = { chromosomes: [{
  name: "I", length: bases.length, posterBases: Uint8Array.from(bases, c => BASES.indexOf(c)),
}] };
const signal = new AbortController().signal;
const detail = { chr: "I", pos: 3, selection: [2, 5], camera: {} };

test("DNA keys reads reference bases in order and wraps a selected interval", async () => {
  const phrase = [];
  for (let i = 0; i < 4; i++) phrase.push(await scoreBase("test", ref, detail, i, signal));
  assert.deepEqual(phrase.map(n => n.pos), [2, 3, 4, 2]);
  assert.deepEqual(phrase.map(n => notes[n.base]?.[1] || "rest"), ["G4", "E4", "rest", "G4"]);
});

test("an approach reads from its chromosome anchor and wraps at the end", async () => {
  const state = { chr: null, camera: { approach: { chr: "I", pos: 6 } } };
  const note = await scoreBase("test", ref, state, 2, signal);
  assert.deepEqual(note, { chr: "I", pos: 6, base: "T" });
});

test("a canceled flight stops reading the score", async () => {
  await assert.rejects(scoreBase("test", ref, detail, 0, AbortSignal.abort()), {name: "AbortError"});
});
