// OT3-918: GLSL ES 3.00 reserves words a desktop GLSL compiler accepts (sample, among others), so a
// shipped .omwfx that uses one as a name fails to compile on WebGL2. bloomlinear.omwfx named three
// locals `sample`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIRS = ['fsroot/resources/vfs/shaders', 'openmw/files/data/shaders'].map((d) => join(ROOT, d));
// GLSL ES 3.00 spec section 3.8: keywords reserved for future use that are plausible identifiers.
const RESERVED = ['sample', 'filter', 'input', 'output', 'common', 'partition', 'active', 'noinline', 'public', 'static', 'extern', 'external', 'interface', 'long', 'short', 'half', 'fixed', 'unsigned', 'superp', 'namespace', 'using', 'cast', 'sizeof', 'union', 'enum', 'typedef', 'template', 'this', 'resource', 'goto', 'inline', 'asm', 'class', 'volatile'];

test('no shipped .omwfx declares a GLSL ES 3.00 reserved word as a name (OT3-918)', { skip: DIRS.some((d) => existsSync(d)) ? false : 'no shader dirs' }, () => {
  const bad: string[] = [];
  for (const dir of DIRS.filter((d) => existsSync(d))) {
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.omwfx'))) {
      const src = readFileSync(join(dir, f), 'utf8');
      for (const w of RESERVED) {
        const decl = new RegExp(`\\b(?:float|int|bool|vec[234]|ivec[234]|mat[234])\\s+${w}\\b`);
        if (decl.test(src)) bad.push(`${f}: ${w}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});
