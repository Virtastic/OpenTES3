// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s62 (M6, v2): the rest of the quest layer is PER CHARACTER (OT3-51, OT3-56, OT3-113) --
// MWScript story globals, an inn's rent global, per-object MWScript locals (an NPC's quest
// flag), factions and crime. Each family is driven through the ENGINE bridge on A (never a
// hand-rolled send) and asserted on B's own engine-backed mirror: B must NOT receive it.
//
// v1 asserted the opposite (every family relayed so B converged on A). Since OT3-51 the server
// files each write on the writer's own character doc and relays it to no other human
// (core/quests.ts globalVar / faction / crime; memberVar goes to the peer only, OT3-113). The
// [sharing] journal/questVars/factions/crime keys are no longer read by any of those paths, so
// no server rule is set here. What stays world-shared is a short WORLD_GLOBALS list (weather,
// blight, Ghostfence) that this scenario does not touch.
//
// Also pinned: the M7 time globals never appear in the M6 diff set, and B writing its OWN
// value for the same global does not reach A either (both directions, no echo, no drift).
//
// RETAIL DATA REQUIRED: the Example Suite ships no factions and no scripted quest content.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP_TIMEOUT = 20_000;
const SETTLE_MS = 5_000; // proving that NOTHING arrives
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

const GLOBAL = 'FreedSlavesCounter'; // Morrowind.esm, a plain quest counter
const RENT = 'Rent_Balmora_Eight';   // an inn's rent flag (OT3-56)
const FACTION = 'fighters guild';
const BOUNTY = 250;

const jsonOf = async (c, key) => JSON.parse(await c.eval(`window.omw.state.${key}||"{}"`));
const valueOf = (obj, name) => {
  const k = Object.keys(obj).find((x) => x.toLowerCase() === name.toLowerCase());
  return k === undefined ? undefined : obj[k];
};
const seesGlobal = (name, value) =>
  `Object.entries(JSON.parse(window.omw.state.globalVars||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(name.toLowerCase())}&&v===${value})`;

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const [a, b] = await Promise.all([
    ctx.launchClient('bot-a', '', BOOT),
    ctx.launchClient('bot-b', '', BOOT),
  ]);
  await a.waitFor('(window.omw.state.globalVars||"") !== ""', STEP_TIMEOUT, 'A globals mirror live');
  await b.waitFor('(window.omw.state.globalVars||"") !== ""', STEP_TIMEOUT, 'B globals mirror live');

  // --- the M7 clock is not an M6 global -------------------------------------------------
  const gA = await jsonOf(a, 'globalVars');
  for (const t of ['GameHour', 'Day', 'Month', 'Year', 'DaysPassed']) {
    assert.equal(valueOf(gA, t), undefined, `${t} must be excluded from GlobalVarUpdate diffs`);
  }
  ctx.log(`ok: ${Object.keys(gA).length} globals tracked, none of them the M7 clock`);
  const gB0 = await jsonOf(b, 'globalVars');
  const bStory0 = valueOf(gB0, GLOBAL), bRent0 = valueOf(gB0, RENT);

  // --- A writes every family through its engine ------------------------------------------
  await a.cmd(`gvar:${GLOBAL}:7`);
  await a.cmd(`gvar:${RENT}:1`);
  await a.cmd(`bounty:${BOUNTY}`);
  await a.cmd(`faction:${FACTION}:1`);
  await a.waitFor(seesGlobal(GLOBAL, 7), STEP_TIMEOUT, `A wrote ${GLOBAL}=7`);
  await a.waitFor(seesGlobal(RENT, 1), STEP_TIMEOUT, `A rented (${RENT}=1)`);
  await a.waitFor(`window.omw.state.bounty === "${BOUNTY}"`, STEP_TIMEOUT, 'A bounty set');
  const inFaction = `Object.keys(JSON.parse(window.omw.state.factions||"{}")).some((k)=>k.toLowerCase()===${JSON.stringify(FACTION)})`;
  await a.waitFor(inFaction, STEP_TIMEOUT, 'A joined the faction');

  // An NPC's local (a quest flag kept in its script): shared by both cells, written on A.
  await a.waitFor('Object.keys(JSON.parse(window.omw.state.cellScripted||"{}")).length > 0', STEP_TIMEOUT, 'A found scripted cell objects');
  await b.waitFor('Object.keys(JSON.parse(window.omw.state.cellScripted||"{}")).length > 0', STEP_TIMEOUT, 'B found scripted cell objects');
  const [sa, sb] = await Promise.all([jsonOf(a, 'cellScripted'), jsonOf(b, 'cellScripted')]);
  const rec = Object.keys(sa).sort().find((r) => sb[r] && sb[r] === sa[r]);
  let memberKey = null;
  if (!rec) {
    ctx.log(`note: MemberVarUpdate branch not exercised -- no scripted object shared by both cells (A=${Object.keys(sa).length}, B=${Object.keys(sb).length})`);
  } else {
    memberKey = `${rec}.${sa[rec]}`;
    await a.cmd(`mvar:${rec}:${sa[rec]}:3`);
    ctx.log(`member var on A: ${memberKey}=3`);
  }

  // --- B received none of it ---------------------------------------------------------------
  await ctx.sleep(SETTLE_MS);
  const gB = await jsonOf(b, 'globalVars');
  ctx.log(`B after A's writes: ${GLOBAL}=${valueOf(gB, GLOBAL)} ${RENT}=${valueOf(gB, RENT)} bounty=${await b.eval('window.omw.state.bounty')} factions=${JSON.stringify(await jsonOf(b, 'factions'))}`);
  assert.equal(valueOf(gB, GLOBAL), bStory0, `A's story global ${GLOBAL} reached B (globals are per character, OT3-51)`);
  assert.equal(valueOf(gB, RENT), bRent0, `A's rent ${RENT} reached B (OT3-56)`);
  assert.notEqual(await b.eval('window.omw.state.bounty'), String(BOUNTY), "A's bounty reached B (crime is per character)");
  assert.equal(await b.eval(inFaction), false, "A's faction membership reached B");
  if (memberKey) {
    const mv = await jsonOf(b, 'memberVars');
    assert.notEqual(mv[memberKey], 3, `A's NPC local ${memberKey} reached B (OT3-113: filed on A, told to the peer only)`);
  }
  ctx.log('ok: none of A\'s quest state reached B');

  // --- and the other way: B's own value for the same global stays B's -----------------------
  await b.cmd(`gvar:${GLOBAL}:2`);
  await b.waitFor(seesGlobal(GLOBAL, 2), STEP_TIMEOUT, `B wrote its own ${GLOBAL}=2`);
  await ctx.sleep(SETTLE_MS);
  assert.equal(valueOf(await jsonOf(a, 'globalVars'), GLOBAL), 7, `B's ${GLOBAL} overwrote A's (the v1 ping-pong)`);
  assert.equal(valueOf(await jsonOf(b, 'globalVars'), GLOBAL), 2, `B drifted off its own ${GLOBAL}`);
  assert.equal(await a.eval('window.omw.state.bounty'), String(BOUNTY), 'A bounty drifted');
  ctx.log('PASS: story globals, rent, NPC locals, factions and crime are each character\'s own');
}
