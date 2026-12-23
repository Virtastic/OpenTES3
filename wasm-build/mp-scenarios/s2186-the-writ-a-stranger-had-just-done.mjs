// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2186: STRANGERS HAVE JUST KILLED THE ONE YOU WERE SENT FOR (OT3-1063 finding 1470, OT3-2682). Odaishah Yasalmibaal attacks on
// sight, so he dies in the shared world; for the next player with the writ he lay there dead for four minutes. Three browsers and
// six protocol bots, nobody in a party, all in his yurt. About 9 minutes.
//   VERDICT 14701  THE NEXT ONE: A, without the writ, kills him. B, with it, comes in seconds later: he stands before B within 30 s,
//                  B kills him, and MT_WritYasalmibaal goes to 80 or 90.
//   VERDICT 14702  NOBODY ELSE: while he stands before B, A (the killer) and C (who only stood by) see him dead or gone, and lose no health.
//   VERDICT 14703  THE ONE WHO STOOD BY: C goes out, gets the writ, comes back: he stands for C too, and C's kill counts.
//   VERDICT 14704  AND NO MORE: once C is done he stands up for nobody.
// WITHOUT THE FIX 14701 FAILS (a corpse for B). The server's own line (world.wanted_rises) must say that he rose for the writ:
// without it a beat read as "he stood there" would prove nothing.
// SEAMS (logged): the writ (stage 10) by the quest: hook (Eno's lines: s485, s1162), PositionCell for every trip, hitn: blows.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: he strikes B alone when he rises; three pages in one small yurt keep up with a fight.
// IMAGES: a peer image (server and tables) with the commit "OT3-2682: finding 1470"; the engine needs nothing new.
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS. Pinned to the retail master by server/test/s2186plan.test.ts. Unrun.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { BOOT, ROOT, deadOrGoneExpr, hitUntil, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, inCellExpr, toughen } from './_journey.mjs';
import { playerHp } from './_sides.mjs';
import { jump, skipped, stageByHook, stageNow } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { DONE, HOME, ORDERED, WRITS } from './s2167-kill-and-gone-before-the-body-lies-still.mjs';

