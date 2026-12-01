// Lanes: the user's work as the outcomes it serves (owner, 2026-11-30).
//
// "My work is better described by lanes. Each ticket is generally a lane, but
// not only", and then: "a lane shouldn't be bound to either sessions or
// tickets, we need to do by 'do they help to achieve x outcome'". So a lane is
// an outcome ("Audit trail reaches customers' tools"), and everything that
// serves it is one of its artifacts: a Jira or Linear ticket, a Claude
// session, a pull request, a Slack thread, an alert, any link. A lane may hold
// one ticket and one session, several of each, or neither (the PRs reviewed
// for teammates).
//
// So nothing here derives a lane from a ticket or a session by rule. Each
// brief sorts what it read into the lanes already there, and starts one only
// for an outcome none serves (ingestLanes). The user creates, renames,
// archives, and moves artifacts and tasks between lanes (laneOp), and what the
// user did always wins: a lane the user named keeps its name (`named`), a
// state the user set stays (`stateBy`), and an artifact or task the user put
// somewhere stays there (the store's `lanePins`, by key).
//
// A lane is "active", or "watch": its work is merged or in review, and what is
// left is to see it behave in production (owner: "see how it behaves now that
// it is in prod, or next version tag in saas-platform"). The deck reads each
// watched PR's release itself (status-gh.mjs releaseStates; applyReleases).
// Or "archived", which the brief never touches.
//
// Pure: the Todo list's store in (status-todo.mjs keeps it and its file), the
// store changed.

import { randomBytes } from "node:crypto";
import { linkKindOf, safeUrl, urlKey } from "./link-keys.mjs";

export const LANE_STATES = Object.freeze(["active", "watch", "archived"]);
export const ARTIFACT_KINDS = Object.freeze(["ticket", "pr", "session", "slack", "link"]);
const SOURCES = Object.freeze(["github", "gitlab", "slack", "jira", "linear", "session", "sentry", "other"]);
const BY = Object.freeze(["brief", "hagai", "deck"]);
/** Lanes not archived. Past it the brief starts no new one. */
export const MAX_LANES = 60;
export const MAX_ARCHIVED = 100;
export const MAX_ARTIFACTS = 40;
/** What one brief may hand over. */
export const MAX_BRIEF_LANES = 30;
/** A pin that says "in no lane". */
export const NO_LANE = "-";
const MAX_TITLE = 80;
const MAX_NEXT = 160;
const MAX_ARTIFACT_TITLE = 160;
const MAX_PINS = 1000;

const text = (v, max) => {
  if (typeof v !== "string") return "";
  const s = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};
const at = v => (Number.isFinite(v) && v > 0 ? v : null);
const sessionIdOf = v => (typeof v === "string" && /^[\w.:-]{1,120}$/.test(v) ? v : null);
const LANE_ID = /^l_[0-9a-f]{12}$/;
export const newLaneId = () => `l_${randomBytes(6).toString("hex")}`;
const sameTitle = (a, b) => a.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim() === b.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The key an artifact, or a task, is known by: its page, else its session. */
export function artifactKey({ url, sessionId } = {}) {
  const u = safeUrl(url);
  if (u) return `url:${urlKey(u)}`;
  const sid = sessionIdOf(sessionId);
  return sid ? `session:${sid}` : null;
}

/** Where a link is from, by its host, when the brief did not say. */
function sourceOf(url) {
  try {
    const h = new URL(url).hostname;
    if (/(^|\.)github\.com$/.test(h)) return "github";
    if (/(^|\.)gitlab\./.test(h)) return "gitlab";
    if (/(^|\.)slack\.com$/.test(h)) return "slack";
    if (/atlassian\.net$|jira/.test(h)) return "jira";
    if (/(^|\.)linear\.app$/.test(h)) return "linear";
    if (/(^|\.)sentry\.io$/.test(h)) return "sentry";
  } catch { /* not a URL */ }
  return "other";
}

/** A short name for a link with no title: a PR as repo#n, a ticket by its
 *  key, else the host and path. */
