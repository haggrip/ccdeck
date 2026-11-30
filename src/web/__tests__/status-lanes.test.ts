// Lanes: the work as the outcomes it serves (owner, 2026-11-30). "A lane
// shouldn't be bound to either sessions or tickets, we need to do by 'do they
// help to achieve x outcome'." Each brief sorts what it read into the lanes
// already there (ingestLanes); the user creates, renames, archives and moves
// things (laneOp), and what the user did always wins. Lanes whose work shipped
// sit under Watch in prod, each PR saying which release first holds it
// (status-gh.mjs releaseStates). These pin the store, the brief's part, the
// release read, and the page.
import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { rmTempDir } from "./rm-temp-dir";
import {
  applyReleases, artifactKey, ingestLanes, laneOfItem, laneOp, lanesForPrompt, lanesView, normaliseArtifact, normaliseLanes,
  normalisePins, NO_LANE, watchedPrUrls,
} from "../../server/status-lanes.mjs";
import { createStatusTodo, normaliseStore } from "../../server/status-todo.mjs";
import { buildPrompt, createStatusBrief, LANES_HOW, normaliseBrief } from "../../server/status-brief.mjs";
import { createGitHubReader } from "../../server/status-gh.mjs";
import { artifactGroups, releaseWords, sortLanes, taskMove, tasksByLane } from "../lanes";
import MissionLanes from "../components/MissionLanes";
import type { Lane, TodoItem } from "../status-todo";

const dirs: string[] = [];
const tempDir = () => { const d = mkdtempSync(join(tmpdir(), "lanes-")); dirs.push(d); return d; };
afterEach(() => { for (const d of dirs.splice(0)) rmTempDir(d); });

const T = 1_800_000_000_000;
const PR = (n: number, repo = "saas-platform") => `https://github.com/Grip-Security/${repo}/pull/${n}`;
const JIRA = (k: string) => `https://gripsec.atlassian.net/browse/${k}`;
const SLACK = "https://grip.slack.com/archives/C1/p1700000000000100";
const SID = "b2679486-1111-2222-3333-444455556666";
const store = () => normaliseStore(null);
const audit = { title: "Audit trail reaches customers' tools", next: "Get #18492 reviewed", state: "active", artifacts: [
  { url: JIRA("DIS-25461"), title: "DIS-25461 Stream Grip Audit Trail via webhook", source: "jira", state: "To Do" },
  { url: PR(18492), title: "saas-platform#18492 Send Audit Trail events", source: "github" },
  { sessionId: SID, title: "Kafka consumer for dashboard audit trail", source: "session" },
] };

describe("an artifact", () => {
  it("is a page or a session, keyed and named by what it is", () => {
    expect(normaliseArtifact({ url: PR(18492) })).toMatchObject({ key: `url:${PR(18492)}`, kind: "pr", source: "github", title: "saas-platform#18492" });
    expect(normaliseArtifact({ url: JIRA("DIS-25461") })).toMatchObject({ kind: "ticket", source: "jira", title: "DIS-25461" });
    expect(normaliseArtifact({ url: "https://linear.app/grip/issue/SAAS-137/x" })).toMatchObject({ kind: "ticket", source: "linear" });
    expect(normaliseArtifact({ url: SLACK, title: "Noa: when can the score column go" })).toMatchObject({ kind: "slack", source: "slack" });
    expect(normaliseArtifact({ sessionId: SID, title: "Kafka consumer" })).toMatchObject({ key: `session:${SID}`, kind: "session" });
    expect(normaliseArtifact({ url: "https://sentry.io/issues/1" })).toMatchObject({ kind: "link", source: "sentry" });
    for (const bad of [null, {}, { url: "http://x" }, { url: "javascript:alert(1)" }, { sessionId: "bad id!" }]) expect(normaliseArtifact(bad)).toBeNull();
  });
});

