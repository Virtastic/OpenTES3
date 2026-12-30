// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2413: THINGS OF THE FIRST DAY. Three mends of the release of Christmas 2026 that no scenario played, in four parts. One player at a time; S2413_ONLY=224001 plays only that part.
//   224001 (2240, OT3-3349) A has made their character and is in the Census office. They put a club into a basket and lay a coin on the floor. WANTED: both come straight back into the pack, and after the
//          page is loaded again both are there once, on the page and in the server's record. (The room is each page's own and keeps nothing.)
//   241111 (2411, OT3-3350) A clicks the ash mask in the temple of Gnisis twice, and the page is loaded again. WANTED: the mask hangs there and answers a third click; none is in the pack.
//   241112 (2411) A clicks the Bitter Cup, and the page is loaded again while it asks whether to drink. WANTED: the cup stands there, A can click it again and pick it up, and after one more login it is
//          in the pack once and not in the tower.
//   77601  (776, OT3-2561) A stands in Seyda Neen, where Vodunius Nuccius is gone from their story. The cells beside it are reset. WANTED: he stays gone.
//          The page's story of a party joined comes by the same message; the reset is the way that needs one player.
// The number of a part is its finding and a counter; 241111 and 241112, for 241101 and 241102 are the parts of the scenario s2411.
// WHERE IT IS RED (by reading; no such build has been played). The mends are in the release (40fbfa0f6) and in everything after it, so NO BUILD OF TODAY HAS TO BE RED.
//   224001 on 03216af50 (the commit before 1fa1e2760), engine and server image: neither comes back, and after the login both are gone. On 1fa1e2760 alone the coin is.
//   241111 and 241112 on f8c656eee (before 73370c808), server image with its tables: the mask is not there after the login, nor is the cup.
//   77601  on e95390596 (before 538bb3102), engine image: he stands there again.
// NOT JUDGED: creation is not over for the page; the club or the coin never left the pack (and the server refused nothing); no list of the pack reached the server after the click; the mask's script did not answer the first click; the cup did not ask, or did not ask any more when the page went;
//   the page got no picture of the cells beside it.
// SEAMS (logged): the ways by PositionCell; give:, drop: and chest:put:, which moves the thing as the window does; takeref: is the hand's activation; the answer by bot:msgbox:; Vodunius taken out of A's
//   story as his own script does it (setenabled:); the reset by the owner's dashboard. 241112: more health for A, kept full, for the tower is not empty.
// NOT PLAYED: creation itself (s170, s241); the false mask, the coherer and the three rings (2411); drinking (s1600); a cup taken with a window open.
// RETAIL DATA, phase tables, managed peer, TEST_HOOKS, script classes on. About 5, 4, 7 and 3 minutes, a guess. Unrun at commit time. Pinned by server/test/s2413plan.test.ts.
import { FARGOTH, SCRIPT_CLASSES_RULES, SEYDA, VODUNIUS, goneExpr, ownerToken, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, countUntil, give, reloadPage } from './_journey.mjs';
import { keepFull, noDeath } from './_bm2.mjs';
import { scriptMove } from './_contract.mjs';
import { bot } from './_dialogue.mjs';
import { ask, heard, loose } from './_pack.mjs';
import { engineHas } from './_story.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { onPageChest } from './s2191-loot-on-a-dead-line.mjs';
import { inPack, written } from './s2397-a-put-survives-a-dropped-line.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 42 * 60_000;
export const CLAIMS = {
  224001: 'what is put away or laid down in the Census office after creation comes back into the pack and is not lost',
  241111: 'the mask of Gnisis answers every click and still hangs there after a login',
  241112: 'the Bitter Cup is still there when the page was closed on its question, and can be picked up once',
  77601: 'somebody a quest has hidden stays hidden when the cells next door are reset',
};
export const NEEDS = {}, ORDER = [224001, 241111, 241112, 77601], EXTRA = [];
export const LIMIT_MS = { 224001: 10 * 60_000, 241111: 9 * 60_000, 241112: 13 * 60_000, 77601: 8 * 60_000 };
export const OFFICE = { cell: 'Seyda Neen, Census and Excise Office', at: { x: 1173, y: -391, z: 272 }, basket: 'com_basket_01_chpfood', put: 'iron club', lay: 'misc_dwrv_coin00' };
export const MASK = { cell: 'Gnisis, Temple', rec: 'misc_vivec_ashmask_01', blessing: 'shrine_gnisis_sp' };
export const CUP = { cell: 'Ald Redaynia, Tower', rec: 'artifact_bittercup_01', at: { x: 4537, y: 4350, z: 14830 }, pick: 1 };
export const NEXT = ['-1,-9', '-3,-9', '-2,-8'];
/** A click is final with the first list of the pack that comes 10 s after it (finding 915); any small thing makes the page send one. */
export const FINAL_MS = 14_000, OTHER = 'misc_com_bottle_01';
const V = VODUNIUS.id;
export const LOOKS = { 224001: [[], [], /object\.|container|chargen/i], 241111: [[], [], /kept_click|open_takes|object\./], 241112: [['tg_bitterbribe'], [], /kept_click|open_takes|object\.|player\.death/],
  77601: [[], [V, FARGOTH.id], /cell_reset|cell_snapshot|admin\./] };

