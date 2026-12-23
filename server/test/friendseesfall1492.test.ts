// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1492: A FRIEND BESIDE YOU SEES THEM FALL. A quest's script kills on the leader's page, and the simulator hears
// nothing of it, so nothing told a friend in the same world: whoever stood there went out like a light, and whoever the
// script had sent off first (Sattir the Bold, BM_BearHunt1) stood on for good. Retail refs and place (content file 1 here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { evs, K, questWorld, R, settle } from './questmpworld';

const HOME = '-22,23', SATTIR = 23702;
for (const walks of [false, true]) {
  test(`finding 1492: killed by a script on the leader's page, ${walks ? 'sent off first' : 'where he stands'}: the friend sees him fall, a stranger does not`, async (t) => {
    const w = await questWorld(t, { [SATTIR]: 'sattir the bold' }, { cell: HOME, config: { limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } },
      tables: { 'phase-refs.json': { [HOME]: { [`c:${SATTIR}:0`]: { id: 'sattir the bold', ops: ['kill', 'disable'], stages: ['bm_bearhunt1:40'] } } } } });
    const a = await w.join('w-a'), b = await w.join('w-b'), c = await w.join('w-c');
    await w.party(a, b);
    if (walks) a.c.sendEvent('ActorAI', { cellKey: HOME, epoch: 0, ref: R(SATTIR), travel: { x: -173940, y: 194911, z: 632 } });
    await settle(400);
    for (const p of [a, b, c]) p.c.inbox.events.length = 0;
    const told = (p: typeof a): unknown[] => p.c.inbox.events.filter((e) => ['ActorDeath', 'ObjectEnabled'].includes(e.name))
      .map((e) => { const v = e.value as { enabled?: boolean; mute?: boolean }; return e.name === 'ActorDeath' ? `falls${v.mute ? ', not their kill' : ''}` : v.enabled ? 'shown' : 'hidden'; });
    a.c.sendEvent('ScriptEffect', { ref: R(SATTIR), cellKey: HOME, kind: 'kill', args: {}, script: 'trackerscript' } as never);
    await settle(400);
    assert.deepEqual([a, b, c].map(told), [[], ['falls, not their kill'], []]);
    // He stays down for the friend too, and the end of the hunt takes him away.
    b.c.sendCellChange('9,9', 0, 0, 0);
    await settle();
    b.c.sendCellChange(HOME, 0, 0, 0);
    await settle(400);
    assert.ok((evs(b.c, 'WorldCellState').filter((s) => s['cellKey'] === HOME).at(-1)!['deaths'] as string[]).includes(K(SATTIR)));
    b.c.inbox.events.length = 0;
    a.c.sendEvent('ObjectEnabled', { ref: R(SATTIR), cellKey: HOME, enabled: false, script: 'sattirscript' });
    await settle(400);
    assert.deepEqual(told(b), ['hidden']);
  });
}
