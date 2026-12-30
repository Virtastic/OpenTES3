// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2119: A LONG RETAIL ESCORT ARRIVES, WITH A FRIEND ALONG AND STRANGERS IN THE ROAD (OT3-1063, findings 1231 to 1233).
//
// Nevrasa Dralor (MV_WanderingPilgrim) follows a player from -3,-6 to the shrine at the Fields of Kummu (1,-5): 48,600
// units on foot through eight cells, the longest retail escort with a dry road all the way. ROAD is that road, worked
// out from the retail land and collision meshes: every point is open ground no steeper than a body can walk.
//   1. A and B are a party. A takes Nevrasa on (she is a quest's, so theirs is a copy: phase.escort).
//   2. A walks ROAD, never more than LEAD_U ahead of her; B keeps two points behind A. C, a stranger, stands in the
//      road at five places, on the very point she comes to.
//   3. She never stands still for STUCK_MS while A is ahead; she is alive; the escort never ends on the way.
//   4. At the shrine her own script writes MV_WanderingPilgrim 90 for A, and B sees her there.
// RETAIL DATA + sim peer + TEST_HOOKS. Unrun at commit time.
// SEAM: stage 30 by the quest: hook (her "travel together" is not said). ASSUMPTIONS ONLY A RUN CAN CONFIRM: nothing on
// the road kills her (the log says who fought); the server lets A move on by 128 to 360 units at a time.
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';
import { BOOT, RETAIL, STEP, partyUp, srvEvents, waitSrv } from './_phase.mjs';
import { stageOf } from './_journey.mjs';

export const timeoutMs = 45 * 60_000;
export const CELL = '-3,-6';
export const REC = 'nevrasa dralor', QUEST = 'mv_wanderingpilgrim';
export const SHRINE = { x: 14595, y: -33400, z: 772 };
export const LEAD_U = 420, STUCK_MS = 45_000, STUCK_U = 64;
export const ROAD = (
  '-23680,-46848,336 -23424,-46848,328 -23168,-46848,360 -22912,-46848,456 -22656,-46848,552 -22400,-46848,616 ' +
  '-22144,-46848,664 -21888,-46848,768 -21632,-46976,816 -21376,-47232,808 -21120,-47232,848 -20864,-47232,832 ' +
  '-20608,-47232,824 -20352,-47232,832 -20096,-47232,816 -19840,-47232,808 -19584,-47232,816 -19328,-47232,824 ' +
  '-19072,-47232,824 -18816,-47232,808 -18560,-47232,784 -18304,-47232,744 -18048,-47104,664 -17920,-46848,600 ' +
  '-17792,-46592,592 -17536,-46464,640 -17280,-46464,664 -17024,-46464,672 -16768,-46208,840 -16512,-45952,880 ' +
  '-16384,-45696,848 -16256,-45440,808 -16128,-45184,784 -15872,-44928,728 -15616,-44672,736 -15360,-44416,728 ' +
  '-15104,-44160,720 -14976,-43904,728 -14848,-43648,688 -14848,-43392,696 -14720,-43136,648 -14464,-42880,560 ' +
  '-14208,-42624,528 -13952,-42368,544 -13696,-42112,504 -13440,-41856,432 -13184,-41600,336 -12928,-41344,248 ' +
  '-12672,-41088,304 -12416,-41088,312 -12160,-41088,376 -11904,-41088,440 -11648,-41088,440 -11392,-41088,384 ' +
  '-11136,-40832,328 -10880,-40576,296 -10752,-40320,288 -10752,-40064,280 -10752,-39808,256 -10752,-39552,240 ' +
  '-10752,-39296,224 -10624,-39040,216 -10496,-38784,192 -10368,-38528,184 -10368,-38272,184 -10368,-38016,192 ' +
  '-10240,-37760,184 -9984,-37504,176 -9856,-37248,168 -9600,-36992,248 -9344,-36864,312 -9088,-36736,352 ' +
  '-8832,-36608,384 -8576,-36352,400 -8320,-36096,424 -8064,-35840,456 -7808,-35584,496 -7552,-35328,520 -7296,-35072,520 ' +
  '-7040,-34816,504 -6784,-34560,488 -6656,-34304,464 -6400,-34048,456 -6272,-33792,448 -6016,-33664,456 -5760,-33664,456 ' +
  '-5504,-33664,448 -5248,-33664,456 -4992,-33536,464 -4736,-33280,464 -4480,-33024,480 -4224,-32896,496 -3968,-32896,560 ' +
  '-3712,-32896,632 -3456,-32768,656 -3200,-32768,712 -2944,-32768,720 -2688,-32640,712 -2432,-32512,720 -2176,-32384,696 ' +
  '-1920,-32128,664 -1664,-31872,664 -1408,-31744,672 -1152,-31744,672 -896,-31744,640 -640,-31744,664 -384,-31744,752 ' +
  '-128,-31744,800 128,-31744,832 384,-31744,808 640,-31744,792 896,-31744,760 1152,-31744,744 1408,-31616,696 ' +
  '1664,-31360,664 1920,-31104,656 2176,-31104,664 2432,-31104,672 2688,-31104,680 2944,-31104,688 3200,-31104,696 ' +
  '3456,-31104,704 3712,-31104,720 3968,-31104,776 4224,-31104,832 4480,-31104,872 4736,-31104,880 4992,-31232,848 ' +
  '5248,-31360,824 5504,-31488,800 5760,-31488,752 6016,-31488,720 6272,-31488,720 6528,-31488,720 6784,-31488,720 ' +
  '7040,-31488,736 7296,-31488,736 7552,-31616,744 7808,-31872,792 8064,-32128,912 8320,-32384,1024 8576,-32512,1040 ' +
  '8832,-32640,1040 9088,-32640,1072 9344,-32768,1064 9600,-32768,1080 9856,-33024,1040 10112,-33280,1032 ' +
  '10368,-33408,1016 10624,-33408,992 10880,-33408,920 11136,-33408,848 11392,-33408,784 11648,-33408,728 ' +
  '11904,-33408,688 12160,-33408,688 12416,-33408,688 12672,-33536,680 12928,-33536,680 13184,-33536,680 13440,-33536,680 ' +
  '13696,-33536,680 13952,-33664,720 14208,-33920,816 14464,-34048,848 14592,-34048,864 '
).trim().split(' ').map((p) => p.split(',').map(Number)).map(([x, y, z]) => ({ x, y, z }));
/** Beside the shrine: she comes within 512 units of it, which is what her script asks. */
export const LAST = { x: 14600, y: -33600, z: 900 };
export const STRANGER_AT = [25, 55, 85, 115, 145];

