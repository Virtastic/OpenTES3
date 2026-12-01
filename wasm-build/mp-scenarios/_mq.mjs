// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1030: SHARED STEPS FOR THE MAIN-QUEST SCENARIOS s1100-s1119 (two players, the main quest
// from Caius's errands to the end). Library, not a scenario (leading underscore).
//
// Most of them run on the OT3-511 faction-contract skeleton (_contract.mjs): both players join
// the Blades at Caius by the real "report to caius cosades" clicks (s444/s493's path), the
// stages before the errand come from the quest: hook (beforeTake, LOGGED as a SEAM), then each
// player takes, works and hands in the errand by the quest bot's clicks while the other stands
// by; the server's record and a fresh login keep each one's own stage. On top of that, this
// library adds what the main quest rewards with: a Blades rank (PCRaiseRank), told per
// character in the engine's faction mirror and in players.db.
//
// Every INFO id a scenario clicks is in its exported INFO table, and server/test/mqplans.test.ts
// checks each one on the retail masters: the topic, the speaker, the stage its result writes, and
// that the matrix planner (quest-plans.mjs, the engine's INFO order) answers that stage with the
// same line.
import assert from 'node:assert/strict';
import { STEP, docByGlobal, factionOf, pick } from './_journey.mjs';
import { dispositionOf, goodbye, stageExpr, stageOf } from './_dialogue.mjs';
import { MARK, converse, handOver, scriptMove, seam } from './_contract.mjs';

export { seam };

/** The Blades join, as s493 plays it (Morrowind.esm, pinned by mqplans.test.ts): with
 *  A1_1_FindSpymaster 1 and the package, "report to caius cosades" offers Yes 1; choice 1 takes
 *  the package and offers Yes 3; choice 3 writes A1_1 14 and PCJoinFaction "Blades". */
export const BLADES_INFO = { takePackage: '43741759216181215', joinBlades: '1987530856903725209' };
export const CAIUS = 'caius cosades';
export const PACKAGE = 'bk_a1_1_caiuspackage';
export const BLADES_JOIN = {
  npc: CAIUS,
  steps: [{ topic: 'report to caius cosades' }, { choice: 1, expectInfo: BLADES_INFO.takePackage }, { choice: 3, expectInfo: BLADES_INFO.joinBlades }],
};

/** Where an outer door lands a player (the DODT of the door that leads in, Morrowind.esm). */
const reEscape = (t) => t.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&');
export const room = (cell, at) => ({ cell, at, re: new RegExp(`^${reEscape(cell.toLowerCase()).replace(/'/g, '.')}$`, 'i') });
/** Beside an NPC's placed spot (Morrowind.esm CELL ref DATA): 60 u off it, 10 u up, where the
 *  s710 matrix stands its players (s710 goTo); the bot's approach does the rest. */
export const besideNpc = (cell, [x, y, z]) => room(cell, { x: x + 60, y, z: z + 10 });
export const CAIUS_HOUSE = room("Balmora, Caius Cosades' House", { x: 163, y: -228, z: 192 });

/** A stage the run does not play: the quest: hook, logged as a SEAM. */
export async function stageByHook(ctx, c, quest, stage, why) {
  seam(ctx, c, `${quest} ${stage} by the quest: hook (${why})`);
  await c.cmd(`quest:${quest}:${stage}`);
  await c.waitFor(stageExpr(quest, stage), STEP, `${c.name}'s engine journal never read ${quest} ${stage} (quest: hook)`);
}

/** The prepare every Blades errand shares: A1_1 1 by quest: and the package by give: (s493). */
export async function bladesPrepare(ctx, c) {
  seam(ctx, c, `the captain's "duties" and the walk to Balmora are not played (s444): a1_1_findspymaster 1 written with quest:`);
  await c.cmd('quest:a1_1_findspymaster:1');
  await c.waitFor(stageExpr('a1_1_findspymaster', 1), STEP, `${c.name}: quest: did not write a1_1_findspymaster 1`);
  await handOver(ctx, c, PACKAGE, 1, "the captain's package for Caius");
}

/** The engine's rank in `faction` (the factions mirror reads "rank|reputation"), null outside it. */
export async function rankOf(c, faction) {
  const f = await factionOf(c, faction);
  if (f === undefined || f === null || String(f) === '') return null;
  return Number(String(f).split('|')[0]);
}

/** The stored record (players.db) of the character marked `mark` (the _contract MARK global). */
export async function storedOf(ctx, mark) {
  const d = await docByGlobal(ctx, MARK, mark);
  assert.ok(d, `the server's record of the character marked ${MARK} = ${mark} was not found`);
  return d;
}
export const storedRank = (d, faction) => { const f = pick(d?.factions ?? {}, faction); return f === undefined || f === null ? null : Number(f.rank ?? 0); };
export const storedStage = (d, quest) => pick(d?.journal ?? {}, quest);

/** A's Blades rank is B's plus `diff`, in both engines and (with marks) in players.db: the
 *  errand's PCRaiseRank promoted only the one who handed it in. Both joined by the same line, so
 *  the comparison needs no assumption about the base rank. */