describe("the brief's lanes", () => {
  it("start lanes from what it read, and reuse them by id or by title", () => {
    const s = store();
    expect(ingestLanes(s, [audit, { title: "Teammates' PRs reviewed", artifacts: [{ url: PR(18519) }] }], T)).toBe(true);
    expect(s.lanes.map(l => [l.title, l.state, l.artifacts.length, l.origin, l.named])).toEqual([
      ["Audit trail reaches customers' tools", "active", 3, "brief", false],
      ["Teammates' PRs reviewed", "active", 1, "brief", false],
    ]);
    const id = s.lanes[0].id;
    ingestLanes(s, [{ id, title: "Audit trail reaches customers' SIEMs", next: "Merge #18492", artifacts: [{ url: PR(18494) }] }], T + 1);
    ingestLanes(s, [{ title: "teammates PRs reviewed!", artifacts: [{ url: PR(18521) }] }], T + 2);
    expect(s.lanes).toHaveLength(2);
    expect(s.lanes[0]).toMatchObject({ title: "Audit trail reaches customers' SIEMs", next: "Merge #18492" });
    expect(s.lanes[0].artifacts).toHaveLength(4);
    expect(s.lanes[1].artifacts.map(a => a.title)).toEqual(["saas-platform#18519", "saas-platform#18521"]);
  });

  it("keep a lane the user named, a state the user set, and an archived lane as they are", () => {
    const s = store();
    ingestLanes(s, [audit], T);
    const id = s.lanes[0].id;
    laneOp(s, { op: "rename", id, title: "Audit log streaming" }, T + 1);
    laneOp(s, { op: "watch", id }, T + 2);
    ingestLanes(s, [{ id, title: "Something else", state: "active" }], T + 3);
    expect(s.lanes[0]).toMatchObject({ title: "Audit log streaming", named: true, state: "watch" });
    laneOp(s, { op: "archive", id }, T + 4);
    expect(ingestLanes(s, [{ id, title: "x", artifacts: [{ url: PR(1) }] }], T + 5)).toBe(false);
    expect(s.lanes[0].artifacts).toHaveLength(3);
  });

  it("move their own artifact to the lane it now serves, but never one the user placed", () => {
    const s = store();
    ingestLanes(s, [audit, { title: "Splunk delivery", artifacts: [] }], T);
    const [a, b] = s.lanes;
    ingestLanes(s, [{ id: b.id, artifacts: [{ url: PR(18492) }] }], T + 1);
    expect(a.artifacts.some(x => x.url === PR(18492))).toBe(false);
    expect(b.artifacts.some(x => x.url === PR(18492))).toBe(true);
    // The user puts it back; the brief cannot take it again.
    laneOp(s, { op: "move", key: artifactKey({ url: PR(18492) }), to: a.id }, T + 2);
    ingestLanes(s, [{ id: b.id, artifacts: [{ url: PR(18492) }] }], T + 3);
    expect(a.artifacts.some(x => x.url === PR(18492))).toBe(true);
    expect(b.artifacts.some(x => x.url === PR(18492))).toBe(false);
  });

  it("are bounded, and a store keeps them through a save", () => {
    const s = store();
    ingestLanes(s, Array.from({ length: 50 }, (_, i) => ({ title: `Outcome ${i}`, artifacts: Array.from({ length: 60 }, (_, j) => ({ url: PR(i * 100 + j) })) })), T);
    expect(s.lanes).toHaveLength(30);
    expect(s.lanes[0].artifacts.length).toBeLessThanOrEqual(40);
    const again = normaliseStore(JSON.parse(JSON.stringify(s)));
    expect(again.lanes).toEqual(s.lanes);
    expect(normaliseLanes([{ id: "nope", title: "x" }, null])).toEqual([]);
    expect(normalisePins({ [`url:${PR(1)}`]: "l_000000000000", "other:x": "l_000000000000", [`item:t_1`]: "bad" })).toEqual({ [`url:${PR(1)}`]: "l_000000000000" });
  });

  it("are what the prompt shows, the archived ones only by name", () => {
    const s = store();
    ingestLanes(s, [audit, { title: "Old thing" }], T);
    laneOp(s, { op: "archive", id: s.lanes[1].id }, T + 1);
    laneOp(s, { op: "rename", id: s.lanes[0].id, title: "Audit log streaming" }, T + 2);
    const p = lanesForPrompt(s);
    expect(p.lanes).toEqual([expect.objectContaining({ id: s.lanes[0].id, title: "Audit log streaming", named: true, state: "active", next: "Get #18492 reviewed" })]);
    expect(p.lanes[0].artifacts).toContain(`saas-platform#18492 Send Audit Trail events <${PR(18492)}>`);
    expect(p.archived).toEqual(["Old thing"]);
  });
});

