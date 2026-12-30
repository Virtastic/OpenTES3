// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1211: NOTHING SAID HOW A GAME ENDED. The browser closes the connection the same way for a tab it killed and
// for one the player closed, and a single-player game has no connection at all. The page keeps a mark in its own
// storage while it runs, writes how it went when it goes, and says it once at the next start. A mark with no ending
// whose lock is gone is a page that was killed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { observeClientLastRun } from '../src/net/http';
import { metrics, renderMetrics } from '../src/metrics';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

/** One browser: the storage and the locks its tabs share, and a clock. */
function browser(withLocks = true) {
  const ls = new Map<string, string>(), held = new Set<string>();
  let now = 1_800_000_000_000;
  const storage = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, String(v)); }, removeItem: (k: string) => { m.delete(k); },
    key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } });
  const tab = (o: { ss?: Map<string, string>; discarded?: boolean; search?: string } = {}) => {
    const src = readFileSync(indexUrl, 'utf8'), m = /\/\*LASTRUN\*\/([\s\S]*?)\/\*END LASTRUN\*\//.exec(src);
    assert.ok(m, 'index.html has no LASTRUN block');
    const ss = o.ss ?? new Map<string, string>(), said: string[] = [], every: { f: () => void; ms: number }[] = [], later: { f: () => void; at: number }[] = [], on: Record<string, ((e: Any) => void)[]> = {}, mine: string[] = [];
    const listen = (t: string, f: (e: Any) => void) => { (on[t] ||= []).push(f); };
    const document = { hidden: false, wasDiscarded: !!o.discarded, addEventListener: listen };
    const window: Any = { __omwMem: { usedMb: 610, jsMb: 455 }, __omwShipLog: (l: string) => said.push(l), addEventListener: listen, omw: { state: { cell: 'Balmora, South Wall' } },
      __omwTier: { tier: 'high' }, __omwRenderer: { chosen: 'webgpu' }, __omwMPEnabled: true, __fps: 58, __ENGINE_VER: '', __omwLoading: { up: () => false } };
    const g: Any = {};
    const navigator = withLocks ? { locks: { request: (n: string) => { held.add(n); mine.push(n); return new Promise(() => {}); }, query: async () => ({ held: [...held].map((name) => ({ name })) }) } } : {};
    new Function('window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'setInterval', 'setTimeout', 'Date', 'globalThis', '__ENGINE_VER', 'omwGpuMemTelemetry', m[1]!)(
      window, document, navigator, { search: o.search ?? '' }, storage(ls), storage(ss), (f: () => void, ms: number) => every.push({ f, ms }), (f: () => void, ms: number) => later.push({ f, at: now + ms }),
      class extends Date { static override now() { return now; } }, g, 'aaaabbbbcccc', () => ' gpuMb=930 gpuBufMb=120');
    return { window, document, g, said, ss, fire: (t: string, e: Any = {}) => (on[t] ?? []).forEach((f) => f(e)),
      run(s: number) { for (let i = 0; i < s; i++) { now += 1000; every.forEach((e) => e.f()); for (const l of later.splice(0)) if (l.at <= now) l.f(); else later.push(l); } },
      freeze(ms: number) { now += ms; every.forEach((e) => e.f()); },
      /** The process is gone: no event reaches the page, its locks go with it. */
      die() { mine.forEach((n) => held.delete(n)); }, unlock() { mine.forEach((n) => held.delete(n)); } };
  };
  return { ls, tab, wait: (ms: number) => { now += ms; } };
}
const settle = () => new Promise((r) => setTimeout(r, 5));
const playing = (t: Any) => { t.window.__omwBoot = { firstFrame: 9000 }; t.g.__omwCross = { n: 3 }; };
const val = (line: string, k: string) => new RegExp(`\\b${k}=(\\S+)`).exec(line)?.[1];

