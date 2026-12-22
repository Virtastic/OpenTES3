// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1419: VIVEC'S EAST EMPIRE COMPANY SIDE QUESTS (THE EB_ QUESTS) FOR TWO PLAYERS: Bolrin's
// EB_Clients (a client list book that his dialogue ENABLES), Alarvyne Indalas's EB_Shipment, Moroni
// Uvelas's EB_DeadMen and Mevure Hlen's EB_TradeSpy. Ticket OT3-1056 (the full-game two-player gap
// "Morrowind EB_ Vivec side quests"; EB_Express is s1147's). Runs on _chain2p.mjs.
// WHAT IT PROVES: (1) a PER-VIEWER ENABLE. Bolrin's choice 1 ("I will help you get the list") runs
// "bk_clientlist"->enable: the book in the Telvanni Enchanter's shop appears for the character who
// chose, and ONLY for it. A chooses first and takes the list (takeref: and the Book window's Take);
// B, standing in the same shop before B's own choice, finds none (takeref answers `none`); B then
// chooses, finds the SAME object still there, takes it, and both are paid 700 gold by Bolrin on
// their own. (2) Out of step: A alone returns the shipment (EB_Shipment 40, 1500 gold), the ring
// (EB_DeadMen 60, three cure potions) and the price list (EB_TradeSpy 50); B holds each errand at the
// stage it took (20, 30, 30) and has none of A's gold, potions or Mercantile.
// The ids, read from Morrowind.esm (pinned by server/test/s1419plan.test.ts):
//   EB_Clients: Bolrin (East Empire Company Hall) "further assistance" 9805145802245724869:
//     EB_Clients 10; "information gathering" 9339268071503329448 offers 1 / 2 and writes 20; choice
//     1 = 75616167195688800: EB_Clients 30 and bk_clientlist->enable; the hand-in 1169290472039916356
//     (holds the list, EB_Clients 30): 50, 700 gold.
//   EB_Shipment: Alarvyne (Vivec St. Delyn Glassworker's Hall) "dwarven limeware"
//     13414303251953815124 offers 1 / 2; choice 1 = 32753167563088719719: EB_Shipment 20; 249493202032721949 (EB_Shipment 20, 5 bowls
//     and 5 cups): 40, 1500 gold, the pieces taken.
//   EB_DeadMen: Moroni Uvelas (St. Olms Brewers and Fishmongers Hall) "latest rumors"
//     20129319702329227564: EB_DeadMen 10; "gone missing" 2442624470239911961: 20 and corprus_stalker_danar
//     enabled; choice 1 = 34521107320161656: 30; 1679304871480331162 (EB_DeadMen 50, Danar's ring): 60, three p_cure_common_s.
//   EB_TradeSpy: Mevure Hlen (St. Olms Tailors and Dyers Hall) "prices are a bit high"
//     28009251562031024030: EB_TradeSpy 10; "bureaucracy" 2224711222298521084 offers 1 / 2 and writes
//     20; choice 1 = 17877397124430647: 30; "setting the prices" 21438159911183310319 (holds the
//     letter): 50, Mercantile +2.
// SEAMS (logged): the dwarven bowls and cups (the Company ship's cargo
// hold is not played), Danar's ring and EB_DeadMen 50 (danarscript: the corprus stalker is not
// fought), Mevure's price list bk_letterfromllaalam2 (Llaalam's chest key is not played).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "bk_clientlist"->enable is the engine's own local enable
// for the dialogue's player (the s1122 shape); the shop stands at its placed spot and the book lies
// at (559,-276,-52), 60 u from the spot placed here.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, takeref:, give:, quest:, topic:). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, toughen } from './_journey.mjs';
import { bot } from './_dialogue.mjs';
import { localsOf } from './_mwread.mjs';
import { runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const LIST = 'bk_clientlist', BOLRIN = 'bolrin';

/** What `takeref:` finds for the list near `c`: { none } when no enabled copy, else { rec, id }.
 *  takeref: activates a disabled copy too, so the list's own state is read first (lscript:). */
async function lookFor(c, aim) {
  const st = await localsOf(c, LIST);
  if (!st.present || st.enabled !== true) return { none: st.present ? 'disabled' : 'no ref' };
  await c.eval("if (window.omw.state) window.omw.state.takeRef = ''; 1");
  await c.cmd(`takeref:${aim ? `#${aim}` : LIST}`);
  await c.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, `${c.name}: takeref: looked for ${LIST}`);
  return JSON.parse(await c.eval('window.omw.state.takeRef'));
}
/** Take the copy `lookFor` found: the Book window opens and its Take button takes it. */
async function takeIt(ctx, c) {
  const before = await countOf(c, LIST);
  await c.waitFor('/^(Book|Scroll)$/.test(String(window.omw.state.uiMode||""))', STEP, `${c.name}: activating ${LIST} did not open its Book window`);
  await bot(c, 'take', { what: `take ${LIST}` });
  let n = before;
  for (const until = Date.now() + STEP; Date.now() < until && n <= before;) { await ctx.sleep(1_000); n = await countOf(c, LIST); }
  assert.equal(n, before + 1, `${c.name}: the Take did not put ${LIST} in the pack (${before} -> ${n})`);
  await ctx.sleep(8_000); // the take request's answer: a refusal removes the copy again
  assert.equal(await countOf(c, LIST), before + 1, `${c.name}: the server took ${LIST} back after the Take`);
}
let pickedId = null;

export const SPEC = {
  tag: 'ebq', what: "Vivec's Company side quests, a per-viewer enable and out-of-step errands", marks: [1428, 1429],
  start: { cell: 'Ebonheart, East Empire Company Hall', npc: BOLRIN },
  places: {
    bolrin: { npc: BOLRIN, cell: 'Ebonheart, East Empire Company Hall', x: 713, y: 268, z: 13 },
    telv: { npc: 'audenian valius', cell: 'Vivec, Telvanni Enchanter', x: 500, y: -276, z: -52, of: 'bk_clientlist' },
    alarvyne: { npc: 'alarvyne indalas', cell: "Vivec, St. Delyn Glassworker's Hall", x: 4198, y: 4018, z: 15568 },
    moroni: { npc: 'moroni uvelas', cell: 'Vivec, St. Olms Brewers and Fishmongers Hall', x: 368, y: -34, z: -105 },
    mevure: { npc: 'mevure hlen', cell: 'Vivec, St. Olms Tailors and Dyers Hall', x: 284, y: 192, z: -96 },
  },
  quests: ['eb_clients', 'eb_shipment', 'eb_deadmen', 'eb_tradespy'],
  prepare: (ctx, c) => toughen(ctx, c, 4), // clientScript: a Hunger attacks whoever picks the list up
  steps: [
    // EB_Clients: the book is enabled for the chooser only.
    { talk: BOLRIN, topic: 'further assistance', expectInfo: '9805145802245724869', reaches: ['eb_clients', 10] },
    { talk: BOLRIN, topic: 'information gathering', expectInfo: '9339268071503329448', choices: [{ n: 1, expectInfo: '75616167195688800' }], reaches: ['eb_clients', 30], who: 'a' },
    { run: async (ctx, { a, b, f, moveTo }) => {
      await Promise.all([moveTo(a, 'a', 'telv'), moveTo(b, 'b', 'telv')]);
      const sa = await lookFor(a);
      assert.ok(!sa.none, `A chose "I will help you get the list" and ${LIST} is not enabled for A in the shop (${sa.none})`);
      pickedId = String(sa.id);
      await takeIt(ctx, a);
      const sb = await lookFor(b);
      if (!sb.none) {
        f.add(`B has not chosen and finds ${LIST} (object ${sb.id}) enabled in the shop: A's dialogue Enable reached B`);
        await bot(b, 'close', { allowFail: true });
      }
    }, log: 'A took the list; B, in the same shop, found no enabled copy' },
    { talk: BOLRIN, topic: 'information gathering', expectInfo: '1169290472039916356', reaches: ['eb_clients', 50], gets: [['gold_001', 700]], who: 'a', at: 'bolrin' },
    { talk: BOLRIN, topic: 'information gathering', expectInfo: '9339268071503329448', choices: [{ n: 1, expectInfo: '75616167195688800' }], reaches: ['eb_clients', 30], who: 'b', at: 'bolrin' },
    { run: async (ctx, { a, b, f, moveTo }) => {
      await moveTo(b, 'b', 'telv');
      const n0 = await countOf(a, LIST);
      const sb = await lookFor(b, pickedId);
      assert.ok(!sb.none, `B chose and the object A took (${pickedId}) is gone for B: ${sb.none}`);
      await takeIt(ctx, b);
      if ((await countOf(a, LIST)) !== n0) f.add("A's client list count moved when B took its own");
    }, log: "B chose, found the SAME object A took still there, and took it" },
    { talk: BOLRIN, topic: 'information gathering', expectInfo: '1169290472039916356', reaches: ['eb_clients', 50], gets: [['gold_001', 700]], who: 'b', at: 'bolrin' },
    // EB_Shipment: both take it, A alone returns it.
    { talk: 'alarvyne indalas', topic: 'dwarven limeware', expectInfo: '13414303251953815124', choices: [{ n: 1, expectInfo: '32753167563088719719' }], reaches: ['eb_shipment', 20], at: 'alarvyne' },
    { seam: 'item', id: 'misc_lw_bowl', n: 5, who: 'a', why: 'the dwarven limeware from the hold' },
    { seam: 'item', id: 'misc_lw_cup', n: 5, who: 'a', why: 'the dwarven limeware from the hold' },
    { talk: 'alarvyne indalas', topic: 'dwarven limeware', expectInfo: '249493202032721949', reaches: ['eb_shipment', 40], gets: [['gold_001', 1500]], takes: [['misc_lw_bowl', 5], ['misc_lw_cup', 5]], who: 'a' },
    // EB_DeadMen
    { talk: 'moroni uvelas', topic: 'latest rumors', expectInfo: '20129319702329227564', reaches: ['eb_deadmen', 10], at: 'moroni' },
    { talk: 'moroni uvelas', topic: 'gone missing', expectInfo: '2442624470239911961', choices: [{ n: 1, expectInfo: '34521107320161656' }], reaches: ['eb_deadmen', 30] },
    { seam: 'quest', quest: 'eb_deadmen', stage: 50, who: 'a', why: 'danarscript writes 50 when the corprus stalker is dead' },
    { seam: 'item', id: 'common_ring_danar', n: 1, who: 'a', why: "Danar's ring" },
    { talk: 'moroni uvelas', topic: 'gone missing', expectInfo: '1679304871480331162', reaches: ['eb_deadmen', 60], gets: [['p_cure_common_s', 3]], who: 'a' },
    // EB_TradeSpy
    { talk: 'mevure hlen', topic: 'prices are a bit high', expectInfo: '28009251562031024030', reaches: ['eb_tradespy', 10], at: 'mevure' },
    { talk: 'mevure hlen', topic: 'bureaucracy', expectInfo: '2224711222298521084', choices: [{ n: 1, expectInfo: '17877397124430647' }], reaches: ['eb_tradespy', 30] },
    { seam: 'item', id: 'bk_letterfromllaalam2', n: 1, who: 'a', why: "Llaalam's price list from J'Zhirr's chest is not fetched" },
    { talk: 'mevure hlen', topic: 'setting the prices', expectInfo: '21438159911183310319', reaches: ['eb_tradespy', 50], who: 'a', log: "A returned all three errands; B holds them at 20, 30 and 30" },
  ],
  pass: "A and B each had Bolrin's client list enabled by their own choice (B found none before it chose, then the same object), and A alone returned the shipment, Danar's ring and the price list, through the record and a relog",
};

export default (ctx) => runChain(ctx, SPEC);
