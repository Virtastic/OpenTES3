// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: the main quests played by two friends in a party (s2057 on, _story.mjs). Each table is replayed for both of
// them on the retail dialogue and the server's own party credit (storyreplay.ts), so a run of 20 to 40 minutes in a
// browser cannot fail for a wrong INFO, item, cell or anchor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { replayStory, storySkip, type Spec } from './storyreplay';

// STORY=s2058 replays one of them.
const IDS = ['s2057', 's2058', 's2059', 's2060', 's2061', 's2062', 's2063', 's2064', 's2065', 's2066', 's2067', 's2239', 's2240'].filter((id) => !process.env.STORY || process.env.STORY.split(',').includes(id));
for (const id of IDS) {
  const gone = skipWithout(scenarioFile(id));
  test(`${id}: every beat replayed for both friends, on the retail masters and the server's credit`, { skip: gone || storySkip() }, async () => {
    const m = await scenarioExports(scenarioFile(id)!) as { SPEC: Spec };
    const bad = await replayStory(m.SPEC);
    assert.equal(bad.length, 0, `${bad.length}:\n${bad.slice(0, 40).join('\n')}`);
  });
  // Rolf Long-Tooth stands 44 units from his cell's edge, so whoever is put beside him stands in the next one, and s2066 waited for the wrong cell.
  test(`${id}: outside, both friends are put into the beat's own cell, or into a neighbour the story has an anchor for`, { skip: gone }, async () => {
    const { SPEC } = await scenarioExports(scenarioFile(id)!) as { SPEC: { anchors: Record<string, string>; steps: { cell?: string; at?: number[]; q?: string; stage?: number }[] } };
    const { placeCell, spot } = await import(pathToFileURL(join(dirname(scenarioFile(id)!), '_story.mjs')).href) as { placeCell: (c: string, p: object) => string; spot: (at: number[], i: number) => object };
    if (!Array.isArray(SPEC.steps)) return;
    for (const st of SPEC.steps) for (const i of [0, 1]) {
      if (!st.cell || !Array.isArray(st.at)) continue;
      const real = placeCell(st.cell, spot(st.at, i));
      assert.ok(real === st.cell || SPEC.anchors[real] !== undefined, `${st.q} ${st.stage}: friend ${i} lands in ${real}, the beat names ${st.cell}`);
    }
  });
  test(`${id}: runs on the managed peer with the shipped party rule, and is documented in JOURNEY.md`, { skip: gone }, () => {
    const s = readFileSync(scenarioFile(id)!, 'utf8');
    assert.match(s, /export const managedPeer = true/);
    assert.match(s, /export const serverRules = STORY_RULES/);
    assert.match(s, /playStory\(ctx, SPEC\)/);
    assert.match(journeyText(), journeyRow(id), `JOURNEY.md has the ${id} row`);
  });
}

test('a walk along a cell edge: the two friends stand on either side of it, elsewhere side by side', { skip: skipWithout(scenarioFile('s2066')) }, async () => {
  const { borderSpot } = await import(pathToFileURL(join(dirname(scenarioFile('s2066')!), '_story.mjs')).href) as { borderSpot: (p: object, i: number, outside: boolean) => { x: number; y: number } };
  const rolf = { x: -172008, y: 195049, z: 802 }, cell = (p: { x: number; y: number }) => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;
  assert.deepEqual([0, 1].map((i) => cell(borderSpot(rolf, i, true))), ['-22,23', '-21,23']);
  assert.deepEqual([0, 1].map((i) => borderSpot({ x: -169000, y: 193000 }, i, true).x), [-169000, -168955]);
  assert.equal(borderSpot({ x: 10, y: 10 }, 0, false).x, 10, 'indoors there is no edge');
});

