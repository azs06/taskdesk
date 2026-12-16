// A project's page (#/projects/<id>, web/route.ts): its chats (active, then archived), its default working folder,
// shared instructions and text files. Keys: C new task in the project (App), J/K move, ↵ opens, S the project's settings.
// The phone apps have the same page (ios/Taskdesk/ProjectView.swift, Android ui/ProjectScreen.kt) with the rules of
// web/projects.ts.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type ProjectAppearance, type ProjectFile, type Sidebar, type SidebarProject, type Task } from "./api.ts";
import { I } from "./icons.tsx";
import { serverText, useT } from "./i18n.ts";
import { ago } from "./md.tsx";
import { Page } from "./Page.tsx";
import { projectChatSplit } from "./projects.ts";
import { rowMark, rowMarkText } from "./rowstatus.ts";
import { ProjectSettings } from "./SideSort.tsx";
import { isTyping } from "./typing.ts";
import { Badge, Button, Empty, IconButton, StatusMark } from "./ui.tsx";
import { needsYou, viewOf } from "./view.ts";

/** ⌘K "Project settings" on the page (the S key's twin). */
export const PROJECT_SETTINGS = "taskdesk:project-settings";

type Props = {
  project?: SidebarProject;
  membership: Sidebar["taskProjects"];
  liveTasks: Task[];
  onBack: () => void;
  onNew: () => void;
  onOpen: (task: Task) => void;
  onSave: (cwd: string, instructions: string, appearance: ProjectAppearance) => void;
};

export function ProjectPage({ project, membership, liveTasks, onBack, onNew, onOpen, onSave }: Props) {
  const tr = useT();
  const [editing, setEditing] = useState(false);
  const [loaded, setLoaded] = useState<Task[] | null>(null);
  const [error, setError] = useState(false);
  const [sel, setSel] = useState(0);
  const id = project?.id;
  // The server's answer has the archived chats too (the live list has none). Loaded again when the project's chats
  // change (membership, a new or archived chat), not on every update of any task.
  const memberKey = useMemo(
    () => liveTasks.filter((t) => membership[t.id] === id).map((t) => `${t.id}:${t.status}`).sort().join(","),
    [liveTasks, membership, id],
  );
  useEffect(() => {
    if (!id) return;
    let active = true;
    void api.projectTasks(id).then(
      (tasks) => {
        if (!active) return;
        setLoaded(tasks);
        setError(false);
      },
      () => { if (active) setError(true); },
    );
    return () => { active = false; };
  }, [id, memberKey]);

  // Live rows win over the loaded ones (titles and states move on while the page is open).
  const { active, archived } = useMemo(() => {
    const live = new Map(liveTasks.map((t) => [t.id, t]));
    const chats = (loaded ?? []).filter((t) => membership[t.id] === id).map((t) => live.get(t.id) ?? t);
    return projectChatSplit(chats);
  }, [loaded, liveTasks, membership, id]);
  const rows = useMemo(() => [...active, ...archived], [active, archived]);
  const cur = rows[Math.min(sel, rows.length - 1)];

  const ref = useRef({ rows, cur, editing, onOpen });
  ref.current = { rows, cur, editing, onOpen };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const r = ref.current;
      if (r.editing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented || isTyping(e)) return;
      if (document.querySelector(".scrim, .palette")) return;
      const k = e.key.toLowerCase();
      const go = (f: () => void) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        f();
      };
      if (k === "s" && project) go(() => setEditing(true));
      else if (!r.rows.length) return;
      else if (k === "j" || e.key === "ArrowDown") go(() => setSel((i) => Math.min(r.rows.length - 1, i + 1)));
      else if (k === "k" || e.key === "ArrowUp") go(() => setSel((i) => Math.max(0, i - 1)));
      else if (e.key === "Enter" && r.cur && !(document.activeElement instanceof HTMLButtonElement)) go(() => r.onOpen(r.cur!));
    };
    const onSettings = () => setEditing(true);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener(PROJECT_SETTINGS, onSettings);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener(PROJECT_SETTINGS, onSettings);
    };
  }, [project]);

  const row = (t: Task) => {
    const mark = rowMark(t, viewOf(t, Date.now()), needsYou(t));
    const i = rows.indexOf(t);
    return (
      <div key={t.id} role="listitem" className={`tp-row${cur?.id === t.id ? " sel" : ""}`} onMouseDown={() => setSel(i)}>
        <button /* design-lint: allow the list row of the shared task pages (tp-row, TaskPages.tsx) */ type="button" className="tp-main" onClick={() => onOpen(t)} data-tip={tr("Open its chat · ↵")}>
          <StatusMark className="row-mark" state={mark} label={tr(rowMarkText(t, mark))} title={tr(rowMarkText(t, mark))} />
          <span className="tp-text">
            <span className="tp-title">{t.bot?.name?.trim() || serverText(t.title)}</span>
            <span className="tp-meta">
              {needsYou(t) && t.status !== "archived" ? <Badge tone="now" size="sm">{tr("Needs you")}</Badge> : null}
              <span>{ago(t.updatedAt)}</span>
            </span>
          </span>
        </button>
      </div>
    );
  };

  return (
    <Page title={project?.name ?? tr("Project")} onBack={onBack} className="tp-pg project-page">
      {project ? (
        <>
          <div className="project-page-actions">
            <Button variant="primary" size="sm" onClick={onNew} tip={tr("New chat in {project}", { project: project.name }) + " · C"}>
              <I.plus />
              <span>{tr("New chat")}</span>
            </Button>
            <Button size="sm" onClick={() => setEditing(true)} tip={tr("Folder, instructions, icon and color") + " · S"}>
              <I.gear />
              <span>{tr("Project settings")}</span>
            </Button>
          </div>
          {project.cwd && <p className="project-page-folder"><I.folder />{project.cwd}</p>}
          {project.instructions && (
            <section>
              <h2>{tr("Project instructions")}</h2>
              <p className="project-page-instructions">{project.instructions}</p>
            </section>
          )}
          {error && <p role="alert">{tr("Could not load project chats.")}</p>}
          <section>
            <h2>{tr("Chats")}</h2>
            {active.length ? <div className="tp-list" role="list">{active.map(row)}</div>
              : loaded && <Empty>{tr("No chats in this project yet.")}</Empty>}
          </section>
          {archived.length > 0 && (
            <section>
              <h2>{tr("Archived")}</h2>
              <div className="tp-list" role="list">{archived.map(row)}</div>
            </section>
          )}
          <ProjectFiles id={project.id} />
          {editing && <ProjectSettings project={project} onClose={() => setEditing(false)} onSave={(cwd, instructions, appearance) => { onSave(cwd, instructions, appearance); setEditing(false); }} />}
        </>
      ) : <Empty>{tr("This project is unavailable.")}</Empty>}
    </Page>
  );
}

