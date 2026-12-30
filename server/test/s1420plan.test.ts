// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1052: s1420 plays the Puzzle Canal's drowning puzzle for two players. Pins the scenario's
// shape and, on the retail masters, the script it reads (the stairs' states and what they
// Disable/Enable), the objects it asks GetDisabled about and the keys of the facts it logs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { retail, scriptOn, shape, skipRetail, skipUnless } from './tmaplan';
import { markersAreCode } from './partsplan';

const FILE = 's1420-puzzle-canal-drowning.mjs';

test('s1420: one scenario of that id, class table on, per-character reads, documented in JOURNEY.md', { skip: skipUnless(FILE) }, () => {
  const s = shape(FILE);
  assert.match(s, /export const serverRules = SCRIPT_CLASSES_RULES/);
  assert.match(s, /mwRead\(ctx, c, READER, `"\$\{rec\}"->GetDisabled`\)/);
  assert.match(s, /await loseHealth\(ctx, c, READER, 5\)/, 'the simulator has the health down too');
  assert.match(s, /pair\(ctx, 'pcd', HOUSE\.cell\)/, 'who starts in the room starts under water and drowns while the other page loads');
  assert.match(s, /f\.add\(`A drowned and B, who did not/);
});

test('s1420: the step beside a leader (finding 2283) waits for its mend, and is told by code', { skip: skipUnless(FILE) }, async () => {
  const m = await import('../../wasm-build/mp-scenarios/s1420-puzzle-canal-drowning.mjs' as string) as { ORDER: number[]; EXTRA: number[]; NEEDS: Record<string, [string, string]> };
  assert.deepEqual([...m.ORDER, ...m.EXTRA], [2283]);
  markersAreCode(m);
});

test('s1420 on the retail masters: the stairs script, the four objects and the reader are what the scenario says', { skip: skipRetail(FILE) }, async () => {
  const { db } = await retail();
  const m = await import('../../wasm-build/mp-scenarios/s1420-puzzle-canal-drowning.mjs' as string) as {
    CELL: string; READER: string; OBJECTS: Record<string, string>; REFKEYS: string[]; HOUSE: { rec: string; cell: string };
  };
  const script = scriptOn(db, 'puzzle canal stairs');
  assert.ok(/Player->GetHealth <= 10/i.test(script), 'the drowning is health <= 10');
  for (const rec of [m.OBJECTS.bridgeA, m.OBJECTS.bridgeB]) {
    assert.ok(new RegExp(`"${rec}"->disable[\\s\\S]*"${rec}"->enable`, 'i').test(script), `${rec} is disabled at start and enabled by the puzzle`);
  }
  assert.ok(/"puzzle canal glow"->disable/i.test(script) && /"Puzzle Canal Force Field"->disable/i.test(script), 'the puzzle disables the glow and the force field');
  // Every named object and the reader are placed in the room; the fact keys are theirs.
  const places = (id: string) => db.refsById.get(id.toLowerCase()) ?? [];
  const keys: string[] = [];
  for (const rec of [...Object.values(m.OBJECTS), m.READER]) {
    const p = places(rec);
    assert.equal(p.length, 1, `${rec} is placed once`);
    assert.equal(p[0]!.cell, m.CELL.toLowerCase(), `${rec} is in ${m.CELL}`);
    if (rec !== m.READER) keys.push(p[0]!.refKey);
  }
  assert.ok(places(m.HOUSE.rec).some((p) => p.cell === m.HOUSE.cell.toLowerCase()), `${m.HOUSE.rec} stands in ${m.HOUSE.cell}`);
  // The scan counts Morrowind.esm as file 0, the server as file 1 (builtin.omwscripts is its 0).
  assert.deepEqual(keys.map((k) => k.replace(/:0$/, ':1')), m.REFKEYS, 'the fact keys the scenario logs are the objects\' refKeys');
});

// The sim peer holds the room, so the server keeps a client's Enable and Disable there only for a phase ref
// (worldstate.ts `enabled`, world.enabled_peer_only). Without these rows the force field was back after a
// relog, and the stairs' script, at its last state, never took it away again.
test('s1420 on the retail masters: the bridges, the glow, the force field and the stairs are phase refs', { skip: skipRetail(FILE) }, async () => {
  const { files } = await retail();
  const { scan } = await import('../tools/scan-quests.mjs' as string) as { scan: (f: string[]) => { refs: Record<string, Record<string, { id: string; ops: string[] }>>; scriptClasses: Record<string, { analysis?: { wayOpened?: unknown } }> } };
  const tables = scan(files), room = tables.refs['vivec, puzzle canal, center'] ?? {};
  // Finding 886: what the server goes by, and every object of it is a phase ref of the room.
  assert.deepEqual(tables.scriptClasses.puzzlecanal?.analysis?.wayOpened,
    { shown: ['puzzle canal bridge a', 'puzzle canal bridge b'], gone: ['puzzle canal force field', 'puzzle canal glow'] });
  assert.deepEqual(Object.values(room).map((r) => r.id.toLowerCase()).filter((id) => id.startsWith('puzzle canal')).sort(),
    ['puzzle canal bridge a', 'puzzle canal bridge b', 'puzzle canal force field', 'puzzle canal glow', 'puzzle canal stairs']);
  const ops = (k: string) => [...(room[k]?.ops ?? [])].sort();
  assert.deepEqual([ops('c:270744:0'), ops('c:270743:0')], [['disable', 'enable'], ['disable', 'enable']], 'the bridges are hidden, then shown');
  assert.deepEqual([ops('c:477493:0'), ops('c:477492:0'), ops('c:209792:0')], [['disable'], ['disable'], ['disable']], 'the glow, the field and the stairs go');
});
