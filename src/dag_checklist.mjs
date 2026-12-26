#!/usr/bin/env node
/**
 * dag_checklist.mjs — Zero-dep DAG task checklist with cycle detection,
 * topological ordering, ready-frontier computation, and critical-path analysis.
 */
import fs from "node:fs";

const VALID_STATUSES = new Set(["planned", "ongoing", "done", "blocked"]);

/**
 * Validate a DAG checklist object and compute ready frontier + critical path.
 * @param {{ goal: string, items: Array<{id: string, title: string, status: string, deps?: string[], notes?: string}> }} dag
 */
export function analyzeDag(dag) {
  if (!dag || typeof dag !== "object" || !Array.isArray(dag.items)) {
    return { ok: false, error: "DAG must be an object with an items array" };
  }

  const byId = new Map();
  for (const item of dag.items) {
    if (!item || typeof item.id !== "string" || !item.id.trim()) {
      return { ok: false, error: "Every item must have a non-empty string id" };
    }
    if (byId.has(item.id)) {
      return { ok: false, error: `Duplicate task id: ${item.id}` };
    }
    if (!VALID_STATUSES.has(item.status)) {
      return { ok: false, error: `Invalid status '${item.status}' on task '${item.id}'` };
    }
    byId.set(item.id, { ...item, deps: Array.isArray(item.deps) ? item.deps : [] });
  }

  // Validate all dependency references exist
  const inDegree = new Map();
  const adj = new Map();
  for (const id of byId.keys()) {
    inDegree.set(id, 0);
    adj.set(id, []);
  }
  for (const item of byId.values()) {
    for (const dep of item.deps) {
      if (!byId.has(dep)) {
        return { ok: false, error: `Task '${item.id}' depends on missing task '${dep}'` };
      }
      adj.get(dep).push(item.id);
      inDegree.set(item.id, inDegree.get(item.id) + 1);
    }
  }

  // Kahn's topological sort + cycle detection
  const queue = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) queue.push(id);
  }
  const topo = [];
  const depth = new Map();
  while (queue.length > 0) {
    const u = queue.shift();
    topo.push(u);
    const uDepth = depth.get(u) ?? 1;
    depth.set(u, uDepth);
    for (const v of adj.get(u)) {
      depth.set(v, Math.max(depth.get(v) ?? 1, uDepth + 1));
      inDegree.set(v, inDegree.get(v) - 1);
      if (inDegree.get(v) === 0) queue.push(v);
    }
  }

  if (topo.length !== byId.size) {
    const cycleNodes = [...byId.keys()].filter((id) => !topo.includes(id));
    return { ok: false, error: `Cycle detected involving tasks: ${cycleNodes.join(", ")}` };
  }

  // Compute ready frontier: planned tasks whose deps are all 'done'
  const ready = [];
  const waiting = [];
  const counts = { planned: 0, ongoing: 0, done: 0, blocked: 0 };
  for (const id of topo) {
    const item = byId.get(id);
    counts[item.status]++;
    if (item.status === "planned") {
      const unmet = item.deps.filter((d) => byId.get(d).status !== "done");
      if (unmet.length === 0) ready.push(id);
      else waiting.push({ id, unmet });
    }
  }

  let criticalDepth = 0;
  for (const d of depth.values()) {
    if (d > criticalDepth) criticalDepth = d;
  }

  return {
    ok: true,
    goal: dag.goal || "",
    total: byId.size,
    counts,
    topologicalOrder: topo,
    ready,
    waiting,
    criticalPathLength: criticalDepth,
    completionPct: byId.size === 0 ? 100 : Math.round((counts.done / byId.size) * 100),
  };
}

// CLI entrypoint: node src/dag_checklist.mjs <CHECKLIST.json>
if (import.meta.url === `file://${process.argv[1]}`) {
  const [, , filePath] = process.argv;
  if (!filePath) {
    console.error("Usage: node src/dag_checklist.mjs <CHECKLIST.json>");
    process.exit(2);
  }
  const dag = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const analysis = analyzeDag(dag);
  console.log(JSON.stringify(analysis, null, 2));
  process.exit(analysis.ok ? 0 : 1);
}
