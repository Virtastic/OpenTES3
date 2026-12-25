// OT3-147: twenty characters leaving the census office within a minute do not stack.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arrivals, ARRIVAL_LIFT, ARRIVAL_PLACES, ARRIVAL_RING_STEP, ARRIVAL_MAX_RINGS, ARRIVAL_WINDOW_MS, TOWN_LANDING } from '../src/core/arrivals';

const OFFICE = 'Seyda Neen, Census and Excise Office';
const door = { ...TOWN_LANDING };
const MW = process.env.OMW_MWDATA ?? join(dirname(fileURLToPath(import.meta.url)), '../../play/mwdata');

test('first arrival keeps its spot; twenty within a minute get distinct, nearby, lifted spots', () => {
  let t = 0;
  const a = new Arrivals(() => t);
  assert.equal(a.place(OFFICE, '-2,-9', door), null);
  const spots: string[] = [];
  for (let i = 1; i < 20; i++) {
    t += 3000;
    const p = a.place(OFFICE, '-2,-9', door);
    assert.ok(p, `arrival ${i} is spread`);
    const d = Math.hypot(p.x - door.x, p.y - door.y);
    assert.ok(d >= ARRIVAL_RING_STEP - 1 && d <= ARRIVAL_RING_STEP * ARRIVAL_MAX_RINGS + 1, `arrival ${i} within the rings (${d})`);
    assert.equal(p.z, door.z + ARRIVAL_LIFT);
    spots.push(`${Math.round(p.x)},${Math.round(p.y)}`);
  }
  assert.equal(new Set(spots).size, spots.length, 'no two arrivals share a spot');
  // Every pair at least a body width apart.
  const pts = spots.map((s) => s.split(',').map(Number));
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++)
    assert.ok(Math.hypot(pts[i]![0]! - pts[j]![0]!, pts[i]![1]! - pts[j]![1]!) > 60);
});

test('the window empties: a lone arrival a minute later keeps its spot', () => {
  let t = 0;
  const a = new Arrivals(() => t);
  a.place(OFFICE, '-2,-9', door);
  t += ARRIVAL_WINDOW_MS + 1;
  assert.equal(a.place(OFFICE, '-2,-9', door), null);
});

test('only the census office -> exterior step counts', () => {
  const a = new Arrivals(() => 0);
  a.place(OFFICE, '-2,-9', door);
  assert.equal(a.place('Seyda Neen, Arrille\'s Tradehouse', '-2,-9', door), null);
  assert.equal(a.place('Imperial Prison Ship', OFFICE, door), null);
  assert.equal(a.place(OFFICE, 'Seyda Neen, Arrille\'s Tradehouse', door), null);
  assert.equal(a.place(undefined, '-2,-9', door), null);
});

// Finding 1585. "chargen door exit" and the captain's back door both lead into the walled courtyard.
test('finding 1585: a step into the courtyard, in the middle of creation, is left alone and not counted', () => {
  const a = new Arrivals(() => 0);
  for (let i = 0; i < 30; i++) {
    assert.equal(a.place(OFFICE, '-2,-9', { x: -11056.07, y: -72286.27, z: 239.66 }), null);
    assert.equal(a.place(OFFICE, '-2,-9', { x: -10739.62, y: -72034.89, z: 232 }), null);
  }
  assert.equal(a.place(OFFICE, '-2,-9', door), null, 'the first into the town keeps the doorstep');
  assert.ok(a.place(OFFICE, '-2,-9', door));
});

test('finding 1585: no place round the town door is inside the office, on its roof or behind a wall (retail meshes)',
  { skip: ['Morrowind.esm', 'Morrowind.bsa'].every((f) => existsSync(join(MW, f))) ? false : 'no retail data' }, async () => {
    // @ts-ignore -- a plain .mjs tool, no types
    const { openWorld, SOLID } = await import('../tools/mesh-scene.mjs');
    const w = openWorld(MW);
    try {
      const scene = w.scene('-2,-9')!;
      const seen = (i: { ref?: { id?: string } | null }): boolean => i.ref?.id !== 'prisonmarker'; // drawn in the editor only
      const floor = (x: number, y: number, z: number): number => z - (scene.trace([x, y, z], [0, 0, -1], SOLID, 1e-3, Infinity, seen)?.t ?? Infinity);
      const ground = floor(door.x, door.y, door.z);
      const a = new Arrivals(() => 0);
      a.place(OFFICE, '-2,-9', door);
      const bad: string[] = [];
      for (const slot of ARRIVAL_PLACES) {
        const p = a.place(OFFICE, '-2,-9', door)!;
        const dx = p.x - door.x, dy = p.y - door.y, far = Math.hypot(dx, dy);
        const walls = [40, 70, 110].flatMap((h) => [-26, 0, 26].map((o) =>
          scene.trace([door.x - dy / far * o, door.y + dx / far * o, ground + h], [dx / far, dy / far, 0], SOLID, 1e-3, far + 29, seen)));
        if (walls.some(Boolean)) bad.push(`place ${slot}: a wall on the way`);
        const under = floor(p.x, p.y, p.z);
        if (Math.abs(under - ground) > 32) bad.push(`place ${slot}: the floor is at ${Math.round(under)}, the doorstep at ${Math.round(ground)}`);
      }
      assert.deepEqual(bad, []);
    } finally { w.close(); }
  });
