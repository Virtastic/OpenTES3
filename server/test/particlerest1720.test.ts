// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1720: fires, smoke and candles no camera sees are stepped five times a second (openmw/components/nifosg/particlerest.hpp).
// Compiled with g++ and played with a small particle system that lives by osgParticle's rules (born at the emitter, aged by the
// updater, dead at the first update past its lifetime, a limited number): somebody who turns round finds as many particles, as old
// and as far on their way, as if they had looked at the fire all the time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = join(import.meta.dirname, '..', '..');
const NIF = join(ROOT, 'openmw', 'components', 'nifosg');
const engine = { skip: !existsSync(join(NIF, 'nifloader.cpp')) ? 'openmw/ is not part of the server image' : false };
const host = { skip: engine.skip || (spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false) };

const MAIN = `#include "particlerest.hpp"
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <vector>
using NifOsg::ParticleRest;
static unsigned seed = 1;
static double rnd() { seed = seed * 1664525u + 1013904223u; return (seed >> 8) / 16777216.0; }
struct P { double age, life, way; };
struct Fire {
  double rate, life, vary; int quota;
  std::vector<P> ps; double carry = 0; int steps = 0; ParticleRest rest;
  void step(double dt) {
    ++steps;
    double v = dt * rate; int n = (int)v; carry += v - n; if (carry > 1) { ++n; --carry; } // ConstantRateCounter
    const bool lng = rest.isLongStep();
    if (lng) std::erase_if(ps, [&](const P& p) { return ParticleRest::isOver(p.age, p.life, dt); });
    for (int i = 0; i < n && (int)ps.size() < quota; ++i) {
      const double l = life + vary * rnd();
      const double back = lng ? ParticleRest::newbornAge(i, n, rnd(), dt) - dt : 0;
      ps.push_back({ back, l, back * 60 });
    }
    std::erase_if(ps, [&](P& p) { const bool dead = p.age / p.life > 1; p.age += dt; p.way += 60 * dt; return dead; });
  }
};
int main(int argc, char** argv) {
  const double fps = std::atof(argv[1]), rate = std::atof(argv[2]), life = std::atof(argv[3]), vary = std::atof(argv[4]);
  const int quota = std::atoi(argv[5]), runs = 400;
  for (int rests = 0; rests < 2; ++rests) {
    double count = 0, age = 0, way = 0, young = 0; int steps = 0;
    for (int r = 0; r < runs; ++r) {
      Fire f { rate, life, vary, quota };
      const double away = 5 + 3 + rnd(); // seen for five seconds, then not for three to four
      double last = 0; unsigned frame = 0; int seen = 0;
      for (double t = 1 / fps; seen < 2; t += 1 / fps) {
        const bool visible = t < 5 || t > away; ++frame;
        if (rests == 0 || f.rest.run(frame, t)) {
          const int before = f.steps; f.step(t - last); last = t;
          if (visible || t < 5) f.steps = before;
        }
        if (rests) f.rest.look(frame, visible);
        if (t > away) ++seen; // the second picture: the first may be a fifth of a second old, the second must be right
      }
      count += f.ps.size(); steps += f.steps;
      double a = 0, w = 0, y = 0; for (const P& p : f.ps) { a += p.age; w += p.way; y += p.age < life / 4; }
      age += a; way += w; young += y;
    }
    std::printf("%.3f %.4f %.3f %.4f %.2f\\n", count / runs, age / count, way / count, young / count, (double)steps / runs / 3.5);
  }
}
`;
const RULES = `#include "particlerest.hpp"
#include <cstdio>
using NifOsg::ParticleRest;
int main() {
  auto say = [](const char* what, bool v) { std::printf("%s=%d\\n", what, v); };
  { ParticleRest r; say("neverLooked", r.run(1, 0.0) && r.run(2, 0.01) && r.run(3, 0.02)); }
  { ParticleRest r; r.run(1, 1.0); r.look(1, false);
    say("rests", !r.run(2, 1.016)); say("sameForAll", !r.run(2, 1.016)); r.look(2, false);
    say("stepsAfterAFifth", (r.run(3, 1.3))); say("long", r.isLongStep()); say("notAged", !r.isAged()); r.setAged(); say("aged", r.isAged()); r.look(3, false);
    say("restsAgain", !r.run(4, 1.32) && !r.isLongStep()); say("agedIsOfTheFrame", !r.isAged());
    // two cameras: the first does not see it, the second does
    r.look(4, false); r.look(4, true); r.look(4, false);
    say("seenByOne", r.run(5, 1.34)); say("catchesUp", r.isLongStep()); r.look(5, true);
    say("thenAsEver", r.run(6, 1.36) && !r.isLongStep()); r.look(6, false);
    say("restsWhenLost", !r.run(7, 1.38)); r.look(7, false);
    // the cell was not drawn for a minute: runs, and the wait is not taken for a rest
    say("afterAWait", r.run(4000, 61.0) && !r.isLongStep()); }
  { ParticleRest r; r.run(1, 50.0); r.look(1, false); say("clockSetBack", r.run(2, 3.0) && !r.isLongStep()); }
  { ParticleRest r; r.run(1, 5.0); r.look(1, false); bool any = false; for (int f = 2; f < 500; ++f) { any |= r.run(f, 5.0); r.look(f, false); } say("paused", !any); }
  for (const char* m : { "meshes/l/light_torch10.nif", "meshes/x/ex_volcano_steam.nif", "meshes/e/magic_target_fire.nif", "meshes/blood.nif", "meshes/base_anim.nif" })
    say(m, ParticleRest::mayRest(m));
}
`;

