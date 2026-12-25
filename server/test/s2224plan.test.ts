// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2224 looks at what live players could not see and no other scenario shows (finding 1681): its outfits held against the game's
// files, its verdicts on made numbers, the server's last line of a page as the page itself writes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';
import { clientLogRoute } from '../src/net/http';

const NAME = 's2224-what-live-players-could-not-see.mjs', FILE = join(SCEN_DIR, NAME), WG = join(SCEN_DIR, '..', 'webgpu');
const PAGE = join(SCEN_DIR, '..', '..', 'play', 'index.html');
const opts = { skip: !existsSync(FILE) };
const CONTENT = ['Morrowind', 'Tribunal', 'Bloodmoon'];
const retail = { skip: !existsSync(FILE) || !MW || !CONTENT.every((n) => existsSync(join(MW!, `${n}.bsa`))) };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const key = (t: Any): string => `${JSON.stringify(t.maps)} ${t.alphaFunc} ${!!t.blend} ${!!t.additive} ${!!t.particle}`;

test('s2224: a row, one file, a verdict for each claim, both renderers for the book', opts, async () => {
  const s = await import(FILE);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2224-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2224 | ${NAME} |`), 'a row in JOURNEY.md');
  assert.deepEqual(Object.keys(s.JUDGE).sort(), Object.keys(s.CLAIMS).sort());
});

test('s2224: the outfits hold every kind of material a worn or held thing has, all enchanted but the lights', retail, async () => {
  const { OUTFITS } = await import(FILE);
  const { openArchives, parseNif, nifHashHex } = await import('../tools/mesh-cost.mjs' as string) as Any;
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as Any;
  const { alphaFixes, nifDrawables } = await import(join(WG, 'tools', 'nif-scan.mjs')) as Any;
  const things = Object.entries(OUTFITS as Record<string, [string, number][]>);
  const wanted = new Set(things.flatMap(([, l]) => l.map(([id]) => id.toLowerCase())));
  const body = new Map<string, string>(), found = new Map<string, Any>();
  for (const n of CONTENT) for (const r of readRecords(join(MW!, `${n}.esm`))) {
    if (!['BODY', 'ARMO', 'CLOT', 'WEAP', 'LIGH'].includes(r.type)) continue;
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (r.type === 'BODY') body.set(id, zstr(sub(r, 'MODL')));
    else if (wanted.has(id)) found.set(id, r);
  }
  const bsa = openArchives(CONTENT.map((n) => join(MW!, `${n}.bsa`))), fixes = alphaFixes(), worn = new Set<string>();
  for (const [name, list] of things) {
    assert.equal(new Set(list.map(([, slot]) => slot)).size, list.length, `${name}: two things in one slot`);
    for (const [id, slot] of list) {
      const r = found.get(id.toLowerCase());
      assert.ok(r, `${id} is in no content file`);
      assert.equal(zstr(sub(r, 'SCRI')), '', `${id} has a script`);
      if (r.type !== 'LIGH') assert.notEqual(zstr(sub(r, 'ENAM')), '', `${id} is not enchanted`);
      const type = r.type === 'ARMO' ? sub(r, 'AODT').readUInt32LE(0) : r.type === 'CLOT' ? sub(r, 'CTDT').readUInt32LE(0) : 0;
      // ESM::Armor::Type and ESM::Clothing::Type -> types.Actor.EQUIPMENT_SLOT; the helmet is 0, the cuirass 1, ...
      const slots = r.type === 'WEAP' ? [16] : r.type === 'LIGH' ? [17]
        : r.type === 'ARMO' ? [[0], [1], [3], [4], [2], [7], [5], [6], [17], [5], [6]][type] : [[9], [7], [8], [15], [11], [6], [5], [10], [12, 13], [14]][type];
      assert.ok(slots?.includes(slot), `${id} goes into ${slots}, not ${slot}`);
      const parts = r.subs.filter(([k]: [string]) => k === 'BNAM' || k === 'CNAM').map(([, b]: [string, Buffer]) => body.get(zstr(b).toLowerCase()));
      for (const m of (r.type === 'ARMO' || r.type === 'CLOT') && parts.length ? parts : [zstr(sub(r, 'MODL'))]) {
        if (!m) continue;
        const plain = `meshes\\${m.toLowerCase().replaceAll('/', '\\')}`, skinned = plain.replace(/\\([^\\]*)$/, '\\x$1');
        const file = [skinned, plain].find((f) => bsa.files.has(f));
        if (!file) continue;
        const buf = bsa.read(file), h = nifHashHex(buf);
        for (const d of nifDrawables(parseNif(buf), fixes.has(h) ? fixes.get(h) : fixes.get(file.replaceAll('\\', '/')))) worn.add(key(d));
      }
    }
  }
  const { tuples } = JSON.parse(readFileSync(join(WG, 'nif-materials.json'), 'utf8')) as { tuples: Any[] };
  const kinds = tuples.filter((t) => t.item || String(t.doll).startsWith('meshes/l/'));
  assert.ok(kinds.length >= 8, `${kinds.length} kinds`);
  assert.deepEqual(kinds.filter((t) => !worn.has(key(t))).map((t) => `${t.item || t.doll}: ${key(t)}`), [], 'kinds nobody puts on');
});

const verdict = (NotJudged: Any, f: () => void): string => { try { f(); return 'PASS'; } catch (e) { return e instanceof NotJudged ? 'NOT JUDGED' : 'FAIL'; } };

test('s2224: a missing shader, a draw left out, no figure, the other renderer: FAIL; the test got no further: NOT JUDGED', opts, async () => {
  const { JUDGE, NotJudged } = await import(FILE), j = JUDGE[1681];
  const health = { missModules: 0, missTextures: 0, skippedDraws: 0, texSkipped: 0, asyncFail: 0 };
  const good = { where: 'x', worn: ['torch'], gaps: [], named: [], health, figure: 0.4, chosen: 'webgpu' };
  const say = (more: Any) => verdict(NotJudged, () => j({ ...good, ...more }));
  const gaps = ['[gpu] wgsl fallback: compatibility/objects.frag 78ef62b4218a676a (nearest; x)'];
  assert.equal(say({}), 'PASS');
  assert.equal(say({ figure: undefined }), 'PASS');
  for (const bad of [{ chosen: 'webgl2' }, { figure: 0.01 }, { health: { ...health, missModules: 3 } }, { health: { ...health, skippedDraws: 1 } }, { gaps },
    // a loss is a fail also where the test stopped because of it
    { chosen: 'webgl2', stopped: 'not open', health: undefined }, { gaps, stopped: 'not open', health: undefined }]) assert.equal(say(bad), 'FAIL', JSON.stringify(bad));
  for (const none of [{ stopped: 'torch is on' }, { health: null }, { chosen: undefined }]) assert.equal(say(none), 'NOT JUDGED', JSON.stringify(none));
  assert.throws(() => j({ ...good, health: { ...health, missTextures: 4 }, named: ['[gpu] texture missing: sampler diffuseMap'] }), /missTextures=4; worn: torch; the engine: .*diffuseMap/);
});

test('s2224: one place not judged leaves the finding NOT JUDGED, a fail anywhere is a fail', opts, async () => {
  const { NotJudged, rounds } = await import(FILE);
  const { verdicts } = await import(join(SCEN_DIR, '_verdicts.mjs')) as Any;
  const line = async (ends: Record<string, Error | null>) => {
    const ctx = { log() { /* quiet */ } }, v = verdicts(ctx, { 1: 'x' });
    await rounds(ctx, v, 1, Object.keys(ends), async (p: string) => { if (ends[p]) throw ends[p]; });
    return v.lines()[0] as string;
  };
  assert.match(await line({ a: null, b: null }), /^VERDICT 1 PASS/);
  assert.match(await line({ a: null, b: new NotJudged('not open') }), /^VERDICT 1 NOT JUDGED: b: not open/);
  assert.match(await line({ a: new Error('black'), b: new NotJudged('not open') }), /^VERDICT 1 FAIL: a: black/);
});

test('s2224: the page\'s own last line is read; none, a loss or another renderer is a fail, a short stay is not judged', { skip: opts.skip || !existsSync(PAGE) }, async () => {
  const { endLine, rawMiss, JUDGE, NotJudged } = await import(FILE);
  const m = /\/\*MISSING\*\/([\s\S]*?)\/\*END MISSING\*\//.exec(readFileSync(PAGE, 'utf8'));
  assert.ok(m, 'MISSING block present');
  const page = (loss: Any = {}, windows = 20) => {
    const c = new Function(`${m[1]}; return omwMissingNew();`)();
    for (let i = 0; i < windows; i++) c.sample('webgpu', { missModules: 0, missTextures: 0, asyncFail: 0, texSkipped: 0, deferredDraws: 0, ...loss });
    return `{"event":"client.log","text":"${c.end(101, 'webgpu')}"}\n`;
  };
  const early = '{"text":"[miss] tex=0 mesh=0 gpu=0/12 webgpu 60s land=0 run=0 wait=0 now=0"}\n';
  const say = (log: string, more: Any = {}) => { const e = endLine(log); return verdict(NotJudged, () => JUDGE[1680](e && { ...e, ...more }, rawMiss(log))); };
  assert.deepEqual(endLine(page()), { tex: 0, mesh: 0, gpu: 0, windows: 20, land: 0, run: 0, wait: 0, now: 0, renderer: 'webgpu' });
  assert.equal(say(early + page()), 'PASS');
  assert.equal(say(''), 'FAIL');
  assert.equal(say(early), 'FAIL', 'the line on leaving is the point');
  assert.equal(say(page({ missModules: 1 })), 'FAIL');
  assert.equal(say(page(), { renderer: 'webgl2' }), 'FAIL');
  assert.equal(say(page(), { mesh: 1 }), 'FAIL');
  assert.equal(say(page({}, 5)), 'NOT JUDGED');
  assert.equal(rawMiss(''), '');
  assert.match(rawMiss(early), /^\[miss\] tex=0 .* now=0$/);
  assert.match(rawMiss(page() + early), /^\[miss\] tex=0 .* end=1$/, 'the whole line');
});

test('s2224: the page\'s log lines are passed on to the server that takes them, and nothing else is; a taken address is not judged', opts, async (t) => {
  const { logRoad, NotJudged } = await import(FILE);
  const asked: string[] = [], server = createServer((q, r) => {
    asked.push(`${q.method} ${q.url}`);
    if (!clientLogRoute(q, r, q.url!)) { r.writeHead(200); r.end(); }
  });
  const spare = createServer();
  const listen = async (s: typeof server) => { await new Promise<void>((res) => s.listen(0, '127.0.0.1', res)); return (s.address() as AddressInfo).port; };
  const port = await listen(server), at = await listen(spare);
  t.after(() => { server.closeAllConnections(); server.close(); spare.close(); });
  const was = process.env['OPENMW_MP_UPSTREAM'];
  process.env['OPENMW_MP_UPSTREAM'] = `127.0.0.1:${at}`;
  t.after(() => { if (was === undefined) delete process.env['OPENMW_MP_UPSTREAM']; else process.env['OPENMW_MP_UPSTREAM'] = was; });
  await assert.rejects(logRoad(port), (e: Error) => e instanceof NotJudged && /no stand-in at 127\.0\.0\.1/.test(e.message));
  await new Promise((res) => spare.close(res));
  const said: string[] = [], write = process.stdout.write;
  process.stdout.write = ((x: Any, ...rest: Any[]) => { said.push(String(x)); return (write as Any).call(process.stdout, x, ...rest); }) as typeof write;
  t.after(() => { process.stdout.write = write; });
  const road = await logRoad(port);
  t.after(() => road.close());
  const post = async (path: string, body: string) => (await fetch(`http://127.0.0.1:${at}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status;
  const line = '[miss] tex=0 mesh=0 gpu=0/20 webgpu 101s land=0 run=0 wait=0 now=0 end=1';
  assert.equal(await post('/clientlog', JSON.stringify({ session: 'x', lines: [line] })), 204);
  assert.equal((await import(FILE)).endLine(said.join('')).windows, 20, 'the server\'s own log line is the one the scenario reads');
  assert.equal(await post('/clientlog', 'no json'), 400, 'the server\'s own answer comes back');
  assert.equal(await post('/auth/ticket', '{}'), 502);
  assert.equal((await fetch(`http://127.0.0.1:${at}/worlds`)).status, 502);
  assert.deepEqual(asked, ['POST /clientlog', 'POST /clientlog']);
});

test('s2224: parchment passes, a black page or a dropped texture fails, a journal that did not open is not judged', opts, async () => {
  const { JUDGE, NotJudged } = await import(FILE);
  const before = { meanLum: 90, dominantRgb: [85, 85, 68] }, idle = { meanLum: 88, dominantRgb: [85, 85, 68] }, after = { meanLum: 232, dominantRgb: [238, 238, 204] };
  const say = (more: Any) => verdict(NotJudged, () => JUDGE[664]({ renderer: 'webgl2', idle, before, after, dropped: [], ...more }));
  assert.equal(say({}), 'PASS');
  assert.equal(say({ after: { meanLum: 3, dominantRgb: [0, 0, 0] } }), 'FAIL');
  assert.equal(say({ dropped: ['Compressed osg::Image not a power of two'] }), 'FAIL');
  assert.equal(say({ after: before, dropped: ['Compressed osg::Image not a power of two'] }), 'FAIL', 'the dropped texture is said first');
  assert.equal(say({ after: { ...before, meanLum: 97 } }), 'NOT JUDGED', 'the world moves by itself');
  assert.equal(say({ before: after }), 'NOT JUDGED');
});
