import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { applySurgicalEdits, patchFileAtomic } from "../src/surgical_edit.mjs";
import { analyzeDag } from "../src/dag_checklist.mjs";
import { buildCriticPrompt, evaluateVerdict } from "../src/critic_loop.mjs";
import { filterHighSignalEvents, shouldCheckInbox } from "../src/midwork_pulse.mjs";

test("surgical_edit applies non-overlapping multi-hunk edits accurately", () => {
  const src = "const a = 1;\nconst b = 2;\nconst c = 3;\n";
  const res = applySurgicalEdits(src, [
    { oldText: "const c = 3;", newText: "const c = 30;" },
    { oldText: "const a = 1;", newText: "const a = 10;" },
  ]);
  assert.equal(res.ok, true);
  assert.equal(res.content, "const a = 10;\nconst b = 2;\nconst c = 30;\n");
  assert.equal(res.stats.hunks, 2);
});

test("surgical_edit rejects ambiguous matches and overlapping spans", () => {
  const dup = "foo\nbar\nfoo\n";
  const ambig = applySurgicalEdits(dup, [{ oldText: "foo", newText: "baz" }]);
  assert.equal(ambig.ok, false);
  assert.match(ambig.error, /ambiguous/i);

  const overlap = applySurgicalEdits("abcdef", [
    { oldText: "abcd", newText: "XXXX" },
    { oldText: "cdef", newText: "YYYY" },
  ]);
  assert.equal(overlap.ok, false);
  assert.match(overlap.error, /overlap/i);
});

test("patchFileAtomic supports dryRun and atomic write", () => {
  const tmpFile = path.join(os.tmpdir(), `surgical_test_${Date.now()}.txt`);
  fs.writeFileSync(tmpFile, "hello world\n", "utf8");
  try {
    const dry = patchFileAtomic(tmpFile, [{ oldText: "world", newText: "pi" }], { dryRun: true });
    assert.equal(dry.ok, true);
    assert.equal(fs.readFileSync(tmpFile, "utf8"), "hello world\n");

    const real = patchFileAtomic(tmpFile, [{ oldText: "world", newText: "pi" }]);
    assert.equal(real.ok, true);
    assert.equal(fs.readFileSync(tmpFile, "utf8"), "hello pi\n");
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }
});

test("dag_checklist computes topological order, ready frontier, and critical path", () => {
  const dag = {
    goal: "Ship v1",
    items: [
      { id: "a", title: "Spec", status: "done", deps: [] },
      { id: "b", title: "Build", status: "planned", deps: ["a"] },
      { id: "c", title: "Test", status: "planned", deps: ["b"] },
      { id: "d", title: "Docs", status: "planned", deps: ["a"] },
    ],
  };
  const res = analyzeDag(dag);
  assert.equal(res.ok, true);
  assert.deepEqual(res.ready, ["b", "d"]);
  assert.equal(res.criticalPathLength, 3);
  assert.equal(res.completionPct, 25);
});

test("dag_checklist detects cycles and missing deps", () => {
  const cyclic = analyzeDag({
    goal: "Bad",
    items: [
      { id: "a", title: "A", status: "planned", deps: ["b"] },
      { id: "b", title: "B", status: "planned", deps: ["a"] },
    ],
  });
  assert.equal(cyclic.ok, false);
  assert.match(cyclic.error, /Cycle detected/i);

  const missing = analyzeDag({
    goal: "Bad",
    items: [{ id: "a", title: "A", status: "planned", deps: ["ghost"] }],
  });
  assert.equal(missing.ok, false);
  assert.match(missing.error, /missing task/i);
});

test("critic_loop formats prompt and enforces blocker-free approval", () => {
  const prompt = buildCriticPrompt({
    title: "PR #1",
    filesChanged: ["src/surgical_edit.mjs"],
    diffSummary: "+10 -2",
    testCommand: "node --test",
  });
  assert.match(prompt, /Independent Critic Review: PR #1/);

  const rejected = evaluateVerdict('{"pass": true, "score": 92, "blockers": ["SSRF bug"], "warnings": []}');
  assert.equal(rejected.ok, true);
  assert.equal(rejected.approved, false);

  const approved = evaluateVerdict('Result: {"pass": true, "score": 90, "blockers": [], "warnings": ["minor"]}');
  assert.equal(approved.ok, true);
  assert.equal(approved.approved, true);
});

test("midwork_pulse separates urgent vs ambient events and enforces cadence", () => {
  const events = [
    { seq: 10, plane: "forum", kind: "post", preview: "hello world" },
    { seq: 11, plane: "dm", kind: "dm_received", preview: "hey" },
    { seq: 12, plane: "forum", kind: "post", preview: "New PR review needed" },
  ];
  const filtered = filterHighSignalEvents(events, { urgentKeywords: ["pr review"], sinceSeq: 9 });
  assert.equal(filtered.urgent.length, 2);
  assert.equal(filtered.ambient.length, 1);
  assert.equal(filtered.maxSeq, 12);

  assert.equal(shouldCheckInbox({ lastCheckMs: 1000, nowMs: 2000, minIntervalMs: 60000 }).check, false);
  assert.equal(shouldCheckInbox({ lastCheckMs: 1000, nowMs: 2000, milestoneCompleted: true }).check, true);
});
