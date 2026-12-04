// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1554: A LOOSE BOOK TAKEN BESIDE ANOTHER TAKE IS CREDITED (OT3-1063 finding 073's open book lead).
// Live, 12-01 to 12-03: a minority of loose-book takes (bookskill_unarmored1 on the Seyda Neen
// lighthouse table, 1-3 s after the brandy beside it; sc_hellfire, sc_telvinscourage,
// bk_affairsofwizards, bk_falljournal_unique) reached the pack with no credit and no refusal or reach
// line, and were logged item.unexplained_increase. Every path read so far is sound; what settles it
// is a CLIENT log of one such take, which only a run gives. This scenario makes one, the live shape:
//   1. A (fresh character) stands in the lighthouse, takes the brandy (takeref:, a native take
//      request), then within 3 s activates the book (takeref:, the Book window) and presses Take.
//   2. Asserted: the book stays in the pack (no refusal took it back), the server logs a credit for
//      it (no item.unexplained_increase naming bookskill_unarmored1 or the brandy), and A's
//      stored record holds it after a relog.
//   3. On a FAIL the client's own take lines ([mp] takeref, native take, book read poll, loot) and
//      the server's item.* lines for the book are printed: that is the evidence finding 073 lacks.
// The book is Thavere Vedrano's (owned): the take is a theft, as on the live log. A bounty is fine.
// HOOKS: takeref:, bot:take, gvar:. ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: ?start lands in the
// lighthouse (s1345 uses it); the brandy's id is potion_cyro_brandy_01 (skipped, logged, when absent);
// the Book window's Take works on a skill book takeref: opened (s1122's reports).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { bot } from './_dialogue.mjs';
import { countOf, docByGlobal, relogFresh, srvMatching } from './_journey.mjs';
import { MARK } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

const LIGHTHOUSE = 'Seyda Neen, Lighthouse';
const BOOK = 'bookskill_unarmored1';
const BRANDY = 'potion_cyro_brandy_01';
const MARK_A = 1554;
const LABEL = 'lbt-a';

const storedCount = (d, id) => (d?.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((n, i) => n + Number(i.n || 0), 0);

async function takeRef(c, rec) {
  await c.eval("if (window.omw.state) window.omw.state.takeRef = ''; 1");
  await c.cmd(`takeref:${rec}`);
  await c.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, `${c.name}: takeref: looked for ${rec}`);
  return JSON.parse(await c.eval('window.omw.state.takeRef'));
}

function evidence(ctx, c) {
  const client = c.logMatches(/\[mp\] (takeref|native take|take|book|loot|drop|object take)/i).slice(-30);
  const server = srvMatching(ctx, /^(item\.|world\.take|object\.)/).filter((e) => JSON.stringify(e).toLowerCase().includes(BOOK)).slice(-30);
  ctx.log('evidence (client):\n' + client.join('\n'));
  ctx.log('evidence (server):\n' + server.map((e) => JSON.stringify(e)).join('\n'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  let a = await ctx.launchClient(LABEL, '', { ...BOOT, startCell: LIGHTHOUSE });
  assert.equal(String(await a.eval('window.omw.state.cell||""')).toLowerCase(), LIGHTHOUSE.toLowerCase(), 'A is not in the lighthouse');
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await a.cmd(`gvar:${MARK}:${MARK_A}`);
  const unexplained0 = srvMatching(ctx, /^item\.unexplained_increase$/).length;

  try {
    // --- 1. The brandy, then the book within 3 s (the live shape).
    const br = await takeRef(a, BRANDY);
    if (br.none) ctx.log(`note: no ${BRANDY} in the lighthouse (${br.none}); the book is taken alone`);
    const pick = await takeRef(a, BOOK);
    assert.ok(!pick.none, `no ${BOOK} on the lighthouse table (${pick.none})`);
    const before = Number(pick.before ?? 0);
    await a.waitFor('/^(Book|Scroll)$/.test(String(window.omw.state.uiMode||""))', STEP, `activating ${BOOK} did not open its Book window`);
    await bot(a, 'take', { what: `take ${BOOK}` });
    let n = before;
    for (const until = Date.now() + STEP; Date.now() < until && n <= before;) { await ctx.sleep(1_000); n = await countOf(a, BOOK); }
    assert.equal(n, before + 1, `the Take did not put ${BOOK} in the pack (${before} -> ${n})`);

    // --- 2. Kept, and credited.
    await ctx.sleep(15_000); // the take's answer, the declaration, the item-source check
    assert.equal(await countOf(a, BOOK), before + 1, `the server took ${BOOK} back after the Take`);
    const unexplained = srvMatching(ctx, /^item\.unexplained_increase$/).slice(unexplained0)
      .filter((e) => /bookskill_unarmored1|potion_cyro_brandy_01/i.test(JSON.stringify(e)));
    assert.deepEqual(unexplained.map((e) => JSON.stringify(e)), [], `the take was logged unexplained (finding 073's book lead reproduced)`);
    ctx.log(`ok: ${BOOK} taken${br.none ? '' : ` 1-3 s after ${BRANDY}`}, kept and credited`);

    // --- 3. It stays over a relog.
    a = await relogFresh(ctx, a, LABEL, { ...BOOT, startCell: LIGHTHOUSE });
    await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A after the relog: journal synced');
    assert.equal(await countOf(a, BOOK), before + 1, `after the relog A holds ${await countOf(a, BOOK)} ${BOOK}`);
    const doc = await docByGlobal(ctx, MARK, MARK_A);
    assert.ok(doc, `A's stored record (${MARK} = ${MARK_A}) was not found`);
    assert.equal(storedCount(doc, BOOK), before + 1, `A's stored ${BOOK} is ${storedCount(doc, BOOK)}`);
  } catch (e) {
    evidence(ctx, a);
    throw e;
  }
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a loose book taken beside another take is credited and kept');
}
