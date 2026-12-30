// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2900: through a door, and the view was on the floor. The loading screen gives the mouse back to the
// browser, the load stands in one call, and what the mouse did meanwhile is delivered after it: SDL counted the free
// cursor's first position from where the engine had last "warped" it. A browser cannot warp a cursor, and the engine
// names the place in GUI units: on a canvas with more pixels than the page (a dense screen, 2x antialiasing) that is
// always further up and left, so the difference is always down and right.
// This compiles the real sdlinputwrapper.cpp against a small SDL (the mouse part of SDL 2.32.10's SDL_mouse.c and
// SDL_emscriptenevents.c) and plays the frames of a door.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(process.cwd(), '..');
const WRAPPER = join(ROOT, 'openmw', 'components', 'sdlutil', 'sdlinputwrapper.cpp');
const MANAGER = join(ROOT, 'openmw', 'apps', 'openmw', 'mwinput', 'mousemanager.cpp');
const skip = !existsSync(WRAPPER) ? 'openmw/ is not in this build context'
  : spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false;

const SDL = `#pragma once
#include <algorithm>
#include <cstdint>
#include <deque>
#include <string>
#define SDLCALL
#define SDL_VERSION_ATLEAST(a, b, c) 0
using Sint32 = int32_t; using Uint32 = uint32_t; using Uint16 = uint16_t; using Uint8 = uint8_t;
enum SDL_bool { SDL_FALSE, SDL_TRUE };
enum { SDL_QUIT = 0x100, SDL_APP_TERMINATING, SDL_APP_LOWMEMORY, SDL_APP_WILLENTERBACKGROUND, SDL_APP_DIDENTERBACKGROUND,
  SDL_APP_WILLENTERFOREGROUND, SDL_APP_DIDENTERFOREGROUND, SDL_DISPLAYEVENT = 0x150, SDL_WINDOWEVENT = 0x200, SDL_SYSWMEVENT,
  SDL_KEYDOWN = 0x300, SDL_KEYUP, SDL_TEXTEDITING, SDL_TEXTINPUT, SDL_KEYMAPCHANGED, SDL_MOUSEMOTION = 0x400, SDL_MOUSEBUTTONDOWN,
  SDL_MOUSEBUTTONUP, SDL_MOUSEWHEEL, SDL_JOYAXISMOTION = 0x600, SDL_JOYHATMOTION, SDL_JOYBUTTONDOWN, SDL_JOYBUTTONUP, SDL_JOYDEVICEADDED,
  SDL_JOYDEVICEREMOVED, SDL_CONTROLLERAXISMOTION = 0x650, SDL_CONTROLLERBUTTONDOWN, SDL_CONTROLLERBUTTONUP, SDL_CONTROLLERDEVICEADDED,
  SDL_CONTROLLERDEVICEREMOVED, SDL_CONTROLLERTOUCHPADDOWN, SDL_CONTROLLERTOUCHPADMOTION, SDL_CONTROLLERTOUCHPADUP,
  SDL_CONTROLLERSENSORUPDATE, SDL_FINGERDOWN = 0x700, SDL_FINGERUP, SDL_FINGERMOTION, SDL_DOLLARGESTURE = 0x800, SDL_DOLLARRECORD,
  SDL_MULTIGESTURE, SDL_CLIPBOARDUPDATE = 0x900, SDL_SENSORUPDATE = 0x1200 };
enum { SDL_WINDOWEVENT_ENTER = 1, SDL_WINDOWEVENT_LEAVE, SDL_WINDOWEVENT_MOVED, SDL_WINDOWEVENT_SIZE_CHANGED, SDL_WINDOWEVENT_RESIZED,
  SDL_WINDOWEVENT_FOCUS_GAINED, SDL_WINDOWEVENT_FOCUS_LOST, SDL_WINDOWEVENT_CLOSE, SDL_WINDOWEVENT_SHOWN, SDL_WINDOWEVENT_RESTORED,
  SDL_WINDOWEVENT_HIDDEN, SDL_WINDOWEVENT_MINIMIZED, SDL_DISPLAYEVENT_ORIENTATION, SDL_WINDOW_INPUT_FOCUS = 1, SDL_WINDOW_MOUSE_FOCUS = 2,
  KMOD_ALT = 3, SDLK_F1 = 10, SDLK_F12 = 21, SDL_GETEVENT = 1 };
using SDL_Scancode = int;
struct SDL_Window {};
struct SDL_MouseMotionEvent { Uint32 type; Uint32 which; Sint32 x, y, xrel, yrel; };
struct SDL_MouseButtonEvent { Uint32 type; Uint8 button; };
struct SDL_MouseWheelEvent { Uint32 type; Sint32 x, y; };
struct SDL_KeyboardEvent { Uint32 type; Uint8 repeat; struct { int sym; } keysym; };
struct SDL_WindowEvent { Uint32 type; Uint8 event; };
struct SDL_DisplayEvent { Uint32 type; Uint32 display; Uint8 event; };
struct SDL_ControllerTouchpadEvent { Uint32 type; int touchpad, finger; float x, y, pressure; };
struct SDL_Other { Uint32 type; };
struct SDL_SensorEvent : SDL_Other {}; struct SDL_TextInputEvent : SDL_Other {}; struct SDL_ControllerButtonEvent : SDL_Other {};
struct SDL_ControllerAxisEvent : SDL_Other {}; struct SDL_ControllerDeviceEvent : SDL_Other {};
union SDL_Event { SDL_Event() : type(0) {}
  Uint32 type; SDL_MouseMotionEvent motion; SDL_MouseButtonEvent button; SDL_MouseWheelEvent wheel; SDL_KeyboardEvent key;
  SDL_WindowEvent window; SDL_DisplayEvent display; SDL_ControllerTouchpadEvent ctouchpad; SDL_SensorEvent sensor; SDL_TextInputEvent text;
  SDL_ControllerButtonEvent cbutton; SDL_ControllerAxisEvent caxis; SDL_ControllerDeviceEvent cdevice; };

// The browser: what it holds, and what it tells one event later.
struct Browser { bool locked = false, asked = false; int scriptExits = 0; };
inline Browser page;
constexpr int W = 2560, H = 1440; // canvas pixels; the page is 1280 x 720 on a screen of density 2
inline int fakeJs(const std::string& js) {
  if (js.find("pointerLockElement") != std::string::npos) return page.locked;
  if (js.find("innerWidth") != std::string::npos) return 1280;
  if (js.find("devicePixelRatio") != std::string::npos) return 2;
  return 0;
}
using SDL_EventFilter = int (*)(void*, SDL_Event*);
inline SDL_EventFilter watch = nullptr;
inline std::deque<SDL_Event> queue;
struct Mouse { int x = W / 2, y = H / 2, lastX = W / 2, lastY = H / 2; bool has = true, relative = false, sdlLocked = false; };
inline Mouse mouse;
inline void SDL_AddEventWatch(SDL_EventFilter f, void*) { watch = f; }
inline void SDL_DelEventWatch(SDL_EventFilter, void*) { watch = nullptr; }
inline void SDL_FlushEvent(Uint32 t) { std::erase_if(queue, [t](const SDL_Event& e) { return e.type == t; }); }
inline void SDL_PumpEvents() {}
inline int SDL_PollEvent(SDL_Event* e) { if (queue.empty()) return 0; *e = queue.front(); queue.pop_front(); return 1; }
inline int SDL_PeepEvents(SDL_Event*, int, int, Uint32, Uint32) { return 0; }
inline Uint32 SDL_GetWindowFlags(SDL_Window*) { return 3; }
inline void SDL_GetWindowSize(SDL_Window*, int* w, int* h) { if (w) *w = W; if (h) *h = H; }
inline void SDL_GL_GetDrawableSize(SDL_Window*, int* w, int* h) { if (w) *w = W; if (h) *h = H; }
inline void SDL_GetWindowPosition(SDL_Window*, int*, int*) {}
inline int SDL_GetModState() { return 0; }
inline const Uint8* SDL_GetKeyboardState(int*) { static Uint8 none[512]; return none; }
inline void SDL_SetWindowGrab(SDL_Window*, SDL_bool) {}
inline void SDL_ShowCursor(bool) {}
inline void SDL_WarpMouseInWindow(SDL_Window*, int x, int y) { // no WarpMouse in a browser: only the books change
  mouse.lastX = x; mouse.lastY = y; mouse.has = false;
  if (mouse.relative) { mouse.x = x; mouse.y = y; mouse.has = true; }
}
inline int SDL_SetRelativeMouseMode(SDL_bool on) {
  if (bool(on) == mouse.relative) return 0;
  if (on) page.asked = true; else { page.asked = false; ++page.scriptExits; }
  mouse.relative = on;
  if (!on) { mouse.lastX = mouse.x; mouse.lastY = mouse.y; mouse.has = false; }
  SDL_FlushEvent(SDL_MOUSEMOTION);
  return 0;
}
/** Emscripten_HandleMouseMove + SDL_PrivateSendMouseMotion. (cx, cy) the free cursor, (dx, dy) the movement, canvas pixels. */
inline void domMouseMove(int cx, int cy, int dx, int dy) {
  const bool rel = mouse.sdlLocked;
  int x = cx, y = cy, xrel = 0, yrel = 0;
  if (rel) { xrel = dx; yrel = dy; x = mouse.lastX + dx; y = mouse.lastY + dy; }
  else if (mouse.has) { xrel = x - mouse.lastX; yrel = y - mouse.lastY; }
  if (!mouse.has) { mouse.x = x; mouse.y = y; mouse.has = true; }
  else if (!xrel && !yrel) return;
  if (!mouse.relative) { mouse.x = x; mouse.y = y; } else { mouse.x += xrel; mouse.y += yrel; }
  mouse.x = std::clamp(mouse.x, 0, W - 1); mouse.y = std::clamp(mouse.y, 0, H - 1);
  SDL_Event e; e.motion = { SDL_MOUSEMOTION, 0, mouse.x, mouse.y, xrel, yrel };
  if (watch) watch(nullptr, &e);
  queue.push_back(e);
  mouse.lastX = rel ? mouse.x : x; mouse.lastY = rel ? mouse.y : y;
}
inline void domLockChange(bool locked) { page.locked = locked; mouse.sdlLocked = locked; }
`;

