// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2790: a browser short of memory throws a hidden tab away without a word (Chrome and Edge after ten minutes at the
// earliest), and a single-player game was back at its last save. After two minutes the page has the engine write its
// "Autosave", once per hiding, silently. Lifts the frame pump out of the page; the engine's rules are read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { srcMatch, srcNoMatch } from './srcassert';

const pageUrl = new URL('../../play/index.html', import.meta.url);
const stateUrl = new URL('../../openmw/apps/openmw/mwstate/statemanagerimp.cpp', import.meta.url);
const html = existsSync(pageUrl) ? readFileSync(pageUrl, 'utf8') : '';
const page = html ? {} : { skip: 'play/ is not part of the server image' };
const engine = existsSync(stateUrl) ? {} : { skip: 'openmw/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
function game(o: { mp?: boolean; running?: number; free?: number; save?: () => number } = {}) {
  const start = html.indexOf('       var scheduled = false');
  const src = html.slice(start, html.indexOf("append('[pump] frame pump started", start));
  let now = 0, saves = 0, id = 0;
  const timers = new Map<number, { at: number; f: () => void }>(), msgs: unknown[] = [], vis: Array<() => void> = [], lines: string[] = [];
  const document = { hidden: false, addEventListener: (_t: string, f: () => void) => vis.push(f) };
  const mc = { port1: {} as any, port2: { postMessage: (d: unknown) => msgs.push(d) } };
  const window: any = { __omwMPEnabled: !!o.mp };
  const Module: any = { _omw_pump_frame: () => {}, __omwRunning: o.running ?? 1, __omwRuntimeUp: true,
    _omw_away_save: () => { saves++; return o.save ? o.save() : 1; } };
  const navigator = { storage: { estimate: () => Promise.resolve({ quota: 1e9, usage: 1e9 - (o.free ?? 9e8) }) } };
  new Function('document', 'mc', 'Module', 'window', 'requestAnimationFrame', 'setTimeout', 'clearTimeout', 'performance', 'append', 'navigator',
    `var __frames = 0, __accum = 0, __t0 = 0, location = { search: '' };\nfunction omwDynResTick(){}\nfunction omwCardTick(){}\n${src}`)(document, mc, Module, window, () => 0,
    (f: () => void, ms = 0) => { timers.set(++id, { at: now + ms, f }); return id; }, (n: number) => timers.delete(n),
    { now: () => now }, (l: string) => lines.push(l), navigator);
  const drain = () => { for (let i = 0; msgs.length && i < 100; i++) mc.port1.onmessage({ data: msgs.shift() }); };
  drain();
  return {
    window, Module, lines, saves: () => saves,
    async hide(on: boolean) { document.hidden = on; vis.forEach((f) => f()); drain(); await new Promise((r) => setImmediate(r)); },
    /** Lets `s` seconds pass, one at a time. */
    async wait(s: number) {
      for (let i = 0; i < s; i++) {
        now += 1000;
        for (const [n, t] of [...timers]) if (t.at <= now) { timers.delete(n); t.f(); }
        drain();
      }
      await new Promise((r) => setImmediate(r));
    },
  };
}

test('2790: a hidden single-player game is saved after two minutes, once per hiding', page, async () => {
  const g = game();
  await g.hide(true);
  await g.wait(100);
  assert.equal(g.saves(), 0, 'a short look at another tab costs nothing');
  await g.wait(30);
  assert.equal(g.saves(), 1);
  await g.wait(1200);
  assert.equal(g.saves(), 1, 'once per hiding');
  await g.hide(false);
  await g.hide(true);
  await g.wait(130);
  assert.equal(g.saves(), 2, 'the next hiding asks again; the engine knows whether anything was played');
});

test('2790: back within two minutes, nothing is saved, however often', page, async () => {
  const g = game();
  for (let i = 0; i < 5; i++) { await g.hide(true); await g.wait(60); await g.hide(false); await g.wait(3); }
  await g.wait(300);
  assert.equal(g.saves(), 0);
});

test('2790: not online, not at the title menu, not in a movie, not with a lost card or a hung game, not into a full store', page, async () => {
  const cases: Array<[string, Parameters<typeof game>[0], (g: ReturnType<typeof game>) => void]> = [
    ['online', { mp: true }, () => {}], ['title menu', { running: 0 }, () => {}], ['full store', { free: 1e6 }, () => {}],
    ['movie', {}, (g) => { g.Module.__omwVideo = 1; }], ['card gone', {}, (g) => { g.window.__omwGpuGone = true; }], ['hung', {}, (g) => { g.window.__omwHungUp = true; }],
  ];
  for (const [what, o, set] of cases) {
    const g = game(o);
    set(g);
    await g.hide(true);
    await g.wait(300);
    assert.equal(g.saves(), 0, what);
  }
});

test('2790: an engine that throws, or has no such export, does not stop the page', page, async () => {
  for (const save of [() => { throw new Error('memory access out of bounds'); }, null]) {
    const g = game(save ? { save } : {});
    if (!save) delete g.Module._omw_away_save;
    await g.hide(true);
    await g.wait(130);
    assert.match(g.lines.at(-1)!, /hidden tab: no save/);
  }
});

test('2790: a flush that fails while the tab is hidden is not told; the same failure is, once the player is back', page, () => {
  const line = /^ *if \(!retrying[^\n]*__omwSyncFailed[^\n]*$/m.exec(html)?.[0];
  assert.ok(line, 'the line that tells of a failed flush');
  const told = (err: unknown, parked: boolean) => { const said: unknown[] = []; new Function('window', 'err', 'retrying', line)({ __omwParked: parked, __omwSyncFailed: (e: unknown) => said.push(e) }, err, false); return said.length; };
  assert.deepEqual([told('Quota', true), told('Quota', false), told(null, true)], [0, 1, 1]);
  srcMatch(html, /if \(__spAsked \|\| window\.__omwParked\) return;/);
});

const cut = (cpp: string, from: string) => { const i = cpp.indexOf(from); assert.ok(i > 0, from); return cpp.slice(i, cpp.indexOf('\n}', i)); };

test('2790: the engine saves only where F5 may, ends no conversation, and only when something was played', engine, () => {
  const cpp = readFileSync(stateUrl, 'utf8'), body = cut(cpp, 'StateManager::awaySave()');
  for (const rule of [/isOnlineSession\(\)/, /State_Running/, /mLoadRequest\.has_value\(\)/, /sCharGenState/, /!MWBase[^;]*isSavingAllowed\(\)/, /!MWBase[^;]*getControlSwitch\("playercontrols"\)/,
    /isDead\(\)/, /mTimePlayed - mTimeSaved < 30/, /quickSave\("Autosave"\)/]) srcMatch(body, rule);
  srcNoMatch(body, /goodbyeSelected/);
  for (const from of ['mLastSavegame = slot->mPath;', 'mTimePlayed = profile.mTimePlayed;']) srcMatch(cpp.slice(cpp.indexOf(from), cpp.indexOf(from) + 120), /mTimeSaved = mTimePlayed;/);
});

test('2790: a failure is not told on the screen, and nothing stays switched over', engine, () => {
  const cpp = readFileSync(stateUrl, 'utf8'), body = cut(cpp, 'StateManager::awaySave()');
  srcMatch(cut(cpp, 'error << "Failed to save game: "'), /if \(!mAwaySaving\)\s*\{(?:[^}]|:OK\})*interactiveMessageBox/);
  assert.ok(body.indexOf('catch (') > 0 && body.indexOf('catch (') < body.indexOf('mRescueSave = mAwaySaving = false;'), 'reset after a throw too');
});

test("2790: F9 and the question after a death keep meaning the player's own save", engine, () => {
  const cpp = readFileSync(stateUrl, 'utf8');
  srcMatch(cut(cpp, 'StateManager::awaySave()'), /if \(written\.empty\(\) \|\| !last\.empty\(\)\)\s*mLastSavegame = last;/);
  srcMatch(cut(cpp, 'StateManager::quickLoad()'), /requestLoad\(currentCharacter, getQuickLoadPath\(\*currentCharacter\)\)/);
  srcMatch(cut(cpp, 'StateManager::getQuickLoadPath('), /if \(!mAwaySaves\.contains\(save\.mPath\)\)\s*return save\.mPath;/);
  // The player goes on from the Autosave and the tab is hidden again: the same file, written over, is still the one F9 means.
  const body = cut(cpp, 'StateManager::awaySave()'), own = body.indexOf('getQuickLoadPath(*character)');
  assert.ok(own > 0 && own < body.indexOf('quickSave('), 'asked before the save');
  srcMatch(body, /if \(written != own\)\s*mAwaySaves\.insert\(written\);/);
  assert.equal(cpp.split('mAwaySaves.erase(').length - 1, 2, 'a save or a load of that file by the player makes it theirs');
});
