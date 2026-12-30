// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2470: LOST FOR GOOD: somebody of a quest dies in the wrong moment and the quest stands still, and a thing there is once in the world leaves it. One player in each part.
//   259501  finding 2595 (OT3-3545): the line falls silent as the writ's target dies (Toris Saren, Vivec); the page is closed ten seconds later. At the next login the death is played and MT_WritSaren reads 80 or 90.
//   259502  the same, but the line speaks again after ten seconds, the page left open: 80 or 90 within a minute.
//           RED on Christmas and on the build of 1 January: 10 for good. The server took the page's silence for watching and struck the death off after 8 s. (259502: by reading the order to hide the body comes in one go with the death.)
//   274201  finding 2742 (OT3-3705): a werewolf kills Krish before Dulk has spoken. The eight trolls are dead, the ninth death was never counted. Krish stands again after two game hours, dies once more, and BM_FrostGiant2 reads 70.
//           RED on Christmas and on the build of 1 January: Krish never stands again and the siege of Castle Karstaag has no end.
//   259301  finding 2593 (OT3-3542): a Propylon index sold to Arrille is still on offer four game days and two restocks later, and can be bought back.
//           RED on Christmas and on the build of 1 January: cleared out with what others sold him, gone for good.
// CONTROLS, else NOT JUDGED: the server gave the kill to this player after the line fell silent, and the line was silent for more than 8 s and still open (after 12 s without a word the page dials anew by itself); the stage was still 10 when the page was closed (when the line spoke again).
//   274201: Krish's first death was NOT counted (KrishCount 0), the trolls were (TrollsDead and KrishCount 8), and two game hours had passed.
//   259301: both things were on offer after the first restock, and the Dwemer coin sold with the index IS cleared out at the second.
// THE SILENT LINE: from the killing blow on the page's frames go nowhere and it hears nothing; the socket stays open, as with a laptop out of reach of its router. In 259502 both ways are kept and handed on in their order.
// SEAMS (logged): MT_WritSaren 10 and the stages before the castle by quest:, the wolf's form by mwscript: BecomeWerewolf, the trips by PositionCell, hitn: blows, health kept full; 259301: the things and the gold by give:, the days written into world.db while the server is down (s2455's way). s2167 and s1885 play what stands around this.
// NOT PLAYED: the poison, the summon or the friend whose blow kills while the line is silent (the blow here is the player's own last word); a hunter off the list of the uncounted; who was stuck before the mend (host tests).
// RETAIL DATA (274201: with Bloodmoon) + phase tables (259301: built by a tree with the mend) + managed peer + TEST_HOOKS, script classes on. About 8, 7, 20 and 12 minutes, guesses. Unrun at commit time. server/test/s2470plan.test.ts.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { go, slay } from './_daedric.mjs';
import { buy, closeAll, countOf, goldOf, goodbye, offer, openService, sell, talkTo } from './_dialogue.mjs';
import { tallyAtLeastExpr } from './_dayone.mjs';
import { LONG, STEP, hasExpr, inCellExpr, joinFresh } from './_journey.mjs';
import { ROOT, SCRIPT_CLASSES_RULES, hitUntil, srvEvents, standingExpr } from './_phase.mjs';
import { RESET_REAL_MS, SHARED_RESET_HOURS } from './_qmrun.mjs';
import { inDialogue, jump, runLine, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { ANCHORS, AT, CAVERNS, KRISH, START, THRONE, TROLL, TROLLS, WOLF } from './s1885-castle-karstaag-wolf-and-human.mjs';
import { later } from './s2455-corprus-waits-for-its-player.mjs';
import { DONE, HOME, ORDERED, WRITS } from './s2167-kill-and-gone-before-the-body-lies-still.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 95 * 60_000;
export const CLAIMS = {
  259501: 'a quest target that fell as the line went silent counts at the next login',
  259502: 'a quest target that fell as the line went silent counts when the line speaks again',
  274201: 'Krish, killed before Dulk had spoken, comes back, and the siege has its end',
  259301: 'a Propylon index sold to a trader can be bought back days later',
};
const SCENE = ['server/src/core/deathscene.ts', 'static SILENT_MS'];
export const NEEDS = { 259501: SCENE, 259502: SCENE, 274201: ['server/src/phase/respawndead.ts', 'krishCount <= trollsDead'], 259301: ['server/tools/quest-items.mjs', 'of state.asking) if (!'] };
export const { ORDER, EXTRA } = inTree([259501, 259502, 274201, 259301], NEEDS);
export const LIMIT_MS = { 259501: 14 * 60_000, 259502: 13 * 60_000, 274201: 40 * 60_000, 259301: 22 * 60_000 };
const { manor } = WRITS, DEATH = /quest\.(ondeath_grant|death_scene)|conn\.close|player\.(join|leave)_world/;
export const LOOKS = { 259501: [[manor.quest], [manor.npc], DEATH], 259502: [[manor.quest], [manor.npc], DEATH], 274201: [[WOLF], [KRISH, TROLL], /krish|needed_dead|phase\.respawned/i], 259301: [[], ['arrille'], /merchant_(sold|restock)|trade|barter|server\.(start|stop)/] };
/** The server shows a death for 8 s (WorldState.DEATH_SHOW_MS); a page that hears nothing for 12 s of play hangs up and dials anew by itself (net.lua LIVENESS_SECONDS), on a line that is not silent. Between the two. */
export const SHOWN_MS = 8_000, SILENT_MS = 9_500, BEFORE = [['bm_skaalattack', 50], ['bm_ceremony2', 100], ['bm_bearhunt2', 100], [WOLF, 10]];
export const SHOP = { cell: "Seyda Neen, Arrille's Tradehouse", npc: 'arrille', index: 'index_andra', common: 'misc_dwrv_coin00', days: 2, purse: 12 };

/** Runs in the page: the line falls silent both ways behind the next frame named `name`. window.__omwQuiet: since when, 0 = not yet. __omwSpeak() hands on all that was kept, in its order. */
export function quietAfter(w, name) {
  const send = w.WebSocket.prototype.send, out = [], came = [];
  let mute = null, hear = null;
  w.__omwQuiet = 0;
  w.WebSocket.prototype.send = function (d) {
    if (mute === this) { out.push(typeof d === 'string' ? d : d instanceof ArrayBuffer ? d.slice(0) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice()); return undefined; }
    const r = send.call(this, d);
    if (w.__omwQuiet || typeof d === 'string') return r;
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    if (u.length < 7 || String.fromCharCode(...u.slice(7, 7 + u[6])) !== name) return r;
    mute = this; hear = this.onmessage; this.onmessage = (e) => { came.push(e); };
    w.__omwQuiet = Date.now();
    return r;
  };
  w.__omwOpen = () => mute !== null && mute.readyState === 1;
  w.__omwSpeak = () => {
    const s = mute;
    if (!s) return 'the line was never silent';
    if (s.readyState !== 1) return `the line is gone (${s.readyState})`;
    mute = null; s.onmessage = hear;
    for (const d of out.splice(0)) send.call(s, d);
    const n = came.length;
    for (const e of came.splice(0)) hear.call(s, e);
    return `ok ${n}`;
  };
  return 1;
}

const of = (ctx, event) => srvEvents(ctx, event, 1e9).filter((e) => String(e.cellKey).toLowerCase() === manor.cell.toLowerCase()).length;

/** The writ's target falls, and the line is silent from the blow on. The page is still open and silent when this is done; SHOWN_MS and more have passed since the server gave the kill. */
async function fallsUnheard(ctx, P, tag) {
  return await P.setup(`${manor.npc} falls, and the line is silent`, async () => {
    const { cs: [c], boot } = await players(ctx, P, tag, HOME.cell, 1);
    await c.waitFor(standingExpr(HOME.via), 180_000, `${c.name} sees ${HOME.via}`);
    const [rest] = await strong(ctx, P, [c]);
    await stageByHook(ctx, c, manor.quest, ORDERED, "Eno Hlaalu's order");
    await jump(ctx, c, HOME.via, manor.cell, manor.at, 'the way there is not played');
    await c.waitFor(standingExpr(manor.npc), LONG, `${c.name} sees ${manor.npc}`);
    await ctx.sleep(4_000); // the script has noted the crime level (CellChanged)
    await c.cmd(`hitn:${manor.npc}:1`);
    await ctx.sleep(3_000); // the fight has its own copy now, and the next blow falls on that
    const mine = of(ctx, 'quest.ondeath_grant');
    seam(ctx, c, 'the killing blow, and behind it the line falls silent');
    await c.eval(`(${quietAfter})(window, 'CombatHit')`);
    await c.eval(`window.omw.send(${JSON.stringify(`hitn:${manor.npc}:900`)}); 1`); // nobody waits for an answer
    if (!await until(ctx, () => c.eval('window.__omwQuiet > 0'), 15_000, 100)) throw new Unjudged('the blow never left the page');
    if (!await until(ctx, () => of(ctx, 'quest.ondeath_grant') > mine, 15_000, 100)) throw new Unjudged(`the server gave this player no kill of ${manor.npc}`);
    const fell = Date.now();
    await ctx.sleep(SILENT_MS);
    const st = await stageNow(c, manor.quest);
    if (st !== ORDERED) throw new Unjudged(`the page had read the death before its line was silent (${manor.quest} ${st})`);
    if (!await c.eval('window.__omwOpen()')) throw new Unjudged('the page has hung up by itself: its new line is not silent');
    ctx.log(`   silent for ${Math.round((Date.now() - fell) / 1000)} s after the server gave the kill; ${manor.quest} ${st}`);
    return { c, boot, rest };
  });
}
/** Does the stage come within `ms`? One line for the player either way. */
async function counts(ctx, P, n, c, ms, when) {
  let st = null;
  await until(ctx, async () => DONE.includes(st = await stageNow(c, manor.quest)), ms, 1_000);
  const played = `the server played the death ${of(ctx, 'quest.death_scene_played')} time(s)`;
  ofPlayer(ctx, P, n, c, DONE.includes(st) ? null : `${manor.npc} is dead and ${manor.quest} still reads ${st} ${ms / 1000} s after ${when}; ${played}`, `${manor.quest} ${st} after ${when}; ${played}`);
}
/** Out of the world, the server down, its calendar `SHOP.days` further, and in again. */
async function daysAway(ctx, P, c, tag, boot) {
  P.off(c);
  await c.close();
  await ctx.sleep(6_000);
  const stops = srvEvents(ctx, 'server.stop', 1e9).length, back = ctx.serverRestart({ downMs: 25_000 });
  back.catch(() => {});
  try {
    if (!await until(ctx, () => srvEvents(ctx, 'server.stop', 1e9).length > stops, 60_000)) throw new Unjudged('the server did not stop in the ordinary way');
    await ctx.sleep(5_000); // its last writes
    const { DatabaseSync } = await import('node:sqlite'), world = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'));
    try {
      const doc = JSON.parse(world.prepare('SELECT doc FROM world_global WHERE id = 1').get()?.doc ?? '{}');
      if (!(doc.m7?.time?.day > 0)) throw new Unjudged('world.db holds no calendar');
      const was = JSON.stringify(doc.m7.time);
      later(doc.m7.time, SHOP.days);
      world.prepare('UPDATE world_global SET doc = ? WHERE id = 1').run(JSON.stringify(doc));
      ctx.log(`SEAM: the world's calendar, written while the server was down: ${was} -> ${JSON.stringify(doc.m7.time)}`);
    } finally { world.close(); }
  } finally { await back; }
  const d = await joinFresh(ctx, `${tag}-a`, boot);
  P.on(d);
  await d.waitFor(standingExpr(SHOP.npc), 180_000, `${d.name} sees ${SHOP.npc}`);
  return d;
}
/** Is one `item` on offer? It goes into the offer and is not paid; the window is closed again. The first opening after a day is the restock: the page is told of it a moment later, so the window is opened twice. */
async function onOffer(ctx, c, items) {
  await talkTo(ctx, c, SHOP.npc);
  await openService(c, 'Barter');
  await ctx.sleep(5_000);
  await closeAll(c);
  const got = {};
  for (const item of items) {
    await talkTo(ctx, c, SHOP.npc);
    await openService(c, 'Barter');
    const r = await buy(c, item, 1, { allowFail: true });
    got[item] = r.ok === true;
    ctx.log(`   ${item}: ${r.ok ? `on offer for ${-r.price}` : `not on offer (${r.result})`}`);
    await closeAll(c);
  }
  return got;
}

export const PARTS = {
  async 259501(ctx, P) {
    const { c, boot, rest } = await fallsUnheard(ctx, P, 'closed');
    const again = await P.setup('the page is closed, and the next login', async () => {
      const left = srvEvents(ctx, 'player.leave_world', 1e9).length;
      rest().catch(() => {}); // nobody fills the health of a closed page; not waited for
      P.off(c);
      await c.close();
      if (!await until(ctx, () => srvEvents(ctx, 'player.leave_world', 1e9).length > left, 90_000)) throw new Unjudged('the server never saw the page go');
      const d = await joinFresh(ctx, 'closed-a', boot);
      P.on(d);
      if (!await until(ctx, () => d.eval(inCellExpr(manor.cell)), 60_000)) throw new Unjudged(`the login did not lead back into "${manor.cell}"`);
      return d;
    });
    await counts(ctx, P, 259501, again, 90_000, 'the next login');
  },
  async 259502(ctx, P) {
    const { c } = await fallsUnheard(ctx, P, 'spoke');
    await P.setup('the line speaks again', async () => {
      const said = String(await c.eval('window.__omwSpeak()'));
      if (!said.startsWith('ok')) throw new Unjudged(said);
      ctx.log(`   the line speaks again: ${said.slice(3)} frames were waiting for the page`);
      await ctx.sleep(3_000);
      if (await c.eval('window.omw.state.state') !== 'Joined') throw new Unjudged('the page was thrown out: that is 259501');
    });
    await counts(ctx, P, 259502, c, 60_000, 'the line spoke again');
  },
  async 274201(ctx, P) {
    const spot = ([x, y, z], dx = 100) => ({ x: x + dx, y, z: z + 20 }), reads = (c, g, n) => c.eval(hasExpr('globalVars', g, n));
    const hoursOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs);
    const away = (c) => go(ctx, c, ANCHORS, START.toLowerCase(), { x: 0, y: 60, z: -200 }, 'away from the castle');
    const { c, fell, ended } = await P.setup('a werewolf, Krish dead first, then Dulk, then the eight trolls', async () => {
      if (!existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) throw new Unjudged('no Bloodmoon.esm');
      const { cs: [c] } = await players(ctx, P, 'krish', START, 1);
      await strong(ctx, P, [c], 8);
      for (const [q, s] of BEFORE) await stageByHook(ctx, c, q, s, 'the quests before Castle Karstaag');
      await go(ctx, c, ANCHORS, THRONE, spot(AT.dulk, 900), 'the way up through the castle, out of his hearing');
      seam(ctx, c, 'becomes a werewolf by mwscript (WereChangeScript does it at night)');
      await runLine(ctx, c, ANCHORS[THRONE.toLowerCase()], 'Player->BecomeWerewolf');
      if (await stageNow(c, WOLF) !== 10) throw new Unjudged(`Dulk had spoken already (${WOLF} ${await stageNow(c, WOLF)})`);
      await go(ctx, c, ANCHORS, CAVERNS, spot(AT.krish), 'to Krish, before Dulk has spoken');
      await ctx.sleep(3_000);
      if (await inDialogue(c)) await closeAll(c).catch(() => {});
      await slay(ctx, c, KRISH);
      const fell = await hoursOf(c);
      await ctx.sleep(6_000);
      if (!await reads(c, 'krishcount', 0) && await c.eval('/krishcount/i.test(String(window.omw.state.globalVars||""))')) throw new Unjudged("Krish's first death was counted: not the fault");
      await go(ctx, c, ANCHORS, THRONE, spot(AT.dulk, 200), 'to Dulk');
      if (!await stageWithin(c, WOLF, 50, 60_000)) await stageByHook(ctx, c, WOLF, 50, 'Dulk did not speak by himself (s1885 plays that)');
      await closeAll(c).catch(() => {});
      for (const [i, at] of TROLLS.entries()) {
        await go(ctx, c, ANCHORS, CAVERNS, spot(at), `to troll ${i + 1}`);
        if (await hitUntil(ctx, c, TROLL, tallyAtLeastExpr(TROLL, i + 1), { dmg: 900, every: 1_500, budgetMs: 120_000 }) < 0) throw new Unjudged(`troll ${i + 1} did not die`);
      }
      // 26 December: the first death was counted after all when the room was entered again (quest.death_scene_played), and the eighth troll ended it.
      if (await until(ctx, () => reads(c, 'krishcount', 9), 5_000) && await stageWithin(c, WOLF, 70, 30_000)) return { c, ended: true };
      for (const g of ['trollsdead', 'krishcount']) if (!await until(ctx, () => reads(c, g, 8), 30_000)) throw new Unjudged(`${g} does not read 8 after the eighth troll`);
      if (await stageNow(c, WOLF) !== 50) throw new Unjudged(`${WOLF} ${await stageNow(c, WOLF)} with eight deaths`);
      return { c, fell };
    });
    if (ended) { ofPlayer(ctx, P, 274201, c, null, `the siege has its end without his return: his first death was counted later, ${WOLF} 70`); return; }
    // Two game hours are four real minutes; the server gives him back at the next look into the room. One more way there and back, for the hours may have begun a little later than the death.
    let stands = false;
    for (const h of [SHARED_RESET_HOURS + 0.2, 2 * SHARED_RESET_HOURS + 0.6]) {
      await P.setup(`${h} game hours after Krish's death, and back`, async () => {
        await away(c);
        if (!await until(ctx, async () => await hoursOf(c) >= fell + h, RESET_REAL_MS, 5_000)) throw new Unjudged(`the clock did not come to ${h} hours`);
        await go(ctx, c, ANCHORS, CAVERNS, spot(AT.krish), 'back to Krish');
      });
      if (stands = await until(ctx, () => c.eval(standingExpr(KRISH)), 45_000)) break;
    }
    if (!stands) { ofPlayer(ctx, P, 274201, c, `Krish is dead and stays dead, eight of nine deaths are counted and ${WOLF} stands at ${await stageNow(c, WOLF)} for good`); return; }
    await P.setup('Krish dies once more', () => slay(ctx, c, KRISH));
    const end = await stageWithin(c, WOLF, 70, 60_000);
    ofPlayer(ctx, P, 274201, c, end ? null : `Krish came back and died again, and ${WOLF} still reads ${await stageNow(c, WOLF)}: ${await reads(c, 'krishcount', 9) ? 'nine are counted and no 70 (a dead troll\'s script writes it)' : 'his second death was not counted'}`, `Krish came back, his death was the ninth, ${WOLF} 70`);
  },
  async 259301(ctx, P) {
    const { index, common } = SHOP;
    const c = await P.setup('the index and a coin are sold, and two restocks pass', async () => {
      let { cs: [c], boot } = await players(ctx, P, 'index', SHOP.cell, 1);
      seam(ctx, c, `${index}, ${common} and ${SHOP.purse} times 100 gold by give:`);
      for (const it of [index, common, ...Array(SHOP.purse).fill('gold_100')]) await c.cmd(`give:${it}`);
      await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, 'the server knows of the things');
      for (const it of [index, common]) if (!await until(ctx, async () => await countOf(c, it) === 1, 15_000)) throw new Unjudged(`${it} is not in the pack`);
      await talkTo(ctx, c, SHOP.npc);
      await openService(c, 'Barter');
      for (const it of [index, common]) await sell(c, it, 1);
      await offer(c);
      await ctx.sleep(20_000); // the server settles a trade within ten seconds, or takes it back
      if (await countOf(c, index) || await countOf(c, common)) throw new Unjudged('the sale did not hold');
      await closeAll(c);
      c = await daysAway(ctx, P, c, 'index', boot);
      const one = await onOffer(ctx, c, [index, common]);
      if (!one[index] || !one[common]) throw new Unjudged(`after the first restock not both were on offer: ${JSON.stringify(one)}`);
      return await daysAway(ctx, P, c, 'index', boot);
    });
    const two = await P.setup('what is on offer after the second restock', async () => {
      const got = await onOffer(ctx, c, [index, common]);
      if (got[common]) throw new Unjudged(`${common} is still on offer: nothing was cleared out`);
      return got;
    });
    if (!two[index]) { ofPlayer(ctx, P, 259301, c, `${index} is gone from ${SHOP.npc}'s goods ${2 * SHOP.days} days after it was sold to him, and there is no second one`); return; }
    const gold = await goldOf(c);
    await talkTo(ctx, c, SHOP.npc);
    await openService(c, 'Barter');
    const { price } = await buy(c, index, 1);
    if (gold + price < 0) throw new Unjudged(`it costs ${-price} and the player has ${gold}`);
    await offer(c);
    await ctx.sleep(20_000);
    const has = await countOf(c, index);
    await goodbye(c).catch(() => {});
    ofPlayer(ctx, P, 259301, c, has === 1 ? null : `${index} was on offer and the purchase did not hold (${has} in the pack)`, `${index} bought back for ${-price}, ${2 * SHOP.days} days after it was sold; the coin was cleared out`);
  },
};

export default (ctx) => runParts(ctx, '2,-13', { id: 's2470', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2470_ONLY);
