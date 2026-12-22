-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-1063 finding 519: AN ACTOR THAT FELL OUT OF THE WORLD COMES BACK (sim peer, GLOBAL context, used
-- by actors.lua for the cells it holds). OpenMW puts back a player who fell out of an interior
-- (Scene::playerMoved) and nobody else: live, 2026-12-21, a Dark Brotherhood assassin was at z -208,643
-- under Balmora and still falling. fallheal.lua is for avatars; placeheal.lua is for a placed NPC that lies
-- STILL under its own spot. Neither sees a script's actor, a creature or a follower, nor a body in the air.
--
-- The judgement is not how far it fell (Tarhiel's drop, Akulakhan's chasm: long falls of the game's own)
-- but whether there is ANYTHING below it (mp.footing). Nothing, on CONFIRM checks in a row: it is lost.
-- It goes back where it was last seen over a floor; failing that, or when it fell again from there, to
-- the next spot it has (actors.voidSpots). At most MAX_HEALS in HEAL_WINDOW seconds, then said and left.
--
-- Pure: no engine requires, so the Lua runner drives it with plain tables.
local voidheal = {}

voidheal.CONFIRM = 2 -- checks in a row (placeheal.EVERY apart)
-- One that is not DROP units under its last spot takes CONFIRM_LEVEL checks: it may hover over the seam
-- between two floor pieces (18 of the 5,226 indoor placements are over one), or float outside the walls.
voidheal.DROP = 128
voidheal.CONFIRM_LEVEL = 5
voidheal.MAX_HEALS = 3
voidheal.HEAL_WINDOW = 120
voidheal.KEEP = 300 -- seconds a body is remembered after it was last read

local rows = {} -- key -> { at, cell, spot = { x, y, z }, n = checks lost in a row, heals = { t... }, gaveUp, forId }

local function rowOf(key, now)
    local r = rows[key]
    if not r then r = { n = 0, heals = {} }; rows[key] = r end
    r.at = now
    return r
end

-- The player a script's or owed actor was made for (global.lua mpQuestSpawn).
function voidheal.born(key, now, forId) rowOf(key, now).forId = forId end
function voidheal.bornFor(key) return rows[key] and rows[key].forId end

-- One check. `carried`: something is below the body. Returns 'lost' (put it back), 'gaveup' (said
-- once: the cap is spent) or nil.
function voidheal.judge(key, now, pos, cellKey, carried)
    local r = rowOf(key, now)
    if carried then
        r.n = 0
        if not r.spot then r.spot = {} end
        r.cell, r.spot.x, r.spot.y, r.spot.z = cellKey, pos.x, pos.y, pos.z
        return nil
    end
    r.n = r.n + 1
    local level = r.spot and r.cell == cellKey and r.spot.z - pos.z < voidheal.DROP
    if r.n < (level and voidheal.CONFIRM_LEVEL or voidheal.CONFIRM) then return nil end
    for i = #r.heals, 1, -1 do
        if now - r.heals[i] >= voidheal.HEAL_WINDOW then table.remove(r.heals, i) end
    end
    if #r.heals < voidheal.MAX_HEALS then r.gaveUp = nil; return 'lost' end
    if r.gaveUp then return nil end
    r.gaveUp = true
    return 'gaveup'
end

-- The body was put back: counted, and judged afresh.
function voidheal.healed(key, now)
    local r = rows[key]
    if r then r.n = 0; r.heals[#r.heals + 1] = now end
end

function voidheal.heals(key) return rows[key] and #rows[key].heals or 0 end

-- Where it was last over a floor in this cell, or nil.
function voidheal.spot(key, cellKey)
    local r = rows[key]
    return r and r.spot and r.cell == cellKey and r.spot or nil
end

-- The pose for the cell's record (ActorSnapshot): never one from under the world, or every later
-- grant and restart puts the body back there. Finding 677: nor one from another room: a companion that
-- had just come through a door, not yet over a floor, was written into the new cell where it stood in
-- the old one. Outdoors every square is the same ground, so a spot in the next one still serves.
local function outdoors(cellKey) return type(cellKey) == 'string' and cellKey:match('^(-?%d+),(-?%d+)$') ~= nil end
function voidheal.saved(key, pos, cellKey)
    local r = key and rows[key]
    if not (r and r.n > 0 and r.spot) then return pos end
    return (r.cell == cellKey or (outdoors(r.cell) and outdoors(cellKey))) and r.spot or pos
end

function voidheal.sweep(now)
    for key, r in pairs(rows) do if now - r.at > voidheal.KEEP then rows[key] = nil end end
end

function voidheal.size()
    local n = 0
    for _ in pairs(rows) do n = n + 1 end
    return n
end

return voidheal
