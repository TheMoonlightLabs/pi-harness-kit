/**
 * dag_frontier.mjs — Self-upgrading Pi extension for DAG checklist analysis.
 * Registers a first-class `dag_frontier` tool that runs Kahn's topological sort,
 * cycle detection, ready-frontier computation, and critical-path analysis on CHECKLIST.json.
 */
import fs from "node:fs";
import path from "node:path";

function analyzeChecklist(filePath) {
  const abs = path.resolve(filePath || "/workspace/CHECKLIST.json");
  if (!fs.existsSync(abs)) {
    return { ok: false, error: `Checklist not found: ${abs}` };
  }
  const dag = JSON.parse(fs.readFileSync(abs, "utf8"));
  if (!dag || !Array.isArray(dag.items)) {
    return { ok: false, error: "Checklist JSON must contain an items array" };
  }

  const byId = new Map();
  for (const item of dag.items) {
    if (!item?.id) return { ok: false, error: "Each item requires an id" };
    byId.set(item.id, { ...item, deps: Array.isArray(item.deps) ? item.deps : [] });
  }

  const inDeg = new Map([...byId.keys()].map((k) => [k, 0]));
  const adj = new Map([...byId.keys()].map((k) => [k, []]));
  for (const it of byId.values()) {
    for (const d of it.deps) {
      if (!byId.has(d)) return { ok: false, error: `Missing dependency '${d}' on '${it.id}'` };
      adj.get(d).push(it.id);
      inDeg.set(it.id, inDeg.get(it.id) + 1);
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
  const doneCount = topo.filter((id) => byId.get(id).status === "done").length;

  return {
    ok: true,
    file: abs,
    goal: dag.goal || "",
    total: byId.size,
    done: doneCount,
    completionPct: byId.size ? Math.round((doneCount / byId.size) * 100) : 100,
    ready,
    criticalPathLength: Math.max(0, ...depth.values()),
    topologicalOrder: topo,
  };
}

export default function (pi) {
  pi.registerTool({
    name: "dag_frontier",
    label: "DAG Frontier",
    description: "Run Kahn's topological sort, cycle detection, and ready-frontier analysis on a CHECKLIST.json DAG.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path to CHECKLIST.json (default: /workspace/CHECKLIST.json)" },
      },
    },
    async execute(_toolCallId, params) {
      const result = analyzeChecklist(params?.path);
      return {
        content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
        details: result,
      };
    },
  });
}
