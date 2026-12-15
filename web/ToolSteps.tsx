// The agent's steps in the chat: a run of tool calls as one group line ("Read 3 files, ran 2 commands"), each step as
// icon + label (web/toolitem.ts, set by the server), opened: its arguments as key/value lines, its command in a shell
// block, then its output. Never JSON on a line; JSON only in the copy action. A group of one step shows that step.
// Rules: web/toolgroup.ts (shared with the phone apps through shared/feed/toolgroup.cases.json).
import { useEffect, useState, type ReactNode } from "react";
import type { Tool } from "./chatitems.ts";
import { I } from "./icons.tsx";
import { getLang, serverText, useT } from "./i18n.ts";
import { IconButton } from "./ui.tsx";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./components/ui/collapsible.tsx";
import { argLineText, groupText, stepLabel, type GroupStep } from "./toolgroup.ts";
import { isThinking, toolArgs, toolItem, type ToolIcon } from "./toolitem.ts";
import { subMetaText, type StepSub } from "./stepsub.ts";
import { stepNote } from "./stepnote.ts";
import { Md } from "./md.tsx";

/** The icon of each name the server gives (toolitem.ts ToolIcon). */
const ICONS: Record<ToolIcon, () => ReactNode> = {
  terminal: I.terminal, file: I.artifact, pencil: I.pencil, search: I.search, globe: I.globe, cursor: I.pick, monitor: I.laptop,
  robot: I.bot, sparkle: I.sparkle, list: I.listView, plug: I.plug, wrench: I.gear,
};

/** A step with its item model: the server's, else made here (an event the server sent before it had one). */
function withItem(t: Tool) {
  if (t.labelKey) return t;
  return t.kind === "tool" ? { ...t, ...toolItem(t) } : { ...t, ...stepNote(t) };
}

const groupStep = (t: Tool): GroupStep => {
  if (t.kind === "command") return { ran: t.where === "mac" ? "mac" : "you" };
  if (t.kind === "orchestrator") return { act: "orchestrator" };
  const w = withItem(t) as Extract<Tool, { kind: "tool" }>;
  return { act: w.act, labelKey: w.labelKey, source: w.source };
};

// The step's typed item when the server sent one (shared/items/chatitem.ts), else its older fields. An item that is
// `interrupted` is a step of a turn that is over: `live` is false then, as with the older fields.
const failedOf = (t: Tool) => (t.item ? t.item.status === "failed" : t.kind === "tool" ? !!t.isError || t.sub?.status === "failed" : t.kind === "command" ? t.exitCode !== 0 && t.exitCode !== null : false);
const runningOf = (t: Tool) => (t.item ? RUNNING.has(t.item.status) : t.kind === "tool" ? t.result === undefined || t.sub?.status === "running" : t.kind === "command" ? t.exitCode === null : false);
const RUNNING = new Set(["running", "interrupted", "pending"]);

/** A subagent's progress after its step's label ("Running · 12 tool uses · 1m 4s"); its time goes on each second while
 *  it runs. */
function SubMeta({ sub }: { sub: StepSub }) {
  const tr = useT();
  const running = sub.status === "running";
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [running]);
  const text = subMetaText(sub, now, tr);
  return text ? <span className="tstep-meta">{text}</span> : null;
}

function Diffstat({ added, removed }: { added: number; removed: number }) {
  if (!added && !removed) return null;
  return (
    <span className="diffstat">
      {added ? <span className="add">+{added}</span> : null}
      {removed ? <span className="del">−{removed}</span> : null}
    </span>
  );
}

