// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s1989 (finding 780: an enemy a quest brings in, killed and looted by two characters) and s1990 (a hand-in across a
// reload): what they name is what the retail masters hold. Skips without wasm-build/ or the masters.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, factsOf } from './esmfacts';
// @ts-ignore -- a plain .mjs tool, no types
import { readRecords, zstr } from '../tools/esm-reader.mjs';

const F89 = join(SCEN_DIR, 's1989-quest-enemy-killed-twice-looted-twice.mjs'), F90 = join(SCEN_DIR, 's1990-hand-in-across-a-reload.mjs');
const built = existsSync(F89) && existsSync(F90) ? false : 'wasm-build/ is not part of the server image';
type Rec = { type: string; subs: [string, Buffer][] };

test('s1989: the blade writes the stage, the stage wakes the champion, and it carries the shield',
  { skip: built || (MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Bloodmoon.esm') }, async () => {
    const s = await import(F89) as Record<'HUT' | 'VIA' | 'BARROW' | 'BLADE' | 'QUEST' | 'FOE' | 'LOOT', string> & { STAGE: number; BESIDE: { x: number; y: number } };
    const esm = join(MW!, 'Bloodmoon.esm');
    const f = await factsOf(esm);
    const placed = (id: string) => f.refs.filter((r) => r.id.toLowerCase() === id);
    for (const [id, cell] of [[s.VIA, s.HUT], [s.BLADE, s.BARROW], [s.FOE, s.BARROW]] as const) {
      assert.deepEqual(placed(id).map((r) => r.cell.toLowerCase()), [cell.toLowerCase()], `${id} is placed once, in "${cell}"`);
    }
    const [x, y] = placed(s.BLADE)[0]!.pos;
    assert.ok(Math.hypot(x! - s.BESIDE.x, y! - s.BESIDE.y) < 200, 'the two stand beside the blade');
    const recs = new Map<string, Rec>();
    for (const r of readRecords(esm) as Iterable<Rec>) if (r.type === 'CREA' || r.type === 'WEAP') recs.set(zstr(r.subs.find(([k]) => k === 'NAME')![1]).toLowerCase(), r);
    const scriptOf = (id: string) => {
      const name = zstr(recs.get(id)!.subs.find(([k]) => k === 'SCRI')![1]).toLowerCase() as string;
      return [...f.scripts].find(([k]) => k.toLowerCase() === name)![1];
    };
    assert.match(scriptOf(s.BLADE), new RegExp(`onpcadd == 1[^]*journal "?${s.QUEST}"? ${s.STAGE}\\b`, 'i'));
    assert.match(scriptOf(s.FOE), new RegExp(`getjournalindex "?${s.QUEST}"? == ${s.STAGE}[^]*\\benable\\b`, 'i'));
    const pack = recs.get(s.FOE)!.subs.filter(([k]) => k === 'NPCO').map(([, v]) => [v.readInt32LE(0), zstr(v.subarray(4, 36)).toLowerCase()]);
    assert.ok(pack.some(([n, id]) => n === 1 && id === s.LOOT), `${s.FOE} carries ${JSON.stringify(pack)}`);
  });

test('s1990: the line that takes the shirts pays the belt and closes the errand, and only the done line is left',
  { skip: built || (MW ? false : 'no retail Morrowind.esm') }, async () => {
    const s = await import(F90) as Record<'SHOP' | 'WHO' | 'TOPIC' | 'QUEST' | 'SHIRT' | 'BELT' | 'HAND_IN' | 'DONE_LINE', string> & { DONE: number; N: number };
    const f = await factsOf(join(MW!, 'Morrowind.esm'));
    assert.deepEqual(f.refs.filter((r) => r.id.toLowerCase() === s.WHO).map((r) => r.cell.toLowerCase()), [s.SHOP.toLowerCase()]);
    for (const id of [s.HAND_IN, s.DONE_LINE]) {
      const i = f.infos.find((q) => q.id === id);
      assert.deepEqual([i?.topic.toLowerCase(), i?.actor.toLowerCase()], [s.TOPIC, s.WHO], `INFO ${id}`);
    }
    const result = f.infos.find((q) => q.id === s.HAND_IN)!.result.toLowerCase().replace(/"/g, '');
    for (const l of [`player->removeitem ${s.SHIRT} ${s.N}`, `player->additem ${s.BELT} 1`, `journal ${s.QUEST} ${s.DONE}`]) assert.ok(result.includes(l), `the hand-in has no "${l}": ${result}`);
  });
