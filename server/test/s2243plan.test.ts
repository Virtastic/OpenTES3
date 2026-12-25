// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2243 without a browser: what it makes of the page's notes, and the whole run against a stand-in client. It measures, so a dead book
// is no failure; only a run that measured nothing is one. Skips without the wasm-build tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const file = join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', 's2243-a-reload-beside-the-book.mjs');
const skip = existsSync(file) ? false : 'wasm-build/ is not in this build context';
type Note = [string, string, number];
const HOME = 'balmora, hlaalu council manor', load = async () => await import(file) as { reading: (l: Note[]) => Record<string, unknown>; journey: (c: unknown) => Promise<void> };
const GOOD: Note[] = [['cell', 'unknown shipwreck, cabin', 10], ['crossState', '1:5', 12], ['cell', HOME, 900], ['crossState', '2:40', 940], ['restoreGate', 'open:restored', 1000]];
const BAD: Note[] = [['cell', 'unknown shipwreck, cabin', 10], ['restoreGate', 'closed', 11], ['restoreGate', 'open:restored', 600], ['cell', HOME, 900], ['crossState', '1:80', 980]];

test('s2243: the scripts run from the later of the two, the open gate and the loaded room', { skip }, async () => {
  const { reading } = await load();
  assert.deepEqual(reading(GOOD), { home: 900, gate: 1000, state: 940, how: 'open:restored', late: -60, first: 'the state' });
  assert.deepEqual(reading(BAD), { home: 900, gate: 600, state: 980, how: 'open:restored', late: 80, first: 'the scripts' });
  assert.equal(reading(BAD.slice(0, 4))['first'], 'the scripts', 'no state at all');
  assert.equal(reading(GOOD.slice(0, 2))['first'], 'not known');
});

test('s2243: five reloads are five lines and the totals; a page that hangs ends the run with what it has', { skip }, async () => {
  const { journey } = await load();
  const play = async (hangs: number): Promise<{ said: string[]; ended: string }> => {
    const said: string[] = [], lines: string[] = [];
    let page = 0;
    const fresh = () => ({ __m2243: page % 2 ? BAD : GOOD, omw: { state: { state: 'Joined', cell: HOME, journalSynced: 'true', uiMode: 'none', authPath: 'resume', pose: '{"x":240,"y":-240,"z":518}', localScript: '' } as Record<string, string> } }) as Record<string, any>;
    let win = fresh();
    const ask = (e: string): unknown => new Function('window', 'document', 'setTimeout', 'location', `return (${e.replace(/;\s*1$/, '')});`)(win, { getElementById: () => null }, () => 0, {});
    const a = {
      name: 'mr-a', logMatches: (re: RegExp) => lines.filter((l) => re.test(l)),
      eval: async (e: string) => { if (e.includes('__oldDoc = true')) { if (++page === hangs) win = { __oldDoc: true, omw: { state: {} } }; else win = fresh(); return 1; } if (page === hangs && page > 0) throw new Error('no page'); return ask(e); },
      waitFor: async (e: string, _ms: number, what: string) => { if (page === hangs && page > 0 || !ask(e)) throw new Error(`timeout: ${what}`); },
      cmd: async (c: string) => {
        const s = win['omw'].state, l = /^lscript:[^:]+:(.*)$/.exec(c);
        if (l) s.localScript = JSON.stringify({ nonce: l[1], vars: { doonce: 1 } });
        if (/PositionCell/.test(c)) lines.push('[mp] mpTestRunScript: x id=1');
        if (/^svc:close/.test(c)) s.uiMode = 'none';
        if (/^activate:/.test(c)) { lines.push('[mp] mpTestActivate: bk_yellowbook426 id=1'); if (page === 0 || page % 2 === 0) s.uiMode = 'Book'; }
      },
    };
    const now = Date.now;
    let t = now();
    Date.now = () => t;
    try {
      const ended = await journey({ runId: 'x', log: (l: string) => said.push(l), sleep: async (ms: number) => { t += ms; }, launchClient: async () => a }).then(() => 'passed', (e: Error) => e.message);
      return { said: said.filter((l) => l.startsWith('MEASURED')), ended };
    } finally { Date.now = now; }
  };
  const all = await play(-1);
  assert.equal(all.ended, 'passed');
  assert.equal(all.said.length, 6);
  assert.match(all.said[0]!, /^MEASURED 2243 reload 1: first the scripts; .* 80 ms after .*; authPath resume; doOnce 1; .*is DEAD$/);
  assert.match(all.said[5]!, /in all: 5 reloads; the scripts first 3, the state first 2; the book opened 2, dead 3$/);
  const third = await play(3);
  assert.equal(third.ended, 'passed');
  assert.match(third.said.at(-1)!, /in all: 2 reloads/);
  assert.equal((await play(1)).ended, 'not one reload could be measured');
});
