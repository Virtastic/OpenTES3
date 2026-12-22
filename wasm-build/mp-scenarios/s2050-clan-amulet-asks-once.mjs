// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2050: THE CLAN AMULET ASKS WHEN IT IS PUT ON, NOT AT EVERY LOGIN. Finding 981 (OT3-2135). amuletAundaeScript asks while
// OnPCEquip is 1 and sets it to 0 itself. The login restore equips a new amulet, which set it to 1 again.
// What it proves (one player, an Aundae vampire): put on, the amulet asks; "No" closes it; after a reload it is worn and no
//   box comes in 30 s; taken off and put on again it asks, and "Yes" goes to Ashmelech.
// SEAMS (logged): the clan by StartScript Vampire_Aundae_PC; the amulet by equip: (granted, then worn through setEquipment).
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1, an engine with OT3-2135. Unrun at commit time.
import assert from 'node:assert/strict';
import { boxOf } from './_daedric.mjs';
import { bot } from './_dialogue.mjs';
import { relogFresh, waitInCell } from './_journey.mjs';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { seam } from './_trib.mjs';
import { SHOP_CELL, turnInto } from './_vampclan.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const AMULET = 'amulet_aundae', SLOT = 14, LAIR = 'Ashmelech';
const BOX = { ...BOOT, startCell: SHOP_CELL.name };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('am-a', '', BOX);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A settled');
  await turnInto('aundae')(ctx, a);

  const asks = async (ms) => {
    for (const end = Date.now() + ms; Date.now() < end; await ctx.sleep(1_000)) {
      const box = await boxOf(a);
      if (box?.ok && box.msgbox && /ashmelech/i.test(String(box.msgboxText))) return true;
    }
    return false;
  };
  seam(ctx, a, `${AMULET} by equip: (the reward of the clan's line is not played)`);
  await a.cmd(`equip:${AMULET}:${SLOT}`);
  assert.ok(await asks(30_000), 'the amulet never asked when it was put on');
  await bot(a, 'msgbox:1', { what: 'No' });
  assert.equal(await asks(8_000), false, 'the amulet asked again right after "No"');
  await ctx.sleep(10_000); // the record is written

  a = await relogFresh(ctx, a, 'am-a', BOX);
  assert.equal(await asks(30_000), false, 'the worn amulet asks at the login');
  ctx.log('ok: no question at the login');

  // Worn through the reload, and the hand still works: this fails if the restore left it in the pack or dead.
  await a.cmd(`unequip:${SLOT}`);
  await ctx.sleep(5_000);
  await a.cmd(`equip:${AMULET}:${SLOT}`);
  assert.ok(await asks(30_000), 'put on by hand after the reload, the amulet does not ask');
  await bot(a, 'msgbox:0', { what: 'Yes' });
  await waitInCell(a, LAIR, 60_000, 'the amulet takes A home');
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the clan amulet asks when it is put on and at no login');
}
