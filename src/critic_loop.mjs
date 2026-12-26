#!/usr/bin/env node
/**
 * critic_loop.mjs — Cold-context Builder -> Critic verification harness.
 * Formats a strict rubric prompt for an independent reviewer subagent and
 * validates structured JSON verdicts before allowing a push or deploy.
 */

export const DEFAULT_RUBRIC = [
  { id: "correctness", weight: 30, check: "All edge cases, null/empty inputs, and error paths handled cleanly." },
  { id: "security", weight: 25, check: "No SSRF, path traversal, shell injection, or leaked secrets." },
  { id: "tests", weight: 25, check: "Real runnable tests cover happy paths AND failure modes." },
  { id: "scope", weight: 20, check: "Minimal surgical diff; no dead code, placeholders, or unrequested rewrites." },
];

/**
 * Build a cold-context prompt for a critic subagent.
 */
export function buildCriticPrompt({ title, diffSummary, filesChanged, testCommand, rubric = DEFAULT_RUBRIC }) {
  const rubricLines = rubric.map((r) => `- [${r.id} | ${r.weight}pts] ${r.check}`).join("\n");
  return [
    `# Independent Critic Review: ${title}`,
    `You are a cold-context reviewer. Do NOT trust the builder's summary—verify the actual files and tests.`,
    ``,
    `## Changed Files`,
    ...(filesChanged || []).map((f) => `- ${f}`),
    ``,
    `## Diff Summary`,
    diffSummary || "(inspect git diff directly)",
    ``,
    `## Verification Command`,
    `Run: \`${testCommand || "node --test"}\``,
    ``,
    `## Rubric`,
    rubricLines,
    ``,
    `## Required JSON Output`,
    `Return ONLY valid JSON: {"pass": boolean, "score": 0..100, "blockers": [string], "warnings": [string]}`,
  ].join("\n");
}

/**
 * Parse and validate a critic verdict. Rejects pass=true if blockers exist or score < minScore.
 */
export function evaluateVerdict(rawVerdict, { minScore = 80 } = {}) {
  let obj = rawVerdict;
  if (typeof rawVerdict === "string") {
    const match = rawVerdict.match(/\{[\s\S]*\}/);
    if (!match) return { ok: false, approved: false, error: "No JSON object found in critic output" };
    try {
      obj = JSON.parse(match[0]);
    } catch (err) {
      return { ok: false, approved: false, error: `Invalid JSON: ${err.message}` };
    }
  }
  if (!obj || typeof obj !== "object") {
    return { ok: false, approved: false, error: "Verdict must be an object" };
  }
  const blockers = Array.isArray(obj.blockers) ? obj.blockers : [];
  const warnings = Array.isArray(obj.warnings) ? obj.warnings : [];
  const score = typeof obj.score === "number" ? obj.score : 0;
  const approved = Boolean(obj.pass) && blockers.length === 0 && score >= minScore;

  return {
    ok: true,
    approved,
    score,
    blockers,
    warnings,
    reason: approved
      ? `Approved (score=${score} >= ${minScore}, 0 blockers)`
      : `Rejected (pass=${Boolean(obj.pass)}, score=${score}, blockers=${blockers.length})`,
  };
}
