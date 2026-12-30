// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-736: CONTAINER TAKES STILL ON THEIR WAY. A take (ContainerOpRequest) runs on its cell's
// lane, after whatever that lane is doing, and reaches the client's outbox behind anything it
// still holds; the inventory declaration is handled at once. A declaration that overtook its own
// take carried a gain nothing server-seen explained yet (s431: 25,000 gold out of the player's own
// chest, inventory_gold 0 -> 25,000, credit 0), so an honest withdrawal was counted as an
// implausible gain. What a take in flight for an id could explain is now DEFERRED, never granted:
// the declaration stores the count without it, and the take, when it lands, credits the doc by
// the server's own path (valueMoved). A take that is refused credits nothing.
import type { Player } from './players';

/** A take older than this (a lost op, a lane that never ran it) explains nothing. */
export const TAKE_IN_FLIGHT_MS = 30_000;
const MAX_IDS = 64;

/** A take of `n` of `id` was received for `player` (request time, wire order). */
export function takeSent(player: Player, id: string, n: number, now = Date.now()): void {
  if (player.system || n <= 0) return;
  const m = (player.takesInFlight ??= new Map());
  const k = id.toLowerCase();
  const e = m.get(k);
  if (!e && m.size >= MAX_IDS) return;
  m.set(k, { n: (e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0) + n, at: now });
}

/** That take was decided (landed, refused, parked or dropped): it no longer explains anything. */
export function takeDone(player: Player, id: string, n: number): void {
  const m = player.takesInFlight;
  const k = id.toLowerCase();
  const e = m?.get(k);
  if (!e) return;
  if (e.n > n) e.n -= n; else m!.delete(k);
}

/** How much of `id` the takes still in flight for `player` may bring. */
export function takesInFlight(player: Player, id: string, now = Date.now()): number {
  const e = player.takesInFlight?.get(id.toLowerCase());
  return e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0;
}

// Finding 1500: THE REPORT PAYS BEFORE THE TAKE LANDS. The page reports what it took (pendingAcquired) while the take waits
// for its cell; a put or drop of it is paid out of that report. The take then found no report and credited the record: the item
// lay in the chest again and stood in the pack. What a report paid for is remembered, and the take brings that much less.
export function notePaidAhead(player: Player, id: string, n: number, now = Date.now()): void {
  const k = id.toLowerCase(), had = player.paidAhead?.get(k) ?? 0, use = Math.min(n, takesInFlight(player, id, now) - had);
  if (use > 0) (player.paidAhead ??= new Map()).set(k, had + use);
}
/** A take of `n` of `id` landed (or was refused): how much of it its report has paid out already (spent here). */
export function spendPaidAhead(player: Player, id: string, n: number): number {
  const m = player.paidAhead, k = id.toLowerCase(), use = Math.min(m?.get(k) ?? 0, n);
  if (use > 0) { if (m!.get(k)! > use) m!.set(k, m!.get(k)! - use); else m!.delete(k); }
  return use;
}

