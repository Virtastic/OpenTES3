// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE HEART OF LORKHAN, DESTROYED WITH REAL SWINGS: the steps s446 (classes off, two players in
// turn) and s860 (script classes ON, OT3-339) share. Moved here from s446 unchanged, except
// destroyHeart's optional afterWeapon(weapon, swingResult) callback (s860 reads the Heart's
// script locals between Sunder and Keening). The why of each step (Wraithguard first, the walk
// back to a door detector, the toughening) is in s446's header. Library, not a scenario.
import assert from 'node:assert/strict';
import { focus, poseOf, probeOf as probeRec, snapBeside, swingUntil } from './_realfight.mjs';
import { LONG, STEP, barsOf, countOf, dist, hasExpr, globalOf, toughen } from './_journey.mjs';
import { jump } from './_trib.mjs';

export const CELL = "Akulakhan's Chamber";
export const HEART = 'heart_akulakhan';
export const QUEST = 'c3_destroydagoth';
export const FLAG = 'HeartDestroyed';
export const GUARD = 'wraithguardEquipped';
export const STEPS = 10; // toughen: +60 health each, one per 11 s
// Morrowind.esm, Akulakhan's Chamber: the two DagothDoorDetector refs (frmr 262016, 262017).
export const DETECTORS = [{ x: 131, y: 1327, z: 1726 }, { x: -225, y: 246, z: -11 }];
export const DETECT_RANGE = 1200;
export const nearestDetector = (p) => DETECTORS.map((d) => ({ d, u: dist(p, d) })).sort((l, r) => l.u - r.u)[0];

// Back toward the way out, as a player leaves the Heart: the spawn pose (the door side), then
// beside the nearest bucket if that is still not within range.
export async function leaveHeart(ctx, c, who, start) {
  if (start) {
    await c.cmd(`snapto:${Math.round(start.x)},${Math.round(start.y)},${Math.round(start.z)}`);
    await c.waitFor(`(function(){ var p = JSON.parse(window.omw.state.pose||"null"); return !!p && Math.hypot(p.x - (${Math.round(start.x)}), p.y - (${Math.round(start.y)})) < 150; })()`, 20_000, `${who}: back at the arrival spot`).catch(() => {});
  }
  let me = await poseOf(c);
  let near = me && nearestDetector(me);
  ctx.log(`  ${who} left the Heart: ${near ? Math.round(near.u) : '?'} u from the nearest door detector`);
  if (!near || near.u > DETECT_RANGE - 100) {
    const t = (near ?? { d: DETECTORS[1] }).d;
    await snapBeside(ctx, c, { x: t.x, y: t.y, z: t.z }, 0);
    me = await poseOf(c);
    near = me && nearestDetector(me);
    ctx.log(`  ${who} snapped beside the bucket: ${near ? Math.round(near.u) : '?'} u from it`);
  }
}

