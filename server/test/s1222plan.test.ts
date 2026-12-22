// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1466: s1222 must not boot into Mortrag Glacier's Outer Ring with ?start=. The ring has no COC
// marker and no teleport door whose far side leads back in, so the engine's --start
// (World::findInteriorPosition) falls back to the first static, In_maze01 at (0,0,0), above the
// maze's centre: both players died there within 2 s of arriving (91d737a5 x2, 2cdbf4ea), respawned
// in Seyda Neen, and every snapto after ran outdoors. The scenario arrives where the Entry's load
// door puts a player instead. Pinned here on the shape and, on the retail masters, on the ESM.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { join } from 'node:path';
import { MW, shape, skipRetail, skipUnless } from './tmaplan';

const FILE = 's1222-hircine-maze-carius-ally-or-rival.mjs';
type Ref = { id: string; pos: number[]; destCell?: string; dest?: number[] };

test('s1222: never boots into the ring; arrives by PositionCell from the hut, the relogs too', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcNoMatch(s, /pairIn\(ctx, RING\b/, 'pairIn into the ring lands on the engine\'s fallback spot');
  srcNoMatch(s, /startCell: RING\b/, 'a relog booted into the ring lands on the fallback spot too');
  srcMatch(s, /pairIn\(ctx, HUT, 'cx', MARKS\)/);
  srcMatch(s, /goInto\(ctx, c, HUT_VIA, RING, \{ \.\.\.ARRIVE/);
  srcMatch(s, /noDeath\(ctx, c\.name, 'arriving in the ring'\)/);
});

test('s1222 on the retail masters: the ring\'s --start is the fallback; ARRIVE is the Entry door\'s destination', { skip: skipRetail(FILE) }, async () => {
  const { readRecords, zstr, sub } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (p: string) => Iterable<{ type: string; subs: [string, Buffer][] }>;
    zstr: (b?: Buffer) => string; sub: (r: unknown, n: string) => Buffer | undefined;
  };
  const m = await import(`../../wasm-build/mp-scenarios/${FILE}` as string) as {
    RING: string; HUT: string; HUT_VIA: string; ENTRY: string; ARRIVE: { x: number; y: number; z: number };
  };
  const cells = new Map<string, Ref[]>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    for (const r of readRecords(join(MW!, f))) {
      if (r.type !== 'CELL') continue;
      const name = zstr(sub(r, 'NAME')).toLowerCase();
      const refs: Ref[] = cells.get(name) ?? [];
      let cur: Ref | null = null;
      for (const [k, v] of r.subs) {
        if (k === 'FRMR') { cur = { id: '', pos: [] }; refs.push(cur); }
        else if (cur && k === 'NAME') cur.id = zstr(v).toLowerCase();
        else if (cur && k === 'DATA' && v.length === 24) cur.pos = [0, 1, 2].map((i) => v.readFloatLE(i * 4));
        else if (cur && k === 'DODT') cur.dest = [0, 1, 2].map((i) => v.readFloatLE(i * 4));
        else if (cur && k === 'DNAM') cur.destCell = zstr(v).toLowerCase();
      }
      cells.set(name, refs);
    }
  }
  const ring = cells.get(m.RING.toLowerCase())!;
  assert.ok(ring?.length, `${m.RING} is not in the masters`);
  // findInteriorPosition: no marker, and no teleport door of the ring has a door back in on its far side.
  assert.ok(!ring.some((r) => /^(cocmarkerheading|xmarkerheading)$/.test(r.id)), 'the ring has a marker: --start would land on it');
  for (const d of ring.filter((r) => r.destCell)) {
    const back = (cells.get(d.destCell!) ?? []).filter((r) => r.destCell === m.RING.toLowerCase());
    assert.equal(back.length, 0, `${d.id}'s far side (${d.destCell}) has a door back into the ring: --start would use it`);
  }
  // The way in: the Entry's load door, whose destination is ARRIVE.
  const ins = (cells.get(m.ENTRY.toLowerCase()) ?? []).filter((r) => r.destCell === m.RING.toLowerCase());
  assert.equal(ins.length, 1, 'one door of the Entry leads into the ring');
  const [x, y, z] = ins[0]!.dest!;
  assert.ok(Math.hypot(x! - m.ARRIVE.x, y! - m.ARRIVE.y) < 5 && Math.abs(z! - m.ARRIVE.z) < 5, `ARRIVE ${JSON.stringify(m.ARRIVE)} is not the Entry door's destination (${[x, y, z].map((v) => Math.round(v ?? 0))})`);
  // The PositionCell runs on a ref standing in the hut the pair boots in.
  assert.ok((cells.get(m.HUT.toLowerCase()) ?? []).some((r) => r.id === m.HUT_VIA), `no ${m.HUT_VIA} in ${m.HUT}`);
});