/** Runs in the page: how many frames named `name` have come in since (w.__s2413in). The socket is the one the page sends on next. */
export function countArrivals(w, name) {
  w.__s2413in = 0;
  w.__s2413on = false;
  const want = [name.length, ...Array.from(name, (ch) => ch.charCodeAt(0))], send = w.WebSocket.prototype.send;
  let on = null;
  w.WebSocket.prototype.send = function (d) {
    if (this !== on) {
      on = this;
      w.__s2413on = true;
      this.addEventListener('message', (ev) => {
        if (!(ev.data instanceof ArrayBuffer)) return;
        const u = new Uint8Array(ev.data);
        if (want.every((x, i) => u[6 + i] === x)) w.__s2413in++;
      });
    }
    return send.call(this, d);
  };
  return 1;
}
/** What is wrong with { id: { page, record } }, where one of each is wanted; null = nothing. */
export function judgeKept(have) {
  const off = Object.entries(have).filter(([, x]) => x.page !== 1 || x.record !== 1).map(([id, x]) => `${id}: ${x.page} on the page, ${x.record} in the server's record`);
  return off.length ? `wanted one of each in the pack; ${off.join('; ')}` : null;
}
/** Clicks `rec` with the hand (takeref:): the hook's answer, { none } when there is nothing to click. */
async function click(a, rec) { return JSON.parse(await ask(a, `takeref:${rec}`, 'takeRef')); }
/** The page sends a list of its pack, more than ten seconds after the click. */
async function final(ctx, a) {
  await ctx.sleep(FINAL_MS);
  const now = await written(ctx, a), had = now ? inPack(now, OTHER) : null;
  if (had === null) throw new Unjudged("the server's record was not written");
  seam(ctx, a, `${OTHER} by give:, so that the page tells its pack`);
  await a.cmd(`give:${OTHER}`);
  if (!await until(ctx, async () => { const d = await written(ctx, a); return d && inPack(d, OTHER) > had; }, 30_000)) throw new Unjudged('the server heard no new list of the pack after the click');
}
/** The box with its question, or null. */
const question = (ctx, a, ms) => until(ctx, async () => { const b = await bot(a, 'msgbox', { allowFail: true, what: 'the question of the cup' }); return b?.ok && b.msgbox && (b.msgboxButtons ?? []).length >= 2 ? b : null; }, ms, 1_000);