function nameOf(url) {
  try {
    const u = new URL(url);
    const pr = /^\/[^/]+\/([^/]+)\/pull\/(\d+)/.exec(u.pathname);
    if (pr) return `${pr[1]}#${pr[2]}`;
    const key = /([A-Z][A-Z0-9]+-\d+)/.exec(u.pathname);
    if (key) return key[1];
    return text(`${u.hostname}${u.pathname}`, MAX_ARTIFACT_TITLE);
  } catch { return ""; }
}

/** What the deck knows of a merged PR's release (status-gh.mjs releaseStates). */
function normaliseRelease(raw) {
  if (!raw || typeof raw !== "object") return null;
  const state = ["open", "closed", "merged"].includes(raw.state) ? raw.state : null;
  if (!state) return null;
  const out = { state };
  if (at(raw.mergedAt)) out.mergedAt = raw.mergedAt;
  if (raw.release && typeof raw.release === "object" && /^[A-Za-z0-9._/-]{1,60}$/.test(raw.release.tag ?? "") && at(raw.release.at)) {
    out.release = { tag: raw.release.tag, at: raw.release.at };
  } else if (raw.release === null && state === "merged" && raw.hasReleases === true) {
    out.release = null;
    out.hasReleases = true;
  }
  if (at(raw.checkedAt)) out.checkedAt = raw.checkedAt;
  return out;
}

/** One artifact, checked. A page or a session, never neither. */
export function normaliseArtifact(raw) {
  if (!raw || typeof raw !== "object") return null;
  const url = safeUrl(raw.url);
  const sessionId = url ? null : sessionIdOf(raw.sessionId);
  const key = artifactKey({ url, sessionId });
  if (!key) return null;
  const kind = url ? ({ pr: "pr", slack: "slack", ticket: "ticket" }[linkKindOf(url)] ?? "link") : "session";
  const out = {
    key, kind,
    title: text(raw.title, MAX_ARTIFACT_TITLE) || (url ? nameOf(url) : text(String(sessionId), 40)),
    source: SOURCES.includes(raw.source) ? raw.source : url ? sourceOf(url) : "session",
    by: BY.includes(raw.by) ? raw.by : "brief",
  };
  if (url) out.url = url;
  if (sessionId) out.sessionId = sessionId;
  const state = text(raw.state, 40);
  if (state) out.state = state;
  const release = kind === "pr" ? normaliseRelease(raw.release) : null;
  if (release) out.release = release;
  if (at(raw.addedAt)) out.addedAt = raw.addedAt;
  if (at(raw.seenAt)) out.seenAt = raw.seenAt;
  return out;
}

function normaliseLane(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.id !== "string" || !LANE_ID.test(raw.id)) return null;
  const title = text(raw.title, MAX_TITLE);
  if (!title) return null;
  const createdAt = at(raw.createdAt) ?? Date.now();
  const lane = {
    id: raw.id, title,
    state: LANE_STATES.includes(raw.state) ? raw.state : "active",
    stateBy: raw.stateBy === "hagai" ? "hagai" : "brief",
    named: raw.named === true,
    origin: raw.origin === "hagai" ? "hagai" : "brief",
    artifacts: [],
    createdAt,
    updatedAt: at(raw.updatedAt) ?? createdAt,
  };
  const next = text(raw.next, MAX_NEXT);
  if (next) lane.next = next;
  if (at(raw.seenAt)) lane.seenAt = raw.seenAt;
  if (lane.state === "archived") lane.archivedAt = at(raw.archivedAt) ?? lane.updatedAt;
  const keys = new Set();
  for (const a of Array.isArray(raw.artifacts) ? raw.artifacts : []) {
    const art = normaliseArtifact(a);
    if (!art || keys.has(art.key)) continue;
    keys.add(art.key);
    lane.artifacts.push(art);
    if (lane.artifacts.length >= MAX_ARTIFACTS) break;
  }
  return lane;
}

