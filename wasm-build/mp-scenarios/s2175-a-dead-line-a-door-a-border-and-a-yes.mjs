// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2175: WHAT YOU DO WHILE THE CONNECTION IS DEAD, IN ANOTHER CELL (findings 1441, 1442, 1443). One player, two dead lines.
//   1. In Seyda Neen the line dies. A goes into Arrille's Tradehouse and drops a dagger there. The line comes back: A still stands
//      in the tradehouse (1441), and the server knows the dagger lying there (1443). Before: A was outside again; and with
//      1441 alone the dagger was "out of reach", for it was said before the page's cell.
//   2. Beside Botrir (13,9) the line dies as A is asked for the answer. A offers to help, says goodbye and goes 2,800 u south, over
//      the edge into 13,8. The line comes back: A still stands there (1441), and Botrir comes after A (1442). Before: A was put
//      back beside him, and he stood there for good with the journal at 30.
//   3. (finding 1505, OT3-2825) The line goes and the page dials in vain. In between a quest moves on (a script's timer, the last answer before the page
//      paused). The line comes back: the journal and the server's record both have the later stage. Before: the earlier one.
// THE DEAD LINE of 1 and 2 is s2018's: every frame the page sends is swallowed, then the socket goes (netdrop) and the same page resumes.
// SEAMS (logged): the ways by Position and PositionCell; the dagger given; the two stages of 3 by the quest: hook, the failed dials by a socket to a closed port. The talk, the topic and the answer are played.
// NOT JUDGED instead of a verdict: the server heard the answer or the drop before the line was cut; the page did not resume.
// RETAIL DATA + managed peer + TEST_HOOKS + phase tables; script classes ON or OFF. Images: engine AND server with "CL (OT3-2658)",
// "CL (OT3-2671" and both commits "CL (OT3-2662)": with the first alone (no "second half") Botrir is told to come and stands there, A being too far. About 8 minutes. Unrun at commit.
import assert from 'node:assert/strict';
import { converse, scriptMove } from './_contract.mjs';
import { heldByPeer } from './_dayone.mjs';
import { choose, goodbye } from './_dialogue.mjs';
import { countOf, countUntil, give, poseOf, storedDocs, toughen } from './_journey.mjs';
import { BOOT, RETAIL, peerLines, realTables, srvEvents } from './_phase.mjs';
import { stageNow, stageWithin, storedStage } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { AFTER, AT_HOME, HAIL, HOME, NEAR, STORY, TOPIC, TOWN, VIA, WHO, YES } from './s2169-back-home-before-your-companion.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;

export const HOUSE = "Seyda Neen, Arrille's Tradehouse", INSIDE = { x: -257, y: -100, z: 135 }; // s2133's landing
export const ITEM = 'iron dagger', SOUTH = '13,8', OVER = { x: 108800, y: 73200, z: 1000 };
export const HOLD_MS = 10_000, STAY = 700;
export const QUEST = 'a1_2_antabolisinformant', EARLIER = 10, LATER = 20; // s391's quest, no part of Botrir's
export const CLAIMS = {
  1441: 'where you went on the dead line is where you are after it, behind a door and over the edge of a cell',
  1442: 'whoever agreed to come along on the dead line comes along',
  1443: 'what you put down in another cell on the dead line lies there for the server too',
  1505: 'a quest that moves on while the page dials again stays where it went, on the page and on the server',
};

/** The place after the line is back. `seen`: [{ cell, d }] once a second; d = how far from where A stood as the line came back. */
export function stayed(seen, want) {
  assert.ok(seen.length > 0, 'nothing was seen');
  for (const [i, s] of seen.entries()) {
    assert.match(s.cell, want, `${i} s after the line came back A is in "${s.cell}"`);
    assert.ok(s.d <= STAY, `${i} s after the line came back A stands ${Math.round(s.d)} u from there`);
  }
}
/** The dagger. `named` = the server's name for one is on the page, `pack` = how many A carries. */
export function lies({ named, pack }) {
  assert.ok(named, `the server does not know the dagger A dropped (A carries ${pack})`);
  assert.equal(pack, 0, 'the dagger is back in the pack');
}
/** Botrir. `claimed` = the server let him follow A; `row` = actorProbe's in A's cell, `d` = how far. */
export function came({ claimed, row, d }) {
  assert.ok(claimed, 'the server never heard that he comes along');
  assert.ok(row, `he never came over to ${SOUTH}`);
  assert.ok(row.dead !== true, 'he is dead');
  assert.ok(d <= NEAR, `he stands ${Math.round(d)} u from A`);
}
/** The quest. `dials` = how many the page tried after the stage was written and before the line was back. */
export function moved({ dials, page, record }) {
  assert.ok(dials >= 1, 'nothing was tested: the page did not dial between the stage and the return');
  assert.equal(page, LATER, `the journal is at ${page} after the return, not at ${LATER}`);
  assert.equal(record, LATER, `the server's record is at ${record}, not at ${LATER}`);
}
/** In the page: while `shut`, a new socket goes to a port nobody listens on. Counts the dials. */
export const SHUT = `(function(){if(window.__s2175d)return 1;var W=window.WebSocket,D=window.__s2175d={shut:false,dials:0};
window.WebSocket=new Proxy(W,{construct:function(T,a){if(!D.shut)return Reflect.construct(T,a);D.dials++;return Reflect.construct(T,['ws://127.0.0.1:65534/'].concat(a.slice(1)));}});return 1;})()`;

