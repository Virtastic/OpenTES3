-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-890: A PLACED NPC THAT FELL OFF ITS OWN SPOT IS PUT BACK ON IT (sim peer, GLOBAL context,
-- used by actors.lua for the cells the peer holds). The quest matrix solo runs on fb598a53 and
-- 2771453d both drew the peer's Blatta Hateria in Ebonheart's harbour at z -154, straight under
-- the longboat deck the ESM places her on (20570,-101315,86; flat 0..9 u off), and the warp
-- beside her fell to the seabed. She has no script, no line of the data names her or her boat,
-- and her AI is a Wander of distance 0: nothing in the game moves her. -154 is where a body that
-- dropped from deck height into water at 0 stops (its swim level, plus one step's overshoot).
-- The FETCH that put her back on (20570,-101315,86) landed her on the deck at 74, so the deck is
-- there for her; for a while it was not, and nothing ever put her back: AI cannot climb a body
-- out of the sea onto a deck, and the holder's 5 s ActorSnapshot folds the fallen pose into the
-- cell doc, so every later grant (a peer restart, a re-anchor, production's persisted world)
-- teleports her back into the water. The moment she dropped is not in any log kept (the matrix
-- keeps no peer log for a passing s710); this makes the outcome self-healing whichever it was,
-- and says it, so the next run's peer log carries the first one with its cell's hold age.
--
-- The judgement, per content NPC of a held cell: a living body within FLAT units (flat) of its
-- ESM placement that lies DROP or more below it, SWIMMING while the placement is above the cell's
-- water (a dry placement under water), or DEEP or more below it dry (through a floor), on CONFIRM
-- checks in a row, is put back on its placement with a line said. At most MAX_HEALS in
-- HEAL_WINDOW seconds per NPC; one that keeps falling is said once and left, as fallheal.lua
-- (OT3-895) does for avatars. No walk an AI takes ends straight under its own placement, two
-- storeys down or in the sea, so a wandering, travelling or following NPC is never judged: FLAT
-- is less than a stride of the wander radius of any NPC that wanders at all.
--
-- Pure: no engine requires, so the Lua runner drives it with plain tables.
local placeheal = {}

placeheal.EVERY = 2 -- seconds between checks
placeheal.FLAT = 96 -- units (flat) from the placement: straight under it, not walked away
placeheal.DROP = 150 -- units below the placement, in water: no step, stair or slope is that
placeheal.DEEP = 400 -- units below the placement, dry: through a floor, two storeys at least
placeheal.CONFIRM = 2
placeheal.MAX_HEALS = 3
placeheal.HEAL_WINDOW = 120

local rows = {} -- key -> { n = checks fallen in a row, heals = { t... }, gaveUp = bool }

-- Is `body` fallen from `placed`? Returns (fallen, drop).
--   swimming: the engine says the body swims; water: its cell's water level, or nil (none)
function placeheal.fallen(body, placed, swimming, water)
    if type(body) ~= 'table' or type(placed) ~= 'table' then return false, 0 end
    local bx, by, bz, px, py, pz = body.x, body.y, body.z, placed.x, placed.y, placed.z
    if type(bx) ~= 'number' or type(by) ~= 'number' or type(bz) ~= 'number'
        or type(px) ~= 'number' or type(py) ~= 'number' or type(pz) ~= 'number' then return false, 0 end
    local drop = pz - bz
    if drop < placeheal.DROP then return false, drop end
    local dx, dy = bx - px, by - py
    if dx * dx + dy * dy > placeheal.FLAT * placeheal.FLAT then return false, drop end
    if swimming == true and (type(water) ~= 'number' or pz > water) then return true, drop end
    return drop >= placeheal.DEEP, drop
end

-- One check for NPC `key` at real time `now`. `body`/`placed` nil (dead, mid-teleport, in
-- combat: the caller's reading) judges nothing and restarts the run.
-- Returns 'heal' (put it back on `placed` now), 'gaveup' (said once: the cap is spent), or nil;
-- and the drop.
function placeheal.judge(key, now, body, placed, swimming, water)
    local fallen, drop = placeheal.fallen(body, placed, swimming, water)
    local r = rows[key]
    if not fallen then
        if r then
            r.n = 0
            if #r.heals == 0 then rows[key] = nil end -- nothing to remember: the table stays small
        end
        return nil, drop
    end
    if not r then
        r = { n = 0, heals = {} }
        rows[key] = r
    end
    r.n = r.n + 1
    if r.n < placeheal.CONFIRM then return nil, drop end
    local keep = {}
    for _, t in ipairs(r.heals) do
        if now - t < placeheal.HEAL_WINDOW then keep[#keep + 1] = t end
    end
    r.heals = keep
    if #keep >= placeheal.MAX_HEALS then
        if r.gaveUp then return nil, drop end
        r.gaveUp = true
        return 'gaveup', drop
    end
    r.gaveUp = false
    keep[#keep + 1] = now
    r.n = 0
    return 'heal', drop
end

-- How many times NPC `key` was put back inside the window (for the line said).
function placeheal.heals(key)
    return rows[key] and #rows[key].heals or 0
end

-- The cell is no longer ours (revoked, unloaded): its NPCs' rows go.
function placeheal.forget(key)
    rows[key] = nil
end

function placeheal.size()
    local n = 0
    for _ in pairs(rows) do n = n + 1 end
    return n
end

return placeheal
