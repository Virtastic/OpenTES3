// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2497: OUT OF THE HOUSE WITH A SUMMON, WHERE NOBODY IS, AND ITS TIME RUNS OUT (finding 3849). s1482 goes into a room; here one player alone summons a scamp in the Guild of Mages in Balmora and
// walks out into the town (384902: in Caldera), which the simulator does not hold: nobody has been there. The simulator takes a body that moves to a place it has not loaded out of the scene, and the engine ends every
// timed spell of such a body: Shield, Sanctuary and Invisibility with it, while the icons run on. The scamp itself is in the middle of its own move at that moment and is not deleted.
//   384901  WANTED: the scamp stands outside with its conjurer. Held on 28 December without the mend.
//   384902  WANTED: it goes when the spell is over (60 s; at most LATE_MS later). RED WITHOUT THE MEND: nothing holds it any more, and it stays.
//           NOT JUDGED: the town was held already (the simulator says so), the scamp did not come out, or the door led elsewhere.
// SEAMS (logged): the spell is given and its cast is real; the way out is the hook door:enter (mpDoorEnter, the nearest load door), which s1482 takes too.
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. One client at a time, about 3 minutes each. Pinned by server/test/s2497plan.test.ts.
import assert from 'node:assert/strict';
import { srvEvents } from './_phase.mjs';
import { LONG, cellOf } from './_journey.mjs';
import { focus } from './_realfight.mjs';
import { PETS, petOf, summoned } from './_sides.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, players, runParts, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 24 * 60_000;
export const CLAIMS = { 384901: 'a summon walks out of the house with its conjurer into a town where nobody is', 384902: 'and it goes when its spell is over' };
export const ORDER = [384901, 384902], EXTRA = [], NEEDS = {};
export const LIMIT_MS = { 384901: 10 * 60_000, 384902: 10 * 60_000 };
const SAID = [[], ['scamp_summon'], /follow-teleport|authority GRANTED/];
export const LOOKS = { 384901: SAID, 384902: SAID };
/** A house and the town outside it for each part: a town the part before has been in is held for a while. */
export const AT = { 384901: ['Balmora, Guild of Mages', '-3,-2'], 384902: ['Caldera, Guild of Mages', '-2,2'] };
export const SPELL_MS = 60_000, STAYS_MS = 8_000, LATE_MS = 20_000;

/** `held`: the town was loaded before the way out; `came`: ms until the scamp was seen outside, null = never; `stayed`: it was there STAYS_MS later; `spent`: ms of the spell gone when the last look was over.
 *  null = held, or [is it a verdict?, why]. */
export function judge({ held, came, stayed, spent }) {
  if (held) return [false, 'the simulator held the town before the way out: nothing was tested'];
  if (came === null) return spent > SPELL_MS - 5_000 ? [false, 'the spell had run out before the last look'] : [true, `the scamp is not outside with its conjurer, ${Math.round(spent / 1000)} s into a spell of ${SPELL_MS / 1000}`];
  if (!stayed) return spent > SPELL_MS - 5_000 ? null : [true, `the scamp came out after ${Math.round(came / 1000)} s and was gone ${STAYS_MS / 1000} s later`];
  return null;
}

/** `gone`: ms after the cast when it was last seen, null = it still stands SPELL_MS + LATE_MS after the cast. */
export function judgeEnd({ held, came, gone }) {
  if (held) return [false, 'the simulator held the town before the way out: nothing was tested'];
  if (came === null) return [false, 'the scamp did not come out (384901)'];
  return gone === null ? [true, `the scamp still stands there ${LATE_MS / 1000} s after its spell was over`] : null;
}

/** One player in the guild, a scamp, and out of the door with it: when it was cast, whether the town was held, and how long until it was seen outside. */
async function outWithIt(ctx, P, tag, [HOUSE, TOWN]) {
  const granted = () => srvEvents(ctx, 'simpeer.output', 1e9).some((e) => String(e.text ?? '').includes(`actor authority GRANTED for ${TOWN} `));
  const { cs: [a] } = await P.setup('one player in the guild', () => players(ctx, P, tag, HOUSE, 1));
  const { t0, held } = await P.setup('a scamp, and out of the door with it', async () => {
    await focus(a);
    await summoned(ctx, a, PETS.a);
    const at = Date.now(), was = granted();
    await ctx.sleep(2_000);
    seam(ctx, a, 'out by the nearest door (door:enter)');
    await a.cmd('door:enter');
    if (!await until(ctx, async () => { const c = await cellOf(a); return c !== '' && c.toLowerCase() !== HOUSE.toLowerCase(); }, LONG)) throw new Error('A never came out');
    return { t0: at, held: was };
  });
  const out = Date.now(), where = await cellOf(a);
  if (where !== TOWN) throw new Unjudged(`the door led to "${where}", not to ${TOWN}`);
  await ctx.sleep(3_000); // the page's own list has the scamp of the room for a moment longer than the simulator does
  const seen = await until(ctx, () => petOf(a, PETS.a), Math.max(5_000, SPELL_MS - 15_000 - (Date.now() - t0)));
  return { a, t0, held, where, came: seen ? Date.now() - out : null };
}
function verdict(wrong) {
  if (wrong && !wrong[0]) throw new Unjudged(wrong[1]);
  assert.equal(wrong, null, wrong?.[1]);
}

export const PARTS = {
  async 384901(ctx, P) {
    const { a, t0, held, where, came } = await outWithIt(ctx, P, 'out', AT[384901]);
    if (came !== null) await ctx.sleep(STAYS_MS);
    const got = { held, came, stayed: came !== null && !!await petOf(a, PETS.a), spent: Date.now() - t0 };
    ctx.log(`   outside in ${where}: ${JSON.stringify(got)}`);
    verdict(judge(got));
  },
  async 384902(ctx, P) {
    const { a, t0, held, where, came } = await outWithIt(ctx, P, 'end', AT[384902]);
    let gone = null;
    // Two empty looks in a row: one alone may be a list that is being written.
    for (let empty = 0; came !== null && gone === null && Date.now() - t0 < SPELL_MS + LATE_MS; await ctx.sleep(1_000)) {
      empty = await petOf(a, PETS.a) ? 0 : empty + 1;
      if (empty >= 2) gone = Date.now() - t0;
    }
    ctx.log(`   outside in ${where}: ${JSON.stringify({ held, came, gone })}`);
    verdict(judgeEnd({ held, came, gone }));
  },
};

export default async (ctx) => runParts(ctx, '-2,-9', { id: 's2497', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2497_ONLY);
