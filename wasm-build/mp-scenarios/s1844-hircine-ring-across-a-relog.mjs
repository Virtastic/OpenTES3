// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1844: THE RING OF HIRCINE LETS GO AFTER A RELOG. Finding 594 (OT3-1982). The ring makes a wolf for six
// hours and only its own script locals end it. They were not stored: a relog in those hours left a
// werewolf for good.
//
// What it proves (one player, alone in an empty house of Seyda Neen: the guards of the street would kill the wolf):
//   1. A puts the ring on, answers Yes and becomes the wolf; the record holds the ring's `usering` 5;
//   2. A relogs: still the wolf (the form was always restored), and the page says the ring's locals came back;
//   3. A's clock runs on past the ring's hour: A is human again and stays so;
//   4. the recorded maximum health is twice the man's for the wolf and the man's again after (finding 595), as the attributes make it.
// THE HOOKS, plainly: equip: grants the ring and wears it through the engine's setEquipment (which sets
// OnPCEquip as the hand does); rest: moves A's clock only (a wolf cannot sleep).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: bot:msgbox presses the ring's box; the change's video
// (bm_werewolf2.bik) ends or is skipped by itself in the harness.
// SKIPS without Bloodmoon.esm. RETAIL DATA + sim peer + TEST_HOOKS; engine and server with OT3-1982, OT3-2019.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { boxOf } from './_daedric.mjs';
import { bot } from './_dialogue.mjs';
import { relogFresh, storedDocs } from './_journey.mjs';
import { BOOT as RETAIL_BOOT, SEYDA } from './_phase.mjs';
import { noLuaErrors, skipWithoutBloodmoon } from './_solstheim.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

const BOOT = { ...RETAIL_BOOT, startCell: "Seyda Neen, Vodunius Nuccius' House" };
const RING = 'bm_ring_hircine';
const RIGHT_RING = 13;

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('hr-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A settled');

  const doc = async () => (await storedDocs(ctx)).find((d) => (d.inventory ?? []).some((i) => String(i.id).toLowerCase() === RING));
  const isWolf = async () => (await doc())?.appearance?.isWerewolf === true;
  const until = async (ok, ms, what) => {
    for (const end = Date.now() + ms; !(await ok()); await ctx.sleep(1_000)) assert.ok(Date.now() < end, what);
  };
  // The script reads GameHour: A's own clock, which rest: moves (skyHour is the sky they share with everybody).
  const hour = async () => Number(JSON.parse(await a.eval('window.omw.state.gameTime||"{}"')).gameHour ?? -1);
  // The script compares hours within one day: begin where six hours later is the same day.
  for (let i = 0; i < 24 && !((await hour()) >= 6 && (await hour()) < 14); i++) { await a.cmd('rest:1'); await ctx.sleep(3_000); }
  const start = await hour();
  assert.ok(start >= 6 && start < 14, `A's clock never reached the morning (${start})`);

  // --- 1. the ring.
  await a.cmd(`equip:${RING}:${RIGHT_RING}`);
  let box = null;
  await until(async () => { box = await boxOf(a); return box?.ok && box.msgbox; }, 30_000, 'the ring never asked');
  ctx.log(`the ring asks ${JSON.stringify(box.msgboxText)} ${JSON.stringify(box.msgboxButtons)}`);
  const maxHealth = async () => Number((await doc())?.stats?.dynamic?.hp?.b);
  let man = NaN; // (the record with the ring in it is written a few seconds after the ring is worn)
  await until(async () => Number.isFinite(man = await maxHealth()), 60_000, 'the record of A with the ring never came');
  await bot(a, 'msgbox:0', { what: 'Yes' });
  await until(isWolf, 90_000, 'A never became the wolf');
  await until(async () => (await doc())?.itemVars?.[RING]?.usering === 5, 60_000,
    `the record never held the ring's usering 5 (${JSON.stringify((await doc())?.itemVars)})`);
  // Finding 595 (OT3-2019): the record takes the wolf's maximum, twice the man's.
  await until(async () => Math.abs((await maxHealth()) - 2 * man) <= 1, 30_000, `the wolf's maximum health is ${await maxHealth()}, the man's ${man}`);
  ctx.log(`ok: the wolf, and the record holds ${JSON.stringify((await doc()).itemVars[RING])}`);

  // --- 2. the relog.
  a = await relogFresh(ctx, a, 'hr-a', BOOT);
  await ctx.sleep(10_000);
  assert.equal(await isWolf(), true, 'the relog itself ended the form');
  assert.ok(a.logMatches(/restore: script locals of bm_ring_hircine/).length > 0, "the ring's locals were not put back");

  // --- 3. the ring's hour.
  for (let i = 0; i < 9 && (await isWolf()); i++) { await a.cmd('rest:1'); await ctx.sleep(8_000); }
  await until(async () => !(await isWolf()), 60_000, `A is a werewolf for good (began at ${start}, now ${await hour()})`);
  await ctx.sleep(20_000);
  assert.equal(await isWolf(), false, 'the wolf came back');
  // The harness's character starts with the page's own 35, and each login gives a level-1 character what the attributes make
  // (playerstore.ts repairBases: 30 here, 60 for the wolf). So that is the man's figure after the relog; halved once too often it is 15.
  const { attributes: at, level } = (await doc()).stats;
  const own = level === 1 ? Math.floor((at.strength + at.endurance) / 2) : man;
  assert.ok(own >= 20, `A's attributes make ${own} health: nothing could be told`);
  assert.ok(Math.abs((await maxHealth()) - own) <= 1, `A's maximum health is ${await maxHealth()} after the ring, a man's is ${own} (${man} before it)`);
  noLuaErrors(a);
  ctx.log('PASS: the ring let go of A after a relog');
}
