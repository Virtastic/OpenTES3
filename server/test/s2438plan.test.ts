// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2438 (OT3-2922, finding 1719) without a browser: its judge, the short time for the way back, and that the wait after the waking is longer than what the page and the server may take.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

type Page = { state: string; id: string; error: string };
interface Scen { WINDOW_S: number; WAKE_MS: number; serverRules: string; judgeWake(x: { first: Page; second: Page; idWas: string }): { first?: string | null; second?: string | null; unjudged?: string } }
const file = scenarioFile('s2438'), gone = skipWithout(file);
const NET = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'net.lua'), load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2438: its parts, and the time for the way back is short', { skip: gone }, async () => {
  await checkParts('s2438');
  const { serverRules, WINDOW_S } = await load();
  srcMatch(serverRules, new RegExp(`\\n\\[login\\]\\nresumeWindowSec = ${WINDOW_S}\\n`));
  assert.ok(WINDOW_S > 0 && WINDOW_S < 60);
});

test('s2438: who was thrown out, who was told, and what says nothing', { skip: gone }, async () => {
  const { judgeWake: j } = await load(), told = { state: 'Failed', id: '3', error: 'SUPERSEDED this character was opened in another session' }, plays = { state: 'Joined', id: '4', error: '' };
  const ok = { first: told, second: plays, idWas: '4' };
  assert.deepEqual(j(ok), { first: null, second: null });
  const bad = j({ first: { state: 'Joined', id: '5', error: '' }, second: { ...told, id: '4' }, idWas: '4' }); // without the mend
  assert.match(bad.second!, /thrown out/);
  assert.match(bad.first!, /came back/);
  assert.match(j({ ...ok, first: { ...told, error: 'AUTH_FAILED resume token expired or unknown' } }).first!, /was not told/);
  assert.match(j({ ...ok, first: { ...told, state: 'Reconnecting', error: '' } }).first!, /was not told/);
  assert.ok(j({ ...ok, second: { state: 'Reconnecting', id: '4', error: '' } }).unjudged, 'its line dropped by itself');
  assert.ok(j({ ...ok, second: { ...plays, id: '9' } }).unjudged, 'and came back');
});

test('s2438: the wait after the waking covers the last dumb call and the longest wait for the next', { skip: gone || (existsSync(NET) ? false : 'openmw/ is not in this build context') }, async () => {
  const hello = Number(/^helloTimeoutMs = (\d+)/m.exec(readFileSync(join(process.cwd(), 'config.default.toml'), 'utf8'))![1]), cap = 1000 * Number(/RECONNECT_CAP_SECONDS = (\d+)/.exec(readFileSync(NET, 'utf8'))![1]);
  const { WAKE_MS } = await load();
  assert.ok(hello > 0 && cap > 0 && WAKE_MS > hello + cap + 20_000, `${hello} + ${cap}`);
});
