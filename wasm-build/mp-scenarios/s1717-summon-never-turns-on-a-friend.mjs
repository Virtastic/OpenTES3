// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1717: A SUMMON NEVER TURNS ON ITS SUMMONER'S FRIEND (OT3-1063, finding 525).
//
// Live, twice: a party member's stray blow with an ENCHANTED blade caught the summoner. The blow
// itself was vetoed, but its on-strike enchantment ran the engine's onHit on the sim peer, and the
// summoner's body remembered the friend as its foe for good. Every creature summoned afterwards came
// up fighting the friend, up to 20 minutes later. So the order here is the live one: the stray blow
// first, the summon after it.
//   1. A and B form a party in Seyda Neen and go through one door into the same room. B, with an iron
//      sparksword (Shock Damage on strike), swings at A until the peer says a blow connected.
//   2. A casts Summon Scamp. B stands beside A for 60 s: the scamp holds no Combat package (nobody
//      in the room is anyone's enemy, so any fight of its is against B) and B loses no health.
//   3. B's blows land on the scamp six times, past the 4th that used to turn it on B (finding 018),
//      then B's fireball, an area spell, catches it twice: still no fight, still no health lost.
//   4. The scamp is no pacifist: outside, A stands by the shore mudcrab (it attacks on sight), A
//      and B strike nothing, and A's scamp kills it. B, beside them, still loses nothing to it.
// Not covered here: a duel (its end stops the followers' fight): server/test/playersides.test.ts
// has the rule, and s1718 is free for a run of it.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a real swing aimed at where A stands connects within 40 tries (B's Long Blade is 100);
//   - hitn: and castspellat: find the scamp by its record on B's client (s1334, s1581 do this for
//     placed NPCs, not for a summon);
//   - the nearest load door's room holds nobody hostile (s118, s1482 use the same door);
//   - one scamp outlasts the 15 hp mudcrab; it is summoned again when its 60 s run out.
// RETAIL DATA + the managed sim peer + TEST_HOOKS. Peer image with finding 525. Unrun at commit time.
import assert from 'node:assert/strict';
import { aiProbe } from './_companion.mjs';
import { barsOf, poseOf, toughen } from './_journey.mjs';
import { deadExpr, partyUp, peerLines, probeAll, RETAIL, rowOf, seydaPair, STEP } from './_phase.mjs';
import { armMelee, focus } from './_realfight.mjs';
import { prepareCast, SUMMON_SCAMP } from './_spell.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const LABELS = ['snt-a', 'snt-b'];
const SWORD = 'iron sparksword';
const AREA_SPELL = 'fireball'; // Fire Damage 2-20, area 5, on target
const PARTY_SETTLE_MS = 5_000;
const CRAB = 'mudcrab';
const CRAB_AT = { x: -15218, y: -67712, z: 200 }; // the placed one's home (s401, s622, s651)

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, LABELS);
  const bId = Number(await b.eval('window.omw.state.playerId||0'));
  assert.ok(bId > 0, 'no player id for B');
  for (const c of [a, b]) await toughen(ctx, c, 1);
  await partyUp(ctx, a, [[b, LABELS[1]]]);
  await ctx.sleep(PARTY_SETTLE_MS); // PvpPairs with the party reaches the peer

  const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
  const hp = async (c) => (await barsOf(c))?.c ?? 0;
  const scampRec = async (c) => Object.entries(await probeAll(c)).find(([k, r]) => /scamp/i.test(k) && r && r.dead !== true)?.[0] ?? null;
  const beside = async (c, at, dx) => c.cmd(`snapto:${Math.round(at.x + dx)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
  const tail = (needle) => peerLines(ctx).filter((l) => l.toLowerCase().includes(needle)).slice(-10).join('\n    ') || 'none';

  // --- 1. One room; B's enchanted blade catches A.
  const outside = await cellOf(a);
  for (const c of [a, b]) {
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, `${c.name} went through the door`);
  }
  const inside = await cellOf(a);
  assert.equal(await cellOf(b), inside, 'both are in the same room');
  for (const c of [a, b]) await c.waitFor('window.omw.state.isHolder === "false" && String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the peer holds the room`);
  await armMelee(b, SWORD);
  await focus(b);
  // A's body on the peer is a generated record; nobody else in the room is struck by one.
  const blowsOnA = () => peerLines(ctx).filter((l) => /hit on peer: generated:\S+ by generated:\S+ ok=true/i.test(l)).length;
  const before = blowsOnA();
  for (let n = 0; n < 40 && blowsOnA() - before < 2; n++) {
    const at = await poseOf(a);
    if (n % 5 === 0) await beside(b, at, 70);
    await b.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z + 60)}`);
    await ctx.sleep(300);
    await b.mouseHold(1_200);
    await ctx.sleep(900);
  }
  const caught = blowsOnA() - before;
  assert.ok(caught >= 1, `B's ${SWORD} never connected with A on the peer: nothing was tested\n  peer:\n    ${tail('avatar swing')}`);
  ctx.log(`B's ${SWORD} caught A ${caught} time(s) in "${inside}"`);
  await b.cmd('stance:none');

  // --- the summon, as often as it runs out.
  await prepareCast(a, ctx, SUMMON_SCAMP, 'conjuration');
  let summoned = 0;
  const ensureScamp = async () => {
    const have = await scampRec(a);
    if (have) return have;
    for (let attempt = 0; attempt < 5; attempt++) {
      if (a.mpPool) await a.cmd(`setmp:${a.mpPool}`);
      await a.cmd('stance:spell');
      await a.cmd('press:500');
      for (const until = Date.now() + 12_000; Date.now() < until; await ctx.sleep(500)) {
        const rec = await scampRec(a);
        if (rec) { summoned++; return rec; }
      }
    }
    throw new Error(`A's ${SUMMON_SCAMP} never brought a scamp`);
  };
  let floor = await hp(b);
  /** The scamp fights nobody and B has lost nothing since the last look. */
  const peaceful = async (when) => {
    const rec = await scampRec(a);
    if (rec) {
      const said = await aiProbe(a, rec).catch((e) => `ERR:${e.message}`);
      assert.ok(!/pkg:combat/i.test(said), `A's scamp is fighting ${when}: ${said}\n  peer:\n    ${tail('scamp')}`);
    }
    const now = await hp(b);
    assert.ok(now >= floor - 0.5, `B lost health ${when}: ${floor} -> ${now}\n  peer:\n    ${tail('scamp')}`);
    floor = Math.max(floor, now);
  };

  // --- 2. B beside A for 60 s of a running summon.
  await ensureScamp();
  const spot = await poseOf(a);
  await beside(b, spot, 90);
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
    await ensureScamp();
    await peaceful('while B only stands beside A');
  }
  ctx.log(`60 s beside A's scamp (${summoned} summoned): it never turned on B`);

  // --- 3. B's blows and B's area spell on the scamp itself.
  const scampHits = () => peerLines(ctx).filter((l) => /hit on peer: scamp\S* by generated:/i.test(l)).length;
  const h0 = scampHits();
  for (let n = 1; n <= 6; n++) {
    const rec = await ensureScamp();
    await b.cmd(`hitn:${rec}:1`);
    await ctx.sleep(2_500); // the blow, the peer's verdict, the engage timer (1 s)
    await peaceful(`after B's blow ${n} on it`);
  }
  assert.ok(scampHits() > h0, 'none of B\'s blows reached the scamp on the peer: nothing was tested');
  const spells = () => peerLines(ctx).filter((l) => /CombatSpellHit on peer: .*resolved=scamp/i.test(l)).length;
  const s0 = spells();
  for (let n = 1; n <= 2; n++) {
    const rec = await ensureScamp();
    await b.cmd(`castspellat:${AREA_SPELL}:${rec}`);
    await ctx.sleep(4_000);
    await peaceful(`after B's ${AREA_SPELL} ${n} caught it`);
  }
  assert.ok(spells() > s0, `B's ${AREA_SPELL} never reached the scamp on the peer: nothing was tested\n  peer:\n    ${tail('combatspellhit')}`);
  ctx.log(`B struck the scamp ${scampHits() - h0} time(s) and burned it ${spells() - s0} time(s): it never turned on B`);

  // --- 4. It still fights a creature that attacks its summoner.
  for (const c of [a, b]) {
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(inside)}`, STEP, `${c.name} left the room`);
  }
  await beside(a, CRAB_AT, 150);
  await beside(b, CRAB_AT, 450);
  await a.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(CRAB)})`, 60_000, 'the mudcrab is an active actor on A\'s client');
  const crab = await rowOf(a, CRAB);
  assert.ok(crab && !crab.dead, `no live mudcrab at the shore: ${JSON.stringify(crab)}`);
  const byScamp = () => peerLines(ctx).filter((l) => /hit on peer: mudcrab by scamp/i.test(l)).length;
  const turned = () => peerLines(ctx).filter((l) => /hit on peer: generated:\S+ by scamp/i.test(l)).length;
  const c0 = byScamp();
  assert.equal(turned(), 0, `A's scamp struck a player:\n    ${tail('by scamp')}`);
  let dead = false;
  for (const until = Date.now() + 180_000; !dead && Date.now() < until; await ctx.sleep(1_500)) {
    await ensureScamp();
    dead = await a.eval(deadExpr(CRAB));
  }
  assert.ok(byScamp() > c0, `A's scamp never struck the mudcrab that attacked A\n  peer:\n    ${tail('mudcrab')}`);
  assert.ok(dead, `the mudcrab was not killed (A and B strike nothing; the scamp struck it ${byScamp() - c0} time(s))`);
  assert.equal(turned(), 0, `A's scamp struck a player:\n    ${tail('by scamp')}`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: ${summoned} scamp(s) after B's stray blows: none turned on B, and they killed the mudcrab`);
}