// OT3-620 / sweep of 1d545cd5 (both tries): "A died ... (Dagoth Ur?)" with the ladder refused
// (state.implausible_gain base_step hp 35 -> 640) and A at 35 health on the peer: the fight was
// never the one this scenario means. The +600 must be ON THE AVATAR (the body Dagoth Ur hits)
// and filled before the Heart, or the run says so instead of dying at it.
// OT3-620 / sweep of ee5bc661 (try 2, toughened 635/635): A still died, with 0 blows on the
// Heart in 68 presses: the avatar was staggered at every press and its fatigue maximum fell
// 34 -> 20 -> 13 -> 3 -> 0. Dagoth Ur (dagoth_ur_2, a creature) casts "wrath of dagoth"
// (Morrowind.esm: Damage Health 5-50 for 3 s, and Damage Attribute 1-3 on Strength, Speed,
// Endurance, Agility, Willpower and Luck, on target), and fatigue's maximum IS strength +
// willpower + agility + endurance: a level-1 template's ~12 each is gone in a handful of casts,
// and a body at 0 fatigue lies down and never swings. A player who reaches the Heart is an
// endgame character, so A is made one, the way one gets there: the four attributes climb to
// ATTR_GOAL in steps inside the server's stat budget (+10 at once, then +5 per ladder step:
// STAT_BUCKET_CAP 15, 0.5 a second), and A wears the Cuirass of the Savior's Hide
// (cuirass_savior_unique, constant Resist Magicka 60, "hircine's blessing"), a real endgame
// find. Dagoth Ur stays: the Heart is still struck in turn with him in the chamber.
// OT3-620 / sweep of 58613fc9 (both tries): the preparation itself was the fight. A booted at
// the chamber's door landing (-96,1280,1824), and dagoth_ur_2 stands 700 u from it (-61,1975,1751,
// Morrowind.esm): his blows (75-100) and his wrath landed through the whole climb, so A died twice
// mid-ladder (respawn where they fell, the ladder undone: base_step hp 280 -> 580) or the drains
// kept the fatigue maximum under 324 for good. A player who reaches the Heart got strong first and
// walked in, so A and B prepare in a peaceful interior (Arrille's Tradehouse, Seyda Neen) and
// then go through the door's own landing into the chamber (enterChamber), where Dagoth Ur waits.
export const PREP_CELL = "Seyda Neen, Arrille's Tradehouse";
const PREP_ANCHOR = 'in_c_door_arched'; // a static of the tradehouse, for the PositionCell line
export const ARRIVAL = { x: -96, y: 1280, z: 1824 }; // door_dwrv_double00's landing (Facility Cavern -> chamber)
export async function enterChamber(ctx, c, who) {
  await jump(ctx, c, PREP_ANCHOR, CELL, ARRIVAL, `${who} walks into the chamber, prepared`);
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HEART)}]`, 300_000, `${who} sees the Heart`);
}
export const ATTRS = ['strength', 'willpower', 'agility', 'endurance'];
export const ATTR_GOAL = 90;
export const RESIST = 'cuirass_savior_unique'; // Cuirass slot (1)
async function attrOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.attrOf = ''; 1");
  await c.cmd(`attrof:${id}`);
  await c.waitFor('/^-?[0-9.]+\\//.test(String(window.omw.state.attrOf||""))', 10_000, `${c.name}: attrof ${id}`);
  return Number(String(await c.eval('window.omw.state.attrOf')).split('/')[0]);
}
export async function toughened(ctx, c, who) {
  const b0 = await barsOf(c);
  const attrs = {};
  for (const a of ATTRS) attrs[a] = await attrOf(c, a);
  const climb = async (by) => {
    for (const a of ATTRS) {
      const to = Math.min(ATTR_GOAL, attrs[a] + by);
      if (to > attrs[a]) { attrs[a] = to; await c.cmd(`setattr:${a}:${to}`); }
    }
  };
  ctx.log(`  ${who}: attributes before ${JSON.stringify(attrs)}`);
  await climb(10);
  await toughen(ctx, c, STEPS, { onStep: () => climb(5) });
  while (ATTRS.some((a) => attrs[a] < ATTR_GOAL)) { await ctx.sleep(11_000); await climb(5); }
  const b = await barsOf(c);
  const want = (b0?.b ?? 35) + 60 * STEPS - 1;
  assert.ok(b && b.b >= want && b.c >= Math.floor(b.b * 0.9),
    `${who}: the avatar was not toughened before the Heart (peer bars ${JSON.stringify(b)}, wanted ${want + 1} and filled): a death there would be the ladder's, not Dagoth Ur's`);
  // The avatar's own fatigue maximum is its four attributes: the proof they reached the body.
  const ftWant = Math.floor(ATTRS.length * ATTR_GOAL * 0.9);
  await c.waitFor(`(function(){var m=String(window.omw.state.selfFt||"").match(/^(-?[0-9.]+)\\/(-?[0-9.]+)$/);return !!m&&Number(m[2])>=${ftWant};})()`,
    60_000, `${who}: the avatar's fatigue maximum reaches ${ftWant} (its attributes at ${ATTR_GOAL})`)
    .catch(async (e) => { throw new Error(`${e.message}; selfFt=${await c.eval('String(window.omw.state.selfFt||"")')}`); });
  await c.cmd(`give:${RESIST}`);
  await c.cmd(`equip:${RESIST}:1`);
  await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(RESIST)}) >= 0`, 15_000, `${who}: the Cuirass of the Savior's Hide is worn`);
  ctx.log(`  ${who}: endgame: attributes ${JSON.stringify(attrs)}, peer bars ${JSON.stringify(b)}, fatigue ${await c.eval('String(window.omw.state.selfFt||"")')}, ${RESIST} worn`);
}

