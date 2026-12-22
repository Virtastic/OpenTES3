// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1723: CLAN BERNE'S FIRST CONTRACT FOR TWO PLAYERS (VA_VampBlood, "The Blood of the Quarra"; OT3-1039). Raxle Berne in
// Galom Daeus, Observatory, wants the Quarra Blood Potion out of the rival lair: his greeting 866915373304815535 (10),
// "serve me" 1605629794349424573 (20), choice 1 = 24293259802848115115 (no stage: the retail lines never write 30
// or 40), "quarra blood potion" 1675511975201230755 with the potion in the pack: 50, the clan's services.
// THE POINT: THERE IS ONE POTION IN THE GAME, in one barrel (dwrv_barrel10_quarra_un, Druscashti, Lower Level). It is a
// quest item (server/tools/quest-items.mjs derives it), so each character finds its own: A takes it from the barrel, and
// B, after A's hand-in and a relog, must still find one there. A Berne vampire is an enemy in that lair: Volrina Quarra
// stands 460 units from the barrel, so both are toughened before they go in.
// SEAMS (logged): the vampirism (_vampclan.mjs), the trips (PositionCell), toughen; the potion by give: only if the
// barrel had none, which is a FINDING. RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, chest:, chesttake:,
// give:, gvar:). Unrun at commit time.
import playLine, { goTo } from './_guildline.mjs';
import { STEP, countOf, toughen } from './_journey.mjs';
import { SHOP, SHOP_CELL, START, stillOf, turnInto } from './_vampclan.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

/** server/test/vampclan1039.test.ts pins every speaker, topic, choice and INFO id on the retail masters. */
export const STEPS = [
  { quest: 'va_vampblood', act: 'talk', stage: 10, npc: 'raxle berne', cell: 'galom daeus, observatory', pos: [5746, 4534, 12811], topic: null, expectInfo: '866915373304815535', choices: [], seams: [] },
  { quest: 'va_vampblood', act: 'talk', stage: 20, npc: 'raxle berne', cell: 'galom daeus, observatory', pos: [5746, 4534, 12811], topic: 'serve me', expectInfo: '1605629794349424573', choices: [{ n: 1, expectInfo: '24293259802848115115' }], seams: [] },
  { quest: 'va_vampblood', act: 'talk', stage: 50, npc: 'raxle berne', cell: 'galom daeus, observatory', pos: [5746, 4534, 12811], topic: 'quarra blood potion', expectInfo: '1675511975201230755', choices: [], seams: [{ k: 'item', id: 'p_quarrablood_unique', n: 1 }] },
];
const LAIR = 'druscashti, lower level';
export const CELLS = {
  [SHOP]: SHOP_CELL,
  'galom daeus, observatory': { name: 'Galom Daeus, Observatory', interior: true, via: 'door_dwrv_load00', viaPos: [3648, 5632, 12320] },
  [LAIR]: { name: 'Druscashti, Lower Level', interior: true, via: 'door_dwrv_load00', viaPos: [1896, -1088, -1492] },
};
export const WATCH = ['va_vampblood'];
export const POTION = 'p_quarrablood_unique';
export const BARREL = { rec: 'dwrv_barrel10_quarra_un', pos: [317, -1455, -1716] };

/** Take the potion out of the lair's barrel by the container hooks; false when the barrel gave none. */
async function takePotion(h) {
  const { ctx, c } = h;
  await toughen(ctx, c, 2);
  await goTo(ctx, c, CELLS, LAIR, BARREL.pos, h.who === 'a' ? 0 : Math.PI);
  await c.eval('window.omw.state.chestAdopted = ""; 1');
  await c.cmd(`chest:adopt:${BARREL.rec}`);
  await c.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, `${c.name}: chest:adopt ran`);
  await c.cmd('chest:open');
  await ctx.sleep(2_000);
  await c.cmd(`chesttake::${POTION}`);
  for (const until = Date.now() + 15_000; Date.now() < until && (await countOf(c, POTION)) < 1;) await ctx.sleep(500);
  const n = await countOf(c, POTION);
  ctx.log(`${n === 1 ? 'ok' : 'NOTE'}: ${c.name} took ${n} ${POTION} from the lair's barrel`);
  return n === 1;
}
async function before(h) {
  if (h.step.stage !== 50) return;
  if ((await countOf(h.c, POTION)) > 0) h.f.add(`${h.c.name} already holds the Quarra potion before taking it`);
  else if (!(await takePotion(h))) h.f.add(`${h.c.name} found no Quarra blood potion in the barrel${h.who === 'b' ? ' (A took the only one)' : ''}`);
}
async function after(h) {
  if (h.step.stage !== 50) return;
  if ((await countOf(h.c, POTION)) !== 0) h.f.add(`${h.c.name} still holds the potion after the hand-in`);
}
export default (ctx) => playLine(ctx, {
  tag: 'vb', what: "Clan Berne's first contract (VA_VampBlood) for two players", steps: STEPS, cells: CELLS, watch: WATCH,
  start: START, prepare: turnInto('berne'), afterRelog: stillOf('berne'), before, after,
});
