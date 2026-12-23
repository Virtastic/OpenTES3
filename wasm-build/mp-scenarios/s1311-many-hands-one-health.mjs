// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1311: MANY HANDS, ONE HEALTH BAR -- AND A PRIVATE FIGHT SEEN AS A GHOST (OT3-1078). The
// maintainer, live 2026-12-01: "I can't attack the same person as another player. It should be
// like an MMO." Two cases, two rules:
//   * an ORDINARY hostile actor (a creature, a hostile NPC: shared, not forked) -- anyone can hit
//     it, every hit lands on the ONE body the peer holds, the damage adds up on its one health
//     bar, and the kill comes from the combined damage;
//   * an IMPORTANT / peaceful unique NPC (OT3-269/270: a blow FORKS the fight into the attacker's
//     own copy) -- the attacker fights their copy; every other player keeps the NPC solid and
//     untouched in its spot, sees the attacker's copy as a GHOST (translucent, untargetable), can
//     swing through the ghost to no effect and can still talk to their own solid NPC.
// Live showed both as "my hits do nothing": the fork case (one player forked Vodunius Nuccius, another
// swung at the fought copy: '"vodunius nuccius"@0:phase' on the peer) and vanilla dice on fresh
// characters (s1312). This scenario pins what SHOULD happen, with real swings and a real cast.
//
// What it proves, two clients A and B in Seyda Neen, NOT in a party:
//   1. THE MUDCRAB (Seyda Neen's placed one, Fight 83: shared). A swings until the crab's health
//      drops on A's screen, then the SAME lower health shows on B's screen; then B swings until it
//      drops further, and A sees that too. B casts Fire Bite (a real cast: _spell.mjs) on it if
//      it outlives the two blows (15 hp: often not; then the cast moves to step 3, and the run must
//      land it on one of the two marks): the peer logs the CombatSpellHit resolved on it and nothing is dropped. Then both
//      swing until it dies: dead on both screens, one world.kill, both tallies +1. The peer's own
//      log ('[mp] hit on peer: mudcrab by <avatar> ok=true health=..') shows health blows from TWO
//      distinct avatars. No combat.dropped, no phase.fork, no phase.refused the whole time.
//   2. THE PRIVATE FIGHT. A strikes a peaceful townsperson X (_phase PEACEFUL) for real: the peer
//      forks it (phase.fork). On B's screen: X stands solid at full health (B's probe row), and the
//      ghost mirror (window.omw.state.ghostDump, ghosts.lua, OT3-1078) holds a ghost BODY faded to
//      Chameleon 75 ('g<n>=obj/75', OT3-1080: alpha 0.25). Screenshots of both screens (harness-out/s1311/). B then
//      swings at the ghost where A's copy fights: the peer's avatar swing meets it only as another
//      phase ('"X"@0:phase'), A's copy loses no health to B, B's solid X neither, no second fork.
//      B walks up to its own X and talks to it (a real Activate, the dialogue opens), goodbye.
//   3. THE CAVE NPC (Addamasartus, "tanisie verethi", Fight 90: shared, s400's first smuggler). The
//      same as 1 without the cast: A's blow lowers her health on both screens, then B's; both kill
//      her; two avatars in the peer's hit lines; both tallies +1; nothing dropped or forked.
//
// SEAMS: Short Blade 100 and a chitin dagger (armBlade: a weak blade, so every mark outlives a blow
// from each) and +60 health (raisePool) for both:
// this is about hits LANDING and adding up, not the dice (s1312 runs the dice at chargen stats).
// Destruction 100 and a magicka pool for the cast (prepareCast). The blows and the cast are real.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 (and a rebake carrying
// the ghostDump mirror). PASS on the fb7ea79e images (morrowind/openmw-mp:h4a8bd581), one lane, no retry.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { armMelee, focus, leashed, probeOf, swingUntil } from './_realfight.mjs';
import { PEACEFUL, RETAIL, ROOT, SEYDA, STEP, deadOrGoneExpr, peerLines, pickShared, seydaPair, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { barsOf, heldByPeer, raisePool, snapTo, tallyExpr, tallyOf, throughDoor, withEvidence } from './_dayone.mjs';
import { FIRE_BITE, castAt, prepareCast } from './_spell.mjs';
import { goodbye, talkTo } from './_dialogue.mjs';

export const managedPeer = true;
export const serverRules = 'respawnCellKey = ""';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const SHOTS = join(ROOT, 'wasm-build', 'harness-out', 's1311');
const CRAB = 'mudcrab';
const CRAB_AT = { x: -15218, y: -67712, z: 200 }; // Morrowind.esm ref 341046, cell -2,-9 (s401)
const CRAB_LEASH = 900;
const CAVE_MOUTH = { x: -6735, y: -67063, z: 400 }; // exterior -1,-9 (s400)
const NPC = 'tanisie verethi';

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const hpOf = async (c, rec) => { const r = await probeOf(c, rec); return r && !r.dead ? Number(r.hp) : (r && r.dead ? 0 : null); };
// On c's screen the mark is at or below `hp` (or dead): the holder's bars, mirrored (MP_Stats).
const atOrBelow = (rec, hp) => `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return !!r&&(r.dead===true||Number(r.hp)<=${hp + 0.5});})()`;
const below = (rec, hp) => `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return !!r&&(r.dead===true||Number(r.hp)<${hp});})()`;
// Health blows the PEER applied to `rec`, by avatar record (companion.lua's per-hit line).
function peerBlows(ctx, rec) {
  const re = new RegExp(`hit on peer: ${esc(rec)} by (\\S+) ok=true health=([\\d.]+)`);
  const by = new Map();
  for (const l of peerLines(ctx)) {
    const m = re.exec(l);
    if (m && Number(m[2]) > 0) by.set(m[1], (by.get(m[1]) ?? 0) + 1);
  }
  return by;
}
const blowCount = (ctx, rec) => [...peerBlows(ctx, rec).values()].reduce((n, k) => n + k, 0);
// QUICK SWINGS, AND STOP ON THE PEER'S WORD (s1311 on fb7ea79e): the placed crab has 15 health and a
// full-strength iron longsword blow took 10.4 of it. A's screen showed that wound ~0.5 s after the
// peer applied it, so A's loop pressed once more in between; that blow (14.4) killed the crab before
// B swung once ("B's blow ... 5 -> 0 in 0 swings"), and the peer's hit lines named A's avatar only.
// A short hold is a weak blow (attack strength follows the hold, as s166 found), and a fighter stops
// as soon as the peer logs a new blow on the mark: each player's turn costs the mark a few points.
const QUICK_HOLD_MS = 400;
// A WEAK BLADE (s1311 third run on fb7ea79e): the iron longsword's one quick blow still took the crab
// 15 -> 0, so B never could land; quick holds barely lower the damage (15 -> 2, 15 -> 5 in the runs
// before). A chitin dagger (3-4 a blow, Short Blade 100) leaves every mark several blows: A's, B's,
// B's cast, and the kill together.
const BLADE = 'chitin dagger';
async function armBlade(c) {
  await c.cmd('setskill:shortblade:100');
  await armMelee(c, BLADE);
}
const counts = (ctx) => ({
  dropped: srvEvents(ctx, 'combat.dropped').length,
  refused: srvEvents(ctx, 'phase.refused').length,
});

// One fighter swings at `rec` until its health drops on THAT fighter's screen; then the other
// screen must show the same lower health. Returns the new health (0 = it died).
async function oneLands(ctx, label, c, other, rec, getTarget, side) {
  const hp0 = await hpOf(c, rec);
  assert.ok(hp0 !== null && hp0 > 0, `${label}: "${rec}" is not standing on ${c.name}'s screen before its blow`);
  const blows0 = blowCount(ctx, rec);
  const dropped = async () => { if (blowCount(ctx, rec) > blows0) return true; const h = await hpOf(c, rec); return h !== null && h < hp0; };
  const r = await swingUntil(ctx, c, getTarget, dropped, { budgetMs: 120_000, side, holdMs: QUICK_HOLD_MS });
  if (r.done) await c.waitFor(below(rec, hp0), STEP, `${label}: ${c.name}'s screen shows the blow the peer applied to "${rec}"`).catch(() => {});
  const hp1 = await hpOf(c, rec);
  assert.ok(hp1 !== null && hp1 < hp0, `${label}: ${r.swings} real swings by ${c.name} never lowered "${rec}" (${hp0} -> ${hp1}): its hits do not land on the shared body`);
  await other.waitFor(atOrBelow(rec, hp1), STEP, `${label}: ${other.name}'s screen shows "${rec}" at the health ${c.name}'s blow left (${hp1})`);
  ctx.log(`ok: ${label}: ${c.name} took "${rec}" ${hp0} -> ${hp1} in ${r.swings} swings; ${other.name} sees ${await hpOf(other, rec)}`);
  return hp1;
}

// Both swing until it is dead on either screen; then dead (or gone) on both.
async function bothKill(ctx, pair, rec, targetOf) {
  const downOn = (c) => async () => (await c.eval(deadOrGoneExpr(rec))) === true;
  const down = async () => (await downOn(pair[0])()) || (await downOn(pair[1])());
  const res = await Promise.all(pair.map((c, i) => swingUntil(ctx, c, targetOf(c), down, { budgetMs: 180_000, side: i * Math.PI })));
  assert.ok(await down(), `"${rec}" never died from ${res[0].swings + res[1].swings} real swings by two players`);
  for (const c of pair) await c.waitFor(deadOrGoneExpr(rec), STEP, `"${rec}" is dead on ${c.name}'s screen`);
  return res.map((r) => r.swings);
}

// The shared-mark proof (steps 1 and 3): A lands, B lands, (B casts), both kill; the peer applied
// health blows from two avatars; one kill, both tallies; nothing dropped, forked or refused.
async function sharedFight(ctx, a, b, rec, targetOf, { cast = false } = {}) {
  let castLanded = false;
  const c0 = counts(ctx);
  const forks0 = srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === rec).length;
  const kills0 = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === rec).length;
  const tally0 = { a: await tallyOf(a, rec), b: await tallyOf(b, rec) };
  await withEvidence(ctx, [a, b], /combat\.dropped|phase\.fork|phase\.refused|avatar blow|swing found nothing|hit on peer/, async () => {
    let hp = await oneLands(ctx, `${rec}: A's blow`, a, b, rec, targetOf(a), 0);
    if (hp > 0) hp = await oneLands(ctx, `${rec}: B's blow`, b, a, rec, targetOf(b), Math.PI);
    if (cast && hp <= 0) ctx.log(`  (no cast on "${rec}": A's and B's blows killed it first)`);
    if (cast && hp > 0) {
      const t = await targetOf(b)();
      assert.ok(t, `B lost sight of "${rec}" before its cast`);
      await prepareCast(b, ctx, FIRE_BITE, 'destruction');
      const spells0 = peerLines(ctx).filter((l) => l.includes(`CombatSpellHit on peer: spell=${FIRE_BITE}`)).length;
      let landed = false;
      for (let i = 0; i < 4 && !landed; i++) {
        const tt = await targetOf(b)();
        if (!tt) break;
        await castAt(b, ctx, tt);
        landed = peerLines(ctx).filter((l) => l.includes(`CombatSpellHit on peer: spell=${FIRE_BITE}`) && new RegExp(`resolved=${esc(rec)}`, 'i').test(l)).length > spells0;
      }
      assert.ok(landed, `B's ${FIRE_BITE} never reached "${rec}" on the peer (no 'CombatSpellHit on peer ... resolved=${rec}')`);
      castLanded = true;
      const hpS = await hpOf(b, rec);
      ctx.log(`ok: B's ${FIRE_BITE} resolved on "${rec}" on the peer; B sees ${hpS}, A sees ${await hpOf(a, rec)}`);
      // ASKED AGAIN UNTIL IT TAKES (s1311 rerun on fb7ea79e: one stance:weapon right after the cast
      // left B in the spell stance for 10 s, the sword still equipped on the avatar; a stance
      // change asked while the cast animation still plays does not take).
      let drawn = false;
      for (let i = 0; i < 4 && !drawn; i++) {
        await b.cmd('stance:weapon');
        drawn = await b.waitFor('window.omw.state.stance === "weapon"', 8_000, 'B draws the sword again').then(() => true, () => false);
      }
      assert.ok(drawn, `B never drew the sword again after its cast (stance ${await b.eval('window.omw.state.stance')})`);
    }
    const swings = await bothKill(ctx, [a, b], rec, targetOf);
    ctx.log(`"${rec}" died to both: A swung ${swings[0]}, B ${swings[1]}`);
    const blows = peerBlows(ctx, rec);
    ctx.log(`peer health blows on "${rec}" by avatar: ${JSON.stringify(Object.fromEntries(blows))}`);
    assert.ok(blows.size >= 2, `the peer applied health blows on "${rec}" from ${blows.size} avatar(s): both players' hits must land on the one body (${JSON.stringify(Object.fromEntries(blows))})`);
  });
  for (const [c, k] of [[a, 'a'], [b, 'b']]) {
    await c.waitFor(tallyExpr(rec, tally0[k] + 1), STEP, `${c.name}'s own kill tally for "${rec}" went ${tally0[k]} -> ${tally0[k] + 1}`);
  }
  const kills = srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === rec).length;
  assert.equal(kills - kills0, 1, `one shared body, one kill: world.kill for "${rec}" ${kills0} -> ${kills}`);
  const forks = srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === rec).length;
  assert.equal(forks, forks0, `"${rec}" is a shared hostile: a blow on it must never fork (phase.fork ${forks0} -> ${forks})`);
  const c1 = counts(ctx);
  assert.deepEqual(c1, c0, `refusals during the fight on "${rec}": ${JSON.stringify(c0)} -> ${JSON.stringify(c1)} (combat.dropped / phase.refused)`);
  return { cast: castLanded };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(SHOTS, { recursive: true });
  const shot = async (c, name) => { const p = join(SHOTS, name); try { await c.dismissTour(3_000).catch(() => {}); await c.screenshot(p); ctx.log(`screenshot ${p}`); } catch (e) { ctx.log(`screenshot ${name} failed: ${e.message}`); } };
  const [a, b] = await seydaPair(ctx, ['mh-a', 'mh-b']);
  const pair = [a, b];
  for (const c of pair) { await raisePool(c); await focus(c); await armBlade(c); }

  // --- 1. the mudcrab on the shore: shared, hit by both, B's cast, killed together.
  for (const [i, c] of pair.entries()) await snapTo(ctx, c, { x: CRAB_AT.x + 200, y: CRAB_AT.y + i * 120, z: CRAB_AT.z }, { cell: SEYDA, what: 'the shore west of Seyda Neen', within: 600 });
  const crabAlive = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!r&&r.dead!==true&&Math.hypot(r.x-(${CRAB_AT.x}),r.y-(${CRAB_AT.y}))<=${CRAB_LEASH};})()`;
  for (const c of pair) await c.waitFor(crabAlive, 120_000, `${c.name} sees the living placed ${CRAB}`);
  // THE CAST ON WHICHEVER MARK OUTLIVES TWO BLOWS (s1311 rerun on fb7ea79e): the crab has 15 health
  // and a blow takes ~10 even from a quick swing, so A's and B's blows often kill it before B can
  // cast; the smuggler (step 3) has more. Each mark gets the cast if it stands after both blows,
  // and the run must have landed it on at least one.
  const crabFight = await sharedFight(ctx, a, b, CRAB, (c) => leashed(() => probeOf(c, CRAB), CRAB_AT, CRAB_LEASH), { cast: true });
  ctx.log(`ok: 1. the mudcrab took blows from both${crabFight.cast ? ', a cast from B,' : ''} and died to the sum`);

  // --- 2. a private fight beside B: solid NPC for B, A's copy as a ghost, B's swings pass through.
  for (const c of pair) { const bars = await barsOf(c); if (bars && bars.c > 0) await c.cmd(`sethp:${bars.b}`); }
  const X = await pickShared(ctx, pair, PEACEFUL);
  const home = await probeOf(b, X);
  ctx.log(`the private fight's mark: "${X}" at ${Math.round(home.x)},${Math.round(home.y)}`);
  const hpB0 = Number(home.hp);
  await snapTo(ctx, a, { x: home.x + 120, y: home.y, z: home.z + 8 }, { what: `beside "${X}"` });
  const forksX0 = srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === X).length;
  const forked = async () => srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === X).length > forksX0;
  await swingUntil(ctx, a, () => probeOf(a, X), forked, { budgetMs: 90_000 });
  const fork = await waitSrv(ctx, 'phase.fork', (es) => es.filter((e) => String(e.refId).toLowerCase() === X).at(-1), 10_000, `A's blow on "${X}" forked it`);
  ctx.log(`fork ${fork.id}: phase ${fork.phase}, members ${fork.members}`);
  // A draws its copy away from X's spot, so the ghost and B's solid X stand apart.
  // INSIDE X's OWN CELL (s1311 rerun on fb7ea79e): Darvame Hleran stands at -8602 (cell -2,-9); +600 put
  // A at -8002, in -1,-9, and a client's actorProbe lists its OWN cell's actors only, so A's row of
  // its copy read null and B never had a ghost to swing at ("B swung 0 ... A's copy null").
  const awayX = Math.floor((home.x + 600) / 8192) === Math.floor(home.x / 8192) ? 600 : -600;
  const awayY = Math.floor((home.y + 200) / 8192) === Math.floor(home.y / 8192) ? 200 : -200;
  await snapTo(ctx, a, { x: home.x + awayX, y: home.y + awayY, z: home.z + 8 }, { what: 'away from the townsperson\'s spot', within: 500 });
  await ctx.sleep(4_000);
  await withEvidence(ctx, pair, /phase\.fork|phase\.variant|ghost|GhostActor/, async () => {
    await b.waitFor('/g\\d+=obj\\/75/.test(String(window.omw.state.ghostDump||""))', 30_000,
      `B is shown A's copy of "${X}" as a ghost body faded to Chameleon 75 (ghostDump "${await b.eval('String(window.omw.state.ghostDump||"")')}")`);
  });
  assert.equal(await b.eval(standingExpr(X)), true, `B's own "${X}" is not standing while A fights its private copy`);
  const rowB = await probeOf(b, X);
  assert.ok(Math.hypot(rowB.x - home.x, rowB.y - home.y) < 300, `B's solid "${X}" left its spot (${Math.round(rowB.x)},${Math.round(rowB.y)} vs ${Math.round(home.x)},${Math.round(home.y)}): it is moving with A's fight`);
  assert.ok(Number(rowB.hp) >= hpB0, `B's solid "${X}" lost health to A's private fight (${hpB0} -> ${rowB.hp})`);
  ctx.log(`B: ghostDump "${await b.eval('String(window.omw.state.ghostDump||"")')}", own "${X}" solid at its spot, hp ${rowB.hp}`);
  await shot(a, 'A-fights-its-copy.png');
  await shot(b, 'B-solid-npc-and-ghost.png');

  // B swings at the ghost: where A's copy stands (A's own row of X is the copy, A being in its phase).
  const copyHp0 = await hpOf(a, X);
  const phaseLines0 = peerLines(ctx).filter((l) => l.includes(`"${X}"@0:phase`) || l.includes(`\\"${X}\\"@0:phase`)).length;
  const r = await swingUntil(ctx, b, () => probeOf(a, X), async () => false, { budgetMs: 25_000, maxSwings: 6, side: Math.PI });
  await ctx.sleep(2_000);
  const copyHp1 = await hpOf(a, X);
  const phaseLines1 = peerLines(ctx).filter((l) => l.includes(`"${X}"@0:phase`) || l.includes(`\\"${X}\\"@0:phase`)).length;
  ctx.log(`B swung ${r.swings} at the ghost: A's copy ${copyHp0} -> ${copyHp1}; peer swing lines meeting "${X}" only as another phase ${phaseLines0} -> ${phaseLines1}`);
  assert.ok(r.swings > 0, 'B never swung at the ghost (it was never in reach)');
  assert.ok(copyHp1 === null || copyHp0 === null || copyHp1 >= copyHp0, `B's swings at the ghost hurt A's private copy (${copyHp0} -> ${copyHp1})`);
  assert.ok(phaseLines1 > phaseLines0, `the peer never logged B's swing meeting "${X}" as another phase ('"${X}"@0:phase'): B's swing did not pass through the ghost`);
  const forksX = srvEvents(ctx, 'phase.fork').filter((e) => String(e.refId).toLowerCase() === X).length;
  assert.equal(forksX, forksX0 + 1, `B's swings at the ghost forked "${X}" again (phase.fork ${forksX0 + 1} -> ${forksX}): they hit B's solid NPC`);
  assert.ok(Number((await probeOf(b, X)).hp) >= hpB0, `B's solid "${X}" lost health to B's swings at the ghost`);
  // ...and B can still talk to its own, solid, untouched X.
  await b.cmd('stance:none').catch(() => {}); // a drawn sword is not how one walks up to talk
  const talk = await talkTo(ctx, b, X);
  ctx.log(`B talks to its own "${X}": ${JSON.stringify(talk.topics ?? talk.result ?? null).slice(0, 200)}`);
  await goodbye(b);
  await armBlade(b);
  ctx.log('ok: 2. a private fight is a ghost to the bystander, who swings through it and still talks to the solid NPC');

  // --- 3. the cave NPC: shared (Fight 90), hit by both, killed together.
  for (const c of pair) {
    const bars = await barsOf(c);
    if (bars && bars.c > 0) await c.cmd(`sethp:${bars.b}`);
    await snapTo(ctx, c, CAVE_MOUTH, { cell: '-1,-9', what: 'the mouth of Addamasartus' });
    await throughDoor(ctx, c, /^addamasartus$/i, 'Addamasartus');
  }
  for (const c of pair) await heldByPeer(c, 'Addamasartus');
  for (const c of pair) await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 120_000, `${c.name} sees "${NPC}" in the cave`);
  const npcFight = await sharedFight(ctx, a, b, NPC, (c) => () => probeOf(c, NPC), { cast: !crabFight.cast });
  ctx.log(`ok: 3. the smuggler took blows from both${npcFight.cast ? ', a cast from B,' : ''} and died to the sum`);
  assert.ok(crabFight.cast || npcFight.cast, `B's ${FIRE_BITE} never landed: both marks died to the two blows before the cast`);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: shared actors take every player\'s hits on one health bar; a private fight is a ghost to the others');
}
