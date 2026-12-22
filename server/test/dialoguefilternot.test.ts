// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1934: tools/dialogue-filter.mjs (the plan tests ask it which line an NPC answers) read "Not Cell X = 1" as "inside
// X", the reverse of the game: the engine never looks at the comparison of a Not ID / Faction / Class / Race / Cell
// condition (openmw/apps/openmw/mwdialogue/filter.cpp, Type_Inverted). The retail files write "= 1" on most of them.
import test from 'node:test';
import assert from 'node:assert/strict';

const NPC = { id: 'someone', faction: 'redoran', cls: 'guard', race: 'dark elf' };
const KINDS: [type: string, own: string][] = [['7', NPC.id], ['8', NPC.faction], ['9', NPC.cls], ['A', NPC.race], ['B', 'vivec']];

test('a Not condition fails for the thing it names and passes for any other, whatever value it carries', async () => {
  const { judge } = await import('../tools/dialogue-filter.mjs' as string) as { judge: (...a: unknown[]) => unknown };
  const db = { extra: new Map(), scripts: new Map(), scriptOf: new Map(), globals: new Map() };
  const says = (type: string, name: string, value: number) => judge(db, { id: '1', conds: [{ type, fn: '00', cmp: '0', name, value }] }, NPC, 'Vivec, Arena', {});
  for (const [type, own] of KINDS) for (const value of [0, 1]) {
    assert.equal(says(type, own, value), false, `type ${type} = ${value} names the speaker's own ${own}`);
    assert.equal(says(type, 'another', value), true, `type ${type} = ${value} names something else`);
  }
});
