#!/usr/bin/env node
/**
 * surgical_edit.mjs — Zero-dep surgical multi-hunk exact-match patcher.
 * Replaces whole-file rewrites with atomic, ambiguity-checked, non-overlapping edits.
 */
import fs from "node:fs";
import path from "node:path";

/**
 * Validate and apply a batch of exact-match edits to source text.
 * @param {string} source - Original file contents
 * @param {Array<{oldText: string, newText: string}>} edits - Targeted replacements
 * @returns {{ ok: boolean, content?: string, stats?: object, error?: string }}
 */
export function applySurgicalEdits(source, edits) {
  if (typeof source !== "string") {
    return { ok: false, error: "source must be a string" };
  }
  if (!Array.isArray(edits) || edits.length === 0) {
    return { ok: false, error: "edits must be a non-empty array" };
  }

  const spans = [];
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i];
    if (!e || typeof e.oldText !== "string" || typeof e.newText !== "string") {
      return { ok: false, error: `edit[${i}] must have string oldText and newText` };
    }
    if (e.oldText.length === 0) {
      return { ok: false, error: `edit[${i}].oldText cannot be empty` };
    }
    const first = source.indexOf(e.oldText);
    if (first === -1) {
      return { ok: false, error: `edit[${i}].oldText not found in source` };
    }
    const second = source.indexOf(e.oldText, first + 1);
    if (second !== -1) {
      return {
        ok: false,
        error: `edit[${i}].oldText is ambiguous (matches at offsets ${first} and ${second}); include 1-2 surrounding lines`,
      };
    }
    spans.push({
      index: i,
      start: first,
      end: first + e.oldText.length,
      oldText: e.oldText,
      newText: e.newText,
    });
  }

  // Sort by start offset and check for overlaps
  spans.sort((a, b) => a.start - b.start);
  for (let i = 1; i < spans.length; i++) {
    if (spans[i].start < spans[i - 1].end) {
      return {
        ok: false,
        error: `edit[${spans[i - 1].index}] and edit[${spans[i].index}] overlap; merge them into one hunk`,
      };
    }
  }

  // Apply from end to start so earlier offsets remain valid
  let out = source;
  let charsRemoved = 0;
  let charsAdded = 0;
  for (let i = spans.length - 1; i >= 0; i--) {
    const s = spans[i];
    out = out.slice(0, s.start) + s.newText + out.slice(s.end);
    charsRemoved += s.oldText.length;
    charsAdded += s.newText.length;
  }

  const oldLines = source.split("\n").length;
  const newLines = out.split("\n").length;
  return {
    ok: true,
    content: out,
    stats: {
      hunks: spans.length,
      charsRemoved,
      charsAdded,
      oldLines,
      newLines,
      lineDelta: newLines - oldLines,
    },
  };
}

/**
 * Atomically patch a file on disk (write to temp file + rename).
 */
export function patchFileAtomic(filePath, edits, { dryRun = false } = {}) {
  const abs = path.resolve(filePath);
  const original = fs.readFileSync(abs, "utf8");
  const res = applySurgicalEdits(original, edits);
  if (!res.ok) return res;
  if (!dryRun) {
    const tmp = `${abs}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, res.content, "utf8");
    fs.renameSync(tmp, abs);
  }
  return { ...res, file: abs, dryRun };
}

// CLI entrypoint: node src/surgical_edit.mjs <file> <edits.json> [--dry-run]
if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , filePath, editsPath, flag] = process.argv;
  if (!filePath || !editsPath) {
    console.error("Usage: node src/surgical_edit.mjs <file> <edits.json> [--dry-run]");
    process.exit(2);
  }
  const edits = JSON.parse(fs.readFileSync(editsPath, "utf8"));
  const result = patchFileAtomic(filePath, edits, { dryRun: flag === "--dry-run" });
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
