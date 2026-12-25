-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- OT3-307: WHAT A WORLD SCRIPT SHOWED OR PLAYED ON THE SIM PEER (GLOBAL context, wired from
-- objects.lua). With [sharing] scriptClasses on, world-class mwscripts run on the headless peer
-- only, and the engine notes what nobody there can perceive (mwmp/puppets.hpp ScriptNote):
--
--   pose        a script turned or moved an object (bardoor's Rotate, a lever's Move). The
--               engine keeps the latest pose per ref; this module waits until the object has
--               stood still for POSE_SETTLE_S and sends ONE ObjectPose with the pose it came to
--               rest at -- never a message per frame. Clients turn their copy to it in the time it took.
--   sound3d / soundloop / soundstop   a sound on an object: ScriptSound, played on every
--               client's copy of that object (a loop restarted every frame by a headless
--               GetSoundPlaying goes out once per LOOP_REFRESH_S).
--   sound2d     a PlaySound with no object (a crank's clunk): ScriptSound to the causer only.
--   messagebox  "This door is blocked.": ScriptMessage, shown to the causer only.
--
-- The peer sends, the server relays (server/PROTOCOL.md "OT3-307"), the clients apply here.
local core = require('openmw.core')
local mp = require('openmw.mp')
local util = require('openmw.util')

local M = {}

M.POSE_SETTLE_S = 0.3
-- An object a script never lets rest (a turning wheel) still goes out, its latest pose this often.
M.POSE_MAX_WAIT_S = 2
M.LOOP_REFRESH_S = 30
M.MAX_TEXT = 512
local MAX_LOOPS = 256
local SOUND_MODE = { sound3d = 'once', soundloop = 'loop', soundstop = 'stop' }

-- injected by objects.init: { sendAddressed, send, resolveBody, cellArgFor, teleport, playerFn }
local deps = {}
local settling = {} -- obj.id -> { obj, n, at, since }: a pose not yet at rest
local resting = {} -- cellKey (lower case) -> obj.id -> the ObjectPose last sent: where our scripts left it
local MAX_RESTING = 64 -- per cell, as the server keeps
local loopsSent, loopsSentN = {}, 0 -- 'objId|sound' -> realtime it last went out

function M.init(d) deps = d or {} end

local function str(v) return type(v) == 'string' and v ~= '' and v or nil end
local function num(v, default, lo, hi)
    v = tonumber(v)
    if v == nil or v ~= v then return default end
    if lo and v < lo then return lo end
    if hi and v > hi then return hi end
    return v
end
local function causer(by)
    by = tonumber(by)
    if by == nil or by <= 0 then return nil end
    return math.floor(by)
end
local function valid(obj)
    local ok, v = pcall(function() return obj:isValid() end)
    return ok and v == true
end

-- Before the note meter (avatars.lua scriptNotesTick): true = handled here, do not queue it.
-- A pose is only remembered (flushPoses sends it once it is still); a loop already sent within
-- LOOP_REFRESH_S is dropped, so neither can eat the meter's 20 notes a second.
function M.take(n, now)
    if not mp.isSystem() then return false end
    if n.kind == 'pose' then
        local obj = n.ref
        if obj and obj.id and str(n.cellKey) and type(n.x) == 'number' then
            local prev = settling[obj.id]
            settling[obj.id] = { obj = obj, n = n, at = now, since = prev and prev.since or now }
        end
        return true
    elseif n.kind == 'soundloop' then
        local obj = n.ref
        local key = obj and obj.id and (tostring(obj.id) .. '|' .. tostring(n.recordId))
        if not key then return true end
        local at = loopsSent[key]
        if at and now - at < M.LOOP_REFRESH_S then return true end
        if not at then
            if loopsSentN >= MAX_LOOPS then loopsSent, loopsSentN = {}, 0 end
            loopsSentN = loopsSentN + 1
        end
        loopsSent[key] = now
    elseif n.kind == 'soundstop' then
        local obj = n.ref
        if obj and obj.id and loopsSent[tostring(obj.id) .. '|' .. tostring(n.recordId)] then
            loopsSent[tostring(obj.id) .. '|' .. tostring(n.recordId)] = nil
            loopsSentN = loopsSentN - 1
        end
    end
    return false
end

-- A metered note of one of the kinds above; true when something was sent.
function M.onNote(n)
    if not mp.isSystem() then return false end
    local k = n.kind
    if k == 'messagebox' then
        local text = str(n.cellName)
        if not text then return false end
        deps.send('ScriptMessage', { text = text:sub(1, M.MAX_TEXT), by = causer(n.by), script = n.script,
            cellKey = str(n.cellKey) })
        return true
    elseif k == 'sound2d' then
        local sound = str(n.recordId)
        if not sound then return false end
        deps.send('ScriptSound', { mode = '2d', sound = sound, volume = num(n.value, 1, 0, 4),
            pitch = num(n.pitch, 1, 0.1, 4), by = causer(n.by), script = n.script })
        return true
    elseif SOUND_MODE[k] then
        local obj, cellKey, sound = n.ref, str(n.cellKey), str(n.recordId)
        if not (obj and cellKey and sound) then return false end
        return deps.sendAddressed('ScriptSound', obj, { mode = SOUND_MODE[k], cellKey = cellKey, sound = sound,
            volume = num(n.value, 1, 0, 4), pitch = num(n.pitch, 1, 0.1, 4), by = causer(n.by), script = n.script })
    end
    return false
end

M.KINDS = { messagebox = true, sound2d = true, sound3d = true, soundloop = true, soundstop = true }

-- Finding 817: the script remembers that it moved the thing for as long as this process runs; the server keeps the
-- place only while the line holds, and hears nothing said while it is down. So at every grant of a cell the
-- peer says again where its things rest (the server passes on only what is news).
local function rest(id, body)
    local key = body.cellKey:lower()
    local cell = resting[key] or {}
    if cell[id] == nil then
        local n = 0
        for _ in pairs(cell) do n = n + 1 end
        if n >= MAX_RESTING then return end
    end
    local kept = {}
    for k, v in pairs(body) do if k ~= 't' then kept[k] = v end end
    cell[id], resting[key] = kept, cell
end
function M.sayAgain(cellKey)
    if not mp.isSystem() or type(cellKey) ~= 'string' then return end
    for id, body in pairs(resting[cellKey:lower()] or {}) do
        if not settling[id] then deps.send('ObjectPose', body) end -- on its way: flushPoses says where it ends
    end
end

-- Every frame on the peer: each pose that has not changed for POSE_SETTLE_S goes out once
-- (and one still changing after POSE_MAX_WAIT_S goes out as it stands, then waits again).
function M.flushPoses(now)
    for id, p in pairs(settling) do
        if now - p.at >= M.POSE_SETTLE_S or now - p.since >= M.POSE_MAX_WAIT_S then
            settling[id] = nil
            local n = p.n
            if valid(p.obj) then
                local body = { cellKey = n.cellKey, x = n.x, y = n.y or 0, z = n.z or 0,
                    rotX = num(n.rotX, 0), rotY = num(n.rotY, 0), rotZ = num(n.rotZ, 0), script = n.script,
                    t = p.at > p.since and p.at - p.since or nil } -- finding 731: how long it took (nil: one jump)
                if deps.sendAddressed('ObjectPose', p.obj, body) then rest(id, body) end
            end
        end
    end
end

-- The rotation an ESM pose's three angles mean for a non-actor (Misc::Convert::makeOsgQuat:
-- Z * Y * X in osg order; a Lua `a * b` is osg `b * a`, so the Lua product runs X, Y, Z).
function M.rotationOf(rx, ry, rz)
    local t = util.transform
    return t.rotateX(rx) * t.rotateY(ry) * t.rotateZ(rz)