const STUBS: Record<string, string> = {
  'SDL_events.h': SDL,
  'SDL_types.h': '#pragma once\n#include "SDL_events.h"\n',
  'SDL_version.h': '#pragma once\n#include "SDL_events.h"\n',
  'emscripten.h': '#pragma once\n#define EM_ASM_INT(...) fakeJs(#__VA_ARGS__)\n#define EM_ASM_DOUBLE(...) double(fakeJs(#__VA_ARGS__))\n',
  'osg/ref_ptr': '#pragma once\nnamespace osg { template <class T> struct ref_ptr { T* p = nullptr; T* operator->() const { return p; } }; }\n',
  'osgViewer/Viewer': `#pragma once
namespace osgGA { struct GUIEventAdapter { enum { KEY_F1 = 1 }; }; }
struct Queue { void frame(double) {} void keyPress(int) {} void keyRelease(int) {} void windowResize(int, int, int, int) {} };
struct Context { void resized(int, int, int, int) {} };
struct Camera { Context* getGraphicsContext() { static Context c; return &c; } };
namespace osgViewer { class Viewer { public: Queue* getEventQueue() { static Queue q; return &q; } Camera* getCamera() { static Camera c; return &c; } }; }
`,
  'components/debug/debuglog.hpp': '#pragma once\n#include <iostream>\nnamespace Debug { enum { Warning, Info }; }\n#define Log(x) std::cerr\n',
  'components/settings/values.hpp': '#pragma once\nnamespace Settings { struct V { int mScreen = 0; }; inline V& video() { static V v; return v; } }\n',
};

