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

// Tadera Andules (SadriThief, MS_THIEF): the same script lays her down in the sewers and kills her there. The page lets the dead rise whom
// a later record of the cell leaves out (OT3-839, finding 1493), so the friend who stays is told of her every time.
test('finding 1492: killed where a script had put her: a friend who stays there is told in every later record that she lies there', async (t) => {
  const HOME_OF = 'mournhold, sadri manor', SEWER = 'old mournhold: residential sewers', TADERA = 22867;
  const at = { x: -3203.457, y: 11987.781, z: 340.149, rotZ: 1.2 };
  const row = { id: 'tadera andules', ops: ['kill', 'move'], stages: ['ms_thief:30'] };
  const w = await questWorld(t, {}, { cell: SEWER, tables: { 'phase-refs.json': { [HOME_OF]: { [`c:${TADERA}:0`]: row }, [SEWER]: { [`c:${TADERA}:0`]: { ...row, home: HOME_OF } } } } });
  const a = await w.join('t-a'), b = await w.join('t-b');
  await w.party(a, b);
  await settle(400);
  a.c.sendEvent('ScriptEffect', { ref: R(TADERA), cellKey: HOME_OF, kind: 'move', args: { ...at, destCellKey: SEWER }, script: 'sadrithief' } as never);
  await settle(300);
  a.c.sendEvent('ScriptEffect', { ref: R(TADERA), cellKey: SEWER, kind: 'kill', args: {}, script: 'sadrithief' } as never);
  await settle(300);
  assert.deepEqual(evs(b.c, 'ActorDeath').map((e) => [e['cellKey'], e['mute']]), [[SEWER, true]]);
  const me = w.server.roster.inWorld().find((p) => p.name === 't-b')!;
  for (const again of [1, 2]) {
    b.c.inbox.events.length = 0;
    await w.server.world.sendCellState(me, SEWER);
    await settle(200);
    const s = evs(b.c, 'WorldCellState').filter((e) => e['cellKey'] === SEWER).at(-1)!;
    assert.deepEqual([(s['deaths'] as string[]).includes(K(TADERA)), (s['disabled'] as string[]).includes(K(TADERA))], [true, false], `record ${again}`);
    await settle(2200); // past the fact sweep
  }
  assert.deepEqual(evs(b.c, 'ObjectEnabled').concat(evs(b.c, 'ActorRevive')), []);
});
