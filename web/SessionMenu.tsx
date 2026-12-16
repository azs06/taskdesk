// Right-click menu of a session row: mark read or unread, pin, rename, archive, delete (and Move to folder with custom
// folders). shadcn's DropdownMenu at the pointer (an invisible anchor there, PointMenu): Radix gives arrow keys,
// typeahead, Esc and keeps it on screen. Delete asks in a side menu; Rename turns it into a small Popover with the
// field at the same place (a menu cannot hold a text field: its typeahead takes the keys).
import { useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { I } from './icons.tsx';
import { useT } from './i18n.ts';
import type { PersonInfo } from './team.ts';
import { Avatar } from './Team.tsx';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger } from './components/ui/dropdown-menu.tsx';
import { Popover, PopoverAnchor, PopoverContent } from './components/ui/popover.tsx';
import { Input } from './components/ui/input.tsx';

export type SessionMenuProps = {
  at: { x: number; y: number };
  unread: boolean;
  pinned: boolean;
  archived: boolean;
  bot?: boolean;
  title: string;
  /** false: the task's person may not do it (shown greyed out). */
  can: { rename: boolean; archive: boolean; delete: boolean };
  onUnread: () => void;
  onPin: (() => void) | null;
  onLater?: (() => void) | null;
  onBotEdit?: (() => void) | null;
  botProjects?: {
    projects: string[];
    current: string;
    onPick: (project: string) => void;
  } | null;
  botPeople?: {
    people: PersonInfo[];
    owner?: string;
    team: string[];
    onOwner: (id: string) => void;
    onToggleTeam: (id: string) => void;
  } | null;
  onRename: (title: string) => void;
  onArchive: () => void;
  archiveLabel?: string;
  onDelete: () => void;
  onFolder: (() => void) | null;
  onClose: () => void;
};

/** The invisible point a menu or popover opens at (the pointer of a right click, the corner of a row's ⋯). */
export function PointAnchor({ at, ...rest }: { at: { x: number; y: number } } & ComponentProps<'span'>) {
  // The trigger or anchor (asChild) hands its ref and props down: the menu measures this span to place itself.
  // design-lint: allow the pointer's place, only known at run time
  return <span {...rest} className="point-anchor" style={{ left: at.x, top: at.y }} aria-hidden="true" />;
}

/** A DropdownMenu that opens at a point (a right click) instead of under a button. Not modal: a right click on
 *  another row closes this one and opens that one's, as before. */