/** The store's lanes, checked: no two with one id, the archived ones capped. */
export function normaliseLanes(raw) {
  const out = [];
  const ids = new Set();
  for (const x of Array.isArray(raw) ? raw : []) {
    const lane = normaliseLane(x);
    if (!lane || ids.has(lane.id)) continue;
    ids.add(lane.id);
    out.push(lane);
  }
  const archived = out.filter(l => l.state === "archived").sort((a, b) => b.archivedAt - a.archivedAt);
  const drop = new Set(archived.slice(MAX_ARCHIVED).map(l => l.id));
  return out.filter(l => !drop.has(l.id));
}

/** The user's placements: an artifact's or a task's key to its lane, or to
 *  NO_LANE. */
export function normalisePins(raw) {
  const out = {};
  let n = 0;
  for (const [k, v] of Object.entries(raw && typeof raw === "object" ? raw : {})) {
    if (typeof k !== "string" || k.length > 600 || !/^(url|session|item):/.test(k)) continue;
    if (v !== NO_LANE && !(typeof v === "string" && LANE_ID.test(v))) continue;
    out[k] = v;
    if (++n >= MAX_PINS) break;
  }
  return out;
}

const live = store => store.lanes.filter(l => l.state !== "archived");

/** Trim a lane to MAX_ARTIFACTS: the brief's oldest go first, the user's last. */
function trim(lane) {
  if (lane.artifacts.length <= MAX_ARTIFACTS) return;
  const order = [...lane.artifacts].sort((a, b) => (a.by === "hagai") - (b.by === "hagai") || (a.seenAt ?? a.addedAt ?? 0) - (b.seenAt ?? b.addedAt ?? 0));
  const drop = new Set(order.slice(0, lane.artifacts.length - MAX_ARTIFACTS).map(a => a.key));
  lane.artifacts = lane.artifacts.filter(a => !drop.has(a.key));
}

/**
 * A brief's lanes, onto the store. Each names a lane already there by `id`
 * (or by the same title), else starts one. Returns whether anything changed.
 *
 * - An archived lane is left alone, whatever the brief says of it.
 * - A lane the user named keeps its name; a state the user set stays.
 * - Each artifact is in one lane: the brief moves its own from another lane,
 *   never one the user put somewhere (an artifact `by` "hagai", or a pin).
 */
export function ingestLanes(store, raw, now) {
  if (!Array.isArray(raw)) return false;
  let changed = false;
  for (const L of raw.slice(0, MAX_BRIEF_LANES)) {
    if (!L || typeof L !== "object") continue;
    const title = text(L.title, MAX_TITLE);
    let lane = typeof L.id === "string" ? store.lanes.find(x => x.id === L.id) : null;
    if (!lane && title) lane = store.lanes.find(x => sameTitle(x.title, title));
    if (lane?.state === "archived") continue;
    if (!lane) {
      if (!title || live(store).length >= MAX_LANES) continue;
      lane = { id: newLaneId(), title, state: "active", stateBy: "brief", named: false, origin: "brief", artifacts: [], createdAt: now, updatedAt: now };
      store.lanes.push(lane);
      changed = true;
    }
    let laneChanged = false;
    if (!lane.named && title && title !== lane.title) { lane.title = title; laneChanged = true; }
    const next = text(L.next, MAX_NEXT);
    if (next && next !== lane.next) { lane.next = next; laneChanged = true; }
    const state = L.state === "watch" || L.state === "active" ? L.state : null;
    if (state && lane.stateBy !== "hagai" && state !== lane.state) { lane.state = state; laneChanged = true; }
    for (const a0 of Array.isArray(L.artifacts) ? L.artifacts.slice(0, MAX_ARTIFACTS) : []) {
      const a = normaliseArtifact({ ...(a0 && typeof a0 === "object" ? a0 : {}), by: "brief", addedAt: now, seenAt: now, release: undefined });
      if (!a) continue;
      const pin = store.lanePins[a.key];
      if (pin && pin !== lane.id) continue;
      let theirs = false;
      for (const other of store.lanes) {
        if (other === lane) continue;
        const i = other.artifacts.findIndex(x => x.key === a.key);
        if (i < 0) continue;
        if (other.artifacts[i].by === "hagai" || other.state === "archived") { theirs = true; continue; }
        other.artifacts.splice(i, 1);
        other.updatedAt = now;
        changed = true;
      }
      if (theirs) continue;
      const had = lane.artifacts.find(x => x.key === a.key);
      if (had) {
        if (had.by !== "hagai" && a.title && a.title !== had.title) { had.title = a.title; laneChanged = true; }
        if (a.state && a.state !== had.state) { had.state = a.state; laneChanged = true; }
        had.seenAt = now;
      } else {
        lane.artifacts.push(a);
        laneChanged = true;
      }
    }
    trim(lane);
    lane.seenAt = now;
    if (laneChanged) { lane.updatedAt = now; changed = true; }
  }
  return changed;
}

