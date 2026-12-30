// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2206: WHAT WAS REPAIRED OR RECHARGED STAYS SO (findings 1700 and 1697, OT3-2870, OT3-2846). One player in Seyda Neen, two real engines.
// The page changes the thing at once and declares its pack every 2 s; the simulator reports the same things every 2 s while one of
// them recharges. A report between the two put the old figure back, and the hammer's use or the soul gem was gone.
//   170001  an iron cuirass repaired with a hammer, up to ROUNDS times: right at once, 6 s later and in the server's record;
//   170002  a used robe recharged from a filled gem each time: the same;
//   170003  a repair nobody saw a cause for goes back, so the server does still tell the page what it does not have;
//   1697    the robe recharged from Azura's Star: the Star is empty at once, 12 s later, in the record and after a new login.
// THE GAP HAS TO BE MET. A spy in the page notes when a report was applied and when the pack was declared. Each change is made just
// before the next report is due and counts as MET when the report came after it and before the declaration; fewer than MEET in a
// series is NOT JUDGED. The player walks to and fro all the while: a body that stands still for 5 s reports nothing that counts.
// SEAMS (logged): staff /restoreitem for the souls (a page may not name one), give: givecond: givecharge:, mendone: and rechargeone: (what
// the two windows write, in one frame), setcond:. NOT PLAYED: the windows themselves, a smith, and a soul trapped into the emptied Star.
// RETAIL DATA + managed peer + TEST_HOOKS; engine with rechargeone: (this commit), peer with OT3-2846. One client, about 8 minutes,
// estimated. Unrun at commit time. server/test/s2206plan.test.ts has the pure half and the retail facts.
import assert from 'node:assert/strict';
import { give, pick, relogFresh, storedDocs } from './_journey.mjs';
import { BOOT, RETAIL, SEYDA, acctName, ownerToken, staffCommand } from './_phase.mjs';
import { S, W, focus } from './_realfight.mjs';
import { parseStacks } from './s1030-item-states-honest-paths.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const CUIRASS = 'iron_cuirass', HAMMER = 'hammer_repair', ROBE = 'flameguard robe';
export const GEM = 'misc_soulgem_petty', SMALL = 'mudcrab', STAR = 'misc_soulgem_azura', GREAT = 'atronach_flame';
export const ROUNDS = 10, MEET = 3;
export const REPAIR = { from: 100, step: 150 }, CHARGE = { from: 30, step: 10 }, FULL = { cuirass: 2000, robe: 150 }, STAR_CHARGE = 145;
export const BEAT_MS = 2000, LEAD_MS = 450;
const STORY = 'FreedSlavesCounter';
const STAR_ONLY = process.env.S2206_STAR === '1'; // the Star's part alone
export const CLAIMS = {
  170001: 'a repair holds when the simulator reports before the page has declared it',
  170002: 'so does a recharge from a soul gem',
  170003: 'a repair without a cause still goes back',
  1697: "Azura's Star stays empty once its soul is used",
};

/** In the page: t of each report applied (the selfItemStates mirror is written then) and of each declaration sent. Event frames
 *  (NetManager::sendEvent): u16 type, u32 seq, u8 length, name. */
export function spy(w) {
  if (w.__s2206) return 1;
  const s = w.__s2206 = { reports: [], declared: [], star: [] }; // star: who said what of Azura's Star, and when
  const note = (who, text) => { for (let i = text.indexOf('soulgem_azura'); i >= 0; i = text.indexOf('soulgem_azura', i + 1)) s.star.push([Math.round(w.performance.now()), who, text.slice(i, i + 70).replace(/[^\x20-\x7e]+/g, ' ')]); };
  w.setInterval(() => {
    const st = w.omw && w.omw.state;
    if (st && typeof st.selfItemStates === 'string') { if (st.selfItemStates === 'true') s.star.push([Math.round(w.performance.now()), 'told', 'something of the pack was written']); st.selfItemStates = null; s.reports.push(w.performance.now()); }
  }, 15);
  const send = w.WebSocket.prototype.send;
  w.WebSocket.prototype.send = function (d) {
    const r = send.call(this, d);
    if (typeof d === 'string') return r;
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    if (u.length > 7 && String.fromCharCode(...u.slice(7, 7 + u[6])) === 'PlayerInventory') {
      s.declared.push(w.performance.now());
      note('declared', String.fromCharCode(...u.subarray(0, 60_000))); // named twice: in the pack and with its state
    }
    return r;
  };
  return 1;
}
/** Did a report land between the change (in the page from `from` on at the latest) and the first declaration after `asked`? */
export function met({ asked, from, reports, declared }) {
  const out = declared.find((t) => t > asked);
  return out !== undefined && out > from && reports.some((t) => t > from && t < out);
}
/** How long to wait so that a change made then is LEAD_MS ahead of the next report. */
export const waitFor = (last, now, beat = BEAT_MS, lead = LEAD_MS) => (((last - lead - now) % beat) + beat) % beat;

