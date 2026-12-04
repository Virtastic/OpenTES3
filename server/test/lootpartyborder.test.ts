// OT3-1063 finding 105: the loot binding's party window takes friends standing WITH the looter,
// across an exterior cell border too, not only those in the looter's cellKey.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partyAround } from '../src/phase/partyphase';
import type { Player } from '../src/core/players';

const pl = (acct: string, cellKey: string | undefined, inWorld = true) =>
  ({ accountKey: acct, charId: `c-${acct}`, cellKey, inWorld }) as unknown as Player;

test('finding 105: a friend across the border shares the loot window; interiors and far cells do not', () => {
  const me = pl('a', '-2,-9');
  const by: Record<string, Player> = {
    a: me,
    b: pl('b', '-1,-9'),                   // a step across the Seyda Neen border
    c: pl('c', 'seyda neen, arrille\'s tradehouse'),
    d: pl('d', '3,-9'),                    // far away outdoors
    e: pl('e', '-2,-9', false),            // loading, not in the world
  };
  const got = partyAround(me, Object.keys(by), (k) => by[k]).map((p) => p.charId);
  assert.deepEqual(got, ['c-a', 'c-b']);
});

test('finding 105: indoors only the same cell counts', () => {
  const me = pl('a', 'balmora, guild of mages');
  const by: Record<string, Player> = { a: me, b: pl('b', 'balmora, guild of mages'), c: pl('c', 'balmora, guild of fighters') };
  assert.deepEqual(partyAround(me, ['a', 'b', 'c', 'x'], (k) => by[k]).map((p) => p.charId), ['c-a', 'c-b']);
});

test('finding 105: server.ts wires the binding through partyAround', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/server.ts', import.meta.url), 'utf8');
  assert.ok(src.includes('world.setBinding(binding, (p) => partyAround('));
  assert.ok(!src.includes('m.inWorld && m.cellKey === p.cellKey'));
});
