// Mission's lanes: the user's work as outcomes (src/server/status-lanes.mjs),
// in place of one long To do list (owner, 2026-11-30). Each lane shows its
// next step, its tasks, and its Artifacts: the tickets, pull requests, Claude
// sessions, Slack threads and links that serve it. Lanes can be created,
// renamed, archived and moved to Watch in prod, and an artifact or a task
// moved to another lane; what the user does here always wins over the brief.
// Lanes whose work is merged sit under Watch in prod, each PR saying which
// release it first reached, or that it waits for the next version tag.
import { useState, type FormEvent, type MouseEvent, type ReactNode } from "react";
import type { TFunction } from "../i18n";
import { KitIcon } from "./kit-icons";
import { ExternalLinkGlyph } from "./action-glyphs";
import { safeHref } from "../status-brief";
import { NO_LANE, type Lane, type LaneArtifact, type LaneOp, type TodoItem } from "../status-todo";
import { artifactGroups, releaseWords, sortLanes } from "../lanes";

/** What the page knows of a session an artifact names. */
export interface SessionFacts { label: string; live: string | null; working: boolean; app: boolean }

export interface LanesProps {
  /** Lanes not archived: the active ones and Watch in prod. */
  lanes: readonly Lane[];
  archived: readonly Lane[];
  /** Each lane's open tasks that are not waiting on the user. */
  tasks: ReadonlyMap<string, TodoItem[]>;
  /** How many of each lane's tasks wait on the user (listed above, under
   *  Waiting on you). */
  waiting: ReadonlyMap<string, number>;
  loose: readonly TodoItem[];
  renderTask: (item: TodoItem) => ReactNode;
  session: (sessionId: string) => SessionFacts | null;
  liveWords: (live: string) => string;
  onOpenSession: (sessionId: string) => void;
  onOpenDesktop: (sessionId: string) => void;
  onLane: (op: LaneOp) => void;
  t: TFunction;
}

