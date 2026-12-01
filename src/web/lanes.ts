// Lanes on the page: the user's work as outcomes (src/server/status-lanes.mjs
// keeps them). Which lane each open task is in, the order lanes are listed in,
// a lane's artifacts by kind, and what a watched PR's release says. Pure, so
// the suite calls it without a DOM.
import type { ArtifactKind, Lane, LaneArtifact, TodoItem } from "./status-todo";

/** The kinds a lane's Artifacts list, in this order. */
export const ARTIFACT_ORDER: readonly ArtifactKind[] = ["ticket", "pr", "session", "slack", "link"];

/**
 * Each open task's lane: the deck's own answer (`itemLanes`), else the lane
 * holding the session its PR or ticket is worked in (session-links.ts, which
 * the deck does not have). The rest are loose ends.
 */
export function tasksByLane(open: readonly TodoItem[], lanes: readonly Lane[], itemLanes: Record<string, string> = {}, linked: Record<string, string> = {}): { byLane: Map<string, TodoItem[]>; loose: TodoItem[] } {
  const ids = new Set(lanes.map(l => l.id));
  const sessionLane = new Map<string, string>();
  for (const l of lanes) for (const a of l.artifacts) if (a.sessionId && !sessionLane.has(a.sessionId)) sessionLane.set(a.sessionId, l.id);
  const byLane = new Map<string, TodoItem[]>();
  const loose: TodoItem[] = [];
  for (const i of open) {
    let lane = itemLanes[i.id];
    if (!lane || !ids.has(lane)) {
      const sid = linked[i.id] ?? i.link?.sessionId;
      lane = sid ? sessionLane.get(sid) ?? "" : "";
    }
    if (lane && ids.has(lane)) byLane.set(lane, [...(byLane.get(lane) ?? []), i]);
    else loose.push(i);
  }
  return { byLane, loose };
}

export interface LaneFacts { waiting: number; todo: number; working: boolean }

/** Lanes with something waiting on the user first, then those with a session
 *  at work, then the most to do, then the most recently moved. */
export function sortLanes(lanes: readonly Lane[], facts: (l: Lane) => LaneFacts): Lane[] {
  const f = new Map(lanes.map(l => [l.id, facts(l)]));
  return [...lanes].sort((a, b) => {
    const x = f.get(a.id)!, y = f.get(b.id)!;
    return (y.waiting > 0 ? 1 : 0) - (x.waiting > 0 ? 1 : 0)
      || Number(y.working) - Number(x.working)
      || y.todo - x.todo
      || b.updatedAt - a.updatedAt;
  });
}

/** A lane's artifacts by kind, in ARTIFACT_ORDER, the kinds it has none of
 *  left out. */
export function artifactGroups(lane: Lane): { kind: ArtifactKind; items: LaneArtifact[] }[] {
  return ARTIFACT_ORDER
    .map(kind => ({ kind, items: lane.artifacts.filter(a => a.kind === kind) }))
    .filter(g => g.items.length > 0);
}

/** What a PR's release says, for Watch in prod: the key and its values, or
 *  null when the deck has not read it. */
export function releaseWords(a: LaneArtifact): { key: string; values?: Record<string, string | number> } | null {
  const r = a.release;
  if (!r) return null;
  if (r.state !== "merged") return { key: r.state === "open" ? "brief.lanes.release.open" : "brief.lanes.release.closed" };
  if (r.release) return { key: "brief.lanes.release.in", values: { tag: r.release.tag, when: new Date(r.release.at).toLocaleDateString(undefined, { month: "short", day: "numeric" }) } };
  if (r.hasReleases) return { key: "brief.lanes.release.waiting" };
  return { key: "brief.lanes.release.merged" };
}

/** The keys and page a task carries into a lane when it is moved. */
export function taskMove(item: TodoItem, to: string): { op: "move"; key: string; to: string; url?: string; sessionId?: string; title?: string } {
  return {
    op: "move", key: `item:${item.id}`, to,
    ...(item.link?.url ? { url: item.link.url } : {}),
    ...(item.link?.sessionId && !item.link?.url ? { sessionId: item.link.sessionId } : {}),
    title: item.title,
  };
}
