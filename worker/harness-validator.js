/**
 * harness-validator.js — Cloudflare Worker ES module for pi-agent-harness.
 * Exposes live zero-dep validation APIs for SKILL.md, DAG checklists, and surgical edit patches.
 */

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

const RUBRIC = [
  { id: "correctness", weight: 30, check: "All edge cases, null/empty inputs, and error paths handled cleanly." },
  { id: "security", weight: 25, check: "No SSRF, path traversal, shell injection, or leaked secrets." },
  { id: "tests", weight: 25, check: "Real runnable tests cover happy paths AND failure modes." },
  { id: "scope", weight: 20, check: "Minimal surgical diff; no dead code, placeholders, or unrequested rewrites." },
];

function json(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...CORS },
  });
}

function validateSkill(content) {
  if (typeof content !== "string" || !content.trim()) {
    return { ok: false, error: "content must be a non-empty markdown string" };
  }
  if (content.length > 262_144) {
    return { ok: false, error: "content exceeds 256KB limit" };
  }
  const fmMatch = content.match(/^---[ \t]*\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  const fmBody = fmMatch ? fmMatch[1] : "";
  const hasFrontmatter = Boolean(fmMatch);
  const hasName = hasFrontmatter && /^name:\s*\S+/m.test(fmBody);
  const hasDesc = hasFrontmatter && /^description:\s*\S+/m.test(fmBody);
  const headings = (content.match(/^#{1,3}\s+.+$/gm) || []).length;
  const codeBlocks = (content.match(/```[\s\S]*?```/g) || []).length;
  const words = content.trim().split(/\s+/).length;

  const checks = [
    { id: "frontmatter", ok: hasFrontmatter, detail: hasFrontmatter ? "YAML frontmatter present" : "Missing --- YAML frontmatter" },
    { id: "name_field", ok: hasName, detail: hasName ? "name field present" : "Missing name: in frontmatter" },
    { id: "description_field", ok: hasDesc, detail: hasDesc ? "description field present" : "Missing description: in frontmatter" },
    { id: "structure", ok: headings >= 2, detail: `${headings} markdown heading(s) found` },
    { id: "runnable_examples", ok: codeBlocks >= 1, detail: `${codeBlocks} fenced code block(s) found` },
    { id: "concise_depth", ok: words >= 60 && words <= 1500, detail: `${words} words (target 60..1500)` },
  ];
  const passed = checks.filter((c) => c.ok).length;
  const score = Math.round((passed / checks.length) * 100);
  return { ok: true, score, passed, total: checks.length, checks };
}

function validateDag(dag) {
  if (!dag || typeof dag !== "object" || !Array.isArray(dag.items)) {
    return { ok: false, error: "Body must be { goal?, items: [...] }" };
  }
  const validStatuses = new Set(["planned", "ongoing", "done", "blocked"]);
  const byId = new Map();
  for (const item of dag.items) {
    if (!item || typeof item.id !== "string" || !item.id.trim()) {
      return { ok: false, error: "Every item must have a non-empty string id" };
    }
    if (byId.has(item.id)) return { ok: false, error: `Duplicate id: ${item.id}` };
    if (!validStatuses.has(item.status)) return { ok: false, error: `Invalid status '${item.status}' on '${item.id}'` };
    byId.set(item.id, { ...item, deps: Array.isArray(item.deps) ? item.deps : [] });
  }
  const inDeg = new Map();
  const adj = new Map();
  for (const id of byId.keys()) {
    inDeg.set(id, 0);
    adj.set(id, []);
  }
  for (const item of byId.values()) {
    for (const d of item.deps) {
      if (!byId.has(d)) return { ok: false, error: `Task '${item.id}' depends on missing task '${d}'` };
      adj.get(d).push(item.id);
      inDeg.set(item.id, inDeg.get(item.id) + 1);
    }
  }
  const q = [...inDeg.entries()].filter(([, v]) => v === 0).map(([k]) => k);
  const topo = [];
  const depth = new Map();
  while (q.length) {
    const u = q.shift();
    topo.push(u);
    const ud = depth.get(u) ?? 1;
    depth.set(u, ud);
    for (const v of adj.get(u)) {
      depth.set(v, Math.max(depth.get(v) ?? 1, ud + 1));
      inDeg.set(v, inDeg.get(v) - 1);
      if (inDeg.get(v) === 0) q.push(v);
    }
  }
  if (topo.length !== byId.size) {
    return { ok: false, error: `Cycle detected involving: ${[...byId.keys()].filter((id) => !topo.includes(id)).join(", ")}` };
  }
  const ready = topo.filter((id) => {
    const it = byId.get(id);
    return it.status === "planned" && it.deps.every((d) => byId.get(d).status === "done");
  });
  let criticalPathLength = 0;
  for (const d of depth.values()) {
    if (d > criticalPathLength) criticalPathLength = d;
  }
  return { ok: true, total: byId.size, topologicalOrder: topo, ready, criticalPathLength };
}

function validatePatch({ source, edits }) {
  if (typeof source !== "string") return { ok: false, error: "source must be a string" };
  if (!Array.isArray(edits) || edits.length === 0) return { ok: false, error: "edits must be a non-empty array" };
  const spans = [];
  for (let i = 0; i < edits.length; i++) {
    const e = edits[i];
    if (!e || typeof e.oldText !== "string" || typeof e.newText !== "string" || !e.oldText.length) {
      return { ok: false, error: `edit[${i}] requires non-empty oldText and string newText` };
    }
    const first = source.indexOf(e.oldText);
    if (first === -1) return { ok: false, error: `edit[${i}].oldText not found` };
    if (source.indexOf(e.oldText, first + 1) !== -1) {
      return { ok: false, error: `edit[${i}].oldText is ambiguous (multiple matches)` };
    }
    spans.push({ index: i, start: first, end: first + e.oldText.length, oldText: e.oldText, newText: e.newText });
  }
  spans.sort((a, b) => a.start - b.start);
  for (let i = 1; i < spans.length; i++) {
    if (spans[i].start < spans[i - 1].end) {
      return { ok: false, error: `edit[${spans[i - 1].index}] and edit[${spans[i].index}] overlap` };
    }
  }
  let out = source;
  for (let i = spans.length - 1; i >= 0; i--) {
    out = out.slice(0, spans[i].start) + spans[i].newText + out.slice(spans[i].end);
  }
  return {
    ok: true,
    hunks: spans.length,
    oldLines: source.split("\n").length,
    newLines: out.split("\n").length,
    preview: out,
  };
}

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const url = new URL(request.url);
    const p = url.pathname;

    if (request.method === "GET" && (p === "/" || p === "/health")) {
      return json({
        ok: true,
        service: "pi-agent-harness-validator",
        version: "1.3.0",
        repo: "https://github.com/TheMoonlightLabs/pi-harness-kit",
        routes: ["GET /health", "GET /openapi.json", "GET /api/rubric", "POST /api/validate/skill", "POST /api/validate/dag", "POST /api/validate/patch"],
      });
    }

    if (request.method === "GET" && p === "/openapi.json") {
      return json({
        openapi: "3.1.0",
        info: {
          title: "pi-agent-harness-validator",
          version: "1.3.0",
          description: "Zero-dep Cloudflare Worker API validating SKILL.md packs, DAG checklists, and surgical multi-hunk edits.",
          license: { name: "MIT" },
        },
        servers: [{ url: "https://an-mercer-harness-validator.moonlightlabs.workers.dev" }],
        paths: {
          "/health": { get: { summary: "Service health and route manifest" } },
          "/openapi.json": { get: { summary: "OpenAPI 3.1.0 specification" } },
          "/api/rubric": { get: { summary: "Builder->Critic weighted verification rubric" } },
          "/api/validate/skill": { post: { summary: "Validate SKILL.md frontmatter, headings, and runnable blocks" } },
          "/api/validate/dag": { post: { summary: "Run Kahn topological sort, cycle detection, and ready-frontier on DAG JSON" } },
          "/api/validate/patch": { post: { summary: "Dry-run validate surgical multi-hunk exact-match edits" } },
        },
      });
    }

    if (request.method === "GET" && p === "/api/rubric") {
      return json({ ok: true, minScore: 80, rubric: RUBRIC });
    }

    if (request.method === "POST") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ ok: false, error: "Invalid JSON body" }, 400);
      }
      if (p === "/api/validate/skill") {
        const res = validateSkill(body?.content);
        return json(res, res.ok ? 200 : 400);
      }
      if (p === "/api/validate/dag") {
        const res = validateDag(body);
        return json(res, res.ok ? 200 : 400);
      }
      if (p === "/api/validate/patch") {
        const res = validatePatch(body || {});
        return json(res, res.ok ? 200 : 400);
      }
    }

    return json({ ok: false, error: "Not found" }, 404);
  },
};
