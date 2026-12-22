// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-907: s653's scene must HAVE a shared witness. The scenario strikes a peaceful Seyda Neen
// townsperson and asserts no untagged guard reports it; that proves nothing unless a guard stands
// within fAlarmRadius (2000) of the crime. With Darvame Hleran as the victim no guard is placed
// within 2830 u of her, so the scene waited up to 300 s for a guard to stray and failed the
// f8a771dc sweep's first try at 3093 u. Now the victim (Eldafire) is placed 478 u from a guard,
// and since guards and townsfolk alike Wander 2000 u, a scene with no guard in reach after 30 s
// fetches the victim beside the probe's guard (witnessScene, _phase.mjs) -- tested here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { readRecords, zstr } from '../tools/esm-reader.mjs';

const SCEN = fileURLToPath(new URL('../../wasm-build/mp-scenarios', import.meta.url));
const S653 = join(SCEN, 's653-forked-crime-no-shared-witness.mjs');
const skipScen = existsSync(S653) ? false : 'wasm-build/ is not in this build context';
const mw = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))]
  .find((d): d is string => !!d && existsSync(join(d, 'Morrowind.esm')));

const ALARM_RADIUS = 2000;
const GUARD = 'imperial guard';

const victimOf = (): string => {
  const m = /^const VICTIM = '([^']+)'/m.exec(readFileSync(S653, 'utf8'));
  assert.ok(m, 's653 names its VICTIM');
  return m[1]!;
};

test('OT3-907: s653 strikes a PEACEFUL townsperson (a blow forks)', { skip: skipScen }, () => {
  const m = /export const PEACEFUL = (\[[^\]]*\])/.exec(readFileSync(join(SCEN, '_phase.mjs'), 'utf8'));
  assert.ok(m, '_phase.mjs exports PEACEFUL');
  assert.ok((JSON.parse(m[1]!.replace(/'/g, '"')) as string[]).includes(victimOf()));
});

type Ref = { id: string; pos: [number, number, number] };

/** The placed refs of exterior cell (cx, cy). */
function seyda(esm: string, cx: number, cy: number): { refs: Ref[] } {
  const refs: Ref[] = [];
  for (const r of readRecords(esm) as Iterable<{ type: string; subs: [string, Buffer][] }>) {
    const sub = (k: string) => r.subs.find(([n]) => n === k)?.[1];
    if (r.type !== 'CELL') continue;
    const data = sub('DATA')!;
    if (data.readUInt32LE(0) & 1 || data.readInt32LE(4) !== cx || data.readInt32LE(8) !== cy) continue;
    let cur: { id?: string; pos?: [number, number, number] } | null = null;
    for (const [k, v] of r.subs) {
      if (k === 'FRMR') cur = {};
      else if (k === 'NAME' && cur && !cur.id) cur.id = zstr(v).toLowerCase();
      else if (k === 'DATA' && cur?.id && !cur.pos) {
        cur.pos = [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)];
        refs.push(cur as Ref);
      }
    }
  }
  return { refs };
}

type P = { x: number; y: number; z?: number; dead?: boolean };
type Scene = { ok: boolean; toVictim: number; toMe: number; fetchTo: { x: number; y: number; z: number } | null };
const witnessScene = async () => (await import(pathToFileURL(join(SCEN, '_phase.mjs')).href)).witnessScene as
  (g: P | null | undefined, v: P | null | undefined, me: P | null, o?: { sight?: number; near?: number }) => Scene;

test('OT3-907: witnessScene: a guard within fAlarmRadius of the victim AND the striker is a witness', { skip: skipScen }, async () => {
  const ws = await witnessScene();
  const s = ws({ x: 0, y: 0, z: 0 }, { x: 1000, y: 0, z: 0 }, { x: 1090, y: 0, z: 0 });
  assert.equal(s.ok, true);
  assert.equal(s.fetchTo, null);
  assert.equal(Math.round(s.toMe), 1090);
  // 3D, as the engine measures: the old hill scene (her 574 u above the guards) counts its height.
  assert.equal(ws({ x: 0, y: 0, z: 0 }, { x: 1950, y: 0, z: 600 }, null).ok, false);
  // The victim is in reach but the striker stands too far off: no witness of the blow.
  assert.equal(ws({ x: 0, y: 0, z: 0 }, { x: 1900, y: 0, z: 0 }, { x: 2100, y: 0, z: 0 }).ok, false);
  // No guard, a dead guard, no victim: nothing to fetch to.
  for (const [g, v] of [[null, { x: 0, y: 0 }], [{ x: 0, y: 0, dead: true }, { x: 0, y: 0 }], [{ x: 0, y: 0 }, null]] as const) {
    const r = ws(g, v, null);
    assert.equal(r.ok, false);
    assert.equal(r.fetchTo, null);
  }
});

test('OT3-907: witnessScene: too far -> fetch the victim 150 u from the guard, on her side, at its height', { skip: skipScen }, async () => {
  const ws = await witnessScene();
  // f8a771dc's first try: the nearest guard 3093 u off.
  const s = ws({ x: -11213, y: -71256, z: 227 }, { x: -8604, y: -70205, z: 831 }, { x: -8514, y: -70205, z: 839 });
  assert.equal(s.ok, false);
  assert.ok(s.toVictim > 2000);
  assert.ok(s.fetchTo);
  const f = s.fetchTo!;
  assert.equal(Math.round(Math.hypot(f.x + 11213, f.y + 71256)), 150);
  assert.ok(f.x > -11213 && f.y > -71256, 'toward her');
  assert.equal(f.z, 227);
  // Where she lands, with A beside her, the guard is a witness.
  assert.equal(ws({ x: -11213, y: -71256, z: 227 }, f, { x: f.x + 90, y: f.y, z: f.z + 8 }).ok, true);
  // Standing on the guard: any direction, still 150 u off.
  const on = ws({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 5000 }, null);
  assert.deepEqual(on.fetchTo, { x: 150, y: 0, z: 0 });
});

test('OT3-907 Morrowind.esm: s653\'s victim is placed near a Seyda Neen imperial guard (Darvame Hleran: 2830 u)',
  { skip: skipScen || (mw ? false : 'no retail Morrowind.esm under play/mwdata') }, () => {
    const { refs } = seyda(join(mw!, 'Morrowind.esm'), -2, -9);
    const victim = victimOf();
    const v = refs.filter((r) => r.id === victim);
    assert.equal(v.length, 1, `${victim} is placed once in Seyda Neen`);
    const at = v[0]!.pos;
    const guards = refs.filter((r) => r.id === GUARD);
    assert.ok(guards.length > 0, 'Seyda Neen has imperial guards');
    const d = Math.min(...guards.map((g) => Math.hypot(g.pos[0] - at[0], g.pos[1] - at[1], g.pos[2] - at[2])));
    // Both wander (the fetch covers that); placed within half the radius, the fetch is the exception.
    assert.ok(d < ALARM_RADIUS / 2, `nearest ${GUARD} placed ${Math.round(d)} u from ${victim}`);
  });
