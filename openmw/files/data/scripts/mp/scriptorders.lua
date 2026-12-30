-- Copyright (C) 2025-2026 Virtastic - https://virtastic.app
-- SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
--
-- OT3-291: A CLIENT-CLASS SCRIPT'S ORDERS, CARRIED OUT BY THE HOLDER. With [sharing]
-- scriptClasses on, a quest script that reads the player runs on that player's client only,
-- where the NPCs are AI-off puppets of the sim peer's actors. Its AiFollow, StartCombat, Cast,
-- SetFight, SetHealth ... is withheld from the puppet there (mwmp/puppets.hpp ordersPuppet),
-- checked by the server (core/scriptorders.ts) and arrives here, on the holder, as
--
--   ScriptOrder {ref|net, cellKey, kind, args, by = the reporting player, script?}
--
-- applied to the authoritative actor with "player" = THAT player's avatar (never another's: the
-- server sends only the reporter's id). The AI kinds go through the receiving half the dialogue
-- claims already use (actors.handlers.MP_ActorAI: travel, follow / escort of a player, combat
-- with a player), so a scripted escort is the same thing on the peer as a recruited one. What
-- only the actor's own script can write (AI settings, dynamic stats, spells, stopping one fight)
-- goes to companion.lua as MP_ScriptOrderSelf. A cast uses mp.castSpell, a resurrect
-- mp.resurrect, a werewolf mp.setWerewolf (OT3-1652), a drop mp.dropItem (OT3-1659),
-- an arm mp.armItem (OT3-1665).
local core = require('openmw.core')
local types = require('openmw.types')
local world = require('openmw.world')
local mp = require('openmw.mp')

local actors = require('scripts.mp.actors')
local combat = require('scripts.mp.combat')
local shared = require('scripts.mp.shared')

local scriptorders = { handlers = {} }

