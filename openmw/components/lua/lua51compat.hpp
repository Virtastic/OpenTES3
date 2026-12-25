// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
#ifndef COMPONENTS_LUA_LUA51COMPAT_H
#define COMPONENTS_LUA_LUA51COMPAT_H

namespace LuaUtil
{
    // Finding 420: LUA 5.1'S LIBRARY FOR THE BROWSER'S LUA 5.4.
    //
    // OpenMW's scripts, its API docs (files/lua_api/math.doclua) and every Lua mod are written for
    // LuaJIT. The browser cannot run a JIT, so it runs PUC Lua 5.4.7 built without the compat
    // library, where some of those functions are gone ("attempt to call a nil value (field
    // 'atan2')", 401 times in one live session: the camera's Move 360 mode) and others throw on a
    // number with a fraction where C wants an integer ("number has no integer representation":
    // ("%d"):format(health.current)) that LuaJIT simply cuts.
    //
    // LuaState runs this once, on Lua 5.3+ only, before it makes the scripts' read-only library
    // copies. wasm-build/lua-tests/shipped.lua takes the text between the raw-string marks out of
    // this file, runs it under lua5.4 and compares every answer with lua5.1's.
    //
    // NOT covered, because no library function can: a float prints with its ".0" (tostring(5.0),
    // 'x' .. 5.0), and `integer % 0` throws.
    inline constexpr char sLua51Compat[] = R"lua51(
local math, string, table = math, string, table
local floor, ceil, exp, log, abs = math.floor, math.ceil, math.exp, math.log, math.abs
local type, tonumber, next, select, pcall, error = type, tonumber, next, select, pcall, error
local unpack = table.unpack

-- Toward zero, as C's cast does. What has no integer form (nan, inf, huge) is `other`.
local function cut(v, other)
    return math.tointeger(v >= 0 and floor(v) or ceil(v)) or other
end

-- ---- names 5.4 dropped
math.atan2 = math.atan2 or function(y, x) return math.atan(y, x + 0.0) end
math.pow = math.pow or function(x, y) return x ^ y end
math.log10 = math.log10 or function(x) return log(x, 10) end
math.cosh = math.cosh or function(x)
    local a = abs(x)
    if a > 700 then local h = exp(a / 2); return h / 2 * h end
    return (exp(a) + exp(-a)) / 2
end
math.sinh = math.sinh or function(x)
    local a = abs(x)
    if a < 0.5 then -- the difference of two near-equal exponentials loses digits here
        local s = x * x
        return x * (1 + s / 6 * (1 + s / 20 * (1 + s / 42 * (1 + s / 72 * (1 + s / 110)))))
    end
    local r
    if a > 700 then local h = exp(a / 2); r = h / 2 * h else r = (exp(a) - exp(-a)) / 2 end
    return x < 0 and -r or r
end
math.tanh = math.tanh or function(x)
    if x > 20 then return 1.0 elseif x < -20 then return -1.0 end
    return math.sinh(x) / math.cosh(x)
end
math.frexp = math.frexp or function(x)
    if x == 0 or x ~= x or abs(x) == math.huge then return x, 0 end
    local a, e = abs(x) + 0.0, 0
    if a < 2.0 ^ -1022 then a, e = a * 2.0 ^ 54, -54 end
    local k = floor(log(a, 2)) + 1
    local m = a / 2.0 ^ (k - 1) / 2
    if m >= 1 then m, k = m / 2, k + 1 elseif m < 0.5 then m, k = m * 2, k - 1 end
    return x < 0 and -m or m, k + e
end
math.ldexp = math.ldexp or function(m, e)
    e = cut(e, e)
    local h = floor(e / 2)
    return m * 2.0 ^ h * 2.0 ^ (e - h)
end
table.getn = table.getn or function(t) return #t end
table.maxn = table.maxn or function(t)
    local n = 0
    for k in next, t do if type(k) == 'number' and k > n then n = k end end
    return n
end
table.foreach = table.foreach or function(t, f)
    for k, v in next, t do local r = f(k, v); if r ~= nil then return r end end
end
table.foreachi = table.foreachi or function(t, f)
    for i = 1, #t do local r = f(i, t[i]); if r ~= nil then return r end end
end

-- ---- a fraction where an integer is wanted: cut it, as 5.1 does, instead of throwing
-- The plain call runs first, so a call that works costs one pcall; an error that is still one is
-- raised at the script's own line and with the function's name, as the C function would.
local format, gsub, gmatch, find = string.format, string.gsub, string.gmatch, string.find
local function raise(message, name)
    error(type(message) == 'string' and gsub(message, "to '%?'", "to '" .. name .. "'") or message, 3)
end
local function cutting(fn, name)
    return function(...)
        local ok, r = pcall(fn, ...)
        if ok then return r end
        local args, n = { ... }, select('#', ...)
        for i = 1, n do if type(args[i]) == 'number' then args[i] = cut(args[i], args[i]) end end
        ok, r = pcall(fn, unpack(args, 1, n))
        if ok then return r end
        raise(r, name)
    end
end
math.random = cutting(math.random, 'random')
string.rep = cutting(string.rep, 'rep')

string.format = function(f, ...)
    local ok, r = pcall(format, f, ...)
    if ok then return r end
    if type(f) == 'string' then
        local args, n, i = { ... }, select('#', ...), 0
        for conversion in gmatch(gsub(f, '%%%%', ''), '%%[%-+ #0]*%d*%.?%d*(%a)') do
            i = i + 1
            local v = find(conversion, '[cdiouxX]') and tonumber(args[i])
            if v then args[i] = cut(v, math.mininteger) end
        end
        ok, r = pcall(format, f, unpack(args, 1, n))
        if ok then return r end
    end
    raise(r, 'format')
end
)lua51";
}

#endif
