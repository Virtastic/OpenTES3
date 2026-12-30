-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
-- OT3-1063 (finding 012): WHAT ANOTHER BODY'S MAGIC SHOWS ON THIS SCREEN.
--
-- Vanilla shows an effect landing with playEffects (mwmechanics/spellcasting.cpp): the effect's hit
-- sound (or its school's), and its hit static -- once, or for the whole duration when the effect is
-- a ContinuousVfx one (the shields' sheath, a burning body's flames, levitation's shimmer). On a copy
-- (a friend's puppet, an NPC's) neither ever played:
--   * the relayed effects (invisibility, light, levitate... global.lua MP_AvatarActiveSpells,
--     actors.lua MP_ActorEffects) are added with activeSpells:add, and the engine skips playEffects
--     for every Lua-added spell (Flag_Lua, spelleffects.cpp): no burst, and no loop until the
--     body's animation happened to be rebuilt;
--   * the ContinuousVfx effects that are never relayed, because applying them to a copy changes
--     the copy (a Shield's armour, an elemental shield's damage back on whoever strikes it, a
--     damage effect that the puppet seam would forward to the owner a second time), showed
--     nothing at all: a friend under Fire Shield did not burn on anyone else's screen.
-- So the relays now also tell the copy (puppet.lua MP_EffectFx) what to SHOW: a burst for the
-- applied effects of a fresh add (sound and static, the static looping under the effect's own id,
-- which the engine's updateContinuousVfx removes when the applied effect ends), and a glow for the
-- GLOW_ONLY effects (their looping static under its own id, nothing applied), dropped by the
-- relay's remove or, if that never comes, when the record's longest duration has run out.
--
-- Pure: records are handed in, so the runner tests this without an engine.
local M = {}

-- The ContinuousVfx effects of vanilla's hardcoded table (components/esm3/loadmgef.cpp: indexes 3-6,
-- 14-16, 18, 23, 27, 58) that a copy must never be given. Levitate (10) is the other one, and it is
-- applied (the streamed pose has to be read as a flier's).
M.GLOW_ONLY = {
    shield = true, fireshield = true, lightningshield = true, frostshield = true,
    firedamage = true, shockdamage = true, frostdamage = true,
    drainhealth = true, damagehealth = true, poison = true, soultrap = true,
}
-- The vfx id a glow is shown under: not an effect id, so updateContinuousVfx (which drops a looping
-- effect whose id names an effect the body is not under) leaves it to us.
M.GLOW_PREFIX = 'mpglow:'
-- A glow's lifetime past the record's longest duration (the add was relayed a moment after the
-- cast), and the cap for a record with no duration known.
M.TTL_MARGIN = 2
M.TTL_MAX = 600
-- OT3-3667: how long a glow named by the simulator's word stands by itself, before the relay of the spell carries it.
M.FLASH_GLOW_S = 1

-- The record with the effects of an id the engine names a running effect by (nil when none has any): a spell,
-- an enchantment, a potion; and (finding 1370) the ITEM for a ring, an amulet, a scroll or a blade, the
-- ingredient for one eaten. Unknown here, a healing ring healed twice (bars and mirror), and nobody else saw
-- the Invisibility, Levitate, Light or shield an item gave.
M.ENCHANTED_TYPES = { 'Book', 'Clothing', 'Weapon', 'Armor' }
function M.recordOf(core, types, localId)
    local rec
    pcall(function()
        rec = core.magic.spells.records[localId]
            or core.magic.enchantments.records[localId]
            or (types.Potion.record and types.Potion.record(localId))
    end)
    if rec and rec.effects then return rec end
    for _, name in ipairs(M.ENCHANTED_TYPES) do
        local T = types[name]
        local ok, item = pcall(function() return T and T.record(localId) end)
        if ok and item and type(item.enchant) == 'string' and item.enchant ~= '' then
            local okE, ench = pcall(function() return core.magic.enchantments.records[item.enchant] end)
            return okE and ench and ench.effects and ench or nil
        end
    end
    local okI, ingr = pcall(function() return types.Ingredient and types.Ingredient.record(localId) end)
    return okI and ingr and ingr.effects and ingr or nil
end

local function effectAt(rec, i)
    return type(i) == 'number' and rec and rec.effects and rec.effects[i + 1] or nil
end

-- The record's effects at the zero-based `indexes`, by kind: `applied` (effect ids in the set
-- `appliedSet`, which the relay adds to the copy) and `glow` (GLOW_ONLY ids). Each id once.
function M.split(rec, indexes, appliedSet)
    local applied, glow, seen = {}, {}, {}
    for _, i in ipairs(indexes or {}) do
        local e = effectAt(rec, i)
        local id = e and e.id
        if id and not seen[id] then
            seen[id] = true
            if appliedSet and appliedSet[id] then
                applied[#applied + 1] = id
            elseif M.GLOW_ONLY[id] then
                glow[#glow + 1] = id
            end
        end
    end
    return applied, glow
end

-- OT3-2684: the others, each id once: neither applied to a copy nor glowing on it, but a light and a sound where they
-- land (Restore Health, Fortify Strength). A copy may show that only for what its owner did themselves, or it shows
-- twice: what another cast on them already burst where it struck. A potion (or a thing eaten) is always their own doing; a
-- spell is if the copy saw them cast it (landsHere: `cast` = the last one, { id, at }).
M.CAST_LANDS_S = 5
function M.landed(rec, indexes, appliedSet)
    local out = {}
    for _, id in ipairs(M.idsAt(rec, indexes)) do
        if not M.GLOW_ONLY[id] and not (appliedSet and appliedSet[id]) then out[#out + 1] = id end
    end
    return out
end
function M.landsHere(landed, cast, now)
    return landed.potion == true or (cast.id == landed.key and now - (cast.at or -M.CAST_LANDS_S) < M.CAST_LANDS_S)
end

-- OT3-2714: a spell that has run this long was not cast before our eyes: whoever comes now sees what lasts of it (the
-- shimmer of a levitation, a shield) and neither the flash nor the sound of its casting. The holder looks at a body's
-- spells about three times a second (actors.lua effectsBeat).
M.CAST_BEFORE_S = 3
function M.castBefore(elapsed)
    return type(elapsed) == 'number' and elapsed > M.CAST_BEFORE_S
end

-- Finding 1893: WHAT THE WORLD LAID ON OUR OWN BODY (an enemy's touch or blade, a friend's healing hand). The struck player
-- saw and heard nothing of it. Each effect once, { id, lasts }. A bolt burst where it struck already (showCosmeticBoltHit):
-- of those only what lasts is shown, a body on fire.
function M.onSelf(rec, indexes, targetRange)
    local out, seen = {}, {}
    for _, i in ipairs(indexes or {}) do
        local e = effectAt(rec, i)
        if e and e.id and not seen[e.id] then
            seen[e.id] = true
            out[#out + 1] = { id = e.id, lasts = targetRange ~= nil and e.range == targetRange or nil }
        end
    end
    return out
end

-- Vanilla's playEffects on `self` (a local script's own body). The caller hands in core and types.
M.landedOnUs = {} -- how often each effect was shown on us (player.lua MP_SelfLanded)
function M.effectRecord(core, id)
    local rec
    pcall(function() rec = core.magic.effects.records[id] end)
    return rec
end
function M.hitModel(types, eff)
    local static = types.Static.record((eff.hitStatic and eff.hitStatic ~= '') and eff.hitStatic or 'VFX_DefaultHit')
    return static and static.model
end
function M.playHitSound(core, self, eff)
    local snd = eff.hitSound
    if not snd or snd == '' then
        local skill = core.stats.Skill.records[eff.school]
        snd = skill and skill.school and skill.school.hitSound
    end
    if snd and snd ~= '' then core.sound.playSound3d(snd, self) end
end
-- `once`: also an effect that would burn on is shown one time through (a body that is dead).
function M.playBurst(core, types, self, id, before, once)
    local eff = M.effectRecord(core, id)
    if not eff or (before and eff.continuousVfx ~= true) then return end -- OT3-2714: cast before we came: only what lasts
    if not before then pcall(M.playHitSound, core, self, eff) end
    pcall(function()
        local model = M.hitModel(types, eff)
        local okA, anim = pcall(require, 'openmw.animation') -- a local script's package: global.lua loads this file too
        if model and okA then
            anim.addVfx(self, model,
                { loop = eff.continuousVfx == true and not once, vfxId = id, particleTextureOverride = eff.particle })
        end
    end)
end

-- OT3-3607: a body takes a spell in or throws it back: the original's one picture for each, without a sound. True: it was one.
M.TURNED = { absorb = 'VFX_Absorb', reflect = 'VFX_Reflect' }
function M.showTurned(types, self, k)
    local id = M.TURNED[k]
    if not id then return false end
    pcall(function()
        local static = types.Static.record(id)
        local okA, anim = pcall(require, 'openmw.animation') -- as in playBurst
        if okA and static and static.model then anim.addVfx(self, static.model, { loop = false, vfxId = 'mp_' .. k }) end
    end)
    return true
end
-- On our own body (player.lua). `due(id, told)`: mp.flashDue. A spell of ours that is thrown back has two messengers here as
-- well: the spell itself (landed: what lasts of it, and a touch in full) and the simulator's word (told).
function M.landOnUs(core, types, self, e, due)
    M.playBurst(core, types, self, e.id, e.lasts == true or not due(e.id, false))
end
function M.toldOnUs(core, types, self, data, due)
    if type(data) ~= 'table' or M.showTurned(types, self, data.k) then return end
    for _, id in ipairs(type(data.fx) == 'table' and data.fx or {}) do
        local eff = type(id) == 'string' and M.effectRecord(core, id)
        if eff and due(id, true) then
            if eff.continuousVfx == true then pcall(M.playHitSound, core, self, eff) -- the burning comes with the spell itself
            else M.playBurst(core, types, self, id) end
        end
    end
end

-- The zero-based indexes of the GLOW_ONLY effects among `indexes` (what a holder sends as `glow`).
function M.glowIndexes(rec, indexes)
    local out = {}
    for _, i in ipairs(indexes or {}) do
        local e = effectAt(rec, i)
        if e and e.id and M.GLOW_ONLY[e.id] then out[#out + 1] = i end
    end
    return out
end

-- The effect ids at `indexes` (each once).
function M.idsAt(rec, indexes)
    local out, seen = {}, {}
    for _, i in ipairs(indexes or {}) do
        local e = effectAt(rec, i)
        if e and e.id and not seen[e.id] then seen[e.id] = true; out[#out + 1] = e.id end
    end
    return out
end

-- OT3-2681: WHAT A CAST SHOWS ON ITS CASTER, as CastSpell::playSpellCastingEffects and character.cpp do: every
-- casting picture among the spell's effects once, and on both hands a glow in the colour of the LAST effect.
-- modelOf(id) is the model of a static. A list of { model, id, particle, bone }.
M.HANDS = { 'Bip01 L Hand', 'Bip01 R Hand' }
function M.castPictures(effects, modelOf)
    local out, seen, last = {}, {}, nil
    for _, e in ipairs(effects or {}) do
        local eff = e.effect
        if eff then
            last = eff
            local model = modelOf(eff.castStatic and eff.castStatic ~= '' and eff.castStatic or 'VFX_DefaultCast')
            if model and not seen[model] then
                seen[model] = true
                out[#out + 1] = { model = model, id = eff.id, particle = eff.particle }
            end
        end
    end
    local hands = last and modelOf('VFX_Hands')
    for _, bone in ipairs(hands and M.HANDS or {}) do
        out[#out + 1] = { model = hands, id = '', particle = last.particle, bone = bone }
    end
    return out
end

-- How long a glow of the effects at `indexes` may show: the longest duration plus the margin,
-- capped; TTL_MAX when no duration is known.
function M.ttlOf(rec, indexes)
    local d = nil
    for _, i in ipairs(indexes or {}) do
        local e = effectAt(rec, i)
        if e and type(e.duration) == 'number' and e.duration > 0 then d = math.max(d or 0, e.duration) end
    end
    if not d then return M.TTL_MAX end
    return math.min(M.TTL_MAX, d + M.TTL_MARGIN)
end

-- THE GLOW BOOK a copy keeps: one entry per relayed instance { key = record id, ids, exp }. Two
-- Fire Shields are two entries; the first one's remove leaves the second's glow on.
function M.newBook() return { list = {} } end

function M.bookAdd(book, key, ids, exp)
    if type(key) ~= 'string' or type(ids) ~= 'table' or #ids == 0 then return end
    book.list[#book.list + 1] = { key = key, ids = ids, exp = exp }
end

-- One instance of `key` (the oldest), as the relays remove one instance per expiry.
function M.bookRemove(book, key)
    for k, e in ipairs(book.list) do
        if e.key == key then table.remove(book.list, k); return true end
    end
    return false
end

-- The ids that should glow at `now` (expired entries are dropped).
function M.bookWanted(book, now)
    local want, keep = {}, {}
    for _, e in ipairs(book.list) do
        if not e.exp or e.exp > now then
            keep[#keep + 1] = e
            for _, id in ipairs(e.ids) do want[id] = true end
        end
    end
    book.list = keep
    return want
end

-- What to start and stop to go from the `shown` set to the `wanted` one (sorted: a stable order).
function M.diff(shown, wanted)
    local add, remove = {}, {}
    for id in pairs(wanted) do if not shown[id] then add[#add + 1] = id end end
    for id in pairs(shown) do if not wanted[id] then remove[#remove + 1] = id end end
    table.sort(add); table.sort(remove)
    return add, remove
end

-- Finding 2147: THE ONE PERSON WHOSE SCRIPT WAITS TO BE HIDDEN (combat.kindRefusal lets such a spell land on him alone).
-- edras_oril asks on every page in the cell whether HE is unseen and writes MV_StrayedPilgrim there: a stranger's
-- Invisibility on him moved the quest of everybody who had met his friend. So he is hidden on the pages of whoever cast it
-- and of their party. `by` = the player who cast it (nil: nobody knows), `me` = the one at this page.
M.WAITS_TO_BE_HIDDEN = { ['edras oril'] = true }
function M.concernsUs(recordId, by, me, inParty)
    if by == nil or not M.WAITS_TO_BE_HIDDEN[string.lower(tostring(recordId))] then return true end
    return by == me or (inParty ~= nil and inParty(by) == true)
end

-- OT3-1453: how long a holder's active spell has already run (seconds), the largest over its
-- timed effects: the copy is added with `elapsed`, so it expires with the holder's and not a full
-- duration later. 0 when nothing is timed (or unreadable): exactly the old add.
function M.elapsedOf(sp)
    local best = 0
    pcall(function()
        for _, e in ipairs(sp.effects or {}) do
            local d, l = e.duration, e.durationLeft
            if type(d) == 'number' and type(l) == 'number' and d > l then best = math.max(best, d - l) end
        end
    end)
    return best
end

-- OT3-1453: what a copy does with one ActorEffects message. `relayed` = the record ids this client
-- added to the copy from earlier messages (and still holds); `named` = the ids in data.add.
-- A `full` message is the holder's WHOLE visible set: every relayed id it does not name is gone on
-- the holder (expired or dispelled while we were away, or a remove we never got) and is dropped.
-- An id already relayed and still on the copy is not added again (the holder re-sends its set).
-- Returns the ids to add and the ids to drop, sorted.
function M.plan(relayed, onCopy, named, full, removed)
    local add, drop, seen, want = {}, {}, {}, {}
    for _, id in ipairs(named or {}) do want[id] = true end
    for _, id in ipairs(named or {}) do
        if not seen[id] then
            seen[id] = true
            if not (relayed[id] and onCopy[id]) then add[#add + 1] = id end
        end
    end
    local dropSet = {}
    if full then for id in pairs(relayed) do if not want[id] then dropSet[id] = true end end end
    for _, id in ipairs(removed or {}) do if not want[id] then dropSet[id] = true end end
    for id in pairs(dropSet) do drop[#drop + 1] = id end
    table.sort(add); table.sort(drop)
    return add, drop
end

-- OT3-2680: WHO IS A SUMMON. The engine flashes a light where a summoned creature comes and where it goes
-- (summoning.cpp, Actors::cleanupSummonedCreature), and it does so on the peer, which has no screen; a client is
-- only told of a creature placed and a creature gone. The creatures of the Summon effects have records of their own
-- (the settings summoning.cpp reads): retail places them nowhere, in no levelled list and by no script.
M.SUMMON_SETTINGS = { 'AncestralGhost', 'Bonelord', 'LeastBonewalker', 'CenturionSphere', 'Clannfear', 'Daedroth',
    'Dremora', 'Fabricant', 'FlameAtronach', 'FrostAtronach', 'GoldenSaint', 'GreaterBonewalker', 'Hunger', 'Scamp',
    'SkeletalMinion', 'StormAtronach', 'WingedTwilight', 'Creature01', 'Creature02', 'Creature03', 'Creature04', 'Creature05' }
function M.summonSet(getGMST)
    local set = {}
    for _, name in ipairs(M.SUMMON_SETTINGS) do
        local ok, id = pcall(getGMST, 'sMagic' .. name .. 'ID')
        if ok and type(id) == 'string' and id ~= '' then set[id:lower()] = true end
    end
    return set
end

return M