const MAIN = `
#include <components/sdlutil/sdlinputwrapper.hpp>
#include <osgViewer/Viewer>
#include <cstdio>
using namespace SDLUtil;
// MouseManager, as far as the cursor and the camera go (mwinput/mousemanager.cpp); the GUI is drawn at scale 2.
struct Game : MouseListener {
  bool gui = false; float guiX = W / 4.f, guiY = H / 4.f; long yaw = 0, pitch = 0; InputWrapper* in = nullptr;
  template <class E> void take(const E& a) {
    if (gui) { guiX = a.x / 2.f; guiY = a.y / 2.f; return; }
    if constexpr (requires { a.mTurnsView; }) { if (!a.mTurnsView) return; }
    yaw += a.xrel; pitch += a.yrel;
  }
  void mouseMoved(const MouseMotionEvent& a) override { take(a); }
  void mousePressed(const SDL_MouseButtonEvent&, Uint8) override {}
  void mouseReleased(const SDL_MouseButtonEvent&, Uint8) override {}
  void mouseWheelMoved(const SDL_MouseWheelEvent&) override {}
  void cursorMode() {
    const bool was = in->getMouseRelative();
    in->setMouseRelative(!gui); in->setGrabPointer(true);
    if (gui && was) in->warpMouse(int(guiX), int(guiY)); // Settings::gui().mScalingFactor is 1
  }
  void update(bool loading = false) { in->capture(loading); cursorMode(); }
  void door() { gui = true; update(true); update(true); gui = false; } // one call: the browser gets no turn in it
  void print() { std::printf("%ld,%ld ", yaw, pitch); yaw = pitch = 0; }
};
int main() {
  SDL_Window window; osgViewer::Viewer viewer;
  InputWrapper in(&window, { &viewer }, true);
  Game g; g.in = &in; in.setMouseEventCallback(&g);
  const int cx = W / 2, cy = H / 2; // where the cursor stood when the mouse was captured
  // in play, the mouse captured
  g.update(); domLockChange(true); domMouseMove(cx, cy, 1, 1); g.update();
  domMouseMove(cx, cy, 6, 3); g.update(); g.yaw = g.pitch = 0;
  domMouseMove(cx, cy, 6, 3); g.update(); g.print();
  // a door; the hand still moves. All that the browser saved up comes before the next frame.
  g.door();
  domMouseMove(cx, cy, 4, 2); domLockChange(false); domMouseMove(cx + 5, cy + 1, 5, 1); domMouseMove(cx + 9, cy + 2, 4, 1);
  g.update(); g.print();
  domLockChange(true); domMouseMove(cx + 9, cy + 2, 7, -2); g.update(); g.print();
  // another; this time the frame comes first, and the mouse is held again before the one after it
  g.door(); g.update();
  domMouseMove(cx, cy, 4, 2); domLockChange(false); domMouseMove(cx + 5, cy + 1, 5, 1); domLockChange(true);
  domMouseMove(cx + 5, cy + 1, 3, 1); g.update(); g.print();
  // a window: the free cursor still moves the game's
  g.gui = true; g.update(); domLockChange(false); domMouseMove(600, 400, 0, 0); domMouseMove(640, 420, 40, 20); g.update();
  std::printf("%d,%d ", int(g.guiX), int(g.guiY)); g.print();
}`;