// OT3-850: `stay` stops at HeartDestroyed = 1, by the Heart: no walk back to a door detector, so
// EndGame has not started yet (s963 fights Dagoth Ur to his death first). Returns the arrival pose
// for leaveHeart.
export async function destroyHeart(ctx, c, who, side, { afterWeapon, stay = false } = {}) {
  const start = await poseOf(c);
  for (const w of ['sunder', 'keening']) if ((await countOf(c, w)) < 1) await c.cmd(`give:${w}`); // s2059 brings the ash vampires' own
  await c.cmd('equip:wraithguard:6');
  await c.waitFor(`(window.omw.state.equippedIds||"").indexOf("wraithguard") >= 0`, 15_000, `${who}: Wraithguard worn`);
  await c.waitFor(hasExpr('globalVars', GUARD, 1), STEP, `${who}: ${GUARD} never became 1 (wraithguardScript did not see the equip): Sunder and Keening would kill the wielder`);
  await ctx.sleep(2_000);
  await focus(c);
  const heartOn = () => probeRec(c, HEART);
  const destroyed = async () => (await c.eval(hasExpr('globalVars', FLAG, 1))) === true;
  // one Sunder hit first (the script waits for it), then Keening until the flag is set
  for (const [weapon, skill, opts] of [['sunder', 'bluntweapon', { maxSwings: 4 }], ['keening', 'shortblade', {}]]) {
    await c.cmd(`equip:${weapon}:16`);
    await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(weapon)}) >= 0`, 15_000, `${who}: ${weapon} in hand`);
    await c.cmd(`setskill:${skill}:100`);
    await c.cmd('stance:weapon');
    await c.waitFor('window.omw.state.stance === "weapon"', 10_000, `${who}: ${weapon} drawn`);
    const r = await swingUntil(ctx, c, heartOn, destroyed, { reach: 250, budgetMs: 150_000, side, ...opts });
    ctx.log(`  ${who} swung ${weapon}: ${JSON.stringify(r)}`);
    // OT3-1602 (s446 on bada13b8): B (635 hp, toughened and filled) died on its FIRST Sunder swing,
    // 12 s in, with only four 75-point Dagoth Ur blows on the peer (300). What else took the rest
    // (ouch_sunder's 50-125 a second while wraithguardEquipped reads 0, the Wrath, a stale bar) is
    // not in the log: the failure now says the avatar's blows, the guard global and the bars.
    // Finding 533: most likely ouch_sunder. The friend's Wraithguard, on B's engine, set the guard to 0
    // each frame before Sunder read it and B's own set it back to 1, so it reads 1 here. See s1781.
    if (r.died) {
      const blows = (String(ctx.serverLogTail(1e9)).match(/hit on peer: Generated:0x[0-9a-f]+ by [^\n"]*/g) || []).slice(-8);
      const guard = await globalOf(c, GUARD).catch(() => '?');
      const bars = await barsOf(c).catch(() => null);
      assert.fail(`${who} died in Akulakhan's Chamber while at the Heart (Dagoth Ur?): ${GUARD}=${guard}, bars now ${JSON.stringify(bars)}, last blows on avatars ${JSON.stringify(blows)}`);
    }
    if (afterWeapon) await afterWeapon(weapon, r);
    if (r.done) break;
  }
  await c.waitFor(hasExpr('globalVars', FLAG, 1), LONG, `${who}: HeartDestroyed never became 1 on ${who}'s screen after Sunder and Keening`);
  if (stay) { ctx.log(`ok: ${who} destroyed the Heart (HeartDestroyed 1) and stays by it`); return start; }
  await leaveHeart(ctx, c, who, start);
  await c.waitFor(hasExpr('journalEngine', QUEST, 20), 120_000, `${who}: C3_DestroyDagoth never reached 20 within ${DETECT_RANGE} u of a door detector (EndGame did not start)`);
  ctx.log(`  ${who}: ${GUARD} ${await globalOf(c, GUARD)} at the end`);
  ctx.log(`ok: ${who} destroyed the Heart and is at ${QUEST} 20`);
  return start;
}