test('1211: a killed tab is told from one the player closed or reloaded', opts, async () => {
  const b = browser();
  const a = b.tab(); await settle();
  assert.deepEqual(a.said, [], 'a first visit has nothing to say');
  playing(a); a.run(60); a.freeze(6200); a.die();
  b.wait(8000);
  const c = b.tab({ ss: a.ss }); await settle();
  assert.equal(c.said.length, 1);
  const l = c.said[0]!;
  assert.match(l, /^\[boot\] last run end=killed /);
  for (const [k, v] of Object.entries({ doing: 'world', hidden: '0', fps: '58', usedMb: '610', jsMb: '455', gpuMb: '930', renderer: 'webgpu', tier: 'high', online: '1', crossings: '3', cell: 'Balmora,_South_Wall', engine: 'aaaabbbb', tab: 'same' }))
    assert.equal(val(l, k), v, k);
  assert.equal(val(l, 'ran'), '66s'); assert.equal(val(l, 'ago'), '8s');
  assert.ok(Number(val(l, 'blockMs')) >= 5000, 'the page had stood still for 5 s just before: ' + val(l, 'blockMs'));
  // Closed or reloaded by the player.
  playing(c); c.run(20); c.fire('pagehide', { persisted: false }); c.unlock();
  const d = b.tab({ ss: a.ss }); await settle();
  assert.match(d.said[0] ?? '', /^\[boot\] last run end=player /);
  // The page's own ways out, by name.
  for (const [set, want] of [[{ __omwAllowLeave: true, __omwLeaveWhy: 'exit' }, 'exit'], [{ __omwAllowLeave: true }, 'page']] as const) {
    const e = b.tab(); await settle(); Object.assign(e.window, set); e.fire('pagehide', {}); e.unlock();
    const f = b.tab(); await settle();
    assert.match(f.said.at(-1) ?? '', new RegExp(`last run end=${want} `)); f.fire('pagehide', {}); f.unlock();
    const again = b.tab(); await settle(); // each run is told once
    assert.equal(again.said.length, 1); assert.match(again.said[0]!, /end=player /); again.fire('pagehide', {}); again.unlock();
  }
});

test('1211: where it was when it died: starting, loading, in a menu, crossing, and out of sight', opts, async () => {
  const b = browser();
  const died = async (set: (t: Any) => void) => { const t = b.tab(); await settle(); set(t); t.run(5); t.die(); const n = b.tab(); await settle(); const line = n.said.at(-1) ?? ''; n.fire('pagehide', {}); n.unlock(); b.ls.clear(); return line; };
  assert.equal(val(await died(() => {}), 'doing'), 'start');
  assert.equal(val(await died((t) => { t.window.__omwBoot = { firstFrame: 1 }; }), 'doing'), 'menu');
  assert.equal(val(await died((t) => { t.window.__omwBoot = { firstFrame: 1 }; t.window.__omwLoading.up = () => true; }), 'doing'), 'loading');
  assert.equal(val(await died((t) => { playing(t); t.run(30); t.g.__omwCross.n++; }), 'doing'), 'crossing');
  assert.equal(val(await died((t) => { playing(t); t.window.__omwStopped = true; }), 'doing'), 'stopped');
  assert.equal(val(await died((t) => { playing(t); t.document.hidden = true; t.fire('visibilitychange'); }), 'hidden'), '1');
  // Single player has no server that would know: it is told all the same.
  const sp = await died((t) => { playing(t); t.window.__omwMPEnabled = false; t.window.omw = undefined; });
  assert.equal(val(sp, 'online'), '0'); assert.equal(val(sp, 'cell'), '-'); assert.match(sp, /end=killed /);
});

test('1258: a killed run leaves its tier for the next start; one the player closed, or one out of sight, does not', opts, async () => {
  const left = async (end: (t: Any) => void) => {
    const b = browser(), t = b.tab(); await settle(); playing(t); t.run(5); end(t);
    const n = b.tab(); await n.window.__omwRunLooked;
    return b.ls.get('opentes3.tierKilled');
  };
  assert.equal(await left((t) => t.die()), 'high');
  assert.equal(await left((t) => { t.fire('pagehide', { persisted: false }); t.unlock(); }), undefined);
  assert.equal(await left((t) => { t.document.hidden = true; t.fire('visibilitychange'); t.die(); }), undefined);
  assert.equal(await left(() => {}), undefined, 'it still runs');
  // Dead before the first second of the start is over: the page wrote the mark when it chose the tier.
  const b = browser(), t = b.tab(); t.window.__omwTier = { tier: 'mid' }; t.window.__omwRunMark(); t.die();
  await b.tab().window.__omwRunLooked;
  assert.equal(b.ls.get('opentes3.tierKilled'), 'mid');
});

