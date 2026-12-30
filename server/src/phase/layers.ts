// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 760: WHAT SEVERAL QUEST EFFECTS LEAVE ON ONE REF.
//
// A character held ONE fact per ref, so a second effect threw the first away, or was refused for
// it. Retail stacks them all the time: Varus Vatinius is given the Lord's Mail and THEN put in the
// arena, Raven Rock's Aldam Berendus is brought in and THEN set at his smithy, Falura Llervu is
// brought in and THEN follows. A fact can now lie over others (`under`), each kind once:
//
//   level  kind             what it says                         what an effect above it does
//   1      invDelta / lock  what they carry, is it locked        nothing: it is theirs wherever
//   2      enabled          this character's quest brought it in nothing
//   3      moved            where it stands                      nothing
//   4      forked           a private fight / an escort at home  nothing
//   5      disabled         hidden                               a later Enable takes it off again
//   6      dead             dead                                 ends everything below
//
// The TOP is the outer fact, so `f.t` still answers "how does it stand": a hidden one is `disabled`
// whatever lies below, a fight is `forked`. Read what may lie deeper with `layer(f, kind)`. One fact
// with nothing under it is stored, hashed and compared exactly as before.
import type { Fact } from './facts';

export type FactKind = Fact['t'];
type Of<K extends FactKind> = Extract<Fact, { t: K }>;

export const LEVEL: Record<FactKind, number> = { invDelta: 1, lock: 1, enabled: 2, moved: 3, forked: 4, disabled: 5, dead: 6 };

/** The fact by itself, without what lies under it. */
function bare(f: Fact): Fact {
  if (!('under' in f)) return f;
  const { under: _u, ...one } = f as Fact & { under?: Fact };
  return one as Fact;
}

/** Every layer of a ref's fact, the lowest first, each by itself. */
export function layersOf(f: Fact | undefined): Fact[] {
  const out: Fact[] = [];
  for (let x: Fact | undefined = f; x; x = (x as { under?: Fact }).under) out.push(bare(x));
  return out.reverse();
}

/** The fact these layers make (one per level; a later one of the same level wins; dead ends the rest). */
export function stack(layers: readonly Fact[]): Fact | undefined {
  const at = new Map<number, Fact>();
  for (const l of layers) at.set(LEVEL[l.t], bare(l));
  const dead = at.get(LEVEL.dead);
  if (dead) return dead;
  let out: Fact | undefined;
  for (const n of [...at.keys()].sort((a, b) => a - b)) out = out ? { ...at.get(n)!, under: out } as Fact : at.get(n)!;
  return out;
}

/** The layer of this kind, wherever it lies. */
export function layer<K extends FactKind>(f: Fact | undefined, kind: K): Of<K> | undefined {
  for (let x: Fact | undefined = f; x; x = (x as { under?: Fact }).under) if (x.t === kind) return x as Of<K>;
  return undefined;
}

/** Finding 2554: have these two facts of one ref put it in the same place (or both in none)? The place of a walk over the edge of a
 *  cell is where each one's own copy went over, some units apart. */
export function samePlace(a: Fact | undefined, b: Fact | undefined, within = 100): boolean {
  const x = layer(a, 'moved'), y = layer(b, 'moved');
  if (!x || !y) return x === y;
  return x.cell === y.cell && Math.hypot(...x.pos.map((n, i) => n - y.pos[i]!)) <= within;
}

/** `f` with this layer put in (in place of the one at its level). */
export const put = (f: Fact | undefined, l: Fact): Fact => stack([...layersOf(f), l])!;

/** `f` without these kinds. */
export const without = (f: Fact | undefined, ...kinds: FactKind[]): Fact | undefined => stack(layersOf(f).filter((l) => !kinds.includes(l.t)));

/** What the character's quests gave the ref (+) or took from it (-). */
export function itemsOf(f: Fact | undefined): Record<string, number> | undefined {
  return layer(f, 'invDelta')?.items ?? layer(f, 'lock')?.items; // OT3-1458: a lock carries its gift
}

