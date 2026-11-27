-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-943: THE WATER THIS CHARACTER'S OWN GAME SHOWS (client, PLAYER context; player.lua).
-- A water lever's level is the character's who pulled it (DECISIONS-V2 OT3-943): Tribunal's
-- changeWater_-550_400 cranks (Old Mournhold: Forgotten Sewer, 0 -> 400 -> -550) and torch_lever
-- (Temple Sewers West, -1500 -> 850) run on this client only (script-class-overrides.json:
-- client) and move this engine's water. The sim peer's body of this player must read the same
-- water, or it drowns under water the player sees lowered (and the peer's hp is the player's).
-- So the client says what its own interior's water stands at: CellWater { cellKey, level } on a
-- change of STEP or more (read every EVERY s), on entering a wet interior, and every KEEPALIVE s
-- unchanged (a peer that restarted hears it again). Nothing is said in an exterior or a dry
-- interior: there the cell's own rule stands. The server hands it to the peer for this player's
-- avatar alone (core/ownwater.ts AvatarWater -> avatars.lua mp.setAvatarWater).
--
-- Pure: no engine requires, so the Lua runner drives it with plain tables.
local ownwater = {}

ownwater.EVERY = 1 -- seconds between reads
ownwater.STEP = 1 -- units: a smaller move is not news
ownwater.KEEPALIVE = 10 -- seconds: said again unchanged

local last = { key = nil, level = nil, at = -math.huge, readAt = -math.huge }

-- `cell`: { exterior = bool, hasWater = bool, level = number } for the player's cell now, or nil.
-- Returns the CellWater body to send now, or nil.
function ownwater.tick(now, key, cell)
    if now - last.readAt < ownwater.EVERY then return nil end
    last.readAt = now
    if not (key and cell) or cell.exterior or not cell.hasWater
        or type(cell.level) ~= 'number' or cell.level ~= cell.level or math.abs(cell.level) == math.huge then
        last.key, last.level = nil, nil
        return nil
    end
    local level = math.floor(cell.level + 0.5)
    local news = key ~= last.key or last.level == nil or math.abs(level - last.level) >= ownwater.STEP
        or now - last.at >= ownwater.KEEPALIVE
    if not news then return nil end
    last.key, last.level, last.at = key, level, now
    return { cellKey = key, level = level }
end

-- What was said last (the harness mirror, ownWater = "<cell>|<level>").
function ownwater.said()
    return last.key, last.level
end

function ownwater.reset()
    last = { key = nil, level = nil, at = -math.huge, readAt = -math.huge }
end

return ownwater
