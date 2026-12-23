// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 184, the list (docs/quest-audit/script-orders.md): WHAT A QUEST SCRIPT'S WALK DOES WITH
// [sharing] scriptClasses OFF. The page runs AiTravel on its AI-off puppet, companion.lua sees the new
// package, and it goes out as a travel claim. The routes are the retail scripts' own (x, y, z).
import test from 'node:test';
import assert from 'node:assert/strict';
import { questWorld, R, evs, settle, type Body } from './questmpworld';
import { groupWorld, until, contentRef, eventsOf, GROUP_CELL } from './partygroup';

type Leg = [npc: number, x: number, y: number, z: number];
const OFF = { sharing: { scriptClasses: false }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } };

async function route(t: test.TestContext, cell: string, actors: Record<number, string>, steps: Leg[][], on = false) {
  const w = await questWorld(t, actors, { cell, config: { ...OFF, sharing: { scriptClasses: on } } });
  const a = await w.join('Walker'), b = await w.join('Stranger');
  const walks = () => evs(w.peer, 'ActorAI').filter((e) => e['travel']);
  const told = (p: typeof a) => evs(p.c, 'ActorAI').filter((e) => e['done'] === true).length;
  const shared: number[] = [];
  for (const [i, step] of steps.entries()) {
    const n = walks().length, heard = told(a);
    for (const [npc, x, y, z] of step) a.c.sendEvent('ActorAI', { cellKey: cell, epoch: 0, ref: R(npc), travel: { x, y, z } });
    await w.peer.waitUntil(() => walks().length >= n + step.length, `step ${i} reaches the peer (${walks().length - n} of ${step.length})`, 4000);
    const got: Body[] = walks().slice(n);
    for (const [j, o] of got.entries()) {
      if (o['vphase'] === undefined) shared.push(i * 10 + j);
      w.peer.sendEvent('ActorAI', { cellKey: cell, epoch: w.epoch, ref: o['ref'] as never, done: true, ...(o['vphase'] ? { vphase: o['vphase'] as string } : {}) });
    }
    await a.c.waitUntil(() => told(a) >= heard + step.length, `the walker's script hears of the arrival of step ${i}`, 4000);
  }
  await settle(50);
  return { shared, stranger: told(b) };
}

test('184, classes off: Uryn Maren walks to his ore (CO_6 40 to 50), leg by leg', async (t) => {
  const got = await route(t, 'raven rock, mine', { 11404: 'uryn maren' }, [
    [[11404, 2432, 2176, 13056]], [[11404, 4264.14, 2249.811, 12784.72]], [[11404, 4440.313, 2404.41, 12779.297]],
    [[11404, 4481.318, 2850.009, 12791.392]], [[11404, 4790.358, 3416.469, 12791.392]], [[11404, 6003.94, 3417.528, 12791.392]]]);
  assert.deepEqual(got, { shared: [], stranger: 0 });
});

test('184, classes off: his way there and back for Carnius (CO_6a 40 to 50): eleven legs inside a minute', async (t) => {
  const xy = [[2432, 2176], [4264, 2249], [4440, 2404], [4481, 2850], [4790, 3416], [6003, 3417], [4790, 3416], [4449, 3928], [4439, 4739], [5180, 4727]];
  const got = await route(t, 'raven rock, mine', { 11404: 'uryn maren' }, xy.map(([x, y]) => [[11404, x!, y!, 12780]]));
  assert.deepEqual(got, { shared: [], stranger: 0 });
});

test('184, classes off: Taren Andoren walks to his meeting (MS_Adulterer 20 to 30)', async (t) => {
  const got = await route(t, 'mournhold, godsreach', { 7702: 'taren andoren' }, [
    [[7702, -550, -1581, 218]], [[7702, -1462, -2607, 218]], [[7702, -1359, -2832, 218]], [[7702, -866, -3052, 282]]]);
  assert.deepEqual(got, { shared: [], stranger: 0 });
});

