// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// TEST MODS FOR SINGLE PLAYER (OT3-293, s303), built here at run time, in memory, from
// scratch. Nothing in them comes from any game's data: every record is new, every id is
// s303_*, and no record refers to anything that ships in the demo or in retail Morrowind.
//
//   tes3Plugin   a TES3 plugin (.esp / .omwaddon): the TES3 header record (HEDR, optional
//                MAST/DATA pairs) and GLOB records (NAME, FNAM 'f', FLTV), the layout
//                components/esm3/loadglob.cpp + variantimp.cpp read (Format_Global).
//   luaMod       an .omwscripts file + one GLOBAL Lua script that, on its first update, prints
//                one line: the s303 globals and what openmw.vfs reads for the probe files.
//   bsa          a TES3 BSA (version 0x100, uncompressed): an in-memory port of
//                server/src/core/bsa-pack.ts writeOne (test/spmods-gen.test.ts pins the
//                bytes to it and reads them back with readBsaNames).
//   zip          a stored (method 0) zip, the subset play/spmods.js zipEntries reads.
//
// TOKEN is in every file's bytes and in nothing the probe prints (it prints lengths and
// checksums, never file text), so a network body that contains it carried mod bytes, while
// the engine log shipped to the server legitimately carries the probe line.
import { crc32 } from 'node:zlib';

export const TOKEN = 'S303-MODBYTES-7f3c9a1e';
export const PROBE_TAG = 'S303-PROBE';

const sub = (tag, data) => {
  const h = Buffer.alloc(8);
  h.write(tag, 0, 'latin1');
  h.writeUInt32LE(data.length, 4);
  return Buffer.concat([h, data]);
};
const record = (tag, subs) => {
  const body = Buffer.concat(subs);
  const h = Buffer.alloc(16);              // name(4) size(4) unused(4) flags(4)
  h.write(tag, 0, 'latin1');
  h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
};
const zstr = (s) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.alloc(1)]);

/**
 * A TES3 plugin. globals: [{ id, value }] (float globals). masters: [{ name, size }] (none for
 * s303: a plugin with no masters is kept by the mod rules and loads after the demo's game file).
 * The description carries TOKEN.
 */
export function tes3Plugin({ author = 's303', description = '', globals = [], masters = [] } = {}) {
  const hedr = Buffer.alloc(300);
  hedr.writeFloatLE(1.3, 0);                 // version
  hedr.writeUInt32LE(0, 4);                  // file type: plugin
  hedr.write(author.slice(0, 31), 8, 'latin1');                               // 32 bytes
  hedr.write((description + ' ' + TOKEN).slice(0, 255), 40, 'latin1');        // 256 bytes
  hedr.writeUInt32LE(globals.length, 296);   // record count (after the header)
  const head = [sub('HEDR', hedr)];
  for (const m of masters) {
    const d = Buffer.alloc(8); d.writeBigUInt64LE(BigInt(m.size || 0), 0);
    head.push(sub('MAST', zstr(m.name)), sub('DATA', d));
  }
  const recs = globals.map((g) => {
    const v = Buffer.alloc(4); v.writeFloatLE(g.value, 0);
    return record('GLOB', [sub('NAME', zstr(g.id)), sub('FNAM', Buffer.from('f', 'latin1')), sub('FLTV', v)]);
  });
  return Buffer.concat([record('TES3', head), ...recs]);
}

/** What the probe prints for a file: `<length>:<sum of bytes mod 65521>`, or `missing`. */
export function fileSig(bytes) {
  let s = 0;
  for (const b of bytes) s = (s + b) % 65521;
  return `${bytes.length}:${s}`;
}

/** A plain text file under the data path, read back by the probe through openmw.vfs. */
export function textFile(label) {
  return Buffer.from(`${label}\n${TOKEN}\nThis file was written by the s303 harness scenario.\n`, 'latin1');
}

/**
 * The Lua mod: `<name>.omwscripts` (GLOBAL: scripts/s303/probe.lua) and the script. The script
 * reads each global in `globals` (missing -> "nil") and each vfs path in `files`, then prints
 *   S303-PROBE g.<id>=<value> ... f.<path>=<len>:<sum>|missing
 * once, on its first onUpdate (a global script's update runs once the game is running).
 */
export function luaMod({ name = 's303', globals = [], files = [] } = {}) {
  const lua = `-- ${TOKEN}
-- s303 probe (OT3-293): written by the harness at run time; see wasm-build/mp-scenarios/_spmods.mjs.
local world = require('openmw.world')
local vfs = require('openmw.vfs')
local GLOBALS = { ${globals.map((g) => JSON.stringify(g)).join(', ')} }
local FILES = { ${files.map((f) => JSON.stringify(f)).join(', ')} }
local done = false
local function sig(path)
  local okE, exists = pcall(vfs.fileExists, path)
  if not okE or not exists then return 'missing' end
  local ok, f = pcall(vfs.open, path)
  if not ok or not f then return 'unreadable' end
  local okR, s = pcall(function() return f:read('*a') end)
  pcall(function() f:close() end)
  if not okR or type(s) ~= 'string' then return 'unreadable' end
  local sum = 0
  for i = 1, #s do sum = (sum + string.byte(s, i)) % 65521 end
  return tostring(#s) .. ':' .. tostring(sum)
end
local function report()
  local parts = { '${PROBE_TAG}' }
  local okG, vars = pcall(world.mwscript.getGlobalVariables)
  for _, id in ipairs(GLOBALS) do
    local v = 'nil'
    if okG and vars then
      local ok, x = pcall(function() return vars[id] end)
      if ok and x ~= nil then v = string.format('%g', x) end
    end
    parts[#parts + 1] = 'g.' .. id .. '=' .. v
  end
  for _, p in ipairs(FILES) do parts[#parts + 1] = 'f.' .. p .. '=' .. sig(p) end
  print(table.concat(parts, ' '))
end
return {
  engineHandlers = {
    onUpdate = function()
      if done then return end
      done = true
      report()
    end,
  },
}
`;
  return [
    { rel: `${name}.omwscripts`, bytes: Buffer.from(`# ${TOKEN}\nGLOBAL: scripts/s303/probe.lua\n`, 'latin1') },
    { rel: 'scripts/s303/probe.lua', bytes: Buffer.from(lua, 'latin1') },
  ];
}

