// OT3-1192 (O3) / OT3-1133: shaders/ssao.omwfx, the depth-only half-resolution ambient occlusion
// pass, off by default behind the page's ?ssao=1. The look half is s990's OT3-1192 ticket
// (lookab.test.ts); this is the shader's contract, which a browser would only show as a black frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const A = join(ROOT, 'openmw', 'files', 'data', 'shaders', 'ssao.omwfx');
const B = join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders', 'ssao.omwfx');
const opts = { skip: existsSync(A) ? false : 'no openmw/ tree (the peer image build)' };

test('ssao.omwfx: shipped twice, byte-identical, and baked into openmw.data', opts, () => {
  assert.equal(readFileSync(B, 'utf8'), readFileSync(A, 'utf8'));
  assert.match(readFileSync(join(ROOT, 'openmw', 'files', 'data', 'CMakeLists.txt'), 'utf8'), /^\s+shaders\/ssao\.omwfx$/m);
});

test('ssao.omwfx: the passes, the half-resolution r16f targets, and a strength that follows the hidden sun', opts, () => {
  const s = readFileSync(A, 'utf8');
  assert.match(s, /passes = ao, blurh, blurv, final;/);
  for (const rt of ['RT_AO', 'RT_AOBlur']) {
    const m = new RegExp(`render_target ${rt} \\{([^}]+)\\}`).exec(s);
    assert.ok(m, rt);
    assert.match(m![1]!, /width_ratio = 0\.5;/);
    assert.match(m![1]!, /internal_format = r16f;/);
    assert.match(m![1]!, /source_format = red;/); // omwfx has no r8 and an unsized red is not a WebGL2 render format
  }
  // The overcast boost: base strength in interiors and under a sun, up to uOvercast x when the sun is hidden by day.
  assert.match(s, /omw\.isInterior \? 0\.0 : \(1\.0 - clamp\(omw\.sunVis/);
  assert.match(s, /mix\(1\.0, uOvercast, hidden\)/);
  assert.match(s, /smoothstep\(5\.0, 7\.0, h\)/); // night is not "hidden sun"
  // The sky is left alone, and no pass returns early before its texture reads (WGSL uniform control flow).
  assert.match(s, /dist > omw\.far \* 0\.999/);
  assert.doesNotMatch(s.replace(/\/\/.*$/gm, ''), /\breturn;|\bcontinue;|\bdiscard\b/);
  // The vertex stage the passes share has no depth sampler: the depth helpers are fragment-only.
  const shared = /shared \{([\s\S]*?)\n\}\n/.exec(s)![1]!;
  assert.doesNotMatch(shared, /omw_Get|omw_Texture/);
});
