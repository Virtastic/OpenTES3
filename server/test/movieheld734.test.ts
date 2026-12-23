// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 734: a script plays a movie and sets its stage in one frame (AzuraEnd: the end of the main quest;
// MoonAndStar; the werewolf dreams; Hircine's last gate). The frames stop until the movie ends, so what that one
// frame had already sent stood alone if the tab was closed during it: "done", without the journal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';

const at = (p: string) => new URL(`../../openmw/apps/openmw/${p}`, import.meta.url);
const skip = existsSync(at('mwmp/netmanager.cpp')) ? false : 'openmw/ is not part of the server image';

test('734: nothing leaves the page while a movie is up', { skip }, () => {
  const net = readFileSync(at('mwmp/netmanager.cpp'), 'utf8');
  const flush = net.slice(net.indexOf('void NetManager::flushOutbound()'));
  srcMatch(flush, /if \(!mOutbound\.empty\(\) && movieUp\(\)\)\s*return;[\s\S]*while \(!mOutbound\.empty\(\)\)/);
  srcMatch(net, /bool movieUp\(\)\s*\{\s*#ifdef __EMSCRIPTEN__\s*return EM_ASM_INT\(\{ return Module\.__omwVideo === 1 \? 1 : 0; \}\) != 0;\s*#else\s*return false;/);
});

test('734: the engine says so from the movie\'s first moment to its last, and runs no Lua in between', { skip }, () => {
  const wm = readFileSync(at('mwgui/windowmanagerimp.cpp'), 'utf8');
  const play = wm.slice(wm.indexOf('void WindowManager::playVideo('), wm.indexOf('void WindowManager::updateVideoPlayback('));
  srcMatch(play, /mVideoPlaying = true;[\s\S]*Module\.__omwVideo = 1;/);
  const tick = wm.slice(wm.indexOf('void WindowManager::updateVideoPlayback('), wm.indexOf('void WindowManager::sizeVideo('));
  srcMatch(tick, /mVideoPlaying = false;\s*EM_ASM\(\{ Module\.__omwVideo = 0; \}\);/);
  const engine = readFileSync(at('engine.cpp'), 'utf8');
  const frame = engine.slice(engine.indexOf('bool OMW::Engine::frame('), engine.indexOf('mLuaManager->synchronizedUpdate()'));
  srcMatch(frame, /isPlayingVideo\(\)\)\s*\{\s*mGuiWindowManager->updateVideoPlayback\(frametime\);[\s\S]*?return true;/);
  assert.ok(frame.indexOf('isPlayingVideo()') < frame.indexOf('mInputManager->update('), 'before anything else of the frame');
});

test('1306: a script\'s movie is said at once, ahead of the frames held for it; nothing else says it', { skip }, () => {
  const net = readFileSync(at('mwmp/netmanager.cpp'), 'utf8');
  const say = net.slice(net.indexOf('void NetManager::movieStarted('), net.indexOf('void NetManager::flushOutbound()'));
  srcMatch(say, /if \(!mSocket\.isOpen\(\) \|\| !movieUp\(\)\)\s*return;/);
  srcMatch(say, /"\{\\"t\\":\\"MovieStart\\",\\"video\\":\\""[\s\S]*mSocket\.sendText\(json\)/);
  assert.ok(!say.includes('mOutbound'), 'the held queue would keep it until the movie is over');
  const op = readFileSync(at('mwscript/miscextensions.cpp'), 'utf8');
  srcMatch(op.slice(op.indexOf('class OpPlayBink')), /playVideo\(name, allowSkipping\);\s*MWMP::NetManager::instance\(\)\.movieStarted\(name\);/);
  for (const f of ['engine.cpp', 'mwworld/worldimp.cpp', 'mwgui/mainmenu.cpp', 'mwgui/windowmanagerimp.cpp']) { // the logos, the intro, the credits
    assert.ok(!readFileSync(at(f), 'utf8').includes('movieStarted'), f);
  }
});

test('2106: the movie has the keys on every tick, before the input is read: Escape ends a movie a quest started', { skip }, () => {
  const wm = readFileSync(at('mwgui/windowmanagerimp.cpp'), 'utf8');
  const tick = wm.slice(wm.indexOf('void WindowManager::updateVideoPlayback('), wm.indexOf('void WindowManager::sizeVideo('));
  srcMatch(tick, /if \(MyGUI::InputManager::getInstance\(\)\.getKeyFocusWidget\(\) != mVideoWidget\)\s*setKeyFocusWidget\(mVideoWidget\);\s*MWBase::Environment::get\(\)\.getInputManager\(\)->update\(dt, true, false\);/);
});

test('2107: a movie starts when the frame that asked for it is done: nothing of that frame runs over it', { skip }, () => {
  const wm = readFileSync(at('mwgui/windowmanagerimp.cpp'), 'utf8');
  const ask = wm.slice(wm.indexOf('void WindowManager::playVideo('), wm.indexOf('void WindowManager::startWaitingVideo()'));
  assert.ok(ask.length > 100 && ask.length < 3_000, 'the asking and the starting are two functions');
  srcMatch(ask, /#ifdef __EMSCRIPTEN__[\s\S]*mVideoWaiting = WaitingVideo\{/);
  for (const early of ['enableScene(', 'pauseSounds(', 'setKeyFocusWidget(', 'mVideoWidget->playVideo(']) assert.ok(!ask.includes(early), `${early} must wait for the end of the frame`);
  const start = wm.slice(wm.indexOf('void WindowManager::startWaitingVideo()'), wm.indexOf('void WindowManager::updateVideoPlayback('));
  srcMatch(start, /if \(!mVideoWaiting\)\s*return;[\s\S]*mVideoWaiting\.reset\(\);[\s\S]*mVideoWidget->playVideo\([\s\S]*enableScene\(false\);[\s\S]*pauseSounds\(/);
  const tick = wm.slice(wm.indexOf('void WindowManager::updateVideoPlayback('), wm.indexOf('void WindowManager::sizeVideo('));
  assert.ok(tick.indexOf('startWaitingVideo();') > 0 && tick.indexOf('startWaitingVideo();') < tick.indexOf('mVideoWidget->update()'), 'a movie asked for outside a frame starts on its first tick');
  const engine = readFileSync(at('engine.cpp'), 'utf8');
  const frame = engine.slice(engine.indexOf('bool OMW::Engine::frame('));
  const from = frame.indexOf('mGuiWindowManager->startWaitingVideo();');
  assert.ok(from > frame.indexOf('mGuiWindowManager->update(frametime);') && from > frame.indexOf('"Error in frame: "'), 'after the frame\'s work, also when it failed');
  assert.ok(from < frame.indexOf('mStereoManager->updateSettings('), 'before anything is drawn');
});

test('2109: the game\'s clock stands still while a movie is up', { skip }, () => {
  const engine = readFileSync(at('engine.cpp'), 'utf8');
  const tick = engine.slice(engine.indexOf('static void tick(void* arg)'), engine.indexOf('auto* loop = new EmscriptenLoop'));
  srcMatch(tick, /const bool movie = self->mGuiWindowManager != nullptr && self->mGuiWindowManager->isPlayingVideo\(\);\s*if \(!self->frame\(/, 'asked before the frame: its last tick is the movie\'s too');
  srcMatch(tick, /if \(!timeManager\.isPaused\(\) && !movie\)\s*\{\s*timeManager\.setSimulationTime\(/);
});