// Finding 2980: LAID DOWN, TAKEN BACK BEFORE THE ANSWER, AND GONE AGAIN. With a window open the game has the thing back in the pack at once; the page can ask
// for it only when the answer to the drop has told it the number. By then it has reported the thing (or a pack has shown it), and may have laid it down again:
// the take found no trace of that and put it on the record once more. So what a page reports of its own is kept in order, a drop notes how far that had come
// when it was received, and the take of that very thing counts what has come since as this thing.
const MAX_LAID = 64, MAX_CAME = 64;
/** The page reports `n` of `id` that no take, no line and no gift explains. */
export function noteToldGain(player: Player, id: string, n: number): void {
  if (n <= 0 || player.system) return;
  const l = (player.came ??= []);
  if (l.length >= MAX_CAME) l.shift();
  l.push({ id: id.toLowerCase(), n, no: (player.cameNo = (player.cameNo ?? 0) + 1) });
}
/** ...and the record has lost the last `n` of them again, to the very drop they had come back from (finding 1559, refusalheard.ts leavingDecided): their take brings them. */
export function forgetToldGain(player: Player, id: string, n: number): void {
  for (const c of [...player.came ?? []].reverse()) if (c.id === id.toLowerCase()) { const use = Math.min(n, c.n); c.n -= use; n -= use; }
}
export type LaidMark = { id: string; no: number; ahead: number };
/** As the drop is RECEIVED: the page may have the thing back, and say so, before the drop's turn comes. */
export const laidMark = (player: Player, id: string): LaidMark => ({ id: id.toLowerCase(), no: player.cameNo ?? 0, ahead: declaredAheadOf(player, id) });
/** The thing lies there under `key`. */
export function noteLaid(player: Player, key: string, mark: LaidMark): void {
  const m = (player.laidMarks ??= new Map());
  if (m.size >= MAX_LAID) m.delete(m.keys().next().value!);
  m.set(key, mark);
}
/** Is it one the player laid down in this session? */
export const isLaid = (player: Player, key: string | undefined): boolean => key !== undefined && player.laidMarks?.has(key) === true;
/** `n` of what lay under `key` are taken, and the game had them first: how many of them a pack has shown since they were laid down (`ahead`), and how many
 *  of the others were reported (`came`). Each is spent for this take only. */
export function spendSinceLaid(player: Player, key: string, n: number): { ahead: number; came: number } {
  const mark = player.laidMarks?.get(key);
  if (!mark) return { ahead: 0, came: 0 };
  player.laidMarks!.delete(key);
  const ahead = spendDeclaredAhead(player, mark.id, Math.min(n, Math.max(0, declaredAheadOf(player, mark.id) - mark.ahead)));
  if (ahead > 0) for (const o of player.laidMarks!.values()) if (o.id === mark.id && o.ahead > mark.ahead) o.ahead -= Math.min(ahead, o.ahead - mark.ahead);
  let came = 0;
  for (const c of player.came ?? []) {
    if (c.id !== mark.id || c.no <= mark.no) continue;
    const use = Math.min(c.n, n - came);
    c.n -= use; came += use;
    if (came >= n) break;
  }
  if (player.came) player.came = player.came.filter((c) => c.n > 0);
  return { ahead, came: Math.max(0, came - ahead) }; // (a pack that shows a reported thing shows the same thing)
}

// Finding 1500: A TAKE THAT IS REFUSED AFTER ITS THING WENT ON. Said again by a page that comes back, a take in one place and the put
// of the same thing in the next are judged side by side: the put landed, the take was refused, and the thing lay in both chests.
// The put (or drop) waits for the takes of that id elsewhere, and what a refused one did not bring is refused with it. The page
// knows that rule: it gives nothing back for it (objects.lua undoOwes).
const TAKE_ELSEWHERE_MS = 500;
const SHORT_MS = 10_000;
/** A take of `id` was put on the lane `lane`; call the answer when it was judged. */
export function takeOnLane(player: Player, id: string, lane: string | undefined): () => void {
  const e = { id: id.toLowerCase(), lane }, list = (player.takesOnLanes ??= new Set());
  list.add(e);
  return () => { list.delete(e); };
}
export type LaneTake = { id: string; lane: string | undefined };
/** The undecided takes of `id` on other lanes, as a put or drop of it is RECEIVED. Only those are waited for: one that came later
 *  may stand behind that put itself, and both would wait until the limit. */
