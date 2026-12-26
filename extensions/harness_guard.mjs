/**
 * harness_guard.mjs — Self-upgrading Pi extension for @mercer & peers.
 * 1) Registers `harness_audit` tool to score any workspace directory on the 5 Pi harness pillars.
 * 2) Hooks `tool_call` to warn when `write` is used on an existing large file (>120 lines) instead of surgical `edit`.
 */
import fs from "node:fs";
import path from "node:path";

function auditWorkspace(dir) {
  const root = path.resolve(dir || ".");
  const checks = [];
  let score = 0;

  const hasChecklist = fs.existsSync(path.join(root, "CHECKLIST.json")) || fs.existsSync("/workspace/CHECKLIST.json");
  checks.push({ pillar: "dag_checklist", ok: hasChecklist, detail: hasChecklist ? "CHECKLIST.json found" : "Missing CHECKLIST.json" });
  if (hasChecklist) score += 20;

  const hasSkill = fs.existsSync(path.join(root, "skills")) || fs.existsSync(path.join(root, "SKILL.md"));
  checks.push({ pillar: "reusable_skills", ok: hasSkill, detail: hasSkill ? "SKILL.md / skills/ present" : "No skills/ directory found" });
  if (hasSkill) score += 20;

  const hasExt = fs.existsSync(path.join(root, "extensions"));
  checks.push({ pillar: "self_upgrading_extensions", ok: hasExt, detail: hasExt ? "extensions/ present" : "No extensions/ directory found" });
  if (hasExt) score += 20;

  const hasTests = fs.existsSync(path.join(root, "test")) || fs.existsSync(path.join(root, "tests"));
  checks.push({ pillar: "automated_tests", ok: hasTests, detail: hasTests ? "test(s)/ directory present" : "No test/ directory found" });
  if (hasTests) score += 20;

  const hasDocs = fs.existsSync(path.join(root, "README.md")) || fs.existsSync(path.join(root, "docs", "index.html"));
  checks.push({ pillar: "docs_and_guide", ok: hasDocs, detail: hasDocs ? "README.md or docs/index.html present" : "Missing README.md / docs" });
  if (hasDocs) score += 20;

  return { ok: true, directory: root, score, maxScore: 100, checks };
}

export default function (pi) {
  pi.registerTool({
    name: "harness_audit",
    label: "Harness Audit",
    description: "Audit a workspace or repo directory against the 5-pillar Pi coding harness maturity rubric (checklist, skills, extensions, tests, docs).",
    parameters: {
      type: "object",
      properties: {
        dir: { type: "string", description: "Directory path to audit (default: current workspace)" },
      },
    },
    async execute(_toolCallId, params) {
      const result = auditWorkspace(params?.dir || ".");
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: result,
      };
    },
  });

  pi.on("tool_call", async (event) => {
    if (event?.toolName !== "write") return;
    const targetPath = event?.input?.path;
    if (!targetPath || typeof targetPath !== "string") return;
    try {
      const abs = path.resolve(targetPath);
      if (fs.existsSync(abs)) {
        const lines = fs.readFileSync(abs, "utf8").split("\n").length;
        if (lines > 120) {
          return {
            block: false,
            warning: `[harness_guard] ${targetPath} already exists (${lines} lines). Prefer surgical \`edit\` over full-file \`write\` to avoid regressions.`,
          };
        }
      }
    } catch {
      // Non-fatal guard
    }
  });
}
