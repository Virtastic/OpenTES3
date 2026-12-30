// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3294: the page asks for the first byte of the asset pack before the game starts. That question had no time limit (a server
// that took it and never answered held the start for as long as the browser waits), and a single 503 meant a whole session
// without the pack. The page's own mountAssetPack and omwAnswer on a stand-in server and clock.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const file = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(file) ? {} : { skip: 'play/ is not part of the server image' };
type Answer = number | 'silence' | 'dropped' | 'endless' | { file: string; size: number };

/** `list`: the server's manifest named an archive in play order. `answers` by address, one for each time it is asked (the last one goes on). Time passes only by the page's own timers. */
async function mount(answers: Record<string, Answer[]>, list = false): Promise<{ pack: string | null | 'still waiting'; asked: string[]; seconds: number; mounted: string[]; ordered: string[] }> {
  const html = readFileSync(file, 'utf8');
  const cut = (start: string, end: string): string => {
    const from = html.indexOf(start), to = html.indexOf(end, from);
    assert.ok(from > 0 && to > from, start);
    return html.slice(from, to + end.length);
  };
  const asked: string[] = [], mounted: string[] = [], pieces: Record<string, unknown> = list ? { '/mwdata/Morrowind.bsa': {} } : {};
  let now = 0, last = 0;
  const timers = new Map<number, { at: number; f: () => void }>();
  const setT = (f: () => void, ms: number): number => { const id = ++last; timers.set(id, { at: now + ms, f }); return id; };
  const fetchIt = (url: string, o: { signal?: AbortSignal }): Promise<unknown> => {
    const said = answers[url] ?? [404];
    const a = said[Math.min(asked.filter((u) => u === url).length, said.length - 1)]!;
    asked.push(url);
    if (a === 'dropped') return Promise.reject(new TypeError('Failed to fetch'));
    if (a === 'silence') return new Promise((_, no) => { o.signal?.addEventListener('abort', () => no(new Error('aborted'))); });
    if (typeof a === 'object') return Promise.resolve({ ok: true, status: 200, json: async () => a });
    if (a === 'endless') return Promise.resolve({ ok: true, status: 200, json: () => new Promise(() => {}) });
    return Promise.resolve({ ok: a < 300, status: a, headers: { get: () => (a === 206 ? 'bytes 0-0/5000000' : null) } });
  };
  let pack: string | null | 'still waiting' = 'still waiting';
  const run = new Function('fetch', 'setTimeout', 'clearTimeout', 'location', 'StreamFS', 'FS', 'append', 'ASSET_PACK_NAME', 'omwBootPieces',
    `${cut(' function omwAnswer(url, opts, limits){', '\n }\n')}\n${cut('       function omwOrdered(){', '\n')}\n${cut('       async function omwOrderedPack(){', '\n       }\n')}\n${cut('       async function mountAssetPack(){', '\n       }\n')}\nreturn mountAssetPack();`);
  (run(fetchIt, setT, (id: number) => timers.delete(id), { search: '' }, { init() {}, mount: (_: string, url: string) => { mounted.push(url); } },
    { mkdirTree() {} }, () => {}, 'openmw-web-assets.bsa', pieces) as Promise<string | null>).then((n) => { pack = n; });
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setImmediate(r));
    if (pack !== 'still waiting') break;
    const next = [...timers].sort((x, y) => x[1].at - y[1].at)[0];
    if (!next) break; // nothing of the page's will ever happen again
    timers.delete(next[0]); now = next[1].at; next[1].f();
  }
  // `ordered`: of these the pieces stored of another version are thrown away at this start.
  return { pack, asked, seconds: now / 1000, mounted, ordered: Object.keys(pieces).filter((p) => p.startsWith('/mods/')) };
}
const PACK = 'openmw-web-assets.bsa', A = `moddata/${PACK}`, B = `data/${PACK}`;
const JA = 'moddata/openmw-web-assets.json', JB = 'data/openmw-web-assets.json', J = [JA, JB]; // OT3-2208: is there one in play order? Asked only when the manifest has one.

test('OT3-3294: a file that is not there is asked for once, and the other place at once', opts, async () => {
  assert.deepEqual(await mount({ [B]: [206] }), { pack: PACK, asked: [A, B], seconds: 0, mounted: [B], ordered: [] });
  assert.deepEqual(await mount({}), { pack: null, asked: [A, B], seconds: 0, mounted: [], ordered: [] });
});

test('OT3-3294: after a 502, a 503 or a dropped line it is asked once more', opts, async () => {
  for (const first of [502, 503, 'dropped'] as const) {
    const r = await mount({ [B]: [first, 206] });
    assert.deepEqual([r.pack, r.asked, r.mounted], [PACK, [A, B, B], [B]], String(first));
    assert.ok(r.seconds < 5, `${first}: ${r.seconds} s`);
  }
  assert.deepEqual((await mount({ [B]: [503] })).asked, [A, B, B], 'not for ever');
});

test('OT3-3294: a server that never answers does not hold the start', opts, async () => {
  const late = await mount({ [B]: ['silence', 206] });
  assert.deepEqual([late.pack, late.mounted], [PACK, [B]]);
  const never = await mount({ [JA]: ['silence'], [JB]: ['silence'], [A]: ['silence'], [B]: ['silence'] });
  assert.equal(never.pack, null, 'the game starts without the pack');
  assert.ok(never.seconds <= 60, `${never.seconds} s`);
});

test('OT3-2208: without a list on the server nobody asks for one, however often the page starts', opts, async () => {
  const file = 'openmw-web-assets.0123456789.bsa', there = { file, size: 5000000 };
  for (let start = 0; start < 2; start++) {
    const r = await mount({ [JB]: [there], [`data/${file}`]: [206], [B]: [206] });
    assert.deepEqual([r.asked, r.mounted, r.ordered, r.seconds], [[A, B], [B], [], 0]);
  }
});

test('OT3-2208: with a list the pack in play order is taken where one is named and there; else the plain one, and nothing stored of it goes', opts, async () => {
  const file = 'openmw-web-assets.0123456789.bsa', there = { file, size: 5000000 }, P = '/mods/' + PACK;
  for (const lists of [[there], [503, there]] as Answer[][]) {
    const r = await mount({ [JB]: lists, [`data/${file}`]: [206], [B]: [206] }, true);
    assert.deepEqual([r.mounted, r.ordered], [[`data/${file}`], [P]]);
    assert.deepEqual(r.asked.slice(0, 2), J, 'both places at once');
  }
  const plain: [string, Record<string, Answer[]>][] = [
    ['none', {}], ['named, and not there', { [JB]: [there] }], ['cut off on the way', { [JB]: [{ file, size: 4 }], [`data/${file}`]: [206] }],
    ['not such a name', { [JB]: [{ file: '../x.bsa', size: 5000000 }] }], ['a list that fails', { [JB]: [503] }], ['a dropped line', { [JB]: ['dropped'] }],
    ['no answer', { [JA]: ['silence'], [JB]: ['silence'] }], ['a list that never ends', { [JB]: ['endless'] }],
    ['the pack itself does not answer', { [JB]: [there], [`data/${file}`]: ['silence'] }],
  ];
  for (const [what, answers] of plain) {
    const r = await mount({ ...answers, [B]: [206] }, true);
    assert.deepEqual([r.pack, r.mounted, r.ordered], [PACK, [B], []], what);
    assert.ok(r.seconds <= 3, `${what}: ${r.seconds} s`);
  }
});
