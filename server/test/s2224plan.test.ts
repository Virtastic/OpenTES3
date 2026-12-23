// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2224 looks at what live players could not see and no other scenario shows (finding 1681): its outfits held against the game's
// files, its verdicts on made numbers, the server's last line of a page as the page itself writes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';

const NAME = 's2224-what-live-players-could-not-see.mjs', FILE = join(SCEN_DIR, NAME), WG = join(SCEN_DIR, '..', 'webgpu');
const PAGE = join(SCEN_DIR, '..', '..', 'play', 'index.html');
const opts = { skip: !existsSync(FILE) };
const CONTENT = ['Morrowind', 'Tribunal', 'Bloodmoon'];
const retail = { skip: !existsSync(FILE) || !MW || !CONTENT.every((n) => existsSync(join(MW, `${n}.bsa`))) };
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

test('s2224: a missing shader, a draw left out, no figure and the other renderer are each a fail', opts, async () => {
  const j = (await import(FILE)).JUDGE[1681];
  const health = { missModules: 0, missTextures: 0, skippedDraws: 0, texSkipped: 0, asyncFail: 0 };
  const good = { where: 'x', gaps: [], health, figure: 0.4, chosen: 'webgpu' };
  j(good); j({ ...good, figure: undefined });
  for (const bad of [{ chosen: 'webgl2' }, { figure: 0.01 }, { health: null }, { health: { ...health, missModules: 3 } }, { health: { ...health, skippedDraws: 1 } },
    { gaps: ['[gpu] wgsl fallback: compatibility/objects.frag 78ef62b4218a676a (nearest; x)'] }]) assert.throws(() => j({ ...good, ...bad }), JSON.stringify(bad));
});

test('s2224: the page\'s own last line is read; none, a loss or another renderer is a fail', { skip: opts.skip || !existsSync(PAGE) }, async () => {
  const { endLine, JUDGE } = await import(FILE);
  const m = /\/\*MISSING\*\/([\s\S]*?)\/\*END MISSING\*\//.exec(readFileSync(PAGE, 'utf8'));
  assert.ok(m, 'MISSING block present');
  const page = (loss: Any = {}) => {
    const c = new Function(`${m[1]}; return omwMissingNew();`)();
    for (let i = 0; i < 20; i++) c.sample('webgpu', { missModules: 0, missTextures: 0, asyncFail: 0, texSkipped: 0, deferredDraws: 0, ...loss });
    return `{"event":"client.log","text":"${c.end(101, 'webgpu')}"}\n`;
  };
  assert.equal(endLine('{"text":"[miss] tex=0 mesh=0 gpu=0/12 webgpu 60s land=0 run=0 wait=0 now=0"}'), null);
  const end = endLine(page());
  assert.deepEqual(end, { tex: 0, mesh: 0, gpu: 0, windows: 20, land: 0, run: 0, wait: 0, now: 0, renderer: 'webgpu' });
  JUDGE[1680](end);
  assert.throws(() => JUDGE[1680](null));
  assert.throws(() => JUDGE[1680](endLine(page({ missModules: 1 }))));
  assert.throws(() => JUDGE[1680]({ ...end, renderer: 'webgl2' }));
  assert.throws(() => JUDGE[1680]({ ...end, mesh: 1 }));
});

test('s2224: parchment passes; the black page, the world still there and a dropped texture do not', opts, async () => {
  const j = (await import(FILE)).JUDGE[664];
  const before = { meanLum: 90, dominant: 0.1, dominantRgb: [85, 85, 68] }, after = { meanLum: 232, dominant: 0.8, dominantRgb: [238, 238, 204] };
  j({ renderer: 'webgl2', before, after, dropped: [] });
  assert.throws(() => j({ renderer: 'webgl2', before, after: before, dropped: [] }), /did not open/);
  assert.throws(() => j({ renderer: 'webgl2', before, after: { meanLum: 3, dominant: 0.99, dominantRgb: [0, 0, 0] }, dropped: [] }), /parchment/);
  assert.throws(() => j({ renderer: 'webgl2', before, after, dropped: ['Compressed osg::Image not a power of two'] }), /texture/);
});
