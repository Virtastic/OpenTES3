// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2657: the class questions and the level-up messages from the operator's (or the player's) own Morrowind.ini.
// EVERY TEXT IN THIS FILE IS MADE UP. The originals are Bethesda's and must never be in this repository.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mwDataRoutes } from '../src/net/mwdata-routes';
import { esmOwnerGate, hostedFilesGrant } from '../src/data/locker-routes';
import type { Locker } from '../src/data/locker';
import { INI_MAX_BYTES, parseIniTexts } from '../src/data/ini-texts';
// @ts-ignore untyped .mjs tool
import { walk } from '../tools/mwdata-upload.mjs';

const indexUrl = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'play', 'index.html');
const opts = { skip: existsSync(indexUrl) ? false : 'no play/ here' };
const question = (n: number, q = `Made-up question ${n}?`) => `[Question ${n}]\r\nQuestion=${q}\r\nAnswerOne=First ${n}, with a comma.\r\nAnswerTwo=Second ${n}\r\nAnswerThree=Third ${n}\r\nSound=secret${n}.wav\r\n`;
const INI = '; a comment\r\n[General]\r\nSecretKey=do not serve\r\n[Level Up]\r\nLevel2=Up to two.\r\nLevel20=Up to twenty.\r\nLevel21=no such level\r\nDefault=Up again.\r\n\r\n'
  + Array.from({ length: 10 }, (_, i) => question(i + 1)).join('\r\n') + '[Question 11]\r\nQuestion=no\r\nAnswerOne=no\r\nAnswerTwo=no\r\nAnswerThree=no\r\n';
const latin = (s: string) => Buffer.from(s, 'latin1');
/** One made-up ini per way of being odd, and what must come out of it. */
const CASES: [string, Buffer, Record<string, string>][] = [
  ['Windows-1252: an accent, a curly quote, a dash', Buffer.concat([latin('[Level Up]\r\nLevel2=Caf'), Buffer.from([0xe9, 0x20, 0x92, 0x20, 0x97]), latin(' x\r\n')]), { Level_Up_Level2: 'Caf\u00e9 \u2019 \u2014 x' }],
  ['saved again as UTF-8, with its mark', Buffer.from('\ufeff[Level Up]\nLevel2=Caf\u00e9 \u2019\n', 'utf8'), { Level_Up_Level2: 'Caf\u00e9 \u2019' }],
  ['any case, spaces around names and values', latin('[ level up ]\n  LEVEL3  =   Three.  \n'), { Level_Up_Level3: 'Three.' }],
  ['the first of two wins; a semicolon belongs to the text', latin('[Level Up]\nLevel4=One; and more\nLevel4=Two\n;Level5=off\n'), { Level_Up_Level4: 'One; and more' }],
  ['an empty value (the engine would not start), a control character, a lone carriage return', latin('[Level Up]\nLevel2=\nLevel3=   \nLevel4=a\x00b\nLevel5=a\x1bb\nLevel6=a\rdata=/evil\nLevel7=a\x85b\x81\nLevel8=fine\n'), { Level_Up_Level7: 'fine', Level_Up_Level8: 'fine' }],
  ['too long is left out, not cut', latin(`[Level Up]\nLevel2=${'x'.repeat(1001)}\nLevel3=${'y'.repeat(1000)}\n`), { Level_Up_Level3: 'y'.repeat(1000) }],
  ['a question without all of its answers is left out whole', latin(question(1).replace(/AnswerTwo=.*\r\n/, '') + question(2)), { Question_2_Question: 'Made-up question 2?', Question_2_AnswerOne: 'First 2, with a comma.', Question_2_AnswerTwo: 'Second 2', Question_2_AnswerThree: 'Third 2' }],
  ['names from another world', latin('[Level Up]\n__proto__=x\nconstructor=y\nLevel02=z\nLevel1=no\n[Question 01]\nQuestion=a\nAnswerOne=a\nAnswerTwo=a\nAnswerThree=a\n[__proto__]\nDefault=x\n'), {}],
  ['no ini at all', Buffer.from([0xff, 0xfe, 0, 1, 2, 3, 0x5b, 0x5d]), {}],
];
CASES[4]![2] = { Level_Up_Level8: 'fine' }; // 0x85 is an ellipsis, 0x81 is nothing: that line goes

