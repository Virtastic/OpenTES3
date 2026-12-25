-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-1063 (finding 400): THE WORLD AT THE DEFAULT START STAYS STILL UNTIL THE RESTORE MOVES US.
-- A returning character boots with --skip-menu and no --start (play/index.html: exteriors cannot be
-- booted into by name), so the engine stands the player at the game's default start, the middle of
-- exterior cell 0,0 (worldimp.cpp startNewGame), until the server's record teleports them home.
-- That spot has hostiles and NPCs around it, nobody holds the cell (the server has the player at
-- the saved spot, so no peer simulates it), and this engine ran their AI: creatures attacked the
-- player, guards and NPCs joined in, and every swing, hit, death and shout played. The page's
-- loading screen hides it but cannot silence it: every join opened with a burst of combat noise
-- that stopped as soon as the restore landed. (The page's pause:on was dropped long ago: a real
-- pause stops chargen's mwscripts and the network tick, see player.lua.)
--
-- The fix: while the player stands in the default start cell before the restore, every actor
-- there has its AI off (companion.lua MP_BootQuiet), so nothing starts a fight, a greeting or a
-- crime; AI comes back the moment we leave (the teleport home) or the record is applied in place.
-- Never on the sim peer, never in chargen (the prison ship is not cell 0,0), never for more than
-- DEADLINE_S, and once released it never holds again in this engine (a reconnect is live play).
local M = {}

M.DEFAULT_CELL = '0,0'
M.DEADLINE_S = 30        -- never keep a world frozen past this after Joined, whatever the restore does
-- OT3-1063 (finding 403): the deadline counts from Joined, not from boot. Counted from the first
-- frame at the default start, a connect slower than DEADLINE_S (a busy gateway, a world restart's
-- backoff) let the 0,0 world loose before the record had even arrived: the fight and its noise
-- came back behind the loading screen, and the boot template could be killed there. Before the
-- session nothing at 0,0 is anybody's; a session that never comes is let go at this ceiling.
M.PRE_JOIN_CEILING_S = 300
M.NO_RECORD_GRACE_S = 3  -- Joined without a record: a fresh character, the default spot is right

function M.new() return { released = false } end

-- s = { system, cellKey (the player's, nil before the player exists), now, joined,
--       recordPending (a record not yet applied), positionPending (its teleport still owed) }
-- Returns true while the default start must be held still.
function M.step(h, s)
    if h.released then return false end
    local function release(why) h.released = true; h.why = why; return false end
    if s.system then return release('sim peer') end
    if s.cellKey == nil then return false end
    if not h.startedAt then
        if s.cellKey ~= M.DEFAULT_CELL then return release('not booted at the default start') end
        h.startedAt = s.now
    end
    if s.joined then h.joinedAt = h.joinedAt or s.now end
    if h.joinedAt == nil and s.now - h.startedAt > M.PRE_JOIN_CEILING_S then return release('no session') end
    if h.joinedAt ~= nil and s.now - h.joinedAt > M.DEADLINE_S then return release('deadline') end
    if s.cellKey ~= M.DEFAULT_CELL then return release('left the default start') end
    if s.recordPending or s.positionPending then h.sawRecord = true; return true end
    if h.sawRecord then return release('record applied in place') end
    if s.joined and s.now - h.joinedAt > M.NO_RECORD_GRACE_S then return release('joined without a record') end
    return true
end

-- OT3-1063 (finding 402): the join-time PlayerCellChange waits while the record's placement is
-- owed (s.placePending, global.lua placeDone), so the server never takes the default start for
-- the character's spot. s = { placePending, joinedFor (s since Joined), system }. Bounded by
-- DEADLINE_S: a placement that never completes must not leave us invisible.
function M.holdAnnounce(s)
    if s.system then return false end
    if (s.joinedFor or 0) > M.DEADLINE_S then return false end
    return s.placePending == true
end

-- The apply half. `actors` = the active actors (player excluded by the caller's isPlayer),
-- `skip(obj)` = a puppet the holder already drives (its AI is off and puppet.lua owns it).
-- `frozen` maps obj.id -> obj; `send(obj, on)` delivers MP_BootQuiet. Returns how many changed.
function M.apply(hold, frozen, list, skip, send)
    local n = 0
    if hold then
        for _, obj in ipairs(list) do
            local ok, id = pcall(function() return obj.id end)
            if ok and id ~= nil and frozen[id] == nil and not skip(obj) then
                frozen[id] = obj
                send(obj, true)
                n = n + 1
            end
        end
    else
        for id, obj in pairs(frozen) do
            frozen[id] = nil
            local okV, valid = pcall(function() return obj:isValid() end)
            if okV and valid and not skip(obj) then send(obj, false); n = n + 1 end
        end
    end
    return n
end

return M
