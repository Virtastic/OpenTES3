// Finding 3854: the same thing made by two players is one record, whatever the order in which their browsers list its fields.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RecordStore } from '../src/persist/recordstore';
import type { JsLike } from '../src/proto/lser';
import { tmpDataDir } from './helpers';

const A = { name: 'Brew', weight: 0.5, value: 12, effects: [{ id: 'light', duration: 30, magnitude: 5 }, { id: 'feather', duration: 9, magnitude: 1 }] };
const B = { effects: [{ magnitude: 5, id: 'light', duration: 30 }, { duration: 9, magnitude: 1, id: 'feather' }], value: 12, name: 'Brew', weight: 0.5 };
const js = (v: unknown): string => JSON.stringify(v);

test('finding 3854: the order of the fields does not make another potion, also after a restart', async () => {
  const dir = tmpDataDir();
  let s = new RecordStore(dir);
  await s.ready();
  const made = await s.create('potion', A as unknown as JsLike, 'one');
  assert.equal(s.findByContent('potion', js(B), 'two')?.recordNetId, made.recordNetId);
  await s.close();
  s = new RecordStore(dir);
  await s.ready();
  assert.equal(s.findByContent('potion', js(B), 'two')?.recordNetId, made.recordNetId, 'after a restart');
  assert.deepEqual(s.all()[0]?.data, A, 'what is stored is as it was sent');
  await s.close();
});

test('finding 3854: another value, another order of the effects or another kind is another thing', async () => {
  const s = new RecordStore(tmpDataDir());
  await s.ready();
  await s.create('potion', A as unknown as JsLike, 'one');
  assert.equal(s.findByContent('potion', js({ ...B, value: 13 }), 'two'), undefined);
  assert.equal(s.findByContent('potion', js({ ...B, effects: [...B.effects].reverse() }), 'two'), undefined);
  assert.equal(s.findByContent('armor', js(B), 'two'), undefined);
  await s.create('spell', A as unknown as JsLike, 'one');
  assert.equal(s.findByContent('spell', js(B), 'two'), undefined, 'a made spell is still its maker\'s');
  assert.ok(s.findByContent('spell', js(B), 'one'));
  await s.close();
});
