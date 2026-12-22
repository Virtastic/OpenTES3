// OT3-2191 (sp-with-friends 1121): the login puts a bar's maximum back to what the saved attributes make
// (playerstore.ts repairBases) and left the current value as it was. The engine keeps the RATIO of
// current to maximum whenever an attribute moves (creaturestats.cpp setAttribute, recalculateMagicka),
// and it moves again as soon as the login puts the effect or the ring back on: so a character under a
// Drain Intelligence lost half the magicka at every login, and one with a Fortify Intelligence ring
// on got a part of a spent bar back for nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PlayerStore, type PlayerDoc } from '../src/persist/playerstore';
import { tmpDataDir } from './helpers';

/** creaturestats.cpp recalculateMagicka / setAttribute: a new maximum, the same share of it. */
const engineMoves = (d: { c: number; b: number }, to: number) => ({ c: d.b > 0 ? to * d.c / d.b : 0, b: to });

async function relog(dynamic: Record<'hp' | 'mp' | 'ft', { c: number; b: number }>) {
  const dir = tmpDataDir();
  const attributes = { strength: 50, intelligence: 60, willpower: 40, agility: 40, speed: 40, endurance: 50, personality: 40, luck: 40 };
  const store = new PlayerStore(dir);
  store.update('c1121', (d: PlayerDoc) => { d.stats = { level: 8, attributes, dynamic } as PlayerDoc['stats']; });
  await store.close();
  const again = new PlayerStore(dir);
  const doc = await again.get('c1121');
  await again.close();
  return doc!.stats!.dynamic!;
}
const near = (got: number, want: number, what: string) => assert.ok(Math.abs(got - want) < 0.01, `${what}: ${got}, not ${want}`);

test('a drained Intelligence: full magicka is still full after ten logins', async () => {
  let mp = { c: 30, b: 30 }; // Intelligence 60, 30 of it drained; the bar is full
  for (let k = 0; k < 10; k++) {
    const d = await relog({ hp: { c: 60, b: 60 }, mp, ft: { c: 180, b: 180 } });
    near(d.mp!.b, 60, 'the maximum of the saved attributes');
    mp = engineMoves(d.mp!, 30); // the login re-applies the drain
    near(mp.c, 30, `login ${k + 1}`);
  }
});

test('a worn Fortify Intelligence: half a bar is half a bar after a login', async () => {
  const d = await relog({ hp: { c: 60, b: 60 }, mp: { c: 40, b: 80 }, ft: { c: 180, b: 180 } }); // a +20 ring
  near(d.mp!.b, 60, 'the maximum without the ring');
  near(engineMoves(d.mp!, 80).c, 40, 'the ring back on');
});

test('fatigue: a worn Fortify Strength and a running drain keep the share too', async () => {
  const worn = await relog({ hp: { c: 60, b: 60 }, mp: { c: 60, b: 60 }, ft: { c: 100, b: 200 } });
  near(engineMoves(worn.ft!, 200).c, 100, 'Fortify Strength 20');
  const drained = await relog({ hp: { c: 60, b: 60 }, mp: { c: 60, b: 60 }, ft: { c: 130, b: 130 } });
  near(engineMoves(drained.ft!, 130).c, 130, 'fifty points drained');
});

test('a current above its maximum is still brought down to it, and a sane bar is untouched', async () => {
  const over = await relog({ hp: { c: 60, b: 60 }, mp: { c: 50, b: 40 }, ft: { c: 180, b: 180 } });
  assert.deepEqual(over.mp, { c: 60, b: 60 });
  const sane = await relog({ hp: { c: 31, b: 60 }, mp: { c: 17, b: 60 }, ft: { c: 90, b: 180 } });
  assert.deepEqual([sane.hp, sane.mp, sane.ft], [{ c: 31, b: 60 }, { c: 17, b: 60 }, { c: 90, b: 180 }]);
});