export async function rankGap(ctx, a, b, faction, diff, what, marks = null) {
  const [ra, rb] = [await rankOf(a, faction), await rankOf(b, faction)];
  assert.ok(ra !== null && rb !== null, `${what}: a player is outside ${faction} (A ${ra}, B ${rb})`);
  assert.equal(ra - rb, diff, `${what}: A's ${faction} rank ${ra}, B's ${rb}: want A = B + ${diff}`);
  if (marks) {
    const [sa, sb] = [storedRank(await storedOf(ctx, marks[0]), faction), storedRank(await storedOf(ctx, marks[1]), faction)];
    assert.ok(sa !== null && sb !== null, `${what}: a stored record holds no ${faction} (A ${sa}, B ${sb})`);
    assert.equal(sa - sb, diff, `${what}: stored ${faction} ranks A ${sa}, B ${sb}: want A = B + ${diff}`);
  }
  ctx.log(`ok: ${what}: ${faction} rank A ${ra}, B ${rb}${marks ? ' (the stored records agree)' : ''}`);
}

/** Every stage in `quests` reads the same in B's engine as in `before` (B's own journal did not
 *  move with A's beat). Field by field, so a failure names the quest. */
export async function journalHeld(c, before, what) {
  for (const [q, v] of Object.entries(before)) {
    const now = (await stageOf(c, q)) ?? null;
    assert.equal(now, v, `${what}: ${c.name}'s ${q} moved ${v} -> ${now}`);
  }
}
export async function journalOf(c, quests) {
  const out = {};
  for (const q of quests) out[q] = (await stageOf(c, q)) ?? null;
  return out;
}

/** The first record the probe lists as standing in the current cell: something a PositionCell
 *  line can run on (the mwscript: hook runs on the nearest ref of a record, s460). */
async function viaHere(c) {
  for (const until = Date.now() + 60_000; Date.now() < until;) {
    const probe = JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
    const rec = Object.entries(probe).find(([k, v]) => !k.includes(':') && v && v.dead !== true)?.[0];
    if (rec) return rec;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  throw new Error(`${c.name}: no standing actor in "${await c.eval('window.omw.state.cell||""')}" to run a PositionCell on`);
}

/** Into `place` (a room()) by PositionCell, run on `via` or on any actor standing here. A SEAM:
 *  the walk is not played. `i` spreads two players apart (45 u). */
export async function goTo(ctx, c, place, why, { via = null, i = 0 } = {}) {
  if (place.re.test(String(await c.eval('window.omw.state.cell||""')))) return;
  const rec = via ?? await viaHere(c);
  seam(ctx, c, `into "${place.cell}" by PositionCell on ${rec} (${why})`);
  await scriptMove(ctx, c, rec, `Player->PositionCell ${Math.round(place.at.x + 45 * i)} ${Math.round(place.at.y)} ${Math.round(place.at.z)} 0 ${JSON.stringify(place.cell)}`, place.re, `placed in ${place.cell}`);
}

/** Wait until the probe lists `npc` standing (alive) on c's screen. */
export const seesExpr = (npc) => `(function(){var p=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}];return !!p&&p.dead!==true;})()`;
export async function sees(c, npc, what, timeoutMs = 120_000) {
  await c.waitFor(seesExpr(npc), timeoutMs, `${c.name} sees ${npc} (${what}; cell "${await c.eval('String(window.omw.state.cell||"")')}")`);
}

/** A conversation whose GREETING is the beat (topic null in the plans): open it, check which
 *  greeting INFO answered (`info`, or a list), close it. Returns the report. */
export async function greet(ctx, c, npc, info, { side = 0 } = {}) {
  const r = await converse(ctx, c, npc, [], { side, keepOpen: true });
  const want = Array.isArray(info) ? info : [info];
  const answered = [String(r.info), ...(Array.isArray(r.responses) ? r.responses.filter((x) => x && x.type !== 'voice').map((x) => String(x.info)) : [])];
  await goodbye(c).catch(() => {});
  assert.ok(answered.some((x) => want.includes(x)), `${c.name}: ${npc} greeted with INFO ${r.info}, expected ${want.join(' or ')} (responses ${JSON.stringify(r.responses)})`);
  return r;
}

/** A line whose filter needs `npc` to like the player at least `min`: when the bot reads a lower
 *  disposition, ModDisposition on that NPC by mwscript: (s710's disposition seam; the player's
 *  own modifier, OT3-451). Persuasion and bribes are not played (QUESTBOT.md). */
export async function ensureDisposition(ctx, c, npc, min) {
  const d = await dispositionOf(c, npc).catch(() => undefined);
  if (typeof d !== 'number') { ctx.log(`  (${c.name}: ${npc}'s disposition could not be read; the line's expectInfo is the judge)`); return; }
  if (d >= min) return;
  const add = Math.ceil(min - d) + 5;
  seam(ctx, c, `${npc}'s disposition ${d} < ${min}: ModDisposition ${add} by mwscript: (persuasion is not played)`);
  await c.cmd(`mwscript:${npc}:ModDisposition ${add}`);
  for (const until = Date.now() + STEP; Date.now() < until;) {
    const now = await dispositionOf(c, npc).catch(() => undefined);
    if (typeof now === 'number' && now >= min) return;
    await new Promise((r) => setTimeout(r, 1_000));
  }
  ctx.log(`  (${c.name}: ${npc}'s disposition still reads below ${min} after the seam; the line's expectInfo is the judge)`);
}
