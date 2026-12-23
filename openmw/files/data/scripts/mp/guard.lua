-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-278: ONE WAY TO ISOLATE A STEP, A HANDLER OR A BATCH ENTRY (every context: global, player,
-- local). The engine catches a throw from a handler and logs it, but the rest of that call is
-- skipped: one stale object or one malformed wire entry aborted every later tick of the frame,
-- every later entry of the batch, frame after frame. Each helper here runs its function in
-- pcall (the sandbox has NO `debug` library: the message carries file:line, that is all there
-- is) and logs a failure at most once per name per 5 s, in a form the harness counts as a Lua
-- error (wasm-build/mp-harness.mjs luaErrors and the peer regex):
--   [mp] onUpdate tick <name> failed: <msg>    (a tick step)
--   [mp] handler <name> failed: <msg>          (an engine or event handler)
--   [mp] entry <name> failed: <msg>            (one entry of a batch)
-- Pure: no requires. require() caches per script instance, so each script has its own copy.
local guard = {}

local said = {}
local RATE = 5

function guard.log(kind, name, err)
    local key = kind .. '\0' .. tostring(name)
    local t = os.time()
    if (said[key] or -1e9) + RATE <= t then
        said[key] = t
        print(string.format('[mp] %s %s failed: %s', kind, tostring(name), tostring(err)))
    end
end

-- Finding 2032: THE SIM PEER'S OWN CLOCK. Off (nil) everywhere but in the frames the peer's global script
-- turns it on for (guard.time): in those every step and handler adds what it took, and guard.costs says the dearest.
local clock, cost = nil, {}
function guard.time(fn) clock = fn end
-- "<name>=<ms per frame> ..." of the `most` dearest over `frames` frames, and starts again.
function guard.costs(frames, most)
    local rows = {}
    for name, s in pairs(cost) do rows[#rows + 1] = { name, s * 1000 / frames } end
    cost = {}
    table.sort(rows, function(a, b) return a[2] > b[2] end)
    local out = {}
    for i = 1, math.min(most, #rows) do out[i] = string.format('%s=%.2f', tostring(rows[i][1]), rows[i][2]) end
    return table.concat(out, ' ')
end

-- A tick step: fn(...) isolated. Returns true when it ran to the end.
function guard.step(name, fn, ...)
    local from = clock and clock()
    local ok, err = pcall(fn, ...)
    if from then cost[name] = (cost[name] or 0) + clock() - from end
    if not ok then guard.log('onUpdate tick', name, err) end
    return ok
end

-- One entry of a batch: fn(...) isolated, so the entries after it still apply. Returns ok, result.
function guard.entry(name, fn, ...)
    local ok, r = pcall(fn, ...)
    if not ok then guard.log('entry', name, r); return false, nil end
    return true, r
end

-- Marks the functions guard.handlers produced (weak keys), for the runner's count.
local wrapped = setmetatable({}, { __mode = 'k' })
function guard.isGuarded(fn) return wrapped[fn] == true end

-- Wraps every function of a handler table in place. `opts.mpBody`: an MP_* event with no body is
-- an empty one (data or {}). A failed handler returns nil: an event goes on to the next handler,
-- as it would had this one not been registered.
function guard.handlers(tbl, opts)
    if type(tbl) ~= 'table' then return tbl end
    local mpBody = opts and opts.mpBody
    local names = {}
    for name, fn in pairs(tbl) do
        if type(fn) == 'function' and not wrapped[fn] then names[#names + 1] = name end
    end
    for _, name in ipairs(names) do
        local fn = tbl[name]
        local body = mpBody and type(name) == 'string' and name:sub(1, 3) == 'MP_'
        local g = function(a, ...)
            if body and a == nil then a = {} end
            local from = clock and name ~= 'onUpdate' and clock() -- onUpdate is its steps
            local ok, r = pcall(fn, a, ...)
            if from then cost[name] = (cost[name] or 0) + clock() - from end
            if ok then return r end
            guard.log('handler', name, r)
            return nil
        end
        wrapped[g] = true
        tbl[name] = g
    end
    return tbl
end

-- A hook handed to a builtin interface (I.SkillProgression, I.Combat...): those run their hooks
-- in one loop inside their own handler, so a throw here skips every later hook AND the engine's
-- default (the skill gain, the damage). Guarded, a failure is said and answers nil -- "no
-- opinion": the chain goes on. NOT for a hook whose failure must veto (an item pickup, a PvP
-- hit): there the throw, which stops the chain, is the safe answer.
function guard.hook(name, fn)
    return function(...)
        local ok, r = pcall(fn, ...)
        if ok then return r end
        guard.log('handler', name, r)
        return nil
    end
end

-- An entry script's returned table: its engine and event handlers, guarded once.
function guard.script(s, opts)
    if type(s) ~= 'table' then return s end
    guard.handlers(s.engineHandlers, nil)
    guard.handlers(s.eventHandlers, opts or { mpBody = true })
    return s
end

-- A message said once per key for the life of the script (a bounded set: past 512 keys it is
-- forgotten and starts again), for a refusal that would otherwise repeat every batch.
local onceSaid, onceN = {}, 0
function guard.once(key, msg)
    if onceSaid[key] then return false end
    if onceN >= 512 then onceSaid, onceN = {}, 0 end
    onceSaid[key] = true
    onceN = onceN + 1
    print(msg)
    return true
end

-- A GameObject that is valid AND loaded enough to read through Object::ptr(): .recordId (or the
-- field asked for) answers. A stored handle can be valid and still throw on every accessor once
-- its cell unloaded, so isValid() alone is not the test. Never throws.
function guard.live(obj, field)
    if obj == nil then return false end
    local ok, v = pcall(function()
        if not obj:isValid() then return false end
        local _ = obj[field or 'recordId']
        return true
    end)
    return ok and v == true
end

-- An object's recordId for a LOG LINE: a handle that is valid but not loaded here throws on every
-- accessor but id/isValid, and a log line must never be what throws. '?' when it cannot be read.
function guard.rid(obj)
    if obj == nil then return 'nil' end
    local ok, r = pcall(function() return obj.recordId end)
    return ok and tostring(r) or '?'
end

-- string.format('%d', x) throws under Lua 5.4 (the browser) for a non-integer, an Inf or a NaN,
-- and LuaJIT (the peer) prints it truncated toward zero: that text on both, or '?'.
function guard.int(x)
    x = tonumber(x)
    if not x or x ~= x or x == math.huge or x == -math.huge then return '?' end
    x = x >= 0 and math.floor(x) or math.ceil(x)
    return string.format('%.0f', x)
end

return guard