export default function MissionLanes(p: LanesProps) {
  const { lanes, archived, loose, onLane, t } = p;
  const facts = (l: Lane) => ({
    waiting: p.waiting.get(l.id) ?? 0,
    todo: p.tasks.get(l.id)?.length ?? 0,
    working: l.artifacts.some(a => a.sessionId && p.session(a.sessionId)?.working),
  });
  const active = sortLanes(lanes.filter(l => l.state === "active"), facts);
  const watch = sortLanes(lanes.filter(l => l.state === "watch"), facts);
  const card = (l: Lane) => <LaneCard key={l.id} {...p} lane={l} facts={facts(l)} />;
  return (
    <section className="ml" aria-labelledby="ml-title">
      <div className="ml-bar">
        <h3 className="mi-h" id="ml-title">{t("brief.lanes")}<span className="mi-n">{active.length}</span></h3>
        <NewLane onLane={onLane} t={t} />
      </div>
      {active.length ? <ul className="ml-list">{active.map(card)}</ul> : <p className="mi-empty">{t("brief.lanes.empty")}</p>}
      {loose.length > 0 && (
        <section className="ml-loose" aria-labelledby="ml-loose">
          <h3 className="mi-h" id="ml-loose">{t("brief.lanes.loose")}<span className="mi-n">{loose.length}</span></h3>
          <ul className="mi-tasks">{loose.map(p.renderTask)}</ul>
        </section>
      )}
      {watch.length > 0 && (
        <details className="ml-fold" open={watch.some(l => (p.waiting.get(l.id) ?? 0) > 0)}>
          <summary className="mi-h">{t("brief.lanes.watch")}<span className="mi-n">{watch.length}</span></summary>
          <ul className="ml-list">{watch.map(card)}</ul>
        </details>
      )}
      {archived.length > 0 && (
        <details className="ml-fold">
          <summary className="mi-h">{t("brief.lanes.archived")}<span className="mi-n">{archived.length}</span></summary>
          <ul className="mi-plain">
            {archived.map(l => (
              <li key={l.id} className="mi-plain-row">
                <span>{l.title}</span>
                <button type="button" className="stp-chip" onClick={() => onLane({ op: "unarchive", id: l.id })}>{t("brief.lanes.unarchive")}</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function NewLane({ onLane, t }: { onLane: (op: LaneOp) => void; t: TFunction }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  if (!open) {
    return <button type="button" className="stp-chip ml-new" onClick={() => setOpen(true)}><KitIcon name="plus" />{t("brief.lanes.new")}</button>;
  }
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const v = title.trim();
    if (!v) return;
    onLane({ op: "create", title: v });
    setTitle("");
    setOpen(false);
  };
  return (
    <form className="ml-form" onSubmit={submit}>
      <input className="ml-input" value={title} onChange={e => setTitle(e.target.value)} maxLength={80} autoFocus
        placeholder={t("brief.lanes.newPlaceholder")} aria-label={t("brief.lanes.new")} />
      <button type="submit" className="stp-chip" disabled={!title.trim()}>{t("brief.lanes.create")}</button>
      <button type="button" className="stp-chip" onClick={() => { setOpen(false); setTitle(""); }}>{t("brief.lanes.cancel")}</button>
    </form>
  );
}

function LaneCard({ lane, lanes, facts, tasks, renderTask, onLane, t, ...p }: LanesProps & { lane: Lane; facts: { waiting: number; todo: number; working: boolean } }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(lane.title);
  const [link, setLink] = useState("");
  const mine = tasks.get(lane.id) ?? [];
  const groups = artifactGroups(lane);
  const rename = (e: FormEvent) => {
    e.preventDefault();
    const v = name.trim();
    if (v && v !== lane.title) onLane({ op: "rename", id: lane.id, title: v });
    setRenaming(false);
  };
  const add = (e: FormEvent) => {
    e.preventDefault();
    const v = link.trim();
    if (!v) return;
    onLane({ op: "add", id: lane.id, url: v });
    setLink("");
  };
  return (
    <li className="ml-lane" data-state={lane.state} data-waiting={facts.waiting ? "" : undefined}>
      <div className="ml-head">
        {renaming ? (
          <form className="ml-form" onSubmit={rename}>
            <input className="ml-input" value={name} onChange={e => setName(e.target.value)} maxLength={80} autoFocus aria-label={t("brief.lanes.rename")} />
            <button type="submit" className="stp-chip">{t("brief.lanes.save")}</button>
            <button type="button" className="stp-chip" onClick={() => { setRenaming(false); setName(lane.title); }}>{t("brief.lanes.cancel")}</button>
          </form>
        ) : <p className="ml-title">{lane.title}</p>}
        <span className="ml-badges">
          {facts.waiting > 0 && <span className="ml-badge" data-tone="ask">{t("brief.lanes.waiting", { n: facts.waiting })}</span>}
          {facts.todo > 0 && <span className="ml-badge">{t("brief.lanes.todo", { n: facts.todo })}</span>}
          {facts.working && <span className="ml-badge" data-tone="work">{t("brief.lanes.working")}</span>}
        </span>
        <details className="ml-menu">
          <summary className="glyph-btn" aria-label={t("brief.lanes.actions", { title: lane.title })} title={t("brief.lanes.actions", { title: lane.title })}><KitIcon name="more" /></summary>
          <div className="ml-menu-pop">
            <button type="button" className="ml-menu-item" onClick={e => { closeMenu(e); setName(lane.title); setRenaming(true); }}>{t("brief.lanes.rename")}</button>
            <button type="button" className="ml-menu-item" onClick={e => { closeMenu(e); onLane({ op: lane.state === "watch" ? "activate" : "watch", id: lane.id }); }}>{t(lane.state === "watch" ? "brief.lanes.toActive" : "brief.lanes.toWatch")}</button>
            <button type="button" className="ml-menu-item" onClick={e => { closeMenu(e); onLane({ op: "archive", id: lane.id }); }}>{t("brief.lanes.archive")}</button>
          </div>
        </details>
      </div>
      {lane.next && <p className="ml-next">{t("brief.lanes.next", { next: lane.next })}</p>}
      {mine.length > 0 && <ul className="mi-tasks">{mine.map(renderTask)}</ul>}
      <details className="ml-arts" open={lane.state === "watch" || lane.artifacts.length <= 6}>
        <summary className="ml-arts-h">{t("brief.lanes.artifacts")}<span className="mi-n">{lane.artifacts.length}</span></summary>
        {groups.map(g => (
          <div key={g.kind} className="ml-group">
            <p className="ml-group-h">{t(`brief.lanes.kind.${g.kind}`)}</p>
            <ul className="ml-arts-list">
              {g.items.map(a => <ArtifactRow key={a.key} a={a} lane={lane} lanes={lanes} onLane={onLane} t={t} {...p} />)}
            </ul>
          </div>
        ))}
        <form className="ml-form" onSubmit={add}>
          <input className="ml-input" type="url" value={link} onChange={e => setLink(e.target.value)} maxLength={2000}
            placeholder={t("brief.lanes.addPlaceholder")} aria-label={t("brief.lanes.addPlaceholder")} />
          <button type="submit" className="stp-chip" disabled={!link.trim()}>{t("brief.lanes.add")}</button>
        </form>
      </details>
    </li>
  );
}

function ArtifactRow({ a, lane, lanes, onLane, session, liveWords, onOpenSession, onOpenDesktop, t }: Pick<LanesProps, "session" | "liveWords" | "onOpenSession" | "onOpenDesktop" | "onLane" | "t"> & { a: LaneArtifact; lane: Lane; lanes: readonly Lane[] }) {
  const s = a.sessionId ? session(a.sessionId) : null;
  const rel = a.kind === "pr" ? releaseWords(a) : null;
  const href = a.url ? safeHref(a.url) : null;
  const label = s?.label || a.title;
  const head = href ? (
    <a className="ml-art-link" href={href} target="_blank" rel="noreferrer noopener" title={a.title}>{label}<ExternalLinkGlyph /></a>
  ) : a.sessionId ? (
    <button type="button" className="ml-art-link" onClick={() => (s?.app ? onOpenDesktop : onOpenSession)(a.sessionId!)}
      title={t(s?.app ? "brief.open.desktop" : "brief.open.session")}>{label}</button>
  ) : <span className="ml-art-link">{label}</span>;
  return (
    <li className="ml-art" data-kind={a.kind} data-src={a.source}>
      {head}
      {a.state && <span className="ml-art-state">{a.state}</span>}
      {s?.live && <span className="ml-art-state" data-live={s.live}>{liveWords(s.live)}</span>}
      {rel && <span className="ml-art-rel" data-released={a.release?.release ? "" : undefined}>{t(rel.key, rel.values)}</span>}
      <span className="ml-art-acts">
        <MoveMenu lanes={lanes} current={lane.id} label={t("brief.lanes.move", { title: a.title })} t={t}
          onPick={to => onLane({ op: "move", key: a.key, to, url: a.url, sessionId: a.sessionId, title: a.title })} />
        <button type="button" className="glyph-btn" onClick={() => onLane({ op: "remove", id: lane.id, key: a.key })}
          aria-label={t("brief.lanes.remove", { title: a.title })} title={t("brief.lanes.remove", { title: a.title })}><KitIcon name="close" /></button>
      </span>
    </li>
  );
}

/** Close the menu a press came from: a <details> that opened it. */
function closeMenu(e: MouseEvent<HTMLElement>) {
  (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
}

/** "Move to…": every other lane, and No lane when it is in one. A menu like
 *  the lane's own, not a <select>, whose option list the OS draws. */
function MoveMenu({ lanes, current, label, onPick, none = false, compact = false, t }: { lanes: readonly Lane[]; current: string | null; label: string; onPick: (to: string) => void; none?: boolean; compact?: boolean; t: TFunction }) {
  const others = lanes.filter(l => l.id !== current && l.state !== "archived");
  if (!others.length && !(none && current)) return null;
  return (
    <details className="ml-menu">
      <summary className={compact ? "glyph-btn" : "stp-chip"} aria-label={label} title={label}>{compact ? <KitIcon name="group" /> : t("brief.lanes.moveTo")}</summary>
      <div className="ml-menu-pop">
        {others.map(l => <button key={l.id} type="button" className="ml-menu-item" onClick={e => { closeMenu(e); onPick(l.id); }}>{l.title}</button>)}
        {none && current && <button type="button" className="ml-menu-item" onClick={e => { closeMenu(e); onPick(NO_LANE); }}>{t("brief.lanes.noLane")}</button>}
      </div>
    </details>
  );
}

/** A task's own "move to a lane": every other lane, and No lane. */
export function TaskLaneMenu({ laneId, lanes, onMove, title, t }: { laneId: string | null; lanes: readonly Lane[]; onMove: (to: string) => void; title: string; t: TFunction }) {
  // A glyph, not words: a task's card already carries four controls.
  return <MoveMenu lanes={lanes} current={laneId} none compact label={t("brief.lanes.move", { title })} onPick={onMove} t={t} />;
}