test('through a door the view stays where the player held it', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'loadedlook-'));
  try {
    for (const [name, text] of Object.entries(STUBS)) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
    writeFileSync(join(dir, 'main.cpp'), MAIN);
    execFileSync('g++', ['-std=c++20', '-w', '-D__EMSCRIPTEN__', '-I', dir, '-I', join(ROOT, 'openmw'), WRAPPER, join(dir, 'main.cpp'), '-o', join(dir, 't')],
      { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split(' ');
    const [play, door, after, late, cursor, inWindow] = out;
    assert.equal(play, '6,3', 'in play the captured mouse turns the view');
    assert.equal(door, '0,0', 'what the free cursor did during the load turned the view (right,down)');
    assert.equal(after, '7,-2', 'and the mouse turns it again once it is held');
    assert.equal(late, '7,3', 'only what came in while the mouse was held turns the view');
    assert.equal(cursor, '320,210', 'in a window the free cursor moves the pointer');
    assert.equal(inWindow, '0,0');
  } finally { rmSync(dir, { recursive: true, force: true }); }
  srcMatch(readFileSync(MANAGER, 'utf8'), /if \(mMouseLookEnabled && arg\.mTurnsView && !input->controlsDisabled\(\)\)/);
});

const DOORVIEW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'doorview.hpp');
const DOOR = join(ROOT, 'openmw', 'apps', 'openmw', 'mwclass', 'door.cpp');

