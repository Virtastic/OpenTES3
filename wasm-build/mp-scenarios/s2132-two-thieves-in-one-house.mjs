// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2132: TWO THIEVES IN ONE HOUSE. Findings 1303 (OT3-2444) and 1302 (OT3-2432), in Arrille's Tradehouse.
// What it proves (two players, not in a party):
//   1303: A sneaks beside or behind Arrille and activates him. The pocket opens, and for as long as it is open he looks
//         where he looked before, on A's screen and on B's; he used to turn round to A in the same moment.
//   1302: A steals three things one after another and drops each one for B; B picks a drop up while A is taking the
//         next. After every round each stored mark is where the goods are: the drop's with B, the new one with A.
//         B took nothing off a shelf and is not wanted; A is wanted for more than after the pocket.
//   2060 (OT3-3150), last, B alone in Addamasartus: B crouches with Sneak 100 before Tanisie Verethi, who attacks on sight, 600 u off: at
//         that distance she never notices somebody crouched and always somebody who stands (server/test/s2132plan.test.ts). B's page sends
//         nothing for 3.5 s (_heldline.mjs). She must not come; before the fix the body on the simulator stood up after one second. Then
//         B stands up, and she must come, or nothing was proved: NOT JUDGED, as when she came before the line stood still. A friend's
//         screen is no witness: it shows the crouch as its owner's input says it, whatever the body does. About a minute and a half.
// SEAMS (logged): A stands where snapto: puts them; the sneak is held by walk:0,0,<ms>:sneak; things leave the shelf by
// takeref: (the hand's own activation), the floor by takenet:. They are laid down by the script command Player->Drop, which
// makes a new object as the inventory window does; drop: moves the thing itself, which keeps the number of the shelf it came
// from, and the page takes it for what always lay there and tells nobody (the run on 60271e3a, finding 1530). setskill:sneak:100 makes it likely (about 3 in 4), not
// certain, that closing the pocket is not noticed; Arrille (Alarm 100, Fight 30) attacks over a theft he sees, so
// A gets 180 more health first and sethp: refills both (35 were gone between two refills on 60271e3a; who dies
// wakes outside with the goods, and then 1302 is NOT JUDGED). The peer has to see A sneaking when it grants the talk: the 2 s before activate: are for that.
// LIMITS: whether a round meets 1302's gap (a theft not yet reported when the server's list comes) is a matter of
// timing; three rounds with three delays try for it. The check is true whatever the timing. The takes out of the pocket
// itself are clicks in the engine's window and are not played (finding 1301 is the Lua runner's).
// NEEDS: retail data, the managed peer, TEST_HOOKS=1, engine and peer with OT3-2432 and OT3-2444. Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, toughen } from './_journey.mjs';
import { BOOT, RETAIL, SEYDA, STEP, peerLines, rowOf, srvEvents } from './_phase.mjs';
import { CATCH, holdSends } from './_heldline.mjs';
import { keepAliveHp } from './_qmrun.mjs';
import { markAs, nameOf, noiseFor, recordUntil } from './_systems.mjs';
import { runLine, seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 13 * 60_000;

export const SHOP = "Seyda Neen, Arrille's Tradehouse";
export const VICTIM = 'arrille';
/** Where the thief may stand, as offsets from the victim, who looks along +y: behind, right, left. */
export const SPOTS = [{ x: 0, y: -70 }, { x: 70, y: -20 }, { x: -70, y: -20 }];
export const SIDE = Math.PI / 3; // a thief this far off his line of sight is not in front of him
const TURNED = Math.PI / 9;
/** Four different things with an owner: three on the counter beside him, one on his shelf. One is taken before the rounds. */
export const GOODS = ['misc_com_metal_goblet_01', 'misc_com_pitcher_metal_01', 'misc_com_bottle_14', 'potion_local_liquor_01'];
/** 2060: the cave, who looks out there, where B comes in (behind the closed door, out of her sight), and where B crouches: in front of her, as
 *  far off as SNEAK_SAFE at least. */
export const CAVE = 'Addamasartus', WATCH = 'tanisie verethi', LANDING = { x: 339, y: 1746, z: 124 };
export const HIDE = [{ x: 1521, y: 1777, z: 251 }, { x: 1440, y: 1446, z: 322 }], SNEAK_SAFE = 600;
export const HOLE_MS = 3_500;
/** ['ok' | 'bad' | 'skip', why]. came: she went for B before | during | after the line stood still; stood: once B stood up. */
export function judgeHidden({ before, held, same, came, stood }) {
  if (before) return ['skip', 'she noticed B crouched on a good line'];
  if (!same || held < 10) return ['skip', `the line did not stand still (${held} messages held${same ? '' : ', another socket'})`];
  if (came) return ['bad', `she went for B, who was crouched, once the line had stood still for ${HOLE_MS} ms`];
  if (!stood) return ['skip', 'she did not notice B standing either'];
  return ['ok', `${held} messages held for ${HOLE_MS} ms and she noticed nothing; she came as soon as B stood up`];
}
const DELAYS = [0, 300, 700]; // ms between B's pick and A's next theft, one a round
const MA = 2132, MB = 2133;
const lc = (s) => String(s).toLowerCase();

/** The angle between two directions, 0..pi. */
export const apart = (p, q) => Math.abs(Math.atan2(Math.sin(p - q), Math.cos(p - q)));
/** The yaw (from +y toward +x) at which someone at `from` looks at `to`. */
export const bearing = (from, to) => Math.atan2(to.x - from.x, to.y - from.y);

/** {x, y, z, yaw} of the victim on c's screen. */
async function poseOf(c) {
  await c.eval('delete window.omw.state.objPose');
  await c.cmd(`objpose:${VICTIM}`);
  await c.waitFor('String(window.omw.state.objPose||"") !== ""', STEP, `${c.name} reads where ${VICTIM} looks`);
  const f = String(await c.eval('window.omw.state.objPose')).split('|');
  assert.equal(f.length, 7, `no pose: ${f.join('|')}`);
  return { yaw: Number(f[3]), x: Number(f[4]), y: Number(f[5]), z: Number(f[6]) };
}
const netsOf = (item) => `Object.entries(JSON.parse(window.omw.state.netObjects||"{}")).filter(([,r])=>String(r).toLowerCase()===${JSON.stringify(lc(item))}).map(([k])=>k)`;
const marks = (doc, item) => (doc?.stolen ?? []).filter((e) => lc(e.item) === lc(item)).reduce((s, e) => s + Number(e.count || 0), 0);
async function markIs(ctx, marker, item, want, what) {
  const doc = await recordUntil(ctx, marker, (d) => marks(d, item) === want, 20_000);
  assert.equal(marks(doc, item), want, `${what}: stored marks of ${item} (${JSON.stringify(doc?.stolen ?? []).slice(0, 300)})`);
}
async function steal(c, item) {
  await c.eval('delete window.omw.state.takeRef');
  await c.cmd(`takeref:${item}`);
  await c.waitFor('String(window.omw.state.takeRef||"") !== ""', STEP, `${c.name} reaches for ${item}`);
  const t = JSON.parse(String(await c.eval('window.omw.state.takeRef')));
  assert.ok(!t.none && t.owned === true, `${item}: not there, or nobody's: ${JSON.stringify(t)}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    1303: 'the victim of a pickpocket keeps looking where they looked',
    1302: 'every stolen mark is where the goods are, also when two things change hands at once',
    2060: 'who is crouched stays hidden while their line stands still',
  });
  await v.play(async () => {
    const boot = { ...BOOT, startCell: SHOP };
    const [a, b] = await v.need('both in the shop', async () => {
      const two = await Promise.all([ctx.launchClient('tt-a', '', boot), ctx.launchClient('tt-b', '', { ...boot, newDocScript: CATCH })]);
      for (const c of two) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the shop`);
      for (const [i, m] of [MA, MB].entries()) await markAs(two[i], m);
      return two;
    });
    const wanted = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
    const mode = async (c) => String(await c.eval('window.omw.state.uiMode||""'));

    let on = true, refills = 0;
    const alive = (async () => {
      while (on) {
        for (const c of [a, b]) {
          try {
            const hp = keepAliveHp(String(await c.eval('window.omw.state.selfStats||""')));
            if (hp) { await c.cmd(`sethp:${hp}`); refills++; }
          } catch { /* the page is going */ }
        }
        await ctx.sleep(1_000);
      }
    })();
    try {
      await a.cmd('setskill:sneak:100');

      await v.beat([1303], 'the pocket', async () => {
        seam(ctx, a, 'snapto: beside the victim, walk:0,0,<ms>:sneak to hold the sneak');
        let open = null;
        for (const s of SPOTS) {
          const before = await poseOf(b);
          const at = { x: before.x + s.x, y: before.y + s.y };
          if (apart(before.yaw, bearing(before, at)) < SIDE) { ctx.log(`${VICTIM} looks at that spot already (yaw ${before.yaw.toFixed(2)})`); continue; }
          await a.cmd('walk:0,0,25000:sneak');
          await a.cmd(`snapto:${at.x.toFixed(1)},${at.y.toFixed(1)},${(before.z + 5).toFixed(1)}`);
          await ctx.sleep(2_000); // the peer sees the body there, and sneaking
          await a.cmd(`activate:${VICTIM}`);
          for (const end = Date.now() + 8_000; Date.now() < end && await mode(a) !== 'Container';) await ctx.sleep(200);
          if (await mode(a) === 'Container') { open = { before, at }; break; }
          const other = await mode(a);
          ctx.log(`no pocket from ${at.x.toFixed(0)},${at.y.toFixed(0)}: the window is "${other}"`);
          if (other) await a.cmd(`svc:close:${other}`); // it closes the one it is given, no other
          await ctx.sleep(1_000);
        }
        assert.ok(open, 'the pocket opened from no side: nothing was proved about the turn');
        await ctx.sleep(4_000); // a turn on the peer reaches both screens
        assert.equal(await mode(a), 'Container', 'the pocket closed by itself');
        for (const c of [a, b]) {
          const now = await poseOf(c);
          const off = apart(now.yaw, open.before.yaw), toThief = apart(now.yaw, bearing(now, open.at));
          ctx.log(`${c.name}: ${VICTIM} turned ${(off * 57.3).toFixed(0)} deg, the thief is ${(toThief * 57.3).toFixed(0)} deg off his eyes`);
          assert.ok(off < TURNED, `on ${c.name}'s screen ${VICTIM} turned ${(off * 57.3).toFixed(0)} degrees, to ${(toThief * 57.3).toFixed(0)} from the thief`);
        }
      }, { ms: 150_000 });
      const left = await mode(a);
      if (left) await a.cmd(`svc:close:${left}`);
      await ctx.sleep(4_000); // closing it is one more chance to be caught
      seam(ctx, a, 'more health: Arrille, his summoned skeleton and the guests go for a thief');
      await toughen(ctx, a, 3);
      const before = await wanted(a);
      const deaths = () => srvEvents(ctx, 'player.death', 1e9).map((e) => e.name);
      const diedBefore = deaths().length;

      const goods = async () => {
        let held = GOODS[0];
        await steal(a, held);
        await markIs(ctx, MA, held, 1, 'after the first theft, A');
        for (const [i, wait] of DELAYS.entries()) {
          await a.cmd(`mwscript:${VICTIM}:Player->Drop "${held}" 1`); // not drop:, see SEAMS
          await b.waitFor(`${netsOf(held)}.length === 1`, STEP, `B sees ${held} on the floor`);
          const net = await b.eval(`${netsOf(held)}[0]`);
          await b.cmd(`takenet:${net}`);
          await ctx.sleep(wait);
          const next = GOODS[i + 1];
          await steal(a, next);
          await b.waitFor(`${netsOf(held)}.length === 0`, STEP, `B picked ${held} up`);
          await ctx.sleep(3_000);
          assert.ok(await countOf(b, held) >= 1, `B does not hold ${held}`);
          await markIs(ctx, MB, held, 1, `round ${i + 1}, B holds the drop`);
          await markIs(ctx, MA, held, 0, `round ${i + 1}, A gave it away`);
          await markIs(ctx, MA, next, 1, `round ${i + 1}, A took this meanwhile`);
          ctx.log(`ok: round ${i + 1}, ${held} is B's, ${next} is A's`);
          held = next;
        }
        ctx.log(`bounties: A ${await wanted(a)} (${before} after the pocket), B ${await wanted(b)}; ${refills} health refills`);
        assert.equal(await wanted(b), 0, 'B took nothing off a shelf and is wanted');
        assert.ok(await wanted(a) > before, `A stole four things beside ${VICTIM} and is wanted for no more than before (${before})`);
      };
      // Who dies wakes outside with the goods in the pack: no fault of the marks, and nothing is proved about them.
      let failed = null;
      const inTime = new Promise((_, no) => { setTimeout(() => no(new Error('not done in 240 s')), 240_000).unref(); });
      await Promise.race([goods(), inTime]).catch((e) => { failed = e; });
      const died = deaths().slice(diedBefore);
      if (failed && died.length > 0) v.skip(1302, `${died.join(', ')} died (${String(failed.message).split('\n')[0].slice(0, 200)})`);
      else await v.beat([1302], 'the goods', async () => { if (failed) throw failed; });

      let hidden = null;
      try {
        await b.cmd('setskill:sneak:100');
        seam(ctx, b, `into ${CAVE} by the console, setskill:sneak:100, snapto: to the hiding place`);
        await runLine(ctx, b, VICTIM, `Player->PositionCell ${LANDING.x} ${LANDING.y} ${LANDING.z} 0 "${CAVE}"`);
        await b.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(lc(CAVE))}`, 2 * STEP, `B is in ${CAVE}`);
        await b.waitFor(`(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(WATCH)}]||{}).puppet === true`, 4 * STEP, `${WATCH} is there, moved by the simulator`);
        await ctx.sleep(3_000);
        const home = await rowOf(b, WATCH), said = () => peerLines(ctx).filter((l) => lc(l).includes(`[mp] aggro target: ${WATCH}`)).length, n0 = said();
        assert.ok(!home.dead, `${WATCH} is dead`);
        /** She has gone for somebody: the simulator says so, or she has left her place. */
        const comes = async (ms) => {
          for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(700)) {
            const p = await rowOf(b, WATCH);
            if (said() > n0 || (p && Math.hypot(p.x - home.x, p.y - home.y) > 150)) return true;
          }
          return false;
        };
        for (const at of HIDE) {
          await b.cmd('walk:0,0,60000:sneak');
          await ctx.sleep(1_500); // crouched on the simulator too, before she could see them
          await b.cmd(`snapto:${at.x},${at.y},${at.z}`);
          const r = { before: await comes(6_000), held: 0, same: true, came: false, stood: false };
          if (!r.before) {
            const made = String(await b.eval(`(${holdSends})(window, ${HOLE_MS}, 60000, 300)`));
            assert.equal(made, 'ok', `the line could not be held: ${made}`);
            r.came = await comes(HOLE_MS + 5_000);
            Object.assign(r, JSON.parse(await b.eval('(function(){var L=window.__heldSends,o={held:L.held,same:L.same()};L.end();return JSON.stringify(o);})()')));
            if (!r.came) {
              await b.cmd('walk:0,0,1');
              r.stood = await comes(12_000);
            }
          }
          hidden = judgeHidden(r);
          ctx.log(`crouched at ${at.x},${at.y}: ${hidden.join(': ')}`);
          if (hidden[0] !== 'skip' || r.before) break; // once she is after B there is no hiding
        }
      } catch (e) { hidden = ['skip', String(e?.message ?? e).split('\n')[0]]; }
      if (hidden[0] === 'skip') v.skip(2060, hidden[1]);
      else await v.beat([2060], hidden[1], async () => { assert.equal(hidden[0], 'ok', hidden[1]); });
    } finally { on = false; await alive; }

    const noise = noiseFor(ctx, [nameOf(ctx, 'tt-a'), nameOf(ctx, 'tt-b')])
      .filter((e) => !(e.event === 'state.implausible_gain' && e.kind === 'base_step' && e.stat === 'hp')); // toughen's own steps (65b8c54f, 24 December)
    assert.deepEqual(noise.map((e) => e.event), [], `the server objected: ${JSON.stringify(noise).slice(0, 800)}`);
    const errs = a.luaErrors().concat(b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
}