/** One series: rounds of { want, early, late, met }, and the figure in the record at the end. Throws with what was undone. */
export function judgeSeries(rounds, record, { meet = MEET, tol = 3 } = {}) {
  const off = (v, want) => v === null || v === undefined || Math.abs(v - want) > tol;
  const undone = rounds.filter((r) => off(r.early, r.want) || off(r.late, r.want));
  assert.equal(undone.length, 0, `undone ${undone.length} of ${rounds.length} times: ${undone.map((r) => `${r.want} was ${r.early} at once and ${r.late} after 6 s${r.met ? ' (met)' : ''}`).join('; ')}`);
  const n = rounds.filter((r) => r.met).length;
  assert.ok(n >= meet, `a report fell into the gap ${n} times in ${rounds.length}, ${meet} are needed: nothing was tested`);
  assert.ok(!off(record, rounds.at(-1).want), `the server's record has ${record}, the page ${rounds.at(-1).late}`);
}
export const soulsOf = (stacks) => stacks.filter((s) => s.soul).length;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    let a = await ctx.launchClient('mender', '', BOOT);
    const settle = async () => {
      await a.dismissTour().catch(() => {});
      await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the simulator has the body');
      await focus(a);
      await a.eval(`(${spy})(window)`);
    };
    const stacks = async (id) => {
      await a.eval('window.omw.state.itemStates = null; 1');
      await a.cmd(`itemstates:${id}`);
      await a.waitFor('typeof window.omw.state.itemStates === "string"', 10_000, `itemstates:${id} answered`);
      return parseStacks(String(await a.eval('window.omw.state.itemStates')));
    };
    let mark = 0;
    /** The record's stacks of `id`: a story global that changes has it written at once (s2190). */
    const record = async (id) => {
      await a.cmd(`gvar:${STORY}:${++mark}`);
      for (const until = Date.now() + 20_000; Date.now() < until; await ctx.sleep(300)) {
        const doc = (await storedDocs(ctx).catch(() => [])).find((d) => pick(d.globals ?? {}, STORY) === mark);
        if (doc) return pick(doc.itemStates ?? {}, id) ?? [];
      }
      throw new Error('the server\'s record was not written in 20 s');
    };
    const seen = async () => JSON.parse(await a.eval('JSON.stringify(Object.assign({ now: performance.now() }, window.__s2206))'));
    const stroll = async (ms) => { for (const until = Date.now() + ms; Date.now() < until;) { await a.keyHold(S, 400); await a.keyHold(W, 400); } };
    /** One change just before the next report; what became of it. */
    const round = async (cmd, want, read) => {
      await stroll(1_600);
      const s = await seen();
      assert.ok(s.reports.length > 0 && s.now - s.reports.at(-1) < 6_000, `no report of the simulator for ${Math.round(s.now - (s.reports.at(-1) ?? 0))} ms: nothing can be tested`);
      await ctx.sleep(waitFor(s.reports.at(-1), s.now));
      const asked = await a.eval('performance.now()');
      await a.cmd(cmd);
      const from = await a.eval('performance.now()') + 60;
      await ctx.sleep(300);
      const early = await read();
      await stroll(6_000);
      const late = await read(), after = await seen();
      return { want, early, late, met: met({ asked, from, reports: after.reports, declared: after.declared }) };
    };
    const series = async (what, first, step, command, read) => {
      const rounds = [];
      for (let i = 1; i <= ROUNDS && !(i > 5 && rounds.filter((r) => r.met).length >= MEET + 2); i++) {
        rounds.push(await round(command(first + step * i), first + step * i, read));
        ctx.log(`  ${what} ${i}: ${JSON.stringify(rounds.at(-1))}`);
      }
      return rounds;
    };
    const wear = async () => (await stacks(CUIRASS))[0]?.condition ?? null, charge = async () => (await stacks(ROBE))[0]?.charge ?? null;

    await v.need('A has the gems and the Star on the record', async () => {
      await settle();
      const token = await ownerToken(ctx), name = acctName(ctx, 'mender');
      for (const [id, n, soul] of [[GEM, ROUNDS, SMALL], [STAR, 1, GREAT]]) {
        const r = await staffCommand(ctx, token, `/restoreitem ${name} ${id} ${n} soul=${soul} s2206 setup`);
        assert.ok(r.status === 200 && r.ok !== false && /Restored/.test(String(r.message ?? '')), `/restoreitem ${id}: ${JSON.stringify(r)}`);
      }
      a = await relogFresh(ctx, a, 'mender', BOOT);
      await settle();
      assert.equal((await stacks(STAR))[0]?.soul, GREAT, 'the Star is filled');
      assert.equal((await stacks(GEM)).reduce((k, s) => k + (s.soul ? s.n : 0), 0), ROUNDS, 'the gems are filled');
      await give(ctx, a, CUIRASS, 1, `givecond:${CUIRASS}:${REPAIR.from}`);
      await give(ctx, a, ROBE, 1, `givecharge:${ROBE}:${CHARGE.from}`);
      await give(ctx, a, HAMMER);
      await stroll(12_000); // declared, and on the body
      ctx.log(`SEAM: ${CUIRASS} at ${await wear()}, ${ROBE} at ${await charge()}, ${ROUNDS} ${GEM} with ${SMALL}, ${STAR} with ${GREAT}`);
    });

    if (!STAR_ONLY) await v.beat([170001], 'the repairs', async () => {
      const rounds = await series('repair', REPAIR.from, REPAIR.step, (to) => `mendone:${CUIRASS}:${REPAIR.from}:${to}:${HAMMER}`, wear);
      judgeSeries(rounds, (await record(CUIRASS))[0]?.condition ?? null);
    }, { ms: 240_000 });
    if (!STAR_ONLY) await v.beat([170003], 'a repair without a cause', async () => {
      const was = await wear();
      assert.ok(was !== null && was < FULL.cuirass - 100, `the cuirass is at ${was}: nothing was tested`);
      await a.cmd(`setcond:${CUIRASS}:${FULL.cuirass}`);
      let now = null;
      for (const until = Date.now() + 30_000; Date.now() < until && !(now !== null && Math.abs(now - was) <= 3);) { await stroll(1_600); now = await wear(); }
      ctx.log(`  no cause: ${was} -> ${FULL.cuirass} -> ${now}`);
      assert.ok(Math.abs(now - was) <= 3, `the page still has ${now}, the record ${(await record(CUIRASS))[0]?.condition}, it was ${was}`);
    }, { ms: 60_000 });
    if (!STAR_ONLY) await v.beat([170002], 'the recharges', async () => {
      const gems = async () => (await stacks(GEM)).reduce((n, s) => n + s.n, 0), had = await gems();
      const rounds = await series('recharge', CHARGE.from, CHARGE.step, (to) => `rechargeone:${ROBE}:${to}:${GEM}`, charge);
      assert.equal(await gems(), had - rounds.length, 'one gem is gone for each recharge');
      judgeSeries(rounds, (await record(ROBE))[0]?.charge ?? null);
    }, { ms: 240_000 });

    await v.beat([1697], 'the Star', async () => {
      const souls = [];
      const r = await round(`rechargeone:${ROBE}:${STAR_CHARGE}:${STAR}`, STAR_CHARGE, async () => { souls.push(soulsOf(await stacks(STAR))); return charge(); });
      const said = await seen();
      ctx.log(`  the Star's souls at once and after 6 s: ${souls.join(', ')}; page clock ${Math.round(said.now)}`);
      for (const line of said.star.slice(-14)) ctx.log(`    ${line.join(' | ')}`);
      assert.equal(souls[0], 0, 'the recharge itself did not empty the Star');
      ctx.log(`  the Star: ${JSON.stringify(r)}`);
      assert.equal(soulsOf(await stacks(STAR)), 0, 'the soul is back in the Star after 6 s');
      await stroll(12_000); // past the slow beat of a body with nothing to recharge
      assert.equal(soulsOf(await stacks(STAR)), 0, 'the soul is back in the Star after 18 s');
      judgeSeries([r], (await record(ROBE))[0]?.charge ?? null, { meet: 0 });
      assert.equal(soulsOf(await record(STAR)), 0, 'the record has the soul in the Star');
      a = await relogFresh(ctx, a, 'mender', BOOT);
      await settle();
      await stroll(12_000);
      const star = await stacks(STAR);
      assert.equal(star.length, 1, 'the Star is there after the new login');
      assert.equal(soulsOf(star), 0, 'the soul is back in the Star after a new login');
    }, { ms: 300_000 });
    assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  });
  ctx.log('PASS: s2206');
}