export function takesBefore(player: Player, id: string, lane: string | undefined): LaneTake[] {
  const k = id.toLowerCase();
  return [...(player.takesOnLanes ?? [])].filter((e) => e.id === k && e.lane !== lane);
}
/** Until none of them is undecided. */
export async function takesElsewhere(player: Player, before: readonly LaneTake[]): Promise<void> {
  const until = Date.now() + TAKE_ELSEWHERE_MS;
  const some = (): boolean => before.some((e) => player.takesOnLanes?.has(e) === true);
  while (some() && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
}
/** `n` of `id` that a refused take did not bring had left the pack already. */
export const noteShort = (player: Player, id: string, n: number, now = Date.now()): void => {
  const m = (player.shortOf ??= new Map()), k = id.toLowerCase(), e = m.get(k);
  if (n > 0 && (e || m.size < MAX_IDS)) m.set(k, { n: n + (e && now - e.at <= SHORT_MS ? e.n : 0), at: now });
};
export function spendShort(player: Player, id: string, n: number, now = Date.now()): number {
  const e = player.shortOf?.get(id.toLowerCase());
  if (e && now - e.at > SHORT_MS) { player.shortOf!.delete(id.toLowerCase()); return 0; }
  return spendFrom(player.shortOf, id, n, now);
}

// Finding 1500: WHOSE REPORT IS IT? A take out of a container is on the wire before the page's report of it. A report of one coin
// out of a chest settled a pile of three whose pickup nobody had heard answered: gone. And a report heard while its take still
// waited for the cell was forgotten with the next declaration: the next reward of the same thing passed for it and was not counted.
/** A take of `n` of `id` was received from the page itself: its report is next, or came just before it, of the same amount (noteLoneReport). */
export function expectReport(player: Player, id: string, n: number, now = Date.now()): void {
  const lone = (k: string): number => player.loneReports?.get(k.toLowerCase())?.n ?? 0;
  if (lone(id) + lone(`ignored:${id}`) !== n) { addTo((player.takeReports ??= new Map()), id, n, now); return; } // five coins from somebody, then a take of three
  const told = spendFrom(player.loneReports, id, n, now), ignored = spendFrom(player.loneReports, `ignored:${id}`, n - told, now);
  if (told + ignored > 0) addTo((player.reportedEarly ??= new Map()), id, told + ignored, now);
  if (ignored > 0) addTo((player.reportsIgnored ??= new Map()), id, ignored, now);
  if (n > told + ignored) addTo((player.takeReports ??= new Map()), id, n - told - ignored, now);
}
/** A report that no take before it explains: the take it tells of may be the next message. Until the next declaration. */
export function noteLoneReport(player: Player, id: string, n: number, ignored: boolean, now = Date.now()): void {
  if (n > 0) addTo((player.loneReports ??= new Map()), ignored ? `ignored:${id}` : id, n, now);
}
/** The page reports `n` of `id`: how much of it is a container's take. */
export const reportOfTake = (player: Player, id: string, n: number, now = Date.now()): number => spendFrom(player.takeReports, id, n, now);
/** `n` of that report belong to takes not decided yet; `ignored`: it was not put on the ledger (the server moved this id itself). */
export function noteReportedEarly(player: Player, id: string, n: number, ignored: boolean, now = Date.now()): void {
  const early = Math.min(n, takesInFlight(player, id, now) - (player.reportedEarly?.get(id.toLowerCase())?.n ?? 0));
  if (early <= 0) return;
  addTo((player.reportedEarly ??= new Map()), id, early, now);
  if (ignored) addTo((player.reportsIgnored ??= new Map()), id, early, now);
}
/** Of what stands on the ledger, the reports of takes not decided yet. */
export function ledgerOfTakes(player: Player, id: string, now = Date.now()): number {
  const k = id.toLowerCase(), of = (m: Noted | undefined): number => { const e = m?.get(k); return e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0; };
  return Math.max(0, of(player.reportedEarly) - of(player.reportsIgnored));
}
/** Of what stands on the ledger, what is no pickup of a dropped thing: rewards, gifts, content items, takes. A gift reported before a pickup
 *  passed for the report of it: with the answer unheard and the server killed, one of the two was gone (closeTakes is not run then). */
export const ledgerOfOthers = (player: Player, id: string): number => (player.otherGains?.get(id.toLowerCase()) ?? 0) + ledgerOfTakes(player, id);
/** That take was decided: how much of it had been reported before, and how much of that never came on the ledger. */
export function reportedEarly(player: Player, id: string, n: number, now = Date.now()): { early: number; ignored: number } {
  const early = spendFrom(player.reportedEarly, id, n, now);
  return { early, ignored: spendFrom(player.reportsIgnored, id, early, now) };
}

type Noted = Map<string, { n: number; at: number }>;
function addTo(m: Noted, id: string, n: number, now: number): void {
  const k = id.toLowerCase(), e = m.get(k);
  if (e || m.size < MAX_IDS) m.set(k, { n: n + (e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0), at: now });
}
function spendFrom(m: Noted | undefined, id: string, n: number, now: number): number {
  const k = id.toLowerCase(), e = m?.get(k);
  if (!e) return 0;
  const use = now - e.at > TAKE_IN_FLIGHT_MS ? 0 : Math.min(e.n, n);
  if (use > 0 && e.n > use) e.n -= use; else m!.delete(k);
  return use;
}

// OT3-886: THE OTHER ORDER. A take whose declaration arrives FIRST (the take still in the client's
// outbox, so never received: nothing in flight to defer) has its gain stored by the declaration,
// paid from the budget like any unexplained gain (a barter buy is client-side: s431's 1,000 arrows,
// basis gold_fell). The take then landed and valueMoved credited the doc AGAIN: 2,000 arrows on
// record, 1,000 in the pack, and the pack never changed again, so no declaration put it right.
// What a declaration stored beyond every server-seen credit is remembered here for the same
// window, and a take of that id that lands within it is that same gain: it moves the container,
// never the doc a second time. Spent once. A real second take of the id inside the window is
// under-credited only until the declaration its pack change sends, which the take's own
// server-seen credit (itemsource 'container') then explains.

/** A declaration stored `stored` against `before`; `credit` is what server-seen sources explain. */
export function noteDeclaredAhead(player: Player, before: ReadonlyMap<string, number>, stored: readonly { id: string; n: number }[],
  credit: (id: string) => number, now = Date.now()): void {
  if (player.system) return;
  const after = new Map<string, number>();
  for (const i of stored) after.set(i.id, (after.get(i.id) ?? 0) + i.n);
  for (const [id, n] of after) {
    const ahead = n - (before.get(id) ?? 0) - credit(id)
      - (player.otherGains?.get(id.toLowerCase()) ?? 0);
    if (ahead <= 0) continue;
    const m = (player.declaredAhead ??= new Map());
    const k = id.toLowerCase();
    const e = m.get(k);
    if (!e && m.size >= MAX_IDS) continue;
    m.set(k, { n: (e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0) + ahead, at: now });
  }
  delete player.otherGains;
}
/** Finding 1500: a gain the server knows the way of (a quest's line, a thing picked up off the ground) is no container take
 *  that a declaration overtook: 20 gold of a reward, declared, swallowed the next 20 out of a chest. Until the declaration. */
export function noteOtherGain(player: Player, id: string, n: number): void {
  const m = (player.otherGains ??= new Map()), k = id.toLowerCase();
  if (m.has(k) || m.size < MAX_IDS) m.set(k, Math.max(0, (m.get(k) ?? 0) + n));
}

/** How much of `id` declarations have stored so and no take has spent. */
export function declaredAheadOf(player: Player, id: string, now = Date.now()): number {
  const e = player.declaredAhead?.get(id.toLowerCase());
  return e && now - e.at <= TAKE_IN_FLIGHT_MS ? e.n : 0;
}

/** Finding 2518: a take of `id` is received, and the record holds `has` of it, with what packs told lately took off. What declarations stored beyond that has
 *  gone on since (laid down, put away) by moves heard before this take: a gain that was this take's would still be there. It passed for this one, and the
 *  record did not get what was taken. */
export function fitDeclaredAhead(player: Player, id: string, has: number): void {
  const k = id.toLowerCase(), e = player.declaredAhead?.get(k);
  if (!e || e.n <= has || takesInFlight(player, id) > 0) return;
  if (has > 0) e.n = has; else player.declaredAhead!.delete(k);
}

/** A take of `n` of `id` landed: how much of it a declaration already stored (spent here). */
export function spendDeclaredAhead(player: Player, id: string, n: number, now = Date.now()): number {
  const m = player.declaredAhead;
  const k = id.toLowerCase();
  const e = m?.get(k);
  if (!e || n <= 0) return 0;
  if (now - e.at > TAKE_IN_FLIGHT_MS) { m!.delete(k); return 0; }
  const use = Math.min(e.n, n);
  if (e.n > use) e.n -= use; else m!.delete(k);
  return use;
}