export function PointMenu({ at, label, className, onClose, onCloseAutoFocus, children }: { at: { x: number; y: number }; label: string; className?: string; onClose: () => void; onCloseAutoFocus?: (e: Event) => void; children: ReactNode }) {
  return (
    <DropdownMenu open onOpenChange={(o) => !o && onClose()}>
      <DropdownMenuTrigger asChild>
        <PointAnchor at={at} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="bottom" sideOffset={0} className={className} aria-label={label} onContextMenu={(e) => e.preventDefault()} onCloseAutoFocus={onCloseAutoFocus}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function SessionMenu(p: SessionMenuProps) {
  const tr = useT();
  const [step, setStep] = useState<'menu' | 'rename'>('menu');
  const renaming = useRef(false);
  const [name, setName] = useState(p.title);
  const { onClose } = p;
  if (step === 'rename')
    return (
      <Popover open onOpenChange={(o) => !o && onClose()}>
        <PopoverAnchor asChild>
          <PointAnchor at={p.at} />
        </PopoverAnchor>
        <PopoverContent className="row-menu-pop" aria-label={tr('Rename')} onContextMenu={(e) => e.preventDefault()}>
          <form
            className="row-menu-form"
            onSubmit={(e) => {
              e.preventDefault();
              const t = name.trim();
              if (t && t !== p.title) p.onRename(t);
              onClose();
            }}
          >
            <div className="menu-label">{tr('Rename')}</div>
            <Input className="side-sort-input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} aria-label={tr('Chat name')} />
          </form>
        </PopoverContent>
      </Popover>
    );
  // Rename turns the menu into its popover: the menu must not hand the focus back on its way out (the popover's
  // field has it, and a focus outside would close the popover at once).
  const toRename = (e: Event) => (e.preventDefault(), (renaming.current = true), setStep('rename'));
  return (
    <PointMenu at={p.at} label={tr('Chat actions')} onClose={onClose} onCloseAutoFocus={(e) => renaming.current && e.preventDefault()}>
      <DropdownMenuItem onSelect={p.onUnread}>
        {p.unread ? <I.check /> : <I.message />}
        <span>{p.unread ? tr('Mark as read') : tr('Mark as unread')}</span>
      </DropdownMenuItem>
      {p.onPin && (
        <DropdownMenuItem onSelect={p.onPin}>
          <I.pin />
          <span>{p.pinned ? tr('Unpin') : tr('Pin')}</span>
        </DropdownMenuItem>
      )}
      {!p.bot && (
        <DropdownMenuItem disabled={!p.can.rename} onSelect={toRename}>
          <I.pencil />
          <span>{tr('Rename')}</span>
        </DropdownMenuItem>
      )}
      {p.onLater && (
        <DropdownMenuItem onSelect={p.onLater}>
          <I.clock />
          <span>{tr('Later')}</span>
        </DropdownMenuItem>
      )}
      {p.onBotEdit && (
        <DropdownMenuItem onSelect={p.onBotEdit}>
          <I.pencil />
          <span>{tr('Edit')}</span>
        </DropdownMenuItem>
      )}
      {p.botProjects && (
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <I.folder />
            <span>{tr('Change project…')}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {p.botProjects.projects.map((proj) => (
              <DropdownMenuItem key={proj} onSelect={() => p.botProjects!.onPick(proj)} style={{ paddingLeft: 8 + (proj.split(' / ').length - 1) * 14 }}>
                <I.folder />
                <span>{proj.split(' / ').pop()}</span>
                {p.botProjects!.current === proj && <I.check />}
              </DropdownMenuItem>
            ))}
            {p.botProjects.projects.length > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={() => p.botProjects!.onPick('')}>
              <span>{tr('No project')}</span>
              {!p.botProjects!.current && <I.check />}
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      )}
      {p.botPeople && p.botPeople.people.length > 1 && (
        <>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <I.user />
              <span>{tr('Assign owner…')}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {p.botPeople.people.map((person) => (
                <DropdownMenuItem key={person.id} onSelect={() => p.botPeople!.onOwner(person.id)}>
                  <Avatar person={person.id} size={16} />
                  <span>{person.name}</span>
                  {p.botPeople!.owner === person.id && <I.check />}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <I.people />
              <span>{tr('Add people…')}</span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {p.botPeople.people
                .filter((person) => person.id !== p.botPeople!.owner)
                .map((person) => {
                  const on = p.botPeople!.team.includes(person.id);
                  return (
                    <DropdownMenuItem key={person.id} onSelect={(e) => (e.preventDefault(), p.botPeople!.onToggleTeam(person.id))}>
                      <Avatar person={person.id} size={16} />
                      <span>{person.name}</span>
                      {on && <I.check />}
                    </DropdownMenuItem>
                  );
                })}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </>
      )}
      {p.onFolder && (
        <DropdownMenuItem onSelect={(e) => (e.preventDefault(), p.onFolder?.(), onClose())}>
          <I.folder />
          <span>{tr('Move to project…')}</span>
        </DropdownMenuItem>
      )}
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={!p.can.archive} onSelect={p.onArchive}>
        {p.bot && !p.archiveLabel ? (p.archived ? <I.reply /> : <I.stop />) : p.archived ? <I.unarchive /> : <I.archive />}
        <span>{p.archiveLabel ?? (p.bot ? (p.archived ? tr('Restore Bot') : tr('End Bot')) : p.archived ? tr('Unarchive') : tr('Archive##verb'))}</span>
      </DropdownMenuItem>
      {/* Delete asks once more in its side menu (→ or a hover opens it, ← or esc goes back). */}
      <DropdownMenuSub>
        <DropdownMenuSubTrigger data-variant="destructive" disabled={!p.can.delete}>
          <I.trash />
          <span>{tr('Delete…')}</span>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent>
          <DropdownMenuLabel>{p.bot ? tr('Delete this Bot for good?') : tr('Delete this chat for good?')}</DropdownMenuLabel>
          <DropdownMenuItem variant="destructive" onSelect={p.onDelete}>
            <I.trash />
            <span>{tr('Delete')}</span>
          </DropdownMenuItem>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </PointMenu>
  );
}
