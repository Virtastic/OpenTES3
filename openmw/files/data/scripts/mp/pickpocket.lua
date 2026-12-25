-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-386: THE HOLDER ROLLS A PICKPOCKET. The thief's engine rolls detection against its puppet
-- of the NPC (a mirror of the stats), and a modified client never rolls at all. For every take
-- from a pickpocket window the server (core/pickpocket.ts) asks the holder of the cell:
--
--   PickpocketRoll {ref|net, cellKey, vphase?, by = the thief's player id, itemId, n, rollId}
--
-- and this answers with the engine's own formula (mwmechanics/pickpocket.cpp Pickpocket::pick),
-- read from the AUTHORITATIVE actor and the thief's avatar (avatar.lua mirrors the thief's
-- attributes, skills and fatigue onto it):
--
--   PickpocketVerdict {rollId, detected, chance}     chance = the percent an undetected take had
--   PickpocketVerdict {rollId, unrolled = true, why} the actor or the avatar is not here
local core = require('openmw.core')
local types = require('openmw.types')
local mp = require('openmw.mp')

local actors = require('scripts.mp.actors')
local worldmp = require('scripts.mp.world')

local pickpocket = { handlers = {} }

local function gmst(name, default)
    local ok, v = pcall(core.getGMST, name)
    return (ok and type(v) == 'number') and v or default
end

-- C++ int(): toward zero.
local function trunc(x) return x >= 0 and math.floor(x) or math.ceil(x) end

-- CreatureStats::getFatigueTerm.
local function fatigueTerm(a)
    local ok, f = pcall(function() return types.Actor.stats.dynamic.fatigue(a) end)
    local norm = 1
    if ok and f then
        local max = (f.base or 0) + (f.modifier or 0)
        if math.floor(max) ~= 0 then norm = math.max(0, (f.current or 0) / max) end
    end
    return gmst('fFatigueBase', 1.25) - gmst('fFatigueMult', 0.5) * (1 - norm)
end

local function stat(fn, a)
    local ok, v = pcall(function() return fn(a).modified end)
    return (ok and type(v) == 'number') and v or 0
end

local function sneakOf(a)
    return stat(types.NPC.stats.skills.sneak, a)
end

-- Pickpocket::getChanceModifier.
local function chanceModifier(a, add)
    local A = types.Actor.stats.attributes
    return (add + 0.2 * stat(A.agility, a) + 0.1 * stat(A.luck, a) + sneakOf(a)) * fatigueTerm(a)
end
pickpocket.chanceModifier = chanceModifier

local ITEM_TYPES = { 'Weapon', 'Armor', 'Clothing', 'Book', 'Ingredient', 'Potion', 'Apparatus',
    'Lockpick', 'Probe', 'Repair', 'Light', 'Miscellaneous' }

-- The value of one `itemId`: the victim's own stack first, else the record.
local function valueOf(victim, itemId)
    local ok, v = pcall(function()
        local item = types.Actor.inventory(victim):find(itemId)
        if item then return item.type.record(item).value end
    end)
    if ok and type(v) == 'number' then return v end
    for _, name in ipairs(ITEM_TYPES) do
        local t = types[name]
        local okr, rec = pcall(function() return t and t.record(itemId) end)
        if okr and rec and type(rec.value) == 'number' then return rec.value end
    end
    return 0
end

-- Pickpocket::getDetected. `rand` returns 0..99 (Misc::Rng::roll0to99). Returns detected, chance.
function pickpocket.roll(thief, victim, valueTerm, rand)
    local x = chanceModifier(thief, 0)
    local y = chanceModifier(victim, valueTerm)
    local t = 2 * x - y
    local pcSneak = sneakOf(thief)
    local minC = gmst('iPickMinChance', 5)
    local maxC = gmst('iPickMaxChance', 75)
    local limit
    if minC ~= 0 and t < pcSneak / minC then limit = trunc(pcSneak / minC)
    else limit = trunc(math.min(maxC, t)) end
    local r = rand()
    return r > limit, math.max(0, math.min(100, limit + 1))
end

pickpocket.handlers.MP_PickpocketRoll = function(data)
    if not mp.isSystem() then return end -- only the holder rolls
    local rollId = data.rollId
    if type(rollId) ~= 'number' then return end
    local victim = actors.actorOf(data)
    local thief = data.by ~= nil and actors.playerObjOf(data.by) or nil
    if not victim or not thief then
        mp.sendEvent('PickpocketVerdict', { rollId = rollId, unrolled = true, why = victim and 'no-avatar' or 'no-actor' })
        return
    end
    local itemId = worldmp.toLocal(tostring(data.itemId or ''))
    local n = tonumber(data.n) or 1
    local valueTerm = 10 * gmst('fPickPocketMod', 0.3) * valueOf(victim, itemId) * n
    local detected, chance = pickpocket.roll(thief, victim, valueTerm, function() return math.random(0, 99) end)
    -- Finding 2063: who lies knocked out notices nothing (PickpocketItemModel::onTakeItem rolls no dice for them).
    local okK, floored = pcall(function() return mp.isFloored(victim) end)
    if okK and floored == true then detected, chance = false, 100 end
    mp.sendEvent('PickpocketVerdict', { rollId = rollId, detected = detected, chance = chance })
end

return pickpocket
