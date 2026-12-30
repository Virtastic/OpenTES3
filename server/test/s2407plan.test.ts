// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2407 (OT3-3525, OT3-3526) without a browser: what is right, what is the fault, and that its faked site does what a release does, before a stand-in for the play server.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer, get } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { srcMatch } from './srcassert';

interface Site { ver: string; docs: string[]; asked: number; updated: boolean; slow: { cut: number | null; answer(): void } | null; origin: string; close(): Promise<void> }
interface Scen { OLD: string; NEW: string; LINE: string; ORDER: number[]; timeoutMs: number; CLAIMS: object; LIMIT_MS: Record<string, number>; LOOKS: object; PARTS: object;
  stamped(html: string, ver: string): string; judgeUpdate(s: { docs: string[]; box: string; asked: number }): string | null; judgeSlow(s: { cut: boolean; page: string }): string | null; site(up: string): Promise<Site> }
const file = scenarioFile('s2407'), gone = skipWithout(file), PAGE = join(ROOT, 'play/index.html');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2407: the parts, and the row in JOURNEY.md', { skip: gone }, async () => {
  const m = await load();
  for (const o of [m.CLAIMS, m.LIMIT_MS, m.LOOKS, m.PARTS]) assert.deepEqual(Object.keys(o).map(Number).sort(), m.ORDER);
  assert.ok(Object.values(m.LIMIT_MS).reduce((a, b) => a + b, 0) < m.timeoutMs);
  srcMatch(journeyText(), journeyRow('s2407'), 'JOURNEY.md has the row');
});

test('s2407: what is right and what is the fault', { skip: gone }, async () => {
  const { judgeUpdate: u, judgeSlow: s, OLD, NEW } = await load();
  assert.equal(u({ docs: [OLD, NEW], box: '', asked: 1 }), null);
  assert.match(u({ docs: [OLD], box: 'Could not download the game', asked: 0 })!, /the box stands .*did not load again/, 'the page before the mend');
  assert.ok(u({ docs: [OLD, OLD], box: '', asked: 1 }));
  assert.match(u({ docs: [OLD, NEW, NEW], box: '', asked: 2 })!, /not once/);
  assert.equal(s({ cut: false, page: 'answered' }), null);
  assert.match(s({ cut: true, page: 'AbortError' })!, /the browser cut the request/, 'the page before the mend');
  assert.ok(s({ cut: false, page: '' }));
});

test('s2407: the page has the line that gets the version, and a stamped page looks for its files there', { skip: gone || (existsSync(PAGE) ? false : 'no play/ here') }, async () => {
  const { stamped, NEW } = await load(), html = stamped(readFileSync(PAGE, 'utf8'), NEW);
  srcMatch(html, new RegExp(`var __ENGINE_VER = "${NEW}";`));
  srcMatch(html, /var __ENGINE_DIR = \(__ENGINE_VER\.charAt\(0\) === "_"\) \? "" : \("e\/" \+ __ENGINE_VER \+ "\/"\);/);
});

test('s2407: the site is updated as the page asks for its engine, and a held request is answered or seen cut', { skip: gone }, async () => {
  const { site, LINE, OLD, NEW } = await load();
  const up = createServer((q, r) => { r.writeHead(200, { 'x-kept': 'yes' }); r.end(q.url!.startsWith('/index.html') ? `<script>${LINE}</script>` : `file ${q.url}`); });
  await new Promise<void>((ok) => up.listen(0, '127.0.0.1', ok));
  const s = await site(`http://127.0.0.1:${(up.address() as AddressInfo).port}`);
  const ask = (path: string, dest = 'empty') => new Promise<{ code: number; text: string; kept: unknown }>((ok, no) => {
    get(s.origin + path, { headers: { 'sec-fetch-dest': dest }, agent: false }, (r) => { let t = ''; r.on('data', (d) => { t += d; }); r.on('end', () => ok({ code: r.statusCode!, text: t, kept: r.headers['x-kept'] })); }).on('error', no);
  });
  try {
    const first = await ask('/index.html?nomw', 'document');
    assert.ok(first.text.includes(`"${OLD}"`) && first.kept === 'yes');
    assert.equal((await ask(`/e/${OLD}/openmw.data`)).text, 'file /openmw.data');
    assert.equal(s.updated, false);
    assert.equal((await ask(`/e/${OLD}/openmw.js`)).code, 404);
    assert.equal(s.updated, true);
    assert.equal((await ask(`/e/${OLD}/openmw.data`)).code, 404, 'gone with the old version');
    assert.ok((await ask('/index.html?nomw')).text.includes(`"${NEW}"`));
    await ask('/index.html?nomw', 'document');
    assert.deepEqual([s.docs, s.asked], [[OLD, NEW], 1]);
    assert.equal((await ask(`/e/${NEW}/openmw.js`)).text, 'file /openmw.js');
    const until = async (is: () => boolean) => { for (let i = 0; i < 100 && !is(); i++) await new Promise((r) => setTimeout(r, 20)); assert.ok(is()); };
    const held = ask('/s2407-slow');
    await until(() => s.slow !== null);
    s.slow!.answer();
    assert.equal((await held).text, 'here');
    assert.equal(s.slow!.cut, null);
    const cut = get(`${s.origin}/s2407-slow`, { agent: false }).on('error', () => {});
    const was = s.slow;
    await until(() => s.slow !== was);
    cut.destroy();
    await until(() => s.slow!.cut !== null);
  } finally { await s.close(); up.close(); }
});
