-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-1063 finding 028: THE SERVER IS TOLD A HIDDEN TAB ON EVERY SESSION, not only on the edge.
-- The page says 'vis:hidden' / 'vis:shown' on each visibilitychange (play/index.html), and
-- player.lua sent ClientVisibility at once. A new session starts visible on the server
-- (connection.ts hidden = false), so a tab that went to the background while the session was
-- down (a redial, a boot still connecting: the server drops it, conn.binary_before_in_world) or
-- that redialled while hidden (live, 2026-12-01 11:21 and 11:22 UTC: SaintVeloth's background tab
-- dropped and rejoined twice) was judged visible for the whole session: its last pose kept the
-- run bit, so every friend saw the avatar run on the spot, and it was neither busy nor away.
-- Now the page's word is kept, and each Joined session is told once that the tab is hidden.
-- Pure: no engine requires (the Lua runner drives it with plain values).
local pagevis = {}

function pagevis.new()
    return { hidden = nil, told = nil }
end

-- The page said hidden (true) or shown (false). Returns the value to send now, or nil.
function pagevis.said(s, hidden, joined)
    if type(hidden) ~= 'boolean' then return nil end
    s.hidden = hidden
    if not joined then s.told = nil; return nil end -- the server would drop it; the next session is told
    s.told = hidden
    return hidden
end

-- Each frame. Returns true when this session must now be told the tab is hidden, else nil.
-- A session starts visible on the server, so a shown tab needs no word.
function pagevis.tick(s, joined)
    if not joined then s.told = nil; return nil end
    if s.told ~= nil or s.hidden == nil then return nil end
    s.told = s.hidden
    if s.hidden then return true end
    return nil
end

return pagevis