/** `f` with these items in place of the ones it holds; none left: no layer for them. */
export function withItems(f: Fact | undefined, items: Record<string, number>): Fact | undefined {
  const any = Object.keys(items).length > 0;
  const lock = layer(f, 'lock');
  if (lock) return put(f, any ? { t: 'lock', level: lock.level, items: { ...items } } : { t: 'lock', level: lock.level });
  return any ? put(f, { t: 'invDelta', items: { ...items } }) : without(f, 'invDelta');
}

/** `f` with its lock at `level` (0 = open), the gift kept; undefined takes the lock's say away. */
export function withLock(f: Fact | undefined, level: number | undefined): Fact | undefined {
  const items = itemsOf(f);
  if (level === undefined) return items ? put(f, { t: 'invDelta', items: { ...items } }) : without(f, 'lock');
  return put(f, items ? { t: 'lock', level, items: { ...items } } : { t: 'lock', level });
}

/** Does the ref stand in the character's world as everybody else sees it (finding 686)? What a quest gave
 *  it or took from it, its lock, and a place in its own cell `home` that the peer keeps no copy for,
 *  change nothing in that. Such an actor can be fought, and can die. */
export function standsAsShared(f: Fact | undefined, home: string): boolean {
  return layersOf(f).every((l) => l.t === 'invDelta' || l.t === 'lock' || (l.t === 'moved' && l.cell === home && l.id === undefined));
}

/** Finding 708: where and how the ref stands, whatever it carries and whatever its lock. */
export const standing = (f: Fact | undefined): Fact | undefined => without(f, 'invDelta', 'lock');

/** What a fight (phase/fork.ts) leaves of `was` when it writes `next`: its own layer changes, or death ends
 *  the rest; `undefined` takes the fight off again (finding 686: the quest's item is theirs again). */
export function laid(was: Fact | undefined, next: Fact | undefined): Fact | undefined {
  return next === undefined ? without(noLoan(was), 'forked') : put(without(was, 'forked'), next);
}

// ---- findings 708 and 762: an NPC who walks with a character (phase/escort.ts) ----

/** Do two characters have the ref in the same place and state? What it carries is each one's own. */
export function sameStand(a: Fact | undefined, b: Fact | undefined): boolean {
  const of = (f: Fact | undefined): string => JSON.stringify(layersOf(standing(f))
    .map((l) => (l.t === 'enabled' ? 'enabled' : l.t === 'moved' ? [l.cell, l.pos, l.rot, l.id ?? null] : l.t === 'forked' ? ['forked', l.id] : l.t)));
  return of(a) === of(b);
}

/** Finding 762: a loan for a walk goes with it (a restart leaves its `forked` to fork.ts's sweep). */
function noLoan(f: Fact | undefined): Fact | undefined {
  return stack(layersOf(f).filter((l) => !(l.t === 'enabled' && l.lent)));
}

/** `was` without the walk itself; what the character's own quests did to the NPC stays. */
export function unwalked(was: Fact | undefined): Fact | undefined {
  return stack(layersOf(noLoan(was)).filter((l) => l.t !== 'forked' && !(l.t === 'moved' && l.id !== undefined)));
}

/** What a walk leaves of `was` when it writes `next`; what each character's quests gave the NPC stays with
 *  that character. `forked`: it walks in its own cell; `moved`: it is in another one, or was left there;
 *  `dead`; undefined: it is over, the NPC stands where it did before; 'home': the same, and it is no longer
 *  where the walk left it either (a guest, finding 496). */
export function walked(was: Fact | undefined, next: Fact | undefined | 'home'): Fact | undefined {
  if (next === undefined) return unwalked(was);
  if (next === 'home') return without(unwalked(was), 'moved', 'dead');
  // A walk that comes back into its own cell: the place it had in the other one goes.
  return stack([...layersOf(was).filter((l) => l.t !== 'forked' && !(l.t === 'moved' && l.id !== undefined)), ...layersOf(next)]);
}
