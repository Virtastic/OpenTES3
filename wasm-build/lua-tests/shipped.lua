-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- Finding 420: EVERY SHIPPED LUA SCRIPT AGAINST THE INTERPRETER THE BROWSER REALLY RUNS.
--
-- The browser engine is PUC Lua 5.4.7 without the 5.1 compat library; the desktop engine (and the
-- sim peer) is LuaJIT. OpenMW's own scripts (scripts/omw, openmw_aux, the internal libs) and every
-- Lua mod are written for LuaJIT. run.lua's static check covers scripts/mp only, so the camera's
-- "Move 360" mode shipped calling math.atan2, which 5.4 does not have: 401 "onFrame failed" in one
-- live session (2026-12-17). The engine now gives 5.4 the 5.1 names and argument rules back
-- (openmw/components/lua/lua51compat.hpp, run by LuaState before the sandbox is made).
--
-- run.sh runs this file under lua5.1 AND lua5.4 and diffs the output: the compat text itself is
-- taken out of the engine header and EXECUTED here, never re-typed. A line starting "FAIL" fails.
--   lua5.4 wasm-build/lua-tests/shipped.lua
package.path = './wasm-build/lua-tests/?.lua;' .. package.path
local sandbox = require('sandbox')
local is51 = _VERSION == 'Lua 5.1'
local fails = 0
local function check(name, ok, why)
    if ok then print('  ok   ' .. name) else fails = fails + 1; print('  FAIL ' .. name .. (why and (': ' .. why) or '')) end
