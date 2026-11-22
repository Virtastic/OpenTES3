-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-895: A PLACED AVATAR THAT FELL THROUGH THE WORLD IS PUT BACK ON ITS OWNER (sim peer,
-- GLOBAL context, used by avatars.lua). Under the WoW model (net.flags.clientAuthority) the
-- peer's avatar stands on every pose its owner's game declares (global.lua kit.placeAvatar), so
-- between two placements it should be where the owner said. Nothing re-placed it when it was
-- not: a still owner sends no poses. s712 on 2771453d: dbh-a's avatar was follow-teleported to
-- (1686,-481,803) in Old Mournhold: Manor District, never landed (its fall probe carried a top
-- of 823 until the respawn), and drowned in that interior's water at z -800 over two minutes
-- while its owner stood on the floor above -- the peer's hp is the player's, so the PLAYER died.
--
-- The judgement: a living body in its owner's cell that lies DROP or more units below the
-- owner's last declared pose, on CONFIRM checks in a row with that pose unchanged (a moving
-- owner places the body again anyway), is put back on that pose with a line said. At most
-- MAX_HEALS in HEAL_WINDOW seconds per avatar: a body that keeps falling (a floor that is not
-- there for it) is said once and left, rather than teleported up and down forever.
--
-- Pure: no engine requires, so the Lua runner drives it with plain tables.
local fallheal = {}

fallheal.EVERY = 1 -- seconds between checks
fallheal.DROP = 300 -- units below the owner's pose: no placement leaves a body that far down
fallheal.CONFIRM = 2 -- checks in a row, the owner's pose unchanged
fallheal.MAX_HEALS = 3
fallheal.HEAL_WINDOW = 60

local rows = {} -- id -> { n = checks below, ox, oy, oz = owner pose at the last check, heals = {t...}, gaveUp = bool }

local function samePose(r, owner)
    return r.ox == owner.x and r.oy == owner.y and r.oz == owner.z
end

-- One check for avatar `id` at real time `now`.
--   body:  { x, y, z } where the body is, or nil (no body, no cell, mid-teleport: nothing judged)
--   owner: { x, y, z } the owner's last declared pose, or nil
--   ok:    the body is alive and in its owner's cell (the caller's reading)
-- Returns 'heal' (put it back on `owner` now), 'gaveup' (said once: the cap is spent), or nil.
function fallheal.judge(id, now, body, owner, ok)
    if not (body and owner and ok) or type(body.z) ~= 'number' or type(owner.z) ~= 'number' then
        if rows[id] then rows[id].n = 0 end -- the run restarts; the heal count stays
        return nil
    end
    local r = rows[id] or { n = 0, heals = {} }
    rows[id] = r
    local below = owner.z - body.z >= fallheal.DROP
    if not below then
        r.n = 0
        r.ox, r.oy, r.oz = owner.x, owner.y, owner.z
        return nil
    end
    if r.n > 0 and not samePose(r, owner) then r.n = 0 end -- the owner moved: its next pose places the body
    r.n = r.n + 1
    r.ox, r.oy, r.oz = owner.x, owner.y, owner.z
    if r.n < fallheal.CONFIRM then return nil end
    local keep = {}
    for _, t in ipairs(r.heals) do
        if now - t < fallheal.HEAL_WINDOW then keep[#keep + 1] = t end
    end
    r.heals = keep
    if #keep >= fallheal.MAX_HEALS then
        if r.gaveUp then return nil end
        r.gaveUp = true
        return 'gaveup'
    end
    r.gaveUp = false
    keep[#keep + 1] = now
    r.n = 0
    return 'heal'
end

-- How many times avatar `id` was put back inside the window (for the line said).
function fallheal.heals(id)
    return rows[id] and #rows[id].heals or 0
end

-- The avatar's body is gone: its row too.
function fallheal.forget(id)
    rows[id] = nil
end

return fallheal
