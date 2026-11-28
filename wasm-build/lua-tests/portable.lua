-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-278: THE SAME ANSWERS UNDER BOTH INTERPRETERS. The browser runs PUC Lua 5.4 and the native
-- sim peer LuaJIT (5.1 semantics), and they read each other's keys and numbers through the
-- server. run.sh runs this file under lua5.1 AND lua5.4 and diffs the output line for line:
-- any difference is a failure. Only pure mp modules are exercised (no engine API).
--   lua5.1 wasm-build/lua-tests/portable.lua > a; lua5.4 wasm-build/lua-tests/portable.lua > b; diff a b
package.path = './openmw/files/data/?.lua;' .. package.path
local guard = require('scripts.mp.guard')
local json = require('scripts.mp.json')
local shared = require('scripts.mp.shared')
local reconcile = require('scripts.mp.reconcile')

local out = {}
local function say(name, v) out[#out + 1] = name .. ' = ' .. tostring(v) end
-- A number is compared by VALUE ('%.17g': 29 and 29.0 read the same); a string as its text,
-- which is where 5.4's "29.0" would differ from LuaJIT's "29".
local function try(name, fn, ...)
    local ok, v = pcall(fn, ...)
    if not ok then say(name, 'THROWS ' .. tostring(v):gsub('^.-:%d+: ', '')); return end
    if type(v) == 'number' then v = string.format('%.17g', v) end
    say(name, v)
end

-- Numbers that cross the wire as doubles: what each spelling makes of them.
local wire = { 3, 3.0, 2.7, -2.7, 0 / 0, math.huge, 1e15 + 0.5 }
for i, x in ipairs(wire) do
    try('guard.int #' .. i, guard.int, x)
    try('%.0f #' .. i, string.format, '%.0f', x)
end
try('guard.int nil', guard.int, nil)
try("guard.int '5'", guard.int, '5')
-- Keys built from wire ids (finding 9's class): %.0f, never tostring.
try('ghost key 7.0', function() return string.format('g:%.0f', 7.0) end)
try('net key 12.0', function() return string.format('n:%.0f', 12.0) end)
-- json: integral floats encode as integers on both.
try('json 7.0', json.encode, { a = 7.0 })
try('json 2.5', json.encode, { 2.5 })
try('json round-trip id', function() return string.format('%.0f', json.decode('{"id":42}').id) end)
-- math.floor of a wire double, used as a key: equal keys on both.
try('floor key', function() local t = {}; t[math.floor(5.0)] = 'x'; return t[5] end)
try('floor/8192 cell', function() return math.floor(-12345.5 / 8192) .. ',' .. math.floor(70000 / 8192) end)
-- shared helpers.
try('cellKeyOf ext', shared.cellKeyOf, { isExterior = true, gridX = -3, gridY = 7 })
try('cellKeyOf int', shared.cellKeyOf, { isExterior = false, name = 'Balmora, Guild of Mages' })
try('bit', function() return tostring(shared.bit(13, 2)) .. tostring(shared.bit(13.0, 1)) end)
-- reconcile's arithmetic on counts that arrive as doubles.
try('spendableWant', reconcile.spendableWant, 30.0, 20, 19)
-- OT3-987: a server line's number args (doubles on the wire) render the same on both: "40 gold",
-- never 5.4's "40.0 gold"; a fraction keeps its digits.
local l10n = require('scripts.mp.l10n')
try('l10n whole gold', l10n.render, { code = 'srv.helper.stage', args = { name = 'p1-lead', gold = 40.0 } })
try('l10n fraction', l10n.render, { code = 'srv.time.s', args = { n = 2.5 } })
try('l10n negzero/big', function()
    return l10n.argText(-0.0) .. '|' .. l10n.argText(1e15) .. '|' .. l10n.argText(2 ^ 53) .. '|' .. l10n.argText(-7.0)
end)
-- guard itself: no debug library needed, results identical.
try('guard.entry', function() local ok = guard.entry('portable', function() error('x') end); return ok end)
try('guard.handlers', function()
    local t = guard.handlers({ MP_X = function(d) return d.v end }, { mpBody = true })
    return tostring(t.MP_X({ v = 1 })) .. '/' .. tostring(t.MP_X(nil))
end)

-- The guard's own log line goes to stdout too; it is part of what is compared.
for _, l in ipairs(out) do print(l) end
