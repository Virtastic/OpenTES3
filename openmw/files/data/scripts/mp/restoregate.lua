-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
    if state.runs == nil then state.runs = runs end
    if type(runs) == 'number' and runs > state.runs and not state.record then gate.note('record', now) end
    if state.closed and now - state.at >= gate.TIMEOUT_S then open(now, 'timeout') end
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

return gate