export const PARTS = {
  async 224001(ctx, P) {
    const O = OFFICE, both = [O.put, O.lay];
    const { cs: [a] } = await P.setup('one player in the office, creation over', async () => {
      const r = await players(ctx, P, 'office', SEYDA, 1), [c] = r.cs;
      await c.waitFor('String(window.omw.state.chargenDone||"") === "1"', STEP, 'creation is over for the page');
      for (const id of both) { if (await countOf(c, id)) throw new Unjudged(`A has a ${id} already`); seam(ctx, c, `${id} by give:`); await give(ctx, c, id); }
      if (!await until(ctx, async () => { const d = await written(ctx, c); return d && both.every((id) => inPack(d, id) === 1); }, 40_000)) throw new Unjudged("the server's record has not both things before the start");
      await scriptMove(ctx, c, FARGOTH.id, `Player->PositionCell ${O.at.x} ${O.at.y} ${O.at.z} 0 "${O.cell}"`, /census and excise office/i, 'the office');
      return r;
    });
    await P.setup('the club goes into the basket', async () => {
      if (await ask(a, `chest:adopt:${O.basket}`, 'chestAdopted') === 'none') throw new Unjudged(`${O.basket} is not here`);
      await a.cmd('chest:open');
      await ctx.sleep(2_500); // the page's watch on it
      const put = await ask(a, `chest:put:${O.put}`, 'chestPut');
      if (!/=moved:/.test(put)) throw new Unjudged(`the club did not move: ${put}`);
    });
    if (await countUntil(ctx, a, O.put, (n) => n === 1, 10_000) !== 1) P.fault('the club put into the basket did not come back into the pack');
    const inside = onPageChest(await ask(a, `contstates:chest:${O.put}`, 'contStates'), O.put);
    if (inside) P.fault(`${inside} club(s) in the basket`);
    await P.setup('the coin is laid down', async () => {
      await a.eval(`(${countArrivals})(window, 'ObjectSpawnRefused')`);
      await a.waitFor('window.__s2413on === true', STEP, 'the page listens');
      await a.cmd(`drop:${O.lay}`);
      let left = false;
      const refused = async () => Number(await a.eval('window.__s2413in')), done = await until(ctx, async () => { left ||= await countOf(a, O.lay) === 0; return left || await refused(); }, 6_000, 100);
      if (!done) throw new Unjudged('the coin was not laid down: it did not leave the pack, and the server refused nothing');
      await ctx.sleep(2_000);
      ctx.log(`   the coin ${left ? 'left the pack' : 'was back before anybody looked'}; the server refused ${await refused()} thing(s); on the floor by its word: ${Object.values(await loose(a)).filter((x) => x === O.lay).length}`);
    });
    if (await countUntil(ctx, a, O.lay, (n) => n === 1, 10_000) !== 1) P.fault('the coin laid on the floor did not come back into the pack');
    await P.setup('the page is loaded again', async () => { await heard(a); await ctx.sleep(3_000); await reloadPage(a); await ctx.sleep(4_000); });
    const have = await P.setup('the counts', async () => {
      const doc = await written(ctx, a);
      if (!doc) throw new Unjudged("the server's record was not written");
      const all = {};
      for (const id of both) all[id] = { record: inPack(doc, id), page: await countOf(a, id) };
      return all;
    });
    ctx.log(`   ${JSON.stringify(have)}`);
    ofPlayer(ctx, P, 224001, a, judgeKept(have), 'the club and the coin are in the pack after the login, once each');
  },

  async 241111(ctx, P) {
    const M = MASK;
    const { cs: [a] } = await P.setup('one player in the temple', () => players(ctx, P, 'mask', M.cell, 1));
    await P.setup('the mask is clicked twice', async () => {
      const r = await click(a, M.rec);
      if (!r.id || r.none) throw new Unjudged(`A finds no mask to click: ${JSON.stringify(r)}`);
      if (!await until(ctx, async () => String(await ask(a, 'actives', 'actives')).split(',').includes(M.blessing), 10_000)) throw new Unjudged("the mask's script gave no blessing at the first click");
      await ctx.sleep(3_000);
      const again = await click(a, M.rec);
      ctx.log(`   the second click: ${JSON.stringify(again)}`);
    });
    await P.setup('the click is final', () => final(ctx, a));
    if (await countOf(a, M.rec)) P.fault('the mask is in the pack');
    await P.setup('the page is loaded again', async () => { await heard(a); await reloadPage(a); });
    if (srvEvents(ctx, 'world.kept_clicks_returned', 1e9).length) P.fault('the server had written the mask down as taken, and gave it back at the login');
    const there = await until(ctx, () => engineHas(a, M.rec), 30_000, 1_000), third = there ? await click(a, M.rec) : null;
    await ctx.sleep(3_000);
    const has = await countOf(a, M.rec);
    ofPlayer(ctx, P, 241111, a, !there ? 'the mask is not there any more after two clicks and a login' : third.none || !third.id ? 'the mask cannot be clicked after the login' : has ? 'the third click put the mask into the pack' : null, 'the mask hangs there and can be clicked again');
  },

  async 241112(ctx, P) {
    const C = CUP;
    const { a, stop } = await P.setup('one player in the tower', async () => {
      const { cs: [c] } = await players(ctx, P, 'cup', SEYDA, 1), [s] = await strong(ctx, P, [c], 4);
      await scriptMove(ctx, c, FARGOTH.id, `Player->PositionCell ${C.at.x} ${C.at.y} ${C.at.z} 0 "${C.cell}"`, /^ald redaynia, tower$/i, 'the tower');
      return { a: c, stop: s };
    });
    // 6 s after the page is back: the cup answers a click by its script only once that has run a frame outside a menu (RefData::activate, as in the original); clicked while the page still loads it is just picked up.
    let still = stop;
    const again = async () => { noDeath(ctx, a.name, 'in the tower'); await still(); await reloadPage(a); await ctx.sleep(6_000); still = keepFull(ctx, a); P.stops.push(still); };
    await P.setup('the page goes on the open question', async () => {
      const r = await click(a, C.rec);
      if (!r.id || r.none) throw new Unjudged(`A finds no cup to click: ${JSON.stringify(r)}`);
      if (!await question(ctx, a, 15_000)) throw new Unjudged('the cup did not ask');
      await final(ctx, a);
      if (!await question(ctx, a, 3_000)) throw new Unjudged('the cup did not ask any more when the page was to go');
      await again();
    });
    if (await countOf(a, C.rec)) P.fault('the cup is in the pack, and nobody had answered');
    const there = await until(ctx, () => engineHas(a, C.rec), 30_000, 1_000);
    if (!there) { ofPlayer(ctx, P, 241112, a, 'the cup is not there any more: its question was never answered', ''); return; }
    await P.setup('A clicks it again', async () => { const r = await click(a, C.rec); ctx.log(`   ${JSON.stringify(r)}`); });
    if (!await question(ctx, a, 15_000)) { ofPlayer(ctx, P, 241112, a, 'the cup stands there and does not ask again', ''); return; }
    await bot(a, `msgbox:${C.pick}`, { what: 'Pick it up' });
    const got = await countUntil(ctx, a, C.rec, (n) => n === 1, 20_000);
    if (got !== 1) { ofPlayer(ctx, P, 241112, a, `"Pick it up" and there are ${got} in the pack`, ''); return; }
    await P.setup('one more login', async () => { await final(ctx, a); await heard(a); await again(); });
    const has = await countUntil(ctx, a, C.rec, (n) => n === 1, 20_000), left = await engineHas(a, C.rec);
    ofPlayer(ctx, P, 241112, a, has === 1 && !left ? null : `after the login ${has} in the pack, and ${left ? 'one' : 'none'} in the tower`, 'the cup was there again, was picked up, and is in the pack once');
  },

  async 77601(ctx, P) {
    const { cs: [a] } = await P.setup('Vodunius is gone from the story of A', async () => {
      const r = await players(ctx, P, 'next', SEYDA, 1), [c] = r.cs;
      for (const who of [V, FARGOTH.id]) await c.waitFor(standingExpr(who), LONG, `A sees ${who}`);
      seam(ctx, c, `${V} gone as his own script does it at MS_Nuccius 100`);
      await c.cmd(`setenabled:${V}:0`);
      await c.waitFor(goneExpr(V), STEP, `${V} is gone from A's screen`);
      await heard(c);
      await ctx.sleep(3_000);
      await c.eval(`(${countArrivals})(window, 'CellSnapshotReplace')`);
      await ctx.sleep(2_000);
      if (!await c.eval(goneExpr(V))) throw new Unjudged(`${V} came back before anything was reset`);
      return r;
    });
    await P.setup('the cells beside it are reset', async () => {
      const token = await ownerToken(ctx);
      for (const target of NEXT) {
        const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/admin/api/action`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ kind: 'resetCell', target, detail: '' }) });
        if (!r.ok) throw new Unjudged(`the reset of ${target} answered ${r.status}`);
      }
      const n = await until(ctx, () => a.eval('window.__s2413in'), 10_000);
      if (!n) throw new Unjudged('the page got no picture of a cell beside it');
      ctx.log(`   ${n} of ${NEXT.length} pictures of the cells beside A came to the page`);
    });
    const back = await a.waitFor(standingExpr(V), 12_000, 'he stands there again').then(() => true, () => false);
    ofPlayer(ctx, P, 77601, a, back ? `${V} stands there again after the reset of a cell next door` : !await a.eval(standingExpr(FARGOTH.id)) ? 'Fargoth is gone' : null, 'he stays gone, and Fargoth stands there');
  },
};

export default (ctx) => runParts(ctx, SEYDA, { id: 's2413', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2413_ONLY);
