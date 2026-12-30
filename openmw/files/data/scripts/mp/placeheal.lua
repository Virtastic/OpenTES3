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
-- checks in a row, AT REST (moved REST or less since the last check: a body still falling is not
-- judged), is put back on its placement with a line said. At most MAX_HEALS in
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
-- OT3-1063 finding 027: units the body may move between two checks and still be AT REST. A body
-- still falling is not judged: Tarhiel ("agronian guy"), whom Morrowind.esm's fallingScript drops
-- from his platform over Seyda Neen (3132) to die at its foot, was read 400+ u under his spot while
-- he fell and at z 668 (the terrain there is 664: his landing) at the next check, and put back on
-- the platform (live, release 3c, 2026-12-01 11:17:37 UTC); the kill was counted at 11:17:40, after
-- a second fall in front of the player. A body that lands is judged at rest only at the check
-- after, by which time a lethal landing has killed it (a dead body is never judged). A body that
-- fell through a floor (Blatta Hateria in the harbour) lies still: it is judged as before. 2 s of
-- falling covers far more than REST; a swimmer's bob or a settle less.
placeheal.REST = 24
-- Finding 2901: ONE THAT STANDS ON ITS SPOT AND NOWHERE ELSE (`still`: outdoors, AiWander 0, no script, sent by
-- nobody, no fight). Off a platform or a pier there is no "straight under it": from Darvame Hleran's spot the
-- nearest way down lies 96 units off, and at its foot a slope runs into the water. No line and no script of the
-- three files sends one of these people to a place near and below its own. One that walks (back, after a fight)
-- is not judged: REST counts flat too.
placeheal.STILL_FLAT = 1024 -- units (flat): the foot of the highest strider platform, and the slope below it
placeheal.WET = 64 -- units below a dry spot, for one that stands in the water: twice a step
placeheal.MAX_HEALS = 3
placeheal.HEAL_WINDOW = 120

local rows = {} -- key -> { n = checks fallen in a row, heals = { t... }, gaveUp = bool }

-- Is `body` fallen from `placed`? Returns (fallen, drop).
--   swimming: the engine says the body swims; water: its cell's water level, or nil (none);
--   still: it never leaves its spot by itself (above)
function placeheal.fallen(body, placed, swimming, water, still)
    if type(body) ~= 'table' or type(placed) ~= 'table' then return false, 0 end
    local bx, by, bz, px, py, pz = body.x, body.y, body.z, placed.x, placed.y, placed.z
    if type(bx) ~= 'number' or type(by) ~= 'number' or type(bz) ~= 'number'
        or type(px) ~= 'number' or type(py) ~= 'number' or type(pz) ~= 'number' then return false, 0 end
    local drop = pz - bz
    local dx, dy = bx - px, by - py
    if still == true and dx * dx + dy * dy <= placeheal.STILL_FLAT * placeheal.STILL_FLAT then
        return drop >= placeheal.DROP
            or drop >= placeheal.WET and type(water) == 'number' and bz < water and pz > water, drop
    end
    if drop < placeheal.DROP then return false, drop end
    if dx * dx + dy * dy > placeheal.FLAT * placeheal.FLAT then return false, drop end
    if swimming == true and (type(water) ~= 'number' or pz > water) then return true, drop end
    return drop >= placeheal.DEEP, drop
end