describe("the user's hand on the lanes", () => {
  it("creates, renames, archives and brings back", () => {
    const s = store();
    const made = laneOp(s, { op: "create", title: "Power Platform SSPM ships" }, T);
    expect(made).toMatchObject({ ok: true });
    expect(s.lanes[0]).toMatchObject({ origin: "hagai", named: true, state: "active" });
    // The same outcome twice is one lane.
    expect(laneOp(s, { op: "create", title: "power platform SSPM ships" }, T).lane.id).toBe(s.lanes[0].id);
    expect(laneOp(s, { op: "create", title: "  " }, T)).toEqual({ ok: false, reason: "empty" });
    const id = s.lanes[0].id;
    expect(laneOp(s, { op: "archive", id }, T + 1)).toMatchObject({ ok: true });
    expect(s.lanes[0]).toMatchObject({ state: "archived", archivedAt: T + 1 });
    expect(laneOp(s, { op: "add", id, url: PR(1) }, T + 2)).toEqual({ ok: false, reason: "archived" });
    laneOp(s, { op: "unarchive", id }, T + 3);
    expect(s.lanes[0].state).toBe("active");
    expect(laneOp(s, { op: "rename", id: "l_ffffffffffff", title: "x" }, T)).toEqual({ ok: false, reason: "not_found" });
    expect(laneOp(s, { op: "explode", id }, T)).toEqual({ ok: false, reason: "bad_op" });
  });

  it("adds a link, takes it from the lane it was in, and removing it keeps it out", () => {
    const s = store();
    ingestLanes(s, [audit], T);
    laneOp(s, { op: "create", title: "Splunk delivery" }, T);
    const [a, b] = s.lanes;
    expect(laneOp(s, { op: "add", id: b.id, url: PR(18492) }, T + 1)).toMatchObject({ ok: true });
    expect(a.artifacts.some(x => x.url === PR(18492))).toBe(false);
    expect(b.artifacts.find(x => x.url === PR(18492))).toMatchObject({ by: "hagai" });
    expect(laneOp(s, { op: "add", id: b.id, url: "not a link" }, T)).toEqual({ ok: false, reason: "bad_url" });
    const key = artifactKey({ url: JIRA("DIS-25461") });
    laneOp(s, { op: "remove", id: a.id, key }, T + 2);
    expect(s.lanePins[key]).toBe(NO_LANE);
    ingestLanes(s, [{ id: a.id, artifacts: [{ url: JIRA("DIS-25461") }] }], T + 3);
    expect(a.artifacts.some(x => x.key === key)).toBe(false);
  });

  it("moves a task, with its page, to a lane or out of every lane", () => {
    const s = store();
    ingestLanes(s, [audit, { title: "On-call: integration issues" }], T);
    const [, oncall] = s.lanes;
    const item = { id: "t_aaaaaaaaaaaa", link: { url: PR(18515) } };
    expect(laneOfItem(s, item)).toBeNull();
    laneOp(s, { op: "move", key: "item:t_aaaaaaaaaaaa", to: oncall.id, url: PR(18515), title: "Fix #18515" }, T + 1);
    expect(laneOfItem(s, item)).toBe(oncall.id);
    expect(oncall.artifacts.find(a => a.url === PR(18515))).toMatchObject({ by: "hagai", title: "Fix #18515" });
    laneOp(s, { op: "move", key: "item:t_aaaaaaaaaaaa", to: NO_LANE, url: PR(18515) }, T + 2);
    expect(laneOfItem(s, item)).toBeNull();
    expect(laneOp(s, { op: "move", key: "nope", to: oncall.id }, T)).toEqual({ ok: false, reason: "bad_key" });
  });
});

describe("which lane a task is in", () => {
  it("is the lane holding its page or its session, unless the user put it elsewhere", () => {
    const s = store();
    ingestLanes(s, [audit], T);
    const id = s.lanes[0].id;
    const open = [
      { id: "t_1", link: { url: `${PR(18492)}#discussion` } },
      { id: "t_2", link: { sessionId: SID } },
      { id: "t_3", link: { url: PR(1) } },
    ];
    expect(lanesView(s, open).itemLanes).toEqual({ t_1: id, t_2: id });
    expect(lanesView(s, open).lanes).toHaveLength(1);
  });
});

