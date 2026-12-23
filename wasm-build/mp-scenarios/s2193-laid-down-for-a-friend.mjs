// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2193: WHAT YOU LAY ON THE GROUND FOR A FRIEND, THE FRIEND HAS (findings 1527, 1528, 1529). Two players side by side in Seyda Neen.
//   1. A lays down 20 iron arrows, 3 throwing stars (1527: the page deleted ammunition the moment it lay there), 50 gold (1528: the server
//      refused a purse of five or more and noted it against A) and, from high up in the air, a dagger (1529: more than 600 units below A it was
//      told to nobody).
//   2. B sees each pile and picks it up.
//   3. Each thing is with B, once: on both pages, in the server's record of both, and no pile is left on either screen.
// NOT JUDGED instead of a verdict: the drop did nothing (A still has all, nobody refused it); for 1529, A was not high enough.
// SEAMS (logged): give:, more health for A's fall, Player->Drop (the engine's own drop, as out of the inventory window: World::
// dropObjectOnGround, which makes a pile of gold), Player->SetPos for the height, snapto:, takenet: (the hand's own activation), gvar: has the
// record written now.
// RETAIL DATA + managed peer + TEST_HOOKS. Engine with "CL (OT3-2744)" and "CL (OT3-2748)", server with "CL (OT3-2747)". Under three minutes
// after the boot. Unrun at commit. Pinned to the retail master by server/test/s2193plan.test.ts.
import assert from 'node:assert/strict';
import { GOLD, countOf, give, poseOf, toughen } from './_journey.mjs';
import { BOOT, FARGOTH, RETAIL, SEYDA, STEP, srvEvents } from './_phase.mjs';
import { invCount, markAs, nameOf, noiseFor, recordOf } from './_systems.mjs';
import { seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 8 * 60_000;

export const CLAIMS = {
  1527: 'arrows and throwing stars laid down are there for a friend',
  1528: 'a purse laid down is there for a friend, and nothing is noted against the giver',
  1529: 'a thing dropped from a height is there for a friend',
};
export const GOODS = [{ f: 1527, id: 'iron arrow', n: 20 }, { f: 1527, id: 'steel throwing star', n: 3 }, { f: 1528, id: GOLD, n: 50 }, { f: 1529, id: 'iron dagger', n: 1 }];
export const LIFT = 1_000, NEAR = 600; // objects.lua DROP_DETECT_RANGE
const lc = (s) => String(s).toLowerCase();
/** Is `record` (as the page names what lies there) this thing? The engine names a pile of gold by its size. */
export const isIt = (id, record) => (id === GOLD ? /^gold_\d+$/i.test(record) : lc(record) === lc(id));

/** Why nothing can be said about this thing, or null. `depth`: how far below A it appeared (null: the page never said). */
export function untested({ f, id, n, a, pile, refused, depth }) {
  if (!pile && !refused && a.page === a.had + n) return `the drop of ${n} ${id} did nothing`;
  return f === 1529 && depth !== null && depth <= NEAR ? `A was only ${depth} units above it` : null;
}
/** One thing handed over. `had`: before A was given it. `left`: such piles still lying on each screen. */
export function handedOver({ id, n, a, b, pile, refused, left }) {
  assert.equal(refused, 0, `the server took A for a cheat over ${n} ${id}`);
  assert.ok(pile, `B never saw ${n} ${id}: A has ${a.page - a.had} left of them`);
  for (const where of ['page', 'record']) {
    assert.equal(b[where] - b.had, n, `by the ${where} B got ${b[where] - b.had} ${id}, not ${n}`);
    assert.equal(a[where] - a.had, 0, `by the ${where} A still has ${a[where] - a.had} of the ${n} ${id}`);
  }
  assert.deepEqual(left, { a: 0, b: 0 }, `${id} still lies there after B took it`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS), names = { a: nameOf(ctx, 'lay-a'), b: nameOf(ctx, 'lay-b') };
  const lying = async (c, id) => Object.entries(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter(([, r]) => isIt(id, r)).map(([net]) => net);
  const accused = () => ['object.unowned_drop', 'object.unowned_drop_refused'].flatMap((e) => srvEvents(ctx, e, 1e9)).filter((e) => JSON.stringify(e).includes(names.a)).length;
  await v.play(async () => {
    const [a, b] = await v.need('both in Seyda Neen', async () => {
      const two = await Promise.all([ctx.launchClient('lay-a', '', BOOT), ctx.launchClient('lay-b', '', BOOT)]);
      for (const c of two) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the town`);
      return two;
    });
    let mark = 0;
    /** What the server has written of A and B, after now. */
    const records = async () => {
      mark++;
      await Promise.all([markAs(a, 100 + mark), markAs(b, 200 + mark)]);
      return { a: await recordOf(ctx, 100 + mark), b: await recordOf(ctx, 200 + mark) };
    };
    const drop = (id, n) => a.cmd(`mwscript:${FARGOTH.id}:Player->Drop "${id}" ${n}`);
    const seen = GOODS.map((g) => ({ ...g, a: {}, b: {}, before: [], pile: null, refused: 0, depth: null, left: null }));

    await v.need('A has the goods', async () => {
      seam(ctx, a, 'more health for the fall; the goods by give:');
      await toughen(ctx, a, 1); // some 100 health; the fall costs about 50
      for (const s of seen) { s.a.had = await countOf(a, s.id); s.b.had = await countOf(b, s.id); await give(ctx, a, s.id, s.n); }
      await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has heard of them');
      // The control: the server knows A carries all of it, else its refusal would be right.
      let doc = null;
      for (const end = Date.now() + 40_000; Date.now() < end;) { doc = (await records()).a; if (seen.every((s) => invCount(doc, s.id) === s.a.had + s.n)) break; }
      for (const s of seen) assert.equal(invCount(doc, s.id), s.a.had + s.n, `SETUP, not a verdict: ${s.id} in the server's record of A`);
      const at = await poseOf(a);
      await b.cmd(`snapto:${Math.round(at.x + 90)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
      await ctx.sleep(1_500);
    });

    await v.need('A lays them down', async () => {
      for (const s of seen) {
        s.before = [...await lying(a, s.id), ...await lying(b, s.id)];
        const accusedBefore = accused();
        if (s.f === 1529) {
          const { z } = await poseOf(a);
          seam(ctx, a, `${LIFT} units up by Player->SetPos, and falling`);
          await a.cmd(`mwscript:${FARGOTH.id}:Player->SetPos z ${Math.round(z + LIFT)}`);
          const up = await a.waitFor(`(JSON.parse(window.omw.state.pose||"null")||{}).z > ${z + NEAR + 200}`, 5_000, 'A is up there').then(() => true, () => false);
          if (!up) { v.skip(1529, 'A never got up there'); s.gone = true; continue; }
        }
        await drop(s.id, s.n);
        for (const end = Date.now() + 8_000; Date.now() < end && !s.pile;) { s.pile = (await lying(b, s.id)).find((net) => !s.before.includes(net)) ?? null; await ctx.sleep(200); }
        await ctx.sleep(s.pile ? 0 : 1_000);
        s.refused = accused() - accusedBefore;
        const said = a.logMatches(/\[mp\] drop: \d+ x .* appeared \d+ u from us/).map((l) => /drop: \d+ x (.+) appeared (\d+) u/.exec(l)).filter((m) => m && isIt(s.id, m[1])).at(-1);
        s.depth = said ? Number(said[2]) : null;
        ctx.log(`  ${s.n} ${s.id}: pile ${s.pile} on B's screen, ${s.depth ?? '?'} units from A; ${s.refused} notes against A`);
      }
    });

    await v.need('B picks them up', async () => {
      for (const s of seen.filter((x) => x.pile)) await b.cmd(`takenet:${s.pile}`);
      await ctx.sleep(4_000); // a refused take is given back, a second pile has come
      for (const c of [a, b]) await c.waitFor('window.omw.state.outboxDepth === "0"', STEP, `the server has heard ${c.name}`);
      let docs = null;
      const right = (s) => invCount(docs.b, s.id) === s.b.had + s.n && invCount(docs.a, s.id) === s.a.had;
      for (const end = Date.now() + 30_000; Date.now() < end;) { docs = await records(); if (seen.every((s) => !s.pile || right(s))) break; }
      for (const s of seen) {
        for (const [who, c] of [['a', a], ['b', b]]) { s[who].page = await countOf(c, s.id); s[who].record = invCount(docs[who], s.id); }
        const now = async (c) => (await lying(c, s.id)).filter((net) => !s.before.includes(net)).length;
        s.left = { a: await now(a), b: await now(b) };
        ctx.log(`  ${s.id}: A ${JSON.stringify(s.a)}, B ${JSON.stringify(s.b)}, still lying ${JSON.stringify(s.left)}`);
      }
    });

    for (const s of seen.filter((x) => !x.gone)) {
      const why = untested(s);
      if (why) v.skip(s.f, why); else await v.beat([s.f], `${s.n} ${s.id}`, async () => handedOver(s));
    }
    ctx.log(`  the server's other objections: ${JSON.stringify(noiseFor(ctx, Object.values(names)).map((e) => e.event))}`);
    const errs = a.luaErrors().concat(b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
