// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2147 judges findings 407, 582, 584, 883, 1084, 1210, 1393, 1717, 1831 and 1832 from what it saw. Good facts pass; each fault put back, and each
// "it never happened", fails under its own finding. And the link that dies (407) dies the way the scenario says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { SCEN_DIR } from './esmfacts';

const FILE = join(SCEN_DIR, 's2147-getting-in-and-staying-in.mjs'), PLAY = join(process.cwd(), '..', 'play');
const opts = { skip: !existsSync(FILE) || !existsSync(join(PLAY, 'index.html')) };
interface Plan { JUDGE: Record<string, (seen: any) => void>; CLAIMS: Record<string, string>; WATCH(o?: { silent?: boolean; dies?: boolean }): string; DEAD_WORKER: string; IN_TIME_MS: number; CAP_MS: number; COVER_MS: number }
const plan = async () => await import(FILE) as Plan;

test('s2147: each finding passes on a good run and fails on its own fault', opts, async () => {
  const p = await plan();
  const good: Record<string, object> = {
    1084: { away: { path: '/', said: 'Can’t reach the server right now. Try again in a minute.' }, back: '/play' },
    883: { silent: 'x.map', ms: 60_000 },
    407: { swallowed: 1, dials: 2, told: 'Failed SUPERSEDED: this account is in use elsewhere', b: { out: '', was: '2', now: '2' } },
    584: { refused: true, reloads: 1, joined: true, box: '' },
    1210: { left: true, history: ['about:blank', 'http://127.0.0.1/join#characters'], held: 40, kept: 0 },
    582: { skipped: true, watchedMs: 15_000, covered: [{ ms: 200, said: 'Loading Morrowind' }] },
    1831: { left: true, had: true, kept: null },
    1717: { failed: 1, path: '/index.html', frag: 'mwdata=1&mphome=x' },
    1832: { first: ['Anna'], out: '/play', press: '/play', second: ['Berta'], left: [] },
    1393: { failed: true, joined: true, starts: 1, ms: 40_000 },
  };
  assert.deepEqual(Object.keys(good).sort(), Object.keys(p.CLAIMS).sort(), 'every claim is judged');
  assert.ok(p.IN_TIME_MS < p.CAP_MS, 'a start that waited for the boot\'s own cap is never in time');
  for (const [n, seen] of Object.entries(good)) p.JUDGE[n]!(seen);
  const bad = (n: number, change: object, says: RegExp) => assert.throws(() => p.JUDGE[n]!({ ...good[n], ...change }), says, `${n} ${JSON.stringify(change)}`);
  // the faults, as the builds before the fixes show them
  bad(1084, { away: { path: '/play', said: '' } }, /the press led to \/play/);
  bad(1084, { away: { path: '/', said: 'Open' } }, /the card says/);
  bad(1084, { back: '/' }, /with the server back/);
  bad(883, { ms: p.CAP_MS + 20_000 }, /the start took 200 s/);
  bad(407, { b: { out: 'Failed SUPERSEDED: x', was: '2', now: '' } }, /the newer page was thrown out/);
  bad(407, { b: { out: '', was: '2', now: '3' } }, /lost its session/);
  bad(407, { told: 'Joined' }, /not told/);
  bad(584, { reloads: 0, joined: false, box: "Can't join multiplayer" }, /did not fetch the new game/);
  bad(584, { reloads: 2 }, /reloaded itself 2 times/);
  bad(584, { joined: false }, /not back in the world/);
  bad(1210, { history: ['http://127.0.0.1/index.html?stream', 'http://127.0.0.1/join#characters'] }, /still in the tab's history/);
  bad(1210, { kept: 40 }, /went with 40 of its 40/);
  bad(582, { covered: [{ ms: 1_400, said: 'Placing you where you left off' }] }, /came back for 1400 ms/);
  bad(1831, { kept: '{"who":"/c1","lines":[]}' }, /still holds the chat/);
  bad(1717, { frag: 'mphome=x' }, /ownership check/);
  bad(1717, { path: '/join' }, /Play led to \/join/);
  bad(1832, { press: '/join' }, /signed out, "Morrowind Online" led to \/join/);
  bad(1832, { second: ['Anna'] }, /the second account saw Anna/);
  bad(1832, { left: ['opentes3:bootfrag'] }, /still in the tab: opentes3:bootfrag/);
  bad(1393, { joined: false, ms: 240_000 }, /not in after 240 s/);
  bad(1393, { starts: 2 }, /start the game 2 times/);
  // nothing was tested
  bad(1831, { had: false }, /nothing was tested/);
  bad(1717, { failed: 0 }, /nothing was tested/);
  bad(1832, { first: [] }, /nothing was tested/);
  bad(1393, { failed: false }, /nothing was tested/);
  bad(883, { silent: '' }, /nothing was tested/);
  bad(407, { swallowed: 0 }, /nothing was tested/);
  bad(407, { dials: 1 }, /nothing was tested/);
  bad(584, { refused: false }, /nothing was tested/);
  bad(1210, { left: false }, /nothing was tested/);
  bad(1210, { held: 0 }, /nothing was tested/);
  bad(582, { skipped: false }, /nothing was tested/);
  bad(582, { watchedMs: 0 }, /nothing was tested/);
});

test('s2147: the link dies at the word that the page is replaced, and the page hears nothing until it hangs up itself', opts, async () => {
  const p = await plan();
  class Socket extends EventTarget { sent: unknown[] = []; send(d: unknown) { this.sent.push(d); } close() { /* the far end is gone */ } }
  const run = (dies: boolean) => {
    const box: Record<string, any> = { WebSocket: Socket, Blob, BroadcastChannel: class {}, TextDecoder, ArrayBuffer, Event, WeakSet, document: { getElementById: () => null }, performance,
      CloseEvent: class extends Event { constructor(t: string, o: object) { super(t); Object.assign(this, o); } }, setInterval: () => 0, setTimeout, addEventListener: () => {} };
    box.window = box;
    vm.runInNewContext(p.WATCH({ dies }), box);
    const s = new box.WebSocket('ws://x'), heard: string[] = [];
    for (const t of ['message', 'close']) s.addEventListener(t, (e: any) => heard.push(e.data ?? `${t} ${e.code}`));
    const say = (data: string) => s.dispatchEvent(Object.assign(new Event('message'), { data }));
    say('{"t":"Pong"}'); say('{"t":"SessionDisconnect","code":"SUPERSEDED"}'); say('{"t":"Pong"}'); s.send('Ping');
    return { s, heard, seen: box.__s2147 };
  };
  const { s, heard, seen } = run(true);
  assert.deepEqual([heard.length, s.sent.length, seen.swallowed, seen.dials], [1, 0, 1, 1]);
  s.close();
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(heard[1], 'close 1006', 'the page is told once it gives up');
  assert.equal(run(false).heard.length, 3, 'the other page\'s link is a plain one');
});

test('s2147: the names it takes hold of are still the page\'s', opts, async () => {
  const p = await plan(), page = readFileSync(join(PLAY, 'index.html'), 'utf8'), files = readFileSync(join(PLAY, 'streamfs.js'), 'utf8'), door = readFileSync(join(PLAY, 'launcher.html'), 'utf8');
  new vm.Script(p.WATCH({ silent: true, dies: true }));
  for (const [name, src] of Object.entries({ __omwBoot: page, videoEnd: page, 'mp-error-modal': page, 'ld-status': page, __streamfsStats: files, 'sfs-chunks-v1': files, '.map\'': files, 'card-online': door, 'online-st': door }))
    assert.ok(src.includes(name), `"${name}" is gone from the page`);
});

test('s2147, finding 1393: the first engine worker of the first start is dead, every other one and every other start is whole', opts, async () => {
  const p = await plan(), kept: Record<string, string> = {}, made: string[] = [];
  class Native extends EventTarget { constructor(public url: string, public o?: { name?: string }) { super(); made.push(url); } }
  const start = () => {
    const box: Record<string, any> = { Worker: Native, Blob, URL: { createObjectURL: () => 'blob:gone', revokeObjectURL: () => {} },
      sessionStorage: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } } };
    box.window = box;
    vm.runInNewContext(p.DEAD_WORKER, box);
    return box;
  };
  const one = start(), pool = { name: 'em-pthread' };
  const store = new one.Worker('store.js'), first = new one.Worker('openmw.js', pool);
  new one.Worker('openmw.js', pool);
  assert.deepEqual(made, ['store.js', 'blob:gone', 'openmw.js']);
  assert.ok(store instanceof Native && first instanceof one.Worker);
  assert.equal(one.__s2147w.failed, false);
  first.dispatchEvent(new Event('error'));
  assert.deepEqual({ ...one.__s2147w }, { made: 2, failed: true, starts: 1 });
  const two = start(); // the page started again by itself
  new two.Worker('openmw.js', pool);
  assert.equal(made.at(-1), 'openmw.js');
  assert.equal(two.__s2147w.starts, 2);
  const page = readFileSync(join(PLAY, 'index.html'), 'utf8');
  assert.ok(page.includes("a[1].name === 'em-pthread'") && page.includes('Reflect.construct(T, a)'), 'the page still tells its engine workers by this name');
});

test('s2147, finding 1717: the question whether the player gets the game files fails once, then it is answered yes; nothing else is touched', opts, async () => {
  const p = await plan() as Plan & { NO_FILES_ONCE: string }, kept: Record<string, string> = {}, asked: string[] = [];
  const box: Record<string, any> = { location: { pathname: '/join' }, Response, Promise, String, sessionStorage: { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } }, fetch: async (u: string) => { asked.push(u); return new Response('[]'); } };
  box.window = box;
  vm.runInNewContext(p.NO_FILES_ONCE, box);
  const head = async () => (await box.fetch('/mwdata-manifest.json', { method: 'HEAD' })).status;
  await box.fetch('/mwdata-manifest.json', { cache: 'no-cache' }); // the list itself, asked for ahead of Play (finding 1931)
  assert.equal(kept['s2147.failed'], undefined);
  assert.deepEqual([await head(), await head()], [502, 200]);
  assert.deepEqual(asked, ['/mwdata-manifest.json']);
  assert.match(readFileSync(join(PLAY, 'launcher.html'), 'utf8'), /decide\('\/mwdata-manifest\.json', \{ method: 'HEAD'/, 'the page still asks that way');
});
