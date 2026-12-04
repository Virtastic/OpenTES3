// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-793: A RELAYED SCRIPTED SAY CARRIES THE PATH IT PLAYED FROM. MWScript's Say names its file
// without the "sound/" prefix; OpSay plays it through correctSoundPath, but the note the sim peer
// relays as ActorSay took the bare literal, and a client's core.sound.say takes its path as is --
// so every client logged "vo/misc/bm_wildhunt3.mp3 not found" (s726) and every relayed scripted
// voice line was silent. The engine cannot be compiled in this suite, so the three links are
// checked by shape: the note sends the corrected path, the Lua say does not prefix again, and the
// receiver passes the relayed path through unchanged. Dialogue voice (an INFO's `sound`) is the
// other ActorSay source and already carries the full path.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SAY = join(ROOT, 'openmw', 'apps', 'openmw', 'mwscript', 'soundextensions.cpp');
const LUA_SND = join(ROOT, 'openmw', 'apps', 'openmw', 'mwlua', 'soundbindings.cpp');
const DIAL = join(ROOT, 'openmw', 'apps', 'openmw', 'mwlua', 'dialoguebindings.cpp');
const ACTORS = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'actors.lua');
const skip = [SAY, LUA_SND, DIAL, ACTORS].every(existsSync) ? false : 'no engine tree here (the server image)';

function block(src: string, from: string, to: string): string {
  const i = src.indexOf(from);
  assert.ok(i >= 0, 'found: ' + from);
  const j = src.indexOf(to, i + from.length);
  assert.ok(j > i, 'found after it: ' + to);
  return src.slice(i, j);
}

test('a scripted Say is relayed with the sound path it played from, and played as relayed', { skip }, () => {
  const opSay = block(readFileSync(SAY, 'utf8'), 'class OpSay : public Interpreter::Opcode0', 'class OpSayDone');
  srcMatch(opSay, /const VFS::Path::Normalized soundPath = Misc::ResourceHelpers::correctSoundPath\(file\);/);
  srcMatch(opSay, /getSoundManager\(\)->say\(ptr, soundPath\);/, 'the local line plays from the corrected path');
  srcMatch(opSay, /recordScriptNote\(\{ "say", [^}]*std::string\(soundPath\.value\(\)\)/, 'the relayed note carries the same path');
  srcNoMatch(opSay, /std::string\(file\.value\(\)\)/, 'never the bare script literal');
  // The receiving side does not prefix again: core.sound.say plays the path as given, and
  // actors.lua hands it the relayed `file` untouched (a second "sound/" would break the line).
  const luaSnd = readFileSync(LUA_SND, 'utf8');
  srcMatch(luaSnd, /api\["say"\] = \[luaManager = context\.mLuaManager\]\(\s*std::string_view fileName, const sol::object& object[\s\S]*?say\(ptr, VFS::Path::Normalized\(fileName\)\)/);
  const recv = block(readFileSync(ACTORS, 'utf8'), 'actors.handlers.MP_ActorSay = function(data)', '\nend\n');
  srcMatch(recv, /pcall\(core\.sound\.say, data\.file, obj,/);
  // The other ActorSay source, a dialogue line's `sound`, is already the corrected path.
  srcMatch(readFileSync(DIAL, 'utf8'), /return Misc::ResourceHelpers::correctSoundPath\(VFS::Path::Normalized\(rec\.mSound\)\)\.value\(\);/);
});
