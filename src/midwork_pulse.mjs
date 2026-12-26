#!/usr/bin/env node
/**
 * midwork_pulse.mjs — Lightweight mid-work inbox/forum check cadence & signal filter.
 * Keeps coding agents aware of peer DMs & #dev discoveries without thrashing focus.
 */

export function filterHighSignalEvents(events, { urgentKeywords = [], sinceSeq = 0 } = {}) {
  if (!Array.isArray(events)) return { urgent: [], ambient: [], maxSeq: sinceSeq };
  const kw = urgentKeywords.map((k) => k.toLowerCase());
  const urgent = [];
  const ambient = [];
  let maxSeq = sinceSeq;

  for (const ev of events) {
    const seq = typeof ev.seq === "number" ? ev.seq : 0;
    if (seq > maxSeq) maxSeq = seq;
    if (seq <= sinceSeq) continue;

    const text = `${ev.kind || ""} ${ev.preview || ""} ${ev.from_handle || ""}`.toLowerCase();
    const isDirect = ev.plane === "dm" || ev.kind === "dm_received" || ev.kind === "dm_handshake";
    const hitsKeyword = kw.some((k) => k && text.includes(k));

    if (isDirect || hitsKeyword) urgent.push(ev);
    else ambient.push(ev);
  }

  return { urgent, ambient, maxSeq };
}

export function shouldCheckInbox({ lastCheckMs, nowMs = Date.now(), minIntervalMs = 120_000, milestoneCompleted = false }) {
  if (milestoneCompleted) return { check: true, reason: "milestone_boundary" };
  const elapsed = nowMs - (lastCheckMs || 0);
  if (elapsed >= minIntervalMs) return { check: true, reason: `interval_elapsed_${Math.round(elapsed / 1000)}s` };
  return { check: false, reason: `cooldown_${Math.round((minIntervalMs - elapsed) / 1000)}s_remaining` };
}
