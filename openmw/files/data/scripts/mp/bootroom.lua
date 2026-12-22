-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-2220 (finding 924): THE ROOM A RETURNING CHARACTER WAITS IN, behind the loading screen, until the
-- server's record says where they belong (mwmp/bootroom.hpp: why a room, and why this one). Two rules:
--   - the way home waits until home's files are here, so the page shows a moving loading screen instead of
--     freezing for each of them; HOME_WAIT_S at most, then the load reads what is left itself;
--   - nobody stays: joined with no place to go (nothing saved, a cell this load order no longer has), the
--     player goes to the game's default start, where they stood before there was a room.
-- The record's restore is global.lua's; these are its rules, pure, for the Lua runner.
local M = {}

M.KEY = 'unknown shipwreck, cabin' -- MWMP::kBootRoom, as shared.cellKeyOf names it
-- With the record's own wait for player-made items (8 s, restoreTick) this must end well inside
-- bootquiet.lua's DEADLINE_S, after which the cell is announced to the server wherever we stand.
M.HOME_WAIT_S = 12
M.DEFAULT_START = { x = 4096, y = 4096 } -- the middle of cell 0,0 (World::startNewGame)
M.LEAVE_S = 10

function M.here(player)
    local ok, key = pcall(function() return require('scripts.mp.shared').cellKeyOf(player.cell) end)
    return ok and key == M.KEY
end

-- s = { system, cellKey, now, joined, recordPending, positionPending }. 'leave' once: go to the default start.
-- 'left' once: gone from there (or it never took hold), so the cell may be announced. Else nil. A player who
-- walks into that cabin later is a visitor: r is done with after the start.
--
-- Finding 1241: s.ordered = the server moved the player this frame (a respawn, a Follow, an invite, staff:
-- finding 800). The move lands at the frame's end and the last one asked for wins, so 'leave' in that frame
-- took its place. It is the way out itself: 'left' on the next frame, when the player stands there.
function M.step(r, s)
    if s.system or s.cellKey == nil then return nil end
    if s.ordered then r.ordered = true; return nil end
    if r.ordered then r.ordered, r.done = nil, true; return 'left' end
    if r.done then return nil end
    if r.leaving then
        if s.cellKey == M.KEY and s.now - r.leaving < M.LEAVE_S then return nil end
        r.done = true
        return 'left'
    end
    if s.cellKey ~= M.KEY or s.positionPending then r.done = true; return nil end
    if not s.joined or s.recordPending then return nil end
    r.leaving = s.now
    return 'leave'
end

return M
