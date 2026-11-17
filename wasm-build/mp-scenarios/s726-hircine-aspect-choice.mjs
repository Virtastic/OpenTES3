// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s726: HIRCINE'S HUNT, THE ASPECT AND THE PRIZE, PER CHARACTER. Ticket OT3-646 (Bloodmoon beat 5).
// Bloodmoon.esm, in "Solstheim, Mortrag Glacier: Huntsman's Hall": with BM_WildHunt 82 (Karstaag
// dead) the disabled bm_hircine2's own script (hircine2Script) waits for the player within 512 u,
// enables Hircine, writes 85 and puts up a three-button MessageBox (Strength / Speed / Guile); the
// button writes 87 / 88 / 89, Hircine disables himself and ENABLES one aspect: bm_hircine_straspect
// (carries bm_amulstr1), bm_hircine_spdaspect (bm_amulspd1) or bm_hircine_huntaspect
// (bm_hunterspear_unique), each with key_hircine3. The aspect's death writes 92 / 93 / 94; the gate
// bm_mazegate_03 (mazegate3Script) lets a holder of key_hircine3 through at >= 92: PositionCell out
// to "Solstheim, Mortrag Glacier", bm_ex_iceberg_collapsed enabled, BM_WildHunt 100. A private hunt:
// one character's aspect, kill and prize must not exist for another.
//
// What it proves (A and B in the hall; Karstaag taken out of both worlds with setenabled: so his
// giantScript cannot write 80 over 82 or kill the bystander; A at 82: SEAMS for the maze beats):
//   1. A walks up to Hircine's place: A's box comes up with three buttons; B, beside A with no quest,
//      gets no box and no journal entry.
//   2. A presses button 0 (Strength) by its click: 87; the Strength aspect stands for A and is not on
//      B's screen.
//   3. A kills it with real blows (hitn:): 92; A loots bm_amulstr1 and key_hircine3 from its body
//      (loot:); B's pack and journal do not move.
//   4. A activates the gate: A is outside in the Mortrag Glacier with BM_WildHunt 100; the server holds
//      A's `enabled` fact on the collapsed iceberg and B holds none.
//   5. The stored records agree and survive A's relog.
//   6. B plays the same beat choosing Speed (button 1): 88, its own aspect (the Speed one) for B
//      only, 93, bm_amulspd1, the gate, 100: a different prize, the same mechanism.
// THE HOOKS, plainly: quest: (SEAM), setenabled: (Karstaag out, SEAM), snapto: in the hall, bot:msgbox
// (s450), hitn: (s445), loot: (s460), activate: (s211), sethpbase:/sethp: (toughen).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - ?start="Solstheim, Mortrag Glacier: Huntsman's Hall" lands in the hall; snapto: (330,5616,-960)
//     stands within 512 u of bm_hircine2's placed position (278,5616,-974);
//   - a DISABLED ref's local script runs (vanilla relies on it: Hircine enables himself);
//   - the Say lines finish (SayDone) on a page without voice output, else the box never comes;
//   - the aspect's corpse can be looted with loot: for both items.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, deadOrGoneExpr, goneExpr, hitUntil, ownerToken, standingExpr } from './_phase.mjs';
import { LONG, countOf, countUntil, relogFresh, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import {
  boxOf, factSet, noLuaErrors, pairIn, pressBox, refsOf, seam, seamStage, skipWithoutBloodmoon, stageIs, storedOf,
  storedStage, tablesEnv, waitBox,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
const HALL = "Solstheim, Mortrag Glacier: Huntsman's Hall", OUTSIDE = /^(solstheim, mortrag glacier|-2[56],2[56])$/i;
const HIRCINE_AT = { x: 330, y: 5616, z: -960 }, GATE = 'bm_mazegate_03', GIANT = 'bm_frost_giant';
const HUNT = 'bm_wildhunt', KEY = 'key_hircine3', ICEBERG_CELL = '-26,26';
const CHOICES = [ // button -> stage, aspect, prize
  { button: 0, stage: 87, done: 92, aspect: 'bm_hircine_straspect', prize: 'bm_amulstr1' },
  { button: 1, stage: 88, done: 93, aspect: 'bm_hircine_spdaspect', prize: 'bm_amulspd1' },
];
const MARKS = [732, 733];
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
/** hircine2Script as this engine runs it (lscript:, OT3-619): where it stands (speech 6: waiting
 *  for the player within 512 u at 82; 7-9: enable and the first line; 10: the box) and how far
 *  the player is. Sweep of 1d545cd5 ended with 82 and no box twice and could not say which. */
async function hircineScript(ctx, c) {
  const n = `h${Date.now() % 1e9}`;
  await c.cmd(`lscript:bm_hircine2:${n}`);
  for (const until = Date.now() + 10_000; Date.now() < until; await ctx.sleep(500)) {
    const r = JSON.parse(String(await c.eval('window.omw.state.localScript||"{}"')));
    if (r.nonce === n) return { enabled: r.enabled, d: r.d, speech: r.vars?.speech, timer: r.vars?.timer, scripted: r.scripted, cell: await cellOf(c) };
  }
  return { cell: await cellOf(c), lscript: 'no answer' };
}

async function face(ctx, c, ch, other) {
  const g0 = await countOf(c, ch.prize);
  await seamStage(ctx, c, HUNT, 82, 'the maze, Carius, Heart-Fang and Karstaag are not played');
  await snapTo(ctx, c, HIRCINE_AT, { cell: HALL, within: 300, what: "Hircine's place" });
  const box = await waitBox(ctx, c, { buttons: 3, ms: 120_000 });
  assert.ok(box, `${c.name}: Hircine's three-button box never came (BM_WildHunt ${await stageOf(c, HUNT)}; on screen ${JSON.stringify((await boxOf(c)).msgboxButtons)}; hircine2Script ${JSON.stringify(await hircineScript(ctx, c))})`);
  await stageIs(c, HUNT, 85, "Hircine's question");
  if (other) {
    const ob = await boxOf(other);
    assert.ok(!ob.msgbox, `${other.name} (not on the hunt) got a box beside Hircine: ${JSON.stringify(ob.msgboxButtons)}`);
    assert.equal(await stageOf(other, HUNT), undefined, `${c.name}'s Hircine wrote ${other.name}'s ${HUNT}`);
  }
  await pressBox(c, ch.button);
  await stageIs(c, HUNT, ch.stage, `the answer (button ${ch.button})`);
  await c.waitFor(standingExpr(ch.aspect), 120_000, `${c.name}: ${ch.aspect} never stood (hircine2Script's Enable after the speech)`);
  if (other) assert.equal(await other.eval(standingExpr(ch.aspect)), false, `${other.name} sees ${c.name}'s ${ch.aspect}`);
  const n = await hitUntil(ctx, c, ch.aspect, deadOrGoneExpr(ch.aspect), { dmg: 60, budgetMs: 240_000 });
  assert.ok(n >= 0, `${c.name}: ${ch.aspect} never died from ${c.name}'s blows`);
  await stageIs(c, HUNT, ch.done, 'the aspect\'s death');
  for (const it of [ch.prize, KEY]) await c.cmd(`loot:${ch.aspect}:${it}`);
  assert.ok(await countUntil(ctx, c, ch.prize, (x) => x > g0) > g0, `${c.name}: ${ch.prize} did not come off the aspect`);
  assert.ok(await countUntil(ctx, c, KEY, (x) => x > 0) > 0, `${c.name}: ${KEY} did not come off the aspect`);
  await c.cmd(`activate:${GATE}`);
  await c.waitFor(`${OUTSIDE}.test(String(window.omw.state.cell||""))`, LONG, `${c.name}: the gate did not let ${c.name} out (cell "${await cellOf(c)}")`);
  await stageIs(c, HUNT, 100, 'through the gate', LONG);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer('-26,26')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HALL, 'hh', MARKS);
  const token = await ownerToken(ctx);
  const iceberg = refsOf(ICEBERG_CELL, 'bm_ex_iceberg_collapsed');
  for (const c of [a, b]) {
    assert.equal(await stageOf(c, HUNT), undefined, `${c.name} already has ${HUNT}`);
    seam(ctx, c, `${GIANT} disabled with setenabled: (Karstaag's fight is the beat before; alive he rewrites 82 to 80 within 1028 u)`);
    await c.cmd(`setenabled:${GIANT}:0`);
    await c.waitFor(`(${goneExpr(GIANT)})`, LONG, `${c.name} still sees ${GIANT}`);
  }
  await Promise.all([toughen(ctx, a, 3), toughen(ctx, b, 3)]);
  await snapTo(ctx, b, { ...HIRCINE_AT, y: HIRCINE_AT.y - 250 }, { cell: HALL, within: 300, what: 'beside Hircine\'s place' });

  // --- 1-4. A's hunt, B beside.
  const bPrize = await countOf(b, CHOICES[0].prize);
  await face(ctx, a, CHOICES[0], b);
  await ctx.sleep(5_000);
  assert.equal(await stageOf(b, HUNT), undefined, `A's hunt wrote B's ${HUNT}`);
  assert.equal(await countOf(b, CHOICES[0].prize), bPrize, "B received A's prize");
  assert.equal(await countOf(b, KEY), 0, "B received A's key");
  if (iceberg.length) {
    let ea = new Set(), eb = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      [ea, eb] = [await factSet(ctx, token, 'hh-a', ICEBERG_CELL, 'enabled'), await factSet(ctx, token, 'hh-b', ICEBERG_CELL, 'enabled')];
      if (iceberg.every((k) => ea.has(k))) break;
    }
    assert.ok(iceberg.every((k) => ea.has(k)), `A holds no enabled fact on the collapsed iceberg ${JSON.stringify(iceberg)}`);
    assert.ok(!iceberg.some((k) => eb.has(k)), "the collapsed iceberg was enabled for B too");
  } else ctx.log('WARN: phase-refs.json lists no bm_ex_iceberg_collapsed ref in -26,26: the enabled-fact check is skipped');
  ctx.log('ok: A chose Strength, killed its aspect, took the amulet and left the glacier (BM_WildHunt 100)');

  // --- 5. records and a relog.
  await ctx.sleep(5_000);
  assert.equal(storedStage(await storedOf(ctx, MARKS[0]), HUNT), 100, "A's stored BM_WildHunt is not 100");
  assert.equal(storedStage(await storedOf(ctx, MARKS[1]), HUNT), undefined, "B's stored record holds A's hunt");
  a = await relogFresh(ctx, a, 'hh-a', { ...BOOT, startCell: HALL });
  await stageIs(a, HUNT, 100, 'after the relog');
  assert.ok((await countOf(a, CHOICES[0].prize)) >= 1, "A lost Hircine's prize across the relog");

  // --- 6. B's hunt, the other choice.
  await face(ctx, b, CHOICES[1], null);
  assert.equal(await countOf(b, CHOICES[0].prize), bPrize, "B, who chose Speed, got the Strength prize");
  assert.equal(await stageOf(a, HUNT), 100, "B's hunt moved A's journal");
  noLuaErrors(a, b);
  ctx.log('PASS: Hircine\'s Hunt ended privately for each: their own question, aspect, prize and way out');
}
