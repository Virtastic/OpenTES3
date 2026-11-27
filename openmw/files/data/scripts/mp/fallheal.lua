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
-- there for it) is said once and held, rather than teleported up and down forever.
--
-- OT3-916: HELD, NEVER LEFT TO DROWN. s712 on 871d1e5d: both avatars fell at (1686,-481) in
-- Manor District, OT3-895 put each back three times a minute onto its owner's pose (which the
-- body fell from again), then "left where it is" -- and A's drowned there over 3.5 min (peer hp
-- 335 -> 16) while A's client stood dry at z 780; the peer's hp is the player's, so the player
-- died standing dry. The retail collision explains the drop: in_moldcave2_s_05 at
-- (2048,-768,896) rot 270 has its floor at z ~885 over (1686,-483) and a ceiling at ~990, so a
-- pose at z 780-803 is under the floor, inside the rock, and a real physics body falls out of
-- it (at (1536,-281) that floor is z 770, at (1836,-481) z 789: both held). Three changes:
--  * the put-back goes on a FLOOR the body can stand on: avatar.lua casts rays down around the
--    owner's pose (candidates, pickFloor), nearest ring first; failing that, on the last spot
--    in this cell where the body stood still in its owner's reach (safeSpot); failing that, on
--    the owner's pose as before;
--  * the cap no longer gives up: 'hold' is said once, and the heals come back with the window;
--  * an avatar whose owner's declared feet are above the cell's water (ownerDry) is held dry
--    by the engine (mp.setAvatarDry: actors.cpp updateDrowning keeps its breath full), so a
--    body the peer's physics lost under a floor never drowns a player who is not in water.
--
-- Pure: no engine requires, so the Lua runner drives it with plain tables.
local fallheal = {}

fallheal.EVERY = 1 -- seconds between checks
fallheal.DROP = 300 -- units below the owner's pose: no placement leaves a body that far down
fallheal.CONFIRM = 2 -- checks in a row, the owner's pose unchanged
fallheal.MAX_HEALS = 3
fallheal.HEAL_WINDOW = 60

fallheal.STILL = 16 -- units: a body that moved less than this between two checks stands (a safe spot)
fallheal.SAFE_RANGE = 1024 -- flat units: a safe spot farther than this from the owner is not used

-- The floor search (avatar.lua runs the rays; these say where and what counts).
fallheal.RINGS = { 0, 64, 128, 192, 256 } -- flat radii around the owner's pose
fallheal.DIRS = 8 -- candidates per ring above 0
fallheal.RAY_TOP = 160 -- a ray starts this far above the owner's feet (a floor the owner is under)
fallheal.RAY_BOTTOM = 200 -- ...and ends this far below them (a step down)
fallheal.HEADROOM = 120 -- units clear above a floor for a body to stand there

local rows = {} -- id -> { n = checks below, ox, oy, oz = owner pose at the last check, heals = {t...}, held = bool,
--                   bz = body z at the last check, key = cell key, safe = {x,y,z}, safeUsed = bool }

local function samePose(r, owner)
    return r.ox == owner.x and r.oy == owner.y and r.oz == owner.z
end

