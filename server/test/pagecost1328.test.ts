// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1328: what play/index.html itself does on the main thread while one plays. The page's own code is cut
// out and run; what it says must be what it said before, for less work.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const page = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(page) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(page) ? readFileSync(page, 'utf8') : '';
const block = (name: string): string => {
  const all = html.split(`/*${name}*/`);
  assert.equal(all.length, 2, `one /*${name}*/ block`);
  return all[1]!.split(`/*END ${name}*/`)[0]!;
};

type Pose = { t: number; x: number; y: number; z: number; fl: number; yaw: number };
type Tap = { last: Record<string, Pose>; hist: Record<string, Pose[]>; edges: [number, string, number][] };

/** The decoder as it was, for the comparison. */
function before(tap: Tap, v: DataView, size: number, now: number): void {
  for (let i = 0, n = v.getUint8(10); i < n && 11 + (i + 1) * 28 <= size; i++) {
    const o = 11 + i * 28, cf = v.getInt32(o + 4, true), k = (cf === -2 ? 'n' : cf + ':') + v.getUint32(o, true);
    const fl = v.getUint8(o + 23), was = tap.last[k];
    if (was && ((was.fl ^ fl) & 8)) tap.edges.push([now, k, fl]);
    tap.last[k] = { t: now, x: v.getFloat32(o + 8, true), y: v.getFloat32(o + 12, true), z: v.getFloat32(o + 16, true), fl, yaw: v.getUint16(o + 20, true) * 2 * Math.PI / 65536 };
    const h = tap.hist[k] || (tap.hist[k] = []);
    h.push(tap.last[k]!); if (h.length > 40) h.shift();
  }
  if (tap.edges.length > 600) tap.edges.splice(0, 300);
}
/** The distance from the path as it was. */
function pathBefore(hh: Pose[], now: number, x: number, y: number): number {
  let best = Infinity;
  for (let j = 0; j < hh.length; j++) {
    if (now - hh[j]!.t > 2000) continue;
    const a = hh[j]!, b = hh[j + 1] && now - hh[j + 1]!.t <= 2000 ? hh[j + 1]! : a;
    const ex = b.x - a.x, ey = b.y - a.y, len = ex * ex + ey * ey;
    const u = len > 0 ? Math.max(0, Math.min(1, ((x - a.x) * ex + (y - a.y) * ey) / len)) : 0;
    const qx = a.x + u * ex - x, qy = a.y + u * ey - y, dq = qx * qx + qy * qy;
    if (dq < best) best = dq;
  }
  return best;
}
function batch(seq: number): DataView {
  const n = 12, v = new DataView(new ArrayBuffer(11 + n * 28));
  v.setUint16(0, 0x200, true); v.setUint8(10, n);
  for (let i = 0; i < n; i++) {
    const o = 11 + i * 28;
    v.setUint32(o, i < 6 ? 7 : 4_000_000_000 + i, true); v.setInt32(o + 4, i % 6 - 2, true); // the same index under several files, and a named one (-2)
    v.setFloat32(o + 8, seq * 1.5 + i, true); v.setFloat32(o + 12, -seq - i, true); v.setFloat32(o + 16, i, true);
    v.setUint16(o + 20, (seq * 977 + i) & 65535, true); v.setUint8(o + 23, (seq * 7 + i) & 31);
  }
  return v;
}

test('finding 1328: the poses are kept as before, without a new object and a new key for each', opts, () => {
  const ctx = vm.createContext({ Map });
  vm.runInContext(block('ACTORTAP') + ';this.out = { omwActorTap, omwTapPoses, omwTapForget, omwPathD2 };', ctx);
  const { omwActorTap, omwTapPoses, omwTapForget, omwPathD2 } = (ctx as any).out;
  const tap = omwActorTap(), keys = new Map<number, string>(), old: Tap = { last: {}, hist: {}, edges: [] };
  const seen = new Set<Pose>();
  for (let s = 0; s < 300; s++) {
    const v = batch(s);
    omwTapPoses(tap, keys, v, v.byteLength, 1000 + s * 50);
    before(old, v, v.byteLength, 1000 + s * 50);
    for (const k in tap.last) seen.add(tap.last[k]);
    if (s % 37 === 0 || s === 299) for (const k of Object.keys(old.last)) {
      assert.equal(JSON.stringify(tap.last[k]), JSON.stringify(old.last[k]), `${k} after ${s}`);
      assert.equal(JSON.stringify(tap.hist[k]), JSON.stringify(old.hist[k]), `the path of ${k} after ${s}`);
    }
  }
  assert.deepEqual(Object.keys(tap.last).sort(), Object.keys(old.last).sort());
  assert.equal(JSON.stringify(tap.edges), JSON.stringify(old.edges));
  assert.ok(seen.size <= 12 * 40, `3600 poses in ${seen.size} objects`);
  assert.equal(keys.size, 12);
  const at = 1000 + 299 * 50;
  for (const k of Object.keys(old.last)) for (const [x, y] of [[0, 0], [440, -290], [420.5, -280.25]] as const) {
    assert.equal(omwPathD2(tap.hist[k], at + 700, x, y), pathBefore(old.hist[k]!, at + 700, x, y), `${k} from its path`);
  }
  assert.equal(omwPathD2(tap.hist['n7'], at + 5000, 0, 0), Infinity, 'no path in the last two seconds');
  assert.equal(omwTapForget(tap, keys, at + 9000), 12, 'nine seconds away: still there');
  assert.equal(omwTapForget(tap, keys, at + 11000), 0, 'eleven: forgotten');
  assert.equal(Object.keys(tap.last).length + Object.keys(tap.hist).length + keys.size, 0, 'whole');
});
