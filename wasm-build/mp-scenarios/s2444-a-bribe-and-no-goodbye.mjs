// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2444: A BRIBE, AND THE PAGE CLOSED WITH THE WINDOW OPEN (OT3-1063 finding 2668, OT3-3642). One client, about 7 minutes (a guess): A bribes
// Raflod the Braggart in Arrille's Tradehouse with 100 gold, by the box and the keys, and never says goodbye.
//   VERDICT 26681  IT IS ON THE RECORD WHILE THEY STILL TALK: five seconds after the bribe the server's record holds a better standing with him.
//   VERDICT 26682  IT IS KEPT: the browser is killed over the open window; at the next login he likes A better than before the bribe, and no
//                  better than the bribe made him for the moment.
// RED WITHOUT THE MEND: no standing on the record before the goodbye, and the old figure after the login, with the gold gone.
// NOT JUDGED (the run fails): the box took no gold (another button, or three bribes refused), or a line of his ended the talk.
// SEAMS (logged): speech, personality and luck, the gold by mwscript:.
// IMAGES: an engine image with OT3-3642 (C++ and client Lua). RETAIL DATA + managed peer + TEST_HOOKS. Pinned by server/test/s2444plan.test.ts.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { bot, dispositionOf, goldOf, goodbye, talkTo } from './_dialogue.mjs';
import { LONG, hasExpr, joinFresh } from './_journey.mjs';
import { BOOT, RETAIL, standingExpr } from './_phase.mjs';
import { setStat } from './_contract.mjs';
import { recordUntil } from './_systems.mjs';
import { MARK, seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { SHOP, TRAINER as RAFLOD } from './s1240-training-two-players.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export { RAFLOD, SHOP };
/** Where "Bribe 100 Gold" stands: so many below "Admire", which has the focus as the box opens (openmw_persuasion_dialog.layout). */
export const BRIBE_DOWN = 4, PRICE = 100, TRIES = 3;
const MARKED = 2444;

/** (pure) The best standing over the shared one that a record holds with anybody. */
export const standing = (doc) => Math.max(0, ...Object.values(doc?.dispositions ?? {}).map((e) => Number(e?.m ?? 0)));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    26681: 'a bribe is on the record while the talk goes on (finding 2668)',
    26682: 'a bribe is kept when the page goes away without a goodbye (finding 2668)',
  });
  const boot = { ...BOOT, startCell: SHOP };
  await v.play(async () => {
    let a = await ctx.launchClient('bribe', '', boot), before = 0, during = 0;
    await v.need('A in the tradehouse with a sweet tongue and some gold', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'journal synced');
      await a.waitFor(standingExpr(RAFLOD), LONG, `A sees ${RAFLOD}`);
      await a.cmd(`gvar:${MARK}:${MARKED}`);
      await a.waitFor(hasExpr('globalVars', MARK, MARKED), 30_000, 'the character is marked');
      seam(ctx, a, `${PRICE * TRIES} gold by Player->AddItem`);
      const had = await goldOf(a);
      await a.cmd(`mwscript:${RAFLOD}:Player->AddItem gold_001 ${PRICE * TRIES}`);
      for (const until = Date.now() + 30_000; (await goldOf(a)) < had + PRICE * TRIES && Date.now() < until;) await ctx.sleep(500);
      assert.ok((await goldOf(a)) >= had + PRICE * TRIES, 'the gold in the pack');
      for (const [kind, id] of [['skill', 'speechcraft'], ['attribute', 'personality'], ['attribute', 'luck']]) await setStat(ctx, a, kind, id, 100, 'so that the bribe is taken');
      await talkTo(ctx, a, RAFLOD); // a first talk that changes nothing: what is on the record now is from before the bribe
      await goodbye(a);
      const first = await recordUntil(ctx, MARKED, (d) => !!d, 30_000);
      assert.equal(standing(first), 0, 'NOT JUDGED: a better standing on the record before the bribe');
    });
    await v.need('A bribes him, and the talk stays open', async () => {
      await talkTo(ctx, a, RAFLOD);
      before = await dispositionOf(a, RAFLOD);
      const press = async (key, keyCode) => { await a.key({ key, code: key, keyCode }); await ctx.sleep(350); }, gold = await goldOf(a);
      for (let i = 1; i <= TRIES && (await goldOf(a)) === gold; i++) {
        await bot(a, 'persuade');
        await a.eval(`document.getElementById('canvas').focus()`);
        for (let k = 0; k < BRIBE_DOWN; k++) await press('ArrowDown', 40);
        await press('Enter', 13);
        await ctx.sleep(1_500);
      }
      assert.equal(gold - (await goldOf(a)), PRICE, 'NOT JUDGED: the box took no 100 gold');
      during = await dispositionOf(a, RAFLOD);
      assert.ok(during > before, `NOT JUDGED: the bribe changed nothing (${before} -> ${during})`);
      assert.ok(!(await bot(a, 'question')).goodbye, 'NOT JUDGED: a line of his ended the talk');
      ctx.log(`  liking ${before} -> ${during} for the moment, ${PRICE} gold paid`);
    });
    await ctx.sleep(5_000);
    await v.beat([26681], 'the record while they still talk', async () => {
      const m = standing(await recordUntil(ctx, MARKED, (d) => standing(d) > 0, 10_000));
      assert.ok(m > 0, 'nothing of the bribe on the record');
      assert.ok(m <= during - before, `more than the bribe did for the moment: ${m} of ${during - before}`);
    });
    await a.close();
    await ctx.sleep(3_000);
    a = await joinFresh(ctx, 'bribe', boot);
    await v.need('A is back', () => a.waitFor(standingExpr(RAFLOD), LONG, `A sees ${RAFLOD} again`));
    await v.beat([26682], 'the next login', async () => {
      await talkTo(ctx, a, RAFLOD);
      const now = await dispositionOf(a, RAFLOD);
      await goodbye(a);
      ctx.log(`  liking after the login: ${now}`);
      assert.ok(now > before, `he likes A as before (${before} before the bribe, ${now} now), and the gold is gone`);
      assert.ok(now <= during, `he likes A better than the bribe ever made him (${during}, now ${now})`);
    });
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
}
