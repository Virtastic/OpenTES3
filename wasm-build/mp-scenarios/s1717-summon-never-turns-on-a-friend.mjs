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
//      sparksword (Shock Damage on strike), swings at A. Finding 961: the swing passes A by (the peer
//      lists A's body as `spared`), so no blow meets A and A loses nothing.
//   2. A casts Summon Scamp. B stands beside A for 60 s: the scamp holds no Combat package (nobody
//      in the room is anyone's enemy, so any fight of its is against B) and B loses no health.
//   3. B's blows reach the scamp six times (relayed: a real swing passes it by as well), then B casts
//      Fire Bite at it with the key, until two casts reached the peer. Findings 962, 963: each is
//      withheld and the peer says so, the scamp's health does not move, it never turns on B.
//   4. The scamp is no pacifist: outside, A stands by the shore mudcrab (it attacks on sight), A
//      and B strike nothing, and A's scamp kills it. B, beside them, still loses nothing to it.
//      This part runs whatever step 3 found; the run fails at the end with all of it.
// Its first run (0bc4bf81a, 2026-12-22) held 1, 2 and the blows of 3, then "nothing was tested": the
// castspellat: hook parked the spell on the scamp with no key pressed, so no CombatCast was sent
// and the server dropped both hits ("spell hit with no cast"). The cast is a real one now.
// Not covered here: a duel (its end stops the followers' fight): server/test/playersides.test.ts
// has the rule, and s1718 is free for a run of it; an area spell (friendlymatrix.test.ts).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - B, between A and the room's nearest other body, swings at A within reach at least once in 20
//     tries (the peer's `spared` names a body only within 400 u and in the arc);
//   - B's touch spell, cast from the scamp's far side, finds the scamp on B's screen (s59, s1311 do it
//     at a crab); the scamp may step to A between the read and the cast, so 12 casts are tried;
//   - the nearest load door's room holds nobody hostile (s118, s1482 use the same door);
//   - one scamp outlasts the 15 hp mudcrab; it is summoned again when its 60 s run out.
// RETAIL DATA + the managed sim peer + TEST_HOOKS. Peer image with findings 525, 961 to 964. The version
// for those findings is unrun at commit time.
import assert from 'node:assert/strict';
import { aiProbe } from './_companion.mjs';
import { barsOf, poseOf, toughen } from './_journey.mjs';
import { deadExpr, partyUp, peerLines, probeAll, RETAIL, rowOf, seydaPair, srvEvents, STEP } from './_phase.mjs';
import { armMelee, focus } from './_realfight.mjs';
import { castAt, FIRE_BITE, prepareCast, SUMMON_SCAMP } from './_spell.mjs';
import { findings } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const LABELS = ['snt-a', 'snt-b'];
const SWORD = 'iron sparksword';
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

  // --- 1. One room; B's enchanted blade is swung at A and passes A by.
  const found = findings(ctx);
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
  const passedBy = () => peerLines(ctx).filter((l) => new RegExp(`avatar swing found nothing:.*generated:\\S+@-?\\d+:spared.* by=#${bId}\\b`, 'i').test(l)).length;
  const blows0 = blowsOnA(), passed0 = passedBy(), hpA0 = await hp(a);
  for (let n = 0; n < 20 && passedBy() - passed0 < 2 && blowsOnA() === blows0; n++) {
    const at = await poseOf(a);
    if (n % 5 === 0) {
      // Between A and the nearest other body: a swing that passes A by goes to whoever stands behind A,
      // and a townsperson struck there is a crime of its own.
      const other = Object.values(await probeAll(a)).filter((r) => r && r.dead !== true)
        .map((r) => ({ dx: r.x - at.x, dy: r.y - at.y, d: Math.hypot(r.x - at.x, r.y - at.y) })).sort((p, q) => p.d - q.d)[0];
      const u = other && other.d > 1 && other.d < 600 ? { x: other.dx / other.d, y: other.dy / other.d } : { x: 1, y: 0 };
      await b.cmd(`snapto:${Math.round(at.x + u.x * 70)},${Math.round(at.y + u.y * 70)},${Math.round(at.z + 8)}`);
      await ctx.sleep(1_000);
    }
    await b.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z + 60)}`);
    await ctx.sleep(300);
    await b.mouseHold(1_200);
    await ctx.sleep(900);
  }
  const passed = passedBy() - passed0;
  assert.equal(blowsOnA(), blows0, `B's ${SWORD} met A on the peer: a friend's body takes no swing (finding 961)\n  peer:\n    ${tail('hit on peer')}`);
  assert.ok(passed >= 1, `no swing of B ever had A in its arc on the peer: nothing was tested\n  peer:\n    ${tail('avatar swing')}`);
  if ((await hp(a)) < hpA0 - 0.5) found.add(`A lost health to B's ${SWORD}: ${hpA0} -> ${await hp(a)}`);
  ctx.log(`B's ${SWORD} passed A by ${passed} time(s) in "${inside}"`);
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

  // --- 3. B's blows and B's spell on the scamp itself: they reach the peer, and are withheld there.
  const lines = (re) => peerLines(ctx).filter((l) => re.test(l));
  const REACHED = /combathit on peer: .*resolved=scamp\S* hp=/i, SPARED = /companion scamp\S* spared a hit from generated:/i;
  const CAST = new RegExp(`combatspellhit on peer: spell=${FIRE_BITE} .*resolved=scamp\\S* hp=`, 'i');
  // finding 962's own line for the first three, forkrule's (finding 525) from the 4th on
  const WITHHELD = new RegExp(`scamp\\S*: (?:firedamage of ${FIRE_BITE}|spell) from player ${bId}(?:\\.0)? withheld`, 'i');
  /** The scamp's health on the peer as each blow and spell found it: the same each time, or one landed. */
  const healths = (from) => peerLines(ctx).slice(from).map((l) => /(?:combathit|combatspellhit) on peer: .*resolved=scamp\S* hp=(-?[\d.]+)/i.exec(l)).filter(Boolean).map((m) => Number(m[1]));
  try {
    const from = peerLines(ctx).length, s0 = lines(SPARED).length, r0 = lines(REACHED).length;
    for (let n = 1; n <= 6; n++) {
      const rec = await ensureScamp();
      await b.cmd(`hitn:${rec}:1`);
      await ctx.sleep(2_500); // the blow, the peer's verdict, the engage timer (1 s)
      await peaceful(`after B's blow ${n} on it`);
    }
    const reached = lines(REACHED).length - r0, spared = lines(SPARED).length - s0;
    assert.ok(reached > 0, 'none of B\'s blows reached the scamp on the peer: nothing was tested');
    if (spared < reached) found.add(`only ${spared} of B's ${reached} blows on A's scamp were withheld (finding 963)\n    ${tail('scamp')}`);

    // B's own cast, by the key, from the scamp's far side (A's body never between them).
    await prepareCast(b, ctx, FIRE_BITE, 'destruction');
    const c0 = lines(CAST).length, w0 = lines(WITHHELD).length;
    let casts = 0;
    for (; casts < 12 && lines(CAST).length - c0 < 2; casts++) {
      const rec = await ensureScamp();
      const [row, me] = [await rowOf(b, rec), await poseOf(a)];
      if (!row) { await ctx.sleep(1_500); continue; }
      const side = Math.atan2(row.y - me.y, row.x - me.x) + [0, 1, -1][casts % 3]; // a wall may stand on one side
      await b.cmd(`snapto:${Math.round(row.x + Math.cos(side) * 70)},${Math.round(row.y + Math.sin(side) * 70)},${Math.round(row.z + 8)}`);
      await ctx.sleep(1_500);
      await castAt(b, ctx, (await rowOf(b, rec)) ?? row);
      await ctx.sleep(1_500);
      await peaceful(`after B's ${FIRE_BITE} ${casts + 1}`);
    }
    const landed = lines(CAST).length - c0, withheld = lines(WITHHELD).length - w0;
    const why = srvEvents(ctx, 'combat.dropped').slice(-3).map((e) => `${e.name}: ${e.why}`).join('; ') || 'none';
    assert.ok(landed > 0, `none of B's ${casts} real ${FIRE_BITE} casts reached the scamp on the peer: nothing was tested (server drops: ${why})\n  peer:\n    ${tail('combatspellhit')}`);
    if (withheld < landed) found.add(`only ${withheld} of B's ${landed} ${FIRE_BITE} hits on A's scamp were withheld (finding 962)\n    ${tail('scamp')}`);
    const hps = healths(from);
    if (new Set(hps).size > 1) found.add(`A's scamp lost health to B: ${hps.join(', ')}`);
    ctx.log(`B's ${reached} blow(s) and ${landed} of ${casts} cast(s) reached the scamp: ${spared} and ${withheld} withheld, health ${[...new Set(hps)].join(', ')}; it never turned on B`);
  } catch (e) { found.add(`step 3: ${e.message}`); }
  await b.cmd('stance:none');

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
  found.check('a friend\'s blows and spells on a summon');
  ctx.log(`PASS: ${summoned} scamp(s) after B's blows and casts: none turned on B, and they killed the mudcrab`);
}
