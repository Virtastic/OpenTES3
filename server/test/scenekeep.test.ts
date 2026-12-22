// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1321: a WebGPU draw kept from the frame before is refused for what it names and for nothing else, and the
// picture is the one of drawing everything in full. The real scene (wgpu_scene.cpp) built for the host
// (tools/scene-keep), against stubs that hash what each draw binds. Needs g++ and emdawnwebgpu's webgpu.h
// (OMW_WEBGPU_INCLUDE); skips without them. Counts only, no times.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const TOOL = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu', 'tools', 'scene-keep');
const INC = process.env.OMW_WEBGPU_INCLUDE || join(homedir(), 'opentes3-work', 'syn-inc', 'webgpu-include');
const skip = !existsSync(join(TOOL, 'build.sh')) ? 'wasm-build/ is not part of the server image'
  : !existsSync(join(INC, 'webgpu', 'webgpu.h')) ? 'no webgpu.h (OMW_WEBGPU_INCLUDE)'
    : spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false;

type Frame = { what: string; kept: number; draws: number; picture: string };
function run(dir: string, mode: string, story: string[] = []): Frame[] {
  const out = execFileSync('./scene_keep', [mode, 'wgsl', ...story], { cwd: dir, encoding: 'utf8' });
  return [...out.matchAll(/^frame \d+ (\S+) kept=(\d+)\/(\d+) picture=(\w+)$/gm)]
    .map((m) => ({ what: m[1]!, kept: Number(m[2]), draws: Number(m[3]), picture: m[4]! }));
}

test('finding 1321: a mesh or texture streamed in or out refuses no draw that does not name it', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'omw-scenekeep-'));
  try {
    execFileSync('bash', [join(TOOL, 'build.sh'), INC, dir], { stdio: 'pipe' });
    const full = run(dir, 'full'), epochs = run(dir, 'epochs');
    assert.equal(full.length, 14);
    const pictures = (f: Frame[]) => f.map((x) => x.picture).join(' ');
    assert.equal(pictures(epochs), pictures(full), '?wgkeepnames=0 as well');
    // the hash sees what is swapped, or the two lines above say nothing
    assert.equal(new Set(full.map((x) => x.picture)).size, 4);
    const at = (f: Frame[], what: string) => f.find((x) => x.what === what)!;
    const came = ['another-mesh-and-its-texture-come', 'that-mesh-is-freed', 'its-texture-is-freed'];
    for (const what of came) assert.equal(at(epochs, what).kept, 0, `${what}, as it was`);
    // The draws that name nothing that moved: all that were there before; without the ten that show the texture;
    // without the mesh; none.
    const may = (f: Frame): number => f.what === 'a-shown-texture-is-replaced' ? 110 : f.what === 'a-shown-mesh-is-replaced' ? 119
      : f.what === 'the-samplers-change' ? 0 : came.includes(f.what) ? 120 : f.draws;
    // Two addresses may share one of the 4096 buckets (wg_moved.hpp), and a draw is then done in full for nothing: 26 of
    // 200 runs, with the addresses the system gave out. So: never the wrong picture, never one kept too many, and in one of
    // a few runs exactly these.
    let best = '';
    for (let i = 0; i < 10 && best !== 'exact'; i++) {
      const names = run(dir, 'names');
      assert.equal(pictures(names), pictures(full), 'the picture of drawing everything in full');
      const later = names.slice(names.findIndex((x) => x.what === 'still') + 1);
      for (const f of later) assert.ok(f.kept <= may(f), `${f.what}: kept ${f.kept}, of ${may(f)} that may be`);
      const short = later.filter((f) => f.kept < may(f));
      best = short.length ? short.map((f) => `${f.what} ${f.kept} of ${may(f)}`).join(', ') : 'exact';
    }
    assert.equal(best, 'exact');
    second(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// What else can change under a kept draw, with the pass batched, the arenas and the fast bind on as in the game. The tool
// itself ends the run when a released bind group is bound or a destroyed texture or buffer is submitted.
function second(dir: string): void {
  const full = run(dir, 'full', ['more']), at = (f: Frame[], what: string) => f.filter((x) => x.what === what);
  assert.equal(full.length, 32);
  assert.equal(new Set(full.map((x) => x.picture)).size, 10, 'the pictures tell the events apart');
  for (const mode of ['epochs', 'names']) {
    const got = run(dir, mode, ['more']);
    for (const [i, f] of full.entries())
      assert.equal(got[i]!.picture, f.picture, `${mode}, frame ${i + 1}: ${f.what}: the picture of drawing everything in full`);
    // and it is kept draws that made them: a value moved in place, both grown arenas, the ghost's second and third frame
    for (const f of [...at(got, 'a-value-moves'), ...at(got, 'depth-first-then-colour').slice(1)]) assert.equal(f.kept, f.draws, `${mode}: ${f.what}`);
    assert.equal(at(got, 'the-arenas-grow')[0]!.kept, 120);
    assert.equal(at(got, 'drawn-into-a-second-target')[0]!.kept, 0, 'another target is another draw');
    assert.equal(at(got, 'the-late-ones-are-ready')[0]!.kept, 116, 'what waited for its pipeline was not kept without it');
    assert.equal(got[31]!.kept, 120);
  }
}

test('finding 1321: whatever moves an epoch says what moved, or a kept draw is stale', { skip }, () => {
  const src = readFileSync(join(TOOL, '..', '..', 'wgpu_scene.cpp'), 'utf8').split('\n');
  const bare = src.flatMap((l, i) => /\+\+(I\.|mImpl->)?(recordEpoch|bindGroupEpoch|texGen)\b/.test(l)
    && !src.slice(i - 2, i + 3).some((x) => /\bmoved\.(one|all)\(/.test(x)) ? [l.trim()] : []);
  // releaseTex alone: its caller has put the views on the list purgeReleasedViews goes by, which names the groups.
  assert.equal(bare.length, 1, bare.join('\n'));
  assert.match(bare[0]!, /purgeReleasedViews/);
  const calls = src.filter((l) => /\breleaseTex\(/.test(l) && !/void releaseTex\(/.test(l));
  assert.equal(calls.length, 1, 'only releaseTexKeepingBindGroups may call it');
});
