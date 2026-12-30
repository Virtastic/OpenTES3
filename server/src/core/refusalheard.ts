// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 2163, 2168): A REFUSAL COUNTS WHEN THE PAGE HAS HEARD IT.
//
// The page moves a thing first and is told no afterwards; then it moves it back. A pack told before that is the pack with the
// refused move in it. On a line that still carries what the page says and nothing back, the server took that pack for the
// truth: what could not be put down was in no place, and what somebody else had taken first was in two.
//
// So each refusal of a drop, a put or a take gets a number the page sends back with its next pack: the counter of
// SelfItemStates, which the page's scripts echo as `statesSeen` once they have applied it (same socket, so in order, and after
// the move back). Until that number has come, a told pack is put right by what was refused: a fall is not one up to what stays
// theirs, a gain is not one up to what was never theirs. What the page has reported as gained is its own and is left alone.
//
// The page also reports each rise of a count (PlayerItemAcquired). The rise of a refused take is no gain (its report may come
// after the refusal), and the return of a refused drop is in the record already: both are absorbed here.
//
// Nothing of this outlives the session: the record is right at every moment, and the ids are marked as the server's
// (PlayerDoc.invSrv) at the refusal itself, so the page that was cut off takes their count from the record when it comes back.
import { forgetToldGain, spendDeclaredAhead } from './takesinflight';
import type { Player } from './players';

const MAX = 64;

/** `take`: a refused take (not theirs); else a refused drop or put (still theirs). `quiet`: how much of it the page has still
 *  to report as gained, though it is none. */
export interface RefusedMove { id: string; n: number; seq: number; take: boolean; quiet: number }
/** A take received and not decided (`of`: its message); `said`: how much of it the page has reported since. */
export interface Asked { of: object; id: string; n: number; said: number }

/** A drop or a put received and not decided (`of`: its message). `gone`: how much of `n` the record has lost to it already, to a
 *  pack told since (or before it, see leavingAsked) or to the put's own debit; `funds`: the part of that a pack took off and
 *  nobody has spent (playerstate.ts recentlyLeft). A refusal gives back `gone` and no more. `back`: how much of it a pack told
 *  since had in it again (finding 1559). `paid`: a put, debited at its request. */
export interface Leaving { of: object; id: string; n: number; gone: number; funds: number; back?: number; paid?: true }

const lc = (s: string): string => s.toLowerCase();

/** A drop or a put of `n` of `id` was received. `pack`: what the record holds with what was reported; `left`: what packs told
 *  lately took off it. One of that may be this very thing (its pack overtook it) or another one that was used up before: it is
 *  this one only as far as the record has too few for it. */
export function leavingAsked(p: Player, of: object, id: string, n: number, pack: number, left: number): void {
  if (p.system || n <= 0) return;
  const list = (p.leaving ??= []), k = lc(id);
  let still = pack, free = left;
  for (const l of list) if (l.id === k) { still -= l.n - l.gone; free -= l.funds; }
  const sure = Math.max(0, Math.min(n - Math.max(0, still), free, n));
  if (list.length >= MAX) list.shift();
  list.push({ of, id: k, n, gone: sure, funds: sure });
}

/** The put was debited at once: `paid` in all, `fromLeft` of it out of what packs had taken off before. */
export function leavingPaid(p: Player, of: object, paid: number, fromLeft: number): void {
  const l = p.leaving?.find((e) => e.of === of);
  if (l) { l.n = paid; l.gone = paid - fromLeft + Math.min(fromLeft, l.gone); l.funds = 0; l.paid = true; }
}

/** A told pack took `n` of `id` off the record: the undecided ones first, in their order. */
export function leavingTold(p: Player, id: string, n: number): void {
  for (const l of p.leaving ?? []) {
    if (n <= 0) return;
    if (l.id !== lc(id)) continue;
    const use = Math.min(n, l.n - l.gone);
    l.gone += use; l.funds += use; n -= use;
  }
}

/** Finding 1559: a told pack has `n` of `id` more than the last, and nobody knows from where: what is on its way out came back
 *  into the pack (a dropped thing clicked back before the server had named it; the page asks for it afterwards). */
export function leavingBack(p: Player, id: string, n: number): void {
  for (const l of p.leaving ?? []) {
    if (n <= 0) return;
    if (l.id !== lc(id)) continue;
    const use = Math.min(n, l.funds);
    l.gone -= use; l.funds -= use; l.back = (l.back ?? 0) + use; n -= use;
  }
}

/** It was decided. Undefined: said twice, or more than MAX were undecided and this one was forgotten. */
export function leavingDecided(p: Player, of: object): { gone: number; funds: number } | undefined {
  const at = p.leaving?.findIndex((l) => l.of === of) ?? -1;
  if (at < 0) return undefined;
  const [l] = p.leaving!.splice(at, 1);
  if (p.leaving!.length === 0) delete p.leaving;
  // That pack's gain was this very thing, and stands for no pickup to come: with the thing laid down and off the record, the
  // pickup behind it brought nothing, and it was in no place.
  if (l!.back) { spendDeclaredAhead(p, l!.id, l!.back); forgetToldGain(p, l!.id, l!.back); }
  return { gone: l!.gone, funds: l!.funds };
}

