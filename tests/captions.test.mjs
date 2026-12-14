import assert from "node:assert/strict";
import test from "node:test";
import { captionGaps } from "../web/api.js";

test("report both a missing verse and an early end, without filling instrumental breaks", () => {
  const cues = [{start:10590,end:62250}, {start:128980,end:189580}];
  assert.deepEqual(captionGaps(cues, 268), [[62250,128980], [189580,268000]]);
  assert.deepEqual(captionGaps(cues, 0), [[62250,128980]]);
  assert.deepEqual(captionGaps([{start:31000,end:169420},{start:178260,end:248500}], 268), [[0,31000]]);
});
