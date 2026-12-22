// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2045: A PARTY OF TWO, A SUMMON EACH AND A HIRELING AGAINST THE SMUGGLERS OF ADDAMASARTUS (OT3-2436, findings 961 to 963,
// 972, 976, 977). Nobody on the same side loses health to the other.
//   1. Outside the cave, no enemy near: B swings at A, shoots four arrows at A and lets a Cruel Firebloom (fire, 10 feet)
//      burst at the hireling's feet with A beside it. The peer lists A as passed by; the arrows left the quiver and struck
//      nobody of ours; the blast reached the hireling on the peer and A on the server, refused on both. A, the hireling and A's
//      scamp have the health they had.
//   2. Through the door, hireling and summons with them. Against each of the three smugglers both players strike with a
//      sword until it is dead. Over the whole fight the peer says of every blow who struck whom: no blow between
//      two of ours landed. A, B and at least one of the three creatures each wounded a smuggler (else nothing was tested).
//   3. Afterwards the hireling follows A still and fights nobody.
// Before the fixes: the blow met the friend and spared the smuggler behind (961), the blast wounded the hireling (962, 963).
// A line of the verdict stays NOT JUDGED when its blow never came; that is no pass (_verdicts.mjs).
// NOT HERE: the same by a stranger (s2046), a duel (friendlymatrix.test.ts), the summons' own area spells (a scamp has none).
// SEAMS (logged): health and skills by hook, the hiring by follow:, the way to the cave by snapto:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a snap longer than 800 u carries the hireling (s622 does it); there is
// room for five around the cave's mouth; nothing wild attacks there within two minutes (a blow of anything
// else on ours makes step 1's health NOT JUDGED, it is never read as a friend's).
// RETAIL DATA + managed peer + TEST_HOOKS. Engine, peer and server with findings 960 to 978. Unrun.
import assert from 'node:assert/strict';
import { aiProbe } from './_companion.mjs';
import { CAVE } from './_journey.mjs';
import { RETAIL, deadOrGoneExpr, peerLines, rowOf } from './_phase.mjs';
import { armMelee, snapBeside, swingUntil } from './_realfight.mjs';
import { heldByPeer, throughDoor } from './_dayone.mjs';
import { castAt } from './_spell.mjs';
import { BLAST, PETS, actorHp, betweenOurs, blockedSpells, healths, parseHit, partyWithHireling, playerHp, poseOf, readyBow, readySpell, refusedOn, shoot, spellHits,
  summoned, swingAt, unhurt } from './_sides.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
