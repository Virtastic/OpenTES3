// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2133: TWO GUARDS, ONE THIEF, A FRIEND BESIDE. Findings 1305 (OT3-2472) and 1304 (OT3-2464), in Seyda Neen.
// What it proves (A and B are a party; A is wanted for 2000, B for nothing):
//   1305: A stands between two guards' posts. Both come. The window of the first stays A's while the second arrives and
//         after it (it used to change hands about every 8 s). A resists: A is struck, B beside A is not, B gets no
//         window and no bounty, and no guard remembers a crime of B's.
//   1304: A leaves in the middle of that fight, the bounty is cleared, A comes back, and the guard who caught A talks
//         to A again. He used to answer "in combat" until the page was reloaded.
// SEAMS (logged): the bounty is bounty:, not a crime; A is put in place by snapto:, Arrille's by mwscript:; the fine is
// bounty:0, within the two minutes the server allows a payment after an arrest.
// NOT JUDGED rather than failed: 1305 when only one guard came; 1304 when A's copy of the guard never had the fight, or
// the fine was refused.
// On 60271e3a (12-23) both verdicts were the scenario's own mistakes: a second guard who waits his turn beside A never says
// "reached" (he does only once the first has let go), and the tap's keys are '<file>:<index>', not the server's 'c:<index>'.
// LIMITS: that the fight is one and the same for everybody is the server test's (worldstate.test.ts finding 1305): Seyda
// Neen's guards are never private copies.
// NEEDS: retail data, the managed peer, TEST_HOOKS=1, engine and peer with OT3-2472 and OT3-2464, and the
// followprobe:#<index> of the test build.
import assert from 'node:assert/strict';
import { scriptMove } from './_contract.mjs';
import { bot, talkTo } from './_dialogue.mjs';
import { barsOf, toughen } from './_journey.mjs';
import { RETAIL, STEP, partyUp, rowOf, seydaPair, srvEvents } from './_phase.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { actorTapOf, placedPose } from './_realfight.mjs';
import { seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000; // a cut loses both verdicts; about nine minutes are expected
export const serverRules = '\n[content]\nenforce = "off"\n[rules]\nrespawnCellKey = ""\n';

export const GUARD = 'imperial guard';
export const BOUNTY = 2_000; // iCrimeThreshold 1000: every guard who sees A comes; 5000 would be a death warrant
/** Between two of the three posts, about 620 u from each. */
export const SPOT = { x: -11290, y: -70635, z: 300 };
export const SHOP = "Seyda Neen, Arrille's Tradehouse", KEEPER = 'arrille';
export const INSIDE = 'Player->PositionCell -257 -100 135 0 "Seyda Neen, Arrille\'s Tradehouse"';
const RESIST = 3;
const REACHED = /\[mp\] arrest: imperial guard reached avatar #(\d+) \((@?0x[0-9a-f]+)\)/i;
/** The simulator's word on a guard on his way: his object and how far he still has to go (companion.lua). */
export const COMES = /L@?(0x[0-9a-f]+)\[.*\[mp\] Pursue on peer: imperial guard leader=\S+ at (\d+)/i;
/** Beside A: a waiting guard stood at 136, and one who starts a talk at once does so from about 225. */
export const BESIDE = 260;
const REMEMBERS = /\[mp\] witness (\d+) remembers a crime of avatar (\d+) /;
/** A content ref's index: the low 24 bits of its id. */
export const refIndex = (id) => parseInt(String(id).replace(/^@?0x/i, ''), 16) & 0xffffff;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, {
    1305: 'the first guard keeps the arrest window, and resisting is the criminal\'s fight alone',
    1304: 'a fight that ended while the player was away is over for them too',
  });
  await v.play(async () => {
    const [a, b] = await v.need('both in Seyda Neen, a party', async () => {
      const two = await seydaPair(ctx, ['tg-a', 'tg-b']);
      await partyUp(ctx, two[0], [[two[1], 'tg-b']]);
      await Promise.all(two.map((c) => toughen(ctx, c)));
      return two;
    });
    /** A beat whose pass counts only when `met`: otherwise the finding stays NOT JUDGED, with `why`. */
    const judge = async (n, met, why, what, fn, ms) => {
      let timer;
      try {
        await Promise.race([fn(), new Promise((_, no) => { timer = setTimeout(() => no(new Error(`not done in ${ms / 1000} s`)), ms); })]);
        if (met) v.ok(n, what); else v.skip(n, why);
        return true;
      } catch (e) { v.fail(n, `${what}: ${String(e?.message ?? e).split('\n')[0].slice(0, 400)}`); return false; }
      finally { clearTimeout(timer); }
    };
    const mode = async (c) => String(await c.eval('window.omw.state.uiMode||"none"'));
    const wanted = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
    const idA = Number(await a.eval('window.omw.state.playerId'));
    const from = Date.now();
    const said = (re) => srvEvents(ctx, 'simpeer.output').filter((e) => Date.parse(e.ts) >= from)
      .map((e) => re.exec(String(e.text ?? ''))).filter(Boolean);
    const arrivals = () => [...new Set([...said(REACHED).filter((m) => Number(m[1]) === idA).map((m) => refIndex(m[2])),
      ...said(COMES).filter((m) => Number(m[2]) <= BESIDE).map((m) => refIndex(m[1]))])]; // only A is wanted: he comes for A

    const first = await v.need('the first arrest', async () => {
      seam(ctx, a, `snapto: between two posts, bounty:${BOUNTY}`);
      await b.cmd(`snapto:${SPOT.x + 150},${SPOT.y},${SPOT.z}`);
      await a.cmd(`snapto:${SPOT.x},${SPOT.y},${SPOT.z}`);
      await ctx.sleep(4_000);
      await a.cmd(`bounty:${BOUNTY}`);
      await a.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', 150_000, 'a guard reached A and his window opened');
      return String(await a.eval('window.omw.state.talkWith||""'));
    });
    assert.ok(first, 'the page does not say who the talk is with (an engine without OT3-2472)');
    const caught = refIndex(first);
    ctx.log(`guard ${caught} has the window`);

    // 1. the second guard comes, and the window stays the first one's for 20 s more (two of his 8 s turns).
    let second = 0, changed = '';
    for (const end = Date.now() + 90_000; Date.now() < (second ? Math.min(end, second + 20_000) : end) && !changed;) {
      if (!second && arrivals().some((g) => g !== caught)) { second = Date.now(); ctx.log(`the second is there: guards ${arrivals().join(', ')}`); }
      const who = String(await a.eval('window.omw.state.talkWith||""')), m = await mode(a);
      if (who !== first || m !== 'Dialogue') changed = `the window went from guard ${caught} to ${m === 'Dialogue' ? `guard ${refIndex(who)}` : `"${m}"`}`;
      await ctx.sleep(250);
    }
    if (changed) v.fail(1305, changed);
    else if (second) v.ok(1305, 'the window stayed the first guard\'s');

    // 2. A resists.
    const hpB = (await barsOf(b))?.c;
    const resisted = await judge(1305, second > 0, `only guard ${arrivals().join(', ') || caught} came to A in 90 s`, 'the fight is A\'s alone', async () => {
      const hpA = (await barsOf(a))?.c;
      const r = await bot(a, `choice:${RESIST}`, { what: 'Resist Arrest.' });
      ctx.log(`A resists: info ${r.info}`);
      await bot(a, 'bye', { allowFail: true });
      try {
        await a.waitFor(`Number(String(window.omw.state.selfStats||"").split("/")[0]) < ${hpA}`, 45_000, 'a guard strikes A');
      } finally { ctx.log(`A's health ${hpA} -> ${(await barsOf(a))?.c}, B's ${hpB} -> ${(await barsOf(b))?.c} (unchanged: the guards may only have missed)`); }
      assert.notEqual(await mode(b), 'Dialogue', 'B has an arrest window');
      assert.equal(await wanted(b), 0, 'B is wanted');
      const others = said(REMEMBERS).filter((m) => m[2] !== said(REMEMBERS)[0][2]);
      assert.equal(others.length, 0, `a guard remembers a crime of a second avatar: ${others.map((m) => m[0]).join(' | ')}`);
      const now = (await barsOf(b))?.c;
      assert.ok(now >= hpB, `B, who did nothing, was struck (${hpB} -> ${now})`);
    }, 90_000);

    // 3. A runs out of the fight, the fine is paid, and A comes back to that guard.
    if (!resisted) { v.skip(1304, 'there was no fight to leave'); return; }
    // The copy's own list, not a talk: the bot waits 20 s for a refusal, and another guard's arrest window answers in between.
    const fights = (s) => /pkg:Combat/.test(s);
    const had = await aiProbeUntil(ctx, a, `#${caught}`, fights, 15_000);
    ctx.log(`guard ${caught} on A's page, in the fight: ${had.said}`);
    seam(ctx, a, 'mwscript: into the tradehouse, bounty:0 for the fine');
    const paid = await v.need('the fine', async () => {
      await scriptMove(ctx, a, GUARD, INSIDE, '/tradehouse/i', 'out of the fight');
      await a.cmd('bounty:0');
      await ctx.sleep(12_000); // a refused payment is back by then, and the guards calm down on the peer
      return await wanted(a) === 0 && !srvEvents(ctx, 'quest.crime_drop_refused').some((e) => Date.parse(e.ts) >= from);
    });
    if (!paid) { v.skip(1304, 'the fine was refused (more than two minutes after the arrest?)'); return; }
    if (!had.ok) { v.skip(1304, `A's copy of guard ${caught} never had the fight (${had.said})`); return; }
    await judge(1304, true, '', 'the guard talks again', async () => {
      await scriptMove(ctx, a, KEEPER, `Player->Position ${SPOT.x} ${SPOT.y} ${SPOT.z} 0`, '/^-2,-9$/', 'back in the village');
      const back = Date.now();
      let at = null;
      for (; !at && Date.now() < back + 30_000; await ctx.sleep(500)) {
        const { last, now } = await actorTapOf(a); // the page's clock; a pose from before the door does not count
        at = placedPose(last, caught, { now, freshMs: 1_000 });
      }
      assert.ok(at, `no pose of guard ${caught} reached A in 30 s after A came back`);
      const over = await aiProbeUntil(ctx, a, `#${caught}`, (s) => !fights(s) && !s.startsWith('ERR'), 20_000);
      ctx.log(`guard ${caught} on A's page, after the return: ${over.said}`);
      assert.ok(over.ok, `the fight is still on A's copy of the guard: ${over.said}`);
      await a.cmd(`snapto:${Math.round(at.x + 90)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
      await ctx.sleep(3_000);
      const near = refIndex((await rowOf(a, GUARD))?.id);
      if (near !== caught) ctx.log(`the nearest guard is ${near}, not ${caught}: he fought A as well if he is one of ${arrivals().join(', ')}`);
      const r = await talkTo(ctx, a, GUARD);
      assert.ok(r.info || (r.topics || []).length > 0, `the guard has nothing to say: ${r.result ?? ''}`);
      assert.ok(!(r.choices || []).includes(RESIST), 'he arrests A again, although the fine is paid');
      await bot(a, 'bye', { allowFail: true });
    }, 200_000);

    const errs = a.luaErrors().concat(b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
}