describe("Watch in prod", () => {
  it("reads the releases of the watched lanes' PRs, and keeps them on the artifacts", () => {
    const s = store();
    ingestLanes(s, [{ ...audit, state: "watch" }, { title: "Elsewhere", artifacts: [{ url: PR(5) }] }], T);
    expect(watchedPrUrls(s)).toEqual([PR(18492)]);
    applyReleases(s, [{ url: PR(18492), state: "merged", mergedAt: T, release: { tag: "2.91.0.0", at: T + 9 }, hasReleases: true }], T + 10);
    expect(s.lanes[0].artifacts.find(a => a.kind === "pr")?.release).toEqual({ state: "merged", mergedAt: T, release: { tag: "2.91.0.0", at: T + 9 }, checkedAt: T + 10 });
  });

  it("asks gh which release first holds a merge: the newest, then the oldest after it", async () => {
    const calls: string[] = [];
    const releases = [
      { tag_name: "2.91.1", published_at: "2026-11-29T16:25:53Z" },
      { tag_name: "2.91.0.1", published_at: "2026-11-29T11:57:23Z" },
      { tag_name: "2.91.0.0", published_at: "2026-11-29T09:04:15Z" },
      { tag_name: "2.90.7", published_at: "2026-11-26T08:59:01Z" },
      { tag_name: "draft", published_at: null },
    ];
    const holds: Record<string, string> = { "2.91.1": "behind", "2.91.0.1": "behind", "2.91.0.0": "behind", "2.90.7": "diverged" };
    const run = async (_file: string, args: string[]) => {
      const a = args.join(" ");
      calls.push(a);
      if (a === "--version") return { code: 0, stdout: "gh version 2", stderr: "" };
      if (a.startsWith("pr view")) {
        const n = Number(/pull\/(\d+)/.exec(a)![1]);
        const v = n === 1 ? { state: "OPEN" } : { state: "MERGED", mergedAt: "2026-11-24T09:52:06Z", mergeCommit: { oid: n === 2 ? "a".repeat(40) : "b".repeat(40) } };
        return { code: 0, stdout: JSON.stringify(v), stderr: "" };
      }
      if (a.includes("/releases?")) return { code: 0, stdout: JSON.stringify(a.includes("deploy") ? [] : releases), stderr: "" };
      const m = /compare\/([^.]+(?:\.[^.]+)*)\.\.\.([0-9a-f]{40})/.exec(a);
      if (m) return { code: 0, stdout: m[2].startsWith("b") ? "diverged\n" : `${holds[decodeURIComponent(m[1])] ?? "diverged"}\n`, stderr: "" };
      return { code: 1, stdout: "", stderr: "unexpected" };
    };
    const gh = createGitHubReader({ run, exists: async () => false });
    const out = await gh.releaseStates([PR(1), PR(2), PR(3), PR(4, "deploy"), "https://evil.example/pull/1"]);
    const by = Object.fromEntries((out ?? []).map((r: { url: string }) => [r.url, r]));
    expect(by[PR(1)]).toEqual({ url: PR(1), state: "open" });
    // In the newest, so walked oldest first: 2.90.7 lacks it, 2.91.0.0 has it.
    expect(by[PR(2)]).toMatchObject({ state: "merged", release: { tag: "2.91.0.0" }, hasReleases: true });
    // Not in the newest: waiting for the next tag, in one compare.
    expect(by[PR(3)]).toMatchObject({ state: "merged", release: null, hasReleases: true });
    expect(calls.filter(c => c.includes("compare") && c.includes("b".repeat(40)))).toHaveLength(1);
    // A repo with no releases says only that it merged.
    expect(by[PR(4, "deploy")]).toEqual({ url: PR(4, "deploy"), state: "merged", mergedAt: Date.parse("2026-11-24T09:52:06Z") });
    expect(Object.keys(by)).toHaveLength(4);
    // GETs only, the releases listed once per repo.
    expect(calls.filter(c => c.startsWith("api")).every(c => c.startsWith("api --method GET"))).toBe(true);
    expect(calls.filter(c => c.includes("Grip-Security/saas-platform/releases"))).toHaveLength(1);
  });
});

