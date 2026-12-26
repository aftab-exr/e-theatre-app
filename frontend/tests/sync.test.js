import test from "node:test";
import assert from "node:assert/strict";
import { target, mergeChat } from "../src/sync.js";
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

test("history and duplicate or reordered socket events converge by saved ID", () => {
  const initial = [{ id: 1 }, { id: 3 }];
  const ordered = mergeChat(initial, { id: 2 });
  assert.deepEqual(
    ordered.map((row) => row.id),
    [1, 2, 3],
  );
  assert.equal(mergeChat(ordered, { id: 2 }), ordered);
  assert.equal(
    mergeChat(
      Array.from({ length: 100 }, (_, id) => ({ id })),
      { id: 100 },
    )[0].id,
    1,
  );
});

test("a delayed message older than retained history cannot displace newer chat", () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({ id: i + 10 }));
  assert.deepEqual(mergeChat(rows, { id: 1 }), rows);
});
