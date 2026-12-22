// OT3-1065 look switches in play/index.html: ?expfog=1, ?lightquad=A|B, ?nightlift=1 exist, are pushed on
// both openmw.cfg load paths, and add nothing without their query (the shipped look is unchanged).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const page = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'play', 'index.html');
const have = existsSync(page);
const src = have ? readFileSync(page, 'utf8') : '';

function lookLines(): (search: string) => string[] {
  const m = /function omwLookCfgLines\(search\)\{[\s\S]*?\n\}\n/.exec(src);
  assert.ok(m, 'omwLookCfgLines is defined');
  return new Function(m![0] + '; return omwLookCfgLines;')() as (s: string) => string[];
}

test('look switches add no cfg line by default', { skip: !have }, () => {
  const f = lookLines();
  assert.deepEqual(f(''), []);
  assert.deepEqual(f('?mp=1&noshadow=1'), []);
  assert.deepEqual(f('?lightquad=C'), []);
});

test('?lightquad=A|B and ?nightlift=1 push the fallback overrides', { skip: !have }, () => {
  const f = lookLines();
  assert.ok(f('?lightquad=A').includes('fallback=LightAttenuation_QuadraticValue,3.0'));
  // r5-51: the bulb term, so a = 1/(1 + k (d/r)^2) never exceeds 1 at the lamp.
  for (const v of ['A', 'B']) {
    assert.ok(f('?lightquad=' + v).includes('fallback=LightAttenuation_UseConstant,1'), v);
    assert.ok(f('?lightquad=' + v).includes('fallback=LightAttenuation_ConstantValue,1.0'), v);
  }
  assert.ok(!f('?lightquad=A').includes('fallback=LightAttenuation_QuadraticValue,16.0'));
  assert.ok(f('?x=1&lightquad=B').includes('fallback=LightAttenuation_UseQuadratic,1'));
  assert.ok(f('?lightquad=B').includes('fallback=LightAttenuation_QuadraticValue,8.0'));
  assert.equal(f('?nightlift=1').length, 2);
});

test('both openmw.cfg writers push the look lines before writing', { skip: !have }, () => {
  const n = src.match(/omwLookCfgLines\(location\.search\)\.forEach\(function\(l\)\{ cfg\.push\(l\); \}\);[^\n]*\n[^\n]*__omwSpFinishCfg[^\n]*\n\s*FS\.writeFile\('\/openmw\.cfg'/g) || [];
  assert.equal(n.length, 2);
});

test('?expfog=1 writes exponential fog only when asked', { skip: !have }, () => {
  srcMatch(src, /\(\/\[\?&\]expfog=1\\b\/\.test\(location\.search\) \? 'exponential fog = true\\n' : ''\)/);
  srcNoMatch(src, /'exponential fog = false/);
});
