// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1575: A SKAAL SIEGE WEREWOLF IS A WEREWOLF ON THE SIM PEER. Ticket OT3-1652 (OT3-1063 finding 176).
// skaalwere1-6Script is client-class (it reads the journal): at BM_SkaalAttack 10 it Enables its
// bm_werewolf_skaal1?3 and calls BecomeWerewolf on it -- on the CLIENT, where the NPC is an AI-off
// puppet. Before the fix only the puppet turned: the peer's actor, the one that fights, stayed a man
// with his gear, and an unarmed man's blow drains fatigue only (combat.cpp: healthdmg only when the
// attacker isWerewolf). Now OpSetWerewolf also orders the holder (`werewolf` ScriptOrder), the server
// relays only a change (the scripts call it every frame), and the peer's mp.setWerewolf turns its actor.
//
// What it proves (A and B both at BM_Draugr 100, both raise the siege, so both see the same wolves):
//   1. Each of A and B reaches BM_SkaalAttack 10 and sees the seven wolves standing in -20,25.
//   2. The server forwarded `werewolf` orders (world.script_order kind werewolf, script skaalwere*),
//      at most one per wolf and phase: two clients' every-frame BecomeWerewolf is not a flood.
//   3. A wolf's blow on A's avatar on the peer (hit on peer: Generated:... by bm_werewolf_skaal*)
//      takes HEALTH: A's health falls below its toughened maximum with no other source of damage.
//   4. (finding 176 follow-up) C, a friend who joins LATE, after the wolves turned on the peer, hears
//      the form in the actor stream: the peer's ActorEquip carries `ww` and its catchUpCell re-sends it
//      to the newcomer, so C's puppets get `ww = true` for every wolf ("[mp] actor ... werewolf form
//      from its holder: true"), whether or not C's own copy of the script turned them first.
// THE HOOKS: quest: (seamStage) for BM_Draugr, sethpbase: (toughen), mwscript: PositionCell (goOut).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: A and B with the same facts share one phase and so the same
// seven wolves; the wolves attack the avatars standing among them within 60 s (s723 saw them do so).
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, SCRIPT_CLASSES_RULES, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, toughen } from './_journey.mjs';
import { goodbye, stageExpr, talkTo } from './_dialogue.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { goOut, noLuaErrors, pairIn, seamStage, skipWithoutBloodmoon, stageIs, tablesEnv } from './_solstheim.mjs';

export const managedPeer = true;
// Proof 16cdd7c5 (both tries: "no werewolf order reached the peer"): without [sharing] scriptClasses
// (off in config.default.toml) no engine has a class table, so MWMP::ordersPuppet / defersOrder never
// hold and nothing is ever an order -- the peer ran skaalwere1Script itself (its Disable notes are in
// that log). The production setting is on (DECISIONS-V2 2026-12-01); the scenario must run with it.
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const HALL = 'Skaal Village, The Greathall', VILLAGE = '-20,25';
const IN_VILLAGE = { x: -159100, y: 211900, z: 3100 }, HALL_VIA = 'furn_chieftains_chair';
const THARSTEN = 'tharsten heart-fang', GUARD = 'skaal_guard2', QUEST = 'bm_skaalattack';
const WOLVES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((x) => `bm_werewolf_skaal1${x}3`);
const MARKS = [1575, 1576];

