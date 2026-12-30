// Finding 2531: a change into or out of the wolf on a dead line. The page brings the record's health maximum to the form its body has
// (identity.lua keepLiveForm; Lua runner "finding 2531"). Here: the login's own repair of a level 1 maximum (repairBases) has nothing
// to do on any record that leaves behind, so the two never add up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { repairBases } from '../src/persist/playerstore';

const attributes = { strength: 40, endurance: 20, willpower: 40, intelligence: 40, agility: 40, speed: 40, personality: 40, luck: 40 };
const doc = (wolf: boolean, b: number) => ({
  appearance: { race: 'nord', head: 'h', hair: 'x', isMale: true, class: 'warrior', ...(wolf ? { isWerewolf: true } : {}) },
  stats: { level: 1, attributes, dynamic: { hp: { c: b, b }, mp: { c: 40, b: 40 }, ft: { c: 140, b: 140 } } },
});
const hpRepairs = (d: ReturnType<typeof doc>) => repairBases(d as never).filter((r) => r.stat === 'hp').length;

test('finding 2531: the level 1 repair leaves both ends of a change on a dead line alone', () => {
  assert.equal(hpRepairs(doc(false, 30)), 0, 'the man before the night');
  assert.equal(hpRepairs(doc(true, 60)), 0, 'the wolf the page declares after the reconnect');
  assert.equal(hpRepairs(doc(false, 30)), 0, 'the man at dawn');
});

test('finding 2531: a level 1 character hurt by the old page is repaired once, not twice', () => {
  const hurt = doc(false, 15);
  assert.equal(hpRepairs(hurt), 1);
  assert.equal(hurt.stats.dynamic.hp.b, 30);
  assert.equal(hpRepairs(hurt), 0);
  assert.equal(hurt.stats.dynamic.hp.b, 30);
});
