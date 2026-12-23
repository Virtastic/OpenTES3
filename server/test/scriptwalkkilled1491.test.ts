// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1491: SATTIR THE BOLD, SENT OFF AND KILLED BY THE SAME SCRIPT (BM_BearHunt1). trackerScript walks him ahead
// of the player, kills him there with SetHealth 0, and gives stage 40 to whoever comes within 200 of him. He walks as the
// character's own copy (finding 1360), and a kill of somebody with a copy left no body at all: a player who had gone away
// or signed out before finding him had nobody to find. Refs and places are the retail ones (Bloodmoon.esm; content file 1 here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { evs, K, questWorld, R, settle, type Body } from './questmpworld';

const HOME = '-22,23', SATTIR = 23702, TO = { x: -173940, y: 194911, z: 632 };

for (const on of [false, true]) {
  test(`finding 1491: Sattir lies where his walk had led him, when the player comes back; a stranger meets him alive (script classes ${on ? 'on' : 'off'})`, async (t) => {
    const w = await questWorld(t, { [SATTIR]: 'sattir the bold' }, { cell: HOME, config: { sharing: { scriptClasses: on }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } },
      tables: { 'phase-refs.json': { [HOME]: { [`c:${SATTIR}:0`]: { id: 'sattir the bold', ops: ['kill'], stages: ['bm_bearhunt1:40'] } } } } });
    const a = await w.join('w-a'), b = await w.join('w-b');
    const back = async (p: typeof a): Promise<Body> => {
      p.c.sendCellChange('9,9', 0, 0, 0);
      await settle();
      p.c.inbox.events.length = 0;
      p.c.sendCellChange(HOME, 0, 0, 0);
      await settle(400);
      return evs(p.c, 'WorldCellState').filter((s) => s['cellKey'] === HOME).at(-1)!;
    };
    const lies = (s: Body): unknown[] => [((s['deaths'] ?? []) as string[]).includes(K(SATTIR)), ((s['disabled'] ?? []) as string[]).includes(K(SATTIR))];
    if (on) a.c.sendEvent('ScriptEffect', { ref: R(SATTIR), cellKey: HOME, kind: 'ai', args: { package: 'travel', ...TO, order: true }, script: 'trackerscript' } as never);
    else a.c.sendEvent('ActorAI', { cellKey: HOME, epoch: 0, ref: R(SATTIR), travel: TO });
    await settle(400);
    const copy = w.server.world.variants.inCell(HOME).find((v) => v.refKey === K(SATTIR));
    assert.equal(w.fact(a, SATTIR, HOME)?.t, 'forked', 'he walks as their own copy');
    // The peer's own stream says how far he has got (the server reads one frame in twenty).
    const tag = w.server.world['phaseStream'].setIdOf(HOME, K(SATTIR), copy!.phase)!;
    for (let i = 0; i < 21; i++) w.peer.sendActorMoveBatch(w.epoch + tag * 2 ** 24, [{ ref: { index: SATTIR, contentFile: 1 }, pose: { ...TO, yaw: 0, pitch: 128, flags: 0, animVel: 0, counter: 0 } }]);
    await settle();
    a.c.sendEvent('ScriptEffect', { ref: R(SATTIR), cellKey: HOME, kind: 'kill', args: {}, script: 'trackerscript' } as never);
    await settle(400);
    const f = w.fact(a, SATTIR, HOME) as { t: string; lies?: { pos?: number[] } } | undefined;
    assert.equal(f?.t, 'dead');
    assert.deepEqual(lies(await back(a)), [true, false], 'nobody lies there');
    assert.deepEqual(f?.lies?.pos?.map((n) => Math.round(n / 8)), [TO.x, TO.y, TO.z].map((n) => Math.round(n / 8)), 'where the walk had led him');
    assert.deepEqual(lies(await back(b)), [false, false], 'he is dead for a stranger');
  });
}