async function raiseSiege(ctx, c, side) {
  await seamStage(ctx, c, 'bm_draugr', 100, 'the draugr beat before the siege is not played');
  await talkTo(ctx, c, THARSTEN, { side });
  await goodbye(c).catch(() => {});
  const forced = await c.waitFor(stageExpr(QUEST, 10), 30_000, 'forced').then(() => true, () => false);
  if (!forced) await talkTo(ctx, c, GUARD, { side });
  await stageIs(c, QUEST, 10, "the guard's alarm");
  await goodbye(c).catch(() => {});
}
const selfHp = async (c) => {
  const m = String(await c.eval('window.omw.state.selfStats||""')).match(/^(-?[\d.]+)\/(-?[\d.]+)$/);
  return m ? { cur: Number(m[1]), max: Number(m[2]) } : undefined;
};

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer(VILLAGE)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await pairIn(ctx, HALL, 'ww', MARKS);
  for (const c of [a, b]) ctx.log(`${c.name}: ${await waitClasses(c)}`);
  await raiseSiege(ctx, a, 0);
  await raiseSiege(ctx, b, Math.PI);
  // OT3-1063 finding 291 (proof 13b, both tries): seven wolves killed the toughened, unmoving bots
  // (player.death A and B, respawn at -2,-9) before the checks ran. Each avatar is kept topped up
  // from the moment it steps out; A's top-up pauses only for the claw window.
  maxHp[a.name] = await toughen(ctx, a, 8);
  maxHp[b.name] = await toughen(ctx, b, 8);
  const stopA = keepFull(ctx, a), stopB = keepFull(ctx, b);
  await goOut(ctx, a, HALL_VIA, IN_VILLAGE, VILLAGE);
  await goOut(ctx, b, HALL_VIA, { ...IN_VILLAGE, x: IN_VILLAGE.x + 250 }, VILLAGE);
  for (const c of [a, b]) for (const w of WOLVES) await c.waitFor(standingExpr(w), LONG, `${c.name} does not see ${w} at BM_SkaalAttack 10`);
  ctx.log('ok: both see the seven siege werewolves');

  // 2. The orders: relayed, once per change.
  let orders = [];
  for (let i = 0; i < 30 && orders.length === 0; i++) {
    orders = srvEvents(ctx, 'world.script_order').filter((e) => e.kind === 'werewolf');
    if (orders.length === 0) await ctx.sleep(1_000);
  }
  assert.ok(orders.length > 0, 'GAME BUG (finding 176): no werewolf order reached the peer; its siege wolves are men there');
  assert.ok(orders.every((e) => /^skaalwere/i.test(String(e.script ?? ''))), `a werewolf order from another script: ${JSON.stringify(orders.slice(0, 3))}`);
  const perWolf = new Map();
  for (const e of orders) perWolf.set(e.key, (perWolf.get(e.key) ?? 0) + 1);
  assert.ok([...perWolf.values()].every((n) => n === 1), `a wolf's form was relayed more than once (two clients, every frame): ${JSON.stringify([...perWolf])}`);
  ctx.log(`ok: ${perWolf.size} werewolf order(s) forwarded, one per wolf`);

  // 3. A claw takes health on the peer.
  noDeath(ctx, a.name, 'before the claw window');
  await stopA();
  const peerHits = () => String(ctx.serverLogTail(1e9)).split('\n').filter((l) => /hit on peer: Generated:\w+ by bm_werewolf_skaal/.test(l));
  const h0 = peerHits().length;
  const start = await selfHp(a);
  assert.ok(start, 'no selfStats on A');
  let low = start.cur, hit = false;
  for (let i = 0; i < 60 && !(hit && low < start.max); i++) {
    await ctx.sleep(1_000);
    hit = hit || peerHits().length > h0;
    const now = await selfHp(a);
    if (now) low = Math.min(low, now.cur);
  }
  assert.ok(hit, 'no siege wolf struck an avatar on the peer within 60 s (cannot judge its claws)');
  assert.ok(low < start.max, `GAME BUG (finding 176): the peer's wolves hit but A's health stayed ${low}/${start.max}: their unarmed blows drain fatigue only, they fight as men`);
  noDeath(ctx, a.name, 'during the claw window (the drop must be a hit, not a death)');
  ctx.log(`ok: a wolf's claw took A's health on the peer (${start.cur} -> ${low})`);
  const stopA2 = keepFull(ctx, a);
  noDeath(ctx, b.name, 'before the late joiner');
  // 4. A late-joining friend: the stream, not only C's own script, carries the form.
  const c = await ctx.launchClient('ww-c', '', { ...BOOT, startCell: HALL });
  await c.waitFor('window.omw.state.journalSynced === "true"', LONG, 'C: journal synced');
  ctx.log(`${c.name}: ${await waitClasses(c)}`);
  await raiseSiege(ctx, c, Math.PI / 2);
  maxHp[c.name] = await toughen(ctx, c, 8);
  const stopC = keepFull(ctx, c);
  await goOut(ctx, c, HALL_VIA, { ...IN_VILLAGE, y: IN_VILLAGE.y + 250 }, VILLAGE);
  for (const w of WOLVES) await c.waitFor(standingExpr(w), LONG, `C does not see ${w} at BM_SkaalAttack 10`);
  const told = new Set();
  for (let i = 0; i < 30 && told.size < WOLVES.length; i++) {
    for (const l of c.logMatches(/werewolf form from its holder: true/)) {
      const m = l.match(/actor (\S+) werewolf form/);
      if (m) told.add(m[1].toLowerCase());
    }
    if (told.size < WOLVES.length) await ctx.sleep(1_000);
  }
  const missing = WOLVES.filter((w) => !told.has(w));
  assert.deepEqual(missing, [], `GAME BUG (finding 176 follow-up): the late joiner C never heard the peer's werewolf form for ${missing.join(', ')}: a friend whose script does not turn them sees men`);
  ctx.log('ok: the late joiner C heard every wolf\'s form in the actor stream');
  await Promise.all([stopA2(), stopB(), stopC()]);
  noLuaErrors(a, b, c);
  ctx.log('PASS: the Skaal siege werewolves are werewolves on the sim peer');
}
