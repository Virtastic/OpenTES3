// OT3-918: GLSL ES 3.00 reserves words a desktop GLSL compiler accepts (sample, filter, input, ...),
// so a shipped shader that uses one as a name fails to compile on WebGL2. bloomlinear.omwfx named
// three locals `sample`. This scans every shader source the web build ships (the scene shaders the
// ShaderManager compiles and the post-processing .omwfx techniques, both the source tree and the
// fsroot copies baked into openmw.data) for any use of a reserved word outside comments and strings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIRS = ['openmw/files/shaders', 'openmw/files/data/shaders', 'fsroot/resources/shaders', 'fsroot/resources/vfs/shaders'].map((d) => join(ROOT, d));
const EXT = /\.(glsl|frag|vert|omwfx)$/;

// GLSL ES 3.00.6 section 3.8, "keywords reserved for future use", minus `attribute` and `varying`:
// those are ES 1.00 keywords the scene shaders still write and ShaderManager's GLES rewrite
// (adjustSourceForGLES) turns into in/out. Compute-only stages (.comp) are desktop-only and not scanned.
export const ES300_RESERVED = `coherent volatile restrict readonly writeonly resource atomic_uint noperspective patch sample
  subroutine common partition active asm class union enum typedef template this goto inline noinline public static
  extern external interface long short double half fixed unsigned superp input output hvec2 hvec3 hvec4 dvec2 dvec3
  dvec4 fvec2 fvec3 fvec4 sampler3DRect filter image1D image2D image3D imageCube iimage1D iimage2D iimage3D iimageCube
  uimage1D uimage2D uimage3D uimageCube image1DArray image2DArray iimage1DArray iimage2DArray uimage1DArray
  uimage2DArray imageBuffer iimageBuffer uimageBuffer sampler1D sampler1DShadow sampler1DArray sampler1DArrayShadow
  isampler1D isampler1DArray usampler1D usampler1DArray sampler2DRect sampler2DRectShadow isampler2DRect usampler2DRect
  samplerBuffer isamplerBuffer usamplerBuffer sampler2DMS isampler2DMS usampler2DMS sampler2DMSArray isampler2DMSArray
  usampler2DMSArray sizeof cast namespace using`.split(/\s+/).filter(Boolean);

// Uses that are not GLSL ES identifiers: the SSBO qualifier of the clustered-lighting bindings
// (lib/light/bindings.glsl, desktop GL 4.3 only: @lightingMethodClustered is never set on the web)
// and the .omwfx uniform property `static = ...` (technique syntax, not GLSL).
const ALLOWED: { word: string; after: RegExp; file: RegExp }[] = [
  { word: 'restrict', after: /^\s+buffer\b/, file: /lib\/light\/bindings\.glsl$/ },
  { word: 'static', after: /^\s*=/, file: /\.omwfx$/ },
];

export function reservedUses(name: string, text: string): string[] {
  // Blank comments and string literals but keep line breaks, so the line numbers stay right.
  const src = text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/"[^"\n]*"/g, '""');
  const out: string[] = [];
  src.split('\n').forEach((line, i) => {
    for (const w of ES300_RESERVED) {
      const re = new RegExp(`(?<![\\w.])${w}(?!\\w)`, 'g');
      for (let m; (m = re.exec(line)); ) {
        const after = line.slice(m.index + w.length);
        if (ALLOWED.some((a) => a.word === w && a.file.test(name) && a.after.test(after))) continue;
        out.push(`${name}:${i + 1}: ${w}`);
      }
    }
  });
  return out;
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : EXT.test(n) ? [p] : [];
  });
}

const present = DIRS.filter((d) => existsSync(d));

test('the reserved-word scan catches the pre-OT3-918 bloomlinear locals', () => {
  const old = 'void main()\n{\n    vec3 sample = omw_GetLastShader(omw_TexCoord).rgb; // a sample\n    sum += strength * sample;\n}\n';
  assert.deepEqual(reservedUses('bloomlinear.omwfx', old), ['bloomlinear.omwfx:3: sample', 'bloomlinear.omwfx:4: sample']);
  assert.deepEqual(reservedUses('x.frag', 'uniform sampler2D filter;\nvec3 f(vec3 input) { return input; }\n'),
    ['x.frag:1: filter', 'x.frag:2: input', 'x.frag:2: input']);
  // Comments, strings, longer identifiers and member access are not uses.
  assert.deepEqual(reservedUses('x.omwfx', '// sample\n/* input\n output */ vec3 ret_sample; x.sample; display_name = "sample";\nstatic = false;\n'), []);
});

test('no shipped shader uses a GLSL ES 3.00 reserved word as a name (OT3-918)', { skip: present.length ? false : 'no shader dirs' }, () => {
  const files = present.flatMap(walk);
  assert.ok(files.some((f) => f.endsWith('bloomlinear.omwfx')), 'bloomlinear.omwfx is scanned');
  const bad = files.flatMap((f) => reservedUses(relative(ROOT, f), readFileSync(f, 'utf8')));
  assert.equal(bad.length, 0, `reserved words used as names:\n${bad.slice(0, 40).join('\n')}`);
});
