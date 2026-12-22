// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1764: A QUEST VICTIM EVERYBODY SHARES STANDS AGAIN FOR THE NEXT PLAYER (OT3-933, finding 500), for two strangers. A hostile
// quest target (AI Fight 80 or more) is one body for the whole world; dead for its killers, it is back for everybody else
// after 2 game hours. The ids, read from Morrowind.esm (pinned by server/test/s1764plan.test.ts):
//   1. Tharer Rotheloth (Molag Mar, Temple), "delvam andarys": TT_Mawia 10 for both. B stays in the temple.
//   2. A kills Delvam Andarys (Mawia) and the Dreugh Warlord (Koal Cave), gives the wax at the Shrine of the Ruddy Man
//      (TT_RuddyMan 100) and holds dreugh_cuirass_ttrm: the shrine asks for A's own kill. Tharer pays A (TT_Mawia 100).
//   3. B waits 2 game hours by the game clock. Until finding 500 the Warlord stayed down for 72.
//   4. B finds both standing, kills both, gets a cuirass of B's own and is paid too.
// SEAMS (logged): Temple rank 1 (faction:), the trips (mwscript: PositionCell), the blows (hitn:), the wax (give:), topics.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the landings are free (the Warlord's is under water, for the seconds the blows
// take); a toughened character outlasts Mawia's undead and the cave's dreugh.
// RETAIL DATA + the scanner's tables of OT3-1937 (peer rebuild) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, realTables, standingExpr } from './_phase.mjs';
import { countOf, countUntil, toughen } from './_journey.mjs';
import { findings, pair, reaches, seam, stageNow } from './_trib.mjs';
import { converse, scriptMove, seamRank } from './_contract.mjs';
import { SHRINES, pilgrimage } from './_pilgrimage.mjs';
import { RESET_REAL_MS, SHARED_RESET_HOURS } from './_qmrun.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000; // one wait of 2 game hours

export const THARER = 'tharer rotheloth', TOPIC = 'delvam andarys', Q = 'tt_mawia', CUIRASS = 'dreugh_cuirass_ttrm';
export const INFO = { sent: '2825345461555910156', paid: '198642015546015508' };
export const TEMPLE = { cell: 'Molag Mar, Temple', via: 'saras orelu', at: [438, -78, 4], re: /^molag mar, temple$/i };
export const VICTIMS = {
  delvam: { npc: 'delvam andarys', cell: 'Mawia', via: 'bk_corpsepreperation1_o', at: [213, 1450, -488], re: /^mawia$/i },
  warlord: { npc: 'dreugh_koal', cell: 'Koal Cave', via: SHRINES.ruddyman.rec, at: [5772, 6799, -335], re: /^koal cave$/i },
};

const gameAbs = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs);
async function go(ctx, c, from, to) {
  seam(ctx, c, `the trip from ${from.cell} to ${to.cell} is not played`);
  await scriptMove(ctx, c, from.via, `Player->PositionCell ${to.at.join(' ')} 0 "${to.cell}"`, to.re, `placed in ${to.cell}`);
}
async function slay(ctx, c, v, why) {
  await c.waitFor(standingExpr(v.npc), 120_000, `${c.name} finds ${v.npc} standing in ${v.cell}${why}`);
  const k = await killUntil(ctx, c, v.npc, { dmg: 400, every: 1_500, budgetMs: 240_000 });
  assert.ok(k.n >= 0, `${c.name} never killed ${v.npc} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await c.cmd('bounty:0');
  await ctx.sleep(4_000); // the death reaches the killer's own count
  ctx.log(`ok: ${c.name} killed ${v.npc} (${k.n} blows, ${k.how})`);
}
/** Both kills, the shrine with its cuirass, and the hand-in, for one player who starts and ends in the temple. */
async function round(ctx, c, side, why) {
  const { delvam, warlord } = VICTIMS;
  await toughen(ctx, c, 4);
  await go(ctx, c, TEMPLE, delvam);
  await slay(ctx, c, delvam, why);
  await go(ctx, c, delvam, warlord);
  await slay(ctx, c, warlord, why);
  assert.equal(await countOf(c, CUIRASS), 0, `${c.name} already holds ${CUIRASS}`);
  await pilgrimage(ctx, c, 'ruddyman', warlord.via);
  assert.equal(await countUntil(ctx, c, CUIRASS, (n) => n >= 1), 1, `${c.name} killed the Warlord and the shrine gave no ${CUIRASS}`);
  await go(ctx, c, warlord, TEMPLE);
  await c.waitFor(standingExpr(THARER), 120_000, `${c.name} sees ${THARER} again`);
  await converse(ctx, c, THARER, [{ topic: TOPIC, expectInfo: INFO.paid }], { side });
  await reaches(c, Q, 100, 'Tharer hears that Delvam Andarys is dead');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('12,-8')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'sv', TEMPLE.cell);

  // --- 1. the order.
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await c.waitFor(standingExpr(THARER), 180_000, `${c.name} sees ${THARER}`);
    await seamRank(ctx, c, 'temple', 1, 's484 plays the real join');
    await converse(ctx, c, THARER, [{ topic: TOPIC, expectInfo: INFO.sent }], { side });
    await reaches(c, Q, 10, 'Tharer names Delvam Andarys');
  }

  // --- 2. A does it all.
  await round(ctx, a, 0, '');
  const abs0 = await gameAbs(b);
  assert.ok(Number.isFinite(abs0), 'the game clock is not mirrored: the wait cannot be measured');
  if ((await stageNow(b, Q)) !== 10) f.add(`A's kill and hand-in moved B's ${Q} to ${await stageNow(b, Q)}`);
  ctx.log('ok: A killed both, holds the cuirass and was paid; B is where B was');

  // --- 3. the wait.
  const late = SHARED_RESET_HOURS + 0.1;
  for (const until = Date.now() + RESET_REAL_MS; Date.now() < until && !((await gameAbs(b)) >= abs0 + late);) await ctx.sleep(10_000);
  const waited = (await gameAbs(b)) - abs0;
  assert.ok(waited >= late, `only ${waited.toFixed(2)} game hours passed in ${RESET_REAL_MS / 60_000} minutes`);

  // --- 4. B's turn.
  await round(ctx, b, Math.PI, ` ${waited.toFixed(1)} game hours after A's kill`);
  assert.equal(await countOf(a, CUIRASS), 1, "B's round changed A's cuirass");
  assert.equal(await stageNow(a, Q), 100, "B's round moved A's quest");

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('shared quest victims for two players');
  ctx.log('PASS: Delvam Andarys and the Dreugh Warlord stood again for the second player after 2 game hours, and each got the pay and a cuirass of their own');
}
