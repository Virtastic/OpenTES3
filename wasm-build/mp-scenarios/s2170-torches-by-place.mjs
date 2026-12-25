// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2170: PEOPLE LIGHT AND PUT OUT THEIR TORCH BY THE PLACE THEY ARE IN (OT3-2669, mwmp/torchlight.hpp). The sim peer asked once for
// everybody, about the spot outdoors where its own player stands: no torch in a dark mine by day, torches in bright houses at night.
//   VERDICT 1  THE DARK MINE BY DAY: each of the three guards of Caldera Mine holds the torch from the pack.
//   VERDICT 2  THE HOUSE AT NIGHT: Sottilde, in the South Wall Cornerclub in Balmora, has a torch in the pack and does not hold it.
// Read on A's page with HasItemEquipped: a copy never lights a torch itself (actors.cpp updateEquippedLight, `mirrored`), so what it
// holds is what the peer said.
// WITHOUT THE CHANGE 1 fails. 2 fails too if it is dry where the peer's player stands: rain there put out every torch, so a PASS of 2
// alone proves little; 1 shows in the same run that a held torch does reach the page.
// NOT A FAULT: a guard in a fight holds the shield. The log then says what the left hand has.
// THE CLOCK: the world's own (a rest would move only A's). A new world starts at 09:00, and 1.5 hours pass in a minute: the mine
// before 17:30, then the wait for 20:30. The wrong hour is NOT JUDGED (a slow boot): play it again.
// SEAMS (logged): the start in the mine, PositionCell between the guards and to Balmora.
// IMAGES: a peer image with 5a0abba91; the engine needs only its test hooks. Retail data, managed peer, one client, about 8 minutes.
// Pinned to the retail master by server/test/s2170plan.test.ts. Unrun at commit.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { mwRead } from './_mwread.mjs';
import { jump } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv; // _mwread.mjs: its scratch global is a story global only with the tables
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[time]\nscale = 90\n`;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 13 * 60_000;
export const MINE = { cell: 'Caldera Mine', who: 'hlaalu guard', light: 'torch_infinite_time', shield: 'bonemold_tshield_hlaaluguard',
  posts: [[2260, 5047, 82], [4476, 2780, 125], [4651, 6227, 125]] };
export const HOUSE = { cell: 'Balmora, South Wall Cornerclub', who: 'sottilde', light: 'torch', at: { x: 257, y: 265, z: 349 } };
const DAY = [7, 17.5], NIGHT = [20.5, 29]; // 29 = 05:00

/** `hour` inside [from, to), `to` past midnight allowed. */
export const within = (hour, [from, to]) => (hour >= from && hour < to) || (hour + 24 >= from && hour + 24 < to);
const hourOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').gameHour);
const holds = async (ctx, c, who, item) => (await mwRead(ctx, c, who, `HasItemEquipped "${item}"`)) === 1;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, {
    1: 'the guards of a dark mine hold their torch by day',
    2: 'nobody holds a torch in a bright house at night',
  });
  await v.play(async () => {
    const a = await v.need('A in the mine', async () => {
      const c = await ctx.launchClient('torch', '', { ...BOOT, startCell: MINE.cell });
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
      await c.waitFor(standingExpr(MINE.who), 180_000, `A sees a ${MINE.who}`);
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, 'the people of the mine are the peer\'s');
      return c;
    });

    const start = await hourOf(a);
    if (!within(start, DAY)) v.skip(1, `it is ${start.toFixed(1)} h, not day`);
    else await v.beat([1], 'the three guards', async () => {
      const dark = [];
      for (const [i, [x, y, z]] of MINE.posts.entries()) {
        await jump(ctx, a, MINE.who, MINE.cell, { x: x + 60, y, z: z + 8 }, `to guard ${i + 1}`);
        await ctx.sleep(8_000); // the peer decides once a second and says a change
        let ok = await holds(ctx, a, MINE.who, MINE.light);
        if (!ok) ok = await holds(ctx, a, MINE.who, MINE.light);
        ctx.log(`  guard ${i + 1}: ${ok ? 'holds the torch' : `no torch; the shield: ${await holds(ctx, a, MINE.who, MINE.shield)}`} (${(await hourOf(a)).toFixed(1)} h)`);
        if (!ok) dark.push(i + 1);
      }
      assert.deepEqual(dark, [], `guards of ${MINE.cell} without their torch`);
    });

    await v.need('to Balmora', () => jump(ctx, a, MINE.who, HOUSE.cell, HOUSE.at, 'the way to Balmora is not played'));
    await a.waitFor(standingExpr(HOUSE.who), 120_000, `A sees ${HOUSE.who}`);
    for (const end = Date.now() + 6 * 60_000; !within(await hourOf(a), NIGHT) && Date.now() < end;) await ctx.sleep(2_000);
    const night = await hourOf(a);
    if (!within(night, NIGHT)) { v.skip(2, `it is ${night.toFixed(1)} h, not night`); return; }
    await ctx.sleep(10_000);
    if (await mwRead(ctx, a, HOUSE.who, `GetItemCount "${HOUSE.light}"`) < 1) { v.skip(2, `${HOUSE.who} has no ${HOUSE.light} here`); return; }
    await v.beat([2], 'the house', async () => {
      for (let i = 0; i < 2; i++) assert.ok(!(await holds(ctx, a, HOUSE.who, HOUSE.light)), `${HOUSE.who} holds a torch in ${HOUSE.cell} at ${night.toFixed(1)} h`);
    });
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().slice(0, 5).join('\n'));
  });
}
