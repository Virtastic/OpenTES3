// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3780: over a region's border, back and over again within one change of weather ended under the neighbour's sky, and the holder of
// the region told it to everybody there. The engine's own functions are cut out of weather.cpp and run on the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const WEATHER = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp');
const opts = existsSync(WEATHER) ? {} : { skip: 'openmw/ is not part of the server image' };

/** A method of WeatherManager, whole, as weather.cpp has it. */
function method(src: string, name: string): string {
  const m = new RegExp(`^ {4}inline [^\\n]*WeatherManager::${name}\\([\\s\\S]*?^ {4}\\}$`, 'm').exec(src);
  assert.ok(m, `weather.cpp has WeatherManager::${name}`);
  return m[0];
}

/** Each line: weathers asked for ("w"), seconds that pass ("t"); the answer is current, next, queued at its end. null without a compiler. */
function run(cases: string[]): string[] | null {
  const src = readFileSync(WEATHER, 'utf8'), dir = tmpDir('omw-skyborder-'), file = join(dir, 'f.cpp'), exe = join(dir, 'f');
  const invalid = /static const int invalidWeatherID = (-?\d+);|constexpr int invalidWeatherID = (-?\d+);/.exec(src);
  writeFileSync(file, `#include <cassert>
#include <cstdio>
#include <iostream>
#include <sstream>
#include <string>
#include <vector>
constexpr int invalidWeatherID = ${invalid ? invalid[1] ?? invalid[2] : -1};
struct Weather { float mDelta; float transitionDelta() const { return mDelta; } };
struct WeatherManager {
  std::vector<Weather> mWeatherSettings = std::vector<Weather>(10, Weather{ 0.015f }); // 67 seconds, as most in Morrowind.ini
  int mCurrentWeather = 0, mNextWeather = invalidWeatherID, mQueuedWeather = invalidWeatherID;
  float mTransitionFactor = 0.f; bool mFastForward = false;
  void addWeatherTransition(const int weatherID); void updateWeatherTransitions(const float elapsedRealSeconds); bool inTransition() const;
};
${['addWeatherTransition', 'updateWeatherTransitions', 'inTransition'].map((n) => method(src, n)).join('\n')}
int main(){ std::string line; while(std::getline(std::cin,line)){ WeatherManager m; std::istringstream in(line); char k; float v;
  while(in>>k>>v){ if(k=='w') m.addWeatherTransition((int)v); else if(k=='f'){ m.mFastForward=true; m.updateWeatherTransitions(v); } else for(float s=0;s<v;s+=0.1f) m.updateWeatherTransitions(0.1f); }
  std::printf("%d %d %d\\n",m.mCurrentWeather,m.mNextWeather,m.mQueuedWeather); } }
`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-o', exe, file], { encoding: 'utf8' });
  if (cc.error) return null;
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  return spawnSync(exe, [], { input: `${cases.join('\n')}\n`, encoding: 'utf8' }).stdout.trim().split('\n');
}

// One stands in Y (0). X has 6, a third region 3.
const CASES: [string, string, string][] = [
  ['w6 t5 w0 t5 w6 t300', '6 -1 -1', 'over the border, back and over again: the sky of where one is'],
  ['w6 t5 w0 t5 w6', '0 6 -1', '... and nothing waits behind it'],
  ['w6 t5 w0 t5 w6 t5 w0 t300', '0 -1 -1', 'and back once more: home again'],
  ['w6 t5 w0 t300', '0 -1 -1', 'over and back: home, after the change that had begun'],
  ['w6 t5 w3 t300', '3 -1 -1', 'on into a third region'],
  ['w6 t5 w3 t5 w0 t300', '0 -1 -1', 'the last one asked for, whoever was queued'],
  ['w6 t300', '6 -1 -1', 'over once'],
  ['w0 t10', '0 -1 -1', 'the weather there is: nothing'],
  ['w6 t5 w6 t300', '6 -1 -1', 'the same said twice'],
  ['w6 t5 w0 t5 w6 f0', '6 -1 -1', 'a rest in the middle ends on it too'],
];

test('the last weather asked for is the one that stays', opts, (t) => {
  const out = run(CASES.map((c) => c[0].replace(/([a-z])/g, '$1 ')));
  if (!out) return t.skip('no host C++ compiler');
  assert.equal(out.length, CASES.length);
  CASES.forEach(([way, want, what], i) => assert.equal(out[i], want, `${what} (${way})`));
});