/** One step: closed, its icon and label; opened, its arguments, command and output. */
export function ToolRow({ t, live = false }: { t: Tool; live?: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const failed = failedOf(t);
  const running = live && runningOf(t);
  const w = withItem(t);
  const text = stepLabel(w, tr);
  let icon: ReactNode;
  if (t.kind === "command") icon = <I.terminal />;
  else if (t.kind === "orchestrator") icon = <I.orchestrator />;
  else {
    const Icon = ICONS[(w as Extract<Tool, { kind: "tool" }>).icon ?? "wrench"] ?? I.gear;
    icon = <Icon />;
  }
  // An orchestrator note without a reason or text has nothing to open.
  const opens = t.kind !== "orchestrator" || !!(t.reason?.trim() || t.text?.trim());
  return (
    <Collapsible open={open} onOpenChange={setOpen} disabled={!opens} className={`trow tstep ${failed ? "err" : ""}`}>
      <CollapsibleTrigger className="trow-line" title={text}>
        <span className="tstep-ico" aria-hidden>{icon}</span>
        <span className={`trow-sum${running ? " td-shimmer-text" : ""}`}>{text}</span>
        {t.kind === "tool" && <Diffstat added={t.added ?? 0} removed={t.removed ?? 0} />}
        {t.kind === "tool" && t.sub && <SubMeta sub={t.sub} />}
        {failed && <span className="fail-dot" title={tr("A step failed")} />}
      </CollapsibleTrigger>
      <CollapsibleContent className="trow-detail">{open && <StepDetail t={t} />}</CollapsibleContent>
    </Collapsible>
  );
}

/** An opened step: `key  value` lines, the command in a shell block, then the output; Copy gives the input as JSON. */
function StepDetail({ t }: { t: Tool }) {
  const tr = useT();
  if (t.kind === "orchestrator") {
    return (
      <div className="orch-open">
        {t.reason && <span className="orch-reason">{serverText(t.reason)}</span>}
        {t.text && <Md text={t.text} />}
      </div>
    );
  }
  if (t.kind === "command") {
    return (
      <>
        <pre className="tstep-cmd">{t.command}</pre>
        <pre className="out">{t.secret ? tr("(output hidden: secret)") : t.output || tr("(no output)")}</pre>
      </>
    );
  }
  // The agent's thinking: its text, as written (no arguments, no copy of an input).
  if (isThinking(t)) return <div className="tstep-think">{t.result || tr("(no output)")}</div>;
  const a = toolArgs(t);
  return (
    <>
      <div className="tstep-head">
        <span className="tstep-name">{t.name}</span>
        <IconButton size="sm" onClick={() => void navigator.clipboard.writeText(t.input)} tip={tr("Copy the input as JSON")} label={tr("Copy the input as JSON")}>
          <I.copy />
        </IconButton>
      </div>
      {a.args.length > 0 && (
        <dl className="tstep-kv">
          {a.args.map((r, i) => (
            <div key={i}>
              <dt style={r.d ? { paddingInlineStart: r.d * 12 } : undefined}>{r.k}</dt>
              <dd>{argLineText(r, tr)}</dd>
            </div>
          ))}
        </dl>
      )}
      {a.command && <pre className="tstep-cmd">{a.command}</pre>}
      {t.sub?.summary && (
        <div className="tstep-sub">
          <span className="tstep-name">{tr("Subagent result")}</span>
          <p>{t.sub.summary}</p>
        </div>
      )}
      {a.raw && <pre>{a.raw}</pre>}
      {t.result === undefined || (t.sub?.status === "running" && !t.result) ? <div className="tstep-running td-shimmer-text">{tr("Running…")}</div> : <pre className="out">{t.result || tr("(no output)")}</pre>}
    </>
  );
}

/** A run of steps: one line from what they did; while live, the newest step's label shimmers instead. One step: that
 *  step itself. */
export function ToolGroup({ tools, live }: { tools: Tool[]; live: boolean }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  if (tools.length === 1) return <ToolRow t={tools[0]} live={live} />;
  const added = tools.reduce((n, t) => n + (t.kind === "tool" ? (t.added ?? 0) : 0), 0);
  const removed = tools.reduce((n, t) => n + (t.kind === "tool" ? (t.removed ?? 0) : 0), 0);
  const failed = tools.some(failedOf);
  const last = tools[tools.length - 1];
  const working = live && runningOf(last);
  const text = working ? stepLabel(withItem(last), tr) : groupText(tools.map(groupStep), tr, getLang());
  return (
    <Collapsible open={open} onOpenChange={setOpen} className={`tgroup ${open ? "open" : ""}`}>
      <CollapsibleTrigger className="tgroup-line">
        <span className={working ? "td-shimmer-text" : undefined}>{text}</span>
        <Diffstat added={added} removed={removed} />
        {failed && <span className="fail-dot" title={tr("A step failed")} />}
        <span className="chev">
          <I.chevron />
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className="tgroup-body">
        {tools.map((t, i) => (
          <ToolRow key={t.id} t={t} live={live && i === tools.length - 1} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}
