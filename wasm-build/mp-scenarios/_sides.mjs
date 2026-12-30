// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// WHO IS ON WHOSE SIDE, for s2045 and s2046 (OT3-2436): a party of two with a hireling and a summon each. Library, not
// a scenario. The readers at the top are pure and take the sim peer's own lines; server/test/sidesplan.test.ts
// holds them against the format strings in companion.lua, combat.lua, combat.cpp.
import assert from 'node:assert/strict';
import { goToCompanion } from './_companion.mjs';
import { closeWindows } from './_dayone.mjs';
import { barsOf, countUntil, poseOf, toughen } from './_journey.mjs';
import { BOOT, PEACEFUL, STEP, partyUp, peerLines, pickShared, probeAll, rowOf, seydaPair, srvEvents, waitSrv } from './_phase.mjs';
import { focus } from './_realfight.mjs';
import { SUMMON_SCAMP, prepareCast } from './_spell.mjs';

/** Outside Addamasartus (the smugglers' cave of Seyda Neen), where its own door leads out to. */
export const MOUTH = { x: -6735, y: -67063, z: 400, cell: '-1,-9' };
export const BLAST = 'cruel firebloom'; // target, Fire Damage 10-16 in 10 feet, cost 7
export const BOW = 'long bow', ARROW = 'iron arrow';
export const PETS = { a: { spell: SUMMON_SCAMP, re: /^scamp/i }, b: { spell: 'summon skeletal minion', re: /^skeleton/i } };

/** "[mp] hit on peer: V by W ok=.. health=.. type=.." as an object, or null. */
export function parseHit(line) {
  const m = /\[mp\] hit on peer: (.+?) by (.+?) ok=(true|false) health=(\S+) fatigue=(\S+) type=(\S+)/i.exec(line);
  return m && { victim: m[1].toLowerCase(), by: m[2].toLowerCase(), ok: m[3] === 'true', health: Number(m[4]) || 0, fatigue: Number(m[5]) || 0, type: m[6].toLowerCase() };
}
/** The blows between two of `ours` (a predicate on a record id): how many arrived, and those the peer did not withhold.
 *  The "hit on peer" line comes before the verdict. A withheld blow has a second line that names the pair, which
 *  clears every earlier blow of that pair: the server's log gives equal lines of one second as one, with the rest of them at
 *  the second's end. */
export function betweenOurs(lines, ours) {
  let arrived = 0, landed = [];
  for (const l of lines) {
    const h = parseHit(l);
    if (h) { if (h.ok && ours(h.victim) && ours(h.by)) { arrived++; landed.push(h); } continue; }
    const held = /\[mp\] (?:companion|story actor) (.+?) spared a hit from (.+?)\s*$/i.exec(l) ?? /\[mp\] (.+?): blow from (.+?) withheld, fight forks/i.exec(l);
    if (held) { landed = landed.filter((x) => !(x.victim === held[1].toLowerCase() && x.by === held[2].toLowerCase())); continue; }
    const veto = /\[mp\] avatar #\S+ hit vetoed \([^)]*\): by (.+?) owner=/i.exec(l);
    if (veto) landed = landed.filter((x) => !(x.victim.startsWith('generated:') && x.by === veto[1].toLowerCase()));
  }
  return { arrived, landed };
}
/** Swings of player `id` that had a player's body in reach and passed it by (combat.cpp): "spared", or "phase" where the two stand in other copies of the place. */
export const passedBy = (lines, id) => lines.filter((l) => new RegExp(`avatar swing found nothing:.*Generated:0x[0-9a-f]+@-?\\d+:(?:spared|phase)\\b.* by=#${id}\\b`, 'i').test(l)).length;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Hits of a spell that reached `rec` on the peer: [the health it found, ...]. */
export const spellHits = (lines, spell, rec) => lines
  .map((l) => new RegExp(`CombatSpellHit on peer: spell=${esc(spell)} .*resolved=${esc(rec)} hp=(-?[\\d.]+)`, 'i').exec(l)).filter(Boolean).map((m) => Number(m[1]));
/** Effects or whole spells of player `id` the peer refused on `rec`. */
export const refusedOn = (lines, rec, id) => lines.filter((l) => new RegExp(
  `\\[mp\\] (?:${esc(rec)}: (?:\\S+ of .+|spell) from player ${id}(?:\\.0)? withheld|spell .+: mind effect \\S+ from player ${id}(?:\\.0)? refused on shared ${esc(rec)} )`, 'i').test(l)).length;

/** A and B: a party in Seyda Neen, toughened, a peaceful townsperson following A, all outside the cave. */
export async function partyWithHireling(ctx, labels) {
  const [a, b] = await seydaPair(ctx, labels);
  await Promise.all([a, b].map((c) => toughen(ctx, c, 3)));
  await partyUp(ctx, a, [[b, labels[1]]]);
  const rec = await pickShared(ctx, [a, b], PEACEFUL);
  const start = await rowOf(a, rec);
  ctx.log(`SEAM: "${rec}" is hired by the follow: hook (the claim a hireling's script makes)`);
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  for (let i = 1; ; i++) {
    await a.cmd(`dlg:${rec}`);
    if (await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, 'the talk').then(() => true, () => false)) break;
    if (i >= 3) throw new Error(`A never got to talk to "${rec}"`);
    await ctx.sleep(3_000);
  }
  const n0 = srvEvents(ctx, 'actor.follow_claim').length;
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  // The talk's window goes too: with it open A is busy, and the server drops a friend's harm as such before the party rule is asked (28 December).
  await closeWindows(ctx, a);
  await waitSrv(ctx, 'actor.follow_claim', (ev) => ev.slice(n0).find((e) => e.from === a.name && e.follow != null), STEP, `the server admitted A's claim on "${rec}"`);
  await goToCompanion(ctx, a, rec, start);
  await outsideCave(ctx, a, 0);
  await outsideCave(ctx, b, 110);
  for (const c of [a, b]) await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]`, 90_000, `${c.name} sees "${rec}" outside the cave: it came along with A`);
  return { a, b, rec };
}
export async function outsideCave(ctx, c, dx, dy = 0) {
  await c.cmd(`snapto:${MOUTH.x + dx},${MOUTH.y + dy},${MOUTH.z}`);
  await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(MOUTH.cell)}`, 60_000, `${c.name} stands outside the cave`);
  await ctx.sleep(1_500);
}
export const joinThird = (ctx, label) => ctx.launchClient(label, '', BOOT);

