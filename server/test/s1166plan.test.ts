// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: s1166 plays the Ahemmusa outcasts (MV_OutcastAshlanders) for two players. Pins, without a
// browser, the scenario's shape, and on the retail masters: Athanden Girith's four lines and their
// dead-count filters (the opening line wants both outcasts alive, the pay line both dead), that the
// ten hides are ordinary loot carried by Emul-ran alone (NOT a quest item: the reason the scenario
// asks whether B finds its own), the snap spots, and the matrix planner's lines and dead seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { gridOf, infoOf, placesOf, plansOf, resultHas, retail, shape, skipRetail, skipUnless, type Info } from './tmaplan';

const FILE = 's1166-ashlander-outcasts.mjs';
const dead = (i: Info, who: string, cmp: string) => assert.ok(i.conds.some((c) => c.type === '6' && c.name === who && c.cmp === cmp && c.value === 0),
  `INFO ${i.id} has no dead-count filter ${who} ${cmp === '0' ? '== 0' : '> 0'}: ${JSON.stringify(i.conds)}`);

test('s1166: one scenario of that id, B after A, the dead-count finding, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  srcMatch(s, /QUEST = 'mv_outcastashlanders'/);
  srcMatch(s, /await take\(ctx, b, f, Math\.PI, "A killed both outcasts"\)/, 'B takes the quest only after A killed both');
  srcMatch(s, /the outcasts' GetDeadCount is not \$\{c\.name\}'s own/);
  srcMatch(s, /loot:\$\{OUTCASTS\[0\]\}:\$\{HIDES\}/);
});

test('s1166 on the retail masters: the lines, the dead filters, the hides, the spots and the planner agree', { skip: skipRetail(FILE) }, async () => {
  const { db, files } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1166-ashlander-outcasts.mjs' as string) as {
    INFO: Record<string, string>; ATHANDEN: string; OUTCASTS: string[]; HIDES: string; N_HIDES: number;
    SPOTS: Record<string, { x: number; y: number; z: number; cell: string }>;
  };
  const A = m.ATHANDEN, [emul, kashtes] = m.OUTCASTS as [string, string];
  const greet = infoOf(db, 'greeting 5', m.INFO.greet!, A);
  dead(greet, emul, '0'); dead(greet, kashtes, '0');
  resultHas(greet, /Journal "MV_OutcastAshlanders" 10/i);
  resultHas(infoOf(db, 'robbed me', m.INFO.robbed!, A), /Journal "MV_OutcastAshlanders" 20/i, /Choice "[^"]+" 1/i);
  resultHas(infoOf(db, 'robbed me', m.INFO.accept!, A), /Journal "MV_OutcastAshlanders" 30/i);
  const paid = infoOf(db, "girith's guar hides", m.INFO.paid!, A);
  dead(paid, emul, '2'); dead(paid, kashtes, '2');
  assert.ok(paid.conds.some((c) => c.type === '5' && c.name === m.HIDES && c.value === m.N_HIDES), 'the pay line wants the ten hides');
  resultHas(paid, /Journal "MV_OutcastAshlanders" 100/i, /Player->RemoveItem "Ingred_Guar_Hide_Girith" 10/i);
  // The hides: ordinary loot, ten of them on Emul-ran.
  const { newState, collect, finish } = await import('../tools/quest-items.mjs' as string) as { newState: () => unknown; collect: (s: unknown, r: unknown) => void; finish: (s: unknown) => { questItems: string[] } };
  const { readRecords, zstr } = await import('../tools/esm-reader.mjs' as string) as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: Buffer) => string };
  const st = newState();
  const carriers: string[] = [];
  for (const f of files) for (const r of readRecords(f)) {
    collect(st, r);
    if (r.type !== 'NPC_') continue;
    for (const [k, v] of r.subs) if (k === 'NPCO' && zstr(v.subarray(4, 36)).toLowerCase() === m.HIDES) carriers.push(`${zstr(r.subs.find(([n]) => n === 'NAME')![1]).toLowerCase()}:${v.readInt32LE(0)}`);
  }
  assert.deepEqual(carriers, [`${emul}:${m.N_HIDES}`], 'Emul-ran alone carries the ten hides');
  assert.ok(!finish(st).questItems.includes(m.HIDES), 'the hides are ordinary loot, not a quest item (more than three copies)');
  // The spots.
  for (const [key, rec, radius] of [['trader', A, 400], ['camp', emul, 600], ['camp', kashtes, 600]] as const) {
    const s = m.SPOTS[key]!, p = placesOf(db, rec);
    assert.equal(p.length, 1, `${rec} is placed once`);
    assert.equal(gridOf(s.x, s.y), s.cell); assert.equal(p[0]!.cell, s.cell, `${rec} is in ${s.cell}`);
    assert.ok(Math.hypot(s.x - p[0]!.pos![0]!, s.y - p[0]!.pos![1]!) < radius, `${key} is near ${rec}`);
  }
  // The planner.
  const plan = (await plansOf(/^mv_outcastashlanders$/)).find((p) => p.id === 'mv_outcastashlanders')!;
  const at = (n: number) => plan.steps.find((x) => x.stage === n);
  assert.equal(at(10)?.expectInfo, m.INFO.greet);
  assert.equal(at(20)?.expectInfo, m.INFO.robbed);
  assert.deepEqual(at(30)?.choices?.map((c) => [c.n, c.expectInfo]), [[1, m.INFO.accept]]);
  assert.equal(at(100)?.expectInfo, m.INFO.paid);
  assert.deepEqual(at(100)?.seams?.filter((x) => x.k === 'dead').map((x) => x.npc).sort(), [emul, kashtes].sort());
});
