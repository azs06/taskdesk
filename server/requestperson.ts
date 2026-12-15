import type { Ctx } from './ctx.ts';
import { isMultiplayer } from './people.ts';

/** Resolve the owner for routes shared by a person and their agents.
 * Single-user storage uses ''. Each route still decides which actions agents may take. */
export function personOf(ctx: Ctx): string | null {
  if (!isMultiplayer()) return '';
  if (!ctx.person) return null;
  if (ctx.actor.kind === 'person' && ctx.actor.person === ctx.person) return ctx.person;
  return ctx.actor.kind === 'agent' && ctx.actor.person === ctx.person ? ctx.person : null;
}