/** Every pitch a door of a master file names for the one who comes through it (CELL records, DODT). */
function doorPitches(file: string): number[] {
  const b = readFileSync(file), out: number[] = [];
  for (let p = 0; p + 16 <= b.length;) {
    const size = b.readUInt32LE(p + 4), end = p + 16 + size;
    if (b.toString('latin1', p, p + 4) === 'CELL') {
      for (let q = p + 16; q + 8 <= end;) {
        const n = b.readUInt32LE(q + 4);
        if (b.toString('latin1', q, q + 4) === 'DODT') out.push(b.readFloatLE(q + 8 + 12));
        q += 8 + n;
      }
    }
    p = end;
  }
  return out;
}

test('no door of the game leaves the one who comes through it on his face', { skip }, (t) => {
  const data = process.env.OMW_MWDATA ?? join(ROOT, 'play', 'mwdata');
  const files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(data, f)).filter(existsSync);
  const named = files.flatMap(doorPitches);
  if (files.length === 3) { // World::rotateObject keeps a body's pitch within a quarter turn
    assert.equal(named.length, 3619);
    assert.equal(named.filter((r) => Math.min(r, Math.PI / 2) > 1.4).length, 6, 'the doors that ended on the floor');
  } else t.diagnostic('no retail data: only the six known values');
  const odd = [...new Set([...named.map((r) => Math.fround(r)), ...[0, 34, 90, 180, 343, 354.3, 360, -20].map((d) => Math.fround(d * Math.PI / 180))])];
  const dir = mkdtempSync(join(tmpdir(), 'doorview-'));
  try {
    writeFileSync(join(dir, 't.cpp'), `#include "${DOORVIEW}"\n#include <cstdio>\n#include <cstdlib>\n`
      + 'int main(int n, char** v) { for (int i = 1; i < n; ++i) std::printf("%.4f ", MWWorld::doorPitch(std::strtof(v[i], nullptr))); }');
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    const got = execFileSync(join(dir, 't'), odd.map(String), { encoding: 'utf8' }).trim().split(' ').map(Number);
    odd.forEach((r, i) => assert.ok((got[i] ?? NaN) < 0.6, `named ${r}: looks ${got[i]} down`));
    const deg = (d: number) => Math.round((got[odd.indexOf(Math.fround(d * Math.PI / 180))] ?? NaN) * 180 / Math.PI);
    assert.deepEqual([0, 34, 90, 180, 343, 360, -20].map(deg).map((d) => d + 0), [0, 34, 0, 0, -17, 0, -20]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  srcMatch(readFileSync(DOOR, 'utf8'), /destination\.rot\[0\] = MWWorld::doorPitch\(destination\.rot\[0\]\);/);
});