/** What gh read of the watched PRs' releases, onto their artifacts. */
export function applyReleases(store, releases, now) {
  let changed = false;
  for (const r of Array.isArray(releases) ? releases : []) {
    const key = artifactKey({ url: r?.url });
    const rel = normaliseRelease({ ...r, checkedAt: now });
    if (!key || !rel) continue;
    for (const lane of store.lanes) {
      for (const a of lane.artifacts) {
        if (a.key !== key || a.kind !== "pr") continue;
        a.release = rel;
        changed = true;
      }
    }
  }
  return changed;
}

/** The PRs whose release the deck should read: those in watched lanes. */
export function watchedPrUrls(store, max = 12) {
  const out = [];
  for (const lane of store.lanes) {
    if (lane.state !== "watch") continue;
    for (const a of lane.artifacts) if (a.kind === "pr" && a.url && !out.includes(a.url)) out.push(a.url);
  }
  return out.slice(0, max);
}

/** The keys a task is known by, most specific first: its page, its session,
 *  itself. */
export function itemKeys(item) {
  const keys = [];
  const k = artifactKey({ url: item?.link?.url });
  if (k) keys.push(k);
  const s = artifactKey({ sessionId: item?.link?.sessionId });
  if (s) keys.push(s);
  if (typeof item?.id === "string") keys.push(`item:${item.id}`);
  return keys;
}

/** The lane a task is in: where the user put it, else the lane holding its
 *  page or its session. Null when it is in none, or the user took it out. */
export function laneOfItem(store, item) {
  const byId = new Map(live(store).map(l => [l.id, l]));
  const keys = itemKeys(item);
  for (const k of keys) {
    const pin = store.lanePins[k];
    if (pin === NO_LANE) return null;
    if (pin && byId.has(pin)) return pin;
  }
  for (const k of keys) {
    for (const lane of byId.values()) if (lane.artifacts.some(a => a.key === k)) return lane.id;
  }
  return null;
}

/** The lanes as the page shows them, and the lane each open task is in. */
export function lanesView(store, openItems) {
  const itemLanes = {};
  for (const i of openItems) {
    const id = laneOfItem(store, i);
    if (id) itemLanes[i.id] = id;
  }
  return {
    lanes: live(store),
    archivedLanes: store.lanes.filter(l => l.state === "archived").sort((a, b) => b.archivedAt - a.archivedAt).slice(0, 30),
    itemLanes,
  };
}

/** The lanes for the brief's prompt: each one's id, outcome, state, whether
 *  the user named it, its next step, and a few of its artifacts. */
export function lanesForPrompt(store, { max = 30, artifacts = 8 } = {}) {
  return {
    lanes: live(store).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, max).map(l => ({
      id: l.id, title: l.title, state: l.state, named: l.named, next: l.next ?? null,
      artifacts: l.artifacts.slice(-artifacts).map(a => a.url ? `${a.title} <${a.url}>` : `${a.title} [${a.sessionId}]`),
    })),
    archived: store.lanes.filter(l => l.state === "archived").slice(-20).map(l => l.title),
  };
}

/**
 * The user's own hand on the lanes: the page's buttons and boxes.
 *
 *   create   { title }               a new lane, named by the user
 *   rename   { id, title }
 *   archive / unarchive { id }
 *   watch / activate    { id }       to Watch in prod, or back
 *   add      { id, url }             a link (Slack, Jira, Linear, GitHub…)
 *   move     { key, to, url?, sessionId?, title? }
 *            an artifact or a task to lane `to`, or out of every lane (NO_LANE)
 *   remove   { id, key }             an artifact out of its lane, and kept out
 *
 * Returns { ok, reason?, lane? }.
 */
