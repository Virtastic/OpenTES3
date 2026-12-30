-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-1063 finding 1796: AN ENEMY LED FAR AWAY GOES HOME ([rules] strayMonstersGoHome, off unless set; the sim peer
-- only). The engine walks a creature back to where its fight began, but only within 7168 units of it and in the same
-- place (aitravel.cpp, as the original). One led further, or through a door, stays: a player can leave a daedroth in
-- front of the first shop, for everybody, through restarts, until somebody kills it.
--
-- What is remembered is where the FIGHT BEGAN, not where the content files load the creature: that is right as well for
-- one a levelled list rolled and for one a script had put there before. A minute after its last foe it goes back:
-- unseen, at once; with somebody near it walks that way until nobody is. Pure: actors.lua hands in what it sees.
local S = {
    EVERY = 2, -- seconds between two looks
    CALM = 60, -- seconds without a foe
    WALKS = 7168, -- the engine walks it back itself from here (aitravel.cpp isWithinMaxRange)
    UNSEEN = 8192, -- further than any client draws an actor (7168), and a step
    LEG = 6000, -- one walk; the engine refuses one of more than WALKS
    JUMP = 4096, -- no creature walks this far between two looks
}
local rows = {} -- object id -> { obj, from = spot, last = spot, foe = time, leg = time }

-- A spot: { cell = cell key, out = exterior, x, y, z, rotZ }.
local function flat(a, b) return math.sqrt((a.x - b.x) ^ 2 + (a.y - b.y) ^ 2) end
local function within(a, b, reach)
    if a.out and b.out then return flat(a, b) <= reach end
    return a.cell == b.cell
end
local function seen(spot, eyes, reach)
    for _, e in ipairs(eyes) do if within(spot, e, reach) then return true end end
    return false
end

function S.fight(id, obj, at, now)
    local r = rows[id]
    if r then r.foe = now else rows[id] = { obj = obj, from = at, last = at, foe = now, leg = 0 } end
end
function S.forget(id) rows[id] = nil end
function S.rows() return rows end

-- What to do with one: nil (nothing yet), 'forget', 'home' (put it back: nobody sees it here or there), or 'walk' and
-- where to. `eyes`: where the players stand.
function S.judge(id, at, fighting, eyes, now)
    local r = rows[id]
    if not r then return nil end
    local jumped = not within(r.last, at, S.JUMP)
    r.last = at
    -- A door takes it along only with its foe. Moved with no player there: a script or the server did it.
    if jumped and not seen(at, eyes, S.JUMP) then rows[id] = nil; return 'forget' end
    if fighting then r.foe = now; return nil end
    if now - r.foe < S.CALM then return nil end
    if within(r.from, at, S.WALKS) then rows[id] = nil; return 'forget' end
    if not seen(at, eyes, S.UNSEEN) then
        if seen(r.from, eyes, S.UNSEEN) then return nil end -- nor does it appear before anybody
        return 'home'
    end
    if not (at.out and r.from.out) or now < r.leg then return nil end
    r.leg = now + S.CALM
    local d = flat(r.from, at)
    local k = math.min(S.LEG, d) / d
    return 'walk', { x = at.x + (r.from.x - at.x) * k, y = at.y + (r.from.y - at.y) * k, z = at.z }
end

return S
