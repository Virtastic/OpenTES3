// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1043: shared pieces of the Bloodmoon two-player scenarios s1460-s1465 (library, not a
// scenario: the leading underscore). Everything here is a copy of what s1222 and s724 hold inline
// (keepFull, noDeath, the werewolf's night helpers), so the six files stay short.
import assert from 'node:assert/strict';
import { srvEvents } from './_phase.mjs';
import { stageOf } from './_dialogue.mjs';

/** A character's toughened health, by client name (toughen() returns it), kept topped up by keepFull. */
export const maxHp = {};
/** Tops `c` up to its toughened health every 1.5 s until the returned function is awaited. */
export function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { if (maxHp[c.name]) await c.cmd(`sethp:${maxHp[c.name]}`).catch(() => {}); await ctx.sleep(1_500); } })();
  return async () => { on = false; await run; };
}
/** Fails by name when the server logged a death of `name` (OT3-1028: a death is reported as itself). */
export const noDeath = (ctx, name, when) => {
  const d = srvEvents(ctx, 'player.death').filter((e) => e.name === name);
  assert.equal(d.length, 0, `${name} died ${when} (${d.length}x, last ${JSON.stringify(d.slice(-1)[0] ?? null)})`);
};
/** The page's mirror `blows` (identity.lua noteBlows): blows the simulator dealt this player, and health the page took off by itself. */
export async function blowsOf(c) {
  const m = /^(\d+)\/([\d.]+)\|(\d+)\/([\d.]+)$/.exec(String(await c.eval('window.omw.state.blows||""')));
  return m ? { sim: +m[1], simHp: +m[2], own: +m[3], ownHp: +m[4] } : null;
}
/** Findings 1784, 1785: `clients` stand by a troll (or a draugr) until it struck one of them `want` times; one line with both numbers.
 *  The page must take nothing off by itself: before the fix every blow came twice, once by the copy. */
export async function verdict1784(ctx, clients, { want = 4, budgetMs = 60_000 } = {}) {
  const from = await Promise.all(clients.map(blowsOf));
  const since = async () => (await Promise.all(clients.map(blowsOf))).map((n, i) => n && from[i]
    && { name: clients[i].name, sim: n.sim - from[i].sim, simHp: n.simHp - from[i].simHp, own: n.own - from[i].own, ownHp: n.ownHp - from[i].ownHp });
  let now = await since();
  for (const until = Date.now() + budgetMs; Date.now() < until && !now.some((r) => r && r.sim >= want);) { await ctx.sleep(1_000); now = await since(); }
  const struck = now.filter((r) => r && r.sim > 0);
  const said = struck.map((r) => `${r.name}: the simulator ${r.sim} blow(s), ${r.simHp.toFixed(1)} health; the page by itself ${r.own}, ${r.ownHp.toFixed(1)}`).join('; ');
  const line = !struck.some((r) => r.sim >= want) ? `NOT JUDGED: fewer than ${want} blows in ${Math.round(budgetMs / 1000)} s (${said || 'none, or no mirror'})`
    : struck.some((r) => r.own > 0) ? `FAIL: ${said}` : `PASS: ${said}`;
  ctx.log(`VERDICT 1784 ${line}`);
  return line;
}
/** Finding 1444, from a stretch of the server's log: somebody a player's story has calmed strikes no player there. `rec` = whose
 *  blows; `spare` = bodies he may strike (a friend on the other side). A log without the simulator's lines says nothing. */
export function blowsOnPlayers(log, rec, spare = []) {
  const lines = String(log).split('\n').filter((l) => l.includes('simpeer.output'));
  if (lines.length === 0) return 'NOT JUDGED: no line of the simulator in the log';
  const blows = lines.filter((l) => {
    const m = /hit on peer: (Generated:\w+) by (\S+) ok=true/.exec(l);
    return m && m[2].toLowerCase() === rec && !spare.includes(m[1]);
  });
  const ts = (l) => /"ts":"[^T]*T([\d:.]+)/.exec(l)?.[1] ?? '?';
  return blows.length === 0 ? 'PASS: no blow' : `FAIL: ${blows.length} blow(s), ${ts(blows[0])} to ${ts(blows.at(-1))}`;
}
/** The bodies the players who struck `rec` stand in, in the simulator's words. */
export const bodiesThatStruck = (log, rec) => [...new Set([...String(log).matchAll(/hit on peer: (\S+) by (Generated:\w+) ok=true/g)]
  .filter((m) => m[1].toLowerCase() === rec).map((m) => m[2]))];
/** Is `rec`'s peace with the player `name` on the server's record? Without it "no blow" is luck: on 65b8c54f (24 December, 08:12) the calm
 *  was dropped, for it came 29 ms before the server knew the player's cell. `script` = whose dropped orders are named then. */