/** A take was refused whose thing a told pack no longer showed. `left`: how many the server has just made good out of what packs had
 *  taken off. They went with a drop or put that is not decided yet, drops first, the latest first: its refusal must not give them back
 *  too. (What was in no place at all is settled by the put it had paid for, takesinflight.ts noteShort.) */
export function leavingUndone(p: Player, id: string, left: number): void {
  const mine = (p.leaving ?? []).filter((l) => l.id === lc(id)).reverse();
  for (const puts of [false, true]) for (const l of mine) {
    if ((l.paid === true) !== puts) continue;
    const use = Math.min(left, l.funds);
    l.gone -= use; l.funds -= use; left -= use;
  }
}

/** A take of `n` of `id` was received whose thing the page has in its pack already. */
export function takeAsked(p: Player, of: object, id: string, n: number): void {
  if (p.system || n <= 0) return;
  const list = (p.takesAsked ??= []);
  if (list.length >= MAX) list.shift();
  list.push({ of, id: lc(id), n, said: 0 });
}

/** It was decided; returns how much of it the page had reported by then. Said twice, the second does nothing. */
export function takeDecided(p: Player, of: object): number {
  const at = p.takesAsked?.findIndex((a) => a.of === of) ?? -1;
  if (at < 0) return 0;
  const [a] = p.takesAsked!.splice(at, 1);
  if (p.takesAsked!.length === 0) delete p.takesAsked;
  return a!.said;
}

/** The server refused it and has said so just now: `n` of `id` stay where the record has them. */
export function noteRefused(p: Player, id: string, n: number, take: boolean, quiet: number): void {
  if (p.system || n <= 0) return;
  const list = (p.refusedMoves ??= []);
  if (list.length >= MAX) list.shift();
  const seq = (p.itemStateSeq = (p.itemStateSeq ?? 0) + 1);
  list.push({ id: lc(id), n, seq, take, quiet: Math.max(0, quiet) });
  p.peer.sendEvent('SelfItemStates', { itemStates: {}, seq }); // no state changes: the page sends the number back
}

/** The page reports `n` of `id` in its pack (no script gave it): how much of that is a gain. */
export function gainReported(p: Player, id: string, n: number): number {
  const k = lc(id);
  let left = n;
  for (const a of p.takesAsked ?? []) {
    if (left <= 0) return 0;
    if (a.id !== k) continue;
    const use = Math.min(left, a.n - a.said);
    a.said += use; left -= use;
  }
  const said = n - left; // of a take still to be decided: credited as ever, and taken back if it is refused
  for (const take of [true, false]) for (const u of p.refusedMoves ?? []) {
    if (left <= 0) break;
    if (u.take !== take || u.id !== k) continue;
    const use = Math.min(left, u.quiet);
    u.quiet -= use; left -= use;
  }
  return said + left;
}

/** A told pack (`out`) as it is once the page has heard all that was refused. `seen`: the newest number it had applied;
 *  `before`: what the record holds. Returns the pack and the ids whose refusal is still unheard. */
export function putRight(p: Player, seen: number | undefined, before: ReadonlyMap<string, number>,
  out: { id: string; n: number }[]): { out: { id: string; n: number }[]; ids: ReadonlySet<string> } {
  if (p.refusedMoves && seen !== undefined) p.refusedMoves = p.refusedMoves.filter((u) => u.seq > seen);
  if (!p.refusedMoves?.length) { delete p.refusedMoves; return { out, ids: new Set() }; }
  const ids = new Set(p.refusedMoves.map((u) => u.id));
  const res = out.map((i) => ({ ...i }));
  for (const id of ids) {
    let had = 0, now = 0, own = 0, named = id;
    for (const [k, n] of before) if (lc(k) === id) { had += n; named = k; }
    for (const i of res) if (lc(i.id) === id) now += i.n;
    for (const [k, n] of p.pendingAcquired ?? []) if (lc(k) === id) own += n;
    const refused = (take: boolean): number => p.refusedMoves!.reduce((s, u) => (u.id === id && u.take === take ? s + u.n : s), 0);
    const add = Math.min(refused(false), Math.max(0, had + own - now)); // what was reported and is not in the record is theirs too
    if (add > 0) {
      const row = res.find((i) => lc(i.id) === id);
      if (row) row.n += add; else res.push({ id: named, n: add });
    }
    let cut = Math.min(refused(true), Math.max(0, now - had - own));
    for (let k = res.length - 1; k >= 0 && cut > 0; k--) {
      if (lc(res[k]!.id) !== id) continue;
      const use = Math.min(cut, res[k]!.n);
      cut -= use;
      if (res[k]!.n > use) res[k]!.n -= use; else res.splice(k, 1);
    }
  }
  return { out: res, ids };
}