/** The page's own functions, with a cfg in a made-up file system. */
function page(cfg = 'fallback=Level_Up_Level2,placeholder\nfallback=Question_1_Sound,keep.wav') {
  const src = readFileSync(indexUrl, 'utf8'), m = /\/\*GAMETEXTS\*\/([\s\S]*?)\/\*END GAMETEXTS\*\//.exec(src);
  assert.ok(m, 'the page has the GAMETEXTS block');
  const files: Record<string, string> = { '/openmw.cfg': cfg }, logs: string[] = [], Module: Record<string, unknown> = {}, window: Record<string, any> = { Module };
  const FS = { readFile: (p: string) => files[p]!, writeFile: (p: string, t: string) => { files[p] = t; } };
  const f = new Function('window', 'FS', 'Module', 'append', m[1] + '\nreturn { omwIniTexts, omwTextLines, omwTextsUse, omwTextsCfgWritten, omwTextsFile };')(window, FS, Module, (t: string) => { logs.push(t); });
  return { ...f, files, logs, Module, lines: () => files['/openmw.cfg']!.split('\n') };
}
const turn = () => new Promise((r) => setTimeout(r, 5));

test('2657: the two groups come out of an ini, and nothing else', () => {
  const t = parseIniTexts(latin(INI));
  assert.equal(Object.keys(t).length, 43);
  assert.equal(t.Question_10_AnswerOne, 'First 10, with a comma.'); assert.equal(t.Level_Up_Default, 'Up again.');
  assert.ok(!/secret|do not serve|no such/i.test(JSON.stringify(t)), 'no sound, no other section');
});
for (const [name, bytes, want] of CASES) {
  test(`2657: server and page read the same: ${name}`, () => {
    assert.deepEqual({ ...parseIniTexts(bytes) }, want);
    if (!opts.skip) assert.deepEqual({ ...page().omwIniTexts(new Uint8Array(bytes)) }, want);
  });
}