const position = (p) => `Player->Position ${p.x} ${p.y} ${p.z} 0`;
const JOINED = (id) => `window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${id}`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (Botrir would be the shared NPC)'); return; }
  if (!ctx.startSimPeer(TOWN)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const a = await ctx.launchClient('dead-a', '', BOOT);
    const said = (event, since) => srvEvents(ctx, event, 1e9).filter((e) => Date.parse(e.ts) >= since);
    const allSaid = () => a.waitFor('window.omw.state.outboxDepth === "0"', 60_000, 'the server has everything');
    /** From here the server hears nothing. Returns when. */
    const cut = async () => {
      await a.eval(`(function(){if(!window.__s2175){window.__s2175={mute:false,lost:0};var o=WebSocket.prototype.send;WebSocket.prototype.send=function(d){if(window.__s2175.mute){window.__s2175.lost++;return;}return o.call(this,d);};}window.__s2175.mute=true;window.__s2175.lost=0;return 1;})()`);
      ctx.log('the line is dead: nothing A does reaches the server');
      return Date.now();
    };
    /** The socket goes, the page resumes. A reason why nothing can be judged, or null. */
    const mend = async () => {
      const id = Number(await a.eval('window.omw.state.playerId')), lost = Number(await a.eval('window.__s2175.lost'));
      await a.eval('window.__s2175.mute = false; 1');
      await a.cmd('netdrop');
      await a.waitFor(JOINED(id), 90_000, 'A is back in the world on a new session');
      const path = await a.eval('window.omw.state.authPath');
      ctx.log(`the line is back (${path}); ${lost} frames were lost`);
      return path !== 'resume' ? `the page came back by "${path}", not on its session` : lost === 0 ? 'no frame was lost: the line was not dead' : null;
    };
    const watch = async () => {
      const seen = [], from = await poseOf(a);
      for (const end = Date.now() + HOLD_MS; Date.now() < end; await ctx.sleep(1_000)) {
        const p = await poseOf(a);
        seen.push({ cell: String(await a.eval('String(window.omw.state.cell||"")')), d: p && from ? Math.hypot(p.x - from.x, p.y - from.y) : Infinity });
      }
      ctx.log(`  after the line: ${JSON.stringify(seen)}; held for the cell: ${JSON.stringify(srvEvents(ctx, 'outbox.held_for_cell', 1e9).slice(-1))}`);
      return seen;
    };

    await v.need('A is in Seyda Neen', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
      await heldByPeer(a, TOWN);
      ctx.log('SEAM: A made tougher (wild animals around 13,9), and given a dagger');
      await toughen(ctx, a, 4);
      await give(ctx, a, ITEM);
      await allSaid();
      await ctx.sleep(4_000); // the pack's own report
    });

    // ---- 1. a door
    let why = null;
    await v.need('through a door on a dead line', async () => {
      const since = await cut();
      ctx.log('SEAM: into the tradehouse by PositionCell');
      await scriptMove(ctx, a, VIA, `Player->PositionCell ${INSIDE.x} ${INSIDE.y} ${INSIDE.z} 0 "${HOUSE}"`, /arrille/i, 'in the tradehouse');
      await a.cmd(`drop:${ITEM}`);
      assert.equal(await countUntil(ctx, a, ITEM, (n) => n === 0, 15_000), 0, 'SETUP, not a verdict: the dagger did not leave the pack');
      await ctx.sleep(2_000);
      why = await mend();
      ctx.log(`  the door's leg took ${Math.round((Date.now() - since) / 1000)} s`);
    });
    if (why) { v.skip(1441, why); v.skip(1443, why); } else {
      await v.beat([1441], 'behind the door', async () => stayed(await watch(), /arrille/i));
      await v.beat([1443], 'the dagger in the tradehouse', async () => {
        const named = `Object.values(JSON.parse(window.omw.state.netObjects||"{}")).includes(${JSON.stringify(ITEM)})`;
        await a.waitFor(named, 30_000, 'the server names the dagger').catch(() => {});
        lies({ named: await a.eval(named), pack: await countOf(a, ITEM) });
      });
    }

    // ---- 2. a yes, and the edge of a cell
    await v.need('A asks Botrir', async () => {
      await allSaid();
      ctx.log('SEAM: to Botrir by Position');
      await scriptMove(ctx, a, 'arrille', position(AT_HOME), /^13,9$/, 'beside Botrir');
      await heldByPeer(a, HOME);
      await converse(ctx, a, WHO, [{ greets: HAIL }, { topic: TOPIC, expectInfo: STORY }], { keepOpen: true });
      await allSaid();
    });
    let since = 0;
    await v.need('the answer on a dead line', async () => {
      since = await cut();
      await choose(a, 1, { expectInfo: YES });
      await goodbye(a);
      await a.waitFor('/^sent:[0-9]/.test(String(window.omw.state.followClaim||""))', 20_000, 'SETUP, not a verdict: the page never said that he follows');
      ctx.log(`SEAM: over the edge into ${SOUTH} by Position`);
      await scriptMove(ctx, a, WHO, position(OVER), /^13,8$/, 'over the edge');
      why = said('phase.escort', since).length ? 'the server heard the answer before the line was cut' : await mend();
    });
    if (why) { v.skip(1441, why); v.skip(1442, why); } else {
      await v.beat([1441], 'over the edge of the cell', async () => stayed(await watch(), /^13,8$/));
      await v.beat([1442], 'Botrir comes along', async () => {
        let seen;
        for (const end = Date.now() + 90_000; ; await ctx.sleep(1_000)) {
          const row = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[WHO] ?? null, me = await poseOf(a);
          seen = { claimed: said('phase.escort', since).length > 0, row, d: row && me ? Math.hypot(row.x - me.x, row.y - me.y) : Infinity };
          if ((seen.claimed && row && seen.d <= NEAR) || Date.now() > end) break;
        }
        ctx.log(`  Botrir: ${JSON.stringify(seen)}; the simulator: ${JSON.stringify(peerLines(ctx).filter((l) => l.includes('aimAt') && l.toLowerCase().includes(WHO)).slice(-2))}`);
        came(seen);
      });
      await v.beat([1442], 'and he answers there', () => converse(ctx, a, WHO, [{ topic: TOPIC, expectInfo: AFTER }]));
    }

    // ---- 3. a quest that moves on while the page dials
    const D = async () => JSON.parse(await a.eval('JSON.stringify(window.__s2175d||{})'));
    let dials = 0;
    why = null;
    try {
      ctx.log(`SEAM: ${QUEST} to ${EARLIER} by the quest: hook, on a living line`);
      await a.cmd(`quest:${QUEST}:${EARLIER}`);
      assert.ok(await stageWithin(a, QUEST, EARLIER, 30_000), `the journal never read ${EARLIER}`);
      await allSaid();
      const id = Number(await a.eval('window.omw.state.playerId'));
      await a.eval(SHUT);
      await a.eval('window.__s2175d.shut = true; 1');
      await a.cmd('netdrop');
      await a.waitFor('window.__s2175d.dials >= 1 && window.omw.state.state !== "Joined"', 30_000, 'the line is gone and a dial has failed');
      ctx.log(`SEAM: ${QUEST} to ${LATER} by the quest: hook, while the page dials`);
      await a.cmd(`quest:${QUEST}:${LATER}`);
      await ctx.sleep(2_000); // the page has taken the command; its journal is mirrored only once the line is back
      const at = (await D()).dials;
      await a.waitFor(`window.__s2175d.dials >= ${at + 1}`, 60_000, 'one more dial has failed');
      dials = (await D()).dials - at;
      await a.eval('window.__s2175d.shut = false; 1');
      await a.waitFor(JOINED(id), 120_000, 'A is back in the world on a new session');
      const path = await a.eval('window.omw.state.authPath');
      ctx.log(`the line is back (${path}) after ${(await D()).dials} failed dials`);
      if (path !== 'resume') why = `the page came back by "${path}", not on its session`;
    } catch (e) { why = `the scene was not reached: ${String(e?.message ?? e).split('\n')[0]}`; }
    if (why) v.skip(1505, why); else await v.beat([1505], 'the quest that moved on', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is synced after the return');
      await ctx.sleep(3_000); // the older stage of the server would be written into the journal here
      const record = async () => { for (const d of await storedDocs(ctx)) { const n = storedStage(d, QUEST); if (n !== undefined) return n; } return null; };
      let seen;
      for (const end = Date.now() + 30_000; ; await ctx.sleep(2_000)) { // the record is written every few seconds
        seen = { dials, page: await stageNow(a, QUEST), record: await record() };
        if (seen.record === LATER || Date.now() > end) break;
      }
      ctx.log(`  the quest: ${JSON.stringify(seen)}`);
      moved(seen);
    });
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