test('3641: a killed run and one refused memory leave a step for the next start; every other ending, and one out of sight, does not', opts, async () => {
  const step = async (end: (t: Any) => void, had?: number) => {
    const b = browser(), t = b.tab(); await settle(); if (had !== undefined) t.window.__omwKillStep = had; playing(t); t.run(5); end(t);
    await b.tab().window.__omwRunLooked;
    return (JSON.parse(b.ls.get('opentes3.killstep') ?? 'null') as Any)?.s ?? 0;
  };
  const bye = (t: Any) => { t.fire('pagehide', { persisted: false }); t.unlock(); };
  assert.equal(await step((t) => t.die()), 1);
  assert.equal(await step((t) => t.die(), 1), 2, 'the smaller cache was not enough');
  assert.equal(await step((t) => { t.window.__omwMem.growFailed = 1; t.window.__omwStopped = true; t.window.__omwLeaveWhy = 'page'; t.run(1); bye(t); }), 1, 'the panel "ran out of memory" and its button');
  assert.equal(await step(bye), 0, 'closed or F5');
  assert.equal(await step((t) => { t.document.hidden = true; t.fire('visibilitychange'); t.die(); }), 0, 'put away by the browser');
  assert.equal(await step((t) => { t.window.__omwStopped = true; t.run(5); t.die(); }), 0, 'behind an error panel');
  assert.equal(await step(() => {}), 0, 'it still runs');
  // In front of the sign-in page nothing of the game is in memory yet; once the engine was asked for, a kill counts.
  const early = async (had?: number) => { const b = browser(), t = b.tab(); await settle(); t.window.__omwKillStep = had; t.run(10); t.die(); await b.tab().window.__omwRunLooked; return b.ls.has('opentes3.killstep'); };
  assert.deepEqual([await early(), await early(0)], [false, true]);
  assert.equal(await step((t) => t.die(), -1), 0, 'its memory was asked for by hand');
  // What a run played, for the way back up: only with the game in sight.
  const b = browser(), t = b.tab(); await settle(); t.run(30); playing(t); t.run(100); t.document.hidden = true; t.run(500); t.fire('pagehide', {});
  const m = JSON.parse([...b.ls].find(([k]) => k.startsWith('opentes3.run.'))![1]) as Any;
  assert.ok(m.p >= 95 && m.p <= 101, 'seconds played: ' + m.p);
});

test('1211: another tab that is still playing is left alone, also when it hangs or is put away', opts, async () => {
  const b = browser();
  const a = b.tab(); await settle(); playing(a); a.run(10);
  b.wait(30 * 60_000); // no beat for half an hour: a laptop asleep, a tab the browser froze
  const c = b.tab(); c.run(1); await settle(); c.run(30); await settle();
  assert.deepEqual(c.said, []);
  a.run(1); a.die();
  const d = b.tab(); await settle();
  assert.equal(d.said.filter((l) => /end=killed/.test(l)).length, 1);
  // The browser put a hidden tab out of memory and says so.
  const e = b.tab(); await settle(); e.run(5); e.die();
  const f = b.tab({ ss: e.ss, discarded: true }); await settle();
  assert.match(f.said[0] ?? '', /end=discarded /);
});

test('1211: a page the browser kept and brought back is running again', opts, async () => {
  const b = browser(), a = b.tab(); await settle(); playing(a); a.run(5);
  a.fire('pagehide', { persisted: true });
  a.fire('pageshow', { persisted: true }); a.run(5); a.die();
  const c = b.tab(); await settle();
  assert.match(c.said[0] ?? '', /end=killed /);
});

test('1211: without locks only the same tab, or ten silent minutes, tell a dead page', opts, async () => {
  const b = browser(false), a = b.tab(); await settle(); playing(a); a.run(5);
  const other = b.tab(); await settle(); assert.deepEqual(other.said, []); other.fire('pagehide', {});
  const same = b.tab({ ss: a.ss }); await settle(); assert.ok(same.said.some((l) => /end=killed /.test(l)));
});

test('1211: bounded, silent when logging is off, and nothing in it says who', opts, async () => {
  const b = browser();
  for (let i = 0; i < 12; i++) b.ls.set('opentes3.run.x' + i, JSON.stringify({ t: 1_799_999_000_000, b: 1_799_999_900_000 + i, w: 'world' }));
  b.ls.set('opentes3.run.bad', '{'); b.ls.set('opentes3.run.old', JSON.stringify({ t: 1, b: 2 })); b.ls.set('other', 'kept');
  const a = b.tab(); await settle();
  assert.equal(a.said.length, 3, 'the newest three');
  assert.deepEqual([...b.ls.keys()].filter((k) => /^opentes3\.run\./.test(k)).length, 1, 'only its own is left');
  assert.equal(b.ls.get('other'), 'kept');
  a.window.omw.state.name = 'Somebody'; a.window.omw.state.account = 'acc-1'; a.run(6);
  assert.doesNotMatch([...b.ls.values()].join(), /Somebody|acc-1/);
  const off = browser(); const t = off.tab({ search: '?clientlog=0' }); await settle(); t.run(6);
  assert.equal(off.ls.size, 0);
});

test('1211: the server counts the endings in a closed set', () => {
  metrics.clientLastRuns.reset();
  assert.equal(observeClientLastRun('[boot] last run end=killed doing=crossing hidden=0 ran=66s ago=8s'), 'killed');
  assert.equal(observeClientLastRun('[boot] last run end=<b> doing=<i> hidden=1 ran=1s ago=1s'), 'unknown');
  assert.equal(observeClientLastRun('chat: [boot] last run end=killed doing=world hidden=0'), undefined);
  const out = renderMetrics();
  assert.ok(out.includes('client_last_runs_total{doing="crossing",end="killed",hidden="0"} 1'));
  assert.ok(out.includes('client_last_runs_total{doing="unknown",end="unknown",hidden="1"} 1'));
});
