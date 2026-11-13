// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278: deleting a character removed only its slot and PlayerDoc (its facts live there and
// went with it); its rows in the cell docs -- private container views, NPCs following it, the
// content refs it took -- stayed forever. A world now prunes them when it loads the cell doc.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStore, pruneErasedChars, pruneRedundantViews, emptyCellDoc } from '../src/persist/cellstore';
import { PlayerStore } from '../src/persist/playerstore';
import { tmpDataDir } from './helpers';

test('a deleted character\'s container views, follows and takes are pruned when the cell loads', async () => {
  const dir = tmpDataDir();
  const players = new PlayerStore(dir, 'default');
  const cells1 = new CellStore(dir, true);
  const doc = await cells1.get('Balmora, Guild of Mages');
  doc.containers['chest'] = { items: { gold_001: 5 } as never, stateSeq: 1,
    views: { gone: { items: {} as never, stateSeq: 2 }, kept: { items: {} as never, stateSeq: 3 } } };
  doc.follows = { npc1: { charId: 'gone' }, npc2: { charId: 'kept' } };
  doc.taken = { ring: ['gone', 'kept'], cup: ['gone'] };
  cells1.markDirty('Balmora, Guild of Mages');
  await cells1.flushAll();
  await cells1.close();

  await players.erase('gone');
  const cells2 = new CellStore(dir, true);
  cells2.setErasedCheck((id) => players.isErased(id));
  const back = await cells2.get('Balmora, Guild of Mages');
  assert.deepEqual(Object.keys(back.containers['chest']!.views ?? {}), ['kept']);
  assert.deepEqual(back.follows, { npc2: { charId: 'kept' } });
  assert.deepEqual(back.taken, { ring: ['kept'] });
  // ...and the pruned doc is written back.
  await cells2.flushAll();
  await cells2.close();
  const cells3 = new CellStore(dir, true);
  const again = await cells3.get('Balmora, Guild of Mages');
  assert.deepEqual(again.follows, { npc2: { charId: 'kept' } });
  await cells3.close();
  await players.close();
});

test('pruneErasedChars leaves a doc with no erased character untouched', () => {
  const d = emptyCellDoc();
  d.follows = { a: { charId: 'x' } };
  assert.equal(pruneErasedChars(d, () => false), false);
  assert.deepEqual(d.follows, { a: { charId: 'x' } });
});

test('OT3-399: a container copy identical to the shared row is dropped when the cell loads', async () => {
  const d = emptyCellDoc();
  d.containers['chest'] = { items: [{ id: 'gold_001', n: 5 }, { id: 'misc_soulgem_petty', n: 1, soul: 'rat' } as never], stateSeq: 1,
    views: {
      same: { items: [{ id: 'misc_soulgem_petty', n: 1, soul: 'rat' } as never, { id: 'gold_001', n: 5 }, { id: 'x', n: 0 }], stateSeq: 4 },
      took: { items: [{ id: 'misc_soulgem_petty', n: 1, soul: 'rat' } as never], stateSeq: 5 },
      soul: { items: [{ id: 'gold_001', n: 5 }, { id: 'misc_soulgem_petty', n: 1, soul: 'mudcrab' } as never], stateSeq: 6 },
    } };
  d.containers['empty'] = { items: [], stateSeq: 1, views: { a: { items: [], stateSeq: 2 } } };
  assert.equal(pruneRedundantViews(d), 2);
  assert.deepEqual(Object.keys(d.containers['chest']!.views ?? {}).sort(), ['soul', 'took']);
  assert.equal(d.containers['empty']!.views, undefined);
  assert.equal(pruneRedundantViews(d), 0, 'idempotent');

  const dir = tmpDataDir();
  const cells1 = new CellStore(dir, true);
  const doc = await cells1.get('Seyda Neen');
  doc.containers['barrel'] = { items: [{ id: 'ingred_ash_yam_01', n: 2 }], stateSeq: 1,
    views: { c1: { items: [{ id: 'ingred_ash_yam_01', n: 2 }], stateSeq: 3 } } };
  cells1.markDirty('Seyda Neen');
  await cells1.flushAll();
  await cells1.close();
  const cells2 = new CellStore(dir, true);
  assert.equal((await cells2.get('Seyda Neen')).containers['barrel']!.views, undefined);
  await cells2.close();
});