end
local function read(path) local h = io.open(path, 'rb'); if not h then return nil end; local s = h:read('*a'); h:close(); return s end
local function files(dir)
    local out, p = {}, io.popen("find " .. dir .. " -name '*.lua' | LC_ALL=C sort")
    for f in p:lines() do out[#out + 1] = f end
    p:close(); return out
end

-- ---------------------------------------------------------------- the engine's compat text
local header = read('./openmw/components/lua/lua51compat.hpp') or ''
local compat = header:match('R"lua51%((.-)%)lua51"')
check('the engine ships a Lua 5.1 compat text (components/lua/lua51compat.hpp)', compat ~= nil)
local state = read('./openmw/components/lua/luastate.cpp')
local atCompat = state:find('sol.script(sLua51Compat)', 1, true)
local atSandbox = state:find('mSandboxEnv = sol::table', 1, true)
check('...and LuaState runs it before the sandbox copies the libraries',
    atCompat ~= nil and atSandbox ~= nil and atCompat < atSandbox)
if not is51 then
    -- A distribution's lua5.4 (and `make linux`) is built with LUA_COMPAT_5_3, which keeps the old
    -- math names; the browser's is not (wasm-build/build-deps.sh). Take them out first.
    for lib, names in pairs(sandbox.COMPAT) do for nm in pairs(names) do _G[lib][nm] = nil end end
    if compat then assert(load(compat, '=lua51compat'))() end
end
unpack = unpack or table.unpack -- luastate.cpp does both ways round
table.unpack = table.unpack or unpack

-- ---------------------------------------------------------------- the same answers as 5.1
local function show(name, fn, ...)
    local r = { pcall(fn, ...) }
    for i = 1, 3 do
        local v = r[i]
        r[i] = type(v) == 'number' and string.format('%.12g', v) or tostring(v)
        if i > 1 and r[1] == 'false' then r[i] = 'error' end
    end
    print('  ' .. name .. ' = ' .. table.concat(r, ' | '))
end
for _, q in ipairs({ { 1, 1 }, { 1, -1 }, { -1, 1 }, { -1, -1 }, { 0, -1 }, { 0, 0 }, { 1, 0 } }) do
    show('atan2(' .. q[1] .. ',' .. q[2] .. ')', math.atan2, q[1], q[2])
end
show('atan2 needs both', math.atan2, 1)
for _, x in ipairs({ 0, 1e-9, 0.5, -2, 30, -800 }) do
    show('sinh ' .. x, math.sinh, x); show('cosh ' .. x, math.cosh, x); show('tanh ' .. x, math.tanh, x)
end
show('pow', math.pow, 2, 0.5); show('pow neg', math.pow, -8, 1 / 3 * 0 + 3); show('log10', math.log10, 1000)
for _, x in ipairs({ 0, 1, 0.75, -10, 1e300, 5e-324, 2 ^ 53 + 2 }) do show('frexp ' .. x, math.frexp, x) end
show('frexp inf', function() return (math.frexp(math.huge)) == math.huge end)
show('frexp nan', function() local m = math.frexp(0 / 0); return m ~= m end)
show('ldexp', math.ldexp, 0.75, 4); show('ldexp small', math.ldexp, 1, -1074); show('ldexp big', math.ldexp, 0.5, 1024)
show('getn', table.getn, { 1, 2, 3 }); show('maxn', table.maxn, { 1, 2, [7.5] = 1 })
show('foreach', table.foreach, { a = 1 }, function(k, v) return k .. v end)
show('foreachi', table.foreachi, { 5, 6 }, function(i, v) if v == 6 then return i end end)
-- A number with a fraction where C wants an integer: 5.1 cuts it, 5.4 throws.
show('%d fraction', string.format, '%d', 2.7); show('%d negative', string.format, '%5d|', -2.7)
show('%02d:%02d', function() return ('%02d:%02d'):format(125.9 / 60, 125.9 % 60) end)
show('%x %c', string.format, '%x %c', 255.5, 65.2)
show('mixed', string.format, '%s %5.1f %d%% %q', 'a', 2.25, 99.9, 'q')
show('%d text', string.format, '%d', 'x'); show('%d none', string.format, '%d'); show('%d numeric text', string.format, '%d', '12')
show('%d nan does not throw', function() return pcall(string.format, '%d', 0 / 0) end)
show('rep fraction', string.rep, 'ab', 2.9)
show('random(2.9) in 1..2', function()
    for _ = 1, 200 do local r = math.random(2.9); if r ~= 1 and r ~= 2 then return r end end; return 'yes' end)
show('random(1.5, 3.5) in 1..3', function()
    for _ = 1, 200 do local r = math.random(1.5, 3.5); if r < 1 or r > 3 or r % 1 ~= 0 then return r end end; return 'yes' end)
show('random()', function() local r = math.random(); return r >= 0 and r < 1 end)
show('random empty', math.random, 3, 1)
-- A real mistake still names the script's line and the function (LuaJIT and 5.4 word the rest alike).
for _, src in ipairs({ "local s = string.format('%d', 'x')", "local r = math.random(3, 1)", "local s = ('a'):rep({})" }) do
    local fn = (loadstring or load)('-- line 1\n' .. src, '=script.lua')
    local _, e = pcall(fn); print('  ' .. src .. ' -> ' .. tostring(e):gsub('#%d', '#n')) -- 5.1 counts them differently
end

-- ---------------------------------------------------------------- every shipped script
-- scripts/mp is scanned by run.lua with the stricter list (no compat names).
local shipped = {}
for _, dir in ipairs({ './openmw/files/data', './openmw/files/data-mw', './openmw/components/lua', './openmw/components/lua_ui' }) do
    for _, f in ipairs(files(dir)) do if not f:find('/scripts/mp/', 1, true) then shipped[#shipped + 1] = f end end
end
check('the shipped scripts are found', #shipped >= 58, tostring(#shipped))
local bad = {}
for _, f in ipairs(shipped) do
    for _, it in ipairs((sandbox.scan(read(f), sandbox.COMPAT))) do
        -- content.lua and usehandlers-style files define file-wide helpers without `local`; the
        -- engine gives each script its own environment, so that is style, not a missing name.
        if it.kind ~= 'implicit-global' then bad[#bad + 1] = f .. ':' .. it.line .. ' ' .. it.msg end
    end
end
for _, b in ipairs(bad) do print('       ' .. b) end
check('every shipped omw/builtin script uses only names both interpreters have', #bad == 0, #bad .. ' above')
local absent = {}
for lib, names in pairs(sandbox.MEMBERS) do
    if lib ~= 'utf8' then -- the engine's own table (components/lua/utf8.cpp) on both
        for nm in pairs(names) do if _G[lib][nm] == nil then absent[#absent + 1] = lib .. '.' .. nm end end
        for nm in pairs(sandbox.COMPAT[lib] or {}) do if _G[lib][nm] == nil then absent[#absent + 1] = lib .. '.' .. nm end end
    end
end
table.sort(absent)
check('...and every name the scan allows is really there in this interpreter', #absent == 0, table.concat(absent, ' '))

-- WHAT IS BAKED IS THE fsroot COPY. link-openmw.sh syncs scripts/mp only; the rest is a tracked
-- mirror, so a fix in openmw/files/data that is not copied never reaches a browser.
local drift = {}
for _, m in ipairs({ { './openmw/files/data', './fsroot/resources/vfs' }, { './openmw/files/data-mw', './fsroot/resources/vfs-mw' } }) do
    for _, f in ipairs(files(m[1])) do
        if not f:find('/scripts/mp/', 1, true) and read(m[2] .. f:sub(#m[1] + 1)) ~= read(f) then drift[#drift + 1] = f end
    end
end
for _, p in ipairs({ { 'lua/util.lua', 'util.lua' }, { 'lua_ui/content.lua', 'content.lua' } }) do
    if read('./openmw/components/' .. p[1]) ~= read('./fsroot/resources/lua_libs/' .. p[2]) then drift[#drift + 1] = p[1] end
end
check('the baked fsroot copy of every omw/builtin script equals its source', #drift == 0, table.concat(drift, ' '))

-- ---------------------------------------------------------------- move360.lua, executed
do
    local MODE = { Static = 0, FirstPerson = 1, ThirdPerson = 2, Preview = 3 }
    local mode, camYaw = MODE.ThirdPerson, 0
    local bodyYaw = 0
    local function vec2(x, y)
        return { x = x, y = y, length = function() return math.sqrt(x * x + y * y) end,
            rotate = function(_, a) -- Misc::rotateVec2f
                return vec2(x * math.cos(a) - y * math.sin(a), x * math.sin(a) + y * math.cos(a)) end }
    end
    local self = { controls = {}, rotation = { getYaw = function() return bodyYaw end, getPitch = function() return 0 end } }
    local stubs = {
        ['openmw.core'] = { isWorldPaused = function() return false end },
        ['openmw.camera'] = { MODE = MODE, getMode = function() return mode end, setMode = function(m) mode = m end,
            showCrosshair = function() end, getFocalPreferredOffset = function() return vec2(0, 0) end,
            getYaw = function() return camYaw end, getPitch = function() return 0 end },
        ['openmw.input'] = { getBooleanActionValue = function() return false end, getNumberActionValue = function() return 0 end },
        ['openmw.self'] = self,
        ['openmw.util'] = { vector2 = vec2, clamp = function(v, a, b) return v < a and a or (v > b and b or v) end },
        ['openmw.interfaces'] = { Camera = { disableStandingPreview = function() end, enableStandingPreview = function() end,
            isModeControlEnabled = function() return true end, isZoomEnabled = function() return true end } },
        ['openmw.types'] = { Actor = { getStance = function() return 0 end, STANCE = { Nothing = 0 } },
            Player = { getControlSwitch = function() return true end, CONTROL_SWITCH = {} } },
    }
    local env = sandbox.env(_G, sandbox.COMPAT)
    env.require = function(nm) return assert(stubs[nm], nm) end
    local src = read('./openmw/files/data/scripts/omw/camera/move360.lua')
    local fn
    if is51 then fn = assert(loadstring(src, '=move360.lua')); setfenv(fn, env) else fn = assert(load(src, '=move360.lua', 't', env)) end
    local M = fn()
    M.enabled, M.turnSpeed = true, 1000 -- the turn is not clamped, so the wanted angle itself is read
    for _, k in ipairs({ { 'forward', 0, 1 }, { 'right', 1, 0 }, { 'left', -1, 0 }, { 'back-left', -1, -1 }, { 'still', 0, 0 } }) do
        self.controls = { sideMovement = k[2], movement = k[3] }
        local ok, err = pcall(M.onFrame, 0.016)
        print(string.format('  move360 %s: %s', k[1], ok and string.format('turns %.4f', self.controls.yawChange) or tostring(err)))
        if not ok then fails = fails + 1; print('  FAIL Move 360 throws every frame while the player moves ' .. k[1]) end
    end
end
if fails > 0 then print('FAIL shipped.lua: ' .. fails .. ' failure(s) under ' .. _VERSION); os.exit(1) end
