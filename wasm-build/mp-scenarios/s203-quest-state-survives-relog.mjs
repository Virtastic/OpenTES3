// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s203: MY QUEST STATE IS STILL MINE AFTER A RELOG (OT3-51, OT3-56; gate module 07). With no
// shared campaign to fall back on, everything a character's story is made of lives on THEIR
// character doc and comes back at join: the journal and its dated log (JournalSync), story
// globals including an inn's rent flag (GlobalVarSync, default-shadowed since phase 4 /
// OT3-56), faction standing (the player record). If any one of them is lost, the quest gates
// on it read the vanilla default after a relog and the story silently rewinds.
//
// Asserted:
//   1. A writes a quest stage, a story global (FreedSlavesCounter), a rent global
//      (Rent_Balmora_Eight, OT3-56) and a faction rank; B writes DIFFERENT values for the same
//      quest and globals, and joins no faction.
//   2. A logs out completely (tab closed, not a resume) and back in: A's engine journal, globals
//      and faction are A's values -- not B's, not the defaults.
//   3. B, online throughout, never saw any of A's values (before or after A's relog).
//   4. B relogs too and gets B's own values back.
// RETAIL DATA REQUIRED.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
const QUEST = 'a1_2_antabolisinformant';
const STORY = 'FreedSlavesCounter';
const RENT = 'Rent_Balmora_Eight';
const FACTION = 'fighters guild';
const A_VALS = { stage: 10, story: 7, rent: 1 };
const B_VALS = { stage: 1, story: 3, rent: 0 };

const json = async (c, key) => JSON.parse(await c.eval(`window.omw.state.${key}||"{}"`));
const pick = (obj, name) => { for (const [k, v] of Object.entries(obj)) if (k.toLowerCase() === name.toLowerCase()) return v; return undefined; };
async function stateOf(c) {
  const [j, g, f] = [await json(c, 'journalEngine'), await json(c, 'globalVars'), await json(c, 'factions')];
  return { stage: pick(j, QUEST), story: pick(g, STORY), rent: pick(g, RENT), faction: pick(f, FACTION) !== undefined };
}
const hasExpr = (key, name, value) =>
  `Object.entries(JSON.parse(window.omw.state.${key}||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(name.toLowerCase())}&&v===${value})`;

async function write(c, v, faction) {
  await c.cmd(`quest:${QUEST}:${v.stage}`);
  await c.cmd(`gvar:${STORY}:${v.story}`);
  await c.cmd(`gvar:${RENT}:${v.rent}`);
  if (faction) await c.cmd(`faction:${FACTION}:1`);
  await c.waitFor(hasExpr('journalEngine', QUEST, v.stage), STEP, `${c.name} journal at ${v.stage}`);
  await c.waitFor(hasExpr('globalVars', STORY, v.story), STEP, `${c.name} ${STORY}=${v.story}`);
  await c.waitFor(hasExpr('globalVars', RENT, v.rent), STEP, `${c.name} ${RENT}=${v.rent}`);
  if (faction) await c.waitFor(`Object.keys(JSON.parse(window.omw.state.factions||"{}")).some((k)=>k.toLowerCase()===${JSON.stringify(FACTION)})`, STEP, `${c.name} joined ${FACTION}`);
}
async function relog(ctx, c, label) {
  c.close();
  await ctx.sleep(3_000);
  const c2 = await ctx.launchClient(label, '', BOOT);
  await c2.waitFor('window.omw.state.restored === "1"', 120_000, `${label} rejoin restore applied`);
  await c2.waitFor('window.omw.state.journalSynced === "true"', STEP, `${label} consumed JournalSync`);
  await c2.waitFor('(window.omw.state.globalVars||"") !== ""', STEP, `${label} globals mirror live`);
  await ctx.sleep(3_000); // GlobalVarSync and the faction record land after JournalSync
  return c2;
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  let a = await ctx.launchClient('relog-a', '', BOOT);
  let b = await ctx.launchClient('relog-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name} synced`);
    await c.waitFor('(window.omw.state.globalVars||"") !== ""', STEP, `${c.name} globals mirror live`);
  }

  // --- 1. two different stories.
  await write(a, A_VALS, true);
  await write(b, B_VALS, false);
  await ctx.sleep(6_000); // the debounced doc writes and the progression diff reach the server
  const bBefore = await stateOf(b);
  ctx.log(`before the relog: A=${JSON.stringify(await stateOf(a))} B=${JSON.stringify(bBefore)}`);
  assert.deepEqual(bBefore, { ...B_VALS, faction: false }, "B's quest state was moved by A's writes");

  // --- 2. A logs out and back in.
  a = await relog(ctx, a, 'relog-a');
  const aAfter = await stateOf(a);
  ctx.log(`A after the relog: ${JSON.stringify(aAfter)}`);
  assert.equal(aAfter.stage, A_VALS.stage, `A's journal did not survive the relog (${aAfter.stage})`);
  assert.equal(aAfter.story, A_VALS.story, `A's story global ${STORY} did not survive the relog (${aAfter.story}; B wrote ${B_VALS.story})`);
  assert.equal(aAfter.rent, A_VALS.rent, `A's rent global ${RENT} did not survive the relog (${aAfter.rent}), OT3-56`);
  assert.equal(aAfter.faction, true, `A's ${FACTION} membership did not survive the relog`);

  // --- 3. B never saw any of it.
  assert.deepEqual(await stateOf(b), { ...B_VALS, faction: false }, "A's relog pushed A's quest state to B");

  // --- 4. B relogs and gets B's own story back.
  b = await relog(ctx, b, 'relog-b');
  const bAfter = await stateOf(b);
  ctx.log(`B after the relog: ${JSON.stringify(bAfter)}`);
  assert.equal(bAfter.stage, B_VALS.stage, `B's journal came back wrong (${bAfter.stage})`);
  assert.equal(bAfter.story, B_VALS.story, `B's ${STORY} came back wrong (${bAfter.story}; A wrote ${A_VALS.story})`);
  assert.equal(bAfter.rent, B_VALS.rent, `B's ${RENT} came back wrong (${bAfter.rent}; A rented)`);
  assert.equal(bAfter.faction, false, `B came back in ${FACTION}, which only A joined`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: journal, story and rent globals and faction standing survive a relog, per character');
}