export function peaceOnRecord(log, name, rec, script) {
  const said = String(log).split('\n').filter((l) => l.includes('hostile_calmed') || l.includes('script_order_dropped'))
    .flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } }).filter((e) => e.from === name);
  const at = (e) => String(e.ts).slice(11, 23);
  // The last word counts: beside a standing copy the server writes the same line when the story turns the actor on them again (Fight 70 and more).
  const calm = said.filter((e) => e.event === 'world.hostile_calmed' && (e.recs ?? []).some((r) => String(r).toLowerCase() === rec)).at(-1);
  if (calm && !(calm.fight < 70)) return `NOT JUDGED: their story turned the actor on them again at ${at(calm)} (Fight ${calm.fight})`;
  if (calm) return `PASS: on record at ${at(calm)} (Fight ${calm.fight})`;
  const lost = said.filter((e) => e.event === 'world.script_order_dropped' && e.kind === 'aisetting' && String(e.script).toLowerCase() === script);
  return `NOT JUDGED: the server has no peace on record${lost.map((e) => `; the order was dropped at ${at(e)}: ${e.why}`).join('')}`;
}
/** One line for several stretches: { 'before the relog': line, ... }. */
export function verdict1444(parts) {
  const all = Object.entries(parts), said = all.map(([k, v]) => `${k}: ${v}`).join('; ');
  const is = (w) => all.some(([, v]) => v.startsWith(w));
  return `${is('FAIL') ? 'FAIL' : is('NOT JUDGED') ? 'NOT JUDGED' : 'PASS'}: ${said}`;
}
export const distTo = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

/** The pinned INFO of a LINES entry: `who` (a or b) clicked `key` (a topic or a choice number), the
 *  `nth` time. The plan test (server/test/bloodmoon-lines.test.ts) replays every entry against the ESMs. */
export function linesOf(tag, LINES) {
  return (who, key, nth = 0) => {
    const hits = LINES.filter((l) => l.who.split(',').includes(who) && (l.topic === key || l.choice === key));
    assert.ok(hits[nth], `${tag}: no LINES entry for ${who} ${key} #${nth}`);
    return hits[nth].info;
  };
}

/** One dream-night's worth of helpers (s724): the engine hour, a rest to an hour, WereChangeScript's variables. */
export const hourOf = async (c) => Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).gameHour);
export const isNight = (h) => h >= 21 || h <= 6;
export async function restTo(ctx, c, hour, cmd = 'rest') {
  const h0 = await hourOf(c);
  const by = Math.max(1, Math.round((hour - h0 + 24) % 24));
  await c.cmd(`${cmd}:${by}`);
  await ctx.sleep(4_000);
  ctx.log(`  ${c.name}: ${cmd} ${by} h: hour ${h0.toFixed(1)} -> ${(await hourOf(c)).toFixed(1)}`);
}
/** One 24 h sleep (the engine's rest, under restSky "personal": the character's own calendar). */
export async function sleepDay(ctx, c) {
  await c.eval("window.omw.state.slept = ''; 1");
  await c.cmd('sleep:24');
  await c.waitFor('String(window.omw.state.slept||"") !== ""', 90_000, `${c.name}: the engine answered the 24 h sleep`);
  await ctx.sleep(4_000); // the global scripts see the new Day on a frame
}
/** WereChangeScript as this engine holds it (gscript:, OT3-614): {present, running, vars}. */
export async function wereChange(ctx, c) {
  const nonce = String(Date.now() % 1e9);
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    await c.cmd(`gscript:werechangescript:${nonce}`);
    for (const again = Math.min(until, Date.now() + 6_000); Date.now() < again;) {
      const raw = String(await c.eval('window.omw.state.globalScript||""'));
      if (raw) { const p = JSON.parse(raw); if (String(p.id).toLowerCase() === 'werechangescript' && String(p.nonce) === nonce) return p; }
      await ctx.sleep(500);
    }
  }
  return null;
}
/** Waits for the script to be at rest by day (makewolf 0, fadecontrol 0), as s724 does before a sleep. */
export async function wereSettled(ctx, c, what) {
  let wc = await wereChange(ctx, c);
  for (const until = Date.now() + 60_000; Date.now() < until && !(wc?.vars?.makewolf === 0 && wc?.vars?.fadecontrol === 0); await ctx.sleep(2_000)) wc = await wereChange(ctx, c);
  assert.ok(wc?.vars?.makewolf === 0 && wc?.vars?.fadecontrol === 0, `${what}: WereChangeScript did not settle by day: ${JSON.stringify(wc)}`);
  return wc;
}
export const wolfRow = (id) => `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}]||{})`;
/** A journal quest's stage on the engine, 0 when it has none. */
export const stage0 = async (c, q) => Number((await stageOf(c, q)) ?? 0);
