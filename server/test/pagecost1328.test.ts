// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1328 to 1330: what play/index.html itself does on the main thread while one plays. The page's own code is cut
// out and run; what it says must be what it said before, for less work.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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

/** The downed block's frame loops, with the elements it draws on. */
function downed() {
  const cut = html.slice(html.indexOf('  function dnSay(text)'), html.indexOf('  // OT3-294 touch: the prompt is a button.'));
  const rafs: Array<() => void> = [], polls: Array<() => void> = [], els: Record<string, any> = {}, sent: string[] = [];
  const el = (): any => ({ attrs: {} as Record<string, string>, style: {}, innerHTML: '', textContent: '', hidden: true, children: [], classList: { toggle() {}, contains: () => false },
    setAttribute(k: string, v: string) { this.attrs[k] = v; }, getAttribute(k: string) { return this.attrs[k]; }, addEventListener() {}, appendChild() {}, querySelector: () => el() });
  const state: Record<string, string> = {};
  const ctx: any = vm.createContext({ performance: { now: () => 1 }, navigator: {}, localStorage: { getItem: () => null }, ready: false,
    dn: { raw: null, snap: null, seenAt: 0, said: '', lastMsg: 0, give: { at: 0, fired: false }, keyG: false, btnG: false, gPtr: null, padG: false, padH: false }, DN_GIVEUP_MS: 2000,
    dnEl: (id: string) => els[id] ??= el(), mpState: () => state, pj: (s: string) => { try { return JSON.parse(s); } catch { return null; } },
    pageT: (c: string) => c, esc: (s: string) => s, el, cmd: (c: string) => sent.push(c), dnLeft: () => 5000, dnHoldStep: () => '', dnHoldPress() {}, dnHoldRelease: () => '', omwKeyRoute: () => null,
    dnRv: { sent: false }, dnRvButton: (rv: any, pr: any) => { ctx.button = !!(rv || pr); }, window: { addEventListener() {} },
    setInterval: (f: () => void, ms: number) => { if (ms === 100) polls.push(f); }, requestAnimationFrame: (f: () => void) => rafs.push(f) });
  vm.runInContext(cut, ctx);
  const frames = (n: number): number => { let ran = 0; for (; n > 0; n--) for (const f of rafs.splice(0)) { ran++; f(); } return ran; };
  return { ctx, state, frames, poll: () => polls.forEach((f) => f()), els, sent };
}

test('finding 1329: nobody is down and nothing to revive: the page asks for no frames; there is something: for every one', opts, () => {
  const d = downed();
  d.state['downed'] = JSON.stringify({ on: true, others: [] });
  d.poll(); d.frames(3);
  assert.equal(d.frames(60), 0, 'a second of play');
  d.state['downed'] = JSON.stringify({ on: true, self: { bleedMs: 9000, helpReadyMs: 0 }, others: [] });
  d.poll(); d.poll();
  d.frames(2);
  assert.equal(d.frames(60), 60, 'the player lies down: one loop, each frame');
  d.state['downed'] = JSON.stringify({ on: true, prompt: { name: 'somebody' }, others: [] });
  d.poll(); d.frames(3);
  assert.equal(d.ctx.button, true); assert.equal(d.frames(60), 60, 'somebody to revive: the button follows the finger');
  d.ctx.dnRv.sent = true; d.state['downed'] = ''; d.poll(); d.frames(2);
  assert.equal(d.frames(10), 10, 'and as long as it is held');
  d.ctx.dnRv.sent = false; d.frames(2);
  assert.equal(d.ctx.button, false); assert.equal(d.frames(60), 0, 'then quiet again');
});

test('finding 1329: the notice for a blocked page is started over a few times a second, and comes no earlier than before', opts, () => {
  const W = createRequire(import.meta.url)(fileURLToPath(new URL('../../play/waitoverlay.js', import.meta.url)));
  const frames: Array<(t: number) => void> = [];
  let starts = 0, opt: any = null;
  const el = { style: {}, setAttribute() {}, animate: (_k: unknown, o: unknown) => { opt = o; return { playState: 'running', play() {}, pause() {}, set currentTime(_v: number) { starts++; } }; } };
  W.installStall({ visibilityState: 'visible', body: { appendChild() {} }, getElementById: () => null, createElement: () => el }, (f: (t: number) => void) => frames.push(f));
  let last = 0;
  for (let i = 0, was = 0; i < 600; i++) { frames.shift()!(i * 1000 / 60); if (starts !== was) { was = starts; last = i; } }
  assert.ok(starts >= 40 && starts <= 60, `ten seconds of frames: ${starts} starts`);
  const after = opt.delay - (599 - last) * 1000 / 60;
  assert.ok(after >= W.STALL_MS && after <= W.STALL_MS + 250, `${after} ms after the last frame`);
});

test('finding 1330: a poll reads a text again only when it is another one, and writes only what is new', opts, () => {
  const ctx = vm.createContext({});
  vm.runInContext(block('KEPT') + ';this.out = { omwKept, omwOnChange, omwSameList };', ctx);
  const { omwKept, omwOnChange, omwSameList } = (ctx as any).out;
  let parsed = 0;
  const read = omwKept((s: string) => { parsed++; return s === undefined ? null : JSON.parse(s); });
  assert.equal(read(undefined), null);
  for (let i = 0; i < 100; i++) assert.equal(read('{"seq":1}').seq, 1);
  assert.equal(read('{"seq":2}').seq, 2);
  assert.equal(parsed, 3);
  const wrote: string[] = [], write = omwOnChange((k: string, v: string) => wrote.push(k + '=' + v));
  for (let i = 0; i < 100; i++) { write('a', '1'); write('b', i < 50 ? 'x' : 'y'); }
  assert.deepEqual(wrote, ['a=1', 'b=x', 'b=y']);
  assert.equal(omwSameList(['a', undefined, 3], ['a', undefined, 3]), true);
  assert.equal(omwSameList(['a', 'b'], ['a', 'c']), false);
  assert.equal(omwSameList(['a'], null), false);
  // The poll that runs seven times a second goes through them.
  const poll = html.slice(html.indexOf('compassBox = omwKept(pj)'), html.indexOf("var seenPending = ''"));
  assert.ok(poll.length > 1000 && !/\.style\.setProperty\('--omw/.test(poll), 'no style is written unasked');
  for (const name of ['pjFinder', 'pjFollow', 'pjTrade', 'rootVar', 'compassBox']) assert.ok(poll.includes(name + '('), name);
});
