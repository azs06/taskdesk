// Side chats (web/sidechats.ts): the tab strip of a task's chats. On a phone it stands above the chat, its first tab
// the main chat. On a wide screen it stands on top of the side panel's Side chat tab, without the main chat (it shows
// beside it): one tab per side chat. A click opens a chat, + opens a new side chat (N), × archives one (E on its chat).
// ⇧← / ⇧→ move between the tabs.
// Each tab shows its chat's state with the sidebar's row mark (working, needs you, done, error).
import type { Task } from "./api.ts";
import { needsYou, viewOf } from "./view.ts";
import { rowMark, rowMarkText, type RowMark as RowMarkKind } from "./rowstatus.ts";
import { I } from "./icons.tsx";
import { CloseX, IconButton, StatusMark } from "./ui.tsx";
import { serverText, useT } from "./i18n.ts";

/** A tab's mark, the sidebar rows' rule (rowMark): a check once the chat is done, also a side chat that only ended with
 *  a plain reply. A fresh chat with nothing in it yet (idle, no result) shows none: a check there would read as done. */
const tabMark = (t: Task): RowMarkKind | null => {
  if (!t.busy && !t.pending && !t.asking && t.status === "input") return null;
  const mark = rowMark(t, viewOf(t), needsYou(t));
  // The sidebar reads a plain reply as "your turn" (?); in a tab it means the chat finished its turn: done.
  return mark === "question" && !t.asking && t.pending === "reply" ? "done" : mark;
};

type Props = { main?: Task; sides: Task[]; current: string; onOpen: (id: string) => void; onNew?: () => void; onClose: (t: Task) => void };

export function SideTabs({ main, sides, current, onOpen, onNew, onClose }: Props) {
  const tr = useT();
  const tab = (t: Task, side: boolean) => {
    const mark = tabMark(t);
    return (
    <div key={t.id} role="tab" aria-selected={t.id === current} className={`side-tab${t.id === current ? " on" : ""}`}>
      <button type="button" className="side-tab-open" onClick={() => onOpen(t.id)} data-tip={`${serverText(t.title)} · ⇧← / ⇧→`}>
        {mark && <StatusMark className="row-mark" state={mark} label={tr(rowMarkText(t, mark))} title={tr(rowMarkText(t, mark))} />}
        <span className="side-tab-title">{serverText(t.title)}</span>
      </button>
      {side && t.status !== "archived" && (
        <CloseX label={tr("Archive {title}", { title: t.title })} tip={tr("Archive this side chat · E")} className="side-tab-x" onClick={() => onClose(t)} />
      )}
    </div>
    );
  };
  return (
    <div className="side-tabs" role="tablist" aria-label={tr("This chat and its side chats")}>
      {main && tab(main, false)}
      {sides.map((s) => tab(s, true))}
      {onNew && (
        <IconButton size="sm" className="side-tab-new" onClick={onNew} tip={tr("New side chat · N")} label={tr("New side chat")}>
          <I.plus />
        </IconButton>
      )}
    </div>
  );
}
