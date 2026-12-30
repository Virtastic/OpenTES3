// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHAT A SCRIPT ORDERED WHILE THE COPY WAS STILL BEING BUILT (finding 2521, OT3-3440), counted from the server's log at the end of a run. Library, not a scenario (s2066, s2172).
// An order that makes somebody's own copy is often a fact of the quest as well: the copy gets another name a few ms later, before it stands. What waited for the old name was thrown away after ten
// seconds ("script order combat dropped: no copy ..."), and whoever was to fight stood still. A scenario can pass all the same, so the lines are counted and named.
// A run in which no copy was renamed at that moment proves nothing: NOT JUDGED, never PASS. Such a line does not make the run red, a lost order does: with the mend in the tree. Without it
// (the Christmas release's own runs) it is only told. No control has to be run: read over the logs the Christmas build left on 23 and 24 December (s2172 three times, s2066 twice, s2062 once) it says
// FAIL for each, nine copies and nine orders lost.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, srvEvents } from './_phase.mjs';

export const MEND = ['openmw/files/data/scripts/mp/scriptorders.lua', 'local function renameHeld('];
/** The copy takes 45 to 75 ms to begin to stand: with so little between asking for it and its new name, what the server had passed on before was waiting. */
export const SOON_MS = 40;
/** An order that waited is given up after ten seconds, never sooner (scriptorders.lua HELD_S): the lines of the old logs came 10,009 to 10,094 ms after the new name. One dropped at once, because no
 *  copy was to come, has the same words and is no fault. What cannot be told apart: somebody who leaves in the moment before the copy stands (45 to 75 ms) leaves such a line behind as well. */
export const GIVEN_UP_MS = [9_000, 12_000];
const at = (e) => Date.parse(e.ts);
/** `ev`: { request, rehome, order, output }, the server's events phase.variant_request, phase.variant_rehome, world.script_effect with world.script_order, simpeer.output.
 *  A fight alone (kind combat, with nothing else asked in that moment) counts for nothing: it was seen twice on 23 December and was not lost. With another order beside it, each of nine copies lost one.
 *  One row for each copy that was renamed while an order waited for it: { key, from, to, asked: [kinds], lost: [kinds] }. `other`: lines of lost orders that have another cause. */
export function renamedWhileWaiting(ev) {
  const drops = ev.output.flatMap((e) => { const m = /\[mp\] script order (\S+) dropped: no copy (\S+) here \((.*)\)/.exec(String(e.text ?? '')); return m ? [{ kind: m[1], phase: m[2], script: m[3].toLowerCase(), t: at(e) }] : []; });
  const rows = [], mine = new Set();
  for (const r of ev.rehome) {
    if (!r.toPhase || r.toPhase === r.phase) continue;
    const q = ev.request.find((x) => x.created === true && x.key === r.key && x.phase === r.phase && at(x) <= at(r) && at(r) - at(x) <= SOON_MS);
    if (!q) continue;
    const then = ev.order.filter((o) => o.key === r.key && at(o) >= at(q) - SOON_MS && at(o) <= at(r));
    const orders = then.filter((o) => /^(ai|aisetting|stat|spell|werewolf)$/.test(o.kind));
    if (!orders.length) continue;
    const asked = [...new Set(orders.map((o) => o.kind))], scripts = then.map((o) => String(o.script ?? 'nil').toLowerCase()); // the simulator writes (nil) for none
    // The line has the name the order waits for: the old one, or with the mend whatever the copy was called since. Everybody in one world has the same name, and the line does not say whose order
    // it was; it does say whose script gave it.
    const names = [r.phase, r.toPhase, ...ev.rehome.filter((x) => x.key === r.key && at(x) > at(r) && at(x) <= at(r) + GIVEN_UP_MS[1]).map((x) => x.toPhase)];
    const lost = drops.filter((d) => !mine.has(d) && names.includes(d.phase) && scripts.includes(d.script) && d.t >= at(r) + GIVEN_UP_MS[0] && d.t <= at(r) + GIVEN_UP_MS[1]);
    for (const d of lost) mine.add(d);
    rows.push({ key: r.key, from: r.phase, to: r.toPhase, asked, lost: lost.map((d) => d.kind) });
  }
  return { rows, other: drops.filter((d) => !mine.has(d)).length };
}
/** [PASS | FAIL | NOT JUDGED, why]. `mended`: the mend is in this tree. */
export function verdictOf({ rows, other }, mended) {
  const lost = rows.filter((r) => r.lost.length), more = other ? `; ${other} more line(s) of lost orders with another cause` : '';
  if (lost.length) {
    const what = `${lost.length} of ${rows.length} copies renamed while an order waited lost it (${lost.map((r) => `${r.key}: ${r.lost.join(', ')}`).join('; ')})`;
    return mended ? ['FAIL', what + more] : ['NOT JUDGED', `the mend is not in this tree, and as without it: ${what}${more}`];
  }
  return rows.length ? ['PASS', `${rows.length} copies were renamed while an order waited, and no order was lost${more}`] : ['NOT JUDGED', `no copy was renamed while an order waited for it${more}`];
}
/** Prints the line; what is wrong, or null. */
export function ordersKept(ctx) {
  const all = (event) => srvEvents(ctx, event, 1e9), f = join(ROOT, MEND[0]);
  const seen = renamedWhileWaiting({ request: all('phase.variant_request'), rehome: all('phase.variant_rehome'), order: [...all('world.script_effect'), ...all('world.script_order')], output: all('simpeer.output') });
  const [word, why] = verdictOf(seen, existsSync(f) && readFileSync(f, 'utf8').includes(MEND[1]));
  ctx.log(`VERDICT 2521 ${word}: ${why}`);
  return word === 'FAIL' ? why : null;
}