-- One check for avatar `id` at real time `now`.
--   body:  { x, y, z } where the body is, or nil (no body, no cell, mid-teleport: nothing judged)
--   owner: { x, y, z } the owner's last declared pose, or nil
--   ok:    the body is alive and in its owner's cell (the caller's reading)
--   key:   the owner's cell key (a safe spot belongs to one cell), optional
-- Returns 'heal' (put it back now), 'hold' (said once: the cap is spent, the body is held dry
-- until the window lets the heals run again), or nil.
function fallheal.judge(id, now, body, owner, ok, key)
    if not (body and owner and ok) or type(body.z) ~= 'number' or type(owner.z) ~= 'number' then
        if rows[id] then rows[id].n = 0; rows[id].bz = nil end -- the run restarts; the heal count stays
        return nil
    end
    local r = rows[id] or { n = 0, heals = {} }
    rows[id] = r
    if r.key ~= key then r.key, r.safe, r.safeUsed, r.bz = key, nil, nil, nil end -- another cell
    local prevZ = r.bz
    r.bz = body.z
    local below = owner.z - body.z >= fallheal.DROP
    if not below then
        r.n = 0
        r.ox, r.oy, r.oz = owner.x, owner.y, owner.z
        -- OT3-916: a body that stood still within its owner's reach marks a SAFE SPOT.
        if prevZ and math.abs(body.z - prevZ) < fallheal.STILL then
            r.safe = { x = body.x, y = body.y, z = body.z }
            r.safeUsed = nil
        end
        return nil
    end
    if r.safeUsed then r.safe, r.safeUsed = nil, nil end -- it fell from the safe spot too: not safe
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
        if r.held then return nil end
        r.held = true
        return 'hold'
    end
    r.held = false
    keep[#keep + 1] = now
    r.n = 0
    return 'heal'
end

-- How many times avatar `id` was put back inside the window (for the line said).
function fallheal.heals(id)
    return rows[id] and #rows[id].heals or 0
end

-- OT3-916: the last spot in cell `key` where avatar `id` stood still within reach of its owner,
-- or nil: none, another cell, too far from `owner` (flat SAFE_RANGE), or one it fell from.
-- Marks it used: a fall before the body stands there again forgets it.
function fallheal.safeSpot(id, key, owner)
    local r = rows[id]
    if not (r and r.safe and r.key == key and owner) then return nil end
    local dx, dy = r.safe.x - owner.x, r.safe.y - owner.y
    if dx * dx + dy * dy > fallheal.SAFE_RANGE * fallheal.SAFE_RANGE then return nil end
    r.safeUsed = true
    return { x = r.safe.x, y = r.safe.y, z = r.safe.z }
end

-- OT3-916: where avatar.lua casts its rays: the owner's spot first, then rings outward.
-- Each candidate is { x, y, ring = radius, top = ray start z, bottom = ray end z }.
function fallheal.candidates(owner)
    local out = {}
    for _, r in ipairs(fallheal.RINGS) do
        local n = r == 0 and 1 or fallheal.DIRS
        for i = 0, n - 1 do
            local a = (i / n) * 2 * math.pi
            out[#out + 1] = { x = owner.x + r * math.cos(a), y = owner.y + r * math.sin(a), ring = r,
                top = owner.z + fallheal.RAY_TOP, bottom = owner.z - fallheal.RAY_BOTTOM }
        end
    end
    return out
end

-- OT3-916: the floor to stand the body on, from the casts: casts[i] answers candidates[i] with
-- { floor = z of the first surface the down-ray met (nil: none), clear = nothing within HEADROOM
-- above it }. The nearest ring with a clear floor wins; in a ring, the floor closest in height
-- to the owner's feet. Returns { x, y, z } or nil (no floor near: the caller falls back).
function fallheal.pickFloor(owner, cands, casts)
    local best, bestRing, bestDz
    for i, c in ipairs(cands) do
        local h = casts[i]
        if h and type(h.floor) == 'number' and h.clear == true then
            local dz = math.abs(h.floor - owner.z)
            if not best or c.ring < bestRing or (c.ring == bestRing and dz < bestDz) then
                best, bestRing, bestDz = { x = c.x, y = c.y, z = h.floor }, c.ring, dz
            end
        end
    end
    return best
end

-- OT3-916: is the owner out of the water by its own game's word? Its declared feet at or above
-- the cell's water less WADE (a body standing there has its head well above the surface), or a
-- cell with no water. False when the owner's pose is unknown: the engine's rule then stands.
fallheal.WADE = 64
function fallheal.ownerDry(owner, waterLevel)
    if not (owner and type(owner.z) == 'number') then return false end
    if type(waterLevel) ~= 'number' then return true end
    return owner.z >= waterLevel - fallheal.WADE
end

-- OT3-943: THE OWNER'S OWN WATER. A water lever (Tribunal's Forgotten Sewer crank, the Temple
-- Sewers West torch lever) moves the water of the character who pulled it only: their client runs
-- the script (DECISIONS-V2 OT3-943) and declares the level it shows (ownwater.lua, CellWater);
-- the server hands it to the peer (AvatarWater). `declared` = { key, level } as the peer last
-- heard it; the level counts only for the cell the owner declared it in, while the body stands
-- there too. Nil: the cell's own water.
function fallheal.ownerWaterLevel(declared, ownerKey, inCell)
    if not (declared and inCell == true and type(ownerKey) == 'string' and declared.key == ownerKey) then return nil end
    if type(declared.level) ~= 'number' or declared.level ~= declared.level then return nil end
    return declared.level
end

-- The avatar's body is gone: its row too.
function fallheal.forget(id)
    rows[id] = nil
end

return fallheal
