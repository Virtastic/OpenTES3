// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2177: WHOM YOUR QUEST BROUGHT IN AND YOU KILLED STAYS DOWN, AND STAYS THERE (findings 1482 and 1483). One player, nobody else in
// the world. Feruren Oran, the first writ of the Morag Tong, stands in his cornerclub only for whoever was given the writ.
//   1. A joins at Eno Hlaalu (the answer itself switches Oran on), goes to him and kills him.
//   2. A stays beside the body. The simulator stands its one copy up again for the next character: that must not reach A's page (1482).
//      The body lies there after 12 s, opens, and gives up its ring (1483).
//   3. A leaves, comes back, and the body lies there and opens again (1483).
// Before the fixes: Oran got up on A's screen a moment after he fell, and his body went away after 8 s.
//   4. LAST, finding 1468: the breeding netch cow of Il_GiantNetch stands 200 units from a cell border and attacks on sight. She follows A over
//      it and dies there. Two hours of the game later she stands at home again for the others: B, who comes only now, must see her
//      (the control). A, who comes home too, must not. Before the fix she stood there alive for A as well.
//   5. In the same trip, finding 1472: the bull of the pair lives on the other side of that border. He runs after A onto the cow's side, and A is
//      gone. When B comes, more than two minutes later, he has to be at his own place again (server log: world.drawn_off_home). Before the
//      fix he stood where A had left him, and whoever a quest sent to his home found nobody.
// THE LINES: "[mp] revive applied: feruren oran" in A's CONSOLE is fault 1482. The same line in the server log (simpeer.output) is the
// simulator's own copy and is right.
// NOT JUDGED instead of a verdict: his death was not booked as A's alone (neither phase.phase_copy_death nor phase.fork_killed), or, for 1482, the simulator never
// stood its copy up (no world.revive_done): then the old code would pass too.
// 1472: when he never crossed, or was home without the server's doing.
// The same for 1468 when she did not die over the border (A's own record says where), or never stood at home for B.
// SEAMS (logged): the ways by PositionCell and Position, the blows by hitn:, more health, Il_GiantNetch 10 by quest:. The join, the opening and the taking are played.
// RETAIL DATA + managed peer + TEST_HOOKS + phase tables; script classes ON or OFF. Images: server with "CL (OT3-2693)" and
// "CL (OT3-2694)"; for 1468 "CL (OT3-2771)", for 1472 "CL (OT3-2948)" (peer image too). About 5 minutes, and 8 more for steps 4 and 5 (4 of them are the two hours). Unrun at commit.
import assert from 'node:assert/strict';
import { MARK, converse, scriptMove } from './_contract.mjs';
import { stageOf } from './_dialogue.mjs';
import { countOf, toughen } from './_journey.mjs';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { BOOT, RETAIL, SEYDA, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { MARKS, stageByHook, stageWithin, stored } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
/** S2177_DEBUG=1: the server says who crossed a border (world.actor_away, world.actor_home). */
export const serverEnv = () => (process.env.S2177_DEBUG === '1' || /1472/.test(process.env.S2177_ONLY ?? '') ? { LOG_LEVEL: 'debug' } : {});
export const bootTimeoutMs = 420_000;
export const timeoutMs = 24 * 60_000;

export const ENO = 'eno hlaalu', ORAN = 'feruren oran', QUEST = 'mt_writoran', JOIN = 'join the morag tong', JOINED = '205646955323927419';
export const HALL = 'Vivec, Arena Hidden Area', CLUB = 'Vivec, Elven Nations Cornerclub', VIA = 'brethas deras', RING = 'common_ring_05';
/** Beside Eno, and beside Oran. */
export const AT_ENO = { x: 540, y: 298, z: 25 }, AT_ORAN = { x: -374, y: -160, z: -506 };
/** Finding 1468: the cow, her place, and where A waits for her over the border (y 32768) and B and A look for her at home. */
export const COW = 'netch_betty_ilgn', BULL = 'netch_bull_ilgn', COW_REF = 'c:287783:1', BULL_REF = 'c:287784:1', COW_QUEST = 'il_giantnetch', BORDER_Y = 32768;
export const COW_HOME = '-8,3', COW_FELL = '-8,4', AT_OVER = { x: -58703, y: 33250, z: 0 }, AT_COW = { x: -58703, y: 32250, z: 170 }, AT_BULL = { x: -58736, y: 33300, z: 100 };
const RESET_H = 2.1; // worldstate.ts UNIQUE_RESET_HOURS, and a little
export const WATCH_MS = 13_000, BLIP_MS = 1_000;
export const CLAIMS = {
  1482: 'whom you killed does not get up again on your screen',
  1483: 'the body stays where it fell, opens, and lies there when you come back',
  1468: 'whom you killed away from their home does not stand at home again for you',
  1472: 'an enemy a runner drew off and left behind is back at its home for whoever comes next',
};
export const UP_AGAIN = /\[mp\] revive applied(?: \(queued\))?: feruren oran/i;

/** `seen`: [{ s: 'up' | 'dead' | 'gone', ms }], ms after A saw him dead, one entry a change, the first is that death.
 *  `applied`: UP_AGAIN lines in A's console since the blow. */
export function staysDown({ seen, applied }) {
  const up = seen.find((x) => x.s === 'up');
  assert.ok(!up, `he got up again on A's screen, or never fell there, ${up?.ms} ms after his death (${applied} revive lines in A's console)`);
  assert.equal(applied, 0, `A's page was told to stand him up (${applied} revive lines in A's console)`);
}
/** The same record: the body is on the screen for the whole time, to the end (`until` ms). One missed look (BLIP_MS) is no absence. */
export function staysThere({ seen, until }) {
  for (const [i, x] of seen.entries()) {
    const end = seen[i + 1]?.ms ?? until;
    assert.ok(x.s !== 'gone' || end - x.ms <= BLIP_MS, `the body was gone from A's screen ${x.ms} ms after the death`);
  }
  assert.equal(seen.at(-1)?.s, 'dead', `${until} ms after the death he is "${seen.at(-1)?.s}" on A's screen`);
}

/** Finding 1468. `fell`: the cells in which A's record has her dead. `b`, `a`: her rows on each screen at her home, in order (null: not there).
 *  Throws when she stands there for A; `skip` = not judged, the old code could pass too. */
export function deadAtHomeToo({ fell, b, a }) {
  if (!fell.includes(COW_FELL)) return { skip: `she did not die over the border (dead in ${fell.join(' and ') || 'no cell'} for A)` };
  if (!b.some((x) => x && x.dead !== true && Number(x.y) < BORDER_Y)) return { skip: 'she never stood at home again for B' };
  const up = a.find((x) => x && x.dead !== true);
  assert.ok(!up, `she stands at home for A, who killed her (${JSON.stringify(up && { x: up.x, y: up.y, hp: up.hp })})`);
  return {};
}

/** Finding 1472. `left`: his y on A's screen as A went. `sent`: the server said it put him home. `ys`: his y on B's screen in the first
 *  seconds after B saw him there ([]: never seen). His home is past the border (y over BORDER_Y). `walked`: the server saw him go home on
 *  his own feet (28 December, r-s2177d: 0.8 s after A was gone, his place is some 800 units from the border). B's probe lists B's own cell
 *  only, so from the cow's side he shows up as he comes over the border at B: no sign that he had been away. */
export function drawnOffHome({ left, sent, ys, walked = false }) {
  if (!(left < BORDER_Y)) return { skip: `he never ran after A over the border (y ${left})` };
  if (walked && !sent) return { skip: 'he walked home by himself before B came: the old code could pass too' };
  const home = ys.some((y) => y > BORDER_Y);
  assert.ok(home, ys.length ? `he stands where A left him, y ${Math.round(ys[0])}, and not at home` : 'nobody is there for B');
  return sent ? {} : { skip: 'he was at home, but the server did not put him there: the old code could pass too' };
}

const isCell = (cell) => new RegExp(`^${cell}$`, 'i');
const lineTo = (p, cell) => `Player->PositionCell ${p.x} ${p.y} ${p.z} 0 "${cell}"`;
/** Every change of him on A's screen, by the page's own clock (a look from here takes longer than some of them last). */
const RECORD = `(function(){var w=window.__s2177={seen:[]};w.timer=setInterval(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(ORAN)}];`
  + `var s=!r?'gone':r.dead===true?'dead':'up',l=w.seen[w.seen.length-1];if(!l||l.s!==s)w.seen.push({s:s,t:Date.now()});},100);return 1;})()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (Oran would be the shared NPC)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const a = await v.need('A takes the writ', async () => {
      const c = await ctx.launchClient('writ', '', { ...BOOT, startCell: HALL });
      await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
      await c.waitFor(standingExpr(ENO), 120_000, `A sees ${ENO}`);
      ctx.log(`SEAM (${c.name}): more health`);
      maxHp[c.name] = await toughen(ctx, c, 2);
      await c.cmd(`gvar:${MARK}:${MARKS.a}`);
      await converse(ctx, c, ENO, [{ topic: JOIN }, { choice: 1, expectInfo: JOINED }]);
      assert.ok(await stageWithin(c, QUEST, 10, 30_000), `${QUEST} is not 10`);
      return c;
    });
    const stops = [keepFull(ctx, a)];
    let b = null;
    const oran = async () => {
      const lines = () => a.logMatches(UP_AGAIN).length;
      const mode = async () => String(await a.eval('window.omw.state.uiMode||""'));
      const opens = async (when) => {
        await a.cmd(`activate:${ORAN}`);
        for (const end = Date.now() + 10_000; Date.now() < end && await mode() !== 'Container';) await ctx.sleep(200);
        assert.equal(await mode(), 'Container', `${when} the body does not open`);
        await a.cmd('svc:close:Container');
        await a.waitFor('String(window.omw.state.uiMode||"") !== "Container"', 10_000, 'the window closes');
      };
      const kill = await v.need('A kills him', async () => {
        ctx.log(`SEAM (${a.name}): to ${ORAN} by PositionCell`);
        await scriptMove(ctx, a, ENO, lineTo(AT_ORAN, CLUB), isCell(CLUB), 'beside Oran');
        await a.waitFor(standingExpr(ORAN), 120_000, `${ORAN} stands there for A`);
        await a.eval(RECORD);
        const before = lines(), at = Date.now();
        const seen = async () => JSON.parse(await a.eval('JSON.stringify(window.__s2177.seen)'));
        const since = (event) => srvEvents(ctx, event, 1e9).filter((e) => Date.parse(e.ts) >= at);
        const book = () => since('phase.phase_copy_death').find((e) => String(e.recordId).toLowerCase() === ORAN && (e.names ?? []).includes(a.name));
        // The page's rows are newer only every so often: up again 0.2 s after his death he may never read dead there.
        const fell = async () => (await seen()).some((x, i) => i > 0 && x.s !== 'up') || lines() > before || !!book();
        for (let blow = 1; blow <= 4 && !await fell(); blow++) { // never one more once he fell: he may be up again (1482)
          await a.cmd(`hitn:${ORAN}:400`);
          for (const end = Date.now() + 6_000; Date.now() < end && !await fell();) await ctx.sleep(200);
        }
        assert.ok(await fell(), `${ORAN} did not die of four blows`);
        await ctx.sleep(WATCH_MS);
        const now = Number(await a.eval('Date.now()')), all = await seen();
        const down = all.findIndex((x, i) => i > 0 && x.s !== 'up'), first = down < 0 ? all.length - 1 : down;
        const t0 = down < 0 ? now - WATCH_MS : all[first].t; // never dead on this screen: one entry, 'up', from the blow on
        noDeath(ctx, a.name, 'beside him');
        // 28 December (r-s2177): he falls in a fight of A's own (phase/fork.ts), a copy only A sees. There the simulator has no copy to stand up again.
        const own = since('phase.fork_killed').find((e) => String(e.refId).toLowerCase() === ORAN), booked = book() ?? own;
        const asked = own ?? (booked && since('world.revive_done').find((e) => e.refKey === booked.refKey));
        const k = { seen: all.slice(first).map((x) => ({ s: x.s, ms: Math.max(0, x.t - t0) })), until: now - t0, applied: lines() - before, booked, asked };
        ctx.log(`  on A's screen: ${JSON.stringify(k.seen)}; ${k.applied} revive lines in A's console; ${QUEST} reads ${await stageOf(a, QUEST)}`);
        ctx.log(`  the server: ${JSON.stringify(booked ?? null)}; the simulator's copy stands again: ${JSON.stringify(asked ?? null)}`);
        return k;
      });
      if (!kill.booked) { for (const n of [1482, 1483]) v.skip(n, 'the server did not book his death as A\'s alone'); return; }
      if (!kill.asked) v.skip(1482, 'the simulator never stood its copy up again: the old code would pass too');
      else await v.beat([1482], 'he stays down', async () => staysDown(kill));
      const lay = await v.beat([1483], `${Math.round(WATCH_MS / 1000)} s beside the body`, async () => staysThere(kill));
      if (lay) await v.beat([1483], 'the body opens and gives up its ring', async () => {
        await opens('beside it');
        await a.eval("window.omw.state.lootTest = ''; 1");
        await a.cmd(`loot:${ORAN}:${RING}`);
        await a.waitFor('String(window.omw.state.lootTest||"") !== ""', 15_000, 'the take is answered');
        await ctx.sleep(3_000); // a refused take is given back
        assert.equal(await countOf(a, RING), 1, `the ring is not in the pack (${await a.eval('window.omw.state.lootTest')})`);
      });
      await v.beat([1483], 'after coming back', async () => {
        ctx.log(`SEAM (${a.name}): away and back by PositionCell`);
        await scriptMove(ctx, a, VIA, lineTo(AT_ENO, HALL), isCell(HALL), 'back at Eno');
        await a.waitFor(standingExpr(ENO), 60_000, `A sees ${ENO}`);
        await scriptMove(ctx, a, ENO, lineTo(AT_ORAN, CLUB), isCell(CLUB), 'at the body again');
        await a.waitFor(standingExpr(VIA), 60_000, `A sees ${VIA}`);
        await ctx.sleep(5_000);
        const row = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[ORAN] ?? null;
        assert.ok(row, 'the body is not there');
        assert.equal(row.dead, true, 'he stands there alive');
        await opens('after coming back');
      });
    };
    const rowIn = async (c, rec) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec] ?? null;
    const hours = async () => Number(JSON.parse(String(await a.eval('window.omw.state.gameTime||"{}"')) || '{}').abs);
    const ground = (p) => `Player->Position ${p.x} ${p.y} ${p.z} 0`;
    const cow = async () => {
      await stageByHook(ctx, a, COW_QUEST, 10, 'the order to kill the breeding netches');
      const via = await a.eval(standingExpr(ENO)) ? ENO : VIA;
      ctx.log(`SEAM (${a.name}): over the border from ${COW} by Position`);
      await scriptMove(ctx, a, via, ground(AT_OVER), isCell(COW_FELL), 'over the border from her');
      await a.waitFor(standingExpr(COW), 60_000, `A sees ${COW}`);
      let row = null;
      for (let blow = 0; blow < 3 && !(Number(row?.y) > BORDER_Y + 100); blow++) { // she comes on sight; a scratch if she does not
        for (const end = Date.now() + 20_000; Date.now() < end && !(Number((row = await rowIn(a, COW))?.y) > BORDER_Y + 100);) await ctx.sleep(500);
        if (!(Number(row?.y) > BORDER_Y + 100)) await a.cmd(`hitn:${COW}:1`);
      }
      ctx.log(`  she stands at ${JSON.stringify(row && { x: row.x, y: row.y, hp: row.hp })}; the border is y ${BORDER_Y}`);
      if (!(Number(row?.y) > BORDER_Y + 100)) { v.skip(1468, 'she never followed A over the border'); return; }
      const fell = async () => Object.entries((await stored(ctx, MARKS.a)).facts ?? {}).filter(([, f]) => f?.[COW_REF]?.t === 'dead').map(([cell]) => cell);
      let cells = [];
      for (let blow = 0; blow < 5 && !cells.length; blow++) {
        await a.cmd(`hitn:${COW}:400`);
        for (const end = Date.now() + 8_000; Date.now() < end && !(cells = await fell()).length;) await ctx.sleep(500);
      }
      const died = await hours();
      ctx.log(`  she is dead for A in ${JSON.stringify(cells)}, at game hour ${died}`);
      const drawn = { left: NaN, sent: false, ys: [] };
      if (!cells.includes(COW_FELL)) v.skip(1468, deadAtHomeToo({ fell: cells, b: [], a: [] }).skip);
      try {
        ctx.log(`SEAM (${a.name}): back over the border by Position, for ${BULL} to run after`);
        await scriptMove(ctx, a, BULL, ground(AT_COW), isCell(COW_HOME), "on the cow's side");
        const y = async () => Number((await rowIn(a, BULL))?.y ?? NaN);
        for (let blow = 0; blow < 3 && !((drawn.left = await y()) < BORDER_Y - 100); blow++) {
          for (const end = Date.now() + 15_000; Date.now() < end && !((drawn.left = await y()) < BORDER_Y - 100);) await ctx.sleep(500);
          if (!(drawn.left < BORDER_Y - 100)) await a.cmd(`hitn:${BULL}:1`);
        }
        ctx.log(`  ${BULL} runs after A: y ${drawn.left}, the border is y ${BORDER_Y}`);
      } catch (e) { ctx.log(`  ${BULL} was not drawn off: ${String(e?.message ?? e).split('\n')[0]}`); }
      if (!cells.includes(COW_FELL) && !(drawn.left < BORDER_Y)) { v.skip(1472, drawnOffHome(drawn).skip); return; }
      const leftAt = Date.now();
      ctx.log(`SEAM (${a.name}): away by PositionCell, until the two hours are over`);
      await scriptMove(ctx, a, BULL, lineTo(AT_ENO, HALL), isCell(HALL), 'away from her');
      b = await ctx.launchClient('other', '', { ...BOOT, startCell: HALL });
      await b.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'B is settled');
      await b.waitFor(standingExpr(ENO), 120_000, `B sees ${ENO}`);
      maxHp[b.name] = await toughen(ctx, b, 2);
      stops.push(keepFull(ctx, b));
      for (const end = Date.now() + 8 * 60_000; Date.now() < end && !(await hours() >= died + RESET_H);) await ctx.sleep(2_000);
      const seen = { fell: cells, b: [], a: [] };
      const atHome = (x) => x && x.dead !== true && Number(x.y) < BORDER_Y;
      // His first rows on B's screen, by the page's own clock: he runs at B next.
      await b.eval(`(function(){var w=window.__bull={ys:[],t:0};setInterval(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(BULL)}];`
        + `if(!r||r.dead===true)return;w.t=w.t||Date.now();if(Date.now()-w.t<6000)w.ys.push(Number(r.y));},100);return 1;})()`);
      for (let trip = 0; trip < 2 && !seen.b.some(atHome); trip++) { // she rises when somebody comes, and goes home
        if (trip) await scriptMove(ctx, b, BULL, lineTo(AT_ENO, HALL), isCell(HALL), 'B away again');
        ctx.log(`SEAM (${b.name}): to her home by Position`);
        await scriptMove(ctx, b, ENO, ground(AT_COW), isCell(COW_HOME), 'B at her home');
        for (const end = Date.now() + 40_000; Date.now() < end && !atHome(seen.b.at(-1));) { await ctx.sleep(500); seen.b.push(await rowIn(b, COW)); }
      }
      ctx.log(`  B, who had no part in it, sees at her home: ${JSON.stringify(seen.b.at(-1) ?? null)}, game hour ${await hours()}`);
      // The cow may be on the screen a second after B came, and he a few seconds later (r-s2177: 1472 was judged after four).
      for (const end = Date.now() + 25_000; Date.now() < end && !(await b.eval('window.__bull.t > 0 && Date.now() - window.__bull.t > 6000'));) await ctx.sleep(500);
      if (!(await b.eval('window.__bull.t > 0'))) { // 28 December (r-s2177c): on nobody's screen for 90 s, and then he fought: is he gone, dead or switched off?
        ctx.log(`SEAM (${b.name}): to his own place by Position`);
        await scriptMove(ctx, b, COW, ground(AT_BULL), isCell(COW_FELL), 'B at his home');
        for (let i = 0; i < 24 && !(await b.eval('window.__bull.t > 0')); i++) {
          if (i % 4 === 0) ctx.log(`  not standing for B, ${i * 5} s: listed ${JSON.stringify(await rowIn(b, BULL))}, switched off ${await b.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbeOff||"{}")[${JSON.stringify(BULL)}]||null)`)}`);
          await ctx.sleep(5_000);
        }
        ctx.log(`  then: ${JSON.stringify(await rowIn(b, BULL))}`);
        await ctx.sleep(6_000);
      }
      drawn.ys = JSON.parse(await b.eval('JSON.stringify(window.__bull.ys)'));
      const put = srvEvents(ctx, 'world.drawn_off_home', 1e9).filter((e) => Date.parse(e.ts) >= leftAt && e.refKey === BULL_REF);
      drawn.sent = put.length > 0;
      drawn.walked = srvEvents(ctx, 'world.actor_home', 1e9).some((e) => Date.parse(e.ts) >= leftAt && e.refKey === BULL_REF);
      ctx.log(`  ${BULL} on B's screen: y ${drawn.ys[0] ?? 'never seen'} at first, ${drawn.ys.at(-1) ?? ''} last; the server: ${JSON.stringify(put[0] ?? null)}`);
      if (!(drawn.left < BORDER_Y)) v.skip(1472, drawnOffHome(drawn).skip);
      else {
        let skip;
        try { ({ skip } = drawnOffHome(drawn)); if (skip) v.skip(1472, skip); else v.ok(1472, 'the server put him home, and B sees him there'); }
        catch (e) { v.fail(1472, e.message); }
      }
      if (!cells.includes(COW_FELL)) return;
      if (seen.b.some(atHome)) {
        ctx.log(`SEAM (${a.name}): to her home by Position`);
        await scriptMove(ctx, a, ENO, ground(AT_COW), isCell(COW_HOME), 'A at her home');
        await a.waitFor(standingExpr(BULL), 60_000, `A sees ${BULL}, so whoever is there is on the screen`);
        for (const end = Date.now() + 10_000; Date.now() < end; await ctx.sleep(500)) seen.a.push(await rowIn(a, COW));
        ctx.log(`  A sees: ${JSON.stringify(seen.a.at(-1))}; B now: ${JSON.stringify(await rowIn(b, COW))}; dead for A in ${JSON.stringify(await fell())}`);
      }
      const { skip } = deadAtHomeToo(seen);
      if (skip) v.skip(1468, skip); else v.ok(1468, 'not at her home for A; B sees her there');
    };
    try {
      if (process.env.S2177_ONLY === '1472') for (const n of [1482, 1483]) v.skip(n, 'not asked for (S2177_ONLY=1472)');
      else await oran();
      if (process.env.S2177_ONLY === '1482') for (const n of [1468, 1472]) v.skip(n, 'not asked for (S2177_ONLY=1482)');
      else try { await cow(); } catch (e) {
        if (e?.code === 'ERR_ASSERTION' && /stands at home for A/.test(e.message)) v.fail(1468, e.message);
        else v.skip(1468, `the way there failed: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`);
      }
    } finally { for (const stop of stops) await stop(); }
    const errs = a.luaErrors().concat(b?.luaErrors() ?? []);
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
