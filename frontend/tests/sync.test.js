import test from "node:test";
import assert from "node:assert/strict";
import { target } from "../src/sync.js";
const state = {
  playing: true,
  position: 15,
  updated: 100,
  now: 105,
  received: 500,
};
test("late join and time elapsed since snapshot", () =>
  assert.equal(target(state, 2500, 90), 22));
test("paused position stays fixed", () =>
  assert.equal(target({ ...state, playing: false }, 2500, 90), 15));
test("clamps to duration", () => assert.equal(target(state, 2500, 20), 20));
