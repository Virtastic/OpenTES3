// OT3-1166: emscripten's alListenerfv walks every source on every call; OpenALOutput::updateListener
// made three a frame. The throttle (mwsound/listenerthrottle.hpp) sends a value only when it moved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const cpp = join(root, 'openmw', 'apps', 'openmw', 'mwsound', 'openaloutput.cpp');
const hostTest = join(root, 'wasm-build', 'listenerthrottle-hosttest', 'test.cpp');
const engine = existsSync(cpp) ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = existsSync(cpp) && hasGxx ? {} : { skip: existsSync(cpp) ? 'no host g++' : 'openmw/ is not part of the server image' };

test('OT3-1166: the host test of the listener throttle passes', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'lthrottle-'));
  try {
    const exe = join(dir, 't');
    execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(root, 'openmw'), hostTest, '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
    const out = String(run.stdout ?? '');
    assert.equal(run.status, 0, out.slice(-1500));
    srcMatch(out, /0 failure\(s\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-1166: updateListener sends no alListenerfv unthrottled', engine, () => {
  const src = readFileSync(cpp, 'utf8');
  const at = src.indexOf('void OpenALOutput::updateListener(');
  const body = src.slice(at, src.indexOf('mListenerEnv = env;', at));
  for (const [al, th] of [['AL_POSITION', 'mSentPos'], ['AL_VELOCITY', 'mSentVel'], ['AL_ORIENTATION', 'mSentDir']]) {
    srcMatch(body, new RegExp(`if \\(${th}\\.changed\\([^;]*\\)\\)\\s*alListenerfv\\(${al}`), `${al} is behind ${th}`);
  }
  assert.equal((body.match(/alListenerfv\(/g) ?? []).length, 3);
});