/** Parse the probe line -> { g: { id: '1' | 'nil' }, f: { path: '<len>:<sum>' | 'missing' } }. */
export function parseProbe(line) {
  const at = line.indexOf(PROBE_TAG);
  if (at < 0) return null;
  const out = { g: {}, f: {} };
  for (const tok of line.slice(at + PROBE_TAG.length).trim().split(/\s+/)) {
    const m = /^([gf])\.(.+?)=(\S*)$/.exec(tok);
    if (m) out[m[1]][m[2]] = m[3];
  }
  return out;
}

/** Bsa::getHash (components/bsa/bsafile.cpp), as server/src/core/bsa-pack.ts tes3Hash. */
function tes3Hash(name) {
  const half = name.length >> 1;
  let acc = 0, off = 0;
  for (let i = 0; i < half; i++) { acc = (acc ^ ((name[i] << (off & 0x1f)) >>> 0)) >>> 0; off += 8; }
  const lo = acc;
  acc = 0; off = 0;
  for (let i = half; i < name.length; i++) {
    const temp = (name[i] << (off & 0x1f)) >>> 0;
    acc = (acc ^ temp) >>> 0;
    const n = temp & 0x1f;
    if (n) acc = ((acc << (32 - n)) | (acc >>> n)) >>> 0;
    off += 8;
  }
  return { lo, hi: acc };
}

/** A TES3 BSA from [{ name, bytes }] (names normalised: lowercase, backslashes). */
export function bsa(files) {
  const entries = files.map((f) => {
    const raw = Buffer.from(f.name.replace(/\//g, '\\').toLowerCase(), 'latin1');
    return { raw, bytes: Buffer.from(f.bytes), ...tes3Hash(raw), nameOff: 0, dataOff: 0 };
  });
  entries.sort((a, b) => (a.lo - b.lo) || (a.hi - b.hi));
  const names = [];
  let nameLen = 0, dataLen = 0;
  for (const e of entries) {
    e.nameOff = nameLen; names.push(e.raw, Buffer.alloc(1)); nameLen += e.raw.length + 1;
    e.dataOff = dataLen; dataLen += e.bytes.length;
  }
  const count = entries.length;
  const header = Buffer.alloc(12 + 12 * count);
  header.writeUInt32LE(0x100, 0);
  header.writeUInt32LE(12 * count + nameLen, 4);
  header.writeUInt32LE(count, 8);
  const hashes = Buffer.alloc(8 * count);
  entries.forEach((e, i) => {
    header.writeUInt32LE(e.bytes.length, 12 + 8 * i);
    header.writeUInt32LE(e.dataOff, 16 + 8 * i);
    header.writeUInt32LE(e.nameOff, 12 + 8 * count + 4 * i);
    hashes.writeUInt32LE(e.lo, 8 * i);
    hashes.writeUInt32LE(e.hi, 8 * i + 4);
  });
  return Buffer.concat([header, ...names, hashes, ...entries.map((e) => e.bytes)]);
}

/** A stored (uncompressed) zip from [{ rel, bytes }]: local headers, central directory, EOCD. */
export function zip(files) {
  const locals = [], central = [];
  let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.rel, 'latin1'), data = Buffer.from(f.bytes), crc = crc32(data) >>> 0;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, name, data);
    central.push(ch, name);
    off += 30 + name.length + data.length;
  }
  const cd = Buffer.concat(central), eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8); eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cd.length, 12); eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

/** The s303 set: every kind, ids and paths the scenario asserts on. */
export function s303Mods() {
  const loose = { rel: 's303/loose.txt', bytes: textFile('s303 loose file') };
  const inBsa = { name: 's303/inbsa.txt', bytes: textFile('s303 file inside a BSA') };
  const pa = tes3Plugin({ description: 's303 plugin A', globals: [{ id: 's303_a', value: 11 }, { id: 's303_order', value: 1 }] });
  const pb = tes3Plugin({ description: 's303 plugin B', globals: [{ id: 's303_b', value: 22 }, { id: 's303_order', value: 2 }] });
  const globals = ['s303_a', 's303_b', 's303_order'];
  const files = [loose.rel, inBsa.name];
  return {
    globals, files,
    plugins: { name: 's303 plugins', files: [{ rel: 's303-a.esp', bytes: pa }, { rel: 's303-b.omwaddon', bytes: pb }] },
    lua: { name: 's303 lua', archiveName: 's303-lua.zip', files: luaMod({ name: 's303', globals, files }) },
    loose: { name: 's303 loose', files: [loose] },
    bsa: { name: 's303 bsa', files: [{ rel: 's303.bsa', bytes: bsa([inBsa]) }] },
    expect: { [loose.rel]: fileSig(loose.bytes), [inBsa.name]: fileSig(inBsa.bytes) },
  };
}
