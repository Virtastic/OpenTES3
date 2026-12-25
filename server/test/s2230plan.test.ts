// OT3-1065: s2230 reads every frame of the game for black spots on people. Here: the search, the following, the legs, who stands there, and that the worker's text is a program.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../../wasm-build/mp-scenarios/s2230-black-spots-in-every-frame.mjs', import.meta.url));
const skip = existsSync(FILE) ? false : 'wasm-build is not here (server/ alone)';
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async () => await import(FILE) as Any;
/** A grey picture of 480 by 248 with boxes [x0, y0, x1, y1, grey]. */
const picture = (...boxes: number[][]) => {
  const d = new Uint32Array(480 * 248).fill(0xff5a5a5a);
  for (const [x0, y0, x1, y1, v] of boxes) for (let y = y0!; y <= y1!; y++) for (let x = x0!; x <= x1!; x++) d[y * 480 + x] = (0xff000000 | (v! * 0x010101)) >>> 0;
  return d;
};

test('s2230: every exactly black point counts; a dark one, the HUD and a black screen do not; the long one is a band', { skip }, async () => {
  const m = await load(), look = (...b: number[][]) => m.blackSpots(picture(...b), 480, 248, m.RULE);
  assert.deepEqual(look([300, 112, 300, 112, 0]), [{ n: 1, box: [300, 112, 300, 112], band: false }]);
  assert.deepEqual(look([200, 112, 419, 115, 0], [10, 10, 11, 10, 0]).map((s: Any) => [s.n, s.band]), [[880, true], [2, false]]);
  assert.deepEqual(look([300, 112, 330, 115, 1]), [], 'dark is not black');
  assert.deepEqual(look([0, 236, 200, 240, 0]), [], 'the HUD');
  assert.equal(look([0, 0, 479, 247, 0]), null, 'a loading screen');
  assert.equal(look([100, 50, 125, 51, 0], [126, 52, 160, 53, 0]).length, 1, 'steps that touch at a corner are one');
  assert.equal(look([479, 20, 479, 20, 0], [0, 21, 0, 21, 0]).length, 2, 'the right edge does not touch the left one');
});

test('s2230: a spot is followed while it wanders; what is always dark there is counted apart', { skip }, async () => {
  const m = await load(), spot = (x: number, y = 100) => ({ n: 3, box: [x, y, x + 1, y], band: false }), band = { n: 900, box: [10, 5, 400, 9], band: true };
  const f = m.follower();
  assert.deepEqual([[spot(50)], [spot(60)], [], [spot(300)], [band], [band]].map((s, i) => f.see(s, i * 40 + 1).length), [1, 0, 0, 1, 1, 0]);
  assert.deepEqual(f.st.spots.map((e: Any) => [e.id, e.frames, e.band]), [[1, 2, false], [2, 1, false], [3, 2, true]]);
  assert.deepEqual([f.st.frames, f.st.with, f.st.bandFrames, f.st.begun], [6, 5, 2, 3]);
  assert.deepEqual([f.see(null, 300).length, f.st.blank, f.st.frames], [0, 1, 7], 'a black screen is counted, not searched');
  const g = m.follower();
  for (let i = 0; i < 20; i++) g.see(i % 2 ? [] : [spot(200)], i + 1);
  assert.equal(g.st.begun, 3, 'after three beginnings at one place it is a dark thing that stands there');
  assert.equal(Object.values(g.st.standing)[0], 7);
  assert.deepEqual([m.counted(g.st).length, m.counted(f.st).length], [0, 3], 'the dark place does not count, everything else does');
});

test('s2230: the legs, the line, who stands there, and a run that could not look', { skip }, async () => {
  const m = await load();
  assert.deepEqual(m.legsOf('&godrays=0|', 120), [{ name: 'godrays-0', query: '&godrays=0', seconds: 120 }, { name: 'as-it-is', query: '', seconds: 120 }]);
  assert.deepEqual(m.legsOf('as-it-is', 9).map((l: Any) => l.query), ['']);
  assert.throws(() => m.legsOf('bloom=0'));
  const st = { frames: 7000, with: 5, bandFrames: 2, blank: 0, begun: 2, first: 1000, last: 301_000, error: null, standing: {}, spots: [{ band: true }, { band: false }] };
  assert.equal(m.spotsSaid('as-it-is', st), 'SPOTS as-it-is: 2 black spots, 5 of 7000 frames in 300 s; 1 bands, 2 frames; places that are always dark: 0');
  assert.equal(m.blind(st, 300), null);
  assert.match(m.blind({ ...st, frames: 900 }, 300), /only 900 frames/);
  assert.match(m.blind({ ...st, blank: 900 }, 300), /900 of 7000 frames were a black screen/);
  // looking north: straight ahead is the middle, to the east is right, behind is nowhere
  const seen = m.peopleAt({ ahead: { x: 0, y: 500 }, east: { x: 100, y: 500 }, behind: { x: 0, y: -500 } }, { x: 0, y: 0, yaw: 0 }, 960);
  assert.deepEqual(seen.map((p: Any) => p.who), ['ahead', 'east']); assert.equal(seen[0].x, 960); assert.equal(m.peopleAt({ east: { x: 500, y: 0 } }, { x: 0, y: 0, yaw: Math.PI / 2 }, 960)[0].x, 960, 'yaw in radians, as the page says it'); assert.ok(seen[1].x > 1100 && seen[1].x < 1200, String(seen[1].x));
  for (const text of [m.WORKER, m.START, m.TAKE, m.ASK]) assert.doesNotThrow(() => new Function(text));
});
