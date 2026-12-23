-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-278 (state F9): NO MWSCRIPT RUNS ON A RETURNING CHARACTER UNTIL ITS STATE IS BACK.
-- The record arrives with the Welcome; the journal, the character's globals and its running
-- global scripts arrive after SessionReady (JournalSync, GlobalVarSync, GlobalScriptsSync). In
-- between, the arrival cell's local scripts ran against an EMPTY journal and default globals,
-- and with [sharing] scriptClasses OFF a one-time greeting, AddItem or StartScript gated on
-- "journal < N" fired again on every login. PROTOCOL.md promised the restore lands before the
-- scripts run; nothing enforced it.
--
-- The gate: on the Welcome of a character that HAS a record, MWScript is switched off
-- (openmw.debug.toggleMWScript: engine.cpp skips local and global scripts while it is off).
-- It opens once BOTH the server has said the restore set is sent (RestoreDone, after the three
-- syncs on the same socket, so their handlers have run) AND the record's stats pass has been
-- applied here. A new character is never gated (chargen IS scripts), nor the sim peer. A safety
-- timeout opens it whatever happens: a gate stuck shut would freeze every quest.
local gate = {}

gate.TIMEOUT_S = 20
local state = { closed = false, at = 0, server = false, record = false, log = {} }
gate._state = state -- test handle

local function dbg()
    local ok, d = pcall(require, 'openmw.debug')
    return ok and d or nil
end

local function setEnabled(on)
    local d = dbg()
    if not d then return false end
    local ok = pcall(function()
        if d.isMWScriptEnabled() ~= on then d.toggleMWScript() end
    end)
    return ok
end

local function mirror(v) -- window.omw.state.restoreGate, for the scenarios (s360)
    pcall(function() require('openmw.mp').set('restoreGate', v) end)
end