test('s1222: B\'s hostile Carius is read from the peer\'s fork, not B\'s puppet\'s Fight (OT3-1466)', { skip: skipUnless(FILE) }, async () => {
  const s = shape(FILE);
  // 59a34a14: B's puppet read fight 30 (the shared base) while the peer's forked variant struck B.
  srcNoMatch(s, /\[\$\{JSON\.stringify\(CARIUS\)\}\]\|\|\{\}\)\.fight >= 100/, 'B\'s puppet carries the shared Fight, never the variant\'s');
  const m = await import(`../../wasm-build/mp-scenarios/${FILE}` as string) as { hostileFork: (ctx: unknown, who: string, key: string) => unknown };
  const line = (o: object) => `{"ts":"x","level":"info",${JSON.stringify(o).slice(1)}`;
  const ctx = { serverLogTail: () => [
    line({ event: 'actor.talker_fight_fork', from: 'cx-a', key: 'c:33296:3', fork: 'forked' }),
    line({ event: 'actor.talker_fight_fork', from: 'cx-b', key: 'c:9:9', fork: 'forked' }),
    line({ event: 'actor.talker_fight_fork', from: 'cx-b', key: 'c:33296:3', fork: 'refused' }),
  ].join('\n') };
  assert.equal(m.hostileFork(ctx, 'cx-b', 'c:33296:3'), null, 'another player\'s, another ref\'s and a refused fork are not B\'s');
  const ok = { serverLogTail: () => line({ event: 'actor.talker_fight_fork', from: 'cx-b', key: 'c:33296:3', fork: 'forked' }) };
  assert.ok(m.hostileFork(ok, 'cx-b', 'c:33296:3'));
});

test('s1222: the Hounds about each player are cleared before the relogs, while keepFull holds (OT3-1466)', { skip: skipUnless(FILE) }, async () => {
  const s = shape(FILE);
  // 27d39a14: the relog restores the record's maximum (bases_repaired 515 -> 30) where A left, and the
  // Hound still hunting A at the gate killed it 2 s after the restore: A woke in Seyda Neen.
  const clear = s.indexOf('for (const c of [a, b]) await clearHounds(ctx, c)');
  const stop = s.indexOf('} finally { for (const s of stops) await s(); }'), relog = s.indexOf("relogFresh(ctx, a, 'cx-a'");
  assert.ok(clear > 0 && clear < stop && stop < relog, `the Hounds are cleared inside the keepFull window, before the relog (${clear}, ${stop}, ${relog})`);
  const m = await import(`../../wasm-build/mp-scenarios/${FILE}` as string) as { houndNearExpr: (n: number) => string };
  const at = (probe: object, pose: object | null) => {
    const window = { omw: { state: { actorProbe: JSON.stringify(probe), pose: JSON.stringify(pose) } } };
    return new Function('window', `return ${m.houndNearExpr(4000)};`)(window) as boolean;
  };
  assert.equal(at({ bm_werewolf_maze1: { x: 100, y: 450, dead: false } }, { x: 40, y: 450 }), true);
  assert.equal(at({ bm_werewolf_maze1: { x: 100, y: 450, dead: true } }, { x: 40, y: 450 }), false, 'a lone corpse is not a Hound');
  // OT3-1482 (9e83068c, both tries): the nearest row a corpse, 3 more bodies behind it; one of them
  // (3:31766) killed A 4 s after the relog. The loop goes on while a body may stand.
  assert.equal(at({ bm_werewolf_maze1: { x: 100, y: 450, dead: true, n: 3 } }, { x: 40, y: 450 }), true, 'a corpse row with more bodies behind it stops the clearing');
  assert.equal(at({ bm_werewolf_maze1: { x: 3000, y: 450 } }, { x: 40, y: 450 }), true, 'a Hound 3000 u off is left to hunt the relog');
  assert.equal(at({ bm_werewolf_maze1: { x: 5000, y: 450 } }, { x: 40, y: 450 }), false, 'a far Hound is left');
  assert.equal(at({}, { x: 40, y: 450 }), false);
});
