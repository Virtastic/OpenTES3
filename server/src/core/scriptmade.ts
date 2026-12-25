// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2260: WHAT A QUEST'S SCRIPT MADE OF ITS OPPONENT IS THE CHARACTER'S, NOT ONE BODY'S. Ra'tesh takes the player's
// bribe and karrodScript makes Karrod weaker, once: Short Blade, Block, Medium Armor, Strength, Speed, and he loses his healing.
// The orders reached the one Karrod everybody sees. The duel is fought by a private copy (phase/fork.ts), made from his record: he
// had it all back at the first blow, and again after every death, Recall or reload. So they are kept on the character and given
// to each new copy that stands up for them. The bars are not kept here: a copy takes those from the body it is made of.
import type { JsLike } from '../proto/lser';
import { BASE_STATS, type OrderInput } from './scriptorders';

export interface MadeOrder { kind: 'stat' | 'spell' | 'werewolf'; args: Record<string, string | number | boolean>; script: string }
/** Ref key -> what this character's scripts made of the actor, oldest first. */
export type MadeOf = Record<string, MadeOrder[]>;
/** All that change themselves in this way in the retail data are about 60, 23 of them vampires of the three clans: a visit there must not
 *  push out whoever is still to be fought. The dead make room first, so the list stays short. */
const MAX_ACTORS = 64, MAX_ORDERS = 48;

/** The order as it is kept; undefined = not one that a copy made from the record would lack. A line of talk can be said again. */
export function madeOrder(kind: string, args: Record<string, JsLike>, script: string | undefined): MadeOrder | undefined {
  if (script === undefined || script.startsWith('@')) return undefined;
  const s = script.toLowerCase();
  if (kind === 'stat' && typeof args.stat === 'string' && BASE_STATS.has(args.stat) && typeof args.value === 'number' && (args.op === 'set' || (args.op === 'mod' && args.value !== 0))) {
    return { kind, args: { stat: args.stat, op: args.op, value: args.value }, script: s };
  }
  if (kind === 'spell' && typeof args.spell === 'string') return { kind, args: { spell: args.spell.toLowerCase(), added: args.added !== false }, script: s };
  if (kind === 'werewolf' && typeof args.on === 'boolean') return { kind, args: { on: args.on }, script: s };
  return undefined;
}

/** The list with one more order on it, or the same list when it says nothing new. What takes an earlier one back ends it. */
export function withMade(list: readonly MadeOrder[], o: MadeOrder): readonly MadeOrder[] {
  const a = o.args;
  if (o.kind === 'stat' && a['op'] === 'set') {
    const same = (x: MadeOrder): boolean => x.kind === 'stat' && x.args['stat'] === a['stat'];
    const of = list.filter(same);
    return of.length === 1 && of[0]!.args['op'] === 'set' && of[0]!.args['value'] === a['value'] ? list : [...list.filter((x) => !same(x)), o];
  }
  const at = list.findIndex((x) => x.kind === o.kind && (o.kind === 'werewolf' || (o.kind === 'spell' ? x.args['spell'] === a['spell']
    // As ScriptOrders does (finding 124): a change by the same amount is that change said again, or its end.
    : x.script === o.script && x.args['op'] === 'mod' && x.args['stat'] === a['stat'] && Math.abs(x.args['value'] as number) === Math.abs(a['value'] as number))));
  if (at < 0) return list.length >= MAX_ORDERS ? list : [...list, o];
  const was = list[at]!.args;
  const same = o.kind === 'werewolf' ? was['on'] === a['on'] : o.kind === 'spell' ? was['added'] === a['added'] : was['value'] === a['value'];
  return same ? list : list.filter((_, i) => i !== at);
}

/** Writes it on the character's record; false = nothing changed. `dead`: that one is dead for this character. */
export function noteMade(doc: { madeOf?: MadeOf } | undefined, update: (fn: (doc: { madeOf?: MadeOf }) => void) => void, refKey: string, o: OrderInput,
  dead: (refKey: string) => boolean): boolean {
  const m = doc && madeOrder(o.kind, o.args, o.script);
  if (!m) return false;
  const had = doc.madeOf?.[refKey] ?? [], next = withMade(had, m);
  if (next === had) return false;
  update((d) => {
    const all = (d.madeOf ??= {});
    if (next.length === 0) delete all[refKey]; else {
      if (all[refKey] === undefined) {
        for (const k of Object.keys(all)) if (dead(k)) delete all[k];
        if (Object.keys(all).length >= MAX_ACTORS) delete all[Object.keys(all)[0]!];
      }
      all[refKey] = [...next];
    }
    if (Object.keys(all).length === 0) delete d.madeOf;
  });
  return true;
}