export const BOTS = 6;
export const WRIT = WRITS.yurt;
export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
// The bots carry no content list and share one address (as s216).
export const serverRules = '\n[content]\nenforce = "off"\n\n[limits]\nmaxConnsPerIp = 64\nloginPerMinPerIp = 100000\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000; // three boots included; the play itself is about 5 minutes
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: whom a quest wants dead comes from the real tables (play/mwdata scan)'); return; }
  const v = verdicts(ctx, {
    14701: 'the target a stranger had just killed stands for the one with the writ, and their kill counts (finding 1470)',
    14702: 'the killer and a bystander keep the body and are left alone (finding 1470)',
    14703: 'the bystander can do the same writ afterwards (finding 1470)',
    14704: 'when nobody needs it any more it stays down (finding 1470)',
  });
  const rose = () => srvEvents(ctx, 'world.wanted_rises').filter((e) => String(e.cellKey).toLowerCase() === WRIT.cell.toLowerCase() && e.refId === WRIT.npc).length;
  let soak;
  try {
    await v.play(async () => {
      const [a, b, c] = await Promise.all(['w-killer', 'w-writ', 'w-beside'].map((n) => ctx.launchClient(n, '', { ...BOOT, startCell: HOME.cell })));
      await v.need('three strangers in the hall', async () => {
        for (const x of [a, b, c]) {
          await x.waitFor('window.omw.state.journalSynced === "true"', STEP, `${x.name}: journal synced`);
          await x.waitFor(standingExpr(HOME.via), 180_000, `${x.name} sees ${HOME.via}`);
        }
        await Promise.all([a, b, c].map((x) => toughen(ctx, x, 2)));
      });
      const go = (x, why) => jump(ctx, x, HOME.via, WRIT.cell, WRIT.at, why);
      const kill = async (x) => {
        const n = await hitUntil(ctx, x, WRIT.npc, deadOrGoneExpr(WRIT.npc), { dmg: 300, budgetMs: 60_000 });
        assert.ok(n > 0, `${x.name} could not kill ${WRIT.npc} in 60 s (${n})`);
      };
      const counted = async (x) => {
        let st = null;
        for (const until = Date.now() + 60_000; Date.now() < until && !DONE.includes(st = await stageNow(x, WRIT.quest));) await ctx.sleep(1_000);
        assert.ok(DONE.includes(st), `${x.name} killed ${WRIT.npc} and ${WRIT.quest} still reads ${st} after 60 s`);
        ctx.log(`  ${x.name}: ${WRIT.quest} ${st}`);
      };
      const rises = async (x, before) => {
        const t0 = Date.now();
        await x.waitFor(standingExpr(WRIT.npc), 30_000, `${WRIT.npc} never stood before ${x.name}: a corpse for somebody with the writ`);
        assert.ok(rose() > before, `${WRIT.npc} stands before ${x.name}, but the server never stood him up for the writ`);
        ctx.log(`  he stands before ${x.name} ${Math.round((Date.now() - t0) / 1000)} s after they came in`);
      };

      await v.need('the yurt is full', async () => {
        soak = spawn(NPX, ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', WRIT.cell.toLowerCase(), '--bots', String(BOTS), '--minutes', '7'],
          { cwd: join(ROOT, 'server'), stdio: 'ignore' });
        for (const until = Date.now() + 60_000; (await ctx.serverStatus()).players.length < 3 + BOTS; await ctx.sleep(1_000)) assert.ok(Date.now() < until, 'the bots did not all come in');
        await go(c, 'C only stands by'); await go(a, 'A has no writ');
        await a.waitFor(standingExpr(WRIT.npc), LONG, `A sees ${WRIT.npc}`);
      });
      await stageByHook(ctx, b, WRIT.quest, ORDERED, "Eno Hlaalu's order");
      const first = rose();
      await v.need('A kills him', () => kill(a));

      // --- 1 and 2: B comes in; A and C still stand there.
      let up = false;
      await v.beat([14701], 'B, seconds later', async () => { await go(b, 'the way there is not played'); await rises(b, first); up = true; });
      if (up) {
        await v.beat([14702], 'A and C beside B', async () => {
          const hp = async (x) => Number(await playerHp(x)());
          const had = [await hp(a), await hp(c)];
          assert.ok(had.every((n) => n > 0), `no health to compare (${had.join(', ')})`);
          for (let i = 0; i < 6; i++) {
            for (const x of [a, c]) assert.ok(await x.eval(deadOrGoneExpr(WRIT.npc)), `${x.name} sees ${WRIT.npc} stand up again`);
            await ctx.sleep(1_000);
          }
          const now = [await hp(a), await hp(c)];
          assert.ok(now.every((n, i) => n >= had[i] - 1), `A and C had ${had.join(' and ')} health, now ${now.join(' and ')}`);
        });
        await v.beat([14701], "B's own kill", async () => { await kill(b); await counted(b); });
      }

      // --- 3: C had the body before them; now they are sent for him too.
      const second = rose();
      const done = await v.beat([14703], 'C, out and in again with the writ', async () => {
        await jump(ctx, c, WRIT.via, HOME.cell, HOME.at, 'the way back is not played');
        await c.waitFor(inCellExpr(HOME.cell), LONG, 'C in the hall');
        await stageByHook(ctx, c, WRIT.quest, ORDERED, "Eno Hlaalu's order");
        await ctx.sleep(5_000); // two passes of the server: what was lent to C goes back
        await go(c, 'the way there is not played');
        await rises(c, second);
        await kill(c);
        await counted(c);
      });
      if (!done) { v.skip(14704, 'C still needs him'); return; }

      // --- 4: everybody with the writ is done. (The bots never had it.)
      await v.beat([14704], '20 s more', async () => {
        const last = rose();
        await ctx.sleep(20_000);
        assert.equal(rose(), last, `${WRIT.npc} stood up again although nobody needs him`);
      });
      assert.deepEqual([a, b, c].flatMap((x) => x.luaErrors()), [], 'no Lua error');
    });
  } finally { if (soak && soak.exitCode === null) soak.kill('SIGTERM'); }
}