export function laneOp(store, body, now) {
  const op = body?.op;
  const find = id => (typeof id === "string" ? store.lanes.find(l => l.id === id) : null);
  if (op === "create") {
    const title = text(body.title, MAX_TITLE);
    if (!title) return { ok: false, reason: "empty" };
    const same = live(store).find(l => sameTitle(l.title, title));
    if (same) return { ok: true, lane: same };
    if (live(store).length >= MAX_LANES) return { ok: false, reason: "too_many" };
    const lane = { id: newLaneId(), title, state: "active", stateBy: "hagai", named: true, origin: "hagai", artifacts: [], createdAt: now, updatedAt: now };
    store.lanes.push(lane);
    return { ok: true, lane };
  }
  if (op === "move") {
    const key = typeof body.key === "string" && /^(url|session|item):/.test(body.key) && body.key.length <= 600 ? body.key : null;
    if (!key) return { ok: false, reason: "bad_key" };
    const to = body.to === NO_LANE ? null : find(body.to);
    if (body.to !== NO_LANE && (!to || to.state === "archived")) return { ok: false, reason: "not_found" };
    // A task with a page or a session takes it along as an artifact, and both
    // its keys are pinned, so the task and its page stay together.
    const fresh = normaliseArtifact({ url: body.url, sessionId: body.sessionId, title: body.title, addedAt: now });
    const keys = [...new Set([key, fresh?.key].filter(Boolean))];
    let art = null;
    for (const lane of store.lanes) {
      for (let i = lane.artifacts.length - 1; i >= 0; i--) {
        if (!keys.includes(lane.artifacts[i].key)) continue;
        [art] = lane.artifacts.splice(i, 1);
        lane.updatedAt = now;
      }
    }
    art ??= fresh;
    if (to && art) { to.artifacts.push({ ...art, by: "hagai", seenAt: now }); trim(to); }
    if (to) to.updatedAt = now;
    for (const k of keys) store.lanePins[k] = to ? to.id : NO_LANE;
    return { ok: true, lane: to ?? undefined };
  }
  const lane = find(body?.id);
  if (!lane) return { ok: false, reason: "not_found" };
  if (op === "rename") {
    const title = text(body.title, MAX_TITLE);
    if (!title) return { ok: false, reason: "empty" };
    lane.title = title; lane.named = true;
  } else if (op === "archive") {
    lane.state = "archived"; lane.stateBy = "hagai"; lane.archivedAt = now;
  } else if (op === "unarchive") {
    if (live(store).length >= MAX_LANES) return { ok: false, reason: "too_many" };
    lane.state = "active"; lane.stateBy = "hagai"; delete lane.archivedAt;
  } else if (op === "watch" || op === "activate") {
    if (lane.state === "archived") return { ok: false, reason: "archived" };
    lane.state = op === "watch" ? "watch" : "active"; lane.stateBy = "hagai";
  } else if (op === "add") {
    if (lane.state === "archived") return { ok: false, reason: "archived" };
    const art = normaliseArtifact({ url: body.url, title: body.title, by: "hagai", addedAt: now, seenAt: now });
    if (!art) return { ok: false, reason: "bad_url" };
    for (const other of store.lanes) {
      if (other === lane) continue;
      const i = other.artifacts.findIndex(a => a.key === art.key);
      if (i >= 0) { other.artifacts.splice(i, 1); other.updatedAt = now; }
    }
    if (!lane.artifacts.some(a => a.key === art.key)) lane.artifacts.push(art);
    store.lanePins[art.key] = lane.id;
    trim(lane);
  } else if (op === "remove") {
    const i = lane.artifacts.findIndex(a => a.key === body.key);
    if (i < 0) return { ok: false, reason: "not_found" };
    lane.artifacts.splice(i, 1);
    store.lanePins[body.key] = NO_LANE;
  } else {
    return { ok: false, reason: "bad_op" };
  }
  lane.updatedAt = now;
  return { ok: true, lane };
}