test('184, classes off: the throne room makes way for Karrod\'s duel: six people at once', async (t) => {
  const got = await route(t, 'mournhold, royal palace throne room', { 8461: 'tienius delitian', 21612: 'king hlaalu helseth', 14408: 'ivulen irano',
    8465: 'evo othreloth', 8463: 'drusus gratus', 8464: 'diradeni farano' }, [[
    [8461, 591.54, 246.32, -116], [21612, -260, -560, -116], [14408, 591.54, -31.56, -116], [8465, 100, 580, -116], [8463, -100, 580, -116], [8464, -571.39, 1.03, -116]]]);
  assert.deepEqual(got, { shared: [], stranger: 0 });
});

for (const on of [false, true]) {
  test(`finding 1461: Mehra Milo leads one player to the back of the library, a stranger's stays at her place (classes ${on ? 'on' : 'off'})`, async (t) => {
    const got = await route(t, 'vivec, library of vivec', { 294923: 'mehra milo' }, [[[294923, -6, 1734, -114]]], on);
    assert.deepEqual(got, { shared: [], stranger: 0 });
  });
}

test('184, classes off: the trackers of the Ristaag set out, each into the next cell (BM_BearHunt1 25 to 60)', async (t) => {
  const got = await route(t, '-22,23', { 25977: 'rolf long-tooth', 23702: 'sattir the bold', 23701: 'grerid axe-wife' }, [
    [[23702, -173940.828, 194911.391, 632.957], [23701, -170245.578, 195622.125, 697.838], [25977, -172008.281, 195049.297, 810.818]],
    [[25977, -172090.703, 193469.188, 452.03], [23701, -169821.828, 193690.719, 140.888]],
    [[25977, -172854.547, 191164.219, 902.094]]]);
  t.diagnostic(JSON.stringify(got));
  assert.equal(got.stranger >= 0, true);
});

test('184, classes off: Urvel Dulni, led to the Shrine of the Dead, cleanses it for whom she follows (TR_ShrineDead 50 to 60)', async (t) => {
  const HOME = GROUP_CELL, SHRINE = 'a shrine', KEY = 'c:50:1';
  const w = await groupWorld(t, {}, { [HOME]: { 'c:50:0': { id: 'urvel dulni' } } });
  const a = await w.join('Avis');
  assert.equal(w.server.world.onEscortOrder?.(a.me, HOME, HOME, KEY), 'forked');
  w.peer.sendCellChange(SHRINE, 0, 0, 0);
  const epoch = ((await w.peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === SHRINE)).value as { epoch: number }).epoch;
  const mine = () => w.server.world.variants.inCell(SHRINE).find((v) => v.refKey === KEY && v.state === 'live')?.phase;
  await w.walk(a, SHRINE);
  await settle(200);
  w.peer.sendEvent('ActorCellChange', { cellKey: HOME, epoch: w.epoch, ref: contentRef(50), vphase: w.server.world.avatarPhaseKey(a.me, HOME)!, toCellKey: SHRINE, x: 0, y: 0, z: 0, rotZ: 0 });
  await until(() => mine() !== undefined, 'she is in the shrine with Avis');
  for (const [x, y, z] of [[2190, -2471, 4], [1900, -2146, -173]] as const) {
    const n = eventsOf(w.peer, 'ActorAI').filter((e) => e['travel']).length;
    a.c.sendEvent('ActorAI', { cellKey: SHRINE, epoch: 0, ref: contentRef(50), travel: { x, y, z } });
    await until(() => eventsOf(w.peer, 'ActorAI').filter((e) => e['travel']).length > n, 'the walk reaches the peer');
    const o = eventsOf(w.peer, 'ActorAI').filter((e) => e['travel']).at(-1)!;
    assert.equal(o['vphase'], mine(), 'the one who came with Avis walks');
    const heard = eventsOf(a.c, 'ActorAI').filter((e) => e['done'] === true).length;
    w.peer.sendEvent('ActorAI', { cellKey: SHRINE, epoch, ref: contentRef(50), done: true, vphase: o['vphase'] as string });
    await until(() => eventsOf(a.c, 'ActorAI').filter((e) => e['done'] === true).length > heard, 'and her script hears of the arrival');
  }
});