/** The record id of `pet`'s living summon on c's screen, or null. */
export const petOf = async (c, pet) => Object.entries(await probeAll(c)).find(([k, r]) => pet.re.test(k) && r && r.dead !== true)?.[0] ?? null;
/** The caster's summon is there: cast again (by the key) when it ran out. */
export async function summoned(ctx, c, pet) {
  for (let i = 0; i < 6; i++) {
    const have = await petOf(c, pet);
    if (have) return have;
    if (c.pet !== pet) { await prepareCast(c, ctx, pet.spell, 'conjuration'); c.pet = pet; } // learns and selects it
    if (c.mpPool) await c.cmd(`setmp:${c.mpPool}`);
    await c.cmd('stance:spell');
    await c.cmd('press:500');
    for (const until = Date.now() + 12_000; Date.now() < until; await ctx.sleep(500)) { const r = await petOf(c, pet); if (r) return r; }
  }
  throw new Error(`${c.name}'s ${pet.spell} brought nothing in six casts`);
}
/** Another spell than the summon's is on c now. */
export async function readySpell(ctx, c, spell, skill) { c.pet = null; await prepareCast(c, ctx, spell, skill); }

export async function readyBow(ctx, c) {
  await c.cmd('stance:none');
  await c.cmd(`equip:${BOW}:16`);
  await c.evalAsync(`Promise.all(Array.from({ length: 20 }, () => window.omw.send('give:${ARROW}')))`);
  await ctx.sleep(1_000);
  await c.cmd(`equip:${ARROW}:18`);
  await c.waitFor(`["${BOW}","${ARROW}"].every((i) => (window.omw.state.equippedIds||"").indexOf(i) >= 0)`, 15_000, `${c.name}: bow and quiver`);
  await c.cmd('setskill:marksman:100');
  await ctx.sleep(3_000);
  await c.cmd('stance:weapon');
  await c.waitFor('window.omw.state.stance === "weapon"', 10_000, `${c.name} drew the bow`);
}
/** `n` arrows of c at a point; how many left the quiver. */
export async function shoot(ctx, c, at, n) {
  await focus(c);
  const before = await countUntil(ctx, c, ARROW, (x) => x > 0, 5_000);
  for (let i = 0; i < n; i++) {
    await c.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z + 60)}`);
    await ctx.sleep(300);
    await c.mouseHold(1_500);
    await ctx.sleep(1_200);
  }
  return before - await countUntil(ctx, c, ARROW, (x) => x < before, 5_000);
}
/** c, beside `at` on the side of `toward`, swings at `at` until the peer lists it as passed by `want` times. */
export async function swingAt(ctx, c, id, readAt, toward, want = 2, tries = 20) {
  await focus(c);
  const p0 = passedBy(peerLines(ctx), id);
  for (let n = 0; n < tries && passedBy(peerLines(ctx), id) - p0 < want; n++) {
    const at = await readAt();
    if (n % 5 === 0) {
      const w = await toward(), d = w ? Math.hypot(w.x - at.x, w.y - at.y) : 0, u = d > 1 ? { x: (w.x - at.x) / d, y: (w.y - at.y) / d } : { x: 1, y: 0 };
      await c.cmd(`snapto:${Math.round(at.x + u.x * 70)},${Math.round(at.y + u.y * 70)},${Math.round(at.z + 8)}`);
      await ctx.sleep(1_000);
    }
    await c.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z + 60)}`);
    await ctx.sleep(300);
    await c.mouseHold(1_200);
    await ctx.sleep(900);
  }
  return passedBy(peerLines(ctx), id) - p0;
}
/** Spells of the player called `by` at player `victimId` the server refused (pvp.ts). */
export const blockedSpells = (ctx, by, victimId) => srvEvents(ctx, 'pvp.blocked')
  .filter((e) => e.attacker === by && Number(e.victimId) === victimId && e.name === 'CombatSpellHit').length;
/** Health of each of `who` ({ name: async () => number|null }) now. */
export async function healths(who) { return Object.fromEntries(await Promise.all(Object.entries(who).map(async ([k, f]) => [k, await f()]))); }
export const playerHp = (c) => async () => (await barsOf(c))?.c ?? null;
export const actorHp = (c, rec) => async () => { const r = await rowOf(c, rec); return r && r.dead !== true ? Number(r.hp) : r ? 0 : null; };
/** Nobody has less than before. One that cannot be read either time is no proof: said by name. */
export function unhurt(before, after) {
  for (const [k, h] of Object.entries(before)) {
    assert.ok(h !== null && h > 0, `${k}: no health to compare (${h})`);
    assert.ok(after[k] !== null, `${k} is gone`);
    assert.ok(after[k] >= h - 0.5, `${k} lost health: ${h} -> ${after[k]}`);
  }
}
export { poseOf };