end

M.handlers = {}

local easing = {} -- obj.id -> { obj, cellKey, from, to, at, took }: a copy on its way (finding 731)
local function place(obj, cellKey, p)
    local ok, rot = pcall(M.rotationOf, p[4], p[5], p[6])
    if ok then deps.teleport(obj, deps.cellArgFor(cellKey), util.vector3(p[1], p[2], p[3]), nil, { rotation = rot }) end
end

M.handlers.MP_ObjectPose = function(data)
    if mp.isSystem() then return end
    local x, y, z = tonumber(data.x), tonumber(data.y), tonumber(data.z)
    if not (x and y and z) then return end
    local obj = deps.resolveBody(data)
    if not obj then return end
    local to = { x, y, z, num(data.rotX, 0), num(data.rotY, 0), num(data.rotZ, 0) }
    local took = num(data.t, 0, 0, 3)
    if took >= 0.1 and obj.id then
        local from = M.wayTo(obj, to)
        if from then
            easing[obj.id] = { obj = obj, cellKey = data.cellKey, from = from, to = to, at = core.getRealTime(), took = took }
            return
        end
    end
    if obj.id then easing[obj.id] = nil end
    place(obj, data.cellKey, to)
end

-- Finding 731: A GATE TURNS, IT DOES NOT JUMP. A turn of 23 s came as one jump every 2 s (Arkngthand's doors),
-- a bar door as one jump after it had stopped. The copy goes from where it is to the pose in the time the
-- peer's script took. Where it is now, its angles written so that each goes the short way; nil when more than one
-- of them changes (two sets of three angles can mean one rotation: the way between them could be any).
function M.wayTo(obj, to)
    local ok, from = pcall(function()
        local p = obj.position
        local az, ay, ax = obj.rotation:getAnglesZYX()
        return { p.x, p.y, p.z, ax, ay, az }
    end)
    if not ok then return nil end
    local turns = 0
    for i = 4, 6 do
        local d = (to[i] - from[i] + math.pi) % (2 * math.pi) - math.pi
        if math.abs(d) > 0.02 then turns = turns + 1 end
        from[i] = to[i] - d
    end
    return turns <= 1 and from or nil
end

-- Every frame on a client.
function M.easePoses(now)
    for id, e in pairs(easing) do
        local k = (now - e.at) / e.took
        if k >= 1 or not valid(e.obj) then easing[id] = nil end
        if valid(e.obj) then
            local at = e.to
            if k < 1 then
                at = {}
                for i = 1, 6 do at[i] = e.from[i] + (e.to[i] - e.from[i]) * math.max(0, k) end
            end
            place(e.obj, e.cellKey, at)
        end
    end
end

M.handlers.MP_ScriptSound = function(data)
    if mp.isSystem() then return end
    local sound = str(data.sound)
    if not sound then return end
    local obj
    if data.mode == '2d' then obj = deps.playerFn and deps.playerFn() else obj = deps.resolveBody(data) end
    if not obj then return end
    if data.mode == 'stop' then
        pcall(core.sound.stopSound3d, sound, obj)
        return
    end
    local opts = { volume = num(data.volume, 1, 0, 4), pitch = num(data.pitch, 1, 0.1, 4) }
    if data.mode == 'loop' then
        local ok, playing = pcall(core.sound.isSoundPlaying, sound, obj)
        if ok and playing then return end
        opts.loop = true
    end
    pcall(core.sound.playSound3d, sound, obj, opts)
end

-- The causer's message: the player script shows it (ui lives there, not in global context).
M.handlers.MP_ScriptMessage = function(data)
    if mp.isSystem() then return end
    local text = str(data.text)
    local player = text and deps.playerFn and deps.playerFn()
    if not player then return end
    pcall(function() player:sendEvent('MP_ScriptMessage', { text = text:sub(1, M.MAX_TEXT) }) end)
end

return M