describe("the brief and the lanes", () => {
  it("asks for lanes as outcomes, with the lanes there now", () => {
    const s = store();
    ingestLanes(s, [audit], T);
    const p = buildPrompt({ sessions: [], reach: { github: "off", slack: "off", jira: "off", linear: "off" }, tools: [], since: null, now: T, lanes: lanesForPrompt(s) });
    expect(p).toContain("CURRENT LANES (id · outcome · state · next step · some of its artifacts):");
    expect(p).toContain(`- [${s.lanes[0].id}] "Audit trail reaches customers' tools" · active · next: "Get #18492 reviewed"`);
    expect(p).toContain(`LANES: ${LANES_HOW}`);
    expect(LANES_HOW).toContain("A lane is an outcome I am working toward");
    expect(LANES_HOW).toContain("\"Teammates' PRs reviewed\"");
    expect(p).toContain('"lanes": [{ "id": "a lane id from CURRENT LANES, or leave it out for a new lane"');
    const none = buildPrompt({ sessions: [], reach: { github: "off", slack: "off", jira: "off", linear: "off" }, tools: [], since: null, now: T });
    expect(none).toContain("- (none yet: start them from what you read)");
  });

  it("keeps the model's lanes checked, and the runner hands them, and the releases, to the list", async () => {
    expect(normaliseBrief({ lanes: [{ id: "l_bad", title: "", artifacts: [] }, { title: "Ok", state: "watch", artifacts: [{ url: PR(9) }, { url: "nope" }] }] }).lanes)
      .toEqual([{ title: "Ok", state: "watch", artifacts: [{ title: "saas-platform#9", url: PR(9), source: "github" }] }]);
    const dir = tempDir();
    const todo = createStatusTodo({ dir, agent: async () => null, sessions: async () => ({ rows: [], digest: [] }) });
    const asked: string[][] = [];
    const github = {
      read: async () => ({ status: "on", account: "hagai", review: [], mine: [], linkStates: [] }),
      reviewViews: async () => new Map(),
      releaseStates: async (urls: string[]) => { asked.push(urls); return [{ url: PR(18492), state: "merged", mergedAt: T, release: null, hasReleases: true }]; },
    };
    const brief = createStatusBrief({
      dir, todo, github,
      sessions: async () => ({ rows: [{ id: "s-1", state: "idle", since: T, lastEventAt: T }], envelopes: [] }),
      agent: async () => ({ listConnectors: async () => [], runAgent: async () => ({ ok: true, json: { points: ["x: y"], lanes: [
        { ...audit, state: "watch", artifacts: [...audit.artifacts, { sessionId: "made-up", title: "nope" }, { sessionId: "s-1", title: "real" }] },
      ] } }) }),
    });
    await brief.refresh(); await brief.settled(); await todo.settled();
    expect(asked).toEqual([[PR(18492)]]);
    const view = await todo.view();
    expect(view.lanes).toHaveLength(1);
    const arts = view.lanes[0].artifacts;
    expect(arts.map((a: { sessionId?: string; url?: string }) => a.sessionId ?? a.url)).toEqual([JIRA("DIS-25461"), PR(18492), "s-1"]);
    expect(arts.find((a: { kind: string }) => a.kind === "pr").release).toMatchObject({ state: "merged", release: null, hasReleases: true });
    // And the user's hand, through the list, kept through a save.
    expect(await todo.lane({ op: "create", title: "Power Platform SSPM ships" })).toMatchObject({ ok: true, laneId: expect.stringMatching(/^l_/) });
    await todo.settled();
    const again = createStatusTodo({ dir, agent: async () => null, sessions: async () => ({ rows: [], digest: [] }) });
    expect((await again.view()).lanes.map((l: Lane) => l.title)).toEqual(["Audit trail reaches customers' tools", "Power Platform SSPM ships"]);
  });
});

const lane = (over: Partial<Lane> = {}): Lane => ({ id: "l_000000000001", title: "Audit", state: "active", stateBy: "brief", named: false, origin: "brief", artifacts: [], createdAt: T, updatedAt: T, ...over });
const task = (id: string, link: TodoItem["link"] = null): TodoItem => ({ id, title: id, kind: "todo", origin: "brief", link, state: "open", createdAt: T, updatedAt: T });