function build(dir: string, name: string, src: string): string {
  writeFileSync(join(dir, `${name}.cpp`), src);
  const r = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-Werror', '-I', NIF, join(dir, `${name}.cpp`), '-o', join(dir, name)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr.slice(0, 800));
  return join(dir, name);
}

test('when it rests: after a look that found nobody, the same for all of a frame, never when nothing is known', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'rest-'));
  try {
    const out = spawnSync(build(dir, 'rules', RULES), [], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split('='));
    const no = new Set(['meshes/e/magic_target_fire.nif', 'meshes/blood.nif']);
    assert.equal(out.length, 21);
    for (const [what, v] of out) assert.equal(v, no.has(what!) ? '0' : '1', what);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('turning round: the fire is the one that burned all the time, for a quarter of the steps or fewer', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'rest-'));
  try {
    const bin = build(dir, 'fire', MAIN);
    // births a second, lifetime, its variation, the most at a time: a candle, a fire at its limit, a smoke, a spark
    for (const [name, rate, life, vary, quota] of [['candle', 15, 0.67, 0.1, 40], ['fire', 40, 1, 0, 40], ['smoke', 8, 5, 2, 60], ['spark', 30, 0.3, 0.1, 20]] as const)
      for (const fps of [60, 20]) {
        const [ever, rested] = spawnSync(bin, [fps, rate, life, vary, quota].map(String), { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number)) as [number[], number[]];
        const at = `${name} at ${fps}: ${rested} | ${ever}`;
        const near = (i: number, share: number) => assert.ok(Math.abs(rested[i]! / ever[i]! - 1) <= share, at);
        // At few pictures a second a particle that was looked at lives up to a picture longer than its time; one that was not does not.
        const slow = fps === 20;
        near(0, slow ? 0.2 : 0.1);  // how many
        near(1, slow ? 0.3 : 0.15); // how old
        near(2, slow ? 0.3 : 0.15); // how far from the wick
        assert.ok(Math.abs(rested[3]! - ever[3]!) <= (slow ? 0.12 : 0.07), `${at}: the share of young ones, no clump and no gap at the wick`);
        assert.ok(rested[4]! <= 5.5 && ever[4]! >= fps * 0.8, `${at}: steps a second`);
      }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the engine asks for the emitter, the modifiers and the updater alike, and the address turns it off', engine, () => {
  const src = readFileSync(join(NIF, 'nifloader.cpp'), 'utf8');
  assert.equal(src.split('addCullCallback(new RestUnseenParticles)').length - 1, 2);
  assert.match(src, /if \(child == updater\.get\(\) \|\| \(program && program->getParticleSystem\(\) == partsys\.get\(\)\)\)\s+child->addCullCallback/);
  assert.match(src, /mWebRestUnseenParticles && ParticleRest::mayRest\(mFilename\.value\(\)\)/);
  assert.match(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /\nweb rest unseen particles = true\n/);
  const page = join(ROOT, 'play', 'index.html');
  if (existsSync(page)) assert.ok(readFileSync(page, 'utf8').includes("(/[?&]restparticles=0(?:&|$)/.test(location.search) ? 'web rest unseen particles = false\\n' : '')"));
});