const LABELS = ['pak-a', 'pak-b'];
const SWORD = 'iron longsword';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, {
    961: "a friend's swings and arrows pass a party member by, and the smugglers are struck",
    962: "a friend's area spell hurts nobody of the party's",
    963: 'no blow between two of the same side landed, players, summons and hireling',
  });
  await v.play(async () => {
    const { a, b, rec } = await v.need('the party and the hireling outside the cave', () => partyWithHireling(ctx, LABELS));
    const idOf = async (c) => Number(await c.eval('window.omw.state.playerId||0'));
    const idA = await idOf(a), idB = await idOf(b);
    const ours = (r) => /^generated:/.test(r) || PETS.a.re.test(r) || PETS.b.re.test(r) || r === rec;
    const since = (n) => peerLines(ctx).slice(n);
    const foreign = (n) => since(n).map(parseHit).filter((h) => h && h.ok && ours(h.victim) && !ours(h.by));

    // ------------------------------------------------------------------ 1. nobody but us
    await b.cmd('stance:none');
    await readyBow(ctx, b);
    const scamp = await v.need("A's scamp", () => summoned(ctx, a, PETS.a));
    const calm = { A: playerHp(a), [rec]: actorHp(a, rec), [scamp]: actorHp(a, scamp) };
    const judged = async (n, what, work) => {
      await summoned(ctx, a, PETS.a);
      const mark = peerLines(ctx).length, before = await healths(calm);
      const said = await work(mark);
      const wild = foreign(mark);
      if (wild.length) { v.skip(n, `${what}: ${wild[0].by} struck ${wild[0].victim} meanwhile`); return; }
      unhurt(before, await healths(calm));
      v.ok(n, `${what}: ${said}`);
    };
    const tryIt = async (n, what, work) => { try { await judged(n, what, work); } catch (e) { v.fail(n, `${what}: ${String(e?.message ?? e).split('\n')[0]}`); } };
    const atA = () => poseOf(a);
    await tryIt(961, "B's arrows at A", async (mark) => {
      const at = await atA();
      await b.cmd(`snapto:${Math.round(at.x + 260)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
      await ctx.sleep(1_500);
      const left = await shoot(ctx, b, at, 4);
      assert.ok(left >= 2, `only ${left} arrow(s) left B's quiver: nothing was tested`);
      assert.equal(betweenOurs(since(mark), ours).landed.length, 0, "B's arrow struck one of ours");
      return `${left} loosed, none struck`;
    });
    await armMelee(b, SWORD);
    await tryIt(961, "B's sword at A", async (mark) => {
      const passed = await swingAt(ctx, b, idB, atA, () => rowOf(a, rec));
      assert.equal(betweenOurs(since(mark), ours).landed.length, 0, "B's sword struck one of ours");
      assert.ok(passed >= 1, 'no swing of B had A in its arc on the peer: nothing was tested');
      return `${passed} swing(s) passed A by`;
    });
    await b.cmd('stance:none');
    await readySpell(ctx, b, BLAST, 'destruction');
    await tryIt(962, `B's ${BLAST} at the hireling's feet`, async (mark) => {
      const n0 = blockedSpells(ctx, b.name, idA), onA = () => blockedSpells(ctx, b.name, idA) - n0;
      const h = await rowOf(a, rec);
      await a.cmd(`snapto:${Math.round(h.x + 60)},${Math.round(h.y)},${Math.round(h.z + 8)}`); // A within the 10 feet
      await ctx.sleep(1_500);
      let casts = 0;
      for (; casts < 8 && !(spellHits(since(mark), BLAST, rec).length && onA()); casts++) {
        const [t, me] = [await rowOf(b, rec), await atA()];
        const away = Math.atan2(t.y - me.y, t.x - me.x) + [0, 0.6, -0.6][casts % 3]; // the hireling between B and A
        await b.cmd(`snapto:${Math.round(t.x + Math.cos(away) * 280)},${Math.round(t.y + Math.sin(away) * 280)},${Math.round(t.z + 8)}`);
        await ctx.sleep(1_500);
        await castAt(b, ctx, (await rowOf(b, rec)) ?? t);
        await ctx.sleep(1_500);
      }
      const reached = spellHits(since(mark), BLAST, rec).length, refused = refusedOn(since(mark), rec, idB);
      assert.ok(reached > 0, `none of ${casts} casts reached "${rec}" on the peer: nothing was tested`);
      assert.ok(onA() > 0, 'the blast never touched A on B\'s screen: only the hireling was tested');
      assert.ok(refused >= reached, `${reached} reached "${rec}", ${refused} were refused`);
      return `${reached} of ${casts} reached it, all refused; the server refused ${onA()} on A`;
    });
    await b.cmd('stance:none');

    // ------------------------------------------------------------------ 2. the pack
    await v.need('into the cave, the hireling with them', async () => {
      const at = await atA();
      await b.cmd(`snapto:${Math.round(at.x + 60)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
      await ctx.sleep(1_500);
      await throughDoor(ctx, a, /^addamasartus$/i, CAVE.cell);
      await throughDoor(ctx, b, /^addamasartus$/i, CAVE.cell);
      for (const c of [a, b]) await heldByPeer(c, CAVE.cell);
      await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]`, 60_000, `"${rec}" is in the cave with A`);
    });
    const mark = peerLines(ctx).length;
    const bodies = { a: new Set(), b: new Set() }; // each player's body on the peer, by whose blow came while only that one struck
    let fell = 0;
    for (const foe of CAVE.slavers) {
      const row = await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(foe)}]`, 60_000, foe).then(() => rowOf(a, foe), () => null);
      if (!row || row.dead) { ctx.log(`  "${foe}" is not there to fight`); continue; }
      await Promise.all([summoned(ctx, a, PETS.a), summoned(ctx, b, PETS.b)]);
      const down = async () => (await a.eval(deadOrGoneExpr(foe))) === true;
      const blowsAt = (n) => since(n).map(parseHit).filter((h) => h && h.ok && h.victim === foe && /^generated:/.test(h.by));
      for (const [k, c, side] of [['a', a, 0], ['b', b, Math.PI]]) {
        await armMelee(c, SWORD);
        await snapBeside(ctx, c, (await rowOf(c, foe)) ?? row, side);
        if (bodies[k].size) continue;
        const n0 = peerLines(ctx).length;
        await swingUntil(ctx, c, () => rowOf(c, foe), async () => blowsAt(n0).length > 0 || await down(), { holdMs: 400, budgetMs: 60_000, side });
        for (const h of blowsAt(n0)) bodies[k].add(h.by);
      }
      await Promise.all([[a, 0], [b, Math.PI]].map(([c, side]) => swingUntil(ctx, c, () => rowOf(c, foe), down, { budgetMs: 150_000, side })));
      if (await down()) fell++;
      ctx.log(`  "${foe}": ${await down() ? 'dead' : 'still standing'}`);
    }
    const lines = since(mark), hits = lines.map(parseHit).filter((h) => h && h.ok);
    const onFoes = hits.filter((h) => CAVE.slavers.includes(h.victim) && ours(h.by));
    const by = (re) => onFoes.filter((h) => re.test(h.by)).length;
    const creatures = onFoes.filter((h) => !/^generated:/.test(h.by)).length;
    const { arrived, landed } = betweenOurs(lines, ours);
    ctx.log(`  the fight: ${onFoes.length} blows on smugglers (${by(/^generated:/)} by the players' bodies ${JSON.stringify([...bodies.a, ...bodies.b])}, ${by(PETS.a.re)} by the scamp, ${by(PETS.b.re)} by the skeleton, ${onFoes.filter((h) => h.by === rec).length} by "${rec}"); between ours ${arrived} arrived, ${landed.length} landed; ${fell} smuggler(s) dead`);
    await v.beat([961, 963], 'the fight with the smugglers', async () => {
      assert.ok(fell >= 1, 'no smuggler fell: nothing was tested');
      assert.ok(bodies.a.size && bodies.b.size && [...bodies.a].every((x) => !bodies.b.has(x)), `not both players struck a smuggler (${[...bodies.a]} / ${[...bodies.b]}): nothing was tested`);
      assert.ok(creatures > 0, 'neither summon nor hireling struck a smuggler: nothing was tested');
      assert.equal(landed.length, 0, `${landed.length} blow(s) landed between two of ours: ${landed.slice(0, 4).map((h) => `${h.by} on ${h.victim} ${h.health}`).join('; ')}`);
    });

    // ------------------------------------------------------------------ 3. still friends
    await v.beat([963], 'the hireling after the fight', async () => {
      const row = await rowOf(a, rec);
      if (!row || row.dead) { ctx.log(`  "${rec}" fell in the fight (to a smuggler: no blow of ours landed)`); return; }
      await ctx.sleep(10_000);
      const said = await aiProbe(a, rec);
      assert.ok(/follow/i.test(said), `it follows A no more: ${said}`);
      assert.ok(!/pkg:combat|active=combat/i.test(said), `it still fights somebody, with every smuggler near it dead: ${said}`);
    });
    for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  });
  ctx.log('PASS: s2045');
}