describe("lanes on the page", () => {
  it("place each task by the deck's answer, else by the session its PR is worked in", () => {
    const l1 = lane({ artifacts: [{ key: `session:${SID}`, kind: "session", title: "Kafka", source: "session", by: "brief", sessionId: SID }] });
    const l2 = lane({ id: "l_000000000002", title: "Other" });
    const { byLane, loose } = tasksByLane([task("a"), task("b"), task("c", { kind: "session", sessionId: SID }), task("d")], [l1, l2], { a: l2.id, d: "l_gone" }, { b: SID });
    expect([...byLane].map(([id, items]) => [id, items.map(i => i.id)])).toEqual([[l2.id, ["a"]], [l1.id, ["b", "c"]]]);
    expect(loose.map(i => i.id)).toEqual(["d"]);
  });

  it("list lanes with something waiting first, then at work, then the most to do", () => {
    const a = lane({ id: "l_a", updatedAt: T + 3 }), b = lane({ id: "l_b", updatedAt: T + 2 }), c = lane({ id: "l_c", updatedAt: T + 1 }), d = lane({ id: "l_d", updatedAt: T + 4 });
    const facts: Record<string, { waiting: number; todo: number; working: boolean }> = { l_a: { waiting: 0, todo: 1, working: false }, l_b: { waiting: 2, todo: 0, working: false }, l_c: { waiting: 0, todo: 0, working: true }, l_d: { waiting: 0, todo: 0, working: false } };
    expect(sortLanes([a, b, c, d], l => facts[l.id]).map(l => l.id)).toEqual(["l_b", "l_c", "l_a", "l_d"]);
  });

  it("group a lane's artifacts by kind, and say what a release says", () => {
    const l = lane({ artifacts: [
      { key: "k1", kind: "slack", title: "s", source: "slack", by: "brief", url: SLACK },
      { key: "k2", kind: "ticket", title: "t", source: "jira", by: "brief", url: JIRA("DIS-1") },
      { key: "k3", kind: "pr", title: "p", source: "github", by: "brief", url: PR(1), release: { state: "merged", release: { tag: "2.91.0.0", at: T }, hasReleases: true } },
    ] });
    expect(artifactGroups(l).map(g => g.kind)).toEqual(["ticket", "pr", "slack"]);
    expect(releaseWords(l.artifacts[2])).toMatchObject({ key: "brief.lanes.release.in", values: { tag: "2.91.0.0" } });
    expect(releaseWords({ ...l.artifacts[2], release: { state: "merged", release: null, hasReleases: true } })).toEqual({ key: "brief.lanes.release.waiting" });
    expect(releaseWords({ ...l.artifacts[2], release: { state: "open" } })).toEqual({ key: "brief.lanes.release.open" });
    expect(releaseWords(l.artifacts[0])).toBeNull();
    expect(taskMove(task("t1", { kind: "pr", url: PR(2) }), "l_x")).toEqual({ op: "move", key: "item:t1", to: "l_x", url: PR(2), title: "t1" });
  });

  it("draw each lane with its artifacts, a new-lane button, Watch in prod and the archived lanes", () => {
    const t = ((k: string, v?: Record<string, unknown>) => (v ? `${k}${JSON.stringify(v)}` : k)) as never;
    const active = lane({ title: "Audit trail reaches customers' tools", next: "Merge #18492", artifacts: [
      { key: `url:${PR(18492)}`, kind: "pr", title: "saas-platform#18492", source: "github", by: "brief", url: PR(18492) },
      { key: `session:${SID}`, kind: "session", title: "Kafka consumer", source: "session", by: "brief", sessionId: SID },
    ] });
    const watch = lane({ id: "l_000000000009", title: "Workday detections live", state: "watch", artifacts: [
      { key: `url:${PR(17844)}`, kind: "pr", title: "saas-platform#17844", source: "github", by: "brief", url: PR(17844), release: { state: "merged", release: { tag: "2.90.0.0", at: T }, hasReleases: true } },
    ] });
    const html = renderToStaticMarkup(createElement(MissionLanes, {
      lanes: [active, watch], archived: [lane({ id: "l_000000000008", title: "Old outcome", state: "archived" })],
      tasks: new Map([[active.id, [task("Fix the title check")]]]), waiting: new Map([[active.id, 1]]), loose: [task("Loose one")],
      renderTask: (i: TodoItem) => createElement("li", { key: i.id }, i.title),
      session: () => ({ label: "Kafka consumer for dashboard audit trail", live: "working", working: true, app: true }),
      liveWords: (s: string) => s, onOpenSession: () => {}, onOpenDesktop: () => {}, onLane: () => {}, t,
    }));
    for (const s of ["brief.lanes.new", "Audit trail reaches customers&#x27; tools", "brief.lanes.next{&quot;next&quot;:&quot;Merge #18492&quot;}",
      "brief.lanes.waiting{&quot;n&quot;:1}", "brief.lanes.working", "Fix the title check", "brief.lanes.kind.pr", "brief.lanes.kind.session",
      "Kafka consumer for dashboard audit trail", "brief.lanes.loose", "Loose one", "brief.lanes.watch", "Workday detections live",
      "brief.lanes.release.in", "2.90.0.0", "brief.lanes.archived", "Old outcome", "brief.lanes.unarchive", "brief.lanes.archive", "brief.lanes.addPlaceholder"]) {
      expect(html, s).toContain(s);
    }
  });
});
