-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-2279 (finding 927): ANOTHER PLAYER IS SHOWN WHEN THEIR FILES ARE HERE. No cell's list names them, so nothing
-- read them ahead: each new face, race or piece of armour that came into view was read by the frame that drew it, the
-- game stopped meanwhile. Now the look and what it wears are named to the page first (Scene::prefetchBodies), and
-- the body, the new look or the new gear is put up when all of it is here. Until then a body already standing
-- keeps what it has on. WAIT_S at most: on a line too slow for that, a friend is still seen, as before.
-- Rules only, for the Lua runner; global.lua (kit.bodyHere, kit.bodyTick) does the asking and the showing.
local M = {}

M.WAIT_S = 6

local waits = {} -- player id -> { sig, look, what, since, here }

-- May player `id` be shown as `look` (an NPC record), wearing `worn` (record ids)? `what`: 'spawn', 'look' or 'gear',
-- handed back by due() when the wait is over.
function M.here(mp, now, id, look, worn, what)
    local w = waits[id]
    -- New gear while a new look is on its way comes with it.
    if what == 'gear' and w and not w.here and w.what ~= 'gear' then look, what = w.look, w.what end
    table.sort(worn)
    local sig = tostring(look) .. '|' .. table.concat(worn, ',')
    if not w or w.sig ~= sig then
        -- A change during a wait does not start the clock again.
        w = { sig = sig, look = look, since = w and not w.here and w.since or now }
        waits[id] = w
        pcall(mp.prefetchBody, tostring(id), tostring(look), worn)
    end
    w.what = what
    if not w.here then
        local ok, here = pcall(mp.bodyHere, tostring(id))
        w.here = not ok or here ~= false or now - w.since >= M.WAIT_S
        if w.here then w.due = nil else w.due = true end
    end
    return w.here
end

-- Whose wait has ended since the last call: { { id = , what = , waited = seconds }, ... }. The caller shows them, through here() again.
function M.due(mp, now)
    local out = {}
    for id, w in pairs(waits) do
        if w.due then
            local ok, here = pcall(mp.bodyHere, tostring(id))
            if not ok or here ~= false or now - w.since >= M.WAIT_S then
                w.here, w.due = true, nil
                out[#out + 1] = { id = id, what = w.what, waited = now - w.since }
            end
        end
    end
    return out
end

return M