-- The actor a script names by record id ("AiFollow gidar", "StartCombat skaal_guard_a1"), on
-- this engine: the active actor with that record nearest the ordered one. Bounded by the
-- active-actor list (the cells around the players), never a world scan.
-- Finding 623: and one the ordered actor and the reporter (`avatar`) both see. Each character may
-- have a copy of the named actor (two escorts of J'Saddha on one road), and the nearest was
-- another character's: the hunters fell on B's slave for A's quest.
local function phaseTags(obj)
    local ok, tags = pcall(mp.refPhases, obj)
    return ok and tags or nil
end
local function nearestByRecord(recordId, near, avatar)
    local want = string.lower(tostring(recordId or ''))
    if want == '' then return nil end
    local best, bestD = nil, math.huge
    local nearTags, avatarTags = phaseTags(near), avatar and phaseTags(avatar) or nil
    local function seen(a)
        local t = phaseTags(a)
        return shared.phasesMeet(nearTags, t) and shared.phasesMeet(avatarTags, t)
    end
    for _, a in ipairs(world.activeActors) do
        local ok, rid = pcall(function() return a.recordId end)
        if ok and rid and string.lower(rid) == want and a ~= near and shared.oneSpace(a, near) and seen(a) then
            local okd, d = pcall(function() return (a.position - near.position):length() end)
            if okd and d < bestD then best, bestD = a, d end
        end
    end
    return best
end
scriptorders.nearestByRecord = nearestByRecord

local function isPlayer(target) return string.lower(tostring(target or '')) == 'player' end
-- Finding 055: is record `rid` in the list of actor record ids an order carries (lower case)?
function scriptorders.actorListed(list, rid)
    local want = string.lower(tostring(rid or ''))
    for _, v in pairs(list) do
        if string.lower(tostring(v)) == want then return true end
    end
    return false
end

local function toSelf(obj, data)
    pcall(function() obj:sendEvent('MP_ScriptOrderSelf', data) end)
end

-- What was done with the last order, for the scenarios (s-numbered harness checks read it).
local function mirror(s) pcall(function() mp.set('scriptOrder', s) end) end

-- Finding 630: ORDERS TO A COPY STILL BEING BUILT WAIT FOR IT. A fight a script orders makes the
-- character's own copy (OT3-358), and the script's next lines in the same frame (ModHealth,
-- BecomeWerewolf, SetFight) name that copy before it stands: they were dropped as `no-actor`, or
-- undone when the copy took its original's bars. In order, at most HELD_S, bounded.
local held, HELD_S, HELD_MAX = {}, 10, 64
-- Finding 1476: given again after a restart (`again`): this simulator may still be loading the place, and everybody's come at once.
-- They have places of their own: the server thinks them told, and nobody says them a third time.
local HELD_AGAIN_S, HELD_AGAIN_MAX = 60, 256
local function sameCopy(a, b)
    local ok, same = pcall(function() return a.vphase == b.vphase and a.net == b.net and (a.ref and a.ref.id) == (b.ref and b.ref.id) end)
    return ok and same
end
-- Finding 1474: ...and so does an order that comes before the simulator is told of the copy: the first leg of every walk
-- that makes one (Uryn Maren, Fargoth) was dropped, and the script waited for good for him to arrive.
function actors.copyToCome(data, now)
    -- Finding 2001: nor is anybody here while a simulator that has just started loads the cell.
    if data.vphase == nil then return not actors.standsHere(data) end
    local variants = require('scripts.mp.variants')
    return variants.building(data, now) or variants.unknown(data)
end
local function holdOrder(data)
    if data.vphase ~= nil and type(data.vphase) ~= 'string' then return false end
    -- Finding 2001: HELD_MAX for copies and as many for the rest, so that who never comes takes no copy's place.
    local wait, n, again, till = false, 0, data.again == true, 0
    for _, h in ipairs(held) do
        if (h.data.again == true) == again and (again or (h.data.vphase == nil) == (data.vphase == nil)) then n = n + 1 end
        if sameCopy(h.data, data) then wait, till = true, math.max(till, h.untilT) end -- whoever waits behind another waits as long
    end
    if n >= (again and HELD_AGAIN_MAX or HELD_MAX) then return false end
    local now = core.getRealTime()
    if not wait and not actors.copyToCome(data, now) then return false end
    held[#held + 1] = { data = data, untilT = math.max(till, now + (again and HELD_AGAIN_S or HELD_S)) }
    return true
end
scriptorders.heldCount = function() return #held end -- test handle
local applyOrder
-- Each look goes through all copies the simulator holds: 256 waiting cost 8 to 34 ms (measured), so many are looked at four times
-- a second. All together: a new order must not overtake an older one to the same person.
local nextLook, FEW, LOOK_S = 0, 32, 0.25
actors.heldOrdersTick = function()
    if not held[1] then return end
    local now, keep, go = core.getRealTime(), {}, {}
    if #held > FEW and now < nextLook and nextLook - now <= LOOK_S then return end
    nextLook = now + LOOK_S
    for _, h in ipairs(held) do
        if now <= h.untilT and actors.copyToCome(h.data, now) then keep[#keep + 1] = h else go[#go + 1] = h end
    end
    held = keep
    for _, h in ipairs(go) do
        pcall(h.walk and actors.handlers.MP_ActorAI or applyOrder, h.data)
    end
end
-- The same walk with script classes off, or from a line of dialogue: the page's claim, relayed as ActorAI (actors.lua).
function actors.holdWalk(data)
    if data.waited == true or not holdOrder(data) then return false end
    local again = { waited = true }
    for k, v in pairs(data) do again[k] = v end
    held[#held].data, held[#held].walk = again, true
    return true
end

-- Finding 2521: THE COPY GOT ANOTHER NAME WHILE ITS ORDERS WAITED. An order that makes the copy is often a fact of the quest as well,
-- and with it the character's world gets a new name: the server says so within a few ms, before the copy stands. What waits goes by it.
local function renameHeld(data)
    if type(data) ~= 'table' or type(data.phase) ~= 'string' or type(data.toPhase) ~= 'string' or data.phase == data.toPhase then return end
    local id = nil
    for _, h in ipairs(held) do
        if h.data.vphase == data.phase then
            id = id or (require('scripts.mp.variants').contentRef(data.ref) or {}).id
            local ok, same = pcall(function() return h.data.ref.id == id end)
            if id and ok and same then h.data.vphase = data.toPhase end
        end
    end
end
-- OT3-271: the server re-filed a copy under another cell or name (peer only).
scriptorders.handlers.MP_VariantRehome = function(data)
    if not mp.isSystem() then return end
    require('scripts.mp.variants').rehome(data)
    renameHeld(data)
end

-- Finding 2260: WHAT THE SCRIPTS MADE OF HIM IS FOR A NEW BODY. The server gives it, all in one go under one number, whenever a simulator takes the
-- cell (`again`), also one that had let it go for a moment. A body that has stayed has it (a second -40 strength would be too much); and
-- what an earlier giving still has waiting for the same copy is in this one, and so is what the same player's script said meanwhile (not a bar,
-- a resistance or a line of talk: core/scriptmade.ts keeps none of those). A body that stays is told to the server: it had counted this as done.
local giving = {}
local function inGiving(o, data)
    if not sameCopy(o, data) then return false end
    if o.made ~= nil then return true end
    if o.by ~= data.by or string.sub(tostring(o.script or '@'), 1, 1) == '@' then return false end
    if o.kind == 'spell' or o.kind == 'werewolf' then return true end
    local a = type(o.args) == 'table' and o.args or {}
    local stat = string.lower(tostring(a.stat))
    return o.kind == 'stat' and (a.op == 'mod' or a.op == 'set') and stat ~= 'health' and stat ~= 'magicka' and stat ~= 'fatigue'
        and string.sub(stat, 1, 6) ~= 'resist'
end
local function madeAlready(data)
    if data.made == nil then return false end
    if giving.n ~= data.made then
        giving = { n = data.made, stays = data.again == true and require('scripts.mp.variants').stands(data) }
        if giving.stays then
            mp.sendEvent('ActorMadeStays', { cellKey = data.cellKey, ref = data.ref, vphase = data.vphase, made = data.made })
        else
            local keep = {}
            for _, h in ipairs(held) do
                if not inGiving(h.data, data) then keep[#keep + 1] = h end
            end
            held = keep
        end
    end
    return giving.stays
end

scriptorders.handlers.MP_ScriptOrder = function(data)
    if not mp.isSystem() then return end -- only a holder (the peer) carries orders out
    if madeAlready(data) then mirror(tostring(data.kind) .. ':made') return end
    if holdOrder(data) then mirror(tostring(data.kind) .. ':held'); return end
    applyOrder(data)
end
applyOrder = function(data)
    local obj = actors.actorOf(data)
    local kind, a, by = data.kind, type(data.args) == 'table' and data.args or {}, data.by
    if not obj then
        mirror(tostring(kind) .. ':no-actor')
        if data.vphase ~= nil or data.again then print(string.format('[mp] script order %s dropped: no copy %s here (%s)', tostring(kind), tostring(data.vphase), tostring(data.script))) end
        return
    end
    local avatar = by ~= nil and actors.playerObjOf(by) or nil
    local addr = { ref = data.ref, net = data.net, cellKey = data.cellKey, vphase = data.vphase, waited = true } -- OT3-271: a variant's
    local function with(t) for k, v in pairs(addr) do t[k] = v end; return t end
    local rid = tostring(obj.recordId)
    print(string.format('[mp] script order %s on %s by player %s (%s)', tostring(kind), rid, tostring(by), tostring(data.script)))
    -- Findings 055 and 056: an order the server admitted as a content line (a dialogue result's
    -- NPC-on-NPC fight, dialogueFights; a dialogue-started script's calm, dialogueCalms) names the
    -- actors that line moves. The address the client sent must be one of them, or a modified
    -- client could set any NPC in sight fighting, or calm it.
    if type(a.actors) == 'table' and not scriptorders.actorListed(a.actors, rid) then
        mirror(tostring(kind) .. ':not-the-line'); return
    end

    -- Finding 2062: a scripted walk says whether it is a sneaking one; whatever is ordered next ends it.
    if actors.setCreeping and (kind == 'ai' or kind == 'combat' and a.on == true) then actors.setCreeping(obj, kind == 'ai' and a.sneak == true) end
    -- Finding 2680: so does a running one. A fight leaves it alone: ForceRun lasts until ClearForceRun, and who fights runs anyway.
    if actors.setHurrying and kind == 'ai' then actors.setHurrying(obj, a.run == true) end
    if actors.sentByScript and (kind == 'ai' or kind == 'combat' and a.on == true) then actors.sentByScript[obj.id] = true end -- finding 1796
    if kind == 'ai' and actors.turned and actors.turned[obj.id] then actors.turned[obj.id] = nil end -- OT3-3569: its script sent it elsewhere, so no walk to go back to
    if kind == 'ai' then
        local pkg = a.package
        if pkg == 'travel' and type(a.x) == 'number' then
            actors.handlers.MP_ActorAI(with({ travel = { x = a.x, y = a.y or 0, z = a.z or 0, sneak = a.sneak == true or nil } }))
        elseif pkg == 'wander' then
            toSelf(obj, { kind = 'wander', range = tonumber(a.range) or 0, duration = tonumber(a.duration) or 0 })
        elseif pkg == 'follow' or pkg == 'escort' then
            local cell = type(a.destCellKey) == 'string' and a.destCellKey ~= '' and a.destCellKey or nil
            local x, y, z = tonumber(a.x) or 0, tonumber(a.y) or 0, tonumber(a.z) or 0
            local ends = pkg == 'follow' and (cell ~= nil or x ~= 0 or y ~= 0 or z ~= 0) -- finding 1064
            local escort = (ends or pkg == 'escort' and type(a.x) == 'number')
                and { x = x, y = y, z = z, duration = tonumber(a.duration) or 0,
                    follow = ends or nil, cell = ends and cell or nil } or nil
            if isPlayer(a.target) then
                -- The server already made this actor this player's follower (claimFollowByOrder):
                -- the recruit's receiving half follows that player's avatar and carries it
                -- through doors (actors.followersOf).
                if not avatar then mirror('follow:no-avatar'); return end
                actors.handlers.MP_ActorAI(with({ follow = by, escort = escort }))
            else
                local t = nearestByRecord(a.target, obj, avatar)
                if not t then mirror('follow:no-target'); return end
                pcall(function() obj:sendEvent('StartAIPackage', shared.walkPackage(t, escort)) end)
            end
        end
    elseif kind == 'combat' then
        if a.on == true then
            if isPlayer(a.target) or a.target == nil then
                if not avatar then mirror('combat:no-avatar'); return end
                actors.handlers.MP_ActorAI(with({ combat = by }))
            else
                local t = nearestByRecord(a.target, obj, avatar)
                if not t then mirror('combat:no-target'); return end
                -- An order never makes a story actor a victim the reporter may not hurt (OT3-164):
                -- the licence that stops their blows stops their script's fight too.
                if not combat.storyMayHurt(t, by) then mirror('combat:story'); return end
                pcall(function() obj:sendEvent('StartAIPackage', { type = 'Combat', target = t }) end)
            end
        elseif type(a.standDown) == 'string' then
            -- Finding 136: the SERVER's order (worldstate standDownOrderedFight) when the character
            -- whose script set this original on another NPC forked it: their fight goes on with
            -- their copy, so the original leaves the ordered fight and its target leaves the
            -- original. Nothing else of either actor's fights is touched.
            -- (No avatar in the search: the orderer's phase no longer holds these two.)
            local t = nearestByRecord(a.standDown, obj)
            toSelf(obj, { kind = 'stopcombat', target = t })
            if t then toSelf(t, { kind = 'stopcombat', target = obj }) end
        else
            -- StopCombat from ONE character's script ends the fight with THAT character and the
            -- actor's fights with NPCs and creatures (finding 064: Falco went on fighting Baslod);
            -- a fight another player is in goes on.
            toSelf(obj, { kind = 'stopcombat', target = avatar, npcs = true })
        end
    elseif kind == 'aisetting' or kind == 'spell' then
        toSelf(obj, { kind = kind, args = a })
    elseif kind == 'weaken' then
        -- OT3-900: the SERVER's order (no `by`): the ash vampires' weakening of the shared Dagoth
        -- Ur, from his fighters' own kills (server core/deathweakens.ts). Absolute offsets; the
        -- actor's own script applies the difference (companion.lua applyWeaken).
        toSelf(obj, { kind = 'weaken', args = a })
    elseif kind == 'stat' then
        -- A harmful stat order on a story actor needs the reporter's licence, as a blow does.
        if (tonumber(a.value) or 0) < 0 and a.stat == 'health' and not combat.storyMayHurt(obj, by) then
            mirror('stat:story'); return
        end
        toSelf(obj, { kind = 'stat', args = a })
    elseif kind == 'cast' then
        local target = obj
        if isPlayer(a.target) then target = avatar end
        if not target then mirror('cast:no-avatar'); return end
        if type(a.spell) ~= 'string' or not mp.castSpell then return end
        pcall(mp.castSpell, obj, a.spell, target)
    elseif kind == 'resurrect' then
        -- Finding 630: said on the revive edge, so the clients keep the script's variables.
        local okD, isDead = pcall(types.Actor.isDead, obj)
        if okD and data.vphase == nil and actors.scriptRise and (isDead or (actors.riseUntold and actors.riseUntold(obj))) then actors.scriptRise(obj) end
        pcall(mp.resurrect, obj)
    elseif kind == 'werewolf' then
        -- OT3-1652 (finding 176): BecomeWerewolf / UndoWerewolf from a client-class script
        -- (Hircine's hounds, the Skaal siege, Heart-Fang): the peer's actor takes the form, so
        -- its claws take health. mp.setWerewolf applies only a change (a repeat is a no-op).
        if type(a.on) ~= 'boolean' or not mp.setWerewolf then mirror('werewolf:bad'); return end
        pcall(mp.setWerewolf, obj, a.on)
    elseif kind == 'drop' then
        -- OT3-1659 (finding 177): a client-class script's Drop on the peer's actor (slaveScript,
        -- eleedalScript: a freed slave's bracers). mp.dropItem drops up to what the actor carries;
        -- the item lands beside the avatars and onItemActive reports it to everyone.
        local n = tonumber(a.count)
        if type(a.item) ~= 'string' or not n or n < 1 or not mp.dropItem then mirror('drop:bad'); return end
        -- Named first: the item appears for it out of every avatar's report range (S'Vandra stands
        -- 648 u from the dome's entrance), and objects.onItemActive reports it as the world's.
        pcall(function() require('scripts.mp.objects').expectOrderDrop(obj, a.item, math.floor(n)) end)
        pcall(mp.dropItem, obj, a.item, math.floor(n))
    elseif kind == 'arm' then
        -- OT3-1665 (finding 183): a client-class script armed the peer's actor (SadriFight: Golena
        -- Sadri's paralysis arrows). mp.armItem tops it up to the count, never above.
        local n = tonumber(a.count)
        if type(a.item) ~= 'string' or not n or n < 1 or n > 100 or not mp.armItem then mirror('arm:bad'); return end
        pcall(mp.armItem, obj, a.item, math.floor(n))
    elseif kind == 'face' then -- finding 2681: Helseth's court turns to the duel
        if type(a.x) ~= 'number' or type(a.y) ~= 'number' or not mp.faceTowards then mirror('face:bad'); return end
        pcall(mp.faceTowards, obj, a.x, a.y)
    else
        mirror(tostring(kind) .. ':unknown')
        return
    end
    mirror(tostring(kind) .. ':' .. rid .. ':' .. tostring(by))
end

-- The server refused an order (a follower another character already has). The script on this
-- client believes it ran; nothing to undo locally (the order was never applied here). Said, so a
-- quest that stalls on it can be traced.
scriptorders.handlers.MP_ScriptOrderRefused = function(data)
    if mp.isSystem() then return end
    print(string.format('[mp] script order refused: %s (%s)', tostring(data.kind), tostring(data.why)))
    -- OT3-278 (F5): a dialogue's AIFollow did stack a package on our puppet; take it back off
    -- (the server says why in the chat log and tells us when the NPC is free).
    if data.kind == 'ai' and (data.why == 'follower_owned' or data.why == 'escort_capped') then
        pcall(actors.dropFollowClaim, data)
    end
    pcall(function() mp.set('scriptOrderRefused', tostring(data.kind) .. ':' .. tostring(data.why)) end)
end

return scriptorders