-- One check for NPC `key` at real time `now`. `body`/`placed` nil (dead, mid-teleport, in
-- combat: the caller's reading) judges nothing and restarts the run.
-- Returns 'heal' (put it back on `placed` now), 'gaveup' (said once: the cap is spent), or nil;
-- and the drop.
function placeheal.judge(key, now, body, placed, swimming, water, still)
    local fallen, drop = placeheal.fallen(body, placed, swimming, water, still)
    local r = rows[key]
    if not fallen then
        if r then
            r.n, r.z = 0, nil
            if #r.heals == 0 then rows[key] = nil end -- nothing to remember: the table stays small
        end
        return nil, drop
    end
    if not r then
        r = { n = 0, heals = {} }
        rows[key] = r
    end
    -- Still falling (or moving) since the last check: this reading starts the run (REST, above).
    if r.z ~= nil and (math.abs(body.z - r.z) > placeheal.REST
        or still == true and math.max(math.abs(body.x - r.x), math.abs(body.y - r.y)) > placeheal.REST) then r.n = 0 end
    r.x, r.y, r.z = body.x, body.y, body.z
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
    r.n, r.z = 0, nil
    return 'heal', drop
end

-- OT3-903: A POSE THAT PUTS A PLACED NPC UNDER ITS OWN SPOT, judged before the body is there
-- (a grant's snapshot pose, a relayed move): fallen() without the engine's swimming reading, so
-- a pose under the cell's water counts as a swim there. Returns (under, drop).
function placeheal.underSpot(pose, placed, water, still)
    if type(pose) ~= 'table' or type(pose.z) ~= 'number' then return false, 0 end
    return placeheal.fallen(pose, placed, type(water) == 'number' and pose.z < water, water, still)
end

-- OT3-903: WHAT LAST MOVED IT. The drop that OT3-890 heals is in no kept log, and from the code
-- it is either a body that fell (no mp move before it) or a move that put it there: the grant's
-- snapshot, the dialogue face-turn (an onGround trace), a scripted or cell-change move relayed by
-- the server, a puppet snap. Each move of a content NPC by the mp scripts on the holder is noted
-- here (fromZ: where the body was; toZ: where it went, nil until an onGround move lands), and
-- the "fell off its spot" line says the last one, so the next run's peer log names the path.
placeheal.MOVE_KEEP = 120 -- seconds a move is remembered
placeheal.MOVE_CAP = 512 -- moves remembered at once (a grant notes every actor of its cell)
local moves = {} -- key -> { source, at, fromZ, toZ }
local moveCount = 0

function placeheal.noteMove(key, now, source, fromZ, toZ)
    if key == nil or type(now) ~= 'number' then return end
    if moves[key] == nil then
        if moveCount >= placeheal.MOVE_CAP then
            for k, m in pairs(moves) do
                if now - m.at > placeheal.MOVE_KEEP then moves[k] = nil; moveCount = moveCount - 1 end
            end
            if moveCount >= placeheal.MOVE_CAP then moves = {}; moveCount = 0 end
        end
        moveCount = moveCount + 1
    end
    moves[key] = { source = tostring(source), at = now,
        fromZ = type(fromZ) == 'number' and fromZ or nil, toZ = type(toZ) == 'number' and toZ or nil }
end

-- An onGround move has landed: where the trace put the body.
function placeheal.noteLanded(key, toZ)
    local m = moves[key]
    if m and type(toZ) == 'number' then m.toZ = toZ end
end

local function z0(v) return v and string.format('%.0f', v) or '?' end

-- The clause for the line: the last move and how long ago, or that nothing moved it (a fall).
function placeheal.lastMove(key, now)
    local m = moves[key]
    if not m or type(now) ~= 'number' or now - m.at > placeheal.MOVE_KEEP then
        return string.format('no mp move in the last %ss: it fell', tostring(placeheal.MOVE_KEEP))
    end
    return string.format('last mp move: %s %.1fs ago, z %s -> %s', m.source, now - m.at, z0(m.fromZ), z0(m.toZ))
end

function placeheal.moveRows() return moveCount end

-- How many times NPC `key` was put back inside the window (for the line said).
function placeheal.heals(key)
    return rows[key] and #rows[key].heals or 0
end

-- The cell is no longer ours (revoked, unloaded): its NPCs' rows go.
function placeheal.forget(key)
    rows[key] = nil
    if moves[key] ~= nil then moves[key] = nil; moveCount = moveCount - 1 end
end

function placeheal.size()
    local n = 0
    for _ in pairs(rows) do n = n + 1 end
    return n
end

return placeheal
