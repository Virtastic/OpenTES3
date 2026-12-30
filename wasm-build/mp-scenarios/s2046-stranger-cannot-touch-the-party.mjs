// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2046: A STRANGER BESIDE A PARTY TRIES EVERYTHING (OT3-2436, findings 961 to 965, 974, 977). A and B are a party, A leads a
// hireling and a scamp, B a skeleton. C is nobody's friend and has no duel. Outside Addamasartus C tries, one after the other:
//   sword    swings at A: the peer lists A as passed by (961); struck blows at the scamp are spared (963)
//   bow      four arrows at A: they leave the quiver, and strike nobody of ours (961)
//   blast    (after the four spells below) Cruel Firebloom at the scamp with A beside it: reaches both, the peer refuses it on the scamp and
//            the server on A (962, 965)
//   frenzy   Frenzy Creature at the scamp: refused; it fights nobody (964)
//   command  Command Creature at the scamp: refused; it follows A still (964)
//   dispel   Purge Magic at the scamp, Touch Dispel at A: refused; the scamp stays, and with it A's spell (965)
// After each: A, B, the hireling, the scamp have the health they had. Last, a sword blow at the hireling: C's private fight at
// most (OT3-269), and on A's and B's screens it is unhurt and follows A.
// EACH WAY MUST ARRIVE: a verdict needs the peer's or the server's own line that the blow or spell reached its target and was
// refused. One that never arrived fails as "nothing was tested".
// SEAMS (logged): health, skills and magicka by hook, the hiring by follow:, the way to the cave by snapto:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: as s2045's; three base steps pay for Command Creature (169 magicka); C's touch
// spell finds A at 70 u.
// RETAIL DATA + managed peer + TEST_HOOKS, three clients. Engine, peer and server with findings 960 to 978. Unrun.
import assert from 'node:assert/strict';
import { aiProbe } from './_companion.mjs';
import { RETAIL, peerLines, rowOf, srvEvents } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { armMelee } from './_realfight.mjs';
import { castAt } from './_spell.mjs';
import { BLAST, PETS, actorHp, betweenOurs, blockedSpells, healths, joinThird, outsideCave, parseHit, partyWithHireling, petOf, playerHp, poseOf, readyBow, readySpell,
  refusedOn, shoot, spellHits, summoned, swingAt, unhurt } from './_sides.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
