-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- TELEPORT AND REMOVE THAT DO NOT GET LOST (GLOBAL context: global.lua, objects.lua, actors.lua).
--
-- A non-player teleport() zeroes the object's count until the END of the frame
-- (mwlua/objectbindings.cpp). Until it lands, a second teleport() throws "already in the
-- process of teleporting" and remove() throws "Can't remove 0 of 0". A bare pcall around
-- either loses the request: an NPC that never followed its cell change, a deleted item still
-- lying there to be picked up. Here the latest teleport per object wins on a later frame, and a
-- refused remove disables the object at once (out of the scene, nothing to pick up or bump
-- into) and is tried again until it lands. No engine requires: the module is pure, so the Lua
-- runner drives it with stub objects. `tick(now)` runs once a frame from global.lua.
local retry = {}

local teleports = {} -- obj.id -> { obj, cellArg, pos, opts, until_, onLanded }
local removes = {} -- obj.id -> { obj, at }
local warned = {} -- obj.id -> true: the first refusal per object is said, the rest are not

local TELEPORT_SECONDS = 30 -- a COLD interior load on the peer takes well over three seconds

local function idOf(obj)
    local ok, id = pcall(function() return obj.id end)
    return ok and id or obj
end

local function valid(obj)
    local ok, v = pcall(function() return obj:isValid() end)
    return ok and v
end

local function warn(id, obj, what, err)
    if warned[id] then return end
    warned[id] = true
    local okR, rec = pcall(function() return obj.recordId end)
    print(string.format('[mp] %s refused for %s (%s), retrying: %s', what, tostring(id),
        tostring(okR and rec or '?'), tostring(err)))
end

local function doTeleport(obj, cellArg, pos, opts)
    return pcall(function()
        if opts then obj:teleport(cellArg, pos, opts) else obj:teleport(cellArg, pos) end
    end)
end

-- Move `obj` now, or as soon as the engine lets it. A later call for the same object replaces
-- the queued target: the latest request wins. `onLanded` runs once the move happens.
-- Returns whether it happened now.
function retry.teleport(obj, cellArg, pos, onLanded, opts)
    if not obj or cellArg == nil or not valid(obj) then return false end
    local id = idOf(obj)
    if removes[id] then return false end -- on its way out; a move would only fight that
    local ok, err = doTeleport(obj, cellArg, pos, opts)
    if ok then
        teleports[id] = nil
        warned[id] = nil -- OT3-278: said again if it is ever refused again; the set stays bounded
        -- OT3-278: guarded as the tick's path is: the caller's callback must not undo a move
        -- that happened by throwing out of it.
        if onLanded then pcall(onLanded) end
        return true
    end
    warn(id, obj, 'teleport', err)
    teleports[id] = { obj = obj, cellArg = cellArg, pos = pos, opts = opts,
        onLanded = onLanded } -- until_: stamped by the next tick (no engine clock needed here)
    return false
end