const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const snap = (c, p) => c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 8)}`);
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const show = (p) => (p ? `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}` : 'nowhere');

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const [a, b, c] = await Promise.all(['le-a', 'le-b', 'le-c'].map((n) => ctx.launchClient(n, '', boot)));
  for (const x of [a, b, c]) await x.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${x.name} puppeted the cell actors`);
  await partyUp(ctx, a, [[b, 'le-b']]);
  const { found, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]), (qa, qb) => qa[REC] && qb[REC] && !qa[REC].dead);
  assert.ok(found, `"${REC}" is not to be seen in ${CELL}`);

  // --- 1. she follows A
  ctx.log(`SEAM: ${QUEST} 30 by the quest: hook`);
  await a.cmd(`quest:${QUEST}:30`);
  await snap(a, { ...pa[REC], x: pa[REC].x + 80 });
  await ctx.sleep(4_000);
  await a.cmd(`dlg:${REC}`);
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${REC}" was granted`);
  await ctx.sleep(500);
  await a.cmd(`follow:${REC}`);
  await a.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', STEP, 'the follow claim went out');
  await a.cmd('dlg:release');
  await waitSrv(ctx, 'phase.escort', (es) => es.length > 0, STEP, 'a copy of her follows A');
  await ctx.sleep(3_000);

  // --- 2. the road
  const road = [...ROAD, LAST];
  let i = 0, her = pa[REC], moved = { at: her, t: Date.now() }, placed = -1, missed = 0;
  const t0 = Date.now();
  await snap(a, road[0]);
  while (i < road.length - 1 || flat(her, SHRINE) > 512) {
    // A page's probe lists its own cell only, and she walks behind A: at a border she is in B's (26 December, point 30: she stood 245 from A, across the line, and was called gone). B stands two points back;
    // if a border lies between those two as well, B goes to where she was last.
    const g = (await probeOf(a))[REC] ?? (await probeOf(b))[REC];
    if (!g) {
      if (missed === 8) await snap(b, her);
      assert.ok(++missed < 60, `"${REC}" is gone from A's and B's screens at point ${i} of ${road.length} (last at ${show(her)}); the escort's last lines: ${JSON.stringify(srvEvents(ctx, 'phase.escort_end').slice(-2))}`);
      await ctx.sleep(500);
      continue;
    }
    missed = 0; her = g;
    assert.ok(!g.dead, `"${REC}" died on the road at ${show(g)} (point ${i}): a fight, not a walk`);
    if (Math.hypot(g.x - moved.at.x, g.y - moved.at.y) >= STUCK_U) moved = { at: g, t: Date.now() };
    const gap = flat(g, road[i]);
    assert.ok(gap < 260 || Date.now() - moved.t < STUCK_MS, `"${REC}" stood still for ${STUCK_MS / 1000} s at ${show(g)}, A at ${show(road[i])} (point ${i} of ${road.length})`);
    if (gap < LEAD_U && i < road.length - 1) {
      await snap(a, road[++i]);
      if (i > 2) await snap(b, road[i - 2]);
      const k = STRANGER_AT.findIndex((n) => i >= n - 6 && i < n);
      if (k > placed) { placed = k; await snap(c, road[STRANGER_AT[k]]); ctx.log(`C stands in the road at ${show(road[STRANGER_AT[k]])}`); }
    }
    assert.ok(Date.now() - t0 < 30 * 60_000, `not there after 30 minutes: "${REC}" at ${show(g)}, point ${i} of ${road.length}`);
    await ctx.sleep(300);
  }
  ctx.log(`"${REC}" walked ${road.length} points in ${Math.round((Date.now() - t0) / 1000)} s and is at ${show(her)}`);
  const ended = srvEvents(ctx, 'phase.escort_end').filter((e) => /dralor|308783/i.test(JSON.stringify(e)) && e.why === 'abandoned');
  assert.equal(ended.length, 0, `the escort was given up on the way: ${JSON.stringify(ended)}`);

  // --- 3. it counts
  for (const until = Date.now() + 60_000; await stageOf(a, QUEST) !== 90;) {
    assert.ok(Date.now() < until, `her script never wrote ${QUEST} 90 for A (it is at ${await stageOf(a, QUEST)})`);
    await ctx.sleep(1_000);
  }
  await snap(b, { ...LAST, x: LAST.x + 90 });
  const { found: seen } = await pickUntil(ctx, async () => [await probeOf(b)], (q) => q[REC] && flat(q[REC], SHRINE) <= 700, 30_000);
  assert.ok(seen, `B does not see "${REC}" at the shrine`);
  ctx.log(`ok: ${QUEST} 90 for A, and B sees "${REC}" at the shrine`);
}