local function note(s)
    state.log[#state.log + 1] = s
end

function gate.close(now, why)
    if state.closed then return end
    state.closed, state.at, state.server, state.record, state.log, state.runs = true, now, false, false, {}, nil
    state.seen, state.late = now, 0
    setEnabled(false)
    note('closed(' .. tostring(why) .. ')')
    mirror('closed')
end

local function open(now, why)
    state.closed = false
    setEnabled(true)
    note('open(' .. why .. ')')
    mirror('open:' .. why)
    -- The join's restore order, once per join.
    print(string.format('[mp] restore gate: %s; MWScript held %.1f s', table.concat(state.log, ' > '), now - state.at))
end

-- `what` = 'server' (RestoreDone) or 'record' (identity's stats pass applied).
function gate.note(what, now)
    if what == 'server' then state.server = true elseif what == 'record' then state.record = true end
    if not state.closed then return end
    note(what)
    if state.server and state.record then open(now, 'restored') end
end

-- `runs` = identity.phase2Runs(): the record pass has run once more since the gate closed.
function gate.tick(now, runs)
    if not state.closed then return end
    -- Finding 1533: a frame that loads a place on a slow line can be longer than the whole wait. It counts as one second.
    state.late = state.late + math.max(0, now - state.seen - 1)
    state.seen = now
    if state.runs == nil then state.runs = runs end
    if type(runs) == 'number' and runs > state.runs and not state.record then gate.note('record', now) end
    if state.closed and now - state.at - state.late >= gate.TIMEOUT_S then open(now, 'timeout') end
end

-- integration (OT3-278 state x clientux): THE SESSION ENDED (MP_SessionReset: the socket dropped
-- or the world was left). A gate still shut belongs to the dead session: its RestoreDone will
-- never come, and its clock and half-notes must not leak into the next Welcome (close() is a
-- no-op while closed, so a reconnect inside the 20 s would have opened on the OLD timeout or the
-- old session's 'server' note, before the new restore landed). MWScript goes back on -- absolute,
-- never a blind toggle -- and the next Welcome with a record closes a fresh gate.
function gate.reset(now)
    if not state.closed then return end
    open(now, 'session reset')
    state.server, state.record, state.runs = false, false, nil
end

function gate.isClosed() return state.closed end

-- OT3-1063 finding 313: A WARM RESUME KEEPS THE LIVE POSITION. The restore teleports the player
-- to the record's spot and holds it there 8 s, to undo the engine's own late placement on a page
-- load. On a warm resume (same page, same character, a live engine: a wifi blip or a socket
-- redial) there is no late placement to undo, and the record's spot is the server's LAST-HEARD
-- pose from before the outage: a player who walked on during it was snapped back, and one who
-- was falling was put back in the air and fell again (a teleport never resets the engine's fall
-- height; only land() does, mtphysics.cpp). The client owns its position; the server judges the
-- next pose against its speed envelope as usual. So: warm, same cell, within a short outage's
-- reach -> keep where we are. Cold (a page load) or another cell or farther -> teleport as before.
gate.WARM_KEEP_RADIUS = 8192 -- a cell; a short outage at sprint/fall speeds stays well inside it

-- Finding 1441: ANOTHER CELL IS NOT ANOTHER PLACE. A dead line is noticed after 12 s of play. Whoever ran over the edge of
-- a cell of the open country in that time, went through a door, or paid the strider, was put back where the server had
-- last heard of them: the fare gone, the trip undone. The country is one map, so the reach is measured across it.
-- Through a door or by a trip it is not; there the page knows that it left the record's cell itself, on the dead line
-- (`trail`). A cell it did not leave so is where the server put us (a respawn, a summon): teleport as before.
gate.TRAIL_S = 180
gate.HEARD_SLACK_S = 3 -- what was still on its way when the last word came
local trail = {} -- cell key -> { x, y, z, at }: where and when we were last in it
function gate.trace(now, key, pos)
    if type(key) ~= 'string' or not pos then return end
    local t = trail[key]
    if not t then
        for k, v in pairs(trail) do if now - v.at > gate.TRAIL_S then trail[k] = nil end end
        t = {}
        trail[key] = t
    end
    t.x, t.y, t.z, t.at = pos.x, pos.y, pos.z, now
end

local function apart(a, b)
    local dx, dy, dz = a.x - b.x, a.y - b.y, a.z - b.z
    return math.sqrt(dx * dx + dy * dy + dz * dz)
end
local function outdoors(key) return type(key) == 'string' and key:match('^%-?%d+,%-?%d+$') ~= nil end

-- `heardAt`: when the session before this one last heard the server.
function gate.keepLivePosition(warm, liveCellKey, livePos, stored, heardAt)
    if not stored then return true, 'nothing stored' end
    if not warm then return false, 'cold' end
    if not livePos then return false, 'other cell' end
    if liveCellKey == stored.cellKey or (outdoors(liveCellKey) and outdoors(stored.cellKey)) then
        if apart(livePos, stored) <= gate.WARM_KEEP_RADIUS then return true, 'warm' end
        if liveCellKey == stored.cellKey then return false, 'too far' end
    end
    local left = trail[stored.cellKey]
    if left and heardAt and left.at >= heardAt - gate.HEARD_SLACK_S and apart(left, stored) <= gate.WARM_KEEP_RADIUS then
        return true, 'left it on the dead line'
    end
    return false, 'other cell'
end

-- OT3-1063 finding 540: THE BOOT TEMPLATE'S CLOTHES ARE NOT THE CHARACTER'S. Every page starts as
-- the content's own `player` record, whose pack is a shirt, shoes and trousers (retail), and the
-- restore only ever adds what is missing. A character who had sold, dropped or given those away
-- was handed them again by every login. `boot` is what the pack held on the page's first frame
-- ({ [id] = n }), `items` the record's pack ({ { id, n } }), `worn` its equipment (slot -> id: a
-- record that still wears one keeps it). Returns the units to take out, { { id, n } }. Never more
-- than the page started with, so nothing that came after is touched.
function gate.bootPack(inventory)
    local out = {}
    for _, item in ipairs(inventory:getAll()) do
        local n = item.count or 1
        if n > 0 then out[item.recordId] = (out[item.recordId] or 0) + n end
    end
    return out
end

function gate.templateLeftovers(boot, items, worn, inventory)
    local want, keep, out = {}, {}, {}
    for _, e in ipairs(items or {}) do
        if e.id then
            local id = string.lower(tostring(e.id))
            want[id] = (want[id] or 0) + (e.n or 1)
        end
    end
    for _, id in pairs(worn or {}) do keep[string.lower(tostring(id))] = true end
    for id, n in pairs(boot or {}) do
        local lid = string.lower(id)
        if not keep[lid] then
            local over = math.min(n, inventory:countOf(id) - (want[lid] or 0))
            if over > 0 then out[#out + 1] = { id = id, n = over } end
        end
    end
    table.sort(out, function(a, b) return a.id < b.id end)
    return out
end

return gate