-- OT3-1084: a move for the NEXT tick, not tried now. For a body already mid-teleport this frame
-- (the peer placed the avatar on its owner's pose a moment earlier in the same event batch): the
-- try would only be refused, said ('teleport refused ... retrying'), and retried anyway. Same queue,
-- same latest-wins, same onLanded as a refused retry.teleport. Returns whether it was queued.
function retry.queue(obj, cellArg, pos, onLanded, opts)
    if not obj or cellArg == nil or not valid(obj) then return false end
    local id = idOf(obj)
    if removes[id] then return false end
    teleports[id] = { obj = obj, cellArg = cellArg, pos = pos, opts = opts, onLanded = onLanded }
    return true
end

-- The queued target for `obj`, or nil: where it is GOING, which obj.position does not say yet.
function retry.pendingTeleport(obj)
    return obj and teleports[idOf(obj)] or nil
end

-- OT3-531: a remove refused and still waiting for its retry (the body is disabled meanwhile).
function retry.pendingRemove(obj)
    return obj ~= nil and removes[idOf(obj)] ~= nil
end

-- Remove `obj` now, or disable it now and remove it once the engine lets it. Returns whether
-- the remove happened now. No deadline: a disabled body costs nothing while it waits.
function retry.remove(obj)
    if not obj or not valid(obj) then return false end
    local id = idOf(obj)
    teleports[id] = nil -- a queued move must not bring it back
    local ok, err = pcall(function() obj:remove() end)
    if ok then
        removes[id] = nil
        warned[id] = nil -- OT3-278: the object is gone: its row too
        return true
    end
    warn(id, obj, 'remove', err)
    pcall(function() obj.enabled = false end)
    removes[id] = { obj = obj, at = 0 } -- the next tick tries again
    return false
end

-- OT3-878: A LOOKUP THAT MEETS A BODY MID-TELEPORT. While a non-player teleport is in flight the
-- object's count is 0, and cell:getAll() leaves out every ref at count 0 (cellbindings.cpp:
-- ptr.mRef->isDeleted()), so a search run in that frame does not see the object at all. A
-- puppet's snap onto its authoritative pose lands that way right after a cell load (s728 at
-- 8f7a1778: the mwscript: hook ran on Arrille 0.4 s after the tradehouse loaded and saw []).
-- `fn(last)` runs now and then once a frame until it returns true; its last call (last = true)
-- is the one past `seconds` and may say what it did not find. Returns whether it was done now.
local agains = {} -- { fn, seconds, until_ }
local AGAIN_MAX = 64 -- queued lookups at once: a flood of misses must not grow without bound
function retry.again(fn, seconds)
    local ok, done = pcall(fn, false)
    if ok and done then return true end
    if not ok then print('[mp] retry.again: ' .. tostring(done)) end
    if #agains >= AGAIN_MAX then pcall(fn, true); return false end
    agains[#agains + 1] = { fn = fn, seconds = tonumber(seconds) or 3 }
    return false
end

function retry.pendingAgain() return #agains end

function retry.tick(now)
    if #agains > 0 then
        local keep = {}
        local run = agains
        agains = {}
        for _, a in ipairs(run) do
            a.until_ = a.until_ or now + a.seconds
            local last = now >= a.until_
            local ok, done = pcall(a.fn, last)
            if not ok then print('[mp] retry.again: ' .. tostring(done)) end
            if not (ok and done) and not last then keep[#keep + 1] = a end
        end
        for _, a in ipairs(agains) do keep[#keep + 1] = a end -- queued by a callback this tick
        agains = keep
    end
    local landed = {}
    for id, t in pairs(teleports) do
        t.until_ = t.until_ or now + TELEPORT_SECONDS
        if not valid(t.obj) or now > t.until_ then
            teleports[id] = nil
        elseif doTeleport(t.obj, t.cellArg, t.pos, t.opts) then
            teleports[id] = nil
            if t.onLanded then landed[#landed + 1] = t.onLanded end
        end
    end
    -- After the walk: a callback may queue another teleport (followers), and adding keys to a
    -- table mid-pairs is undefined.
    for _, f in ipairs(landed) do pcall(f) end
    -- OT3-278: a row of `warned` lives only while its object has a move or a remove pending.
    for id in pairs(warned) do
        if teleports[id] == nil and removes[id] == nil then warned[id] = nil end
    end
    for id, r in pairs(removes) do
        if not valid(r.obj) then
            removes[id] = nil
        elseif now >= r.at then
            if pcall(function() r.obj:remove() end) then
                removes[id] = nil
            else
                -- OT3-1612: a removed object stays valid at count 0 (World::deleteObject keeps the
                -- ref registered until its cell unloads), and so does one mid-teleport, but only
                -- until the end of ITS frame. Count 0 on two tries a second apart is therefore
                -- an object already gone (another remove, a pickup, a script's Disable+delete):
                -- done, not a retry once a second until the cell unloads.
                local okC, c = pcall(function() return r.obj.count end)
                local zero = okC and c == 0
                if zero and r.zero then removes[id] = nil else r.zero = zero; r.at = now + 1 end
            end
        end
    end
end

return retry
