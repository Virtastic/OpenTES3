// The cause of a position claim (OT3-278, wire F2): an NPC put out of a ROOM needs a script that moves people, or the talk.
// parseExterior answers null for a room; compared with undefined, a room counted as map square 0,0, so a claim that set its
// NPC down within two cells of the middle of the map needed no such cause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questWorld } from './questmpworld';

const ROOM = 'balmora, council club', N = 4711, KEY = `c:${N}:1`;

test('a room is no square of the map: an NPC put out of it needs the same cause wherever he lands', async (t) => {
  const w = await questWorld(t, { [N]: 'somebody' }, { cell: ROOM });
  const a = await w.join('Mover');
  const S = w.server.world as unknown as { moveScripts?: () => Set<string>; moveEffects: Map<string, { at: number; script?: string }>;
    positionCause: (p: unknown, cellKey: string, refKey: string, cell: string, x: number, y: number) => string };
  const p = w.server.roster.get(a.id)!;
  S.moveScripts = () => new Set(['moverscript']);
  const cause = (script: string, cell: string, x: number, y: number): string => {
    S.moveEffects.set(`${a.id}|${KEY}`, { at: Date.now(), script });
    return S.positionCause(p, ROOM, KEY, cell, x, y);
  };
  for (const [name, x, y] of [['near the middle of the map', 4096, -9000], ['far from it', -174716, 142944]] as const) {
    assert.match(cause('otherscript', '', x, y), /does not teleport refs/, `out of the room, ${name}`);
    assert.equal(cause('moverscript', '', x, y), 'ok', `a script that moves people, ${name}`);
  }
  assert.equal(cause('otherscript', 'Balmora, Council Club', -300, 5000), 'ok', 'a step inside the room is anybody\'s');
  assert.match(cause('otherscript', 'balmora, south wall cornerclub', 10, 10), /does not teleport refs/, 'into another room');
});