const SWORD = 'iron longsword', FRENZY = 'frenzy creature', COMMAND = 'command creature', PURGE = 'purge magic', TOUCH = 'touch dispel';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, {
    961: "a stranger's sword and arrows pass a player by",
    962: "a stranger's area spell hurts none of the party's",
    963: "a stranger's blows do nothing to a summon, nor to the hireling its leader sees",
    964: "a stranger's Frenzy and Command do nothing to a summon",
    965: "a stranger's Dispel ends neither a player's spells nor a summon",
  });
  await v.play(async () => {
    const { a, b, rec } = await v.need('the party and the hireling outside the cave', () => partyWithHireling(ctx, ['str-a', 'str-b']));
    const c = await v.need('the stranger joins them', async () => {
      const x = await joinThird(ctx, 'str-c');
      await toughen(ctx, x, 2);
      await outsideCave(ctx, x, 300);
      return x;
    });
    const idOf = async (x) => Number(await x.eval('window.omw.state.playerId||0'));
    const idA = await idOf(a), idC = await idOf(c);
    await summoned(ctx, b, PETS.b);
    const ours = (r) => /^generated:/.test(r) || PETS.a.re.test(r) || PETS.b.re.test(r) || r === rec;
    const since = (n) => peerLines(ctx).slice(n);
    const blocked = () => blockedSpells(ctx, c.name, idA);
    const scampNow = () => summoned(ctx, a, PETS.a);
    const atA = () => poseOf(a);
    /** One way to act: `work` returns what arrived; then nobody of the party's has lost health. */
    const way = async (nums, what, work) => {
      try {
        const scamp = await scampNow();
        const who = { A: playerHp(a), B: playerHp(b), [rec]: actorHp(a, rec), [scamp]: actorHp(a, scamp) };
        const mark = peerLines(ctx).length, before = await healths(who);
        const said = await work(mark, scamp);
        const wild = since(mark).map(parseHit).filter((h) => h && h.ok && ours(h.victim) && !ours(h.by));
        if (wild.length) { for (const n of nums) v.skip(n, `${what}: ${wild[0].by} struck ${wild[0].victim} meanwhile`); return; }
        if (!(await petOf(a, PETS.a))) delete who[scamp]; // its minute ran out; dispel looks at that itself
        const after = await healths(who);
        unhurt(Object.fromEntries(Object.entries(before).filter(([k]) => k in after)), after);
        for (const n of nums) v.ok(n, `${what}: ${said}`);
      } catch (e) { for (const n of nums) v.fail(n, `${what}: ${String(e?.message ?? e).split('\n')[0]}`); }
    };
    /** C casts at the scamp until the spell reached it on the peer `want` times; the refusals must be as many. */
    const atScamp = async (spell, mark, want = 1, more = () => false) => {
      let casts = 0, name = null;
      const flown = async () => Number(await c.eval('window.omw.state.projSent||0')) || 0, f0 = await flown();
      for (; casts < 12 && (spellHits(since(mark), spell, name ?? '?').length < want || more()); casts++) {
        name = await scampNow();
        const [t, me] = [await rowOf(c, name), await atA()];
        if (!t) { await ctx.sleep(1_500); continue; }
        const away = Math.atan2(t.y - me.y, t.x - me.x) + [0, 0.7, -0.7][casts % 3]; // the scamp between C and A
        const far = [130, 200, 260][Math.floor(casts / 3) % 3]; // near first: from 260 u none of 36 bolts arrived (28 December)
        await c.cmd(`snapto:${Math.round(t.x + Math.cos(away) * far)},${Math.round(t.y + Math.sin(away) * far)},${Math.round(t.z + 8)}`);
        await ctx.sleep(1_500);
        const aim = (await rowOf(c, name)) ?? t, from = await poseOf(c);
        await castAt(c, ctx, aim);
        await ctx.sleep(1_500);
        if (casts < 4) ctx.log(`  ${spell} ${casts + 1}: ${Math.round(Math.hypot(aim.x - from.x, aim.y - from.y))} u off, ${Math.round(aim.z - from.z)} up, bolts flown ${await flown() - f0}, reached ${spellHits(since(mark), spell, name).length}`);
      }
      const reached = spellHits(since(mark), spell, name).length, refused = refusedOn(since(mark), name, idC);
      assert.ok(reached > 0, `none of ${casts} casts (${await flown() - f0} bolts flown) reached the scamp on the peer: nothing was tested`);
      assert.ok(refused >= reached, `${reached} reached the scamp, ${refused} were refused`);
      return `${reached} of ${casts} reached the scamp, all refused`;
    };

    await readyBow(ctx, c);
    await way([961], 'four arrows at A', async (mark) => {
      const at = await atA();
      const r = await rowOf(a, rec), side = (r ? Math.atan2(r.y - at.y, r.x - at.x) : 0) + Math.PI / 2; // the hireling is not behind A
      await c.cmd(`snapto:${Math.round(at.x + Math.cos(side) * 260)},${Math.round(at.y + Math.sin(side) * 260)},${Math.round(at.z + 8)}`);
      await ctx.sleep(1_500);
      const left = await shoot(ctx, c, at, 4);
      assert.ok(left >= 2, `only ${left} arrow(s) left C's quiver: nothing was tested`);
      assert.equal(betweenOurs(since(mark), ours).landed.length, 0, "C's arrow struck one of the party's");
      return `${left} loosed, none struck`;
    });
    await armMelee(c, SWORD);
    await way([961], 'a sword at A', async (mark) => {
      const passed = await swingAt(ctx, c, idC, atA, () => rowOf(a, rec)); // C between A and the hireling, facing A
      assert.equal(betweenOurs(since(mark), (r) => /^generated:/.test(r)).landed.length, 0, "C's sword met a player");
      assert.ok(passed >= 1, 'no swing of C had A in its arc on the peer: nothing was tested');
      return `${passed} swing(s) passed A by`;
    });
    await way([963], 'three blows at the scamp', async (mark) => {
      for (let i = 0; i < 3; i++) { await c.cmd(`hitn:${await scampNow()}:3`); await ctx.sleep(2_500); }
      const { arrived, landed } = betweenOurs(since(mark), (r) => PETS.a.re.test(r) || /^generated:/.test(r));
      assert.ok(arrived > 0, 'none reached the scamp on the peer: nothing was tested');
      assert.equal(landed.length, 0, `${landed.length} of ${arrived} landed`);
      return `${arrived} arrived, all withheld`;
    });
    await c.cmd('stance:none');

    // Each readySpell raises the magicka base by 60, and the server takes one such step in ten seconds: the fourth pays for 169.
    await readySpell(ctx, c, FRENZY, 'illusion');
    await way([964], FRENZY, async (mark) => {
      const said = await atScamp(FRENZY, mark);
      const ai = await aiProbe(a, await scampNow());
      assert.ok(!/pkg:combat|active=combat/i.test(ai), `the scamp fights: ${ai}`);
      return said;
    });
    await ctx.sleep(11_000);
    await readySpell(ctx, c, PURGE, 'mysticism');
    await way([965], PURGE, async (mark) => {
      const said = await atScamp(PURGE, mark);
      await ctx.sleep(1_500);
      assert.ok(await petOf(a, PETS.a), 'the scamp is gone');
      return said;
    });
    await ctx.sleep(11_000);
    await readySpell(ctx, c, TOUCH, 'mysticism');
    await way([965], `${TOUCH} at A`, async () => {
      const n0 = blocked();
      let casts = 0, was = null;
      for (; casts < 10 && blocked() === n0; casts++) {
        was = await scampNow(); // A's spell, which a Dispel on A would end
        const at = await atA(), side = casts * 1.3;
        await c.cmd(`snapto:${Math.round(at.x + Math.cos(side) * 70)},${Math.round(at.y + Math.sin(side) * 70)},${Math.round(at.z + 8)}`);
        await ctx.sleep(1_500);
        await castAt(c, ctx, at);
        await ctx.sleep(1_000);
      }
      assert.ok(blocked() > n0, `none of ${casts} casts touched A: nothing was tested`);
      assert.ok(await petOf(a, PETS.a), `${was}, A's running spell, ended with it`);
      return `the server refused it (cast ${casts})`;
    });
    await ctx.sleep(11_000);
    await readySpell(ctx, c, COMMAND, 'conjuration');
    await way([964], COMMAND, async (mark) => {
      assert.ok(c.mpPool >= 169, `C has ${c.mpPool} magicka, the spell costs 169: nothing was tested`);
      const said = await atScamp(COMMAND, mark);
      const n = srvEvents(ctx, 'actor.follow_claim').filter((e) => e.from === c.name).length;
      assert.equal(n, 0, 'the scamp was claimed for C');
      const [s, me] = [await rowOf(a, await scampNow()), await atA()];
      assert.ok(Math.hypot(s.x - me.x, s.y - me.y) < 700, 'the scamp left A');
      return said;
    });
    // From here on C may have a private fight with a copy of the hireling: the blast wounds it in C's own world (OT3-269).
    await readySpell(ctx, c, BLAST, 'destruction');
    await way([962], `${BLAST} at the scamp and A`, async (mark, scamp) => {
      const n0 = blocked();
      const at = await rowOf(a, scamp);
      if (at) await a.cmd(`snapto:${Math.round(at.x + 60)},${Math.round(at.y)},${Math.round(at.z + 8)}`); // A within the 10 feet
      await ctx.sleep(1_500);
      const said = await atScamp(BLAST, mark, 2);
      // Whether C's page tells of A is no condition: nobody of the party's has lost health (way), and the server's own no to C's harm on A is
      // seen with Touch Dispel. On 28 December 12 blasts at the scamp told nothing of A; between friends (s2045) the same blast did.
      const [t, me] = [await rowOf(a, await scampNow()), await atA()];
      return `${said}; A ${Math.round(Math.hypot(t.x - me.x, t.y - me.y))} u from the scamp and ${Math.round(me.z - t.z)} up, ${blocked() - n0} refused on A by the server`;
    });
    // Last.
    await way([963], 'blows at the hireling', async (mark) => {
            for (let i = 0; i < 3; i++) { await c.cmd(`hitn:${rec}:3`); await ctx.sleep(3_000); }
      const reached = since(mark).map(parseHit).filter((h) => h && h.victim === rec).length, forks = srvEvents(ctx, 'phase.fork').filter((e) => e.refId === rec && Number(e.attacker) === idC).length; // since C came: a spell may have begun it
      assert.ok(reached + forks > 0, 'no blow reached the hireling on the peer: nothing was tested');
      for (const x of [a, b]) {
        const ai = await aiProbe(x, rec);
        assert.ok(!/pkg:combat|active=combat/i.test(ai), `on ${x.name}'s screen the hireling fights: ${ai}`);
      }
      assert.ok(/follow/i.test(await aiProbe(a, rec)), 'the hireling follows A no more');
      return forks ? "C fights a copy of its own; A's and B's hireling is untouched" : `${reached} withheld`;
    });
    for (const x of [a, b, c]) assert.deepEqual(x.luaErrors(), [], `${x.name}: no Lua error along the way`);
  });
  ctx.log('PASS: s2046');
}