async function boot(files: Record<string, string | Buffer>, own?: string | Buffer) {
  const shared = tmpDir('initexts-'), dir = join(shared, 'gamedata');
  mkdirSync(join(dir, 'Sub'), { recursive: true }); writeFileSync(join(dir, 'Morrowind.esm'), 'ABC');
  for (const [k, v] of Object.entries(files)) writeFileSync(join(dir, k), v);
  if (own !== undefined) writeFileSync(join(shared, 'Morrowind.ini'), own);
  const grant = hostedFilesGrant({ get: async (k: string) => ({ invited: { invitedAt: '2026-11-01T00:00:00Z' }, banned: { invitedAt: '2026-11-01T00:00:00Z', banned: true } } as Record<string, object>)[k] ?? {} } as never, () => ({ serveToInvited: true, serveToAll: false }));
  const route = mwDataRoutes({ gameDataDir: dir, iniDirs: [shared], dataOrigin: () => 'https://bucket.example',
    mayServe: esmOwnerGate({ ownsGame: async (k: string) => k === 'owner' } as unknown as Locker, { resolve: (t: string) => t.replace('tok-', '') } as never, grant) });
  const srv = createServer((q, r) => { void (async () => { if (!(await route(q, r, new URL(q.url ?? '/', 'http://x')))) { r.writeHead(404); r.end(); } })(); });
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(srv.address() as { port: number }).port}`;
  return { dir, shared, stop: () => new Promise<void>((r) => { srv.closeAllConnections(); srv.close(() => r()); }),
    get: (p: string, who = 'invited', h: Record<string, string> = {}, method = 'GET') => fetch(base + p, { method, headers: { ...(who ? { authorization: `Bearer tok-${who}` } : {}), ...h } }) };
}
const TEXTS = '/mwdata/morrowind-texts.json';

test('2657: without the file the server says and offers nothing', async () => {
  const s = await boot({});
  try {
    assert.equal((await s.get('/mwdata-manifest.json')).headers.get('x-mwdata-texts'), null);
    const r = await s.get(TEXTS); assert.equal(r.status, 404); assert.equal(r.headers.get('cache-control'), 'no-store');
  } finally { await s.stop(); }
});

test('2657: with the file, added while the server runs: offered, answered, revalidated, and gone again with it', async () => {
  const s = await boot({});
  try {
    const etag = (await s.get('/mwdata-manifest.json')).headers.get('etag')!;
    writeFileSync(join(s.dir, 'MORROWIND.INI'), latin(INI));
    const m = await s.get('/mwdata-manifest.json', 'invited', { 'if-none-match': etag });
    assert.equal(m.status, 304, 'the list of files has not changed'); assert.equal(m.headers.get('x-mwdata-texts'), '1');
    const r = await s.get(TEXTS); assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'private, no-cache'); assert.match(r.headers.get('content-type')!, /application\/json/);
    const j = await r.json() as { v: number; texts: Record<string, string> };
    assert.equal(j.v, 1); assert.equal(Object.keys(j.texts).length, 43);
    assert.equal((await s.get(TEXTS, 'invited', { 'if-none-match': r.headers.get('etag')! })).status, 304);
    const head = await s.get(TEXTS, 'owner', {}, 'HEAD'); assert.equal(head.status, 200); assert.equal(await head.text(), '');
    writeFileSync(join(s.dir, 'MORROWIND.INI'), latin('[Level Up]\nDefault=Changed.\n'));
    assert.deepEqual(((await (await s.get(TEXTS)).json()) as { texts: object }).texts, { Level_Up_Default: 'Changed.' });
    rmSync(join(s.dir, 'MORROWIND.INI')); assert.equal((await s.get(TEXTS)).status, 404);
  } finally { await s.stop(); }
});

test('2657: nobody else gets them: no sign-in, a stranger, a banned account', async () => {
  const s = await boot({ 'Morrowind.ini': latin(INI) });
  try {
    for (const who of ['', 'plain', 'banned']) for (const p of [TEXTS, '/mwdata/Morrowind.ini', '/mwdata-manifest.json']) for (const method of ['GET', 'HEAD']) {
      const r = await s.get(p, who, {}, method);
      assert.equal(r.status, 404, `${who || 'nobody'} ${p}`); assert.equal(r.headers.get('x-mwdata-texts'), null); assert.equal(r.headers.get('cache-control'), 'no-store');
      assert.ok(!/Made-up|Up to/.test(await r.text()));
    }
  } finally { await s.stop(); }
});

test('2657: the ini itself never leaves the server, not to an owner, not by another spelling, not into the bucket', async () => {
  const s = await boot({ 'Morrowind.ini': latin(INI), 'morrowind.ini.bak': latin(INI), 'Morrowind - Copy.ini': latin(INI), 'Sub/MORROWIND.ini': latin(INI) });
  try {
    const list = JSON.stringify(await (await s.get('/mwdata-manifest.json', 'owner')).json());
    assert.ok(/Morrowind\.esm/.test(list)); assert.ok(!/\.ini/i.test(list), 'not in the list');
    for (const p of ['Morrowind.ini', 'Morrowind%2Eini', 'Sub/..%2FMorrowind.ini', 'morrowind.ini.bak', 'Morrowind%20-%20Copy.ini', 'Sub/MORROWIND.ini']) {
      for (const h of [{}, { range: 'bytes=0-9' }] as Record<string, string>[]) assert.equal((await s.get('/mwdata/' + p, 'owner', h)).status, 404, p);
    }
    assert.deepEqual((await walk(s.dir) as { p: string }[]).map((f) => f.p), ['Morrowind.esm']);
  } finally { await s.stop(); }
});

test('2657: a place of its own beside the game data works too, and an unreadable or huge file is no file', async () => {
  const own = await boot({}, latin('[Level Up]\nDefault=Own place.\n'));
  try { assert.deepEqual(((await (await own.get(TEXTS)).json()) as { texts: object }).texts, { Level_Up_Default: 'Own place.' }); assert.equal((await own.get('/mwdata/..%2FMorrowind.ini')).status, 404); } finally { await own.stop(); }
  for (const bad of [Buffer.concat([latin(INI), Buffer.alloc(INI_MAX_BYTES, 32)]), latin('[General]\nx=y\n')]) {
    const s = await boot({ 'Morrowind.ini': bad });
    try { assert.equal((await s.get('/mwdata-manifest.json')).headers.get('x-mwdata-texts'), null); assert.equal((await s.get(TEXTS)).status, 404); } finally { await s.stop(); }
  }
});

test('2657: page: the texts go last into the cfg, whether they come before it is written or after; the sound stays', opts, async () => {
  const texts = parseIniTexts(latin(INI));
  for (const late of [false, true]) {
    const p = page();
    p.omwTextsUse(new Promise((r) => setTimeout(() => r(texts), late ? 20 : 0)), 'server');
    if (!late) await turn();
    p.omwTextsCfgWritten();
    if (late) { assert.equal(p.lines().length, 2, 'the start does not wait'); await new Promise((r) => setTimeout(r, 40)); }
    assert.equal(p.lines().length, 2 + 43); assert.ok(p.lines().indexOf('fallback=Level_Up_Level2,Up to two.') > 1);
    assert.ok(p.lines().includes('fallback=Question_1_AnswerOne,First 1, with a comma.')); assert.equal(p.lines().filter((l: string) => /_Sound,/.test(l)).length, 1);
    assert.ok(p.logs.length === 1 && !/Made-up|First|Up to/.test(p.logs.join()), 'the log counts, it never quotes');
  }
});

test('2657: page: an answer after the engine has started, a broken one or none leaves the cfg as it is', opts, async () => {
  const p = page(); const before = p.files['/openmw.cfg'];
  p.omwTextsUse(new Promise((r) => setTimeout(() => r({ Level_Up_Default: 'Late.' }), 10)), 'server'); p.omwTextsCfgWritten(); p.Module.__omwRuntimeUp = true;
  await new Promise((r) => setTimeout(r, 25)); assert.equal(p.files['/openmw.cfg'], before);
  for (const bad of [null, undefined, 'text', 7, [], ['x'], { a: 1 }, { Level_Up_Level2: 5 }, { Level_Up_Level2: '' }, { Level_Up_Level2: '  ' }, { Level_Up_Level2: 'a\ndata=/evil' }, { Level_Up_Level2: 'a\rb' }, { Level_Up_Level2: 'a\u2028b' },
    { Level_Up_Level2: 'x'.repeat(1001) }, { 'Level_Up_Level2,x\ncontent': 'evil.esm' }, { Movies_New_Game: 'x' }, { Question_1_Question: 'alone' }, { Question_1_Sound: 'x.wav' }]) {
    const q = page(); q.omwTextsUse(Promise.resolve(bad), 'server'); await turn(); q.omwTextsCfgWritten(); assert.equal(q.files['/openmw.cfg'], before, JSON.stringify(bad));
  }
  const r = page(); r.omwTextsUse(Promise.reject(new Error('offline')), 'server'); r.omwTextsCfgWritten(); await turn(); assert.equal(r.files['/openmw.cfg'], before);
});

test('2657: page: another folder picked: the texts of the first are forgotten; an ini file is read, a huge one is not', opts, async () => {
  const p = page(); const before = p.files['/openmw.cfg'], file = (b: Buffer) => ({ size: b.length, arrayBuffer: async () => new Uint8Array(b).buffer });
  p.omwTextsUse(p.omwTextsFile(file(latin(INI))), 'your files'); p.omwTextsUse(null); await turn(); p.omwTextsCfgWritten(); assert.equal(p.files['/openmw.cfg'], before);
  const q = page(); q.omwTextsUse(q.omwTextsFile(file(latin(INI))), 'your files'); q.omwTextsCfgWritten(); await turn(); assert.equal(q.lines().length, 45);
  const h = page(); h.omwTextsUse(h.omwTextsFile({ size: 5e6, arrayBuffer: async () => { throw new Error('read'); } }), 'your files'); h.omwTextsCfgWritten(); await turn(); assert.equal(h.files['/openmw.cfg'], before);
});

test('2657: page: asked only when the server offers them, never in the demo; both ways of loading the game use them', opts, () => {
  const src = readFileSync(indexUrl, 'utf8'), uses = src.split('omwTextsCfgWritten();').length - 1;
  assert.equal(uses, 2, 'the hosted copy and the own folder');
  assert.equal(src.split('morrowind-texts.json').length - 1, 1);
  const ask = src.indexOf("mwdata/morrowind-texts.json"); assert.ok(src.lastIndexOf("get('x-mwdata-texts')", ask) > ask - 400);
  assert.ok(src.lastIndexOf('SKIPPED (nomw)', ask) > 0, 'the demo has left this path before');
});