function ProjectFiles({ id }: { id: string }) {
  const tr = useT();
  const [files, setFiles] = useState<ProjectFile[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let active = true;
    void api.projectFiles(id).then(
      (list) => { if (active) setFiles(list); },
      () => { if (active) setError(tr("Could not load project files.")); },
    );
    return () => { active = false; };
  }, [id, tr]);

  async function change(update: () => Promise<ProjectFile[]>) {
    setBusy(true);
    setError("");
    try {
      setFiles(await update());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <h2>{tr("Project files")}</h2>
      <ul className="project-page-files">
        {files.map((file) => (
          <li key={file.id}>
            <I.clip />
            <span>{file.name}</span>
            <IconButton size="sm" label={tr("Remove project file {name}", { name: file.name })} disabled={busy}
              onClick={() => void change(() => api.changeProjectFiles(id, { remove: file.id }))}>
              <I.close />
            </IconButton>
          </li>
        ))}
      </ul>
      <input ref={picker} type="file" hidden accept="text/*,.md,.json,.csv,.yaml,.yml" onChange={(e) => {
        const file = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (!file) return;
        if (file.size > 24_000) {
          setError(tr("Choose a non-empty text file under 24 KB."));
          return;
        }
        void change(async () => api.changeProjectFiles(id, { name: file.name, text: await file.text() }));
      }} />
      <div>
        <Button size="sm" disabled={busy || files.length >= 10} onClick={() => picker.current?.click()} tip={tr("Text the project's chats can read, up to 10 files")}>
          <I.plus />
          <span>{tr("Add a text file (up to 24 KB)")}</span>
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
