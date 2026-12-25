// OT3-1065 pass 273 (webgpu-float32-filterable.md): the WebGPU bridge lets a 32-bit float colour
// target bind as a filterable Float texture even when the adapter lacks `float32-filterable`
// (most iGPUs, Safari). Nothing shipped asks for one today: every post-processing render target is
// 16f or 8-bit. This keeps it that way: no shipped .omwfx may declare an r32f/rg32f/rgb32f/rgba32f
// target. Raising one to 32f first needs the sampleTypeAccepts guard (draft f32filt.diff).
import { test } from 'node:test';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { srcNoMatch } from './srcassert';

const ROOT = process.env.OMWFX_ROOT ?? join(process.cwd(), '..');
const DIRS = ['openmw/files', 'wasm-build', 'fsroot/resources'].map((d) => join(ROOT, d));
export const FLOAT32_FORMAT = /\b(?:internal_format|source_format)\s*=\s*(?:r|rg|rgb|rgba)32f\b/i;

function walk(dir: string, out: string[]): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name.startsWith('build')) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (name.endsWith('.omwfx')) out.push(p);
  }
  return out;
}

const present = DIRS.filter((d) => existsSync(d));
test('no shipped .omwfx declares a 32-bit float render target', { skip: present.length === 0 && 'no shader dirs in this tree' }, () => {
  const files = present.flatMap((d) => walk(d, []));
  for (const f of files) {
    const src = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    srcNoMatch(src, FLOAT32_FORMAT, `${relative(ROOT, f)} declares a 32f target: WebGPU adapters without float32-filterable cannot sample it (webgpu-float32-filterable.md)`);
  }
});