// 24 December, 04:59: Rolf went over the edge as the second way began. The list of actors knows the page's own cell only, the trail had no place for him, and
// both friends stood for four minutes while he waited for them, as his script says. Here he walks only while a friend is within 500 units, like him.
test('a walk that begins over the edge of a cell: the friends go after him, and the engine next door is asked', { skip: skipWithout(scenarioFile('s2066')) }, async () => {
  const { Story, poseSaid } = await import(pathToFileURL(join(dirname(scenarioFile('s2066')!), '_story.mjs')).href) as { Story: new (ctx: object, spec: object, f: object) => { a: object; b: object; trail: (c: object[], rec: string, done: () => Promise<boolean>, o?: object) => Promise<{ at: { y: number } }> };
    poseSaid: (p: string, on: string, rec: string) => object | null };
  assert.deepEqual(poseSaid('rolf|0|0|0|1|2|3', 'true', 'Rolf'), { x: 1, y: 2, z: 3 });
  assert.equal(poseSaid('rolf|0|0|0|1|2|3', 'false', 'rolf'), null, 'switched off is not there');
  assert.equal(poseSaid('none', '', 'rolf'), null);
  const real = Date.now;
  const play = async (knows: boolean, o = {}, way = { from: { x: -172050, y: 195000, z: 800 }, to: { x: -172050, y: 193469 }, both: false, speed: 0.1 }) => {
    let now = 1_000_000; const rolf = { ...way.from }, len = Math.hypot(way.to.x - rolf.x, way.to.y - rolf.y), step = { x: (way.to.x - rolf.x) / len, y: (way.to.y - rolf.y) / len }, said: string[] = [], found: string[] = [];
    const cellOf = (p: { x: number; y: number }) => `${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`;
    const friend = (name: string, x: number) => {
      const pose = { x, y: way.from.y - 140, z: 790 }, state: Record<string, unknown> = {}, window = { omw: { state } };
      const show = () => { state.pose = JSON.stringify(pose); state.cell = cellOf(pose); state.actorProbe = JSON.stringify(cellOf(rolf) === cellOf(pose) ? { rolf } : {}); };
      return { name, pose, keyHold: async () => {}, waitFor: async () => {}, eval: async (e: string) => { show(); return new Function('window', 'e', 'return eval(e)')(window, e) as unknown; },
        cmd: async (c: string) => { const m = /^snapto:(.+),(.+),(.+)$/.exec(c); if (m) Object.assign(pose, { x: Number(m[1]), y: Number(m[2]) });
          if (c === 'objpose:rolf') { state.objPose = knows ? `rolf|0|0|0|${rolf.x}|${rolf.y}|${rolf.z}` : 'none'; state.objOn = 'true'; } } };
    };
    const a = friend('a', -171960), b = friend('b', -171915), near = () => [a, b][way.both ? 'every' : 'some']((c) => Math.hypot(c.pose.x - rolf.x, c.pose.y - rolf.y) <= 500);
    const ctx = { log: (m: string) => said.push(m), sleep: async (ms: number) => { now += ms; if (near() && rolf.y > way.to.y) { rolf.x += step.x * ms * way.speed; rolf.y += step.y * ms * way.speed; } } };
    const S = new Story(ctx, {}, { add: (m: string) => found.push(m) }); S.a = a; S.b = b;
    Date.now = () => now;
    try { await S.trail([a, b], 'rolf', async () => rolf.y <= way.to.y, { ms: 120_000, ...o }); } finally { Date.now = real; }
    return { secs: (now - 1_000_000) / 1000, said: said.join('\n'), found };
  };
  const there = await play(true);
  assert.ok(there.secs < 40, `${there.secs} s`);
  assert.match(there.said, /NEXT DOOR: b had him [1-9]\d* times from the next cell, [1-9]\d* times at a new place/);
  assert.deepEqual(there.found, []);
  // 24 December, 15:51: he left the edge to the south-west, the ground behind him lay beside it, and the friend on the far side was put 560 units from him
  // again and again: each friend's script holds him at more than 500, so he stood for good.
  const away = await play(true, {}, { from: { x: -172090, y: 193469, z: 452 }, to: { x: -173890, y: 191969 }, both: true, speed: 0.6 });
  assert.ok(away.secs < 60, `${away.secs} s`);
  const gone = await play(false, { from: { x: -172008, y: 195049, z: 802 } });
  assert.match(gone.found.join(), /in the next cell and less than 1,500 units away, does not have him/, 'an engine that does not have him is a finding');
});
test('s2066 measures the hunters from the goals of their own script', { skip: skipWithout(scenarioFile('s2066')) || storySkip() }, async (t) => {
  const { STOPS } = await scenarioExports(scenarioFile('s2066')!) as { STOPS: Record<string, number[]> };
  const { MW, factsOf } = await import('./esmfacts');
  if (!MW) { t.skip('no retail data: their goals were not read'); return; }
  const body = [...(await factsOf(join(MW, 'Bloodmoon.esm'))).scripts].find(([k]) => k.toLowerCase() === 'trackerscript')?.[1] ?? '';
  const goals = [...body.matchAll(/AiTravel\s+(-?[\d.]+)\s+(-?[\d.]+)/gi)].map((m) => `${Math.round(Number(m[1]))},${Math.round(Number(m[2]))}`);
  for (const [n, p] of Object.entries(STOPS)) assert.ok(goals.includes(p.join()) || goals.some((g) => { const [x, y] = g.split(',').map(Number); return Math.hypot(x! - p[0]!, y! - p[1]!) < 3; }), `${n} ${p} is no goal of trackerScript (${goals.join(' | ')})`);
});
